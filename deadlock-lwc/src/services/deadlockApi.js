const API = 'https://api.deadlock-api.com/v1';

// Deadlock internal game_mode codes (match-history returns integers, not the
// string enum used by hero-stats). 1 = normal (Standard), 4 = Street Brawl.
const STANDARD_GAME_MODE = 1;
const BRAWL_GAME_MODE = 4;
// Ranked is Standard (game_mode 1) with match_mode 4.
const RANKED_MATCH_MODE = 4;

// Season starts (UTC), duplicated from services/constants.js — services
// can't import each other (LWR rebases relative imports). Keep in sync.
const SEASON_STARTS = [
    Date.UTC(2026, 6, 30), // Beta Season 1
    Date.UTC(2026, 10, 5, 20, 0, 0) // Beta Season 2 (an hour early, 12pm PST)
];

// Match history for this account is self-hosted: a small Rust tool
// (deadlock-gc-history) on the machine running Steam fetches from the Steam
// Game Coordinator whenever the game exits (a watchdog starts it seconds
// after the game closes) and publishes the JSON here, served at /data/ by
// nginx. It is fresher than the public API, so it is the primary source for
// this account; anything else (and any failure) falls back to the API.
export const LOCAL_ACCOUNT_ID = 199434043;
const LOCAL_MATCH_HISTORY_URL = '/data/match-history.json';
const LOCAL_MATCH_META_URL = '/data/match-meta.json';
// The updater touches the file on every run (even when content is
// unchanged), so a file older than this means no sync ran recently —
// expected while the game sits idle (sync fires on game exit); surface the
// same staleness banner the API path would.
const LOCAL_STALE_AFTER_MS = 30 * 60 * 1000;

// Largest season index whose start is <= the timestamp (ms), or -1.
// (Duplicated logic from services/constants.js — see SEASON_STARTS.)
function seasonIndexFor(ms) {
    let idx = -1;
    for (let i = 0; i < SEASON_STARTS.length; i++) {
        if (ms >= SEASON_STARTS[i]) idx = i;
        else break;
    }
    return idx;
}

async function getLocalMatchHistory() {
    const res = await fetch(LOCAL_MATCH_HISTORY_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`local match history ${res.status}`);
    const matches = await res.json();
    if (!Array.isArray(matches) || matches.length === 0) {
        throw new Error('local match history is empty');
    }
    let fresh = true;
    let lastUpdated = null;
    const lastModified = res.headers.get('Last-Modified');
    if (lastModified) {
        lastUpdated = Date.parse(lastModified);
        if (!Number.isNaN(lastUpdated) && Date.now() - lastUpdated > LOCAL_STALE_AFTER_MS) fresh = false;
    }
    return { matches, fresh, lastUpdated };
}

// The /players/hero-stats endpoint only reflects recent matches (~30 days),
// which badly undercounts a player's all-time record, so the app works from
// the full match history instead, split into the three queues the UI tabs
// on: ranked (season-scoped), standard, and Street Brawl (both all-time).
//
// The match-history endpoint takes no `limit` param — it returns the player's
// whole stored history. Freshness depends on whether the API has a live Steam
// connection for this account: the `Called-Steam` response header is `true`
// only when Steam was actually queried. `false` means the response is the last
// stored snapshot, which may be missing recent matches. On a 429 (hourly rate
// limit) the API still returns that stored snapshot in the body, so we use it
// and flag it stale instead of erroring out.
//
// Win/loss aggregation lives in the components, which import outcomes.js
// directly (services must not import each other — LWR's bundler can't
// resolve relative imports between non-module files).
export async function getPlayerMatches(accountId) {
    let matches = null; // null = not loaded yet (fall back to the API below)
    let fresh;
    let rateLimited = false;
    let source = 'api';
    let localUpdated = null;

    if (Number(accountId) === LOCAL_ACCOUNT_ID) {
        try {
            ({ matches, fresh, lastUpdated: localUpdated } = await getLocalMatchHistory());
            source = 'local';
        } catch {
            matches = null; // fall back to the API below
        }
        if (matches !== null) {
            // The GC only serves recent history, but the game's win counts
            // include the older beta-era matches only the API still has. Add
            // any API match the local file lacks so totals match the game
            // (on duplicate match ids the local/GC row wins).
            try {
                const apiRes = await fetch(`${API}/players/${accountId}/match-history`);
                if (apiRes.ok || apiRes.status === 429) {
                    const apiMatches = await apiRes.json();
                    if (Array.isArray(apiMatches)) {
                        const localById = new Map(matches.map((m) => [m.match_id, m]));
                        for (const m of apiMatches) {
                            if (!m) continue;
                            const existing = localById.get(m.match_id);
                            if (existing) {
                                // The GC sends the real outcome enum but leaves
                                // it unset (0) for some matches (e.g. beta-era
                                // ones); when the API has the real value,
                                // prefer it. (Ranked fields are the poller's
                                // own now — never backfilled from the API.)
                                if (m.player_match_outcome) {
                                    existing.player_match_outcome = m.player_match_outcome;
                                }
                            } else {
                                matches.push(m);
                            }
                        }
                    }
                }
            } catch {
                // local-only is fine
            }
        }
    }

    if (matches === null) {
        const res = await fetch(`${API}/players/${accountId}/match-history`);
        fresh = res.headers.get('Called-Steam') === 'true';
        rateLimited = res.status === 429;

        if (res.ok || rateLimited) {
            matches = await res.json();
        } else {
            let detail = '';
            try {
                detail = (await res.text()).slice(0, 200);
            } catch {
                detail = '';
            }
            throw new Error(`Deadlock API ${res.status}${detail ? ' — ' + detail : ''}`);
        }
    }
    // Ranked matches for the chart/rank card: scoped to the newest season in
    // which the player actually played ranked (an S1-only player sees their
    // S1 run, not an empty S2), newest first. Ranked fields come from the
    // poller (interval-scoped GC call + coalesce for older seasons); the
    // API-only beta-era rows it appends carry their own.
    const ranked = matches.filter(
        (m) => m.game_mode === STANDARD_GAME_MODE && m.match_mode === RANKED_MATCH_MODE
    );
    let newestRankedSeason = -1;
    for (const m of ranked) {
        const idx = seasonIndexFor(m.start_time * 1000);
        if (idx > newestRankedSeason) newestRankedSeason = idx;
    }
    const rankedMatches =
        newestRankedSeason === -1
            ? []
            : ranked
                  .filter((m) => seasonIndexFor(m.start_time * 1000) === newestRankedSeason)
                  .sort((a, b) => b.start_time - a.start_time);
    // The other two queues are all-time, newest first. Standard is every
    // non-ranked normal-mode match (match_mode !== 4 keeps any future normal
    // sub-mode in the tab instead of dropping it); Brawl is its own game_mode.
    const standardMatches = matches
        .filter((m) => m.game_mode === STANDARD_GAME_MODE && m.match_mode !== RANKED_MATCH_MODE)
        .sort((a, b) => b.start_time - a.start_time);
    const brawlMatches = matches
        .filter((m) => m.game_mode === BRAWL_GAME_MODE)
        .sort((a, b) => b.start_time - a.start_time);
    return {
        rankedMatches,
        standardMatches,
        brawlMatches,
        fresh,
        rateLimited,
        source,
        localUpdated,
    };
}

export function isLocalAccount(accountId) {
    return Number(accountId) === LOCAL_ACCOUNT_ID;
}

// 404-tolerant JSON fetch for the own-account data files: they are absent
// under `npm run dev` and until the first poller push, and absence is a
// normal state (feature degrades), not an error.
async function fetchLocalJson(url) {
    try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

// Per-match metadata from the GC poller (match-meta.json): every player's
// per-match rank block (the authoritative pre/post MMR) + match context.
// 404-tolerant like the other own-account files — null under dev and until
// the poller's first metadata push, which the Match MMR section degrades to.
export async function getLocalMatchMeta(accountId) {
    if (!isLocalAccount(accountId)) return null;
    const meta = await fetchLocalJson(LOCAL_MATCH_META_URL);
    if (!meta || typeof meta.matches !== 'object') return null;
    return meta;
}
