// Shared parts of every page: language, header and footer, small helpers.

export const SITE_URL = "https://geoign.github.io/volcanic-plume-4d/";
export const REPO_URL = "https://github.com/geoign/volcanic-plume-4d";
export const AUTHOR = { en: "Fumihiko Ikegami", ja: "池上郁彦" };
export const YEAR = 2026;

function detectLang() {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "ja" || q === "en") {
    try { localStorage.setItem("vp4d-lang", q); } catch (e) { /* private mode */ }
    return q;
  }
  try {
    const s = localStorage.getItem("vp4d-lang");
    if (s === "ja" || s === "en") return s;
  } catch (e) { /* private mode */ }
  return (navigator.language || "en").toLowerCase().startsWith("ja") ? "ja" : "en";
}
export const LANG = detectLang();
document.documentElement.lang = LANG;

const STR = {
  site: { en: "VolcanicPlume4D", ja: "VolcanicPlume4D" },
  tagline: { en: "Eruption cloud heights from geostationary stereo", ja: "静止気象衛星のステレオ視による噴煙の高度" },
  beta: { en: "Beta", ja: "ベータ版" },
  beta_note: {
    en: "This site is a beta and changes often: its pages, data files and ranks may change without notice. The author has checked every solved event by eye and set its rank; most events are still trial solves.",
    ja: "このサイトはベータ版で、頻繁に変更しています。ページ、データファイル、ランクは予告なく変わることがあります。解いた噴火はすべて作成者が目で確認してランクを付けましたが、大半の噴火は試し解きの段階です。",
  },
  nav_catalogue: { en: "Eruptions", ja: "噴火一覧" },
  nav_compare: { en: "Compare", ja: "比較" },
  nav_about: { en: "About and sources", ja: "概要と出典" },
  other_lang: { en: "日本語", ja: "English" },
  footer_cite: { en: "Cite as", ja: "引用" },
  footer_licence: {
    en: "Data of this work: CC BY 4.0. Code: MIT. Satellite data belong to their agencies; see the sources.",
    ja: "本研究のデータは CC BY 4.0、コードは MIT ライセンスです。衛星データの権利は各機関にあります (出典を参照)。",
  },
  footer_not_official: {
    en: "Derived in this work from data of JMA, NOAA, KMA and EUMETSAT; not an official product of any of these agencies. Not for aviation or hazard decisions.",
    ja: "本研究で気象庁 (JMA)、NOAA、韓国気象庁 (KMA)、EUMETSAT のデータから導出したもので、これらの機関の公式プロダクトではありません。航空や防災の判断には使えません。",
  },
  rank_A: { en: "Validly analysed", ja: "妥当に解析できた" },
  rank_B: { en: "Partly analysed", ja: "ある程度解析できた" },
  rank_C: { en: "For reference only", ja: "参考程度" },
  rank_N: { en: "Not attempted yet", ja: "未解析" },
  rank_X: { en: "Could not be analysed", ja: "解析できなかった" },
  rank_A_desc: {
    en: "The eruption cloud is followed from the vent, and its height agrees with an independent measure (the ground, the cloud temperature, another band or a published value).",
    ja: "噴煙を火口から追跡でき、その高度が独立な指標 (地表、雲の温度、別のバンド、公表値) と合うもの。",
  },
  rank_B_desc: {
    en: "A height of the eruption cloud was obtained, with a stated limit: part of the cloud, a level known to 1 km or worse, or a lower limit.",
    ja: "噴煙の高度は得られたが、はっきりした制約があるもの (雲の一部だけ、精度が 1 km かそれより粗い、下限値である、など)。",
  },
  rank_C_desc: {
    en: "Numbers exist, but the eruption cloud is barely seen in them, or an open question remains whether they describe it. Use them for reference only.",
    ja: "数値はあるが、噴煙がわずかにしか捉えられていないか、それが噴煙のものかに疑問が残るもの。参考程度に見てください。",
  },
  rank_NX_desc: {
    en: "Eruptions of VEI 3 or more since July 2015 in Volcanoes of the World (Global Volcanism Program) without a result here, and solved events in which no eruption cloud could be measured. Each has a page with the reason.",
    ja: "Volcanoes of the World (Global Volcanism Program) にある 2015 年 7 月以降の VEI 3 以上の噴火のうち結果のないものと、解いても噴煙を測れなかった噴火です。それぞれのページに理由があります。",
  },
  review_automatic: { en: "Rank assigned from the analysis notes; not yet checked by eye.", ja: "解析の記録から付けたランクです。目視での確認はまだです。" },
  review_human: { en: "Rank set after a check by eye.", ja: "目視で確認して付けたランクです。" },
  flag_not_eruption: { en: "† outline is not the eruption cloud", ja: "† 輪郭は噴煙ではない" },
  flag_not_fixed: { en: "‡ level not fixed to 1 km", ja: "‡ 高度の確かさは 1 km より粗い" },
  flag_product: { en: "Finished product", ja: "完成版プロダクト" },
  flag_trial: { en: "Trial solve", ja: "試し解き" },
  flag_vis: { en: "Visible band too", ja: "可視バンドあり" },
  loading: { en: "Loading…", ja: "読み込み中…" },
  load_failed: { en: "The data could not be loaded.", ja: "データを読み込めませんでした。" },
  km: { en: "km", ja: "km" },
  utc: { en: "UTC", ja: "UTC" },
  median: { en: "Median", ja: "中央値" },
  p90: { en: "90th percentile", ja: "90 パーセンタイル" },
  p99: { en: "99th percentile", ja: "99 パーセンタイル" },
  tropopause: { en: "Tropopause", ja: "圏界面" },
  reported: { en: "Reported", ja: "報告値" },
  none: { en: "–", ja: "–" },
};

export function t(key, vars) {
  const e = STR[key];
  let s = e ? e[LANG] ?? e.en : key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}
export function addStrings(more) { Object.assign(STR, more); }
addStrings({
  chart_empty: { en: "No values.", ja: "値がありません。" },
  chart_table: { en: "Show as a table", ja: "表で見る" },
  chart_time: { en: "Slot (UTC)", ja: "観測枠 (UTC)" },
  chart_hours: { en: "Hours", ja: "経過時間 (時)" },
  range_legend_stereo: { en: "Stereo height: median to 99th percentile at the reference slot", ja: "ステレオ高度: 基準時刻の中央値から 99 パーセンタイル" },
  range_legend_reported: { en: "Reported range", ja: "報告値の範囲" },
  range_axis: { en: "Height above sea level (km)", ja: "海抜高度 (km)" },
  spark_label: { en: "Median and 99th percentile of the followed cloud over time", ja: "追跡した雲の中央値と 99 パーセンタイルの推移" },
});
/** A field that exists in both languages (title_en / title_ja). */
export function L(obj, base) { return obj ? obj[`${base}_${LANG}`] ?? obj[`${base}_en`] ?? null : null; }

export function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
}
export function svgEl(tag, attrs, ...kids) {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) n.append(kid);
  return n;
}

/** Heavy files live at gis.ikgm.net; a development server on this computer serves its staging folder under /heavy/. */
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
export function heavy(url) {
  return LOCAL && url ? url.replace("https://gis.ikgm.net/volcanicplume4d/", "/heavy/") : url;
}

export async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const fmt = {
  num(v, d = 1) { return v == null || Number.isNaN(v) ? t("none") : Number(v).toFixed(d); },
  int(v) { return v == null ? t("none") : Math.round(v).toLocaleString("en-US"); },
  km(v, d = 1) { return v == null ? t("none") : `${Number(v).toFixed(d)} km`; },
  /** "2021-08-12T21:20" -> "12 August 2021, 21:20 UTC" */
  slot(iso, withDate = true) {
    if (!iso) return t("none");
    const [d, hm] = iso.split("T");
    const time = hm ? `${hm} UTC` : "";
    if (!withDate) return time;
    return LANG === "ja" ? `${fmt.date(d)} ${time}`.trim() : `${fmt.date(d)}${time ? ", " + time : ""}`;
  },
  date(d) {
    if (!d) return t("none");
    const p = d.split("-").map(Number);
    if (LANG === "ja") return p.length === 1 ? `${p[0]}年` : p.length === 2 ? `${p[0]}年${p[1]}月` : `${p[0]}年${p[1]}月${p[2]}日`;
    return p.length === 1 ? `${p[0]}` : p.length === 2 ? `${MONTHS[p[1] - 1]} ${p[0]}` : `${p[2]} ${MONTHS[p[1] - 1]} ${p[0]}`;
  },
  bytes(n) {
    if (n == null) return "";
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(n / 1e3))} kB`;
  },
  lonlat(lon, lat) {
    const x = lon > 180 ? lon - 360 : lon;
    return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(x).toFixed(2)}°${x >= 0 ? "E" : "W"}`;
  },
  range(a) { return !a ? t("none") : a[0] === a[1] ? `${a[0]}` : `${a[0]}–${a[1]}`; },
};
export function slotMs(iso) { return Date.parse(iso.length <= 10 ? `${iso}T00:00:00Z` : `${iso}:00Z`); }

export function rankBadge(rank) {
  return el("span", { class: "rank", "data-rank": rank, title: t(`rank_${rank}`), text: rank });
}
export const RANK_ORDER = ["A", "B", "C", "N", "X"];
export function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

export function citation() {
  return LANG === "ja"
    ? `Ikegami, F. (${YEAR}). VolcanicPlume4D: 静止気象衛星のステレオ視による噴煙高度のデータベース (ベータ版). ${SITE_URL}`
    : `Ikegami, F. (${YEAR}). VolcanicPlume4D: a database of eruption cloud heights from geostationary stereo (beta). ${SITE_URL}`;
}

/** Header, footer and the texts marked with data-i18n. */
export function chrome(active) {
  const other = LANG === "ja" ? "en" : "ja";
  const nav = [["catalogue", "index.html", "nav_catalogue"], ["compare", "compare.html", "nav_compare"], ["about", "about.html", "nav_about"]];
  const header = document.getElementById("site-header");
  header.className = "site-header";
  header.replaceChildren(el("div", { class: "wrap" },
    el("a", { class: "brand", href: "index.html" }, t("site"), el("span", { class: "beta", text: t("beta") })),
    el("nav", { class: "site-nav", "aria-label": "Site" }, nav.map(([k, href, key]) => el("a", { href, "aria-current": k === active ? "page" : null, text: t(key) }))),
    el("button", {
      class: "lang", type: "button", lang: other, text: t("other_lang"),
      onclick() {
        try { localStorage.setItem("vp4d-lang", other); } catch (e) { /* private mode */ }
        const u = new URL(location.href);
        u.searchParams.delete("lang");
        location.replace(u);
        if (u.href === location.href) location.reload();
      },
    })));
  const footer = document.getElementById("site-footer");
  footer.className = "site-footer";
  footer.replaceChildren(el("div", { class: "wrap" },
    el("p", { text: t("footer_not_official") }),
    el("p", { text: t("footer_licence") + " " }, el("a", { href: "about.html#sources", text: t("nav_about") })),
    el("p", {}, `${t("footer_cite")}: ${citation()}`),
    el("p", {}, `© ${YEAR} ${AUTHOR[LANG]}  ·  `, el("a", { href: REPO_URL, text: "GitHub" }))));
  for (const n of document.querySelectorAll("[data-i18n]")) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll("[data-i18n-label]")) n.setAttribute("aria-label", t(n.dataset.i18nLabel));
  const note = document.getElementById("beta-note");
  if (note) { note.className = "beta-note"; note.textContent = t("beta_note"); }
}

export function setTitle(text) { document.title = `${text} | ${t("site")}`; }

/** The colour scale of heights (viridis), as 256 RGB triplets. */
const VIRIDIS = [[68, 1, 84], [72, 35, 116], [64, 67, 135], [52, 94, 141], [41, 120, 142], [32, 144, 140], [34, 167, 132], [68, 190, 112], [121, 209, 81], [189, 222, 38], [253, 231, 36]];
export const HEIGHT_LUT = (() => {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const f = (i / 255) * (VIRIDIS.length - 1), k = Math.min(VIRIDIS.length - 2, Math.floor(f)), u = f - k;
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = Math.round(VIRIDIS[k][c] * (1 - u) + VIRIDIS[k + 1][c] * u);
  }
  return lut;
})();
export function heightColour(h, vmax) {
  const i = Math.max(0, Math.min(255, Math.round((h / vmax) * 255))) * 3;
  return [HEIGHT_LUT[i], HEIGHT_LUT[i + 1], HEIGHT_LUT[i + 2]];
}
