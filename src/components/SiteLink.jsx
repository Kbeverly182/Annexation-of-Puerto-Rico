import React, { useState } from 'react';

// Shown at the bottom of the landing page so the site's address is always easy to find and copy,
// even when the site is opened from a Home Screen icon (which hides the browser's address bar).
export default function SiteLink() {
  const url = (typeof window !== 'undefined' ? window.location.origin : '') + '/';
  const shown = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const [done, setDone] = useState('');
  const flash = msg => { setDone(msg); setTimeout(() => setDone(''), 2000); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); flash('Copied!'); return; } catch (e) { /* fall through */ }
    try {
      const ta = document.createElement('textarea'); ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); flash('Copied!');
    } catch (e) { flash('Press and hold the link to copy'); }
  };
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Grade A Beef Pools', url }); } catch (e) { /* cancelled */ } }
    else copy();
  };
  return (
    <div style={{ maxWidth: 640, margin: '8px auto 0', padding: '0 16px 36px', textAlign: 'center', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ border: '1px solid #E3E0D6', background: '#FFFFFF', borderRadius: 10, padding: '14px 12px' }}>
        <div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', color: '#7A8580', fontFamily: 'monospace' }}>Share this site</div>
        <a href={url} style={{ display: 'block', margin: '6px 0 10px', fontSize: 15, fontWeight: 700, color: '#1C2823', wordBreak: 'break-all', textDecoration: 'underline' }}>{shown}</a>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <button onClick={copy} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #1C2823', background: '#1C2823', color: '#fff', fontWeight: 700, fontSize: 13 }}>{done || 'Copy link'}</button>
          <button onClick={share} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #1C2823', background: '#fff', color: '#1C2823', fontWeight: 700, fontSize: 13 }}>Share…</button>
        </div>
      </div>
    </div>
  );
}
