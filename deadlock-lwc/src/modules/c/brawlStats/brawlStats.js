import { LightningElement, api } from 'lwc';
import { formatEt } from '../../../../services/constants.js';

// Street Brawl (game_mode 4), all time. Unlike ranked/standard, a brawl's
// record is the team result (match_result === player_team) over every brawl
// the player actually played — NOT player_match_outcome, which reads "not
// scored" (5) for most brawls even when the match was genuinely played (the
// team result was verified 18/18 against match-meta winning_team). Brawls with
// no completed round (0-0 score, 0/0/0 KDA — abandoned before any round) are
// excluded; brawls have no N/S badge.
const EN_DASH = '\u2013';

function formatRoundTime(totalSeconds) {
    const s = Math.round(totalSeconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function isPlayedBrawl(m) {
    return (m.brawl_score_team0 || 0) + (m.brawl_score_team1 || 0) > 0;
}

export default class BrawlStats extends LightningElement {
    // Raw brawl rows, newest first (from getPlayerMatches).
    // heroMap: hero_id -> hero metadata.
    @api brawlMatches = [];
    @api heroMap = new Map();

    get played() {
        return (Array.isArray(this.brawlMatches) ? this.brawlMatches : []).filter(isPlayedBrawl);
    }

    get empty() {
        return this.played.length === 0;
    }

    get matchCount() {
        return this.played.length;
    }

    get wins() {
        return this.played.filter((m) => m.match_result === m.player_team).length;
    }

    get losses() {
        return this.played.length - this.wins;
    }

    get winRate() {
        const n = this.played.length;
        return n ? Math.round((this.wins / n) * 100) : 0;
    }

    get avgRound() {
        const n = this.played.length;
        if (!n) return '';
        const total = this.played.reduce((s, m) => s + (m.brawl_avg_round_time_s || 0), 0);
        return formatRoundTime(total / n);
    }

    // Every played brawl, newest first — the scrollable list. Round score is
    // shown own-team-first with an en-dash; round time as m:ss.
    get matchRows() {
        return this.played.map((m) => {
            const meta = this.heroMap.get(m.hero_id) || {};
            const images = meta.images || {};
            const won = m.match_result === m.player_team;
            const own = m.player_team === 0 ? m.brawl_score_team0 : m.brawl_score_team1;
            const theirs = m.player_team === 0 ? m.brawl_score_team1 : m.brawl_score_team0;
            return {
                key: m.match_id,
                name: meta.name || `Hero ${m.hero_id}`,
                icon: images.icon_hero_card_webp || images.icon_hero_card || '',
                when: m.start_time ? formatEt(m.start_time) : '',
                score: `${own || 0}${EN_DASH}${theirs || 0}`,
                roundTime: m.brawl_avg_round_time_s ? formatRoundTime(m.brawl_avg_round_time_s) : '',
                label: won ? 'W' : 'L',
                badgeClass:
                    'brawl-list__badge ' + (won ? 'brawl-list__badge--win' : 'brawl-list__badge--loss')
            };
        });
    }
}