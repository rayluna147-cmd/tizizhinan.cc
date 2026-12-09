const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/articles_manifest.json'), 'utf8'));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const htmlFiles = walk(DIST).filter((f) => f.endsWith('.html'));

function resolveDistPath(href) {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0]);
  if (!clean || clean === '/') return path.join(DIST, 'index.html');
  const rel = clean.replace(/^\//, '');
  let target = path.join(DIST, rel);
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  } else if (!fs.existsSync(target) && fs.existsSync(target + '.html')) {
    target = target + '.html';
  }
  return target;
}

const brokenLinks = [];
const brokenAnchors = [];
const externalLinks = new Set();
const rawMdLeaks = [];
let totalInternalLinks = 0;

// Cache ids per html file
const idCache = new Map();
function getIds(filePath) {
  if (idCache.has(filePath)) return idCache.get(filePath);
  if (!fs.existsSync(filePath)) return new Set();
  const html = fs.readFileSync(filePath, 'utf8');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  idCache.set(filePath, ids);
  return ids;
}

for (const file of htmlFiles) {
  const relFile = path.relative(DIST, file).replace(/\\/g, '/');
  const html = fs.readFileSync(file, 'utf8');

  // Check all hrefs
  for (const m of html.matchAll(/<a\s+[^>]*href="([^"]*)"/gi)) {
    const href = m[1];
    if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) continue;
    if (href.startsWith('http://') || href.startsWith('https://')) {
      externalLinks.add(href);
      continue;
    }
    totalInternalLinks++;
    if (href.startsWith('#')) {
      const anchor = href.slice(1);
      if (anchor && !getIds(file).has(anchor)) {
        brokenAnchors.push({ from: relFile, href });
      }
      continue;
    }
    const target = resolveDistPath(href);
    if (!fs.existsSync(target)) {
      brokenLinks.push({ from: relFile, href });
    } else if (href.includes('#')) {
      const anchor = href.split('#')[1];
      if (anchor && !getIds(target).has(anchor)) {
        brokenAnchors.push({ from: relFile, href });
      }
    }
  }

  // Check raw unrendered markdown links [text](/path) in HTML body
  const body = (html.match(/<main>([\s\S]*?)<\/main>/i) || [])[1] || '';
  const bodyNoCode = body.replace(/<pre>[\s\S]*?<\/pre>/gi, '').replace(/<code>[\s\S]*?<\/code>/gi, '');
  const mdLinkHits = bodyNoCode.match(/\[[^\]]{1,60}\]\(\/[a-z0-9/_-]+\)/gi);
  if (mdLinkHits) {
    rawMdLeaks.push({ file: relFile, sample: mdLinkHits.slice(0, 3) });
  }
}

// Article quality checks
const mdIssues = [];
for (const it of MANIFEST) {
  const p = path.join(ROOT, it.file);
  if (!fs.existsSync(p)) {
    mdIssues.push({ file: it.file, issue: 'MISSING FILE' });
    continue;
  }
  const raw = fs.readFileSync(p, 'utf8');
  if (!raw.startsWith('---')) mdIssues.push({ file: it.file, issue: 'Missing YAML frontmatter' });
  if (raw.includes('本文正在撰写与校准中')) mdIssues.push({ file: it.file, issue: 'Placeholder text found' });
  const fences = (raw.match(/^```/gm) || []).length;
  if (fences % 2 !== 0) mdIssues.push({ file: it.file, issue: `Unclosed code fence (${fences})` });
  if (raw.includes('jichangmom') || raw.includes('机场妈妈')) mdIssues.push({ file: it.file, issue: 'Competitor mention' });
  if (raw.includes('机场')) mdIssues.push({ file: it.file, issue: 'Contains 机场' });
  // Check duplicate frontmatter (if append accidentally wrote frontmatter twice)
  const fmCount = (raw.match(/^title:\s*"/gm) || []).length;
  if (fmCount > 1) mdIssues.push({ file: it.file, issue: `Duplicate frontmatter (${fmCount})` });
}

console.log('=== 全站内链与文章体检报告 ===');
console.log('扫描 HTML 页数:', htmlFiles.length);
console.log('检查内链总数:', totalInternalLinks);
console.log('失效内链数 (404):', brokenLinks.length);
if (brokenLinks.length) {
  const freq = {};
  for (const b of brokenLinks) {
    freq[b.href] = (freq[b.href] || 0) + 1;
  }
  console.log('失效内链汇总 (href -> 次数):', freq);
  console.log('前 20 条样例:', brokenLinks.slice(0, 20));
}
console.log('失效锚点数 (#id):', brokenAnchors.length);
if (brokenAnchors.length) console.log('失效锚点样例:', brokenAnchors.slice(0, 15));
console.log('未渲染 Markdown 链接残留页数:', rawMdLeaks.length);
if (rawMdLeaks.length) console.log('未渲染 Markdown 样例:', rawMdLeaks.slice(0, 10));
console.log('文章结构/质量异常数:', mdIssues.length);
if (mdIssues.length) console.log('异常列表:', mdIssues);
console.log('外链总数 (唯一):', externalLinks.size);
for (const u of externalLinks) console.log('  外链:', u);
