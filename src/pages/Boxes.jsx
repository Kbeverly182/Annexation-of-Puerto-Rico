import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import * as B from '../lib/boxesCore';
import { useAdminMode } from '../lib/admin';

// Christmas Day box pools — its own landing page + the pools themselves, at /#/christmas (real) and /#/christmas/beta (practice).
// Not linked from anywhere else on the site (share the link directly).
const T = { bg: '#0B1510', panel: '#12221A', panel2: '#183024', line: '#25432F', red: '#D23B34', gold: '#EBC25A', cream: '#F7F1E3', muted: '#8FAA9A', green: '#43C46F', blue: '#6AA7FF' };
const inputStyle = { background: '#07100B', border: `1px solid ${T.line}`, color: T.cream, borderRadius: 8, padding: '8px 10px', fontSize: 14, width: '100%' };

async function api(body, pool) {
  const res = await fetch('/api/boxes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, pool }) });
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
      const r = await fetch('/api/boxes' + q);
      if (!r.ok) throw new Error(`Could not load the pools (${r.status}).`);
      const j = await r.json(); rev.current = j.rev; setData(j); setError(null);
    } catch (e) { setError(String(e.message || e)); }
  }, [q]);
  useEffect(() => {
    load();
    const t = setInterval(async () => {
      try {
        if (typeof document !== 'undefined' && document.hidden) return;
        const r = await fetch('/api/boxes?rev=1' + (pool === 'beta' ? '&pool=beta' : '')); if (!r.ok) return;
        const j = await r.json(); if (j.rev !== rev.current) load();
      } catch (e) { /* next tick */ }
    }, 20000);
    return () => clearInterval(t);
  }, [load, pool]);
  return { data, error, reload: load };
}

function useIdentity(pool) {
  const IDK = pool === 'beta' ? 'boxes-xmas26beta-id' : 'boxes-xmas26-id';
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

const TABS = [['grids', '🎄 The Boxes'], ['money', '💰 Money'], ['entries', '👥 Entries'], ['rules', '📖 Rules']];

export default function Boxes({ beta = false }) {
  const pool = beta ? 'beta' : 'live';
  const { data, error, reload } = useBoxes(pool);
  const [tab, setTab] = useState('grids');
  const [gameId, setGameId] = useState(null);
  const [me, setMe] = useIdentity(pool);
  useEffect(() => { const old = document.title; document.title = beta ? 'Christmas Day Box Pools (Beta Test)' : 'Christmas Day Box Pools'; return () => { document.title = old; }; }, [beta]);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [addingAnother, setAddingAnother] = useState(false); // logged-in person adding one more entry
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
      if (assignTo) { await run({ action: 'adminAssign', adminHash, square: i, entryId: state.squares[i] === assignTo ? null : assignTo }); }
      else if (state.squares[i]) await run({ action: 'adminAssign', adminHash, square: i, entryId: null }, 'Square cleared.');
      else flash('Pick a person above first, then tap squares to give them to him or her.', false);
      return;
    }
    const owner = state.squares[i];
    if (!entry) { flash(owner ? `Taken by ${state.entries.find(e => e.id === owner)?.name || 'someone'}.` : 'Join or log in first (below), then tap a square.', !!owner); return; }
    if (!open) { flash('Squares are locked.', false); return; }
    if (owner === entry.id) await run({ action: 'releaseSquare', entryId: entry.id, pin: me.pin, square: i }, 'Square released.');
    else if (owner) flash(`Taken by ${state.entries.find(e => e.id === owner)?.name || 'someone'}.`, false);
    else await run({ action: 'claimSquare', entryId: entry.id, pin: me.pin, square: i });
  };

  return (
    <Shell beta={beta} kicker={beta ? '🧪 Practice run · three random games · one entry' : undefined} subtitle={gl.length ? gl.map(g => g.label).join(' · ') : 'Games get picked by the admin'} right={isAdmin ? <button onClick={exitAdmin} style={{ color: T.gold, fontSize: 12 }}>Exit admin</button> : <button onClick={openPrompt} style={{ color: T.muted, fontSize: 12 }}>Admin</button>}>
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

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center" style={{ marginBottom: 12 }}>
        {[['Entry', B.money(c.entryFee)], ['To Action Dave', B.money(c.fundraiserPerEntry)], ['Per game pot', `${B.money(c.perGamePerEntry)} × entries`], ['Entries so far', String(pot.entries)]].map(([k, v]) => (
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
          {tab === 'grids' && (!entry || addingAnother) && <JoinPanel state={state} flash={flash} setMe={setMe} reload={reload} pool={pool} another={!!entry} onDone={() => setAddingAnother(false)} />}
          {tab === 'grids' && entry && <MePanel state={state} entry={entry} mine={mine} open={open} onLogout={() => setMe(null)} onAddAnother={() => setAddingAnother(a => !a)} adding={addingAnother} />}
          {gl.length > 0 && <GameTabs games={gl} states={games} gid={gid} setGid={setGameId} />}
          {gl.length > 0 && <GamePanel state={state} games={games} game={gl.find(g => g.id === gid) || gl[0]} me={entry} onCell={onCell} adminAssign={tab === 'admin' && isAdmin ? assignTo : null} />}
          {tab === 'admin' && isAdmin && <AdminPanel state={state} games={games} adminHash={adminHash} run={run} busy={busy} assignTo={assignTo} setAssignTo={setAssignTo} flash={flash} beta={beta} />}
        </div>
      )}
      {tab === 'money' && <Money state={state} games={games} />}
      {tab === 'entries' && <Entries state={state} games={games} me={entry} />}
      {tab === 'rules' && <Rules state={state} />}
    </Shell>
  );
}

function Shell({ children, right, beta, kicker, subtitle }) {
  return (
    <div style={{ background: T.bg, color: T.cream, minHeight: '100vh' }}>
      {beta && <div style={{ background: T.gold, color: '#10190F', textAlign: 'center', fontWeight: 800, letterSpacing: 1, fontSize: 13, padding: '6px 8px' }}>🧪 BETA TEST — practice pool with random real games. Nothing here counts and no money changes hands.</div>}
      <div style={{ background: 'linear-gradient(180deg,#1B3B2A 0%,#0B1510 100%)', borderBottom: `3px solid ${T.red}`, position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, opacity: 0.18, backgroundImage: 'radial-gradient(circle at 15% 30%, #fff 1.5px, transparent 2px), radial-gradient(circle at 70% 60%, #fff 1.2px, transparent 2px), radial-gradient(circle at 45% 15%, #fff 1px, transparent 2px)', backgroundSize: '90px 90px, 120px 120px, 70px 70px' }} />
        <div className="max-w-3xl mx-auto px-4 py-6 flex items-start justify-between gap-3" style={{ position: 'relative' }}>
          <div>
            <div style={{ color: T.muted, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>{kicker || '🎄 Fri Dec 25 · three games · one entry'}</div>
            <h1 style={{ fontFamily: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif', fontSize: 'clamp(34px, 9vw, 56px)', letterSpacing: 2, color: T.gold, lineHeight: 1.05, textTransform: 'uppercase', marginTop: 4 }}>Christmas Day<br /><span style={{ color: T.red, textShadow: '0 0 1px #000' }}>Box Pools</span></h1>
            <div style={{ color: T.cream, marginTop: 8, fontSize: 14, opacity: 0.9 }}>{subtitle || 'Packers @ Bears · Bills @ Broncos · Rams @ Seahawks'}</div>
          </div>
          {right}
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 py-4" style={{ paddingBottom: 90 }}>{children}</div>
    </div>
  );
}

function JoinPanel({ state, flash, setMe, reload, pool, another, onDone }) {
  const [mode, setMode] = useState('join');
  const [f, setF] = useState({ name: '', pin: '' });
  const [busy, setBusy] = useState(false);
  const canJoin = state.config.joinOpen !== false && !state.config.locked;
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api({ action: mode === 'join' ? 'join' : 'login', name: f.name, pin: f.pin }, pool);
      setMe({ entryId: r.entryId, pin: f.pin, name: f.name.trim() });
      if (onDone) onDone();
      await reload();
      flash(mode === 'join' ? 'You’re in! Now tap squares below. Remember your PIN.' : r.newPin ? 'PIN saved — remember it!' : 'Welcome back.');
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  return (
    <Panel title={another ? 'Add another entry' : canJoin ? 'Get in the pools' : 'Log in'} sub={another ? `Each entry is ${B.money(state.config.entryFee)} and has its own name and PIN — use a different name (like “Kenny 2”) or a friend’s name. You’ll be switched to the new entry when you add it.` : canJoin ? `One entry — ${B.money(state.config.entryFee)} — covers all three games. Pick a PIN (4–8 digits) to protect your squares.` : 'Entries are closed. Log in to see your squares.'}>
      <div className="flex gap-2 mb-2">
        {canJoin && <Btn small kind={mode === 'join' ? 'gold' : 'ghost'} onClick={() => setMode('join')}>New entry</Btn>}
        <Btn small kind={mode === 'login' ? 'gold' : 'ghost'} onClick={() => setMode('login')}>I already entered</Btn>
      </div>
      <div className="space-y-2">
        <input value={f.name} onChange={e => setF(x => ({ ...x, name: e.target.value }))} placeholder="Your name" style={inputStyle} />
        <input type="password" inputMode="numeric" value={f.pin} onChange={e => setF(x => ({ ...x, pin: e.target.value }))} onKeyDown={e => e.key === 'Enter' && submit()} placeholder={mode === 'join' ? 'Choose a 4–8 digit PIN' : 'Your PIN (or choose one if the organizer added you)'} style={inputStyle} />
        <Btn disabled={busy || !f.name.trim() || f.pin.length < 4} onClick={submit}>{mode === 'join' ? 'Enter the pools' : 'Log in'}</Btn>
      </div>
    </Panel>
  );
}

function MePanel({ state, entry, mine, open, onLogout, onAddAnother, adding }) {
  const cap = B.squareCap(state);
  return (
    <Panel tone={T.gold}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div><b style={{ color: T.gold }}>{entry.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>· {entry.paid ? '✅ paid' : '⏳ payment not marked yet'}</span></div>
        <span className="flex gap-3 items-center">
          {state.config.joinOpen !== false && !state.config.locked && <button className="underline" style={{ color: T.gold, fontSize: 12 }} onClick={onAddAnother}>{adding ? 'cancel' : '➕ add another entry'}</button>}
          <button className="underline" style={{ color: T.muted, fontSize: 12 }} onClick={onLogout}>not you?</button>
        </span>
      </div>
      <div style={{ fontSize: 14, marginTop: 4 }}>
        {open ? <>You have <b>{mine.length}</b> square{mine.length === 1 ? '' : 's'}{cap ? ` (up to ${cap})` : ''}. Tap any open square to take it — you can take as many as you like. Tap one of yours to give it back.</> : <>Squares are locked. You have {mine.length}.</>}
      </div>
      {!entry.paid && !state.config.beta && state.config.payInfo && <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{state.config.payInfo}</div>}
    </Panel>
  );
}

function GameTabs({ games, states, gid, setGid }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${games.length}, minmax(0,1fr))` }}>
      {games.map(g => {
        const gs = states[g.id]; const on = g.id === gid;
        return (
          <button key={g.id} onClick={() => setGid(g.id)} style={{ textAlign: 'center', background: on ? T.panel2 : T.panel, border: `2px solid ${on ? T.gold : T.line}`, borderRadius: 10, padding: '8px 4px' }}>
            <div style={{ fontWeight: 800, fontSize: 13 }}>{g.away} @ {g.home}</div>
            <div style={{ color: gs?.state === 'in' ? T.green : T.muted, fontSize: 11 }}>{gs && gs.state !== 'pre' ? `${gs.away.score}–${gs.home.score} · ${fmtStatus(g, gs)}` : g.when.replace('Fri Dec 25 · ', '')}</div>
          </button>
        );
      })}
    </div>
  );
}

function GamePanel({ state, games, game, me, onCell, adminAssign }) {
  const gs = games[game.id];
  const settled = useMemo(() => B.settleGame(state, gs), [state, gs]);
  const live = B.liveSquare(state, gs);
  const amts = B.payoutAmounts(state);
  const winMap = {}; settled.forEach(p => { if (p.square != null) (winMap[p.square] = winMap[p.square] || []).push(p.short); });
  const nameOf = (id) => state.entries.find(e => e.id === id)?.name;
  const ax = state.axes;
  const line = (side) => { const l = gs?.[side]?.lines || []; return [0, 1, 2, 3].map(i => (l[i] == null ? '–' : l[i])).concat(l.length > 4 ? [l.slice(4).reduce((s, x) => s + x, 0)] : []); };
  return (
    <Panel title={game.label} sub={gs && gs.state !== 'pre' ? `${game.when} · ${fmtStatus(game, gs)}` : game.when}>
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

      <div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>
        <b style={{ color: T.cream }}>{game.homeName}</b> score across the top · <b style={{ color: T.cream }}>{game.awayName}</b> score down the side {ax ? '' : '· the 0–9 numbers are hidden until the commissioner reveals them before kickoff'}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto repeat(10, minmax(0,1fr))', gap: 2, maxWidth: 520, margin: '0 auto' }}>
        <div />
        {Array.from({ length: 10 }, (_, c) => <div key={c} align="center" style={{ background: T.red, color: '#fff', borderRadius: 4, fontWeight: 800, fontSize: 13, padding: '2px 0', textAlign: 'center' }}>{ax ? ax.cols[c] : '?'}</div>)}
        {Array.from({ length: 10 }, (_, r) => (
          <React.Fragment key={r}>
            <div style={{ background: T.blue, color: '#07101F', borderRadius: 4, fontWeight: 800, fontSize: 13, padding: '0 6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{ax ? ax.rows[r] : '?'}</div>
            {Array.from({ length: 10 }, (_, c) => {
              const i = r * 10 + c; const owner = state.squares[i]; const isMine = me && owner === me.id; const w = winMap[i]; const isLive = live === i;
              return (
                <button key={c} onClick={() => onCell(i)} title={owner ? nameOf(owner) : 'Open square'}
                  style={{ aspectRatio: '1 / 1', minWidth: 0, borderRadius: 4, fontSize: 10, fontWeight: 800, lineHeight: 1, padding: 0, overflow: 'hidden', position: 'relative',
                    background: isMine ? T.gold : owner ? T.panel2 : '#0A130E', color: isMine ? '#10190F' : owner ? T.cream : T.line,
                    border: w ? `2px solid ${T.red}` : isLive ? `2px solid ${T.green}` : `1px solid ${isMine ? T.gold : T.line}`, boxShadow: w ? `0 0 8px ${T.red}` : isLive ? `0 0 8px ${T.green}` : 'none' }}>
                  {owner ? initials(nameOf(owner)) : '·'}
                  {w && <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: T.red, color: '#fff', fontSize: 7, padding: '1px 0' }}>{w.join('/')}</span>}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div style={{ color: T.muted, fontSize: 11, marginTop: 6 }}>
        <span style={{ color: T.gold }}>■</span> yours · <span style={{ color: T.red }}>■</span> winning square (badge = which payout) {gs?.state === 'in' && <><span style={{ color: T.green }}>■</span> leading right now</>} · tap a square to see who has it
      </div>

      {/* payouts for this game */}
      <div className="mt-3" style={{ fontSize: 13 }}>
        {B.PAYOUTS.map((p, k) => {
          const s = settled[k];
          return (
            <div key={p.key} className="flex items-center justify-between gap-2" style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0' }}>
              <div><b>{p.label}</b> <span style={{ color: T.muted, fontSize: 12 }}>{B.money(amts[k])}</span></div>
              <div style={{ textAlign: 'right' }}>
                {s ? (s.square == null ? <span style={{ color: T.muted }}>{s.away}–{s.home} · numbers not revealed yet</span>
                  : s.ownerId ? <span><span style={{ color: T.muted }}>{game.away} {s.away} – {game.home} {s.home} → </span><b style={{ color: T.gold }}>{nameOf(s.ownerId)}</b></span>
                    : <span style={{ color: T.muted }}>{s.away}–{s.home} · empty square (the organizer decides)</span>) : <span style={{ color: T.muted }}>not decided yet</span>}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function Money({ state, games }) {
  const pot = B.pots(state); const c = state.config; const amts = B.payoutAmounts(state);
  const win = B.winnings(state, games);
  const top = Object.entries(win).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-3">
      <Panel title="Where the money goes" sub={`Based on ${pot.entries} ${pot.entries === 1 ? 'entry' : 'entries'} so far — it grows as people join.`}>
        <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse' }}>
          <tbody>
            <tr><td style={{ padding: '6px 0' }}>Total collected ({pot.entries} × {B.money(c.entryFee)})</td><td align="right"><b>{B.money(pot.total)}</b></td></tr>
            <tr style={{ borderTop: `1px solid ${T.line}` }}><td style={{ padding: '6px 0' }}>🎁 Fundraiser ({B.money(c.fundraiserPerEntry)} each) — {c.fundraiserName}</td><td align="right"><b style={{ color: T.green }}>{B.money(pot.fundraiser)}</b></td></tr>
            <tr style={{ borderTop: `1px solid ${T.line}` }}><td style={{ padding: '6px 0' }}>🏈 Box pools ({B.money(c.perGamePerEntry)} each × 3 games)</td><td align="right"><b>{B.money(pot.perGame * 3)}</b></td></tr>
          </tbody>
        </table>
      </Panel>
      <Panel title="Each game's pot" sub={`${B.money(pot.perGame)} per game, paid out four ways`}>
        {B.PAYOUTS.map((p, k) => (
          <div key={p.key} className="flex justify-between" style={{ borderTop: k ? `1px solid ${T.line}` : 'none', padding: '6px 0', fontSize: 14 }}>
            <span>{p.label} <span style={{ color: T.muted, fontSize: 12 }}>({c.payoutPct[k]}%)</span></span><b>{B.money(amts[k])}</b>
          </div>
        ))}
        <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>Three games × four payouts = 12 winning squares. The same person can win more than once.</div>
      </Panel>
      <Panel title="Winnings so far">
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
          <span>{e.name}{me?.id === e.id ? ' (you)' : ''} <span style={{ color: T.muted, fontSize: 12 }}>{e.paid ? '· paid' : ''}</span></span>
          <span style={{ color: T.muted }}>{B.squaresOf(state, e.id).length} square{B.squaresOf(state, e.id).length === 1 ? '' : 's'}{win[e.id] ? <b style={{ color: T.gold }}> · {B.money(win[e.id])}</b> : null}</span>
        </div>
      ))}
    </Panel>
  );
}

function Rules({ state }) {
  const c = state.config; const pct = c.payoutPct;
  const Item = ({ h, children }) => <div style={{ marginBottom: 10 }}><div style={{ color: T.gold, fontWeight: 800 }}>{h}</div><div style={{ fontSize: 14, color: T.cream }}>{children}</div></div>;
  return (
    <Panel title="How it works">
      <Item h="Entries">There’s no limit on entries — buy as many as you like. Each entry has its own name, PIN and squares, and adds {B.money(c.perGamePerEntry)} to every game’s pot.</Item>
      <Item h="One entry, all three games">{B.money(c.entryFee)} gets you into all three box pools — {c.games.length ? c.games.map(g => `${g.label} (${g.when})`).join(', ') : 'three games'}. {B.money(c.fundraiserPerEntry)} of every entry goes to {c.fundraiserName}; the other {B.money(c.entryFee - c.fundraiserPerEntry)} goes to the pools — {B.money(c.perGamePerEntry)} per game.</Item>
      <Item h="Your squares">Pick as many squares as you like on the 10×10 grid — there is no limit per entry. Your entry fee is the same either way, and the pots are based on entries, not squares. You hold the same squares in all three games. Until picking closes you can give a square back and take a different one.</Item>
      <Item h="The numbers">The 0–9 numbers stay hidden while people pick. When picking closes, the commissioner locks the grid and the digits are drawn at random for the columns and the rows — one draw that is used for all three games — then revealed to everyone before the first kickoff. After that nobody can change anything. The home team is across the top and the away team is down the side.</Item>
      <Item h="Winning">Take the last digit of each team's score at the end of the 1st quarter, halftime, the 3rd quarter and the final. Where that row and column meet is the winning square. Four winners per game: {B.PAYOUTS.map((p, k) => `${p.label} ${pct[k]}%`).join(' · ')}. The final score includes overtime.</Item>
      <Item h="The pot">Each game's pot is {B.money(c.perGamePerEntry)} × the number of entries. For example, 40 entries = {B.money(40 * c.perGamePerEntry)} per game.</Item>
      <Item h="Empty squares">If the entries don't cover all 100 squares, the commissioner can randomly hand out the leftovers before the draw so every square belongs to somebody.</Item>
      <Item h="Scores">Scores update on their own during the games. If ESPN is ever wrong the commissioner can correct it.</Item>
    </Panel>
  );
}

function AdminPanel({ state, games, adminHash, run, busy, assignTo, setAssignTo, flash, beta }) {
  const c = state.config;
  const tomorrow = () => new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
  const [gdate, setGdate] = useState(tomorrow());
  const [payInfo, setPayInfo] = useState(c.payInfo || '');
  const [fr, setFr] = useState(c.fundraiserName);
  const [pct, setPct] = useState(c.payoutPct.map(String));
  const [nm, setNm] = useState('');
  const act = (action, payload, ok) => run({ action, adminHash, ...payload }, ok);
  const sorted = [...state.entries].sort((a, b) => a.name.localeCompare(b.name));
  const filled = state.squares.filter(Boolean).length;
  return (
    <div className="space-y-3">
      {beta && (
        <Panel title="Practice games" sub="The beta pool plays 3 random real NFL games from whatever day you choose. Picking new games clears the numbers (entries and squares stay).">
          <div className="flex items-end gap-2 flex-wrap">
            <label style={{ fontSize: 12, color: T.muted }}>Game day (YYYYMMDD)<input value={gdate} onChange={e => setGdate(e.target.value)} inputMode="numeric" style={{ ...inputStyle, width: 130 }} /></label>
            <Btn small disabled={busy} onClick={() => act('adminPickGames', { date: gdate }, 'Picked 3 random games.')}>🎲 Pick 3 random games</Btn>
            <Btn small kind="red" disabled={busy} onClick={() => { if (window.confirm('Wipe ALL practice entries, squares and numbers?')) act('adminResetBeta', {}, 'Practice pool reset.'); }}>Reset practice pool</Btn>
          </div>
          <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{c.games.length ? `Playing: ${c.games.map(g => `${g.label} (${g.when})`).join('  ·  ')}` : 'No games picked yet.'}</div>
        </Panel>
      )}
      <Panel title="Picking & the draw" sub={`${filled} of 100 squares taken · ${state.entries.length} entries · numbers ${state.config.revealed ? 'REVEALED to everyone' : state.axesDrawn ? 'drawn but still HIDDEN (picking is locked)' : 'not drawn yet'}`}>
        <div className="flex flex-wrap gap-2">
          <Btn small kind="ghost" disabled={busy || state.axesDrawn} onClick={() => act('adminFillRandom', {}, 'Empty squares handed out at random.')}>🎲 Fill empty squares at random</Btn>
          {!state.axesDrawn
            ? <Btn small disabled={busy} onClick={() => { if (window.confirm('Lock picking and draw the numbers in secret? Everyone’s squares are final after this. Nobody sees the numbers until you reveal them.')) act('adminDraw', {}, 'Locked — numbers drawn but hidden.'); }}>🔒 Step 1: Lock picking & draw (hidden)</Btn>
            : <>
              {!state.config.revealed && <Btn small disabled={busy} onClick={() => { if (window.confirm('Reveal the numbers to everyone now?')) act('adminReveal', {}, 'Numbers revealed!'); }}>👁 Step 2: Reveal the numbers</Btn>}
              {!state.config.revealed && <Btn small kind="ghost" disabled={busy} onClick={() => { if (window.confirm('Redraw the (hidden) numbers?')) act('adminDraw', { redraw: true }, 'Redrawn (still hidden).'); }}>Redraw</Btn>}
              <Btn small kind="red" disabled={busy} onClick={() => { if (window.confirm('Unlock and clear the numbers? People can pick squares again.')) act('adminUnlock', {}, 'Unlocked.'); }}>Unlock</Btn>
            </>}
          <Btn small kind="ghost" disabled={busy} onClick={() => act('adminConfig', { patch: { joinOpen: c.joinOpen === false } }, c.joinOpen === false ? 'New entries allowed.' : 'New entries closed.')}>{c.joinOpen === false ? 'Re-open new entries' : 'Close new entries'}</Btn>
        </div>
        <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>Do both steps before 1:00 PM ET Christmas Day. Safety net: if the first game kicks off and the numbers still aren’t drawn/revealed, the site draws and reveals them automatically so the games can be scored.</div>
      </Panel>

      <Panel title="Settings">
        <div className="grid gap-2 sm:grid-cols-2">
          <label style={{ fontSize: 12, color: T.muted }}>Fundraiser name (shown on the page)<input value={fr} onChange={e => setFr(e.target.value)} style={inputStyle} /></label>
        </div>
        <div style={{ fontSize: 12, color: T.muted, margin: '8px 0 2px' }}>Payout % (Q1 · Half · Q3 · Final — must add to 100)</div>
        <div className="flex gap-2">{pct.map((v, i) => <input key={i} value={v} onChange={e => setPct(p => p.map((x, j) => (j === i ? e.target.value : x)))} inputMode="decimal" style={{ ...inputStyle, width: 70 }} />)}</div>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>Payment instructions (shown to people who haven’t paid yet)<textarea value={payInfo} onChange={e => setPayInfo(e.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' }} /></label>
        <div className="mt-2"><Btn small disabled={busy} onClick={() => act('adminConfig', { patch: { fundraiserName: fr, payoutPct: pct, payInfo } }, 'Settings saved.')}>Save settings</Btn></div>
      </Panel>

      <Panel title="Entries" sub="Mark who has paid. “Give squares” lets you tap the grid above to hand squares to someone.">
        <div className="flex gap-2 mb-2">
          <input value={nm} onChange={e => setNm(e.target.value)} placeholder="Add someone by name" style={inputStyle} />
          <Btn small disabled={busy || !nm.trim()} onClick={async () => { const r = await act('adminAddEntry', { name: nm }, 'Added.'); if (r) setNm(''); }}>Add</Btn>
        </div>
        {sorted.map(e => (
          <div key={e.id} className="flex items-center justify-between gap-2 flex-wrap" style={{ borderTop: `1px solid ${T.line}`, padding: '6px 0', fontSize: 13, background: assignTo === e.id ? 'rgba(235,194,90,0.1)' : 'transparent' }}>
            <span><b>{e.name}</b> <span style={{ color: T.muted }}>{B.squaresOf(state, e.id).length} sq{e.hasPin ? '' : ' · no PIN yet'}</span></span>
            <span className="flex gap-1 flex-wrap">
              <Btn small kind={assignTo === e.id ? 'gold' : 'ghost'} onClick={() => setAssignTo(assignTo === e.id ? '' : e.id)}>{assignTo === e.id ? 'Giving squares…' : 'Give squares'}</Btn>
              <Btn small kind={e.paid ? 'green' : 'ghost'} disabled={busy} onClick={() => act('adminSetPaid', { entryId: e.id, paid: !e.paid })}>{e.paid ? 'Paid ✓' : 'Mark paid'}</Btn>
              <Btn small kind="ghost" disabled={busy} onClick={() => { if (window.confirm(`Reset ${e.name}'s PIN? They'll choose a new one next time they log in.`)) act('adminResetPin', { entryId: e.id }, 'PIN reset.'); }}>Reset PIN</Btn>
              <Btn small kind="red" disabled={busy} onClick={() => { if (window.confirm(`Remove ${e.name} and free their squares?`)) act('adminRemoveEntry', { entryId: e.id }, 'Removed.'); }}>Remove</Btn>
            </span>
          </div>
        ))}
        {assignTo && <div style={{ color: T.gold, fontSize: 12, marginTop: 6 }}>Tap an empty square in the grid above to give it to {state.entries.find(e => e.id === assignTo)?.name}; tap one of theirs to take it back.</div>}
      </Panel>

      <Panel title="Scores" sub="Scores come from ESPN automatically while games are on. Use this only if something is wrong.">
        <div className="flex gap-2 mb-2"><Btn small kind="ghost" disabled={busy} onClick={() => act('adminSync', {}, 'Checked ESPN.')}>Check ESPN now</Btn></div>
        {c.games.map(g => <ScoreFix key={g.id} game={g} gs={games[g.id]} act={act} busy={busy} />)}
      </Panel>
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
          <div className="flex gap-2">
            <Btn small disabled={busy} onClick={() => act('adminSetScore', { gameId: game.id, state: st, period, away: nums(away), home: nums(home) }, 'Score saved (manual — ESPN will no longer overwrite it).')}>Save score</Btn>
            {gs?.manual && <Btn small kind="ghost" disabled={busy} onClick={() => act('adminSetScore', { gameId: game.id, clear: true }, 'Back to automatic scores.')}>Back to automatic</Btn>}
          </div>
        </div>
      )}
    </div>
  );
}
