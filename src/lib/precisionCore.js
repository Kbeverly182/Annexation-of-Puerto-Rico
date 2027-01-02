// Precision Pool (NFL playoffs) — shared rules + scoring, used by api/precision.js and the page.
// Each round: pick every game AGAINST THE SPREAD and guess the final score. Picks are hidden until that round's deadline (first kickoff of the round).
export const POOL_KEY = 'prec27';
export const ROUNDS = [['wc', 'Wild Card'], ['div', 'Divisional'], ['cc', 'Conference Championships'], ['sb', 'Super Bowl']];
export const ROUND_NAME = Object.fromEntries(ROUNDS);
export const DEFAULTS = { pointsPerWin: 10, maxCombined: 10 };
export { logoUrl, teamName } from './powerTeams.js';

export const money = (n) => `$${(Math.round(Number(n) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Math.round(Number(n) * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 })}`;

export function initialState() {
  return {
    config: { entryFee: 25, joinOpen: false, pointsPerWin: DEFAULTS.pointsPerWin, maxCombined: DEFAULTS.maxCombined, payInfo: '', payoutInfo: '', deadlines: {}, lockedNow: {} },
    entries: [], // {id,name,email,pinHash,paid,picks:{gameId:{side,a,h}}}
  };
}

// game: {id, round, home, away, kickoff, state, homeScore, awayScore, spread, spreadManual}
// spread = the HOME team's line: -3.5 means home is favoured by 3.5; +3.5 means home is a 3.5-point underdog. null = not posted yet.
export const fmtSpread = (g, side) => {
  if (g.spread == null) return '—';
  const v = side === 'home' ? g.spread : -g.spread;
  return v === 0 ? 'PK' : (v > 0 ? `+${v}` : `${v}`.replace('-', '−'));
};

export function roundDeadline(state, games, round) {
  const manual = state.config.deadlines?.[round];
  if (manual) return manual;
  const ks = (games || []).filter(g => g.round === round && g.kickoff).map(g => Date.parse(g.kickoff)).filter(Number.isFinite);
  return ks.length ? new Date(Math.min(...ks)).toISOString() : null;
}
export function roundLocked(state, games, round, now = Date.now()) {
  if (state.config.lockedNow?.[round]) return true;
  const d = roundDeadline(state, games, round);
  return d != null && now >= Date.parse(d);
}
export const gamesOf = (games, round) => (games || []).filter(g => g.round === round).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));

// Who covered: 'home' | 'away' | 'push' | null (game not final or no spread)
export function coverOf(g) {
  if (g.state !== 'post' || g.spread == null) return null;
  const d = (Number(g.homeScore) + Number(g.spread)) - Number(g.awayScore);
  return d > 0 ? 'home' : d < 0 ? 'away' : 'push';
}

// Points for one pick on one (final) game. Pushes award the win points to everybody who picked the game.
export function scorePick(state, g, pick) {
  const cfg = { ...DEFAULTS, ...state.config };
  if (!pick || g.state !== 'post') return { win: 0, combined: 0, total: 0, done: false, covered: null };
  const cv = coverOf(g);
  const win = cv == null ? 0 : (cv === 'push' ? (pick.side ? cfg.pointsPerWin : 0) : pick.side === cv ? cfg.pointsPerWin : 0);
  let combined = 0;
  if (Number.isInteger(pick.a) && Number.isInteger(pick.h)) {
    const diff = Math.abs((pick.a + pick.h) - (Number(g.awayScore) + Number(g.homeScore)));
    combined = Math.max(0, cfg.maxCombined - diff);
  }
  return { win, combined, total: win + combined, done: true, covered: cv };
}

export function scoreEntry(state, entry, games) {
  const byRound = { wc: 0, div: 0, cc: 0, sb: 0 }; let wins = 0, graded = 0, combined = 0; const perGame = {};
  for (const g of games || []) {
    const s = scorePick(state, g, entry.picks?.[g.id]);
    if (!entry.picks?.[g.id]) continue;
    perGame[g.id] = s;
    if (s.done) { byRound[g.round] += s.total; combined += s.combined; graded += 1; if (s.win) wins += 1; }
  }
  return { total: Object.values(byRound).reduce((a, b) => a + b, 0), byRound, wins, graded, combined, perGame };
}

// Standings: total points; ties broken by closeness of the Super Bowl score guess, then total combined-score points.
export function standings(state, games) {
  const sb = (games || []).find(g => g.round === 'sb' && g.state === 'post');
  const rows = state.entries.map(e => {
    const s = scoreEntry(state, e, games);
    const p = sb && e.picks?.[sb.id];
    const sbDiff = sb && p && Number.isInteger(p.a) && Number.isInteger(p.h) ? Math.abs(p.a + p.h - (sb.awayScore + sb.homeScore)) : null;
    return { entry: e, ...s, sbDiff };
  });
  rows.sort((a, b) => b.total - a.total || (a.sbDiff ?? 1e9) - (b.sbDiff ?? 1e9) || b.combined - a.combined || a.entry.name.localeCompare(b.entry.name));
  let rank = 0, prev = null;
  rows.forEach((r, i) => { const key = `${r.total}|${r.sbDiff}|${r.combined}`; if (key !== prev) { rank = i + 1; prev = key; } r.rank = rank; });
  return rows;
}

// What a browser may see: no PINs/emails; a round's picks only once that round is locked.
export function sanitizeState(state, games, now = Date.now()) {
  const locked = Object.fromEntries(ROUNDS.map(([r]) => [r, roundLocked(state, games, r, now)]));
  const open = new Set((games || []).filter(g => !locked[g.round]).map(g => g.id));
  return {
    config: state.config, locked,
    entries: state.entries.map(e => {
      const picks = {}; for (const [gid, p] of Object.entries(e.picks || {})) if (!open.has(gid)) picks[gid] = p;
      const n = Object.keys(e.picks || {}).length;
      return { id: e.id, name: e.name, paid: !!e.paid, pickCount: n, picks };
    }),
  };
}
