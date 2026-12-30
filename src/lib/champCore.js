// Boxes of Beef — Championship Week (the two conference championship games, Sun Jan 31 2027).
// Shared by the browser and the server (pure functions, no I/O). Same format as the Christmas box pools.
// TWO KINDS OF POOL, one per game: game 1 (first kickoff) is a MINUTE pool, game 2 is a SCORE-CHANGE pool (see below).
// MINUTE POOL: every game minute (15:00 -> 0:00 of each quarter, 60 marks, overtime excluded) pays 1/60 of the game's pot to the
// box where the last digits of the two scores meet at that moment.
// One entry = one person. Each person can hold any number of boxes on a shared 10x10 grid and holds those same
// boxes in both games. Each game gets its OWN random draw of 0-9 digits (rows + columns).
// Rows = away team's last digit, columns = home team's last digit.
// SCORE-CHANGE POOL: every time the score changes (TD, extra point, FG, safety, 2-pt…) the box matching the NEW score wins a payout. The game's
// whole prize pot is split evenly across however many scoring changes the game ends up with (0-0 doesn't pay; overtime scores count).

export const POOL_KEY = 'champ27';

// The matchups aren't known until the divisional round ends (Jan 24). Until the admin loads the real games from ESPN
// (Admin → "Championship games"), these placeholders stand in. Their kickoff times are estimates.
export const DEFAULT_GAMES = [
  { id: 'afc-champ', tbd: true, away: 'TBD', home: 'TBD', awayName: 'Visiting team', homeName: 'Home team', kickoff: '2027-01-31T20:00:00Z', label: 'AFC Championship', short: 'Game 1', mode: 'minute', when: 'Sun Jan 31 · afternoon · teams set after Jan 24' },
  { id: 'nfc-champ', tbd: true, away: 'TBD', home: 'TBD', awayName: 'Visiting team', homeName: 'Home team', kickoff: '2027-01-31T23:30:00Z', label: 'NFC Championship', short: 'Game 2', mode: 'change', when: 'Sun Jan 31 · evening · teams set after Jan 24' },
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
      siteFeePerGame: 30, // taken off the top of EACH game's pot for the site/commissioner; the rest is paid out
      squaresPerEntry: 5, // 0 = unlimited; the commissioner raises/removes this in Admin → Settings
      capV: 2,
      revealed: false, // the 0-9 numbers stay hidden until the admin reveals them (or the first kickoff)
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

// ---- the minute pool ----
export const MINUTES = 60;           // 4 quarters x 15 one-minute marks (14:00 ... 0:00); overtime doesn't count
export const markPeriod = (idx) => Math.floor(idx / 15) + 1;
export const markMinute = (idx) => 14 - (idx % 15);
export const markLabel = (idx) => `Q${markPeriod(idx)} ${markMinute(idx)}:00`;
export const markIndex = (period, minute) => (period - 1) * 15 + (14 - minute);
// What ONE minute pays: the game's prize pot (boxes x $15 minus the site fee) split 60 ways.
export const minuteAmount = (state) => pots(state).perGame / MINUTES;

// ---- the score-change pool ----
// effective list of score changes for a game: what ESPN's play-by-play gave us, plus/minus the commissioner's corrections.
// Scores only go up, so the changes are always in order of total points.
export function changesFor(gs) {
  const fix = gs?.fix?.chg || {};
  const rm = new Set(fix.remove || []);
  const map = new Map();
  for (const c of gs?.changes || []) { const k = `${c.a}-${c.h}`; if (!rm.has(k)) map.set(k, { a: Number(c.a) || 0, h: Number(c.h) || 0, p: c.p ?? null, c: c.c ?? null }); }
  for (const [a, h] of fix.add || []) { const k = `${a}-${h}`; if (!map.has(k)) map.set(k, { a: Number(a) || 0, h: Number(h) || 0, p: null, c: null, manual: true }); }
  return [...map.values()].sort((x, y) => (x.a + x.h) - (y.a + y.h) || x.a - y.a);
}
// What ONE score change pays: the whole prize pot ÷ the number of score changes (so a low-scoring game pays more per change).
// Whole dollars only, always rounded DOWN so the commissioner never pays out more than the pot.
// In the score-change game, whoever holds the 0-0 box (nothing ever pays on 0-0) gets their $30 box fee back; that $30 comes out of the pot first.
// Only counts once the numbers are drawn and someone actually holds that box.
export function zeroRefund(state, gameId) {
  if (gameMode(state, gameId) !== 'change') return null;
  const sq = squareFor(axesFor(state.axes, gameId), 0, 0);
  const ownerId = sq == null ? null : state.squares[sq];
  return ownerId ? { square: sq, ownerId, amount: Number(state.config.entryFee) || 0 } : null;
}
// The prize pot that gets split across score changes (after the site fee and the 0-0 refund).
export const changePot = (state, gameId) => Math.max(0, Math.round((pots(state).perGame - (zeroRefund(state, gameId)?.amount || 0)) * 100) / 100);
export const changeAmount = (state, gs, gameId) => Math.floor((gameId ? changePot(state, gameId) : Math.round(pots(state).perGame * 100) / 100) / Math.max(1, changesFor(gs).length));
export const gameMode = (state, gameId) => (state.config.games.find(g => g.id === gameId)?.mode === 'change' ? 'change' : 'minute');
export const periodLabel = (p) => (!p ? '' : p <= 4 ? `Q${p}` : p === 5 ? 'OT' : `OT${p - 4}`);

// ---- scores ----
// game score record: { state:'pre'|'in'|'post', period, clock, status, away:{score, lines:[]}, home:{score, lines:[]},
//   marks:[60 x ([away,home] | null)], fix:{ [markIndex]: [away,home] } (commissioner corrections), manual? }
// Effective score at each minute mark (corrections win over what ESPN's play-by-play gave us).
export function marksFor(gs) {
  const out = Array.from({ length: MINUTES }, (_, i) => (Array.isArray(gs?.marks?.[i]) ? gs.marks[i] : null));
  for (const [k, v] of Object.entries(gs?.fix || {})) { const i = Number(k); if (i >= 0 && i < MINUTES && Array.isArray(v)) out[i] = v; }
  return out;
}

export function squareFor(axes, away, home) {
  if (!axes) return null;
  const r = axes.rows.indexOf(away % 10);
  const c = axes.cols.indexOf(home % 10);
  if (r < 0 || c < 0) return null;
  return r * 10 + c;
}

// Every payout decided so far for one game (minutes or score changes): [{ idx, label, away, home, square, ownerId, amount }]
export function settleGame(state, gs, gameId) {
  const ax = axesFor(state.axes, gameId);
  const out = [];
  if (gameMode(state, gameId) === 'change') {
    const list = changesFor(gs); const amount = changeAmount(state, gs, gameId);
    list.forEach((c, idx) => {
      const square = squareFor(ax, c.a, c.h);
      out.push({ idx, n: idx + 1, label: `Score ${idx + 1}${c.p ? ` · ${periodLabel(c.p)}${c.c ? ' ' + c.c : ''}` : ''}`, amount, away: c.a, home: c.h, square, ownerId: square == null ? null : state.squares[square] });
    });
    return out;
  }
  const amount = minuteAmount(state);
  marksFor(gs).forEach((m, idx) => {
    if (!m) return;
    const square = squareFor(ax, Number(m[0]) || 0, Number(m[1]) || 0);
    out.push({ idx, label: markLabel(idx), amount, away: Number(m[0]) || 0, home: Number(m[1]) || 0, square, ownerId: square == null ? null : state.squares[square] });
  });
  return out;
}

// The square that holds the minute right now (live games only) — it keeps the prize if the score doesn't change.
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
    const rf = zeroRefund(state, g.id); if (rf) by[rf.ownerId] = (by[rf.ownerId] || 0) + rf.amount;
  }
  return by;
}

export function randomDigits(rand = Math.random) {
  const a = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
