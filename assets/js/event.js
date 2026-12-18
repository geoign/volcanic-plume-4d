// The page of one event (a solved series), of one eruption of Volcanoes of the World, or of an event on hold.
import { LANG, L, t, addStrings, el, fmt, getJSON, chrome, rankBadge, setTitle, slotMs, citation, heavy, SITE_URL } from "./common.js";
import { lineChart, Sync } from "./charts.js";
import { mountViewer } from "./viewer.js";

// Citation of the version of Volcanoes of the World in db/gvp_eruptions.csv (keep in step with tools/build_gvp.py).
const GVP_CITATION = "Global Volcanism Program, 2026. [Database] Volcanoes of the World (v. 5.4.1; 15 Nov 2026). Distributed by Smithsonian Institution, compiled by Venzke, E.";

addStrings({
  crumb: { en: "Eruptions", ja: "噴火一覧" },
  not_found: { en: "There is no entry with this name.", ja: "この名前の項目はありません。" },
  h_rank: { en: "Rank", ja: "ランク" },
  h_summary: { en: "What was found", ja: "わかったこと" },
  h_vis: { en: "Visible band", ja: "可視バンド" },
  h_caveats: { en: "Limits of this result", ja: "この結果の限界" },
  h_check: { en: "Open questions", ja: "残る疑問" },
  h_viewer: { en: "Cloud-top heights, slot by slot", ja: "観測枠ごとの雲頂高度" },
  h_charts: { en: "Time series", ja: "時系列" },
  h_figures: { en: "Figures", ja: "図" },
  h_downloads: { en: "Data", ja: "データ" },
  h_facts: { en: "Facts", ja: "基本情報" },
  h_cite: { en: "Sources and citation", ja: "出典と引用" },
  tile_ref: { en: "at the reference slot, {t}", ja: "基準時刻 {t} の値" },
  tile_area: { en: "Area of the followed cloud", ja: "追跡した雲の面積" },
  tile_bt: { en: "Coldest pixel", ja: "最低輝度温度" },
  tile_reported_sub: { en: "cloud-top height in reports", ja: "報告されている雲頂高度" },
  tile_tropo_sub_reanalysis: { en: "NCEP/NCAR reanalysis", ja: "NCEP/NCAR 再解析" },
  tile_tropo_sub_radiosonde: { en: "radiosonde", ja: "ラジオゾンデ" },
  outline_note: {
    en: "The numbers below belong to the followed outline, which is not the eruption cloud in this event. Read the text for the eruption cloud.",
    ja: "以下の数値は追跡した輪郭のもので、この噴火では輪郭は噴煙ではありません。噴煙については本文を読んでください。",
  },
  f_volcano: { en: "Volcano", ja: "火山" },
  f_gvp_no: { en: "GVP volcano number {n}", ja: "GVP 火山番号 {n}" },
  f_vent: { en: "Vent", ja: "火口" },
  f_onset: { en: "Onset", ja: "噴火開始" },
  f_sats: { en: "Satellites", ja: "衛星" },
  f_bands: { en: "bands {b}", ja: "バンド {b}" },
  f_slots: { en: "Slots", ja: "観測枠" },
  f_slots_v: { en: "{solved} shown here ({a} to {b}){total}; the cloud is followed in {followed}", ja: "{solved} 枠を掲載 ({a} 〜 {b}){total}。雲を追跡できたのは {followed} 枠" },
  f_slots_total: { en: ", of {n} solved", ja: "、解析したのは {n} 枠" },
  f_ref: { en: "Reference slot", ja: "基準時刻" },
  f_ref_v: { en: "{t} (scan at the vent {s} UTC)", ja: "{t} (火口の走査は {s} UTC)" },
  f_tie: { en: "Height tied to", ja: "高度の基準" },
  tie_land: { en: "cloud-free land, slot by slot", ja: "雲のない陸地 (観測枠ごと)" },
  tie_sea: { en: "cloud-free sea, slot by slot", ja: "雲のない海 (観測枠ごと)" },
  tie_coast: { en: "the sea near the coast, slot by slot", ja: "海岸近くの海 (観測枠ごと)" },
  tie_auto: { en: "cloud-free land or sea near the coast, slot by slot", ja: "雲のない陸地または海岸近くの海 (観測枠ごと)" },
  tie_cloud: { en: "thunderstorm anvils around, at the height of their temperature", ja: "周囲のかなとこ雲 (その温度に対応する高度)" },
  tie_none: { en: "no surface offset applied", ja: "地表による補正なし" },
  f_gvp: { en: "Eruption (GVP)", ja: "噴火 (GVP)" },
  f_gvp_v: { en: "VEI {vei}, {a} to {b}", ja: "VEI {vei}、{a} 〜 {b}" },
  vei_none: { en: "not assigned", ja: "未付与" },
  f_reported: { en: "Reported height", ja: "報告されている高度" },
  f_tropo: { en: "Tropopause", ja: "圏界面" },
  present: { en: "the present", ja: "継続中" },
  ch_height: { en: "Height of the followed cloud", ja: "追跡した雲の高度" },
  ch_height_sub: { en: "stereo cloud-top height above sea level, percentiles over the nodes of the cloud", ja: "海抜のステレオ雲頂高度。雲の節点のパーセンタイル" },
  ch_area: { en: "Area of the followed cloud", ja: "追跡した雲の面積" },
  ch_bt: { en: "Brightness temperature of the cloud", ja: "雲の輝度温度" },
  ch_bt_min: { en: "Coldest pixel", ja: "最も冷たい画素" },
  ch_bt_med: { en: "Median", ja: "中央値" },
  ch_dist: { en: "Distance of the cloud centre from the vent", ja: "雲の中心の火口からの距離" },
  ch_cold: { en: "Coldest tenth of the cloud: stereo against temperature", ja: "雲の最も冷たい 1 割: ステレオと温度の比較" },
  ch_cold_stereo: { en: "Stereo height", ja: "ステレオ高度" },
  ch_cold_temp: { en: "Height of its temperature", ja: "その温度に対応する高度" },
  ch_vis: { en: "Visible band (0.5 km): height of the followed cloud", ja: "可視バンド (0.5 km): 追跡した雲の高度" },
  ch_ref: { en: "reference", ja: "基準時刻" },
  ch_onset: { en: "onset", ja: "噴火開始" },
  chart_table: { en: "Show as a table", ja: "表で見る" },
  chart_time: { en: "Slot (UTC)", ja: "観測枠 (UTC)" },
  chart_hours: { en: "Time", ja: "時間" },
  chart_empty: { en: "No values.", ja: "値がありません。" },
  band_reported: { en: "Reported range", ja: "報告値の範囲" },
  viewer_map: { en: "Map", ja: "地図" },
  viewer_3d: { en: "3-D", ja: "3D" },
  viewer_view: { en: "View", ja: "表示" },
  viewer_all_nodes: { en: "All solved nodes", ja: "解けた節点をすべて表示" },
  viewer_bt: { en: "Infrared image behind", ja: "赤外画像を背景に表示" },
  viewer_exaggeration: { en: "Vertical exaggeration", ja: "高さの強調" },
  viewer_scale: { en: "Height", ja: "高度" },
  viewer_time: { en: "Slot", ja: "観測枠" },
  viewer_play: { en: "Play", ja: "再生" },
  viewer_pause: { en: "Pause", ja: "一時停止" },
  viewer_prev: { en: "Previous slot", ja: "前の枠" },
  viewer_next: { en: "Next slot", ja: "次の枠" },
  viewer_map_label: { en: "Map of the cloud-top heights", ja: "雲頂高度の地図" },
  viewer_followed: { en: "followed cloud", ja: "追跡した雲" },
  viewer_slot_info: { en: "Slot {n} of {total}", ja: "{total} 枠中 {n} 枠目" },
  viewer_followed_nodes: { en: "{n} nodes in the followed cloud", ja: "追跡した雲は {n} 節点" },
  viewer_no_cloud: { en: "no followed cloud", ja: "追跡した雲なし" },
  viewer_offset: { en: "surface offset {v} km", ja: "地表による補正 {v} km" },
  viewer_failed: { en: "This slot could not be loaded.", ja: "この枠を読み込めませんでした。" },
  viewer_no_webgl: { en: "The 3-D view needs WebGL, which this browser does not offer.", ja: "3D 表示には WebGL が必要ですが、このブラウザでは使えません。" },
  viewer_caption: {
    en: "Colours: stereo height of every node where the two images matched. Black line: the cloud followed from the vent. Triangle: the vent. Drag to move; after a click on the map, scroll to zoom; double-click to reset.",
    ja: "色は 2 枚の画像の対応が取れた節点のステレオ高度、黒い線は火口から追跡した雲、三角は火口です。ドラッグで移動、地図をクリックしたあとのスクロールで拡大縮小、ダブルクリックで元に戻ります。",
  },
  viewer_caption_bt: { en: " Grey: 10 µm image of the reference satellite (cold is bright).", ja: " 灰色は基準衛星の 10 µm 画像 (冷たいほど明るい) です。" },
  viewer_caption_nobt: {
    en: " The viewer has no satellite image for this pair: Meteosat image data are not redistributed here.",
    ja: " この組では、ビューアに衛星画像を表示していません (Meteosat の画像データは再配布しないため)。",
  },
  fig_maps: { en: "Height maps of selected slots (drawn for this site).", ja: "選んだ観測枠の高度の地図 (このサイト用に作図)。" },
  fig_project: { en: "Figure of the analysis.", ja: "解析時の図。" },
  fig_project_met: {
    en: "Figure of the analysis. Grey: 10 µm image of the reference satellite, a Meteosat (EUMETSAT).",
    ja: "解析時の図。灰色は基準衛星 Meteosat (EUMETSAT) の 10 µm 画像です。",
  },
  fig_vent: { en: "Cloud over the vent and in a ring around it, slot by slot.", ja: "火口上とその周りの環状の範囲の雲 (観測枠ごと)。" },
  fig_vis: { en: "Visible-band solution (0.5 km).", ja: "可視バンドの解 (0.5 km)。" },
  dl_file: { en: "File", ja: "ファイル" },
  dl_what: { en: "Contents", ja: "内容" },
  dl_size: { en: "Size", ja: "サイズ" },
  dl_track: { en: "Time series of the followed cloud (CSV)", ja: "追跡した雲の時系列 (CSV)" },
  dl_outline: { en: "Outlines of the followed cloud, one per slot (GeoPackage)", ja: "追跡した雲の輪郭、観測枠ごと (GeoPackage)" },
  dl_cog: { en: "Height maps, one GeoTIFF per slot (km above sea level; cloud-optimised)", ja: "高度の地図、観測枠ごとの GeoTIFF (海抜 km、クラウド最適化)" },
  dl_cog_list: { en: "list of {n} URLs", ja: "{n} 件の URL の一覧" },
  dl_cog_show: { en: "Show the {n} files", ja: "{n} 個のファイルを表示" },
  dl_netcdf: { en: "Product (NetCDF)", ja: "プロダクト (NetCDF)" },
  dl_table: { en: "Table (CSV)", ja: "表 (CSV)" },
  dl_video: { en: "Animation (MP4)", ja: "アニメーション (MP4)" },
  dl_viewer: { en: "Stand-alone 3-D viewer (HTML)", ja: "単体の 3D ビューア (HTML)" },
  dl_licence: {
    en: "These files are results of this work, under CC BY 4.0. Name the satellite data as below when you use them.",
    ja: "これらのファイルは本研究の成果で、CC BY 4.0 で提供します。利用するときは下記のとおり衛星データの出典を示してください。",
  },
  cite_page: { en: "This page", ja: "このページ" },
  coast_credit: { en: "Coastline: GSHHG (Wessel and Smith, 1996).", ja: "海岸線: GSHHG (Wessel and Smith, 1996)。" },
  gvp_credit: {
    en: `Eruption dates and VEI: ${GVP_CITATION}`,
    ja: `噴火の期間と VEI: ${GVP_CITATION}`,
  },
  e_solved: { en: "Solved events of this eruption", ja: "この噴火で解いたイベント" },
  e_survey: { en: "Explosive events in the survey", ja: "調査にある爆発的噴火" },
  e_survey_lead: {
    en: "Explosive events inside this eruption from the survey of the project (advisories and bulletins: the events reported at 9 km or more, and every event of some volcanoes), and the pair of geostationary imagers that saw each.",
    ja: "この噴火の期間にある爆発的噴火 (本研究の調査による。火山灰情報と報告書から、雲頂 9 km 以上と報告されたものと、一部の火山のすべての噴火) と、それを見ていた静止衛星の組です。",
  },
  e_none: { en: "The survey lists no explosive event for this eruption.", ja: "調査には、この噴火の爆発的噴火はありません。" },
  c_event: { en: "Event", ja: "イベント" },
  c_onset: { en: "Onset (UTC)", ja: "開始 (UTC)" },
  c_reported: { en: "Reported (km)", ja: "報告値 (km)" },
  c_class: { en: "Pair", ja: "衛星の組" },
  c_sigma: { en: "Random error of the infrared stereo (km)", ja: "赤外ステレオの偶然誤差 (km)" },
  class_good: { en: "good", ja: "良い" },
  class_oblique: { en: "oblique view", ja: "斜めから" },
  class_weak: { en: "expected error above 2 km", ja: "見込みの誤差が 2 km 超" },
  class_limb: { en: "near the limb", ja: "縁に近い" },
  class_account: { en: "not readable by this project today", ja: "本研究では現在読めない" },
  class_account_held: { en: "readable with the project's KMA account, daily quota", ja: "本研究の KMA のアカウントで取得可、1 日の上限あり" },
  class_none: { en: "no pair", ja: "組なし" },
  hold_note: { en: "This event is being worked on; its page will be filled when the analysis is done.", ja: "この噴火は解析中です。解析が済みしだいページを埋めます。" },
});
chrome("catalogue");

const page = document.getElementById("page");
const id = new URLSearchParams(location.search).get("id") || "";

function rankPanel(d) {
  if (!d.rank) return null;
  return el("div", { class: "panel" }, el("div", { class: "rank-line" }, rankBadge(d.rank),
    el("div", {}, el("strong", { text: t(`rank_${d.rank}`) }), el("div", { text: L(d, "rank_reason") ?? L(d, "reason") ?? "" }),
      d.review ? el("div", { class: "muted small", text: t(`review_${d.review}`) }) : null)));
}
function tile(label, value, unit, sub) {
  return el("div", { class: "tile" }, el("div", { class: "label", text: label }),
    el("div", { class: "value" }, value, unit ? el("span", { class: "unit", text: unit }) : null), sub ? el("div", { class: "sub", text: sub }) : null);
}
function tropoSource(tp) {
  if (!tp?.source) return null;
  const kind = ["reanalysis", "radiosonde"].includes(tp.source) ? t(`tile_tropo_sub_${tp.source}`) : tp.source;
  return tp.station ? `${kind} ${tp.station}` : kind;
}
function gvpLink(n) { return `https://volcano.si.edu/volcano.cfm?vn=${n}`; }
function period(g) { return `${fmt.date(g.start)} – ${g.ongoing ? t("present") : fmt.date(g.end)}`; }
function crumbs(title) { return el("div", { class: "crumbs" }, el("a", { href: "index.html", text: t("crumb") }), " / ", title); }
function sourcesBlock(d) {
  const url = `${SITE_URL}event.html?id=${encodeURIComponent(d.id)}`;
  return [el("h2", { text: t("h_cite") }),
    d.attribution_en ? el("p", { class: "attribution", text: `${L(d, "attribution")} ${t("coast_credit")}` }) : null,
    el("p", { class: "attribution", text: t("gvp_credit") + " " }, el("a", { href: "about.html#sources", text: t("nav_about") })),
    el("div", { class: "cite" }, el("div", { text: citation() }), el("div", { class: "muted", text: `${t("cite_page")}: ${url}` }))];
}

async function eventPage(d) {
  setTitle(L(d, "title"));
  const ref = d.reference, f = d.flags || {}, s = d.series || {}, x = (s.slot || []).map(slotMs);
  const out = [crumbs(L(d.volcano, "name")),
    el("div", { class: "title-row" }, el("h1", { text: L(d, "title") }), rankBadge(d.rank),
      el("span", { class: "flag", text: t(d.product ? "flag_product" : "flag_trial") }),
      f.not_eruption ? el("span", { class: "flag", text: t("flag_not_eruption") }) : null,
      f.not_fixed ? el("span", { class: "flag", text: t("flag_not_fixed") }) : null),
    el("p", { class: "subtitle", text: [d.pair.satellites.join(" + "), L(d, "onset")].filter(Boolean).join(" · ") }),
    rankPanel(d)];

  // Headline numbers
  const tiles = [];
  if (ref && ref.h_p50 != null) {
    const at = t("tile_ref", { t: fmt.slot(ref.slot, false) });
    tiles.push(tile(t("median"), fmt.num(ref.h_p50), "km", at), tile(t("p90"), fmt.num(ref.h_p90), "km", at), tile(t("p99"), fmt.num(ref.h_p99), "km", at));
    if (ref.area_km2 != null) tiles.push(tile(t("tile_area"), fmt.int(ref.area_km2), "km²", at));
    if (ref.bt_min_K != null) tiles.push(tile(t("tile_bt"), fmt.num(ref.bt_min_K), "K", at));
  }
  if (d.reported) tiles.push(tile(t("reported"), fmt.range(d.reported), "km", t("tile_reported_sub")));
  if (d.tropopause?.km != null) tiles.push(tile(t("tropopause"), fmt.num(d.tropopause.km), "km", tropoSource(d.tropopause)));
  if (tiles.length) {
    if (f.not_eruption && ref) out.push(el("p", { class: "beta-note", text: t("outline_note") }));
    out.push(el("div", { class: "tiles" }, tiles));
  }

  // Text
  const text = el("div", { class: "panel" });
  if (L(d, "summary")) text.append(el("h2", { style: "margin-top:0", text: t("h_summary") }), el("p", { text: L(d, "summary") }));
  if (L(d, "vis")) text.append(el("h3", { text: t("h_vis") }), el("p", { text: L(d, "vis") }));
  const cav = L(d, "caveats") || [];
  if (cav.length) text.append(el("h3", { text: t("h_caveats") }), el("ul", { class: "plain" }, cav.map((c) => el("li", { text: c }))));
  const chk = L(d, "check") || [];
  if (chk.length) text.append(el("div", { class: "checklist" }, el("h3", { text: t("h_check") }), el("ul", { class: "plain" }, chk.map((c) => el("li", { text: c })))));
  if (text.childNodes.length) out.push(text);

  // Viewer
  const sync = new Sync();
  let viewerHost = null;
  if (d.frames) {
    viewerHost = el("div", {});
    out.push(el("h2", { text: t("h_viewer") }), viewerHost);
  }

  // Charts
  const charts = el("div", { class: "charts" });
  const pts = (key) => (s[key] || []).map((v, i) => [x[i], v]);
  const marks = [];
  if (ref) marks.push({ x: slotMs(ref.slot), name: t("ch_ref") });
  const hostOf = (wide) => { const h = el("figure", { class: wide ? "wide" : "" }); charts.append(h); return h; };
  const todo = [];
  if (s.h_p50) {
    todo.push(() => lineChart(hostOf(true), {
      title: t("ch_height"), sub: t("ch_height_sub"), unit: "km", xKind: "utc", height: 280, sync, marks,
      series: [{ name: t("p99"), color: "--ord-3", pts: pts("h_p99") }, { name: t("p90"), color: "--ord-2", pts: pts("h_p90") }, { name: t("median"), color: "--ord-1", pts: pts("h_p50") }],
      bands: d.reported ? [{ y0: d.reported[0], y1: d.reported[1], name: `${t("band_reported")} (${fmt.range(d.reported)} km)` }] : [],
      rules: d.tropopause?.km != null ? [{ y: d.tropopause.km, name: `${t("tropopause")} (${fmt.num(d.tropopause.km)} km)` }] : [],
    }));
  }
  if (s.h_cold && s.h_temp) {
    todo.push(() => lineChart(hostOf(false), {
      title: t("ch_cold"), unit: "km", xKind: "utc", sync,
      series: [{ name: t("ch_cold_stereo"), color: "--series-1", pts: pts("h_cold") }, { name: t("ch_cold_temp"), color: "--series-2", pts: pts("h_temp") }],
    }));
  }
  if (s.area) todo.push(() => lineChart(hostOf(false), { title: t("ch_area"), unit: "km²", digits: 0, xKind: "utc", sync, yMin: 0, series: [{ name: t("ch_area"), color: "--series-1", pts: pts("area").map((p) => [p[0], p[1] || null]) }] }));
  if (s.bt_min) {
    todo.push(() => lineChart(hostOf(false), {
      title: t("ch_bt"), unit: "K", xKind: "utc", sync,
      series: [{ name: t("ch_bt_min"), color: "--series-1", pts: pts("bt_min") }, ...(s.bt_med ? [{ name: t("ch_bt_med"), color: "--series-2", pts: pts("bt_med") }] : [])],
    }));
  }
  if (s.centre_km) todo.push(() => lineChart(hostOf(false), { title: t("ch_dist"), unit: "km", digits: 0, xKind: "utc", sync, yMin: 0, series: [{ name: t("ch_dist"), color: "--series-1", pts: pts("centre_km") }] }));
  if (d.vis?.slot?.length && d.vis.h_p50.some((v) => v != null)) {
    const vx = d.vis.slot.map(slotMs), vp = (key) => d.vis[key].map((v, i) => [vx[i], v]);
    todo.push(() => lineChart(hostOf(!s.h_p50), {
      title: t("ch_vis"), unit: "km", xKind: "utc", height: s.h_p50 ? 230 : 280,
      series: [{ name: t("p99"), color: "--ord-3", pts: vp("h_p99") }, { name: t("p90"), color: "--ord-2", pts: vp("h_p90") }, { name: t("median"), color: "--ord-1", pts: vp("h_p50") }],
      bands: d.reported ? [{ y0: d.reported[0], y1: d.reported[1], name: `${t("band_reported")} (${fmt.range(d.reported)} km)` }] : [],
    }));
  }
  if (todo.length) out.push(el("h2", { text: t("h_charts") }), el("div", { class: "panel" }, charts));

  // Figures
  if (d.figures?.length) {
    out.push(el("h2", { text: t("h_figures") }), el("div", { class: "figures" }, d.figures.map((g) => el("figure", {},
      el("a", { href: heavy(g.url), target: "_blank", rel: "noopener" }, el("img", { src: heavy(g.url), alt: t(`fig_${g.kind}`), loading: "lazy" })),
      el("figcaption", { text: g.kind === "project" && d.pair?.reference_is_meteosat ? `${t("fig_project_met")} ${L(d, "attribution")}` : t(`fig_${g.kind}`) })))));
  }

  // Downloads
  if (d.files?.length) {
    const rows = d.files.map((g) => {
      if (g.kind === "cog") {
        return el("tr", {}, el("td", {}, el("a", { href: heavy(g.url), text: t("dl_cog_list", { n: `${g.count}` }) }),
          el("details", {}, el("summary", { text: t("dl_cog_show", { n: `${g.count}` }) }),
            el("ul", { class: "filelist" }, g.names.map((n) => el("li", {}, el("a", { href: heavy(g.base + n), text: n })))))),
          el("td", { text: t("dl_cog") }), el("td", { class: "size", text: fmt.bytes(g.bytes) }));
      }
      const name = g.name || g.url.split("/").pop();
      return el("tr", {}, el("td", {}, el("a", { href: heavy(g.url), text: name })), el("td", { text: t(`dl_${g.kind}`) }), el("td", { class: "size", text: fmt.bytes(g.bytes) }));
    });
    out.push(el("h2", { text: t("h_downloads") }), el("div", { class: "panel scroll-x" },
      el("table", { class: "downloads" }, el("thead", {}, el("tr", {}, el("th", { text: t("dl_file") }), el("th", { text: t("dl_what") }), el("th", { text: t("dl_size") }))), el("tbody", {}, rows)),
      el("p", { class: "small muted", text: t("dl_licence") })));
  }

  // Facts
  const facts = el("dl", { class: "facts" });
  const fact = (k, ...v) => facts.append(el("dt", { text: k }), el("dd", {}, ...v));
  fact(t("f_volcano"), L(d.volcano, "name"), " (", el("a", { href: gvpLink(d.volcano.gvp_number), rel: "noopener", text: t("f_gvp_no", { n: `${d.volcano.gvp_number}` }) }), ")");
  fact(t("f_vent"), fmt.lonlat(d.vent[0], d.vent[1]));
  if (L(d, "onset")) fact(t("f_onset"), L(d, "onset"));
  fact(t("f_sats"), `${d.pair.sources ? (LANG === "ja" ? d.pair.sources_ja : d.pair.sources) : d.pair.satellites.join(" + ")}${d.pair.bands ? " · " + t("f_bands", { b: d.pair.bands }) : ""}`);
  if (d.slots?.solved) fact(t("f_slots"), t("f_slots_v", { solved: `${d.slots.solved}`, a: fmt.slot(d.slots.start), b: fmt.slot(d.slots.end), followed: `${d.slots.followed}`,
    total: d.slots.total && d.slots.total > d.slots.solved ? t("f_slots_total", { n: `${d.slots.total}` }) : "" }));
  if (ref) fact(t("f_ref"), ref.scan ? t("f_ref_v", { t: fmt.slot(ref.slot), s: ref.scan.slice(0, 5) }) : fmt.slot(ref.slot));
  if (d.slots?.solved && !d.product) fact(t("f_tie"), t(`tie_${f.tie || "none"}`));
  if (d.reported) fact(t("f_reported"), `${fmt.range(d.reported)} km${L(d, "reported") ? " (" + L(d, "reported") + ")" : ""}`);
  if (d.tropopause?.km != null) fact(t("f_tropo"), `${fmt.num(d.tropopause.km, 2)} km${tropoSource(d.tropopause) ? " (" + tropoSource(d.tropopause) + ")" : ""}`);
  if (d.gvp) fact(t("f_gvp"), d.gvp.listed ? el("a", { href: `event.html?id=gvp_${d.gvp.eruption}`, text: t("f_gvp_v", { vei: d.gvp.vei ?? t("vei_none"), a: fmt.date(d.gvp.start), b: d.gvp.ongoing ? t("present") : fmt.date(d.gvp.end) }) })
    : t("f_gvp_v", { vei: d.gvp.vei ?? t("vei_none"), a: fmt.date(d.gvp.start), b: d.gvp.ongoing ? t("present") : fmt.date(d.gvp.end) }));
  out.push(el("h2", { text: t("h_facts") }), el("div", { class: "panel" }, facts), ...sourcesBlock(d));

  page.replaceChildren(...out.filter(Boolean));
  for (const run of todo) run();
  if (viewerHost) {
    const cap = t("viewer_caption") + (d.frames.layers.includes("bt") ? t("viewer_caption_bt") : d.pair.reference_is_meteosat ? t("viewer_caption_nobt") : "") + ` ${L(d, "attribution")} ${t("coast_credit")}`;
    mountViewer(viewerHost, d, { caption: cap, onTime(iso) { sync.show(slotMs(iso), null); } }).catch(() => { viewerHost.replaceChildren(el("p", { class: "muted", text: t("viewer_failed") })); });
  }
}

async function eruptionPage(d) {
  setTitle(L(d, "title"));
  const out = [crumbs(L(d.volcano, "name")), el("div", { class: "title-row" }, el("h1", { text: L(d, "title") }), d.rank ? rankBadge(d.rank) : null), rankPanel(d)];
  if (d.events.length) {
    let index = null;
    try { index = await getJSON("db/index.json"); } catch (e) { /* the links still work */ }
    out.push(el("h2", { text: t("e_solved") }), el("ul", { class: "plain" }, d.events.map((eid) => {
      const e = index?.entries.find((r) => r.id === eid);
      return el("li", {}, e ? rankBadge(e.rank) : null, " ", el("a", { href: `event.html?id=${encodeURIComponent(eid)}`, text: e ? L(e, "title") : eid }), e ? el("span", { class: "muted", text: `  ${L(e, "reason")}` }) : null);
    })));
  }
  const facts = el("dl", { class: "facts" });
  const fact = (k, ...v) => facts.append(el("dt", { text: k }), el("dd", {}, ...v));
  fact(t("f_volcano"), L(d.volcano, "name"), " (", el("a", { href: gvpLink(d.volcano.gvp_number), rel: "noopener", text: t("f_gvp_no", { n: `${d.volcano.gvp_number}` }) }), ")");
  fact(t("f_vent"), fmt.lonlat(d.vent[0], d.vent[1]));
  fact(t("f_gvp"), t("f_gvp_v", { vei: d.gvp.vei ?? t("vei_none"), a: fmt.date(d.gvp.start), b: d.gvp.ongoing ? t("present") : fmt.date(d.gvp.end) }));
  out.push(el("h2", { text: t("h_facts") }), el("div", { class: "panel" }, facts));
  out.push(el("h2", { text: t("e_survey") }), el("p", { class: "lead", text: t("e_survey_lead") }));
  if (d.candidates.length) {
    out.push(el("div", { class: "panel scroll-x" }, el("table", { class: "cmp-table" },
      el("thead", {}, el("tr", {}, [t("c_event"), t("c_onset"), t("c_reported"), t("c_class"), t("c_sigma")].map((h) => el("th", { text: h })))),
      el("tbody", {}, d.candidates.map((c) => el("tr", {},
        el("td", {}, d.events.includes(c.event) ? el("a", { href: `event.html?id=${encodeURIComponent(c.event)}`, text: c.event }) : c.event),
        el("td", { class: "n", text: c.onset_utc.replace("T", " ") }), el("td", { class: "n", text: c.reported_km }),
        el("td", { text: c.pair ? `${c.pair} (${t(`class_${c.class}`)})` : c.best_of_all ? `${c.best_of_all.split(" (")[0]} (${t(d.code === "account_held" && c.best_of_all.includes("account (KMA)") ? "class_account_held" : "class_account")})` : t("class_none") }),
        el("td", { class: "n", text: c.sigma_ir_km || (c.best_of_all.match(/, ([\d.]+) km;/) || [])[1] || "" })))))));
  } else out.push(el("p", { class: "muted", text: t("e_none") }));
  out.push(...sourcesBlock(d));
  page.replaceChildren(...out.filter(Boolean));
}

function holdPage(d) {
  setTitle(L(d, "title"));
  page.replaceChildren(crumbs(L(d, "volcano")), el("div", { class: "title-row" }, el("h1", { text: L(d, "title") }), rankBadge(d.rank)), rankPanel(d),
    el("p", { class: "muted", text: t("hold_note") }));
}

(async () => {
  if (!/^[\w-]+$/.test(id)) { page.replaceChildren(el("p", { text: t("not_found") })); return; }
  let d;
  try { d = await getJSON(`db/events/${id}.json`); } catch (e) { page.replaceChildren(el("p", { text: t("not_found") })); return; }
  if (d.kind === "eruption") await eruptionPage(d);
  else if (d.hold) holdPage(d);
  else await eventPage(d);
})();
