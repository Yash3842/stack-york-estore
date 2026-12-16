/**
 * Generates original SVG illustrations for every product - no photos or logos:
 *   frontend/img/products/<sku>.svg            main image (first colour, front)
 *   frontend/img/products/<sku>-<colour>.svg   front view in each colour
 *   frontend/img/products/<sku>-back.svg       back / second view
 * Run:  node scripts/generateImages.js
 */
const fs = require('fs');
const path = require('path');
const products = require('./products');

const OUT = path.join(__dirname, '..', '..', 'frontend', 'img', 'products');

const BG = {
  Apple: ['#f4f1ea', '#e4dfd3'], Samsung: ['#eef0e8', '#d9ddcd'], Google: ['#f2f0e6', '#e0e4d6'],
  Dell: ['#f0eee9', '#dcd8cd'], Lenovo: ['#f4eee7', '#e5d7c8'], HP: ['#eef0eb', '#d8dcd1'],
  Sony: ['#eeedea', '#d7d5cd'], Bose: ['#f2ede5', '#e1d6c5'], Logitech: ['#eef1e8', '#d6ddc8'],
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Lighter / darker version of a #rrggbb colour (amount -1..1). */
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  const r = mix((n >> 16) & 255); const g = mix((n >> 8) & 255); const b = mix(n & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

const SCREEN = '#10131a';
const lens = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#1b1d22"/><circle cx="${cx}" cy="${cy}" r="${r * 0.62}" fill="#2c3340"/><circle cx="${cx - r * 0.25}" cy="${cy - r * 0.25}" r="${r * 0.18}" fill="#8fa3c0" opacity="0.7"/>`;
const shadow = (cx, cy, rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="9" fill="#000" opacity="0.10"/>`;
const wallpaper = (x, y, w, h, r, tint) => `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${SCREEN}"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#wall)" opacity="0.9"/>
  <circle cx="${x + w * 0.3}" cy="${y + h * 0.35}" r="${Math.min(w, h) * 0.35}" fill="${tint}" opacity="0.35"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#shine)"/>`;

/** What kind of thing to draw, from the category and name. */
function kindOf(p) {
  if (p.category === 'Audio') {
    if (/AirPods|WF-/.test(p.name)) return 'earbuds';
    if (/SoundLink/.test(p.name)) return 'speaker';
    return 'headphones';
  }
  if (p.category === 'Accessories') {
    if (/Mouse|MX Master/.test(p.name)) return 'mouse';
    if (/Keys/.test(p.name)) return 'keyboard';
    if (/MagSafe/.test(p.name)) return 'puck';
    return 'charger';
  }
  return p.category.toLowerCase();
}

const DRAW = {
  phones: {
    front: (c, p) => `${shadow(200, 262, 70)}
      <rect x="148" y="34" width="104" height="222" rx="22" fill="${shade(c, -0.25)}"/>
      <rect x="150" y="36" width="100" height="218" rx="20" fill="${c}"/>
      ${wallpaper(156, 42, 88, 206, 15, shade(c, 0.1))}
      ${p.brand === 'Apple' ? '<rect x="182" y="50" width="36" height="10" rx="5" fill="#000"/>' : '<circle cx="200" cy="53" r="4" fill="#000"/>'}
      <text x="200" y="110" text-anchor="middle" font-family="DM Sans, Arial" font-size="22" font-weight="600" fill="#fff" opacity="0.9">9:41</text>`,
    back: (c, p) => {
      let cams;
      if (p.brand === 'Apple' && /Pro/.test(p.name)) cams = `<rect x="160" y="46" width="52" height="56" rx="14" fill="${shade(c, -0.12)}"/>${lens(174, 61, 9)}${lens(174, 87, 9)}${lens(198, 74, 9)}`;
      else if (p.brand === 'Apple') cams = `<rect x="162" y="46" width="30" height="56" rx="14" fill="${shade(c, -0.12)}"/>${lens(177, 61, 9)}${lens(177, 87, 9)}`;
      else if (p.brand === 'Google') cams = `<rect x="150" y="62" width="100" height="26" rx="13" fill="${shade(c, -0.3)}"/>${lens(176, 75, 8)}${lens(198, 75, 8)}${p.name.includes('Pro') ? lens(220, 75, 8) : ''}`;
      else cams = `${lens(172, 58, 9)}${lens(172, 82, 9)}${lens(172, 106, 9)}${p.name.includes('Ultra') ? lens(194, 62, 6) : ''}`;
      return `${shadow(200, 262, 70)}
        <rect x="148" y="34" width="104" height="222" rx="22" fill="${shade(c, -0.25)}"/>
        <rect x="150" y="36" width="100" height="218" rx="20" fill="${c}"/>
        <rect x="150" y="36" width="100" height="218" rx="20" fill="url(#shine)"/>${cams}`;
    },
  },
  laptops: {
    front: (c) => `${shadow(200, 250, 150)}
      <rect x="92" y="52" width="216" height="146" rx="10" fill="${shade(c, -0.2)}"/>
      ${wallpaper(100, 60, 200, 130, 4, shade(c, 0.15))}
      <path d="M62 204 h276 l-16 26 h-244 z" fill="${c}"/>
      <path d="M62 204 h276 l-3 5 h-270 z" fill="${shade(c, 0.25)}"/>
      <rect x="176" y="212" width="48" height="6" rx="3" fill="${shade(c, -0.18)}"/>`,
    back: (c) => `${shadow(200, 252, 150)}
      <path d="M80 220 L110 70 h180 l30 150 z" fill="${shade(c, -0.15)}"/>
      <path d="M86 216 L114 76 h172 l28 140 z" fill="${c}"/>
      <path d="M86 216 L114 76 h172 l28 140 z" fill="url(#shine)"/>
      <circle cx="200" cy="146" r="12" fill="${shade(c, -0.1)}"/>
      <rect x="78" y="220" width="244" height="10" rx="4" fill="${shade(c, -0.3)}"/>`,
  },
  tablets: {
    front: (c) => `${shadow(200, 262, 95)}
      <rect x="112" y="40" width="176" height="216" rx="18" fill="${shade(c, -0.2)}"/>
      <rect x="114" y="42" width="172" height="212" rx="16" fill="${c}"/>
      ${wallpaper(122, 50, 156, 196, 9, shade(c, 0.1))}`,
    back: (c) => `${shadow(200, 262, 95)}
      <rect x="112" y="40" width="176" height="216" rx="18" fill="${shade(c, -0.2)}"/>
      <rect x="114" y="42" width="172" height="212" rx="16" fill="${c}"/>
      <rect x="114" y="42" width="172" height="212" rx="16" fill="url(#shine)"/>
      <rect x="126" y="54" width="26" height="26" rx="9" fill="${shade(c, -0.12)}"/>${lens(139, 67, 7)}`,
  },
  headphones: {
    front: (c) => `${shadow(200, 256, 105)}
      <path d="M118 178 v-46 a82 82 0 0 1 164 0 v46" fill="none" stroke="${shade(c, -0.2)}" stroke-width="16" stroke-linecap="round"/>
      <path d="M118 178 v-46 a82 82 0 0 1 164 0 v46" fill="none" stroke="${c}" stroke-width="10" stroke-linecap="round"/>
      <rect x="92" y="150" width="54" height="92" rx="26" fill="${c}"/>
      <rect x="254" y="150" width="54" height="92" rx="26" fill="${c}"/>
      <rect x="132" y="162" width="18" height="68" rx="9" fill="${shade(c, -0.3)}"/>
      <rect x="250" y="162" width="18" height="68" rx="9" fill="${shade(c, -0.3)}"/>
      <rect x="92" y="150" width="54" height="92" rx="26" fill="url(#shine)"/>`,
    back: (c) => `${shadow(200, 256, 80)}
      <path d="M200 64 a70 70 0 0 1 0 0" fill="none"/>
      <rect x="182" y="40" width="36" height="60" rx="18" fill="${shade(c, -0.2)}"/>
      <ellipse cx="200" cy="170" rx="74" ry="82" fill="${shade(c, -0.15)}"/>
      <ellipse cx="200" cy="170" rx="66" ry="74" fill="${c}"/>
      <ellipse cx="200" cy="170" rx="66" ry="74" fill="url(#shine)"/>
      <circle cx="240" cy="210" r="5" fill="${shade(c, -0.35)}"/>`,
  },
  earbuds: {
    front: (c) => `${shadow(200, 252, 90)}
      <rect x="128" y="120" width="144" height="118" rx="34" fill="${shade(c, -0.12)}"/>
      <rect x="128" y="120" width="144" height="40" rx="20" fill="${c}"/>
      <rect x="128" y="158" width="144" height="3" fill="${shade(c, -0.25)}"/>
      <circle cx="200" cy="200" r="4" fill="#7fbf7a"/>
      <rect x="128" y="120" width="144" height="118" rx="34" fill="url(#shine)"/>`,
    back: (c) => `${shadow(200, 252, 90)}
      <circle cx="160" cy="130" r="30" fill="${c}"/><rect x="152" y="140" width="16" height="80" rx="8" fill="${c}"/>
      <circle cx="160" cy="124" r="12" fill="${shade(c, -0.35)}"/>
      <circle cx="240" cy="130" r="30" fill="${c}"/><rect x="232" y="140" width="16" height="80" rx="8" fill="${c}"/>
      <circle cx="240" cy="124" r="12" fill="${shade(c, -0.35)}"/>`,
  },
  speaker: {
    front: (c) => `${shadow(200, 248, 120)}
      <rect x="86" y="96" width="228" height="140" rx="44" fill="${c}"/>
      <rect x="104" y="112" width="192" height="108" rx="34" fill="url(#grille)"/>
      <rect x="86" y="96" width="228" height="140" rx="44" fill="url(#shine)"/>
      <rect x="290" y="70" width="10" height="36" rx="5" fill="${shade(c, -0.25)}"/>`,
    back: (c) => `${shadow(200, 248, 120)}
      <rect x="86" y="96" width="228" height="140" rx="44" fill="${shade(c, -0.08)}"/>
      <circle cx="160" cy="166" r="12" fill="${shade(c, -0.3)}"/><circle cx="200" cy="166" r="12" fill="${shade(c, -0.3)}"/><circle cx="240" cy="166" r="12" fill="${shade(c, -0.3)}"/>`,
  },
  wearables: {
    front: (c) => `${shadow(200, 268, 70)}
      <rect x="166" y="22" width="68" height="84" rx="16" fill="${shade(c, -0.1)}"/>
      <rect x="166" y="196" width="68" height="84" rx="16" fill="${shade(c, -0.1)}"/>
      <rect x="140" y="86" width="120" height="130" rx="34" fill="${c}"/>
      <rect x="150" y="96" width="100" height="110" rx="26" fill="${SCREEN}"/>
      <circle cx="200" cy="151" r="30" fill="none" stroke="#a9c28a" stroke-width="6" stroke-dasharray="130 60" stroke-linecap="round"/>
      <circle cx="200" cy="151" r="20" fill="none" stroke="#e48f9a" stroke-width="6" stroke-dasharray="80 50" stroke-linecap="round"/>
      <rect x="260" y="128" width="9" height="26" rx="4" fill="${shade(c, -0.2)}"/>`,
    back: (c) => `${shadow(200, 268, 70)}
      <rect x="166" y="22" width="68" height="84" rx="16" fill="${shade(c, -0.1)}"/>
      <rect x="166" y="196" width="68" height="84" rx="16" fill="${shade(c, -0.1)}"/>
      <rect x="140" y="86" width="120" height="130" rx="34" fill="${c}"/>
      <circle cx="200" cy="151" r="40" fill="${shade(c, -0.18)}"/>
      <circle cx="200" cy="151" r="24" fill="#20242b"/><circle cx="192" cy="146" r="4" fill="#d55"/><circle cx="208" cy="146" r="4" fill="#5c5"/>`,
  },
  mouse: {
    front: (c) => `${shadow(200, 256, 70)}
      <path d="M200 50 c-52 0 -76 44 -76 100 c0 62 30 102 76 102 c46 0 76 -40 76 -102 c0 -56 -24 -100 -76 -100 z" fill="${c}"/>
      <path d="M200 50 v80" stroke="${shade(c, -0.3)}" stroke-width="3"/>
      <rect x="192" y="76" width="16" height="32" rx="8" fill="${shade(c, -0.35)}"/>
      <path d="M200 50 c-52 0 -76 44 -76 100 c0 62 30 102 76 102" fill="url(#shine)"/>`,
    back: (c) => `${shadow(200, 252, 110)}
      <path d="M92 210 c0 -70 50 -120 120 -120 c50 0 96 34 96 90 c0 26 -14 40 -40 40 h-150 c-18 0 -26 -4 -26 -10 z" fill="${c}"/>
      <rect x="250" y="120" width="30" height="10" rx="5" fill="${shade(c, -0.3)}"/>`,
  },
  keyboard: {
    front: (c) => {
      let keys = '';
      for (let r = 0; r < 4; r += 1) for (let k = 0; k < 12; k += 1) keys += `<rect x="${72 + k * 22}" y="${118 + r * 22}" width="18" height="18" rx="4" fill="${shade(c, -0.35)}"/>`;
      return `${shadow(200, 222, 150)}<rect x="60" y="104" width="280" height="110" rx="14" fill="${c}"/>${keys}<rect x="138" y="206" width="124" height="0" />`;
    },
    back: (c) => `${shadow(200, 222, 150)}<path d="M60 200 l20 -70 h240 l20 70 z" fill="${shade(c, -0.1)}"/><rect x="60" y="200" width="280" height="14" rx="6" fill="${c}"/>`,
  },
  charger: {
    front: (c) => `${shadow(200, 250, 60)}
      <rect x="148" y="96" width="104" height="140" rx="26" fill="${c}"/>
      <rect x="148" y="96" width="104" height="140" rx="26" fill="url(#shine)"/>
      <rect x="186" y="200" width="28" height="10" rx="5" fill="${shade(c, -0.45)}"/>
      <rect x="176" y="60" width="10" height="38" rx="3" fill="#b8b6ae"/><rect x="214" y="60" width="10" height="38" rx="3" fill="#b8b6ae"/>`,
    back: (c) => `${shadow(200, 250, 60)}
      <rect x="148" y="96" width="104" height="140" rx="26" fill="${shade(c, -0.08)}"/>
      <path d="M200 236 c0 20 -60 10 -90 30" stroke="${c}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
  },
  puck: {
    front: (c) => `${shadow(200, 230, 90)}
      <circle cx="200" cy="150" r="80" fill="${shade(c, -0.12)}"/>
      <circle cx="200" cy="150" r="72" fill="${c}"/>
      <circle cx="200" cy="150" r="54" fill="none" stroke="${shade(c, -0.15)}" stroke-width="3"/>
      <path d="M200 230 c0 20 30 40 120 40" stroke="${c}" stroke-width="10" fill="none" stroke-linecap="round"/>`,
    back: (c) => `${shadow(200, 230, 90)}
      <ellipse cx="200" cy="170" rx="80" ry="34" fill="${shade(c, -0.15)}"/><ellipse cx="200" cy="160" rx="80" ry="34" fill="${c}"/>`,
  },
};

function svg(product, colour, view) {
  const [bg1, bg2] = BG[product.brand] || ['#f3efe6', '#e2dccd'];
  const draw = DRAW[kindOf(product)] || DRAW.charger;
  const body = (draw[view] || draw.front)(colour, product);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" role="img" aria-label="${esc(product.name)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.22"/><stop offset="0.55" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
    <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3550"/><stop offset="1" stop-color="#0f1320"/></linearGradient>
    <pattern id="grille" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${shade(colour, -0.25)}"/><circle cx="4" cy="4" r="1.6" fill="${shade(colour, -0.5)}"/></pattern>
  </defs>
  <rect width="400" height="300" fill="url(#bg)"/>
  <circle cx="335" cy="55" r="95" fill="#ffffff" opacity="0.3"/>
  ${body}
  <text x="18" y="284" font-family="DM Mono, Menlo, monospace" font-size="13" font-weight="500" fill="#2f2e2a" opacity="0.7">${esc(product.brand)}</text>
</svg>
`;
}

const toSlug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

fs.mkdirSync(OUT, { recursive: true });
let count = 0;
for (const product of products) {
  const sku = product.sku.toLowerCase();
  const colours = product.options?.find((o) => o.name === 'Colour')?.values || [{ label: 'Default', hex: '#3a3a3c' }];
  fs.writeFileSync(path.join(OUT, `${sku}.svg`), svg(product, colours[0].hex, 'front')); count += 1;
  for (const c of colours) { fs.writeFileSync(path.join(OUT, `${sku}-${toSlug(c.label)}.svg`), svg(product, c.hex, 'front')); count += 1; }
  fs.writeFileSync(path.join(OUT, `${sku}-back.svg`), svg(product, colours[0].hex, 'back')); count += 1;
}
fs.writeFileSync(path.join(OUT, 'placeholder.svg'), svg({ name: 'New product', brand: 'Stack@York', category: 'Accessories' }, '#4b5a23', 'front'));
console.log(`Generated ${count + 1} images in ${OUT}`);
