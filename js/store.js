// データ層: localStorage への保存・読み込み、モデル定義、シードデータ。
// アプリのデータは端末内(localStorage)に保存されます。サーバー送信はありません。

const STORAGE_KEY = 'tabinoshiori.places.v1';
const SETTINGS_KEY = 'tabinoshiori.settings.v1';

// 分類の選択肢
export const CATEGORIES = [
  'テーマパーク',
  '動物園・水族館',
  '温泉',
  '銭湯',
  '自然・景勝',
  'グルメ',
  '宿・ホテル',
  '体験・アクティビティ',
  '歴史・文化',
  'その他',
];

// ステータス定義(表示名・色・並び順)
export const STATUSES = {
  wish:     { label: '行きたい', color: '#d97706', order: 0 },
  planning: { label: '計画中',   color: '#2563eb', order: 1 },
  booked:   { label: '予約済',   color: '#16a34a', order: 2 },
  done:     { label: '訪問済',   color: '#7c3aed', order: 3 },
};

export function statusLabel(s) { return STATUSES[s]?.label ?? s; }
export function statusColor(s) { return STATUSES[s]?.color ?? '#64748b'; }

function uid() {
  return 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// 1件を正規化(欠けたフィールドを補う)
export function normalize(p = {}) {
  const now = new Date().toISOString();
  return {
    id: p.id || uid(),
    name: p.name || '',
    category: p.category || 'その他',
    area: p.area || '',
    lat: typeof p.lat === 'number' ? p.lat : (p.lat ? Number(p.lat) : null),
    lng: typeof p.lng === 'number' ? p.lng : (p.lng ? Number(p.lng) : null),
    status: p.status && STATUSES[p.status] ? p.status : 'wish',
    nights: p.nights === '' || p.nights == null ? null : Number(p.nights),
    budget: p.budget === '' || p.budget == null ? null : Number(p.budget),
    withKids: !!p.withKids,
    season: p.season || '',
    access: p.access || '',
    url: p.url || '',
    notes: p.notes || '',
    todos: Array.isArray(p.todos) ? p.todos.map(t => ({ text: t.text || '', done: !!t.done })) : [],
    rating: p.rating ? Number(p.rating) : null,
    visitedDate: p.visitedDate || '',
    createdAt: p.createdAt || now,
    updatedAt: p.updatedAt || now,
  };
}

export function loadAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null; // null = 未初期化(シード判定に使う)
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(normalize) : [];
  } catch (e) {
    console.error('loadAll failed', e);
    return [];
  }
}

export function saveAll(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function upsert(list, place) {
  const p = normalize(place);
  p.updatedAt = new Date().toISOString();
  const idx = list.findIndex(x => x.id === p.id);
  if (idx >= 0) {
    p.createdAt = list[idx].createdAt;
    list[idx] = p;
  } else {
    list.push(p);
  }
  saveAll(list);
  return p;
}

export function remove(list, id) {
  const next = list.filter(x => x.id !== id);
  saveAll(next);
  return next;
}

export function exportJSON(list) {
  return JSON.stringify(list, null, 2);
}

// インポート: 既存とマージ(id重複は取り込み側で新規idを振る)
export function importJSON(list, text, { replace = false } = {}) {
  const incoming = JSON.parse(text);
  if (!Array.isArray(incoming)) throw new Error('配列のJSONを指定してください');
  const cleaned = incoming.map(normalize);
  if (replace) {
    saveAll(cleaned);
    return cleaned;
  }
  const existingIds = new Set(list.map(x => x.id));
  for (const item of cleaned) {
    if (existingIds.has(item.id)) item.id = uid();
    list.push(item);
    existingIds.add(item.id);
  }
  saveAll(list);
  return list;
}

// プリセット等を「名前で重複を避けて」取り込む。既存にない名前だけ追加する。
// 戻り値: { list, added, skipped }
export function mergeByName(list, incomingArr) {
  if (!Array.isArray(incomingArr)) throw new Error('配列を指定してください');
  const existingNames = new Set(list.map(x => (x.name || '').trim()));
  let added = 0, skipped = 0;
  for (const item of incomingArr) {
    const p = normalize(item);
    if (existingNames.has(p.name.trim())) { skipped++; continue; }
    list.push(p);
    existingNames.add(p.name.trim());
    added++;
  }
  saveAll(list);
  return { list, added, skipped };
}

// 設定(表示中のビューなど)
export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; }
  catch { return {}; }
}
export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

// ------- 初期シードデータ(例) -------
// このスレでリサーチして追加したイメージのサンプル。数値は目安なので公式サイトで最新をご確認ください。
export function seedData() {
  return [
    normalize({
      name: '白浜アドベンチャーワールド',
      category: '動物園・水族館',
      area: '和歌山県 白浜町',
      lat: 33.6733,
      lng: 135.3486,
      status: 'wish',
      nights: 1,
      budget: 40000,
      withKids: true,
      season: '春・秋(夏はプール併設で暑さ対策を)',
      access: '大阪から車で約2〜2.5時間 / 特急くろしお 新大阪から約2.5時間、白浜駅からバス約10分',
      url: 'https://www.aws-s.com/',
      notes: '動物園＋水族館＋遊園地が一体のテーマパーク。1泊なら白浜温泉泊がおすすめ。周辺に白良浜・円月島・とれとれ市場。※パンダの展示状況は変動があるため公式サイトで要確認。',
      todos: [
        { text: '宿(白浜温泉)を予約', done: false },
        { text: '入園チケットを事前購入', done: false },
        { text: 'とれとれ市場・白良浜の立ち寄りを検討', done: false },
      ],
    }),
  ];
}
