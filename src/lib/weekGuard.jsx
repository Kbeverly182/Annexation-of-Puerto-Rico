import React, { useState, useRef, useCallback, useEffect } from 'react';
import { weekLabel } from './teams';

// Asks people to confirm before they enter picks for any week other than the current one.
//   const { guard, modal } = useWeekGuard(currentWeek, viewWeek, goToWeek);
//   guard(week, () => doTheSave());     // runs right away for the current week (or once this week was confirmed)
//   {modal}                              // render once, anywhere in the page
// The confirmation is asked once per visit to a week: it resets whenever the viewed week changes.
export function useWeekGuard(currentWeek, viewWeek, goToWeek) {
  const [pending, setPending] = useState(null); // { week, run }
  const [understood, setUnderstood] = useState(false);
  const acked = useRef(null);
  useEffect(() => { acked.current = null; }, [viewWeek]);

  const guard = useCallback((week, run) => {
    if (week === currentWeek || acked.current === week) { run(); return; }
    setUnderstood(false);
    setPending({ week, run });
  }, [currentWeek]);

  const confirm = () => { const p = pending; if (!p) return; acked.current = p.week; setPending(null); p.run(); };
  const cancel = () => setPending(null);
  const switchToCurrent = () => { setPending(null); if (goToWeek) goToWeek(currentWeek); };

  const future = pending && pending.week > currentWeek;
  const modal = pending ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: '#0F1614dd' }}>
      <div className="w-full max-w-sm rounded p-5" style={{ background: '#1C2823', border: '2px solid #E8A23D', boxShadow: '0 4px 24px rgba(0,0,0,0.6)' }}>
        <div className="font-head text-sm uppercase tracking-wide mb-2" style={{ color: '#E8A23D' }}>⚠️ Different week</div>
        <div className="font-mono text-sm mb-3" style={{ color: '#F0EDE4', lineHeight: 1.5 }}>
          You’re about to enter picks for <b style={{ color: '#E8A23D' }}>Week {weekLabel(pending.week)}</b>, but the current week is <b style={{ color: '#E8A23D' }}>Week {weekLabel(currentWeek)}</b>.
          <div style={{ color: '#8A9A90', fontSize: 12, marginTop: 6 }}>{future ? 'That’s an upcoming week — picks made now are for games that haven’t happened yet.' : 'That’s a week that’s already behind us.'}</div>
        </div>
        <label className="flex items-start gap-2 font-mono text-xs mb-4" style={{ color: '#F0EDE4', cursor: 'pointer' }}>
          <input type="checkbox" checked={understood} onChange={e => setUnderstood(e.target.checked)} style={{ marginTop: 2, width: 18, height: 18, flexShrink: 0 }} />
          <span>I understand I’m making picks for Week {weekLabel(pending.week)}, not the current week (Week {weekLabel(currentWeek)}).</span>
        </label>
        <div className="flex flex-col gap-2">
          <button onClick={confirm} disabled={!understood} className="px-3 py-2 rounded font-head text-xs uppercase" style={{ background: understood ? '#3D9B5C' : '#2A3830', color: understood ? '#0F1614' : '#5C6862', cursor: understood ? 'pointer' : 'not-allowed' }}>
            Yes, make picks for Week {weekLabel(pending.week)}
          </button>
          <button onClick={switchToCurrent} className="px-3 py-2 rounded font-head text-xs uppercase" style={{ background: '#E8A23D', color: '#0F1614' }}>
            Take me to Week {weekLabel(currentWeek)}
          </button>
          <button onClick={cancel} className="px-3 py-2 rounded font-head text-xs uppercase" style={{ background: '#1F2B25', border: '1px solid #2A3830', color: '#8A9A90' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { guard, modal };
}
