// Comparison of up to six events: time series on a common clock, the heights at the reference slots against the
// tropopause and the reports, a table, and the followed clouds of the reference slots drawn at one scale.
import { L, t, addStrings, el, fmt, getJSON, chrome, rankBadge, slotMs, HEIGHT_LUT, cssVar, RANK_ORDER, setTitle } from "./common.js";
import { lineChart, rangeChart, Sync } from "./charts.js";
import { FrameStore } from "./viewer.js";

addStrings({
  cmp_title: { en: "Compare eruptions", ja: "噴火を比べる" },
  cmp_lead: {
    en: "Choose up to six events. The curves start at a common zero; every event keeps its colour while it is in the list.",
    ja: "6 件まで選べます。曲線は共通の起点にそろえて描き、選んでいるあいだ各噴火の色は変わりません。",
  },
  cmp_add: { en: "Add an event", ja: "噴火を追加" },
  cmp_choose: { en: "Choose…", ja: "選ぶ…" },
  cmp_full: { en: "Six events are the limit; remove one to add another.", ja: "6 件が上限です。追加するには 1 件外してください。" },
  cmp_empty: { en: "No event is chosen yet. Add one above, or tick “Compare” on cards of the list of eruptions.", ja: "まだ噴火を選んでいません。上で追加するか、噴火一覧のカードで「比較」に印を付けてください。" },
  cmp_remove: { en: "Remove {name}", ja: "{name} を外す" },
  cmp_align: { en: "Zero of the clock", ja: "時間の起点" },
  cmp_align_first: { en: "First slot with the followed cloud", ja: "雲を追跡できた最初の枠" },
  cmp_align_onset: { en: "Onset", ja: "噴火開始" },
  cmp_measure: { en: "Height", ja: "高度" },
  cmp_h: { en: "Height of the followed cloud: {m}", ja: "追跡した雲の高度: {m}" },
  cmp_h_sub: { en: "stereo cloud-top height above sea level", ja: "海抜のステレオ雲頂高度" },
  cmp_area: { en: "Area of the followed cloud", ja: "追跡した雲の面積" },
  cmp_area_sub: { en: "logarithmic scale", ja: "対数目盛" },
  cmp_bt: { en: "Coldest pixel of the followed cloud", ja: "追跡した雲の最低輝度温度" },
  cmp_x_first: { en: "hours since the first slot with the followed cloud", ja: "雲を追跡できた最初の枠からの時間" },
  cmp_x_onset: { en: "hours since the onset (events without a known onset: since the first slot with the followed cloud)", ja: "噴火開始からの時間 (開始時刻のわからない噴火は、雲を追跡できた最初の枠から)" },
  cmp_range: { en: "Heights at the reference slot", ja: "基準時刻の高度" },
  cmp_range_sub: { en: "against the tropopause and the heights in reports", ja: "圏界面および報告されている高度との比較" },
  cmp_table: { en: "Numbers at the reference slot", ja: "基準時刻の数値" },
  cmp_shapes: { en: "Followed clouds at the reference slot, at one scale", ja: "基準時刻の追跡した雲 (同じ縮尺)" },
  cmp_shapes_sub: {
    en: "Each square is {km} km wide, north up, centred on the cloud. Colours: stereo height, 0 to {vmax} km. Triangle: the vent.",
    ja: "どの枠も一辺 {km} km、北が上で、雲の中心に合わせています。色はステレオ高度 (0 〜 {vmax} km)、三角は火口です。",
  },
  cmp_shape_failed: { en: "The frame could not be loaded.", ja: "枠を読み込めませんでした。" },
  cmp_outline: { en: "The followed outline is not the eruption cloud in this event.", ja: "この噴火では、追跡した輪郭は噴煙ではありません。" },
  col_event: { en: "Event", ja: "噴火" },
  col_rank: { en: "Rank", ja: "ランク" },
  col_sats: { en: "Satellites", ja: "衛星" },
  col_ref: { en: "Reference slot (UTC)", ja: "基準時刻 (UTC)" },
  col_p50: { en: "Median (km)", ja: "中央値 (km)" },
  col_p90: { en: "90th pct. (km)", ja: "90 パーセンタイル (km)" },
  col_p99: { en: "99th pct. (km)", ja: "99 パーセンタイル (km)" },
  col_area: { en: "Area (km²)", ja: "面積 (km²)" },
  col_bt: { en: "Coldest pixel (K)", ja: "最低輝度温度 (K)" },
  col_tropo: { en: "Tropopause (km)", ja: "圏界面 (km)" },
  col_above: { en: "Median above tropopause (km)", ja: "中央値と圏界面の差 (km)" },
  col_reported: { en: "Reported (km)", ja: "報告値 (km)" },
  col_followed: { en: "Slots followed", ja: "追跡した枠数" },
});
chrome("compare");
setTitle(t("cmp_title"));

const MAX = 6, PICK_KEY = "vp4d-compare";
const out = document.getElementById("out"), chips = document.getElementById("chips"), pick = document.getElementById("pick");
const state = { ids: [], slotOf: new Map(), align: "first", measure: "h_p50", data: new Map() };
const colourOf = (id) => `--series-${state.slotOf.get(id) + 1}`;

function assignSlot(id) {
  const used = new Set(state.slotOf.values());
  for (let k = 0; k < MAX; k++) if (!used.has(k)) { state.slotOf.set(id, k); return; }
}
function save() {
  const u = new URL(location.href);
  if (state.ids.length) u.searchParams.set("ids", state.ids.join(",")); else u.searchParams.delete("ids");
  history.replaceState(null, "", u);
  try { sessionStorage.setItem(PICK_KEY, JSON.stringify(state.ids)); } catch (e) { /* private mode */ }
}
function seg(host, options, current, onPick) {
  host.replaceChildren(...options.map(([value, label]) => {
    const b = el("button", { type: "button", "aria-pressed": String(value === current), text: label });
    b.addEventListener("click", () => { for (const o of host.children) o.setAttribute("aria-pressed", String(o === b)); onPick(value); });
    return b;
  }));
}
function shortTitle(d) { return L(d, "title"); }

/** Series of an event on the common clock: hours since its zero. */
function clock(d) {
  const s = d.series, first = d.slots.first ? slotMs(d.slots.first) : slotMs(s.slot[0]);
  const zero = state.align === "onset" && d.onset_utc ? slotMs(d.onset_utc.slice(0, 16)) : first;
  return s.slot.map((iso) => Math.round(((slotMs(iso) - zero) / 3.6e6) * 1000) / 1000);
}

async function footprints(host, list) {
  // One scale for all: the square holds the largest followed cloud.
  const shapes = [];
  for (const d of list) {
    if (!d.frames || !d.reference) continue;
    const i = d.frames.slots.findIndex((s) => s.t === d.reference.slot);
    if (i < 0) continue;
    const store = new FrameStore(d.frames), g = d.frames.grid;
    const fig = el("figure", {}), cv = el("canvas", { width: 520, height: 520, role: "img", "aria-label": shortTitle(d) });
    fig.append(cv, el("figcaption", {}, el("span", { class: "sw", style: `display:inline-block;width:14px;border-top:3px solid var(${colourOf(d.id)});vertical-align:middle;margin-right:6px` }),
      `${shortTitle(d)} · ${fmt.slot(d.reference.slot, false)}`));
    host.append(fig);
    shapes.push({ d, i, store, g, cv, fig });
  }
  const KM = 111.19;
  await Promise.all(shapes.map(async (s) => {
    try {
      s.fr = await s.store.get(s.i);
      const { g } = s, cls = s.fr.cls;
      let q0 = g.nx, q1 = -1, r0 = g.ny, r1 = -1;
      for (let r = 0; r < g.ny; r++) for (let q = 0; q < g.nx; q++) if (cls[r * g.nx + q] >= 2) { if (q < q0) q0 = q; if (q > q1) q1 = q; if (r < r0) r0 = r; if (r > r1) r1 = r; }
      if (q1 < 0) { s.fr = null; return; }
      const latMid = g.lat0 - ((r0 + r1) / 2) * g.dlat;
      s.kx = g.dlon * KM * Math.cos((latMid * Math.PI) / 180); s.ky = g.dlat * KM;
      s.cq = (q0 + q1 + 1) / 2; s.cr = (r0 + r1 + 1) / 2;
      s.extent = Math.max((q1 - q0 + 1) * s.kx, (r1 - r0 + 1) * s.ky);
    } catch (e) { s.fr = null; s.failed = true; }
  }));
  const ok = shapes.filter((s) => s.fr);
  if (!ok.length) return null;
  const widest = Math.max(...ok.map((s) => s.extent)) * 1.25;
  const nice = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000].find((v) => v >= widest) || Math.ceil(widest / 1000) * 1000;
  const vmax = Math.max(...ok.map((s) => s.d.frames.vmax || 20));
  const lut = HEIGHT_LUT;
  for (const s of shapes) {
    const c = s.cv.getContext("2d"), W = s.cv.width, px = W / nice;
    c.clearRect(0, 0, W, W);
    if (!s.fr) { if (s.failed) s.fig.append(el("div", { class: "muted small", text: t("cmp_shape_failed") })); continue; }
    const { g } = s, f = s.d.frames, wq = Math.max(1, s.kx * px), wr = Math.max(1, s.ky * px);
    for (let r = 0; r < g.ny; r++) for (let q = 0; q < g.nx; q++) {
      const k = r * g.nx + q;
      if (s.fr.cls[k] < 2 || s.fr.h[k] === 0) continue;
      const v = s.fr.h[k] * f.h_scale + f.h_offset, i = Math.max(0, Math.min(255, Math.round((v / vmax) * 255))) * 3;
      c.fillStyle = `rgb(${lut[i]},${lut[i + 1]},${lut[i + 2]})`;
      c.fillRect(W / 2 + (q - s.cq) * s.kx * px, W / 2 + (r - s.cr) * s.ky * px, wq + 0.6, wr + 0.6);
    }
    // Vent
    const vq = (s.d.vent[0] - g.lon0) / g.dlon + 0.5, vr = (g.lat0 - s.d.vent[1]) / g.dlat + 0.5;
    const vx = W / 2 + (vq - s.cq) * s.kx * px, vy = W / 2 + (vr - s.cr) * s.ky * px;
    if (vx > 0 && vx < W && vy > 0 && vy < W) {
      c.beginPath(); c.moveTo(vx, vy - 11); c.lineTo(vx + 9, vy + 7); c.lineTo(vx - 9, vy + 7); c.closePath();
      c.fillStyle = "#fff"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#111"; c.stroke();
    }
    // Scale bar
    const bar = [10, 20, 50, 100, 200, 500, 1000].reverse().find((v) => v <= nice * 0.4) || 10;
    c.fillStyle = cssVar("--ink"); c.fillRect(W - 16 - bar * px, W - 18, bar * px, 3);
    c.font = "20px system-ui, sans-serif"; c.textAlign = "right"; c.fillText(`${bar} km`, W - 16, W - 26);
    if (s.d.flags?.not_eruption) s.fig.append(el("div", { class: "muted small", text: t("cmp_outline") }));
  }
  return { km: nice, vmax };
}

function render() {
  const list = state.ids.map((id) => state.data.get(id)).filter(Boolean);
  // Chips
  chips.replaceChildren(...list.map((d) => {
    const b = el("button", { type: "button", "aria-label": t("cmp_remove", { name: shortTitle(d) }), text: "×" });
    b.addEventListener("click", () => { state.ids = state.ids.filter((x) => x !== d.id); state.slotOf.delete(d.id); save(); render(); });
    return el("span", { class: "chip" }, el("span", { class: "sw", style: `border-color:var(${colourOf(d.id)})` }), el("a", { href: `event.html?id=${encodeURIComponent(d.id)}`, text: shortTitle(d) }), b);
  }));
  document.getElementById("pick-note").textContent = state.ids.length >= MAX ? t("cmp_full") : "";
  pick.disabled = state.ids.length >= MAX;
  for (const o of pick.options) o.disabled = state.ids.includes(o.value);
  document.getElementById("options").hidden = !list.length;
  if (!list.length) { out.replaceChildren(el("p", { class: "muted", text: t("cmp_empty") })); return; }

  const sync = new Sync();
  const xLabel = t(state.align === "onset" ? "cmp_x_onset" : "cmp_x_first");
  const series = (key, clean) => list.filter((d) => d.series?.slot?.length && d.series[key]?.some((v) => v != null)).map((d) => {
    const x = clock(d);
    return { name: shortTitle(d), color: colourOf(d.id), pts: d.series[key].map((v, i) => [x[i], clean ? clean(v) : v]) };
  });
  const figs = { h: el("figure", { class: "wide" }), area: el("figure", {}), bt: el("figure", {}), range: el("figure", { class: "wide" }) };
  const shapesHost = el("div", { class: "footprints" }), shapesNote = el("p", { class: "small muted" });
  const measureName = t(state.measure === "h_p50" ? "median" : "p99");
  const td = (v, n = true) => el("td", { class: n ? "n" : "", text: v });
  const table = el("table", { class: "cmp-table" },
    el("thead", {}, el("tr", {}, ["col_event", "col_rank", "col_sats", "col_ref", "col_p50", "col_p90", "col_p99", "col_area", "col_bt", "col_tropo", "col_above", "col_reported", "col_followed"].map((k) => el("th", { text: t(k) })))),
    el("tbody", {}, list.map((d) => {
      const r = d.reference || {}, tr = d.tropopause?.km, hide = d.flags?.not_eruption;
      const above = !hide && r.h_p50 != null && tr != null ? (r.h_p50 - tr >= 0 ? "+" : "−") + Math.abs(r.h_p50 - tr).toFixed(1) : t("none");
      return el("tr", {},
        el("td", {}, el("span", { class: "sw", style: `display:inline-block;width:14px;border-top:3px solid var(${colourOf(d.id)});vertical-align:middle;margin-right:6px` }),
          el("a", { href: `event.html?id=${encodeURIComponent(d.id)}`, text: shortTitle(d) }), hide ? el("div", { class: "muted small", text: t("cmp_outline") }) : null),
        el("td", {}, rankBadge(d.rank)), td(d.pair.satellites.join(" + "), false), td(r.slot ? r.slot.replace("T", " ") : t("none")),
        td(fmt.num(r.h_p50)), td(fmt.num(r.h_p90)), td(fmt.num(r.h_p99)), td(fmt.int(r.area_km2)), td(fmt.num(r.bt_min_K)), td(fmt.num(tr)), td(above),
        td(d.reported ? fmt.range(d.reported) : t("none")), td(`${d.slots?.followed ?? 0}`));
    })));
  out.replaceChildren(
    el("div", { class: "panel" }, el("div", { class: "charts" }, figs.h, figs.area, figs.bt)),
    el("div", { class: "panel" }, el("div", { class: "charts" }, figs.range)),
    el("h2", { text: t("cmp_table") }), el("div", { class: "panel scroll-x" }, table),
    el("h2", { text: t("cmp_shapes") }), el("div", { class: "panel" }, shapesNote, shapesHost));
  const common = { xKind: "hours", xLabel, sync, ownX: true };
  lineChart(figs.h, { ...common, title: t("cmp_h", { m: measureName }), sub: t("cmp_h_sub"), unit: "km", height: 320, series: series(state.measure) });
  lineChart(figs.area, { ...common, title: t("cmp_area"), sub: t("cmp_area_sub"), unit: "km²", digits: 0, logY: true, series: series("area", (v) => (v > 0 ? v : null)) });
  lineChart(figs.bt, { ...common, title: t("cmp_bt"), unit: "K", series: series("bt_min") });
  rangeChart(figs.range, { title: t("cmp_range"), sub: t("cmp_range_sub"),
    rows: list.map((d) => ({ name: shortTitle(d), color: colourOf(d.id), p50: d.flags?.not_eruption ? null : d.reference?.h_p50, p99: d.flags?.not_eruption ? null : d.reference?.h_p99,
      tropopause: d.tropopause?.km, reported: d.reported })) });
  footprints(shapesHost, list).then((info) => {
    // The credit of every satellite pair drawn stands with the maps.
    const credits = [...new Set(list.filter((d) => d.frames && d.reference).map((d) => L(d, "attribution")).filter(Boolean))].join(" ");
    shapesNote.textContent = info ? `${t("cmp_shapes_sub", { km: info.km.toLocaleString("en-US"), vmax: `${info.vmax}` })} ${credits}` : t("chart_empty");
  });
}

async function add(id) {
  if (state.ids.includes(id) || state.ids.length >= MAX) return;
  if (!state.data.has(id)) {
    try { state.data.set(id, await getJSON(`db/events/${id}.json`)); } catch (e) { return; }
  }
  const d = state.data.get(id);
  if (d.kind !== "event" || d.hold || state.ids.includes(id) || state.ids.length >= MAX) return;
  state.ids.push(id); assignSlot(id);
}

(async () => {
  const index = await getJSON("db/index.json");
  const able = index.entries.filter((e) => e.kind === "event" && !e.hold && e.followed > 0 && "ABC".includes(e.rank))
    .sort((a, b) => RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank) || (a.date < b.date ? 1 : -1));
  pick.append(el("option", { value: "", text: t("cmp_choose") }));
  for (const rank of ["A", "B", "C"]) {
    const group = el("optgroup", { label: `${rank}: ${t(`rank_${rank}`)}` });
    for (const e of able.filter((x) => x.rank === rank)) group.append(el("option", { value: e.id, text: L(e, "title") }));
    if (group.children.length) pick.append(group);
  }
  pick.addEventListener("change", async () => { const id = pick.value; pick.value = ""; if (id) { await add(id); save(); render(); } });
  document.getElementById("align").setAttribute("aria-label", t("cmp_align"));
  document.getElementById("measure").setAttribute("aria-label", t("cmp_measure"));
  seg(document.getElementById("align"), [["first", t("cmp_align_first")], ["onset", t("cmp_align_onset")]], state.align, (v) => { state.align = v; render(); });
  seg(document.getElementById("measure"), [["h_p50", t("median")], ["h_p99", t("p99")]], state.measure, (v) => { state.measure = v; render(); });
  let ids = (new URLSearchParams(location.search).get("ids") || "").split(",").filter((x) => /^[\w-]+$/.test(x));
  if (!ids.length) { try { ids = JSON.parse(sessionStorage.getItem(PICK_KEY) || "[]"); } catch (e) { ids = []; } }
  ids = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === "string" && /^[\w-]+$/.test(x));
  for (const id of ids) await add(id);  // add() stops at six
  save();
  render();
})();
