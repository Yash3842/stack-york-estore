/**
 * Builds the photo credits from scripts/photos.js:
 *   frontend/credits.html            - the public credits page (licences require attribution)
 *   frontend/data/photo-credits.json - url -> credit, used for the caption under product photos
 * Run:  node scripts/buildCredits.js
 */
const fs = require('fs');
const path = require('path');
const photos = require('./photos');
const products = require('./products');

const FRONT = path.join(__dirname, '..', '..', 'frontend');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nameOf = Object.fromEntries(products.map((p) => [p.sku, p.name]));

const byUrl = {};
const rows = [];
for (const [sku, list] of Object.entries(photos)) {
  for (const ph of list) {
    byUrl[ph.url] = { author: ph.author, license: ph.license, licenseUrl: ph.licenseUrl, page: ph.page, note: ph.note || '' };
    const lic = ph.licenseUrl ? `<a href="${esc(ph.licenseUrl)}" rel="license noopener" target="_blank">${esc(ph.license)}</a>` : esc(ph.license);
    rows.push(`<tr><td>${esc(nameOf[sku] || sku)}${ph.note ? `<br><span class="muted small">${esc(ph.note)}</span>` : ''}</td>
      <td><a href="${esc(ph.page)}" target="_blank" rel="noopener"><img src="${esc(ph.url)}" alt="" loading="lazy" style="width:72px;aspect-ratio:4/3;object-fit:cover;border-radius:6px"></a></td>
      <td><a href="${esc(ph.page)}" target="_blank" rel="noopener">${esc(ph.title)}</a></td><td>${esc(ph.author)}</td><td>${lic}</td></tr>`);
  }
}

fs.mkdirSync(path.join(FRONT, 'data'), { recursive: true });
fs.writeFileSync(path.join(FRONT, 'data', 'photo-credits.json'), JSON.stringify(byUrl));
fs.writeFileSync(path.join(FRONT, 'credits.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Photo credits - Stack@York</title>
  <link rel="icon" href="img/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="css/style.css">
</head>
<body>
  <main id="main">
    <span class="eyebrow">Photo credits</span>
    <h1>Product photos</h1>
    <p class="muted" style="max-width:70ch">Product photos are real photographs from <a href="https://commons.wikimedia.org" target="_blank" rel="noopener">Wikimedia Commons</a>, used under the free licences listed below, unchanged except for size. Where no free photo of a product exists, the store shows an original illustration instead. Product names are trademarks of their owners; Stack@York is a student demo store and is not affiliated with any brand.</p>
    <div class="card" style="overflow-x:auto">
      <table class="data">
        <thead><tr><th>Product</th><th>Photo</th><th>File</th><th>Author</th><th>Licence</th></tr></thead>
        <tbody>
${rows.join('\n')}
        </tbody>
      </table>
    </div>
  </main>
  <script src="js/config.js"></script>
  <script src="js/api.js"></script>
  <script src="js/ui.js"></script>
</body>
</html>
`);
console.log(`Credits for ${rows.length} photos written`);
