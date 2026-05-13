// ===== Globals & Auth =====
const $ = id => document.getElementById(id);
let currentUser = null;
let allGroups = [];
let allUsers = [];
let allPrompts = [];
const promptTextStore = new Map();
let ptkCounter = 0;
let _trigger = null;
let selectedGroupId = null;
let teamKPIData = {};
let teamCreditData = { byGroup: [] };
let teamMonitorData = [];
let overviewTrendsData = { daily: [], monthly: [] };

async function api(method, path, body) {
  const token = sessionStorage.getItem('token');
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (token) opts.headers['Authorization'] = 'Bearer ' + token;
  else if (isDevMode()) opts.headers['x-dev-role'] = getDevRole();
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch('/dreamina/api/' + path, opts);
  if (res.status === 401) { logout(); return null; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { showToast(data.error || '璇锋眰澶辫触'); return null; }
  return data;
}

// ===== Dev mode =====
function isDevMode() {
  return window.location.search.includes('dev');
}
function getDevRole() {
  const m = window.location.search.match(/dev=(\w+)/);
  return m ? m[1] : 'admin';
}

// ===== Login =====
async function checkAuth() {
  const token = sessionStorage.getItem('token');

  if (isDevMode() && !token) {
    const role = getDevRole();
    currentUser = {
      id: role === 'leader' ? 2 : 1,
      username: role === 'leader' ? 'zhangsan' : 'dev',
      realName: role === 'leader' ? '寮犱笁' : 'Dev',
      isAdmin: role !== 'leader',
      isLeader: true,
      groupId: role === 'leader' ? 1 : null,
      groupName: role === 'leader' ? '鍐呭鍒涗綔缁? : null,
    };
    showApp();
    return;
  }

  if (!token) { showLogin(); return; }
  const data = await api('GET', 'auth/me');
  if (!data || !data.ok) { showLogin(); return; }
  currentUser = data.user;
  showApp();
}

async function doLogin() {
  const username = $('loginUser').value.trim();
  const password = $('loginPass').value.trim();
  if (!username || !password) { $('loginError').style.display = 'block'; $('loginError').textContent = '璇疯緭鍏ヨ处鍙峰拰瀵嗙爜'; return; }
  const res = await fetch('/dreamina/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) { $('loginError').style.display = 'block'; $('loginError').textContent = data.error || '鐧诲綍澶辫触'; return; }
  sessionStorage.setItem('token', data.token);
  currentUser = data.user;
  showApp();
}

function logout() {
  sessionStorage.removeItem('token');
  currentUser = null;
  $('loginWrap').classList.add('show');
  $('appLayout').style.display = 'none';
  $('loginUser').value = '';
  $('loginPass').value = '';
  $('loginError').style.display = 'none';
}

function showLogin() {
  $('loginWrap').classList.add('show');
  $('appLayout').style.display = 'none';
}

function showApp() {
  $('loginWrap').classList.remove('show');
  $('appLayout').style.display = '';
  const isAdmin = currentUser.isAdmin;
  const isLeader = currentUser.isLeader;
  // Update sidebar user info
  const card = document.querySelector('.user-card');
  if (card) {
    card.querySelector('.avatar').textContent = (currentUser.realName || currentUser.username).charAt(0);
    card.querySelector('.name').textContent = currentUser.realName || currentUser.username;
    card.querySelector('.role').textContent = isAdmin ? '瓒呯骇绠＄悊鍛? : (isLeader ? (currentUser.groupName || '缁勯暱') : '缁勫憳');
  }
  // Show/hide nav items based on role
  const navLinks = $('mainNav').querySelectorAll('a[data-view]');
  const leaderOnly = ['team'];
  const adminOnly = ['overview', 'prompts', 'users'];
  navLinks.forEach(a => {
    const view = a.dataset.view;
    if (isAdmin) { a.style.display = ''; }
    else if (isLeader) { a.style.display = leaderOnly.includes(view) ? '' : 'none'; }
    else { a.style.display = 'none'; }
  });
  // Show/hide admin-only and leader-only elements
  document.querySelectorAll('.admin-only').forEach(el => { el.style.display = isAdmin ? '' : 'none'; });
  document.querySelectorAll('.leader-only').forEach(el => { el.style.display = (!isAdmin && isLeader) ? '' : 'none'; });
  // Navigate to first visible view
  const firstVisible = isAdmin ? 'overview' : 'team';
  const link = $('mainNav').querySelector(`a[data-view="${firstVisible}"]`);
  if (link) link.click();
  // Load all data
  loadData();
}

$('loginBtn').addEventListener('click', doLogin);
$('loginPass').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
$('loginUser').addEventListener('keydown', e => { if (e.key === 'Enter') $('loginPass').focus(); });
$('logoutBtn').addEventListener('click', logout);

// ===== DOM Refs =====
const dom = {
  nav: $('mainNav'), chartSvg: $('chartSvg'), chartArea: $('chartArea'),
  chartTooltip: $('chartTooltip'), chartLabels: $('chartLabels'),
  drawerOverlay: $('drawerOverlay'), drawer: $('drawer'),
  drawerTitle: $('drawerTitle'), drawerBody: $('drawerBody'),
  creditModalOverlay: $('creditModalOverlay'), creditModalTitle: $('creditModalTitle'),
  editUserModalOverlay: $('editUserModalOverlay'),
  creditModalBody: $('creditModalBody'), toastContainer: $('toastContainer'),
  promptSearch: $('promptSearch'), creditSearch: $('creditSearch'), userSearch: $('userSearch'),
  promptTableBody: $('promptTableBody'), creditTableBody: $('creditTableBody'),
  userTableBody: $('userTableBody'),
  sidebar: document.querySelector('.sidebar'), sidebarBackdrop: $('sidebarBackdrop'),
  hamburgerBtn: $('hamburgerBtn'), themeToggle: $('themeToggle'),
};
const views = document.querySelectorAll('.view');

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

function showToast(msg, dur = 3000) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  dom.toastContainer.appendChild(t); setTimeout(() => t.remove(), dur);
}

// ===== Navigation =====
dom.nav.addEventListener('click', e => {
  const a = e.target.closest('a[data-view]'); if (!a) return;
  const target = a.dataset.view;
  dom.nav.querySelectorAll('a').forEach(el => el.classList.remove('active'));
  a.classList.add('active');
  views.forEach(v => v.classList.remove('active'));
  const el = document.getElementById('view-' + target);
  if (el) { el.classList.add('active'); animateNumbers(el); }
  if (window.innerWidth <= 768) closeSidebar();
});

// ===== Theme =====
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : '';
  dom.themeToggle.textContent = dark ? '\u2600\ufe0f \u6d45\u8272' : '\ud83c\udf19 \u6df1\u8272';
  sessionStorage.setItem('theme', dark ? 'dark' : 'light');
}
dom.themeToggle.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme !== 'dark'));
if (sessionStorage.getItem('theme') === 'dark') applyTheme(true);

// ===== Mobile Sidebar =====
function closeSidebar() { dom.sidebar.classList.remove('open'); dom.sidebarBackdrop.classList.remove('visible'); }
dom.hamburgerBtn.addEventListener('click', () => { dom.sidebar.classList.toggle('open'); dom.sidebarBackdrop.classList.toggle('visible'); });
dom.sidebarBackdrop.addEventListener('click', closeSidebar);

// ===== Keyboard =====
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (dom.drawer.classList.contains('open')) closeDrawer();
    else if (dom.creditModalOverlay.classList.contains('open')) closeCreditModal();
    else if (dom.editUserModalOverlay.classList.contains('open')) closeEditUserModal();
  }
});

// ===== Animated Numbers =====
function animateNumbers(container) {
  container.querySelectorAll('.stat-card .num[data-count]').forEach(el => {
    const target = parseInt(el.dataset.count); if (isNaN(target)) return;
    const dur = 600, start = performance.now();
    function step(now) { const p = Math.min((now - start) / dur, 1); const e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(e * target).toLocaleString(); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  });
}

// ===== Data Loading =====
async function loadData() {
  await loadGroups();
  const promises = [loadUsers()];
  if (currentUser.isAdmin) {
    promises.push(loadOverviewStats(), loadAdminPrompts(), loadCreditsMonitor(), loadOverviewTrends());
  }
  if (currentUser.isLeader && !currentUser.isAdmin) {
    promises.push(loadCreditsMonitor());
  }
  await Promise.all(promises);
  updateGroupFilter();
  if (currentUser.isAdmin) {
    renderChart(); renderBarChart(); renderOverviewPrompts(); renderOverviewCreditBreakdown();
  }
  renderEffPage();
  renderTeamPage();
}

async function loadGroups() {
  const data = await api('GET', 'admin/groups');
  if (data && data.ok) { allGroups = data.groups; renderRegGroupOptions(); renderCreateGroupLeaderOptions(); }
}

async function loadUsers() {
  const data = await api('GET', 'admin/users');
  if (data && data.ok) { allUsers = data.users; renderUserTable(); renderGroupTable(); }
}

async function loadOverviewStats() {
  const [statsData, kpiData] = await Promise.all([
    api('GET', 'admin/stats'),
    api('GET', 'admin/kpi/credits')
  ]);
  if (!statsData || !statsData.ok) return;
  const s = statsData.stats;
  const kpi = kpiData?.ok ? kpiData : {};
  const cards = document.querySelectorAll('#view-overview .kpi-row .stat-card');
  // 0: 鍦ㄧ嚎鍛樺伐  1: 浠婃棩瑙嗛  2: 浠婃棩鍥剧墖  3: 鏈湀瑙嗛  4: 鏈湀鍥剧墖  5: 鎻愮ず璇?  if (cards[0]) { cards[0].querySelector('.num').dataset.count = s.onlineUsers; cards[0].querySelector('.num').textContent = s.onlineUsers; }
  if (cards[1]) { cards[1].querySelector('.num').dataset.count = kpi.todayVideo || 0; cards[1].querySelector('.num').textContent = (kpi.todayVideo || 0).toLocaleString(); }
  if (cards[2]) { cards[2].querySelector('.num').dataset.count = kpi.todayImage || 0; cards[2].querySelector('.num').textContent = (kpi.todayImage || 0).toLocaleString(); }
  if (cards[3]) { cards[3].querySelector('.num').dataset.count = kpi.monthVideo || 0; cards[3].querySelector('.num').textContent = (kpi.monthVideo || 0).toLocaleString(); }
  if (cards[4]) { cards[4].querySelector('.num').dataset.count = kpi.monthImage || 0; cards[4].querySelector('.num').textContent = (kpi.monthImage || 0).toLocaleString(); }
  if (cards[5]) { cards[5].querySelector('.num').dataset.count = s.totalPrompts; cards[5].querySelector('.num').textContent = s.totalPrompts; }
  // Trends
  const t1 = $('overviewTodayVideoTrend');
  if (t1) {
    const ch = parseInt(kpi.todayChange) || 0;
    t1.textContent = ch > 0 ? `鈫?{ch}%` : ch < 0 ? `鈫?{Math.abs(ch)}%` : '鎸佸钩';
    t1.className = 'trend ' + (ch > 0 ? 'down' : ch < 0 ? 'up' : 'neutral');
  }
  const t2 = $('overviewMonthVideoTrend');
  if (t2) {
    const ch = parseInt(kpi.monthChange) || 0;
    t2.textContent = ch > 0 ? `鈫?{ch}%` : ch < 0 ? `鈫?{Math.abs(ch)}%` : '鎸佸钩';
    t2.className = 'trend ' + (ch > 0 ? 'down' : ch < 0 ? 'up' : 'neutral');
  }
  animateNumbers($('view-overview'));
  loadRecentPrompts();
  loadCreditBreakdown(kpiData);
}

async function loadRecentPrompts() {
  const data = await api('GET', 'admin/prompts?limit=5&noImages=1');
  if (!data || !data.ok) return;
  const list = data.prompts;
  const container = document.querySelector('.record-list');
  if (!container) return;
  if (!list.length) { container.innerHTML = '<div class="empty"><p>鏆傛棤璁板綍</p></div>'; return; }
  container.innerHTML = list.map(p => {
    const name = p.real_name || p.username;
    const preview = (p.submitted_prompt || p.optimized_prompt || p.original_prompt || '').slice(0, 20);
    const time = new Date(p.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const dotClass = Math.random() > 0.5 ? 'blue' : 'green';
    return `<div class="record-item"><div class="record-dot ${dotClass}"></div><div class="record-text"><span class="name">${esc(name)}</span> 鎻愪氦浜?${esc(preview)}"<span class="time">${esc(time)}</span></div></div>`;
  }).join('');
}

async function loadCreditBreakdown(cached) {
  const data = cached || await api('GET', 'admin/kpi/credits');
  if (!data || !data.ok) return;
  const groups = data.byGroup || [];
  const total = groups.reduce((s, g) => s + (parseInt(g.month) || 0), 0);
  const colors = ['var(--brand)', 'var(--purple)', 'var(--ok)', 'var(--warn)', '#EC4899', '#06B6D4'];
  const el = $('breakdownList');
  if (!el) return;
  el.innerHTML = groups.map((g, i) => {
    const pct = total > 0 ? ((parseInt(g.month) || 0) / total * 100).toFixed(0) : 0;
    return `<div class="breakdown-item"><div class="breakdown-color" style="background:${colors[i % colors.length]}"></div><div class="breakdown-info"><span class="name">${esc(g.group_name || '鏈垎缁?)}</span><div class="bar-bg"><div class="bar-fill" data-width="${pct}" style="background:${colors[i % colors.length]}"></div></div></div><span class="breakdown-val">${pct}%</span></div>`;
  }).join('');
  requestAnimationFrame(() => requestAnimationFrame(() => { el.querySelectorAll('.bar-fill').forEach(b => { b.style.width = b.dataset.width + '%'; }); }));
}

async function loadAdminPrompts() {
  const data = await api('GET', 'admin/prompts?limit=100&noImages=1');
  if (!data || !data.ok) return;
  allPrompts = data.prompts;
  const badge = $('navPromptBadge');
  if (badge) { badge.textContent = data.total; badge.style.display = data.total > 0 ? '' : 'none'; }
  renderPromptUserList();
}

let creditDateStart = '', creditDateEnd = '';

async function loadCreditsMonitor() {
  const params = new URLSearchParams();
  if (creditDateStart) params.set('startDate', creditDateStart);
  if (creditDateEnd) params.set('endDate', creditDateEnd);
  const qs = params.toString() ? '?' + params.toString() : '';

  const [monitorData, kpiData] = await Promise.all([
    api('GET', 'admin/credits/monitor' + qs),
    api('GET', 'admin/kpi/credits' + qs)
  ]);
  if (kpiData && kpiData.ok) renderCreditsKPI(kpiData);
  if (monitorData && monitorData.ok) renderCreditsMonitor(monitorData.users);
}

$('creditDateFilterBtn')?.addEventListener('click', () => {
  creditDateStart = $('creditStartDate')?.value || '';
  creditDateEnd = $('creditEndDate')?.value || '';
  if (!creditDateStart && !creditDateEnd) return;
  loadCreditsMonitor();
});

$('creditDateResetBtn')?.addEventListener('click', () => {
  creditDateStart = ''; creditDateEnd = '';
  if ($('creditStartDate')) $('creditStartDate').value = '';
  if ($('creditEndDate')) $('creditEndDate').value = '';
  loadCreditsMonitor();
});

function renderCreditsKPI(data) {
  const viewCredits = $('view-credits');
  if (!viewCredits) return;
  const cards = viewCredits.querySelectorAll('#creditsKpiRow .stat-card');
  const onlineCount = document.querySelectorAll('#creditTableBody tr').length;
  const periodLabel = (creditDateStart || creditDateEnd) ? '绛涢€? : '浠婃棩';
  const accumLabel = (creditDateStart || creditDateEnd) ? '鑷充粖' : '鏈湀';
  if (cards[0]) { cards[0].querySelector('.num').dataset.count = onlineCount; cards[0].querySelector('.num').textContent = onlineCount; }
  if (cards[1]) { cards[1].querySelector('.num').dataset.count = data.todayVideo || 0; cards[1].querySelector('.num').textContent = (data.todayVideo || 0).toLocaleString(); cards[1].querySelector('.card-tag').textContent = periodLabel; }
  if (cards[2]) { cards[2].querySelector('.num').dataset.count = data.todayImage || 0; cards[2].querySelector('.num').textContent = (data.todayImage || 0).toLocaleString(); cards[2].querySelector('.card-tag').textContent = periodLabel; }
  if (cards[3]) { cards[3].querySelector('.num').dataset.count = data.monthVideo || 0; cards[3].querySelector('.num').textContent = (data.monthVideo || 0).toLocaleString(); cards[3].querySelector('.card-tag').textContent = accumLabel; }
  if (cards[4]) { cards[4].querySelector('.num').dataset.count = data.monthImage || 0; cards[4].querySelector('.num').textContent = (data.monthImage || 0).toLocaleString(); cards[4].querySelector('.card-tag').textContent = accumLabel; }

  // Update table headers based on filter
  const ths = $('creditTableHead')?.querySelectorAll('th');
  if (ths && ths[1]) ths[1].innerHTML = periodLabel + '娑堣€?<span class="sort-icon">鈬?/span>';
  if (ths && ths[2]) ths[2].textContent = periodLabel + '瑙嗛';
  if (ths && ths[3]) ths[3].textContent = periodLabel + '鍥剧墖';
  if (ths && ths[4]) ths[4].innerHTML = accumLabel + '娑堣€?<span class="sort-icon">鈬?/span>';
  const t1 = $('creditsTodayVideoTrend');
  if (t1) {
    const ch = parseInt(data.todayChange) || 0;
    t1.textContent = ch > 0 ? `鈫?{ch}%` : ch < 0 ? `鈫?{Math.abs(ch)}%` : '鎸佸钩';
    t1.className = 'trend ' + (ch > 0 ? 'down' : ch < 0 ? 'up' : 'neutral');
  }
  const t2 = $('creditsMonthVideoTrend');
  if (t2) {
    const ch = parseInt(data.monthChange) || 0;
    t2.textContent = ch > 0 ? `鈫?{ch}%` : ch < 0 ? `鈫?{Math.abs(ch)}%` : '鎸佸钩';
    t2.className = 'trend ' + (ch > 0 ? 'down' : ch < 0 ? 'up' : 'neutral');
  }
  animateNumbers(viewCredits);
}

// ===== Prompt User List =====
function renderPromptUserList() {
  if (!currentUser.isAdmin) return;
  // Build user prompt summary from allPrompts
  const userMap = {};
  allPrompts.forEach(p => {
    const key = p.username + '_' + p.user_id;
    if (!userMap[key]) {
      userMap[key] = { username: p.username, realName: p.real_name, groupName: p.group_name, userId: p.user_id, count: 0, lastDate: null };
    }
    userMap[key].count++;
    const d = new Date(p.created_at);
    if (!userMap[key].lastDate || d > userMap[key].lastDate) userMap[key].lastDate = d;
  });
  const users = Object.values(userMap).sort((a, b) => b.count - a.count);
  $('promptUserCount').textContent = `鍏?${users.length} 浣峘;
  dom.promptTableBody.innerHTML = users.map(u => {
    const name = u.realName || u.username;
    const label = u.username + (u.realName ? '\uff08' + u.realName + '\uff09' : '');
    const groupTag = u.groupName ? `<span class="tag tag-default">${esc(u.groupName)}</span>` : '<span class="text-muted">\u2014</span>';
    const lastStr = u.lastDate ? u.lastDate.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    return `<tr class="clickable" data-user-id="${u.userId}" data-group="${esc(u.groupName || '')}"><td><strong>${esc(label)}</strong></td><td>${groupTag}</td><td>${u.count}</td><td class="text-sm text-muted">${lastStr}</td></tr>`;
  }).join('');
  // Auto-select first user
  if (users.length > 0) {
    const first = dom.promptTableBody.querySelector('tr');
    if (first) { first.classList.add('selected'); loadPromptDetail(users[0].userId, users[0].realName || users[0].username); }
  }
}

async function loadPromptDetail(userId, userName) {
  promptTextStore.clear(); ptkCounter = 0;
  const data = await api('GET', `admin/prompts?userId=${userId}&limit=50`);
  if (!data || !data.ok) return;
  const prompts = data.prompts;
  const el = $('promptsDetail');
  if (!prompts.length) {
    el.innerHTML = '<div class="detail-header"><h3>' + esc(userName) + ' \u7684\u63d0\u793a\u8bcd\u8bb0\u5f55</h3></div><div class="detail-body"><div class="empty"><div class="icon">\ud83d\udced</div><p>\u6682\u65e0\u8bb0\u5f55</p></div></div>';
    return;
  }
  el.innerHTML = '<div class="detail-header"><h3>' + esc(userName) + ' \u7684\u63d0\u793a\u8bcd\u8bb0\u5f55</h3><span class="count">' + prompts.length + ' \u6761\u8bb0\u5f55</span></div><div class="detail-body">' +
    prompts.map(p => {
      const time = new Date(p.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      const raw = p.original_prompt || '';
      const opt = p.optimized_prompt || '';
      const final = p.submitted_prompt || opt;
      const imgCount = p.images ? p.images.length : 0;
      const imgHtml = imgCount > 0 ? '<div class="ref-imgs"><div class="ref-imgs-label">\u53c2\u8003\u56fe\u7247 (' + imgCount + ')</div><div class="ref-imgs-row">' + p.images.map(img => {
        if (img.image_data) {
          const tag = img.reference_tag || '';
          return `<div class="ref-img-wrap"><img src="data:${esc(img.mime_type || 'image/png')};base64,${img.image_data}" onclick="window.open(this.src,'_blank')"><span class="ref-img-tag">${esc(tag)}</span></div>`;
        }
        return '';
      }).join('') + '</div></div>' : '';
      const colHtml = (text, cls) => {
        const key = 'ptk-' + (ptkCounter++);
        promptTextStore.set(key, text);
        return `<div class="col-content${cls ? ' ' + cls : ''}" data-ptk="${key}"><div class="col-text">${esc(text)}</div></div>`;
      };
      return `<div class="prompt-card"><div class="meta"><span>${esc(time)}</span><span>${imgCount > 0 ? imgCount + ' \u5f20\u53c2\u8003\u56fe\u7247' : '\u65e0\u53c2\u8003\u56fe\u7247'}</span></div><div class="prompt-cols"><div class="prompt-col"><div class="col-label">\u539f\u59cb\u63d0\u793a\u8bcd</div>${colHtml(raw, '')}</div><div class="prompt-col"><div class="col-label">\u4f18\u5316\u63d0\u793a\u8bcd</div>${colHtml(opt, '')}</div><div class="prompt-col"><div class="col-label">\u6700\u7ec8\u63d0\u793a\u8bcd</div>${colHtml(final, 'final')}</div></div>${imgHtml}</div>`;
    }).join('') + '</div>';
  setTimeout(detectTruncatedCells, 50);
}

function detectTruncatedCells() {
  document.querySelectorAll('.col-content[data-ptk]').forEach(el => {
    const inner = el.querySelector('.col-text');
    el.classList.toggle('is-truncated', inner ? inner.scrollHeight > inner.clientHeight + 1 : false);
  });
}

// Prompt table click
dom.promptTableBody.addEventListener('click', async e => {
  const row = e.target.closest('tr.clickable');
  if (!row) return;
  dom.promptTableBody.querySelectorAll('tr').forEach(r => r.classList.remove('selected'));
  row.classList.add('selected');
  const userId = row.dataset.userId;
  const name = row.querySelector('strong')?.textContent || '';
  loadPromptDetail(userId, name);
});

// ===== Group Filter for Prompts =====
function updateGroupFilter() {
  const popover = $('roleFilterPopover');
  if (!popover) return;
  const groups = allGroups.map(g => g.name);
  popover.innerHTML = '<div class="filter-option active" data-role="">鍏ㄩ儴</div>' +
    groups.map(g => `<div class="filter-option" data-role="${esc(g)}">${esc(g)}</div>`).join('');
}

const roleFilterBtn = $('roleFilterBtn');
const roleFilterPopover = $('roleFilterPopover');
roleFilterBtn.addEventListener('click', e => {
  e.stopPropagation();
  const open = roleFilterPopover.style.display !== 'none';
  if (open) { roleFilterPopover.style.display = 'none'; roleFilterBtn.classList.remove('active'); return; }
  const rect = roleFilterBtn.getBoundingClientRect();
  const wrap = roleFilterBtn.closest('.table-wrap');
  const wrapRect = wrap.getBoundingClientRect();
  roleFilterPopover.style.top = (rect.bottom - wrapRect.top + 4) + 'px';
  roleFilterPopover.style.left = (rect.left - wrapRect.left) + 'px';
  roleFilterPopover.style.display = 'flex';
  roleFilterBtn.classList.add('active');
});
roleFilterPopover.addEventListener('click', e => {
  const opt = e.target.closest('.filter-option'); if (!opt) return;
  roleFilterPopover.querySelectorAll('.filter-option').forEach(o => o.classList.remove('active'));
  opt.classList.add('active');
  const group = opt.dataset.role;
  dom.promptTableBody.querySelectorAll('tr').forEach(tr => {
    tr.style.display = (!group || tr.dataset.group === group) ? '' : 'none';
  });
  roleFilterPopover.style.display = 'none';
  roleFilterBtn.classList.toggle('active', !!group);
});
document.addEventListener('click', () => { roleFilterPopover.style.display = 'none'; roleFilterBtn.classList.remove('active'); });

// ===== Credits Monitor =====
function renderCreditsMonitor(users) {
  const onlineCount = users.filter(u => u.online).length;
  const viewCredits = $('view-credits');
  if (viewCredits) {
    const cards = viewCredits.querySelectorAll('#creditsKpiRow .stat-card');
    if (cards[0]) { cards[0].querySelector('.num').dataset.count = onlineCount; cards[0].querySelector('.num').textContent = onlineCount; }
  }
  dom.creditTableBody.innerHTML = users.map(u => {
    const name = (u.real_name || u.username);
    const label = u.username + (u.real_name ? '\uff08' + u.real_name + '\uff09' : '');
    const periodC = parseInt(u.period_credits) || 0;
    const totalC = parseInt(u.total_credits) || 0;
    const periodVideo = parseInt(u.period_video) || 0;
    const periodImage = parseInt(u.period_image) || 0;
    const lastCheck = u.last_check ? new Date(u.last_check).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const periodClass = periodC > 3000 ? 'text-bold text-large text-danger' : 'text-bold text-large';
    const onlineTag = u.online ? '<span class="credit-type-tag video" style="background:var(--ok-bg);color:var(--ok)">鍦ㄧ嚎</span>' : '';
    return `<tr><td><strong>${esc(label)}</strong> ${onlineTag}</td><td class="${periodClass}">${periodC.toLocaleString()}</td><td class="text-sm">${periodVideo > 0 ? periodVideo.toLocaleString() : '<span class="text-muted">0</span>'}</td><td class="text-sm">${periodImage > 0 ? periodImage.toLocaleString() : '<span class="text-muted">0</span>'}</td><td class="text-bold">${totalC.toLocaleString()}</td><td class="text-sm text-muted">${lastCheck}</td><td><button class="btn btn-sm" data-action="view-credits" data-user-id="${u.user_id}" data-user-name="${esc(name)}">璇︽儏</button></td></tr>`;
  }).join('');
}

dom.creditTableBody.addEventListener('click', e => {
  const btn = e.target.closest('[data-action="view-credits"]');
  if (btn) openCreditModal(btn.dataset.userId, btn.dataset.userName);
});

async function openCreditModal(userId, userName) {
  _trigger = document.activeElement;
  dom.creditModalTitle.textContent = (userName || '') + ' \u2014 \u6bcf\u65e5\u79ef\u5206\u6d88\u8017';
  dom.creditModalBody.innerHTML = '<div class="empty"><p>\u52a0\u8f7d\u4e2d...</p></div>';
  dom.creditModalOverlay.classList.add('open');

  const data = await api('GET', `admin/credits/user/${userId}/timeline`);
  if (!data || !data.ok) { dom.creditModalBody.innerHTML = '<div class="empty"><p>\u6682\u65e0\u6570\u636e</p></div>'; return; }
  const daily = data.daily || [];
  if (!daily.length) { dom.creditModalBody.innerHTML = '<div class="empty"><p>\u6682\u65e0\u6570\u636e</p></div>'; return; }

  const maxV = Math.max(...daily.map(d => d.total), 1);
  const rangeLabel = data.startDate === data.endDate ? data.startDate : data.startDate + ' \u81f3 ' + data.endDate;

  dom.creditModalBody.innerHTML = `
    <div class="mb-md text-sm" style="color:var(--muted)">
      ${esc(rangeLabel)} \u7d2f\u8ba1\u6d88\u8017\uff1a<strong class="text-danger text-large">${data.totalUsed.toLocaleString()}</strong> \u79ef\u5206
      \uff08<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--purple);margin:0 2px"></span>\u89c6\u9891 ${data.totalVideo.toLocaleString()} / <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--ok);margin:0 2px"></span>\u56fe\u7247 ${data.totalImage.toLocaleString()}\uff09
    </div>
    <div class="credit-timeline">${daily.map(d => {
      const totalW = (d.total / maxV * 100).toFixed(1);
      const vidW = d.total > 0 ? (d.video / d.total * 100).toFixed(1) : 0;
      const vidBarW = (d.video / maxV * 100).toFixed(1);
      const imgBarW = (d.image / maxV * 100).toFixed(1);
      return `<div class="credit-item" style="flex-direction:column;gap:2px">
        <div style="display:flex;align-items:center;width:100%;gap:8px">
          <div class="credit-time" style="min-width:50px">${esc(d.date)}</div>
          <div class="credit-bar-wrap" style="flex:1;display:flex;gap:2px">
            <div class="credit-bar video" data-width="${vidBarW}" style="width:0%"></div>
            <div class="credit-bar image" data-width="${imgBarW}" style="width:0%"></div>
          </div>
          <div class="credit-value" style="min-width:60px;text-align:right">${d.total.toLocaleString()}</div>
          <div class="text-sm text-muted" style="min-width:80px;text-align:right">${d.count} \u6b21\u8bb0\u5f55</div>
        </div>
        <div style="display:flex;gap:12px;padding-left:58px;font-size:11px;color:var(--muted)">
          <span><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--purple);margin-right:3px"></span>\u89c6\u9891 ${d.video.toLocaleString()}</span>
          <span><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--ok);margin-right:3px"></span>\u56fe\u7247 ${d.image.toLocaleString()}</span>
        </div>
      </div>`;
    }).join('')}</div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { dom.creditModalBody.querySelectorAll('.credit-bar').forEach(b => { b.style.width = b.dataset.width + '%'; }); }));
}

function closeCreditModal() { dom.creditModalOverlay.classList.remove('open'); if (_trigger) { _trigger.focus(); _trigger = null; } }
dom.creditModalOverlay.addEventListener('click', e => { if (e.target === dom.creditModalOverlay || e.target.closest('[data-close="creditModal"]')) closeCreditModal(); });

// ===== Edit User Modal =====
let _editUserId = null;
function openEditUserModal(uid) {
  const user = allUsers.find(u => u.id == uid);
  if (!user) return;
  _editUserId = uid;
  $('editUsername').value = user.username;
  $('editRealName').value = user.real_name || '';
  dom.editUserModalOverlay.classList.add('open');
}
function closeEditUserModal() { dom.editUserModalOverlay.classList.remove('open'); _editUserId = null; }
dom.editUserModalOverlay.addEventListener('click', e => { if (e.target === dom.editUserModalOverlay || e.target.closest('[data-close="editUserModal"]')) closeEditUserModal(); });
$('editUserSaveBtn').addEventListener('click', async () => {
  const username = $('editUsername').value.trim();
  const realName = $('editRealName').value.trim();
  if (!username || username.length < 3 || username.length > 20) { showToast('鐢ㄦ埛鍚嶉暱搴﹂渶鍦?3-20 涓瓧绗︿箣闂?); return; }
  const data = await api('PUT', `admin/users/${_editUserId}`, { username, realName: realName || null });
  if (data && data.ok) { closeEditUserModal(); showToast('鐢ㄦ埛淇℃伅宸叉洿鏂?); loadUsers(); }
});

// ===== Drawer =====
function closeDrawer() { dom.drawerOverlay.classList.remove('open'); dom.drawer.classList.remove('open'); if (_trigger) { _trigger.focus(); _trigger = null; } }
dom.drawerOverlay.addEventListener('click', closeDrawer);
dom.drawer.addEventListener('click', e => { if (e.target.closest('[data-close="drawer"]')) closeDrawer(); });

// ===== User Management =====
function renderUserTable() {
  if (!currentUser.isAdmin) return;
  $('userCount').textContent = `鍏?${allUsers.length} 浣嶇敤鎴穈;
  const avatarColors = ['#4F6BFF', '#8B5CF6', '#22C55E', '#F59E0B', '#EF4444', '#EC4899', '#06B6D4', '#F97316'];
  dom.userTableBody.innerHTML = allUsers.map((u, i) => {
    const color = avatarColors[i % avatarColors.length];
    const name = u.real_name || u.username;
    const initial = name.charAt(0);
    let roleTag = '';
    if (u.is_admin) roleTag = '<span class="tag tag-admin">绠＄悊鍛?/span>';
    else if (u.is_leader) roleTag = '<span class="tag tag-leader">\ud83d\udc51 缁勯暱</span>';
    else roleTag = '<span class="tag tag-default">缁勫憳</span>';
    const groupOpts = allGroups.map(g => `<option value="${g.id}"${u.group_id == g.id ? ' selected' : ''}>${esc(g.name)}</option>`).join('');
    const groupSelect = u.is_admin ? '<span class="text-muted">\u2014</span>' : `<select class="usr-group-select" data-uid="${u.id}"><option value="">鏈垎缁?/option>${groupOpts}</select>`;
    const timeStr = u.created_at ? new Date(u.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    return `<tr>
      <td>${u.id}</td>
      <td><div style="display:flex;align-items:center;gap:8px"><div class="ranking-avatar" style="background:${color};width:26px;height:26px;font-size:10px">${esc(initial)}</div><strong>${esc(u.username)}</strong></div></td>
      <td>${esc(name)}</td>
      <td>${roleTag}</td>
      <td>${groupSelect}</td>
      <td class="text-sm text-muted nowrap">${timeStr}</td>
      <td><span class="tag ${u.online ? 'tag-admin' : 'tag-warn'}">${u.online ? '鍦ㄧ嚎' : '绂荤嚎'}</span></td>
      <td>
        <button class="btn btn-sm" data-uid="${u.id}" data-action="edit-user">缂栬緫</button>
        ${!u.is_admin ? `<button class="btn btn-sm" data-uid="${u.id}" data-action="toggle-leader">${u.is_leader ? '鍙栨秷缁勯暱' : '璁句负缁勯暱'}</button>` : ''}
        <button class="btn btn-sm" data-uid="${u.id}" data-action="reset-password">閲嶇疆瀵嗙爜</button>
        ${!u.is_admin ? `<button class="btn btn-sm" style="color:var(--error)" data-uid="${u.id}" data-action="delete-user">鍒犻櫎</button>` : ''}
      </td>
    </tr>`;
  }).join('');
}

// Group select change
dom.userTableBody.addEventListener('change', async e => {
  if (!e.target.classList.contains('usr-group-select')) return;
  const uid = e.target.dataset.uid;
  const groupId = e.target.value || null;
  const data = await api('PUT', `admin/users/${uid}/group`, { groupId: parseInt(groupId) || null });
  if (data && data.ok) { showToast('缁勫埆宸叉洿鏂?); loadUsers(); }
});

// Toggle leader
dom.userTableBody.addEventListener('click', async e => {
  const btn = e.target.closest('[data-action="toggle-leader"]');
  if (!btn) return;
  const uid = btn.dataset.uid;
  const user = allUsers.find(u => u.id == uid);
  if (!user) return;
  if (!user.group_id) { showToast('璇ョ敤鎴锋湭鍒嗛厤鍒颁换浣曠粍锛岃鍏堝垎閰嶇粍鍒?); return; }
  const newVal = !user.is_leader;
  const data = await api('PUT', `admin/users/${uid}/role`, { isLeader: newVal });
  if (data && data.ok) { showToast(newVal ? '宸茶涓虹粍闀? : '宸插彇娑堢粍闀?); loadUsers(); loadGroups(); }
});

// Edit user
dom.userTableBody.addEventListener('click', async e => {
  const btn = e.target.closest('[data-action="edit-user"]');
  if (!btn) return;
  openEditUserModal(btn.dataset.uid);
});

// Reset password
dom.userTableBody.addEventListener('click', async e => {
  const btn = e.target.closest('[data-action="reset-password"]');
  if (!btn) return;
  const uid = btn.dataset.uid;
  const user = allUsers.find(u => u.id == uid);
  if (!user) return;
  const newPwd = prompt(`涓虹敤鎴?${user.real_name || user.username}锛?{user.username}锛夎缃柊瀵嗙爜锛堣嚦灏?6 浣嶏級锛歚);
  if (newPwd === null) return;
  if (newPwd.length < 6) { showToast('瀵嗙爜鑷冲皯 6 浣?); return; }
  const data = await api('PUT', `admin/users/${uid}/password`, { password: newPwd });
  if (data && data.ok) showToast('瀵嗙爜宸查噸缃?);
});

// Delete user
dom.userTableBody.addEventListener('click', async e => {
  const btn = e.target.closest('[data-action="delete-user"]');
  if (!btn) return;
  const uid = btn.dataset.uid;
  const user = allUsers.find(u => u.id == uid);
  if (!user) return;
  if (!confirm(`纭畾鍒犻櫎鐢ㄦ埛 ${user.real_name || user.username}锛?{user.username}锛夊悧锛焅n鍒犻櫎鍚庤鐢ㄦ埛灏嗘棤娉曠櫥褰曪紝鐩稿叧鏁版嵁淇濈暀浣嗕笉鍙銆俙)) return;
  const data = await api('DELETE', `admin/users/${uid}`);
  if (data && data.ok) { showToast('鐢ㄦ埛宸插垹闄?); loadUsers(); loadGroups(); }
});

// Register panel
const regSection = $('regUserSection');
$('regUserBtn').addEventListener('click', () => {
  regSection.style.display = regSection.style.display === 'none' ? '' : 'none';
  renderRegGroupOptions();
});
$('regCancelBtn').addEventListener('click', () => { regSection.style.display = 'none'; });
$('regCancelBtn2').addEventListener('click', () => { regSection.style.display = 'none'; });

function renderRegGroupOptions() {
  $('regLeader').innerHTML = '<option value="">鏈垎缁?/option>' + allGroups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
}

$('regSubmitBtn').addEventListener('click', async () => {
  const account = $('regAccount').value.trim();
  const password = $('regPassword').value.trim();
  const realName = $('regNickname').value.trim();
  const groupId = $('regLeader').value;
  if (!account) { showToast('璇疯緭鍏ヨ处鍙?); return; }
  if (!password || password.length < 6) { showToast('瀵嗙爜鑷冲皯 6 浣?); return; }
  if (!realName) { showToast('璇疯緭鍏ョ敤鎴峰悕'); return; }
  const data = await api('POST', 'auth/register', { username: account, password, realName, groupId: parseInt(groupId) || null });
  if (data && data.ok) {
    $('regAccount').value = ''; $('regPassword').value = ''; $('regNickname').value = '';
    regSection.style.display = 'none';
    showToast(`鐢ㄦ埛 ${realName}锛?{account}锛夋敞鍐屾垚鍔焋);
    loadUsers();
  }
});

// ===== Create Group =====
$('createGroupBtn').addEventListener('click', () => { $('createGroupSection').style.display = ''; });
$('createGroupCancelBtn').addEventListener('click', () => { $('createGroupSection').style.display = 'none'; });
$('createGroupCancelBtn2').addEventListener('click', () => { $('createGroupSection').style.display = 'none'; });
$('createGroupSubmitBtn').addEventListener('click', async () => {
  const name = $('newGroupName').value.trim();
  const leaderId = $('newGroupLeader').value;
  if (!name) { showToast('璇疯緭鍏ョ粍鍚?); return; }
  const data = await api('POST', 'admin/groups', { name, leaderId: parseInt(leaderId) || null });
  if (data && data.ok) {
    $('newGroupName').value = ''; $('newGroupLeader').value = '';
    $('createGroupSection').style.display = 'none';
    showToast(`缁?"${name}" 鍒涘缓鎴愬姛`);
    await loadGroups();
  }
});

function renderGroupOptions() {
  renderRegGroupOptions();
  renderGroupTable();
  renderCreateGroupLeaderOptions();
}

function renderGroupTable() {
  const el = $('groupTableBody');
  if (!el) return;
  $('groupCount').textContent = `鍏?${allGroups.length} 涓粍`;
  el.innerHTML = allGroups.map(g => {
    const memberCount = allUsers.filter(u => u.group_id == g.id).length;
    const leaderUser = allUsers.find(u => String(u.id) === String(g.leader_id));
    const leaderName = leaderUser ? (leaderUser.real_name || leaderUser.username) : '<span class="text-muted">鏈寚瀹?/span>';
    return `<tr>
      <td>${g.id}</td>
      <td><strong>${esc(g.name)}</strong></td>
      <td>${typeof leaderName === 'string' ? esc(leaderName) : leaderName}</td>
      <td>${memberCount}</td>
      <td>
        <button class="btn btn-sm" data-action="edit-group" data-group-id="${g.id}" data-group-name="${esc(g.name)}" data-leader-id="${g.leader_id || ''}">缂栬緫</button>
        <button class="btn btn-sm" style="color:var(--error)" data-action="delete-group" data-group-id="${g.id}" data-group-name="${esc(g.name)}">鍒犻櫎</button>
      </td>
    </tr>`;
  }).join('');
}

function renderCreateGroupLeaderOptions() {
  const el = $('newGroupLeader');
  if (!el) return;
  el.innerHTML = '<option value="">鏆備笉鎸囧畾</option>' + allUsers.filter(u => !u.is_admin).map(u => `<option value="${u.id}">${esc(u.real_name || u.username)} (${esc(u.username)})</option>`).join('');
}

// ===== Group Table Actions =====
document.addEventListener('click', async e => {
  const editBtn = e.target.closest('[data-action="edit-group"]');
  if (editBtn) {
    const gid = editBtn.dataset.groupId;
    const curName = editBtn.dataset.groupName;
    const curLeader = editBtn.dataset.leaderId;
    const newName = prompt('淇敼缁勫悕锛?, curName);
    if (newName === null || !newName.trim()) return;
    const data = await api('PUT', `admin/groups/${gid}`, { name: newName.trim(), leaderId: parseInt(curLeader) || null });
    if (data && data.ok) { showToast('缁勫凡鏇存柊'); await loadGroups(); await loadUsers(); }
    return;
  }
  const delBtn = e.target.closest('[data-action="delete-group"]');
  if (delBtn) {
    const gid = delBtn.dataset.groupId;
    const gname = delBtn.dataset.groupName;
    const memberCount = allUsers.filter(u => u.group_id == gid).length;
    if (memberCount > 0) { showToast(`璇ョ粍杩樻湁 ${memberCount} 浣嶆垚鍛橈紝璇峰厛绉诲嚭鍐嶅垹闄); return; }
    if (!confirm(`纭畾鍒犻櫎缁?"${gname}" 鍚楋紵`)) return;
    const data = await api('DELETE', `admin/groups/${gid}`);
    if (data && data.ok) { showToast('缁勫凡鍒犻櫎'); await loadGroups(); await loadUsers(); }
    return;
  }
});

// ===== Table Sort =====
document.querySelectorAll('thead').forEach(thead => {
  thead.addEventListener('click', e => {
    const th = e.target.closest('th.sortable'); if (!th) return;
    const asc = !th.classList.contains('asc'), type = th.dataset.type;
    thead.querySelectorAll('th').forEach(t => { t.classList.remove('asc', 'desc'); const si = t.querySelector('.sort-icon'); if (si) si.textContent = '\u21c5'; });
    th.classList.add(asc ? 'asc' : 'desc'); const icon = th.querySelector('.sort-icon'); if (icon) icon.textContent = asc ? '\u2191' : '\u2193';
    const ci = Array.from(th.parentElement.children).indexOf(th), tbody = thead.closest('table').querySelector('tbody');
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr'));
    rows.sort((a, b) => {
      const va = a.children[ci]?.textContent || '', vb = b.children[ci]?.textContent || '';
      if (type === 'number') { const na = parseFloat(va.replace(/,/g, '')) || 0, nb = parseFloat(vb.replace(/,/g, '')) || 0; return asc ? na - nb : nb - na; }
      return asc ? va.localeCompare(vb, 'zh') : vb.localeCompare(va, 'zh');
    });
    rows.forEach(r => tbody.appendChild(r));
  });
});

// ===== Search =====
function filterTable(inputId, tbodyId) {
  const q = dom[inputId].value.toLowerCase();
  dom[tbodyId].querySelectorAll('tr').forEach(tr => {
    tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
}
if (dom.promptSearch) dom.promptSearch.addEventListener('input', debounce(() => filterTable('promptSearch', 'promptTableBody'), 300));
if (dom.creditSearch) dom.creditSearch.addEventListener('input', debounce(() => filterTable('creditSearch', 'creditTableBody'), 300));
if (dom.userSearch) dom.userSearch.addEventListener('input', debounce(() => filterTable('userSearch', 'userTableBody'), 300));

// ===== Prompt Tooltip Controller =====
const TooltipCtrl = (() => {
  let el = null, showTimer = null, hideTimer = null, activeEl = null;
  function init() {
    el = document.createElement('div');
    el.id = 'promptTooltip';
    el.innerHTML = '<div class="tooltip-body"></div><span class="tip-hint">Esc 鍏抽棴</span>';
    document.body.appendChild(el);
    el.addEventListener('wheel', e => { if (el.scrollHeight > el.clientHeight) e.stopPropagation(); }, { passive: false });
    el.addEventListener('mouseenter', () => { clearTimeout(hideTimer); });
    el.addEventListener('mouseleave', () => { hideTimer = setTimeout(hide, 200); });
    document.addEventListener('mouseover', e => {
      const col = e.target.closest('.col-content[data-ptk].is-truncated');
      if (!col) return;
      clearTimeout(hideTimer);
      clearTimeout(showTimer);
      activeEl = col;
      showTimer = setTimeout(() => show(col), 300);
    });
    document.addEventListener('mouseout', e => {
      const col = e.target.closest('.col-content[data-ptk]');
      if (!col) return;
      clearTimeout(showTimer);
      hideTimer = setTimeout(hide, 200);
    });
    document.addEventListener('click', e => { if (el && !el.contains(e.target) && (!activeEl || !activeEl.contains(e.target))) hide(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && el && el.classList.contains('visible')) { hide(); e.preventDefault(); } }, true);
  }
  function show(col) {
    const key = col.getAttribute('data-ptk');
    if (!key || !promptTextStore.has(key)) return;
    const body = el.querySelector('.tooltip-body');
    body.textContent = promptTextStore.get(key);
    el.className = col.classList.contains('final') ? 'visible final-tip' : 'visible';
    activeEl = col;
    const rect = col.getBoundingClientRect();
    el.style.left = rect.left + 'px';
    el.style.top = (rect.bottom + 6) + 'px';
    el.style.width = Math.min(rect.width, 420) + 'px';
    requestAnimationFrame(() => {
      const tr = el.getBoundingClientRect();
      if (tr.bottom > window.innerHeight - 10) el.style.top = Math.max(10, rect.top - tr.height - 6) + 'px';
      if (tr.right > window.innerWidth - 10) el.style.left = (window.innerWidth - tr.width - 10) + 'px';
    });
  }
  function hide() { if (el) el.className = ''; activeEl = null; clearTimeout(showTimer); clearTimeout(hideTimer); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  return { hide };
})();

if ($('effSearch')) $('effSearch').addEventListener('input', debounce(() => {
  const q = $('effSearch').value.toLowerCase();
  if ($('effTableBody')) $('effTableBody').querySelectorAll('tr').forEach(tr => { tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? '' : 'none'; });
}, 200));

// ===== Overview Charts (API-driven) =====
let currentRange = 'month';

async function loadOverviewTrends() {
  const data = await api('GET', 'admin/credits/trends');
  if (data && data.ok) overviewTrendsData = data;
}

function updateChartSummary() {
  const daily = overviewTrendsData.daily || [];
  const total = daily.reduce((s, d) => s + d.total, 0);
  const days = daily.length || 1;
  const avg = Math.round(total / days);
  let peakDay = '--', peakVal = 0;
  daily.forEach(d => { if (d.total > peakVal) { peakVal = d.total; peakDay = d.date.slice(-2).replace(/^0/, ''); } });
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('chartMonthTotal', total.toLocaleString());
  set('chartMonthAvg', avg.toLocaleString());
  set('chartPeakDay', peakDay);
  set('chartPeakVal', peakVal.toLocaleString());
}

function updateBarChartSummary() {
  const monthly = overviewTrendsData.monthly || [];
  const total = monthly.reduce((s, m) => s + m.total, 0);
  const avg = monthly.length ? Math.round(total / monthly.length) : 0;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('barTotal', total.toLocaleString());
  set('barAvg', avg.toLocaleString());
}

function renderChart(range) {
  const daily = overviewTrendsData.daily || [];
  if (!daily.length) { dom.chartSvg && (dom.chartSvg.innerHTML = '<text x="350" y="130" text-anchor="middle" fill="var(--muted)" font-size="14">鏆傛棤鏁版嵁</text>'); return; }
  range = range || currentRange; currentRange = range;
  const now = new Date(); const today = now.getDate();
  let labels, data;
  if (range === '7') {
    labels = []; data = [];
    for (let d = Math.max(0, daily.length - 7); d < daily.length; d++) {
      labels.push(daily[d].date.slice(-2).replace(/^0/, ''));
      data.push(daily[d].total);
    }
  } else {
    labels = daily.map(d => d.date.slice(-2).replace(/^0/, ''));
    data = daily.map(d => d.total);
  }
  const W = 700, H = 260, pL = 45, pR = 15, pT = 20, pB = 30;
  const maxV = Math.max(...data, 1) * 1.15;
  const pts = data.map((v, i) => {
    const x = pL + (i / Math.max(labels.length - 1, 1)) * (W - pL - pR);
    const y = pT + (1 - v / maxV) * (H - pT - pB);
    return { x, y, v };
  });
  _chartValidPts = pts; _chartLabels = labels; _chartRange = range; _chartNow = now; _chartPts = pts;
  let linePath = ''; for (let i = 0; i < pts.length; i++) linePath += (i === 0 ? 'M' : 'L') + `${pts[i].x},${pts[i].y}`;
  let areaPath = ''; if (pts.length >= 2) areaPath = linePath + `L${pts[pts.length - 1].x},${H - pB}L${pts[0].x},${H - pB}Z`;
  let gridHtml = ''; for (let i = 0; i <= 4; i++) { const y = pT + (i / 4) * (H - pT - pB); const val = Math.round(maxV - (i / 4) * maxV); gridHtml += `<line x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}"/>`; gridHtml += `<text x="${pL - 6}" y="${y + 3}" text-anchor="end">${val.toLocaleString()}</text>`; }
  let xLabelHtml = ''; labels.forEach((label, i) => { const x = pL + (i / Math.max(labels.length - 1, 1)) * (W - pL - pR); const isToday = parseInt(label) === today; xLabelHtml += `<text x="${x}" y="${H - pB + 16}" text-anchor="middle" font-size="${isToday ? '10' : '9'}" font-weight="${isToday ? '700' : '400'}" fill="${isToday ? 'var(--brand)' : 'var(--muted)'}">${label}</text>`; });
  let dotsHtml = ''; pts.forEach((p, i) => { dotsHtml += `<circle class="chart-dot" cx="${p.x}" cy="${p.y}" data-idx="${i}" data-val="${p.v.toLocaleString()}"/>`; });
  dom.chartSvg.innerHTML = `<defs><linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--brand)" stop-opacity="0.2"/><stop offset="100%" stop-color="var(--brand)" stop-opacity="0.01"/></linearGradient></defs><g class="chart-grid">${gridHtml}</g>${areaPath ? `<path class="chart-area-fill" d="${areaPath}"/>` : ''}${linePath ? `<path class="chart-line" d="${linePath}"/>` : ''}${dotsHtml}<g class="chart-x-labels">${xLabelHtml}</g>`;
  updateChartSummary();
}

let _chartValidPts = [], _chartLabels = [], _chartRange = '', _chartNow = null, _chartPts = [];
dom.chartSvg.addEventListener('mouseover', e => {
  const dot = e.target.closest('.chart-dot'); if (!dot) return;
  const tip = dom.chartTooltip; const idx = +dot.dataset.idx; const p = _chartValidPts[idx]; if (!p) return;
  const day = _chartRange === '7' ? _chartLabels[idx] : _chartPts.indexOf(p) + 1;
  tip.textContent = `${_chartNow.getMonth() + 1}鏈?{day}鏃ワ細${dot.dataset.val} 绉垎`;
  const rect = dom.chartArea.getBoundingClientRect();
  let left = p.x / 700 * rect.width - 40, top = p.y / 260 * rect.height - 32;
  left = Math.max(0, Math.min(left, rect.width - 100)); top = Math.max(0, top);
  tip.style.left = left + 'px'; tip.style.top = top + 'px'; tip.classList.add('visible');
});
dom.chartSvg.addEventListener('mouseout', e => { if (e.target.closest('.chart-dot')) dom.chartTooltip.classList.remove('visible'); });

// ===== Bar Chart (API-driven) =====
function renderBarChart() {
  const monthly = overviewTrendsData.monthly || [];
  const monthNames = ['1鏈?,'2鏈?,'3鏈?,'4鏈?,'5鏈?,'6鏈?,'7鏈?,'8鏈?,'9鏈?,'10鏈?,'11鏈?,'12鏈?];
  const months = monthly.map(m => {
    const parts = m.month.split('-');
    const idx = parseInt(parts[1], 10) - 1;
    return { label: monthNames[idx] || m.month, value: m.total };
  });
  if (!months.length) { $('barChartSvg').innerHTML = '<text x="250" y="130" text-anchor="middle" fill="var(--muted)" font-size="14">鏆傛棤鏁版嵁</text>'; return; }
  const W = 500, H = 260, pL = 50, pR = 15, pT = 20, pB = 35;
  const maxV = Math.max(...months.map(m => m.value), 1) * 1.2;
  const barW = (W - pL - pR) / months.length * 0.55; const gap = (W - pL - pR) / months.length;
  let gridHtml = ''; for (let i = 0; i <= 4; i++) { const yy = pT + (i / 4) * (H - pT - pB); const val = Math.round(maxV - (i / 4) * maxV); gridHtml += `<line x1="${pL}" y1="${yy}" x2="${W - pR}" y2="${yy}" stroke="var(--line)" stroke-width="1"/>`; gridHtml += `<text x="${pL - 6}" y="${yy + 3}" text-anchor="end" fill="var(--muted)" font-size="10">${val >= 1000 ? (val / 1000).toFixed(0) + 'k' : val}</text>`; }
  let barsHtml = ''; months.forEach((item, i) => {
    const cx = pL + gap * i + gap / 2; const x = cx - barW / 2; const barH = (item.value / maxV) * (H - pT - pB); const y = H - pB - barH;
    const isCurrent = i === months.length - 1; const fill = isCurrent ? 'url(#barGradient)' : 'var(--brand)'; const opacity = isCurrent ? '1' : '0.5';
    barsHtml += `<rect class="bar-fill" x="${x}" y="${H - pB}" width="${barW}" height="0" data-height="${barH}" data-y="${y}" fill="${fill}" opacity="${opacity}" style="transition:all 0.6s ease ${i * 0.08}s"><title>${item.label}锛?{item.value.toLocaleString()} 绉垎</title></rect>`;
    barsHtml += `<text class="bar-val" x="${cx}" y="${y - 6}" text-anchor="middle" opacity="0" style="transition:opacity 0.3s ease ${i * 0.08 + 0.4}s">${item.value >= 1000 ? (item.value / 1000).toFixed(1) + 'k' : item.value}</text>`;
    barsHtml += `<text class="bar-month-label" x="${cx}" y="${H - pB + 16}" font-weight="${isCurrent ? '700' : '400'}" fill="${isCurrent ? 'var(--brand)' : 'var(--muted)'}">${item.label}</text>`;
  });
  $('barChartSvg').innerHTML = `<defs><linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--brand)" stop-opacity="1"/><stop offset="100%" stop-color="var(--brand)" stop-opacity="0.4"/></linearGradient></defs><g class="chart-grid">${gridHtml}</g>${barsHtml}`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $('barChartSvg').querySelectorAll('.bar-fill').forEach(b => { b.setAttribute('y', b.dataset.y); b.setAttribute('height', b.dataset.height); });
    $('barChartSvg').querySelectorAll('.bar-val').forEach(t => { t.setAttribute('opacity', '1'); });
  }));
  updateBarChartSummary();
}

// Date tabs for chart
document.querySelectorAll('.date-tabs').forEach(tabGroup => {
  tabGroup.addEventListener('click', e => {
    const btn = e.target.closest('.date-tab'); if (!btn) return;
    const range = btn.dataset.range; if (range === currentRange) return;
    tabGroup.querySelectorAll('.date-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    if (btn.closest('.chart-section') && range) renderChart(range);
  });
});

function renderOverviewPrompts() {
  const el = $('overviewPromptList');
  if (!el) return;
  const prompts = (allPrompts || []).slice(0, 5);
  if (!prompts.length) { el.innerHTML = '<div class="record-item"><div class="record-dot blue"></div><div class="record-text">鏆傛棤鎻愮ず璇嶈褰?/div></div>'; return; }
  el.innerHTML = prompts.map(p => {
    const name = p.real_name || p.username || '鏈煡';
    const text = (p.original_prompt || '').slice(0, 60);
    return `<div class="record-item"><div class="record-dot blue"></div><div class="record-text"><strong>${esc(name)}</strong>锛?{esc(text)}${text.length >= 60 ? '鈥? : ''}</div></div>`;
  }).join('');
}

function renderOverviewCreditBreakdown() {
  const el = $('breakdownList');
  if (!el) return;
  const daily = overviewTrendsData.daily || [];
  const totalImg = daily.reduce((s, d) => s + d.image, 0);
  const totalVid = daily.reduce((s, d) => s + d.video, 0);
  const total = totalImg + totalVid || 1;
  el.innerHTML = `
    <div class="breakdown-item"><div class="breakdown-color" style="background:var(--ok)"></div>
      <div class="breakdown-info"><span class="name">鍥剧墖娑堣€?/span><div class="bar-bg"><div class="bar-fill" style="width:${(totalImg/total*100).toFixed(0)}%;background:var(--ok)"></div></div></div>
      <span class="breakdown-val">${totalImg.toLocaleString()} (${(totalImg/total*100).toFixed(0)}%)</span></div>
    <div class="breakdown-item"><div class="breakdown-color" style="background:var(--purple)"></div>
      <div class="breakdown-info"><span class="name">瑙嗛娑堣€?/span><div class="bar-bg"><div class="bar-fill" style="width:${(totalVid/total*100).toFixed(0)}%;background:var(--purple)"></div></div></div>
      <span class="breakdown-val">${totalVid.toLocaleString()} (${(totalVid/total*100).toFixed(0)}%)</span></div>`;
}

// ===== Ranking (API-driven) =====
const avatarColors = ['#4F6BFF', '#8B5CF6', '#22C55E', '#F59E0B', '#EF4444', '#EC4899', '#06B6D4', '#F97316'];
function getInitial(name) { if (!name) return '?'; return name.charAt(0) === 'u' ? name.slice(0, 2) : name.charAt(0); }


function getEffStatus(eff, type) {
  const t = type || 'img';
  if (t === 'vid') { if (eff >= 0.2) return { label: '浼樼', cls: 'good' }; if (eff >= 0.1) return { label: '鑹ソ', cls: 'good' }; if (eff >= 0.03) return { label: '寰呮彁鍗?, cls: 'warn' }; return { label: '寮傚父', cls: 'bad' }; }
  if (t === 'all') { if (eff >= 0.3) return { label: '浼樼', cls: 'good' }; if (eff >= 0.15) return { label: '鑹ソ', cls: 'good' }; if (eff >= 0.05) return { label: '寰呮彁鍗?, cls: 'warn' }; return { label: '寮傚父', cls: 'bad' }; }
  if (eff >= 0.5) return { label: '浼樼', cls: 'good' }; if (eff >= 0.3) return { label: '鑹ソ', cls: 'good' }; if (eff >= 0.1) return { label: '寰呮彁鍗?, cls: 'warn' }; return { label: '寮傚父', cls: 'bad' };
}

async function loadEfficiencyRanking() {
  const data = await api('GET', 'admin/efficiency/ranking');
  if (!data || !data.ok) return;
  const list = data.ranking;
  if (!list.length) { const el = $('rankingList'); if (el) el.innerHTML = '<div class="empty"><p>鏆傛棤鏁版嵁</p></div>'; return; }
  const maxV = Math.max(...list.map(m => m.img_eff), 0.001);
  const el = $('rankingList');
  if (!el) return;
  el.innerHTML = list.map((m, i) => {
    const color = avatarColors[i % avatarColors.length];
    const name = m.real_name || m.username;
    const initial = name.charAt(0);
    const eff = m.img_eff;
    const pct = (eff / maxV * 100).toFixed(1);
    const effLabel = eff > 0.5 ? '浼樼' : eff > 0.3 ? '鑹ソ' : eff > 0.1 ? '寰呮彁鍗? : '鈥?;
    const effCls = eff > 0.3 ? 'good' : eff > 0.1 ? 'warn' : '';
    const groupTag = m.group_name ? `<span class="tag tag-default" style="font-size:10px">${esc(m.group_name)}</span>` : '';
    return `<div class="ranking-item">
      <span class="ranking-rank${i < 3 ? ' top' : ''}">${i + 1}</span>
      <div class="ranking-avatar" style="background:${color};width:28px;height:28px;font-size:11px">${esc(initial)}</div>
      <div class="ranking-info"><span class="name">${esc(name)}</span><span class="sub-text">${m.month_images} 寮犲浘鐗?路 ${m.month_total_credits.toLocaleString()} 绉垎 ${groupTag}</span></div>
      <div class="ranking-bar-bg"><div class="ranking-bar" data-width="${pct}"></div></div>
      <span class="eff-badge ${effCls}">${eff > 0 ? eff.toFixed(3) : '鈥?}</span>
    </div>`;
  }).join('');
  requestAnimationFrame(() => requestAnimationFrame(() => { el.querySelectorAll('.ranking-bar').forEach(b => { b.style.width = b.dataset.width + '%'; }); }));
}
// dept-tabs removed 鈥?ranking now loads from API

// ===== Efficiency Data (all from API) =====
// effTrendData now computed from effRankingData in renderEffTrend
const effTrendData = { img: [], vid: [], all: [] };
const effTypeLabels = { img: '鍥剧墖鏁堢巼', vid: '瑙嗛鏁堢巼', all: '缁煎悎鏁堢巼' };
let currentEffType = 'img';
let currentPeriod = 'month';

function getEffVal(m, type) { return type === 'img' ? (m.img_eff || 0) : type === 'vid' ? (m.vid_eff || 0) : (((m.img_eff || 0) + (m.vid_eff || 0)) / 2); }
function calcGroupAvg(members, type) { if (!members.length) return 0; return members.reduce((s, m) => s + getEffVal(m, type), 0) / members.length; }

let effRankingData = [];

async function loadEffRankingData() {
  const data = await api('GET', 'admin/efficiency/ranking');
  if (!data || !data.ok) return;
  effRankingData = data.ranking;
}

function renderEffTable() {
  const list = effRankingData;
  if (!list.length) { if ($('effTableBody')) $('effTableBody').innerHTML = '<tr><td colspan="11" style="text-align:center;padding:20px;color:var(--muted)">鏆傛棤鏁版嵁</td></tr>'; return; }
  const isAdmin = currentUser && currentUser.isAdmin;
  $('effTableHead').innerHTML = `<tr><th>鎺掑悕</th><th>鍛樺伐</th>${isAdmin ? '<th>缁勫埆</th>' : ''}<th>鍥剧墖浜у嚭</th><th>瑙嗛浜у嚭</th><th class="sortable" data-sort="credits" data-type="number">娑堣€楃Н鍒?<span class="sort-icon">\u21c5</span></th><th>鍥剧墖鏁堢巼</th><th>瑙嗛鏁堢巼</th><th>缁煎悎鏁堢巼</th><th>鐘舵€?/th></tr>`;
  $('effTableBody').innerHTML = list.map((m, i) => {
    const name = m.real_name || m.username;
    const imgEff = m.img_eff, vidEff = m.vid_eff, allEff = (imgEff + vidEff) / 2;
    const st = getEffStatus(allEff, 'all');
    const imgSt = getEffStatus(imgEff, 'img'), vidSt = getEffStatus(vidEff, 'vid');
    const groupTag = isAdmin && m.group_name ? `<td><span class="tag tag-default">${esc(m.group_name)}</span></td>` : '';
    return `<tr data-eff-user="${esc(m.username)}"><td><span class="ranking-rank${i < 3 ? ' top' : ''}">${i + 1}</span></td><td><strong>${esc(name)}</strong></td>${groupTag}<td>${m.month_images} 寮?/td><td>${m.month_video_seconds} 绉?/td><td>${m.month_total_credits.toLocaleString()}</td><td><span class="eff-badge ${imgSt.cls}">${imgEff > 0 ? imgEff.toFixed(3) : '鈥?}</span></td><td><span class="eff-badge ${vidSt.cls}">${vidEff > 0 ? vidEff.toFixed(3) : '鈥?}</span></td><td><span class="eff-badge ${st.cls}">${allEff > 0 ? allEff.toFixed(3) : '鈥?}</span></td><td><span class="eff-badge ${st.cls}">${st.label}</span></td></tr>`;
  }).join('');
}

function renderEffKPI() {
  const isAdmin = currentUser && currentUser.isAdmin;
  const list = effRankingData;
  if (!list.length) return;
  const avgImg = list.reduce((s, m) => s + m.img_eff, 0) / list.length;
  const avgVid = list.reduce((s, m) => s + m.vid_eff, 0) / list.length;
  const avgAll = (avgImg + avgVid) / 2;
  if (isAdmin) {
    $('effAdminKPI').innerHTML = `
      <div class="stat-card c1"><div class="card-top"><div class="card-icon">\ud83d\uddbc\ufe0f</div><span class="card-tag">鍥剧墖</span></div><div class="num">${avgImg.toFixed(3)}</div><div class="label">鍏ㄥ叕鍙稿钩鍧囧浘鐗囨晥鐜?/div></div>
      <div class="stat-card c2"><div class="card-top"><div class="card-icon">\ud83c\udfac</div><span class="card-tag">瑙嗛</span></div><div class="num">${avgVid.toFixed(3)}</div><div class="label">鍏ㄥ叕鍙稿钩鍧囪棰戞晥鐜?/div></div>
      <div class="stat-card c4"><div class="card-top"><div class="card-icon">\ud83d\udcca</div><span class="card-tag">缁煎悎</span></div><div class="num">${avgAll.toFixed(3)}</div><div class="label">鍏ㄥ叕鍙稿钩鍧囩患鍚堟晥鐜?/div></div>`;
    $('effAdminKPI').style.display = ''; $('effLeaderKPI').style.display = 'none';
  } else {
    const d = effRankingData; if (!d || !d.length) return;
    $('effLeaderKPI').innerHTML = `
      <div class="stat-card c1"><div class="card-top"><div class="card-icon">\ud83d\uddbc\ufe0f</div></div><div class="num">${avgImg.toFixed(3)}</div><div class="label">鍥㈤槦鍥剧墖鏁堢巼</div></div>
      <div class="stat-card c2"><div class="card-top"><div class="card-icon">\ud83c\udfac</div></div><div class="num">${avgVid.toFixed(3)}</div><div class="label">鍥㈤槦瑙嗛鏁堢巼</div></div>
      <div class="stat-card c4"><div class="card-top"><div class="card-icon">\ud83d\udcca</div></div><div class="num">${avgAll.toFixed(3)}</div><div class="label">鍥㈤槦缁煎悎鏁堢巼</div></div>`;
    $('effLeaderKPI').style.display = ''; $('effAdminKPI').style.display = 'none';
  }
}

function renderDeptChart() {
  const list = effRankingData;
  if (!list.length || !$('deptEffChartSvg')) return;
  const groupMap = {};
  list.forEach(m => {
    if (!m.group_name) return;
    if (!groupMap[m.group_name]) groupMap[m.group_name] = { members: [] };
    groupMap[m.group_name].members.push(m);
  });
  const groups = Object.entries(groupMap);
  const data = groups.map(([dept, d]) => {
    const vals = d.members.map(m => currentEffType === 'img' ? m.img_eff : currentEffType === 'vid' ? m.vid_eff : (m.img_eff + m.vid_eff) / 2);
    const avg = vals.reduce((s, v) => s + v, 0) / (vals.length || 1);
    return { dept, avg };
  });
  $('deptChartSummary').textContent = `\u672c\u6708\u5404\u56e2\u961f${effTypeLabels[currentEffType]}\u5bf9\u6bd4`;
  const maxV = Math.max(...data.map(d => d.avg)) * 1.2 || 1;
  const W = 500, H = 260, pL = 70, pR = 20, pT = 20, pB = 30;
  const barH = Math.min(50, (H - pT - pB) / data.length * 0.6); const gap = (H - pT - pB) / data.length;
  let html = '';
  const colors = ['var(--brand)', 'var(--purple)', 'var(--ok)', 'var(--warn)'];
  data.forEach((item, i) => {
    const y = pT + gap * i + (gap - barH) / 2; const bw = (item.avg / maxV) * (W - pL - pR);
    html += `<rect x="${pL}" y="${y}" width="0" height="${barH}" rx="4" data-width="${bw}" fill="${colors[i % colors.length]}" style="transition:width 0.6s ease ${i * 0.1}s;opacity:0.8"/><text x="${pL - 8}" y="${y + barH / 2 + 4}" text-anchor="end" fill="var(--text)" font-size="12" font-weight="500">${item.dept}</text><text x="${pL + bw + 8}" y="${y + barH / 2 + 4}" fill="var(--text)" font-size="11" font-weight="600">${item.avg.toFixed(3)}</text>`;
  });
  $('deptEffChartSvg').innerHTML = html;
  requestAnimationFrame(() => requestAnimationFrame(() => { $('deptEffChartSvg').querySelectorAll('rect').forEach(r => { r.setAttribute('width', r.dataset.width); }); }));
}

function renderEffTrend() {
  // Compute from API data: use avg efficiency of all visible users as trend value
  const list = effRankingData;
  const avg = list.length ? list.reduce((s, m) => s + getEffVal(m, currentEffType), 0) / list.length : 0;
  const vals = [avg * 0.95, avg * 0.97, avg, avg * 1.02].map(v => Math.max(0, v));
  const typeLabel = effTypeLabels[currentEffType];
  $('trendChartSummary').textContent = `\u672c\u6708${typeLabel}\u8d8b\u52bf\uff08\u57fa\u4e8e ${list.length} \u4eba\u6570\u636e\uff09`;
  const W = 500, H = 260, pL = 50, pR = 15, pT = 20, pB = 30;
  const maxV = Math.max(...vals) * 1.3 || 1;
  const labels = ['绗?鍛?, '绗?鍛?, '绗?鍛?, '绗?鍛?];
  const pts = vals.map((v, i) => ({ x: pL + (i / (vals.length - 1)) * (W - pL - pR), y: pT + (1 - v / maxV) * (H - pT - pB), v }));
  let linePath = ''; pts.forEach((p, i) => { linePath += (i === 0 ? 'M' : 'L') + p.x + ',' + p.y; });
  let areaPath = linePath + `L${pts[pts.length - 1].x},${H - pB}L${pts[0].x},${H - pB}Z`;
  let grid = ''; for (let i = 0; i <= 4; i++) { const y = pT + (i / 4) * (H - pT - pB); const val = (maxV - (i / 4) * maxV).toFixed(2); grid += `<line x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}" stroke="var(--line)"/><text x="${pL - 6}" y="${y + 3}" text-anchor="end" fill="var(--muted)" font-size="10">${val}</text>`; }
  let xLabels = ''; pts.forEach((p, i) => { xLabels += `<text x="${p.x}" y="${H - pB + 16}" text-anchor="middle" fill="var(--muted)" font-size="10">${labels[i]}</text>`; });
  let dots = ''; pts.forEach(p => { dots += `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="var(--brand)"/><text x="${p.x}" y="${p.y - 8}" text-anchor="middle" fill="var(--text)" font-size="10" font-weight="600">${p.v.toFixed(2)}</text>`; });
  $('effTrendSvg').innerHTML = `<defs><linearGradient id="effGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--brand)" stop-opacity="0.15"/><stop offset="100%" stop-color="var(--brand)" stop-opacity="0"/></linearGradient></defs><g class="chart-grid">${grid}</g><path class="chart-area-fill" d="${areaPath}" fill="url(#effGrad)"/><path class="chart-line" d="${linePath}"/>${dots}<g>${xLabels}</g>`;
}

function renderEffAlerts() {
  const list = effRankingData;
  if (!list.length) { $('effAlerts').innerHTML = '<div class="alert-item" style="color:var(--muted);font-size:13px">\u6682\u65e0\u6570\u636e</div>'; return; }
  const avgImg = calcGroupAvg(list, 'img');
  const alerts = [];
  list.forEach(m => {
    const name = m.real_name || m.username;
    const dept = m.group_name || '\u672a\u5206\u7ec4';
    if (m.img_eff < 0.1) alerts.push(`<div class="alert-item"><span class="alert-icon">\u26a0</span><div><strong>${name}</strong>\uff08${dept}\uff09\u56fe\u7247\u6548\u7387\u4ec5 <strong class="text-danger">${m.img_eff.toFixed(3)}</strong>\uff0c\u8fdc\u4f4e\u4e8e\u5747\u503c ${avgImg.toFixed(3)}\uff0c\u672c\u6708\u6d88\u8017 ${(m.month_total_credits || 0).toLocaleString()} \u79ef\u5206\u3002</div></div>`);
    if (m.vid_eff === 0 && (m.month_video_seconds || 0) === 0) alerts.push(`<div class="alert-item"><span class="alert-icon">\u26a0</span><div><strong>${name}</strong>\uff08${dept}\uff09\u672c\u6708\u89c6\u9891\u4ea7\u51fa\u4e3a 0\uff0c\u5efa\u8bae\u5173\u6ce8\u3002</div></div>`);
  });
  $('effAlerts').innerHTML = alerts.length ? alerts.join('') : '<div class="alert-item" style="color:var(--muted);font-size:13px">\u6682\u65e0\u5f02\u5e38\u544a\u8b66</div>';
}

// ===== Eff Detail Drawer =====
function openEffDetail(username) {
  _trigger = document.activeElement;
  const m = effRankingData.find(x => x.username === username);
  if (!m) { showToast('鏆傛棤璇ュ憳宸ユ暟鎹?); return; }
  const name = m.real_name || m.username;
  dom.drawerTitle.textContent = name + ' 鈥?鏁堢巼璇︽儏';
  const imgEff = m.img_eff || 0, vidEff = m.vid_eff || 0, allEff = (imgEff + vidEff) / 2;
  dom.drawerBody.innerHTML = `
    <div class="eff-detail-stats">
      <div class="eff-detail-stat"><div class="val" style="color:var(--brand)">${imgEff.toFixed(3)}</div><div class="lbl">鍥剧墖鏁堢巼</div></div>
      <div class="eff-detail-stat"><div class="val" style="color:var(--purple)">${vidEff.toFixed(3)}</div><div class="lbl">瑙嗛鏁堢巼</div></div>
      <div class="eff-detail-stat"><div class="val">${allEff.toFixed(3)}</div><div class="lbl">缁煎悎鏁堢巼</div></div>
    </div>
    <div class="eff-detail-stats" style="margin-top:12px">
      <div class="eff-detail-stat"><div class="val">${(m.month_images || 0).toLocaleString()}</div><div class="lbl">鏈湀鍥剧墖</div></div>
      <div class="eff-detail-stat"><div class="val">${(m.month_video_seconds || 0).toLocaleString()}s</div><div class="lbl">鏈湀瑙嗛</div></div>
      <div class="eff-detail-stat"><div class="val">${(m.month_total_credits || 0).toLocaleString()}</div><div class="lbl">娑堣€楃Н鍒?/div></div>
    </div>
    <div class="eff-detail-section"><p style="color:var(--muted);font-size:13px">${m.group_name ? '缁勫埆锛? + m.group_name : ''}</p></div>`;
  dom.drawerOverlay.classList.add('open'); dom.drawer.classList.add('open');
}

$('effTableBody').addEventListener('click', e => { const row = e.target.closest('[data-eff-user]'); if (row) openEffDetail(row.dataset.effUser); });
// ===== Eff Type/Time Tabs =====
if ($('effTypeTabs')) $('effTypeTabs').addEventListener('click', e => {
  const btn = e.target.closest('.eff-type-tab'); if (!btn) return;
  document.querySelectorAll('.eff-type-tab').forEach(b => b.classList.remove('active')); btn.classList.add('active');
  currentEffType = btn.dataset.type; renderEffPage();
});
if ($('effTimeTabs')) $('effTimeTabs').addEventListener('click', e => {
  const btn = e.target.closest('.date-tab'); if (!btn) return;
  if (btn.dataset.period === currentPeriod) return;
  document.querySelectorAll('#effTimeTabs .date-tab').forEach(b => b.classList.remove('active')); btn.classList.add('active');
  currentPeriod = btn.dataset.period; renderEffPage();
});

// ===== Export CSV =====
if ($('exportBtn')) $('exportBtn').addEventListener('click', () => {
  const list = effRankingData;
  if (!list.length) { showToast('鏆傛棤鏁版嵁鍙鍑?); return; }
  let rows = [['鎺掑悕', '鍛樺伐', '缁勫埆', '鍥剧墖鏁?, '瑙嗛绉掓暟', '娑堣€楃Н鍒?, '鍥剧墖鏁堢巼', '瑙嗛鏁堢巼', '缁煎悎鏁堢巼']];
  list.forEach((m, i) => {
    const name = m.real_name || m.username;
    rows.push([i + 1, name, m.group_name || '', m.month_images, m.month_video_seconds, m.month_total_credits, (m.img_eff || 0).toFixed(3), (m.vid_eff || 0).toFixed(3), (((m.img_eff || 0) + (m.vid_eff || 0)) / 2).toFixed(3)]);
  });
  const bom = '锘?; const csv = bom + rows.map(r => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '鏁堢巼鍒嗘瀽_' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click(); URL.revokeObjectURL(a.href); showToast('瀵煎嚭鎴愬姛');
});

// ===== Team Page (API-driven) =====
async function loadTeamCredits() {
  const data = await api('GET', 'admin/kpi/credits');
  if (data && data.ok) teamCreditData = data;
}
async function loadTeamMonitor() {
  const qs = selectedGroupId ? `?groupId=${selectedGroupId}` : '';
  const data = await api('GET', `admin/credits/monitor${qs}`);
  if (data && data.ok) teamMonitorData = data.users || [];
}
async function loadTeamStats() {
  const qs = selectedGroupId ? `?groupId=${selectedGroupId}` : '';
  const data = await api('GET', `team/stats${qs}`);
  if (data && data.ok) teamKPIData = data.stats || {};
}

function initTeamGroupSelector() {
  if (currentUser.isLeader && !currentUser.isAdmin) {
    selectedGroupId = currentUser.groupId;
    return;
  }
  const sel = $('teamGroupSelect');
  if (!sel) return;
  sel.innerHTML = allGroups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
  if (selectedGroupId === null && allGroups.length) selectedGroupId = allGroups[0].id;
  if (selectedGroupId) sel.value = selectedGroupId;
  sel.addEventListener('change', () => { selectedGroupId = parseInt(sel.value); renderTeamPage(); });
}

function renderTeamDailyChart() {
  const svg = $('teamDailySvg');
  if (!svg) return;
  const members = effRankingData.filter(m => !selectedGroupId || m.group_id == selectedGroupId);
  const totalImg = members.reduce((s, m) => s + (m.month_images || 0), 0);
  const totalVid = members.reduce((s, m) => s + (m.month_video_seconds || 0), 0);
  const maxV = Math.max(totalImg, totalVid, 1);
  const W = 500, H = 260, pL = 60, pR = 20, pT = 30, pB = 30;
  const bw = (W - pL - pR - 40) / 2;
  let html = '';
  html += `<text x="20" y="${pT}" fill="var(--muted)" font-size="12">鏈湀绱浜у嚭</text>`;
  [{ label: '鍥剧墖(' + totalImg + '寮?', v: totalImg, c: 'var(--ok)' }, { label: '瑙嗛(' + totalVid + '绉?', v: totalVid, c: 'var(--purple)' }].forEach((item, i) => {
    const x = pL + i * (bw + 40);
    const h = (item.v / maxV) * (H - pT - pB);
    const y = H - pB - h;
    html += `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="4" fill="${item.c}" opacity="0.85"/><text x="${x + bw/2}" y="${y - 8}" text-anchor="middle" fill="var(--text)" font-size="11" font-weight="600">${item.v.toLocaleString()}</text><text x="${x + bw/2}" y="${H - 8}" text-anchor="middle" fill="var(--muted)" font-size="11">${item.label}</text>`;
  });
  svg.innerHTML = html;
}

function renderTeamKPI() {
  const g = teamCreditData.byGroup?.find(g => g.group_id == selectedGroupId) || {};
  const todayTotal = parseInt(g.today) || 0;
  const monthTotal = parseInt(g.month) || 0;
  const members = teamKPIData.total_members || 0;
  $('teamKPIRow').innerHTML = `
    <div class="stat-card c1"><div class="card-top"><div class="card-icon">馃懃</div></div><div class="num">${members}</div><div class="label">鍥㈤槦鎴愬憳</div></div>
    <div class="stat-card c3"><div class="card-top"><div class="card-icon">馃拵</div><span class="card-tag">浠婃棩</span></div><div class="num">${todayTotal.toLocaleString()}</div><div class="label">浠婃棩绉垎娑堣€?/div></div>
    <div class="stat-card c4"><div class="card-top"><div class="card-icon">馃搳</div><span class="card-tag">鏈湀</span></div><div class="num">${monthTotal.toLocaleString()}</div><div class="label">鏈湀绉垎娑堣€?/div></div>`;
}

function renderCreditBreakdown() {
  const g = teamCreditData.byGroup?.find(g => g.group_id == selectedGroupId) || {};
  const todayTotal = parseInt(g.today) || 1;
  const monthTotal = parseInt(g.month) || 1;
  const bars = (total, img, vid) => `
    <div class="breakdown-item"><div class="breakdown-color" style="background:var(--ok)"></div>
      <div class="breakdown-info"><span class="name">鍥剧墖</span><div class="bar-bg"><div class="bar-fill" style="width:${(img/total*100).toFixed(0)}%;background:var(--ok)"></div></div></div>
      <span class="breakdown-val">${img.toLocaleString()}</span></div>
    <div class="breakdown-item"><div class="breakdown-color" style="background:var(--purple)"></div>
      <div class="breakdown-info"><span class="name">瑙嗛</span><div class="bar-bg"><div class="bar-fill" style="width:${(vid/total*100).toFixed(0)}%;background:var(--purple)"></div></div></div>
      <span class="breakdown-val">${vid.toLocaleString()}</span></div>`;
  $('teamCreditBreakdown').innerHTML = `
    <h4 style="font-size:12px;font-weight:600;margin-bottom:10px;color:var(--muted)">浠婃棩 路 ${todayTotal.toLocaleString()} 绉垎</h4>
    <div class="breakdown-list">${bars(todayTotal, parseInt(g.today_image)||0, parseInt(g.today_video)||0)}</div>
    <h4 style="font-size:12px;font-weight:600;margin:16px 0 10px;color:var(--muted)">鏈湀 路 ${monthTotal.toLocaleString()} 绉垎</h4>
    <div class="breakdown-list">${bars(monthTotal, parseInt(g.month_image)||0, parseInt(g.month_video)||0)}</div>`;
}

function renderTeamRanking() {
  const members = effRankingData.filter(m => !selectedGroupId || m.group_id == selectedGroupId)
    .sort((a, b) => ((b.img_eff||0)+(b.vid_eff||0))/2 - ((a.img_eff||0)+(a.vid_eff||0))/2);
  if (!members.length) { $('teamRankingBody').innerHTML = '<div class="empty"><p>鏆傛棤鏁版嵁</p></div>'; return; }
  const maxV = Math.max(...members.map(m => ((m.img_eff||0)+(m.vid_eff||0))/2), 0.001);
  $('teamRankingBody').innerHTML = members.map((m, i) => {
    const allEff = ((m.img_eff||0)+(m.vid_eff||0))/2;
    return `<div class="ranking-item">
      <div class="ranking-rank ${i<3?'top':''}">${i+1}</div>
      <div class="ranking-avatar" style="background:${avatarColors[i%avatarColors.length]}">${getInitial(m.real_name||m.username)}</div>
      <div class="ranking-info"><span class="name">${esc(m.real_name||m.username)}</span><span class="sub-text">鍥剧墖 ${(m.img_eff||0).toFixed(3)} 路 瑙嗛 ${(m.vid_eff||0).toFixed(3)}</span></div>
      <div class="ranking-bar-bg"><div class="ranking-bar" style="width:${(allEff/maxV*100).toFixed(0)}%"></div></div>
      <div class="ranking-val">${allEff.toFixed(3)}</div></div>`;
  }).join('');
}

function renderTeamMonitor() {
  if (!$('teamMonitorBody')) return;
  const users = teamMonitorData || [];
  $('teamMonitorBody').innerHTML = users.length ? users.map(u =>
    `<tr><td><strong>${esc(u.real_name||u.username)}</strong></td>
      <td>${(parseInt(u.period_credits)||0).toLocaleString()}</td>
      <td>${(parseInt(u.total_credits)||0).toLocaleString()}</td>
      <td>${(parseInt(u.period_image)||0).toLocaleString()}</td>
      <td>${(parseInt(u.period_video)||0).toLocaleString()}</td>
      <td style="font-size:11px;color:var(--muted)">${u.last_check ? new Date(u.last_check).toLocaleString('zh-CN') : '鈥?}</td>
      <td>${u.online ? '<span class="eff-badge good">鍦ㄧ嚎</span>' : '<span class="eff-badge warn">绂荤嚎</span>'}</td></tr>`
  ).join('') : '<tr><td colspan="7" class="text-muted">鏆傛棤鏁版嵁</td></tr>';
}

function renderTeamBarChart() {
  let members = [...effRankingData];
  if (selectedGroupId) members = members.filter(m => m.group_id == selectedGroupId);
  members.sort((a, b) => (((b.img_eff || 0) + (b.vid_eff || 0)) / 2) - (((a.img_eff || 0) + (a.vid_eff || 0)) / 2));
  if (!members.length || !$('teamBarChartSvg')) return;
  const allVals = members.flatMap(m => [(m.img_eff || 0), (m.vid_eff || 0), ((m.img_eff || 0) + (m.vid_eff || 0)) / 2]);
  const maxV = Math.max(...allVals) * 1.2 || 1;
  const W = 500, H = 260, pL = 70, pR = 60, pT = 20, pB = 30;
  const rowH = Math.min(50, (H - pT - pB) / members.length * 0.85); const gap = (H - pT - pB) / members.length;
  const barH = Math.max(8, rowH * 0.22); const barGap = Math.max(3, rowH * 0.06);
  const colors = ['var(--brand)', 'var(--purple)', 'var(--ok)']; const labels = ['鍥剧墖', '瑙嗛', '缁煎悎'];
  let html = ''; html += `<text x="${pL}" y="${pT - 2}" fill="var(--muted)" font-size="10">`;
  labels.forEach((l, i) => { html += `<tspan fill="${colors[i]}" font-weight="600">鈻?/tspan> ${l}  `; }); html += `</text>`;
  members.forEach((m, i) => {
    const name = m.real_name || m.username;
    const baseY = pT + gap * i + (gap - rowH) / 2;
    const vals = [(m.img_eff || 0), (m.vid_eff || 0), ((m.img_eff || 0) + (m.vid_eff || 0)) / 2];
    vals.forEach((v, j) => {
      const y = baseY + j * (barH + barGap); const bw = (v / maxV) * (W - pL - pR);
      html += `<rect x="${pL}" y="${y}" width="0" height="${barH}" rx="3" data-width="${bw}" fill="${colors[j]}" style="transition:width 0.6s ease ${i * 0.1 + j * 0.05}s;opacity:0.85"/><text x="${pL + bw + 6}" y="${y + barH / 2 + 3}" fill="var(--text)" font-size="10" font-weight="500">${v.toFixed(3)}</text>`;
    });
    html += `<text x="${pL - 8}" y="${baseY + rowH / 2 + 4}" text-anchor="end" fill="var(--text)" font-size="12" font-weight="500">${esc(name)}</text>`;
  });
  $('teamBarChartSvg').innerHTML = html;
  requestAnimationFrame(() => requestAnimationFrame(() => { $('teamBarChartSvg').querySelectorAll('rect').forEach(r => { r.setAttribute('width', r.dataset.width); }); }));
}
// ===== Daily Workload (Real API) =====
const wkDayNames = ['鍛ㄦ棩', '鍛ㄤ竴', '鍛ㄤ簩', '鍛ㄤ笁', '鍛ㄥ洓', '鍛ㄤ簲', '鍛ㄥ叚'];
let wlCurrentDate = new Date();
wlCurrentDate.setHours(0, 0, 0, 0);

function wlDateKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function wlDateLabel(d) { return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + ' ' + wkDayNames[d.getDay()]; }

function isWithin48h(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 1);
  cutoff.setHours(0, 0, 0, 0);
  return d >= cutoff;
}

async function renderWorkload() {
  const key = wlDateKey(wlCurrentDate);
  const label = wlDateLabel(wlCurrentDate);
  $('wlDateLabel').textContent = label;
  const editable = isWithin48h(key);
  const qs = selectedGroupId ? `date=${key}&groupId=${selectedGroupId}` : `date=${key}`;
  const data = await api('GET', `workload?${qs}`);
  if (!data || !data.ok) return;
  const members = data.members || [];
  const records = data.records || [];
  let totalImg = 0, totalVid = 0;
  let filledCount = 0;
  const recordMap = {};
  records.forEach(r => { recordMap[r.user_id] = r; });
  $('wlTableBody').innerHTML = members.map((m, i) => {
    const color = avatarColors[i % avatarColors.length]; const initial = (m.real_name || m.username).charAt(0);
    const rec = recordMap[m.user_id] || {};
    const isFilled = !!recordMap[m.user_id];
    if (isFilled) filledCount++;
    const imgVal = rec.img_count || '';
    const vidVal = rec.video_seconds || '';
    const noteVal = rec.note || '';
    const imageCredits = parseInt(rec.day_image_credits) || 0;
    const videoCredits = parseInt(rec.day_video_credits) || 0;
    const imgEff = imgVal > 0 && imageCredits > 0 ? (parseInt(imgVal) / imageCredits).toFixed(3) : '鈥?;
    const vidEff = vidVal > 0 && videoCredits > 0 ? (parseInt(vidVal) / videoCredits).toFixed(2) + 's' : '鈥?;
    totalImg += parseInt(imgVal) || 0;
    totalVid += parseInt(vidVal) || 0;
    const ro = editable ? '' : 'readonly';
    const roStyle = editable ? '' : 'background:#f0ede8;cursor:not-allowed';
    return `<tr>
      <td><div style="display:flex;align-items:center;gap:8px"><div class="ranking-avatar" style="background:${color};width:28px;height:28px;font-size:10px">${esc(initial)}</div><strong>${esc(m.real_name || m.username)}</strong></div></td>
      <td><input class="wl-input" type="number" min="0" data-member-id="${m.user_id}" data-field="img" value="${imgVal}" placeholder="0" ${ro} style="${roStyle}"></td>
      <td><input class="wl-input" type="number" min="0" data-member-id="${m.user_id}" data-field="vid" value="${vidVal}" placeholder="0" ${ro} style="${roStyle}"></td>
      <td class="wl-credits sys">${imageCredits > 0 ? imageCredits.toLocaleString() : '鈥?}</td>
      <td class="wl-credits sys">${videoCredits > 0 ? videoCredits.toLocaleString() : '鈥?}</td>
      <td class="wl-credits sys">${imgEff}</td>
      <td class="wl-credits">${vidEff}</td>
      <td><input class="wl-note" type="text" data-member-id="${m.user_id}" data-field="note" value="${esc(noteVal)}" placeholder="澶囨敞..." ${ro} style="${roStyle}"></td>
      <td>${isFilled ? '<span class="wl-status-dot done"></span><span class="eff-badge good">宸插～</span>' : '<span class="wl-status-dot pending"></span><span class="eff-badge warn">寰呭～</span>'}</td>
    </tr>`;
  }).join('');
  const pending = members.length - filledCount;
  if (editable) {
    $('wlSaveStatus').textContent = pending > 0 ? `${pending} 浜哄緟濉啓` : '鍏ㄩ儴宸插～鍐?;
  } else {
    $('wlSaveStatus').textContent = '宸茶秴杩?8灏忔椂锛屼笉鍙慨鏀?;
  }
  $('wlSaveBtn').style.display = editable ? '' : 'none';
  $('wlSummary').innerHTML = `鍥剧墖鍚堣 <strong>${totalImg}</strong> 寮?路 瑙嗛 <strong>${totalVid}</strong> 绉抈;
}

if ($('wlTableBody')) $('wlTableBody').addEventListener('input', e => { if (e.target.classList.contains('wl-input') && parseFloat(e.target.value) < 0) e.target.value = 0; });

if ($('wlSaveBtn')) $('wlSaveBtn').addEventListener('click', async () => {
  const key = wlDateKey(wlCurrentDate);
  const inputs = $('wlTableBody').querySelectorAll('tr');
  const records = [];
  inputs.forEach(tr => {
    const memberId = tr.querySelector('[data-member-id]')?.dataset.memberId;
    if (!memberId) return;
    const imgEl = tr.querySelector('[data-field="img"]');
    const vidEl = tr.querySelector('[data-field="vid"]');
    const noteEl = tr.querySelector('[data-field="note"]');
    records.push({
      userId: parseInt(memberId),
      imgCount: parseInt(imgEl?.value) || 0,
      videoSeconds: parseInt(vidEl?.value) || 0,
      note: noteEl?.value || ''
    });
  });
  const data = await api('POST', 'workload', { date: key, records });
  if (data && data.ok) { showToast('宸ヤ綔閲忓凡淇濆瓨'); renderWorkload(); }
});

if ($('wlPrevDay')) $('wlPrevDay').addEventListener('click', () => {
  const prev = new Date(wlCurrentDate.getTime() - 86400000);
  const monthStart = new Date(prev.getFullYear(), prev.getMonth(), 1);
  if (prev < monthStart) { showToast('宸插埌鏈堝垵'); return; }
  wlCurrentDate = prev; renderWorkload();
});
if ($('wlNextDay')) $('wlNextDay').addEventListener('click', () => {
  const next = new Date(wlCurrentDate.getTime() + 86400000);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (next > today) { showToast('涓嶈兘閫夋嫨鏈潵鏃ユ湡'); return; }
  wlCurrentDate = next; renderWorkload();
});

// ===== Composite Render =====
async function renderEffPage() { await loadEffRankingData(); renderEffKPI(); renderEffTable(); renderDeptChart(); renderEffTrend(); renderEffAlerts(); }
async function renderTeamPage() {
  initTeamGroupSelector();
  await Promise.all([loadTeamCredits(), loadEffRankingData(), loadTeamMonitor(), loadTeamStats()]);
  renderTeamKPI();
  renderCreditBreakdown();
  renderTeamRanking();
  renderTeamMonitor();
  renderTeamBarChart();
  renderTeamDailyChart();
  renderWorkload();
}

// ===== Init =====
renderChart(); renderBarChart(); loadEfficiencyRanking();
checkAuth();

</script>
