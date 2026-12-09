const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const AIRPORTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/airports.json'), 'utf8'));
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/articles_manifest.json'), 'utf8'));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const distFiles = walk(DIST);
const htmlFiles = distFiles.filter((f) => f.endsWith('.html'));

let jichangHits = 0;
let competitorHits = 0;
let aiClicheFiles = 0;
const cliches = ['综上所述', '总而言之', '在当今数字化时代', '让我们深入探讨'];

for (const f of distFiles) {
  if (!/\.(html|xml|json|txt)$/.test(f)) continue;
  const txt = fs.readFileSync(f, 'utf8');
  const jm = txt.match(/机场/g);
  if (jm) jichangHits += jm.length;
  if (/jichangmom|机场妈妈/i.test(txt)) competitorHits++;
  if (f.endsWith('.html') && cliches.some((c) => txt.includes(c))) aiClicheFiles++;
}

// Verify 95 articles
const bySec = {};
let minChars = Infinity;
let totalChars = 0;
let missing = 0;
for (const it of MANIFEST) {
  bySec[it.section] ||= { total: 0, done: 0, chars: 0 };
  bySec[it.section].total++;
  const p = path.join(ROOT, it.file);
  if (!fs.existsSync(p)) { missing++; continue; }
  const len = fs.readFileSync(p, 'utf8').replace(/\s+/g, '').length;
  bySec[it.section].done++;
  bySec[it.section].chars += len;
  totalChars += len;
  if (len < minChars) minChars = len;
}

// Verify /go/* redirects
let goOk = 0;
for (const a of AIRPORTS) {
  const goFile = path.join(DIST, 'go', a.slug, 'index.html');
  if (fs.existsSync(goFile) && fs.readFileSync(goFile, 'utf8').includes(a.affUrl)) goOk++;
}

// Verify homepage H1
const homeHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const homeH1 = (homeHtml.match(/<h1[^>]*>(.*?)<\/h1>/) || [])[1];

// Verify sitemaps & feeds
const requiredFiles = ['sitemap.xml', 'sitemap-main.xml', 'sitemap-reviews.xml', 'sitemap-compare.xml', 'sitemap-topics.xml', 'sitemap-guides.xml', 'robots.txt', 'rss.xml', 'search-index.json'];
const missingSys = requiredFiles.filter((f) => !fs.existsSync(path.join(DIST, f)));

console.log('=== 全站验收报告 ===');
console.log('HTML 页面总数:', htmlFiles.length);
console.log('文章总数:', MANIFEST.length, '| 缺失:', missing, '| 总字数:', totalChars.toLocaleString(), '| 单篇最短:', minChars.toLocaleString(), '字');
console.table(bySec);
console.log('首页 H1:', homeH1);
console.log('「机场」残留次数:', jichangHits);
console.log('竞品词残留文件数:', competitorHits);
console.log('高频 AI 八股词命中页数:', aiClicheFiles);
console.log('6 家 /go/ 推广跳转校验:', `${goOk} / ${AIRPORTS.length}`);
console.log('SEO 系统文件缺失:', missingSys.length ? missingSys : '无（全部就绪）');

if (missing > 0 || jichangHits > 0 || competitorHits > 0 || goOk !== AIRPORTS.length || missingSys.length > 0 || homeH1 !== '2026梯子推荐') {
  process.exit(1);
}
console.log('ALL CHECKS PASSED!');
