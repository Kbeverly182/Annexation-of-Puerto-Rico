import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import * as B from '../lib/champCore';
import { useAdminMode } from '../lib/admin';

// Boxes of Beef — Championship Week: its own page + the pools themselves, at /#/boxes-of-beef (real) and /#/boxes-of-beef/beta (practice).
// Not linked from anywhere else on the site (share the link directly). Admin uses the site's shared admin PIN.
const T = { bg: '#0B1510', panel: '#12221A', panel2: '#183024', line: '#25432F', red: '#D23B34', gold: '#EBC25A', cream: '#F7F1E3', muted: '#8FAA9A', green: '#43C46F', blue: '#6AA7FF' };
const inputStyle = { background: '#07100B', border: `1px solid ${T.line}`, color: T.cream, borderRadius: 8, padding: '8px 10px', fontSize: 14, width: '100%' };

async function api(body, pool) {
  const res = await fetch('/api/champ', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, pool }) });
  let json = {};
  try { json = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok || json.ok === false) throw new Error(json.error || `Something went wrong (${res.status}).`);
  return json;
}

function useBoxes(pool) {
  const q = pool === 'beta' ? '?pool=beta' : '';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const rev = useRef(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/champ' + q);
      if (!r.ok) throw new Error(`Could not load the pools (${r.status}).`);
      const j = await r.json(); rev.current = j.rev; setData(j); setError(null);
    } catch (e) { setError(String(e.message || e)); }
  }, [q]);
  useEffect(() => {
    load();
    const t = setInterval(async () => {
      try {
        if (typeof document !== 'undefined' && document.hidden) return;
        const r = await fetch('/api/champ?rev=1' + (pool === 'beta' ? '&pool=beta' : '')); if (!r.ok) return;
        const j = await r.json(); if (j.rev !== rev.current) load();
      } catch (e) { /* next tick */ }
    }, 20000);
    return () => clearInterval(t);
  }, [load, pool]);
  return { data, error, reload: load };
}

function useIdentity(pool) {
  const IDK = pool === 'beta' ? 'champ27beta-id' : 'champ27-id';
  const [id, setId] = useState(() => { try { return JSON.parse(localStorage.getItem(IDK)) || null; } catch (e) { return null; } });
  const save = (v) => { setId(v); try { if (v) localStorage.setItem(IDK, JSON.stringify(v)); else localStorage.removeItem(IDK); } catch (e) { /* private mode */ } };
  return [id, save];
}

const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('').slice(0, 3);
const fmtStatus = (g, gs) => {
  if (!gs || gs.state === 'pre') return g.when;
  if (gs.state === 'post') return 'Final';
  if (gs.status === 'STATUS_HALFTIME') return 'Halftime';
  return `Q${gs.period || 1}${gs.clock ? ' · ' + gs.clock : ''} · LIVE`;
};

function Panel({ title, sub, children, right, tone }) {
  return (
    <section style={{ background: T.panel, border: `1px solid ${tone || T.line}`, borderRadius: 12, padding: '14px 16px' }}>
      {(title || right) && (
        <div className="flex items-start justify-between gap-2" style={{ marginBottom: 8 }}>
          <div>
            {title && <h3 style={{ color: T.gold, fontWeight: 800, fontSize: 16, textTransform: 'uppercase', letterSpacing: 0.5 }}>{title}</h3>}
            {sub && <div style={{ color: T.muted, fontSize: 12, marginTop: 2 }}>{sub}</div>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
function Btn({ children, onClick, kind = 'gold', disabled, small }) {
  const bg = kind === 'gold' ? T.gold : kind === 'green' ? T.green : kind === 'red' ? T.red : 'transparent';
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      style={{ background: bg, color: kind === 'ghost' ? T.cream : kind === 'red' ? '#fff' : '#10190F', border: kind === 'ghost' ? `1px solid ${T.line}` : 'none', borderRadius: 8, padding: small ? '4px 10px' : '8px 16px', fontWeight: 800, fontSize: small ? 12 : 14, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}>
      {children}
    </button>
  );
}


const TABS = [['grids', '🥩 The Boxes'], ['money', '💰 Money'], ['entries', '👥 Entries'], ['rules', '📖 Rules']];

export default function Boxes({ beta = false }) {
  const pool = beta ? 'beta' : 'live';
  const { data, error, reload } = useBoxes(pool);
  const [tab, setTab] = useState('grids');
  const [gameId, setGameId] = useState(null);
  const [picked, setPicked] = useState(false); // true once someone taps a pool button: the header art then matches that pool
  const [me, setMe] = useIdentity(pool);
  useEffect(() => { const old = document.title; document.title = beta ? 'Boxes of Beef (Beta Test)' : 'Boxes of Beef · Championship Week · Grade A Beef Pools'; return () => { document.title = old; }; }, [beta]);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [assignTo, setAssignTo] = useState(''); // admin: click a square to give it to this entry
  const { isAdmin, adminHash, prompt: adminPrompt, setPrompt: setAdminPrompt, openPrompt, submitPrompt, exitAdmin } = useAdminMode();

  const flash = useCallback((msg, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 4500); }, []);
  const run = useCallback(async (body, okMsg) => {
    setBusy(true);
    try { const r = await api(body, pool); await reload(); if (okMsg) flash(okMsg); return r; }
    catch (e) { flash(String(e.message || e), false); return null; }
    finally { setBusy(false); }
  }, [reload, flash]);

  const state = data?.state;
  const games = data?.games || {};
  if (error && !data) return <Shell><Panel title="Could not load"><div style={{ color: T.red }}>{error}</div><div className="mt-2"><Btn onClick={reload}>Try again</Btn></div></Panel></Shell>;
  if (!state) return <Shell><div style={{ color: T.muted, padding: 40, textAlign: 'center' }}>Loading the boxes…</div></Shell>;

  const c = state.config;
  const gl = c.games;
  const gid = gameId || gl[0]?.id;
  const entry = state.entries.find(e => e.id === me?.entryId) || null;
  const mine = entry ? B.squaresOf(state, entry.id) : [];
  const open = B.picksOpen(state, data.serverNow || Date.now());
  const tabs = isAdmin ? [...TABS, ['admin', '⚙️ Admin']] : TABS;
  const pot = B.pots(state);

  const onCell = async (i) => {
    if (isAdmin && tab === 'admin') {
      const who = (id) => state.entries.find(e => e.id === id)?.name || 'someone';
      const cur = state.squares[i];
      if (assignTo) {
        if (cur === assignTo) { if (!window.confirm(`Take this square back from ${who(cur)}?`)) return; await run({ action: 'adminAssign', adminHash, square: i, entryId: null }, 'Square cleared.'); }
        else if (cur) { if (!window.confirm(`This square belongs to ${who(cur)}. Give it to ${who(assignTo)} instead?`)) return; await run({ action: 'adminAssign', adminHash, square: i, entryId: assignTo }); }
        else await run({ action: 'adminAssign', adminHash, square: i, entryId: assignTo });
      } else if (cur) {
        if (!window.confirm(`This square belongs to ${who(cur)}. Clear it?\n\n(To give it back later, press "Give squares" next to their name below, then tap the square.)`)) return;
        await run({ action: 'adminAssign', adminHash, square: i, entryId: null }, 'Square cleared.');
      } else flash('Pick a person below (Give squares), then tap squares to give them to that person.', false);
      return;
    }
    const owner = state.squares[i];
    if (!entry) { flash(owner ? `Taken by ${state.entries.find(e => e.id === owner)?.name || 'someone'}.` : 'Join or log in first (below), then tap a square.', !!owner); return; }
    if (!open) { flash('Squares are locked.', false); return; }
    const mineCount = B.squaresOf(state, entry.id).length; const price = c.entryFee;
    if (owner === entry.id) {
      if (!window.confirm(`Remove this box from your picks?\n\nYou'll go from ${mineCount} box${mineCount === 1 ? '' : 'es'} (${B.money(mineCount * price)}) to ${mineCount - 1} (${B.money((mineCount - 1) * price)}).`)) return;
      await run({ action: 'releaseSquare', entryId: entry.id, pin: me.pin, square: i }, 'Box removed.');
    }
    else if (owner) flash(`Taken by ${state.entries.find(e => e.id === owner)?.name || 'someone'}.`, false);
    else {
      if (mineCount >= 1 && !window.confirm(`Add another box?\n\nThis would be box #${mineCount + 1}. Each box costs ${B.money(price)}, so you'd owe ${B.money((mineCount + 1) * price)} in total (${B.money(price)} more than now).`)) return;
      await run({ action: 'claimSquare', entryId: entry.id, pin: me.pin, square: i });
    }
  };

  return (
    <Shell bgMode={picked ? (gl.find(g => g.id === gid)?.mode === 'change' ? 'change' : 'minute') : 'both'} beta={beta} kicker={beta ? '🧪 Practice run · real NFL games · one entry' : undefined} subtitle={gl.length ? gl.map(g => g.label).join(' · ') : 'Games get picked by the admin'} right={isAdmin ? <button onClick={exitAdmin} style={{ color: T.gold, fontSize: 12 }}>Exit admin</button> : <button onClick={openPrompt} style={{ color: T.muted, fontSize: 12 }}>Admin</button>}>
      {adminPrompt && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 60 }} className="flex items-center justify-center px-4">
          <div style={{ background: T.panel, border: `2px solid ${T.gold}`, borderRadius: 12, padding: 18, width: 300 }}>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>{adminPrompt.mode === 'set' ? 'Set the admin PIN' : 'Enter the admin PIN'}</div>
            <input autoFocus type="password" inputMode="numeric" placeholder="••••" value={adminPrompt.input} onChange={e => setAdminPrompt(p => ({ ...p, input: e.target.value }))} onKeyDown={e => e.key === 'Enter' && submitPrompt()} style={inputStyle} />
            {adminPrompt.error && <div style={{ color: T.red, fontSize: 12, marginTop: 4 }}>{adminPrompt.error}</div>}
            <div className="flex gap-2 mt-3"><Btn onClick={submitPrompt}>OK</Btn><Btn kind="ghost" onClick={() => setAdminPrompt(null)}>Cancel</Btn></div>
          </div>
        </div>
      )}
      {toast && <div style={{ position: 'fixed', left: 12, right: 12, bottom: 16, zIndex: 70, background: toast.ok ? '#14331F' : '#4A1712', border: `1px solid ${toast.ok ? T.green : T.red}`, color: T.cream, borderRadius: 10, padding: '10px 14px', fontSize: 14 }}>{toast.msg}</div>}

      <div className="grid grid-cols-3 gap-3 text-center" style={{ marginBottom: 12 }}>
        {[['Per box (covers both games)', B.money(c.entryFee)], ['Per game pot', `${B.money(c.perGamePerEntry)} × boxes`], ['Boxes taken', `${pot.boxes} of 100`]].map(([k, v]) => (
          <div key={k} style={{ background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: '10px 6px' }}>
            <div style={{ color: T.muted, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>{k}</div>
            <div style={{ color: T.gold, fontWeight: 800, fontSize: 18 }}>{v}</div>
          </div>
        ))}
      </div>

      <div className="flex gap-1 overflow-x-auto" style={{ borderBottom: `1px solid ${T.line}`, paddingBottom: 6, marginBottom: 12 }}>
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} style={{ whiteSpace: 'nowrap', padding: '8px 12px', borderRadius: 8, fontWeight: 800, fontSize: 13, background: tab === k ? T.gold : 'transparent', color: tab === k ? '#10190F' : T.cream, border: tab === k ? 'none' : `1px solid ${T.line}` }}>{label}</button>
        ))}
      </div>

      {(tab === 'grids' || (tab === 'admin' && isAdmin)) && (
        <div className="space-y-3">
          {gl.length === 0 && <Panel title="No games picked yet" sub="This practice pool needs its games. The admin picks them in the Admin tab (Practice games)." />}
          {tab === 'grids' && !entry && <JoinPanel state={state} flash={flash} setMe={setMe} reload={reload} pool={pool} />}
          {tab === 'grids' && entry && <MePanel state={state} entry={entry} mine={mine} open={open} onLogout={() => setMe(null)} />}
          {gl.length > 0 && <GameTabs games={gl} states={games} gid={gid} setGid={(id) => { setPicked(true); setGameId(id); }} />}
          {gl.length > 0 && <div id="xm-grid" style={{ scrollMarginTop: 8 }} />}
          {gl.length > 0 && <GamePanel state={state} games={games} game={gl.find(g => g.id === gid) || gl[0]} me={entry} onCell={onCell} adminAssign={tab === 'admin' && isAdmin ? assignTo : null} />}
          {tab === 'admin' && isAdmin && <AdminPanel state={state} games={games} adminHash={adminHash} run={run} busy={busy} assignTo={assignTo} setAssignTo={setAssignTo} flash={flash} beta={beta} pool={pool} />}
        </div>
      )}
      {tab === 'money' && <Money state={state} games={games} />}
      {tab === 'entries' && <Entries state={state} games={games} me={entry} />}
      {tab === 'rules' && <Rules state={state} />}
    </Shell>
  );
}


// ---- decoration (purely visual): football-field stripes + a bouncing football; the Lights/Snow pieces from the Christmas version are gone ----
const THEME_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Bungee&family=Lilita+One&display=swap');
@keyframes xm-fall { 0% { transform: translateY(-5vh) translateX(0); opacity: 0; } 10% { opacity: .9; } 100% { transform: translateY(105vh) translateX(var(--dx)); opacity: .2; } }
@keyframes xm-twinkle { 0%,100% { opacity: 1; filter: brightness(1.25); } 50% { opacity: .45; filter: brightness(.8); } }
@keyframes xm-clashL { 0%,55%,100% { transform: translateX(-14px) rotate(-3deg); } 70% { transform: translateX(8px) rotate(4deg); } 80% { transform: translateX(-4px) rotate(-1deg); } }
@keyframes xm-clashR { 0%,55%,100% { transform: translateX(14px) rotate(3deg); } 70% { transform: translateX(-8px) rotate(-4deg); } 80% { transform: translateX(4px) rotate(1deg); } }
@keyframes xm-spark2 { 0%,62%,100% { opacity: 0; transform: scale(.3); } 70% { opacity: 1; transform: scale(1.25); } 85% { opacity: 0; transform: scale(1.6); } }
.xm-clashL { animation: xm-clashL 2.4s ease-in-out infinite; } .xm-clashR { animation: xm-clashR 2.4s ease-in-out infinite; } .xm-spark2 { animation: xm-spark2 2.4s ease-in-out infinite; }
@keyframes xm-burn { 0% { border-color: #FFD23F; box-shadow: 0 0 4px 1px #FF7A00, 0 0 10px 3px rgba(255,170,0,.85), 0 -3px 9px 1px rgba(255,90,0,.8); } 33% { border-color: #FF7A1A; box-shadow: 0 0 7px 2px #FF4A00, 0 0 15px 4px rgba(255,120,0,.8), 0 -5px 12px 2px rgba(255,200,0,.7); } 66% { border-color: #FFC21F; box-shadow: 0 0 5px 1px #FF9A00, 0 0 12px 5px rgba(255,80,0,.75), 0 -4px 10px 2px rgba(255,60,0,.8); } 100% { border-color: #FF4A00; box-shadow: 0 0 9px 3px #FF3A00, 0 0 19px 6px rgba(255,140,0,.7), 0 -6px 13px 2px rgba(255,220,60,.75); } }
@keyframes xm-flick { 0% { transform: translateY(0) scale(1,1) rotate(-4deg); opacity: .95; } 50% { transform: translateY(-3px) scale(1.1,1.35) rotate(4deg); opacity: 1; } 100% { transform: translateY(0) scale(.95,1.1) rotate(-2deg); opacity: .9; } }
@keyframes xm-bluebag { 0% { filter: drop-shadow(0 0 4px #1E78FF) drop-shadow(0 0 10px #35A7FF) drop-shadow(0 -4px 8px #7FD0FF); } 25% { filter: drop-shadow(0 0 7px #2F8CFF) drop-shadow(0 0 16px #1E5CFF) drop-shadow(0 -7px 12px #A6E3FF); } 50% { filter: drop-shadow(0 0 5px #1E78FF) drop-shadow(0 0 13px #4FB6FF) drop-shadow(0 -5px 9px #5CC2FF); } 75% { filter: drop-shadow(0 0 8px #2F8CFF) drop-shadow(0 0 20px #1E5CFF) drop-shadow(0 -8px 13px #B9ECFF); } 100% { filter: drop-shadow(0 0 4px #1E78FF) drop-shadow(0 0 11px #35A7FF) drop-shadow(0 -4px 8px #7FD0FF); } }
@keyframes xm-minute { 0%,100% { transform: rotate(-2deg) scale(1); } 50% { transform: rotate(-2deg) scale(1.05); } }
.xm-minute { animation: xm-minute 2.2s ease-in-out infinite; }
@keyframes xm-glowtxt { 0%,100% { text-shadow: 0 0 8px rgba(235,194,90,.55), 0 0 22px rgba(235,194,90,.35); } 50% { text-shadow: 0 0 14px rgba(255,225,130,.95), 0 0 36px rgba(235,194,90,.7); } }
@keyframes xm-bounce { 0%,100% { transform: translateY(0) rotate(0deg); } 50% { transform: translateY(-9px) rotate(180deg); } }
@keyframes xm-glow { 0%,100% { box-shadow: 0 0 6px 1px #43C46F; } 50% { box-shadow: 0 0 16px 4px #7CF5A4; } }
@keyframes xm-mine { 0%,100% { text-shadow: 0 0 3px #B26BFF, 0 0 6px #B26BFF; } 50% { text-shadow: 0 0 6px #D3A8FF, 0 0 12px #B26BFF, 0 0 18px #B26BFF; } }
@keyframes xm-pend { 0%,100% { box-shadow: 0 0 5px 1px #6AA7FF; } 50% { box-shadow: 0 0 11px 2px #6AA7FF; } }
@keyframes xm-spark { 0%,100% { opacity: 0; transform: scale(.4) rotate(0deg); } 50% { opacity: 1; transform: scale(1.1) rotate(90deg); } }
@media (prefers-reduced-motion: reduce) { .xm-fl, .xm-burnbox, .xm-bluebag, .xm-minute, .xm-clashL, .xm-clashR, .xm-spark2, .xm-snow, .xm-bulb, .xm-ball, .xm-win, .xm-pend, .xm-sp { animation: none !important; } }
`;
// Two generic helmets (not any team's logo) that keep clashing: AFC in red on the left, NFC in blue on the right.
function Helmet({ color, dark, label, flip, size = 84 }) {
  return (
    <svg width={size} height={size * 0.8} viewBox="0 0 110 88" aria-hidden="true" style={{ display: 'block', overflow: 'visible' }}>
      <g transform={flip ? 'translate(110 0) scale(-1 1)' : undefined}>
        <path d="M8 52 C6 24 28 8 54 9 C76 10 92 26 94 48 L94 58 L72 60 L68 72 L30 72 C16 70 8 62 8 52 Z" fill={color} stroke="#0a0f0c" strokeWidth="3" strokeLinejoin="round" />
        <path d="M22 30 Q52 4 86 28" fill="none" stroke="#F7F1E3" strokeWidth="5" strokeLinecap="round" />
        <path d="M24 30 Q54 8 86 28" fill="none" stroke={dark} strokeWidth="1.5" opacity="0.6" />
        <circle cx="52" cy="50" r="7" fill="#0a0f0c" opacity="0.85" />
        <path d="M88 44 L106 47 L106 66 L90 70 M90 54 L106 56 M89 62 L105 63" fill="none" stroke="#D9D9D9" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M30 72 L36 80 L62 80 L68 72" fill="#222" stroke="#0a0f0c" strokeWidth="2" />
      </g>
      <text x={flip ? 62 : 48} y="42" textAnchor="middle" fontFamily="'Bungee', Impact, sans-serif" fontSize="15" letterSpacing="0.5" fill="#FFFFFF" stroke="#0a0f0c" strokeWidth="1" paintOrder="stroke">{label}</text>
    </svg>
  );
}
function HelmetClash() {
  return (
    <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', paddingBottom: 4 }}>
      <div className="xm-clashL"><Helmet color="#C8312B" dark="#6e0f0b" label="AFC" /></div>
      <div className="xm-spark2" style={{ position: 'absolute', left: '50%', top: '38%', marginLeft: -16, fontSize: 30, lineHeight: 1 }}>💥</div>
      <div className="xm-clashR"><Helmet color="#1F5FBF" dark="#0b2a5a" label="NFC" flip /></div>
    </div>
  );
}
// faint pocket watch behind the header — it's a MINUTE pool
const WATCH_BG = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='340' viewBox='0 -20 300 360'><path d='M150 18 q-14 -10 -14 -24 M150 18 q14 -10 14 -24' fill='none' stroke='%23EBC25A' stroke-width='5'/><circle cx='150' cy='46' r='20' fill='none' stroke='%23EBC25A' stroke-width='7'/><rect x='136' y='62' width='28' height='20' rx='4' fill='none' stroke='%23EBC25A' stroke-width='6'/><circle cx='150' cy='190' r='126' fill='none' stroke='%23EBC25A' stroke-width='8'/><circle cx='150' cy='190' r='114' fill='none' stroke='%23EBC25A' stroke-width='3'/><line x1='150.0' y1='84.0' x2='150.0' y2='98.0' stroke='%23EBC25A' stroke-width='4'/><line x1='161.1' y1='84.6' x2='160.3' y2='91.5' stroke='%23EBC25A' stroke-width='2'/><line x1='172.0' y1='86.3' x2='170.6' y2='93.2' stroke='%23EBC25A' stroke-width='2'/><line x1='182.8' y1='89.2' x2='180.6' y2='95.8' stroke='%23EBC25A' stroke-width='2'/><line x1='193.1' y1='93.2' x2='190.3' y2='99.6' stroke='%23EBC25A' stroke-width='2'/><line x1='203.0' y1='98.2' x2='196.0' y2='110.3' stroke='%23EBC25A' stroke-width='4'/><line x1='212.3' y1='104.2' x2='208.2' y2='109.9' stroke='%23EBC25A' stroke-width='2'/><line x1='220.9' y1='111.2' x2='216.2' y2='116.4' stroke='%23EBC25A' stroke-width='2'/><line x1='228.8' y1='119.1' x2='223.6' y2='123.8' stroke='%23EBC25A' stroke-width='2'/><line x1='235.8' y1='127.7' x2='230.1' y2='131.8' stroke='%23EBC25A' stroke-width='2'/><line x1='241.8' y1='137.0' x2='229.7' y2='144.0' stroke='%23EBC25A' stroke-width='4'/><line x1='246.8' y1='146.9' x2='240.4' y2='149.7' stroke='%23EBC25A' stroke-width='2'/><line x1='250.8' y1='157.2' x2='244.2' y2='159.4' stroke='%23EBC25A' stroke-width='2'/><line x1='253.7' y1='168.0' x2='246.8' y2='169.4' stroke='%23EBC25A' stroke-width='2'/><line x1='255.4' y1='178.9' x2='248.5' y2='179.7' stroke='%23EBC25A' stroke-width='2'/><line x1='256.0' y1='190.0' x2='242.0' y2='190.0' stroke='%23EBC25A' stroke-width='4'/><line x1='255.4' y1='201.1' x2='248.5' y2='200.3' stroke='%23EBC25A' stroke-width='2'/><line x1='253.7' y1='212.0' x2='246.8' y2='210.6' stroke='%23EBC25A' stroke-width='2'/><line x1='250.8' y1='222.8' x2='244.2' y2='220.6' stroke='%23EBC25A' stroke-width='2'/><line x1='246.8' y1='233.1' x2='240.4' y2='230.3' stroke='%23EBC25A' stroke-width='2'/><line x1='241.8' y1='243.0' x2='229.7' y2='236.0' stroke='%23EBC25A' stroke-width='4'/><line x1='235.8' y1='252.3' x2='230.1' y2='248.2' stroke='%23EBC25A' stroke-width='2'/><line x1='228.8' y1='260.9' x2='223.6' y2='256.2' stroke='%23EBC25A' stroke-width='2'/><line x1='220.9' y1='268.8' x2='216.2' y2='263.6' stroke='%23EBC25A' stroke-width='2'/><line x1='212.3' y1='275.8' x2='208.2' y2='270.1' stroke='%23EBC25A' stroke-width='2'/><line x1='203.0' y1='281.8' x2='196.0' y2='269.7' stroke='%23EBC25A' stroke-width='4'/><line x1='193.1' y1='286.8' x2='190.3' y2='280.4' stroke='%23EBC25A' stroke-width='2'/><line x1='182.8' y1='290.8' x2='180.6' y2='284.2' stroke='%23EBC25A' stroke-width='2'/><line x1='172.0' y1='293.7' x2='170.6' y2='286.8' stroke='%23EBC25A' stroke-width='2'/><line x1='161.1' y1='295.4' x2='160.3' y2='288.5' stroke='%23EBC25A' stroke-width='2'/><line x1='150.0' y1='296.0' x2='150.0' y2='282.0' stroke='%23EBC25A' stroke-width='4'/><line x1='138.9' y1='295.4' x2='139.7' y2='288.5' stroke='%23EBC25A' stroke-width='2'/><line x1='128.0' y1='293.7' x2='129.4' y2='286.8' stroke='%23EBC25A' stroke-width='2'/><line x1='117.2' y1='290.8' x2='119.4' y2='284.2' stroke='%23EBC25A' stroke-width='2'/><line x1='106.9' y1='286.8' x2='109.7' y2='280.4' stroke='%23EBC25A' stroke-width='2'/><line x1='97.0' y1='281.8' x2='104.0' y2='269.7' stroke='%23EBC25A' stroke-width='4'/><line x1='87.7' y1='275.8' x2='91.8' y2='270.1' stroke='%23EBC25A' stroke-width='2'/><line x1='79.1' y1='268.8' x2='83.8' y2='263.6' stroke='%23EBC25A' stroke-width='2'/><line x1='71.2' y1='260.9' x2='76.4' y2='256.2' stroke='%23EBC25A' stroke-width='2'/><line x1='64.2' y1='252.3' x2='69.9' y2='248.2' stroke='%23EBC25A' stroke-width='2'/><line x1='58.2' y1='243.0' x2='70.3' y2='236.0' stroke='%23EBC25A' stroke-width='4'/><line x1='53.2' y1='233.1' x2='59.6' y2='230.3' stroke='%23EBC25A' stroke-width='2'/><line x1='49.2' y1='222.8' x2='55.8' y2='220.6' stroke='%23EBC25A' stroke-width='2'/><line x1='46.3' y1='212.0' x2='53.2' y2='210.6' stroke='%23EBC25A' stroke-width='2'/><line x1='44.6' y1='201.1' x2='51.5' y2='200.3' stroke='%23EBC25A' stroke-width='2'/><line x1='44.0' y1='190.0' x2='58.0' y2='190.0' stroke='%23EBC25A' stroke-width='4'/><line x1='44.6' y1='178.9' x2='51.5' y2='179.7' stroke='%23EBC25A' stroke-width='2'/><line x1='46.3' y1='168.0' x2='53.2' y2='169.4' stroke='%23EBC25A' stroke-width='2'/><line x1='49.2' y1='157.2' x2='55.8' y2='159.4' stroke='%23EBC25A' stroke-width='2'/><line x1='53.2' y1='146.9' x2='59.6' y2='149.7' stroke='%23EBC25A' stroke-width='2'/><line x1='58.2' y1='137.0' x2='70.3' y2='144.0' stroke='%23EBC25A' stroke-width='4'/><line x1='64.2' y1='127.7' x2='69.9' y2='131.8' stroke='%23EBC25A' stroke-width='2'/><line x1='71.2' y1='119.1' x2='76.4' y2='123.8' stroke='%23EBC25A' stroke-width='2'/><line x1='79.1' y1='111.2' x2='83.8' y2='116.4' stroke='%23EBC25A' stroke-width='2'/><line x1='87.7' y1='104.2' x2='91.8' y2='109.9' stroke='%23EBC25A' stroke-width='2'/><line x1='97.0' y1='98.2' x2='104.0' y2='110.3' stroke='%23EBC25A' stroke-width='4'/><line x1='106.9' y1='93.2' x2='109.7' y2='99.6' stroke='%23EBC25A' stroke-width='2'/><line x1='117.2' y1='89.2' x2='119.4' y2='95.8' stroke='%23EBC25A' stroke-width='2'/><line x1='128.0' y1='86.3' x2='129.4' y2='93.2' stroke='%23EBC25A' stroke-width='2'/><line x1='138.9' y1='84.6' x2='139.7' y2='91.5' stroke='%23EBC25A' stroke-width='2'/><text x='186.0' y='134.6' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>1</text><text x='212.4' y='161.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>2</text><text x='222.0' y='197.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>3</text><text x='212.4' y='233.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>4</text><text x='186.0' y='259.4' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>5</text><text x='150.0' y='269.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>6</text><text x='114.0' y='259.4' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>7</text><text x='87.6' y='233.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>8</text><text x='78.0' y='197.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>9</text><text x='87.6' y='161.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>10</text><text x='114.0' y='134.6' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>11</text><text x='150.0' y='125.0' text-anchor='middle' font-family='Georgia,serif' font-weight='bold' font-size='22' fill='%23EBC25A'>12</text><line x1='150.0' y1='190.0' x2='107.4' y2='160.2' stroke='%23EBC25A' stroke-width='8' stroke-linecap='round'/><line x1='150.0' y1='190.0' x2='219.3' y2='150.0' stroke='%23EBC25A' stroke-width='5' stroke-linecap='round'/><line x1='150.0' y1='174.0' x2='150.0' y2='274.0' stroke='%23EBC25A' stroke-width='2' stroke-linecap='round'/><circle cx='150' cy='190' r='7' fill='%23EBC25A'/></svg>\")";
const CANDY = 'repeating-linear-gradient(135deg, #8B1E1A 0 12px, #EBC25A 12px 24px)';

// faint score-change art: a field goal with a football flying through it and scores popping up
const SCORE_SVG = `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='340' viewBox='0 0 300 340'>
<g fill='none' stroke='#FF9A1F' stroke-width='7' stroke-linecap='round' stroke-linejoin='round'>
<path d='M150 330 V210'/><path d='M70 210 H230'/><path d='M70 210 V50'/><path d='M230 210 V50'/><path d='M40 330 H260' stroke-width='5'/></g>
<g transform='translate(150 120) rotate(-28)'><ellipse rx='46' ry='26' fill='#EBC25A' stroke='#EBC25A' stroke-width='4'/><path d='M-14 0 H14 M-8 -7 V7 M0 -7 V7 M8 -7 V7' stroke='#10190F' stroke-width='4' stroke-linecap='round'/></g>
<g font-family='Impact,Arial Black,sans-serif' font-weight='900' fill='#EBC25A'><text x='8' y='96' font-size='34' transform='rotate(-12 8 96)'>+3</text><text x='238' y='84' font-size='38' transform='rotate(10 238 84)'>+7</text><text x='232' y='262' font-size='30' transform='rotate(-8 232 262)'>+6</text><text x='4' y='250' font-size='28' transform='rotate(8 4 250)'>+2</text></g>
</svg>`;
const SCORE_BG = `url("data:image/svg+xml;utf8,${encodeURIComponent(SCORE_SVG)}")`;

function Shell({ children, right, beta, kicker, subtitle, bgMode = 'both' }) {
  const showWatch = bgMode !== 'change'; const showScore = bgMode !== 'minute';
  const both = bgMode === 'both';
  return (
    <div style={{ background: T.bg, color: T.cream, minHeight: '100vh' }}>
      <style>{THEME_CSS}</style>
      {beta && <div style={{ background: T.gold, color: '#10190F', textAlign: 'center', fontWeight: 800, letterSpacing: 1, fontSize: 13, padding: '6px 8px' }}>🧪 BETA TEST — practice pool with random real NFL games. Nothing here counts and no money changes hands.</div>}
      <div style={{ background: 'linear-gradient(180deg,#1B3B2A 0%,#0B1510 100%)', position: 'relative', overflow: 'hidden' }}>
        {showWatch && <div style={{ position: 'absolute', inset: 0, opacity: 0.2, backgroundImage: WATCH_BG, backgroundSize: both ? '200px 227px' : '270px 306px', backgroundRepeat: 'no-repeat', backgroundPosition: both ? 'right 3% center' : 'right 6% center' }} />}
        {showScore && <div style={{ position: 'absolute', inset: 0, opacity: 0.22, backgroundImage: SCORE_BG, backgroundSize: both ? '200px 227px' : '270px 306px', backgroundRepeat: 'no-repeat', backgroundPosition: both ? 'right 36% center' : 'right 6% center' }} />}
        <div style={{ position: 'absolute', inset: 0, opacity: 0.18, backgroundImage: 'radial-gradient(circle at 15% 30%, #fff 1.5px, transparent 2px), radial-gradient(circle at 70% 60%, #fff 1.2px, transparent 2px), radial-gradient(circle at 45% 15%, #fff 1px, transparent 2px)', backgroundSize: '90px 90px, 120px 120px, 70px 70px' }} />
        <div className="max-w-3xl mx-auto px-4 py-6 flex items-start justify-between gap-3" style={{ position: 'relative' }}>
          <div>
            <a href="#/" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: T.cream, fontSize: 12.5, fontWeight: 800, textDecoration: 'none', background: 'rgba(0,0,0,.35)', border: `1px solid ${T.line}`, borderRadius: 8, padding: '5px 10px', marginBottom: 8 }}>← All Pools</a>
            <div style={{ color: T.muted, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>{kicker || '🏈 Sun Jan 31 · two championship games · one entry'}</div>
            <h1 style={{ fontFamily: "'Bungee', 'Lilita One', Impact, Haettenschweiler, sans-serif", fontSize: 'clamp(25px, 7.2vw, 46px)', letterSpacing: 1, color: T.gold, lineHeight: 1.05, textTransform: 'uppercase', marginTop: 4 }}>Boxes of Beef<br /><span style={{ color: T.red, textShadow: '0 0 1px #000' }}>Championship Week</span></h1>
            <div className="xm-minute" style={{ display: 'inline-block', marginTop: 10, fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", fontSize: 'clamp(16px, 4.6vw, 24px)', letterSpacing: 1, color: '#10190F', background: T.gold, border: '3px solid #10190F', boxShadow: `0 0 0 2px ${T.gold}, 0 0 18px rgba(235,194,90,.65)`, borderRadius: 10, padding: '4px 14px', textTransform: 'uppercase', transform: 'rotate(-2deg)' }}>⏱ Minute Pool + 🔥 Score-Change Pool!</div>
            <div style={{ color: T.cream, marginTop: 8, fontSize: 14, opacity: 0.9 }}>{subtitle || 'AFC Championship · NFC Championship'}</div>
            <div style={{ color: T.gold, marginTop: 6, fontSize: 13, fontWeight: 800 }}>🥩 A Grade A Beef Pools special · $30 a box covers both games</div>
          </div>
          <div className="flex flex-col items-end gap-2">
            {right}
          </div>
        </div>
        <div style={{ position: 'relative' }}><HelmetClash /></div>
        <div style={{ height: 10, background: CANDY }} />
      </div>
      <div className="max-w-3xl mx-auto px-4 py-4" style={{ paddingBottom: 90 }}>{children}</div>
    </div>
  );
}

function JoinPanel({ state, flash, setMe, reload, pool }) {
  const [mode, setMode] = useState('join');
  const [f, setF] = useState({ name: '', email: '', pin: '' });
  const [busy, setBusy] = useState(false);
  const canJoin = state.config.joinOpen !== false && !state.config.locked;
  // Name suggestions while logging in: entries whose name contains what's been typed (nothing shown once the name is complete).
  const typed = f.name.trim().toLowerCase();
  const suggestions = typed ? state.entries.map(e => e.name).filter(n => n.toLowerCase().includes(typed) && n.toLowerCase() !== typed).slice(0, 6) : [];
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api({ action: mode === 'join' ? 'join' : 'login', name: f.name, email: f.email, pin: f.pin }, pool);
      setMe({ entryId: r.entryId, pin: f.pin, name: f.name.trim() });
      await reload();
      flash(mode === 'join' ? 'You’re in! Now tap squares below. Remember your PIN.' : r.newPin ? 'PIN saved — remember it!' : 'Welcome back.');
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  return (
    <Panel title={canJoin ? 'Get in the pools' : 'Log in'} sub={canJoin ? `Joining is free — each box you pick costs ${B.money(state.config.entryFee)} and is in both games. Pick a PIN (4–8 digits) to protect your boxes.` : 'Entries are closed. Log in to see your squares.'}>
      <div className="flex gap-2 mb-2">
        {canJoin && <Btn small kind={mode === 'join' ? 'gold' : 'ghost'} onClick={() => setMode('join')}>New entry</Btn>}
        <Btn small kind={mode === 'login' ? 'gold' : 'ghost'} onClick={() => setMode('login')}>I already entered</Btn>
      </div>
      <div className="space-y-2">
        <input value={f.name} onChange={e => setF(x => ({ ...x, name: e.target.value }))} placeholder={mode === 'login' ? 'Start typing your name' : 'Your full name (first and last)'} autoComplete="off" style={inputStyle} />
        {mode === 'login' && suggestions.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {suggestions.map(n => <button key={n} type="button" onClick={() => setF(x => ({ ...x, name: n }))} style={{ background: T.panel2, border: `1px solid ${T.line}`, color: T.cream, borderRadius: 999, padding: '4px 12px', fontSize: 13, fontWeight: 700 }}>{n}</button>)}
          </div>
        )}
        {mode === 'join' && <input type="email" value={f.email} onChange={e => setF(x => ({ ...x, email: e.target.value }))} placeholder="Your email address (so the organizer can reach you)" autoComplete="email" style={inputStyle} />}
        <input type="password" inputMode="numeric" value={f.pin} onChange={e => setF(x => ({ ...x, pin: e.target.value }))} onKeyDown={e => e.key === 'Enter' && submit()} placeholder={mode === 'join' ? 'Choose a 4–8 digit PIN' : 'Your PIN (or choose one if the organizer added you)'} style={inputStyle} />
        <Btn disabled={busy || !f.name.trim() || f.pin.length < 4 || (mode === 'join' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim()))} onClick={submit}>{mode === 'join' ? 'Enter the pools' : 'Log in'}</Btn>
      </div>
    </Panel>
  );
}

function MePanel({ state, entry, mine, open, onLogout }) {
  const cap = B.squareCap(state);
  return (
    <Panel tone={T.gold}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div><b style={{ color: T.gold }}>{entry.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>· {mine.length} box{mine.length === 1 ? '' : 'es'} = {B.money(B.owedBy(state, entry.id))} · {B.paidBy(entry) >= B.owedBy(state, entry.id) && mine.length > 0 ? '✅ paid' : B.paidBy(entry) > 0 ? `paid ${B.money(B.paidBy(entry))} — ${B.money(Math.max(0, B.owedBy(state, entry.id) - B.paidBy(entry)))} to go` : '⏳ not paid yet'}</span></div>
        <span className="flex gap-3 items-center">
          <button className="underline" style={{ color: T.muted, fontSize: 12 }} onClick={onLogout}>not you?</button>
        </span>
      </div>
      <div style={{ fontSize: 14, marginTop: 4 }}>
        {open ? <>You have <b>{mine.length}</b> square{mine.length === 1 ? '' : 's'}{cap ? ` (up to ${cap})` : ''}. Tap any open square to take it{cap ? ` — the limit is ${cap} per person for now` : ' — you can take as many as you like'}. Tap one of yours to give it back.</> : <>Squares are locked. You have {mine.length}.</>}
      </div>
      {B.owedBy(state, entry.id) > B.paidBy(entry) && !state.config.beta && state.config.payInfo && <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{state.config.payInfo}</div>}
    </Panel>
  );
}

// Flames licking around the box that's on the clock. `blue` = the cold-blue version used on the money bag.
function Flames({ blue }) {
  const spots = [
    { l: '2%', t: -11, d: 0 }, { l: '36%', t: -14, d: 0.25 }, { l: '68%', t: -11, d: 0.5 },
    { l: '-9%', t: '38%', d: 0.15 }, { l: '84%', t: '38%', d: 0.4 },
    { l: '10%', t: '82%', d: 0.3 }, { l: '58%', t: '82%', d: 0.6 },
  ];
  return (
    <>
      {spots.map((f, i) => (
        <span key={i} className="xm-fl" aria-hidden="true" style={{ position: 'absolute', left: f.l, top: f.t, fontSize: blue ? 15 : 13, lineHeight: 1, pointerEvents: 'none', zIndex: 4, filter: blue ? 'hue-rotate(195deg) saturate(1.6) brightness(1.15)' : undefined, animation: `xm-flick ${0.7 + (i % 3) * 0.13}s ease-in-out ${f.d}s infinite alternate` }}>🔥</span>
      ))}
    </>
  );
}

// A money bag with the winner's full name on it and what they've won underneath. The person on the clock gets blue flames.
function MoneyBag({ name, amount, minutes, onClock, unit = 'min' }) {
  const parts = String(name || '').trim().split(/\s+/);
  const lines = parts.length > 2 ? [parts.slice(0, Math.ceil(parts.length / 2)).join(' '), parts.slice(Math.ceil(parts.length / 2)).join(' ')] : parts;
  const longest = Math.max(...lines.map(l => l.length), 1);
  const fs = Math.max(8.5, Math.min(16, 78 / (longest * 0.62)));
  return (
    <div style={{ position: 'relative', width: 112, textAlign: 'center' }}>
      <div className={onClock ? 'xm-bluebag' : undefined} style={{ animation: onClock ? 'xm-bluebag 0.9s ease-in-out infinite' : undefined }}>
        <svg width="104" height="112" viewBox="0 0 120 130" aria-hidden="true" style={{ display: 'block', margin: '0 auto' }}>
          <path d="M44 22 Q60 6 76 22 L72 34 L48 34 Z" fill="#B8873A" stroke="#4a2f0d" strokeWidth="3" strokeLinejoin="round" />
          <path d="M40 24 Q34 10 46 8 Q52 14 60 14 Q68 14 74 8 Q86 10 80 24" fill="none" stroke="#4a2f0d" strokeWidth="3" strokeLinecap="round" />
          <path d="M48 34 C10 52 4 96 18 114 C30 126 90 126 102 114 C116 96 110 52 72 34 Z" fill={onClock ? '#C99A4A' : '#C79444'} stroke="#4a2f0d" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M46 36 L74 36" stroke="#4a2f0d" strokeWidth="5" strokeLinecap="round" />
          <text x="60" y="62" textAnchor="middle" fontFamily="'Bungee', Impact, sans-serif" fontSize="22" fill="#2f4a12" stroke="#F4E3A8" strokeWidth="0.8" paintOrder="stroke">$</text>
          {lines.map((l, i) => (
            <text key={i} x="60" y={(lines.length === 1 ? 86 : 78) + i * (fs + 2)} textAnchor="middle" fontFamily="'Bungee', Impact, Arial Black, sans-serif" fontSize={fs} fill="#FFF8DC" stroke="#3a2408" strokeWidth="2.2" paintOrder="stroke" strokeLinejoin="round">{l}</text>
          ))}
        </svg>
      </div>
      <div style={{ fontFamily: "'Bungee', Impact, sans-serif", fontSize: 18, color: onClock ? '#8FD3FF' : T.gold, textShadow: onClock ? '0 0 10px #2F8CFF' : '0 0 6px rgba(235,194,90,.5)', marginTop: 2 }}>{B.money(amount)}</div>
      <div style={{ color: T.muted, fontSize: 11 }}>{onClock ? '🔵 on the clock · ' : ''}{minutes} {unit}{minutes === 1 ? '' : 's'}</div>
    </div>
  );
}

function GameTabs({ games, states, gid, setGid }) {
  const FONT = "'Bungee', 'Lilita One', Impact, sans-serif";
  const go = (id) => { setGid(id); setTimeout(() => { const el = document.getElementById('xm-grid'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); };
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: games.length > 1 ? 'repeat(auto-fit, minmax(210px, 1fr))' : '1fr' }}>
      {games.map(g => {
        const gs = states[g.id]; const on = g.id === gid; const change = g.mode === 'change';
        const bg = change ? '#FF9A1F' : T.gold;
        return (
          <button key={g.id} onClick={() => go(g.id)} style={{ textAlign: 'center', fontFamily: FONT, textTransform: 'uppercase', color: '#10190F', background: bg, border: '3px solid #10190F', borderRadius: 12, padding: '10px 8px', letterSpacing: 0.5, opacity: on ? 1 : 0.72, transform: on ? 'scale(1.02)' : 'none', boxShadow: on ? `0 0 0 2px ${bg}, 0 0 20px ${change ? 'rgba(255,140,0,.75)' : 'rgba(235,194,90,.7)'}` : 'none' }}>
            <div style={{ fontSize: 'clamp(15px, 4.2vw, 19px)', lineHeight: 1.15 }}>{change ? '🔥 Score-Change Pool' : '⏱ Minute Pool'}</div>
            <div style={{ fontFamily: 'inherit', fontSize: 12, marginTop: 3 }}>{g.tbd ? g.short : (g.short || `${g.away} @ ${g.home}`)}</div>
            <div style={{ fontFamily: 'system-ui, sans-serif', fontWeight: 800, fontSize: 11.5, textTransform: 'none', marginTop: 2, color: gs?.state === 'in' ? '#0B3D91' : '#10190F' }}>{gs && gs.state !== 'pre' ? `${gs.away.score}–${gs.home.score} · ${fmtStatus(g, gs)}` : g.when.replace(/^[A-Za-z]{3} (Jan|Dec) \d+ · /, '')}</div>
            <div style={{ fontFamily: 'system-ui, sans-serif', fontWeight: 800, fontSize: 11, textTransform: 'none', marginTop: 4 }}>{on ? '▼ showing below' : 'Tap to see the grid ▼'}</div>
          </button>
        );
      })}
    </div>
  );
}

function GamePanel({ state, games, game, me, onCell, adminAssign }) {
  const gs = games[game.id];
  const settled = useMemo(() => B.settleGame(state, gs, game.id), [state, gs, game.id]);
  const live = B.liveSquare(state, gs, game.id);
  const isChange = B.gameMode(state, game.id) === 'change';
  const nChanges = B.changesFor(gs).length;
  const perMin = isChange ? B.changeAmount(state, gs, game.id) : B.minuteAmount(state); // what ONE payout is worth in this game
  const potNow = isChange ? B.changePot(state, game.id) : B.pots(state).perGame;
  const refund = B.zeroRefund(state, game.id);
  const unit = isChange ? 'score' : 'min';
  const [showAll, setShowAll] = useState(false);
  const winMap = {}; settled.forEach(p => { if (p.square != null) (winMap[p.square] = winMap[p.square] || []).push(p.label); });
  const tally = {}; settled.forEach(p => { if (p.ownerId) tally[p.ownerId] = (tally[p.ownerId] || 0) + 1; });
  const liveOwner = live != null ? state.squares[live] : null;
  // one money bag per person, in the order they first won; whoever is on the clock right now gets a bag too (even before their first minute is decided)
  const bagIds = Object.keys(tally).sort((x, y) => settled.find(p => p.ownerId === x).idx - settled.find(p => p.ownerId === y).idx);
  if (refund && !bagIds.includes(refund.ownerId)) bagIds.push(refund.ownerId);
  if (liveOwner && !bagIds.includes(liveOwner)) bagIds.push(liveOwner);
  const nameOf = (id) => state.entries.find(e => e.id === id)?.name;
  const ax = B.axesFor(state.axes, game.id);
  const line = (side) => { const l = gs?.[side]?.lines || []; return [0, 1, 2, 3].map(i => (l[i] == null ? '–' : l[i])).concat(l.length > 4 ? [l.slice(4).reduce((s, x) => s + x, 0)] : []); };
  return (
    <Panel title={game.label} sub={`${isChange ? '🔥 Score-change pool' : '⏱ Minute pool'} · ${gs && gs.state !== 'pre' ? `${game.when} · ${fmtStatus(game, gs)}` : game.when}`}>
      {/* scoreboard */}
      <div style={{ overflowX: 'auto', marginBottom: 10 }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead><tr style={{ color: T.muted, fontSize: 11 }}><th align="left"></th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th>{(gs?.away?.lines?.length || 0) > 4 && <th>OT</th>}<th>T</th></tr></thead>
          <tbody>
            {[['away', game.awayName], ['home', game.homeName]].map(([side, nm]) => (
              <tr key={side} style={{ borderTop: `1px solid ${T.line}` }}>
                <td style={{ padding: '4px 0', fontWeight: 800 }}>{nm}</td>
                {line(side).map((v, i) => <td key={i} align="center" style={{ color: T.muted }}>{v}</td>)}
                <td align="center" style={{ fontWeight: 900, color: T.gold }}>{gs && gs.state !== 'pre' ? gs[side].score : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {gs?.state === 'in' && (
        <div style={{ textAlign: 'center', margin: '0 0 10px', padding: '8px 10px', borderRadius: 12, background: 'linear-gradient(180deg, rgba(255,120,0,.22), rgba(255,200,0,.07))', border: '2px solid #FF8A1F', boxShadow: '0 0 16px rgba(255,120,0,.45)' }}>
          <div style={{ fontFamily: "'Bungee', Impact, sans-serif", color: '#FFD23F', fontSize: 'clamp(13px, 3.8vw, 17px)', letterSpacing: 0.5 }}>{isChange ? '🔥 Current score — this box:' : '🔥 Currently on the clock!:'}</div>
          <div style={{ fontFamily: "'Bungee', Impact, sans-serif", color: T.cream, fontSize: 'clamp(20px, 6vw, 30px)', lineHeight: 1.15, textShadow: '0 0 12px rgba(255,140,0,.8)' }}>
            {live == null ? <span style={{ fontSize: 14, color: T.muted }}>numbers not revealed yet</span> : liveOwner ? nameOf(liveOwner) : <span style={{ color: T.muted }}>nobody — empty box</span>}
          </div>
          <div style={{ color: T.muted, fontSize: 12 }}>{game.away} {gs.away.score} – {game.home} {gs.home.score}</div>
        </div>
      )}
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>
        <b style={{ color: T.cream }}>{game.homeName}</b> score across the top · <b style={{ color: T.cream }}>{game.awayName}</b> score down the side {ax ? '' : '· the 0–9 numbers are hidden until the commissioner reveals them before kickoff'}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto auto repeat(10, minmax(0,1fr))', gap: 2, maxWidth: 520, margin: '0 auto' }}>
        <div /><div />
        <div style={{ gridColumn: '3 / span 10', textAlign: 'center', background: 'rgba(210,59,52,0.18)', border: `1px solid ${T.red}`, color: '#FFB3AE', borderRadius: 4, fontWeight: 900, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase', padding: '2px 0' }}>{game.homeName} ▸</div>
        <div style={{ gridColumn: 1, gridRow: '3 / span 10', writingMode: 'vertical-rl', transform: 'rotate(180deg)', textAlign: 'center', background: 'rgba(67,196,111,0.15)', border: `1px solid ${T.green}`, color: '#A8F0C0', borderRadius: 4, fontWeight: 900, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase', padding: '0 3px' }}>{game.awayName}</div>
        <div /><div />
        {Array.from({ length: 10 }, (_, c) => <div key={c} align="center" style={{ background: T.red, color: '#fff', borderRadius: 4, fontWeight: 800, fontSize: 13, padding: '2px 0', textAlign: 'center' }}>{ax ? ax.cols[c] : '?'}</div>)}
        {Array.from({ length: 10 }, (_, r) => (
          <React.Fragment key={r}>
            <div style={{ background: T.green, color: '#06210F', borderRadius: 4, fontWeight: 800, fontSize: 13, padding: '0 6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{ax ? ax.rows[r] : '?'}</div>
            {Array.from({ length: 10 }, (_, c) => {
              const i = r * 10 + c; const owner = state.squares[i]; const isMine = me && owner === me.id; const w = winMap[i]; const myWin = !!w && isMine; const isLive = live === i;
              return (
                <div key={c} style={{ position: 'relative', minWidth: 0, zIndex: isLive ? 5 : 0 }}>
                {isLive && <div className="xm-burnbox" aria-hidden="true" style={{ position: 'absolute', inset: -2, borderRadius: 6, border: '3px solid #FFB020', pointerEvents: 'none', zIndex: 3, animation: 'xm-burn .7s ease-in-out infinite alternate' }} />}
                <button onClick={() => onCell(i)} title={owner ? nameOf(owner) : 'Open square'} className={myWin ? 'xm-win' : undefined}
                  style={{ width: '100%', animation: myWin ? 'xm-glow 1.6s ease-in-out infinite' : undefined, aspectRatio: '1 / 1', minWidth: 0, borderRadius: 4, fontSize: 10, fontWeight: 800, lineHeight: 1, padding: 0, overflow: 'hidden', position: 'relative',
                    background: owner ? '#E4E0D0' : '#0A130E', color: owner ? '#000' : T.line, fontWeight: 700,
                    border: myWin ? `2px solid ${T.green}` : w ? `2px dashed ${T.cream}` : `1px solid ${T.line}` }}>
                  {owner ? (isMine ? <span style={{ color: '#7A1FE0', fontWeight: 900, fontSize: 12, animation: 'xm-mine 2s ease-in-out infinite' }}>{initials(nameOf(owner))}</span> : initials(nameOf(owner))) : '·'}
                  {w && <>
                    {myWin && <>
                      <span className="xm-sp" style={{ position: 'absolute', top: 0, left: 1, fontSize: 9, color: '#CFFFE0', animation: 'xm-spark 1.4s ease-in-out infinite' }}>✦</span>
                      <span className="xm-sp" style={{ position: 'absolute', top: 2, right: 1, fontSize: 8, color: '#fff', animation: 'xm-spark 1.4s ease-in-out .5s infinite' }}>✦</span>
                      <span className="xm-sp" style={{ position: 'absolute', top: '40%', left: '45%', fontSize: 7, color: '#CFFFE0', animation: 'xm-spark 1.4s ease-in-out .9s infinite' }}>✦</span></>}
                    <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: myWin ? T.green : '#3A4A41', color: myWin ? '#06210F' : T.cream, fontSize: 7, fontWeight: 800, padding: '1px 0' }}>{w.length}×</span></>}
                </button>
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div style={{ color: T.muted, fontSize: 11, marginTop: 6 }}>
        <b style={{ color: '#C79BFF', textShadow: '0 0 6px #B26BFF' }}>glowing purple initials = your boxes</b> (everyone else’s are plain black) · <span style={{ color: T.cream }}>▢</span> square that has won at least once (badge = how many payouts) · <span style={{ color: T.green }}>■</span> ✨ a winning square that's yours {gs?.state === 'in' && <>🔥 flaming box = on the clock right now (not final)</>} · tap a square to see who has it
      </div>

      {/* minute-by-minute payouts for this game */}
      <div className="mt-3" style={{ fontSize: 13 }}>
        <div style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0' }}>
          {isChange ? (
            <div style={{ textAlign: 'center', padding: '8px 6px', marginBottom: 4, borderRadius: 12, background: 'rgba(255,140,0,.10)', border: `2px solid #FF8A1F`, boxShadow: '0 0 14px rgba(255,120,0,.4)' }}>
              <div style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: T.cream, fontSize: 'clamp(12px, 3.6vw, 15px)', textTransform: 'uppercase' }}>🔥 Every score change pays</div>
              <div style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: '#FFB020', fontSize: 'clamp(30px, 9vw, 44px)', lineHeight: 1.1, animation: 'xm-glowtxt 2.2s ease-in-out infinite' }}>{nChanges ? B.money(perMin) : B.money(potNow)}</div>
              <div style={{ color: T.muted, fontSize: 12 }}>{nChanges ? `${B.money(potNow)} pot ÷ ${nChanges} score change${nChanges === 1 ? '' : 's'} so far` : 'the whole pot is split across all the score changes in the game'}</div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '8px 6px', marginBottom: 4, borderRadius: 12, background: 'rgba(235,194,90,.10)', border: `2px solid ${T.gold}`, boxShadow: '0 0 14px rgba(235,194,90,.35)' }}>
              <span style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: T.gold, fontSize: 'clamp(24px, 7vw, 34px)', animation: 'xm-glowtxt 2.2s ease-in-out infinite' }}>{B.money(perMin)}</span>
              <span style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: T.cream, fontSize: 'clamp(13px, 3.8vw, 17px)', marginLeft: 8, textTransform: 'uppercase' }}>every game minute</span>
            </div>
          )}
          {isChange && refund && <div style={{ color: T.gold, fontSize: 12.5, fontWeight: 700, margin: '2px 0 4px' }}>💵 0-0 box refund: <b>{nameOf(refund.ownerId)}</b> gets their {B.money(refund.amount)} back (already taken out of the pot).</div>}
          <span style={{ color: T.muted, fontSize: 12 }}>{isChange
            ? (gs?.state === 'post' ? `Final: ${nChanges} score changes · ${B.money(potNow)} paid out in all` : `${nChanges} score change${nChanges === 1 ? '' : 's'} so far · the amount per change drops as more scoring happens and is final when the game ends`)
            : `${settled.length} of ${B.MINUTES} minutes decided · ${B.money(settled.length * perMin)} paid out so far`}</span>
        </div>
        {settled.length > 0 && (
          <div style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0' }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 2 }}>
              <span style={{ color: T.muted, fontSize: 12 }}>{isChange ? (showAll ? 'Every score change (newest first)' : 'Latest score changes') : (showAll ? 'Every minute so far (newest first)' : 'Latest minutes')}</span>
              {settled.length > 6 && <button onClick={() => setShowAll(v => !v)} style={{ color: T.gold, fontSize: 12, fontWeight: 800 }}>{showAll ? 'Show fewer' : `Show all ${settled.length}`}</button>}
            </div>
            {[...settled].reverse().slice(0, showAll ? 60 : 6).map(s => (
              <div key={s.idx} className="flex items-center justify-between gap-2" style={{ padding: '2px 0', fontSize: 12.5 }}>
                <span style={{ color: T.muted }}>{s.label} · {game.away} {s.away}–{game.home} {s.home}</span>
                <span style={{ textAlign: 'right' }}>{s.square == null ? <span style={{ color: T.muted }}>numbers not revealed yet</span>
                  : s.ownerId ? <b style={{ color: T.gold }}>{nameOf(s.ownerId)}</b> : <span style={{ color: T.muted }}>empty box</span>}</span>
              </div>
            ))}
          </div>
        )}
        {bagIds.length > 0 && (
          <div style={{ borderTop: `1px solid ${T.line}`, padding: '10px 0 4px' }}>
            <div style={{ fontFamily: "'Bungee', Impact, sans-serif", color: T.gold, fontSize: 14, marginBottom: 2, textAlign: 'center' }}>💰 Money bags — what everyone has won in this game</div>
            {isChange && gs?.state !== 'post' && <div style={{ color: T.muted, fontSize: 11.5, textAlign: 'center', marginBottom: 6 }}>Amounts change as the game goes — the pot is shared across every score change — and are final at the end.</div>}
            <div className="flex flex-wrap justify-center" style={{ gap: '6px 8px' }}>
              {bagIds.map(id => <MoneyBag key={id} name={nameOf(id)} amount={(tally[id] || 0) * perMin + (refund && refund.ownerId === id ? refund.amount : 0)} minutes={tally[id] || 0} unit={unit} onClock={id === liveOwner} />)}
            </div>
          </div>
        )}
        {settled.length === 0 && <div style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0', color: T.muted }}>{isChange ? 'No score changes yet — the first one pays the box that matches the new score (0–0 doesn’t pay).' : 'No minutes decided yet — the first one pays out when the clock hits 14:00 in the 1st quarter.'}</div>}
      </div>
    </Panel>
  );
}

function Money({ state, games }) {
  const pot = B.pots(state); const c = state.config; const perMin = B.minuteAmount(state);
  const fullPot = 100 * c.perGamePerEntry - c.siteFeePerGame; const potShown = pot.boxes ? pot.perGame : fullPot;
  const win = B.winnings(state, games);
  const top = Object.entries(win).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-3">
      <Panel title="Where the money goes" sub={`Based on ${pot.boxes} ${pot.boxes === 1 ? 'box' : 'boxes'} taken so far — it grows as people pick more.`}>
        <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse' }}>
          <tbody>
            <tr><td style={{ padding: '6px 0' }}>Total ({pot.boxes} {pot.boxes === 1 ? 'box' : 'boxes'} × {B.money(c.entryFee)})</td><td align="right"><b>{B.money(pot.total)}</b></td></tr>
            <tr style={{ borderTop: `1px solid ${T.line}` }}><td style={{ padding: '6px 0' }}>🥩 Site fee ({B.money(c.siteFeePerGame)} per game × 2 games)</td><td align="right"><b>{B.money(pot.fee * 2)}</b></td></tr>
            <tr style={{ borderTop: `1px solid ${T.line}` }}><td style={{ padding: '6px 0' }}>🏈 Prize pools ({B.money(c.perGamePerEntry)} per box × 2 games, minus the fee)</td><td align="right"><b>{B.money(pot.perGame * 2)}</b></td></tr>
          </tbody>
        </table>
      </Panel>
      <Panel title="Game 1 — the minute pool" sub={`${B.money(pot.perGame)} per game after the ${B.money(pot.fee)} site fee — split into 60 one-minute prizes`}>
        <div style={{ textAlign: 'center', margin: '8px 0 10px', padding: '16px 10px', borderRadius: 14, background: 'linear-gradient(180deg, rgba(235,194,90,.20), rgba(235,194,90,.06))', border: `3px solid ${T.gold}`, boxShadow: '0 0 22px rgba(235,194,90,.45), inset 0 0 18px rgba(235,194,90,.12)' }}>
          <div style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: T.cream, fontSize: 'clamp(15px, 4.4vw, 20px)', letterSpacing: 1, textTransform: 'uppercase' }}>⏱ Every game minute pays</div>
          <div style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: T.gold, fontSize: 'clamp(44px, 14vw, 72px)', lineHeight: 1.05, margin: '4px 0', animation: 'xm-glowtxt 2.2s ease-in-out infinite' }}>{pot.boxes ? B.money(perMin) : B.money(fullPot / 60)}</div>
          <div style={{ color: T.muted, fontSize: 12.5 }}>{pot.boxes ? `with ${pot.boxes} ${pot.boxes === 1 ? 'box' : 'boxes'} taken — goes up as more boxes are picked` : 'if all 100 boxes are taken — it’s based on the boxes picked'}</div>
        </div>
        <div style={{ color: T.muted, fontSize: 12, marginTop: 4 }}>{B.money(pot.perGame)} ÷ 60 minutes = 60 winning boxes, and the same box can win minute after minute while the score doesn’t change.</div>
      </Panel>
      <Panel title="Game 2 — the score-change pool" sub={`${B.money(pot.perGame)} per game after the ${B.money(pot.fee)} site fee — split across every score change`}>
        <div style={{ textAlign: 'center', margin: '8px 0 10px', padding: '16px 10px', borderRadius: 14, background: 'linear-gradient(180deg, rgba(255,140,0,.22), rgba(255,140,0,.06))', border: '3px solid #FF8A1F', boxShadow: '0 0 22px rgba(255,120,0,.45), inset 0 0 18px rgba(255,140,0,.12)' }}>
          <div style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: T.cream, fontSize: 'clamp(15px, 4.4vw, 20px)', letterSpacing: 1, textTransform: 'uppercase' }}>🔥 Every score change pays</div>
          <div style={{ fontFamily: "'Bungee', 'Lilita One', Impact, sans-serif", color: '#FFB020', fontSize: 'clamp(30px, 9vw, 46px)', lineHeight: 1.1, margin: '4px 0', animation: 'xm-glowtxt 2.2s ease-in-out infinite' }}>{B.money(potShown - c.entryFee)} ÷ score changes</div>
          <div style={{ color: T.muted, fontSize: 12.5 }}>The pot is capped — it never grows with scoring. First, whoever holds the 0-0 box gets their {B.money(c.entryFee)} back (nothing ever pays on 0-0), and that comes out of the pot. Fewer scores means a bigger payout for each one.</div>
        </div>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead><tr style={{ color: T.muted, fontSize: 11 }}><th align="left">If the game has…</th><th align="right">each score change pays</th></tr></thead>
          <tbody>
            {[4, 6, 8, 10, 12, 15].map(n => <tr key={n} style={{ borderTop: `1px solid ${T.line}` }}><td style={{ padding: '4px 0' }}>{n} score changes</td><td align="right"><b style={{ color: '#FFB020' }}>{B.money(Math.floor((potShown - c.entryFee) / n))}</b></td></tr>)}
          </tbody>
        </table>
        <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{pot.boxes ? `Based on the ${B.money(pot.perGame)} pot, less the ${B.money(c.entryFee)} 0-0 refund, with ${pot.boxes} ${pot.boxes === 1 ? 'box' : 'boxes'} taken.` : `Shown for a full 100-box pot (${B.money(fullPot)}).`} The amount per change is final once the game ends.</div>
        <div style={{ color: T.gold, fontSize: 12.5, marginTop: 8, fontWeight: 700 }}>💵 Score-change payouts are whole dollars only, always rounded DOWN (for example, $183.75 pays $183 and $81.66 pays $81). No cents.</div>
      </Panel>
      <Panel title="Winnings so far" sub="Score-change winnings can still shift until that game ends, because the pot is shared across every score change.">
        {top.length === 0 ? <div style={{ color: T.muted, fontSize: 14 }}>Nobody has won anything yet.</div> : top.map(([id, v]) => (
          <div key={id} className="flex justify-between" style={{ padding: '4px 0', fontSize: 14 }}><span>{state.entries.find(e => e.id === id)?.name}</span><b style={{ color: T.gold }}>{B.money(v)}</b></div>
        ))}
      </Panel>
    </div>
  );
}

function Entries({ state, games, me }) {
  const win = B.winnings(state, games);
  const rows = [...state.entries].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Panel title={`Entries (${rows.length})`} sub="Everyone in the pools and how many squares they hold.">
      {rows.length === 0 && <div style={{ color: T.muted }}>No entries yet — be the first!</div>}
      {rows.map(e => (
        <div key={e.id} className="flex items-center justify-between" style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0', fontSize: 14, background: me?.id === e.id ? 'rgba(235,194,90,0.08)' : 'transparent' }}>
          <span>{e.name}{me?.id === e.id ? ' (you)' : ''} <span style={{ color: T.muted, fontSize: 12 }}>{B.owedBy(state, e.id) > 0 && B.paidBy(e) >= B.owedBy(state, e.id) ? '· paid' : ''}</span></span>
          <span style={{ color: T.muted }}>{B.squaresOf(state, e.id).length} square{B.squaresOf(state, e.id).length === 1 ? '' : 's'}{win[e.id] ? <b style={{ color: T.gold }}> · {B.money(win[e.id])}</b> : null}</span>
        </div>
      ))}
    </Panel>
  );
}

function Rules({ state }) {
  const c = state.config;
  const Item = ({ h, children }) => <div style={{ marginBottom: 10 }}><div style={{ color: T.gold, fontWeight: 800 }}>{h}</div><div style={{ fontSize: 14, color: T.cream }}>{children}</div></div>;
  return (
    <Panel title="How it works">
      <Item h="One entry per person">Everyone makes one entry (full name, email and a PIN). Joining is free — you pay for the boxes you pick.</Item>
      <Item h={`${B.money(c.entryFee)} per box, both games`}>Each box costs {B.money(c.entryFee)}, and one box is in both championship games — {c.games.some(g => g.tbd) ? 'the AFC and NFC Championship games on Sunday, January 31 (the matchups are set once the divisional round finishes)' : c.games.map(g => `${g.label} (${g.when})`).join(' and ')}. {B.money(c.perGamePerEntry)} per game goes into each game’s pot, less a {B.money(c.siteFeePerGame)} per-game site fee. One box is {B.money(c.entryFee)}, two boxes are {B.money(c.entryFee * 2)}, three are {B.money(c.entryFee * 3)}, and so on.</Item>
      <Item h="Your boxes">Pick your boxes on the 10×10 grid{c.squaresPerEntry ? ` — up to ${c.squaresPerEntry} per person for now (the limit may be lifted later if boxes are still open close to game day)` : ' — as many as you like'}. You hold the same boxes in both games. Until picking closes you can give a box back and take a different one — what you owe is always {B.money(c.entryFee)} × the boxes you hold.</Item>
      <Item h="The numbers">The 0–9 numbers stay hidden while people pick. When picking closes, the commissioner locks the grid and the digits are drawn at random for the columns and the rows — a separate draw for each game, so every game has its own numbers — then revealed to everyone before the first kickoff. After that nobody can change anything. The home team is across the top and the away team is down the side.</Item>
      <Item h="Two games, two ways to win">Game 1 (the first kickoff) is a <b>minute pool</b>. Game 2 is a <b>score-change pool</b>. You hold the same boxes in both.</Item>
      <Item h="Game 1 — a prize every minute">The game is split into 60 one-minute prizes: the clock marks 14:00, 13:00, 12:00 … all the way down to 0:00 in each of the 4 quarters. At each mark, take the last digit of each team’s score at that moment — where that row and column meet is the winning box for that minute. (Example: the score is 14–7 at the 11:00 mark → the 4 and 7 box wins that minute.) The score often stays the same for several minutes, so one box can win a bunch of minutes in a row. Overtime doesn’t count — the 60 regulation minutes get the whole pot.</Item>
      <Item h="Game 2 — a prize every score change">Every time the score changes — touchdown, extra point, field goal, 2-point try, safety — the box matching the <b>new</b> score wins a payout. (Example: a field goal makes it 3–0 → the 3 and 0 box wins. Then a touchdown makes it 3–6 → the 3 and 6 box wins. Then the extra point makes it 3–7 → the 3 and 7 box wins.) The game starting at 0–0 isn’t a score change, so it never pays a prize — instead, whoever holds the 0–0 box gets their {B.money(c.entryFee)} box fee back automatically (taken out of the pot first). Overtime scores count.</Item>
      <Item h="How much a score change pays">The game’s whole prize pot is split evenly across however many score changes the game ends up with. Fewer scores means a bigger payout for each one, and a high-scoring game means smaller payouts — but the pot never grows. Whoever draws the 0-0 box in this game automatically gets their {B.money(c.entryFee)} box fee back, and that {B.money(c.entryFee)} is taken out of the pot before it’s split (0-0 never pays on a score change, since nothing has happened yet). Each payout is rounded DOWN to the whole dollar — no cents — so $183.75 pays $183. During the game the amounts change as the scoring adds up, and they are final when the game ends.</Item>
      <Item h="The pot">Each game takes in {B.money(c.perGamePerEntry)} × the number of boxes taken, and {B.money(c.siteFeePerGame)} per game comes off the top as the site fee. The rest is that game’s prize pot. For example, all 100 boxes = {B.money(100 * c.perGamePerEntry)} in, {B.money(100 * c.perGamePerEntry - c.siteFeePerGame)} to winners per game. In the minute pool that’s {B.money((100 * c.perGamePerEntry - c.siteFeePerGame) / 60)} every minute; in the score-change pool, after the {B.money(c.entryFee)} 0-0 refund, with 8 score changes it would be {B.money(Math.floor((100 * c.perGamePerEntry - c.siteFeePerGame - c.entryFee) / 8))} each.</Item>
      <Item h="Empty boxes">Boxes nobody takes aren't in the pot. If an empty box wins a payout, the organizer decides what happens to that prize.</Item>
      <Item h="Scores">Scores, minutes and score changes update on their own during the games, from ESPN’s play-by-play. If something is ever wrong, the commissioner can correct it.</Item>
    </Panel>
  );
}

function BackupsPanel({ adminHash, pool, run, busy, flash }) {
  const [list, setList] = useState(null);
  const load = useCallback(() => api({ action: 'adminListBackups', adminHash }, pool).then(r => setList(r.backups || [])).catch(() => setList([])), [adminHash, pool]);
  useEffect(() => { load(); }, [load]);
  const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const what = (a) => ({ claimSquare: 'box picked', releaseSquare: 'box removed', join: 'someone joined', adminAssign: 'admin changed a box', adminRemoveEntry: 'person removed', adminSetPaid: 'payment marked', adminDraw: 'numbers drawn', adminReveal: 'numbers revealed', adminUnlock: 'unlocked', adminRestoreBackup: 'backup restored' }[a] || a || 'change');
  const restore = async (b) => {
    if (!window.confirm(`Restore the pool to how it was BEFORE this change?\n\n${when(b.t)} — ${what(b.action)}${b.who ? ' by ' + b.who : ''}\n(${b.boxes} boxes, ${b.entries} people at that moment)\n\nEverything since then will be replaced. The current pool is saved first, so you can undo this.`)) return;
    const r = await run({ action: 'adminRestoreBackup', adminHash, id: b.id }, 'Restored.'); if (r) load();
  };
  const download = async () => {
    try {
      const r = await api({ action: 'adminExportBackup', adminHash }, pool);
      const blob = new Blob([JSON.stringify(r.backup, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `boxes-of-beef-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`; document.body.appendChild(a); a.click(); a.remove();
      flash('Backup file downloaded.');
    } catch (e) { flash(String(e.message || e), false); }
  };
  const fromFile = (ev) => {
    const f = ev.target.files?.[0]; ev.target.value = ''; if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      let backup; try { backup = JSON.parse(String(rd.result)); } catch (e) { flash('That file could not be read.', false); return; }
      const n = (backup?.state?.squares || []).filter(Boolean).length;
      if (!window.confirm(`Restore the pool from this file?\n\n${n} boxes, ${(backup?.state?.entries || []).length} people (saved ${backup?.exportedAt || 'unknown'}).\n\nThe current pool is saved first, so you can undo this.`)) return;
      const r = await run({ action: 'adminRestoreFile', adminHash, backup }, 'Restored from file.'); if (r) load();
    };
    rd.readAsText(f);
  };
  return (
    <Panel title="Backups" sub="Every change saves the pool as it was just before. Pick a moment to go back to, or keep a backup file of your own.">
      <div className="flex gap-2 flex-wrap mb-2">
        <Btn small kind="gold" disabled={busy} onClick={download}>⬇️ Download a backup file</Btn>
        <label style={{ display: 'inline-block' }}><span style={{ background: 'transparent', border: `1px solid ${T.line}`, color: T.cream, borderRadius: 8, padding: '4px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>⬆️ Restore from a file…</span><input type="file" accept=".json,application/json" onChange={fromFile} style={{ display: 'none' }} /></label>
        <Btn small kind="ghost" disabled={busy} onClick={load}>↻ Refresh</Btn>
      </div>
      {list === null && <div style={{ color: T.muted, fontSize: 12 }}>Loading…</div>}
      {list && list.length === 0 && <div style={{ color: T.muted, fontSize: 12 }}>No changes saved yet.</div>}
      {list && list.length > 0 && <div style={{ maxHeight: 280, overflowY: 'auto' }}>
        {list.map(b => (
          <div key={b.id} className="flex items-center justify-between gap-2" style={{ borderTop: `1px solid ${T.line}`, padding: '5px 0', fontSize: 12 }}>
            <span><b>{when(b.t)}</b><div style={{ color: T.muted }}>{what(b.action)}{b.who ? ` · ${b.who}` : ''} — pool had {b.boxes} boxes, {b.entries} people before it</div></span>
            <Btn small kind="ghost" disabled={busy} onClick={() => restore(b)}>Restore</Btn>
          </div>
        ))}
      </div>}
    </Panel>
  );
}

function AdminPanel({ state, games, adminHash, run, busy, assignTo, setAssignTo, flash, beta, pool }) {
  const c = state.config;
  const tomorrow = () => new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
  const [gdate, setGdate] = useState(tomorrow());
  const [gteam, setGteam] = useState("");
  const [cdate, setCdate] = useState('20270131');
  const [payInfo, setPayInfo] = useState(c.payInfo || '');
  const [fee, setFee] = useState(String(c.siteFeePerGame ?? 30));
  const [capBoxes, setCapBoxes] = useState(String(c.squaresPerEntry ?? 5));
  const [nm, setNm] = useState('');
  const [emails, setEmails] = useState({});
  useEffect(() => { api({ action: 'adminEntries', adminHash }, pool).then(r => setEmails(Object.fromEntries((r.entries || []).map(x => [x.id, x.email])))).catch(() => {}); }, [state.entries.length, adminHash]); // eslint-disable-line
  const act = (action, payload, ok) => run({ action, adminHash, ...payload }, ok);
  const sorted = [...state.entries].sort((a, b) => a.name.localeCompare(b.name));
  const filled = state.squares.filter(Boolean).length;
  return (
    <div className="space-y-3">
      {beta && (
        <Panel title="Practice games" sub="The practice pool plays real NFL games from whatever day you choose: the first game is the minute pool and the second is the score-change pool. If that day has only ONE game — or you type one team below — that same game is played both ways. Picking new games clears the numbers (entries and squares stay).">
          <div className="flex items-end gap-2 flex-wrap">
            <label style={{ fontSize: 12, color: T.muted }}>Game day (YYYYMMDD)<input value={gdate} onChange={e => setGdate(e.target.value)} inputMode="numeric" style={{ ...inputStyle, width: 130 }} /></label>
            <label style={{ fontSize: 12, color: T.muted }}>Just one team? (optional, e.g. JAX)<input value={gteam} onChange={e => setGteam(e.target.value)} style={{ ...inputStyle, width: 130 }} placeholder="leave blank for 2 games" /></label>
            <Btn small disabled={busy} onClick={() => act('adminPickGames', { date: gdate, team: gteam }, 'Practice games picked.')}>🎲 Pick practice games</Btn>
            <Btn small kind="gold" disabled={busy || state.axesDrawn} onClick={() => act('adminAddTestPeople', { count: 19, boxes: 5 }, 'Added 19 test people with 5 boxes each.')}>👥 Add 19 test people (5 boxes each)</Btn>
            <Btn small kind="red" disabled={busy} onClick={() => { if (window.confirm('Wipe ALL practice entries, squares and numbers?')) act('adminResetBeta', {}, 'Practice pool reset.'); }}>Reset practice pool</Btn>
          </div>
          <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{c.games.length ? `Playing: ${c.games.map(g => `${g.mode === 'change' ? '🔥 score-change' : '⏱ minute'}: ${g.label} (${g.when})`).join('  ·  ')}` : 'No games picked yet.'}</div>
        </Panel>
      )}
      {!beta && (
        <Panel title="Championship games" sub={c.games.some(g => g.tbd) ? '⚠️ The matchups are not loaded yet — the page shows “AFC Championship / NFC Championship” placeholders. After the divisional round (Jan 23–24), press the button to pull the two real games and kickoff times from ESPN. Picking and drawing stay blocked until then.' : 'Loaded from ESPN. If a kickoff time moves, press the button again (only possible before the numbers are drawn).'}>
          <div className="flex items-end gap-2 flex-wrap">
            <label style={{ fontSize: 12, color: T.muted }}>Game day (YYYYMMDD)<input value={cdate} onChange={e => setCdate(e.target.value)} inputMode="numeric" style={{ ...inputStyle, width: 130 }} /></label>
            <Btn small disabled={busy || state.axesDrawn} onClick={() => act('adminLoadGames', { date: cdate }, 'Games loaded from ESPN.')}>🏈 Load games from ESPN</Btn>
            <Btn small kind="ghost" disabled={busy || state.axesDrawn} onClick={() => { if (window.confirm('Load whatever ESPN lists for that date, even if it isn’t exactly 2 games?')) act('adminLoadGames', { date: cdate, force: true }, 'Games loaded.'); }}>Load anyway</Btn>
          </div>
          <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{c.games.some(g => g.tbd) ? 'Not loaded yet.' : `Playing: ${c.games.map(g => `${g.label} (${g.when})`).join('  ·  ')}`}</div>
        </Panel>
      )}
      <Panel title="Picking & the draw" sub={`${filled} of 100 squares taken · ${state.entries.length} entries · numbers ${state.config.revealed ? 'REVEALED to everyone' : state.axesDrawn ? 'drawn but still HIDDEN (picking is locked)' : 'not drawn yet'}`}>
        <div className="flex flex-wrap gap-2">
          {!state.axesDrawn
            ? <Btn small disabled={busy} onClick={() => { if (window.confirm('Lock picking and draw the numbers in secret? Everyone’s squares are final after this. Nobody sees the numbers until you reveal them.')) act('adminDraw', {}, 'Locked — numbers drawn but hidden.'); }}>🔒 Step 1: Lock picking & draw (hidden)</Btn>
            : <>
              {!state.config.revealed && <Btn small disabled={busy} onClick={() => { if (window.confirm('Reveal the numbers to everyone now?')) act('adminReveal', {}, 'Numbers revealed!'); }}>👁 Step 2: Reveal the numbers</Btn>}
              {!state.config.revealed && <Btn small kind="ghost" disabled={busy} onClick={() => { if (window.confirm('Redraw the (hidden) numbers?')) act('adminDraw', { redraw: true }, 'Redrawn (still hidden).'); }}>Redraw</Btn>}
              <Btn small kind="red" disabled={busy} onClick={() => { if (window.confirm('Unlock and clear the numbers? People can pick squares again.')) act('adminUnlock', {}, 'Unlocked.'); }}>Unlock</Btn>
            </>}
          <Btn small kind="ghost" disabled={busy} onClick={() => act('adminConfig', { patch: { joinOpen: c.joinOpen === false } }, c.joinOpen === false ? 'New entries allowed.' : 'New entries closed.')}>{c.joinOpen === false ? 'Re-open new entries' : 'Close new entries'}</Btn>
        </div>
        <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>Do both steps before the first game kicks off on Sunday, Jan 31 (after the games are loaded above). Safety net: if the first game kicks off and the numbers still aren’t drawn/revealed, the site draws and reveals them automatically so the games can be scored.</div>
      </Panel>

      <Panel title="Settings">
        <label style={{ fontSize: 12, color: T.muted }}>Site fee per game, taken off the top of each game’s pot ($)<input value={fee} onChange={e => setFee(e.target.value)} inputMode="decimal" style={{ ...inputStyle, width: 90 }} /></label>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>Most boxes one person can take (0 = no limit). Anyone who already has more keeps them.<input value={capBoxes} onChange={e => setCapBoxes(e.target.value)} inputMode="numeric" style={{ ...inputStyle, width: 90 }} /></label>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>Payment instructions (shown to people who haven’t paid yet)<textarea value={payInfo} onChange={e => setPayInfo(e.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' }} /></label>
        <div className="mt-2"><Btn small disabled={busy} onClick={() => act('adminConfig', { patch: { siteFeePerGame: fee, squaresPerEntry: capBoxes, payInfo } }, 'Settings saved.')}>Save settings</Btn></div>
      </Panel>

      <Panel title="Entries" sub={`Collected ${B.money(state.entries.reduce((t, e) => t + B.paidBy(e), 0))} of ${B.money(B.pots(state).total)} owed. Mark who has paid; “Give squares” lets you tap the grid above to hand squares to someone.`}>
        <div className="flex gap-2 mb-2">
          <input value={nm} onChange={e => setNm(e.target.value)} placeholder="Add someone by name" style={inputStyle} />
          <Btn small disabled={busy || !nm.trim()} onClick={async () => { const r = await act('adminAddEntry', { name: nm }, 'Added.'); if (r) setNm(''); }}>Add</Btn>
        </div>
        {Object.values(emails).some(Boolean) && <div className="mb-2"><Btn small kind="ghost" onClick={() => { const list = Object.values(emails).filter(Boolean).join(', '); (navigator.clipboard ? navigator.clipboard.writeText(list) : Promise.reject()).then(() => flash('All emails copied.', true)).catch(() => window.prompt('Copy these emails:', list)); }}>📋 Copy all emails</Btn></div>}
        {sorted.map(e => (
          <div key={e.id} className="flex items-center justify-between gap-2 flex-wrap" style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0', fontSize: 13, background: assignTo === e.id ? 'rgba(235,194,90,0.1)' : 'transparent' }}>
            <span><b>{e.name}</b> <span style={{ color: T.muted }}>{B.squaresOf(state, e.id).length} box{B.squaresOf(state, e.id).length === 1 ? '' : 'es'} · owes {B.money(B.owedBy(state, e.id))} · paid {B.money(B.paidBy(e))}{e.hasPin ? '' : ' · no PIN yet'}</span>{emails[e.id] && <div><a href={`mailto:${emails[e.id]}`} style={{ color: T.blue, fontSize: 12 }}>{emails[e.id]}</a></div>}</span>
            <span className="flex gap-1 flex-wrap">
              <Btn small kind={assignTo === e.id ? 'gold' : 'ghost'} onClick={() => setAssignTo(assignTo === e.id ? '' : e.id)}>{assignTo === e.id ? 'Giving squares…' : 'Give squares'}</Btn>
              {(() => { const owed = B.owedBy(state, e.id); const paid = B.paidBy(e); const full = owed > 0 && paid >= owed; return (<>
                <Btn small kind={full ? 'green' : 'ghost'} disabled={busy} onClick={() => act('adminSetPaid', { entryId: e.id, paid: !full })}>{full ? 'Paid ✓' : owed ? `Mark paid (${B.money(owed)})` : 'No boxes yet'}</Btn>
                <Btn small kind="ghost" disabled={busy} onClick={() => { const v = window.prompt(`How many dollars has ${e.name} paid so far? (They owe ${B.money(owed)}.)`, String(paid)); if (v != null && v.trim() !== '') act('adminSetPaid', { entryId: e.id, amount: v.replace(/[^0-9.]/g, '') }, 'Payment updated.'); }}>$ {paid}</Btn></>); })()}
              <Btn small kind="ghost" disabled={busy} onClick={() => { if (window.confirm(`Reset ${e.name}'s PIN? They'll choose a new one next time they log in.`)) act('adminResetPin', { entryId: e.id }, 'PIN reset.'); }}>Reset PIN</Btn>
              <Btn small kind="red" disabled={busy} onClick={() => { if (window.confirm(`Remove ${e.name} and free their squares?`)) act('adminRemoveEntry', { entryId: e.id, force: true }, 'Removed.'); }}>Remove</Btn>
            </span>
          </div>
        ))}
        {assignTo && <div style={{ color: T.gold, fontSize: 12, marginTop: 6 }}>Tap an empty square in the grid above to give it to {state.entries.find(e => e.id === assignTo)?.name}; tap one of theirs to take it back.</div>}
      </Panel>

      <BackupsPanel adminHash={adminHash} pool={pool} run={run} busy={busy} flash={flash} />
      <Panel title="Scores" sub="Scores come from ESPN automatically while games are on. Use this only if something is wrong.">
        <div className="flex gap-2 mb-2"><Btn small kind="ghost" disabled={busy} onClick={() => act('adminSync', {}, 'Checked ESPN.')}>Check ESPN now</Btn></div>
        {c.games.map(g => <ScoreFix key={g.id} game={g} gs={games[g.id]} act={act} busy={busy} />)}
      </Panel>
    </div>
  );
}

// Correct the score at ONE minute mark (the page normally fills these in from ESPN's play-by-play).
function MarkFix({ game, gs, act, busy }) {
  const [per, setPer] = useState('1');
  const [min, setMin] = useState('14');
  const [a, setA] = useState('');
  const [h, setH] = useState('');
  const cur = B.marksFor(gs)[B.markIndex(Number(per), Number(min))];
  const fixed = gs?.fix && gs.fix[B.markIndex(Number(per), Number(min))];
  return (
    <div style={{ borderTop: `1px dashed ${T.line}`, paddingTop: 8 }}>
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>Fix one minute: pick the quarter and the clock minute, then type the real score at that moment.</div>
      <div className="flex items-center gap-1 flex-wrap">
        <select value={per} onChange={e => setPer(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>{[1, 2, 3, 4].map(q => <option key={q} value={q}>Q{q}</option>)}</select>
        <select value={min} onChange={e => setMin(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>{Array.from({ length: 15 }, (_, i) => 14 - i).map(m => <option key={m} value={m}>{m}:00</option>)}</select>
        <input value={a} onChange={e => setA(e.target.value)} placeholder={game.away} inputMode="numeric" style={{ ...inputStyle, width: 56 }} />
        <input value={h} onChange={e => setH(e.target.value)} placeholder={game.home} inputMode="numeric" style={{ ...inputStyle, width: 56 }} />
      </div>
      <div style={{ color: T.muted, fontSize: 12, margin: '4px 0' }}>Currently: {cur ? `${game.away} ${cur[0]} – ${game.home} ${cur[1]}${fixed ? ' (your correction)' : ''}` : 'not decided yet'}</div>
      <div className="flex gap-2">
        <Btn small disabled={busy || a === '' || h === ''} onClick={() => act('adminSetMark', { gameId: game.id, period: per, minute: min, away: a, home: h }, 'Minute corrected.')}>Set this minute</Btn>
        {fixed && <Btn small kind="ghost" disabled={busy} onClick={() => act('adminSetMark', { gameId: game.id, period: per, minute: min, clear: true }, 'Correction removed.')}>Remove my correction</Btn>}
      </div>
    </div>
  );
}

// Score-change pool corrections: take out a score change ESPN got wrong, or add one it missed.
function ChangeFix({ game, gs, act, busy }) {
  const [a, setA] = useState('');
  const [h, setH] = useState('');
  const list = B.changesFor(gs);
  const removed = gs?.fix?.chg?.remove || [];
  const added = new Set((gs?.fix?.chg?.add || []).map(x => `${x[0]}-${x[1]}`));
  return (
    <div style={{ borderTop: `1px dashed ${T.line}`, paddingTop: 8 }}>
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>Score changes counted so far (from ESPN). Remove one that’s wrong, or add one that’s missing.</div>
      {list.length === 0 && <div style={{ color: T.muted, fontSize: 12 }}>None yet.</div>}
      {list.map((c, i) => (
        <div key={`${c.a}-${c.h}`} className="flex items-center justify-between" style={{ fontSize: 12.5, padding: '2px 0' }}>
          <span>#{i + 1} · {game.away} {c.a}–{game.home} {c.h}{c.p ? ` · ${B.periodLabel(c.p)} ${c.c || ''}` : ''}{added.has(`${c.a}-${c.h}`) ? ' (added by you)' : ''}</span>
          <button disabled={busy} onClick={() => act('adminSetChange', { gameId: game.id, op: added.has(`${c.a}-${c.h}`) ? 'restore' : 'remove', away: c.a, home: c.h }, 'Removed.')} style={{ color: '#FF8A80', fontWeight: 800, fontSize: 12 }}>✕ remove</button>
        </div>
      ))}
      {removed.length > 0 && <div style={{ color: T.muted, fontSize: 12, marginTop: 4 }}>Removed by you: {removed.map(k => <button key={k} disabled={busy} onClick={() => { const [x, y] = k.split('-'); act('adminSetChange', { gameId: game.id, op: 'restore', away: x, home: y }, 'Put back.'); }} style={{ color: T.gold, marginRight: 8, textDecoration: 'underline' }}>{k.replace('-', '–')} (put back)</button>)}</div>}
      <div className="flex items-center gap-1 flex-wrap" style={{ marginTop: 6 }}>
        <span style={{ fontSize: 12, color: T.muted }}>Add a change — new score:</span>
        <input value={a} onChange={e => setA(e.target.value)} placeholder={game.away} inputMode="numeric" style={{ ...inputStyle, width: 56 }} />
        <input value={h} onChange={e => setH(e.target.value)} placeholder={game.home} inputMode="numeric" style={{ ...inputStyle, width: 56 }} />
        <Btn small disabled={busy || a === '' || h === ''} onClick={() => act('adminSetChange', { gameId: game.id, op: 'add', away: a, home: h }, 'Score change added.')}>Add</Btn>
      </div>
    </div>
  );
}

function ScoreFix({ game, gs, act, busy }) {
  const [open, setOpen] = useState(false);
  const mk = (side) => Array.from({ length: 5 }, (_, i) => (gs?.[side]?.lines?.[i] ?? ''));
  const [away, setAway] = useState(mk('away'));
  const [home, setHome] = useState(mk('home'));
  const [st, setSt] = useState(gs?.state || 'in');
  const [period, setPeriod] = useState(String(gs?.period || 1));
  const nums = (a) => a.map(v => (v === '' ? null : Number(v))).filter(v => v != null);
  return (
    <div style={{ borderTop: `1px solid ${T.line}`, padding: '8px 0' }}>
      <button onClick={() => setOpen(o => !o)} style={{ color: T.gold, fontWeight: 800, fontSize: 13 }}>{open ? '▼' : '▶'} {game.label} {gs?.manual ? '(manually set)' : ''}</button>
      {open && (
        <div className="space-y-2 mt-2">
          <div style={{ color: T.muted, fontSize: 12 }}>Points scored in each quarter (leave a box empty if that quarter hasn’t finished). 5th box = overtime.</div>
          {[['away', game.awayName, away, setAway], ['home', game.homeName, home, setHome]].map(([k, nm, arr, set]) => (
            <div key={k} className="flex items-center gap-1"><span style={{ width: 70, fontSize: 12 }}>{nm}</span>{arr.map((v, i) => <input key={i} value={v} onChange={e => set(a => a.map((x, j) => (j === i ? e.target.value : x)))} inputMode="numeric" style={{ ...inputStyle, width: 46, padding: '6px 4px', textAlign: 'center' }} />)}</div>
          ))}
          <div className="flex items-center gap-2">
            <select value={st} onChange={e => setSt(e.target.value)} style={{ ...inputStyle, width: 'auto' }}><option value="pre">Not started</option><option value="in">In progress</option><option value="post">Final</option></select>
            {st === 'in' && <label style={{ fontSize: 12, color: T.muted }}>Quarter <input value={period} onChange={e => setPeriod(e.target.value)} inputMode="numeric" style={{ ...inputStyle, width: 50, display: 'inline-block' }} /></label>}
          </div>
          {game.mode === 'change' ? <ChangeFix game={game} gs={gs} act={act} busy={busy} /> : <MarkFix game={game} gs={gs} act={act} busy={busy} />}
          <div className="flex gap-2">
            <Btn small disabled={busy} onClick={() => act('adminSetScore', { gameId: game.id, state: st, period, away: nums(away), home: nums(home) }, 'Score saved (manual — ESPN will no longer overwrite it).')}>Save score</Btn>
            {gs?.manual && <Btn small kind="ghost" disabled={busy} onClick={() => act('adminSetScore', { gameId: game.id, clear: true }, 'Back to automatic scores.')}>Back to automatic</Btn>}
          </div>
        </div>
      )}
    </div>
  );
}
