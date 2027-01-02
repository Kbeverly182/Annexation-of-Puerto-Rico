import React from 'react';

// Header illustration for the Power Rankings pool: a big bodybuilder in a football helmet and shoulder pads, straining under a loaded barbell, sweat flying.
// Original artwork drawn in SVG (no images to load).
const SKIN = '#D9A066', SKIN_D = '#B9804A', SKIN_L = '#EBBE88';
const GOLD = '#F2B93B', INK = '#10141C', RED = '#C1443A', STEEL = '#AEB7C6';

function Plate({ x, h, color }) {
  return <g><rect x={x} y={-h / 2} width="13" height={h} rx="3" fill={color} stroke={INK} strokeWidth="2.5" /><rect x={x + 3} y={-h / 2 + 5} width="3" height={h - 10} rx="1.5" fill="rgba(255,255,255,.25)" /></g>;
}
function Drop({ x, y, s = 1, cls }) {
  return <g className={cls} transform={`translate(${x} ${y}) scale(${s})`}><path d="M0 -9 C5 -2 7 2 7 5 A7 7 0 0 1 -7 5 C-7 2 -5 -2 0 -9 Z" fill="#7CC4FF" stroke="#CFEAFF" strokeWidth="1.4" /><ellipse cx="-2.3" cy="4" rx="1.6" ry="2.4" fill="#fff" opacity=".7" /></g>;
}

export default function Bodybuilder({ width = 210 }) {
  return (
    <svg viewBox="0 0 240 300" width={width} role="img" aria-label="A bodybuilder in a football helmet and shoulder pads lifting a heavy barbell, sweat flying" style={{ display: 'block', overflow: 'visible' }}>
      <style>{`
        @keyframes pwSweatL { 0% { transform: translate(var(--x), var(--y)) scale(var(--s)); opacity: 0 } 15% { opacity: 1 } 100% { transform: translate(calc(var(--x) - 26px), calc(var(--y) - 24px)) scale(var(--s)); opacity: 0 } }
        @keyframes pwSweatR { 0% { transform: translate(var(--x), var(--y)) scale(var(--s)); opacity: 0 } 15% { opacity: 1 } 100% { transform: translate(calc(var(--x) + 26px), calc(var(--y) - 24px)) scale(var(--s)); opacity: 0 } }
        @keyframes pwStrain { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-1.5px) } }
        .pw-dl, .pw-dr { opacity: 0; animation-duration: 1.5s; animation-timing-function: ease-out; animation-iteration-count: infinite; animation-fill-mode: both; transform: translate(var(--x), var(--y)) scale(var(--s)); }
        .pw-dl { animation-name: pwSweatL } .pw-dr { animation-name: pwSweatR }
        .pw-d2 { animation-delay: .5s } .pw-d3 { animation-delay: 1s }
        .pw-bar { animation: pwStrain 1.1s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .pw-dl, .pw-dr { animation: none; opacity: 1 } .pw-bar { animation: none } }
      `}</style>

      {/* floor shadow */}
      <ellipse cx="120" cy="291" rx="82" ry="6" fill="rgba(0,0,0,.45)" />

      {/* LEGS: white football pants, bare calves, gold socks, cleats */}
      <g>
        <path d="M94 244 L88 284" stroke={SKIN} strokeWidth="17" strokeLinecap="round" />
        <path d="M146 244 L152 284" stroke={SKIN} strokeWidth="17" strokeLinecap="round" />
        <path d="M94 268 L91 284" stroke={GOLD} strokeWidth="19" strokeLinecap="round" />
        <path d="M146 268 L149 284" stroke={GOLD} strokeWidth="19" strokeLinecap="round" />
        <path d="M76 288 Q76 279 90 279 L100 279 Q104 288 100 290 L78 290 Z" fill={INK} />
        <path d="M164 288 Q164 279 150 279 L140 279 Q136 288 140 290 L162 290 Z" fill={INK} />
        <path d="M104 206 L92 246 L112 252 L120 222 L128 252 L148 246 L136 206 Z" fill="#ECE9E0" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M94 226 L90 246" stroke={RED} strokeWidth="5" strokeLinecap="round" />
        <path d="M146 226 L150 246" stroke={RED} strokeWidth="5" strokeLinecap="round" />
      </g>

      {/* BARBELL (drawn first so hands sit on it) */}
      <g className="pw-bar">
        <path d="M4 34 Q120 16 236 34" fill="none" stroke={STEEL} strokeWidth="7" strokeLinecap="round" />
        <path d="M4 32 Q120 14 236 32" fill="none" stroke="#E6ECF5" strokeWidth="1.6" strokeLinecap="round" opacity=".7" />
        <g transform="translate(16 36) rotate(8)"><Plate x={-2} h={78} color="#2C3548" /><Plate x={12} h={64} color="#3A4560" /><Plate x={26} h={50} color="#2C3548" /></g>
        <g transform="translate(224 36) rotate(-8) scale(-1 1)"><Plate x={-2} h={78} color="#2C3548" /><Plate x={12} h={64} color="#3A4560" /><Plate x={26} h={50} color="#2C3548" /></g>
        <path d="M13 32 l0 8 M227 32 l0 8" stroke={GOLD} strokeWidth="3" />
      </g>

      {/* ARMS: forearms up to the bar, upper arms out to the shoulders */}
      <g strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M84 28 L50 90" stroke={SKIN_D} strokeWidth="21" />
        <path d="M156 28 L190 90" stroke={SKIN_D} strokeWidth="21" />
        <path d="M84 28 L50 90" stroke={SKIN} strokeWidth="17" />
        <path d="M156 28 L190 90" stroke={SKIN} strokeWidth="17" />
        <path d="M50 90 L70 138" stroke={SKIN_D} strokeWidth="30" />
        <path d="M190 90 L170 138" stroke={SKIN_D} strokeWidth="30" />
        <path d="M50 90 L70 138" stroke={SKIN} strokeWidth="26" />
        <path d="M190 90 L170 138" stroke={SKIN} strokeWidth="26" />
      </g>
      {/* biceps / triceps bulges + forearm veins */}
      <ellipse cx="56" cy="108" rx="14" ry="11" transform="rotate(-22 56 108)" fill={SKIN_L} opacity=".55" />
      <ellipse cx="184" cy="108" rx="14" ry="11" transform="rotate(22 184 108)" fill={SKIN_L} opacity=".55" />
      <path d="M68 50 q-4 10 -9 18 M172 50 q4 10 9 18" stroke={SKIN_D} strokeWidth="2" fill="none" strokeLinecap="round" />
      {/* fists on the bar */}
      <circle cx="84" cy="28" r="10.5" fill={SKIN} stroke={INK} strokeWidth="2.5" /><circle cx="156" cy="28" r="10.5" fill={SKIN} stroke={INK} strokeWidth="2.5" />
      <path d="M78 24 q6 -3 12 0 M150 24 q6 -3 12 0" stroke={SKIN_D} strokeWidth="2" fill="none" strokeLinecap="round" />

      {/* TORSO: bare abs under the pads */}
      <path d="M86 166 L154 166 L140 214 L100 214 Z" fill={SKIN} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M120 166 L120 212 M104 182 H136 M107 196 H133 M111 208 H129" stroke={SKIN_D} strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <path d="M100 210 H140 L144 222 H96 Z" fill={RED} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />

      {/* NECK + TRAPS */}
      <path d="M100 106 L140 106 L150 130 L90 130 Z" fill={SKIN} />
      <path d="M100 112 q-4 10 -18 16 M140 112 q4 10 18 16" stroke={SKIN_D} strokeWidth="2.4" fill="none" strokeLinecap="round" />

      {/* SHOULDER PADS */}
      <path d="M38 140 C36 116 64 110 94 114 L146 114 C176 110 204 116 202 140 C200 154 188 160 172 160 L152 174 L88 174 L68 160 C52 160 40 154 38 140 Z" fill={GOLD} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M44 132 C64 122 84 124 94 128 M196 132 C176 122 156 124 146 128" stroke="rgba(16,20,28,.35)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M52 146 C66 150 80 152 90 162 M188 146 C174 150 160 152 150 162" stroke="rgba(16,20,28,.35)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M96 114 Q120 134 144 114" fill={SKIN_D} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M100 164 L96 172 M140 164 L144 172" stroke={RED} strokeWidth="4" strokeLinecap="round" />
      <rect x="54" y="136" width="14" height="6" rx="3" fill={RED} opacity=".9" /><rect x="172" y="136" width="14" height="6" rx="3" fill={RED} opacity=".9" />

      {/* HEAD: gritting face, helmet, face mask */}
      <ellipse cx="120" cy="92" rx="23" ry="24" fill={SKIN} />
      <path d="M100 86 l10 4 M140 86 l-10 4" stroke={INK} strokeWidth="3.6" strokeLinecap="round" />
      <circle cx="108" cy="94" r="2.6" fill={INK} /><circle cx="132" cy="94" r="2.6" fill={INK} />
      <path d="M104 106 Q120 98 136 106 L134 112 Q120 118 106 112 Z" fill="#fff" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M112 104 V114 M120 102 V116 M128 104 V114" stroke={INK} strokeWidth="1.4" />
      {/* helmet shell */}
      <path d="M94 92 C90 50 150 50 146 92 L146 98 C140 88 134 82 120 80 C106 82 100 88 94 98 Z" fill={RED} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M116 52 Q120 50 124 52 L124 82 L116 82 Z" fill={GOLD} stroke={INK} strokeWidth="1.8" />
      <path d="M100 66 Q106 58 114 56" stroke="rgba(255,255,255,.5)" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* ear holes + cheek guards + chin strap */}
      <circle cx="96" cy="98" r="5" fill={INK} /><circle cx="144" cy="98" r="5" fill={INK} />
      <path d="M94 100 Q92 118 104 120 M146 100 Q148 118 136 120" stroke={INK} strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M94 100 Q92 118 104 120 M146 100 Q148 118 136 120" stroke={RED} strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* face mask */}
      <g stroke={STEEL} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M100 84 H140" /><path d="M99 96 H141" /><path d="M102 110 H138" />
        <path d="M100 84 Q96 102 104 118 M140 84 Q144 102 136 118" /><path d="M120 84 V118" />
        <path d="M104 118 Q120 126 136 118" />
      </g>
      <g stroke={INK} strokeWidth="0.8" fill="none" opacity=".6"><path d="M100 85.6 H140 M99 97.6 H141 M102 111.6 H138" /></g>

      {/* SWEAT: flying off the head in both directions */}
      <g>
        <g style={{ '--x': '82px', '--y': '74px', '--s': 0.85 }} className="pw-dl"><Drop x={0} y={0} /></g>
        <g style={{ '--x': '24px', '--y': '110px', '--s': 1.2 }} className="pw-dl pw-d2"><Drop x={0} y={0} /></g>
        <g style={{ '--x': '100px', '--y': '46px', '--s': 0.75 }} className="pw-dl pw-d3"><Drop x={0} y={0} /></g>
        <g style={{ '--x': '158px', '--y': '74px', '--s': 0.85 }} className="pw-dr"><Drop x={0} y={0} /></g>
        <g style={{ '--x': '216px', '--y': '110px', '--s': 1.2 }} className="pw-dr pw-d2"><Drop x={0} y={0} /></g>
        <g style={{ '--x': '140px', '--y': '46px', '--s': 0.75 }} className="pw-dr pw-d3"><Drop x={0} y={0} /></g>
        <path d="M86 60 l-8 -7 M82 84 l-9 2 M154 60 l8 -7 M158 84 l9 2" stroke="#CFEAFF" strokeWidth="2.4" strokeLinecap="round" opacity=".8" />
      </g>
    </svg>
  );
}
