import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import * as P from '../lib/powerCore';
import { useAdminMode } from '../lib/admin';
import Bodybuilder from './PowerArt';

// Power Rankings — NFL playoffs pool at /#/power-rankings. Rank the 14 playoff teams 14 (strongest) to 1 (weakest); a team's points x the round multiplier
// are earned every time it wins. Picks lock when the first playoff game starts. Hidden from the landing page until the admin presses "Show on main page".
const T = { bg: '#0D1117', panel: '#151B26', panel2: '#1C2535', line: '#2A3650', gold: '#F2B93B', cream: '#F4F1E8', muted: '#93A0B8', green: '#3FCB7E', red: '#E5484D', blue: '#5AA2FF' };
const inputStyle = { background: '#0A0E14', border: `1px solid ${T.line}`, color: T.cream, borderRadius: 8, padding: '8px 10px', fontSize: 14, width: '100%' };
const FONT = "'Bungee', 'Lilita One', Impact, Haettenschweiler, sans-serif";

async function api(body) {
  const res = await fetch('/api/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let json = {}; try { json = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok || json.ok === false) throw new Error(json.error || `Something went wrong (${res.status}).`);
  return json;
}
function usePower() {
  const [data, setData] = useState(null); const [error, setError] = useState(null); const rev = useRef(null);
  const load = useCallback(async () => {
    try { const r = await fetch('/api/power'); if (!r.ok) throw new Error(`Could not load the pool (${r.status}).`); const j = await r.json(); rev.current = j.rev; setData(j); setError(null); }
    catch (e) { setError(String(e.message || e)); }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(async () => { try { if (document.hidden) return; const r = await fetch('/api/power?rev=1'); if (!r.ok) return; const j = await r.json(); if (j.rev !== rev.current) load(); } catch (e) { /* next tick */ } }, 30000);
    return () => clearInterval(t);
  }, [load]);
  return { data, error, reload: load };
}
function useIdentity() {
  const K = 'power27-id';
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

const TABS = [['standings', '🏆 Standings'], ['picks', '📝 My Picks'], ['games', '🏈 Games'], ['rules', '📖 Rules']];

export default function PowerRankings() {
  const { data, error, reload } = usePower();
  const [tab, setTab] = useState('standings');
  const [me, setMe] = useIdentity();
  const [toast, setToast] = useState(null); const [busy, setBusy] = useState(false);
  const { isAdmin, adminHash, prompt: adminPrompt, setPrompt: setAdminPrompt, openPrompt, submitPrompt, exitAdmin } = useAdminMode();
  useEffect(() => { const old = document.title; document.title = 'Power Rankings · NFL Playoffs · Grade A Beef Pools'; return () => { document.title = old; }; }, []);
  const flash = useCallback((msg, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 4500); }, []);
  const run = useCallback(async (body, okMsg) => {
    setBusy(true);
    try { const r = await api(body); await reload(); if (okMsg) flash(okMsg); return r; } catch (e) { flash(String(e.message || e), false); return null; } finally { setBusy(false); }
  }, [reload, flash]);
  const admin = useCallback((action, extra = {}, okMsg) => run({ action, adminHash, ...extra }, okMsg), [run, adminHash]);

  if (!data) return <Shell><div style={{ color: T.muted, padding: 20 }}>{error ? `Can't reach the pool right now. ${error}` : 'Loading…'}</div></Shell>;
  const { state, games } = data; const c = state.config;
  const locked = state.locked; const teams = P.teamsList(state);
  const entry = me ? state.entries.find(e => e.id === me.entryId) : null;
  const tabs = isAdmin ? [...TABS, ['admin', '🛠 Admin']] : TABS;
  const potBase = state.entries.length * c.entryFee;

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
        {[['Entry fee', P.money(c.entryFee)], ['Entries', String(state.entries.length)], [locked ? 'Picks' : 'Picks lock', locked ? 'LOCKED 🔒' : (c.lockAt ? fmtWhen(c.lockAt) : 'at 1st kickoff')]].map(([k, v]) => (
          <div key={k} style={{ background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: '10px 6px' }}>
            <div style={{ color: T.muted, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>{k}</div>
            <div style={{ color: T.gold, fontWeight: 800, fontSize: 16 }}>{v}</div>
          </div>
        ))}
      </div>
      <div className="flex gap-1 overflow-x-auto" style={{ borderBottom: `1px solid ${T.line}`, paddingBottom: 6, marginBottom: 12 }}>
        {tabs.map(([k, label]) => <button key={k} onClick={() => setTab(k)} style={{ whiteSpace: 'nowrap', padding: '8px 12px', borderRadius: 8, fontWeight: 800, fontSize: 13, background: tab === k ? T.gold : 'transparent', color: tab === k ? '#10141C' : T.cream, border: tab === k ? 'none' : `1px solid ${T.line}` }}>{label}</button>)}
      </div>

      <div className="space-y-3">
        {tab === 'standings' && <Standings state={state} games={games} me={me} potBase={potBase} />}
        {tab === 'picks' && (entry
          ? <MyPicks key={entry.id} state={state} entry={entry} me={me} teams={teams} locked={locked} run={run} onLogout={() => setMe(null)} />
          : <JoinBox state={state} setMe={setMe} reload={reload} flash={flash} busy={busy} setBusy={setBusy} />)}
        {tab === 'games' && <Games games={games} teams={teams} state={state} />}
        {tab === 'rules' && <Rules state={state} />}
        {tab === 'admin' && isAdmin && <Admin state={state} games={games} admin={admin} busy={busy} adminHash={adminHash} />}
      </div>
    </Shell>
  );
}

const fmtWhen = (iso) => { try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; } catch (e) { return iso; } };

function Shell({ children, right }) {
  return (
    <div style={{ background: T.bg, color: T.cream, minHeight: '100vh', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ position: 'relative', overflow: 'hidden', background: 'linear-gradient(180deg, #16223A 0%, #0D1117 100%)', borderBottom: `4px solid ${T.gold}` }}>
        <div style={{ position: 'absolute', inset: 0, opacity: 0.08, backgroundImage: 'repeating-linear-gradient(90deg, #fff 0 2px, transparent 2px 60px)' }} />
        <div className="max-w-3xl mx-auto px-4 py-6 flex items-center justify-between gap-3" style={{ position: 'relative' }}>
          <div style={{ minWidth: 0 }}>
            <a href="#/" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: T.cream, fontSize: 12.5, fontWeight: 800, textDecoration: 'none', background: 'rgba(0,0,0,.35)', border: `1px solid ${T.line}`, borderRadius: 8, padding: '5px 10px', marginBottom: 8 }}>← All Pools</a>
            <div style={{ color: T.muted, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>🏈 NFL Playoffs · 14 teams · rank them 14 → 1</div>
            <h1 style={{ fontFamily: FONT, fontSize: 'clamp(28px, 8vw, 50px)', letterSpacing: 1, color: T.gold, lineHeight: 1.05, textTransform: 'uppercase', marginTop: 4 }}>Power<br /><span style={{ color: T.cream }}>Rankings</span></h1>
            <div style={{ color: T.gold, marginTop: 8, fontSize: 13, fontWeight: 800 }}>🥩 A Grade A Beef Pools special · set it once, ride it all playoffs</div>
          </div>
          <div style={{ width: 'clamp(110px, 30vw, 190px)', flexShrink: 0 }}><Bodybuilder width="100%" /></div>
          <div style={{ position: 'absolute', top: 8, right: 12 }}>{right}</div>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 py-4" style={{ paddingBottom: 90 }}>{children}</div>
    </div>
  );
}

function JoinBox({ state, setMe, reload, flash, busy, setBusy }) {
  const [mode, setMode] = useState(state.locked || state.config.joinOpen === false ? 'login' : 'join');
  const [f, setF] = useState({ name: '', email: '', pin: '' });
  const canJoin = state.config.joinOpen !== false && !state.locked;
  const typed = f.name.trim().toLowerCase();
  const suggestions = typed ? state.entries.map(e => e.name).filter(n => n.toLowerCase().includes(typed) && n.toLowerCase() !== typed).slice(0, 6) : [];
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api({ action: mode === 'join' ? 'join' : 'login', name: f.name, email: f.email, pin: f.pin });
      setMe({ entryId: r.entryId, pin: f.pin, name: f.name.trim() }); await reload();
      flash(mode === 'join' ? 'You’re in! Now rank the teams. Remember your PIN.' : r.newPin ? 'PIN saved — remember it!' : 'Welcome back.');
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  return (
    <Panel title={canJoin ? 'Get in the pool' : 'Log in'} sub={canJoin ? `Entry fee ${P.money(state.config.entryFee)}. Pick a PIN (4–8 digits) to protect your picks.` : state.config.joinOpen === false && !state.locked ? 'Sign-ups aren’t open yet — check back soon!' : 'Entries are closed. Log in to see your picks.'}>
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

function MyPicks({ state, entry, me, teams, locked, run, onLogout }) {
  const [order, setOrder] = useState(null); const [tb, setTb] = useState(''); const [dirty, setDirty] = useState(false); const [loaded, setLoaded] = useState(false);
  const c = state.config; const mult = { ...P.DEFAULT_MULT, ...c.mult };
  const defaultOrder = useMemo(() => [...teams].sort((a, b) => a.seed - b.seed || a.conf.localeCompare(b.conf)).map(t => t.abbr), [teams]);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await api({ action: 'myPicks', entryId: me.entryId, pin: me.pin });
        if (!live) return;
        const mine = (r.ranking || []).filter(a => teams.some(t => t.abbr === a));
        setOrder(mine.length === teams.length && teams.length ? mine : defaultOrder); setTb(r.tiebreaker == null ? '' : String(r.tiebreaker)); setLoaded(true);
      } catch (e) { if (live) { setOrder(defaultOrder); setLoaded(true); } }
    })();
    return () => { live = false; };
  }, [entry.id, teams.length]); // eslint-disable-line
  if (!teams.length) return <Panel title="My picks"><div style={{ color: T.muted }}>The 14 playoff teams get loaded once the regular season ends (Sunday night, Jan 3). Your entry is saved — check back then to rank them.</div><div style={{ marginTop: 8 }}><button className="underline" style={{ color: T.muted, fontSize: 12 }} onClick={onLogout}>not you?</button></div></Panel>;
  if (!loaded || !order) return <Panel title="My picks"><div style={{ color: T.muted }}>Loading your picks…</div></Panel>;
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= order.length) return; const n = order.slice(); [n[i], n[j]] = [n[j], n[i]]; setOrder(n); setDirty(true); };
  const toTop = (i) => { const n = order.slice(); const [x] = n.splice(i, 1); n.unshift(x); setOrder(n); setDirty(true); };
  const tbOk = /^\d{1,3}$/.test(tb.trim());
  const save = async () => { const r = await run({ action: 'saveRanking', entryId: me.entryId, pin: me.pin, ranking: order, tiebreaker: Number(tb) }, 'Saved! Your power rankings are locked in until the first playoff game.'); if (r) setDirty(false); };
  const byAbbr = Object.fromEntries(teams.map(t => [t.abbr, t]));
  return (
    <div className="space-y-3">
      <Panel tone={T.gold}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div><b style={{ color: T.gold }}>{entry.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>· {entry.paid ? '✅ paid' : `⏳ not paid yet (${P.money(c.entryFee)})`}</span></div>
          <button className="underline" style={{ color: T.muted, fontSize: 12 }} onClick={onLogout}>not you?</button>
        </div>
        <div style={{ fontSize: 14, marginTop: 4 }}>{locked ? 'Picks are locked — the playoffs have started. Your rankings are final.' : entry.submitted && !dirty ? '✅ Your rankings are saved. You can change them any time until the first playoff game starts.' : 'Put the strongest team at #1 (14 points) and the weakest at #14 (1 point), then press Save. You can change them until the first playoff game starts.'}</div>
        {!entry.paid && !locked && c.payInfo && <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>{c.payInfo}</div>}
      </Panel>
      <Panel title="Your power rankings" sub="Use the arrows to move a team up or down. ⤒ sends it straight to #1.">
        <div className="space-y-1">
          {order.map((abbr, i) => {
            const t = byAbbr[abbr]; const pts = P.ptsForRank(i, order.length);
            return (
              <div key={abbr} style={{ display: 'flex', alignItems: 'center', gap: 8, background: T.panel2, border: `1px solid ${T.line}`, borderRadius: 10, padding: '6px 8px' }}>
                <div style={{ width: 26, textAlign: 'center', fontFamily: FONT, color: T.muted, fontSize: 13 }}>#{i + 1}</div>
                <Logo abbr={abbr} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{P.teamName(abbr)}</div>
                  <div style={{ color: T.muted, fontSize: 11 }}>{t?.conf} #{t?.seed}{t?.seed === 1 ? ' · first-round bye' : ''}</div>
                </div>
                <div style={{ background: T.gold, color: '#10141C', fontWeight: 900, borderRadius: 999, padding: '2px 9px', fontSize: 13, minWidth: 44, textAlign: 'center' }}>{pts} pts</div>
                {!locked && <div className="flex gap-1">
                  <button onClick={() => toTop(i)} disabled={i === 0} aria-label="to top" style={arrow(i === 0)}>⤒</button>
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="up" style={arrow(i === 0)}>▲</button>
                  <button onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label="down" style={arrow(i === order.length - 1)}>▼</button>
                </div>}
              </div>
            );
          })}
        </div>
      </Panel>
      <Panel title="Tiebreaker (required)" sub="Guess the TOTAL combined points scored by both teams in the Super Bowl. You must enter one to save. Closest guess breaks a tie." tone={tbOk ? undefined : T.gold}>
        <input value={tb} onChange={e => { setTb(e.target.value.replace(/\D/g, '').slice(0, 3)); setDirty(true); }} inputMode="numeric" placeholder="e.g. 45" disabled={locked} style={{ ...inputStyle, width: 120 }} />
        <div className="mt-3 flex items-center gap-3 flex-wrap">
          <Btn disabled={locked || !tbOk || !dirty} onClick={save}>{entry.submitted && !dirty ? 'Saved ✓' : 'Save my rankings'}</Btn>
          {!tbOk && !locked && <span style={{ color: T.muted, fontSize: 12 }}>Enter your tiebreaker guess to save.</span>}
          {dirty && tbOk && !locked && <span style={{ color: T.gold, fontSize: 12 }}>Not saved yet</span>}
        </div>
      </Panel>
      <div style={{ color: T.muted, fontSize: 12 }}>Multipliers: Wild Card ×{mult.wc} · Divisional ×{mult.div} · Conference Championships ×{mult.cc} · Super Bowl ×{mult.sb}</div>
    </div>
  );
}
const arrow = (off) => ({ width: 32, height: 32, borderRadius: 8, background: off ? 'transparent' : T.panel, border: `1px solid ${T.line}`, color: off ? T.line : T.cream, fontWeight: 900, fontSize: 13 });

const TH = { padding: '8px 8px', color: T.muted, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', fontWeight: 800, textAlign: 'center', borderBottom: `1px solid ${T.line}`, whiteSpace: 'nowrap' };
const TD = { color: T.cream, padding: '8px 8px', borderBottom: `1px solid ${T.line}`, textAlign: 'center', fontSize: 14 };
const splitName = (abbr) => { const n = P.teamName(abbr).split(' '); return [n.slice(0, -1).join(' '), n[n.length - 1]]; };

function Standings({ state, games, me, potBase }) {
  const S = useMemo(() => P.standings(state, games), [state, games]);
  const { rows, wins, actual } = S;
  const locked = state.locked; const mult = { ...P.DEFAULT_MULT, ...state.config.mult };
  const out = P.eliminated(games); const champ = wins.sb;
  const [view, setView] = useState('board'); const [sel, setSel] = useState(null);
  const anyDone = (games || []).some(g => g.state === 'post');
  if (!state.entries.length) return <Panel title="Standings"><div style={{ color: T.muted }}>No entries yet — be the first! Tap “My Picks”.</div></Panel>;
  if (!locked) return (
    <div className="space-y-3">
      <Panel title="Standings" sub="Rankings stay secret until the first playoff game starts. Here’s who’s in so far." right={<span style={{ color: T.muted, fontSize: 12 }}>{state.entries.length} in · pot {P.money(potBase)}</span>}>
        <div className="space-y-1">{state.entries.map(e => <div key={e.id} className="flex items-center justify-between" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}` }}><span style={{ fontWeight: me?.entryId === e.id ? 800 : 500, color: me?.entryId === e.id ? T.gold : T.cream }}>{e.name}</span><span style={{ fontSize: 12, color: e.submitted ? T.green : T.muted }}>{e.submitted ? '✅ picks in' : 'no picks yet'}</span></div>)}</div>
      </Panel>
      {state.config.payoutInfo && <Panel title="Payouts"><div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{state.config.payoutInfo}</div></Panel>}
    </div>
  );

  const selRow = rows.find(r => r.entry.id === sel) || rows.find(r => r.entry.id === me?.entryId) || rows[0];
  const goDetail = (id) => { setSel(id); setView('detail'); window.scrollTo?.({ top: 0, behavior: 'smooth' }); };
  const SUB = [['board', 'Leaderboard'], ['all', 'All Members’ Picks'], ['detail', 'Individual Member Detail'], ['summary', 'Pool Pick Summary']];
  const tableWrap = { overflowX: 'auto', border: `1px solid ${T.line}`, borderRadius: 10, background: T.panel };
  const teamCell = (abbr) => champ.has(abbr) ? 'rgba(242,185,59,.25)' : out.has(abbr) ? 'rgba(229,72,77,.3)' : 'transparent';
  const roundPts = (ranking, abbr, i) => { const rp = P.ptsForRank(i, ranking.length || 14); const o = {}; let t = 0; for (const [k] of P.ROUNDS) { o[k] = wins[k]?.has(abbr) ? rp * (mult[k] || 0) : 0; t += o[k]; } return { rp, o, t }; };

  return (
    <div className="space-y-3">
      <div className="flex gap-1 flex-wrap">
        {SUB.map(([k, label]) => <button key={k} onClick={() => setView(k)} style={{ padding: '7px 12px', borderRadius: 8, fontWeight: 800, fontSize: 13, background: view === k ? T.cream : 'transparent', color: view === k ? '#10141C' : T.blue, border: view === k ? 'none' : `1px solid ${T.line}` }}>{label}</button>)}
      </div>

      {view === 'board' && (
        <Panel title="Leaderboard" sub="Tap a name to see all of their picks and the points they earned." right={<span style={{ color: T.muted, fontSize: 12 }}>{state.entries.length} in · pot {P.money(potBase)}</span>}>
          <div style={tableWrap}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
              <thead>
                <tr><th style={TH} rowSpan={2}>Place</th><th style={{ ...TH, textAlign: 'left' }} rowSpan={2}>Entry</th><th style={TH} rowSpan={2}>Current<br />Points</th><th style={{ ...TH, borderBottom: 'none' }} colSpan={4}>Points by Playoff Round</th><th style={TH} rowSpan={2}>Tiebreaker:<br />SB Combined<br />Score</th></tr>
                <tr>{[['wc', 'Wild Card'], ['div', 'Divisional'], ['cc', 'Conference'], ['sb', 'Super Bowl']].map(([k, n]) => <th key={k} style={{ ...TH, fontSize: 10 }}>{n}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map(r => { const mine = me?.entryId === r.entry.id; return (
                  <tr key={r.entry.id} style={{ background: mine ? 'rgba(242,185,59,.08)' : 'transparent' }}>
                    <td style={{ ...TD, fontFamily: FONT, color: r.rank === 1 ? T.gold : T.muted }}>{r.rank}</td>
                    <td style={{ ...TD, textAlign: 'left' }}><button onClick={() => goDetail(r.entry.id)} style={{ color: mine ? T.gold : T.blue, fontWeight: 700, textAlign: 'left' }}>{r.entry.name}</button></td>
                    <td style={{ ...TD, fontWeight: 900, color: T.gold, fontSize: 16 }}>{r.total}</td>
                    {['wc', 'div', 'cc', 'sb'].map(k => <td key={k} style={TD}>{r.byRound[k]}</td>)}
                    <td style={TD}>{r.tiebreaker ?? '—'}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
          {!anyDone && <div style={{ color: T.muted, fontSize: 12, marginTop: 8 }}>No playoff games are final yet — everyone’s at 0.</div>}
          {actual != null && <div style={{ color: T.muted, fontSize: 12, marginTop: 8 }}>Super Bowl combined score: <b style={{ color: T.cream }}>{actual}</b> — the closest tiebreaker guess wins a tie.</div>}
        </Panel>
      )}

      {view === 'all' && (
        <Panel title="Pool Members’ Picks" sub="Each member’s power ranking, 14 (strongest) to 1 (weakest). Red = team is out. Gold = Super Bowl winner. Swipe sideways to see all 14 spots.">
          <div style={tableWrap}>
            <table style={{ borderCollapse: 'collapse', minWidth: 14 * 46 + 140 }}>
              <thead>
                <tr><th style={{ ...TH, textAlign: 'left', position: 'sticky', left: 0, background: T.panel, zIndex: 2, minWidth: 130 }} rowSpan={2}>Team</th><th style={TH} colSpan={14}>Point Assignments</th></tr>
                <tr>{Array.from({ length: 14 }, (_, i) => 14 - i).map(n => <th key={n} style={{ ...TH, padding: '6px 2px', minWidth: 44 }}>{n}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map(r => { const rk = r.entry.ranking || []; return (
                  <tr key={r.entry.id}>
                    <td style={{ ...TD, textAlign: 'left', position: 'sticky', left: 0, background: T.panel, zIndex: 1 }}><button onClick={() => goDetail(r.entry.id)} style={{ textAlign: 'left', color: T.cream, fontWeight: 700, fontSize: 13 }}>{r.entry.name}</button><div style={{ color: T.muted, fontSize: 11 }}>{r.total} points</div></td>
                    {Array.from({ length: 14 }, (_, i) => { const abbr = rk[i]; return (
                      <td key={i} style={{ ...TD, padding: '6px 2px', background: abbr ? teamCell(abbr) : 'transparent' }}>{abbr ? <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}><Logo abbr={abbr} size={26} /><span style={{ fontSize: 10, fontWeight: 800, color: T.cream }}>{abbr}</span></div> : <span style={{ color: T.muted }}>—</span>}</td>
                    ); })}
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {view === 'detail' && selRow && (() => {
        const rk = selRow.entry.ranking || []; const lines = rk.map((abbr, i) => ({ abbr, i, ...roundPts(rk, abbr, i) }));
        const tot = { wc: 0, div: 0, cc: 0, sb: 0, all: 0 }; lines.forEach(l => { for (const k of ['wc', 'div', 'cc', 'sb']) tot[k] += l.o[k]; tot.all += l.t; });
        return (
          <Panel title="Individual Member Detail">
            <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: 10 }}>
              <b style={{ fontSize: 14 }}>Select Entry Name:</b>
              <select value={selRow.entry.id} onChange={e => setSel(e.target.value)} style={{ ...inputStyle, width: 'auto', minWidth: 200, background: '#FFF9A8', color: '#10141C', fontWeight: 700 }}>
                {rows.map(r => <option key={r.entry.id} value={r.entry.id}>{r.entry.name}</option>)}
              </select>
              <span style={{ color: T.muted, fontSize: 12 }}>Place {selRow.rank} · Tiebreaker (SB total): <b style={{ color: T.cream }}>{selRow.tiebreaker ?? '—'}</b></span>
            </div>
            <div style={tableWrap}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
                <thead><tr><th style={TH}>Points<br />Assigned</th><th style={{ ...TH, textAlign: 'left' }}>Team Selected</th><th style={TH}>Wild Card<br />×{mult.wc}</th><th style={TH}>Divisional<br />×{mult.div}</th><th style={TH}>Conf. Champ.<br />×{mult.cc}</th><th style={TH}>Super Bowl<br />×{mult.sb}</th><th style={TH}>Points<br />by Team</th></tr></thead>
                <tbody>
                  {lines.map(l => { const [city, nick] = splitName(l.abbr); return (
                    <tr key={l.abbr} style={{ background: out.has(l.abbr) && !champ.has(l.abbr) ? 'rgba(229,72,77,.12)' : 'transparent' }}>
                      <td style={{ ...TD, fontWeight: 900 }}>{l.rp}</td>
                      <td style={{ ...TD, textAlign: 'left' }}><div className="flex items-center gap-2"><Logo abbr={l.abbr} size={30} /><div><div style={{ fontSize: 11, color: T.muted, lineHeight: 1.1 }}>{city}</div><div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.1 }}>{nick}</div></div></div></td>
                      {['wc', 'div', 'cc', 'sb'].map(k => <td key={k} style={{ ...TD, color: l.o[k] ? T.green : T.muted, fontWeight: l.o[k] ? 800 : 400 }}>{l.o[k]}</td>)}
                      <td style={{ ...TD, fontWeight: 900 }}>{l.t}</td>
                    </tr>
                  ); })}
                  <tr><td style={{ ...TD, borderBottom: 'none' }} /><td style={{ ...TD, textAlign: 'right', fontWeight: 900, color: T.gold, borderBottom: 'none' }}>TOTAL</td>{['wc', 'div', 'cc', 'sb'].map(k => <td key={k} style={{ ...TD, fontWeight: 900, borderBottom: 'none' }}>{tot[k]}</td>)}<td style={{ ...TD, fontWeight: 900, color: T.gold, fontSize: 17, borderBottom: 'none' }}>{tot.all}</td></tr>
                </tbody>
              </table>
            </div>
          </Panel>
        );
      })()}

      {view === 'summary' && (() => {
        const teamsIn = P.teamsList(state); const n = rows.length || 1;
        const stat = teamsIn.map(t => { let sum = 0, cnt = 0, ones = 0, top3 = 0, last = 0; rows.forEach(r => { const rk = r.entry.ranking || []; const i = rk.indexOf(t.abbr); if (i < 0) return; const p = P.ptsForRank(i, rk.length || 14); sum += p; cnt++; if (p === 14) ones++; if (p >= 12) top3++; if (p === 1) last++; }); return { ...t, avg: cnt ? sum / cnt : 0, ones, top3, last, status: champ.has(t.abbr) ? 'Champion' : out.has(t.abbr) ? 'Out' : 'Alive' }; }).sort((a, b) => b.avg - a.avg);
        return (
          <Panel title="Pool Pick Summary" sub="How the whole pool ranked each team.">
            <div style={tableWrap}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
                <thead><tr><th style={{ ...TH, textAlign: 'left' }}>Team</th><th style={TH}>Avg<br />Points</th><th style={TH}>Picked<br />#1 (14)</th><th style={TH}>In Top 3<br />(12–14)</th><th style={TH}>Picked<br />Last (1)</th><th style={TH}>Status</th></tr></thead>
                <tbody>
                  {stat.map(t => { const [city, nick] = splitName(t.abbr); return (
                    <tr key={t.abbr} style={{ background: t.status === 'Out' ? 'rgba(229,72,77,.12)' : t.status === 'Champion' ? 'rgba(242,185,59,.15)' : 'transparent' }}>
                      <td style={{ ...TD, textAlign: 'left' }}><div className="flex items-center gap-2"><Logo abbr={t.abbr} size={28} /><div><div style={{ fontSize: 11, color: T.muted, lineHeight: 1.1 }}>{city}</div><div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.1 }}>{nick}</div></div></div></td>
                      <td style={{ ...TD, fontWeight: 900 }}>{t.avg.toFixed(1)}</td><td style={TD}>{t.ones}</td><td style={TD}>{t.top3}</td><td style={TD}>{t.last}</td>
                      <td style={{ ...TD, fontWeight: 800, color: t.status === 'Out' ? T.red : t.status === 'Champion' ? T.gold : T.green }}>{t.status}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
          </Panel>
        );
      })()}

      {state.config.payoutInfo && <Panel title="Payouts"><div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{state.config.payoutInfo}</div></Panel>}
    </div>
  );
}

function Games({ games, teams, state }) {
  const [wins] = [P.winsByRound(state, games)];
  const byRound = P.ROUNDS.map(([k, n]) => [k, n, (games || []).filter(g => g.round === k)]);
  return (
    <div className="space-y-3">
      {byRound.map(([k, n, gs]) => (
        <Panel key={k} title={`${n} · ×${({ ...P.DEFAULT_MULT, ...state.config.mult })[k]}`} sub={gs.length ? undefined : 'Games show up here once ESPN posts them.'}>
          {gs.map(g => (
            <div key={g.id} className="flex items-center justify-between gap-2" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}`, fontSize: 14 }}>
              <span className="flex items-center gap-2"><Logo abbr={g.away} size={22} /><b style={{ color: g.winner === g.away ? T.green : T.cream }}>{g.away}</b> {g.state !== 'pre' && <span>{g.awayScore}</span>} <span style={{ color: T.muted }}>@</span> <Logo abbr={g.home} size={22} /><b style={{ color: g.winner === g.home ? T.green : T.cream }}>{g.home}</b> {g.state !== 'pre' && <span>{g.homeScore}</span>}</span>
              <span style={{ color: g.state === 'in' ? T.red : T.muted, fontSize: 12, fontWeight: 700 }}>{g.state === 'post' ? 'Final' : g.state === 'in' ? `LIVE · Q${g.period} ${g.clock}` : fmtWhen(g.kickoff)}</span>
            </div>
          ))}
        </Panel>
      ))}
      {teams.length > 0 && <Panel title="The field" sub="Seed 1 in each conference has a first-round bye (no Wild Card game).">
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          {['AFC', 'NFC'].map(conf => <div key={conf}><div style={{ color: T.gold, fontWeight: 800, marginBottom: 4 }}>{conf}</div>{teams.filter(t => t.conf === conf).map(t => <div key={t.abbr} className="flex items-center gap-2" style={{ padding: '3px 0', fontSize: 14 }}><span style={{ color: T.muted, width: 16 }}>{t.seed}</span><Logo abbr={t.abbr} size={22} />{t.name}{wins.wc.has(t.abbr) || wins.div.has(t.abbr) ? ' ✅' : ''}</div>)}</div>)}
        </div>
      </Panel>}
    </div>
  );
}

function Rules({ state }) {
  const c = state.config; const m = { ...P.DEFAULT_MULT, ...c.mult };
  const Item = ({ h, children }) => <div style={{ marginBottom: 12 }}><div style={{ color: T.gold, fontWeight: 800 }}>{h}</div><div style={{ fontSize: 14, lineHeight: 1.5 }}>{children}</div></div>;
  return (
    <Panel title="Rules">
      <Item h="The goal">Rank all 14 NFL teams in the playoffs from strongest to weakest. Your strongest team gets <b>14 points</b>, your next-strongest 13, and so on down to <b>1 point</b> for the team you think is weakest.</Item>
      <Item h="How you score">Every time one of your teams <b>wins</b> a playoff game you earn that team’s points times the round’s multiplier: Wild Card ×{m.wc}, Divisional ×{m.div}, Conference Championships ×{m.cc}, Super Bowl ×{m.sb}. (Example: a team you ranked 13 wins a Wild Card game = 13 × {m.wc} = {13 * m.wc} points; win the Divisional round too and add 13 × {m.div} = {13 * m.div} more.) A team keeps earning as long as it keeps winning. Losing earns nothing.</Item>
      <Item h="First-round byes">The #1 seed in each conference gets a bye, so it can’t earn Wild Card points — but it can win in every round after that.</Item>
      <Item h="Locking">You set your rankings once. You can change them as much as you like until the <b>first playoff game kicks off</b>; after that they’re locked for everyone. Everyone’s rankings become visible at that moment.</Item>
      <Item h="Tiebreaker">Everyone guesses the total combined points in the Super Bowl. If players are tied on points after the Super Bowl, the closest guess wins.</Item>
      <Item h="Entry & payouts">Entry fee: <b>{P.money(c.entryFee)}</b>. {c.payoutInfo ? <span style={{ whiteSpace: 'pre-wrap' }}>{c.payoutInfo}</span> : 'Payout details will be posted by the commissioner.'}</Item>
      <Item h="Results">Scores and winners update automatically from ESPN. If something is ever wrong, the commissioner can correct it.</Item>
    </Panel>
  );
}

function Admin({ state, games, admin, busy }) {
  const c = state.config; const [fee, setFee] = useState(String(c.entryFee)); const [lockAt, setLockAt] = useState(c.lockAt ? toLocalInput(c.lockAt) : '');
  const [mult, setMult] = useState({ ...P.DEFAULT_MULT, ...c.mult }); const [payInfo, setPayInfo] = useState(c.payInfo || ''); const [payoutInfo, setPayoutInfo] = useState(c.payoutInfo || '');
  const [entries, setEntries] = useState(null); const [newName, setNewName] = useState('');
  const [backups, setBackups] = useState(null);
  const loadEntries = async () => { const r = await admin('adminEntries'); if (r) setEntries(r.entries); };
  useEffect(() => { loadEntries(); }, [state.entries.length]); // eslint-disable-line
  return (
    <div className="space-y-3">
      <TeamsAdmin state={state} admin={admin} busy={busy} />
      <Panel title="Settings">
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <label style={{ fontSize: 12, color: T.muted }}>Entry fee ($)<input value={fee} onChange={e => setFee(e.target.value)} inputMode="numeric" style={inputStyle} /></label>
          {P.ROUNDS.map(([k, n]) => <label key={k} style={{ fontSize: 12, color: T.muted }}>{n} ×<input value={mult[k]} onChange={e => setMult(m => ({ ...m, [k]: e.target.value }))} inputMode="numeric" style={inputStyle} /></label>)}
        </div>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>Picks lock at (your local time; left alone it auto-sets to the first playoff kickoff from ESPN)<input type="datetime-local" value={lockAt} onChange={e => setLockAt(e.target.value)} style={inputStyle} /></label>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>How to pay (shown to people who haven’t paid)<input value={payInfo} onChange={e => setPayInfo(e.target.value)} style={inputStyle} /></label>
        <label style={{ fontSize: 12, color: T.muted, display: 'block', marginTop: 8 }}>Payout structure (shown on Standings and Rules)<textarea value={payoutInfo} onChange={e => setPayoutInfo(e.target.value)} rows={3} style={inputStyle} /></label>
        <div className="flex gap-2 mt-3 flex-wrap">
          <Btn disabled={busy} onClick={() => admin('adminConfig', { patch: { entryFee: fee, mult, payInfo, payoutInfo, lockAt: lockAt ? new Date(lockAt).toISOString() : '' } }, 'Settings saved.')}>Save settings</Btn>
          <Btn kind="ghost" disabled={busy} onClick={() => admin('adminConfig', { patch: { lockedNow: !c.lockedNow } }, c.lockedNow ? 'Unlocked.' : 'Picks locked now.')}>{c.lockedNow ? '🔓 Unlock picks' : '🔒 Lock picks now'}</Btn>
          <Btn kind="ghost" disabled={busy} onClick={() => admin('adminConfig', { patch: { joinOpen: c.joinOpen === false } }, c.joinOpen === false ? 'Sign-ups open.' : 'Sign-ups closed.')}>{c.joinOpen === false ? 'Open sign-ups' : 'Close sign-ups'}</Btn>
        </div>
        <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>Lock: {c.lockedNow ? 'locked by you' : c.lockAt ? `${fmtWhen(c.lockAt)}${c.lockAtManual ? ' (set by you)' : ' (from ESPN)'}` : 'not set yet'}.</div>
      </Panel>
      <Panel title="Results" sub="ESPN fills these in on its own. Use this only to fix a win ESPN missed or got wrong." right={<Btn small kind="ghost" disabled={busy} onClick={() => admin('adminSync', {}, 'Synced with ESPN.')}>🔄 Sync now</Btn>}>
        <WinFix state={state} admin={admin} busy={busy} />
      </Panel>
      <Panel title="Entries" sub={`${state.entries.length} entries · ${state.entries.filter(e => e.paid).length} paid`}>
        {(entries || []).map(e => (
          <div key={e.id} className="flex items-center justify-between gap-2 flex-wrap" style={{ padding: '6px 0', borderTop: `1px solid ${T.line}`, fontSize: 13 }}>
            <span><b>{e.name}</b> <span style={{ color: T.muted }}>{e.email} · {e.ranking.length ? 'picks in' : 'no picks'}</span></span>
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
const toLocalInput = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

function TeamsAdmin({ state, admin, busy }) {
  const cur = state.config.teams || [];
  const init = (conf) => { const l = cur.filter(t => t.conf === conf).sort((a, b) => a.seed - b.seed).map(t => t.abbr); return [...l, ...Array(7 - l.length).fill('')].slice(0, 7); };
  const [afc, setAfc] = useState(() => init('AFC')); const [nfc, setNfc] = useState(() => init('NFC'));
  const opts = (conf) => Object.entries(P.TEAMS).filter(([, v]) => v[1] === conf).map(([a, v]) => [a, v[0]]);
  const col = (conf, list, set) => (
    <div><div style={{ color: T.gold, fontWeight: 800, marginBottom: 4 }}>{conf} — seed 1 to 7</div>
      {list.map((a, i) => <div key={i} className="flex items-center gap-2" style={{ marginBottom: 4 }}><span style={{ width: 16, color: T.muted }}>{i + 1}</span><select value={a} onChange={e => set(l => l.map((x, j) => (j === i ? e.target.value : x)))} style={inputStyle}><option value="">— pick team —</option>{opts(conf).map(([ab, nm]) => <option key={ab} value={ab}>{nm}</option>)}</select></div>)}
    </div>
  );
  const ready = afc.every(Boolean) && nfc.every(Boolean) && new Set([...afc, ...nfc]).size === 14;
  return (
    <Panel title="Playoff teams" sub={cur.length ? 'Loaded. Changing the field clears everyone’s rankings.' : 'Set these once the regular season ends (Jan 3): choose the 7 teams in each conference, in seed order. Seed 1 gets the bye. Sign-ups can open before this — people just can’t rank until it’s set.'}>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>{col('AFC', afc, setAfc)}{col('NFC', nfc, setNfc)}</div>
      <div className="mt-3"><Btn disabled={busy || !ready} onClick={() => (!cur.length || confirm('This replaces the current field and clears all rankings if the teams changed. Continue?')) && admin('adminSetTeams', { teams: [...afc.map((a, i) => ({ abbr: a, seed: i + 1 })), ...nfc.map((a, i) => ({ abbr: a, seed: i + 1 }))] }, 'Playoff teams saved.')}>Save the 14 teams</Btn></div>
    </Panel>
  );
}
function WinFix({ state, admin, busy }) {
  const [round, setRound] = useState('wc'); const [abbr, setAbbr] = useState('');
  const teams = P.teamsList(state); const mw = state.config.manualWins || {};
  const list = Object.entries(mw).flatMap(([r, m]) => [...(m.add || []).map(a => `${P.ROUND_NAME[r]}: +${a}`), ...(m.remove || []).map(a => `${P.ROUND_NAME[r]}: −${a}`)]);
  return (
    <div>
      <div className="flex gap-2 flex-wrap items-center">
        <select value={round} onChange={e => setRound(e.target.value)} style={{ ...inputStyle, width: 190 }}>{P.ROUNDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select value={abbr} onChange={e => setAbbr(e.target.value)} style={{ ...inputStyle, width: 190 }}><option value="">— team —</option>{teams.map(t => <option key={t.abbr} value={t.abbr}>{t.name}</option>)}</select>
        <Btn small disabled={busy || !abbr} onClick={() => admin('adminSetWin', { round, abbr, op: 'add' }, 'Win added.')}>Count as a win</Btn>
        <Btn small kind="red" disabled={busy || !abbr} onClick={() => admin('adminSetWin', { round, abbr, op: 'remove' }, 'Win removed.')}>Not a win</Btn>
        <Btn small kind="ghost" disabled={busy || !abbr} onClick={() => admin('adminSetWin', { round, abbr, op: 'clear' }, 'Back to ESPN’s result.')}>Back to ESPN</Btn>
      </div>
      {list.length > 0 && <div style={{ color: T.muted, fontSize: 12, marginTop: 6 }}>Your corrections: {list.join(' · ')}</div>}
    </div>
  );
}
