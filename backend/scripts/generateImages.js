/**
 * Generates a simple, original SVG illustration for every product
 * (frontend/img/products/<sku>.svg). No photos or logos are used.
 *   node scripts/generateImages.js
 */
const fs = require('fs');
const path = require('path');
const products = require('./products');

const OUT = path.join(__dirname, '..', '..', 'frontend', 'img', 'products');

const PALETTE = {
  Apple: ['#e9ecf2', '#c9d0dc', '#3b4252'],
  Samsung: ['#e3ebfa', '#b8c9ef', '#1d3a8a'],
  Google: ['#e8f3ec', '#bfdcc9', '#1f6b45'],
  Dell: ['#e2f0f7', '#b6d7ea', '#0f5a85'],
  Lenovo: ['#f6e6e6', '#e5baba', '#8c1f1f'],
  HP: ['#e4eefb', '#bdd2f2', '#1b4b9a'],
  Sony: ['#ececec', '#cfcfcf', '#222222'],
  Bose: ['#efe9e2', '#d9cbbb', '#4a3b2b'],
  Logitech: ['#e5f6f4', '#b9e3dd', '#0f6e64'],
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SHAPES = {
  Phones: (c) => `
    <rect x="150" y="50" width="100" height="200" rx="18" fill="${c}" />
    <rect x="157" y="60" width="86" height="180" rx="12" fill="#0f1420" />
    <rect x="182" y="66" width="36" height="8" rx="4" fill="${c}" />
    <rect x="157" y="60" width="86" height="180" rx="12" fill="url(#shine)" />`,
  Laptops: (c) => `
    <rect x="95" y="70" width="210" height="135" rx="10" fill="${c}" />
    <rect x="104" y="79" width="192" height="117" rx="4" fill="#0f1420" />
    <rect x="104" y="79" width="192" height="117" rx="4" fill="url(#shine)" />
    <path d="M70 212 h260 l-14 18 h-232 z" fill="${c}" />
    <rect x="180" y="212" width="40" height="5" rx="2" fill="#0f142033" />`,
  Tablets: (c) => `
    <rect x="120" y="55" width="160" height="200" rx="16" fill="${c}" />
    <rect x="129" y="64" width="142" height="182" rx="8" fill="#0f1420" />
    <rect x="129" y="64" width="142" height="182" rx="8" fill="url(#shine)" />`,
  Audio: (c) => `
    <path d="M125 175 v-35 a75 75 0 0 1 150 0 v35" fill="none" stroke="${c}" stroke-width="14" stroke-linecap="round" />
    <rect x="105" y="160" width="42" height="72" rx="18" fill="${c}" />
    <rect x="253" y="160" width="42" height="72" rx="18" fill="${c}" />
    <rect x="113" y="170" width="26" height="52" rx="12" fill="#0f142022" />
    <rect x="261" y="170" width="26" height="52" rx="12" fill="#0f142022" />`,
  Wearables: (c) => `
    <rect x="172" y="30" width="56" height="70" rx="12" fill="${c}" opacity="0.8" />
    <rect x="172" y="200" width="56" height="70" rx="12" fill="${c}" opacity="0.8" />
    <rect x="145" y="90" width="110" height="120" rx="30" fill="${c}" />
    <rect x="155" y="100" width="90" height="100" rx="22" fill="#0f1420" />
    <circle cx="200" cy="150" r="26" fill="none" stroke="#7dd3a7" stroke-width="5" stroke-dasharray="120 60" />
    <rect x="255" y="130" width="8" height="22" rx="3" fill="${c}" />`,
  Accessories: (c) => `
    <path d="M200 60 c-45 0 -70 35 -70 90 c0 55 25 95 70 95 c45 0 70 -40 70 -95 c0 -55 -25 -90 -70 -90 z" fill="${c}" />
    <path d="M200 60 v70" stroke="#0f142033" stroke-width="4" />
    <rect x="193" y="88" width="14" height="28" rx="7" fill="#0f142044" />
    <path d="M130 150 h140" stroke="#0f142022" stroke-width="3" />`,
};

function svg(product) {
  const [bg1, bg2, ink] = PALETTE[product.brand] || ['#eef1f6', '#cfd6e3', '#333a48'];
  const shape = (SHAPES[product.category] || SHAPES.Accessories)(ink);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" role="img" aria-label="${esc(product.name)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.18"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="400" height="300" fill="url(#bg)"/>
  <circle cx="330" cy="60" r="90" fill="#ffffff" opacity="0.25"/>
  ${shape}
  <text x="20" y="282" font-family="Inter, Helvetica, Arial, sans-serif" font-size="15" font-weight="700" fill="${ink}" opacity="0.75">${esc(product.brand.toUpperCase())}</text>
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
for (const product of products) {
  fs.writeFileSync(path.join(OUT, `${product.sku.toLowerCase()}.svg`), svg(product));
}
fs.writeFileSync(path.join(OUT, 'placeholder.svg'), svg({ name: 'New product', brand: 'Stack@York', category: 'Accessories' }));
console.log(`Generated ${products.length + 1} images in ${OUT}`);
