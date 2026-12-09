const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8'));
const AIRPORTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/airports.json'), 'utf8'));
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/articles_manifest.json'), 'utf8'));

const SECTION_LABELS = {
  reviews: '梯子测评',
  compare: '梯子对比',
  recommend: '分类推荐',
  guides: '选购指南',
  wiki: '百科词典',
  network: '线路与地区',
  clients: '客户端教程',
  ai: 'AI 网络指南',
  issues: '故障排查'
};

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function writeOut(relPath, content) {
  const full = path.join(DIST, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    meta[k] = v;
  }
  return { meta, body: m[2] };
}

function renderInline(str) {
  let s = esc(str);
  // inline code first
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => {
    codes.push('<code>' + c + '</code>');
    return '\x00CODE' + (codes.length - 1) + '\x00';
  });
  // links [text](url)
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, url) => {
    const ext = url.startsWith('http') || url.startsWith('/go/');
    const rel = url.startsWith('/go/') ? ' rel="nofollow sponsored noopener" target="_blank"' : (ext ? ' rel="noopener" target="_blank"' : '');
    return `<a href="${url}"${rel}>${text}</a>`;
  });
  // bold & italic
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  // restore code
  s = s.replace(/\x00CODE(\d+)\x00/g, (_, i) => codes[Number(i)]);
  return s;
}

function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const toc = [];
  let i = 0;
  let hCount = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank
    if (!line.trim()) { i++; continue; }

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code${lang ? ` class="lang-${esc(lang)}"` : ''}>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // Headings
    const hm = line.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const lvl = hm[1].length;
      const text = hm[2].trim();
      const id = 'sec-' + (++hCount);
      if (lvl === 2 || lvl === 3) toc.push({ level: lvl, id, text: text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*_]/g, '') });
      const tag = lvl === 1 ? 'h2' : 'h' + lvl;
      out.push(`<${tag} id="${id}">${renderInline(text)}</${tag}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      out.push('<hr>');
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const buf = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(`<blockquote><p>${buf.map(renderInline).join('<br>')}</p></blockquote>`);
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
      const splitRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      let tbl = '<div class="table-wrap"><table><thead><tr>' + headers.map((h) => `<th>${renderInline(h)}</th>`).join('') + '</tr></thead><tbody>';
      for (const r of rows) {
        tbl += '<tr>' + headers.map((_, ci) => `<td>${renderInline(r[ci] || '')}</td>`).join('') + '</tr>';
      }
      tbl += '</tbody></table></div>';
      out.push(tbl);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i++;
      }
      out.push('<ul>' + items.map((it) => `<li>${renderInline(it)}</li>`).join('') + '</ul>');
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      out.push('<ol>' + items.map((it) => `<li>${renderInline(it)}</li>`).join('') + '</ol>');
      continue;
    }

    // Paragraph
    const pbuf = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|>|---+|\s*[-*+]\s+|\s*\d+\.\s+)/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1]))
    ) {
      pbuf.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${renderInline(pbuf.join(' '))}</p>`);
  }

  return { html: out.join('\n'), toc };
}

function renderAirportCard(a, opts = {}) {
  const hideReviewBtn = !!opts.hideReviewBtn;
  return `<article class="airport-card rank-${a.rank}">
    <div class="airport-card-top">
      <div class="rank-num">#${a.rank}</div>
      <div class="airport-title-wrap">
        <h3><a href="/reviews/${a.slug}/" style="color:var(--ink)">${esc(a.name)}</a> <span class="badge ${a.rank <= 2 ? 'badge-top' : 'badge-accent'}">${esc(a.tier)}</span></h3>
        <small>${esc(a.enName)} · ${esc(a.lineType)} · ${esc(a.protocol)}</small>
      </div>
      <div class="score-chip"><b>${a.score}</b><span>综合评分</span></div>
    </div>
    <p class="airport-tagline">${esc(a.tagline)}</p>
    <div class="plan-highlight">
      <div><span>首推 / 亮点套餐</span><strong>${esc(a.featuredPlan.name)} · ¥${a.featuredPlan.price}/${esc(a.featuredPlan.cycle)}</strong></div>
      <div><span>月付入门档</span><strong>¥${a.entryMonthly.price}/月 · ${a.entryMonthly.trafficGb}GB</strong></div>
    </div>
    <div class="tag-row">${a.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join('')}</div>
    <div class="airport-actions">
      <a class="btn btn-primary btn-sm" href="${a.goPath}" rel="nofollow sponsored noopener" target="_blank">前往 ${esc(a.name)} 官网 →</a>
      <button class="coupon-btn" type="button" data-copy="${esc(a.coupon)}" title="点击复制优惠码">优惠码: ${esc(a.coupon)} (复制)</button>
      ${hideReviewBtn ? '' : `<a class="btn btn-outline btn-sm" href="/reviews/${a.slug}/">完整测评</a>`}
    </div>
  </article>`;
}

function renderCompareTable(list) {
  return `<div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>排名</th>
          <th>梯子名称</th>
          <th>线路 / 协议</th>
          <th>首推套餐</th>
          <th>月付入门</th>
          <th>客户端支持</th>
          <th>专属优惠码</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        ${list.map((a) => `<tr>
          <td><strong>#${a.rank}</strong></td>
          <td><a href="/reviews/${a.slug}/"><strong>${esc(a.name)}</strong></a><br><small style="color:var(--muted)">${esc(a.enName)}</small></td>
          <td>${esc(a.lineType)}<br><small style="color:var(--muted)">${esc(a.protocol)}</small></td>
          <td><strong>${esc(a.featuredPlan.name)}</strong><br><small style="color:var(--muted)">¥${a.featuredPlan.price}/${esc(a.featuredPlan.cycle)} · ${esc(a.featuredPlan.traffic)}</small></td>
          <td>¥${a.entryMonthly.price}/月 · ${a.entryMonthly.trafficGb}GB<br><small style="color:var(--muted)">约 ¥${a.entryMonthly.unitPrice.toFixed(2)}/GB</small></td>
          <td><small>${esc(a.clients)}</small></td>
          <td><button class="coupon-btn" type="button" data-copy="${esc(a.coupon)}">${esc(a.coupon)}</button></td>
          <td style="white-space:nowrap">
            <a class="btn btn-primary btn-sm" href="${a.goPath}" rel="nofollow sponsored noopener" target="_blank">官网</a>
            <a class="btn btn-outline btn-sm" href="/reviews/${a.slug}/">测评</a>
          </td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>`;
}

function renderInlinePickBox() {
  const top1 = AIRPORTS[0];
  const top2 = AIRPORTS[1];
  return `<div class="inline-pick">
    <div>
      <div style="margin-bottom:4px"><span class="badge badge-top">2026 编辑部实测首推</span></div>
      <strong>第 1 名 ${esc(top1.name)}（¥89/年·50GB/月，码 <code>${esc(top1.coupon)}</code>）</strong> ·
      <strong>第 2 名 ${esc(top2.name)}（¥96/年·60GB/月 + 不限时包，码 <code>${esc(top2.coupon)}</code>）</strong>
      <div style="font-size:13.5px;color:var(--muted);margin-top:4px">均为 IEPL/IPLC 专线，支持主流客户端，新手闭眼选前两名基本不踩坑。</div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <a class="btn btn-primary btn-sm" href="${top1.goPath}" rel="nofollow sponsored noopener" target="_blank">直达光年梯 →</a>
      <a class="btn btn-outline btn-sm" href="${top2.goPath}" rel="nofollow sponsored noopener" target="_blank">直达极连云 →</a>
    </div>
  </div>`;
}

function renderLayout({ title, description, canonicalPath, bodyHtml, keywords = [], ogType = 'website', noindex = false, breadcrumbs = [], jsonLdExtra = [] }) {
  const fullUrl = SITE.domain + canonicalPath;
  const fullTitle = title.includes(SITE.name) ? title : `${title} - ${SITE.name}`;
  const kwList = [...new Set([...keywords, ...SITE.keywords.slice(0, 6)])].join(',');

  const graph = [
    {
      '@type': 'Organization',
      '@id': SITE.domain + '/#org',
      name: SITE.name,
      url: SITE.domain + '/'
    },
    {
      '@type': 'WebSite',
      '@id': SITE.domain + '/#site',
      url: SITE.domain + '/',
      name: SITE.name,
      alternateName: SITE.tagline,
      inLanguage: 'zh-CN',
      publisher: { '@id': SITE.domain + '/#org' },
      potentialAction: {
        '@type': 'SearchAction',
        target: SITE.domain + '/search/?q={search_term_string}',
        'query-input': 'required name=search_term_string'
      }
    }
  ];

  if (breadcrumbs.length) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbs.map((b, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: b.label,
        item: SITE.domain + b.href
      }))
    });
  }
  for (const ex of jsonLdExtra) graph.push(ex);

  const navHtml = SITE.nav
    .map((n) => `<a href="${n.href}"${canonicalPath === n.href ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`)
    .join('');

  const moreHtml = SITE.moreNav
    .map((n) => `<a href="${n.href}">${esc(n.label)}</a>`)
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<meta name="keywords" content="${esc(kwList)}">
<link rel="canonical" href="${esc(fullUrl)}">
<meta name="robots" content="${noindex ? 'noindex,nofollow' : 'index,follow,max-image-preview:large,max-snippet:-1'}">
<meta name="theme-color" content="#0f766e">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:locale" content="zh_CN">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(fullUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(fullTitle)}">
<meta name="twitter:description" content="${esc(description)}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(SITE.name)}" href="/rss.xml">
<link rel="stylesheet" href="/assets/app.css?v=20261209">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>
</head>
<body>
<header class="site-header">
  <div class="container header-inner">
    <a class="brand-link" href="/">
      <span class="brand-mark">梯</span>
      <span>${esc(SITE.name)}<span class="brand-sub">tizizhinan.cc</span></span>
    </a>
    <nav class="main-nav" id="mainNav" aria-label="主导航">
      ${navHtml}
      <details class="nav-dropdown">
        <summary>更多 ▾</summary>
        <div class="nav-dropdown-menu">${moreHtml}</div>
      </details>
    </nav>
    <div class="header-actions">
      <a class="icon-btn" href="/search/" aria-label="站内搜索">🔍 搜索</a>
      <button class="icon-btn" id="themeToggle" type="button" aria-label="切换深浅色">☾ 深色</button>
      <button class="icon-btn mobile-toggle" id="mobileToggle" type="button" aria-label="菜单">☰</button>
    </div>
  </div>
</header>

<main>
${bodyHtml}
</main>

<footer class="site-footer">
  <div class="container">
    <div class="footer-grid">
      <div>
        <h4>${esc(SITE.name)} · ${esc(SITE.tagline)}</h4>
        <p style="margin:0 0 10px">本站持续实测并精选真实可用的专线梯子（当前收录 ${AIRPORTS.length} 家代表品牌，后续按实测表现持续扩充），拒绝大水漫灌式榜单，所有套餐价格与优惠码定期核对。</p>
        <p style="margin:0;font-size:13px">最近更新：${SITE.updatedDate} · <a href="/rss.xml">RSS 订阅</a> · <a href="/sitemap.xml">网站地图</a></p>
      </div>
      <div>
        <h4>精选榜单</h4>
        <ul>
          <li><a href="/ranking/">2026 梯子排行榜</a></li>
          <li><a href="/tier-list/">梯子天梯榜</a></li>
          <li><a href="/reviews/">精选深度测评</a></li>
          <li><a href="/compare/">一对一深度对比</a></li>
          <li><a href="/providers/">优惠码汇总</a></li>
        </ul>
      </div>
      <div>
        <h4>知识与教程</h4>
        <ul>
          <li><a href="/recommend/">18 类场景推荐</a></li>
          <li><a href="/guides/">新手选购指南</a></li>
          <li><a href="/clients/">客户端配置教程</a></li>
          <li><a href="/ai/">AI 工具网络设置</a></li>
          <li><a href="/issues/">故障排查大全</a></li>
        </ul>
      </div>
      <div>
        <h4>关于本站</h4>
        <ul>
          <li><a href="/methodology/">评分与排名方法</a></li>
          <li><a href="/database/">2026 数据报告</a></li>
          <li><a href="/changelog/">更新日志</a></li>
          <li><a href="/about/">关于梯子指南</a></li>
          <li><a href="/disclaimer/">免责声明</a></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© 2026 ${esc(SITE.name)} (tizizhinan.cc). 保留所有权利。</span>
      <span>本站含推广返利链接，但不影响真实排名与优缺点披露。</span>
    </div>
  </div>
</footer>
<script src="/assets/app.js?v=20261209" defer></script>
</body>
</html>`;
}

function renderBreadcrumbs(items) {
  return `<nav class="breadcrumb container" aria-label="面包屑">${items
    .map((b, i) => (i === items.length - 1 ? `<span>${esc(b.label)}</span>` : `<a href="${b.href}">${esc(b.label)}</a><span>/</span>`))
    .join('')}</nav>`;
}

function build() {
  // Clean & copy static assets
  fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
  for (const f of ['app.css', 'app.js', 'favicon.svg']) {
    fs.copyFileSync(path.join(ROOT, 'src/assets', f), path.join(DIST, 'assets', f));
  }

  // Load all existing markdown articles
  const loadedArticles = [];
  let missingCount = 0;

  for (const item of MANIFEST) {
    const absFile = path.join(ROOT, item.file);
    let mdBody = '';
    let fm = {};
    if (fs.existsSync(absFile)) {
      const parsed = parseFrontmatter(fs.readFileSync(absFile, 'utf8'));
      fm = parsed.meta;
      mdBody = parsed.body;
    } else {
      missingCount++;
      mdBody = `> 本文正在撰写与校准中，稍后将更新完整长文内容。\n\n## 核心结论\n\n本站精选 6 家专线梯子按综合实力排名为：**光年梯（第1名）**、**极连云（第2名）**、**快狸（第3名）**、**速界（第4名）**、**边缘节点（第5名）**、**可信云（第6名）**。`;
    }

    const title = fm.title || item.title;
    const h1 = fm.h1 || item.h1;
    const desc = fm.description || item.description;
    const updated = fm.updated || SITE.updatedDate;
    const charCount = mdBody.replace(/\s+/g, '').length;
    const { html, toc } = markdownToHtml(mdBody);

    loadedArticles.push({
      ...item,
      title,
      h1,
      description: desc,
      updated,
      charCount,
      html,
      toc
    });
  }

  // 1. Build all 95 article pages
  for (const art of loadedArticles) {
    const secLabel = SECTION_LABELS[art.section] || art.section;
    const breadcrumbs = [
      { label: '首页', href: '/' },
      { label: secLabel, href: '/' + art.section + '/' },
      { label: art.h1, href: art.path }
    ];

    // If review page, prepend airport summary box
    let topCardHtml = '';
    if (art.section === 'reviews') {
      const ap = AIRPORTS.find((a) => a.slug === art.slug);
      if (ap) {
        topCardHtml = `<div style="margin-bottom:24px">${renderAirportCard(ap, { hideReviewBtn: true })}</div>`;
      }
    } else {
      topCardHtml = renderInlinePickBox();
    }

    const related = loadedArticles
      .filter((x) => x.section === art.section && x.slug !== art.slug)
      .slice(0, 6);

    const tocHtml = art.toc.length
      ? `<div class="toc-box"><h3>本页目录</h3><ul class="toc-list">${art.toc
          .map((t) => `<li class="toc-h${t.level}"><a href="#${t.id}">${esc(t.text)}</a></li>`)
          .join('')}</ul></div>`
      : '';

    const sidePickHtml = `<div class="side-pick">
      <h3>2026 前三名直达</h3>
      <div style="display:grid;gap:10px;font-size:13.5px">
        ${AIRPORTS.slice(0, 3).map((a) => `<div style="padding-bottom:10px;border-bottom:1px solid var(--border)">
          <div><strong>#${a.rank} ${esc(a.name)}</strong> <span class="badge badge-accent">${a.score}分</span></div>
          <div style="color:var(--muted);margin:3px 0">${esc(a.featuredPlan.name)} ¥${a.featuredPlan.price}/${esc(a.featuredPlan.cycle)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            <a class="btn btn-primary btn-sm" href="${a.goPath}" rel="nofollow sponsored noopener" target="_blank">官网</a>
            <button class="coupon-btn" type="button" data-copy="${esc(a.coupon)}">${esc(a.coupon)}</button>
          </div>
        </div>`).join('')}
      </div>
    </div>`;

    const bodyHtml = `${renderBreadcrumbs(breadcrumbs)}
    <div class="container article-layout">
      <article class="article-main">
        <header class="article-header">
          <div><span class="badge badge-accent">${esc(secLabel)}</span></div>
          <h1>${esc(art.h1)}</h1>
          <div class="article-meta">
            <span>作者：${esc(SITE.author)}</span>
            <span>更新于：${esc(art.updated)}</span>
            <span>字数：约 ${art.charCount.toLocaleString()} 字</span>
          </div>
        </header>
        ${topCardHtml}
        <div class="prose">${art.html}</div>
        ${renderInlinePickBox()}
        ${related.length ? `<section style="margin-top:32px;padding-top:20px;border-top:1px solid var(--border)">
          <h3 style="margin:0 0 12px">延伸阅读</h3>
          <div class="card-grid-3">${related.map((r) => `<a class="card" href="${r.path}" style="padding:14px;display:block;text-decoration:none">
            <strong style="color:var(--ink);font-size:14.5px;display:block;margin-bottom:4px">${esc(r.h1)}</strong>
            <span style="font-size:12.5px;color:var(--muted)">约 ${r.charCount.toLocaleString()} 字 →</span>
          </a>`).join('')}</div>
        </section>` : ''}
      </article>
      <aside class="article-sidebar">
        ${tocHtml}
        ${sidePickHtml}
      </aside>
    </div>`;

    const jsonLdExtra = [{
      '@type': 'Article',
      headline: art.h1,
      description: art.description,
      datePublished: SITE.publishedDate,
      dateModified: art.updated,
      author: { '@type': 'Organization', name: SITE.author },
      publisher: { '@id': SITE.domain + '/#org' },
      mainEntityOfPage: SITE.domain + art.path
    }];

    writeOut(
      path.join(art.section, art.slug, 'index.html'),
      renderLayout({
        title: art.title,
        description: art.description,
        canonicalPath: art.path,
        bodyHtml,
        keywords: art.keywords,
        ogType: 'article',
        breadcrumbs,
        jsonLdExtra
      })
    );
  }

  // 2. Build /go/{slug}/ affiliate redirect pages
  for (const a of AIRPORTS) {
    const goHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>正在前往 ${esc(a.name)} 官网...</title><meta http-equiv="refresh" content="0;url=${esc(a.affUrl)}"><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center}.box{background:#fff;padding:32px;border-radius:14px;border:1px solid #e2e8f0;max-width:420px}a{color:#0f766e;font-weight:700}</style></head><body><div class="box"><h2>正在跳转至 ${esc(a.name)} 官网</h2><p>专属优惠码：<strong>${esc(a.coupon)}</strong>（下单结算页粘贴可用）</p><p><a href="${esc(a.affUrl)}" rel="nofollow sponsored noopener">如果未自动跳转，请点击这里 →</a></p></div><script>location.replace(${JSON.stringify(a.affUrl)});</script></body></html>`;
    writeOut(path.join('go', a.slug, 'index.html'), goHtml);
  }

  // 3. Build Homepage (/)
  const bySection = (s) => loadedArticles.filter((a) => a.section === s);
  const homeHtml = `
  <section class="hero">
    <div class="container">
      <div class="hero-kicker">2026 年 12 月最新实测 · 精选真专线，持续扩充收录</div>
      <h1>2026梯子推荐</h1>
      <p class="hero-lead">市面上动辄塞进七八十家梯子的“大杂烩榜单”根本看不过来，很多甚至早就跑路或涨价。梯子指南坚持宁缺毋滥、持续实测收录真正靠谱的专线梯子，当前榜单收录 <strong>${AIRPORTS.length} 家精选品牌</strong>（${AIRPORTS.map((a) => `<strong>${esc(a.name)}（第${a.rank}名）</strong>`).join('、')}，后续按实测表现持续新增），价格透明、优惠码亲测可用。</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <a class="btn btn-primary" href="#top-list">直接看精选排名 ↓</a>
        <a class="btn btn-outline" href="/compare/">查看两两深度对比</a>
        <a class="btn btn-outline" href="/recommend/">按场景选梯子（18 类）</a>
      </div>
      <div class="hero-stats">
        <div class="stat-pill">年付最低 <strong>¥89/年</strong>（光年梯 50GB/月）</div>
        <div class="stat-pill">月付起步 <strong>¥15/月</strong>（快狸 / 速界 / 可信云）</div>
        <div class="stat-pill">唯一不限时 <strong>¥399/600GB</strong>（极连云）</div>
        <div class="stat-pill">全站长文 <strong>${loadedArticles.length} 篇</strong> 实操教程与测评</div>
      </div>
    </div>
  </section>

  <section class="section" id="top-list">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>2026 精选专线梯子综合排名（当前收录 ${AIRPORTS.length} 家）</h2>
          <p>按年付/月付性价比、晚高峰 IEPL/IPLC 稳定性、客户端易用性与套餐完整度排序，新测品牌持续补充</p>
        </div>
        <a class="btn btn-outline btn-sm" href="/ranking/">查看完整打分与排名理由 →</a>
      </div>
      <div class="card-grid">${AIRPORTS.map(renderAirportCard).join('')}</div>
    </div>
  </section>

  <section class="section" style="background:var(--surface);border-top:1px solid var(--border);border-bottom:1px solid var(--border)">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>精选梯子核心参数与价格总表</h2>
          <p>打折前公开原价一目了然，点击优惠码即可一键复制，结账更划算</p>
        </div>
        <a class="btn btn-outline btn-sm" href="/providers/">优惠码汇总页 →</a>
      </div>
      ${renderCompareTable(AIRPORTS)}
    </div>
  </section>

  <section class="section">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>按你的需求直接对号入座（18 大场景推荐）</h2>
          <p>不管是买便宜年付、跑 ChatGPT/Claude、刷 Netflix 4K 还是给 iPhone 小火箭配节点，这里都有现成答案</p>
        </div>
        <a class="btn btn-outline btn-sm" href="/recommend/">全部 18 类推荐 →</a>
      </div>
      <div class="card-grid-3">
        ${bySection('recommend').map((a) => `<a class="card" href="${a.path}" style="padding:16px;display:block;text-decoration:none">
          <strong style="color:var(--ink);font-size:15.5px;display:block;margin-bottom:6px">${esc(a.h1)}</strong>
          <span style="font-size:13px;color:var(--muted)">查看详细选型指南 →</span>
        </a>`).join('')}
      </div>
    </div>
  </section>

  <section class="section" style="background:var(--surface);border-top:1px solid var(--border)">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>新手教程、客户端、AI 配置与故障排查</h2>
          <p>买完梯子不会配？遇到连不上、ChatGPT 报错、流量掉得快？按板块查阅完整实战手册</p>
        </div>
        <a class="btn btn-outline btn-sm" href="/articles/">浏览全部 ${loadedArticles.length} 篇文章 →</a>
      </div>
      <div class="card-grid">
        ${['guides', 'clients', 'ai', 'issues', 'network', 'wiki'].map((sec) => {
          const list = bySection(sec);
          return `<div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
              <h3 style="margin:0;font-size:18px">${esc(SECTION_LABELS[sec])}</h3>
              <a href="/${sec}/" style="font-size:13px">全部 ${list.length} 篇 →</a>
            </div>
            <ul style="margin:0;padding-left:18px;display:grid;gap:7px;font-size:14px">
              ${list.slice(0, 6).map((x) => `<li><a href="${x.path}">${esc(x.h1)}</a></li>`).join('')}
            </ul>
          </div>`;
        }).join('')}
      </div>
    </div>
  </section>`;

  writeOut(
    'index.html',
    renderLayout({
      title: '2026梯子推荐：高性价比专线梯子实测排名与价格对比',
      description: SITE.description,
      canonicalPath: '/',
      bodyHtml: homeHtml,
      jsonLdExtra: [{
        '@type': 'ItemList',
        name: '2026 翻墙梯子推荐排行榜',
        itemListElement: AIRPORTS.map((a) => ({
          '@type': 'ListItem',
          position: a.rank,
          name: a.name,
          url: SITE.domain + '/reviews/' + a.slug + '/'
        }))
      }]
    })
  );

  // 4. Build Section Hub Pages
  const hubConfigs = [
    {
      path: '/ranking/',
      title: '梯子排行榜 2026：高性价比专线梯子综合排名与打分理由',
      h1: '2026 翻墙梯子综合排行榜',
      desc: '详细拆解当前收录专线梯子的综合排名逻辑、打分权重与套餐对比，后续新增品牌实时同步更新。',
      content: `<div class="card-grid" style="margin-bottom:28px">${AIRPORTS.map(renderAirportCard).join('')}</div>
      <h2 style="margin-top:32px">为什么这样排？各品牌排名核心依据</h2>
      <div class="card-grid-2">${AIRPORTS.map((a) => `<div class="card">
        <h3 style="margin:0 0 8px">#${a.rank} ${esc(a.name)}（综合 ${a.score} 分 · ${esc(a.tier)}）</h3>
        <p style="margin:0 0 12px;color:var(--ink-2)">${esc(a.rankReason)}</p>
        <div style="font-size:13px;color:var(--muted)">性价比 ${a.scoreBreakdown.value} · 稳定性 ${a.scoreBreakdown.stability} · 易用性 ${a.scoreBreakdown.usability} · 套餐灵活度 ${a.scoreBreakdown.flexibility} · AI/流媒体 ${a.scoreBreakdown.aiStreaming}</div>
      </div>`).join('')}</div>`
    },
    {
      path: '/tier-list/',
      title: '梯子天梯榜 2026：T0/T1/T2 梯队划分与分项第一名',
      h1: '2026 梯子天梯榜：三大梯队与分项冠军',
      desc: '按真实体验将 6 家精选专线划分为 T0 综合首选、T1 均衡/场景特化、T2 极简/务实备选，并列出各场景第一名。',
      content: `<div style="display:grid;gap:20px">
        <div class="card"><span class="badge badge-top" style="margin-bottom:8px">T0 梯队 · 闭眼首选主力</span><h2 style="margin:0 0 12px">光年梯（#1） · 极连云（#2）</h2><p style="color:var(--ink-2)">同时覆盖百元内超值年付小包与高性价比主力月付，光年梯赢在 ¥89/年与 ¥18/120GB + 双端兼容，极连云赢在 ¥96/年、唯一 ¥399/600GB 不限时流量包以及 ¥0.12/GB 大流量档与不限设备。</p></div>
        <div class="card"><span class="badge badge-accent" style="margin-bottom:8px">T1 梯队 · 均衡与细分场景强项</span><h2 style="margin:0 0 12px">快狸（#3） · 速界（#4）</h2><p style="color:var(--ink-2)">均支持 ¥15/月 50GB 低门槛起步与自研+第三方客户端。快狸的“灵狸”¥35/250GB 刷剧很香，速界则明确面向 ChatGPT/Claude/Cursor 等 AI 生产力场景。</p></div>
        <div class="card"><span class="badge" style="margin-bottom:8px">T2 梯队 · 特定偏好与务实备选</span><h2 style="margin:0 0 12px">边缘节点（#5） · 可信云（#6）</h2><p style="color:var(--ink-2)">边缘节点全线 1 倍率 IEPL 且含马来西亚节点、不限设备，但仅限官方客户端且 ¥25/100GB 起步；可信云套餐整齐（最高 1.2TB），但宣传克制且仅支持第三方订阅导入。</p></div>
      </div>
      <h2 style="margin-top:32px">分项第一名速查</h2>
      <div class="table-wrap"><table><thead><tr><th>细分维度</th><th>首选推荐</th><th>推荐理由</th></tr></thead><tbody>
        <tr><td>综合性价比 / 新手首选</td><td><a href="/reviews/guangnianti/">光年梯 (#1)</a></td><td>¥89/年小包 + ¥18/120GB + 自研/Clash 双支持，码 GNT80</td></tr>
        <tr><td>大流量 / 不限时备用</td><td><a href="/reviews/jilianyun/">极连云 (#2)</a></td><td>唯一 ¥399/600GB 不限时 + ¥60/500GB（¥0.12/GB），码 JLY888</td></tr>
        <tr><td>中档流媒体甜点</td><td><a href="/reviews/kuaili/">快狸 (#3)</a></td><td>灵狸 ¥35/250GB（¥0.14/GB），流媒体体验均衡，码 kl888</td></tr>
        <tr><td>AI 工具定向</td><td><a href="/reviews/sujie/">速界 (#4)</a></td><td>专注 ChatGPT/Claude/Cursor，¥15/50GB 轻度够用，码 sujie888</td></tr>
        <tr><td>纯官方 App / 马来西亚节点</td><td><a href="/reviews/edgenova/">边缘节点 (#5)</a></td><td>装好官方客户端直接连，全线 1 倍率不限设备，码 xk808</td></tr>
        <tr><td>超大月付档 / 务实备选</td><td><a href="/reviews/kexinyun/">可信云 (#6)</a></td><td>2024 年开业，最高 1.2TB 旗舰档，码 kxy80</td></tr>
      </tbody></table></div>`
    },
    {
      path: '/providers/',
      title: '2026 梯子品牌库与优惠码大全：官方入口一键直达',
      h1: '精选梯子官网入口与优惠码汇总',
      desc: '收录当前推荐专线梯子的官方跳转入口、专属优惠码与最新套餐原价，新收录品牌持续补充。',
      content: `${renderCompareTable(AIRPORTS)}<div class="card-grid" style="margin-top:24px">${AIRPORTS.map((a) => `<div class="card">
        <h3 style="margin:0 0 8px">#${a.rank} ${esc(a.name)}（${esc(a.enName)}）</h3>
        <p style="font-size:14px;color:var(--muted);margin:0 0 12px">${esc(a.couponNote)}</p>
        <div class="table-wrap" style="margin-bottom:12px"><table><thead><tr><th>套餐</th><th>打折前原价</th><th>流量</th></tr></thead><tbody>
          ${a.plans.map((p) => `<tr><td>${esc(p.name)}</td><td><strong>${esc(p.priceText)}</strong></td><td>${esc(p.trafficText)}</td></tr>`).join('')}
        </tbody></table></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn btn-primary btn-sm" href="${a.goPath}" rel="nofollow sponsored noopener" target="_blank">前往官网 →</a>
          <button class="coupon-btn" type="button" data-copy="${esc(a.coupon)}">复制 ${esc(a.coupon)}</button>
        </div>
      </div>`).join('')}</div>`
    },
    {
      path: '/database/',
      title: '2026 精选梯子数据报告：价格、单 GB 成本与线路统计',
      h1: '2026 精选梯子价格与参数数据报告',
      desc: '用真实数字横向拆解当前收录专线梯子的入门门槛、单 GB 成本、年付月均花费、客户端兼容性与套餐覆盖面。',
      content: `<div class="card-grid-3" style="margin-bottom:24px">
        <div class="card"><div style="color:var(--muted);font-size:13px">最低月均成本（年付）</div><div style="font-size:28px;font-weight:900;color:var(--accent)">¥7.42 / 月</div><div style="font-size:13px;color:var(--muted)">光年梯 ¥89/年（50GB/月）</div></div>
        <div class="card"><div style="color:var(--muted);font-size:13px">最低单 GB 单价</div><div style="font-size:28px;font-weight:900;color:var(--accent)">¥0.12 / GB</div><div style="font-size:13px;color:var(--muted)">极连云 500GB / 1TB 档</div></div>
        <div class="card"><div style="color:var(--muted);font-size:13px">专线覆盖率</div><div style="font-size:28px;font-weight:900;color:var(--accent)">100%</div><div style="font-size:13px;color:var(--muted)">当前收录 ${AIRPORTS.length} 家全为 IEPL / IPLC 专线</div></div>
      </div>${renderCompareTable(AIRPORTS)}`
    },
    {
      path: '/methodology/',
      title: '评分方法与排名标准：梯子指南怎么给梯子打分',
      h1: '梯子指南测评方法与排名依据',
      desc: '公开本站 5 大维度评分权重（性价比、晚高峰稳定性、客户端易用性、套餐灵活度、AI与流媒体体验）及核对机制。',
      content: `<div class="card prose">
        <h2>为什么坚持宁缺毋滥、持续精选，而不是堆砌七八十家？</h2>
        <p>做梯子测评最容易掉进“数量陷阱”：为了冲 SEO 收录，把几十家早就失联、超售严重甚至连官网都打不开的站堆成大表。普通读者点进来反而更迷茫。梯子指南的做法是宁缺毋滥、动态扩充——每测通一家真正靠谱、套餐透明的专线品牌才纳入榜单（当前已收录 ${AIRPORTS.length} 家），并把每一家的优点和硬伤都摊开讲透。</p>
        <h2>五大评分维度（总分 100）</h2>
        <ul>
          <li><strong>价格与单 GB 性价比（30%）</strong>：综合考量入门门槛、主力档单价、是否有百元内年付小包及叠加优惠码后的真实成本。</li>
          <li><strong>晚高峰线路稳定性（25%）</strong>：重点看晚间 20:00–23:30 的 IEPL/IPLC 丢包与延迟抖动，而非凌晨空载测速的虚高数字。</li>
          <li><strong>客户端与设备友好度（20%）</strong>：同时提供自研一键客户端 + 通用订阅（Clash/小火箭/Sing-box）得分最高；仅限官端会扣分。</li>
          <li><strong>套餐灵活度与备用属性（15%）</strong>：覆盖轻度年付、月付主力、大流量档乃至不限时流量包的梯子得分更高。</li>
          <li><strong>AI 工具与流媒体可用性（10%）</strong>：实测 ChatGPT、Claude、Gemini、Netflix、Disney+ 等主流海外服务的开箱体验。</li>
        </ul>
      </div>`
    },
    {
      path: '/about/',
      title: '关于梯子指南 (tizizhinan.cc)',
      h1: '关于梯子指南',
      desc: '梯子指南是一家专注翻墙梯子实测、网络代理协议科普、Clash/小火箭客户端教程与 AI 工具网络配置的独立中文博客。',
      content: `<div class="card prose">
        <p><strong>梯子指南（tizizhinan.cc）</strong>由一群长期使用跨境网络进行开发、科研与远程协作的工程师维护。我们厌倦了千篇一律的 AI 套话测评和只吹不黑的推广软文，因此建立了这个站点。</p>
        <p>本站坚持三条底线：第一，所有套餐原价与优惠码清晰标注，不把折后价伪装成原价；第二，每家梯子的短板（比如边缘节点仅限官方客户端、可信云无自研客户端、快狸和速界缺年付小包）直接写在显眼位置；第三，教程与排错文章全部按真实操作步骤编写，哪怕你不通过本站链接购买任何梯子，也能把 Clash、小火箭、ChatGPT 和终端代理彻底配通。</p>
      </div>`
    },
    {
      path: '/disclaimer/',
      title: '免责声明与隐私说明',
      h1: '免责声明与隐私说明',
      desc: '梯子指南免责声明、推广联盟关系披露与用户隐私保护说明。',
      content: `<div class="card prose">
        <h2>联盟推广说明</h2>
        <p>本站部分前往梯子官网的链接（<code>/go/*</code>）包含推广返利参数。当你通过这些链接注册或购买套餐时，我们可能会获得一定比例的佣金，但这不会增加你的任何费用，反而可以使用本站整理的专属优惠码享受折扣。推广收益用于维持域名、服务器及测试套餐采购，但绝不左右本站对各家梯子的客观缺点披露。</p>
        <h2>合规与使用提醒</h2>
        <p>本站所有网络知识、客户端配置及排错文章仅用于学术研究、跨境办公、技术开发与合法合规的网络访问学习。请读者严格遵守所在国家与地区的法律法规，切勿将任何网络工具用于违法违规用途。</p>
        <h2>价格变动提示</h2>
        <p>梯子套餐价格、流量额度与优惠码政策可能随服务商运营策略随时调整，请以下单前官网结算页的实时展示为准。</p>
      </div>`
    },
    {
      path: '/changelog/',
      title: '更新日志：梯子价格、排名与长文更新记录',
      h1: '站内更新记录',
      desc: '记录梯子指南每次梯子排名调整、套餐价格校准与深度教程上线的详细时间线。',
      content: `<div class="card prose">
        <ul>
          <li><strong>${SITE.updatedDate}</strong>：完成 2026 年 12 月全站重构与 6 家精选梯子排名定档（#1 光年梯、#2 极连云、#3 快狸、#4 速界、#5 边缘节点、#6 可信云）；核对 6 组专属优惠码（GNT80、JLY888、kl888、sujie888、xk808、kxy80）；上线全部 ${loadedArticles.length} 篇深度测评、对比、分类推荐与实操长文。</li>
          <li><strong>2026-11-15</strong>：完成光年梯 ¥89/年小包与极连云 ¥96/年小包及 ¥399/600GB 不限时套餐的价格复核。</li>
        </ul>
      </div>`
    },
    {
      path: '/search/',
      title: '站内搜索：检索梯子测评、教程与故障排查',
      h1: '全站检索',
      desc: '快速搜索梯子指南全站梯子测评、套餐对比、Clash/小火箭教程、ChatGPT 网络配置与排错文章。',
      noindex: true,
      content: `<div style="margin-bottom:20px"><input id="siteSearchInput" class="search-input" type="search" placeholder="输入关键词，例如：光年梯、极连云、年付、不限时、Clash、ChatGPT、连不上..."></div><div id="siteSearchResults" class="card-grid"></div>`
    }
  ];

  // Dynamic hub pages for sections
  for (const sec of ['reviews', 'compare', 'recommend', 'guides', 'wiki', 'network', 'clients', 'ai', 'issues']) {
    const list = bySection(sec);
    const label = SECTION_LABELS[sec];
    let extraTop = sec === 'reviews' ? `<div class="card-grid" style="margin-bottom:28px">${AIRPORTS.map(renderAirportCard).join('')}</div>` : '';
    if (sec === 'compare') extraTop = `<div style="margin-bottom:28px">${renderCompareTable(AIRPORTS)}</div>`;
    hubConfigs.push({
      path: `/${sec}/`,
      title: `${label} 2026：梯子指南全系列深度文章（共 ${list.length} 篇）`,
      h1: `${label}（共 ${list.length} 篇）`,
      desc: `梯子指南「${label}」专栏：收录 ${list.length} 篇 2026 最新实战长文，围绕光年梯、极连云、快狸、速界、边缘节点、可信云提供真实测评与操作手册。`,
      content: `${extraTop}<div class="card-grid">${list.map((a) => `<a class="card" href="${a.path}" style="display:block;text-decoration:none">
        <div style="margin-bottom:6px"><span class="badge badge-accent">${esc(label)}</span> <span style="font-size:12px;color:var(--muted)">约 ${a.charCount.toLocaleString()} 字</span></div>
        <h3 style="margin:0 0 8px;font-size:17px;color:var(--ink)">${esc(a.h1)}</h3>
        <p style="margin:0;font-size:13.5px;color:var(--muted)">${esc(a.description)}</p>
      </a>`).join('')}</div>`
    });
  }

  // /articles/ All articles index with filter bar
  hubConfigs.push({
    path: '/articles/',
    title: `全部文章索引：${loadedArticles.length} 篇梯子测评、对比与网络教程`,
    h1: `全站文章总索引（共 ${loadedArticles.length} 篇）`,
    desc: `一览梯子指南全部 ${loadedArticles.length} 篇深度长文，支持按分类快速筛选。`,
    content: `<div class="filter-bar" data-filter-group=".art-item">
      <button class="filter-btn active" data-filter="all">全部 (${loadedArticles.length})</button>
      ${Object.entries(SECTION_LABELS).map(([k, v]) => `<button class="filter-btn" data-filter="${k}">${esc(v)} (${bySection(k).length})</button>`).join('')}
    </div>
    <div class="card-grid">${loadedArticles.map((a) => `<a class="card art-item" data-cat="${a.section}" href="${a.path}" style="display:block;text-decoration:none">
      <div style="margin-bottom:6px"><span class="badge badge-accent">${esc(SECTION_LABELS[a.section])}</span> <span style="font-size:12px;color:var(--muted)">约 ${a.charCount.toLocaleString()} 字</span></div>
      <h3 style="margin:0 0 6px;font-size:16.5px;color:var(--ink)">${esc(a.h1)}</h3>
      <p style="margin:0;font-size:13.5px;color:var(--muted)">${esc(a.description)}</p>
    </a>`).join('')}</div>`
  });

  for (const h of hubConfigs) {
    const breadcrumbs = [
      { label: '首页', href: '/' },
      { label: h.h1, href: h.path }
    ];
    const bodyHtml = `${renderBreadcrumbs(breadcrumbs)}
    <section class="section" style="padding-top:12px">
      <div class="container">
        <div style="margin-bottom:24px">
          <h1 style="margin:0 0 8px;font-size:clamp(24px,3.2vw,34px)">${esc(h.h1)}</h1>
          <p style="margin:0;color:var(--muted);max-width:780px">${esc(h.desc)}</p>
        </div>
        ${h.content}
      </div>
    </section>`;
    const outRel = h.path.replace(/^\//, '') + 'index.html';
    writeOut(
      outRel,
      renderLayout({
        title: h.title,
        description: h.desc,
        canonicalPath: h.path,
        bodyHtml,
        noindex: !!h.noindex,
        breadcrumbs
      })
    );
  }

  // 5. 404.html
  writeOut(
    '404.html',
    renderLayout({
      title: '页面不存在 (404)',
      description: '你访问的页面不存在，可以返回首页或使用站内搜索查找梯子测评与教程。',
      canonicalPath: '/404.html',
      noindex: true,
      bodyHtml: `<section class="section"><div class="container" style="text-align:center;padding:48px 0">
        <h1 style="font-size:48px;margin:0 0 12px">404</h1>
        <p style="color:var(--muted);margin:0 0 24px">页面走丢了，试试直接看 2026 精选梯子榜单或搜索站内文章。</p>
        <div style="display:flex;gap:10px;justify-content:center"><a class="btn btn-primary" href="/">返回首页</a><a class="btn btn-outline" href="/search/">站内搜索</a></div>
      </div></section>`
    })
  );

  // 6. Search Index JSON
  const searchIndex = loadedArticles.map((a) => ({
    url: a.path,
    title: a.h1,
    desc: a.description,
    section: a.section,
    sectionLabel: SECTION_LABELS[a.section],
    keywords: (a.keywords || []).join(' ')
  }));
  writeOut('search-index.json', JSON.stringify(searchIndex));

  // 7. Sitemaps & robots.txt & RSS
  const makeUrlSet = (urls) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${SITE.domain}${u}</loc><lastmod>${SITE.updatedDate}</lastmod></url>`).join('\n') +
    `\n</urlset>`;

  const mainUrls = ['/', ...hubConfigs.filter((h) => !h.noindex).map((h) => h.path)];
  const reviewUrls = bySection('reviews').map((a) => a.path);
  const compareUrls = bySection('compare').map((a) => a.path);
  const topicUrls = bySection('recommend').map((a) => a.path);
  const guideUrls = loadedArticles.filter((a) => ['guides', 'wiki', 'network', 'clients', 'ai', 'issues'].includes(a.section)).map((a) => a.path);

  writeOut('sitemap-main.xml', makeUrlSet(mainUrls));
  writeOut('sitemap-reviews.xml', makeUrlSet(reviewUrls));
  writeOut('sitemap-compare.xml', makeUrlSet(compareUrls));
  writeOut('sitemap-topics.xml', makeUrlSet(topicUrls));
  writeOut('sitemap-guides.xml', makeUrlSet(guideUrls));

  const subMaps = ['sitemap-main.xml', 'sitemap-reviews.xml', 'sitemap-compare.xml', 'sitemap-topics.xml', 'sitemap-guides.xml'];
  writeOut(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      subMaps.map((m) => `  <sitemap><loc>${SITE.domain}/${m}</loc><lastmod>${SITE.updatedDate}</lastmod></sitemap>`).join('\n') +
      `\n</sitemapindex>`
  );

  writeOut(
    'robots.txt',
    `User-agent: *\nAllow: /\nDisallow: /go/\nDisallow: /search/\n\nSitemap: ${SITE.domain}/sitemap.xml\n`
  );

  // IndexNow verification key file at /<KEY>.txt
  const indexNowKeyFile = path.join(ROOT, 'data/indexnow.key');
  if (fs.existsSync(indexNowKeyFile)) {
    const key = fs.readFileSync(indexNowKeyFile, 'utf8').trim();
    if (key) writeOut(`${key}.txt`, key);
  }

  const rssItems = loadedArticles
    .slice(0, 40)
    .map(
      (a) => `  <item><title>${esc(a.h1)}</title><link>${SITE.domain}${a.path}</link><guid>${SITE.domain}${a.path}</guid><description>${esc(a.description)}</description><pubDate>${new Date(SITE.updatedDate).toUTCString()}</pubDate></item>`
    )
    .join('\n');
  writeOut(
    'rss.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(SITE.name)}</title><link>${SITE.domain}/</link><description>${esc(SITE.description)}</description><language>zh-CN</language>\n${rssItems}\n</channel></rss>`
  );

  const totalChars = loadedArticles.reduce((s, a) => s + a.charCount, 0);
  console.log(`Built ${mainUrls.length + loadedArticles.length + AIRPORTS.length + 1} HTML pages.`);
  console.log(`Articles: ${loadedArticles.length} total (${loadedArticles.length - missingCount} written, ${missingCount} pending). Total chars: ${totalChars.toLocaleString()}`);
}

build();
