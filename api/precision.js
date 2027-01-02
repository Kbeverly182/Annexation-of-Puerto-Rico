import { createClient } from '@vercel/kv';
import crypto from 'node:crypto';
import * as C from '../src/lib/precisionCore.js';

// Precision Pool API (NFL playoffs: picks against the spread + final-score guesses).
//   GET  /api/precision       -> { state (no PINs/emails; a round's picks only after its deadline), games, rev, serverNow }
//   GET  /api/precision?rev=1 -> { rev }
//   POST /api/precision { action } -> join / login / myPicks / saveRound / admin tools (shared admin PIN, same as the other pools)
export const config = { maxDuration: 30 };
const kv = createClient({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };
const K = { state: `prec:${C.POOL_KEY}:state`, games: `prec:${C.POOL_KEY}:games`, rev: `prec:${C.POOL_KEY}:rev`, lock: `prec:${C.POOL_KEY}:lock`, snaps: `prec:${C.POOL_KEY}:snaps`, syncLock: `prec:${C.POOL_KEY}:syncLock` };
const ADMIN_KEY = 'admin-config';
const bump = () => kv.set(K.rev, Date.now().toString(36));
const hashPin = (id, pin) => crypto.createHash('sha256').update(`prec:${id}:${pin}`).digest('hex');
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const mkId = () => crypto.randomBytes(5).toString('hex');
const okPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));

async function withLock(fn) {
  for (let i = 0; i < 20; i++) {
    const got = await kv.set(K.lock, '1', { nx: true, ex: 15 });
    if (got) { try { return await fn(); } finally { await kv.del(K.lock); } }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Busy — try again in a moment.');
}
async function loadState() {
  const s = (await kv.get(K.state)) || C.initialState();
  const base = C.initialState();
  s.config = { ...base.config, ...(s.config || {}), deadlines: (s.config || {}).deadlines || {}, opens: (s.config || {}).opens || {}, lockedNow: (s.config || {}).lockedNow || {} };
  s.entries = s.entries || [];
  return s;
}
async function requireAdmin(body) {
  const cfg = await kv.get(ADMIN_KEY);
  if (!cfg?.pinHash || body.adminHash !== cfg.pinHash) bad('Admin PIN required.', 403);
}
function authEntry(state, body) {
  const e = state.entries.find(x => x.id === body.entryId);
  if (!e) bad('Unknown entry.');
  if (!e.pinHash) bad('This entry has no PIN yet — log in with your name first.', 403);
  if (!body.pin || hashPin(e.id, String(body.pin)) !== e.pinHash) bad('Wrong PIN.', 403);
  return e;
}
async function snapshot(before, body) {
  try { await kv.lpush(K.snaps, JSON.stringify({ at: Date.now(), action: body.action, state: before })); await kv.ltrim(K.snaps, 0, 59); } catch (e) { /* best effort */ }
}

// ---------- ESPN playoff games + spreads ----------
const FIX = { WSH: 'WAS', JAC: 'JAX', LA: 'LAR' };
const fixAbbr = (a) => FIX[a] || a;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (grade-a-beef-pools)', Accept: 'application/json' };
export function roundOf(ev) {
  const note = String(ev.competitions?.[0]?.notes?.[0]?.headline || '');
  const txt = `${note} ${ev.name || ''} ${ev.shortName || ''}`.toLowerCase();
  if (/super\s*bowl/.test(txt) && !/pro bowl/.test(txt)) return 'sb';
  if (/wild\s*-?card/.test(txt)) return 'wc';
  if (/divisional/.test(txt)) return 'div';
  if (/conference|afc championship|nfc championship/.test(txt)) return 'cc';
  const wk = Number(ev.week?.number); const st = Number(ev.season?.type);
  if (st === 3) return { 1: 'wc', 2: 'div', 3: 'cc', 5: 'sb' }[wk] || null;
  return null;
}
// ESPN's odds "details" look like "KC -3.5" (favourite + line), "EVEN" or "PK". Returns the HOME team's line (negative = home favoured), or null.
export function parseSpread(comp, home, away) {
  const o = comp?.odds?.[0]; if (!o) return null;
  const d = String(o.details || '').trim();
  if (/^(even|pk|pick'?em)$/i.test(d)) return 0;
  const m = d.match(/^([A-Za-z]{2,4})\s+([+-]?\d+(?:\.\d+)?)$/);
  if (m) {
    const fav = fixAbbr(m[1].toUpperCase()); const v = Math.abs(Number(m[2]));
    if (fav === home) return -v; if (fav === away) return v;
  }
  if (typeof o.spread === 'number' && o.homeTeamOdds && typeof o.homeTeamOdds.favorite === 'boolean') return o.homeTeamOdds.favorite ? -Math.abs(o.spread) : Math.abs(o.spread);
  return null;
}
export function eventsToGames(json) {
  const out = [];
  for (const ev of json?.events || []) {
    const round = roundOf(ev); if (!round) continue;
    const comp = ev.competitions?.[0]; const cs = comp?.competitors || [];
    const h = cs.find(c => c.homeAway === 'home'); const a = cs.find(c => c.homeAway === 'away'); if (!h || !a) continue;
    const st = comp?.status?.type || ev.status?.type || {};
    const home = fixAbbr(h.team?.abbreviation); const away = fixAbbr(a.team?.abbreviation);
    out.push({ id: String(ev.id), round, home, away, kickoff: ev.date, state: st.state || 'pre', homeScore: Number(h.score) || 0, awayScore: Number(a.score) || 0, clock: comp?.status?.displayClock || '', period: comp?.status?.period || 0, spread: parseSpread(comp, home, away) });
  }
  return out;
}
async function getBoard() {
  const r = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?limit=100&dates=20270108-20270216', { headers: HEADERS });
  if (!r.ok) throw new Error(`ESPN ${r.status}`);
  return r.json();
}
// Merges fresh ESPN data into what we stored. A line keeps updating until the round's lines lock (Wednesday 9 AM ET); after that it is frozen.
export function mergeGames(state, stored, fresh, now = Date.now()) {
  const byId = new Map((stored || []).map(g => [g.id, g]));
  const olds = new Map(byId);
  for (const f of fresh) byId.set(f.id, { ...(olds.get(f.id) || {}), ...f });
  const list = [...byId.values()]; // kickoffs/scores are now the fresh ones, so each round's deadline is computed from current data
  for (const f of fresh) {
    const old = olds.get(f.id) || {}; const next = byId.get(f.id); const round = f.round;
    const opens = C.roundOpensAt(state, list, round);
    const past = !!state.config.lockedNow?.[round] || C.roundLocked(state, list, round, now) || (opens != null && now >= Date.parse(opens));
    if (old.spreadManual) next.spread = old.spread;
    else if (old.lineLocked) next.spread = old.spread; // the line locked at Wednesday 9 AM and never moves again
    else if (f.spread == null && old.spread != null) next.spread = old.spread;
    next.spreadManual = !!old.spreadManual;
    // Wednesday 9 AM: take ESPN's line as of the first sync after 9 AM and lock it in.
    next.lineLocked = !!old.lineLocked || !!old.spreadManual || (past && next.spread != null);
  }
  return list.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
}
async function syncGames(state, force) {
  const cur = (await kv.get(K.games)) || { at: 0, list: [] };
  const live = (cur.list || []).some(g => g.state === 'in');
  const wait = live ? 20000 : 60000;
  if (!force && Date.now() - cur.at < wait) return cur.list || [];
  const got = await kv.set(K.syncLock, '1', { nx: true, ex: 15 });
  if (!got && !force) return cur.list || [];
  try {
    const merged = mergeGames(state, cur.list, eventsToGames(await getBoard()));
    await kv.set(K.games, { at: Date.now(), list: merged });
    if (JSON.stringify(merged) !== JSON.stringify(cur.list)) await bump();
    return merged;
  } catch (e) { console.error('[precision sync]', e && e.message); return cur.list || []; } finally { await kv.del(K.syncLock); }
}

const int = (v) => (v === '' || v == null ? null : Number(v));
const actions = {
  async join({ state, body }) {
    if (state.config.joinOpen === false) bad('Entries are closed.');
    const name = String(body.name || '').trim().slice(0, 40);
    if (name.split(/\s+/).filter(Boolean).length < 2) bad('Enter your real first and last name.');
    const email = String(body.email || '').trim().slice(0, 100);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) bad('Enter a valid email address.');
    if (!okPin(body.pin)) bad('PIN must be 4–8 digits.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered. If it’s you, use “I already entered”.');
    const e = { id: mkId(), name, email, paid: false, createdAt: Date.now(), picks: {} };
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
  async myPicks({ state, body }) { const e = authEntry(state, body); return { data: { ok: true, picks: e.picks || {} } }; },
  // Saves one round's picks: { round, picks: { gameId: { side:'home'|'away', a, h } } }. Only while that round is open.
  async saveRound({ state, body, games: gamesIn }) {
    let games = gamesIn;
    const e = authEntry(state, body);
    const round = body.round; if (!C.ROUND_NAME[round]) bad('Unknown round.');
    if (C.roundLocked(state, games, round)) bad(`${C.ROUND_NAME[round]} picks are locked — the first game of the round has started.`, 403);
    const opens = C.roundOpensAt(state, games, round);
    if (opens && Date.now() < Date.parse(opens)) bad(`Check back Wednesday at 9 AM to make your ${C.ROUND_NAME[round]} picks — that’s when the lines lock.`, 403);
    if (C.gamesOf(games, round).some(g => !g.lineLocked && !g.spreadManual)) games = await syncGames(state, true); // pick up the 9 AM line right now
    const roundGames = C.gamesOf(games, round);
    const next = { ...(e.picks || {}) };
    for (const [gid, p] of Object.entries(body.picks || {})) {
      const g = roundGames.find(x => x.id === gid); if (!g) bad('That game isn’t in this round.');
      if (g.state !== 'pre') bad(`${g.away} @ ${g.home} has already started.`, 403);
      if (g.spread == null || (!g.lineLocked && !g.spreadManual)) bad(`The spread for ${g.away} @ ${g.home} isn’t locked in yet — try again in a minute.`);
      if (p.side !== 'home' && p.side !== 'away') bad(`Pick a winner for ${g.away} @ ${g.home}.`);
      const a = int(p.a), h = int(p.h);
      if (!Number.isInteger(a) || !Number.isInteger(h) || a < 0 || h < 0 || a > 99 || h > 99) bad(`Enter a final score guess for ${g.away} @ ${g.home} (whole numbers, 0–99).`);
      next[gid] = { side: p.side, a, h, at: Date.now() };
    }
    e.picks = next;
    return { state, data: { ok: true } };
  },
  async adminConfig({ state, body }) {
    await requireAdmin(body);
    const p = body.patch || {}; const c = state.config;
    if ('entryFee' in p) { const n = Number(p.entryFee); if (!(n >= 0 && n <= 1000)) bad('Entry fee must be 0–1000.'); c.entryFee = n; }
    if ('pointsPerWin' in p) { const n = Number(p.pointsPerWin); if (!(n >= 0 && n <= 100)) bad('Points per win must be 0–100.'); c.pointsPerWin = n; }
    if ('maxCombined' in p) { const n = Number(p.maxCombined); if (!(n >= 0 && n <= 100)) bad('Max combined-score points must be 0–100.'); c.maxCombined = n; }
    if ('payInfo' in p) c.payInfo = String(p.payInfo || '').slice(0, 400);
    if ('payoutInfo' in p) c.payoutInfo = String(p.payoutInfo || '').slice(0, 800);
    if ('joinOpen' in p) c.joinOpen = !!p.joinOpen;
    if (p.opens) for (const [r, v] of Object.entries(p.opens)) {
      if (!C.ROUND_NAME[r]) continue;
      if (!v) delete c.opens[r]; else { const t = Date.parse(v); if (!Number.isFinite(t)) bad('That opening time isn’t a valid date.'); c.opens[r] = new Date(t).toISOString(); }
    }
    if (p.deadlines) for (const [r, v] of Object.entries(p.deadlines)) {
      if (!C.ROUND_NAME[r]) continue;
      if (!v) delete c.deadlines[r]; else { const t = Date.parse(v); if (!Number.isFinite(t)) bad('That deadline isn’t a valid date.'); c.deadlines[r] = new Date(t).toISOString(); }
    }
    return { state, data: { ok: true } };
  },
  async adminLockRound({ state, body }) { await requireAdmin(body); if (!C.ROUND_NAME[body.round]) bad('Unknown round.'); state.config.lockedNow[body.round] = !!body.on; return { state, data: { ok: true } }; },
  // Sets (or clears, with spread=null) the HOME team's line for a game by hand.
  async adminSetSpread({ state, body }) {
    await requireAdmin(body);
    const cur = (await kv.get(K.games)) || { at: 0, list: [] };
    const g = (cur.list || []).find(x => x.id === body.gameId); if (!g) bad('Unknown game — sync with ESPN first.');
    if (body.spread === null || body.spread === '' || body.spread == null) { g.spreadManual = false; g.lineLocked = false; }
    else { const v = Number(body.spread); if (!Number.isFinite(v) || Math.abs(v) > 60 || (v * 2) % 1 !== 0) bad('Spread must be a number like -3.5 (half points are fine).'); g.spread = v; g.spreadManual = true; g.lineLocked = true; }
    await kv.set(K.games, cur);
    return { data: { ok: true }, bump: true };
  },
  async adminEntries({ state, body }) { await requireAdmin(body); return { data: { ok: true, entries: state.entries.map(e => ({ id: e.id, name: e.name, email: e.email, paid: !!e.paid, pickCount: Object.keys(e.picks || {}).length })) } }; },
  async adminSetPaid({ state, body }) { await requireAdmin(body); const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.'); e.paid = !!body.paid; return { state, data: { ok: true } }; },
  async adminAddEntry({ state, body }) {
    await requireAdmin(body);
    const name = String(body.name || '').trim().slice(0, 40); if (!name) bad('Enter a name.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered.');
    state.entries.push({ id: mkId(), name, email: String(body.email || '').trim().slice(0, 100), paid: false, createdAt: Date.now(), picks: {} });
    return { state, data: { ok: true } };
  },
  async adminResetPin({ state, body }) { await requireAdmin(body); const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.'); delete e.pinHash; return { state, data: { ok: true } }; },
  async adminRemoveEntry({ state, body }) { await requireAdmin(body); const n = state.entries.length; state.entries = state.entries.filter(e => e.id !== body.entryId); if (state.entries.length === n) bad('Unknown entry.'); return { state, data: { ok: true } }; },
  // Admin can enter/fix picks for anyone at any time (e.g. someone texted theirs in): same shape as saveRound, no lock check.
  async adminSetPicks({ state, body }) {
    await requireAdmin(body);
    const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.');
    const next = { ...(e.picks || {}) };
    for (const [gid, p] of Object.entries(body.picks || {})) {
      if (p == null) { delete next[gid]; continue; }
      if ((p.side !== 'home' && p.side !== 'away') || !Number.isInteger(int(p.a)) || !Number.isInteger(int(p.h))) bad('Each pick needs a side and both scores.');
      next[gid] = { side: p.side, a: int(p.a), h: int(p.h), at: Date.now(), byAdmin: true };
    }
    e.picks = next; return { state, data: { ok: true } };
  },
  async adminListBackups({ body }) { await requireAdmin(body); const l = (await kv.lrange(K.snaps, 0, 59)) || []; return { data: { ok: true, backups: l.map((x, i) => { const o = typeof x === 'string' ? JSON.parse(x) : x; return { i, at: o.at, action: o.action, entries: (o.state?.entries || []).length }; }) } }; },
  async adminRestoreBackup({ body }) { await requireAdmin(body); const l = (await kv.lrange(K.snaps, 0, 59)) || []; const x = l[Number(body.i)]; if (!x) bad('No such backup.'); const o = typeof x === 'string' ? JSON.parse(x) : x; return { state: o.state, data: { ok: true } }; },
};

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const state = await loadState();
      const games = await syncGames(state, false);
      const rev = await kv.get(K.rev);
      if (req.query?.rev) return res.status(200).json({ rev: rev == null ? null : String(rev) });
      return res.status(200).json({ state: C.sanitizeState(state, games, Date.now()), games, rev: rev == null ? null : String(rev), serverNow: Date.now() });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', ['GET', 'POST']); return res.status(405).end('Method Not Allowed'); }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.action === 'adminSync') { await requireAdmin(body); const state = await loadState(); const list = await syncGames(state, true); return res.status(200).json({ ok: true, games: list.length }); }
    const fn = actions[body.action];
    if (!fn) return res.status(400).json({ ok: false, error: 'Unknown action.' });
    const out = await withLock(async () => {
      const state = await loadState();
      const games = ((await kv.get(K.games)) || { list: [] }).list || [];
      const before = JSON.stringify(state);
      const result = await fn({ state, body, games });
      if (result.state && JSON.stringify(result.state) !== before) { await snapshot(before, body); await kv.set(K.state, result.state); await bump(); }
      else if (result.bump) await bump();
      return result.data || { ok: true };
    });
    return res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ ok: false, error: e.message });
    console.error('[api/precision]', e && (e.message || e));
    return res.status(500).json({ ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}
