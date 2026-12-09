const fs = require('fs');
const path = require('path');

function replaceAllText(str) {
  return str
    .replace(/梯子机场/g, '梯子')
    .replace(/机场梯子/g, '梯子')
    .replace(/机场/g, '梯子');
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(json|js|md|css|html)$/.test(e.name)) out.push(p);
  }
  return out;
}

const files = [
  'build.js',
  'package.json',
  ...walk('data'),
  ...walk('src'),
  ...walk('content')
];

let changed = 0;
for (const f of files) {
  if (!fs.existsSync(f)) continue;
  const orig = fs.readFileSync(f, 'utf8');
  let next = replaceAllText(orig);
  if (f === 'build.js') {
    next = next.replace(
      /<h1>[^<]*梯子推荐[^<]*<\/h1>/,
      '<h1>2026梯子推荐</h1>'
    );
    next = next.replace(
      /title:\s*'[^']*梯子推荐[^']*'/,
      "title: '2026梯子推荐：6 家高性价比专线梯子实测排名与价格对比'"
    );
  }
  if (next !== orig) {
    fs.writeFileSync(f, next, 'utf8');
    changed++;
  }
}

// Verify zero leftover 机场 in dist/ after build
console.log('Normalized files:', changed);
