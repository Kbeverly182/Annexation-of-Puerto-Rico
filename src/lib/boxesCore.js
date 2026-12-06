// Christmas Day box pools — shared by the browser and the server (pure functions, no I/O).
// One entry = one person. Each person gets `squaresPerEntry` squares on a shared 10x10 grid and holds those same
// squares in all three games. One random draw of 0-9 digits (rows + columns) is used for all three games.
// Rows = away team's last digit, columns = home team's last digit. Four payouts per game: end of Q1, halftime, end of Q3, final.

export const POOL_KEY = 'xmas26';

export const DEFAULT_GAMES = [
  { id: 'gb-chi', away: 'GB', home: 'CHI', awayName: 'Packers', homeName: 'Bears', kickoff: '2026-12-25T18:00:00Z', label: 'Packers @ Bears', when: 'Fri Dec 25 · 1:00 PM ET' },
  { id: 'buf-den', away: 'BUF', home: 'DEN', awayName: 'Bills', homeName: 'Broncos', kickoff: '2026-12-25T21:30:00Z', label: 'Bills @ Broncos', when: 'Fri Dec 25 · 4:30 PM ET' },
  { id: 'lar-sea', away: 'LAR', home: 'SEA', awayName: 'Rams', homeName: 'Seahawks', kickoff: '2026-12-26T01:15:00Z', label: 'Rams @ Seahawks', when: 'Fri Dec 25 · 8:15 PM ET' },
];

export const PAYOUTS = [
  { key: 'q1', label: '1st quarter', short: 'Q1' },
  { key: 'q2', label: 'Halftime', short: 'Half' },
  { key: 'q3', label: '3rd quarter', short: 'Q3' },
  { key: 'q4', label: 'Final score', short: 'Final' },
];

export function initialState(pool = 'live') {
  const beta = pool === 'beta';
  return {
    config: {
      name: beta ? 'Christmas Day Box Pools — BETA TEST' : 'Christmas Day Box Pools',
      beta,
      payInfo: 'Send your entry fee to Kenny — Zelle: Kenny.beverly@gmail.com, or text/call 732-586-5522 for other options.',
      entryFee: 50,
      fundraiserPerEntry: 20,
      perGamePerEntry: 10,
      fundraiserName: 'Action Dave Foundation',
      squaresPerEntry: 0, // 0 = unlimited
      capV: 1,
      revealed: false, // the 0-9 numbers stay hidden until the admin reveals them (or the first kickoff)
      payoutPct: [15, 25, 15, 45],
      joinOpen: true,
      locked: false,
      games: beta ? [] : DEFAULT_GAMES, // the beta pool gets its games picked by the admin (any game day)
    },
    axes: null, // { rows:[10 digits], cols:[10 digits] } once drawn
    entries: [], // { id, name, pinHash, paid, createdAt }
    squares: Array(100).fill(null), // entry id per square, index = row*10 + col
  };
}

export const numbersVisible = (state, now = Date.now()) => !!state.axes && (!!state.config.revealed || now >= firstKickoff(state));

export function sanitizeState(state, now = Date.now()) {
  const s = JSON.parse(JSON.stringify(state));
  s.axesDrawn = !!state.axes;
  s.config.revealed = numbersVisible(state, now);
  if (!s.config.revealed) s.axes = null; // never send hidden numbers to browsers
  s.entries = (s.entries || []).map(e => { const { pinHash, ...rest } = e; return { ...rest, hasPin: !!pinHash }; });
  return s;
}

export const firstKickoff = (state) => Math.min(...state.config.games.map(g => Date.parse(g.kickoff)));
export const picksOpen = (state, now = Date.now()) => !state.config.locked && now < firstKickoff(state);
export const squareCap = (state) => Number(state.config.squaresPerEntry) || 0; // 0 = unlimited
export const squaresOf = (state, entryId) => state.squares.map((id, i) => (id === entryId ? i : -1)).filter(i => i >= 0);

export function money(n) {
  const v = Math.round(n * 100) / 100;
  return '$' + (Number.isInteger(v) ? v.toString() : v.toFixed(2));
}

// What's in the pots, based on the number of entries.
export function pots(state) {
  const n = (state.entries || []).length;
  const c = state.config;
  return { entries: n, perGame: n * c.perGamePerEntry, fundraiser: n * c.fundraiserPerEntry, total: n * c.entryFee };
}

export function payoutAmounts(state) {
  const { perGame } = pots(state);
  const pct = state.config.payoutPct;
  const amts = pct.map(p => Math.round(perGame * p) / 100);
  return amts;
}

// ---- scores ----
// game score record: { state:'pre'|'in'|'post', period, status, away:{score, lines:[]}, home:{score, lines:[]}, manual? }
const sum = (a, n) => a.slice(0, n).reduce((s, x) => s + (Number(x) || 0), 0);

// How many of the 4 payouts are decided right now (0-4).
export function decided(gs) {
  if (!gs || gs.state === 'pre' || !gs.away || !gs.home) return 0;
  if (gs.state === 'post') return 4;
  const quartersDone = Math.max(0, Math.min(3, (gs.status === 'STATUS_HALFTIME' ? 2 : gs.status === 'STATUS_END_PERIOD' ? gs.period : (gs.period || 1) - 1)));
  const have = Math.min(gs.away.lines?.length || 0, gs.home.lines?.length || 0);
  return Math.min(quartersDone, have, 3);
}

// Cumulative score after payout k (0..3). Final (3) uses the full score, overtime included.
export function scoreAt(gs, k) {
  if (k === 3) return { away: Number(gs.away.score) || 0, home: Number(gs.home.score) || 0 };
  return { away: sum(gs.away.lines || [], k + 1), home: sum(gs.home.lines || [], k + 1) };
}

export function squareFor(axes, away, home) {
  if (!axes) return null;
  const r = axes.rows.indexOf(away % 10);
  const c = axes.cols.indexOf(home % 10);
  if (r < 0 || c < 0) return null;
  return r * 10 + c;
}

// Everything decided so far for one game: [{ key, label, short, pct, amount, away, home, square, ownerId }]
export function settleGame(state, gs) {
  const n = decided(gs);
  const amts = payoutAmounts(state);
  const out = [];
  for (let k = 0; k < n; k++) {
    const sc = scoreAt(gs, k);
    const square = squareFor(state.axes, sc.away, sc.home);
    out.push({ ...PAYOUTS[k], pct: state.config.payoutPct[k], amount: amts[k], away: sc.away, home: sc.home, square, ownerId: square == null ? null : state.squares[square] });
  }
  return out;
}

// The square that would win if the current quarter ended right now (live games only).
export function liveSquare(state, gs) {
  if (!gs || gs.state !== 'in' || !state.axes) return null;
  return squareFor(state.axes, Number(gs.away.score) || 0, Number(gs.home.score) || 0);
}

// Money won per entry across all games so far.
export function winnings(state, games) {
  const by = {};
  for (const g of state.config.games) {
    for (const p of settleGame(state, games?.[g.id])) {
      if (p.ownerId) by[p.ownerId] = (by[p.ownerId] || 0) + p.amount;
    }
  }
  return by;
}

export function randomDigits(rand = Math.random) {
  const a = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
