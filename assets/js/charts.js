// Line charts in SVG: one y axis, hairline grid, crosshair with one tooltip for all series, a table view of the same numbers.
import { el, svgEl, t, LANG } from "./common.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad2 = (n) => String(n).padStart(2, "0");
const colour = (c) => (c.startsWith("--") ? `var(${c})` : c);

function niceStep(span, target) {
  const raw = span / Math.max(1, target), mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}
function ticksLinear(lo, hi, target) {
  const step = niceStep(hi - lo || 1, target), out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}
const TIME_STEPS = [10, 20, 30, 60, 120, 180, 360, 720, 1440, 2880].map((m) => m * 60000);
function ticksTime(lo, hi, target) {
  const step = TIME_STEPS.find((s) => (hi - lo) / s <= target) ?? TIME_STEPS.at(-1), out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}
function utcLabel(ms, full) {
  const d = new Date(ms), hm = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  if (!full) return hm;
  return LANG === "ja" ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${hm} UTC` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hm} UTC`;
}
function dayLabel(ms) {
  const d = new Date(ms);
  return LANG === "ja" ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
function hoursLabel(h, full) {
  if (!full) return `${Math.round(h * 100) / 100}`;
  const m = Math.round(h * 60), sign = m < 0 ? "−" : "+", a = Math.abs(m);
  return LANG === "ja" ? `${sign}${Math.floor(a / 60)} 時間 ${pad2(a % 60)} 分` : `${sign}${Math.floor(a / 60)} h ${pad2(a % 60)} min`;
}

/** Charts that share an x axis show the crosshair together. */
export class Sync {
  constructor() { this.members = []; }
  add(c) { this.members.push(c); }
  show(x, from) { for (const c of this.members) if (c !== from) c.showAt(x, false); }
  hide(from) { for (const c of this.members) if (c !== from) c.hide(); }
}

/**
 * o: { title, sub, unit, height, xKind: "utc" | "hours", xLabel, digits, series: [{ name, color, pts: [[x, y|null]] }],
 *      bands: [{ y0, y1, name }], rules: [{ y, name }], marks: [{ x, name }], yMin, yMax, logY, sync, table }
 */
export function lineChart(host, o) {
  const digits = o.digits ?? 1;
  const series = o.series.filter((s) => s.pts.some((p) => p[1] != null));
  host.classList.add("chart");
  host.replaceChildren();
  const head = el("div", { class: "head" }, el("h3", { text: o.title }), o.sub ? el("span", { class: "sub", text: o.sub }) : null);
  host.append(head);
  if (!series.length) {
    host.append(el("p", { class: "muted small", text: t("chart_empty") }));
    return null;
  }
  const legendItems = [];
  if (series.length > 1) for (const s of series) legendItems.push(el("span", {}, el("span", { class: "key", style: `border-color:${colour(s.color)}` }), s.name));
  for (const b of o.bands || []) legendItems.push(el("span", {}, el("span", { class: "key band", style: "background:var(--ink-2)" }), b.name));
  for (const r of o.rules || []) legendItems.push(el("span", {}, el("span", { class: "key rule", style: "border-color:var(--ink-2)" }), r.name));
  if (legendItems.length) host.append(el("div", { class: "legend" }, legendItems));
  const plot = el("div", { class: "plot" });
  const tip = el("div", { class: "tip", hidden: true });
  host.append(plot);

  // Domains
  const xs = [...new Set(series.flatMap((s) => s.pts.map((p) => p[0])))].sort((a, b) => a - b);
  let x0 = xs[0], x1 = xs.at(-1);
  for (const m of o.marks || []) { x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x); }
  if (x1 === x0) { x0 -= 1; x1 += 1; }
  const ys = series.flatMap((s) => s.pts.map((p) => p[1]).filter((v) => v != null));
  for (const b of o.bands || []) ys.push(b.y0, b.y1);
  for (const r of o.rules || []) ys.push(r.y);
  let yLo = o.yMin ?? Math.min(...ys), yHi = o.yMax ?? Math.max(...ys);
  const log = !!o.logY && yLo > 0;
  let yTicks;
  if (log) {
    yLo = 10 ** Math.floor(Math.log10(yLo)); yHi = 10 ** Math.ceil(Math.log10(yHi));
    if (yLo === yHi) yHi *= 10;
    yTicks = [];
    for (let v = yLo; v <= yHi * 1.0001; v *= 10) yTicks.push(v);
  } else {
    const padY = (yHi - yLo || 1) * 0.08;
    if (o.yMin == null) yLo = Math.max(yLo - padY, yLo >= 0 ? 0 : -Infinity);
    if (o.yMax == null) yHi += padY;
    yTicks = ticksLinear(yLo, yHi, 5);
    if (o.yMin == null) yLo = Math.min(yLo, yTicks[0]);
    if (o.yMax == null) yHi = Math.max(yHi, yTicks.at(-1));
  }
  const H = o.height ?? 230;
  const spacing = xs.length > 1 ? Math.min(...xs.slice(1).map((v, i) => v - xs[i])) : 1;
  // With an x axis per series, a series answers the cursor within half of its own median step.
  const reach = series.map((s) => {
    const v = s.pts.filter((q) => q[1] != null).map((q) => q[0]);
    if (v.length < 2) return spacing;
    const d = v.slice(1).map((a, i) => a - v[i]).sort((a, b) => a - b);
    return Math.max(spacing, d[Math.floor(d.length / 2)] * 0.51);
  });
  let state = null;

  function draw() {
    const W = Math.max(280, Math.floor(plot.clientWidth || host.clientWidth || 600));
    const endLabels = series.length > 1 && series.length <= 4 && W > 520;
    const longest = endLabels ? Math.max(...series.map((s) => s.name.length)) : 0;
    const m = { l: 44, r: endLabels ? Math.min(150, 14 + longest * (LANG === "ja" ? 11 : 6.2)) : 14, t: 12, b: o.xKind === "utc" ? 34 : 30 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const X = (v) => m.l + ((v - x0) / (x1 - x0)) * pw;
    const Y = log ? (v) => m.t + ph - ((Math.log10(v) - Math.log10(yLo)) / (Math.log10(yHi) - Math.log10(yLo))) * ph
      : (v) => m.t + ph - ((v - yLo) / (yHi - yLo)) * ph;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", tabindex: "0", "aria-label": `${o.title}${o.sub ? ". " + o.sub : ""}` });
    // Bands, grid, axes
    for (const b of o.bands || []) {
      svg.append(svgEl("rect", { x: m.l, y: Y(Math.min(b.y1, yHi)), width: pw, height: Math.max(1.5, Y(Math.max(b.y0, yLo)) - Y(Math.min(b.y1, yHi))), fill: "var(--ink-2)", opacity: 0.13 }));
    }
    for (const v of yTicks) {
      if (v < yLo - 1e-9 || v > yHi + 1e-9) continue;
      svg.append(svgEl("line", { class: "grid", x1: m.l, x2: m.l + pw, y1: Y(v), y2: Y(v) }));
      const txt = svgEl("text", { x: m.l - 6, y: Y(v) + 3.5, "text-anchor": "end" });
      txt.textContent = log || Math.abs(v) >= 1000 ? Number(v).toLocaleString("en-US") : `${Math.round(v * 100) / 100}`;
      svg.append(txt);
    }
    svg.append(svgEl("line", { class: "base", x1: m.l, x2: m.l + pw, y1: m.t + ph, y2: m.t + ph }));
    const unit = svgEl("text", { x: m.l - 36, y: m.t - 2, "text-anchor": "start" });
    unit.textContent = o.unit || "";
    svg.append(unit);
    const xt = o.xKind === "utc" ? ticksTime(x0, x1, Math.max(3, Math.floor(pw / 62))) : ticksLinear(x0, x1, Math.max(3, Math.floor(pw / 62)));
    let lastDay = null;
    for (const v of xt) {
      svg.append(svgEl("line", { class: "base", x1: X(v), x2: X(v), y1: m.t + ph, y2: m.t + ph + 4 }));
      const txt = svgEl("text", { x: X(v), y: m.t + ph + 15, "text-anchor": "middle" });
      txt.textContent = o.xKind === "utc" ? utcLabel(v, false) : hoursLabel(v, false);
      svg.append(txt);
      if (o.xKind === "utc") {
        const day = Math.floor(v / 86400000);
        if (day !== lastDay) {
          const d = svgEl("text", { x: X(v), y: m.t + ph + 28, "text-anchor": "middle" });
          d.textContent = dayLabel(v);
          svg.append(d);
          lastDay = day;
        }
      }
    }
    if (o.xLabel) {
      const xl = svgEl("text", { x: m.l + pw, y: m.t + ph + 28, "text-anchor": "end" });
      xl.textContent = o.xLabel;
      svg.append(xl);
    }
    for (const r of o.rules || []) {
      if (r.y < yLo || r.y > yHi) continue;
      svg.append(svgEl("line", { x1: m.l, x2: m.l + pw, y1: Y(r.y), y2: Y(r.y), stroke: "var(--ink-2)", "stroke-width": 1 }));
    }
    for (const mk of o.marks || []) {
      svg.append(svgEl("line", { x1: X(mk.x), x2: X(mk.x), y1: m.t, y2: m.t + ph, stroke: "var(--axis)", "stroke-width": 1 }));
      const txt = svgEl("text", { x: X(mk.x) + (X(mk.x) > m.l + pw - 90 ? -4 : 4), y: m.t + 9, "text-anchor": X(mk.x) > m.l + pw - 90 ? "end" : "start" });
      txt.textContent = mk.name;
      svg.append(txt);
    }
    // Lines
    const ends = [];
    for (const s of series) {
      let d = "", run = 0;
      const lone = [];
      s.pts.forEach((p, i) => {
        if (p[1] == null || (log && p[1] <= 0)) { if (run === 1) lone.push(s.pts[i - 1]); run = 0; return; }
        d += `${run ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`;
        run += 1;
      });
      if (run === 1) lone.push(s.pts.at(-1));
      svg.append(svgEl("path", { d, fill: "none", stroke: colour(s.color), "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      for (const p of lone) svg.append(svgEl("circle", { cx: X(p[0]), cy: Y(p[1]), r: 2.5, fill: colour(s.color) }));
      const last = [...s.pts].reverse().find((p) => p[1] != null && !(log && p[1] <= 0));
      if (last) {
        svg.append(svgEl("circle", { cx: X(last[0]), cy: Y(last[1]), r: 4, fill: colour(s.color), stroke: "var(--surface)", "stroke-width": 2 }));
        ends.push({ s, x: X(last[0]), y: Y(last[1]) });
      }
    }
    if (endLabels) {
      const sorted = [...ends].sort((a, b) => a.y - b.y);
      const clear = sorted.every((e, i) => i === 0 || e.y - sorted[i - 1].y >= 13) && ends.every((e) => e.x > m.l + pw - 30);
      if (clear) for (const e of ends) {
        const txt = svgEl("text", { class: "endlabel", x: e.x + 8, y: e.y + 3.5 });
        txt.textContent = e.s.name;
        svg.append(txt);
      }
    }
    // Hover layer
    const cross = svgEl("line", { class: "cross", y1: m.t, y2: m.t + ph, visibility: "hidden" });
    const dots = series.map((s) => svgEl("circle", { r: 4.5, fill: colour(s.color), stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }));
    const hit = svgEl("rect", { x: m.l, y: m.t, width: pw, height: ph, fill: "transparent" });
    svg.append(cross, ...dots, hit);
    plot.replaceChildren(svg, tip);
    state = { svg, cross, dots, X, Y, m, pw, ph, W, cursor: null };
    const xOf = (ev) => {
      const box = svg.getBoundingClientRect();
      return x0 + (((ev.clientX - box.left) * (W / box.width) - m.l) / pw) * (x1 - x0);
    };
    hit.addEventListener("pointermove", (ev) => { api.showAt(xOf(ev), true); o.sync?.show(state.cursor, api); });
    hit.addEventListener("pointerleave", () => { api.hide(); o.sync?.hide(api); });
    svg.addEventListener("keydown", (ev) => {
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      ev.preventDefault();
      const i = state.cursor == null ? 0 : xs.indexOf(state.cursor) + (ev.key === "ArrowRight" ? 1 : -1);
      api.showAt(xs[Math.max(0, Math.min(xs.length - 1, i))], true);
      o.sync?.show(state.cursor, api);
    });
    svg.addEventListener("blur", () => { api.hide(); o.sync?.hide(api); });
  }

  function nearest(arr, x) {
    let best = null, bd = Infinity;
    for (const v of arr) { const d = Math.abs(v - x); if (d < bd) { bd = d; best = v; } }
    return best;
  }
  const api = {
    showAt(xRaw, withTip) {
      if (!state || xRaw == null) return;
      const x = nearest(xs, Math.max(x0, Math.min(x1, xRaw)));
      state.cursor = x;
      const { X, Y, cross, dots, m, W } = state;
      cross.setAttribute("x1", X(x)); cross.setAttribute("x2", X(x)); cross.setAttribute("visibility", "visible");
      const rows = [];
      series.forEach((s, i) => {
        // The point of this series at the cursor, or its nearest one when the series has an x axis of its own.
        let p = s.pts.find((q) => q[0] === x);
        if (!p && o.ownX) {
          const own = s.pts.filter((q) => q[1] != null);
          const xn = nearest(own.map((q) => q[0]), x);
          p = own.find((q) => q[0] === xn && Math.abs(xn - x) <= (o.tolerance ?? reach[i]));
        }
        if (p && p[1] != null && !(log && p[1] <= 0)) {
          dots[i].setAttribute("cx", X(p[0])); dots[i].setAttribute("cy", Y(p[1])); dots[i].setAttribute("visibility", "visible");
          rows.push([s, p[1]]);
        } else dots[i].setAttribute("visibility", "hidden");
      });
      if (!withTip) { tip.hidden = true; return; }
      tip.replaceChildren(el("div", { class: "x", text: o.xKind === "utc" ? utcLabel(x, true) : hoursLabel(x, true) }));
      for (const [s, v] of rows) {
        tip.append(el("div", { class: "r" }, el("span", { class: "k", style: `border-color:${colour(s.color)}` }), el("span", { text: s.name }),
          el("b", { text: `${digits === 0 ? Math.round(v).toLocaleString("en-US") : v.toFixed(digits)}${o.unit ? " " + o.unit : ""}` })));
      }
      if (!rows.length) tip.append(el("div", { class: "muted", text: t("none") }));
      tip.hidden = false;
      const scale = plot.clientWidth / W, px = X(x) * scale;
      const left = px + 14 + tip.offsetWidth > plot.clientWidth ? px - 14 - tip.offsetWidth : px + 14;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${m.t + 4}px`;
    },
    hide() {
      if (!state) return;
      state.cursor = null;
      state.cross.setAttribute("visibility", "hidden");
      for (const d of state.dots) d.setAttribute("visibility", "hidden");
      tip.hidden = true;
    },
  };
  draw();
  let timer = null;
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 120); }).observe(plot);
  o.sync?.add(api);

  if (o.table !== false) {
    const body = el("tbody");
    const maps = series.map((s) => new Map(s.pts.map((p) => [p[0], p[1]])));
    for (const x of xs) {
      if (!maps.some((mp) => mp.get(x) != null)) continue;
      body.append(el("tr", {}, el("td", { text: o.xKind === "utc" ? utcLabel(x, true) : hoursLabel(x, true) }),
        maps.map((mp) => el("td", { text: mp.get(x) == null ? "" : digits === 0 ? Math.round(mp.get(x)).toLocaleString("en-US") : mp.get(x).toFixed(digits) }))));
    }
    host.append(el("details", {}, el("summary", { text: t("chart_table") }),
      el("div", { class: "tablewrap" }, el("table", {}, el("thead", {}, el("tr", {}, el("th", { text: o.xKind === "utc" ? t("chart_time") : t("chart_hours") }),
        series.map((s) => el("th", { text: `${s.name}${o.unit ? " (" + o.unit + ")" : ""}` })))), body))));
  }
  return api;
}

/** Small trend for a card: median and 99th percentile of the followed cloud. No axes; the numbers are on the page of the event. */
export function sparkline(spark, w = 92, h = 34) {
  const all = [...spark.p50, ...spark.p99].filter((v) => v != null);
  if (all.length < 2) return null;
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1, m1 = spark.m.at(-1) || 1;
  const X = (v) => 2 + (v / m1) * (w - 4), Y = (v) => h - 3 - ((v - lo) / span) * (h - 6);
  const path = (arr) => {
    let d = "", run = false;
    arr.forEach((v, i) => {
      if (v == null) { run = false; return; }
      d += `${run ? "L" : "M"}${X(spark.m[i]).toFixed(1)},${Y(v).toFixed(1)}`;
      // A value without neighbours gets a stroke of no length, which the round cap draws as a dot.
      if (!run && arr[i + 1] == null) d += "h0.01";
      run = true;
    });
    return d;
  };
  const svg = svgEl("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: "spark", role: "img", "aria-label": t("spark_label") },
    svgEl("path", { d: path(spark.p99), fill: "none", stroke: "var(--ord-3)", "stroke-width": 1.5, "stroke-linejoin": "round", "stroke-linecap": "round" }),
    svgEl("path", { d: path(spark.p50), fill: "none", stroke: "var(--ord-1)", "stroke-width": 1.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  const title = svgEl("title", {});
  title.textContent = t("spark_label");
  svg.prepend(title);
  return svg;
}

/**
 * One row per event: the height range of the followed cloud at its reference slot (median to 99th percentile) on a common axis,
 * with the tropopause (tick) and the reported range (grey bar) beside it.
 * rows: [{ name, color, p50, p99, tropopause, reported: [a, b] }]
 */
export function rangeChart(host, o) {
  host.classList.add("chart");
  host.replaceChildren(el("div", { class: "head" }, el("h3", { text: o.title }), o.sub ? el("span", { class: "sub", text: o.sub }) : null));
  const rows = o.rows.filter((r) => r.p50 != null || r.reported);
  if (!rows.length) { host.append(el("p", { class: "muted small", text: t("chart_empty") })); return; }
  host.append(el("div", { class: "legend" },
    el("span", {}, el("span", { class: "key", style: "border-color:var(--ink);border-top-width:4px" }), t("range_legend_stereo")),
    el("span", {}, el("span", { class: "key band", style: "background:var(--ink-2)" }), t("range_legend_reported")),
    el("span", {}, el("span", { class: "key rule", style: "border-color:var(--ink);transform:rotate(90deg);width:10px" }), t("tropopause"))));
  const plot = el("div", { class: "plot" });
  const tip = el("div", { class: "tip", hidden: true });
  host.append(plot);
  const vals = rows.flatMap((r) => [r.p50, r.p99, r.tropopause, ...(r.reported || [])]).filter((v) => v != null);
  const hi = Math.max(...vals) * 1.06, ticks = ticksLinear(0, hi, 6);
  function draw() {
    const W = Math.max(280, Math.floor(plot.clientWidth || 600)), rowH = 30;
    const labelW = Math.min(230, Math.max(110, W * 0.3)), m = { l: labelW, r: 20, t: 6, b: 26 };
    const H = m.t + rows.length * rowH + m.b, pw = W - m.l - m.r, X = (v) => m.l + (v / hi) * pw;
    // A group, not an image: its rows take the keyboard focus and must be read out.
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "group", "aria-label": o.title });
    for (const v of ticks) {
      svg.append(svgEl("line", { class: "grid", x1: X(v), x2: X(v), y1: m.t, y2: H - m.b }));
      const txt = svgEl("text", { x: X(v), y: H - m.b + 15, "text-anchor": "middle" });
      txt.textContent = `${v}`;
      svg.append(txt);
    }
    const unit = svgEl("text", { x: m.l + pw, y: H - 2, "text-anchor": "end" });
    unit.textContent = t("range_axis");
    svg.append(unit);
    rows.forEach((r, i) => {
      const y = m.t + i * rowH + rowH / 2;
      const name = svgEl("text", { x: m.l - 10, y: y + 4, "text-anchor": "end", class: "endlabel" });
      name.textContent = r.name.length > labelW / 6.4 ? r.name.slice(0, Math.floor(labelW / 6.4) - 1) + "…" : r.name;
      svg.append(svgEl("rect", { x: 4, y: y - 5, width: 10, height: 10, rx: 2, fill: colour(r.color) }), name);
      name.setAttribute("x", m.l - 10);
      if (r.reported) svg.append(svgEl("rect", { x: X(r.reported[0]), y: y - 9, width: Math.max(3, X(r.reported[1]) - X(r.reported[0])), height: 18, rx: 3, fill: "var(--ink-2)", opacity: 0.2 }));
      if (r.p50 != null) {
        const b = r.p99 ?? r.p50;
        svg.append(svgEl("line", { x1: X(r.p50), x2: X(b), y1: y, y2: y, stroke: colour(r.color), "stroke-width": 4, "stroke-linecap": "round" }),
          svgEl("circle", { cx: X(r.p50), cy: y, r: 5, fill: colour(r.color), stroke: "var(--surface)", "stroke-width": 2 }));
      }
      if (r.tropopause != null) svg.append(svgEl("line", { x1: X(r.tropopause), x2: X(r.tropopause), y1: y - 11, y2: y + 11, stroke: "var(--ink)", "stroke-width": 1.5 }));
      const hit = svgEl("rect", { x: 0, y: y - rowH / 2, width: W, height: rowH, fill: "transparent", tabindex: "0" });
      const show = () => {
        tip.replaceChildren(el("div", { class: "x", text: r.name }),
          el("div", { class: "r" }, el("span", { text: t("median") }), el("b", { text: r.p50 == null ? t("none") : `${r.p50.toFixed(1)} km` })),
          el("div", { class: "r" }, el("span", { text: t("p99") }), el("b", { text: r.p99 == null ? t("none") : `${r.p99.toFixed(1)} km` })),
          el("div", { class: "r" }, el("span", { text: t("tropopause") }), el("b", { text: r.tropopause == null ? t("none") : `${r.tropopause.toFixed(1)} km` })),
          el("div", { class: "r" }, el("span", { text: t("reported") }), el("b", { text: r.reported ? `${r.reported[0]}${r.reported[1] !== r.reported[0] ? "–" + r.reported[1] : ""} km` : t("none") })));
        tip.hidden = false;
        tip.style.left = `${Math.min(plot.clientWidth - tip.offsetWidth - 4, m.l + 10)}px`;
        tip.style.top = `${y + rowH / 2}px`;
      };
      hit.addEventListener("pointerenter", show);
      hit.addEventListener("focus", show);
      hit.addEventListener("pointerleave", () => { tip.hidden = true; });
      hit.addEventListener("blur", () => { tip.hidden = true; });
      svg.append(hit);
    });
    plot.replaceChildren(svg, tip);
  }
  draw();
  let timer = null;
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 120); }).observe(plot);
}
