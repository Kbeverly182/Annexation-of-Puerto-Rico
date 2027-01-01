import { createClient } from '@vercel/kv';
import crypto from 'node:crypto';
import * as B from '../src/lib/champCore.js';

// Boxes of Beef (Championship Week) API.
//   GET  /api/champ              -> { state (PINs stripped), games, rev }   (also refreshes live scores when a game is on)
//   GET  /api/champ?rev=1        -> { rev }                                   (tiny poll; also refreshes live scores)
//   POST /api/champ { action,… } -> join / login / pick squares / admin tools
// Admin actions use the site's shared admin PIN (the same one as the pools and the Jones League).
// Scores refresh "lazily": whenever someone has the page open during a game window, the server checks ESPN at
// most every ~25 seconds. No cron job is needed.
export const config = { maxDuration: 30 };

// Works with the env vars Vercel's Upstash Redis integration creates (KV_REST_API_*), or Upstash's own names.
const kv = createClient({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };

// Two separate pools share this code: the real one ('live') and a practice one ('beta', /#/boxes-of-beef/beta) with its own data.
const poolOf = (v) => (v === 'beta' ? 'beta' : 'live');
const keys = (pool) => { const P = pool === 'beta' ? `${B.POOL_KEY}beta` : B.POOL_KEY; return { state: `boxes:${P}:state`, games: `boxes:${P}:games`, rev: `boxes:${P}:rev`, lock: `boxes:${P}:lock`, syncAt: `boxes:${P}:syncAt`, syncLock: `boxes:${P}:syncLock`, fix: `boxes:${P}:fix`, snaps: `boxes:${P}:snaps`, snap: (id) => `boxes:${P}:snap:${id}` }; };
const ADMIN_KEY = 'admin-config'; // the site-wide admin PIN hash, shared with the other pools
const bump = (K) => kv.set(K.rev, Date.now().toString(36));
const hashPin = (id, pin) => crypto.createHash('sha256').update(`boxes:${id}:${pin}`).digest('hex');
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const mkId = () => crypto.randomBytes(5).toString('hex');

async function withLock(K, fn) {
  for (let i = 0; i < 20; i++) {
    const got = await kv.set(K.lock, '1', { nx: true, ex: 15 });
    if (got) { try { return await fn(); } finally { await kv.del(K.lock); } }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Busy — try again in a moment.');
}

async function loadState(pool) {
  const K = keys(pool);
  const s = (await kv.get(K.state)) || B.initialState(pool);
  // forward-compat: make sure all expected fields exist
  const base = B.initialState(pool);
  s.config = { ...base.config, ...(s.config || {}), games: (s.config?.games && s.config.games.length) ? s.config.games : base.config.games };
  if ((s.config.capV || 0) < 2) { s.config.squaresPerEntry = 5; s.config.capV = 2; } // 5 boxes per person to start; admin can change it (0 = unlimited)
  if (!s.config.feeV) { s.config.siteFeePerGame = 30; s.config.feeV = 1; } // site fee became $30 per game (a stored $25 from the first draft is replaced once)
  s.config.games = s.config.games.map((g, i) => (g.mode ? g : { ...g, mode: i === 0 ? 'minute' : 'change', ...(g.tbd ? { short: i === 0 ? 'Game 1' : 'Game 2' } : {}) })); // game 1 = minute pool, game 2 = score-change pool
  s.entries = s.entries || [];
  if (!s.config.boxPayV) { // payment became per box: anyone previously marked paid is treated as paid for the boxes they hold now
    s.config.boxPayV = 1;
    for (const e of s.entries) { if (e.paid && e.paidAmount == null) e.paidAmount = B.squaresOf(s, e.id).length * s.config.entryFee; delete e.paid; }
  }
  for (const e of s.entries) if (e.paidAmount == null) e.paidAmount = 0;
  if (!Array.isArray(s.squares) || s.squares.length !== 100) s.squares = Array(100).fill(null);
  return s;
}

async function requireAdmin(body) {
  const cfg = await kv.get(ADMIN_KEY);
  if (!cfg?.pinHash || body.adminHash !== cfg.pinHash) bad('Admin PIN required.', 403);
}
function requireEntry(state, body) {
  const e = state.entries.find(x => x.id === body.entryId);
  if (!e) bad('Unknown entry.');
  if (!e.pinHash) bad('This entry has no PIN yet — log in with your name first.', 403);
  if (!body.pin || hashPin(e.id, String(body.pin)) !== e.pinHash) bad('Wrong PIN.', 403);
  return e;
}
const okPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));

// ---------- ESPN score sync ----------
const FIX = { WSH: 'WAS', JAC: 'JAX', LA: 'LAR' };
const fixAbbr = (a) => FIX[a] || a;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (grade-a-beef-pools)', Accept: 'application/json' };
const etDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');

async function getBoard(date) {
  const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?limit=100&dates=${date}`, { headers: HEADERS });
  if (!r.ok) throw new Error(`ESPN ${r.status}`);
  return r.json();
}

// ESPN's play-by-play -> the score at each of the 60 game-minute marks (Q1 14:00 ... Q4 0:00). A mark is only filled in once the
// game clock has actually reached it. Score at a mark = the score after the last play that started at or before it.
const clockSec = (c) => { const m = String(c || '').match(/^(\d+):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
async function getPlays(eventId) {
  const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${eventId}`, { headers: HEADERS });
  if (!r.ok) throw new Error(`ESPN summary ${r.status}`);
  const j = await r.json();
  let raw = Array.isArray(j.plays) ? j.plays : [];
  if (!raw.length && j.drives) raw = [...(j.drives.previous || []).flatMap(d => d.plays || []), ...(j.drives.current?.plays || [])];
  return raw.map(p => ({ period: Number(p.period?.number ?? p.period) || 0, sec: clockSec(p.clock?.displayValue ?? p.clock), clock: String(p.clock?.displayValue ?? p.clock ?? ''), away: Number(p.awayScore), home: Number(p.homeScore) }))
    .filter(p => p.period >= 1 && p.sec != null && Number.isFinite(p.away) && Number.isFinite(p.home));
}
// Score-change pool: every time the score changes after a play, that's one payout for the box matching the NEW score.
// Scores only go up, so if the score drops back to an earlier one (a touchdown that gets overturned) the last change is taken back.
export function changesFromPlays(plays) {
  const ordered = plays.map((p, i) => ({ p, i })).sort((x, y) => (x.p.period * 10000 + (900 - x.p.sec)) - (y.p.period * 10000 + (900 - y.p.sec)) || x.i - y.i).map(x => x.p);
  const stack = [];
  let cur = [0, 0];
  for (const p of ordered) {
    if (p.away === cur[0] && p.home === cur[1]) continue;
    const prev = stack.length >= 2 ? stack[stack.length - 2] : { a: 0, h: 0 };
    if (stack.length && p.away === prev.a && p.home === prev.h) { stack.pop(); cur = [p.away, p.home]; continue; } // overturned
    if (p.away + p.home < cur[0] + cur[1]) continue; // a score can't go down for any other reason — ignore the odd data point
    stack.push({ a: p.away, h: p.home, p: p.period, c: p.clock });
    cur = [p.away, p.home];
  }
  return stack;
}
export function marksFromPlays(plays, rec) {
  const marks = Array(B.MINUTES).fill(null);
  const curSec = clockSec(rec.clock);
  for (let idx = 0; idx < B.MINUTES; idx++) {
    const per = B.markPeriod(idx), T = B.markMinute(idx) * 60;
    const reached = rec.state === 'post' || (rec.state === 'in' && (per < rec.period || (per === rec.period && curSec != null && curSec <= T)));
    if (!reached) continue;
    let best = null, bestKey = -1;
    for (const p of plays) {
      if (p.period > per || (p.period === per && p.sec < T)) continue;
      const key = p.period * 10000 + (900 - p.sec);
      if (key >= bestKey) { best = p; bestKey = key; }
    }
    marks[idx] = best ? [best.away, best.home] : [0, 0];
  }
  // end-of-quarter marks can always be rebuilt from ESPN's quarter-by-quarter line score
  const la = rec.away?.lines || [], lh = rec.home?.lines || [];
  for (let per = 1; per <= 4; per++) {
    const idx = B.markIndex(per, 0);
    if (marks[idx] || la.length < per || lh.length < per) continue;
    const reached = rec.state === 'post' || (rec.state === 'in' && per < rec.period) ;
    if (reached) marks[idx] = [la.slice(0, per).reduce((x, y) => x + y, 0), lh.slice(0, per).reduce((x, y) => x + y, 0)];
  }
  return marks;
}

export async function syncScores(state, K, force = false) {
  const games = (await kv.get(K.games)) || {};
  const now = Date.now();
  const live = state.config.games.some(g => {
    const gs = games[g.id]; const ko = Date.parse(g.kickoff);
    return !(gs && gs.state === 'post') && now >= ko - 20 * 60e3 && now <= ko + 48 * 3600e3;
  });
  if (!force && !live) return games;
  const last = await kv.get(K.syncAt);
  if (!force && last && now - Number(last) < 25000) return games;
  const got = await kv.set(K.syncLock, '1', { nx: true, ex: 15 });
  if (!got) return games;
  try {
    const dates = [...new Set(state.config.games.map(g => etDate(g.kickoff)))];
    const events = [];
    for (const d of dates) {
      const j = await getBoard(d);
      events.push(...(j.events || []));
    }
    let changed = false;
    for (const g of state.config.games) {
      if (games[g.id]?.manual) continue;
      const ev = events.find(e => {
        const cs = e.competitions?.[0]?.competitors || [];
        const ab = cs.map(c => fixAbbr(c.team?.abbreviation));
        return ab.includes(g.home) && ab.includes(g.away);
      });
      if (!ev) continue;
      const comp = ev.competitions[0];
      const side = (ha) => {
        const c = comp.competitors.find(x => x.homeAway === ha) || {};
        return { score: Number(c.score) || 0, lines: (c.linescores || []).map(l => Number(l.value) || 0) };
      };
      const st = ev.status || comp.status || {};
      const rec = {
        state: st.type?.state || 'pre', status: st.type?.name || '', period: st.period || 0, clock: st.displayClock || '',
        away: side('away'), home: side('home'), updatedAt: now,
      };
      rec.eventId = ev.id;
      const prev = games[g.id];
      if (rec.state === 'pre') { rec.marks = []; rec.changes = []; }
      else if (prev?.state === 'post' && rec.state === 'post' && (prev.marks || []).filter(Boolean).length === B.MINUTES && Array.isArray(prev.changes)) { rec.marks = prev.marks; rec.changes = prev.changes; }
      else {
        try { const plays = await getPlays(ev.id); rec.marks = marksFromPlays(plays, rec); rec.changes = changesFromPlays(plays); }
        catch (e) { console.error('[api/champ plays]', e && (e.message || e)); rec.marks = prev?.marks || marksFromPlays([], rec); rec.changes = prev?.changes || []; }
      }
      const before = JSON.stringify({ ...games[g.id], updatedAt: 0 });
      if (before !== JSON.stringify({ ...rec, updatedAt: 0 })) changed = true;
      games[g.id] = rec;
    }
    await kv.set(K.games, games);
    await kv.set(K.syncAt, String(now));
    if (changed) await bump(K);
  } catch (e) {
    console.error('[api/champ sync]', e && (e.message || e));
  } finally { await kv.del(K.syncLock); }
  return games;
}

// ESPN events -> the game records this pool stores. `short` is the little label on the game tabs; `tag` (e.g. "AFC Championship") comes from ESPN's notes when it has them.
function eventsToGames(json) {
  return (json.events || []).map(ev => {
    const comp = ev.competitions?.[0] || {};
    const cs = comp.competitors || [];
    const h = cs.find(c => c.homeAway === 'home'); const a = cs.find(c => c.homeAway === 'away');
    if (!h || !a) return null;
    const home = fixAbbr(h.team?.abbreviation); const away = fixAbbr(a.team?.abbreviation);
    const homeName = h.team?.shortDisplayName || h.team?.name || home; const awayName = a.team?.shortDisplayName || a.team?.name || away;
    const d = new Date(ev.date);
    const tag = String(comp.notes?.[0]?.headline || '').replace(/\s*game\s*$/i, '').trim();
    const conf = (tag.match(/\b(AFC|NFC)\b/) || [])[1];
    const when = `${d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')} · ${d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} ET`;
    const matchup = `${awayName} @ ${homeName}`;
    return { id: `${away}-${home}`.toLowerCase(), away, home, awayName, homeName, kickoff: ev.date, label: tag ? `${tag}: ${matchup}` : matchup, short: `${conf ? conf + ' · ' : ''}${away} @ ${home}`, when };
  }).filter(Boolean);
}

// Game 1 (first kickoff) is the MINUTE pool, game 2 is the SCORE-CHANGE pool. With a single game (practice only) the same game is played twice, once each way.
function assignModes(list, allowDuplicate) {
  const g = [...list].sort((x, y) => Date.parse(x.kickoff) - Date.parse(y.kickoff));
  if (g.length === 1 && allowDuplicate) g.push({ ...g[0], id: g[0].id + '-sc' });
  return g.map((x, i) => ({ ...x, mode: i === 0 ? 'minute' : 'change' }));
}

// commissioner corrections to individual minute marks ride along on each game record
const withFix = (games, fix) => { const out = { ...(games || {}) }; for (const [gid, f] of Object.entries(fix || {})) { if (out[gid] && Object.keys(f || {}).length) out[gid] = { ...out[gid], fix: f }; else if (Object.keys(f || {}).length) out[gid] = { state: 'pre', away: { score: 0, lines: [] }, home: { score: 0, lines: [] }, marks: [], fix: f }; } return out; };

// ---------- actions ----------
const actions = {
  async join({ state, body }) {
    if (state.config.joinOpen === false || state.config.locked) bad('Entries are closed.');
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) bad('Enter your full name.');
    if (name.split(/\s+/).filter(Boolean).length < 2) bad('Enter your real first and last name.');
    const email = String(body.email || '').trim().slice(0, 100);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) bad('Enter a valid email address.');
    if (!okPin(body.pin)) bad('PIN must be 4–8 digits.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered. If it’s you, use “I already entered”.');
    const e = { id: mkId(), name, email, paidAmount: 0, createdAt: Date.now() };
    e.pinHash = hashPin(e.id, String(body.pin));
    state.entries.push(e);
    return { state, data: { ok: true, entryId: e.id } };
  },
  async login({ state, body }) {
    const e = state.entries.find(x => norm(x.name) === norm(body.name));
    if (!e) bad('No entry with that name. Check the spelling, or join below.');
    if (!okPin(body.pin)) bad('PIN must be 4–8 digits.');
    if (!e.pinHash) { e.pinHash = hashPin(e.id, String(body.pin)); return { state, data: { ok: true, entryId: e.id, newPin: true } }; }
    if (hashPin(e.id, String(body.pin)) !== e.pinHash) bad('Wrong PIN.', 403);
    return { data: { ok: true, entryId: e.id } };
  },
  async claimSquare({ state, body }) {
    const e = requireEntry(state, body);
    if (!B.picksOpen(state)) bad('Squares are locked.');
    const sq = Number(body.square);
    if (!Number.isInteger(sq) || sq < 0 || sq > 99) bad('Not a valid square.');
    if (state.squares[sq]) bad('Someone already has that square.');
    const have = B.squaresOf(state, e.id).length;
    const cap = B.squareCap(state);
    if (cap && have >= cap) bad(`You can only have ${cap} squares. Tap one of yours to give it back first.`);
    state.squares[sq] = e.id;
    return { state, data: { ok: true } };
  },
  async releaseSquare({ state, body }) {
    const e = requireEntry(state, body);
    if (!B.picksOpen(state)) bad('Squares are locked.');
    const sq = Number(body.square);
    if (state.squares[sq] !== e.id) bad('That is not your square.');
    state.squares[sq] = null;
    return { state, data: { ok: true } };
  },

  // ----- admin -----
  async adminConfig({ state, body }) {
    await requireAdmin(body);
    const p = body.patch || {};
    const c = state.config;
    if (p.squaresPerEntry != null) { const n = Math.floor(Number(p.squaresPerEntry)); if (!(n >= 0 && n <= 100)) bad('Boxes per person: 0 (unlimited) to 100.'); c.squaresPerEntry = n; }
    if (p.joinOpen != null) c.joinOpen = !!p.joinOpen;
    if (p.payInfo != null) c.payInfo = String(p.payInfo).trim().slice(0, 300);
    if (p.siteFeePerGame != null) { const f = Number(p.siteFeePerGame); if (!(f >= 0 && f <= 1000)) bad('Site fee per game: $0 to $1000.'); c.siteFeePerGame = f; }
    return { state, data: { ok: true } };
  },
  async adminAddEntry({ state, body }) {
    await requireAdmin(body);
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) bad('Enter a name.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered.');
    state.entries.push({ id: mkId(), name, paidAmount: 0, createdAt: Date.now() }); // no PIN: they set one the first time they log in
    return { state, data: { ok: true } };
  },
  // Emails are private; only the admin can see them.
  async adminEntries({ state, body }) {
    await requireAdmin(body);
    return { data: { ok: true, entries: state.entries.map(e => ({ id: e.id, email: e.email || '' })) } };
  },
  async adminSetPaid({ state, body }) {
    await requireAdmin(body);
    const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.');
    const owed = B.squaresOf(state, e.id).length * state.config.entryFee;
    if (body.amount != null) { const a = Number(body.amount); if (!(a >= 0 && a <= 100000)) bad('Enter an amount in dollars.'); e.paidAmount = a; }
    else e.paidAmount = body.paid ? owed : 0; // "paid in full" for the boxes they hold right now
    return { state, data: { ok: true } };
  },
  async adminResetPin({ state, body }) {
    await requireAdmin(body);
    const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.');
    delete e.pinHash;
    return { state, data: { ok: true } };
  },
  async adminRemoveEntry({ state, body }) {
    await requireAdmin(body);
    if (!state.entries.some(x => x.id === body.entryId)) bad('Unknown entry.');
    state.entries = state.entries.filter(x => x.id !== body.entryId);
    state.squares = state.squares.map(id => (id === body.entryId ? null : id));
    return { state, data: { ok: true } };
  },
  async adminAssign({ state, body }) {
    await requireAdmin(body);
    const sq = Number(body.square);
    if (!Number.isInteger(sq) || sq < 0 || sq > 99) bad('Not a valid square.');
    if (body.entryId) { if (!state.entries.some(x => x.id === body.entryId)) bad('Unknown entry.'); state.squares[sq] = body.entryId; } else state.squares[sq] = null;
    return { state, data: { ok: true } };
  },
  // PRACTICE POOL ONLY: add pretend people (each with `boxes` random open squares) so the grid fills up for a test run.
  async adminAddTestPeople({ state, body, pool }) {
    await requireAdmin(body);
    if (pool !== 'beta') bad('Test people can only be added to the practice pool.');
    if (state.axes || state.config.locked) bad('Picking is closed — reset the practice pool first if you want to add test people.');
    const count = Math.floor(Number(body.count)), boxes = Math.floor(Number(body.boxes));
    if (!(count >= 1 && count <= 50) || !(boxes >= 1 && boxes <= 20)) bad('Use 1–50 people and 1–20 boxes each.');
    const FIRST = ['Alex','Blake','Casey','Drew','Evan','Frank','Gina','Hank','Ivy','Jack','Kara','Liam','Maya','Nate','Olive','Pete','Quinn','Rosa','Sam','Tina','Uma','Vic','Wes','Xena','Yuri','Zack'];
    const LAST = ['Adams','Baker','Clark','Davis','Evans','Foster','Grant','Hayes','Jones','Kelly','Lopez','Moore','Nolan','Owens','Price','Reyes','Stone','Turner','Vance','Wells'];
    const empty = state.squares.map((id, i) => (id ? -1 : i)).filter(i => i >= 0);
    if (empty.length < count * boxes) bad(`Only ${empty.length} open squares are left — not enough for ${count} people × ${boxes} boxes.`);
    for (let i = empty.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [empty[i], empty[j]] = [empty[j], empty[i]]; }
    const used = new Set(state.entries.map(e => norm(e.name)));
    let made = 0, k = 0;
    while (made < count) {
      const name = `${FIRST[k % FIRST.length]} ${LAST[(Math.floor(k / FIRST.length) * 7 + k) % LAST.length]}`; k++;
      if (k > 2000) bad('Could not make enough unique test names.');
      if (used.has(norm(name))) continue;
      used.add(norm(name));
      const e = { id: mkId(), name, paidAmount: 0, createdAt: Date.now(), test: true }; // no PIN
      state.entries.push(e);
      for (let b = 0; b < boxes; b++) state.squares[empty.pop()] = e.id;
      made++;
    }
    return { state, data: { ok: true, added: made } };
  },
  // Hand every empty square out at random, as evenly as possible (people with the fewest squares first).
  async adminFillRandom({ state, body }) {
    await requireAdmin(body);
    if (!state.entries.length) bad('There are no entries yet.');
    const empty = state.squares.map((id, i) => (id ? -1 : i)).filter(i => i >= 0);
    for (let i = empty.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [empty[i], empty[j]] = [empty[j], empty[i]]; }
    const counts = Object.fromEntries(state.entries.map(e => [e.id, B.squaresOf(state, e.id).length]));
    for (const sq of empty) {
      const min = Math.min(...Object.values(counts));
      const pool = state.entries.filter(e => counts[e.id] === min);
      const e = pool[Math.floor(Math.random() * pool.length)];
      state.squares[sq] = e.id; counts[e.id]++;
    }
    return { state, data: { ok: true, filled: empty.length } };
  },
  // Step 1: locks picking and draws the 0–9 digits in secret (a separate draw for each game). Browsers can't see them yet.
  async adminDraw({ state, body }) {
    await requireAdmin(body);
    if (state.config.games.some(g => g.tbd)) bad('The championship matchups aren’t loaded yet. Use Admin → “Championship games” → Load games from ESPN first (after the Jan 24 games), then lock & draw.');
    if (state.config.revealed) bad('The numbers are already revealed — unlock first if you really need to redraw.');
    if (state.axes && !body.redraw) bad('Numbers are already drawn.');
    state.axes = B.drawAxes(state.config.games);
    state.config.locked = true;
    return { state, data: { ok: true } };
  },
  // Step 2: shows the numbers to everyone.
  async adminReveal({ state, body }) {
    await requireAdmin(body);
    if (!state.axes) bad('Lock picking and draw the numbers first.');
    state.config.revealed = true;
    return { state, data: { ok: true } };
  },
  // ----- real pool: load the two championship games from ESPN (after the divisional round decides the matchups) -----
  async adminLoadGames({ state, body, K }) {
    await requireAdmin(body);
    if (state.axes) bad('The numbers are already drawn. Unlock first if you really need to change the games.');
    const date = String(body.date || '20270131').replace(/-/g, '');
    if (!/^\d{8}$/.test(date)) bad('Enter the game date as YYYYMMDD.');
    let json;
    try { json = await getBoard(date); } catch (e) { bad(`Could not reach ESPN (${(e && e.message) || e}). Try again in a minute.`, 502); }
    const evs = eventsToGames(json).sort((x, y) => Date.parse(x.kickoff) - Date.parse(y.kickoff));
    if (!evs.length) bad('ESPN has no games listed for that date yet. The matchups are set once the divisional round (Jan 23–24) is over — try again then.');
    if (evs.length !== 2 && !body.force) bad(`ESPN lists ${evs.length} games on that date, not 2. Check the date, or press “Load anyway” if that’s right.`);
    state.config.games = assignModes(evs, false);
    await kv.set(K.games, {}); await kv.set(K.fix, {});
    return { state, data: { ok: true, games: state.config.games.map(g => `${g.mode === 'minute' ? 'Minute pool' : 'Score-change pool'}: ${g.label}`) } };
  },
  // ----- beta pool only: practice games -----
  // Picks 2 random games from ESPN's schedule for a date (YYYYMMDD) so the practice pool can be played on any game day.
  async adminPickGames({ state, body, pool, K }) {
    await requireAdmin(body);
    if (pool !== 'beta') bad('Only the beta pool can change its games.');
    const date = String(body.date || '').replace(/-/g, '');
    if (!/^\d{8}$/.test(date)) bad('Enter the game date as YYYYMMDD.');
    let json;
    try { json = await getBoard(date); } catch (e) { bad(`Could not reach ESPN (${(e && e.message) || e}). Try again in a minute.`, 502); }
    const evs = eventsToGames(json);
    if (!evs.length) bad('ESPN has no games on that date.');
    // Prefer games that haven't kicked off yet (at least ~10 minutes away) so squares can still be picked; fall back to all games.
    const upcoming = evs.filter(g => Date.parse(g.kickoff) > Date.now() + 10 * 60000);
    if (upcoming.length >= 2) evs.splice(0, evs.length, ...upcoming);
    for (let i = evs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [evs[i], evs[j]] = [evs[j], evs[i]]; }
    // Optional: name one team (JAX, Jaguars ...) to play just THAT game both ways (minute pool and score-change pool).
    const want = String(body.team || '').trim().toLowerCase();
    let chosen = evs.slice(0, 2);
    if (want) {
      const hit = evs.find(g => [g.away, g.home, g.label].some(x => String(x || '').toLowerCase().includes(want)));
      if (!hit) bad(`No game on that date matches "${body.team}".`);
      chosen = [hit];
    }
    const picks = assignModes(chosen, true);
    state.config.games = picks;
    state.axes = null; state.config.locked = false; state.config.revealed = false;
    await kv.set(K.games, {}); await kv.set(K.fix, {});
    return { state, data: { ok: true, games: picks.map(g => g.label) } };
  },
  // Wipe the practice pool's entries, squares and numbers (keeps its games) so you can run another practice round.
  async adminResetBeta({ state, body, pool, K }) {
    await requireAdmin(body);
    if (pool !== 'beta') bad('Only the beta pool can be reset.');
    state.entries = []; state.squares = Array(100).fill(null); state.axes = null; state.config.locked = false; state.config.revealed = false; state.config.joinOpen = true;
    await kv.set(K.games, {}); await kv.set(K.fix, {});
    return { state, data: { ok: true } };
  },
  async adminListBackups({ body, K }) {
    await requireAdmin(body);
    const list = (await kv.lrange(K.snaps, 0, 119)) || [];
    return { data: { ok: true, backups: list } };
  },
  async adminExportBackup({ state, body, K }) {
    await requireAdmin(body);
    return { data: { ok: true, backup: { kind: 'boxes-of-beef-backup', version: 1, exportedAt: new Date().toISOString(), state, games: (await kv.get(K.games)) || {} } } };
  },
  async adminRestoreBackup({ state, body, K }) {
    await requireAdmin(body);
    const st = await kv.get(K.snap(String(body.id || '')));
    if (!validState(st)) bad('That backup is no longer available.', 404);
    return { state: st, data: { ok: true } };
  },
  async adminRestoreFile({ state, body, K }) {
    await requireAdmin(body);
    const st = body.backup?.kind === 'boxes-of-beef-backup' ? body.backup.state : null;
    if (!validState(st)) bad('That file is not a backup from this site.');
    return { state: st, data: { ok: true } };
  },
  async adminUnlock({ state, body }) {
    await requireAdmin(body);
    state.axes = null; state.config.locked = false; state.config.revealed = false;
    return { state, data: { ok: true } };
  },
};

// ---- backups: every change saves the state it replaced, so any moment can be brought back ----
const SNAP_KEEP = 300;
async function snapshot(K, beforeJson, body, stateAfterRef) {
  try {
    const st = JSON.parse(beforeJson);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const who = body.action && String(body.action).startsWith('admin') ? 'Admin' : (st.entries || []).find(e => e.id === body.entryId)?.name || (body.name || '');
    const meta = { id, t: Date.now(), action: body.action || '', who, boxes: (st.squares || []).filter(Boolean).length, entries: (st.entries || []).length };
    await kv.set(K.snap(id), st, { ex: 60 * 86400 });
    await kv.lpush(K.snaps, meta);
    await kv.ltrim(K.snaps, 0, SNAP_KEEP - 1);
  } catch (e) { console.error('[api/champ] snapshot failed', e && e.message); } // never block a pick because a backup failed
}
const validState = (st) => st && typeof st === 'object' && Array.isArray(st.squares) && st.squares.length === 100 && Array.isArray(st.entries) && st.config && typeof st.config === 'object';

// Safety net: if the first game has kicked off and nobody locked/drew the numbers, do it now so the games can be scored.
async function ensureDrawn(state, pool) {
  const K = keys(pool);
  if (state.axes || state.config.games.some(g => g.tbd) || Date.now() < B.firstKickoff(state)) return; // placeholder games (matchups not loaded yet) never trigger the automatic draw
  await withLock(K, async () => {
    const s = await loadState(pool);
    if (s.axes) { Object.assign(state, s); return; }
    s.axes = B.drawAxes(s.config.games);
    s.config.locked = true; s.config.revealed = true;
    await kv.set(K.state, s); await bump(K);
    Object.assign(state, s);
  });
}

// end-of-quarter marks from quarter-by-quarter points (used when the commissioner types the score in by hand)
function lineMarks(la, lh, st, period) {
  const marks = Array(B.MINUTES).fill(null);
  for (let per = 1; per <= 4; per++) {
    if (la.length < per || lh.length < per) continue;
    if (st === 'post' || (st === 'in' && per < period)) marks[B.markIndex(per, 0)] = [la.slice(0, per).reduce((x, y) => x + y, 0), lh.slice(0, per).reduce((x, y) => x + y, 0)];
  }
  return marks;
}

// score override, if ESPN misbehaves: body { gameId, state:'pre'|'in'|'post', period, away:[q1..q5], home:[q1..q5] }  (blank/undefined = not played)
async function adminSetScore(body, pool) {
  await requireAdmin(body);
  const K = keys(pool);
  const games = (await kv.get(K.games)) || {};
  const g = (await loadState(pool)).config.games.find(x => x.id === body.gameId);
  if (!g) bad('Unknown game.');
  if (body.clear) { delete games[g.id]; await kv.set(K.games, games); await bump(K); return { ok: true }; }
  const side = (arr) => { const lines = (arr || []).map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 8); return { lines, score: lines.reduce((s, x) => s + x, 0) }; };
  const st = ['pre', 'in', 'post'].includes(body.state) ? body.state : 'in';
  games[g.id] = { state: st, status: '', period: Math.max(0, Math.min(8, Math.floor(Number(body.period) || 0))), clock: '', away: side(body.away), home: side(body.home), manual: true, marks: lineMarks(side(body.away).lines, side(body.home).lines, st, Math.max(0, Math.min(8, Math.floor(Number(body.period) || 0)))), updatedAt: Date.now() };
  await kv.set(K.games, games); await bump(K);
  return { ok: true };
}

// correct (or remove the correction of) one minute mark: body { gameId, period:1-4, minute:0-14, away, home } or { gameId, period, minute, clear:true }
async function adminSetMark(body, pool) {
  await requireAdmin(body);
  const K = keys(pool);
  const g = (await loadState(pool)).config.games.find(x => x.id === body.gameId);
  if (!g) bad('Unknown game.');
  const period = Math.floor(Number(body.period)), minute = Math.floor(Number(body.minute));
  if (!(period >= 1 && period <= 4) || !(minute >= 0 && minute <= 14)) bad('Pick a quarter (1–4) and a minute (14 down to 0).');
  const idx = B.markIndex(period, minute);
  const fix = (await kv.get(K.fix)) || {};
  const f = { ...(fix[g.id] || {}) };
  if (body.clear) delete f[idx];
  else {
    const a = Number(body.away), h = Number(body.home);
    if (!(Number.isInteger(a) && a >= 0 && a < 200 && Number.isInteger(h) && h >= 0 && h < 200)) bad('Enter both scores as whole numbers.');
    f[idx] = [a, h];
  }
  fix[g.id] = f;
  await kv.set(K.fix, fix); await bump(K);
  return { ok: true };
}

// correct the score-change list of one game: body { gameId, op:'remove'|'add'|'restore', away, home }
//   remove  = ignore the change that made the score away–home;  add = a change ESPN missed;  restore = undo either of those for that score
async function adminSetChange(body, pool) {
  await requireAdmin(body);
  const K = keys(pool);
  const g = (await loadState(pool)).config.games.find(x => x.id === body.gameId);
  if (!g) bad('Unknown game.');
  const a = Number(body.away), h = Number(body.home);
  if (!(Number.isInteger(a) && a >= 0 && a < 200 && Number.isInteger(h) && h >= 0 && h < 200)) bad('Enter both scores as whole numbers.');
  if (!(a + h > 0)) bad('0–0 isn’t a score change.');
  const all = (await kv.get(K.fix)) || {};
  const f = { ...(all[g.id] || {}) };
  const chg = { add: [...(f.chg?.add || [])], remove: [...(f.chg?.remove || [])] };
  const key = `${a}-${h}`;
  chg.add = chg.add.filter(x => `${x[0]}-${x[1]}` !== key);
  chg.remove = chg.remove.filter(x => x !== key);
  if (body.op === 'remove') chg.remove.push(key);
  else if (body.op === 'add') chg.add.push([a, h]);
  else if (body.op !== 'restore') bad('Unknown change.');
  if (chg.add.length || chg.remove.length) f.chg = chg; else delete f.chg;
  all[g.id] = f;
  await kv.set(K.fix, all); await bump(K);
  return { ok: true };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const pool = poolOf(req.query?.pool);
      const K = keys(pool);
      const state = await loadState(pool);
      await ensureDrawn(state, pool);
      const games = withFix(await syncScores(state, K, false), await kv.get(K.fix));
      const rev = await kv.get(K.rev);
      if (req.query?.rev) return res.status(200).json({ rev: rev == null ? null : String(rev) });
      return res.status(200).json({ state: B.sanitizeState(state, Date.now()), games, rev: rev == null ? null : String(rev), serverNow: Date.now() });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', ['GET', 'POST']); return res.status(405).end('Method Not Allowed'); }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const pool = poolOf(body.pool);
    const K = keys(pool);
    if (body.action === 'adminCheck') { try { await requireAdmin(body); return res.status(200).json({ ok: true }); } catch (e) { return res.status(200).json({ ok: false }); } }
    if (body.action === 'adminSetChange') return res.status(200).json(await adminSetChange(body, pool));
    if (body.action === 'adminSetMark') return res.status(200).json(await adminSetMark(body, pool));
    if (body.action === 'adminSetScore') return res.status(200).json(await adminSetScore(body, pool));
    if (body.action === 'adminSync') { await requireAdmin(body); const state = await loadState(pool); await syncScores(state, K, true); return res.status(200).json({ ok: true }); }
    const fn = actions[body.action];
    if (!fn) return res.status(400).json({ ok: false, error: 'Unknown action.' });
    const out = await withLock(K, async () => {
      const state = await loadState(pool);
      const before = JSON.stringify(state);
      const result = await fn({ state, body, pool, K });
      if (result.state) {
        const after = JSON.stringify(result.state);
        if (after !== before) {
          // Safety guard: refuse a change that would wipe out most of the picked boxes (restores and practice resets are exempt).
          const filled = (s) => (s.squares || []).filter(Boolean).length;
          const was = filled(JSON.parse(before)); const now = filled(result.state);
          if (!['adminRestoreBackup', 'adminRestoreFile', 'adminResetBeta'].includes(body.action) && was >= 8 && now < was * 0.5 && !(body.action === 'adminRemoveEntry' && body.force)) {
            bad(`Blocked: that would remove ${was - now} of the ${was} picked boxes. If you really mean it, use Admin → Backups to take a backup first, then remove people one at a time.`, 409);
          }
          await snapshot(K, before, body, state);
        }
        await kv.set(K.state, result.state); await bump(K);
      }
      return result.data || { ok: true };
    });
    return res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ ok: false, error: e.message });
    console.error('[api/boxes]', e && (e.message || e));
    return res.status(500).json({ ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}
