// Viewer of the solved slots of an event: a map and a 3-D scene of the cloud-top heights, with a time slider.
// A frame is a gzip file: uint16 heights (0 = no data), uint8 class (1 accepted, 2 followed, 3 followed at the ceiling),
// and for some events uint8 brightness temperature (0 = no data). Rows run from north to south.
import { el, t, fmt, HEIGHT_LUT, cssVar, getJSON, heavy } from "./common.js";

const KM_PER_DEG = 111.19;

export class FrameStore {
  constructor(frames) {
    this.f = frames;
    this.n = frames.grid.nx * frames.grid.ny;
    this.cache = new Map();
    this.hasBt = frames.layers.includes("bt");
    // Decompressed frames are kept up to a budget (least recently used first out), so that a long series does not fill the memory of a phone.
    const per = this.n * (this.hasBt ? 4 : 3);
    const small = (navigator.deviceMemory && navigator.deviceMemory <= 4) || Math.min(screen.width, screen.height) < 600;
    this.max = Math.max(6, Math.floor((small ? 48e6 : 160e6) / per));
    this.fits = frames.slots.length <= this.max;
  }
  get(i) {
    const hit = this.cache.get(i);
    if (hit) { this.cache.delete(i); this.cache.set(i, hit); }
    else {
      this.cache.set(i, (async () => {
        const r = await fetch(heavy(this.f.base + this.f.slots[i].f));
        if (!r.ok) throw new Error(`frame ${this.f.slots[i].f}: HTTP ${r.status}`);
        const buf = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
        const n = this.n;
        if (buf.byteLength < n * (this.hasBt ? 4 : 3)) throw new Error(`frame ${this.f.slots[i].f}: ${buf.byteLength} bytes`);
        return { h: new Uint16Array(buf, 0, n), cls: new Uint8Array(buf, n * 2, n), bt: this.hasBt ? new Uint8Array(buf, n * 3, n) : null };
      })().catch((e) => { this.cache.delete(i); throw e; }));
      for (const k of this.cache.keys()) { if (this.cache.size <= this.max) break; this.cache.delete(k); }
    }
    return this.cache.get(i);
  }
  height(frame, k) { return frame.h[k] * this.f.h_scale + this.f.h_offset; }
}

/** Paint the heights (and the temperature behind them) of a frame into an ImageData of the size of the grid. */
export function paintField(img, frame, store, o) {
  const { h, cls, bt } = frame, px = img.data, lut = HEIGHT_LUT, vmax = o.vmax, sc = store.f.h_scale, off = store.f.h_offset;
  for (let k = 0, p = 0; k < h.length; k++, p += 4) {
    const c = cls[k];
    if (c > 0 && (o.all || c >= 2) && h[k] > 0) {
      const v = h[k] * sc + off, i = Math.max(0, Math.min(255, Math.round((v / vmax) * 255))) * 3;
      px[p] = lut[i]; px[p + 1] = lut[i + 1]; px[p + 2] = lut[i + 2]; px[p + 3] = 255;
    } else if (o.bt && bt && bt[k] > 0) {
      // Cold is bright, as in an infrared image: 190 K white, 300 K dark grey.
      const g = Math.max(40, Math.min(245, Math.round(245 - ((bt[k] + store.f.bt_offset - 190) / 110) * 205)));
      px[p] = g; px[p + 1] = g; px[p + 2] = g; px[p + 3] = 255;
    } else px[p + 3] = 0;
  }
}

function slotLabel(iso) { return fmt.slot(iso); }

export async function mountViewer(host, event, opts = {}) {
  const F = event.frames, g = F.grid, store = new FrameStore(F);
  const latMid = g.lat0 - (g.dlat * g.ny) / 2, ax = Math.cos((latMid * Math.PI) / 180) * g.dlon, ay = g.dlat;
  const vent = event.vent;
  let coast = [];
  getJSON(heavy(F.coast)).then((c) => { coast = c; scene3?.addCoast?.(); redraw(); }).catch(() => {});

  const state = {
    i: Math.max(0, F.slots.findIndex((s) => s.t === (event.reference?.slot ?? "")), 0),
    mode: "map", all: true, bt: store.hasBt, exag: 0, frame: null, playing: null, vmax: F.vmax || 20,
  };
  if (!event.reference) state.i = Math.max(0, F.slots.findIndex((s) => s.n > 0));

  // Controls
  const btnMap = el("button", { type: "button", "aria-pressed": "true", text: t("viewer_map") });
  const btn3d = el("button", { type: "button", "aria-pressed": "false", text: t("viewer_3d") });
  const chkAll = el("input", { type: "checkbox", checked: true });
  const chkBt = el("input", { type: "checkbox", checked: store.hasBt });
  const exag = el("input", { type: "range", min: 1, max: 12, step: 1, value: 4, style: "width:90px" });
  const exagLabel = el("span", { text: "×4" });
  const exagWrap = el("label", { hidden: true }, t("viewer_exaggeration"), exag, exagLabel);
  const btLabel = store.hasBt ? el("label", {}, chkBt, t("viewer_bt")) : null;
  const bar = el("div", { class: "bar" },
    el("div", { class: "seg", role: "group", "aria-label": t("viewer_view") }, btnMap, btn3d),
    el("label", {}, chkAll, t("viewer_all_nodes")),
    btLabel,
    exagWrap);
  const canvas = el("canvas", { role: "img", "aria-label": t("viewer_map_label") });
  const three = el("div", { class: "three", hidden: true });
  const readout = el("div", { class: "readout", hidden: true });
  const msg = el("div", { class: "msg", text: t("loading") });
  const scaleCanvas = el("canvas", { width: 1, height: 130 });
  const ticksBox = el("div", { class: "ticks" });
  const scale = el("div", { class: "scale" }, el("div", { text: t("viewer_scale") }), el("div", { class: "row" }, scaleCanvas, ticksBox));
  const stage = el("div", { class: "stage" }, canvas, three, scale, readout, msg);
  const slider = el("input", { type: "range", min: 0, max: F.slots.length - 1, step: 1, value: state.i, "aria-label": t("viewer_time") });
  const clock = el("span", { class: "clock" });
  const play = el("button", { type: "button", text: "▶", "aria-label": t("viewer_play") });
  const prev = el("button", { type: "button", text: "‹", "aria-label": t("viewer_prev") });
  const next = el("button", { type: "button", text: "›", "aria-label": t("viewer_next") });
  const info = el("span", { class: "muted small" });
  const time = el("div", { class: "time" }, play, prev, next, slider, clock);
  const caption = el("div", { class: "caption" }, el("div", {}, info), el("div", { text: opts.caption || "" }));
  host.classList.add("viewer");
  host.replaceChildren(bar, stage, time, caption);

  // Height scale
  (() => {
    const c = scaleCanvas.getContext("2d"), img = c.createImageData(1, 130);
    for (let y = 0; y < 130; y++) {
      const i = Math.round(((129 - y) / 129) * 255) * 3;
      img.data.set([HEIGHT_LUT[i], HEIGHT_LUT[i + 1], HEIGHT_LUT[i + 2], 255], y * 4);
    }
    c.putImageData(img, 0, 0);
    const n = 4;
    for (let k = n; k >= 0; k--) ticksBox.append(el("span", { text: `${Math.round((state.vmax * k) / n)} km` }));
  })();

  // ---- Map ----
  const off = document.createElement("canvas");
  off.width = g.nx; off.height = g.ny;
  const offCtx = off.getContext("2d"), img = offCtx.createImageData(g.nx, g.ny);
  const view = { s: 1, ox: 0, oy: 0, fitted: false };
  function fit() {
    const W = stage.clientWidth, H = stage.clientHeight;
    view.s = Math.min(W / (g.nx * ax), H / (g.ny * ay));
    view.ox = (W - g.nx * ax * view.s) / 2;
    view.oy = (H - g.ny * ay * view.s) / 2;
    view.fitted = true;
  }
  const sx = (col) => view.ox + col * ax * view.s, sy = (row) => view.oy + row * ay * view.s;
  const colOf = (lon) => (lon - g.lon0) / g.dlon + 0.5, rowOf = (lat) => (g.lat0 - lat) / g.dlat + 0.5;

  function drawMap() {
    const W = stage.clientWidth, H = stage.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    if (!view.fitted) fit();
    const c = canvas.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = cssVar("--nodata");
    c.fillRect(0, 0, W, H);
    c.fillStyle = cssVar("--sea");
    c.fillRect(sx(0), sy(0), g.nx * ax * view.s, g.ny * ay * view.s);
    const fr = state.frame;
    if (fr) {
      paintField(img, fr, store, { all: state.all, bt: state.bt, vmax: state.vmax });
      offCtx.putImageData(img, 0, 0);
      c.imageSmoothingEnabled = false;
      c.drawImage(off, sx(0), sy(0), g.nx * ax * view.s, g.ny * ay * view.s);
    }
    // Coastline
    c.lineWidth = 1; c.strokeStyle = state.bt && fr?.bt ? "#f5d76e" : cssVar("--ink-2");
    c.beginPath();
    for (const line of coast) line.forEach((p, k) => { const x = sx(colOf(p[0])), y = sy(rowOf(p[1])); if (k) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke();
    // Outline of the followed cloud: the edges between followed nodes and the rest.
    if (fr) {
      const { cls } = fr, nx = g.nx, ny = g.ny;
      c.beginPath();
      for (let r = 0; r < ny; r++) for (let q = 0; q < nx; q++) {
        if (cls[r * nx + q] < 2) continue;
        if (q === 0 || cls[r * nx + q - 1] < 2) { c.moveTo(sx(q), sy(r)); c.lineTo(sx(q), sy(r + 1)); }
        if (q === nx - 1 || cls[r * nx + q + 1] < 2) { c.moveTo(sx(q + 1), sy(r)); c.lineTo(sx(q + 1), sy(r + 1)); }
        if (r === 0 || cls[(r - 1) * nx + q] < 2) { c.moveTo(sx(q), sy(r)); c.lineTo(sx(q + 1), sy(r)); }
        if (r === ny - 1 || cls[(r + 1) * nx + q] < 2) { c.moveTo(sx(q), sy(r + 1)); c.lineTo(sx(q + 1), sy(r + 1)); }
      }
      c.lineWidth = 3; c.strokeStyle = "rgba(255,255,255,0.85)"; c.stroke();
      c.lineWidth = 1.3; c.strokeStyle = "#111"; c.stroke();
    }
    // Vent
    const vx = sx(colOf(vent[0])), vy = sy(rowOf(vent[1]));
    c.beginPath(); c.moveTo(vx, vy - 8); c.lineTo(vx + 7, vy + 5); c.lineTo(vx - 7, vy + 5); c.closePath();
    c.fillStyle = "#fff"; c.fill(); c.lineWidth = 1.6; c.strokeStyle = "#111"; c.stroke();
    // Scale bar
    const kmPerPx = (g.dlat * KM_PER_DEG) / (ay * view.s);
    const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].reverse().find((v) => v / kmPerPx <= W * 0.28) || 1;
    const bw = nice / kmPerPx, bx = W - 14 - bw, by = H - 16;
    c.fillStyle = "rgba(255,255,255,0.8)"; c.fillRect(bx - 6, by - 16, bw + 12, 24);
    c.fillStyle = "#111"; c.fillRect(bx, by, bw, 2.5);
    c.font = "11px system-ui, sans-serif"; c.textAlign = "center"; c.fillText(`${nice} km`, bx + bw / 2, by - 4);
  }
  canvas.addEventListener("pointermove", (ev) => {
    if (drag) {
      view.ox = drag.ox + ev.clientX - drag.x; view.oy = drag.oy + ev.clientY - drag.y;
      drawMap();
      return;
    }
    const box = canvas.getBoundingClientRect(), q = Math.floor((ev.clientX - box.left - view.ox) / (ax * view.s)), r = Math.floor((ev.clientY - box.top - view.oy) / (ay * view.s));
    if (!state.frame || q < 0 || r < 0 || q >= g.nx || r >= g.ny) { readout.hidden = true; return; }
    const k = r * g.nx + q, fr = state.frame, parts = [fmt.lonlat(g.lon0 + q * g.dlon, g.lat0 - r * g.dlat)];
    if (fr.cls[k] > 0 && fr.h[k] > 0) parts.push(`${store.height(fr, k).toFixed(1)} km${fr.cls[k] >= 2 ? " · " + t("viewer_followed") : ""}`);
    if (fr.bt && fr.bt[k] > 0) parts.push(`${fr.bt[k] + F.bt_offset} K`);
    readout.textContent = parts.join("  ·  ");
    readout.hidden = false;
  });
  // The wheel zooms only after a click on the map (or with Ctrl), so that scrolling the page past the map is not caught.
  let drag = null, armed = false;
  canvas.addEventListener("pointerleave", () => { readout.hidden = true; armed = false; });
  canvas.addEventListener("pointerdown", (ev) => { armed = true; drag = { x: ev.clientX, y: ev.clientY, ox: view.ox, oy: view.oy }; canvas.setPointerCapture(ev.pointerId); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, () => { drag = null; });
  canvas.addEventListener("wheel", (ev) => {
    if (!armed && !ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    const box = canvas.getBoundingClientRect(), mx = ev.clientX - box.left, my = ev.clientY - box.top, k = ev.deltaY < 0 ? 1.25 : 0.8;
    const fitS = Math.min(stage.clientWidth / (g.nx * ax), stage.clientHeight / (g.ny * ay));
    const s2 = Math.max(fitS * 0.6, Math.min(fitS * 40, view.s * k));
    view.ox = mx - ((mx - view.ox) * s2) / view.s; view.oy = my - ((my - view.oy) * s2) / view.s; view.s = s2;
    drawMap();
  }, { passive: false });
  canvas.addEventListener("dblclick", () => { view.fitted = false; drawMap(); });

  // ---- 3-D ----
  let scene3 = null;
  async function init3d() {
    const THREE = await import("three");
    const { OrbitControls } = await import("../vendor/three/OrbitControls.js");
    const cosv = Math.cos((vent[1] * Math.PI) / 180);
    const xKm = (lon) => (lon - vent[0]) * cosv * KM_PER_DEG, zKm = (lat) => -(lat - vent[1]) * KM_PER_DEG;
    const west = xKm(g.lon0 - g.dlon / 2), east = xKm(g.lon0 + g.dlon * (g.nx - 0.5)), north = zKm(g.lat0 + g.dlat / 2), south = zKm(g.lat0 - g.dlat * (g.ny - 0.5));
    const span = Math.max(east - west, south - north);
    // The view starts on the followed cloud of the reference slot, not on the whole window.
    const ref = event.reference, reach = ref ? (ref.centre_km || 0) + Math.sqrt(ref.area_km2 || 2000) : span * 0.3;
    const R = Math.max(90, Math.min(span * 0.6, reach * 1.6));
    if (!state.exag) {
      state.exag = Math.max(1, Math.min(12, Math.round((R * 0.45) / state.vmax)));
      exag.value = state.exag; exagLabel.textContent = `×${state.exag}`;
    }
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    three.append(renderer.domElement);
    const scene = new THREE.Scene();
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    scene.background = new THREE.Color(dark ? 0x14181c : 0xe9eef2);
    const cam = new THREE.PerspectiveCamera(38, 1, span / 500, span * 20);
    const cx = (west + east) / 2, cz = (north + south) / 2;
    cam.position.set(R * 0.9, R * 0.85 + state.vmax * state.exag * 0.3, R * 1.5);
    const controls = new OrbitControls(cam, renderer.domElement);
    controls.target.set(0, state.vmax * state.exag * 0.3, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.update();
    // Sea level, coastline, frame of the window
    const base = new THREE.Mesh(new THREE.PlaneGeometry(east - west, south - north), new THREE.MeshBasicMaterial({ color: dark ? 0x1d2630 : 0xcfdbe4 }));
    base.rotation.x = -Math.PI / 2; base.position.set(cx, -0.01, cz);
    scene.add(base);
    let coastDrawn = false;
    const addCoast = () => {  // again when the coastline arrives after the scene
      if (coastDrawn || !coast.length) return;
      coastDrawn = true;
      const coastPts = [];
      for (const line of coast) for (let k = 1; k < line.length; k++) coastPts.push(xKm(line[k - 1][0]), 0.05, zKm(line[k - 1][1]), xKm(line[k][0]), 0.05, zKm(line[k][1]));
      const coastGeo = new THREE.BufferGeometry();
      coastGeo.setAttribute("position", new THREE.Float32BufferAttribute(coastPts, 3));
      scene.add(new THREE.LineSegments(coastGeo, new THREE.LineBasicMaterial({ color: dark ? 0x9aa7b3 : 0x4a5560 })));
    };
    addCoast();
    // Vertical axis at the north-west corner, with a tick every 5 km (10 km above 30 km), and the vent as a pole
    const axis = new THREE.Group();
    scene.add(axis);
    const label = (text, colour, wide) => {
      const cv = document.createElement("canvas"); cv.width = wide ? 512 : 256; cv.height = 64;
      const c = cv.getContext("2d");
      c.font = "600 32px system-ui, sans-serif"; c.fillStyle = colour || (dark ? "#efefef" : "#191919"); c.textBaseline = "middle";
      c.fillText(text, 6, 32);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
      sp.scale.set(R * (wide ? 0.56 : 0.28), R * 0.07, 1);
      sp.center.set(0, 0.5);
      return sp;
    };
    const tropo = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.4, R * 2.4),
      new THREE.MeshBasicMaterial({ color: 0xf47230, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    tropo.rotation.x = -Math.PI / 2;
    function buildAxis() {
      axis.clear();
      // The height axis stands on the vent.
      const e = state.exag, top = state.vmax, step = top > 30 ? 10 : 5, vx = 0, vz = 0, pts = [vx, 0, vz, vx, top * e, vz];
      for (let v = step; v <= top + 1e-6; v += step) {
        pts.push(vx, v * e, vz, vx + R * 0.03, v * e, vz);
        const sp = label(`${v} km`);
        sp.position.set(vx + R * 0.045, v * e, vz);
        axis.add(sp);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      axis.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: dark ? 0xbfc7ce : 0x30363c })));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(R * 0.02, R * 0.05, 12), new THREE.MeshBasicMaterial({ color: dark ? 0xffffff : 0x111111 }));
      cone.position.set(vx, R * 0.025, vz);
      axis.add(cone);
      if (event.tropopause?.km) {
        tropo.position.set(0, event.tropopause.km * e, 0);
        axis.add(tropo);
        const sp = label(`${t("tropopause")} ${event.tropopause.km.toFixed(1)} km`, dark ? "#f18a59" : "#b0480f", true);
        sp.position.set(-R * 0.4, event.tropopause.km * e, -R * 1.2);
        axis.add(sp);
      }
    }
    // Nodes of the frame as points: the followed cloud, and the other nodes smaller and translucent so that the cloud stands out.
    const n = g.nx * g.ny, nodeKm = g.dlat * KM_PER_DEG;
    const cloud = (size, opacity) => {
      const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, vertexColors: true, sizeAttenuation: true, transparent: opacity < 1, opacity, depthWrite: opacity === 1 }));
      pts.frustumCulled = false;
      scene.add(pts);
      return { geo, pos, col, m: 0 };
    };
    const rest = cloud(nodeKm * 1.1, 0.4), main = cloud(nodeKm * 1.7, 1);
    // three.js takes vertex colours as linear values and encodes the output as sRGB.
    const lin = Float32Array.from({ length: 256 }, (_, c) => { const u = c / 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; });
    function fill() {
      const fr = state.frame;
      rest.m = 0; main.m = 0;
      if (fr) {
        const e = state.exag, lut = HEIGHT_LUT, vmax = state.vmax, anyFollowed = F.slots.some((s) => s.n > 0);
        for (let r = 0; r < g.ny; r++) {
          const z = zKm(g.lat0 - r * g.dlat);
          for (let q = 0; q < g.nx; q++) {
            const k = r * g.nx + q, c = fr.cls[k];
            if (c === 0 || fr.h[k] === 0 || (!state.all && c < 2)) continue;
            const v = store.height(fr, k), i = Math.max(0, Math.min(255, Math.round((v / vmax) * 255))) * 3;
            const o = c >= 2 || !anyFollowed ? main : rest, m = o.m++;
            o.pos[m * 3] = xKm(g.lon0 + q * g.dlon); o.pos[m * 3 + 1] = Math.max(0, v) * e; o.pos[m * 3 + 2] = z;
            o.col[m * 3] = lin[lut[i]]; o.col[m * 3 + 1] = lin[lut[i + 1]]; o.col[m * 3 + 2] = lin[lut[i + 2]];
          }
        }
      }
      for (const o of [rest, main]) {
        o.geo.setDrawRange(0, o.m);
        o.geo.attributes.position.needsUpdate = true;
        o.geo.attributes.color.needsUpdate = true;
      }
    }
    function render() {
      const W = stage.clientWidth, H = stage.clientHeight;
      if (renderer.domElement.width !== Math.round(W * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(H * renderer.getPixelRatio())) {
        renderer.setSize(W, H, false);
        cam.aspect = W / H; cam.updateProjectionMatrix();
      }
      renderer.render(scene, cam);
    }
    controls.addEventListener("change", render);
    buildAxis();
    scene3 = { fill, render, buildAxis, controls, addCoast };
  }

  async function redraw() {
    if (state.mode === "map") drawMap();
    else if (scene3) { scene3.fill(); scene3.render(); }
  }
  let ticket = 0;
  async function show(i) {
    state.i = Math.max(0, Math.min(F.slots.length - 1, i));
    slider.value = state.i;
    const s = F.slots[state.i], mine = ++ticket;
    clock.textContent = slotLabel(s.t);
    info.textContent = t("viewer_slot_info", { n: (state.i + 1).toString(), total: F.slots.length.toString() })
      + (s.n ? ` · ${t("viewer_followed_nodes", { n: s.n.toLocaleString("en-US") })}` : ` · ${t("viewer_no_cloud")}`)
      + (s.off ? ` · ${t("viewer_offset", { v: (s.off > 0 ? "−" : "+") + Math.abs(s.off).toFixed(2) })}` : "");
    opts.onTime?.(s.t);
    try {
      const fr = await store.get(state.i);
      if (mine !== ticket) return;
      state.frame = fr;
      msg.hidden = true;
      redraw();
      for (const k of [state.i + 1, state.i + 2, state.i - 1]) if (k >= 0 && k < F.slots.length) store.get(k).catch(() => {});
    } catch (e) {
      if (mine !== ticket) return;
      msg.textContent = t("viewer_failed");
      msg.hidden = false;
    }
  }
  function stop() { clearInterval(state.playing); state.playing = null; play.textContent = "▶"; play.setAttribute("aria-label", t("viewer_play")); }
  play.addEventListener("click", () => {
    if (state.playing) { stop(); return; }
    play.textContent = "❚❚"; play.setAttribute("aria-label", t("viewer_pause"));
    state.playing = setInterval(() => show(state.i + 1 >= F.slots.length ? 0 : state.i + 1), 420);
  });
  prev.addEventListener("click", () => { stop(); show(state.i - 1); });
  next.addEventListener("click", () => { stop(); show(state.i + 1); });
  slider.addEventListener("input", () => { stop(); show(Number(slider.value)); });
  chkAll.addEventListener("change", () => { state.all = chkAll.checked; redraw(); });
  chkBt.addEventListener("change", () => { state.bt = chkBt.checked; redraw(); });
  exag.addEventListener("input", () => {
    state.exag = Number(exag.value); exagLabel.textContent = `×${state.exag}`;
    if (scene3) { scene3.buildAxis(); redraw(); }
  });
  let loading3d = null;
  async function setMode(mode) {
    state.mode = mode;
    btnMap.setAttribute("aria-pressed", String(mode === "map"));
    btn3d.setAttribute("aria-pressed", String(mode === "3d"));
    canvas.hidden = mode !== "map"; three.hidden = mode !== "3d"; exagWrap.hidden = mode !== "3d"; if (btLabel) btLabel.hidden = mode !== "map";
    readout.hidden = true;
    if (mode === "3d" && !scene3) {
      msg.textContent = t("loading"); msg.hidden = false;
      try { await (loading3d ??= init3d().catch((e) => { loading3d = null; throw e; })); msg.hidden = true; }
      catch (e) {
        msg.textContent = t("viewer_no_webgl"); state.mode = "map"; canvas.hidden = false; three.hidden = true;
        btnMap.setAttribute("aria-pressed", "true"); btn3d.setAttribute("aria-pressed", "false");
        return;
      }
      if (state.mode !== "3d") { redraw(); return; }
    }
    redraw();
  }
  btnMap.addEventListener("click", () => setMode("map"));
  btn3d.addEventListener("click", () => setMode("3d"));
  let stageW = 0;  // a change of height alone (the address bar of a phone) keeps the view
  new ResizeObserver(() => { if (stage.clientWidth !== stageW) { stageW = stage.clientWidth; view.fitted = false; } redraw(); }).observe(stage);
  await show(state.i);
  // A small series is fetched whole in the background, so that the slider and the animation run without waiting.
  if ((F.bytes || 0) <= 30e6 && store.fits) (async () => { for (let k = 0; k < F.slots.length; k++) { try { await store.get(k); } catch (e) { break; } } })();
  return { show(iso) { const k = F.slots.findIndex((s) => s.t === iso); if (k >= 0) show(k); }, store };
}
