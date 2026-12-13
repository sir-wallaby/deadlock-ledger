import { LightningElement, api, track } from 'lwc';
import { formatEt, TEAM_FRACTIONS } from '../../../../services/constants.js';
import { isMatchScored, isMatchWon } from '../../../../services/outcomes.js';
import { LOCAL_ACCOUNT_ID } from '../../../../services/deadlockApi.js';

// mvp_rank: 0 = unmarked; 1/2/3 = the match's top performers (verified:
// rank 1 holds the best KDA score in 24 of 29 covered matches).
const MVP_LABELS = { 1: 'MVP', 2: '2nd', 3: '3rd' };

// 2577 -> "42:57"; over an hour -> "1:04:12".
function formatDuration(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds || 0));
    const h = Math.floor(s / 3600);
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${m}:${sec}` : `${m}:${sec}`;
}

// Standard = normal-mode (game_mode 1) non-ranked matches, all time. The
// record (cards + hero table) counts scored matches only — the same
// isMatchScored/isMatchWon rules the ranked tab uses — while the list shows
// every match with a W/L/N-S badge.
export default class StandardStats extends LightningElement {
    // Raw standard rows, newest first (from getPlayerMatches).
    // heroMap: hero_id -> hero metadata.
    @api standardMatches = [];
    @api heroMap = new Map();
    // Poller's match-meta.json ({ matches: { id: entry } }) — only some
    // standard matches are covered yet; the rest render the pending note.
    @api matchMeta = null;

    // The match-list row selected for the detail view (null = main view).
    @track selectedMatchId = null;

    get empty() {
        return !Array.isArray(this.standardMatches) || this.standardMatches.length === 0;
    }

    get scored() {
        return this.standardMatches.filter((m) => isMatchScored(m));
    }

    get wins() {
        return this.scored.filter((m) => isMatchWon(m)).length;
    }

    get losses() {
        return this.scored.length - this.wins;
    }

    get winRate() {
        const n = this.scored.length;
        return n ? Math.round((this.wins / n) * 100) : 0;
    }

    get scoredCount() {
        return this.scored.length;
    }

    // Per-hero record, scored matches only — same shape as the ranked tab's
    // hero table.
    get heroRows() {
        const byHero = new Map();
        for (const m of this.scored) {
            let h = byHero.get(m.hero_id);
            if (!h) {
                h = {
                    hero_id: m.hero_id,
                    wins: 0,
                    losses: 0,
                    matches: 0,
                    kills: 0,
                    deaths: 0,
                    assists: 0
                };
                byHero.set(m.hero_id, h);
            }
            h.matches += 1;
            if (isMatchWon(m)) h.wins += 1;
            else h.losses += 1;
            h.kills += m.player_kills || 0;
            h.deaths += m.player_deaths || 0;
            h.assists += m.player_assists || 0;
        }
        return Array.from(byHero.values())
            .sort((a, b) => b.matches - a.matches || b.wins - a.wins)
            .map((h) => {
                const meta = this.heroMap.get(h.hero_id) || {};
                const images = meta.images || {};
                return {
                    heroId: h.hero_id,
                    name: meta.name || `Hero ${h.hero_id}`,
                    icon: images.icon_hero_card_webp || images.icon_hero_card || '',
                    record: `${h.wins}-${h.losses}`,
                    winRate: h.matches ? Math.round((h.wins / h.matches) * 100) : 0,
                    kda: `${h.kills} / ${h.deaths} / ${h.assists}`
                };
            });
    }

    // Every standard match, newest first — the scrollable list.
    get matchRows() {
        return this.standardMatches.map((m) => {
            const meta = this.heroMap.get(m.hero_id) || {};
            const images = meta.images || {};
            const scored = isMatchScored(m);
            const won = scored && isMatchWon(m);
            return {
                key: m.match_id,
                name: meta.name || `Hero ${m.hero_id}`,
                icon: images.icon_hero_card_webp || images.icon_hero_card || '',
                when: m.start_time ? formatEt(m.start_time) : '',
                kda: scored
                    ? `${m.player_kills || 0} / ${m.player_deaths || 0} / ${m.player_assists || 0}`
                    : '',
                label: scored ? (won ? 'W' : 'L') : 'N/S',
                badgeClass:
                    'std-list__badge ' +
                    (scored
                        ? won
                            ? 'std-list__badge--win'
                            : 'std-list__badge--loss'
                        : 'std-list__badge--muted')
            };
        });
    }

    // ---- Match detail (click a list row) ----

    handleRowSelect(e) {
        this.selectedMatchId = Number(e.currentTarget.dataset.id);
    }

    handleBack() {
        this.selectedMatchId = null;
    }

    // The detail view for the selected row, or null for the main view.
    // Own stats come from the history row (always present); the scoreboard
    // joins match-meta only where the poller has fetched it.
    get detail() {
        const m = this.standardMatches.find((x) => x.match_id === this.selectedMatchId);
        if (!m) return null;
        const meta = this.heroMap.get(m.hero_id) || {};
        const images = meta.images || {};
        const scored = isMatchScored(m);
        const won = scored && isMatchWon(m);
        const entry =
            this.matchMeta && this.matchMeta.matches
                ? this.matchMeta.matches[m.match_id] || null
                : null;
        return {
            matchId: m.match_id,
            heroName: meta.name || `Hero ${m.hero_id}`,
            heroIcon: images.icon_hero_card_webp || images.icon_hero_card || '',
            badgeLabel: scored ? (won ? 'W' : 'L') : 'N/S',
            badgeClass:
                'std-list__badge ' +
                (scored
                    ? won
                        ? 'std-list__badge--win'
                        : 'std-list__badge--loss'
                    : 'std-list__badge--muted'),
            when: m.start_time ? formatEt(m.start_time) : '',
            kda: `${m.player_kills || 0} / ${m.player_deaths || 0} / ${m.player_assists || 0}`,
            lastHits: m.last_hits || 0,
            denies: m.denies || 0,
            heroLevel: m.hero_level || 0,
            netWorth: (m.net_worth || 0).toLocaleString('en-US'),
            duration: formatDuration(m.match_duration_s),
            teamName: TEAM_FRACTIONS[m.player_team] || `Team ${m.player_team}`,
            abandonedText: m.team_abandoned
                ? `A team abandoned at ${formatDuration(m.abandoned_time_s)}`
                : '',
            scoreboard: this.buildScoreboard(entry)
        };
    }

    buildScoreboard(entry) {
        if (!entry || !Array.isArray(entry.players)) return null;
        const rowsFor = (team) =>
            entry.players
                .filter((p) => p.team === team)
                .sort((a, b) => a.player_slot - b.player_slot)
                .map((p) => {
                    const h = this.heroMap.get(p.hero_id) || {};
                    const images = h.images || {};
                    const own = p.account_id === LOCAL_ACCOUNT_ID;
                    const mvpLabel = MVP_LABELS[p.mvp_rank] || '';
                    return {
                        key: `${p.team}-${p.player_slot}`,
                        icon: images.icon_hero_card_webp || images.icon_hero_card || '',
                        name: h.name || `Hero ${p.hero_id}`,
                        kda: `${p.kills} / ${p.deaths} / ${p.assists}`,
                        own,
                        mvpLabel,
                        mvpTitle: mvpLabel
                            ? `Top performer #${p.mvp_rank} of the match`
                            : '',
                        rowClass: 'std-sb__row' + (own ? ' std-sb__row--own' : '')
                    };
                });
        const scored = !entry.not_scored;
        return {
            team0: rowsFor(0),
            team1: rowsFor(1),
            team0Name: TEAM_FRACTIONS[0] || 'Team 0',
            team1Name: TEAM_FRACTIONS[1] || 'Team 1',
            team0Winner: scored && entry.winning_team === 0,
            team1Winner: scored && entry.winning_team === 1
        };
    }
}