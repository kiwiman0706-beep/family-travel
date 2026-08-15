// 地図ビュー: Leaflet + OpenStreetMap。ステータス別に色分けしたマーカーを表示。
import { statusColor, statusLabel } from './store.js';

let map = null;
let layerGroup = null;

function pinIcon(color) {
  // 色付きのSVGピンをdivIconで生成
  const html = `
    <svg width="26" height="36" viewBox="0 0 26 36" xmlns="http://www.w3.org/2000/svg">
      <path d="M13 0C5.82 0 0 5.82 0 13c0 9.2 11.2 21.6 12 22.5.4.45 1 .45 1.4 0C14.8 34.6 26 22.2 26 13 26 5.82 20.18 0 13 0z" fill="${color}"/>
      <circle cx="13" cy="13" r="5" fill="#fff"/>
    </svg>`;
  return L.divIcon({
    html,
    className: 'pin-marker',
    iconSize: [26, 36],
    iconAnchor: [13, 36],
    popupAnchor: [0, -34],
  });
}

export function ensureMap(el) {
  if (map) return map;
  map = L.map(el, { zoomControl: true, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);
  layerGroup = L.layerGroup().addTo(map);
  map.setView([36.2, 138.2], 5); // 日本全体
  return map;
}

// マーカー描画。onSelect(place) はポップアップ内「詳細」で呼ばれる。
export function renderMarkers(places, onSelect) {
  if (!map) return;
  layerGroup.clearLayers();
  const withCoords = places.filter(p => p.lat != null && p.lng != null && !Number.isNaN(p.lat) && !Number.isNaN(p.lng));
  const bounds = [];
  for (const p of withCoords) {
    const marker = L.marker([p.lat, p.lng], { icon: pinIcon(statusColor(p.status)) });
    const safe = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const btnId = 'sel_' + p.id;
    marker.bindPopup(`
      <div class="popup">
        <strong>${safe(p.name)}</strong>
        <div class="popup-meta">${safe(statusLabel(p.status))} ・ ${safe(p.category)}</div>
        ${p.area ? `<div class="popup-meta">${safe(p.area)}</div>` : ''}
        <button type="button" id="${btnId}" class="popup-btn">詳細を見る</button>
      </div>
    `);
    marker.on('popupopen', () => {
      const b = document.getElementById(btnId);
      if (b) b.onclick = () => onSelect && onSelect(p);
    });
    marker.addTo(layerGroup);
    bounds.push([p.lat, p.lng]);
  }
  if (bounds.length === 1) {
    map.setView(bounds[0], 11);
  } else if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
  }
  return withCoords.length;
}

export function invalidate() {
  if (map) setTimeout(() => map.invalidateSize(), 50);
}
