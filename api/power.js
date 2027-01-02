import { createClient } from '@vercel/kv';
import crypto from 'node:crypto';
import * as P from '../src/lib/powerCore.js';

// Power Rankings pool (NFL playoffs) API.
//   GET  /api/power            -> { state (no PINs/emails, picks hidden until lock), games, standings-inputs, rev }  (lazily refreshes ESPN results)
//   GET  /api/power?rev=1      -> { rev }
//   POST /api/power { action } -> join / login / myPicks / saveRanking / admin tools (shared admin PIN, same as the other pools)
export const config = { maxDuration: 30 };
const kv = createClient({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };
const K = { state: `power:${P.POOL_KEY}:state`, games: `power:${P.POOL_KEY}:games`, rev: `power:${P.POOL_KEY}:rev`, lock: `power:${P.POOL_KEY}:lock`, snaps: `power:${P.POOL_KEY}:snaps`, syncLock: `power:${P.POOL_KEY}:syncLock` };
const ADMIN_KEY = 'admin-config';
const bump = () => kv.set(K.rev, Date.now().toString(36));
const hashPin = (id, pin) => crypto.createHash('sha256').update(`power:${id}:${pin}`).digest('hex');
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
  const s = (await kv.get(K.state)) || P.initialState();
  const base = P.initialState();
  s.config = { ...base.config, ...(s.config || {}), mult: { ...P.DEFAULT_MULT, ...((s.config || {}).mult || {}) } };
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

// ---------- ESPN playoff results ----------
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
export function eventsToPlayoffGames(json) {
  const out = [];
  for (const ev of json?.events || []) {
    const round = roundOf(ev); if (!round) continue;
    const comp = ev.competitions?.[0]; const cs = comp?.competitors || [];
    const h = cs.find(c => c.homeAway === 'home'); const a = cs.find(c => c.homeAway === 'away'); if (!h || !a) continue;
    const st = comp?.status?.type || ev.status?.type || {}; const state = st.state || 'pre';
    const home = fixAbbr(h.team?.abbreviation); const away = fixAbbr(a.team?.abbreviation);
    let winner = null;
    if (state === 'post') { if (h.winner === true) winner = home; else if (a.winner === true) winner = away; else { const hs = Number(h.score), as = Number(a.score); winner = hs > as ? home : as > hs ? away : null; } }
    out.push({ id: String(ev.id), round, home, away, kickoff: ev.date, state, winner, homeScore: Number(h.score) || 0, awayScore: Number(a.score) || 0, clock: comp?.status?.displayClock || '', period: comp?.status?.period || 0 });
  }
  return out;
}
async function getBoard() {
  const r = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?limit=100&dates=20270108-20270216', { headers: HEADERS });
  if (!r.ok) throw new Error(`ESPN ${r.status}`);
  return r.json();
}
// Refreshes results at most every ~45 s (every 20 s while a playoff game is on). `force` skips the wait.
async function syncGames(state, force) {
  const cur = (await kv.get(K.games)) || { at: 0, list: [] };
  const live = (cur.list || []).some(g => g.state === 'in');
  const wait = live ? 20000 : 45000;
  if (!force && Date.now() - cur.at < wait) return cur.list || [];
  const got = await kv.set(K.syncLock, '1', { nx: true, ex: 15 });
  if (!got && !force) return cur.list || [];
  try {
    const list = eventsToPlayoffGames(await getBoard());
    // never lose finished games already recorded if ESPN's board briefly drops them
    const byId = new Map((cur.list || []).map(g => [g.id, g])); for (const g of list) byId.set(g.id, g);
    const merged = [...byId.values()].sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    await kv.set(K.games, { at: Date.now(), list: merged });
    // auto lock time = first playoff kickoff, unless the admin set one by hand
    if (!state.config.lockAtManual && merged.length) {
      const first = merged[0].kickoff;
      if (first && state.config.lockAt !== first) { state.config.lockAt = first; await kv.set(K.state, state); }
    }
    if (JSON.stringify(merged) !== JSON.stringify(cur.list)) await bump();
    return merged;
  } catch (e) { return cur.list || []; } finally { await kv.del(K.syncLock); }
}

const validRanking = (state, ranking) => {
  const teams = (state.config.teams || []).map(t => t.abbr);
  if (!teams.length) bad('The playoff teams haven’t been set yet — check back soon.');
  if (!Array.isArray(ranking) || ranking.length !== teams.length) bad(`Rank all ${teams.length} teams.`);
  if (new Set(ranking).size !== ranking.length || !ranking.every(a => teams.includes(a))) bad('Each team must appear exactly once.');
};
const okTiebreaker = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 200) bad('Tiebreaker must be a whole number of total Super Bowl points (0–200).'); return n; };

const actions = {
  async join({ state, body }) {
    if (state.config.joinOpen === false) bad('Entries are closed.');
    if (P.isLocked(state)) bad('Picks are locked — entries are closed.');
    const name = String(body.name || '').trim().slice(0, 40);
    if (name.split(/\s+/).filter(Boolean).length < 2) bad('Enter your real first and last name.');
    const email = String(body.email || '').trim().slice(0, 100);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) bad('Enter a valid email address.');
    if (!okPin(body.pin)) bad('PIN must be 4–8 digits.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered. If it’s you, use “I already entered”.');
    const e = { id: mkId(), name, email, paid: false, createdAt: Date.now(), ranking: [], tiebreaker: null };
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
  async myPicks({ state, body }) { const e = authEntry(state, body); return { data: { ok: true, ranking: e.ranking || [], tiebreaker: e.tiebreaker ?? null } }; },
  async saveRanking({ state, body }) {
    const e = authEntry(state, body);
    if (P.isLocked(state)) bad('Picks are locked — the first playoff game has started, so rankings can’t be changed.', 403);
    validRanking(state, body.ranking);
    e.ranking = body.ranking.slice(); e.tiebreaker = okTiebreaker(body.tiebreaker); e.savedAt = Date.now();
    return { state, data: { ok: true } };
  },
  async adminConfig({ state, body }) {
    await requireAdmin(body);
    const p = body.patch || {}; const c = state.config;
    if ('entryFee' in p) { const n = Number(p.entryFee); if (!(n >= 0 && n <= 1000)) bad('Entry fee must be 0–1000.'); c.entryFee = n; }
    if ('payInfo' in p) c.payInfo = String(p.payInfo || '').slice(0, 400);
    if ('payoutInfo' in p) c.payoutInfo = String(p.payoutInfo || '').slice(0, 800);
    if ('joinOpen' in p) c.joinOpen = !!p.joinOpen;
    if ('lockedNow' in p) c.lockedNow = !!p.lockedNow;
    if ('lockAt' in p) { if (!p.lockAt) { c.lockAt = null; c.lockAtManual = false; } else { const t = Date.parse(p.lockAt); if (!Number.isFinite(t)) bad('That lock time isn’t a valid date.'); c.lockAt = new Date(t).toISOString(); c.lockAtManual = true; } }
    if (p.mult) for (const [r] of P.ROUNDS) if (p.mult[r] != null) { const n = Number(p.mult[r]); if (!(n >= 0 && n <= 100)) bad('Multipliers must be 0–100.'); c.mult[r] = n; }
    return { state, data: { ok: true } };
  },
  // Sets the 14 playoff teams: [{abbr, seed}] — conference comes from the team. 7 per conference, seed 1 gets the Wild Card bye.
  async adminSetTeams({ state, body }) {
    await requireAdmin(body);
    const list = Array.isArray(body.teams) ? body.teams : [];
    const abbrs = list.map(t => String(t.abbr || '').toUpperCase());
    if (abbrs.some(a => !P.TEAMS[a])) bad('Unknown team in the list.');
    if (new Set(abbrs).size !== abbrs.length) bad('A team is listed twice.');
    if (abbrs.length !== 14) bad(`Pick exactly 14 teams (you have ${abbrs.length}).`);
    const teams = list.map(t => ({ abbr: String(t.abbr).toUpperCase(), conf: P.TEAMS[String(t.abbr).toUpperCase()][1], seed: Number(t.seed) || 0 }));
    for (const conf of ['AFC', 'NFC']) if (teams.filter(t => t.conf === conf).length !== 7) bad(`Each conference needs 7 teams (${conf} has ${teams.filter(t => t.conf === conf).length}).`);
    const changed = JSON.stringify((state.config.teams || []).map(t => t.abbr).sort()) !== JSON.stringify(abbrs.slice().sort());
    state.config.teams = teams.sort((a, b) => a.conf.localeCompare(b.conf) || a.seed - b.seed);
    if (changed) for (const e of state.entries) { e.ranking = []; e.tiebreaker = e.tiebreaker ?? null; } // a different field makes old rankings meaningless
    return { state, data: { ok: true, reset: changed && state.entries.length > 0 } };
  },
  async adminEntries({ state, body }) { await requireAdmin(body); return { data: { ok: true, entries: state.entries.map(e => ({ id: e.id, name: e.name, email: e.email, paid: !!e.paid, ranking: e.ranking || [], tiebreaker: e.tiebreaker ?? null })) } }; },
  async adminSetPaid({ state, body }) { await requireAdmin(body); const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.'); e.paid = !!body.paid; return { state, data: { ok: true } }; },
  async adminAddEntry({ state, body }) {
    await requireAdmin(body);
    const name = String(body.name || '').trim().slice(0, 40); if (!name) bad('Enter a name.');
    if (state.entries.some(e => norm(e.name) === norm(name))) bad('That name is already entered.');
    state.entries.push({ id: mkId(), name, email: String(body.email || '').trim().slice(0, 100), paid: false, createdAt: Date.now(), ranking: [], tiebreaker: null });
    return { state, data: { ok: true } };
  },
  async adminResetPin({ state, body }) { await requireAdmin(body); const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.'); delete e.pinHash; return { state, data: { ok: true } }; },
  async adminRemoveEntry({ state, body }) { await requireAdmin(body); const n = state.entries.length; state.entries = state.entries.filter(e => e.id !== body.entryId); if (state.entries.length === n) bad('Unknown entry.'); return { state, data: { ok: true } }; },
  // Admin can set anyone's picks (even after lock) — for fixing a mistake or entering picks someone sent you.
  async adminSetRanking({ state, body }) {
    await requireAdmin(body);
    const e = state.entries.find(x => x.id === body.entryId); if (!e) bad('Unknown entry.');
    validRanking(state, body.ranking); e.ranking = body.ranking.slice(); if (body.tiebreaker !== '' && body.tiebreaker != null) e.tiebreaker = okTiebreaker(body.tiebreaker);
    return { state, data: { ok: true } };
  },
  // Manual correction of who won a round, layered over ESPN: op = 'add' | 'remove' | 'clear'
  async adminSetWin({ state, body }) {
    await requireAdmin(body);
    const r = body.round; if (!P.ROUND_NAME[r]) bad('Unknown round.');
    const a = String(body.abbr || '').toUpperCase(); if (!P.TEAMS[a]) bad('Unknown team.');
    const mw = state.config.manualWins = state.config.manualWins || {}; const m = mw[r] = mw[r] || { add: [], remove: [] };
    m.add = (m.add || []).filter(x => x !== a); m.remove = (m.remove || []).filter(x => x !== a);
    if (body.op === 'add') m.add.push(a); else if (body.op === 'remove') m.remove.push(a);
    return { state, data: { ok: true } };
  },
  async adminListBackups({ body }) { await requireAdmin(body); const l = (await kv.lrange(K.snaps, 0, 59)) || []; return { data: { ok: true, backups: l.map((x, i) => { const o = typeof x === 'string' ? JSON.parse(x) : x; return { i, at: o.at, action: o.action, entries: (o.state?.entries || []).length }; }) } }; },
  async adminRestoreBackup({ state, body }) { await requireAdmin(body); const l = (await kv.lrange(K.snaps, 0, 59)) || []; const x = l[Number(body.i)]; if (!x) bad('No such backup.'); const o = typeof x === 'string' ? JSON.parse(x) : x; return { state: o.state, data: { ok: true } }; },
};

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const state = await loadState();
      const games = state.config.teams.length || Date.now() > Date.parse('2027-01-01') ? await syncGames(state, false) : [];
      const rev = await kv.get(K.rev);
      if (req.query?.rev) return res.status(200).json({ rev: rev == null ? null : String(rev) });
      return res.status(200).json({ state: P.sanitizeState(state, Date.now()), games, rev: rev == null ? null : String(rev), serverNow: Date.now() });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', ['GET', 'POST']); return res.status(405).end('Method Not Allowed'); }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.action === 'adminCheck') { try { await requireAdmin(body); return res.status(200).json({ ok: true }); } catch (e) { return res.status(200).json({ ok: false }); } }
    if (body.action === 'adminSync') { await requireAdmin(body); const state = await loadState(); const list = await syncGames(state, true); return res.status(200).json({ ok: true, games: list.length }); }
    const fn = actions[body.action];
    if (!fn) return res.status(400).json({ ok: false, error: 'Unknown action.' });
    const out = await withLock(async () => {
      const state = await loadState();
      const before = JSON.stringify(state);
      const result = await fn({ state, body });
      if (result.state && JSON.stringify(result.state) !== before) {
        await snapshot(before, body);
        await kv.set(K.state, result.state); await bump();
      }
      return result.data || { ok: true };
    });
    return res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ ok: false, error: e.message });
    console.error('[api/power]', e && (e.message || e));
    return res.status(500).json({ ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}
