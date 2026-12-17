"use strict";

const API = "https://dvcxbzsxvboeapioilsg.supabase.co/functions/v1/sauna-visits-personal-api";
const HOME = "徳島県";
const REGIONS = [
  { name: "北海道・東北", prefs: ["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県"] },
  { name: "関東", prefs: ["茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県"] },
  { name: "中部", prefs: ["新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県"] },
  { name: "近畿", prefs: ["三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県"] },
  { name: "中国", prefs: ["鳥取県", "島根県", "岡山県", "広島県", "山口県"] },
  { name: "四国", prefs: ["徳島県", "香川県", "愛媛県", "高知県"] },
  { name: "九州・沖縄", prefs: ["福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県"] },
];
const CATEGORIES = ["すべて", "サウナ", "スポーツ", "グルメ"];
const CATEGORY_COLOR = { サウナ: "#E85D4C", スポーツ: "#3B82F6", グルメ: "#F59E0B" };
const JP = { west: 128, east: 146.2, south: 30.5, north: 45.6 };
const MAP_W = 740;
const MAP_H = 700;
const PAD = 12;
const INSET = { x: 590, y: 545, w: 140, h: 130 };
const OKI = { west: 122.9, east: 131.3, south: 24.0, north: 27.2 };
const SEA = "#111b1c";
const LAND = "#343d33";
const LAND_PIN = "#747557";
const LAND_HOVER = "#93916c";
const BORDER = "#a8ac91";
const SVGNS = "http://www.w3.org/2000/svg";
const NATIONAL = [25, 8, 720, 685];

const state = {
  places: [],
  awards: { years: [], attachedUrls: {}, rows: [] },
  prefs: [],
  filter: "すべて",
  scope: "すべて",
  region: "全国",
  visitFilter: "すべて",
  awardYear: "all",
  showAwards: true,
  pickerOpen: false,
  selectedId: null,
  key: "",
  unlockOpen: false,
  visits: new Map(),
  pending: new Set(),
  sync: "",
  ids: new Map(),
};

const map = {
  view: NATIONAL.slice(),
  zoomPref: null,
  hover: null,
  pixelWidth: 720,
  timer: null,
  places: [],
  svg: null,
  zoomBy: null,
};

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

const KEY_STORE = "sauna-atlas-key";

function hashKey() {
  return new URLSearchParams((location.hash || "").replace(/^#/, "")).get("key") || "";
}

function storedKey() {
  try {
    return localStorage.getItem(KEY_STORE) || "";
  } catch {
    return "";
  }
}

function rememberKey(key) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
  } catch { /* private mode */ }
}

function forgetKey() {
  try {
    localStorage.removeItem(KEY_STORE);
  } catch { /* private mode */ }
}

function readKey() {
  return hashKey() || storedKey();
}

function parseKey(raw) {
  const text = String(raw || "").trim();
  const embedded = text.match(/[#?&]key=([0-9a-fA-F]{32,128})/);
  if (embedded) return embedded[1].toLowerCase();
  if (/^[0-9a-fA-F]{32,128}$/.test(text)) return text.toLowerCase();
  return "";
}

function tellServiceWorker(key) {
  if (!key || !navigator.serviceWorker) return;
  const message = { type: "key", key };
  navigator.serviceWorker.controller?.postMessage(message);
  navigator.serviceWorker.ready.then((registration) => {
    registration.active?.postMessage(message);
  }).catch(() => {});
}

function mercY(lat) {
  const phi = (lat * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + phi / 2));
}

function projectMain(lat, lng) {
  return {
    x: PAD + ((lng - JP.west) / (JP.east - JP.west)) * (MAP_W - PAD * 2),
    y: PAD + ((mercY(JP.north) - mercY(lat)) / (mercY(JP.north) - mercY(JP.south))) * (MAP_H - PAD * 2),
  };
}

function projectInset(lat, lng) {
  return {
    x: INSET.x + ((lng - OKI.west) / (OKI.east - OKI.west)) * INSET.w,
    y: INSET.y + ((mercY(OKI.north) - mercY(lat)) / (mercY(OKI.north) - mercY(OKI.south))) * INSET.h,
  };
}

function projectPlace(place) {
  return place.prefecture === "沖縄県" ? projectInset(place.lat, place.lng) : projectMain(place.lat, place.lng);
}

function canonicalName(name) {
  const own = state.places.find((place) => place.name === name || place.name.startsWith(`${name}（`));
  return own ? own.name : name;
}

function isVisited(name) {
  if (!state.key) return false;
  return state.visits.get(state.ids.get(canonicalName(name))) === true;
}

function matchesVisit(name) {
  if (!state.key || state.visitFilter === "すべて") return true;
  return isVisited(name) === (state.visitFilter === "行った");
}

function matchesRegion(prefecture, region) {
  if (region === "全国") return true;
  if (region === "県外") return prefecture !== HOME;
  return prefecture === region;
}

function awardsOnly() {
  return state.scope === "サウナシュラン";
}

function awardRowsAll() {
  return state.awards.rows.filter((row) => (state.awardYear === "all" || String(row.year) === state.awardYear) && matchesVisit(row.name));
}

function awardRows() {
  return awardRowsAll().filter((row) => matchesRegion(row.prefecture, state.region));
}

function isOwnAward(name) {
  return state.places.some((place) => place.name === name || place.name.startsWith(`${name}（`));
}

function hasAwardInRows(name, rows) {
  return rows.some((row) => row.name === name || name.startsWith(`${row.name}（`) || row.name.startsWith(`${name}（`));
}

function awardSource(year) {
  return year === 2026 ? "https://saunachelin.com/" : `https://saunachelin.com/archive/${year}/`;
}

function awardLabels(name) {
  return state.awards.rows
    .filter((row) => row.name === name)
    .map((row) => `${row.year} ${String(row.rank).toLowerCase() === "sp" ? "特別賞" : `${row.rank}位`}`)
    .join(" / ");
}

function awardMapPlaces(rows) {
  const byName = new Map();
  for (const row of rows) {
    if (typeof row.lat !== "number" || typeof row.lng !== "number") continue;
    if (isOwnAward(row.name)) continue;
    const label = `${row.year} ${String(row.rank).toLowerCase() === "sp" ? "特別賞" : `${row.rank}位`}`;
    const previous = byName.get(row.name);
    if (previous) {
      previous.note += ` / ${label}`;
      continue;
    }
    byName.set(row.name, {
      id: `award-${row.name}`,
      name: row.name,
      category: "サウナ",
      prefecture: row.prefecture,
      lat: row.lat,
      lng: row.lng,
      note: `${row.prefecture} · ${row.city} / サウナシュラン ${label}`,
      url: awardSource(row.year),
      award: true,
      moreUrls: state.awards.attachedUrls[row.name] || [],
    });
  }
  return Array.from(byName.values());
}

function filteredAll() {
  const rows = awardRowsAll();
  return state.places.filter((place) =>
    (state.filter === "すべて" || place.category === state.filter) &&
    matchesVisit(place.name) &&
    (!awardsOnly() || hasAwardInRows(place.name, rows))
  );
}

function showAwardPins() {
  return awardsOnly() || (state.showAwards && (state.filter === "すべて" || state.filter === "サウナ"));
}

function mapPlacesAll() {
  return [...filteredAll(), ...(showAwardPins() ? awardMapPlaces(awardRowsAll()) : [])];
}

function mapPlaces() {
  return mapPlacesAll().filter((place) => matchesRegion(place.prefecture, state.region));
}

function placeLocation(place) {
  if (place.award) return place.note.split(" / ")[0];
  return place.note.split("。").find((part) => /[市区町村]/.test(part) && /[0-9０-９]/.test(part)) || place.prefecture;
}

function isSocial(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return /(instagram\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|tiktok\.com)$/.test(host);
  } catch {
    return false;
  }
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
  } catch { /* ignore */ }
  return "";
}

function linkItems(place) {
  const items = [];
  const primary = safeUrl(place.url);
  if (primary) {
    const label = place.award && /saunachelin\.com/.test(primary) ? "公式受賞記録" : isSocial(primary) ? "元のページ" : "公式サイト";
    items.push({ href: primary, label });
  }
  for (const extra of place.moreUrls || []) {
    const href = safeUrl(extra);
    if (href) items.push({ href, label: isSocial(href) ? "紹介投稿" : "公式サイト" });
  }
  return items;
}

function goldBadge(size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 15L5 23L12 19L19 23L17 15" fill="#A97913"/><circle cx="12" cy="10" r="9" fill="#D9AD37" stroke="#fff4ca" stroke-width="1.5"/><path d="M12 4.5L13.7 8L17.5 8.5L14.8 11.2L15.4 15L12 13.2L8.6 15L9.2 11.2L6.5 8.5L10.3 8Z" fill="#fff8dc"/></svg>`;
}

function visitedBadge(size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="行った"><circle cx="12" cy="12" r="10" fill="#dcc087"/><path d="M7 12l3 3 7-7" fill="none" stroke="#172015" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function glyph(category, color) {
  if (category === "サウナ") {
    return `<path d="M12 3.2 L20.2 11.2 H3.8 Z" fill="${color}"/><rect x="6.2" y="11" width="11.6" height="9.2" rx="1.4" fill="${color}" opacity="0.88"/><rect x="10.4" y="14.2" width="3.2" height="6" rx="0.6" fill="rgba(0,0,0,0.28)"/>`;
  }
  if (category === "グルメ") {
    return `<path d="M4.2 11.2 H19.8 A1.1 1.1 0 0 1 20.8 12.9 C19.2 17.2 16 20.2 12 20.2 S4.8 17.2 3.2 12.9 A1.1 1.1 0 0 1 4.2 11.2 Z" fill="${color}"/>`;
  }
  return `<circle cx="12" cy="12" r="8" fill="${color}"/><path d="M12 4.2 C9.2 7.6 9.2 16.4 12 19.8 M4.6 9.4 H19.4 M5.2 14.6 H18.8" fill="none" stroke="rgba(0,0,0,0.32)" stroke-width="1.6"/>`;
}

function iconBadge(category, size) {
  const color = CATEGORY_COLOR[category];
  return `<span class="mark" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.3)}px;background:${color};display:inline-flex;align-items:center;justify-content:center;flex-shrink:0" aria-hidden="true"><svg width="${Math.round(size * 0.62)}" height="${Math.round(size * 0.62)}" viewBox="0 0 24 24">${glyph(category, "#fff")}</svg></span>`;
}

function clampView(view) {
  const width = Math.max(36, Math.min(720, view[2]));
  const height = width * 685 / 720;
  return [
    Math.max(25, Math.min(745 - width, view[0])),
    Math.max(8, Math.min(693 - height, view[1])),
    width,
    height,
  ];
}

function prefTarget(name) {
  const pref = state.prefs.find((item) => item.name === name);
  if (!pref) return NATIONAL.slice();
  const nums = (pref.path.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const xs = nums.filter((_, index) => index % 2 === 0);
  const ys = nums.filter((_, index) => index % 2 === 1);
  for (const place of map.places.filter((item) => item.prefecture === name)) {
    const point = projectPlace(place);
    xs.push(point.x);
    ys.push(point.y);
  }
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const pad = Math.max(6, Math.max(right - left, bottom - top) * 0.2);
  const width = Math.max(Math.max(28, right - left + pad * 2), Math.max(28, bottom - top + pad * 2) * 720 / 685);
  const height = width * 685 / 720;
  return [(left + right - width) / 2, (top + bottom - height) / 2, width, height];
}

function applyView(view) {
  map.view = clampView(view);
  if (map.svg) map.svg.setAttribute("viewBox", map.view.join(" "));
  layoutPins();
}

function cancelAnimation() {
  if (map.timer !== null) clearInterval(map.timer);
  map.timer = null;
}

function animateTo(target) {
  cancelAnimation();
  const destination = clampView(target);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    applyView(destination);
    return;
  }
  const start = map.view.slice();
  let frame = 0;
  map.timer = setInterval(() => {
    frame += 1;
    const t = Math.min(1, frame / 20);
    const ease = 1 - (1 - t) ** 3;
    applyView(destination.map((value, index) => start[index] + (value - start[index]) * ease));
    if (t === 1) cancelAnimation();
  }, 16);
}

function layoutPins() {
  if (!map.svg) return;
  const scale = map.view[2] / Math.max(1, map.pixelWidth);
  for (const node of map.svg.querySelectorAll(".pin")) {
    const active = node.dataset.id === state.selectedId ? 1.12 : 1;
    node.setAttribute("transform", `translate(${node.dataset.x},${node.dataset.y}) scale(${active * scale})`);
    const label = node.querySelector(".pin-label");
    if (label) label.setAttribute("display", map.zoomPref || map.view[2] <= 300 ? "inline" : "none");
  }
}

function paintFills() {
  if (!map.svg) return;
  const withPins = new Set(map.places.map((place) => place.prefecture));
  for (const path of map.svg.querySelectorAll(".pref")) {
    const name = path.dataset.name;
    let fill = LAND;
    if (withPins.has(name)) fill = LAND_PIN;
    if (map.hover === name) fill = LAND_HOVER;
    path.setAttribute("fill", fill);
    path.setAttribute("opacity", map.zoomPref && map.zoomPref !== name ? "0.18" : "1");
  }
}

function paintPins() {
  const holder = map.svg && map.svg.querySelector("#pins");
  if (!holder) return;
  holder.replaceChildren();
  for (const place of map.places) {
    if (map.zoomPref && place.prefecture !== map.zoomPref) continue;
    const point = projectPlace(place);
    const visited = isVisited(place.name);
    const color = place.award ? "#BE931E" : CATEGORY_COLOR[place.category];
    const node = document.createElementNS(SVGNS, "g");
    node.classList.add("pin");
    if (visited) node.classList.add("pin-visited");
    node.dataset.id = place.id;
    node.dataset.visited = visited ? "true" : "false";
    node.dataset.x = String(point.x);
    node.dataset.y = String(point.y);
    node.setAttribute("tabindex", "0");
    node.setAttribute("role", "button");
    node.setAttribute("aria-pressed", visited ? "true" : "false");
    node.style.cursor = "pointer";
    const inner = place.award
      ? `<path d="M12 6.2L13.3 9l3.1.4-2.2 2.1.5 3.1L12 13.2 9.3 14.6l.5-3.1L7.6 9.4 10.7 9Z" fill="#BE931E"/>`
      : glyph(place.category, color);
    const head = visited
      ? `<circle cx="0" cy="-19" r="11" fill="#dcc087" stroke="#172015" stroke-width="1.6"/>
         <path d="M-5.2 -18.7 L-1.6 -15.1 L5.4 -22.2" fill="none" stroke="#172015" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<circle cx="0" cy="-18.5" r="8" fill="#fff"></circle>
         <g transform="translate(-7.5,-26) scale(0.62)">${inner}</g>`;
    node.innerHTML = `
      <title>${esc(place.name)}${visited ? "、行った" : ""}</title>
      <circle cx="0" cy="-16" r="20" fill="transparent"></circle>
      <ellipse cx="0" cy="1.5" rx="7" ry="2.8" fill="rgba(0,0,0,0.18)"></ellipse>
      <path d="M0,0 C-9.2,-13.5 -9.5,-24.5 0,-29 C9.5,-24.5 9.2,-13.5 0,0 Z" fill="${visited ? "#dcc087" : color}" stroke="${visited ? "#fff4ca" : "#fff"}" stroke-width="${visited ? "1.8" : "1.6"}"></path>
      ${head}
      <text class="pin-label" x="14" y="-16" font-size="13" font-weight="600" fill="#f5f0de" stroke="#111b1c" stroke-width="3" paint-order="stroke" display="none" style="pointer-events:none">${esc(place.name)}</text>
    `;
    const select = (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.selectedId = state.selectedId === place.id ? null : place.id;
      paintPins();
      paintCard();
    };
    node.addEventListener("click", select);
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") select(event);
    });
    holder.appendChild(node);
  }
  layoutPins();
}

function paintHover() {
  const chip = document.querySelector(".hover-chip");
  if (!chip) return;
  if (!map.hover) {
    chip.hidden = true;
    return;
  }
  const has = map.places.some((place) => place.prefecture === map.hover);
  chip.hidden = false;
  chip.textContent = has ? `${map.hover} · 行きたい場所あり` : map.hover;
}

function paintPanel() {
  const panel = document.querySelector(".pref-panel");
  if (!panel) return;
  if (!map.zoomPref) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  const places = map.places.filter((place) => place.prefecture === map.zoomPref);
  panel.hidden = false;
  panel.innerHTML = `
    <div class="row">
      <strong>${esc(map.zoomPref)} · ${places.length}件</strong>
      <button type="button" class="back" data-action="reset">全国に戻る</button>
    </div>
    ${places.length ? `<div class="places">${places.map(placeCard).join("")}</div>` : `<div class="counts-line">0件</div>`}
  `;
}

function focusPref(name) {
  map.zoomPref = name;
  map.hover = null;
  state.selectedId = null;
  animateTo(name ? prefTarget(name) : NATIONAL);
  paintFills();
  paintPins();
  paintHover();
  paintPanel();
  paintCard();
}

function bindMap(svg) {
  map.svg = svg;
  const pointers = new Map();
  let dragged = false;
  let blockedUntil = 0;
  let lastTap = { time: 0, x: 0, y: 0 };
  const point = (x, y) => {
    const matrix = svg.getScreenCTM();
    return matrix ? new DOMPoint(x, y).matrixTransform(matrix.inverse()) : new DOMPoint();
  };
  const zoom = (factor, x, y) => {
    cancelAnimation();
    const view = map.view;
    const anchor = point(x, y);
    const width = Math.max(36, Math.min(720, view[2] * factor));
    const ratio = width / view[2];
    applyView([anchor.x - (anchor.x - view[0]) * ratio, anchor.y - (anchor.y - view[1]) * ratio, width, width * 685 / 720]);
  };
  map.zoomBy = (factor) => {
    const rect = svg.getBoundingClientRect();
    zoom(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };
  const resize = new ResizeObserver(() => {
    const rect = svg.getBoundingClientRect();
    map.pixelWidth = Math.max(1, Math.min(rect.width, rect.height * 720 / 685));
    layoutPins();
  });
  resize.observe(svg);
  svg.addEventListener("wheel", (event) => {
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? svg.clientHeight : 1);
    zoom(Math.exp(Math.max(-100, Math.min(100, delta)) * 0.003), event.clientX, event.clientY);
  }, { passive: false });
  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    cancelAnimation();
    if (!pointers.size) dragged = false;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
    if (pointers.size > 1) {
      dragged = true;
      lastTap.time = 0;
    }
  });
  window.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const before = Array.from(pointers.values());
    pointers.set(event.pointerId, { ...previous, x: event.clientX, y: event.clientY });
    if (Math.hypot(event.clientX - previous.startX, event.clientY - previous.startY) > 5) dragged = true;
    if (!dragged) return;
    event.preventDefault();
    cancelAnimation();
    const after = Array.from(pointers.values());
    if (before.length >= 2 && after.length >= 2) {
      const oldDistance = Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y);
      const newDistance = Math.hypot(after[0].x - after[1].x, after[0].y - after[1].y);
      const oldCenter = point((before[0].x + before[1].x) / 2, (before[0].y + before[1].y) / 2);
      const newCenter = point((after[0].x + after[1].x) / 2, (after[0].y + after[1].y) / 2);
      const view = map.view;
      const width = Math.max(36, Math.min(720, view[2] * oldDistance / Math.max(1, newDistance)));
      const ratio = width / view[2];
      applyView([oldCenter.x - (newCenter.x - view[0]) * ratio, oldCenter.y - (newCenter.y - view[1]) * ratio, width, width * 685 / 720]);
    } else {
      const from = point(previous.x, previous.y);
      const to = point(event.clientX, event.clientY);
      const view = map.view;
      applyView([view[0] + from.x - to.x, view[1] + from.y - to.y, view[2], view[3]]);
    }
    map.hover = null;
    paintHover();
  }, { passive: false });
  const up = (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (dragged || event.type === "pointercancel") {
      blockedUntil = performance.now() + 450;
      lastTap.time = 0;
    } else if (event.pointerType === "touch") {
      const time = performance.now();
      if (time - lastTap.time < 320 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 28) {
        blockedUntil = time + 450;
        lastTap.time = 0;
        zoom(0.5, event.clientX, event.clientY);
      } else lastTap = { time, x: event.clientX, y: event.clientY };
    }
  };
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  svg.addEventListener("click", (event) => {
    if (performance.now() < blockedUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  svg.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
    zoom(0.5, event.clientX, event.clientY);
  });
  svg.querySelectorAll(".pref, .inset-hit").forEach((node) => {
    node.addEventListener("click", () => focusPref(node.dataset.name));
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        focusPref(node.dataset.name);
      }
    });
    node.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      map.hover = node.dataset.name;
      paintFills();
      paintHover();
    });
    node.addEventListener("pointerleave", () => {
      if (map.hover === node.dataset.name) map.hover = null;
      paintFills();
      paintHover();
    });
  });
}

function mountMap() {
  const host = document.querySelector(".map-stage");
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", map.view.join(" "));
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "日本の都道府県地図と行きたい場所");
  svg.innerHTML = `
    <rect x="0" y="0" width="${MAP_W}" height="${MAP_H}" fill="${SEA}"></rect>
    <g id="mainland">${state.prefs.filter((pref) => !pref.inset).map((pref) => `<path class="pref" data-name="${esc(pref.name)}" d="${pref.path}" fill="${LAND}" stroke="${BORDER}" stroke-width="0.85" stroke-linejoin="round" tabindex="0" role="button" aria-label="${esc(pref.name)}を拡大"><title>${esc(pref.name)}</title></path>`).join("")}</g>
    <rect class="inset-hit" data-name="沖縄県" x="${INSET.x}" y="${INSET.y}" width="${INSET.w}" height="${INSET.h}" rx="6" fill="${SEA}" stroke="#d3bc84" stroke-width="1" stroke-opacity="0.55" tabindex="0" role="button" aria-label="沖縄県を拡大"></rect>
    <text x="${INSET.x + 8}" y="${INSET.y + 16}" fill="#d3bc84" opacity="0.75" font-size="10" font-weight="600">沖縄</text>
    <g id="okinawa">${state.prefs.filter((pref) => pref.inset).map((pref) => `<path class="pref" data-name="${esc(pref.name)}" d="${pref.path}" fill="${LAND}" stroke="${BORDER}" stroke-width="0.85" stroke-linejoin="round" tabindex="0" role="button" aria-label="${esc(pref.name)}を拡大"><title>${esc(pref.name)}</title></path>`).join("")}</g>
    <g id="pins"></g>
  `;
  host.insertBefore(svg, host.firstChild);
  bindMap(svg);
}

function checkButton(name) {
  if (!state.key) return "";
  const pressed = isVisited(name);
  const busy = state.pending.has(state.ids.get(canonicalName(name)));
  return `<button type="button" class="check" data-action="toggle" data-name="${encodeURIComponent(name)}" aria-pressed="${pressed}" ${busy ? "disabled" : ""}>${pressed ? "行った" : "行ってない"}</button>`;
}

function placeCard(place) {
  const mark = isVisited(place.name) ? visitedBadge(36) : place.award ? goldBadge(36) : iconBadge(place.category, 36);
  const links = linkItems(place).map((item) => `<a href="${esc(item.href)}" target="_blank" rel="noreferrer">${esc(item.label)}</a>`).join("");
  return `<article class="place">
    ${mark}
    <div class="place-body">
      <h3>${esc(place.name)}</h3>
      <small>${esc(place.prefecture)}</small>
      <small>${esc(placeLocation(place))}</small>
      <div class="links">${checkButton(place.name)}${links}</div>
    </div>
  </article>`;
}

function paintCard() {
  const card = document.querySelector(".pin-card");
  if (!card) return;
  const place = map.places.find((item) => item.id === state.selectedId) || mapPlaces().find((item) => item.id === state.selectedId);
  if (!place) {
    card.hidden = true;
    card.innerHTML = "";
    return;
  }
  const awards = awardLabels(place.name);
  const visited = isVisited(place.name);
  card.hidden = false;
  card.innerHTML = `
    <header>
      <div>
        ${place.award ? `<div class="badge" style="background:#BE931E">${goldBadge(18)}<span>サウナシュラン受賞</span></div>` : ""}
        <h2>${visited ? visitedBadge(26) : ""}${esc(place.name)}</h2>
        <div class="where">${esc(place.prefecture)}</div>
        <div class="where">${esc(placeLocation(place))}</div>
        ${awards ? `<div class="awards">サウナシュラン ${esc(awards)}</div>` : ""}
      </div>
      <button type="button" class="close" data-action="close" aria-label="閉じる">×</button>
    </header>
    <div class="links">${checkButton(place.name)}${linkItems(place).map((item) => `<a href="${esc(item.href)}" target="_blank" rel="noreferrer">${esc(item.label)}</a>`).join("")}</div>
  `;
}

function paintControls() {
  const all = mapPlacesAll();
  const counts = {};
  for (const group of REGIONS) for (const name of group.prefs) counts[name] = 0;
  for (const place of all) if (place.prefecture in counts) counts[place.prefecture] += 1;
  const national = all.length;
  const outside = all.filter((place) => place.prefecture !== HOME).length;
  const selectedPref = state.region !== "全国" && state.region !== "県外";
  const yearChips = ["2026", "2025", "2024", "2023", "2022", "2021", "2020", "2019", "2018", "all"].map((year) =>
    `<button type="button" data-action="year" data-year="${year}" aria-pressed="${state.awardYear === year}">${year === "all" ? "ALL" : year}</button>`
  ).join("");
  const picker = state.pickerOpen ? `<div class="picker" role="listbox" aria-label="都道府県">${REGIONS.map((group) => `
      <div class="picker-group"><div class="kicker">${esc(group.name)}</div><div class="pref-grid">${group.prefs.map((pref) => {
        const n = counts[pref] || 0;
        const active = state.region === pref;
        return `<button type="button" role="option" data-action="region" data-value="${esc(pref)}" aria-selected="${active}" data-empty="${n === 0}">${esc(pref)}<span class="n">${n}</span></button>`;
      }).join("")}</div></div>`).join("")}</div>` : "";
  document.querySelector("#controls").innerHTML = `
    <div class="bar" role="group" aria-label="表示">
      ${["すべて", "サウナシュラン"].map((value) => `<button type="button" data-action="scope" data-value="${value}" aria-pressed="${state.scope === value}">${value}</button>`).join("")}
      <button type="button" data-action="region" data-value="全国" aria-pressed="${state.region === "全国"}">全国<span class="n">${national}</span></button>
      <button type="button" data-action="region" data-value="県外" aria-pressed="${state.region === "県外"}">県外<span class="n">${outside}</span></button>
      <button type="button" data-action="picker" aria-pressed="${selectedPref}" aria-expanded="${state.pickerOpen}">${selectedPref ? `${esc(state.region)} ${counts[state.region] || 0}` : "都道府県"}</button>
    </div>
    ${picker}
    <div class="bar" role="group" aria-label="訪問状況">
      ${["すべて", "行った", "行ってない"].map((value) => `<button type="button" data-action="visit" data-value="${value}" aria-pressed="${state.visitFilter === value}" aria-disabled="${state.key ? "false" : "true"}">${value}</button>`).join("")}
    </div>
  `;
  document.querySelector("#more").innerHTML = `
    <div class="layer">${goldBadge(24)}<label><input type="checkbox" data-action="layer" ${state.showAwards ? "checked" : ""}>受賞レイヤー</label></div>
    <div class="bar" role="group" aria-label="受賞年">${yearChips}</div>
    <p class="counts-line">マイスポット ${filteredAll().filter((place) => matchesRegion(place.prefecture, state.region)).length} · 受賞施設 ${awardMapPlaces(awardRows()).length}</p>
  `;
}

function paintStats() {
  const ownNames = state.places.length;
  const awardNames = new Set(state.awards.rows.map((row) => row.name));
  const ownVisited = state.places.filter((place) => isVisited(place.name)).length;
  const awardVisited = Array.from(awardNames).filter((name) => isVisited(name)).length;
  const own = document.querySelector("[data-stat='own']");
  const award = document.querySelector("[data-stat='award']");
  const ownLabel = document.querySelector("[data-stat='own-label']");
  const awardLabel = document.querySelector("[data-stat='award-label']");
  if (state.key) {
    own.textContent = `${ownVisited} / ${ownNames}`;
    award.textContent = `${awardVisited} / ${awardNames.size}`;
    ownLabel.textContent = "行った · マイスポット";
    awardLabel.textContent = "サウナシュラン制覇";
  } else {
    own.textContent = String(ownNames);
    award.textContent = String(awardNames.size);
    ownLabel.textContent = "マイスポット";
    awardLabel.textContent = "サウナシュラン";
  }
  const sync = document.querySelector(".sync");
  if (!state.key) {
    sync.hidden = true;
    return;
  }
  sync.hidden = false;
  sync.textContent = state.sync;
  sync.dataset.state = state.sync.endsWith("エラー") ? "error" : "ok";
}

function paintLists() {
  const rows = awardRows();
  document.querySelector("#award-count").textContent = `${rows.length}件`;
  document.querySelector("#awards").innerHTML = rows.map((row) => {
    const special = String(row.rank).toLowerCase() === "sp";
    return `<article class="award">
      <div class="rank" aria-label="${special ? "特別賞" : `${row.rank}位`}">${special ? "SP" : String(row.rank).padStart(2, "0")}</div>
      <div style="min-width:0;flex:1">
        <div class="kicker" style="display:flex;align-items:center;gap:8px">${goldBadge(20)}${row.year} / ${special ? "SPECIAL AWARD" : "AWARD SELECTION"}</div>
        <h3>${isVisited(row.name) ? visitedBadge(22) : ""}${esc(row.name)}</h3>
        <small>${esc(row.prefecture)} · ${esc(row.city)}</small>
        ${isOwnAward(row.name) ? `<small class="own-note">マイコレクションに登録済み</small>` : ""}
        <div class="links">${checkButton(row.name)}<a href="${esc(awardSource(row.year))}" target="_blank" rel="noreferrer">公式受賞記録を見る</a></div>
      </div>
    </article>`;
  }).join("");
  const own = filteredAll().filter((place) => matchesRegion(place.prefecture, state.region));
  document.querySelector("#own").innerHTML = own.length ? own.map(placeCard).join("") : `<div class="counts-line">0件</div>`;
  const root = document.documentElement;
  root.dataset.ownPins = String(state.places.length);
  root.dataset.awardRows = String(state.awards.rows.length);
  root.dataset.awardCoordRows = String(state.awards.rows.filter((row) => typeof row.lat === "number").length);
  root.dataset.awardPins = String(awardMapPlaces(state.awards.rows.filter((row) => typeof row.lat === "number")).length);
  root.dataset.mapPins = String(mapPlaces().length);
}

function paintMap() {
  map.places = mapPlaces();
  paintFills();
  paintPins();
  paintPanel();
  paintCard();
}

function paintLock() {
  const lock = document.querySelector(".lock");
  const form = document.querySelector(".unlock");
  if (!lock || !form) return;
  const locked = !state.key;
  lock.hidden = !locked;
  lock.setAttribute("aria-pressed", state.unlockOpen ? "true" : "false");
  form.hidden = !locked || !state.unlockOpen;
}

function paint() {
  const picker = document.querySelector(".picker");
  const scroll = picker ? picker.scrollTop : 0;
  paintControls();
  paintStats();
  paintLists();
  paintMap();
  paintLock();
  const nextPicker = document.querySelector(".picker");
  if (nextPicker) nextPicker.scrollTop = scroll;
}

async function hashId(name) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

async function api(method, body, token = state.key) {
  const response = await fetch(API, {
    method,
    headers: { "X-Sauna-Token": token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data) || !data.every((row) => typeof row?.facility_id === "string" && typeof row?.visited === "boolean")) {
    throw new Error("invalid response");
  }
  return data;
}

async function loadVisits() {
  if (!state.key) {
    state.visits.clear();
    state.sync = "";
    paint();
    return;
  }
  try {
    const rows = await api("GET");
    rememberKey(state.key);
    tellServiceWorker(state.key);
    if (state.pending.size) return;
    state.visits = new Map(rows.map((row) => [row.facility_id, row.visited]));
    state.sync = "同期済み";
  } catch (error) {
    const unauthorized = String(error && error.message).includes("401");
    if (unauthorized) {
      forgetKey();
      if (!hashKey()) {
        state.key = "";
        state.visits.clear();
        state.sync = "";
      } else {
        state.sync = "接続エラー";
      }
    } else {
      state.sync = "接続エラー";
    }
  }
  paint();
}

async function toggleVisit(name) {
  if (!state.key) return;
  const canonical = canonicalName(name);
  const id = state.ids.get(canonical);
  if (!id || state.pending.has(id)) return;
  const next = !isVisited(canonical);
  state.pending.add(id);
  state.visits.set(id, next);
  state.sync = "保存中";
  paint();
  try {
    const rows = await api("PATCH", { facility_id: id, visited: next });
    if (rows.length !== 1 || rows[0].visited !== next) throw new Error("save failed");
    state.visits.set(id, rows[0].visited);
    state.sync = "同期済み";
  } catch {
    state.visits.set(id, !next);
    state.sync = "保存エラー";
  } finally {
    state.pending.delete(id);
    paint();
  }
}

function onClick(event) {
  const control = event.target.closest("[data-action]");
  if (!control || control.disabled) return;
  const action = control.dataset.action;
  if (action === "scope") {
    state.scope = control.dataset.value;
    state.selectedId = null;
    paint();
  } else if (action === "region") {
    state.region = control.dataset.value;
    state.selectedId = null;
    state.pickerOpen = false;
    map.places = mapPlaces();
    focusPref(state.region === "全国" || state.region === "県外" ? null : state.region);
    paintControls();
    paintStats();
    paintLists();
  } else if (action === "picker") {
    state.pickerOpen = !state.pickerOpen;
    paintControls();
  } else if (action === "visit") {
    if (!state.key || control.getAttribute("aria-disabled") === "true") return;
    state.visitFilter = control.dataset.value;
    state.selectedId = null;
    paint();
  } else if (action === "category") {
    state.filter = control.dataset.value;
    state.selectedId = null;
    paint();
  } else if (action === "year") {
    state.awardYear = control.dataset.year;
    state.selectedId = null;
    paint();
  } else if (action === "toggle") {
    event.preventDefault();
    toggleVisit(decodeURIComponent(control.dataset.name));
  } else if (action === "close") {
    state.selectedId = null;
    paintPins();
    paintCard();
  } else if (action === "reset") {
    state.region = "全国";
    focusPref(null);
    paint();
  } else if (action === "zoom-in") {
    map.zoomBy?.(0.65);
  } else if (action === "zoom-out") {
    map.zoomBy?.(1 / 0.65);
  } else if (action === "unlock") {
    state.unlockOpen = !state.unlockOpen;
    paintLock();
    if (state.unlockOpen) document.querySelector(".unlock input")?.focus();
  } else if (action === "scroll") {
    document.getElementById(control.dataset.target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function onChange(event) {
  if (event.target.dataset.action === "layer") {
    state.showAwards = event.target.checked;
    state.selectedId = null;
    paint();
  }
}

function shell() {
  document.querySelector("#app").innerHTML = `
    <div class="topline"><span>KATSUTO'S PRIVATE ATLAS</span><span class="sync" hidden></span><button type="button" class="lock" data-action="unlock" aria-label="キー" hidden><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="1.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></button><span>JAPAN</span></div>
    <form class="unlock" hidden>
      <input name="key" aria-label="キー" placeholder="#key" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go">
      <button type="submit">開く</button>
    </form>
    <header class="hero">
      <h1>行きたい場所。</h1>
      <nav class="nav" aria-label="ページ内">
        <button type="button" data-action="scroll" data-target="atlas-map">マップ</button>
        <button type="button" data-action="scroll" data-target="atlas-awards">受賞一覧</button>
        <button type="button" data-action="scroll" data-target="atlas-own">マイコレクション</button>
      </nav>
      <div class="stats">
        <div><strong data-stat="own">0</strong><span data-stat="own-label">マイスポット</span></div>
        <div><strong data-stat="award">0</strong><span data-stat="award-label">サウナシュラン</span></div>
      </div>
    </header>
    <div id="controls" class="controls"></div>
    <div class="map-frame">
      <div class="map-stage" id="atlas-map">
        <div class="zoom-controls">
          <button type="button" data-action="zoom-in" aria-label="拡大"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg></button>
          <button type="button" data-action="zoom-out" aria-label="縮小"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 12h14"/></svg></button>
          <button type="button" data-action="reset" aria-label="全国に戻る"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 9V4h5M20 15v5h-5M20 9a8 8 0 0 0-14-3L4 9M4 15a8 8 0 0 0 14 3l2-3"/></svg></button>
        </div>
        <div class="hover-chip" hidden></div>
        <div class="pin-card" hidden></div>
      </div>
      <div class="pref-panel" hidden></div>
    </div>
    <div id="more" class="controls"></div>
    <section class="section" id="atlas-awards">
      <h2>02 / 歴代サウナシュラン</h2>
      <div class="caption">AWARDS ARCHIVE · 2018–2026</div>
      <p class="counts-line" id="award-count"></p>
      <div class="awards" id="awards"></div>
    </section>
    <section class="section" id="atlas-own">
      <h2>03 / マイコレクション</h2>
      <div class="places" id="own"></div>
    </section>
    <footer class="footer">個人のコレクション · サウナシュラン公式サイトではありません</footer>
  `;
  const app = document.querySelector("#app");
  app.addEventListener("click", onClick);
  app.addEventListener("change", onChange);
  const card = document.querySelector(".pin-card");
  const keepTouch = (event) => event.stopPropagation();
  card.addEventListener("pointerdown", keepTouch);
  card.addEventListener("pointerup", keepTouch);
  card.addEventListener("touchstart", keepTouch, { passive: true });
  card.addEventListener("touchend", keepTouch, { passive: true });
  const form = document.querySelector(".unlock");
  form.addEventListener("submit", onUnlock);
  form.elements.key.addEventListener("input", () => form.elements.key.classList.remove("invalid"));
  mountMap();
}

async function onUnlock(event) {
  event.preventDefault();
  const input = event.target.elements.key;
  const token = parseKey(input.value);
  if (!token) {
    input.classList.add("invalid");
    return;
  }
  input.disabled = true;
  try {
    const rows = await api("GET", undefined, token);
    state.key = token;
    rememberKey(token);
    tellServiceWorker(token);
    state.visits = new Map(rows.map((row) => [row.facility_id, row.visited]));
    state.sync = "同期済み";
    state.unlockOpen = false;
    input.value = "";
    input.classList.remove("invalid");
    paint();
  } catch {
    input.classList.add("invalid");
  } finally {
    input.disabled = false;
  }
}

async function boot() {
  const [places, awards, prefs] = await Promise.all([
    fetch("./data/places.json").then((response) => response.json()),
    fetch("./data/awards.json").then((response) => response.json()),
    fetch("./data/prefectures.json").then((response) => response.json()),
  ]);
  state.places = places;
  state.awards = awards;
  state.prefs = prefs;
  state.key = readKey();
  const names = new Set(places.map((place) => place.name));
  for (const row of awards.rows) names.add(canonicalName(row.name));
  await Promise.all(Array.from(names).map(async (name) => state.ids.set(name, await hashId(name))));
  shell();
  paint();
  if (state.key) loadVisits();
  window.addEventListener("hashchange", () => {
    const next = readKey();
    if (next === state.key) return;
    state.key = next;
    state.visits.clear();
    state.pending.clear();
    loadVisits();
  });
  window.addEventListener("focus", () => { if (state.key) loadVisits(); });
  setInterval(() => { if (state.key && !document.hidden && state.pending.size === 0) loadVisits(); }, 15000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
}

boot().catch(() => {
  document.querySelector("#app").textContent = "地図を読み込めません";
});
