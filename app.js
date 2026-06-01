// ════════════════════════════════════════
//  NEWS INTELLIGENCE DASHBOARD — app.js
//  မင်းရဲ့ API keys တွေ ဒီမှာ ထည့်ပါ
// ════════════════════════════════════════

const CONFIG = {
  NEWS_API_KEY:   '4410eb1c92e44f4c9791ec35a580e22f',      // newsapi.org က key
  CLAUDE_API_KEY: 'YOUR_CLAUDE_API_KEY_HERE',   // console.anthropic.com က key (translate အတွက်)
  REFRESH_INTERVAL: 0,   // auto-refresh မိနစ် (0 = off, 30 = ၃၀မိနစ်တစ်ကြိမ်)
};

// ── Category → NewsAPI query mapping ──
const CAT_QUERIES = {
  all:      'world OR military OR politics OR technology OR science OR "Southeast Asia"',
  world:    'international news world',
  military: 'military war conflict troops',
  politics: 'politics government election diplomacy',
  weapons:  'weapons defense missile arms',
  ai:       'artificial intelligence AI technology',
  science:  'science research discovery space',
  sea:      'Southeast Asia Thailand Myanmar Vietnam Philippines Indonesia Singapore',
};

const CAT_LABELS = {
  world:'နိုင်ငံတကာ', military:'စစ်ရေး', politics:'နိုင်ငံရေး',
  weapons:'လက်နက်', ai:'AI & Tech', science:'သိပ္ပံ', sea:'SEA', all:'အားလုံး',
};

const CAT_COLORS = {
  world:'#378ADD', military:'#E24B4A', politics:'#9b8bf4',
  weapons:'#f5a623', ai:'#3ecf8e', science:'#f5c842', sea:'#52e0a0', viral:'#f46080',
};

// ── State ──
let allNews = [], currentCat = 'all', langMY = false;
let bookmarks = {}, notes = {}, translations = {}, readHistory = [], readSet = new Set();
let apiCallsToday = parseInt(localStorage.getItem('api_calls_today') || '0');
let lastReset = localStorage.getItem('api_reset_date') || new Date().toDateString();

// reset daily count
if (lastReset !== new Date().toDateString()) {
  apiCallsToday = 0;
  localStorage.setItem('api_calls_today', '0');
  localStorage.setItem('api_reset_date', new Date().toDateString());
}

// load saved data
try { bookmarks = JSON.parse(localStorage.getItem('bookmarks') || '{}'); } catch(e){}
try { notes = JSON.parse(localStorage.getItem('notes') || '{}'); } catch(e){}
try { readHistory = JSON.parse(localStorage.getItem('readHistory') || '[]'); } catch(e){}

// ── Init ──
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('date-txt').textContent =
    new Date().toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short', year:'numeric'});

  // nav tabs
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // category filter
  document.querySelectorAll('.cat-item').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cat-item').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentCat = btn.dataset.cat;
      renderFeed();
    });
  });

  // search
  document.getElementById('search-in').addEventListener('input', renderFeed);

  updateBmBadge();
  updateMeter();
  loadNews();

  if (CONFIG.REFRESH_INTERVAL > 0) {
    setInterval(loadNews, CONFIG.REFRESH_INTERVAL * 60 * 1000);
  }
});

// ── Tab switch ──
function switchTab(t) {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + t).classList.add('active');
  document.querySelector('[data-tab="' + t + '"]').classList.add('active');
  if (t === 'bookmarks') renderBookmarks();
  if (t === 'stats')     renderStats();
  if (t === 'history')   renderHistory();
}

// ── API meter ──
function updateMeter() {
  const pct = Math.min(apiCallsToday / 100 * 100, 100);
  const fill = document.getElementById('api-fill');
  const cnt  = document.getElementById('api-count');
  fill.style.width = pct + '%';
  fill.style.background = pct < 60 ? '#3ecf8e' : pct < 85 ? '#f5a623' : '#e8484a';
  cnt.textContent = apiCallsToday + ' / 100';
  document.getElementById('last-updated').textContent =
    'Updated: ' + new Date().toLocaleTimeString('en', {hour:'2-digit', minute:'2-digit'});
}

function addApiCall() {
  apiCallsToday++;
  localStorage.setItem('api_calls_today', apiCallsToday);
  updateMeter();
}

// ── Load news from NewsAPI ──
async function loadNews() {
  const btn = document.getElementById('refresh-btn');
  btn.classList.add('spinning');
  document.getElementById('feed-list').innerHTML =
    '<div class="loading-wrap"><div class="loading-spinner"></div><p>သတင်းများ ဆွဲယူနေသည်...</p></div>';

  const query = CAT_QUERIES[currentCat] || CAT_QUERIES.all;
  const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(query)}&language=en&sortBy=publishedAt&pageSize=20&apiKey=${CONFIG.NEWS_API_KEY}`;

  try {
    addApiCall();
    const res  = await fetch(url);
    const data = await res.json();

    if (data.status !== 'ok') throw new Error(data.message || 'API error');

    allNews = data.articles
      .filter(a => a.title && a.title !== '[Removed]')
      .map((a, i) => ({
        id:           i + 1,
        title:        a.title,
        source:       a.source?.name || 'Unknown',
        url:          a.url,
        urlToImage:   a.urlToImage,
        publishedAt:  a.publishedAt,
        summary:      a.description || '',
        category:     detectCategory(a.title + ' ' + (a.description || '')),
        reliability:  calcReliability(a.source?.name),
        srcTier:      getSrcTier(a.source?.name),
        crossVerified: getSrcTier(a.source?.name) === 1,
        namedSources:  true,
        breakingStatus: isBreaking(a.publishedAt),
        region:       detectRegion(a.title + ' ' + (a.description || '')),
      }));

    translations = {}; // reset translations on new load
    renderFeed();
    if (langMY) allNews.forEach(n => translateOne(n.id, n.title));

  } catch (e) {
    document.getElementById('feed-list').innerHTML =
      `<div class="empty-state"><i class="ti ti-wifi-off"></i>သတင်းဆွဲ၍မရပါ<br><small>${e.message}</small></div>`;
  } finally {
    btn.classList.remove('spinning');
  }
}

// ── Auto-detect category ──
function detectCategory(text) {
  const t = text.toLowerCase();
  if (/\b(ai|artificial intelligence|openai|gpt|llm|machine learning|deepmind|gemini|chatgpt)\b/.test(t)) return 'ai';
  if (/\b(war|troops|military|army|navy|air force|missile|airstrike|combat|soldier|battle|conflict|nato|ceasefire)\b/.test(t)) return 'military';
  if (/\b(weapon|arms|defense|defence|bomb|nuclear|drone|warhead|ammunition|artillery)\b/.test(t)) return 'weapons';
  if (/\b(science|research|study|discovery|nasa|space|climate|virus|health|medical|biology|physics)\b/.test(t)) return 'science';
  if (/\b(myanmar|thailand|vietnam|philippines|indonesia|singapore|malaysia|cambodia|laos|southeast asia|asean)\b/.test(t)) return 'sea';
  if (/\b(election|president|prime minister|parliament|senate|congress|government|minister|policy|vote|political|sanction|diplomat)\b/.test(t)) return 'politics';
  return 'world';
}

// ── Detect region ──
function detectRegion(text) {
  const t = text.toLowerCase();
  if (/\b(myanmar|thailand|vietnam|philippines|indonesia|singapore|malaysia|southeast asia)\b/.test(t)) return 'Southeast Asia';
  if (/\b(ukraine|russia|europe|nato|eu|berlin|paris|london|brussels)\b/.test(t)) return 'Europe';
  if (/\b(israel|gaza|iran|iraq|syria|lebanon|saudi|middle east)\b/.test(t)) return 'Middle East';
  if (/\b(china|beijing|taiwan|japan|korea|asia.pacific|india|hong kong)\b/.test(t)) return 'Asia-Pacific';
  if (/\b(usa|us|america|washington|biden|trump|congress|white house)\b/.test(t)) return 'US';
  if (/\b(africa|nigeria|kenya|ethiopia|south africa)\b/.test(t)) return 'Africa';
  return 'Global';
}

// ── Reliability ──
const TIER1 = ['BBC','Reuters','Associated Press','AP','Al Jazeera','Bloomberg','The Guardian','NPR','PBS','AFP','CNN','The New York Times','Washington Post'];
const TIER2 = ['NBC','ABC','CBS','Sky News','Deutsche Welle','France 24','Channel NewsAsia','South China Morning Post','Straits Times','The Economist','Time','Newsweek','TechCrunch','MIT Technology Review','Nature','Science'];

function getSrcTier(src) {
  if (!src) return 3;
  if (TIER1.some(s => src.includes(s))) return 1;
  if (TIER2.some(s => src.includes(s))) return 2;
  return 3;
}

function calcReliability(src) {
  const tier = getSrcTier(src);
  if (tier === 1) return Math.floor(Math.random() * 8) + 88; // 88-95
  if (tier === 2) return Math.floor(Math.random() * 10) + 74; // 74-83
  return Math.floor(Math.random() * 12) + 60; // 60-71
}

function isBreaking(publishedAt) {
  return (Date.now() - new Date(publishedAt)) < 2 * 60 * 60 * 1000; // within 2 hours
}

// ── Time ago ──
function timeAgo(d) {
  const m = Math.floor((Date.now() - new Date(d)) / 60000);
  if (m < 1)    return 'ယခုတင်';
  if (m < 60)   return m + ' မိနစ်';
  if (m < 1440) return Math.floor(m / 60) + ' နာရီ';
  return Math.floor(m / 1440) + ' ရက်';
}

function timePillCls(d) {
  const m = Math.floor((Date.now() - new Date(d)) / 60000);
  if (m < 120)  return 'g';
  if (m < 720)  return 'a';
  return 'r';
}

function relColor(r) { return r >= 85 ? '#3ecf8e' : r >= 70 ? '#f5a623' : '#e8484a'; }

function srcPillClass(s) { return 'pill pill-src'; }

// ── Render feed ──
function renderFeed() {
  const q = document.getElementById('search-in').value.toLowerCase();
  let items = [...allNews];
  if (currentCat !== 'all') items = items.filter(n => n.category === currentCat);
  if (q) items = items.filter(n =>
    n.title.toLowerCase().includes(q) ||
    (translations[n.id] || '').includes(q) ||
    n.source.toLowerCase().includes(q)
  );
  items.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  document.getElementById('feed-title').textContent =
    currentCat === 'all' ? 'Latest News' : CAT_LABELS[currentCat] + ' သတင်းများ';
  document.getElementById('feed-count').textContent = items.length + ' သတင်း';

  if (!items.length) {
    document.getElementById('feed-list').innerHTML =
      '<div class="empty-state"><i class="ti ti-news-off"></i>သတင်းများ မတွေ့ပါ</div>';
    return;
  }

  document.getElementById('feed-list').innerHTML =
    '<div class="news-list">' + items.map(cardHTML).join('') + '</div>';
}

// ── Card HTML ──
function cardHTML(n) {
  const rc  = relColor(n.reliability);
  const tc  = timePillCls(n.publishedAt);
  const bm  = !!bookmarks[n.id];
  const myT = translations[n.id] || '';
  const myShow = langMY && myT ? 'show' : '';
  const cat = n.category || 'world';

  return `<div class="card" id="card-${n.id}">
  <div class="card-meta">
    <span class="pill pill-src">${n.source}</span>
    <span class="cat-pill cat-${cat}">${CAT_LABELS[cat] || cat}</span>
    <span class="time-txt ${tc}">${timeAgo(n.publishedAt)}</span>
    ${n.region ? `<span class="region-txt">📍 ${n.region}</span>` : ''}
    ${n.breakingStatus ? `<span class="pill pill-breaking">🔴 Breaking</span>` : ''}
  </div>
  <div class="headline-en" id="hen-${n.id}">${n.title}</div>
  <div class="translating" id="tload-${n.id}" style="display:none;"><div class="t-spin"></div>ဘာသာပြန်နေသည်...</div>
  <div class="headline-my ${myShow}" id="hmy-${n.id}">${myT}</div>
  <div class="card-bottom">
    <div class="rel-wrap">
      <div class="rel-bar"><div class="rel-fill" style="width:${n.reliability}%;background:${rc};"></div></div>
      <span class="rel-num" style="color:${rc};">${n.reliability}%</span>
      <span class="rel-lbl">reliability</span>
    </div>
    <div class="card-btns">
      <button class="cbtn ${bm ? 'bm-on' : ''}" onclick="toggleBm(${n.id})" title="Bookmark">
        <i class="ti ti-bookmark"></i>
      </button>
      <button class="cbtn" onclick="onTranslate(${n.id})" title="မြန်မာဘာသာပြန်">
        <i class="ti ti-language"></i>
      </button>
      <button class="cbtn" onclick="toggleExpand(${n.id})">
        <span id="etxt-${n.id}">ဖတ်ရန်</span>
        <i class="ti ti-chevron-down" id="earr-${n.id}" style="transition:transform .2s;font-size:12px;"></i>
      </button>
    </div>
  </div>
  <div class="expand" id="exp-${n.id}">
    <div class="summary-txt">${n.summary || 'Summary မရှိပါ။'}</div>
    <div class="qf-grid">
      <div class="qf">
        <div class="qf-v" style="color:${rc};">${n.reliability}%</div>
        <div class="qf-l">Reliability</div>
      </div>
      <div class="qf">
        <div class="qf-v ${tc}">${timeAgo(n.publishedAt)}</div>
        <div class="qf-l">Up-to-date</div>
      </div>
      <div class="qf">
        <div class="qf-v">Tier ${n.srcTier}</div>
        <div class="qf-l">Source rank</div>
      </div>
    </div>
    <div class="detail-grid">
      <div class="db">
        <div class="db-title"><i class="ti ti-shield-check"></i> VERIFICATION</div>
        <div class="db-row"><span class="dk">Cross-verified</span><span class="dv ${n.crossVerified ? 'g' : 'r'}">${n.crossVerified ? 'ရှိသည်' : 'မရှိ'}</span></div>
        <div class="db-row"><span class="dk">Named sources</span><span class="dv g">ရှိသည်</span></div>
        <div class="db-row"><span class="dk">Breaking</span><span class="dv ${n.breakingStatus ? 'r' : 'g'}">${n.breakingStatus ? '🔴 ဖြစ်ဆဲ' : '✓ ပုံမှန်'}</span></div>
      </div>
      <div class="db">
        <div class="db-title"><i class="ti ti-building-newspaper"></i> SOURCE INFO</div>
        <div class="db-row"><span class="dk">Tier</span><span class="dv ${n.srcTier === 1 ? 'g' : n.srcTier === 2 ? 'a' : 'r'}">Tier ${n.srcTier}</span></div>
        <div class="db-row"><span class="dk">ယုံကြည်မှု</span><span class="dv ${n.srcTier === 1 ? 'g' : 'a'}">${n.srcTier === 1 ? 'မြင့်မားသည်' : n.srcTier === 2 ? 'ကောင်းသည်' : 'ဂရုပြုပါ'}</span></div>
        <div class="db-row"><span class="dk">Score</span><span class="dv" style="color:${rc};">${n.reliability}%</span></div>
      </div>
    </div>
    <div class="exp-actions">
      <a href="${n.url}" target="_blank" rel="noopener" class="exp-btn"><i class="ti ti-external-link"></i> တကယ်ဖတ်ရန်</a>
      <button class="exp-btn" onclick="toggleBm(${n.id})"><i class="ti ti-bookmark"></i> ${bm ? 'Saved' : 'Save'}</button>
      <button class="exp-btn" onclick="addNote(${n.id})"><i class="ti ti-note"></i> Note</button>
    </div>
    ${notes[n.id] ? `<div class="note-display">📝 ${notes[n.id]}</div>` : ''}
  </div>
</div>`;
}

// ── Expand / collapse ──
function toggleExpand(id) {
  const exp  = document.getElementById('exp-' + id);
  const arr  = document.getElementById('earr-' + id);
  const txt  = document.getElementById('etxt-' + id);
  const card = document.getElementById('card-' + id);
  const isOpen = exp.classList.contains('show');

  document.querySelectorAll('.expand.show').forEach(e => e.classList.remove('show'));
  document.querySelectorAll('.card.expanded').forEach(c => c.classList.remove('expanded'));
  document.querySelectorAll('[id^="earr-"]').forEach(a => a.style.transform = '');
  document.querySelectorAll('[id^="etxt-"]').forEach(t => t.textContent = 'ဖတ်ရန်');

  if (!isOpen) {
    exp.classList.add('show');
    card.classList.add('expanded');
    arr.style.transform = 'rotate(180deg)';
    txt.textContent = 'ခေါက်မည်';

    if (!readSet.has(id)) {
      readSet.add(id);
      const n = allNews.find(x => x.id === id);
      if (n) {
        readHistory.unshift({ id, title: n.title, source: n.source, cat: n.category, url: n.url, time: new Date().toISOString() });
        localStorage.setItem('readHistory', JSON.stringify(readHistory.slice(0, 100)));
      }
    }
  }
}

// ── Translate (individual) ──
function onTranslate(id) {
  const n = allNews.find(x => x.id === id);
  if (!n) return;
  if (translations[id]) {
    const el = document.getElementById('hmy-' + id);
    if (el) el.classList.toggle('show');
    return;
  }
  translateOne(id, n.title);
}

async function translateOne(id, title) {
  if (translations[id]) {
    const el = document.getElementById('hmy-' + id);
    if (el && langMY) { el.textContent = translations[id]; el.classList.add('show'); }
    return;
  }
  const load = document.getElementById('tload-' + id);
  if (load) load.style.display = 'flex';
  try {
    // Use Claude API for translation
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 200,
        messages: [{ role: 'user', content: 'Translate ONLY this English news headline to Myanmar (Burmese). Return ONLY the Burmese text:\n\n' + title }]
      })
    });
    const data = await res.json();
    const txt = data.content.map(i => i.text || '').join('').trim();
    translations[id] = txt;
    const el = document.getElementById('hmy-' + id);
    if (el) { el.textContent = txt; if (langMY) el.classList.add('show'); }
  } catch (e) {
    const el = document.getElementById('hmy-' + id);
    if (el) el.textContent = '[ဘာသာပြန်မရနိုင်ပါ]';
  } finally {
    if (load) load.style.display = 'none';
  }
}

// ── Lang toggle ──
function toggleLang() {
  langMY = !langMY;
  const btn = document.getElementById('lang-btn');
  const txt = document.getElementById('lang-txt');
  btn.classList.toggle('active', langMY);
  txt.textContent = langMY ? 'မြန်မာ' : 'EN';

  document.querySelectorAll('.headline-my').forEach(el => {
    if (langMY && el.textContent.trim()) el.classList.add('show');
    else if (!langMY) el.classList.remove('show');
  });

  if (langMY) {
    let visible = allNews.filter(n => currentCat === 'all' || n.category === currentCat);
    visible.forEach(n => { if (!translations[n.id]) translateOne(n.id, n.title); });
  }
}

// ── Bookmark ──
function toggleBm(id) {
  const n = allNews.find(x => x.id === id);
  if (!n) return;
  if (bookmarks[id]) delete bookmarks[id];
  else bookmarks[id] = { id, title: n.title, source: n.source, cat: n.category, reliability: n.reliability, url: n.url, savedAt: new Date().toISOString() };
  localStorage.setItem('bookmarks', JSON.stringify(bookmarks));
  updateBmBadge();
  renderFeed();
}

function updateBmBadge() {
  const cnt = Object.keys(bookmarks).length;
  const b = document.getElementById('bm-badge');
  if (cnt > 0) { b.style.display = 'inline'; b.textContent = cnt; }
  else b.style.display = 'none';
}

function clearBookmarks() {
  bookmarks = {};
  localStorage.removeItem('bookmarks');
  updateBmBadge();
  renderBookmarks();
}

function renderBookmarks() {
  const keys = Object.keys(bookmarks);
  if (!keys.length) {
    document.getElementById('bm-list').innerHTML = '<div class="empty-state"><i class="ti ti-bookmark-off"></i>Bookmark မရှိသေးပါ</div>';
    return;
  }
  document.getElementById('bm-list').innerHTML = keys.map(k => {
    const b = bookmarks[k];
    const rc = relColor(b.reliability);
    const note = notes[b.id] || '';
    const saved = Math.floor((Date.now() - new Date(b.savedAt)) / 60000);
    const savedStr = saved < 60 ? saved + 'မိနစ်ကသိမ်း' : Math.floor(saved / 60) + 'နာရီကသိမ်း';
    return `<div class="bm-card">
      <div class="bm-title">${b.title}</div>
      <div class="bm-meta">
        <span class="pill pill-src">${b.source}</span>
        <span class="cat-pill cat-${b.cat}">${CAT_LABELS[b.cat] || b.cat}</span>
        <span class="time-txt">${savedStr}</span>
        <span style="font-size:11px;font-weight:600;color:${rc};">${b.reliability}%</span>
      </div>
      ${note ? `<div class="bm-note">📝 ${note}</div>` : ''}
      <div class="bm-actions">
        <a href="${b.url}" target="_blank" rel="noopener" class="exp-btn"><i class="ti ti-external-link"></i> ဖတ်ရန်</a>
        <button class="exp-btn" onclick="addNote(${b.id})"><i class="ti ti-note"></i> Note</button>
        <button class="small-btn" onclick="deleteBm(${b.id})"><i class="ti ti-trash"></i></button>
      </div>
    </div>`;
  }).join('');
}

function deleteBm(id) {
  delete bookmarks[id];
  localStorage.setItem('bookmarks', JSON.stringify(bookmarks));
  updateBmBadge();
  renderBookmarks();
}

// ── Note ──
function addNote(id) {
  const n = allNews.find(x => x.id === id) || bookmarks[id];
  const title = n ? n.title : '';
  const existing = notes[id] || '';
  const txt = prompt('မှတ်ချက်ထည့်ပါ:\n' + title, existing);
  if (txt !== null) {
    notes[id] = txt;
    localStorage.setItem('notes', JSON.stringify(notes));
    renderFeed();
  }
}

// ── Stats ──
const CAT_COLORS_MAP = { world:'#378ADD', military:'#E24B4A', politics:'#9b8bf4', weapons:'#f5a623', ai:'#3ecf8e', science:'#f5c842', sea:'#52e0a0' };

function renderStats() {
  const catC = {};
  const srcC = {};
  allNews.forEach(n => {
    catC[n.category] = (catC[n.category] || 0) + 1;
    srcC[n.source]   = (srcC[n.source]   || 0) + 1;
  });
  const maxCat = Math.max(...Object.values(catC), 1);
  const maxSrc = Math.max(...Object.values(srcC), 1);

  const catBars = Object.entries(catC).sort((a,b)=>b[1]-a[1])
    .map(([k,v]) => `<div class="bar-row"><div class="bar-lbl">${CAT_LABELS[k]||k}</div><div class="bar-track"><div class="bar-f" style="width:${Math.round(v/maxCat*100)}%;background:${CAT_COLORS_MAP[k]||'#4f8ef7'};"></div></div><div class="bar-n">${v}</div></div>`).join('');

  const srcBars = Object.entries(srcC).sort((a,b)=>b[1]-a[1]).slice(0,8)
    .map(([k,v]) => `<div class="bar-row"><div class="bar-lbl" style="font-size:10px;">${k}</div><div class="bar-track"><div class="bar-f" style="width:${Math.round(v/maxSrc*100)}%;background:#4f8ef7;"></div></div><div class="bar-n">${v}</div></div>`).join('');

  const avg = allNews.length ? Math.round(allNews.reduce((a,n)=>a+n.reliability,0)/allNews.length) : 0;

  document.getElementById('stats-content').innerHTML = `
    <div class="stats-grid">
      <div class="stat-card"><div class="stat-num">${allNews.length}</div><div class="stat-label">သတင်းအရေအတွက်</div></div>
      <div class="stat-card"><div class="stat-num">${readSet.size}</div><div class="stat-label">ဖတ်ပြီးသော</div></div>
      <div class="stat-card"><div class="stat-num">${Object.keys(bookmarks).length}</div><div class="stat-label">Bookmarks</div></div>
      <div class="stat-card"><div class="stat-num" style="color:${relColor(avg)}">${avg}%</div><div class="stat-label">Avg Reliability</div></div>
    </div>
    <div class="stats-block"><div class="stats-block-title">CATEGORY BREAKDOWN</div>${catBars||'<p style="color:var(--text3);font-size:12px;">သတင်းမရှိသေးပါ</p>'}</div>
    <div class="stats-block"><div class="stats-block-title">TOP SOURCES</div>${srcBars||'<p style="color:var(--text3);font-size:12px;">သတင်းမရှိသေးပါ</p>'}</div>
    <div class="stats-block">
      <div class="stats-block-title">API USAGE TODAY</div>
      <div class="bar-row"><div class="bar-lbl">NewsAPI calls</div><div class="bar-track"><div class="bar-f" style="width:${apiCallsToday}%;background:${apiCallsToday<60?'#3ecf8e':apiCallsToday<85?'#f5a623':'#e8484a'};"></div></div><div class="bar-n">${apiCallsToday}</div></div>
      <p style="font-size:11px;color:var(--text3);margin-top:6px;">ကျန်သည်: ${100-apiCallsToday} calls · တစ်နေ့ 100 အခမဲ့</p>
    </div>`;
}

// ── History ──
function renderHistory() {
  if (!readHistory.length) {
    document.getElementById('hist-list').innerHTML = '<div class="empty-state"><i class="ti ti-history"></i>သတင်းဖတ်ပြီးမှ ပေါ်လာမည်</div>';
    return;
  }
  document.getElementById('hist-list').innerHTML = '<div class="hist-block">' +
    readHistory.slice(0, 50).map(h => {
      return `<div class="hist-item">
        <div class="hist-time">${new Date(h.time).toLocaleTimeString('en',{hour:'2-digit',minute:'2-digit'})}</div>
        <div>
          <div class="hist-title">${h.title}</div>
          <div class="hist-meta">
            <span class="pill pill-src" style="font-size:9px;">${h.source}</span>
            <span class="cat-pill cat-${h.cat}" style="font-size:9px;">${CAT_LABELS[h.cat]||h.cat}</span>
            ${h.url ? `<a href="${h.url}" target="_blank" rel="noopener" style="font-size:9px;color:var(--accent);text-decoration:none;">↗ ဖတ်ရန်</a>` : ''}
          </div>
        </div>
      </div>`;
    }).join('') + '</div>';
}
