// The catalogue: map, filters and the ranked list of eruptions.
import { LANG, L, t, addStrings, el, fmt, getJSON, chrome, rankBadge, RANK_ORDER, cssVar } from "./common.js";
import { sparkline } from "./charts.js";

addStrings({
  cat_title: { en: "Eruption clouds measured with two geostationary satellites", ja: "2 機の静止気象衛星で測った噴煙" },
  cat_lead: {
    en: "The height and shape of eruption clouds, solved slot by slot from the parallax between two geostationary imagers. Every event that was tried has a page, and so has every eruption of VEI 3 or more since July 2015; results are ranked by how far they can be trusted.",
    ja: "2 機の静止気象衛星の視差から、噴煙の高度と形を観測枠ごとに求めたデータベースです。解析を試みた噴火のすべてと、2015 年 7 月以降の VEI 3 以上の噴火のすべてにページがあり、結果は信頼できる度合いでランク分けしています。",
  },
  tile_events: { en: "events solved", ja: "解いた噴火" },
  tile_listed: { en: "eruptions of VEI ≥ 3 since July 2015", ja: "2015 年 7 月以降の VEI 3 以上の噴火" },
  tile_without: { en: "without a result", ja: "結果なし" },
  f_search: { en: "Search", ja: "検索" },
  f_search_ph: { en: "volcano or year", ja: "火山名・年" },
  f_region: { en: "Region", ja: "地域" },
  f_all: { en: "All", ja: "すべて" },
  f_sat: { en: "Satellite", ja: "衛星" },
  f_rank: { en: "Rank", ja: "ランク" },
  f_sort: { en: "Sort", ja: "並び順" },
  sort_date: { en: "Newest first", ja: "新しい順" },
  sort_old: { en: "Oldest first", ja: "古い順" },
  sort_height: { en: "Highest first", ja: "高い順" },
  sort_name: { en: "By volcano", ja: "火山名順" },
  count: { en: "{n} of {total} entries", ja: "{total} 件中 {n} 件" },
  card_median: { en: "median", ja: "中央値" },
  card_p99: { en: "99th pct.", ja: "99 パーセンタイル" },
  card_reported: { en: "reported {v} km", ja: "報告値 {v} km" },
  card_tropo: { en: "tropopause {v} km", ja: "圏界面 {v} km" },
  card_at: { en: "at {t}", ja: "{t} の値" },
  card_compare: { en: "Compare", ja: "比較" },
  card_no_height: { en: "No height of the eruption cloud in the table: see the page.", ja: "表に噴煙の高度はありません。ページを参照してください。" },
  quiet_title: { en: "Without a result", ja: "結果のない噴火" },
  q_entry: { en: "Eruption", ja: "噴火" },
  q_when: { en: "Date or period", ja: "日付・期間" },
  q_vei: { en: "VEI", ja: "VEI" },
  q_reason: { en: "Reason", ja: "理由" },
  cmp_selected: { en: "{n} selected", ja: "{n} 件を選択中" },
  cmp_go: { en: "Compare", ja: "比較する" },
  cmp_clear: { en: "Clear", ja: "解除" },
  cmp_max: { en: "Up to six events can be compared.", ja: "比較できるのは 6 件までです。" },
  map_events: { en: "{n} entries", ja: "{n} 件" },
  map_attr: { en: "Coastline: GSHHG (Wessel and Smith, 1996)", ja: "海岸線: GSHHG (Wessel and Smith, 1996)" },
  spark_label: { en: "Median and 99th percentile of the followed cloud over time", ja: "追跡した雲の中央値と 99 パーセンタイルの推移" },
  ongoing: { en: "present", ja: "継続中" },
  map_label: { en: "Map of the eruptions", ja: "噴火の分布図" },
});
chrome("catalogue");

const PICK_KEY = "vp4d-compare";
let saved = [];
try { saved = JSON.parse(sessionStorage.getItem(PICK_KEY) || "[]"); } catch (e) { saved = []; }
const picks = new Set((Array.isArray(saved) ? saved : []).filter((id) => typeof id === "string" && /^[\w-]+$/.test(id)));
const state = { q: "", region: "", sat: "", ranks: new Set(RANK_ORDER), sort: "date" };
let index = null, map = null, layer = null;

function sats(e) { return (e.satellites || []).map((s) => s.replace(/-\d+$/, "").replace("GEO-KOMPSAT", "GK")); }
function match(e) {
  if (!state.ranks.has(e.rank)) return false;
  if (state.region && e.region !== state.region) return false;
  if (state.sat && !sats(e).includes(state.sat)) return false;
  if (state.q) {
    const hay = `${e.title_en} ${e.title_ja} ${e.volcano_en} ${e.volcano_ja} ${e.date} ${e.id}`.toLowerCase();
    if (!state.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}
function sorter() {
  if (state.sort === "old") return (a, b) => a.date.localeCompare(b.date);
  if (state.sort === "name") return (a, b) => L(a, "volcano").localeCompare(L(b, "volcano"), LANG) || a.date.localeCompare(b.date);
  if (state.sort === "height") return (a, b) => (b.not_eruption ? -1 : b.ref?.h_p50 ?? -1) - (a.not_eruption ? -1 : a.ref?.h_p50 ?? -1);
  return (a, b) => b.date.localeCompare(a.date);
}

function card(e) {
  const href = `event.html?id=${encodeURIComponent(e.id)}`;
  const showNums = e.ref && e.ref.h_p50 != null && !e.not_eruption;
  const nums = showNums
    ? el("div", { class: "nums" },
      el("div", { class: "num" }, el("div", { class: "v", text: `${fmt.num(e.ref.h_p50)} km` }), el("div", { class: "l", text: t("card_median") })),
      el("div", { class: "num" }, el("div", { class: "v", text: `${fmt.num(e.ref.h_p99)} km` }), el("div", { class: "l", text: t("card_p99") })),
      e.spark ? sparkline(e.spark) : null)
    : el("div", { class: "reason", text: L(e, "reason") });
  const extra = [];
  if (showNums) extra.push(t("card_at", { t: fmt.slot(e.ref.slot, false) }));
  if (e.reported) extra.push(t("card_reported", { v: fmt.range(e.reported) }));
  if (e.tropopause_km != null) extra.push(t("card_tropo", { v: fmt.num(e.tropopause_km) }));
  const box = el("input", {
    type: "checkbox", checked: picks.has(e.id),
    onchange(ev) {
      if (ev.target.checked && picks.size >= 6) { ev.target.checked = false; alert(t("cmp_max")); return; }
      if (ev.target.checked) picks.add(e.id); else picks.delete(e.id);
      sessionStorage.setItem(PICK_KEY, JSON.stringify([...picks]));
      compareBar();
    },
  });
  return el("article", { class: "card" },
    el("a", { class: "thumb", href, tabindex: "-1", "aria-hidden": "true" }, e.thumb ? el("img", { src: e.thumb, alt: "", loading: "lazy" }) : null),
    el("div", { class: "body" },
      el("h3", {}, el("a", { href, text: L(e, "title") })),
      el("div", { class: "meta", text: [e.satellites?.join(" + "), e.vei != null ? `VEI ${e.vei}` : null].filter(Boolean).join(" · ") }),
      nums,
      el("div", { class: "foot" },
        el("span", { text: extra.join(" · ") }),
        e.product ? el("span", { class: "flag", text: t("flag_product") }) : null,
        e.not_eruption ? el("span", { class: "flag", text: t("flag_not_eruption") }) : null,
        e.not_fixed ? el("span", { class: "flag", text: t("flag_not_fixed") }) : null,
        e.followed > 0 && "ABC".includes(e.rank) ? el("label", { class: "pick" }, box, t("card_compare")) : null)));
}

function quietRow(e) {
  const when = e.kind === "eruption" ? `${fmt.date(e.date.slice(0, 4))}–${e.ongoing ? t("ongoing") : fmt.date((e.end || "").slice(0, 4))}` : fmt.date(e.date);
  return el("tr", {},
    el("td", {}, rankBadge(e.rank)),
    el("td", {}, el("a", { href: `event.html?id=${encodeURIComponent(e.id)}`, text: e.kind === "eruption" ? L(e, "volcano") : L(e, "title") })),
    el("td", { text: when }),
    el("td", { text: e.vei != null ? `${e.vei}` : "" }),
    el("td", { text: L(e, "reason") }));
}

function compareBar() {
  const bar = document.getElementById("compare-bar");
  bar.hidden = picks.size === 0;
  if (!picks.size) return;
  bar.replaceChildren(el("span", { text: t("cmp_selected", { n: `${picks.size}` }) }),
    el("a", { href: `compare.html?ids=${[...picks].join(",")}`, text: t("cmp_go") }),
    el("button", { type: "button", text: t("cmp_clear"), onclick() { picks.clear(); sessionStorage.removeItem(PICK_KEY); render(); } }));
}

function render() {
  const shown = index.entries.filter(match).sort(sorter());
  document.getElementById("count").textContent = t("count", { n: `${shown.length}`, total: `${index.entries.length}` });
  const list = document.getElementById("list");
  list.replaceChildren();
  for (const rank of ["A", "B", "C"]) {
    const rows = shown.filter((e) => e.rank === rank);
    if (!rows.length) continue;
    list.append(el("div", { class: "rank-head" }, rankBadge(rank), el("h2", { text: t(`rank_${rank}`) }), el("span", { class: "n", text: `${rows.length}` })),
      el("p", { class: "rank-desc", text: t(`rank_${rank}_desc`) }),
      el("div", { class: `cards rank-${rank}` }, rows.map(card)));
  }
  const quiet = shown.filter((e) => e.rank === "N" || e.rank === "X").sort((a, b) => RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank) || sorter()(a, b));
  if (quiet.length) {
    list.append(el("div", { class: "rank-head" }, el("h2", { text: t("quiet_title") }), el("span", { class: "n", text: `${quiet.length}` })),
      el("p", { class: "rank-desc", text: t("rank_NX_desc") }),
      el("div", { class: "panel quiet scroll-x" }, el("table", {},
        el("thead", {}, el("tr", {}, el("th", {}), el("th", { text: t("q_entry") }), el("th", { text: t("q_when") }), el("th", { text: t("q_vei") }), el("th", { text: t("q_reason") }))),
        el("tbody", {}, quiet.map(quietRow)))));
  }
  compareBar();
  drawMarkers(shown);
}

function drawMarkers(shown) {
  if (!map) return;
  layer.clearLayers();
  const groups = new Map();
  for (const e of shown) {
    if (!groups.has(e.gvp_number)) groups.set(e.gvp_number, []);
    groups.get(e.gvp_number).push(e);
  }
  const order = [...groups.values()].sort((a, b) => RANK_ORDER.indexOf(best(b)) - RANK_ORDER.indexOf(best(a)));
  for (const g of order) {
    const rank = best(g), solid = "ABC".includes(rank), e0 = g[0];
    const lon = e0.lon < -25 ? e0.lon + 360 : e0.lon;
    const m = L_.circleMarker([e0.lat, lon], {
      radius: 5 + Math.min(7, Math.sqrt(g.length) * 1.6), weight: 1.5, color: solid ? cssVar("--surface") : cssVar(`--rank-${rank.toLowerCase()}`),
      fillColor: cssVar(`--rank-${rank.toLowerCase()}`), fillOpacity: solid ? 0.95 : 0.12, dashArray: rank === "X" ? "3 3" : null,
    });
    const box = el("div", {}, el("strong", { text: L(e0, "volcano") }), el("span", { class: "muted", text: `  ${t("map_events", { n: `${g.length}` })}` }),
      el("ul", { class: "popup-list" }, g.sort((a, b) => RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank) || b.date.localeCompare(a.date))
        .map((e) => el("li", {}, rankBadge(e.rank), " ", el("a", { href: `event.html?id=${encodeURIComponent(e.id)}`, text: e.kind === "eruption" ? L(e, "title") : fmt.date(e.date) })))));
    m.bindPopup(box, { maxWidth: 320 });
    m.bindTooltip(el("span", { text: L(e0, "volcano") }));
    layer.addLayer(m);
  }
}
function best(g) { return RANK_ORDER.find((r) => g.some((e) => e.rank === r)); }

const L_ = window.L;
async function initMap() {
  map = L_.map("map", { minZoom: 1, maxZoom: 8, zoomSnap: 0.25, worldCopyJump: false, scrollWheelZoom: false, maxBounds: [[-75, -60], [80, 380]], maxBoundsViscosity: 0.8 });
  map.attributionControl.setPrefix(false).addAttribution(t("map_attr"));
  map.fitBounds([[-48, 5], [62, 300]]);
  layer = L_.layerGroup().addTo(map);
  try {
    const land = await getJSON("assets/data/land.json");
    const style = { stroke: true, weight: 0.6, color: cssVar("--axis"), fillColor: cssVar("--land"), fillOpacity: 1, interactive: false };
    const shifted = { type: "Feature", geometry: { type: "MultiPolygon", coordinates: land.geometry.coordinates.map((p) => p.map((r) => r.map(([x, y]) => [x + 360, y]))) } };
    L_.geoJSON(land, { style }).addTo(map);
    L_.geoJSON(shifted, { style }).addTo(map);
    layer.eachLayer((m) => m.bringToFront());
  } catch (e) { /* the map works without the land outline */ }
}

function filters() {
  const regions = Object.entries(index.regions).filter(([k]) => index.entries.some((e) => e.region === k));
  const satNames = [...new Set(index.entries.flatMap(sats))].sort();
  const sel = (key, options, onchange) => el("select", { onchange }, options.map(([v, label]) => el("option", { value: v, text: label, selected: state[key] === v })));
  document.getElementById("filters").replaceChildren(
    el("label", {}, t("f_search"), el("input", { type: "search", placeholder: t("f_search_ph"), oninput(ev) { state.q = ev.target.value.trim(); render(); } })),
    el("label", {}, t("f_region"), sel("region", [["", t("f_all")], ...regions.map(([k, v]) => [k, v[LANG]])], (ev) => { state.region = ev.target.value; render(); })),
    el("label", {}, t("f_sat"), sel("sat", [["", t("f_all")], ...satNames.map((s) => [s, s])], (ev) => { state.sat = ev.target.value; render(); })),
    el("span", { class: "checks", role: "group", "aria-label": t("f_rank") }, RANK_ORDER.map((r) => el("label", { title: t(`rank_${r}`) },
      el("input", { type: "checkbox", checked: true, onchange(ev) { if (ev.target.checked) state.ranks.add(r); else state.ranks.delete(r); render(); } }), rankBadge(r)))),
    el("label", {}, t("f_sort"), sel("sort", [["date", t("sort_date")], ["old", t("sort_old")], ["height", t("sort_height")], ["name", t("sort_name")]], (ev) => { state.sort = ev.target.value; render(); })));
}

(async () => {
  try {
    index = await getJSON("db/index.json");
  } catch (e) {
    document.getElementById("list").replaceChildren(el("p", { class: "muted", text: t("load_failed") }));
    return;
  }
  for (const id of [...picks]) if (!index.entries.some((e) => e.id === id)) picks.delete(id);
  const c = index.counts, solved = index.entries.filter((e) => e.kind === "event" && e.solved).length;
  const tile = (value, label, rank) => el("div", { class: "tile" }, el("div", { class: "value" }, rank ? rankBadge(rank) : null, rank ? " " : null, `${value}`), el("div", { class: "label", text: label }));
  document.getElementById("tiles").replaceChildren(
    tile(solved, t("tile_events")), tile(c.A, t("rank_A"), "A"), tile(c.B, t("rank_B"), "B"), tile(c.C, t("rank_C"), "C"),
    tile(index.listed ?? "", t("tile_listed")), tile(c.N + c.X, t("tile_without")));
  document.getElementById("map-legend").replaceChildren(...RANK_ORDER.map((r) => el("span", {},
    el("span", { class: "dot", style: `background:${"ABC".includes(r) ? `var(--rank-${r.toLowerCase()})` : "transparent"};box-shadow:0 0 0 1.5px var(--rank-${r.toLowerCase()})` }), `${r}: ${t(`rank_${r}`)}`)));
  filters();
  await initMap();
  render();
})();
