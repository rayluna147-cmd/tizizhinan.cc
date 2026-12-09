const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8'));
const KEY = fs.readFileSync(path.join(ROOT, 'data/indexnow.key'), 'utf8').trim();
const HOST = new URL(SITE.domain).host;
const KEY_LOCATION = `${SITE.domain}/${KEY}.txt`;

function collectUrlsFromSitemaps() {
  const maps = [
    'sitemap-main.xml',
    'sitemap-reviews.xml',
    'sitemap-compare.xml',
    'sitemap-topics.xml',
    'sitemap-guides.xml'
  ];
  const urls = new Set();
  for (const m of maps) {
    const p = path.join(DIST, m);
    if (!fs.existsSync(p)) continue;
    const xml = fs.readFileSync(p, 'utf8');
    for (const match of xml.matchAll(/<loc>(.*?)<\/loc>/g)) {
      urls.add(match[1].trim());
    }
  }
  return [...urls];
}

async function run() {
  const urlList = collectUrlsFromSitemaps();
  console.log(`准备通过 IndexNow 提交 ${urlList.length} 个 URL...`);
  console.log(`验证文件地址: ${KEY_LOCATION}`);

  // 1. 先检查线上验证文件是否已部署就绪
  try {
    const check = await fetch(KEY_LOCATION, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const body = (await check.text()).trim();
    if (check.status !== 200 || body !== KEY) {
      console.log(`⚠️ 线上验证文件尚未生效 (HTTP ${check.status})，请先确认自定义域名 ${HOST} 已绑定且 Cloudflare 部署完成后再运行 npm run indexnow`);
      process.exit(2);
    }
    console.log('✅ 线上 IndexNow 验证文件校验通过！');
  } catch (e) {
    console.log(`⚠️ 无法访问 ${KEY_LOCATION} (${e.message})，请先确认域名已解析并部署完成后再运行 npm run indexnow`);
    process.exit(2);
  }

  // 2. 向 IndexNow 官方与 Bing 节点推送全部 URL
  const payload = {
    host: HOST,
    key: KEY,
    keyLocation: KEY_LOCATION,
    urlList
  };

  for (const endpoint of ['https://api.indexnow.org/indexnow', 'https://www.bing.com/indexnow']) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const text = await res.text();
    console.log(`POST ${endpoint} -> HTTP ${res.status} ${res.statusText} ${text ? '| ' + text.slice(0, 200) : ''}`);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
