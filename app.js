/* ============================================================
 * 情侣日记 Love Diary · 前端逻辑
 * 使用前:把下方 CONFIG 里的两个值替换为你的 Supabase 项目信息
 * (Supabase 控制台 → Project Settings → API)
 * ============================================================ */

const CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT-REF.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-KEY'
};

/* ---------- 初始化 ---------- */
const supabase = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

let currentUser = null;   // 登录用户
let currentProfile = null; // 我的 profile(含昵称)
let currentTab = 'mine';  // mine | shared
let editingId = null;     // 正在编辑的日记 id,null 表示新建
let pendingImages = [];   // 弹窗中已上传完成的图片 URL
let currentVisibility = 'private'; // 当前可见性
let authMode = 'login';   // login | signup

/* ---------- DOM 工具 ---------- */
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

/* ---------- 视图切换 ---------- */
function showAuth() {
  $('app-view').classList.add('hidden');
  $('auth-view').classList.remove('hidden');
}
function showApp() {
  $('auth-view').classList.add('hidden');
  $('app-view').classList.remove('hidden');
}

/* ---------- 认证 ---------- */
async function loadProfile() {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', currentUser.id)
    .maybeSingle();
  if (error) {
    console.error('加载资料失败', error);
    currentProfile = { nickname: currentUser.email.split('@')[0] };
  } else {
    currentProfile = data;
  }
  $('user-nickname').textContent = currentProfile.nickname || '我';
}

async function handleAuth() {
  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;
  const isSignup = authMode === 'signup';
  $('auth-error').classList.add('hidden');
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showAuthError('请输入正确的邮箱地址');
  if (password.length < 6) return showAuthError('密码至少需要 6 位');

  $('auth-submit').disabled = true;
  try {
    if (isSignup) {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) {
        // 未开启邮箱确认,已自动登录
        return; // onAuthStateChange 会自动进入主页
      }
      $('auth-submit').disabled = false;
      showAuthError('注册成功!请前往邮箱点击确认链接后登录。');
      setAuthMode('login');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      // 成功后 onAuthStateChange 会自动进入主页
    }
  } catch (e) {
    $('auth-submit').disabled = false;
    showAuthError(e.message || '操作失败,请重试');
  }
}

function setAuthMode(mode) {
  authMode = mode;
  $('auth-submit').textContent = mode === 'signup' ? '注 册' : '登 录';
  $('auth-toggle').textContent = mode === 'signup' ? '已有账号?去登录' : '还没有账号?注册一个';
}
function showAuthError(msg) {
  const box = $('auth-error');
  box.textContent = msg;
  box.classList.remove('hidden');
}

async function handleLogout() {
  await supabase.auth.signOut();
}

/* ---------- 日记数据 ---------- */
async function loadEntries() {
  const { data, error } = await supabase
    .from('entries')
    .select('*')
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) {
    console.error('加载日记失败', error);
    return;
  }
  const mine = [];
  const shared = [];
  for (const entry of data) {
    if (entry.user_id === currentUser.id) mine.push(entry);
    else shared.push(entry);
  }
  renderTimeline(currentTab === 'mine' ? mine : shared);
  $('shared-count').textContent = shared.length ? `(${shared.length})` : '';
}

function renderTimeline(entries) {
  const wrap = $('timeline');
  wrap.innerHTML = '';
  const empty = $('timeline-empty');
  if (!entries.length) {
    empty.classList.remove('hidden');
    empty.innerHTML = currentTab === 'mine'
      ? '<i class="fa fa-heart-o text-2xl block mb-2 text-rose-200"></i>这里还没有日记,写下今天的第一笔吧'
      : '<i class="fa fa-heart text-2xl block mb-2 text-rose-200"></i>TA 还没有分享日记给你,静静期待吧 ♥';
    return;
  }
  empty.classList.add('hidden');
  for (const entry of entries) wrap.appendChild(renderCard(entry));
}

/* ---------- 日记卡片 ---------- */
function renderCard(entry) {
  const isMine = entry.user_id === currentUser.id;
  const card = el('div',
    'rise-in bg-white rounded-2xl border p-5 shadow-sm ' +
    (isMine ? 'border-rose-100' : 'border-rose-300 bg-gradient-to-br from-white to-rose-50'));

  // 头部:日期 + 可见性
  const head = el('div', 'flex items-center justify-between');
  head.appendChild(el('p', 'text-xs text-rose-400 font-medium', formatDate(entry.entry_date)));

  const badge = el('span',
    'text-xs px-2 py-1 rounded-full ' +
    (isMine
      ? (entry.visibility === 'shared' ? 'bg-rose-400 text-white' : 'bg-rose-50 text-rose-400')
      : 'bg-rose-400 text-white'));
  badge.innerHTML = isMine
    ? (entry.visibility === 'shared'
        ? '<i class="fa fa-heart mr-1"></i>已分享给 TA'
        : '<i class="fa fa-lock mr-1"></i>仅自己')
    : '<i class="fa fa-heart mr-1"></i>来自 TA 的分享';
  head.appendChild(badge);
  card.appendChild(head);

  // 标题
  if (entry.title) {
    card.appendChild(el('h3', 'mt-3 text-base font-semibold text-gray-800', entry.title));
  }

  // 正文(保留换行)
  const content = el('p', 'mt-2 text-sm leading-relaxed text-gray-600 whitespace-pre-wrap', entry.content);
  card.appendChild(content);

  // 图片
  if (entry.images && entry.images.length) {
    const grid = el('div', 'mt-3 grid gap-2 ' + (entry.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'));
    for (const url of entry.images) {
      const a = el('a', 'block', null);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noreferrer';
      const img = el('img', 'w-full h-36 object-cover rounded-xl border border-rose-100', null);
      img.loading = 'lazy';
      img.src = url;
      a.appendChild(img);
      grid.appendChild(a);
    }
    card.appendChild(grid);
  }

  // 我的日记:编辑 / 删除
  if (isMine) {
    const foot = el('div', 'mt-4 flex items-center justify-end gap-2 border-t border-rose-50 pt-3');
    const editBtn = el('button', 'text-xs text-rose-400 hover:text-rose-500 flex items-center gap-1 px-3 py-1.5 rounded-lg hover:bg-rose-50 transition', '');
    editBtn.innerHTML = '<i class="fa fa-edit"></i> 编辑';
    editBtn.addEventListener('click', () => openEntryModal(entry));

    const delBtn = el('button', 'text-xs text-gray-400 hover:text-rose-500 flex items-center gap-1 px-3 py-1.5 rounded-lg hover:bg-rose-50 transition', '');
    delBtn.innerHTML = '<i class="fa fa-trash-o"></i> 删除';
    delBtn.addEventListener('click', () => deleteEntry(entry));

    foot.appendChild(editBtn);
    foot.appendChild(delBtn);
    card.appendChild(foot);
  } else {
    const foot = el('p', 'mt-4 text-xs text-rose-300 border-t border-rose-100 pt-3', '这是 TA 分享给你的日记,悄悄收藏在心里吧 ♥');
    card.appendChild(foot);
  }

  return card;
}

function formatDate(d) {
  const dt = new Date(d + 'T00:00:00');
  const week = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
  return `${dt.getFullYear()}年${dt.getMonth() + 1}月${dt.getDate()}日 · 星期${week}`;
}

/* ---------- 写日记弹窗 ---------- */
function openEntryModal(entry) {
  editingId = entry ? entry.id : null;
  pendingImages = entry ? (entry.images || []).slice() : [];
  currentVisibility = entry ? entry.visibility : 'private';

  $('modal-title').textContent = entry ? '编辑日记' : '写日记';
  $('entry-date').value = entry ? entry.entry_date : new Date().toISOString().slice(0, 10);
  $('entry-title').value = entry && entry.title ? entry.title : '';
  $('entry-content').value = entry ? entry.content : '';
  $('entry-error').classList.add('hidden');
  $('entry-images-input').value = '';
  renderImagesPreview();
  updateVisButtons();

  $('entry-modal').classList.remove('hidden');
}

function closeEntryModal() {
  $('entry-modal').classList.add('hidden');
}

function updateVisButtons() {
  const on = 'bg-rose-400 text-white';
  const off = 'text-rose-400';
  $('vis-private').className = 'px-3 py-1.5 text-xs rounded-full transition ' + (currentVisibility === 'private' ? on : off);
  $('vis-shared').className = 'px-3 py-1.5 text-xs rounded-full transition ' + (currentVisibility === 'shared' ? on : off);
}

function renderImagesPreview() {
  const wrap = $('entry-images-preview');
  wrap.innerHTML = '';
  for (const url of pendingImages) {
    const box = el('div', 'relative group');
    const img = el('img', 'w-full h-24 object-cover rounded-lg border border-rose-100', null);
    img.src = url;
    box.appendChild(img);
    const del = el('button', 'absolute top-1 right-1 w-6 h-6 bg-black/50 text-white text-xs rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition', '×');
    del.addEventListener('click', () => {
      pendingImages = pendingImages.filter((u) => u !== url);
      renderImagesPreview();
    });
    box.appendChild(del);
    wrap.appendChild(box);
  }
}

async function onImagesSelected(files) {
  if (!files || !files.length) return;
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${currentUser.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from('diary-images').upload(path, file);
    if (error) {
      $('entry-error').textContent = '图片上传失败:' + error.message;
      $('entry-error').classList.remove('hidden');
      continue;
    }
    const { data } = supabase.storage.from('diary-images').getPublicUrl(path);
    pendingImages.push(data.publicUrl);
    renderImagesPreview();
  }
}

async function saveEntry() {
  const content = $('entry-content').value.trim();
  if (!content) {
    $('entry-error').textContent = '写点什么再保存吧 ♥';
    $('entry-error').classList.remove('hidden');
    return;
  }
  const payload = {
    entry_date: $('entry-date').value || new Date().toISOString().slice(0, 10),
    title: $('entry-title').value.trim() || null,
    content,
    images: pendingImages,
    visibility: currentVisibility
  };

  $('entry-save').disabled = true;
  try {
    if (editingId) {
      payload.updated_at = new Date().toISOString();
      const { error } = await supabase.from('entries').update(payload).eq('id', editingId);
      if (error) throw error;
    } else {
      payload.user_id = currentUser.id;
      const { error } = await supabase.from('entries').insert(payload);
      if (error) throw error;
    }
    closeEntryModal();
    await loadEntries();
  } catch (e) {
    $('entry-error').textContent = '保存失败:' + (e.message || '请重试');
    $('entry-error').classList.remove('hidden');
  } finally {
    $('entry-save').disabled = false;
  }
}

async function deleteEntry(entry) {
  if (!confirm('确定删除这篇日记吗?删除后无法恢复。')) return;
  const { error } = await supabase.from('entries').delete().eq('id', entry.id);
  if (error) {
    alert('删除失败:' + error.message);
    return;
  }
  await loadEntries();
}

/* ---------- 昵称 ---------- */
async function editNickname() {
  const name = prompt('给自己起个昵称吧 ♥', currentProfile.nickname || '');
  if (!name || name.trim() === '') return;
  const { error } = await supabase
    .from('profiles')
    .update({ nickname: name.trim() })
    .eq('id', currentUser.id);
  if (error) {
    alert('修改失败:' + error.message);
    return;
  }
  await loadProfile();
}

/* ---------- 事件绑定 ---------- */
$('auth-submit').addEventListener('click', handleAuth);
$('auth-password').addEventListener('keydown', (e) => { if (e.key === 'Enter') handleAuth(); });
$('auth-toggle').addEventListener('click', () => setAuthMode(authMode === 'signup' ? 'login' : 'signup'));
$('logout-btn').addEventListener('click', handleLogout);
$('new-entry-btn').addEventListener('click', () => openEntryModal(null));
$('modal-close').addEventListener('click', closeEntryModal);
$('entry-modal').addEventListener('click', (e) => { if (e.target === $('entry-modal')) closeEntryModal(); });
$('vis-private').addEventListener('click', () => { currentVisibility = 'private'; updateVisButtons(); });
$('vis-shared').addEventListener('click', () => { currentVisibility = 'shared'; updateVisButtons(); });
$('entry-images-input').addEventListener('change', (e) => onImagesSelected(e.target.files));
$('entry-save').addEventListener('click', saveEntry);
$('nickname-btn').addEventListener('click', editNickname);
$('tab-mine').addEventListener('click', () => setActiveTab('mine'));
$('tab-shared').addEventListener('click', () => setActiveTab('shared'));

function setActiveTab(tab) {
  currentTab = tab;
  const set = (btn, on) => {
    btn.classList.toggle('bg-rose-400', on);
    btn.classList.toggle('text-white', on);
    btn.classList.toggle('text-rose-400', !on);
  };
  set($('tab-mine'), tab === 'mine');
  set($('tab-shared'), tab === 'shared');
  loadEntries();
}

/* ---------- 启动 ---------- */
async function boot() {
  if (CONFIG.SUPABASE_URL.includes('YOUR-')) {
    $('auth-submit').classList.add('hidden');
    showAuthError('请先编辑 app.js,把 SUPABASE_URL 和 SUPABASE_ANON_KEY 填成你项目的真实值');
    return;
  }
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    currentUser = session.user;
    await loadProfile();
    showApp();
    await loadEntries();
  } else {
    showAuth();
  }
  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
      currentUser = session.user;
      await loadProfile();
      showApp();
      await loadEntries();
    } else if (event === 'SIGNED_OUT') {
      currentUser = null;
      currentProfile = null;
      showAuth();
    }
  });
}

boot();
