import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import * as P from '../lib/precisionCore';
import { useAdminMode } from '../lib/admin';

// Precision Pool — NFL playoffs at /#/precision-pool. Each round: pick every game AGAINST THE SPREAD + guess the final score.
// Picks stay hidden until that round's deadline (first kickoff of the round). Hidden from the landing page until the admin presses "Show on main page".
const T = { bg: '#0A1410', panel: '#12211A', panel2: '#183026', line: '#27473A', gold: '#F2C94C', cream: '#F4F1E8', muted: '#8FB0A0', green: '#3FCB7E', red: '#E5484D', blue: '#5AA2FF' };
const inputStyle = { background: '#0A0E14', border: `1px solid ${T.line}`, color: T.cream, borderRadius: 8, padding: '8px 10px', fontSize: 14, width: '100%' };
const FONT = "'Bungee', 'Lilita One', Impact, Haettenschweiler, sans-serif";

async function api(body) {
  const res = await fetch('/api/precision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let json = {}; try { json = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok || json.ok === false) throw new Error(json.error || `Something went wrong (${res.status}).`);
  return json;
}
function usePrec() {
  const [data, setData] = useState(null); const [error, setError] = useState(null); const rev = useRef(null);
  const load = useCallback(async () => {
    try { const r = await fetch('/api/precision'); if (!r.ok) throw new Error(`Could not load the pool (${r.status}).`); const j = await r.json(); rev.current = j.rev; setData(j); setError(null); }
    catch (e) { setError(String(e.message || e)); }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(async () => { try { if (document.hidden) return; const r = await fetch('/api/precision?rev=1'); if (!r.ok) return; const j = await r.json(); if (j.rev !== rev.current) load(); } catch (e) { /* next tick */ } }, 30000);
    return () => clearInterval(t);
  }, [load]);
  return { data, error, reload: load };
}
function useIdentity() {
  const K = 'prec27-id';
  const [id, setId] = useState(() => { try { return JSON.parse(localStorage.getItem(K)) || null; } catch (e) { return null; } });
  const save = (v) => { setId(v); try { if (v) localStorage.setItem(K, JSON.stringify(v)); else localStorage.removeItem(K); } catch (e) { /* private mode */ } };
  return [id, save];
}

function Panel({ title, sub, children, right, tone }) {
  return (
    <section style={{ background: T.panel, border: `1px solid ${tone || T.line}`, borderRadius: 12, padding: '14px 16px' }}>
      {(title || right) && (<div className="flex items-start justify-between gap-2" style={{ marginBottom: 8 }}><div>{title && <h3 style={{ color: T.gold, fontWeight: 800, fontSize: 16, textTransform: 'uppercase', letterSpacing: 0.5 }}>{title}</h3>}{sub && <div style={{ color: T.muted, fontSize: 12, marginTop: 2 }}>{sub}</div>}</div>{right}</div>)}
      {children}
    </section>
  );
}
function Btn({ children, onClick, kind = 'gold', disabled, small }) {
  const bg = kind === 'gold' ? T.gold : kind === 'green' ? T.green : kind === 'red' ? T.red : 'transparent';
  return <button type="button" disabled={disabled} onClick={onClick} style={{ background: bg, color: kind === 'ghost' ? T.cream : kind === 'red' ? '#fff' : '#10141C', border: kind === 'ghost' ? `1px solid ${T.line}` : 'none', borderRadius: 8, padding: small ? '4px 10px' : '8px 16px', fontWeight: 800, fontSize: small ? 12 : 14, opacity: disabled ? 0.5 : 1 }}>{children}</button>;
}
function Logo({ abbr, size = 28 }) {
  const [bad, setBad] = useState(false);
  if (bad) return <span style={{ width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, background: T.panel2, color: T.gold, fontSize: size * 0.34, fontWeight: 800 }}>{abbr}</span>;
  return <img src={P.logoUrl(abbr)} alt={abbr} width={size} height={size} onError={() => setBad(true)} style={{ objectFit: 'contain' }} />;
}

function JoinBox({ state, setMe, reload, flash, busy, setBusy }) {
  const [mode, setMode] = useState(false || state.config.joinOpen === false ? 'login' : 'join');
  const [f, setF] = useState({ name: '', email: '', pin: '' });
  const canJoin = state.config.joinOpen !== false && !false;
  const typed = f.name.trim().toLowerCase();
  const suggestions = typed ? state.entries.map(e => e.name).filter(n => n.toLowerCase().includes(typed) && n.toLowerCase() !== typed).slice(0, 6) : [];
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api({ action: mode === 'join' ? 'join' : 'login', name: f.name, email: f.email, pin: f.pin });
      setMe({ entryId: r.entryId, pin: f.pin, name: f.name.trim() }); await reload();
      flash(mode === 'join' ? 'You’re in! Now make your picks. Remember your PIN.' : r.newPin ? 'PIN saved — remember it!' : 'Welcome back.');
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  return (
    <Panel title={canJoin ? 'Get in the pool' : 'Log in'} sub={canJoin ? `Entry fee ${P.money(state.config.entryFee)}. Pick a PIN (4–8 digits) to protect your picks.` : 'Sign-ups aren’t open yet — check back soon!'}>
      <div className="flex gap-2 mb-2">
        {canJoin && <Btn small kind={mode === 'join' ? 'gold' : 'ghost'} onClick={() => setMode('join')}>New entry</Btn>}
        <Btn small kind={mode === 'login' ? 'gold' : 'ghost'} onClick={() => setMode('login')}>I already entered</Btn>
      </div>
      <div className="space-y-2">
        <input value={f.name} onChange={e => setF(x => ({ ...x, name: e.target.value }))} placeholder={mode === 'login' ? 'Start typing your name' : 'Your full name (first and last)'} autoComplete="off" style={inputStyle} />
        {mode === 'login' && suggestions.length > 0 && <div className="flex gap-2 flex-wrap">{suggestions.map(n => <button key={n} type="button" onClick={() => setF(x => ({ ...x, name: n }))} style={{ background: T.panel2, border: `1px solid ${T.line}`, color: T.cream, borderRadius: 999, padding: '4px 12px', fontSize: 13, fontWeight: 700 }}>{n}</button>)}</div>}
        {mode === 'join' && <input type="email" value={f.email} onChange={e => setF(x => ({ ...x, email: e.target.value }))} placeholder="Your email address" autoComplete="email" style={inputStyle} />}
        <input type="password" inputMode="numeric" value={f.pin} onChange={e => setF(x => ({ ...x, pin: e.target.value }))} onKeyDown={e => e.key === 'Enter' && submit()} placeholder={mode === 'join' ? 'Choose a 4–8 digit PIN' : 'Your PIN'} style={inputStyle} />
        <Btn disabled={busy || !f.name.trim() || f.pin.length < 4 || (mode === 'join' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim()))} onClick={submit}>{mode === 'join' ? 'Enter the pool' : 'Log in'}</Btn>
      </div>
    </Panel>
  );
}


const fmtWhen = (iso) => { try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; } catch (e) { return iso; } };
const toLocalInput = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const TABS = [['picks', '🎯 My Picks'], ['standings', '🏆 Standings'], ['games', '🏈 Games & Lines'], ['rules', '📖 Rules']];

export default function PrecisionPool() {
  const { data, error, reload } = usePrec();
  const [tab, setTab] = useState('picks');
  const [me, setMe] = useIdentity();
  const [toast, setToast] = useState(null); const [busy, setBusy] = useState(false);
  const { isAdmin, adminHash, prompt: adminPrompt, setPrompt: setAdminPrompt, openPrompt, submitPrompt, exitAdmin } = useAdminMode();
  useEffect(() => { const old = document.title; document.title = 'Precision Pool · NFL Playoffs · Grade A Beef Pools'; return () => { document.title = old; }; }, []);
  const flash = useCallback((msg, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 4500); }, []);
  const run = useCallback(async (body, okMsg) => {
    setBusy(true);
    try { const r = await api(body); await reload(); if (okMsg) flash(okMsg); return r; } catch (e) { flash(String(e.message || e), false); return null; } finally { setBusy(false); }
  }, [reload, flash]);
  const admin = useCallback((action, extra = {}, okMsg) => run({ action, adminHash, ...extra }, okMsg), [run, adminHash]);

  if (!data) return <Shell><div style={{ color: T.muted, padding: 20 }}>{error ? `Can't reach the pool right now. ${error}` : 'Loading…'}</div></Shell>;
  const { state, games } = data; const c = state.config;
  const entry = me ? state.entries.find(e => e.id === me.entryId) : null;
  const tabs = isAdmin ? [...TABS, ['admin', '🛠 Admin']] : TABS;
  const nowRound = P.ROUNDS.find(([r]) => !state.locked[r] && P.gamesOf(games, r).length);
  const nextLock = nowRound ? P.roundDeadline(state, games, nowRound[0]) : null;

  return (
    <Shell right={isAdmin ? <button onClick={exitAdmin} style={{ color: T.gold, fontSize: 12 }}>Exit admin</button> : <button onClick={openPrompt} style={{ color: T.muted, fontSize: 12 }}>Admin</button>}>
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
      {toast && <div style={{ position: 'fixed', left: 12, right: 12, bottom: 16, zIndex: 70, background: toast.ok ? '#10301F' : '#3F1618', border: `1px solid ${toast.ok ? T.green : T.red}`, color: T.cream, borderRadius: 10, padding: '10px 14px', fontSize: 14 }}>{toast.msg}</div>}

      <div className="grid grid-cols-3 gap-3 text-center" style={{ marginBottom: 12 }}>
        {[['Entry fee', P.money(c.entryFee)], ['Entries', String(state.entries.length)], [nowRound ? `${nowRound[1]} picks due` : 'Picks due', nextLock ? fmtWhen(nextLock) : 'when games post']].map(([k, v]) => (
          <div key={k} style={{ background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: '10px 6px' }}>
            <div style={{ color: T.muted, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>{k}</div>
            <div style={{ color: T.gold, fontWeight: 800, fontSize: 15 }}>{v}</div>
          </div>
        ))}
      </div>
      <div className="flex gap-1 overflow-x-auto" style={{ borderBottom: `1px solid ${T.line}`, paddingBottom: 6, marginBottom: 12 }}>
        {tabs.map(([k, label]) => <button key={k} onClick={() => setTab(k)} style={{ whiteSpace: 'nowrap', padding: '8px 12px', borderRadius: 8, fontWeight: 800, fontSize: 13, background: tab === k ? T.gold : 'transparent', color: tab === k ? '#10141C' : T.cream, border: tab === k ? 'none' : `1px solid ${T.line}` }}>{label}</button>)}
      </div>
      <div className="space-y-3">
        {tab === 'picks' && (entry
          ? <MyPicks key={entry.id} state={state} games={games} entry={entry} me={me} run={run} onLogout={() => setMe(null)} />
          : <JoinBox state={state} setMe={setMe} reload={reload} flash={flash} busy={busy} setBusy={setBusy} />)}
        {tab === 'standings' && <Standings state={state} games={games} me={me} />}
        {tab === 'games' && <Games state={state} games={games} />}
        {tab === 'rules' && <Rules state={state} />}
        {tab === 'admin' && isAdmin && <Admin state={state} games={games} admin={admin} busy={busy} />}
      </div>
    </Shell>
  );
}

function Shell({ children, right }) {
  return (
    <div style={{ background: T.bg, color: T.cream, minHeight: '100vh', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ position: 'relative', overflow: 'hidden', background: 'linear-gradient(180deg, #123524 0%, #0A1410 100%)', borderBottom: `4px solid ${T.gold}` }}>
        <svg aria-hidden="true" width="260" height="260" viewBox="0 0 100 100" style={{ position: 'absolute', right: -30, top: -10, opacity: 0.16 }}><g fill="none" stroke="#F2C94C" strokeWidth="2.5"><circle cx="50" cy="50" r="44" /><circle cx="50" cy="50" r="30" /><circle cx="50" cy="50" r="15" /><path d="M50 2V98M2 50H98" /></g><circle cx="50" cy="50" r="5" fill="#E5484D" /></svg>
        <div className="max-w-3xl mx-auto px-4 py-6 flex items-start justify-between gap-3" style={{ position: 'relative' }}>
          <div>
            <a href="#/" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: T.cream, fontSize: 12.5, fontWeight: 800, textDecoration: 'none', background: 'rgba(0,0,0,.35)', border: `1px solid ${T.line}`, borderRadius: 8, padding: '5px 10px', marginBottom: 8 }}>← All Pools</a>
            <div style={{ color: T.muted, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>🏈 NFL Playoffs · every game · against the spread</div>
            <h1 style={{ fontFamily: FONT, fontSize: 'clamp(28px, 8vw, 50px)', letterSpacing: 1, color: T.gold, lineHeight: 1.05, textTransform: 'uppercase', marginTop: 4 }}>Precision<br /><span style={{ color: T.cream }}>Pool</span></h1>
            <div style={{ color: T.gold, marginTop: 8, fontSize: 13, fontWeight: 800 }}>🥩 A Grade A Beef Pools special · pick the cover, nail the score</div>
          </div>
          <div className="flex flex-col items-end gap-2">{right}</div>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 py-4" style={{ paddingBottom: 90 }}>{children}</div>
    </div>
  );
}


const SIDE_BTN = (on, dead) => ({ flex: 1, textAlign: 'center', padding: '10px 6px', borderRadius: 10, border: `2px solid ${on ? T.gold : T.line}`, background: on ? 'rgba(242,201,76,.16)' : T.panel2, color: T.cream, fontWeight: 800, opacity: dead ? 0.6 : 1 });

function MyPicks({ state, games, entry, me, run, onLogout }) {
  const firstOpen = P.ROUNDS.find(([r]) => !state.locked[r] && P.gamesOf(games, r).length);
  const latest = [...P.ROUNDS].reverse().find(([r]) => P.gamesOf(games, r).length);
  const [round, setRound] = useState((firstOpen || latest || P.ROUNDS[0])[0]);
  const [draft, setDraft] = useState({}); const [mine, setMine] = useState(null); const [dirty, setDirty] = useState(false);
  const c = state.config; const gs = P.gamesOf(games, round); const locked = state.locked[round];
  const load = useCallback(async () => { try { const r = await api({ action: 'myPicks', entryId: me.entryId, pin: me.pin }); setMine(r.picks || {}); setDraft(r.picks || {}); } catch (e) { setMine({}); } }, [me.entryId, me.pin]);
  useEffect(() => { load(); }, [load, state.entries.length]);
  if (mine === null) return <Panel title="My picks"><div style={{ color: T.muted }}>Loading your picks…</div></Panel>;
  const set = (gid, patch) => { setDraft(d => ({ ...d, [gid]: { ...(d[gid] || {}), ...patch } })); setDirty(true); };
  const complete = (p) => p && (p.side === 'home' || p.side === 'away') && Number.isInteger(p.a) && Number.isInteger(p.h);
  const roundDraft = gs.filter(g => draft[g.id] && (draft[g.id].side || draft[g.id].a != null || draft[g.id].h != null));
  const incomplete = roundDraft.filter(g => !complete(draft[g.id]));
  const numIn = (v) => (v === '' ? null : Math.max(0, Math.min(99, parseInt(v, 10) || 0)));
  const save = async () => {
    const picks = {}; for (const g of gs) if (complete(draft[g.id]) && g.spread != null && g.state === 'pre') picks[g.id] = { side: draft[g.id].side, a: draft[g.id].a, h: draft[g.id].h };
    const r = await run({ action: 'saveRound', entryId: me.entryId, pin: me.pin, round, picks }, 'Saved! Your picks stay hidden until the deadline.'); if (r) { setDirty(false); load(); }
  };
  const done = gs.filter(g => complete(mine[g.id])).length;
  const phase = P.roundPhase(state, games, round);
  const opensAt = P.roundOpensAt(state, games, round);
  const waiting = phase === 'waiting' || phase === 'nogames';
  return (
    <div className="space-y-3">
      <Panel tone={T.gold}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div><b style={{ color: T.gold }}>{entry.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>· {entry.paid ? '✅ paid' : `⏳ not paid yet (${P.money(c.entryFee)})`}</span></div>
          <button className="underline" style={{ color: T.muted, fontSize: 12 }} onClick={onLogout}>not you?</button>
        </div>
        {!entry.paid && c.payInfo && <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{c.payInfo}</div>}
      </Panel>
      <div className="flex gap-1 overflow-x-auto">
        {P.ROUNDS.map(([r, n]) => { const cnt = P.gamesOf(games, r).length; return <button key={r} onClick={() => { setRound(r); setDraft(mine); setDirty(false); }} style={{ whiteSpace: 'nowrap', padding: '6px 12px', borderRadius: 999, fontWeight: 800, fontSize: 12, background: round === r ? T.gold : T.panel, color: round === r ? '#10141C' : T.cream, border: `1px solid ${round === r ? T.gold : T.line}` }}>{n}{cnt ? ` (${cnt})` : ''}{state.locked[r] && cnt ? ' 🔒' : ''}</button>; })}
      </div>
      {waiting && (
        <Panel title={`${P.ROUND_NAME[round]} picks`} tone={T.gold}>
          <div style={{ fontSize: 17, fontWeight: 800, lineHeight: 1.35 }}>Check back Wednesday at 9 AM to make your next picks when the lines lock.</div>
          {opensAt && <div style={{ color: T.gold, fontSize: 13, fontWeight: 800, marginTop: 6 }}>Picks open {fmtWhen(opensAt)}</div>}
          {gs.length > 0 && <div style={{ marginTop: 10 }}>{gs.map(g => <div key={g.id} className="flex items-center justify-between" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}`, fontSize: 14 }}><span className="flex items-center gap-2"><Logo abbr={g.away} size={22} /><b>{g.away}</b><span style={{ color: T.muted }}>@</span><Logo abbr={g.home} size={22} /><b>{g.home}</b></span><span style={{ color: T.muted, fontSize: 12 }}>{fmtWhen(g.kickoff)}</span></div>)}</div>}
        </Panel>
      )}
      {!waiting && <Panel title={`${P.ROUND_NAME[round]} picks`} sub={!gs.length ? 'The games for this round show up here once the matchups are set (right after the previous round ends).' : locked ? 'Picks are locked for this round — the first game has started.' : `Due before the first kickoff: ${fmtWhen(P.roundDeadline(state, games, round))}. ${done}/${gs.length} games saved.`}>
        <div className="space-y-3">
          {gs.map(g => {
            const p = draft[g.id] || {}; const saved = mine[g.id]; const started = g.state !== 'pre' || locked;
            const s = saved && g.state === 'post' ? P.scorePick(state, g, saved) : null;
            const noLine = g.spread == null;
            return (
              <div key={g.id} style={{ background: T.panel2, border: `1px solid ${T.line}`, borderRadius: 12, padding: 12 }}>
                <div className="flex items-center justify-between" style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}><span>{fmtWhen(g.kickoff)}</span><span style={{ color: g.state === 'in' ? T.red : T.muted, fontWeight: 800 }}>{g.state === 'post' ? `Final ${g.awayScore}–${g.homeScore}` : g.state === 'in' ? `LIVE ${g.awayScore}–${g.homeScore}` : noLine ? 'line not posted yet' : ''}</span></div>
                <div className="flex gap-2">
                  {['away', 'home'].map(side => {
                    const ab = g[side]; const on = (started ? saved?.side : p.side) === side;
                    return <button key={side} disabled={started || noLine} onClick={() => set(g.id, { side })} style={SIDE_BTN(on, started || noLine)}>
                      <div style={{ display: 'flex', justifyContent: 'center' }}><Logo abbr={ab} size={34} /></div>
                      <div style={{ fontSize: 14 }}>{P.teamName(ab).split(' ').slice(-1)[0]}</div>
                      <div style={{ color: T.gold, fontFamily: FONT, fontSize: 16 }}>{noLine ? '—' : P.fmtSpread(g, side)}</div>
                      <div style={{ fontSize: 10, color: T.muted, fontWeight: 600 }}>{side === 'home' ? 'home' : 'away'}</div>
                    </button>;
                  })}
                </div>
                <div className="flex items-center gap-2" style={{ marginTop: 10 }}>
                  <span style={{ fontSize: 12, color: T.muted }}>Final score guess</span>
                  <span style={{ fontWeight: 800, fontSize: 13 }}>{g.away}</span>
                  <input disabled={started} inputMode="numeric" value={(started ? saved?.a : p.a) ?? ''} onChange={e => set(g.id, { a: numIn(e.target.value) })} style={{ ...inputStyle, width: 62, textAlign: 'center' }} />
                  <span style={{ fontWeight: 800, fontSize: 13 }}>{g.home}</span>
                  <input disabled={started} inputMode="numeric" value={(started ? saved?.h : p.h) ?? ''} onChange={e => set(g.id, { h: numIn(e.target.value) })} style={{ ...inputStyle, width: 62, textAlign: 'center' }} />
                  {complete(started ? saved : p) && <span style={{ fontSize: 11, color: T.muted }}>= {(started ? saved.a + saved.h : p.a + p.h)} total</span>}
                </div>
                {s && <div style={{ marginTop: 8, fontSize: 13, color: T.cream }}>{s.win ? <span style={{ color: T.green, fontWeight: 800 }}>✅ {s.covered === 'push' ? 'Push' : 'Covered'} +{s.win}</span> : <span style={{ color: T.red, fontWeight: 800 }}>❌ Missed the spread</span>} · combined score +{s.combined} · <b>{s.total} pts</b></div>}
                {started && !saved && <div style={{ marginTop: 8, fontSize: 12, color: T.muted }}>No pick made for this game.</div>}
              </div>
            );
          })}
        </div>
        {gs.length > 0 && !locked && <div className="mt-3 flex items-center gap-3 flex-wrap">
          <Btn disabled={!dirty || !roundDraft.length || incomplete.length > 0} onClick={save}>{dirty ? 'Save this round’s picks' : 'Saved ✓'}</Btn>
          {incomplete.length > 0 && <span style={{ color: T.gold, fontSize: 12 }}>Finish {incomplete.map(g => `${g.away}@${g.home}`).join(', ')}: choose a team and enter both scores.</span>}
          {dirty && !incomplete.length && <span style={{ color: T.gold, fontSize: 12 }}>Not saved yet</span>}
        </div>}
      </Panel>}
    </div>
  );
}

function Standings({ state, games, me }) {
  const rows = useMemo(() => P.standings(state, games), [state, games]);
  const [open, setOpen] = useState(null);
  const anyLocked = P.ROUNDS.some(([r]) => state.locked[r] && P.gamesOf(games, r).length);
  if (!state.entries.length) return <Panel title="Standings"><div style={{ color: T.muted }}>No entries yet — be the first! Tap “My Picks”.</div></Panel>;
  return (
    <div className="space-y-3">
      <Panel title="Standings" sub="Tap a name to see their picks for every round that has locked. Picks stay hidden until the deadline." right={<span style={{ color: T.muted, fontSize: 12 }}>{state.entries.length} in · pot {P.money(state.entries.length * state.config.entryFee)}</span>}>
        <div className="flex items-center" style={{ color: T.muted, fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, padding: '0 0 4px' }}><span style={{ width: 34 }}>#</span><span style={{ flex: 1 }}>Name</span><span style={{ width: 54, textAlign: 'right' }}>Record</span><span style={{ width: 54, textAlign: 'right' }}>Points</span></div>
        {rows.map(r => {
          const mine = me?.entryId === r.entry.id; const isOpen = open === r.entry.id;
          return (
            <div key={r.entry.id} style={{ borderTop: `1px solid ${T.line}` }}>
              <button onClick={() => setOpen(isOpen ? null : r.entry.id)} className="flex items-center w-full" style={{ padding: '8px 0', textAlign: 'left', background: mine ? 'rgba(242,201,76,.08)' : 'transparent' }}>
                <span style={{ width: 34, fontFamily: FONT, color: r.rank === 1 && r.total > 0 ? T.gold : T.muted }}>{r.rank}</span>
                <span style={{ flex: 1, fontWeight: mine ? 800 : 600, color: mine ? T.gold : T.cream }}>{r.entry.name}</span>
                <span style={{ width: 54, textAlign: 'right', color: T.muted, fontSize: 13 }}>{r.wins}-{Math.max(0, r.graded - r.wins)}</span>
                <span style={{ width: 54, textAlign: 'right', fontWeight: 900, color: T.gold, fontSize: 17 }}>{r.total}</span>
              </button>
              {isOpen && (
                <div style={{ padding: '4px 0 10px' }}>
                  <div className="flex gap-3 flex-wrap" style={{ fontSize: 12, color: T.muted, marginBottom: 6 }}>{P.ROUNDS.map(([k, n]) => <span key={k}>{n}: <b style={{ color: T.cream }}>{r.byRound[k]}</b></span>)}<span>Score-guess pts: <b style={{ color: T.cream }}>{r.combined}</b></span></div>
                  {!anyLocked && <div style={{ color: T.muted, fontSize: 12 }}>{r.entry.pickCount} game picks saved — revealed at the deadline.</div>}
                  {P.ROUNDS.map(([rk, rn]) => state.locked[rk] && P.gamesOf(games, rk).length > 0 && (
                    <div key={rk} style={{ marginBottom: 6 }}>
                      <div style={{ color: T.gold, fontSize: 12, fontWeight: 800 }}>{rn}</div>
                      {P.gamesOf(games, rk).map(g => {
                        const p = r.entry.picks[g.id]; const s = r.perGame[g.id];
                        const team = p ? (p.side === 'home' ? g.home : g.away) : null;
                        return <div key={g.id} className="flex items-center justify-between gap-2" style={{ fontSize: 12.5, padding: '2px 0' }}>
                          <span style={{ color: T.muted }}>{g.away} @ {g.home}</span>
                          {p ? <span style={{ textAlign: 'right' }}><b>{team} {P.fmtSpread(g, p.side)}</b> <span style={{ color: T.muted }}>· guess {p.a}–{p.h}</span>{s && s.done && <b style={{ color: s.win ? T.green : T.red }}> {s.win ? '✅' : '❌'} {s.total}</b>}</span> : <span style={{ color: T.muted }}>no pick</span>}
                        </div>;
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Panel>
      {state.config.payoutInfo && <Panel title="Payouts"><div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{state.config.payoutInfo}</div></Panel>}
    </div>
  );
}

function Games({ state, games }) {
  return (
    <div className="space-y-3">
      {P.ROUNDS.map(([r, n]) => {
        const gs = P.gamesOf(games, r); const dl = P.roundDeadline(state, games, r);
        return (
          <Panel key={r} title={n} sub={gs.length ? (state.locked[r] ? `Picks locked · first kickoff ${dl ? fmtWhen(dl) : ''}` : P.roundPhase(state, games, r) === 'waiting' ? `Lines lock & picks open ${fmtWhen(P.roundOpensAt(state, games, r))} · picks due ${dl ? fmtWhen(dl) : ''}` : `Lines are locked · picks due ${dl ? fmtWhen(dl) : ''}`) : 'Games show up here once ESPN posts them.'}>
            {gs.map(g => {
              const cv = P.coverOf(g);
              return (
                <div key={g.id} className="flex items-center justify-between gap-2 flex-wrap" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}`, fontSize: 14 }}>
                  <span className="flex items-center gap-2"><Logo abbr={g.away} size={22} /><b>{g.away}</b>{g.state !== 'pre' && <span>{g.awayScore}</span>}<span style={{ color: T.muted }}>@</span><Logo abbr={g.home} size={22} /><b>{g.home}</b>{g.state !== 'pre' && <span>{g.homeScore}</span>}</span>
                  <span style={{ fontSize: 12, color: T.muted, textAlign: 'right' }}>{g.spread == null ? 'line not posted' : `${g.home} ${P.fmtSpread(g, 'home')}${!g.lineLocked && !g.spreadManual && g.state === 'pre' ? ' (may move)' : ''}`}{cv && <b style={{ color: T.green }}> · {cv === 'push' ? 'push' : `${g[cv]} covered`}</b>}<br />{g.state === 'post' ? 'Final' : g.state === 'in' ? <span style={{ color: T.red, fontWeight: 800 }}>LIVE · Q{g.period} {g.clock}</span> : fmtWhen(g.kickoff)}</span>
                </div>
              );
            })}
          </Panel>
        );
      })}
    </div>
  );
}

function Rules({ state }) {
  const c = state.config; const Item = ({ h, children }) => <div style={{ marginBottom: 12 }}><div style={{ color: T.gold, fontWeight: 800 }}>{h}</div><div style={{ fontSize: 14, lineHeight: 1.5 }}>{children}</div></div>;
  return (
    <Panel title="Rules">
      <Item h="What you do">Every week of the playoffs, pick a winner for <b>every game against the spread</b> and guess that game’s <b>final score</b>. There are four rounds: Wild Card, Divisional, Conference Championships and the Super Bowl.</Item>
      <Item h="Against the spread">Each game has a point spread, like BUF −2.5 / NE +2.5. The favorite has to win by MORE than the spread to “cover”; the underdog covers by winning outright or losing by less than the spread. Pick whichever team you think covers. If a game lands exactly on the spread (a push), everyone who picked that game gets the win points.</Item>
      <Item h="Scoring">Correct pick against the spread: <b>{c.pointsPerWin} points</b>. Final-score guess: up to <b>{c.maxCombined} points</b> for how close your <i>combined</i> score (your team A guess + team B guess) is to the real combined score — you lose one point for every point you’re off, down to zero. Points are awarded when the game is final.</Item>
      <Item h="When picks open & are due">Picks for each round open <b>Wednesday at 9 AM ET</b>, when the lines lock. From the end of one round’s last game until then, the site will ask you to check back Wednesday at 9 AM. The Super Bowl works the same way — its picks open the Wednesday before Super Bowl Sunday. Picks are then due <b>before the first game of that round kicks off</b>; change them as often as you like until then. Nobody’s picks are visible until that deadline passes.</Item>
      <Item h="The lines">Lines come from ESPN. They lock at <b>Wednesday 9 AM ET</b> and never change after that, so everyone picks against the same number. The commissioner can correct a line if needed.</Item>
      <Item h="Tiebreaker">Tied after the Super Bowl? The closest combined-score guess in the Super Bowl wins, then total score-guess points.</Item>
      <Item h="Entry & payouts">Entry fee: <b>{P.money(c.entryFee)}</b>. {c.payoutInfo ? <span style={{ whiteSpace: 'pre-wrap' }}>{c.payoutInfo}</span> : 'Payout details will be posted by the commissioner.'}</Item>
    </Panel>
  );
}

function Admin({ state, games, admin, busy }) {
  const c = state.config; const [fee, setFee] = useState(String(c.entryFee)); const [ppw, setPpw] = useState(String(c.pointsPerWin)); const [mc, setMc] = useState(String(c.maxCombined));
  const [payInfo, setPayInfo] = useState(c.payInfo || ''); const [payoutInfo, setPayoutInfo] = useState(c.payoutInfo || '');
  const [op, setOp] = useState(() => Object.fromEntries(P.ROUNDS.map(([r]) => [r, c.opens?.[r] ? toLocalInput(c.opens[r]) : ''])));
  const [dl, setDl] = useState(() => Object.fromEntries(P.ROUNDS.map(([r]) => [r, c.deadlines?.[r] ? toLocalInput(c.deadlines[r]) : ''])));
  const [entries, setEntries] = useState(null); const [newName, setNewName] = useState(''); const [backups, setBackups] = useState(null); const [spreads, setSpreads] = useState({});
  const loadEntries = async () => { const r = await admin('adminEntries'); if (r) setEntries(r.entries); };
  useEffect(() => { loadEntries(); }, [state.entries.length]); // eslint-disable-line
  return (
    <div className="space-y-3">
      <Panel title="Games & lines" sub="ESPN fills in games and lines by itself. Use this only to set or fix a line. Lines are the HOME team’s number: −3.5 means the home team is favored by 3.5. A line you set by hand is never overwritten." right={<Btn small kind="ghost" disabled={busy} onClick={() => admin('adminSync', {}, 'Synced with ESPN.')}>🔄 Sync now</Btn>}>
        {!games.length && <div style={{ color: T.muted, fontSize: 13 }}>No playoff games posted yet. Press “Sync now” after ESPN lists them.</div>}
        {games.map(g => (
          <div key={g.id} className="flex items-center gap-2 flex-wrap" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}`, fontSize: 13 }}>
            <span style={{ flex: 1, minWidth: 150 }}>{P.ROUND_NAME[g.round]} · <b>{g.away} @ {g.home}</b> <span style={{ color: T.muted }}>{g.spread == null ? 'no line' : `${g.home} ${P.fmtSpread(g, 'home')}${g.spreadManual ? ' (by you)' : ''}`}</span></span>
            <input value={spreads[g.id] ?? ''} onChange={e => setSpreads(s => ({ ...s, [g.id]: e.target.value }))} placeholder={`${g.home} line`} inputMode="decimal" style={{ ...inputStyle, width: 90 }} />
            <Btn small disabled={busy || (spreads[g.id] ?? '') === ''} onClick={async () => { await admin('adminSetSpread', { gameId: g.id, spread: spreads[g.id] }, 'Line set.'); setSpreads(s => ({ ...s, [g.id]: '' })); }}>Set</Btn>
            {g.spreadManual && <Btn small kind="ghost" disabled={busy} onClick={() => admin('adminSetSpread', { gameId: g.id, spread: null }, 'Back to ESPN’s line.')}>Use ESPN</Btn>}
          </div>
        ))}
      </Panel>
      <Panel title="When picks open (lines lock)" sub="Left blank, each round opens on the Wednesday at 9 AM ET before its first kickoff. Set a time only to change that.">
        {P.ROUNDS.map(([r, n]) => (
          <div key={r} className="flex items-center gap-2 flex-wrap" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}` }}>
            <span style={{ width: 170, fontSize: 13 }}>{n} <span style={{ color: T.muted }}>{P.roundOpensAt(state, games, r) ? `opens ${fmtWhen(P.roundOpensAt(state, games, r))}` : 'no games yet'}</span></span>
            <input type="datetime-local" value={op[r]} onChange={e => setOp(d => ({ ...d, [r]: e.target.value }))} style={{ ...inputStyle, width: 210 }} />
          </div>
        ))}
        <div className="mt-2"><Btn small disabled={busy} onClick={() => admin('adminConfig', { patch: { opens: Object.fromEntries(P.ROUNDS.map(([r]) => [r, op[r] ? new Date(op[r]).toISOString() : ''])) } }, 'Opening times saved.')}>Save opening times</Btn></div>
      </Panel>
      <Panel title="Round deadlines" sub="Left blank, each round locks at its first kickoff (from ESPN). Set a time only to override that.">
        {P.ROUNDS.map(([r, n]) => (
          <div key={r} className="flex items-center gap-2 flex-wrap" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}` }}>
            <span style={{ width: 170, fontSize: 13 }}>{n} <span style={{ color: T.muted }}>{state.locked[r] ? '🔒 locked' : P.roundDeadline(state, games, r) ? `due ${fmtWhen(P.roundDeadline(state, games, r))}` : 'no games yet'}</span></span>
            <input type="datetime-local" value={dl[r]} onChange={e => setDl(d => ({ ...d, [r]: e.target.value }))} style={{ ...inputStyle, width: 210 }} />
            <Btn small kind="ghost" disabled={busy} onClick={() => admin('adminLockRound', { round: r, on: !c.lockedNow?.[r] }, c.lockedNow?.[r] ? 'Unlocked.' : 'Round locked now.')}>{c.lockedNow?.[r] ? '🔓 Unlock' : '🔒 Lock now'}</Btn>
          </div>
        ))}
        <div className="mt-2"><Btn small disabled={busy} onClick={() => admin('adminConfig', { patch: { deadlines: Object.fromEntries(P.ROUNDS.map(([r]) => [r, dl[r] ? new Date(dl[r]).toISOString() : ''])) } }, 'Deadlines saved.')}>Save deadlines</Btn></div>
      </Panel>
      <Panel title="Settings">
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <label style={{ fontSize: 12, color: T.muted }}>Entry fee ($)<input value={fee} onChange={e => setFee(e.target.value)} inputMode="numeric" style={inputStyle} /></label>
          <label style={{ fontSize: 12, color: T.muted }}>Points per correct pick<input value={ppw} onChange={e => setPpw(e.target.value)} inputMode="numeric" style={inputStyle} /></label>
          <label style={{ fontSize: 12, color: T.muted }}>Max points for score guess<input value={mc} onChange={e => setMc(e.target.value)} inputMode="numeric" style={inputStyle} /></label>
        </div>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>How to pay (shown to people who haven’t paid)<input value={payInfo} onChange={e => setPayInfo(e.target.value)} style={inputStyle} /></label>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>Payout structure (shown on Standings and Rules)<textarea value={payoutInfo} onChange={e => setPayoutInfo(e.target.value)} rows={3} style={inputStyle} /></label>
        <div className="flex gap-2 mt-3 flex-wrap">
          <Btn disabled={busy} onClick={() => admin('adminConfig', { patch: { entryFee: fee, pointsPerWin: ppw, maxCombined: mc, payInfo, payoutInfo } }, 'Settings saved.')}>Save settings</Btn>
          <Btn kind="ghost" disabled={busy} onClick={() => admin('adminConfig', { patch: { joinOpen: c.joinOpen === false } }, c.joinOpen === false ? 'Sign-ups open.' : 'Sign-ups closed.')}>{c.joinOpen === false ? 'Open sign-ups' : 'Close sign-ups'}</Btn>
        </div>
      </Panel>
      <Panel title="Entries" sub={`${state.entries.length} entries · ${state.entries.filter(e => e.paid).length} paid`}>
        {(entries || []).map(e => (
          <div key={e.id} className="flex items-center justify-between gap-2 flex-wrap" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}`, fontSize: 13 }}>
            <span><b>{e.name}</b> <span style={{ color: T.muted }}>{e.email} · {e.pickCount} picks</span></span>
            <span className="flex gap-1">
              <Btn small kind={e.paid ? 'green' : 'ghost'} disabled={busy} onClick={() => admin('adminSetPaid', { entryId: e.id, paid: !e.paid })}>{e.paid ? 'Paid ✓' : 'Mark paid'}</Btn>
              <Btn small kind="ghost" disabled={busy} onClick={() => confirm(`Reset ${e.name}'s PIN? They'll choose a new one at next login.`) && admin('adminResetPin', { entryId: e.id }, 'PIN reset.')}>Reset PIN</Btn>
              <Btn small kind="red" disabled={busy} onClick={() => confirm(`Remove ${e.name}? This deletes their entry and picks.`) && admin('adminRemoveEntry', { entryId: e.id }, 'Removed.')}>Remove</Btn>
            </span>
          </div>
        ))}
        <div className="flex gap-2 mt-2"><input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Add someone by full name (they choose a PIN at login)" style={inputStyle} /><Btn disabled={busy || !newName.trim()} onClick={async () => { await admin('adminAddEntry', { name: newName }, 'Added.'); setNewName(''); }}>Add</Btn></div>
      </Panel>
      <Panel title="Backups" sub="Every change takes a snapshot. Restoring brings the whole pool back to that moment.">
        <Btn small kind="ghost" disabled={busy} onClick={async () => { const r = await admin('adminListBackups'); if (r) setBackups(r.backups); }}>Show backups</Btn>
        {(backups || []).slice(0, 15).map(b => <div key={b.i} className="flex items-center justify-between" style={{ padding: '4px 0', fontSize: 12, borderTop: `1px solid ${T.line}` }}><span>{fmtWhen(new Date(b.at).toISOString())} · {b.action} · {b.entries} entries</span><Btn small kind="ghost" disabled={busy} onClick={() => confirm('Restore the pool to this moment?') && admin('adminRestoreBackup', { i: b.i }, 'Restored.')}>Restore</Btn></div>)}
      </Panel>
    </div>
  );
}
