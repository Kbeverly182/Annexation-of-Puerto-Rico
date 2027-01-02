// Power Rankings pool (NFL playoffs) — shared rules + scoring. Used by api/power.js and the page.
// Rank the 14 playoff teams 14 (strongest) .. 1 (weakest). When a team WINS a playoff game you earn its points x that round's multiplier.
export const POOL_KEY = 'power27';
export const ROUNDS = [['wc', 'Wild Card'], ['div', 'Divisional'], ['cc', 'Conference Championships'], ['sb', 'Super Bowl']];
export const ROUND_NAME = Object.fromEntries(ROUNDS);
export const DEFAULT_MULT = { wc: 10, div: 12, cc: 14, sb: 15 };

// All 32 teams (ESPN abbreviations, WSH/JAC/LA normalised the same way as the other pools).
export const TEAMS = {
  ARI: ['Arizona Cardinals', 'NFC'], ATL: ['Atlanta Falcons', 'NFC'], BAL: ['Baltimore Ravens', 'AFC'], BUF: ['Buffalo Bills', 'AFC'],
  CAR: ['Carolina Panthers', 'NFC'], CHI: ['Chicago Bears', 'NFC'], CIN: ['Cincinnati Bengals', 'AFC'], CLE: ['Cleveland Browns', 'AFC'],
  DAL: ['Dallas Cowboys', 'NFC'], DEN: ['Denver Broncos', 'AFC'], DET: ['Detroit Lions', 'NFC'], GB: ['Green Bay Packers', 'NFC'],
  HOU: ['Houston Texans', 'AFC'], IND: ['Indianapolis Colts', 'AFC'], JAX: ['Jacksonville Jaguars', 'AFC'], KC: ['Kansas City Chiefs', 'AFC'],
  LV: ['Las Vegas Raiders', 'AFC'], LAC: ['Los Angeles Chargers', 'AFC'], LAR: ['Los Angeles Rams', 'NFC'], MIA: ['Miami Dolphins', 'AFC'],
  MIN: ['Minnesota Vikings', 'NFC'], NE: ['New England Patriots', 'AFC'], NO: ['New Orleans Saints', 'NFC'], NYG: ['New York Giants', 'NFC'],
  NYJ: ['New York Jets', 'AFC'], PHI: ['Philadelphia Eagles', 'NFC'], PIT: ['Pittsburgh Steelers', 'AFC'], SF: ['San Francisco 49ers', 'NFC'],
  SEA: ['Seattle Seahawks', 'NFC'], TB: ['Tampa Bay Buccaneers', 'NFC'], TEN: ['Tennessee Titans', 'AFC'], WAS: ['Washington Commanders', 'NFC'],
};
export const teamName = (abbr) => TEAMS[abbr]?.[0] || abbr;
export const teamShort = (abbr) => { const n = teamName(abbr); return n.split(' ').slice(-1)[0]; };
export const logoUrl = (abbr) => `https://a.espncdn.com/i/teamlogos/nfl/500/${String(abbr).toLowerCase()}.png`;
export const money = (n) => `$${(Math.round(Number(n) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Math.round(Number(n) * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 })}`;

export function initialState() {
  return {
    config: {
      entryFee: 25, joinOpen: false, lockAt: null, lockAtManual: false, lockedNow: false,
      mult: { ...DEFAULT_MULT }, teams: [], // teams: [{abbr, conf, seed}] — 14 of them, loaded by the admin once the playoff field is set
      payInfo: '', payoutInfo: '', manualWins: {}, // manualWins: { wc: { add: [abbr], remove: [abbr] } }
    },
    entries: [],
  };
}

export const teamsList = (state) => (state.config.teams || []).map(t => ({ ...t, name: teamName(t.abbr) }));
export const isLocked = (state, now = Date.now()) => !!state.config.lockedNow || (state.config.lockAt != null && now >= Date.parse(state.config.lockAt));
export const ptsForRank = (idx, n = 14) => n - idx; // index 0 (strongest) = 14 points ... last = 1 point

// games: [{id, round, away, home, winner, state, kickoff, awayScore, homeScore}] from ESPN. Wins = ESPN winners, adjusted by the admin's manual adds/removes.
export function winsByRound(state, games) {
  const out = { wc: new Set(), div: new Set(), cc: new Set(), sb: new Set() };
  for (const g of games || []) if (g.winner && out[g.round]) out[g.round].add(g.winner);
  for (const [r, m] of Object.entries(state.config.manualWins || {})) {
    if (!out[r]) continue;
    for (const a of m.add || []) out[r].add(a);
    for (const a of m.remove || []) out[r].delete(a);
  }
  return out;
}
export function sbTotal(games) { const g = (games || []).find(x => x.round === 'sb' && x.state === 'post'); return g ? (Number(g.awayScore) || 0) + (Number(g.homeScore) || 0) : null; }

// One entry's points: { total, byRound:{wc,div,cc,sb}, byTeam:[{abbr,pts,rankPts,rounds:[...]}] }
export function scoreEntry(state, entry, wins) {
  const mult = { ...DEFAULT_MULT, ...(state.config.mult || {}) };
  const byRound = { wc: 0, div: 0, cc: 0, sb: 0 };
  const perTeam = {};
  const ranking = entry.ranking || [];
  ranking.forEach((abbr, idx) => {
    const rp = ptsForRank(idx, ranking.length || 14);
    for (const [r] of ROUNDS) {
      if (wins[r]?.has(abbr)) { const p = rp * (mult[r] || 0); byRound[r] += p; (perTeam[abbr] = perTeam[abbr] || { abbr, rankPts: rp, pts: 0, rounds: [] }); perTeam[abbr].pts += p; perTeam[abbr].rounds.push(r); }
    }
  });
  const total = Object.values(byRound).reduce((a, b) => a + b, 0);
  return { total, byRound, byTeam: Object.values(perTeam) };
}

// Teams still alive = not yet eliminated (lost a game). A team is out once it has lost; we know that from finished games.
export function eliminated(games) {
  const out = new Set();
  for (const g of games || []) if (g.state === 'post' && g.winner) out.add(g.winner === g.home ? g.away : g.home);
  return out;
}

// Standings order: total points, then (when the Super Bowl is final) closest tiebreaker guess to the real combined score.
export function standings(state, games) {
  const wins = winsByRound(state, games);
  const actual = sbTotal(games);
  const rows = state.entries.map(e => {
    const s = scoreEntry(state, e, wins);
    const tb = e.tiebreaker == null || e.tiebreaker === '' ? null : Number(e.tiebreaker);
    return { entry: e, ...s, tiebreaker: tb, tbDiff: actual != null && tb != null ? Math.abs(tb - actual) : null };
  });
  rows.sort((a, b) => b.total - a.total || (a.tbDiff ?? 1e9) - (b.tbDiff ?? 1e9) || a.entry.name.localeCompare(b.entry.name));
  let rank = 0, prev = null;
  rows.forEach((r, i) => { const key = `${r.total}|${r.tbDiff}`; if (key !== prev) { rank = i + 1; prev = key; } r.rank = rank; });
  return { rows, wins, actual };
}

// What the browser is allowed to see: never PINs or emails; nobody's ranking/tiebreaker until picks lock.
export function sanitizeState(state, now = Date.now()) {
  const locked = isLocked(state, now);
  return {
    config: state.config,
    locked,
    entries: state.entries.map(e => ({ id: e.id, name: e.name, paid: !!e.paid, submitted: !!(e.ranking && e.ranking.length), ...(locked ? { ranking: e.ranking || [], tiebreaker: e.tiebreaker ?? null } : {}) })),
  };
}
