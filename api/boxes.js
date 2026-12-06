import { kv } from '@vercel/kv';
import crypto from 'node:crypto';
import * as B from '../src/lib/boxesCore.js';

// Christmas box pools API.
//   GET  /api/boxes              -> { state (PINs stripped), games, rev }   (also refreshes live scores when a game is on)
//   GET  /api/boxes?rev=1        -> { rev }                                   (tiny poll; also refreshes live scores)
//   POST /api/boxes { action,… } -> join / login / pick squares / admin tools
// Scores refresh "lazily": whenever someone has the page open during a game window, the server checks ESPN at
// most every ~25 seconds. No cron job is needed.
export const config = { maxDuration: 30 };

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };

// Two separate pools share this code: the real one ('live') and a practice one ('beta', /#/christmas/beta) with its own data.
const poolOf = (v) => (v === 'beta' ? 'beta' : 'live');
const keys = (pool) => { const P = pool === 'beta' ? `${B.POOL_KEY}beta` : B.POOL_KEY; return { state: `boxes:${P}:state`, games: `boxes:${P}:games`, rev: `boxes:${P}:rev`, lock: `boxes:${P}:lock`, syncAt: `boxes:${P}:syncAt`, syncLock: `boxes:${P}:syncLock` }; };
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
  s.config = { ...base.config, ...(s.config || {}), games: pool === 'beta' ? (s.config?.games || []) : base.config.games };
  if (s.config.fundraiserName === 'the fundraiser') s.config.fundraiserName = 'Action Dave Foundation'; // old default
  if (!s.config.capV) { s.config.squaresPerEntry = 0; s.config.capV = 1; } // squares per entry is unlimited
  s.entries = s.entries || [];
  if (!Array.isArray(s.squares) || s.squares.length !== 100) s.squares = Array(100).fill(null);
  return s;
}

async function requireAdmin(body) {
  const cfg = await kv.get('admin-config');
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

export async function syncScores(state, K, force = false) {
  const games = (await kv.get(K.games)) || {};
  const now = Date.now();
  const live = state.config.games.some(g => {
    const gs = games[g.id]; const ko = Date.parse(g.kickoff);
    return !(gs && gs.state === 'post') && now >= ko - 20 * 60e3 && now <= ko + 6 * 3600e3;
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
      const before = JSON.stringify({ ...games[g.id], updatedAt: 0 });
      if (before !== JSON.stringify({ ...rec, updatedAt: 0 })) changed = true;
      games[g.id] = rec;
    }
    await kv.set(K.games, games);
    await kv.set(K.syncAt, String(now));
    if (changed) await bump(K);
  } catch (e) {
    console.error('[api/boxes sync]', e && (e.message || e));
  } finally { await kv.del(K.syncLock); }
  return games;
}

// ---------- actions ----------
const actions = {
  async join({ state, body }) {
    if (state.config.joinOpen === false || state.config.locked) bad('Entries are closed.');
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) bad('Enter your name.');
    if (!okPin(body.pin)) bad('PIN must be 4–8 digits.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered. If it’s you, use “I already entered”. To add another entry, use a different name (like “Kenny 2”).');
    const e = { id: mkId(), name, paid: false, createdAt: Date.now() };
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
    if (p.squaresPerEntry != null) { const n = Math.floor(Number(p.squaresPerEntry)); if (!(n >= 0 && n <= 100)) bad('Squares per entry: 0 (unlimited) to 100.'); c.squaresPerEntry = n; }
    if (p.fundraiserName != null) c.fundraiserName = String(p.fundraiserName).trim().slice(0, 60) || 'Action Dave Foundation';
    if (p.joinOpen != null) c.joinOpen = !!p.joinOpen;
    if (p.payInfo != null) c.payInfo = String(p.payInfo).trim().slice(0, 300);
    if (p.payoutPct != null) {
      const a = (p.payoutPct || []).map(Number);
      if (a.length !== 4 || a.some(x => !(x >= 0)) || Math.abs(a.reduce((s, x) => s + x, 0) - 100) > 0.001) bad('The four payout percentages must add up to 100.');
      c.payoutPct = a;
    }
    return { state, data: { ok: true } };
  },
  async adminAddEntry({ state, body }) {
    await requireAdmin(body);
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) bad('Enter a name.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered.');
    state.entries.push({ id: mkId(), name, paid: !!body.paid, createdAt: Date.now() }); // no PIN: they set one the first time they log in
    return { state, data: { ok: true } };
  },
  async adminSetPaid({ state, body }) {
    await requireAdmin(body);
    const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.');
    e.paid = !!body.paid;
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
  // Step 1: locks picking and draws the 0–9 digits in secret (one draw, used for all three games). Browsers can't see them yet.
  async adminDraw({ state, body }) {
    await requireAdmin(body);
    if (state.config.revealed) bad('The numbers are already revealed — unlock first if you really need to redraw.');
    if (state.axes && !body.redraw) bad('Numbers are already drawn.');
    state.axes = { rows: B.randomDigits(), cols: B.randomDigits() };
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
  // ----- beta pool only: practice games -----
  // Picks 3 random games from ESPN's schedule for a date (YYYYMMDD) so the practice pool can be played on any game day.
  async adminPickGames({ state, body, pool, K }) {
    await requireAdmin(body);
    if (pool !== 'beta') bad('Only the beta pool can change its games.');
    const date = String(body.date || '').replace(/-/g, '');
    if (!/^\d{8}$/.test(date)) bad('Enter the game date as YYYYMMDD.');
    let json;
    try { json = await getBoard(date); } catch (e) { bad(`Could not reach ESPN (${(e && e.message) || e}). Try again in a minute.`, 502); }
    const evs = (json.events || []).map(ev => {
      const cs = ev.competitions?.[0]?.competitors || [];
      const h = cs.find(c => c.homeAway === 'home'); const a = cs.find(c => c.homeAway === 'away');
      if (!h || !a) return null;
      const home = fixAbbr(h.team?.abbreviation); const away = fixAbbr(a.team?.abbreviation);
      const homeName = h.team?.shortDisplayName || h.team?.name || home; const awayName = a.team?.shortDisplayName || a.team?.name || away;
      const d = new Date(ev.date);
      const when = `${d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')} · ${d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} ET`;
      return { id: `${away}-${home}`.toLowerCase(), away, home, awayName, homeName, kickoff: ev.date, label: `${awayName} @ ${homeName}`, when };
    }).filter(Boolean);
    if (!evs.length) bad('ESPN has no games on that date.');
    for (let i = evs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [evs[i], evs[j]] = [evs[j], evs[i]]; }
    const picks = evs.slice(0, 3).sort((x, y) => Date.parse(x.kickoff) - Date.parse(y.kickoff));
    state.config.games = picks;
    state.axes = null; state.config.locked = false; state.config.revealed = false;
    await kv.set(K.games, {});
    return { state, data: { ok: true, games: picks.map(g => g.label) } };
  },
  // Wipe the practice pool's entries, squares and numbers (keeps its games) so you can run another practice round.
  async adminResetBeta({ state, body, pool, K }) {
    await requireAdmin(body);
    if (pool !== 'beta') bad('Only the beta pool can be reset.');
    state.entries = []; state.squares = Array(100).fill(null); state.axes = null; state.config.locked = false; state.config.revealed = false; state.config.joinOpen = true;
    await kv.set(K.games, {});
    return { state, data: { ok: true } };
  },
  async adminUnlock({ state, body }) {
    await requireAdmin(body);
    state.axes = null; state.config.locked = false; state.config.revealed = false;
    return { state, data: { ok: true } };
  },
};

// Safety net: if the first game has kicked off and nobody locked/drew the numbers, do it now so the games can be scored.
async function ensureDrawn(state, pool) {
  const K = keys(pool);
  if (state.axes || Date.now() < B.firstKickoff(state)) return;
  await withLock(K, async () => {
    const s = await loadState(pool);
    if (s.axes) { Object.assign(state, s); return; }
    s.axes = { rows: B.randomDigits(), cols: B.randomDigits() };
    s.config.locked = true; s.config.revealed = true;
    await kv.set(K.state, s); await bump(K);
    Object.assign(state, s);
  });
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
  games[g.id] = { state: st, status: '', period: Math.max(0, Math.min(8, Math.floor(Number(body.period) || 0))), clock: '', away: side(body.away), home: side(body.home), manual: true, updatedAt: Date.now() };
  await kv.set(K.games, games); await bump(K);
  return { ok: true };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const pool = poolOf(req.query?.pool);
      const K = keys(pool);
      const state = await loadState(pool);
      await ensureDrawn(state, pool);
      const games = await syncScores(state, K, false);
      const rev = await kv.get(K.rev);
      if (req.query?.rev) return res.status(200).json({ rev: rev == null ? null : String(rev) });
      return res.status(200).json({ state: B.sanitizeState(state, Date.now()), games, rev: rev == null ? null : String(rev), serverNow: Date.now() });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', ['GET', 'POST']); return res.status(405).end('Method Not Allowed'); }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const pool = poolOf(body.pool);
    const K = keys(pool);
    if (body.action === 'adminSetScore') return res.status(200).json(await adminSetScore(body, pool));
    if (body.action === 'adminSync') { await requireAdmin(body); const state = await loadState(pool); await syncScores(state, K, true); return res.status(200).json({ ok: true }); }
    const fn = actions[body.action];
    if (!fn) return res.status(400).json({ ok: false, error: 'Unknown action.' });
    const out = await withLock(K, async () => {
      const state = await loadState(pool);
      const result = await fn({ state, body, pool, K });
      if (result.state) { await kv.set(K.state, result.state); await bump(K); }
      return result.data || { ok: true };
    });
    return res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ ok: false, error: e.message });
    console.error('[api/boxes]', e && (e.message || e));
    return res.status(500).json({ ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}
