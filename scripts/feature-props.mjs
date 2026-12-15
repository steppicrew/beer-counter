/**
 * The morning after, for the feature graphic: empties, a tipped cocktail
 * glass and a little party debris on a table along the bottom. Drawn with
 * glass-like gradients, highlights and soft shadows rather than flat shapes.
 *
 * Play shows the graphic cropped to ~16:9 (x 68..956) with rounded corners,
 * so props keep clear of the edges and corners: x 110..915, nothing below
 * y 482. Under the text column they stay low (y >= 420) so a four-line
 * tagline never collides with them.
 *
 * Each prop is drawn with its foot at (0,0), upright; the scene places and
 * rotates it.
 */

const defs = `
<defs>
  <linearGradient id="fp-brown" x1="0" x2="1">
    <stop offset="0" stop-color="#1c0d03"/>
    <stop offset="0.16" stop-color="#5a2f0d"/>
    <stop offset="0.34" stop-color="#8d5019"/>
    <stop offset="0.6" stop-color="#5b2f0e"/>
    <stop offset="0.86" stop-color="#2a1405"/>
    <stop offset="1" stop-color="#140902"/>
  </linearGradient>
  <linearGradient id="fp-green" x1="0" x2="1">
    <stop offset="0" stop-color="#06140a"/>
    <stop offset="0.16" stop-color="#1d4426"/>
    <stop offset="0.34" stop-color="#3b6e45"/>
    <stop offset="0.6" stop-color="#1e4627"/>
    <stop offset="0.86" stop-color="#0b2111"/>
    <stop offset="1" stop-color="#040c06"/>
  </linearGradient>
  <linearGradient id="fp-label" x1="0" x2="1">
    <stop offset="0" stop-color="#7d6e55"/>
    <stop offset="0.3" stop-color="#e6d9bd"/>
    <stop offset="0.5" stop-color="#d8c9a8"/>
    <stop offset="1" stop-color="#5e523f"/>
  </linearGradient>
  <linearGradient id="fp-foil" x1="0" x2="1">
    <stop offset="0" stop-color="#4a3a10"/>
    <stop offset="0.35" stop-color="#e8cf72"/>
    <stop offset="0.6" stop-color="#a8892e"/>
    <stop offset="1" stop-color="#3a2c08"/>
  </linearGradient>
  <linearGradient id="fp-glass" x1="0" x2="1">
    <stop offset="0" stop-color="#ffffff" stop-opacity="0.32"/>
    <stop offset="0.12" stop-color="#ffffff" stop-opacity="0.06"/>
    <stop offset="0.3" stop-color="#ffffff" stop-opacity="0.2"/>
    <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.04"/>
    <stop offset="0.88" stop-color="#ffffff" stop-opacity="0.08"/>
    <stop offset="1" stop-color="#ffffff" stop-opacity="0.34"/>
  </linearGradient>
  <linearGradient id="fp-stem" x1="0" x2="1">
    <stop offset="0" stop-color="#ffffff" stop-opacity="0.25"/>
    <stop offset="0.4" stop-color="#ffffff" stop-opacity="0.7"/>
    <stop offset="1" stop-color="#ffffff" stop-opacity="0.15"/>
  </linearGradient>
  <linearGradient id="fp-dregs" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e2a640" stop-opacity="0.75"/>
    <stop offset="1" stop-color="#8a4f12" stop-opacity="0.85"/>
  </linearGradient>
  <radialGradient id="fp-cap" cx="0.38" cy="0.35" r="0.75">
    <stop offset="0" stop-color="#f4f1e8"/>
    <stop offset="0.45" stop-color="#b9b4a6"/>
    <stop offset="1" stop-color="#4c4840"/>
  </radialGradient>
  <radialGradient id="fp-capgold" cx="0.38" cy="0.35" r="0.75">
    <stop offset="0" stop-color="#fff2b8"/>
    <stop offset="0.45" stop-color="#c9a13a"/>
    <stop offset="1" stop-color="#4a3608"/>
  </radialGradient>
  <linearGradient id="fp-table" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#4a3626" stop-opacity="0"/>
    <stop offset="0.35" stop-color="#4a3626" stop-opacity="0.35"/>
    <stop offset="1" stop-color="#2a1d14" stop-opacity="0.7"/>
  </linearGradient>
  <filter id="fp-blur" x="-50%" y="-200%" width="200%" height="500%">
    <feGaussianBlur stdDeviation="4"/>
  </filter>
  <filter id="fp-soft" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="0.8"/>
  </filter>
</defs>`;

const BOTTLE =
  'M-20,-5 Q-20,0 -15,0 L15,0 Q20,0 20,-5 L20,-90 C20,-107 8.5,-111 7.5,-124 L7.5,-146 L-7.5,-146 L-7.5,-124 C-8.5,-111 -20,-107 -20,-90 Z';

function bottle(glass = 'fp-brown', label = true) {
  return `
    <path d="${BOTTLE}" fill="url(#${glass})"/>
    <path d="M-19,-12 Q0,-9 19,-12 L19,-5 Q19,-1 15,-1 L-15,-1 Q-19,-1 -19,-5 Z" fill="url(#fp-dregs)" opacity="0.55"/>
    ${label ? `
    <rect x="-20" y="-72" width="40" height="38" fill="url(#fp-label)"/>
    <ellipse cx="-2" cy="-55" rx="9" ry="7" fill="none" stroke="#7a2418" stroke-width="1.6" opacity="0.8"/>
    <rect x="-12" y="-42" width="20" height="1.6" fill="#5a4a32" opacity="0.7"/>
    <rect x="-7.5" y="-140" width="15" height="12" fill="url(#fp-foil)"/>` : ''}
    <path d="M-13,-86 L-10,-86 L-10,-8 L-13,-8 Z" fill="#fff" opacity="0.38" filter="url(#fp-soft)"/>
    <path d="M-4.5,-144 L-2.8,-144 L-2.8,-122 L-4.5,-120 Z" fill="#fff" opacity="0.4" filter="url(#fp-soft)"/>
    <path d="M14,-84 L15.5,-84 L15.5,-10 L14,-10 Z" fill="#fff" opacity="0.14"/>
    <rect x="-8.6" y="-154" width="17.2" height="9" rx="1.5" fill="url(#fp-foil)"/>`;
}

function shadow(rx, ry = 5, opacity = 0.6) {
  return `<ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" fill="#000" opacity="${opacity}" filter="url(#fp-blur)"/>`;
}

function martini(dregs = false) {
  return `
    ${dregs ? '<path d="M-17,-74 L17,-74 L2.5,-56 L-2.5,-56 Z" fill="url(#fp-dregs)" opacity="0.7"/>' : ''}
    <path d="M-36,-92 L36,-92 L3,-54 L-3,-54 Z" fill="url(#fp-glass)" stroke="#fff" stroke-opacity="0.45" stroke-width="1.2" stroke-linejoin="round"/>
    <ellipse cx="0" cy="-92" rx="36" ry="4.5" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="1.2"/>
    <path d="M-27,-88 L-5,-60" stroke="#fff" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round" filter="url(#fp-soft)"/>
    <rect x="-1.8" y="-55" width="3.6" height="52" fill="url(#fp-stem)"/>
    <ellipse cx="0" cy="-2.5" rx="21" ry="4" fill="url(#fp-glass)" stroke="#fff" stroke-opacity="0.5" stroke-width="1"/>`;
}

function tumbler() {
  return `
    <path d="M-25,-66 L25,-66 L22,0 L-22,0 Z" fill="url(#fp-glass)" stroke="#fff" stroke-opacity="0.4" stroke-width="1.2"/>
    <ellipse cx="0" cy="-66" rx="25" ry="4" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="1.2"/>
    <path d="M-23,-20 Q0,-17 23,-20 L22.4,-11 L-22.4,-11 Z" fill="url(#fp-dregs)" opacity="0.6"/>
    <path d="M-22.4,-11 L22.4,-11 L22,0 L-22,0 Z" fill="#fff" opacity="0.16"/>
    <path d="M-17,-60 L-15,-16" stroke="#fff" stroke-opacity="0.5" stroke-width="2.4" stroke-linecap="round" filter="url(#fp-soft)"/>`;
}

/** A crown cap lying flat, seen from a low angle. */
function cap(gold = false) {
  const teeth = Array.from({ length: 21 }, (_, i) => {
    const a = (i / 21) * Math.PI * 2;
    const r = i % 2 ? 8 : 9.3;
    return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r * 0.45).toFixed(1)}`;
  }).join(' ');
  return `${shadow(11, 3, 0.5)}
    <polygon points="${teeth}" transform="translate(0 -2)" fill="url(#${gold ? 'fp-capgold' : 'fp-cap'})"/>`;
}

function olive() {
  return `${shadow(7, 2, 0.5)}
    <ellipse cx="0" cy="-5" rx="7" ry="5.5" fill="#55701f"/>
    <ellipse cx="2.2" cy="-5.5" rx="2.4" ry="2" fill="#a8321f"/>
    <ellipse cx="-3" cy="-7.5" rx="2" ry="1" fill="#fff" opacity="0.35"/>`;
}

/** A few flakes of confetti lying on the table, flattened by the angle. */
function confetti(spots, seed) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const colors = ['#b8434b', '#c9a23f', '#4f86b8', '#6f9a3c'];
  return spots
    .map(([x, y], i) => {
      const a = Math.round(r() * 180);
      return `<g transform="translate(${x} ${y}) scale(1 0.45) rotate(${a})"><rect x="-4" y="-2" width="8" height="4" fill="${colors[i % colors.length]}" opacity="0.75"/></g>`;
    })
    .join('');
}

/**
 * A curled paper streamer: a helix seen from the side, from (0,0) along the
 * x axis. The back of each turn is drawn darker so it reads as a ribbon
 * twisting through space rather than a scribble.
 */
function coil(length, turns, radius, color, dark, seed = 1) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Paper curls loosely and unevenly: each turn gets its own size and pitch.
  const radii = Array.from({ length: turns + 2 }, () => radius * (0.55 + r() * 0.7));
  const pitch = Array.from({ length: turns + 2 }, () => 0.6 + r() * 0.8);
  const pitchSum = pitch.slice(0, turns).reduce((a, b) => a + b, 0);
  const steps = turns * 36;
  let x = 0;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const u = (i / steps) * turns;
    const k = Math.min(Math.floor(u), turns - 1);
    const f = u - k;
    const rad = radii[k] + (radii[k + 1] - radii[k]) * f;
    const th = u * Math.PI * 2;
    if (i > 0) x += ((pitch[k] / pitchSum) * length) / 36;
    // Width follows the twist of the strip: wide where it faces us.
    pts.push({ x: x + Math.sin(th) * rad * 0.8, y: -rad * (1 - Math.cos(th)) * 0.5, front: Math.cos(th) > 0, w: 1.6 + 3.4 * Math.abs(Math.cos(th * 0.5 + 0.6)) });
  }
  let back = '';
  let front = '';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = `<path d="M${a.x.toFixed(1)},${a.y.toFixed(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)}" stroke-width="${b.w.toFixed(1)}"/>`;
    if (b.front) front += seg;
    else back += seg;
  }
  return `
    <g stroke="${dark}" stroke-linecap="round" fill="none">${back}</g>
    <g stroke="${color}" stroke-linecap="round" fill="none">${front}</g>`;
}

const at = (x, y, rot, body, scale = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})">${body}</g>`;

/** Upright prop with its shadow on the table. */
const standing = (x, y, body, scale = 1, shadowRx = 28) =>
  `${at(x, y, 0, shadow(shadowRx * scale))}${at(x, y, 0, body, scale)}`;

/**
 * Bottle on its side, base at x, neck pointing left (-1) or right (+1),
 * resting on the table; the neck lifts a touch off it.
 */
const lyingBottle = (x, y, dir, glass, scale = 1, label = true) =>
  `${at(x + dir * 75 * scale, y, 0, shadow(80 * scale, 5))}${at(x, y - 20 * scale, dir * 87, bottle(glass, label), scale)}`;

const TABLE_TOP = 395;
const table = `<rect x="0" y="${TABLE_TOP}" width="1024" height="${500 - TABLE_TOP}" fill="url(#fp-table)"/>`;

export const SCENES = {
  none: '',

  /** Empties only: one standing in front of the mat, the rest toppled. */
  bottles: `${defs}${table}
    ${standing(158, 470, bottle('fp-brown'), 1.05)}
    ${lyingBottle(500, 470, 1, 'fp-green', 0.95)}
    ${lyingBottle(905, 476, -1, 'fp-brown', 0.95)}
    ${at(700, 478, 0, cap(true))}${at(470, 480, 0, cap())}${at(240, 478, 0, cap(true))}`,

  /** Empties plus a tipped martini glass, a rocks glass and a few flakes. */
  aftermath: `${defs}${table}
    ${standing(158, 470, bottle('fp-brown'), 1.05)}
    ${standing(218, 476, tumbler(), 0.95, 30)}
    ${lyingBottle(475, 470, 1, 'fp-green', 0.95)}
    ${at(820, 478, 0, shadow(48, 4))}${at(880, 474, -76, martini(), 1)}
    ${at(720, 480, 0, olive())}
    ${at(660, 476, 0, cap(true))}${at(905, 482, 0, cap())}
    ${at(250, 474, -3, coil(165, 4, 26, '#c8494f', '#6e2328', 3))}
    ${at(625, 482, 2, coil(140, 4, 22, '#4f86b8', '#264763', 7))}
    ${at(690, 440, -10, coil(95, 3, 18, '#c9a23f', '#6b5520', 11), 0.9)}
    ${confetti([[520, 480], [552, 466], [720, 482], [745, 470], [880, 462], [300, 478], [345, 468], [260, 482], [400, 474], [430, 462], [600, 458], [615, 478], [790, 462], [830, 482], [860, 470], [905, 466], [370, 482], [455, 482], [575, 470], [680, 466], [805, 476], [215, 482]], 5)}`,
};
