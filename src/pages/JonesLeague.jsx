import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import * as C from '../lib/jonesCore';
import { JONES_RULES } from '../lib/jonesRules';
import { useAdminMode } from '../lib/admin';
import { useLeague, usePlayerPool, jPost, fmtKick, fmtWhen, THEME as T } from '../lib/jonesClient';
import { Panel, Btn, inputStyle, PosTag, PlayerPicker, Sortable } from '../components/JonesBits';
import JonesAdmin from '../components/JonesAdmin';

// The Jones League — fantasy playoff league. Route /jones/league (real) and /jones/beta (test league).
const TABS = [['standings', '🏆 Standings'], ['live', '📺 Live'], ['team', '🏈 My Team'], ['waivers', '📝 Waivers'], ['trades', '🔁 Trades'], ['bait', '🪧 Trade Bait'], ['activity', '📣 Activity'], ['rules', '📖 Rules']];

function useIdentity(pool) {
  const key = `jones-id-${pool}`;
  const [id, setId] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) || null; } catch (e) { return null; } });
  const save = (v) => { setId(v); try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch (e) { /* private mode */ } };
  return [id, save];
}

export default function JonesLeague({ beta }) {
  const pool = beta ? 'beta' : 'live';
  const { data, error, reload, syncInfo } = useLeague(pool);
  const [tab, setTab] = useState('standings');
  const [tradePrefill, setTradePrefill] = useState(null); // set by "Make an offer" on the trade block
  const [identity, setIdentity] = useIdentity(pool);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const { isAdmin, adminHash, prompt: adminPrompt, setPrompt: setAdminPrompt, openPrompt, submitPrompt, exitAdmin } = useAdminMode();

  const state = data?.state;
  const games = data?.games || {};
  const standings = useMemo(() => (state ? C.computeStandings(state, games) : []), [state, games]);
  const order = useMemo(() => (state ? C.priorityOrder(state, standings, games) : []), [state, standings, games]);
  const me = state?.teams.find(t => t.id === identity?.teamId) || null;

  const flash = useCallback((msg, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 4500); }, []);
  // One place for every "do something" button: sends it, shows the result, reloads. Returns true on success.
  const run = useCallback(async (action, payload, okMsg, errMsg) => {
    if (!action) { if (errMsg) flash(errMsg, false); return false; }
    setBusy(true);
    try {
      const r = await jPost(pool, { action, ...payload });
      await reload();
      flash(r.ok === false ? r.error : (okMsg || 'Done.'), r.ok !== false);
      return r.ok !== false;
    } catch (e) { flash(String(e.message || e), false); return false; } finally { setBusy(false); }
  }, [pool, reload, flash]);
  const asTeam = (action, payload, okMsg) => run(action, { teamId: identity?.teamId, pin: identity?.pin, ...payload }, okMsg);
  const asAdmin = (action, payload, okMsg, errMsg) => (action ? run(action, { adminHash, ...payload }, okMsg) : run(null, null, null, errMsg));
  const adminNotify = (msg, doReload) => { if (doReload) reload(); if (msg) flash(msg); };

  if (error && !data) return <Shell beta={beta}><Panel title="Could not load the league"><div style={{ color: T.red }}>{error}</div><div className="mt-2"><Btn onClick={reload}>Try again</Btn></div></Panel></Shell>;
  if (!state) return <Shell beta={beta}><div style={{ color: T.muted, padding: 40, textAlign: 'center' }}>Loading the league…</div></Shell>;

  const tabs = isAdmin ? [...TABS, ['admin', '⚙️ Admin']] : TABS;
  return (
    <Shell beta={beta} name={state.config.name}
      right={isAdmin
        ? <button onClick={exitAdmin} style={{ color: T.gold, fontSize: 12 }}>Exit admin</button>
        : <button onClick={openPrompt} style={{ color: T.muted, fontSize: 12 }}>Admin</button>}>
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

      <div className="flex gap-1 overflow-x-auto" style={{ borderBottom: `1px solid ${T.line}`, paddingBottom: 6, marginBottom: 12 }}>
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} style={{ whiteSpace: 'nowrap', padding: '8px 12px', borderRadius: 8, fontWeight: 800, fontSize: 13, background: tab === k ? T.gold : 'transparent', color: tab === k ? '#10131F' : T.cream, border: tab === k ? 'none' : `1px solid ${T.line}` }}>{label}</button>
        ))}
      </div>

      {me && tab !== 'admin' && (
        <div className="flex items-center justify-between" style={{ fontSize: 13, marginBottom: 10, color: T.muted }}>
          <span>You’re <b style={{ color: T.gold }}>{me.name}</b></span>
          <button className="underline" onClick={() => setIdentity(null)}>not you?</button>
        </div>
      )}

      {tab === 'standings' && <Standings state={state} standings={standings} order={order} me={me} games={games} />}
      {tab === 'live' && <Live state={state} games={games} me={me} pool={pool} reload={reload} syncInfo={syncInfo} flash={flash} />}
      {tab === 'team' && (me ? <MyTeam state={state} standings={standings} me={me} games={games} /> : <TeamLogin state={state} onLogin={setIdentity} flash={flash} pool={pool} />)}
      {tab === 'waivers' && (me ? <Waivers state={state} games={games} order={order} me={me} asTeam={asTeam} busy={busy} /> : <TeamLogin state={state} onLogin={setIdentity} flash={flash} pool={pool} />)}
      {tab === 'trades' && (me ? <Trades state={state} games={games} me={me} asTeam={asTeam} busy={busy} prefill={tradePrefill} clearPrefill={() => setTradePrefill(null)} /> : <TeamLogin state={state} onLogin={setIdentity} flash={flash} pool={pool} />)}
      {tab === 'bait' && (me ? <TradeBait state={state} games={games} me={me} asTeam={asTeam} busy={busy} onOffer={(b) => { setTradePrefill({ toId: b.teamId, getId: b.player.id }); setTab('trades'); }} /> : <TeamLogin state={state} onLogin={setIdentity} flash={flash} pool={pool} />)}
      {tab === 'activity' && <Activity state={state} />}
      {tab === 'rules' && <Rules state={state} />}
      {tab === 'admin' && isAdmin && <JonesAdmin pool={pool} state={state} games={games} standings={standings} order={order} act={asAdmin} notify={adminNotify} />}
    </Shell>
  );
}

function Shell({ children, beta, name, right }) {
  return (
    <div style={{ background: T.bg, color: T.cream, minHeight: '100vh' }}>
      <div style={{ background: 'linear-gradient(180deg,#16213F 0%,#0A1020 100%)', borderBottom: `3px solid ${T.gold}` }}>
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <img src="/jones-hero.jpg" alt="" style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 8%', border: `3px solid ${T.gold}`, flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <Link to="/jones" style={{ color: T.muted, fontSize: 12, textDecoration: 'none' }}>← Jones League home</Link>
            <div style={{ fontFamily: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif', color: T.gold, fontSize: 28, letterSpacing: 1.5, textTransform: 'uppercase', lineHeight: 1.1 }}>{name || 'The Jones League'}</div>
          </div>
          {right}
        </div>
        {beta && <div style={{ background: T.gold, color: '#10131F', textAlign: 'center', fontWeight: 800, fontSize: 12, padding: '4px 8px', letterSpacing: 1 }}>🧪 BETA TEST — practice league, nothing here counts</div>}
      </div>
      <div className="max-w-5xl mx-auto px-4 py-4" style={{ paddingBottom: 90 }}>{children}</div>
    </div>
  );
}

// ---------------- Login ----------------
function TeamLogin({ state, onLogin, flash, pool }) {
  const [pick, setPick] = useState(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [jf, setJf] = useState({ name: '', owner: '', pin: '' });
  const [joining, setJoining] = useState(false);
  const canJoin = state.config.joinOpen !== false && state.teams.length < (state.config.maxTeams || 14);
  const join = async () => {
    setBusy(true);
    try {
      const r = await jPost(pool, { action: 'joinLeague', ...jf });
      onLogin({ teamId: r.teamId, pin: jf.pin });
      flash('You’re in! Remember your PIN.');
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  const joinPanel = canJoin && (
    <Panel title="Not in the league yet?" sub={`${state.teams.length} of ${state.config.maxTeams || 14} spots taken. One entry per person.`}>
      {!joining ? <Btn onClick={() => setJoining(true)}>＋ Join the league</Btn> : (
        <div className="space-y-2">
          <input value={jf.name} onChange={e => setJf(f => ({ ...f, name: e.target.value }))} placeholder="Team name" style={inputStyle} />
          <input value={jf.owner} onChange={e => setJf(f => ({ ...f, owner: e.target.value }))} placeholder="Your name" style={inputStyle} />
          <input type="password" inputMode="numeric" value={jf.pin} onChange={e => setJf(f => ({ ...f, pin: e.target.value }))} placeholder="Choose a 4–8 digit PIN" style={inputStyle} />
          <div className="flex gap-2"><Btn onClick={join} disabled={busy || !jf.name.trim() || !jf.owner.trim() || jf.pin.length < 4}>Join</Btn><Btn kind="ghost" onClick={() => setJoining(false)}>Cancel</Btn></div>
        </div>
      )}
    </Panel>
  );
  if (!state.teams.length) return canJoin ? joinPanel : <Panel title="No teams yet"><div style={{ color: T.muted }}>The commissioner hasn’t added the teams yet.</div></Panel>;
  const submit = async () => {
    setBusy(true);
    try {
      if (!pick.hasPin) await jPost(pool, { action: 'setPin', teamId: pick.id, pin });
      else await jPost(pool, { action: 'login', teamId: pick.id, pin });
      onLogin({ teamId: pick.id, pin });
      flash(pick.hasPin ? 'Welcome back.' : 'PIN saved — remember it!');
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
    <Panel title="Which team is yours?" sub="Tap your team, then enter your PIN (the first time you pick one).">
      <div className="grid gap-2 sm:grid-cols-2">
        {state.teams.map(t => (
          <button key={t.id} onClick={() => { setPick(t); setPin(''); }} style={{ textAlign: 'left', background: pick?.id === t.id ? '#2A3560' : T.panel2, border: `1px solid ${pick?.id === t.id ? T.gold : T.line}`, borderRadius: 10, padding: '10px 12px' }}>
            <b>{t.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>{t.owner}</span>
            <div style={{ fontSize: 11, color: t.hasPin ? T.muted : T.gold }}>{t.hasPin ? 'PIN required' : 'Not claimed yet — pick a PIN'}</div>
          </button>
        ))}
      </div>
      {pick && (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <input autoFocus type="password" inputMode="numeric" value={pin} onChange={e => setPin(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} placeholder={pick.hasPin ? 'Your PIN' : 'Choose a 4–8 digit PIN'} style={{ ...inputStyle, width: 220 }} />
          <Btn onClick={submit} disabled={busy || pin.length < 4}>{pick.hasPin ? 'Open my team' : 'Claim this team'}</Btn>
          {pick.hasPin && <span style={{ color: T.muted, fontSize: 12 }}>Forgot it? The commissioner can reset it.</span>}
        </div>
      )}
    </Panel>
    {joinPanel}
    </div>
  );
}

// ---------------- Standings ----------------
function Standings({ state, standings, order, me, games }) {
  const prio = Object.fromEntries(order.map(o => [o.teamId, o.priority]));
  const rows = [...standings].sort((a, b) => b.total - a.total || b.played - a.played);
  let rank = 0, last = null;
  const ranked = rows.map((r, i) => { if (last === null || r.total !== last) rank = i + 1; last = r.total; return { ...r, rank }; });
  const cols = [['QB', 0], ['RB', 0], ['RB', 1], ['WR', 0], ['WR', 1], ['TE', 0], ['K', 0], ['DST', 0]];
  const [openTeams, setOpenTeams] = useState([]); // teams whose roster is expanded
  const toggleTeam = (id) => setOpenTeams(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id]));
  const allowed = C.allowedTeams(state);
  const gl = Object.values(games).filter(g => !allowed || allowed.includes(g.home) || allowed.includes(g.away));
  const elim = C.eliminations(state, games);
  const roundLabel = (rid) => state.config.rounds.find(r => r.id === rid)?.label || rid;
  const elimOn = (state.config.eliminateAfter || []).length > 0;
  if (!state.teams.length) return <Panel title="Standings"><div style={{ color: T.muted }}>The league hasn’t been set up yet.</div></Panel>;
  return (
    <div className="space-y-3">
      {allowed && (
        <Panel title={`Player pool: ${allowed.length} NFL teams`} sub={elimOn ? `Only players from these teams can be drafted or claimed. After ${(state.config.eliminateAfter || []).map(roundLabel).join(' and ')}, teams that lose are eliminated — their players are ignored from the next week on, like the playoffs. ${allowed.filter(a => !elim[a]).length} of ${allowed.length} still alive.` : 'Only players from these teams can be drafted or claimed.'}>
          <div className="flex flex-wrap gap-1">
            {allowed.map(a => {
              const outR = elim[a]; const bye = C.BETA_BYES.includes(a) && state.pool === 'beta' && !outR;
              return <span key={a} style={{ background: T.panel2, border: `1px solid ${outR ? '#6B2A2A' : bye ? T.gold : T.line}`, color: outR ? '#C98A8A' : undefined, opacity: outR ? 0.75 : 1, textDecoration: outR ? 'line-through' : 'none', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 800 }}>{a}{outR ? <span style={{ textDecoration: 'none', display: 'inline-block', marginLeft: 4 }}> out after {roundLabel(outR)}</span> : bye ? ' · bye wk 13' : ''}</span>;
            })}
          </div>
        </Panel>
      )}
      <Panel title="Standings" sub="Tap a team name to see its roster. Your team score is the total of your 8 positions. Each position counts its single best game while on your roster (a player’s games don’t pile up). Higher is better.">
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 760 }}>
            <thead>
              <tr style={{ color: T.muted, fontSize: 11, textTransform: 'uppercase' }}>
                <th align="left" style={{ padding: '4px 6px' }}>#</th><th align="left">Team</th><th>Total</th>
                {cols.map(([p, i], k) => <th key={k}>{C.POS_LABEL[p]}{C.SLOT_COUNTS[p] > 1 ? i + 1 : ''}</th>)}
                <th title="Waiver priority for the next run (1 = first pick)">Waiver #</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map(r => {
                const t = state.teams.find(x => x.id === r.teamId);
                const mine = me && me.id === r.teamId;
                const isOpen = openTeams.includes(r.teamId);
                return (
                  <React.Fragment key={r.teamId}>
                  <tr style={{ background: mine ? '#26305A' : 'transparent', borderTop: `1px solid ${T.line}` }}>
                    <td style={{ padding: '8px 6px', fontWeight: 800, color: r.rank === 1 ? T.gold : T.cream }}>{r.rank}</td>
                    <td style={{ whiteSpace: 'nowrap', paddingRight: 8 }}><button type="button" onClick={() => toggleTeam(r.teamId)} aria-expanded={isOpen} style={{ textAlign: 'left', color: T.cream, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}><b style={{ textDecoration: 'underline', textDecorationColor: T.gold, textUnderlineOffset: 3 }}>{t?.name}</b> <span style={{ color: T.gold, fontSize: 11 }}>{isOpen ? '▲' : '▼'}</span><div style={{ color: T.muted, fontSize: 11 }}>{t?.owner}</div></button></td>
                    <td align="center" style={{ fontWeight: 900, fontSize: 18, color: T.gold }}>{C.fmtPts(r.total)}</td>
                    {cols.map(([p, i], k) => {
                      const s = r.slots[p][i];
                      return <td key={k} align="center" style={{ padding: '4px 2px' }}>{s ? <><div style={{ fontWeight: 800 }}>{C.fmtPts(s.pts)}</div><div style={{ color: T.muted, fontSize: 10, maxWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div></> : <span style={{ color: T.muted }}>–</span>}</td>;
                    })}
                    <td align="center" style={{ color: T.muted }}>{prio[r.teamId]}</td>
                  </tr>
                  {isOpen && (
                    <tr style={{ background: mine ? '#26305A' : 'transparent' }}>
                      <td colSpan={12} style={{ padding: '4px 6px 14px' }}>
                        <div style={{ position: 'sticky', left: 0, width: 'min(100%, 92vw)' }}>
                          <div style={{ color: T.muted, fontSize: 12, marginBottom: 6 }}>{t?.name}’s roster — green outline = counts toward the {C.fmtPts(r.total)} total</div>
                          <RosterGrid state={state} standings={standings} teamId={r.teamId} games={games} own={mine} />
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Games" sub={`${gl.filter(g => g.state === 'post').length} final · ${gl.filter(g => g.state === 'in').length} live · ${gl.filter(g => g.state === 'pre').length} upcoming`}>
        <div className="grid gap-1 sm:grid-cols-2" style={{ fontSize: 13 }}>
          {gl.sort((a, b) => (a.kickoff || '').localeCompare(b.kickoff || '')).filter(g => g.state !== 'pre' || Date.parse(g.kickoff) - Date.now() < 7 * 864e5).slice(-14).map(g => (
            <div key={g.id} className="flex justify-between" style={{ background: T.panel2, borderRadius: 8, padding: '6px 10px' }}>
              <span>{g.away} @ {g.home}</span>
              <span style={{ color: g.state === 'in' ? T.green : T.muted }}>{g.state === 'pre' ? fmtKick(g.kickoff) : `${g.awayScore ?? 0}–${g.homeScore ?? 0}${g.state === 'in' ? ' LIVE' : ' F'}`}</span>
            </div>
          ))}
          {gl.length === 0 && <div style={{ color: T.muted }}>No games loaded yet.</div>}
        </div>
      </Panel>
    </div>
  );
}

// ---------------- My team ----------------
// ---------------- Live scoring ----------------
// Games with their score and clock, and under each started game every fantasy player in the league who was on a roster at
// kickoff, with his points so far in that game and the team that owns him. Scores refresh by themselves while a game is on.
function Live({ state, games, me, pool, reload, syncInfo, flash }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState({});
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  const allowed = C.allowedTeams(state);
  const gl = Object.values(games).filter(g => !allowed || allowed.includes(g.home) || allowed.includes(g.away));
  const ko = (g) => Date.parse(g.kickoff) || 0;
  const live = gl.filter(g => g.state === 'in').sort((a, b) => ko(a) - ko(b));
  const upcoming = gl.filter(g => g.state === 'pre' && ko(g) - now < 3 * 864e5).sort((a, b) => ko(a) - ko(b));
  const done = gl.filter(g => g.state === 'post').sort((a, b) => ko(b) - ko(a)).slice(0, 8);
  const nm = (id) => state.teams.find(t => t.id === id)?.name || '?';
  const refresh = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/sync-jones?manual=1&pool=${pool}`);
      const j = await r.json().catch(() => ({}));
      await reload();
      flash(j.throttled ? 'Just checked a moment ago — try again in a few seconds.' : (r.ok ? 'Scores refreshed.' : `Couldn’t reach ESPN: ${j.error || r.status}`), r.ok);
    } catch (e) { flash(String(e.message || e), false); } finally { setBusy(false); }
  };
  const players = (g) => {
    const rows = [];
    for (const t of state.teams) {
      for (const p of C.rosterAt(state, t.id, ko(g))) {
        if (g.pts && Object.prototype.hasOwnProperty.call(g.pts, p.id)) rows.push({ team: t, p, pts: g.pts[p.id] });
      }
    }
    return rows.sort((a, b) => b.pts - a.pts);
  };
  const card = (g) => {
    const started = g.state !== 'pre';
    const rows = started ? players(g) : [];
    const isOpen = open[g.id] ?? (g.state === 'in');
    const myRows = me ? rows.filter(r => r.team.id === me.id) : [];
    return (
      <div key={g.id} style={{ background: T.panel2, border: `1px solid ${g.state === 'in' ? T.green : T.line}`, borderRadius: 10, padding: '10px 12px' }}>
        <button onClick={() => setOpen(o => ({ ...o, [g.id]: !isOpen }))} style={{ width: '100%', textAlign: 'left', color: T.cream, background: 'transparent', border: 'none', padding: 0 }}>
          <div className="flex items-center justify-between gap-2">
            <b style={{ fontSize: 15 }}>{g.away} {started ? (g.awayScore ?? 0) : ''} <span style={{ color: T.muted }}>@</span> {g.home} {started ? (g.homeScore ?? 0) : ''}</b>
            <span style={{ fontSize: 12, color: g.state === 'in' ? T.green : T.muted, fontWeight: 800 }}>{g.state === 'in' ? `● ${g.detail || 'LIVE'}` : g.state === 'post' ? 'Final' : fmtKick(g.kickoff)}</span>
          </div>
          {started && <div style={{ color: T.muted, fontSize: 12, marginTop: 2 }}>{rows.length ? `${rows.length} league players scoring${myRows.length ? ` · ${myRows.length} of yours` : ''}` : 'Waiting on player stats…'} <span style={{ color: T.gold }}>{isOpen ? '▲' : '▼'}</span></div>}
        </button>
        {started && isOpen && rows.length > 0 && (
          <div className="mt-2" style={{ fontSize: 13 }}>
            {rows.map(r => (
              <div key={r.team.id + r.p.id} className="flex justify-between gap-2" style={{ borderTop: `1px solid ${T.line}`, padding: '4px 0', background: me && r.team.id === me.id ? 'rgba(242,177,56,0.10)' : 'transparent' }}>
                <span><PosTag pos={r.p.pos} /> <b>{r.p.name}</b> <span style={{ color: T.muted, fontSize: 11 }}>{r.team.name}</span></span>
                <b style={{ color: T.gold }}>{C.fmtPts(r.pts)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
  const ago = syncInfo?.ts ? Math.max(0, Math.round((now - syncInfo.ts) / 1000)) : null;
  const agoTxt = ago == null ? 'not checked yet' : ago < 90 ? `${ago}s ago` : ago < 5400 ? `${Math.round(ago / 60)} min ago` : fmtWhen(syncInfo.ts);
  return (
    <div className="space-y-3">
      <Panel title="Live scoring" sub="Scores update on their own about every 30 seconds while a game is on (as long as someone has this page open). Standings and My Team move with them."
        right={<Btn small disabled={busy} onClick={refresh}>{busy ? 'Checking…' : '↻ Refresh now'}</Btn>}>
        <div style={{ fontSize: 12, color: syncInfo && syncInfo.ok === false ? T.red : T.muted }}>
          Last checked ESPN: {agoTxt}{syncInfo && syncInfo.ok === false ? ` — problem: ${syncInfo.error}` : ''}{syncInfo && syncInfo.emptyStats ? ` · ${syncInfo.emptyStats} game(s) had no player stats yet` : ''}
        </div>
        {syncInfo?.rounds && <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>ESPN games found: {syncInfo.rounds.map(r => `${r.id} ${r.events ?? 0}${r.error ? ` (${r.error})` : ''}${r.dayError ? ` (${r.dayError})` : ''}`).join(' · ')}</div>}
        {gl.length === 0 && <div style={{ fontSize: 12, color: T.gold, marginTop: 6 }}>No games have been loaded from ESPN yet. Tap “Refresh now”; if this stays empty, screenshot this box and send it to Kenny’s Claude.</div>}
      </Panel>
      {live.length > 0 && <Panel title="Live now"><div className="space-y-2">{live.map(card)}</div></Panel>}
      {live.length === 0 && <Panel title="Live now"><div style={{ color: T.muted, fontSize: 13 }}>No games in progress right now.</div></Panel>}
      {upcoming.length > 0 && <Panel title="Coming up"><div className="space-y-2">{upcoming.map(card)}</div></Panel>}
      {done.length > 0 && <Panel title="Recent finals"><div className="space-y-2">{done.map(card)}</div></Panel>}
    </div>
  );
}

// One team's roster as cards: each player's best game (the number that counts), every game he has played for
// this team, and a green outline on the 8 players whose score is part of the team total. Used on My Team and
// when you expand a team in the Standings.
function RosterGrid({ state, standings, teamId, games, own }) {
  const st = standings.find(s => s.teamId === teamId);
  const roster = C.currentRoster(state, teamId);
  const label = (rid) => state.config.rounds.find(r => r.id === rid)?.label || rid;
  const counted = new Set(C.POSITIONS.flatMap(p => (st?.slots[p] || []).map(s => s.playerId)));
  const elim = C.eliminations(state, games);
  return (
    <>
      {roster.length === 0 && <div style={{ color: T.muted }}>{own ? 'Your' : 'This'} roster hasn’t been entered yet.</div>}
      <div className="grid gap-2 sm:grid-cols-2">
        {C.POSITIONS.flatMap(pos => roster.filter(p => p.pos === pos)).map(p => {
          const per = st?.per[p.id];
          const best = per ? Math.max(...per.games.map(g => g.pts)) : null;
          return (
            <div key={p.id} style={{ background: T.panel2, border: `1px solid ${counted.has(p.id) ? T.green : T.line}`, borderRadius: 10, padding: '10px 12px' }}>
              <div className="flex items-center justify-between"><span><PosTag pos={p.pos} /> <b>{p.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>{p.team}</span></span>
                <span style={{ fontWeight: 900, fontSize: 18, color: counted.has(p.id) ? T.green : T.muted }}>{best == null ? '–' : C.fmtPts(best)}</span></div>
              <div style={{ color: T.muted, fontSize: 12, marginTop: 4 }}>
                {per ? per.games.map(g => `${label(g.round)}: ${C.fmtPts(g.pts)}`).join('  ·  ') : `Hasn’t played yet while on ${own ? 'your' : 'this'} roster`}
              </div>
              {elim[C.fixAbbr(p.team)] && <div style={{ color: '#E0787A', fontSize: 11, marginTop: 2 }}>✗ {p.team} was eliminated after {label(elim[C.fixAbbr(p.team)])} — later games are ignored.{own ? ' Swap this player on waivers.' : ''}</div>}
              {counted.has(p.id) && <div style={{ color: T.green, fontSize: 11, marginTop: 2 }}>✓ counting toward {own ? 'your' : 'the'} total (best game)</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

function MyTeam({ state, standings, me, games }) {
  const st = standings.find(s => s.teamId === me.id);
  return (
    <div className="space-y-3">
      <Panel title={me.name} sub={`Team total ${C.fmtPts(st?.total || 0)} · ${st?.played || 0} of 8 spots have scored`}>
        <RosterGrid state={state} standings={standings} teamId={me.id} games={games} own />
      </Panel>
    </div>
  );
}

// ---------------- Waivers ----------------
function Waivers({ state, games, order, me, asTeam, busy }) {
  const { players: allPlayers, loading, progress, retry, missingTeams } = usePlayerPool();
  const allowed = C.allowedTeams(state);
  const elim = useMemo(() => C.eliminations(state, games), [state, games]);
  const players = useMemo(() => allPlayers.filter(p => (!allowed || allowed.includes(p.team)) && !elim[C.fixAbbr(p.team)]), [allPlayers, state.config.allowedTeams, elim]);
  const roster = C.currentRoster(state, me.id);
  const owned = useMemo(() => new Set([...C.ownerMap(state).keys()]), [state]);
  const [dropId, setDropId] = useState('');
  const [adds, setAdds] = useState([]); // ordered choices for the one player being dropped
  const [fq, setFq] = useState('');
  const drop = roster.find(p => p.id === dropId);
  // Everyone at the dropped player's position who is still available (alive team, not on any roster, not already on your list), A–Z by last name.
  const availableAtPos = useMemo(() => {
    if (!drop) return [];
    const SUF = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;
    const key = (p) => { if (p.pos === 'DST') return p.name.toLowerCase(); const w = p.name.trim().split(/\s+/).filter(x => !SUF.test(x)); return `${(w[w.length - 1] || '').toLowerCase()} ${w.slice(0, -1).join(' ').toLowerCase()}`; };
    return players.filter(p => p.pos === drop.pos && !owned.has(p.id)).sort((a, b) => key(a).localeCompare(key(b)));
  }, [drop, players, owned]);
  const shown = useMemo(() => { const q = fq.trim().toLowerCase(); return q ? availableAtPos.filter(p => p.name.toLowerCase().includes(q) || p.team.toLowerCase() === q) : availableAtPos; }, [availableAtPos, fq]);
  const copyFrom = (g) => setAdds(a => [...a, ...g.adds.filter(x => !a.some(y => y.id === x.id))]);
  const toggleAdd = (p) => setAdds(a => (a.some(x => x.id === p.id) ? a.filter(x => x.id !== p.id) : [...a, p]));
  const myClaims = state.claims.filter(c => c.teamId === me.id && c.status === 'pending').sort((a, b) => a.rank - b.rank);
  // Claims grouped by the player being dropped, groups ordered by their best-ranked claim. Saving flattens group by group,
  // so each group's claims stay together in the queue.
  const claimGroups = useMemo(() => {
    const m = new Map();
    for (const c of myClaims) { if (!m.has(c.drop.id)) m.set(c.drop.id, { drop: c.drop, claims: [] }); m.get(c.drop.id).claims.push(c); }
    return [...m.values()];
  }, [myClaims]);
  const moveIn = (arr, i, dir) => { const n = [...arr]; const j = i + dir; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; };
  const saveClaimOrder = (groups) => asTeam('reorderClaims', { order: groups.flatMap(g => g.claims.map(c => c.id)) });
  // Other players at this position you've already queued claims for — their choice lists can be copied to save re-picking.
  const copySources = useMemo(() => {
    if (!drop) return [];
    const ok = new Set(availableAtPos.map(p => p.id));
    const groups = new Map();
    for (const c of myClaims) { if (c.drop.pos !== drop.pos || c.drop.id === drop.id) continue; if (!groups.has(c.drop.id)) groups.set(c.drop.id, { drop: c.drop, adds: [] }); if (ok.has(c.add.id)) groups.get(c.drop.id).adds.push(c.add); }
    return [...groups.values()].filter(g => g.adds.length);
  }, [drop, myClaims, availableAtPos]);
  const lastRun = state.runs[state.runs.length - 1];
  const nm = (id) => state.teams.find(t => t.id === id)?.name || '?';
  const myPrio = order.find(o => o.teamId === me.id)?.priority;

  return (
    <div className="space-y-3">
      <Panel title="Waivers" sub={`Processed ${state.config.waiverLabel}. The lowest score picks first. You are currently #${myPrio} of ${order.length}.`}>
        <div style={{ color: T.muted, fontSize: 13, lineHeight: 1.5 }}>
          Pick the player you’d drop, then list the players you’d like instead <b style={{ color: T.cream }}>in order of preference</b> (same position). When waivers run you get the first one on your list who’s still available, and the rest are skipped — you never lose the dropped player for nothing. Each team gets one successful claim per pass through the order.
        </div>
      </Panel>

      <Panel title="Your claims" sub={myClaims.length ? 'Grouped by the player you’re dropping. Drag ⠿ to reorder choices within a group, or to reorder the groups.' : undefined}>
        {myClaims.length === 0 && <div style={{ color: T.muted, fontSize: 13 }}>No claims queued.</div>}
        <Sortable ids={claimGroups.map(g => g.drop.id)} disabled={busy} onReorder={(gids) => saveClaimOrder(gids.map(id => claimGroups.find(g => g.drop.id === id)).filter(Boolean))}
          render={(gid, gi, gHandle) => { const g = claimGroups.find(x => x.drop.id === gid); if (!g) return null; return (
          <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, background: T.panel2, margin: '8px 0', padding: '6px 10px' }}>
            <div className="flex items-center justify-between gap-2" style={{ padding: '2px 0 4px' }}>
              <span style={{ fontSize: 14 }}><span style={{ color: T.red, fontWeight: 800 }}>Dropping:</span> <b>{g.drop.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>{C.POS_LABEL[g.drop.pos]} · {g.drop.team}</span></span>
              <span className="flex items-center gap-1">
                {claimGroups.length > 1 && <>
                  <Btn small kind="ghost" disabled={busy || gi === 0} onClick={() => saveClaimOrder(moveIn(claimGroups, gi, -1))}>↑</Btn>
                  <Btn small kind="ghost" disabled={busy || gi === claimGroups.length - 1} onClick={() => saveClaimOrder(moveIn(claimGroups, gi, 1))}>↓</Btn>
                  {gHandle}</>}
              </span>
            </div>
            {g.claims.length > 1 && <div style={{ color: T.muted, fontSize: 11, marginBottom: 2 }}>Your choices for {g.drop.name.split(' ').slice(-1)[0]}, best first — you get the first one still available.</div>}
            <Sortable ids={g.claims.map(c => c.id)} disabled={busy} onReorder={(ids) => saveClaimOrder(claimGroups.map(x => (x === g ? { ...x, claims: ids.map(id => x.claims.find(c => c.id === id)).filter(Boolean) } : x)))}
              render={(id, i, handle) => { const c = g.claims.find(x => x.id === id); if (!c) return null; return (
                <div className="flex items-center gap-2" style={{ borderTop: i ? `1px solid ${T.line}` : 'none', padding: '7px 0', fontSize: 14 }}>
                  <Btn small kind="red" disabled={busy} onClick={() => asTeam('removeClaim', { claimId: c.id }, 'Claim removed.')}>✕</Btn>
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ color: T.gold }}>{i + 1}.</b> <span style={{ color: T.green }}>+ {c.add.name}</span> <span style={{ color: T.muted, fontSize: 12 }}>{c.add.team}</span></span>
                  <span className="flex items-center gap-1">
                    <Btn small kind="ghost" disabled={busy || i === 0} onClick={() => saveClaimOrder(claimGroups.map(x => (x === g ? { ...x, claims: moveIn(x.claims, i, -1) } : x)))}>↑</Btn>
                    <Btn small kind="ghost" disabled={busy || i === g.claims.length - 1} onClick={() => saveClaimOrder(claimGroups.map(x => (x === g ? { ...x, claims: moveIn(x.claims, i, 1) } : x)))}>↓</Btn>
                    {handle}
                  </span>
                </div>
              ); }} />
          </div>
        ); }} />
      </Panel>

      <Panel title="Add claims" sub="Step 1: who do you drop? Step 2: who do you want — add as many as you like, best choice first.">
        {roster.length === 0 ? <div style={{ color: T.muted }}>Your roster is empty.</div> : (
          <div className="space-y-2">
            <select value={dropId} onChange={e => { setDropId(e.target.value); setAdds([]); }} style={inputStyle}>
              <option value="">1 · Drop…</option>
              {C.POSITIONS.flatMap(pos => roster.filter(p => p.pos === pos)).map(p => <option key={p.id} value={p.id}>{C.POS_LABEL[p.pos]} — {p.name} ({p.team})</option>)}
            </select>
            {drop && (
              <>
                {loading && <div style={{ color: T.muted, fontSize: 12 }}>Loading the NFL player list… {progress.loaded}/{progress.total}</div>}
                {!loading && missingTeams.length > 0 && <div style={{ color: T.gold, fontSize: 12 }}>Couldn’t load: {missingTeams.join(', ')} <button onClick={retry} className="underline">retry</button></div>}
                <div style={{ border: `1px solid ${T.line}`, borderRadius: 8, padding: '8px 10px', background: T.panel2 }}>
                  <div style={{ fontSize: 13 }}><span style={{ color: T.red, fontWeight: 800 }}>Dropping:</span> {drop.name} <span style={{ color: T.muted, fontSize: 12 }}>({C.POS_LABEL[drop.pos]}, {drop.team})</span></div>
                  <div style={{ color: T.muted, fontSize: 12, margin: '6px 0 2px' }}>Your choices, best first:</div>
                  {adds.length === 0 && <div style={{ color: T.muted, fontSize: 13 }}>None yet — tap players in the list below.</div>}
                  {adds.length > 1 && <div style={{ color: T.muted, fontSize: 12 }}>Drag ⠿ to put them in your order of preference.</div>}
                  <Sortable ids={adds.map(p => p.id)} onReorder={(order) => setAdds(a => order.map(id => a.find(x => x.id === id)).filter(Boolean))} render={(id, i, handle) => { const p = adds.find(x => x.id === id); if (!p) return null; return (
                    <div className="flex items-center gap-2" style={{ padding: '4px 0', fontSize: 14 }}>
                      <Btn small kind="red" onClick={() => { if (adds.length <= 1) setDropId(''); setAdds(a => a.filter(x => x.id !== p.id)); }}>✕</Btn>
                      <span style={{ flex: 1, minWidth: 0 }}><b style={{ color: T.gold }}>{i + 1}.</b> <span style={{ color: T.green }}>+ {p.name}</span> <span style={{ color: T.muted, fontSize: 12 }}>{p.team}</span></span>
                      <span className="flex items-center gap-1">
                        <Btn small kind="ghost" disabled={i === 0} onClick={() => setAdds(a => { const n = [...a]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}>↑</Btn>
                        <Btn small kind="ghost" disabled={i === adds.length - 1} onClick={() => setAdds(a => { const n = [...a]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })}>↓</Btn>
                        {handle}
                      </span>
                    </div>
                  ); }} />
                </div>
                {copySources.map(g => (
                  <Btn key={g.drop.id} kind="ghost" onClick={() => copyFrom(g)}>📋 Copy my {g.adds.length} choice{g.adds.length === 1 ? '' : 's'} for {g.drop.name}</Btn>
                ))}
                <div style={{ border: `1px solid ${T.line}`, borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ padding: '6px 8px', background: T.panel2, borderBottom: `1px solid ${T.line}`, fontSize: 12, color: T.muted }}>
                    2 · Tap every {C.POS_LABEL[drop.pos]} you’d take in his place ({availableAtPos.length} available, A–Z by last name). You can tap several, then add them all at once.
                  </div>
                  <input value={fq} onChange={e => setFq(e.target.value)} placeholder={`Filter ${C.POS_LABEL[drop.pos]}s by name or team…`} style={{ ...inputStyle, borderRadius: 0, border: 'none', borderBottom: `1px solid ${T.line}` }} />
                  <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                    {loading && !availableAtPos.length && <div style={{ padding: 10, color: T.muted, fontSize: 13 }}>Loading players…</div>}
                    {shown.map(p => { const idx = adds.findIndex(x => x.id === p.id); const on = idx >= 0; return (
                      <button type="button" key={p.id} onClick={() => toggleAdd(p)} className="flex items-center justify-between w-full text-left" style={{ padding: '9px 10px', borderBottom: `1px solid ${T.line}`, background: on ? 'rgba(67,196,111,0.14)' : 'transparent', color: T.cream, fontSize: 14 }}>
                        <span><span style={{ display: 'inline-block', width: 22, color: on ? T.green : T.muted, fontWeight: 800 }}>{on ? idx + 1 : '＋'}</span>{p.name}</span>
                        <span style={{ color: T.muted, fontSize: 12 }}>{p.team}</span>
                      </button>); })}
                    {!loading && shown.length === 0 && <div style={{ padding: 10, color: T.muted, fontSize: 13 }}>No available {C.POS_LABEL[drop.pos]}s match.</div>}
                  </div>
                </div>
                <div className="flex gap-2">
                <Btn disabled={!adds.length || busy} onClick={async () => { const ok = await asTeam('addClaims', { adds, dropId: drop.id }, adds.length === 1 ? 'Claim added to your queue.' : `${adds.length} choices added to your queue.`); if (ok) { setAdds([]); setDropId(''); setFq(''); } }}>{adds.length > 1 ? `Queue these ${adds.length} choices` : 'Add claim'}</Btn>
                  <Btn kind="ghost" disabled={busy} onClick={() => { setAdds([]); setDropId(''); setFq(''); }}>Cancel</Btn>
                </div>
              </>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Waiver order" sub={C.priorityBasis(state, games) === 'raw' ? 'Lowest total score goes first.' : 'First round only: lowest total ÷ positions that played goes first (fair when some teams are on a bye). After this round it is plain lowest total.'}>
        <div className="flex flex-wrap gap-2" style={{ fontSize: 12 }}>
          {order.map(o => <span key={o.teamId} style={{ background: o.teamId === me.id ? '#26305A' : T.panel2, border: `1px solid ${T.line}`, borderRadius: 999, padding: '3px 10px' }}><b style={{ color: T.gold }}>{o.priority}</b> {nm(o.teamId)}</span>)}
        </div>
      </Panel>

      {lastRun && (
        <Panel title="Last waiver run" sub={`${fmtWhen(lastRun.ts)} · ${lastRun.won} won · ${lastRun.failed} failed${lastRun.skipped ? ` · ${lastRun.skipped} backups not needed` : ''}${lastRun.undone ? ' · UNDONE' : ''}`}>
          <div className="space-y-1" style={{ fontSize: 13 }}>
            {lastRun.results.map((r, i) => <div key={i}>{r.ok ? '✅' : r.skipped ? '⏭️' : '❌'} <b>{nm(r.teamId)}</b>: +{r.add.name} / −{r.drop.name}{r.reason ? <span style={{ color: T.muted }}> — {r.reason}</span> : null}</div>)}
            {lastRun.results.length === 0 && <div style={{ color: T.muted }}>There were no claims.</div>}
          </div>
        </Panel>
      )}
    </div>
  );
}

// ---------------- Trades ----------------
function Trades({ state, games, me, asTeam, busy, prefill, clearPrefill }) {
  const win = C.tradeWindow(state, games);
  const [toId, setToId] = useState('');
  const [give, setGive] = useState([]);
  const [get, setGet] = useState([]);
  // Coming from the Trade Bait tab: open the offer form with that team and player already picked.
  useEffect(() => {
    if (!prefill) return;
    setToId(prefill.toId); setGive([]); setGet([prefill.getId]);
    if (clearPrefill) clearPrefill();
  }, [prefill]);
  const nm = (id) => state.teams.find(t => t.id === id)?.name || '?';
  const mine = C.currentRoster(state, me.id);
  const theirs = toId ? C.currentRoster(state, toId) : [];
  const toggle = (list, setList, id) => setList(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  const incoming = state.trades.filter(t => t.status === 'pending' && t.toTeamId === me.id);
  const outgoing = state.trades.filter(t => t.status === 'pending' && t.fromTeamId === me.id);
  const history = state.trades.filter(t => t.status !== 'pending').slice(-8).reverse();
  const names = (l) => l.map(p => `${p.name} (${C.POS_LABEL[p.pos]})`).join(', ');
  const counts = (ids, list) => C.POSITIONS.map(pos => list.filter(p => ids.includes(p.id) && p.pos === pos).length);
  const balanced = give.length > 0 && get.length > 0 && counts(give, mine).join() === counts(get, theirs).join();

  return (
    <div className="space-y-3">
      <Panel title="Trades" tone={win.open ? T.green : T.red} sub={win.open ? `OPEN — ${win.reason}` : `CLOSED — ${win.reason}`}>
        <div style={{ color: T.muted, fontSize: 13 }}>No trade may have a contingency — the trade is at face value. No money can be offered and no post-trade agreements can be made. Each side must send the same number of players at each position.</div>
      </Panel>

      {incoming.length > 0 && (
        <Panel title="Offers to you" tone={T.gold}>
          {incoming.map(t => (
            <div key={t.id} style={{ padding: '8px 0', borderTop: `1px solid ${T.line}`, fontSize: 14 }}>
              <b>{nm(t.fromTeamId)}</b> offers <span style={{ color: T.green }}>{names(t.give)}</span> for your <span style={{ color: T.red }}>{names(t.get)}</span>
              <div className="flex gap-2 mt-2"><Btn kind="green" small disabled={busy || !win.open} onClick={() => asTeam('respondTrade', { tradeId: t.id, response: 'accept' }, 'Trade accepted!')}>Accept</Btn><Btn kind="ghost" small disabled={busy} onClick={() => asTeam('respondTrade', { tradeId: t.id, response: 'decline' }, 'Declined.')}>Decline</Btn></div>
            </div>
          ))}
        </Panel>
      )}
      {outgoing.length > 0 && (
        <Panel title="Your open offers">
          {outgoing.map(t => (
            <div key={t.id} className="flex items-center justify-between gap-2" style={{ padding: '6px 0', fontSize: 14 }}>
              <span>To <b>{nm(t.toTeamId)}</b>: {names(t.give)} ⇄ {names(t.get)}</span>
              <Btn small kind="ghost" disabled={busy} onClick={() => asTeam('respondTrade', { tradeId: t.id, response: 'cancel' }, 'Offer cancelled.')}>Cancel</Btn>
            </div>
          ))}
        </Panel>
      )}

      <Panel title="Offer a trade">
        <div className="space-y-3">
          <select value={toId} onChange={e => { setToId(e.target.value); setGet([]); }} style={inputStyle}>
            <option value="">Trade with…</option>
            {state.teams.filter(t => t.id !== me.id).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {toId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div><div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>You send</div>
                {C.POSITIONS.flatMap(pos => mine.filter(p => p.pos === pos)).map(p => (
                  <label key={p.id} className="flex items-center gap-2" style={{ padding: '4px 0', fontSize: 14 }}><input type="checkbox" checked={give.includes(p.id)} onChange={() => toggle(give, setGive, p.id)} /><PosTag pos={p.pos} /> {p.name}</label>))}</div>
              <div><div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>You get</div>
                {C.POSITIONS.flatMap(pos => theirs.filter(p => p.pos === pos)).map(p => (
                  <label key={p.id} className="flex items-center gap-2" style={{ padding: '4px 0', fontSize: 14 }}><input type="checkbox" checked={get.includes(p.id)} onChange={() => toggle(get, setGet, p.id)} /><PosTag pos={p.pos} /> {p.name}</label>))}</div>
            </div>
          )}
          {toId && !balanced && (give.length > 0 || get.length > 0) && <div style={{ color: T.gold, fontSize: 12 }}>Each side must send the same number of players at each position.</div>}
          <Btn disabled={!balanced || busy || !win.open} onClick={async () => { const ok = await asTeam('proposeTrade', { toTeamId: toId, giveIds: give, getIds: get }, 'Offer sent.'); if (ok) { setGive([]); setGet([]); } }}>Send offer</Btn>
        </div>
      </Panel>

      {history.length > 0 && (
        <Panel title="Recent trades">
          {history.map(t => <div key={t.id} style={{ fontSize: 13, padding: '3px 0', color: t.status === 'accepted' ? T.cream : T.muted }}>{t.status === 'accepted' ? '✅' : '✖'} {nm(t.fromTeamId)} ⇄ {nm(t.toTeamId)}: {names(t.give)} for {names(t.get)} <i>({t.status})</i></div>)}
        </Panel>
      )}
    </div>
  );
}

// ---------------- Trade block ----------------
function TradeBait({ state, games, me, asTeam, busy, onOffer }) {
  const mine = C.currentRoster(state, me.id);
  const listings = C.activeBait(state).slice().sort((a, b) => b.createdAt - a.createdAt);
  const elim = C.eliminations(state, games);
  const nm = (id) => state.teams.find(t => t.id === id)?.name || '?';
  const [pid, setPid] = useState('');
  const [want, setWant] = useState([]);
  const [note, setNote] = useState('');
  const [fOffer, setFOffer] = useState('');
  const [fWant, setFWant] = useState('');
  const toggleWant = (pos) => setWant(w => (w.includes(pos) ? w.filter(x => x !== pos) : [...w, pos]));
  const shown = listings.filter(b => (!fOffer || b.player.pos === fOffer) && (!fWant || b.want.includes(fWant)));
  const myListed = new Set(listings.filter(b => b.teamId === me.id).map(b => b.player.id));
  const lbl = (p) => C.POS_LABEL[p] || p;
  const post = async () => {
    const ok = await asTeam('postBait', { playerId: pid, want, note }, myListed.has(pid) ? 'Listing updated.' : 'Posted to the trade block.');
    if (ok) { setPid(''); setWant([]); setNote(''); }
  };
  return (
    <div className="space-y-3">
      <Panel title="Post a player to the trade block" sub="Tell everyone who you'd move and what position you want back. It's just a notice board — trades still go through the Trades tab.">
        <div className="space-y-3">
          <select value={pid} onChange={e => setPid(e.target.value)} style={inputStyle}>
            <option value="">Choose one of your players…</option>
            {C.POSITIONS.flatMap(pos => mine.filter(p => p.pos === pos)).map(p => <option key={p.id} value={p.id}>{p.name} — {lbl(p.pos)} ({p.team}){myListed.has(p.id) ? ' · listed' : ''}</option>)}
          </select>
          <div>
            <div style={{ color: T.muted, fontSize: 12, marginBottom: 4 }}>Looking for (pick one or more positions)</div>
            <div className="flex flex-wrap gap-2">
              {C.POSITIONS.map(pos => {
                const on = want.includes(pos);
                return <button key={pos} onClick={() => toggleWant(pos)} style={{ padding: '4px 12px', borderRadius: 999, fontWeight: 800, fontSize: 13, border: `1px solid ${on ? T.gold : T.line}`, background: on ? '#4A3A10' : T.panel2, color: on ? T.gold : T.cream }}>{lbl(pos)}</button>;
              })}
            </div>
          </div>
          <input value={note} maxLength={140} onChange={e => setNote(e.target.value)} placeholder="Optional note (e.g. 'want a TE with a good matchup')" style={inputStyle} />
          <Btn disabled={busy || !pid || !want.length} onClick={post}>{myListed.has(pid) ? 'Update listing' : 'Post to the block'}</Btn>
        </div>
      </Panel>

      <Panel title={`The trade block (${listings.length})`}>
        <div className="flex flex-wrap gap-2 mb-2">
          <select value={fOffer} onChange={e => setFOffer(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
            <option value="">Offering: any position</option>
            {C.POSITIONS.map(p => <option key={p} value={p}>Offering {lbl(p)}</option>)}
          </select>
          <select value={fWant} onChange={e => setFWant(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
            <option value="">Looking for: any position</option>
            {C.POSITIONS.map(p => <option key={p} value={p}>Looking for {lbl(p)}</option>)}
          </select>
        </div>
        {shown.length === 0 && <div style={{ color: T.muted, fontSize: 13 }}>{listings.length ? 'Nobody matches that filter.' : 'Nobody has posted anyone yet.'}</div>}
        {shown.map(b => {
          const mineB = b.teamId === me.id;
          const out = elim[C.fixAbbr(b.player.team)];
          return (
            <div key={b.id} style={{ padding: '10px 0', borderTop: `1px solid ${T.line}`, ...(mineB ? { background: 'rgba(242,177,56,0.06)' } : null) }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div style={{ fontSize: 15 }}>
                  <PosTag pos={b.player.pos} /> <b>{b.player.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>({b.player.team})</span>
                  {out ? <span style={{ color: T.red, fontSize: 11, marginLeft: 6 }}>team eliminated</span> : null}
                </div>
                <div style={{ color: T.muted, fontSize: 12 }}>{mineB ? 'You' : nm(b.teamId)} · {fmtWhen(b.createdAt)}</div>
              </div>
              <div style={{ fontSize: 13, marginTop: 3 }}>Looking for: {b.want.map(w => <PosTag key={w} pos={w} />).reduce((acc, el) => (acc.length ? [...acc, ' ', el] : [el]), [])}</div>
              {b.note ? <div style={{ color: T.cream, fontSize: 13, marginTop: 3, fontStyle: 'italic' }}>“{b.note}”</div> : null}
              <div className="mt-2">
                {mineB
                  ? <Btn small kind="ghost" disabled={busy} onClick={() => asTeam('removeBait', { baitId: b.id }, 'Removed from the trade block.')}>Remove</Btn>
                  : <Btn small disabled={busy} onClick={() => onOffer(b)}>Make an offer →</Btn>}
              </div>
            </div>
          );
        })}
      </Panel>
    </div>
  );
}

// ---------------- Activity / Rules ----------------
function Activity({ state }) {
  return (
    <div className="space-y-3">
      <Panel title="League activity">
        {state.feed.length === 0 && <div style={{ color: T.muted }}>Nothing yet.</div>}
        {[...state.feed].reverse().slice(0, 60).map((f, i) => <div key={i} style={{ fontSize: 13, padding: '4px 0', borderTop: i ? `1px solid ${T.line}` : 'none' }}><span style={{ color: T.muted }}>{fmtWhen(f.ts)}</span> — {f.text}</div>)}
      </Panel>
    </div>
  );
}
function Rules({ state }) {
  return (
    <div className="space-y-3">
      {JONES_RULES.map(sec => (
        <Panel key={sec.heading} title={sec.heading}>
          {sec.body.map((t, i) => <p key={i} style={{ fontSize: 14, lineHeight: 1.55, marginTop: i ? 8 : 0 }}>{t}</p>)}
        </Panel>
      ))}
      <div style={{ color: T.muted, fontSize: 12 }}>Entry ${state.config.entryFee} per team.</div>
    </div>
  );
}
