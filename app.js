// ==========================================
// ⚠️ 1. 填入你的 Supabase 配置
// ==========================================
const SUPABASE_URL = ' https://ojtqllajdwjfmmaadcob.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Sn7m7RHLFkbM5U0nu2CqjQ_g6HegrZk';

// ==========================================
// ⚠️ 白名单设置
// ==========================================
const EDITOR_EMAILS = [
  '3383781611@qq.com',
  '2193535221@qq.com'
];

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ========== 全局状态 ==========
let currentUser = null;
let monthSchedules = []; 
let currentYear = new Date().getFullYear();
let currentMonth = new Date().getMonth();
let selectedDate = todayStr(); 
let editingColor = null;
let archivePage = 0;


// ========== 工具函数 ==========
function formatDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function todayStr() { return formatDate(new Date()); }

// ========== Auth 权限控制 ==========
async function initAuth() {
  try {
    const { data: { session } } = await db.auth.getSession();
    currentUser = session?.user || null;
    updateAuthUI();

    db.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;
      updateAuthUI();
      renderCalendar();
    });
  } catch (err) {
    console.error('登录模块初始化失败:', err);
  }
}

function canEdit() {
  if (!currentUser) return false;
  if (EDITOR_EMAILS.length === 0) return true; 
  return EDITOR_EMAILS.includes(currentUser.email);
}

function updateAuthUI() {
  const authBtn = document.getElementById('authBtn');
  const addBtn = document.getElementById('addScheduleBtn');
  
if (currentUser) {
  authBtn.textContent = '管理员：退出';
  authBtn.style.color = '#e05a5a';
} else {
  authBtn.textContent = '管理员登录';
  authBtn.style.color = '#445';
}


  if (canEdit()) {
    addBtn.style.display = 'block';
  } else {
    addBtn.style.display = 'none';
  }
}

// ========== 日历渲染 ==========
async function renderCalendar() {
  try {
    const grid = document.getElementById('calendarGrid');
    const label = document.getElementById('monthLabel');
    if (!grid || !label) return; 

    label.textContent = `${currentYear}年${currentMonth + 1}月`;

    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);
    const startWeekday = firstDay.getDay(); 
    const daysInMonth = lastDay.getDate();
    const prevLast = new Date(currentYear, currentMonth, 0).getDate();
    const cells = [];

    for (let i = startWeekday - 1; i >= 0; i--) {
      cells.push({ date: new Date(currentYear, currentMonth - 1, prevLast - i), otherMonth: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: new Date(currentYear, currentMonth, d), otherMonth: false });
    }
    let nextDay = 1;
    while (cells.length < 42) {
      cells.push({ date: new Date(currentYear, currentMonth + 1, nextDay++), otherMonth: true });
    }

    await fetchMonthData();

    const today = todayStr();
    grid.innerHTML = '';
    
    cells.forEach(({ date, otherMonth }) => {
      const ds = formatDate(date);
      const cell = document.createElement('div');
      cell.className = 'day-cell';
      if (otherMonth) cell.classList.add('other-month');
      if (ds === today) cell.classList.add('today');
      if (selectedDate && ds === selectedDate) cell.classList.add('selected');

      const num = document.createElement('div');
      num.className = 'day-num';
      num.textContent = date.getDate();
      cell.appendChild(num);

      const dayItems = monthSchedules.filter(s => s.date === ds).slice(0, 2);
      dayItems.forEach(s => {
        const ev = document.createElement('div');
        ev.className = 'day-event';
        ev.textContent = s.title;
        if (s.color) ev.dataset.color = s.color;
        cell.appendChild(ev);
      });

      cell.addEventListener('click', () => selectDate(ds, otherMonth ? date : null));
      grid.appendChild(cell);
    });

    renderDayPanel();
  } catch (err) {
    console.error("渲染日历出错:", err);
  }
}

async function fetchMonthData() {
  const start = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(currentYear, currentMonth + 1, 0).getDate();
  const end = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  try {
    const { data, error } = await db
      .from('schedules')
      .select('*')
      .gte('date', start)
      .lte('date', end)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('从数据库拉取数据失败:', error);
      monthSchedules = [];
    } else {
      monthSchedules = data || [];
    }
  } catch (err) {
    console.error('网络请求出错:', err);
    monthSchedules = [];
  }
}

// ========== 选择日期 ==========
function selectDate(ds, dateObj) {
  if (dateObj && (dateObj.getMonth() !== currentMonth || dateObj.getFullYear() !== currentYear)) {
    currentYear = dateObj.getFullYear();
    currentMonth = dateObj.getMonth();
  }
  selectedDate = ds;
  renderCalendar(); 
}

// ========== 某天行程列表 ==========
function renderDayPanel() {
  const label = document.getElementById('selectedDateLabel');
  const list = document.getElementById('dayScheduleList');

  if (!selectedDate) {
    label.textContent = '请选择日期';
    list.innerHTML = '<div class="empty-tip">点击上方日历查看行程</div>';
    return;
  }

  const items = monthSchedules.filter(s => s.date === selectedDate);
  label.textContent = selectedDate === todayStr() ? `今天 · ${selectedDate}` : selectedDate;

  if (items.length === 0) {
    list.innerHTML = '<div class="empty-tip">这天还没有行程</div>';
    return;
  }

  list.innerHTML = '';
  items.forEach(s => {
    const el = document.createElement('div');
    el.className = 'schedule-item';
    el.innerHTML = `
      <div class="dot" ${s.color ? `data-color="${s.color}"` : ''}></div>
      <div class="info">
        <div class="title">${escapeHtml(s.title)}</div>
        ${s.remark ? `<div class="remark">${escapeHtml(s.remark)}</div>` : ''}
      </div>
    `;
el.addEventListener('click', () => {
  if (!canEdit()) {
    alert('您当前是访客模式，没有编辑权限。');
    return;
  }
  if (s.created_by !== currentUser.id) {
    alert('这条行程是其他管理员添加的，您只能查看。');
    return;
  }
  openEditModal(s);
});
    list.appendChild(el);
  });
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

// ========== 行程弹窗 ==========
const overlay = document.getElementById('modalOverlay');
const inputTitle = document.getElementById('inputTitle');
const inputRemark = document.getElementById('inputRemark');
const editIdField = document.getElementById('editId');
const modalTitle = document.getElementById('modalTitle');
const deleteBtn = document.getElementById('deleteBtn');
const colorDots = document.querySelectorAll('.color-dot');

function openAddModal() {
  if (!canEdit()) { alert('请先登录，且确保您的邮箱在允许编辑的名单中。'); return; }
  if (!selectedDate) { alert('请先在日历上点击选择一个日期'); return; }
  editingColor = null;
  editIdField.value = '';
  inputTitle.value = '';
  inputRemark.value = '';
  modalTitle.textContent = '新增行程';
  deleteBtn.style.display = 'none';
  updateColorDots();
  overlay.classList.add('open');
  inputTitle.focus();
}

function openEditModal(item) {
  editingColor = item.color || null;
  editIdField.value = item.id;
  inputTitle.value = item.title;
  inputRemark.value = item.remark || '';
  modalTitle.textContent = '编辑行程';
  deleteBtn.style.display = 'inline-block';
  updateColorDots();
  overlay.classList.add('open');
}

function closeModal() {
  overlay.classList.remove('open');
  editingColor = null;
}

colorDots.forEach(dot => {
  dot.addEventListener('click', () => {
    const c = dot.dataset.color;
    editingColor = (editingColor === c) ? null : c;
    updateColorDots();
  });
});

function updateColorDots() {
  colorDots.forEach(dot => {
    dot.classList.toggle('selected', dot.dataset.color === editingColor);
  });
}

// ========== 保存与删除 ==========
document.getElementById('saveBtn').addEventListener('click', async () => {
  const title = inputTitle.value.trim();
  if (!title) { alert('标题不能为空'); return; }
  
  const id = editIdField.value;
  const payload = {
    title,
    remark: inputRemark.value.trim() || null,
    color: editingColor || null
  };

  const btn = document.getElementById('saveBtn');
  btn.textContent = '保存中...';
  btn.disabled = true;

  if (id) {
    const { error } = await db.from('schedules').update(payload).eq('id', id);
    btn.textContent = '保存';
    btn.disabled = false;
    if (error) { alert('更新失败: ' + error.message); return; }
  } else {
    payload.date = selectedDate;
    payload.created_by = currentUser.id;
    const { error } = await db.from('schedules').insert(payload);
    btn.textContent = '保存';
    btn.disabled = false;
    if (error) { alert('添加失败: ' + error.message); return; }
  }

  closeModal();
  renderCalendar();
});

deleteBtn.addEventListener('click', async () => {
  const id = editIdField.value;
  if (!id) return;
  if (!confirm('确定删除这条行程吗？')) return;

  deleteBtn.textContent = '删除中...';
  deleteBtn.disabled = true;

  const { error } = await db.from('schedules').delete().eq('id', id);
  
  deleteBtn.textContent = '删除';
  deleteBtn.disabled = false;

  if (error) { alert('删除失败: ' + error.message); return; }

  closeModal();
  renderCalendar();
});

document.getElementById('cancelBtn').addEventListener('click', closeModal);
document.getElementById('addScheduleBtn').addEventListener('click', openAddModal);
overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });

// ========== 自定义年月选择器逻辑 ==========
const pickerOverlay = document.getElementById('pickerOverlay');
const yearListEl = document.getElementById('yearList');
const monthListEl = document.getElementById('monthList');
let tempYear = currentYear;
let tempMonth = currentMonth;

function renderPickerOptions() {
  // 生成年份（当前年份前5年，后5年）
  const thisYear = new Date().getFullYear();
  let yearsHtml = '';
  for (let y = thisYear - 5; y <= thisYear + 5; y++) {
    yearsHtml += `<div class="year-item ${y === tempYear ? 'active' : ''}" data-year="${y}">${y}年</div>`;
  }
  yearListEl.innerHTML = yearsHtml;

  // 生成月份
  let monthsHtml = '';
  for (let m = 0; m < 12; m++) {
    monthsHtml += `<div class="month-item ${m === tempMonth ? 'active' : ''}" data-month="${m}">${m + 1}月</div>`;
  }
  monthListEl.innerHTML = monthsHtml;

  // 让选中的年份滚动到视口中间
  setTimeout(() => {
    const activeYear = yearListEl.querySelector('.active');
    if (activeYear) {
      activeYear.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }, 50);

  // 绑定年份点击事件
  yearListEl.querySelectorAll('.year-item').forEach(el => {
    el.addEventListener('click', (e) => {
      tempYear = parseInt(e.target.dataset.year);
      renderPickerOptions(); // 重新渲染高亮
    });
  });

  // 绑定月份点击事件
  monthListEl.querySelectorAll('.month-item').forEach(el => {
    el.addEventListener('click', (e) => {
      tempMonth = parseInt(e.target.dataset.month);
      // 选完月份直接确认
      currentYear = tempYear;
      currentMonth = tempMonth;
      selectedDate = null; // 切换月份时不选中具体日期
      pickerOverlay.classList.remove('open');
      renderCalendar();
    });
  });
}

document.getElementById('monthLabel').addEventListener('click', () => {
  tempYear = currentYear;
  tempMonth = currentMonth;
  renderPickerOptions();
  pickerOverlay.classList.add('open');
});

document.getElementById('pickerCancelBtn').addEventListener('click', () => {
  pickerOverlay.classList.remove('open');
});

// ========== 登录/注册逻辑 ==========
const authOverlay = document.getElementById('authOverlay');
const authEmail = document.getElementById('authEmail');
const authPassword = document.getElementById('authPassword');

document.getElementById('authBtn').addEventListener('click', () => {
  if (currentUser) {
    db.auth.signOut();
  } else {
    authOverlay.classList.add('open');
  }
});

document.getElementById('authCancelBtn').addEventListener('click', () => authOverlay.classList.remove('open'));

document.getElementById('authSignInBtn').addEventListener('click', async () => {
  const email = authEmail.value.trim();
  const password = authPassword.value;
  if (!email || !password) { alert('请填写邮箱和密码'); return; }

  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) alert('登录失败: ' + error.message);
  else {
    authOverlay.classList.remove('open');
    authEmail.value = ''; authPassword.value = '';
  }
});

document.getElementById('authSignUpBtn').addEventListener('click', async () => {
  const email = authEmail.value.trim();
  const password = authPassword.value;
  if (!email || !password) { alert('请填写邮箱和密码'); return; }
  if (password.length < 6) { alert('密码至少 6 位'); return; }

  const { error } = await db.auth.signUp({ email, password });
  if (error) alert('注册失败: ' + error.message);
  else alert('注册成功，请尝试登录（或已自动登录）');
});

// ========== 月份切换 / 回到今天 ==========
document.getElementById('prevMonth').addEventListener('click', () => {
  currentMonth--;
  if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  renderCalendar();
});
document.getElementById('nextMonth').addEventListener('click', () => {
  currentMonth++;
  if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  renderCalendar();
});
document.getElementById('todayBtn').addEventListener('click', () => {
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  selectedDate = todayStr(); 
  renderCalendar();
});

// ========== 启动 ==========
(async function init() {
  await initAuth();
  await renderCalendar();
})();
/* ==================== 全量数据获取 ==================== */
// 搜索和档案馆需要所有数据，monthSchedules 只有当月的，单独拉全量
async function fetchAllSchedules() {
  try {
    const { data, error } = await db.from('schedules')
      .select('*')
      .order('date', { ascending: true });
    if (error) { console.error('拉取全量数据失败:', error); return []; }
    return data || [];
  } catch (err) {
    console.error('网络请求出错:', err);
    return [];
  }
}

/* ==================== 搜索功能 ==================== */
const searchModalEl = document.getElementById('searchModal');
const searchInputEl = document.getElementById('searchInput');

searchInputEl.addEventListener('keydown', e => {
  if (e.key === 'Enter') doSearch();
});

async function doSearch() {
  const terms = searchInputEl.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) { alert('请输入至少一个关键词'); return; }

  const all = await fetchAllSchedules();
  // AND 逻辑：每个关键词都要在 标题或备注(remark) 中出现，不区分大小写
  const hits = all.filter(s => {
    const text = `${s.title || ''} ${s.remark || ''}`.toLowerCase();
    return terms.every(t => text.includes(t));
  });

  document.getElementById('searchCount').textContent = `（${hits.length} 条）`;
  const box = document.getElementById('searchResults');
  box.innerHTML = '';
  if (hits.length === 0) {
    box.innerHTML = '<div class="search-empty">没有找到匹配的行程 🥲</div>';
  } else {
    hits.forEach(s => {
      const div = document.createElement('div');
      div.className = 'search-item';
      div.innerHTML = `
        <span class="s-date">${s.date}</span>
        <span>${escapeHtml(s.title || '')}</span>
        ${s.remark ? `<span class="s-note">${escapeHtml(s.remark)}</span>` : ''}
      `;
      div.onclick = () => { closeSearch(); jumpToDate(s.date); };
      box.appendChild(div);
    });
  }
  searchModalEl.style.display = 'flex';
}

function closeSearch() { searchModalEl.style.display = 'none'; }
searchModalEl.addEventListener('click', e => {
  if (e.target === searchModalEl) closeSearch();
});

// 跳转到某日期并高亮（适配你的 currentYear/currentMonth/selectedDate）
function jumpToDate(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  currentYear = y;
  currentMonth = m - 1;
  selectedDate = dateStr;
  renderCalendar();

  setTimeout(() => {
    const cell = document.querySelector(`.day-cell[data-date="${dateStr}"]`);
    if (cell) {
      cell.classList.add('search-hit');
      cell.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      setTimeout(() => cell.classList.remove('search-hit'), 2500);
    }
  }, 300);
}

/* ==================== 行程档案馆 ==================== */
const archiveViewEl = document.getElementById('archiveView');
let archiveYear = null;
let archiveTab = 'all';
let archiveRenderToken = 0;

const TAG_COLORS = {
  blue:   '#4a7fd6',
  pink:   '#e06a9a',
  green:  '#4aa86a',
  yellow: '#d6a53c',
  purple: '#9a6ad6',
  none:   '#888888'
};
const TAB_LIST = [
  { key: 'all', label: '全部' }, { key: 'blue', label: '品牌活动' },
  { key: 'pink', label: '舞台' }, { key: 'green', label: '直播' },
  { key: 'yellow', label: '签售' }, { key: 'purple', label: '其他' },
  { key: 'none', label: '无标签' }
];
// ★ 新增：统一的视图切换。显式控制每个元素，不依赖 HTML 嵌套关系
function setArchiveView(view) {
  const title = document.getElementById('archiveTitle');
  const grid  = document.getElementById('archiveYearGrid');
  const wrap  = document.getElementById('archiveListWrap');
  const tabs  = document.getElementById('archiveTabs');
  const list  = document.getElementById('archiveList');
  const pager = document.getElementById('archivePager');

  if (view === 'years') {
    if (title) title.textContent = '📚 行程档案馆';
    if (grid)  grid.style.display = 'grid';
    if (tabs)  tabs.style.display = 'none';
    if (wrap)  wrap.style.display = 'none';
    if (pager) pager.remove();        // 直接移除翻页条 DOM
    if (list)  list.innerHTML = '';   // ★ 清空列表内容，残留彻底消失
  } else {
    if (grid) grid.style.display = 'none';
    if (tabs) tabs.style.display = '';   // 恢复 CSS 默认值
    if (wrap) wrap.style.display = 'block';
  }
}

document.getElementById('archiveBtn').onclick = openArchive;

function openArchive() {
  archiveRenderToken++;          // ★ 取消一切进行中的渲染
  archiveYear = null;
  archiveTab = 'all';
  archivePage = 0;
  setArchiveView('years');
  renderArchiveYears();
  archiveViewEl.style.display = 'flex';
}

function closeArchive() {
  archiveViewEl.style.display = 'none';
  archiveRenderToken++;          // ★ 关闭也取消进行中的渲染
  archiveYear = null;
  archiveTab = 'all';
  archivePage = 0;
  setArchiveView('years');       // 弹窗藏起来的同时清干净内部
}

function backToArchiveYears() {
  archiveRenderToken++;
  archiveYear = null;
  archiveTab = 'all';
  archivePage = 0;
  setArchiveView('years');
  renderArchiveYears();
}

async function renderArchiveYears() {
  const token = ++archiveRenderToken;        // ★ 领取令牌
  setArchiveView('years');                   // ★ 替换原来那三行 title/display 设置
  const all = await fetchAllSchedules();
  if (token !== archiveRenderToken) return;  // ★ 等待期间用户已切走，丢弃本次结果
  // ↓↓↓ 下面从 "const years = {};" 开始保持原样不动 ↓↓↓

  const years = {};
  all.forEach(s => {
    const y = (s.date || '').slice(0, 4);
    if (y) years[y] = (years[y] || 0) + 1;
  });

  const grid = document.getElementById('archiveYearGrid');
  grid.innerHTML = '';
  Object.keys(years).sort().reverse().forEach(y => {
    const card = document.createElement('div');
    card.className = 'year-card';
    card.innerHTML = `${y}年<div class="year-count">${years[y]} 条行程</div>`;
    card.onclick = () => { archiveYear = y; archiveTab = 'all';archivePage = 0; renderArchiveList(); };
    grid.appendChild(card);
  });
}
async function renderArchiveList() {
  document.getElementById('archiveTitle').textContent = `📚 ${archiveYear}年全部行程`;
  document.getElementById('archiveYearGrid').style.display = 'none';
  document.getElementById('archiveListWrap').style.display = 'block';
  // ★ 新增：防护——没有选中年份时（比如残留列表上误点了标签），强制回到年份选择页
  if (!archiveYear) { renderArchiveYears(); return; }

  // ★ 修改：标题旁加"← 返回"按钮（用 innerHTML 注入按钮并绑定事件）
  document.getElementById('archiveTitle').innerHTML =
    `📚 ${archiveYear}年全部行程 <button id="archiveBackBtn" class="archive-back-btn">← 返回</button>`;
  document.getElementById('archiveBackBtn').onclick = backToArchiveYears;

  document.getElementById('archiveYearGrid').style.display = 'none';
  document.getElementById('archiveListWrap').style.display = 'block';

  // 分类 Tab（带颜色）
  const tabsEl = document.getElementById('archiveTabs');
  tabsEl.innerHTML = '';
  TAB_LIST.forEach(t => {
    const btn = document.createElement('button');
    btn.textContent = t.label;
    const c = TAG_COLORS[t.key] || '#6a7fd6';
    if (archiveTab === t.key) {
      btn.classList.add('active');
      btn.style.background = c;
      btn.style.borderColor = c;
    } else {
      btn.style.color = c;
    }
    btn.onclick = () => { archiveTab = t.key; archivePage = 0; renderArchiveList(); };
    tabsEl.appendChild(btn);
  });

  // 拉数据并筛选排序
  const all = await fetchAllSchedules();
  const items = all
    .filter(s => (s.date || '').startsWith(archiveYear))
    .filter(s => archiveTab === 'all' || (s.color || 'none') === archiveTab)
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const listEl = document.getElementById('archiveList');
  listEl.innerHTML = '';
  const oldPager = document.getElementById('archivePager');
  if (oldPager) oldPager.remove();

  if (items.length === 0) {
    listEl.innerHTML = '<div class="search-empty">这个分类下暂时没有行程</div>';
    return;
  }

  // 备注清理：去掉空字段（"舞台："后面没内容）
  const cleanRemark = raw => (raw || '')
    .split(/[\n；;]/)
    .map(x => x.trim())
    .filter(x => x && !/^[^：:]+[：:]\s*$/.test(x))
    .join('；');

  // 构建"格子流"：月份变更处插一个标题格
  const cells = [];
  let curMonth = '';
  items.forEach(s => {
    const mk = (s.date || '').slice(5, 7);
    if (mk !== curMonth) { curMonth = mk; cells.push({ type: 'header', mk: mk }); }
    cells.push({ type: 'item', s: s });
  });

  // 先生成全部格子 DOM（暂不挂载）
  const els = cells.map(cell => {
    if (cell.type === 'header') {
      const h = document.createElement('div');
      h.className = 'month-header';
      h.textContent = `${parseInt(cell.mk)}月`;
      return h;
    }
    const s = cell.s;
    const color = TAG_COLORS[s.color || 'none'] || '#888';
    const remark = cleanRemark(s.remark);
    const div = document.createElement('div');
    div.className = 'archive-item';
    div.style.color = color;
    div.innerHTML = `
      <div class="a-main">
        <span class="a-date">${escapeHtml((s.date || '').slice(5))}</span>
        <span class="a-sep">|</span>
        <span class="a-title">${escapeHtml(s.title || '')}</span>
      </div>
      ${remark ? `<div class="a-note" title="${escapeHtml(s.remark || '')}">${escapeHtml(remark)}</div>` : ''}
    `;
    return div;
  });

  const GAP_X = 28;
  let availH = listEl.clientHeight;
  // 保险：容器高度异常时按弹窗实际尺寸兜底
  if (!availH || availH < 200) {
    const box = document.querySelector('#archiveView .fx-box');
    availH = box ? box.clientHeight - 230 : window.innerHeight * 0.68;
  }
    // 给底部翻页条预留空间，避免最后一行被裁切
  availH -= 56;

  const availW = listEl.clientWidth || (document.querySelector('#archiveView .fx-box')?.clientWidth ?? window.innerWidth * 0.9) - 60;
  const colW = (availW - 3 * GAP_X) / 4;


  const probe = document.createElement('div');
  probe.className = 'archive-col';
  probe.style.cssText = `position:absolute;top:-9999px;left:0;width:${colW}px;visibility:hidden;`;
  els.forEach(el => probe.appendChild(el));
  listEl.appendChild(probe);
  const heights = els.map(el => el.offsetHeight);
  probe.remove();

  // ===== 像素预算 第 2 步：模拟填栏，算出每页的起始下标 =====
  const MAX_COLS = 4;
  const fits = (idx, h) => h + heights[idx] <= availH;

  const pageStarts = [];
  let i = 0;
  while (i < cells.length) {
    pageStarts.push(i);
    let col = 0, h = 0;
    while (i < cells.length && col < MAX_COLS) {
      if (cells[i].type === 'header' && i + 1 < cells.length) {
        // 标题必须和它后面的第一条行程同栏，放不下就换栏
        if (h + heights[i] + heights[i + 1] > availH && h > 0) { col++; h = 0; continue; }
      } else if (!fits(i, h) && h > 0) {
        col++; h = 0; continue;
      }
      h += heights[i];
      i++;
    }
  }
  const totalPages = pageStarts.length;
  if (archivePage >= totalPages) archivePage = totalPages - 1;
  if (archivePage < 0) archivePage = 0;

  // ===== 像素预算 第 3 步：渲染当前页 =====
  const start = pageStarts[archivePage];
  const end = archivePage + 1 < totalPages ? pageStarts[archivePage + 1] : cells.length;

  let colEl = document.createElement('div');
  colEl.className = 'archive-col';
  listEl.appendChild(colEl);
  let h = 0;
  for (let k = start; k < end; k++) {
    const needHeaderWithItem = cells[k].type === 'header' && k + 1 < end
      && h + heights[k] + heights[k + 1] > availH && h > 0;
    if ((needHeaderWithItem || (!fits(k, h) && h > 0)) && listEl.children.length < MAX_COLS) {
      colEl = document.createElement('div');
      colEl.className = 'archive-col';
      listEl.appendChild(colEl);
      h = 0;
    }
    colEl.appendChild(els[k]);
    h += heights[k];
  }

  // ===== 底部翻页条 =====
  const pager = document.createElement('div');
  pager.id = 'archivePager';
  pager.className = 'archive-pager';
  pager.innerHTML = `
    <button id="pgPrev" ${archivePage === 0 ? 'disabled' : ''}>← 上一页</button>
    <span class="page-info">第 ${archivePage + 1} / ${totalPages} 页 · 共 ${items.length} 条</span>
    <button id="pgNext" ${archivePage >= totalPages - 1 ? 'disabled' : ''}>下一页 →</button>
  `;
  document.getElementById('archiveListWrap').appendChild(pager);
  document.getElementById('pgPrev').onclick = () => { archivePage--; renderArchiveList(); };
  document.getElementById('pgNext').onclick = () => { archivePage++; renderArchiveList(); };
}
function backToArchiveYears() {
  archiveYear = null;
  archiveTab = 'all';
  archivePage = 0;
  renderArchiveYears();
}

let archiveResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(archiveResizeTimer);
  archiveResizeTimer = setTimeout(() => {
    const wrap = document.getElementById('archiveListWrap');
    if (wrap && wrap.style.display === 'block') renderArchiveList();
  }, 200);
});
