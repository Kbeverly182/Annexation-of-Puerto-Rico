// Boxes of Beef — Championship Week (the two conference championship games, Sun Jan 31 2027).
// Shared by the browser and the server (pure functions, no I/O). Same format as the Christmas box pools.
// One entry = one person. Each person can hold any number of boxes on a shared 10x10 grid and holds those same
// boxes in both games. Each game gets its OWN random draw of 0-9 digits (rows + columns).
// Rows = away team's last digit, columns = home team's last digit. Four payouts per game: end of Q1, halftime, end of Q3, final.

export const POOL_KEY = 'champ27';

// The matchups aren't known until the divisional round ends (Jan 24). Until the admin loads the real games from ESPN
// (Admin → "Championship games"), these placeholders stand in. Their kickoff times are estimates.
export const DEFAULT_GAMES = [
  { id: 'afc-champ', tbd: true, away: 'TBD', home: 'TBD', awayName: 'Visiting team', homeName: 'Home team', kickoff: '2027-01-31T20:00:00Z', label: 'AFC Championship', short: 'AFC Championship', when: 'Sun Jan 31 · afternoon · teams set after Jan 24' },
  { id: 'nfc-champ', tbd: true, away: 'TBD', home: 'TBD', awayName: 'Visiting team', homeName: 'Home team', kickoff: '2027-01-31T23:30:00Z', label: 'NFC Championship', short: 'NFC Championship', when: 'Sun Jan 31 · evening · teams set after Jan 24' },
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
      name: beta ? 'Boxes of Beef — BETA TEST' : 'Boxes of Beef — Championship Week',
      beta,
      payInfo: 'Ask Kenny how to pay for your boxes.',
      entryFee: 30,
      perGamePerEntry: 15,
      siteFeePerGame: 25, // taken off the top of EACH game's pot for the site/commissioner; the rest is paid out
      squaresPerEntry: 0, // 0 = unlimited
      capV: 1,
      revealed: false, // the 0-9 numbers stay hidden until the admin reveals them (or the first kickoff)
      payoutPct: [15, 25, 15, 45],
      joinOpen: true,
      locked: false,
      games: beta ? [] : DEFAULT_GAMES, // the beta pool gets its games picked by the admin (any game day); the real pool loads them from ESPN once the matchups are set
    },
    axes: null, // { [gameId]: { rows:[10 digits], cols:[10 digits] } } once drawn (older pools stored one shared { rows, cols })
    entries: [], // { id, name, email, pinHash, paidAmount, createdAt }
    squares: Array(100).fill(null), // entry id per square, index = row*10 + col
  };
}

// The digits for one game. Older pools drew a single shared set; those still work.
export const axesFor = (axes, gameId) => (!axes ? null : axes.rows ? axes : axes[gameId] || null);
export const drawAxes = (games, rand = Math.random) => Object.fromEntries(games.map(g => [g.id, { rows: randomDigits(rand), cols: randomDigits(rand) }]));
export const numbersVisible = (state, now = Date.now()) => !!state.axes && (!!state.config.revealed || now >= firstKickoff(state));

export function sanitizeState(state, now = Date.now()) {
  const s = JSON.parse(JSON.stringify(state));
  s.axesDrawn = !!state.axes;
  s.config.revealed = numbersVisible(state, now);
  if (!s.config.revealed) s.axes = null; // never send hidden numbers to browsers
  // (email is private: admins fetch it separately)
  s.entries = (s.entries || []).map(e => { const { pinHash, email, ...rest } = e; return { ...rest, hasPin: !!pinHash }; });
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

// Payment is PER BOX (square): each box costs `entryFee` ($30 = $15 into each of the 2 game pots).
// Each game's pot = boxes x perGamePerEntry, minus the flat site fee per game; the payouts are percentages of what's left.
// `perGame` is the prize pot (after the fee); `gross` is before it.
export function pots(state) {
  const n = (state.squares || []).filter(Boolean).length;
  const c = state.config;
  const gross = n * c.perGamePerEntry;
  const fee = Math.min(gross, Math.max(0, Number(c.siteFeePerGame) || 0));
  return { entries: (state.entries || []).length, boxes: n, gross, fee, perGame: gross - fee, total: n * c.entryFee };
}
// What one person owes / has paid.
export const owedBy = (state, entryId) => squaresOf(state, entryId).length * state.config.entryFee;
export const paidBy = (e) => Number(e?.paidAmount) || 0;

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
export function settleGame(state, gs, gameId) {
  const n = decided(gs);
  const amts = payoutAmounts(state);
  const out = [];
  for (let k = 0; k < n; k++) {
    const sc = scoreAt(gs, k);
    const square = squareFor(axesFor(state.axes, gameId), sc.away, sc.home);
    out.push({ ...PAYOUTS[k], pct: state.config.payoutPct[k], amount: amts[k], away: sc.away, home: sc.home, square, ownerId: square == null ? null : state.squares[square] });
  }
  return out;
}

// The square that would win if the current quarter ended right now (live games only).
export function liveSquare(state, gs, gameId) {
  const ax = axesFor(state.axes, gameId);
  if (!gs || gs.state !== 'in' || !ax) return null;
  return squareFor(ax, Number(gs.away.score) || 0, Number(gs.home.score) || 0);
}

// Money won per entry across all games so far.
export function winnings(state, games) {
  const by = {};
  for (const g of state.config.games) {
    for (const p of settleGame(state, games?.[g.id], g.id)) {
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
