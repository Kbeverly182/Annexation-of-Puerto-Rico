import React, { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { THEME as T } from '../lib/jonesClient';
import { POS_LABEL } from '../lib/jonesCore';

export function Panel({ title, sub, right, children, tone }) {
  return (
    <section style={{ background: 'rgba(18,26,48,0.72)', backdropFilter: 'blur(1.5px)', WebkitBackdropFilter: 'blur(1.5px)', border: `1px solid ${tone || T.line}`, borderRadius: 12, padding: '14px 16px' }}>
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

export function Btn({ children, onClick, kind = 'gold', disabled, small, type = 'button', title }) {
  const bg = kind === 'gold' ? T.gold : kind === 'green' ? T.green : kind === 'red' ? T.red : 'transparent';
  const color = kind === 'ghost' ? T.cream : '#10131F';
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick}
      style={{ background: bg, color, border: kind === 'ghost' ? `1px solid ${T.line}` : 'none', borderRadius: 8, padding: small ? '4px 10px' : '8px 16px', fontWeight: 800, fontSize: small ? 12 : 14, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}>
      {children}
    </button>
  );
}

export const inputStyle = { background: '#0B1226', border: `1px solid ${T.line}`, color: T.cream, borderRadius: 8, padding: '8px 10px', fontSize: 14, width: '100%' };

export function PosTag({ pos }) {
  return <span style={{ background: T.panel2, border: `1px solid ${T.line}`, color: T.gold, borderRadius: 6, padding: '0 6px', fontSize: 11, fontWeight: 800 }}>{POS_LABEL[pos] || pos}</span>;
}

// Search-as-you-type player chooser. `pool` is the full list; `pos` limits it; `exclude` is a Set of ids to hide.
export function PlayerPicker({ pool, pos, exclude, value, onPick, placeholder = 'Type a name…', disabled }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return pool.filter(p => (!pos || p.pos === pos) && !(exclude && exclude.has(p.id)) && (p.name.toLowerCase().includes(s) || p.team.toLowerCase() === s)).slice(0, 8);
  }, [q, pool, pos, exclude]);
  if (value) {
    return (
      <div className="flex items-center gap-2" style={{ ...inputStyle, justifyContent: 'space-between' }}>
        <span><b>{value.name}</b> <span style={{ color: T.muted, fontSize: 12 }}>{value.team}</span></span>
        {!disabled && <button type="button" onClick={() => onPick(null)} style={{ color: T.muted, fontWeight: 800 }}>✕</button>}
      </div>
    );
  }
  return (
    <div style={{ position: 'relative' }}>
      <input value={q} disabled={disabled} onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder={placeholder} style={inputStyle} />
      {open && matches.length > 0 && (
        <div style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, top: '100%', background: '#0B1226', border: `1px solid ${T.gold}`, borderRadius: 8, marginTop: 2, maxHeight: 260, overflowY: 'auto' }}>
          {matches.map(p => (
            <button type="button" key={p.id} onClick={() => { onPick(p); setQ(''); setOpen(false); }}
              className="flex items-center justify-between w-full text-left" style={{ padding: '8px 10px', borderBottom: `1px solid ${T.line}`, color: T.cream, fontSize: 14 }}>
              <span>{p.name}</span>
              <span style={{ color: T.muted, fontSize: 12 }}>{POS_LABEL[p.pos]} · {p.team}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


// Drag-and-drop reordering that works with a finger or a mouse (same approach as the Confidence pool): grab the big ⠿ button and move.
// The rows stay in their original DOM order for the whole drag and are only moved with CSS transforms, measured once when the drag
// starts, so nothing jumps. The grabbed row follows your finger exactly; the other rows slide out of the way. Nothing is saved until you let go.
// ids = current order; render(id, index, handle, dragging) draws one row; onReorder(newIds) fires when you let go.
export function Sortable({ ids, render, onReorder, disabled }) {
  const [order, setOrder] = useState(ids);
  const [active, setActive] = useState(null); // id being dragged (state only changes at the start and end of a drag)
  const refs = useRef({});
  const sessRef = useRef(null);
  const key = ids.join('|');
  useEffect(() => { if (!sessRef.current) setOrder(ids); }, [key]); // eslint-disable-line
  // when a drag is over and React has put the rows in their final order, clear the temporary transforms
  useLayoutEffect(() => {
    if (active) return;
    Object.values(refs.current).forEach(n => { if (n && n.style) { n.style.transform = ''; n.style.transition = ''; n.style.willChange = ''; } });
  }, [active]);

  const layout = (sess) => { // slide every row except the grabbed one to where it would land
    const finalTop = {}; let y = 0;
    sess.order.forEach(g => { finalTop[g] = y; y += (sess.heights[g] || 0) + sess.gap; });
    sess.finalTop = finalTop;
    sess.base.forEach(g => { if (g === sess.id) return; const n = refs.current[g]; if (n) n.style.transform = `translateY(${(finalTop[g] || 0) - (sess.rel[g] || 0)}px)`; });
  };
  const begin = (e, id) => {
    if (disabled || sessRef.current) return;
    e.preventDefault();
    const first = refs.current[order[0]]; if (!first) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const rel = {}, heights = {};
    order.forEach(g => { const n = refs.current[g]; if (n) { rel[g] = n.offsetTop - first.offsetTop; heights[g] = n.offsetHeight; } });
    const gap = order.length > 1 ? Math.max(0, (rel[order[1]] || 0) - ((rel[order[0]] || 0) + (heights[order[0]] || 0))) : 0;
    const last = order[order.length - 1];
    sessRef.current = { id, pointerId: e.pointerId, base: [...order], order: [...order], startY: e.clientY, scrollY0: window.scrollY, rel, heights, gap, total: (rel[last] || 0) + (heights[last] || 0), ending: false };
    order.forEach(g => { const n = refs.current[g]; if (n) { n.style.willChange = 'transform'; n.style.transition = g === id ? 'none' : 'transform 160ms ease'; } });
    setActive(id);
  };
  const move = (e) => {
    const sess = sessRef.current;
    if (!sess || sess.ending || e.pointerId !== sess.pointerId) return;
    if (e.clientY < 70) window.scrollBy(0, -14); else if (e.clientY > window.innerHeight - 70) window.scrollBy(0, 14); // edge auto-scroll
    const h = sess.heights[sess.id] || 0;
    let dy = e.clientY - sess.startY + (window.scrollY - sess.scrollY0);
    dy = Math.max(-(sess.rel[sess.id] || 0), Math.min(sess.total - h - (sess.rel[sess.id] || 0), dy));
    const node = refs.current[sess.id]; if (node) node.style.transform = `translateY(${dy}px)`;
    // moving down: the grabbed row's bottom edge pushes past a row's midpoint; moving up: its top edge does (works for rows of different heights)
    const edge = (sess.rel[sess.id] || 0) + dy + (dy >= 0 ? h : 0);
    let target = 0;
    sess.base.forEach(g => { if (g !== sess.id && (sess.rel[g] || 0) + (sess.heights[g] || 0) / 2 < edge) target++; });
    const others = sess.base.filter(g => g !== sess.id);
    const next = [...others.slice(0, target), sess.id, ...others.slice(target)];
    if (next.join('|') !== sess.order.join('|')) { sess.order = next; layout(sess); }
  };
  const end = (e) => {
    const sess = sessRef.current;
    if (!sess || sess.ending || e.pointerId !== sess.pointerId) return;
    sess.ending = true;
    layout(sess);
    const node = refs.current[sess.id];
    if (node) { node.style.transition = 'transform 120ms ease'; node.style.transform = `translateY(${(sess.finalTop[sess.id] || 0) - (sess.rel[sess.id] || 0)}px)`; }
    setTimeout(() => { // glide done: hand over to React's real order and save
      const changed = sess.order.join('|') !== sess.base.join('|');
      sessRef.current = null;
      if (changed) setOrder(sess.order);
      setActive(null);
      if (changed) onReorder(sess.order);
    }, 130);
  };
  return (
    <div style={{ position: 'relative' }}>
      {order.map((id, i) => {
        const on = active === id;
        const handle = (
          <button type="button" title="Drag to reorder" aria-label="Drag to reorder" onPointerDown={(e) => begin(e, id)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            className="flex items-center justify-center shrink-0"
            style={{ width: 44, height: 44, borderRadius: 8, background: on ? T.gold : T.panel, border: `2px solid ${on ? T.gold : 'rgba(242,177,56,0.55)'}`, color: on ? '#10131F' : T.gold, fontSize: 24, lineHeight: 1, cursor: on ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', opacity: disabled ? 0.5 : 1 }}>⠿</button>
        );
        return (
          <div key={id} ref={el => { refs.current[id] = el; }}
            style={{ position: 'relative', zIndex: on ? 5 : 'auto', background: on ? '#26305A' : 'transparent', boxShadow: on ? '0 8px 22px rgba(0,0,0,.55)' : 'none', borderRadius: on ? 10 : 0 }}>
            {render(id, i, handle, on)}
          </div>
        );
      })}
    </div>
  );
}
