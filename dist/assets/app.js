(function () {
  // 1. Theme toggle
  const saved = localStorage.getItem('tzzn-theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const current = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', current);

  document.addEventListener('DOMContentLoaded', () => {
    const themeBtn = document.getElementById('themeToggle');
    if (themeBtn) {
      const syncLabel = () => {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        themeBtn.textContent = isDark ? '☀ 浅色' : '☾ 深色';
      };
      syncLabel();
      themeBtn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('tzzn-theme', next);
        syncLabel();
      });
    }

    // 2. Mobile menu
    const mobBtn = document.getElementById('mobileToggle');
    const nav = document.getElementById('mainNav');
    if (mobBtn && nav) {
      mobBtn.addEventListener('click', () => {
        nav.classList.toggle('open');
      });
    }

    // 3. Copy coupon with toast
    const showToast = (msg) => {
      let el = document.getElementById('tzznToast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'tzznToast';
        el.className = 'toast';
        document.body.appendChild(el);
      }
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.remove('show'), 2200);
    };

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-copy]');
      if (!btn) return;
      const code = btn.getAttribute('data-copy');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => showToast('优惠码 ' + code + ' 已复制'));
      } else {
        const ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('优惠码 ' + code + ' 已复制');
      }
    });

    // 4. Filter buttons (for /articles/ and /compare/)
    document.querySelectorAll('[data-filter-group]').forEach((group) => {
      const targetSel = group.getAttribute('data-filter-group');
      const items = document.querySelectorAll(targetSel);
      group.addEventListener('click', (e) => {
        const b = e.target.closest('[data-filter]');
        if (!b) return;
        const val = b.getAttribute('data-filter');
        group.querySelectorAll('[data-filter]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        items.forEach((it) => {
          const cat = it.getAttribute('data-cat') || '';
          it.style.display = (val === 'all' || cat.split(',').includes(val)) ? '' : 'none';
        });
      });
    });

    // 5. Client-side search on /search/
    const searchInput = document.getElementById('siteSearchInput');
    const searchResults = document.getElementById('siteSearchResults');
    if (searchInput && searchResults) {
      let indexData = [];
      fetch('/search-index.json')
        .then((r) => r.json())
        .then((d) => {
          indexData = d;
          const q = new URLSearchParams(location.search).get('q') || '';
          if (q) {
            searchInput.value = q;
            renderSearch(q);
          } else {
            renderSearch('');
          }
        });

      const renderSearch = (raw) => {
        const q = raw.trim().toLowerCase();
        const list = q
          ? indexData.filter((item) =>
              (item.title + ' ' + item.desc + ' ' + (item.keywords || '')).toLowerCase().includes(q)
            )
          : indexData.slice(0, 24);
        if (!list.length) {
          searchResults.innerHTML = '<p style="color:var(--muted)">没有找到匹配的文章，换个关键词试试（例如：光年梯、极连云、Clash、ChatGPT、年付）。</p>';
          return;
        }
        searchResults.innerHTML = list
          .slice(0, 50)
          .map(
            (it) => `<a class="card" href="${it.url}" style="display:block;text-decoration:none">
              <div style="margin-bottom:6px"><span class="badge badge-accent">${it.sectionLabel}</span></div>
              <h3 style="margin:0 0 6px;font-size:17px;color:var(--ink)">${it.title}</h3>
              <p style="margin:0;font-size:14px;color:var(--muted)">${it.desc}</p>
            </a>`
          )
          .join('');
      };

      searchInput.addEventListener('input', () => renderSearch(searchInput.value));
    }
  });
})();
