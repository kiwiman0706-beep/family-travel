// メインアプリ: 一覧(カード/テーブル)・地図・追加/編集・詳細・入出力を制御。
import {
  CATEGORIES, STATUSES, statusLabel, statusColor,
  loadAll, saveAll, upsert, remove, normalize,
  exportJSON, importJSON, mergeByName, seedData, loadSettings, saveSettings,
} from './store.js';
import { ensureMap, renderMarkers, invalidate } from './map.js';

// ---------- 状態 ----------
let places = [];
const settings = loadSettings();
const state = {
  view: settings.view || 'cards',
  search: '',
  status: new Set(settings.status || Object.keys(STATUSES)), // 表示するステータス
  category: '',
  sort: settings.sort || 'updated',
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = (n) => n == null || Number.isNaN(n) ? '' : '¥' + Number(n).toLocaleString('ja-JP');

// ---------- 初期化 ----------
function init() {
  const loaded = loadAll();
  if (loaded === null) {
    places = seedData();
    saveAll(places);
  } else {
    places = loaded;
  }

  buildFormOptions();
  buildStatusFilters();
  buildCategoryFilter();
  bindEvents();
  $('#sortSelect').value = state.sort;
  setView(state.view, { skipSave: true });
  render();
  registerSW();
}

// ---------- フィルタ・並び替え ----------
function visiblePlaces() {
  const q = state.search.trim().toLowerCase();
  let list = places.filter(p => state.status.has(p.status));
  if (state.category) list = list.filter(p => p.category === state.category);
  if (q) {
    list = list.filter(p =>
      [p.name, p.area, p.notes, p.category, p.season, p.access].join(' ').toLowerCase().includes(q));
  }
  const byStatusOrder = (a, b) => (STATUSES[a.status]?.order ?? 9) - (STATUSES[b.status]?.order ?? 9);
  const sorters = {
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, 'ja'),
    status: (a, b) => byStatusOrder(a, b) || a.name.localeCompare(b.name, 'ja'),
    budget: (a, b) => (b.budget ?? -1) - (a.budget ?? -1),
  };
  return list.sort(sorters[state.sort] || sorters.updated);
}

// ---------- 描画 ----------
function render() {
  renderSummary();
  const list = visiblePlaces();
  if (state.view === 'cards') renderCards(list);
  else if (state.view === 'table') renderTable(list);
  else if (state.view === 'map') renderMap(list);
}

function renderSummary() {
  const counts = { wish: 0, planning: 0, booked: 0, done: 0 };
  for (const p of places) counts[p.status] = (counts[p.status] || 0) + 1;
  const el = $('#summary');
  el.innerHTML = `
    <div class="stat"><span class="stat-num">${places.length}</span><span class="stat-label">登録</span></div>
    ${Object.entries(STATUSES).map(([k, v]) => `
      <button class="stat stat-btn ${state.status.has(k) ? '' : 'is-off'}" data-status="${k}" type="button">
        <span class="dot" style="background:${v.color}"></span>
        <span class="stat-num">${counts[k] || 0}</span>
        <span class="stat-label">${v.label}</span>
      </button>`).join('')}
  `;
  el.querySelectorAll('[data-status]').forEach(btn => {
    btn.onclick = () => toggleStatus(btn.dataset.status);
  });
}

function statusBadge(s) {
  return `<span class="badge" style="--c:${statusColor(s)}">${esc(statusLabel(s))}</span>`;
}

function metaLine(p) {
  const bits = [];
  if (p.area) bits.push(esc(p.area));
  if (p.nights != null) bits.push(`${p.nights}泊`);
  if (p.budget != null) bits.push(yen(p.budget));
  return bits.join(' ・ ');
}

function renderCards(list) {
  const el = $('#view-cards');
  if (!list.length) { el.innerHTML = emptyState(); wireEmpty(el); return; }
  el.innerHTML = list.map(p => `
    <article class="card" data-id="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)} の詳細">
      <div class="card-top">
        <h3 class="card-title">${esc(p.name)}</h3>
        ${statusBadge(p.status)}
      </div>
      <div class="card-tags">
        <span class="tag">${esc(p.category)}</span>
        ${p.withKids ? '<span class="tag tag-kids">子連れ◎</span>' : ''}
        ${p.season ? `<span class="tag tag-soft">${esc(p.season)}</span>` : ''}
      </div>
      ${metaLine(p) ? `<p class="card-meta">${metaLine(p)}</p>` : ''}
      ${p.notes ? `<p class="card-notes">${esc(p.notes)}</p>` : ''}
      ${todoSummary(p)}
    </article>`).join('');
  el.querySelectorAll('.card').forEach(c => {
    const open = () => openDetail(c.dataset.id);
    c.addEventListener('click', open);
    c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
}

function todoSummary(p) {
  if (!p.todos.length) return '';
  const done = p.todos.filter(t => t.done).length;
  return `<p class="card-todos">✓ やること ${done}/${p.todos.length}</p>`;
}

function renderTable(list) {
  const el = $('#view-table');
  if (!list.length) { el.innerHTML = emptyState(); wireEmpty(el); return; }
  el.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead><tr>
          <th>名前</th><th>状態</th><th>分類</th><th>エリア</th>
          <th class="num">泊</th><th class="num">予算</th><th>時期</th><th>子連れ</th>
        </tr></thead>
        <tbody>
          ${list.map(p => `
            <tr data-id="${p.id}">
              <td class="td-name">${esc(p.name)}</td>
              <td>${statusBadge(p.status)}</td>
              <td>${esc(p.category)}</td>
              <td>${esc(p.area)}</td>
              <td class="num">${p.nights ?? ''}</td>
              <td class="num">${yen(p.budget)}</td>
              <td>${esc(p.season)}</td>
              <td class="center">${p.withKids ? '◎' : ''}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  el.querySelectorAll('tr[data-id]').forEach(tr => {
    tr.addEventListener('click', () => openDetail(tr.dataset.id));
  });
}

function renderMap(list) {
  const mapEl = $('#map');
  ensureMap(mapEl);
  invalidate();
  const shown = renderMarkers(list, (p) => openDetail(p.id));
  const missing = list.length - shown;
  $('#mapNote').textContent = missing > 0
    ? `${shown}件を表示中 ・ 座標未設定の${missing}件は地図に出ません(編集で緯度・経度を入力)`
    : (shown ? `${shown}件を表示中` : '表示できる地点がありません。編集で緯度・経度を入力してください。');
}

function emptyState() {
  return `
    <div class="empty">
      <div class="empty-icon">🗺️</div>
      <p class="empty-title">まだ行き先がありません</p>
      <p class="empty-sub">「＋ 追加」で行きたい場所を登録しましょう。</p>
      <button class="btn btn-primary" data-empty-add type="button">＋ 最初の行き先を追加</button>
    </div>`;
}
function wireEmpty(el) {
  const b = el.querySelector('[data-empty-add]');
  if (b) b.onclick = () => openForm();
}

// ---------- ビュー切り替え ----------
function setView(view, { skipSave } = {}) {
  state.view = view;
  $$('.view-tab').forEach(t => t.classList.toggle('is-active', t.dataset.view === view));
  $('#view-cards').classList.toggle('hidden', view !== 'cards');
  $('#view-table').classList.toggle('hidden', view !== 'table');
  $('#view-map').classList.toggle('hidden', view !== 'map');
  if (!skipSave) persistSettings();
}

// ---------- フォーム(追加・編集) ----------
function buildFormOptions() {
  $('#formCategory').innerHTML = CATEGORIES.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  $('#formStatus').innerHTML = Object.entries(STATUSES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
}

function openForm(place = null) {
  const form = $('#placeForm');
  form.reset();
  const isEdit = !!place;
  $('#formTitle').textContent = isEdit ? '行き先を編集' : '行き先を追加';
  $('#deleteBtn').classList.toggle('hidden', !isEdit);
  const p = place || normalize({});
  form.id.value = p.id && isEdit ? p.id : '';
  form.name.value = p.name || '';
  form.category.value = p.category || CATEGORIES[CATEGORIES.length - 1];
  form.status.value = p.status || 'wish';
  form.area.value = p.area || '';
  form.lat.value = p.lat ?? '';
  form.lng.value = p.lng ?? '';
  form.nights.value = p.nights ?? '';
  form.budget.value = p.budget ?? '';
  form.season.value = p.season || '';
  form.withKids.checked = !!p.withKids;
  form.access.value = p.access || '';
  form.url.value = p.url || '';
  form.notes.value = p.notes || '';
  form.todos.value = (p.todos || []).map(t => (t.done ? '[x] ' : '') + t.text).join('\n');
  $('#formDialog').showModal();
  setTimeout(() => form.name.focus(), 30);
}

function readForm() {
  const form = $('#placeForm');
  const parseTodos = (text) => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const done = /^\[x\]\s*/i.test(l);
    return { text: l.replace(/^\[[ x]\]\s*/i, ''), done };
  });
  const existing = form.id.value ? places.find(p => p.id === form.id.value) : null;
  return normalize({
    ...(existing || {}),
    id: form.id.value || undefined,
    name: form.name.value.trim(),
    category: form.category.value,
    status: form.status.value,
    area: form.area.value.trim(),
    lat: form.lat.value.trim() === '' ? null : Number(form.lat.value),
    lng: form.lng.value.trim() === '' ? null : Number(form.lng.value),
    nights: form.nights.value,
    budget: form.budget.value,
    season: form.season.value.trim(),
    withKids: form.withKids.checked,
    access: form.access.value.trim(),
    url: form.url.value.trim(),
    notes: form.notes.value.trim(),
    todos: parseTodos(form.todos.value),
  });
}

function submitForm(e) {
  e.preventDefault();
  const p = readForm();
  if (!p.name) { toast('名前を入力してください'); return; }
  places = places.slice();
  upsert(places, p);
  $('#formDialog').close();
  buildCategoryFilter();
  render();
  toast('保存しました');
}

// ---------- 詳細 ----------
function openDetail(id) {
  const p = places.find(x => x.id === id);
  if (!p) return;
  const rows = [];
  const row = (label, val) => val ? rows.push(`<div class="d-row"><dt>${esc(label)}</dt><dd>${val}</dd></div>`) : null;
  row('ステータス', statusBadge(p.status));
  row('分類', esc(p.category));
  row('エリア', esc(p.area));
  row('泊数', p.nights != null ? `${p.nights}泊` : '');
  row('概算予算', yen(p.budget));
  row('おすすめ時期', esc(p.season));
  row('子連れ', p.withKids ? 'おすすめ ◎' : '');
  row('アクセス', esc(p.access));
  if (p.lat != null && p.lng != null) {
    row('座標', `${p.lat}, ${p.lng} ・ <a href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">地図で開く</a>`);
  }
  if (p.url) row('リンク', `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a>`);

  const todos = p.todos.length ? `
    <div class="d-todos">
      <h4>やることリスト</h4>
      <ul>${p.todos.map((t, i) => `
        <li>
          <label><input type="checkbox" data-todo="${i}" ${t.done ? 'checked' : ''}/> <span class="${t.done ? 'is-done' : ''}">${esc(t.text)}</span></label>
        </li>`).join('')}</ul>
    </div>` : '';

  $('#detailBody').innerHTML = `
    <div class="dialog-head">
      <h2>${esc(p.name)}</h2>
      <button type="button" class="icon-btn" data-close aria-label="閉じる">✕</button>
    </div>
    <dl class="d-list">${rows.join('')}</dl>
    ${p.notes ? `<div class="d-notes"><h4>メモ</h4><p>${esc(p.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
    ${todos}
    <div class="dialog-actions">
      <button type="button" class="btn btn-danger" data-detail-delete>削除</button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-primary" data-detail-edit>編集</button>
    </div>`;

  const dlg = $('#detailDialog');
  dlg.showModal();
  dlg.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dlg.close());
  dlg.querySelector('[data-detail-edit]').onclick = () => { dlg.close(); openForm(p); };
  dlg.querySelector('[data-detail-delete]').onclick = () => { if (confirm(`「${p.name}」を削除しますか?`)) { doDelete(p.id); dlg.close(); } };
  dlg.querySelectorAll('[data-todo]').forEach(cb => {
    cb.onchange = () => {
      const idx = Number(cb.dataset.todo);
      p.todos[idx].done = cb.checked;
      places = places.slice();
      upsert(places, p);
      cb.parentElement.querySelector('span').classList.toggle('is-done', cb.checked);
      render();
    };
  });
}

function doDelete(id) {
  places = remove(places, id);
  buildCategoryFilter();
  render();
  toast('削除しました');
}

// ---------- フィルタUI ----------
function buildStatusFilters() {
  $('#statusFilters').innerHTML = Object.entries(STATUSES).map(([k, v]) => `
    <button class="chip ${state.status.has(k) ? 'is-on' : ''}" data-status="${k}" type="button" style="--c:${v.color}">
      ${esc(v.label)}
    </button>`).join('');
  $('#statusFilters').querySelectorAll('[data-status]').forEach(b => b.onclick = () => toggleStatus(b.dataset.status));
}

function toggleStatus(k) {
  if (state.status.has(k)) state.status.delete(k); else state.status.add(k);
  if (state.status.size === 0) state.status = new Set(Object.keys(STATUSES)); // 全部OFFは避ける
  buildStatusFilters();
  persistSettings();
  render();
}

function buildCategoryFilter() {
  const used = Array.from(new Set(places.map(p => p.category))).filter(Boolean);
  const opts = ['<option value="">すべての分類</option>']
    .concat(used.map(c => `<option value="${esc(c)}">${esc(c)}</option>`));
  const sel = $('#categoryFilter');
  const cur = sel.value;
  sel.innerHTML = opts.join('');
  sel.value = used.includes(cur) ? cur : '';
  state.category = sel.value;
}

// ---------- ジオコーディング(住所→座標) ----------
async function geocode() {
  const q = $('#formArea').value.trim() || $('#placeForm').name.value.trim();
  if (!q) { toast('エリア名か名前を入力してください'); return; }
  const btn = $('#geocodeBtn');
  btn.disabled = true; btn.textContent = '取得中…';
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=ja&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    const data = await res.json();
    if (data && data[0]) {
      $('#formLat').value = Number(data[0].lat).toFixed(5);
      $('#formLng').value = Number(data[0].lon).toFixed(5);
      toast('座標を取得しました');
    } else {
      toast('座標が見つかりませんでした。手入力してください。');
    }
  } catch (e) {
    toast('取得に失敗しました(通信環境をご確認ください)');
  } finally {
    btn.disabled = false; btn.textContent = '座標取得';
  }
}

// ---------- 入出力 ----------
function doExport() {
  const blob = new Blob([exportJSON(places)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `tabinoshiori-${date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('エクスポートしました');
}

function doImport() {
  const text = $('#importText').value.trim();
  if (!text) { toast('JSONを貼り付けてください'); return; }
  try {
    places = importJSON(places.slice(), text, { replace: $('#importReplace').checked });
    $('#importDialog').close();
    $('#importText').value = '';
    buildCategoryFilter();
    render();
    toast('取り込みました');
  } catch (e) {
    toast('取り込み失敗: ' + e.message);
  }
}

// プリセット(バンドルJSON)を名前重複を避けて取り込む
async function loadPreset(path, btn) {
  const prev = btn.textContent;
  btn.disabled = true; btn.textContent = '読み込み中…';
  try {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const arr = await res.json();
    places = places.slice();
    const { added, skipped } = mergeByName(places, arr);
    $('#importDialog').close();
    buildCategoryFilter();
    render();
    toast(added > 0 ? `${added}件を追加しました${skipped ? `(${skipped}件は既存)` : ''}` : 'すべて登録済みでした');
  } catch (e) {
    toast('プリセットの読み込みに失敗: ' + e.message);
  } finally {
    btn.disabled = false; btn.textContent = prev;
  }
}

// ---------- 設定保存 ----------
function persistSettings() {
  saveSettings({ view: state.view, status: Array.from(state.status), sort: state.sort });
}

// ---------- トースト ----------
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2400);
}

// ---------- PWA インストール ----------
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $('#installBtn').classList.remove('hidden');
});
window.addEventListener('appinstalled', () => {
  $('#installBtn').classList.add('hidden');
  deferredPrompt = null;
});

function registerSW() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW登録失敗', err));
    });
  }
}

// ---------- イベント束ね ----------
function bindEvents() {
  $('#addBtn').onclick = () => openForm();
  $('#placeForm').addEventListener('submit', submitForm);
  $('#deleteBtn').onclick = () => {
    const id = $('#placeForm').id.value;
    if (id && confirm('この行き先を削除しますか?')) { doDelete(id); $('#formDialog').close(); }
  };
  $('#geocodeBtn').onclick = geocode;

  $$('[data-close]').forEach(b => {
    b.onclick = () => b.closest('dialog')?.close();
  });
  // ダイアログ背景クリックで閉じる
  $$('dialog').forEach(d => {
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });

  $('#search').addEventListener('input', (e) => { state.search = e.target.value; render(); });
  $('#categoryFilter').addEventListener('change', (e) => { state.category = e.target.value; render(); });
  $('#sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; persistSettings(); render(); });

  $$('.view-tab').forEach(t => t.onclick = () => { setView(t.dataset.view); render(); });

  $('#exportBtn').onclick = doExport;
  $('#importBtn').onclick = () => $('#importDialog').showModal();
  $('#importConfirm').onclick = doImport;
  $('#presetSentoBtn').onclick = (e) => loadPreset('./presets/tokyo-sento.json', e.currentTarget);
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) $('#importText').value = await file.text();
  });

  $('#installBtn').onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('#installBtn').classList.add('hidden');
  };
}

init();
