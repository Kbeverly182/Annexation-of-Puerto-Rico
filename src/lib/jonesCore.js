// The Jones League — shared rules engine. Pure functions only (no network, no React), used by BOTH the
// serverless API (api/jones.js, api/sync-jones.js) and the browser pages, so the numbers always agree.
//
// Rules implemented (from "Jones League Rules"):
//  * Roster: QB, RB, RB, WR, WR, TE, K, D/ST (8 spots, no bench).
//  * Full-point scoring, each stat type floored on its own: 1 pt / 10 rush yds, 1 pt / 10 rec yds,
//    1 pt / 25 pass yds, 6 per TD, 2 per 2-pt conversion, -1 INT, -1 lost fumble.
//  * Kickers: FG <40 = 3, 40-49 = 4, 50+ = 5, XP = 1.
//  * D/ST: 10 for a shutout, 6 per defensive/special-teams TD, 2 per safety, 2 per INT and fumble recovery, 1 per sack.
//  * NOT cumulative: a position's score is the best single game by a player while on your roster.
//    RB and WR count your two best DIFFERENT players (each player's best game, top two).
//  * Waivers: lowest score picks first. In the FIRST round (Wild Card / beta Week 13) priority = points per position that played (byes);
//    every later round = plain lowest total (see priorityOrder / priorityBasis).
//  * Trades: straight swaps, no contingencies.

export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];
export const SLOT_COUNTS = { QB: 1, RB: 2, WR: 2, TE: 1, K: 1, DST: 1 };
export const POS_LABEL = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', K: 'K', DST: 'D/ST' };
export const ROSTER_SIZE = 8;
export const ABBR_FIX = { WSH: 'WAS', JAC: 'JAX' };
export const fixAbbr = (a) => ABBR_FIX[a] || a;

export const mkId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- Default setup ----------
export const PLAYOFF_ROUNDS = [
  { id: 'wc', label: 'Wild Card', start: '20270116', end: '20270119' },
  { id: 'div', label: 'Divisional', start: '20270123', end: '20270125' },
  { id: 'conf', label: 'Conference Championships', start: '20270130', end: '20270201' },
  { id: 'sb', label: 'Super Bowl', start: '20270208', end: '20270216' },
];
// Beta test: the last regular-season weeks, each treated as a "round".
export const BETA_ROUNDS = [
  { id: 'w13', label: 'Week 13', start: '20261203', end: '20261207' },
  { id: 'w14', label: 'Week 14', start: '20261210', end: '20261214' },
  { id: 'w15', label: 'Week 15', start: '20261217', end: '20261221' },
  { id: 'w16', label: 'Week 16', start: '20261224', end: '20261228' },
  { id: 'w17', label: 'Week 17', start: '20261231', end: '20270104' },
  { id: 'w18', label: 'Week 18', start: '20270107', end: '20270111' },
];

// Beta only: the NFL teams whose players are in the beta pool. Drawn at random for the Week 13 test — six real
// Week 13 games among these teams (like the six Wild Card games) plus LV and NYJ, who are on a bye that week
// (like the two top seeds). Players from every other NFL team are NOT part of the beta.
// Week 13 games among these: KC@LAR, DET@ATL, JAX@CHI, SF@NYG, WAS@TEN, HOU@PIT. LV and NYJ are on bye.
export const BETA_TEAMS = ['ATL', 'CHI', 'DET', 'HOU', 'JAX', 'KC', 'LAR', 'LV', 'NYG', 'NYJ', 'PIT', 'SF', 'TEN', 'WAS'];
export const BETA_POOL_VERSION = 2;
export const BETA_ELIMINATE_AFTER = ['w13', 'w14'];
export const BETA_BYES = ['LV', 'NYJ'];

// null = every NFL team is allowed.
export function allowedTeams(state) {
  const a = state.config?.allowedTeams;
  if (Array.isArray(a)) return a.length ? a : null;
  return state.pool === 'beta' ? BETA_TEAMS : null;
}

// Brings an older stored beta state up to the current beta pool/elimination settings (once).
export function migrateState(state) {
  if (state && !Array.isArray(state.bait)) state.bait = [];
  if (state && state.config && !state.config.priorityV) { // 'avg' used to be the default for every round; now it's 'auto' (first round only)
    if (state.config.priorityMode === 'avg' || !state.config.priorityMode) state.config.priorityMode = 'auto';
    state.config.priorityV = 1;
  }
  if (state && state.lastWeekly == null) { // waiver clock: when the last weekly (Wednesday) run and the last "something was due" run happened
    const last = [...(state.runs || [])].reverse().find(r => !r.undone);
    state.lastWeekly = last ? last.ts : 0;
    state.lastDue = state.lastWeekly;
  }
  if (state && state.pool === 'beta' && state.config && state.config.betaPoolV !== BETA_POOL_VERSION) {
    state.config.allowedTeams = [...BETA_TEAMS];
    state.config.eliminateAfter = [...BETA_ELIMINATE_AFTER];
    state.config.betaPoolV = BETA_POOL_VERSION;
  }
  return state;
}

const sortedRounds = (state) => (state.config?.rounds || []).slice().sort((a, b) => a.start.localeCompare(b.start));

// Which NFL teams are out, and after which round: { ABBR: roundId }. A team is out when it LOSES a final game in a
// round listed in config.eliminateAfter (a tie eliminates nobody; a bye keeps you alive). Its players keep the points
// they already scored but their games in LATER rounds are ignored, and they can't be claimed.
export function eliminations(state, games) {
  const cfg = state.config || {};
  const out = {};
  for (const r of sortedRounds(state)) {
    if (!(cfg.eliminateAfter || []).includes(r.id)) continue;
    for (const g of Object.values(games || {})) {
      if (!g || g.round !== r.id || g.state !== 'post' || g.homeScore == null || g.awayScore == null || g.homeScore === g.awayScore) continue;
      const loser = g.homeScore < g.awayScore ? g.home : g.away;
      if (loser && !out[loser]) out[loser] = r.id;
    }
  }
  const ids = sortedRounds(state).map(r => r.id);
  for (const [abbr, v] of Object.entries(cfg.teamOverrides || {})) {
    if (v === 'alive') delete out[abbr];
    else if (ids.includes(v)) out[abbr] = v;
  }
  return out;
}

export function initialState(pool) {
  return {
    version: 1,
    pool,
    config: {
      name: pool === 'beta' ? 'The Jones League (BETA TEST)' : 'The Jones League',
      rounds: pool === 'beta' ? BETA_ROUNDS : PLAYOFF_ROUNDS,
      tradeWindow: 'auto',      // 'auto' | 'open' | 'closed'
      priorityMode: 'auto',     // 'auto' = per-position average in the first round only, plain lowest total after; 'avg' / 'raw' force one way
      priorityV: 1,
      waiverLabel: 'Wednesday 3:00 AM ET',
      tiebreakOrder: [],        // team ids; earlier = earlier waiver pick when everything else ties
      entryFee: 40,
      allowedTeams: pool === 'beta' ? BETA_TEAMS : [], // NFL teams whose players can be used ([] = all 32)
      eliminateAfter: pool === 'beta' ? BETA_ELIMINATE_AFTER : [], // rounds after which the losing NFL teams are out (their players are ignored afterwards)
      teamOverrides: {},        // { ABBR: roundId | 'alive' } commissioner fixes to the automatic eliminations
      betaPoolV: pool === 'beta' ? BETA_POOL_VERSION : 0,
      joinOpen: true,           // managers can add their own team from the link
      maxTeams: 14,
    },
    teams: [],        // { id, name, owner, pinHash }
    rosterLog: [],    // { ts, teamId, type:'add'|'drop', player:{id,name,pos,team}, source, runId?, tradeId? }
    claims: [],       // { id, teamId, add:{...}, drop:{...}, rank, status:'pending'|'won'|'failed'|'cancelled', reason?, runId?, createdAt }
    trades: [],       // { id, fromTeamId, toTeamId, give:[player], get:[player], status:'pending'|'accepted'|'declined'|'cancelled'|'void', createdAt, resolvedAt }
    runs: [],         // waiver runs: { id, ts, order:[{teamId,priority,...}], results:[...], undone? }
    adjustments: [],  // manual score fixes: { id, playerId, gameId, points, note }
    feed: [],         // { ts, text }
    bait: [],         // trade block: { id, teamId, player:{id,name,pos,team}, want:[pos], note, createdAt }
  };
}

// ---------- Rosters ----------
export function rosterAt(state, teamId, ts = Infinity) {
  const m = new Map();
  for (const e of state.rosterLog || []) {
    if (e.teamId !== teamId || e.ts > ts) continue;
    if (e.type === 'add') m.set(e.player.id, e.player);
    else m.delete(e.player.id);
  }
  return [...m.values()];
}
export const currentRoster = (state, teamId) => rosterAt(state, teamId, Infinity);

export function ownerMap(state) {
  const m = new Map();
  for (const t of state.teams || []) for (const p of currentRoster(state, t.id)) m.set(p.id, t.id);
  return m;
}

// Open spots: rosters have exact spots (QB1 RB2 WR2 TE1 K1 D/ST1) but may be short after a drop. How many are free at a position?
export const openAt = (state, teamId, pos) => Math.max(0, (SLOT_COUNTS[pos] || 0) - currentRoster(state, teamId).filter(p => p.pos === pos).length);
export const openSpots = (state, teamId) => Object.fromEntries(POSITIONS.map(pos => [pos, openAt(state, teamId, pos)]).filter(([, n]) => n > 0));

export function rosterProblems(players) {
  const counts = {};
  (players || []).forEach(p => { counts[p.pos] = (counts[p.pos] || 0) + 1; });
  const problems = [];
  for (const pos of POSITIONS) {
    const want = SLOT_COUNTS[pos];
    const have = counts[pos] || 0;
    if (have !== want) problems.push(`${POS_LABEL[pos]}: need ${want}, have ${have}`);
  }
  const ids = new Set();
  (players || []).forEach(p => { if (ids.has(p.id)) problems.push(`${p.name} is listed twice`); ids.add(p.id); });
  return problems;
}

// ---------- Scoring one game (from the parsed ESPN box score) ----------
function pickStat(stats, keys) {
  for (const k of keys) {
    if (stats && stats[k] != null) {
      const raw = String(stats[k]);
      if (raw.includes('/')) { const made = parseFloat(raw.split('/')[0]); if (!isNaN(made)) return made; }
      const n = parseFloat(raw.replace(/[^0-9.\-]/g, ''));
      if (!isNaN(n)) return n;
    }
  }
  return 0;
}
export const kickerFgPoints = (yards) => (yards >= 50 ? 5 : yards >= 40 ? 4 : 3);

// gs = the object returned by fetchGameStats() in api/sync-lineup.js.
// twoPtIds = athlete ids credited with a successful 2-point conversion (passer, receiver or rusher).
// nameById = athlete id -> full name (used only to match kickers to their field goals when ESPN lacks an id).
export function scoreGame(gs, twoPtIds = [], nameById = {}) {
  const pts = {};
  const bump = (id, v) => { pts[id] = (pts[id] || 0) + v; };
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, '').trim();

  for (const row of gs.players || []) {
    const id = row.playerId;
    if (!id) continue;
    const cat = String(row.category || '').toLowerCase();
    const s = row.stats || {};
    if (cat.includes('return')) {
      if (cat.includes('intercept')) continue;
      bump(id, 0); bump(id, pickStat(s, ['TD']) * 6);
    } else if (cat.includes('pass')) {
      bump(id, Math.floor(pickStat(s, ['YDS', 'PASS YDS']) / 25) + pickStat(s, ['TD']) * 6 - pickStat(s, ['INT']));
    } else if (cat.includes('rush')) {
      bump(id, Math.floor(pickStat(s, ['YDS', 'RUSH YDS']) / 10) + pickStat(s, ['TD']) * 6);
    } else if (cat.includes('receiv')) {
      bump(id, Math.floor(pickStat(s, ['YDS', 'REC YDS']) / 10) + pickStat(s, ['TD']) * 6);
    } else if (cat.includes('fumbl')) {
      bump(id, -pickStat(s, ['LOST', 'FUM LOST']));
    } else if (/^kick/.test(cat)) {
      let fgPts = 0;
      const fgMade = pickStat(s, ['FG', 'FGM']);
      const mine = (gs.fieldGoals || []).filter(fg => (fg.playerId && String(fg.playerId) === String(id))
        || (!fg.playerId && fg.kickerName && nameById[id] && norm(fg.kickerName) === norm(nameById[id])));
      if (mine.length) fgPts = mine.reduce((sum, fg) => sum + kickerFgPoints(fg.yards), 0);
      else if (fgMade > 0) fgPts = fgMade * 3 + (pickStat(s, ['LONG']) >= 50 ? 2 : pickStat(s, ['LONG']) >= 40 ? 1 : 0); // fallback when distances aren't available
      bump(id, fgPts + pickStat(s, ['XP', 'PAT']));
    }
  }
  for (const id of twoPtIds || []) bump(id, 2);

  // D/ST for both teams
  const teamsInGame = (gs.scores || []).map(s => s.abbr).filter(Boolean);
  for (const abbr of teamsInGame) {
    const opp = (gs.scores || []).find(s => s.abbr !== abbr);
    let d = 0;
    if (opp && opp.score === 0) d += 10;
    const oppStats = (gs.teams || []).find(t => t.abbr !== abbr)?.stats || {};
    const sacks = gs.defSacks && gs.defSacks[abbr] != null ? gs.defSacks[abbr] : pickStat(oppStats, ['sacksYardsLost', 'sacks', 'Sacks', 'totalSacks']);
    const ints = pickStat(oppStats, ['interceptions', 'Interceptions']);
    const fumRec = pickStat(oppStats, ['fumblesLost', 'FumblesLost']);
    d += sacks * 1 + ints * 2 + fumRec * 2;
    d += (gs.defTds || []).filter(t => t.abbr === abbr).length * 6;
    d += (gs.defExtras || []).filter(e => e.abbr === abbr && e.type === 'Safety').length * 2;
    pts['DST-' + fixAbbr(abbr)] = d;
  }
  return pts;
}

// ---------- Standings ----------
// games: { [gameId]: { id, round, kickoff, state:'pre'|'in'|'post', pts:{playerId:points} } }
export function computeStandings(state, games, now = Date.now()) {
  const gl = Object.values(games || {}).filter(g => g && g.state && g.state !== 'pre');
  const adj = state.adjustments || [];
  const elim = eliminations(state, games);
  const rIdx = Object.fromEntries(sortedRounds(state).map((r, i) => [r.id, i]));
  const ignored = (p, g) => { const e = elim[fixAbbr(p.team)]; return !!e && rIdx[g.round] > rIdx[e]; };
  const out = [];
  for (const team of state.teams || []) {
    const per = new Map(); // playerId -> { player, games:[{gameId, round, pts}] }
    for (const g of gl) {
      const kt = Date.parse(g.kickoff) || 0;
      const roster = rosterAt(state, team.id, kt);
      for (const p of roster) {
        if (ignored(p, g)) continue;
        const has = g.pts && Object.prototype.hasOwnProperty.call(g.pts, p.id);
        const myAdj = adj.filter(a => a.playerId === p.id && a.gameId === g.id);
        if (!has && !myAdj.length) continue;
        const pts = (has ? g.pts[p.id] : 0) + myAdj.reduce((s, a) => s + Number(a.points || 0), 0);
        if (!per.has(p.id)) per.set(p.id, { player: p, games: [] });
        per.get(p.id).games.push({ gameId: g.id, round: g.round, pts });
      }
    }
    const bests = [...per.values()].map(x => {
      const top = x.games.reduce((a, b) => (b.pts > a.pts ? b : a), x.games[0]);
      return { ...x, best: top.pts, bestGame: top.gameId, bestRound: top.round };
    });
    const slots = {};
    let total = 0, played = 0;
    for (const pos of POSITIONS) {
      const list = bests.filter(b => b.player.pos === pos).sort((a, b) => b.best - a.best).slice(0, SLOT_COUNTS[pos]);
      slots[pos] = list.map(b => ({ playerId: b.player.id, name: b.player.name, team: b.player.team, pts: b.best, round: b.bestRound }));
      list.forEach(b => { total += b.best; played += 1; });
    }
    out.push({ teamId: team.id, total, played, slots, per: Object.fromEntries(per) });
  }
  return out;
}

// ---------- Points history ----------
// For one team: per position, who was on the roster each round and what they scored, which games are the ones that COUNT
// (green) and which don't (red), and how many points each round added to the position. A player counts only once — his single best
// game — and a position counts its best N players (RB and WR: the top two), so e.g. Gibbs 12 + Dowdle 14 beats McCaffrey 11,
// and if Dowdle later scores 16 the position becomes Gibbs 12 + Dowdle 16 (never Dowdle twice).
export function pointsHistory(state, games, teamId, now = Date.now()) {
  const standings = computeStandings(state, games, now).find(x => x.teamId === teamId);
  if (!standings) return null;
  const rounds = sortedRounds(state);
  const kickOf = {};
  for (const g of Object.values(games || {})) { const t = Date.parse(g?.kickoff); if (g && g.round && t) kickOf[g.round] = Math.min(kickOf[g.round] ?? Infinity, t); }
  const shown = rounds.filter(r => kickOf[r.id] != null && kickOf[r.id] <= now);
  const rIdx = Object.fromEntries(rounds.map((r, i) => [r.id, i]));
  const elim = eliminations(state, games);
  const per = standings.per;
  const bestOf = (games2) => games2.reduce((a, b) => (b.pts > a.pts ? b : a), games2[0]);
  const byPos = {};
  for (const pos of POSITIONS) {
    const N = SLOT_COUNTS[pos];
    const ids = new Set(Object.values(per).filter(x => x.player.pos === pos).map(x => x.player.id));
    currentRoster(state, teamId).filter(p => p.pos === pos).forEach(p => ids.add(p.id));
    // every player who was on this roster at the start of a shown round
    for (const r of shown) for (const p of rosterAt(state, teamId, kickOf[r.id])) if (p.pos === pos) ids.add(p.id);
    const players = [];
    const playerObj = {};
    for (const x of Object.values(per)) playerObj[x.player.id] = x.player;
    for (const e of state.rosterLog || []) if (e.teamId === teamId && e.player.pos === pos) playerObj[e.player.id] = playerObj[e.player.id] || e.player;
    // which players count, and with which game (same rule as computeStandings)
    const ranked = [...ids].map(id => { const x = per[id]; return x ? { id, best: bestOf(x.games) } : null; }).filter(Boolean).sort((a, b) => b.best.pts - a.best.pts).slice(0, N);
    const counted = new Map(ranked.map(r => [r.id, r.best]));
    const total = ranked.reduce((sum, r) => sum + r.best.pts, 0);
    const through = (ri) => { // the position's total using only games up to round index ri
      const bests = Object.values(per).filter(x => x.player.pos === pos).map(x => {
        const g = x.games.filter(gm => rIdx[gm.round] <= ri); return g.length ? bestOf(g).pts : null;
      }).filter(v => v != null).sort((a, b) => b - a).slice(0, N);
      return bests.reduce((a, b) => a + b, 0);
    };
    const gain = {}, running = {};
    let prev = 0;
    shown.forEach((r, i) => { const t = through(rIdx[r.id]); running[r.id] = t; gain[r.id] = t - prev; prev = t; });
    for (const id of ids) {
      const player = playerObj[id]; if (!player) continue;
      const x = per[id];
      const cells = {};
      let first = Infinity;
      for (const r of shown) {
        const gs = x ? x.games.filter(gm => gm.round === r.id) : [];
        const onRoster = rosterAt(state, teamId, kickOf[r.id]).some(p => p.id === id);
        if (gs.length) {
          const g = bestOf(gs);
          cells[r.id] = { kind: 'score', pts: g.pts, counted: !!counted.get(id) && counted.get(id).gameId === g.gameId };
          first = Math.min(first, rIdx[r.id]);
        } else if (onRoster) {
          const e = elim[fixAbbr(player.team)];
          cells[r.id] = { kind: e && rIdx[r.id] > rIdx[e] ? 'out' : 'idle' };
          first = Math.min(first, rIdx[r.id]);
        }
      }
      players.push({ player, cells, counts: counted.has(id) ? counted.get(id).pts : 0, isCounted: counted.has(id), current: currentRoster(state, teamId).some(p => p.id === id), first });
    }
    players.sort((a, b) => a.first - b.first || (b.counts - a.counts) || a.player.name.localeCompare(b.player.name));
    byPos[pos] = { total, need: N, players, gain, running };
  }
  return { rounds: shown, byPos, total: standings.total };
}

// ---------- Waiver priority ----------
// "Lowest score gets the first pick". In the FIRST round (Wild Card weekend, or Week 13 in the beta) some teams'
// players are on a bye, so raw totals aren't fair: priority is POINTS PER POSITION THAT PLAYED (lowest first).
// Every later round it is plain lowest total. Ties: fewer positions played first, then the league's tiebreak order.
// config.priorityMode: 'auto' (default, as described), or 'avg' / 'raw' to force one way for every round.
export function priorityBasis(state, games, now = Date.now()) {
  const mode = state.config?.priorityMode || 'auto';
  if (mode === 'avg' || mode === 'raw') return mode;
  const rounds = sortedRounds(state);
  if (!rounds.length) return 'avg';
  const kick = {};
  Object.values(games || {}).forEach(g => { const t = Date.parse(g?.kickoff); if (g && g.round && t) kick[g.round] = Math.min(kick[g.round] ?? Infinity, t); });
  let current = null;
  for (const r of rounds) if (kick[r.id] != null && kick[r.id] <= now) current = r; // latest round that has kicked off
  return !current || current.id === rounds[0].id ? 'avg' : 'raw';
}
export function priorityOrder(state, standings, games, now = Date.now()) {
  const mode = priorityBasis(state, games, now);
  const tbList = (state.config?.tiebreakOrder && state.config.tiebreakOrder.length ? state.config.tiebreakOrder : (state.teams || []).map(t => t.id));
  const tb = Object.fromEntries(tbList.map((id, i) => [id, i]));
  return standings
    .map(s => ({ teamId: s.teamId, total: s.total, played: s.played, key: mode === 'raw' ? s.total : (s.played ? s.total / s.played : 0) }))
    .sort((a, b) => a.key - b.key || a.played - b.played || (tb[a.teamId] ?? 999) - (tb[b.teamId] ?? 999))
    .map((x, i) => ({ ...x, priority: i + 1 }));
}

// ---------- Waiver status: who is a free agent and who is on waivers ----------
// Rules:
//  * An unowned player goes ON WAIVERS the moment his NFL team kicks off, and stays there until the weekly run
//    (Wednesday 3:00 AM ET) has processed the claims. After that run, anyone nobody got is a FREE AGENT (add him instantly)
//    — until his team kicks off again.
//  * A player who is DROPPED is on waivers for 24 hours; the claims for him are processed 24 hours after the drop.
//    If his team has already kicked off this week he stays on waivers until Wednesday instead (whichever is later).
export const WAIVER_HOURS = 24;
const HOUR = 3600e3, DAY = 24 * HOUR;
const HOLD_SOURCES = new Set(['waiver', 'free', 'tradedrop']); // drops that start a 24-hour hold (admin edits and trades don't)

const etWall = (ms) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = (t) => Number(parts.find(p => p.type === t).value);
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour') };
};
const etInstant = (y, m, d, h) => { // the moment it is h:00 on that calendar day in New York
  for (const off of [4, 5]) { const t = Date.UTC(y, m - 1, d, h + off); const w = etWall(t); if (w.h === h && w.d === d) return t; }
  return Date.UTC(y, m - 1, d, h + 5);
};
// Wednesday 3:00 AM Eastern: the latest one at or before `ms`, and the first one after it.
export function wedBoundaryAtOrBefore(ms) {
  const w = etWall(ms);
  for (let k = 0; k < 15; k++) {
    const c = new Date(Date.UTC(w.y, w.m - 1, w.d - k));
    if (c.getUTCDay() !== 3) continue;
    const t = etInstant(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), 3);
    if (t <= ms) return t;
  }
  return 0;
}
export function wedBoundaryAfter(ms) {
  const b = wedBoundaryAtOrBefore(ms);
  const w = etWall(b + 12 * HOUR);
  const c = new Date(Date.UTC(w.y, w.m - 1, w.d + 7));
  return etInstant(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), 3);
}

// Everything needed to answer "is this player free or on waivers?" quickly for many players.
export function waiverCtx(state, games, now = Date.now()) {
  const drops = new Map(); // playerId -> time of the latest drop that starts a hold
  for (const e of state.rosterLog || []) if (e.type === 'drop' && HOLD_SOURCES.has(e.source)) drops.set(e.player.id, Math.max(drops.get(e.player.id) || 0, e.ts));
  const lastKick = {}; // NFL team -> latest kickoff that has already happened
  for (const g of Object.values(games || {})) {
    const t = Date.parse(g?.kickoff);
    if (!g || !t || t > now) continue;
    for (const ab of [g.home, g.away]) if (ab) lastKick[ab] = Math.max(lastKick[ab] || 0, t);
  }
  const cleared = state.lastDue || 0;
  const winStart = Math.max(state.lastWeekly || 0, wedBoundaryAtOrBefore(now) - 7 * DAY);
  return { now, drops, lastKick, cleared, winStart };
}
// -> { status:'free' } or { status:'waiver', release, kickRelease, dropRelease } (release = when claims for him are processed)
export function waiverInfoFor(ctx, p) {
  const k = ctx.lastKick[fixAbbr(p.team)];
  const kickRelease = k && k > ctx.winStart ? wedBoundaryAfter(k) : null;
  const d = ctx.drops.get(p.id);
  const dropRelease = d && d + WAIVER_HOURS * HOUR > ctx.cleared ? d + WAIVER_HOURS * HOUR : null;
  if (kickRelease == null && dropRelease == null) return { status: 'free' };
  return { status: 'waiver', release: Math.max(kickRelease || 0, dropRelease || 0), kickRelease, dropRelease };
}
export const waiverInfo = (state, games, p, now = Date.now()) => waiverInfoFor(waiverCtx(state, games, now), p);

// Is a pending claim ready to be processed? weekly = the Wednesday run (weekend kickoffs count as done); all = commissioner "everything now".
function claimDue(ctx, c, opts = {}) {
  const info = waiverInfoFor(ctx, c.add);
  if (info.status === 'free') return !!(opts.weekly || opts.all); // an old claim on someone who is a free agent: handled in the weekly run
  const kickOk = info.kickRelease == null || opts.weekly || opts.all || info.kickRelease <= ctx.now;
  const dropOk = info.dropRelease == null || opts.all || info.dropRelease <= ctx.now;
  return kickOk && dropOk;
}

// The pending claims that take part in a run: due claims (or claims on someone who is already owned — those just fail),
// except that a claim WAITS while a better-ranked choice for the same dropped player hasn't had its turn yet
// ("you get the first one still available", so your first choice is settled before a backup can take your spot).
function claimsForRun(state, ctx, opts, ownerIds) {
  const pending = (state.claims || []).filter(c => c.status === 'pending');
  const ready = new Set(pending.filter(c => ownerIds.has(c.add.id) || claimDue(ctx, c, opts)));
  return pending.filter(c => ready.has(c) && !pending.some(o => o !== c && c.drop && o.drop && o.teamId === c.teamId && o.drop.id === c.drop.id && o.rank < c.rank && !ready.has(o)));
}

// What does the automatic runner need to do right now?
//   weekly   — it is past Wednesday 3 AM ET and this week's run hasn't happened yet
//   holdsDue — some 24-hour drop window has ended and hasn't been processed yet
export function waiverPlan(state, games, now = Date.now()) {
  const weekly = (state.teams || []).length > 0 && (state.lastWeekly || 0) < wedBoundaryAtOrBefore(now);
  const ctx = waiverCtx(state, games, now);
  let holdsDue = 0;
  for (const d of ctx.drops.values()) { const rel = d + WAIVER_HOURS * HOUR; if (rel <= now && rel > ctx.cleared) holdsDue++; }
  const dueClaims = claimsForRun(state, ctx, {}, ownerMap(state)).length;
  return { weekly, holdsDue, dueClaims, run: weekly || holdsDue > 0 || dueClaims > 0 };
}
// Next moment the weekly run happens.
export const nextWeeklyRun = (now = Date.now()) => wedBoundaryAfter(now);

// ---------- Waiver processing ----------
// Claims are processed in passes: in each pass, every team (in priority order) gets ONE successful claim — its highest-ranked
// claim that is still valid. Invalid claims are marked failed with a reason. This is the "first pick, and so on" order from
// the rules without letting the top team take everything at once.
// Only claims that are DUE take part (see claimDue): a claim for someone whose 24-hour window hasn't ended waits for its own run.
// opts: { weekly } the Wednesday run · { all } commissioner: everything now, ignoring the waiting periods · { record } keep an empty run in the log
export function processWaivers(state, games, now = Date.now(), opts = {}) {
  const next = JSON.parse(JSON.stringify(state));
  const standings = computeStandings(next, games, now);
  const elim = eliminations(next, games);
  const order = priorityOrder(next, standings, games, now);
  const runId = mkId();
  const rosters = {}; // teamId -> Map(playerId -> player)
  const owned = new Map();
  for (const t of next.teams) {
    rosters[t.id] = new Map(currentRoster(next, t.id).map(p => [p.id, p]));
    for (const p of rosters[t.id].values()) owned.set(p.id, t.id);
  }
  const ctx = waiverCtx(next, games, now);
  const teamName = (id) => next.teams.find(t => t.id === id)?.name || 'another team';
  const queues = {};
  const queued = new Set();
  for (const c of claimsForRun(next, ctx, opts, owned)) { (queues[c.teamId] = queues[c.teamId] || []).push(c); queued.add(c); }
  Object.values(queues).forEach(q => q.sort((a, b) => a.rank - b.rank));

  const results = [];
  const fail = (c, reason) => { c.status = 'failed'; c.reason = reason; c.runId = runId; results.push({ claimId: c.id, teamId: c.teamId, ok: false, add: c.add, drop: c.drop, reason }); };
  // Backup claims: several claims can share one drop. Once the first of them wins, the rest are simply "not needed".
  const wonDrops = new Set();
  const skip = (c, reason) => { c.status = 'skipped'; c.reason = reason; c.runId = runId; results.push({ claimId: c.id, teamId: c.teamId, ok: false, skipped: true, add: c.add, drop: c.drop, reason }); };
  let guard = 0;
  while (Object.values(queues).some(q => q.length) && guard++ < 200) {
    for (const o of order) {
      const q = queues[o.teamId];
      while (q && q.length) {
        const c = q.shift();
        if (c.drop) {
          if (!rosters[c.teamId].has(c.drop.id) && wonDrops.has(c.teamId + ':' + c.drop.id)) { skip(c, `Not needed — you already got a higher choice in place of ${c.drop.name}`); continue; }
          if (!rosters[c.teamId].has(c.drop.id)) { fail(c, `${c.drop.name} is no longer on your roster`); continue; }
          if (c.add.pos !== c.drop.pos) { fail(c, 'Position mismatch'); continue; }
        } else if ([...rosters[c.teamId].values()].filter(p => p.pos === c.add.pos).length >= (SLOT_COUNTS[c.add.pos] || 0)) {
          fail(c, `No open ${POS_LABEL[c.add.pos]} spot on your roster (this claim drops nobody)`); continue;
        }
        if (elim[fixAbbr(c.add.team)]) { fail(c, `${c.add.name}'s team (${c.add.team}) has been eliminated`); continue; }
        if (owned.has(c.add.id)) {
          const who = owned.get(c.add.id);
          fail(c, who === '__released__' ? `${c.add.name} was just dropped — he is on waivers for 24 hours, claim him again to go after him` : `${c.add.name} went to ${teamName(who)}`);
          continue;
        }
        if (c.drop) {
          rosters[c.teamId].delete(c.drop.id);
          owned.set(c.drop.id, '__released__');
          next.rosterLog.push({ ts: now, teamId: c.teamId, type: 'drop', player: c.drop, source: 'waiver', runId });
          wonDrops.add(c.teamId + ':' + c.drop.id);
        }
        rosters[c.teamId].set(c.add.id, c.add);
        owned.set(c.add.id, c.teamId);
        next.rosterLog.push({ ts: now, teamId: c.teamId, type: 'add', player: c.add, source: 'waiver', runId });
        c.status = 'won'; c.runId = runId;
        results.push({ claimId: c.id, teamId: c.teamId, ok: true, add: c.add, drop: c.drop });
        // Backups for the same drop whose waiting period hasn't ended yet aren't needed any more either.
        for (const other of next.claims) {
          if (c.drop && other !== c && other.status === 'pending' && !queued.has(other) && other.teamId === c.teamId && other.drop && other.drop.id === c.drop.id) skip(other, `Not needed — you got ${c.add.name} in place of ${c.drop.name}`);
        }
        break; // one successful claim per team per pass
      }
    }
  }
  const won = results.filter(r => r.ok).length;
  const skipped = results.filter(r => r.skipped).length;
  const kind = opts.all ? 'all' : opts.weekly ? 'weekly' : 'drops';
  const run = { id: runId, ts: now, kind, order, results, won, failed: results.length - won - skipped, skipped };
  // The waiver clock: this run has dealt with every hold that ended before now (and, for the Wednesday run, the weekend's kickoffs).
  let cleared = now;
  if (opts.all) for (const d of ctx.drops.values()) cleared = Math.max(cleared, d + WAIVER_HOURS * HOUR);
  next.lastDue = cleared;
  if (opts.weekly || opts.all) next.lastWeekly = now;
  if (results.length || opts.record) {
    next.runs.push(run);
    const label = kind === 'drops' ? '24-hour waivers' : 'Waivers';
    next.feed.push({ ts: now, text: `${label} processed: ${won} claim${won === 1 ? '' : 's'} won, ${run.failed} failed.` });
    next.feed = next.feed.slice(-200);
  }
  return { state: next, run };
}

// Undo the most recent waiver run (only while nothing else has happened to rosters since).
export function undoLastWaiverRun(state) {
  const run = state.runs[state.runs.length - 1];
  if (!run || run.undone) return { error: 'There is no waiver run to undo.' };
  const later = state.rosterLog.some(e => e.ts > run.ts && e.runId !== run.id);
  if (later) return { error: 'Rosters have changed since that run (a trade, a free add or an edit), so it cannot be undone safely.' };
  const next = JSON.parse(JSON.stringify(state));
  next.rosterLog = next.rosterLog.filter(e => e.runId !== run.id);
  next.claims.forEach(c => { if (c.runId === run.id) { c.status = 'pending'; delete c.reason; delete c.runId; } });
  next.runs[next.runs.length - 1].undone = true;
  next.feed.push({ ts: Date.now(), text: 'The last waiver run was undone by the commissioner.' });
  return { state: next };
}

// ---------- Trades ----------
// A trade may be uneven (2 for 1), but nobody may end up with more than their spots at a position. Whoever would go over names
// who they drop as part of the trade (t.fromDrops / t.toDrops) or has dropped someone beforehand.
const sideInfo = (state, t, side) => {
  const teamId = side === 'from' ? t.fromTeamId : t.toTeamId;
  return { teamId, send: side === 'from' ? t.give : t.get, recv: side === 'from' ? t.get : t.give, drops: (side === 'from' ? t.fromDrops : t.toDrops) || [] };
};
// { RB: 1 } = "after this trade you'd have 1 more RB than you have spots for" (before any drops named in the trade is applied)
export function tradeOverflow(state, t, side) {
  const { teamId, send, recv } = sideInfo(state, t, side);
  const sendIds = new Set((send || []).map(p => p.id));
  const roster = currentRoster(state, teamId).filter(p => !sendIds.has(p.id));
  const out = {};
  for (const pos of POSITIONS) {
    const n = roster.filter(p => p.pos === pos).length + (recv || []).filter(p => p.pos === pos).length;
    if (n > SLOT_COUNTS[pos]) out[pos] = n - SLOT_COUNTS[pos];
  }
  return out;
}
// Does the roster fit once the named drops are made? Returns a message or null.
export function tradeFitError(state, t, side) {
  const { teamId, drops } = sideInfo(state, t, side);
  const name = (state.teams || []).find(x => x.id === teamId)?.name || 'This team';
  const over = tradeOverflow(state, { ...t, [side === 'from' ? 'fromDrops' : 'toDrops']: [] }, side);
  for (const pos of POSITIONS) {
    const need = over[pos] || 0;
    const have = drops.filter(p => p.pos === pos).length;
    if (have < need) return `${name} would end up with too many ${POS_LABEL[pos]}s (${SLOT_COUNTS[pos]} spot${SLOT_COUNTS[pos] === 1 ? '' : 's'}). Drop ${need - have} ${POS_LABEL[pos]}${need - have === 1 ? '' : 's'} first, or choose who is dropped as part of the trade.`;
  }
  return null;
}
export function validateTrade(state, t) {
  if (!t.fromTeamId || !t.toTeamId || t.fromTeamId === t.toTeamId) return 'Pick another team to trade with.';
  if (!t.give?.length || !t.get?.length) return 'Choose at least one player on each side.';
  const from = new Map(currentRoster(state, t.fromTeamId).map(p => [p.id, p]));
  const to = new Map(currentRoster(state, t.toTeamId).map(p => [p.id, p]));
  for (const p of t.give) if (!from.has(p.id)) return `${p.name} is no longer on the proposing team.`;
  for (const p of t.get) if (!to.has(p.id)) return `${p.name} is no longer on the other team.`;
  const moved = new Set([...t.give, ...t.get].map(p => p.id));
  for (const p of t.fromDrops || []) if (!from.has(p.id) || moved.has(p.id)) return `${p.name} can't be dropped by the proposing team in this trade.`;
  for (const p of t.toDrops || []) if (!to.has(p.id) || moved.has(p.id)) return `${p.name} can't be dropped by the other team in this trade.`;
  return null;
}

export function executeTrade(state, trade, now = Date.now()) {
  const next = JSON.parse(JSON.stringify(state));
  for (const p of trade.give) {
    next.rosterLog.push({ ts: now, teamId: trade.fromTeamId, type: 'drop', player: p, source: 'trade', tradeId: trade.id });
    next.rosterLog.push({ ts: now, teamId: trade.toTeamId, type: 'add', player: p, source: 'trade', tradeId: trade.id });
  }
  for (const p of trade.get) {
    next.rosterLog.push({ ts: now, teamId: trade.toTeamId, type: 'drop', player: p, source: 'trade', tradeId: trade.id });
    next.rosterLog.push({ ts: now, teamId: trade.fromTeamId, type: 'add', player: p, source: 'trade', tradeId: trade.id });
  }
  // Players dropped as part of the trade go on 24-hour waivers like any other drop.
  for (const p of trade.fromDrops || []) next.rosterLog.push({ ts: now, teamId: trade.fromTeamId, type: 'drop', player: p, source: 'tradedrop', tradeId: trade.id });
  for (const p of trade.toDrops || []) next.rosterLog.push({ ts: now, teamId: trade.toTeamId, type: 'drop', player: p, source: 'tradedrop', tradeId: trade.id });
  const moved = new Set([...trade.give, ...trade.get].map(p => p.id));
  next.trades.forEach(t => {
    if (t.id !== trade.id && t.status === 'pending' && [...t.give, ...t.get].some(p => moved.has(p.id))) { t.status = 'void'; t.resolvedAt = now; }
  });
  // (A pending claim that depended on a player who just moved is checked again at waiver time and marked failed.)
  return next;
}

// Trades are open right after the last game of a round, until the next round's first kickoff.
export function tradeWindow(state, games, now = Date.now()) {
  const mode = state.config?.tradeWindow || 'auto';
  if (mode === 'open') return { open: true, reason: 'The commissioner opened the trade window.' };
  if (mode === 'closed') return { open: false, reason: 'The commissioner closed the trade window.' };
  const rounds = (state.config?.rounds || []).slice().sort((a, b) => a.start.localeCompare(b.start));
  const byRound = {};
  Object.values(games || {}).forEach(g => { (byRound[g.round] = byRound[g.round] || []).push(g); });
  const firstKick = (r) => Math.min(...(byRound[r.id] || []).map(g => Date.parse(g.kickoff)).filter(Boolean));
  let current = null;
  for (const r of rounds) { const fk = firstKick(r); if (isFinite(fk) && fk <= now) current = r; }
  if (!current) return { open: true, reason: 'No games have kicked off yet.' };
  const gs = byRound[current.id] || [];
  const allFinal = gs.length > 0 && gs.every(g => g.state === 'post');
  const idx = rounds.findIndex(r => r.id === current.id);
  if (!allFinal) return { open: false, reason: `Closed while ${current.label} games are being played. Opens after the last game.` };
  if (idx === rounds.length - 1) return { open: false, reason: 'The final round is complete.' };
  return { open: true, reason: `${current.label} is complete — open until ${rounds[idx + 1].label} kicks off.` };
}

// ---------- Trade block ----------
// Listings whose player is still on that team's roster (anything else is stale and hidden / pruned).
export function activeBait(state) {
  return (state.bait || []).filter(b => (rosterAt(state, b.teamId) || []).some(p => p.id === b.player.id));
}

// ---------- Misc ----------
export const sanitizeState = (state) => ({
  ...state,
  teams: (state.teams || []).map(({ pinHash, ...t }) => ({ ...t, hasPin: !!pinHash })),
});

export const fmtPts = (n) => (Math.round(Number(n || 0) * 10) / 10).toString();
