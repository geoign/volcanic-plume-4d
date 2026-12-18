"""Build the database of the site from the outputs of the research project.

For every solved event (a trial series, an older series or a finished product) this writes

* the light part, kept in this repository: ``db/events/<id>.json`` (facts, texts, time series,
  where the heavy files are), ``db/tracks/<id>.csv`` (the table of the followed cloud),
  ``db/thumbs/<id>.png``, and one line in ``db/index.json`` and ``db/events.csv``;
* the heavy part, staged in the folder ``stage`` of ``local.toml`` and sent to the file server by
  ``tools/sync_heavy.py``: one compressed height field per slot for the viewer
  (``<id>/frames/``), the height maps as cloud-optimised GeoTIFFs (``<id>/cog/``), the outlines,
  figures and tables of the project.

Eruptions of Volcanoes of the World without a solved event (``db/gvp_eruptions.csv``, made by
``tools/build_gvp.py``) get a page as well, with the reason why nothing is solved.

An event is exported again only when its inputs changed (``--force`` exports all).

Usage: build_db.py [ID ...] [--force] [--workers 6] [--light]
"""

import argparse
import csv
import gzip
import hashlib
import json
import math
import re
import shutil
import sys
import tomllib
import warnings
from concurrent.futures import ProcessPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np

sys.stdout.reconfigure(encoding="utf-8")
REPO = Path(__file__).resolve().parents[1]
HEAVY_URL = "https://gis.ikgm.net/volcanicplume4d"
FORMAT = 4  # raise to export every event again
MAX_NODES = 260_000  # a larger window is reduced by two for the viewer
MAX_COST, MIN_DISTINCT = 0.4, 0.2  # plume4d.postproc.match_mask
H_OFFSET, H_SCALE, BT_OFFSET = -5.0, 0.01, 150.0
RANKS = ("A", "B", "C", "N", "X")
NOINDEX = '<meta name="robots" content="noindex, nofollow">'
REGIONS = {
    "indonesia": ("Indonesia", "インドネシア"), "philippines": ("Philippines", "フィリピン"), "melanesia": ("Melanesia and the south-west Pacific", "メラネシア・南西太平洋"),
    "japan": ("Japan", "日本"), "kamchatka": ("Kamchatka and the Kuril Islands", "カムチャツカ・千島"), "alaska": ("Alaska and the Aleutians", "アラスカ・アリューシャン"),
    "hawaii": ("Hawaii", "ハワイ"), "central_america": ("Mexico, Central America and the Caribbean", "メキシコ・中米・カリブ"),
    "south_america": ("South America", "南米"), "europe_africa": ("Europe and Africa", "ヨーロッパ・アフリカ"),
}
SAT_JA = (("Himawari-", "ひまわり "), ("GEO-KOMPSAT-2A", "GK-2A"), ("(JMA)", "(気象庁)"), ("(KMA)", "(韓国気象庁)"), (" and ", " と "))
MONTHS = "January February March April May June July August September October November December".split()
PAIR_CLASS = {
    "good": ("both views within 70 degrees of the zenith", "2 機とも天頂角 70 度以内"),
    "oblique": ("one view between 70 and 78 degrees from the zenith", "片方の天頂角が 70〜78 度"),
    "weak": ("expected error above 2 km: a short baseline or uncertain navigation", "基線が短いか航法の誤差が大きく、見込みの誤差が 2 km を超える"),
    "limb": ("one view between 78 and 82 degrees from the zenith, near the limb", "片方が天頂角 78〜82 度で地球の縁に近い"),
}


def table(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(line for line in f if not line.startswith("#")))


def num(text, digits: int | None = None):
    """A number of a table, or None for an empty or non-numeric field."""
    try:
        v = float(text)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(v):
        return None
    return round(v, digits) if digits is not None else v


def option(text: str, name: str, default=None):
    m = re.search(rf"{re.escape(name)}\s+(\S+)", text or "")
    return m.group(1) if m else default


def date_en(day: date) -> str:
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def date_ja(day: date) -> str:
    return f"{day.year}年{day.month}月{day.day}日"


def sources_ja(text: str) -> str:
    for a, b in SAT_JA:
        text = text.replace(a, b)
    return re.sub(r"ひまわり (\d)", r"ひまわり \1 号", text)


def attribution(sources: str, year: int) -> tuple[str, str]:
    agencies = set(re.findall(r"\((\w+)\)", sources))
    whose = "either agency" if len(agencies) == 2 else "that agency" if len(agencies) == 1 else "these agencies"
    en = f"Derived in this work from {sources} data; not an official product of {whose}."
    ja = f"本研究で {sources_ja(sources)} のデータから導出したもので、{'この機関' if len(agencies) == 1 else 'これらの機関'}の公式プロダクトではありません。"
    if "EUMETSAT" in agencies:
        en += f" Contains modified EUMETSAT Meteosat data {year}."
        ja += f" Contains modified EUMETSAT Meteosat data {year}."
    return en, ja


# ---------------------------------------------------------------------------------------------
# Heavy part of one event (runs in a worker process)
# ---------------------------------------------------------------------------------------------

def copy_figure(src: Path, dst: Path, stamp: str | None) -> None:
    """Copy a figure of the project; with a stamp, add that line of credit on a white strip under the image."""
    if not stamp or src.suffix.lower() != ".png":
        shutil.copy(src, dst)
        return
    from matplotlib import font_manager
    from PIL import Image, ImageDraw, ImageFont
    im = Image.open(src).convert("RGB")
    size = max(10, round(im.width / 145))
    font = ImageFont.truetype(font_manager.findfont("DejaVu Sans"), size)
    out = Image.new("RGB", (im.width, im.height + size * 2), "white")
    out.paste(im, (0, 0))
    ImageDraw.Draw(out).text((round(im.width * 0.006), im.height + size // 3), stamp, fill=(0, 0, 0), font=font)
    out.save(dst, optimize=True)


def signature(job: dict) -> str:
    h = hashlib.sha1(json.dumps({k: job[k] for k in ("id", "kind", "vent", "ceiling", "floor", "bt_ok", "title", "attribution", "figures", "offsets")}
                                | {"cold_mask": job.get("cold_mask"), "reference": job.get("reference")} | ({"stamp": job["stamp"]} if job.get("stamp") else {}), sort_keys=True).encode())
    h.update(str(FORMAT).encode())
    for p in job["inputs"]:
        st = Path(p).stat()
        h.update(f"{Path(p).name}:{st.st_size}:{int(st.st_mtime)}".encode())
    return h.hexdigest()


def reduce2(a: np.ndarray, how: str) -> np.ndarray:
    """Halve a field: the median of the valid heights, the highest class, the mean temperature of each 2 x 2 block."""
    ny, nx = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
    b = a[:ny, :nx].reshape(ny // 2, 2, nx // 2, 2).swapaxes(1, 2).reshape(ny // 2, nx // 2, 4)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        return {"median": np.nanmedian, "max": np.max, "mean": np.nanmean}[how](b, axis=2)


def encode(h_km: np.ndarray, cls: np.ndarray, bt: np.ndarray | None) -> bytes:
    hq = np.where(np.isfinite(h_km), np.clip(np.round((h_km - H_OFFSET) / H_SCALE), 1, 65535), 0).astype("<u2")
    parts = [hq.tobytes(), cls.astype(np.uint8).tobytes()]
    if bt is not None:
        parts.append(np.where(np.isfinite(bt), np.clip(np.round(bt - BT_OFFSET), 1, 255), 0).astype(np.uint8).tobytes())
    return gzip.compress(b"".join(parts), compresslevel=6, mtime=0)


def coastline(gshhg: str, lon0: float, lon1: float, lat0: float, lat1: float) -> list:
    """Coastlines of GSHHG (level 1, high resolution) inside a window; longitudes as in the window (they may exceed 180)."""
    import geopandas as gpd
    from shapely.geometry import box

    src = Path(gshhg) / "h" / "GSHHS_h_L1.shp"
    lines = []
    for shift in (0.0, 360.0):  # the shapefile has longitudes from -180 to 180
        a, b = max(lon0 - shift, -180.0), min(lon1 - shift, 180.0)
        if a >= b:
            continue
        win = box(a, lat0, b, lat1)
        g = gpd.read_file(src, bbox=(a, lat0, b, lat1))
        for geom in g.geometry:
            for poly in getattr(geom, "geoms", [geom]):
                part = poly.exterior.intersection(win)
                for ln in getattr(part, "geoms", [part]):
                    if ln.geom_type != "LineString" or ln.length < 0.01:
                        continue
                    ln = ln.simplify(0.004)
                    lines.append([[round(x + shift, 3), round(y, 3)] for x, y in ln.coords])
    return lines


def write_cog(dest: Path, h_km: np.ndarray, lon0: float, lat0: float, dlon: float, dlat: float, tags: dict) -> list[Path]:
    """Heights [km] as a cloud-optimised GeoTIFF; a grid across the 180th meridian gives two files (_W and _E)."""
    import rasterio
    from osgeo import gdal
    from rasterio.transform import from_origin

    nx = h_km.shape[1]
    lon_last = lon0 + dlon * (nx - 1)
    if lon0 >= 180.0:
        pieces = [("", slice(0, nx), lon0 - 360.0)]
    elif lon_last <= 180.0:
        pieces = [("", slice(0, nx), lon0)]
    else:
        k = int(math.ceil((180.0 - lon0) / dlon - 1e-9))  # first column east of 180
        pieces = [("_W", slice(0, k), lon0), ("_E", slice(k, nx), lon0 + dlon * k - 360.0)]
    out = []
    for suffix, cols, west in pieces:
        part = h_km[:, cols]
        path = dest.with_name(dest.stem + suffix + ".tif")
        tmp = path.with_suffix(".tmp.tif")
        tf = from_origin(west - dlon / 2.0, lat0 + dlat / 2.0, dlon, dlat)
        with rasterio.open(tmp, "w", driver="GTiff", height=part.shape[0], width=part.shape[1], count=1, dtype="float32", crs="EPSG:4326", transform=tf,
                           nodata=-9999.0) as dst:
            dst.write(np.where(np.isfinite(part), np.round(part, 2), -9999.0).astype("float32"), 1)
            dst.update_tags(**tags)
            dst.set_band_description(1, "cloud-top height above sea level [km]")
        gdal.Translate(str(path), str(tmp), format="COG", creationOptions=["COMPRESS=DEFLATE", "PREDICTOR=YES", "RESAMPLING=NEAREST", "OVERVIEWS=NONE"])
        tmp.unlink()
        out.append(path)
    return out


def draw_maps(path: Path, panels: list, grid: dict, coast: list, vent, vmax: float, floor: float, attribution: str, title: str, thumb: Path | None, ref_index: int | None):
    """Height maps of selected slots (no satellite image in the backdrop), and the small map of the reference slot."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import FuncFormatter, MaxNLocator

    lon = grid["lon0"] + grid["dlon"] * np.arange(grid["nx"])
    lat = grid["lat0"] - grid["dlat"] * np.arange(grid["ny"])
    aspect = 1.0 / max(math.cos(math.radians(float(np.mean(lat)))), 0.2)
    cmap = plt.get_cmap("viridis").copy()

    def panel(ax, p, small=False):
        ax.set_facecolor("#dfe3e6")
        show = np.where((p["cls"] > 0) & (p["h"] >= 0.5 * floor), p["h"], np.nan)
        im = ax.pcolormesh(lon, lat, show, vmin=0, vmax=vmax, cmap=cmap, shading="nearest", rasterized=True)
        for ln in coast:
            a = np.asarray(ln)
            ax.plot(a[:, 0], a[:, 1], color="#30363c", lw=0.5)
        if (p["cls"] >= 2).any():
            ax.contour(lon, lat, (p["cls"] >= 2).astype(float), levels=[0.5], colors="k", linewidths=0.9)
        ax.plot(vent[0], vent[1], marker="^", ms=7 if not small else 6, mfc="white", mec="k", mew=1.0, zorder=5)
        ax.set_xlim(lon[0], lon[-1])
        ax.set_ylim(lat[-1], lat[0])
        ax.set_aspect(aspect)
        ax.tick_params(labelsize=6.5, length=2)
        ax.xaxis.set_major_locator(MaxNLocator(5 if not small else 4))
        ax.yaxis.set_major_locator(MaxNLocator(6 if not small else 5))
        ax.xaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:g}°E" if v <= 180 else f"{360 - v:g}°W"))
        ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{abs(v):g}°{'N' if v >= 0 else 'S'}"))
        return im

    n = len(panels)
    if n:
        cols = min(4, n)
        rows_ = math.ceil(n / cols)
        fig, axes = plt.subplots(rows_, cols, figsize=(3.3 * cols + 0.9, 3.1 * rows_ + 0.9), squeeze=False)
        im = None
        for ax, p in zip(axes.ravel(), panels):
            im = panel(ax, p)
            ax.set_title(p["label"], fontsize=8)
        for ax in axes.ravel()[n:]:
            ax.axis("off")
        fig.suptitle(title, fontsize=10, y=0.995)
        fig.subplots_adjust(left=0.05, right=0.9, top=0.9 if rows_ > 1 else 0.86, bottom=0.11 if rows_ > 1 else 0.17, wspace=0.22, hspace=0.25)
        cax = fig.add_axes([0.92, 0.25, 0.012, 0.5])
        cb = fig.colorbar(im, cax=cax)
        cb.set_label("stereo height above sea level (km); black line: the followed cloud", fontsize=7)
        cb.ax.tick_params(labelsize=7)
        fig.text(0.01, 0.012, attribution + " Coastline: GSHHG (Wessel and Smith, 1996).", fontsize=6.2, ha="left", va="bottom", wrap=True)
        fig.savefig(path, dpi=130)
        plt.close(fig)
    if thumb is not None and n:
        p = panels[ref_index if ref_index is not None else n // 2]
        fig = plt.figure(figsize=(4.2, 3.6))
        ax = fig.add_axes([0.12, 0.2, 0.7, 0.72])
        im = panel(ax, p, small=True)
        ax.set_title(p["label"], fontsize=8)
        cax = fig.add_axes([0.84, 0.2, 0.022, 0.72])
        cb = fig.colorbar(im, cax=cax)
        cb.ax.tick_params(labelsize=6.5)
        cb.set_label("height (km)", fontsize=7, labelpad=2)
        words, lines, cur = (attribution + " Coastline: GSHHG (Wessel and Smith, 1996).").split(), [], ""
        for w in words:
            if len(cur) + len(w) > 92:
                lines.append(cur)
                cur = w
            else:
                cur = (cur + " " + w).strip()
        lines.append(cur)
        fig.text(0.02, 0.01, "\n".join(lines), fontsize=5.2, ha="left", va="bottom", linespacing=1.15)
        fig.savefig(thumb, dpi=110)
        plt.close(fig)


def heavy_series(job: dict) -> dict:
    """Frames, GeoTIFFs, figures and tables of a series of solved slots (a trial or an older series)."""
    import h5py  # noqa: F401  (before GDAL on the computer of the project)

    out = Path(job["stage"]) / job["id"]
    man_path = out / "manifest.json"
    sig = signature(job)
    if man_path.exists() and not job["force"]:
        old = json.loads(man_path.read_text(encoding="utf-8"))
        if old.get("signature") == sig:
            return old
    if out.exists():
        shutil.rmtree(out)
    (out / "frames").mkdir(parents=True)
    (out / "cog").mkdir()
    folder = Path(job["folder"])
    files = {datetime.strptime(p.stem[2:], "%Y%m%d_%H%M").strftime("%Y-%m-%dT%H:%M"): p for p in sorted(folder.glob("h_*.npz"))}
    slots = [s for s in (job["slots"] or sorted(files)) if s in files]
    if not slots:
        # A trial of the visible bands alone: its figure, no frames of the infrared pair.
        (out / "fig").mkdir()
        figures = []
        for name, kind in job["figures"]:
            if (folder / name).exists():
                copy_figure(folder / name, out / "fig" / name, job.get("stamp") if kind == "project" else None)
                figures.append({"f": name, "kind": kind})
        man = {"signature": sig, "format": FORMAT, "grid": None, "step": 1, "layers": [], "h_offset": H_OFFSET, "h_scale": H_SCALE, "bt_offset": BT_OFFSET,
               "floor": job["floor"], "ceiling": job["ceiling"], "vmax": job["vmax"] or 20.0, "frames": [], "cogs": [], "figures": figures, "files": [], "frame_bytes": 0}
        man_path.write_text(json.dumps(man, separators=(",", ":")), encoding="utf-8")
        return man
    masks = {}
    if (folder / "track.npz").exists():
        with np.load(folder / "track.npz") as z:
            for t, m in zip(z["t_slot"], z["mask"]):
                masks[datetime.fromtimestamp(float(t), timezone.utc).strftime("%Y-%m-%dT%H:%M")] = m
    with np.load(files[slots[0]]) as z:
        lon0, lat0, dlon, dlat, nx, ny = (float(v) for v in z["grid"])
    nx, ny = int(nx), int(ny)
    vlon, vlat = job["vent"]
    # Window of the viewer: the followed cloud of all slots with a margin, and the surroundings of the vent.
    half = 1.6
    w, e, s, n = vlon - half / max(math.cos(math.radians(vlat)), 0.3), vlon + half / max(math.cos(math.radians(vlat)), 0.3), vlat - half, vlat + half
    union = np.zeros((ny, nx), bool)
    for m in masks.values():
        union |= m
    cold = job.get("cold_mask")  # a series that was not tracked: the cold cloud around the vent stands for the eruption cloud
    if cold:
        glon, glat = np.meshgrid(lon0 + dlon * np.arange(nx), lat0 - dlat * np.arange(ny))
        near = np.hypot((glon - vlon) * math.cos(math.radians(vlat)), glat - vlat) * 111.19 <= cold["within_km"]
        w, e, n, s = lon0, lon0 + dlon * (nx - 1), lat0, lat0 - dlat * (ny - 1)
    if union.any():
        r, c = np.where(union)
        w, e = min(w, lon0 + dlon * c.min() - 0.5), max(e, lon0 + dlon * c.max() + 0.5)
        n, s = max(n, lat0 - dlat * r.min() + 0.5), min(s, lat0 - dlat * r.max() - 0.5)
    c0, c1 = max(0, int(math.floor((w - lon0) / dlon))), min(nx, int(math.ceil((e - lon0) / dlon)) + 1)
    r0, r1 = max(0, int(math.floor((lat0 - n) / dlat))), min(ny, int(math.ceil((lat0 - s) / dlat)) + 1)
    step = 2 if (c1 - c0) * (r1 - r0) > MAX_NODES else 1
    if step == 2:
        c1, r1 = c0 + (c1 - c0) // 2 * 2, r0 + (r1 - r0) // 2 * 2
    grid = {"lon0": round(lon0 + dlon * c0 + (dlon / 2 if step == 2 else 0), 5), "lat0": round(lat0 - dlat * r0 - (dlat / 2 if step == 2 else 0), 5),
            "dlon": round(dlon * step, 5), "dlat": round(dlat * step, 5), "nx": (c1 - c0) // step, "ny": (r1 - r0) // step}
    coast = coastline(job["gshhg"], lon0 + dlon * c0, lon0 + dlon * (c1 - 1), lat0 - dlat * (r1 - 1), lat0 - dlat * r0)
    (out / "coast.json").write_text(json.dumps(coast, separators=(",", ":")), encoding="utf-8")

    followed = [s for s in slots if s in masks and masks[s].any()]
    wanted = followed if followed else slots
    if cold:
        wanted = [s for s in slots if s >= (job["reference"] or slots[0])] or slots
    pick = sorted({wanted[int(round(i))] for i in np.linspace(0, len(wanted) - 1, min(8, len(wanted)))} | ({job["reference"]} if job["reference"] in wanted else set()))
    if len(pick) > 8:
        pick = [p for p in pick if p == job["reference"]] + [p for p in pick if p != job["reference"]][: 7]
        pick.sort()
    panels, frames, cogs, high = [], [], [], []
    ceiling, floor = job["ceiling"], job["floor"]
    for slot in slots:
        with np.load(files[slot]) as z:
            h, cost, distinct, bt = z["h"], z["cost"], z["distinct"], z["bt_h8"]
        off = job["offsets"].get(slot, 0.0)
        keep = (cost < MAX_COST) & (distinct > MIN_DISTINCT) & np.isfinite(h)
        hk = np.where(keep, h / 1000.0 - off, np.nan).astype(np.float32)
        cls = keep.astype(np.uint8)
        m = masks.get(slot)
        if cold:
            m = keep & near & (bt < cold["bt_below_K"])
            masks[slot] = m
        if m is not None:
            cls[m & keep] = 2
            if ceiling:
                cls[m & keep & (hk >= ceiling - 0.5)] = 3
        t = datetime.strptime(slot, "%Y-%m-%dT%H:%M")
        tags = {"TIFFTAG_IMAGEDESCRIPTION": f"{job['title']}: stereo cloud-top height above sea level [km], slot {slot} UTC. {job['attribution']} "
                                            f"Each node is an accepted match of the two images; {off:+.2f} km were taken off this slot (surface check). "
                                            f"VolcanicPlume4D database, {HEAVY_URL}/", "slot_utc": slot, "surface_offset_km": f"{off:+.2f}", "units": "km"}
        for p in write_cog(out / "cog" / f"height_km_{t:%Y%m%d_%H%M}.tif", hk, lon0, lat0, dlon, dlat, tags):
            cogs.append({"f": p.name, "bytes": p.stat().st_size})
        hw, cw, bw = hk[r0:r1, c0:c1], cls[r0:r1, c0:c1], bt[r0:r1, c0:c1].astype(np.float32)
        if step == 2:
            hw, cw, bw = reduce2(hw, "median"), reduce2(cw, "max"), reduce2(bw, "mean")
            hw = np.where(cw > 0, hw, np.nan)
        name = f"{t:%Y%m%d_%H%M}.bin"
        (out / "frames" / name).write_bytes(encode(hw, cw, bw if job["bt_ok"] else None))
        frames.append({"t": slot, "f": name, "n": int((cw == 2).sum()), "off": round(off, 2)})
        if (cw == 2).any():
            high.append(float(np.nanpercentile(hw[cw == 2], 99)))
        if slot in pick:
            panels.append({"label": f"{t.day} {MONTHS[t.month - 1][:3]} {t:%H:%M} UTC", "h": hw, "cls": cw, "slot": slot})
    vmax = job["vmax"] or (20.0 if not high or max(high) <= 19.0 else float(math.ceil((max(high) + 2.0) / 5.0) * 5))
    ref_index = next((i for i, p in enumerate(panels) if p["slot"] == job["reference"]), None)
    (out / "fig").mkdir()
    draw_maps(out / "fig" / "maps.png", panels, grid, coast, (vlon, vlat), vmax, floor, job["attribution"], job["title"], Path(job["thumb"]), ref_index)
    figures = [{"f": "maps.png", "kind": "maps"}] if panels else []
    for name, kind in job["figures"]:
        src = folder / name
        if src.exists():
            copy_figure(src, out / "fig" / name, job.get("stamp") if kind == "project" else None)
            figures.append({"f": name, "kind": kind})
    files_out = []
    for name in ("gis/track.gpkg",):
        src = folder / name
        if src.exists():
            shutil.copy(src, out / Path(name).name)
            files_out.append({"f": Path(name).name, "bytes": src.stat().st_size})
    (out / "cog" / "urls.txt").write_text("".join(f"{HEAVY_URL}/{job['id']}/cog/{c['f']}\n" for c in cogs), encoding="utf-8")
    man = {"signature": sig, "format": FORMAT, "grid": grid, "step": step, "layers": ["h", "cls"] + (["bt"] if job["bt_ok"] else []), "h_offset": H_OFFSET,
           "h_scale": H_SCALE, "bt_offset": BT_OFFSET, "floor": floor, "ceiling": ceiling, "vmax": vmax, "frames": frames, "cogs": cogs, "figures": figures,
           "files": files_out, "frame_bytes": sum((out / "frames" / f["f"]).stat().st_size for f in frames)}
    man_path.write_text(json.dumps(man, separators=(",", ":")), encoding="utf-8")
    return man


def heavy_product(job: dict) -> dict:
    """Frames and figures of a finished product (NetCDF files that follow one another in time, on grids of the same spacing)."""
    import h5py  # noqa: F401
    import netCDF4

    out = Path(job["stage"]) / job["id"]
    man_path = out / "manifest.json"
    sig = signature(job)
    if man_path.exists() and not job["force"]:
        old = json.loads(man_path.read_text(encoding="utf-8"))
        if old.get("signature") == sig:
            return old
    if out.exists():
        shutil.rmtree(out)
    (out / "frames").mkdir(parents=True)
    (out / "fig").mkdir()
    (out / "cog").mkdir()
    sets = [netCDF4.Dataset(p) for p in job["products"]]
    dlon = round(float(sets[0]["lon"][1] - sets[0]["lon"][0]), 4)
    lon_w, lon_e = min(float(d["lon"][0]) for d in sets), max(float(d["lon"][-1]) for d in sets)
    lat_n, lat_s = max(float(d["lat"][:].max()) for d in sets), min(float(d["lat"][:].min()) for d in sets)
    step = job["step"]
    nx, ny = int(round((lon_e - lon_w) / dlon)) + 1, int(round((lat_n - lat_s) / dlon)) + 1
    nx, ny = nx // step * step, ny // step * step
    grid = {"lon0": round(lon_w + dlon * (step - 1) / 2, 5), "lat0": round(lat_n - dlon * (step - 1) / 2, 5), "dlon": round(dlon * step, 5), "dlat": round(dlon * step, 5),
            "nx": nx // step, "ny": ny // step}
    coast = coastline(job["gshhg"], lon_w, lon_e, lat_s, lat_n)
    (out / "coast.json").write_text(json.dumps(coast, separators=(",", ":")), encoding="utf-8")
    takeover = [datetime.fromisoformat(t).replace(tzinfo=timezone.utc).timestamp() if t else -math.inf for t in job["takeover"]]
    frames, series, panels, cogs = [], [], [], []
    cell_km2 = lambda lat: (111.19 * dlon) ** 2 * np.cos(np.radians(lat))
    for k, d in enumerate(sets):
        lat = d["lat"][:].astype(float)
        north_first = lat[0] > lat[-1]
        c0 = int(round((float(d["lon"][0]) - lon_w) / dlon))
        r0 = int(round((lat_n - float(lat.max())) / dlon))
        area = cell_km2(np.sort(lat)[::-1])[:, None]
        t_next = takeover[k + 1] if k + 1 < len(sets) else math.inf
        times = netCDF4.num2date(d["time"][:], d["time"].units, only_use_cftime_datetimes=False)
        for i, when in enumerate(times):
            t = when.replace(tzinfo=timezone.utc).timestamp()
            if not (takeover[k] <= t < t_next):
                continue
            h = np.ma.filled(d["height"][i], np.nan).astype(np.float32) / 1000.0
            plume = np.ma.filled(d["plume"][i], 0).astype(bool)
            bt = np.ma.filled(d["bt"][i], np.nan).astype(np.float32)
            if not north_first:
                h, plume, bt = h[::-1], plume[::-1], bt[::-1]
            cls = np.isfinite(h).astype(np.uint8)
            cls[plume & np.isfinite(h)] = 2
            slot = datetime.fromtimestamp(float(t), timezone.utc)
            tags = {"TIFFTAG_IMAGEDESCRIPTION": f"{job['title']}: stereo cloud-top height above sea level [km], slot {slot:%Y-%m-%dT%H:%M} UTC. {job['attribution']} "
                                                f"VolcanicPlume4D database, {HEAVY_URL}/", "slot_utc": f"{slot:%Y-%m-%dT%H:%M}", "units": "km"}
            for q in write_cog(out / "cog" / f"height_km_{slot:%Y%m%d_%H%M}.tif", h, round(float(d["lon"][0]), 4), round(float(lat.max()), 4), dlon, dlon, tags):
                cogs.append({"f": q.name, "bytes": q.stat().st_size})
            hv = h[cls == 2]
            series.append({"slot": f"{slot:%Y-%m-%dT%H:%M}", "area_km2": round(float((area * (cls == 2)).sum())), "n": int(hv.size),
                           **{f"h_p{q}_km": (round(float(np.percentile(hv, q)), 2) if hv.size else None) for q in (50, 90, 99)},
                           "h_max_km": round(float(hv.max()), 2) if hv.size else None,
                           "bt_min_K": round(float(np.nanmin(bt[cls == 2])), 1) if hv.size and np.isfinite(bt[cls == 2]).any() else None})
            full_h, full_c, full_b = np.full((ny, nx), np.nan, np.float32), np.zeros((ny, nx), np.uint8), np.full((ny, nx), np.nan, np.float32)
            hh, ww = min(h.shape[0], ny - r0), min(h.shape[1], nx - c0)
            full_h[r0:r0 + hh, c0:c0 + ww], full_c[r0:r0 + hh, c0:c0 + ww], full_b[r0:r0 + hh, c0:c0 + ww] = h[:hh, :ww], cls[:hh, :ww], bt[:hh, :ww]
            if step == 2:
                full_h, full_c, full_b = reduce2(full_h, "median"), reduce2(full_c, "max"), reduce2(full_b, "mean")
                full_h = np.where(full_c > 0, full_h, np.nan)
            name = f"{slot:%Y%m%d_%H%M}.bin"
            (out / "frames" / name).write_bytes(encode(full_h, full_c, full_b if job["bt_ok"] else None))
            frames.append({"t": f"{slot:%Y-%m-%dT%H:%M}", "f": name, "n": int((full_c == 2).sum()), "off": 0.0})
            if f"{slot:%Y-%m-%dT%H:%M}" in job["panel_slots"]:
                panels.append({"label": f"{slot.day} {MONTHS[slot.month - 1][:3]} {slot:%H:%M} UTC", "h": full_h, "cls": full_c, "slot": f"{slot:%Y-%m-%dT%H:%M}"})
    ref_index = next((i for i, p in enumerate(panels) if p["slot"] == job["reference"]), None)
    draw_maps(out / "fig" / "maps.png", panels, grid, coast, tuple(job["vent"]), job["vmax"], job["floor"], job["attribution"], job["title"], Path(job["thumb"]), ref_index)
    figures = [{"f": "maps.png", "kind": "maps"}]
    files_out = []
    for src, kind in job["copies"]:
        src = Path(src)
        if not src.exists():
            continue
        if kind == "figure":
            shutil.copy(src, out / "fig" / src.name)
            figures.append({"f": src.name, "kind": "project"})
        else:
            dest = out / src.name
            if src.suffix == ".html":  # a stand-alone page of the project: keep it out of search engines (only the pages of the site are indexed)
                text = src.read_text(encoding="utf-8")
                if NOINDEX not in text:
                    text = text.replace("<head>", "<head>\n    " + NOINDEX, 1)
                if not dest.exists() or dest.stat().st_size != len(text.encode("utf-8")):
                    dest.write_text(text, encoding="utf-8", newline="")
            elif not dest.exists() or dest.stat().st_size != src.stat().st_size:
                shutil.copy(src, dest)
            files_out.append({"f": src.name, "bytes": dest.stat().st_size, "kind": kind})
    for src_dir in job.get("cog_dirs", []):  # outlines the project exported already
        for src in sorted(Path(src_dir).glob("*.gpkg")):
            shutil.copy(src, out / src.name)
            files_out.append({"f": src.name, "bytes": src.stat().st_size, "kind": "outline"})
    if cogs:
        (out / "cog" / "urls.txt").write_text("".join(f"{HEAVY_URL}/{job['id']}/cog/{c['f']}\n" for c in cogs), encoding="utf-8")
    man = {"signature": sig, "format": FORMAT, "grid": grid, "step": step, "layers": ["h", "cls"] + (["bt"] if job["bt_ok"] else []), "h_offset": H_OFFSET,
           "h_scale": H_SCALE, "bt_offset": BT_OFFSET, "floor": job["floor"], "ceiling": None, "vmax": job["vmax"], "frames": frames, "cogs": cogs, "figures": figures,
           "files": files_out, "series": series, "frame_bytes": sum((out / "frames" / f["f"]).stat().st_size for f in frames)}
    man_path.write_text(json.dumps(man, separators=(",", ":")), encoding="utf-8")
    return man


def heavy(job: dict) -> tuple[str, dict | None, str]:
    try:
        return job["id"], (heavy_product if job["kind"] == "product" else heavy_series)(job), ""
    except Exception as exc:  # one event must not stop the others
        import traceback

        return job["id"], None, f"{type(exc).__name__}: {exc}\n{traceback.format_exc()}"


# ---------------------------------------------------------------------------------------------
# Light part
# ---------------------------------------------------------------------------------------------

def reported_range(text: str | None):
    nums = [float(v) for v in re.findall(r"\d+(?:\.\d+)?", text or "")]
    return [min(nums), max(nums)] if nums else None


def satellites(sources: str) -> list[str]:
    return re.findall(r"Himawari-\d+|GOES-\d+|Meteosat-\d+|GEO-KOMPSAT-2A|GK-2A", sources)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*", help="export only these events (the index still lists all)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--light", action="store_true", help="do not export heavy files; use the manifests that exist")
    args = ap.parse_args()
    cfg = tomllib.loads((REPO / "local.toml").read_text(encoding="utf-8"))
    project, stage = Path(cfg["project"]), Path(cfg["stage"])
    stage.mkdir(parents=True, exist_ok=True)
    for sub in ("events", "tracks", "thumbs"):
        (REPO / "db" / sub).mkdir(parents=True, exist_ok=True)

    volcanoes = {r["key"]: r for r in table(REPO / "curation" / "volcanoes.csv")}
    by_number = {}
    for r in volcanoes.values():
        by_number.setdefault(int(r["gvp_number"]), r)
    eruptions = table(REPO / "db" / "gvp_eruptions.csv")
    candidates = table(REPO / "db" / "candidates.csv")
    hold = {r["id"]: r for r in table(REPO / "curation" / "hold.csv")}
    review = {r["id"]: r for r in table(REPO / "curation" / "human_review.csv")}
    extra = json.loads((REPO / "curation" / "extra_sources.json").read_text(encoding="utf-8"))

    trials = {}
    for name in ("trials.csv", "trials_survey.csv"):
        for r in table(project / "docs" / "candidates" / name):
            trials[r["trial"]] = r
    summary = {r["trial"]: r for r in table(project / "outputs" / "trials" / "summary.csv")}
    tropo = {r["trial"]: r for r in table(project / "outputs" / "trials" / "tropopause.csv")}

    sources = []  # every solved event: where its files are and how it was made
    for trial, row in trials.items():
        folder = project / "outputs" / "trials" / trial
        if trial in hold or not folder.is_dir() or not (any(folder.glob("h_*.npz")) or (folder / "vis.csv").exists()):
            continue
        lon, lat = (float(v) for v in row["vent"].split())
        # The date of the title (the local day for Fukutoku-Oka-no-Ba 2021 and Semeru 2022); the onset is given in UTC beside it.
        sources.append({"id": trial, "kind": "trial", "folder": str(folder), "title": row["title"], "vent": [lon, lat], "sources": row["sources"],
                        "date": datetime.strptime(trial.split("_")[1][:8], "%Y%m%d").date().isoformat(),
                        "platform": row["platform"], "partner": row["partner"], "bands": row["bands"], "track_options": row.get("track", ""),
                        "ceiling": num(option(row.get("track", ""), "--ceiling", row.get("h_max") or None)), "notes": row.get("notes", "")})
    for e in extra:
        e = dict(e)
        if "folder" in e:
            e["folder"] = str(project / e["folder"])
        sources.append(e)
    known = {s["id"] for s in sources}
    for path in sorted((REPO / "curation" / "events").glob("*.json")):
        if path.stem not in known and path.stem not in hold:
            print(f"note: curation/events/{path.name} has no solved series")

    jobs, light = [], {}
    for s in sources:
        folder = Path(s.get("folder", "."))
        track = table(folder / "track.csv") if (folder / "track.csv").exists() else []
        if not track and s["kind"] == "series" and (folder / "look.csv").exists():
            # A series that was not tracked: statistics of the cold cloud around the vent (scripts/dev/precursor_look.py).
            track = [{"slot": r["slot"], "area_km2": r["cloud_area_km2"], "h_p50_km": r["cloud_p50_km"], "h_p90_km": r["cloud_p90_km"], "h_p99_km": r["cloud_p99_km"],
                      "bt_min_K": r["bt_min_K"], "bt_median_K": r["bt_cloud_median_K"]} for r in table(folder / "look.csv")]
        if track and not any(r.get("reference") for r in track) and not s.get("reference"):
            # The rule of the project: the slot in which the followed cloud (300 km2 or more) is coldest in the median.
            big = [r for r in track if (num(r.get("area_km2")) or 0) >= 300 and num(r.get("bt_median_K")) is not None]
            if big:
                s["reference"] = min(big, key=lambda r: num(r["bt_median_K"]))["slot"]
        cur_path = REPO / "curation" / "events" / f"{s['id']}.json"
        cur = json.loads(cur_path.read_text(encoding="utf-8")) if cur_path.exists() else {}
        day = date.fromisoformat(s.get("date") or cur.get("event_date") or (track[0]["slot"][:10] if track else "1970-01-01"))
        att_en, att_ja = attribution(s["sources"], day.year)  # the year of the images
        ref = next((r for r in track if r.get("reference")), None)
        floor = num(option(s.get("track_options", ""), "--floor", s.get("floor", 9.0)))
        bt_ok = not s["platform"].startswith("sev")  # no Meteosat image data in the frames of the site
        figs = [("vent_series.png", "vent"), ("vis.png", "vis"), ("track.png", "project")]
        # A figure of the analysis shows the 10 um image of the reference satellite: with a Meteosat it gets the line EUMETSAT asks for.
        stamp = None if bt_ok else f"Contains modified EUMETSAT Meteosat data {day.year}."
        figs += [(f, "project") for f in s.get("figures", [])]
        job = {"id": s["id"], "kind": s["kind"], "stage": str(stage), "force": args.force, "vent": s["vent"], "ceiling": s.get("ceiling"), "floor": floor, "bt_ok": bt_ok, "stamp": stamp,
               "title": f"{s['title']}: stereo cloud-top height", "attribution": att_en, "figures": figs, "gshhg": cfg["gshhg"], "vmax": num(option(s.get("track_options", ""), "--vmax")),
               "thumb": str(REPO / "db" / "thumbs" / f"{s['id']}.png"), "reference": ref["slot"] if ref else s.get("reference"), "cold_mask": s.get("cold_mask")}
        if s["kind"] == "product":
            job.update({"products": [str(project / p) for p in s["products"]], "takeover": s["takeover"], "step": s.get("step", 2), "panel_slots": s["panel_slots"],
                        "copies": [(str(project / p), k) for p, k in s["copies"]], "cog_dirs": [str(project / p) for p in s.get("cog_dirs", [])], "offsets": {},
                        "floor": s["floor"], "vmax": s["vmax"],
                        "inputs": [str(project / p) for p in s["products"]]})
        else:
            job.update({"folder": str(folder), "slots": [r["slot"] for r in track], "offsets": {r["slot"]: num(r.get("land_offset_km")) or 0.0 for r in track},
                        "inputs": [str(p) for p in sorted(folder.glob("h_*.npz"))] + [str(folder / n) for n in ("track.csv", "track.npz", "look.csv", "vis.csv", "vis.png") if (folder / n).exists()]})
        light[s["id"]] = (s, track, cur, day, att_en, att_ja, ref, bt_ok)
        if not args.ids or s["id"] in args.ids:
            jobs.append(job)

    manifests, failed = {}, []
    if args.light:
        for s in sources:
            p = stage / s["id"] / "manifest.json"
            if p.exists():
                manifests[s["id"]] = json.loads(p.read_text(encoding="utf-8"))
    else:
        print(f"heavy export of {len(jobs)} events with {args.workers} workers", flush=True)
        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            for i, (eid, man, err) in enumerate(pool.map(heavy, jobs, chunksize=1), 1):
                if man is None:
                    failed.append(eid)
                    print(f"FAILED {eid}: {err}", flush=True)
                else:
                    manifests[eid] = man
                    print(f"[{i}/{len(jobs)}] {eid}: {len(man['frames'])} frames, {man['frame_bytes'] / 1e6:.1f} MB; {len(man['cogs'])} GeoTIFFs", flush=True)
        for s in sources:  # events not exported in this run
            p = stage / s["id"] / "manifest.json"
            if s["id"] not in manifests and p.exists():
                manifests[s["id"]] = json.loads(p.read_text(encoding="utf-8"))

    today = date.today()

    def eruption_of(number: int, day: date):
        for e in eruptions:
            if int(e["volcano_number"]) != number:
                continue
            start = date.fromisoformat((e["start"] + "-01-01")[:10] if len(e["start"]) < 10 else e["start"])
            end = today if e["ongoing"] else date.fromisoformat(e["end"] + ("-12-28" if len(e["end"]) == 4 else "-28") if len(e["end"]) < 10 else e["end"])
            if start - timedelta(days=3) <= day <= end + timedelta(days=3):
                return e
        return None

    entries, linked = [], {}
    for eid, (s, track, cur, day, att_en, att_ja, ref, bt_ok) in light.items():
        man = manifests.get(eid)
        key = eid.split("_")[0]
        vol = volcanoes.get(s.get("volcano_key", key))
        if vol is None:
            sys.exit(f"curation/volcanoes.csv has no row for the key '{key}' ({eid})")
        sm, tp = summary.get(eid, {}), tropo.get(eid, {})
        gvp = eruption_of(int(vol["gvp_number"]), day)
        if gvp:
            linked.setdefault(gvp["eruption"], []).append(eid)
        rank = cur.get("rank", "C")
        reason_en = cur.get("rank_reason_en", "Not yet described: the record of this event waits for its editorial pass.")
        reason_ja = cur.get("rank_reason_ja", "未整理: この噴火の記録は編集前です。")
        status = "automatic"
        if eid in review and review[eid].get("rank"):
            rank, status = review[eid]["rank"], "human"
            reason_en, reason_ja = review[eid].get("note_en") or reason_en, review[eid].get("note_ja") or reason_ja
        cols = {"slot": "slot", "scan": "scan_utc", "area": "area_km2", "h_p50": "h_p50_km", "h_p90": "h_p90_km", "h_p99": "h_p99_km", "h_max": "h_max_km",
                "bt_min": "bt_min_K", "bt_med": "bt_median_K", "centre_km": "centre_km", "bearing": "centre_bearing", "extent_km": "extent_km",
                "h_cold": "h_stereo_cold_tenth_km", "h_temp": "h_of_that_temperature_km", "offset": "land_offset_km"}
        rows_ = man.get("series") if man and man.get("series") else track
        series = {k: [(r.get(c) if k in ("slot", "scan") else num(r.get(c))) for r in rows_] for k, c in cols.items() if any(r.get(c) not in (None, "") for r in rows_)}
        seen = [r for r in rows_ if num(r.get("h_p50_km")) is not None]  # slots in which the followed cloud holds accepted nodes (the project counts these)
        if cur.get("temp_height") is False:  # near-isothermal air: the height of a temperature is not unique, the column would mislead
            series.pop("h_temp", None)
        if ref is None and s.get("reference"):
            ref = next((r for r in rows_ if r["slot"] == s["reference"]), None)
        reference = None
        if ref:
            reference = {"slot": ref["slot"], "scan": ref.get("scan_utc"), "h_p50": num(ref.get("h_p50_km")), "h_p90": num(ref.get("h_p90_km")), "h_p99": num(ref.get("h_p99_km")),
                         "h_max": num(ref.get("h_max_km")), "area_km2": num(ref.get("area_km2")), "bt_min_K": num(ref.get("bt_min_K")), "h_cold": num(ref.get("h_stereo_cold_tenth_km")),
                         "h_temp": None if cur.get("temp_height") is False else num(ref.get("h_of_that_temperature_km")), "offset": num(ref.get("land_offset_km")), "centre_km": num(ref.get("centre_km"))}
        vis = None
        folder = Path(s.get("folder", "."))
        if (folder / "vis.csv").exists():
            vrows = table(folder / "vis.csv")
            vis = {k: [(r.get(c) if k in ("slot", "scan") else num(r.get(c))) for r in vrows]
                   for k, c in {"slot": "slot", "scan": "scan_utc", "area": "area_km2", "h_p50": "h_p50_km", "h_p90": "h_p90_km", "h_p99": "h_p99_km", "h_max": "h_max_km"}.items()}
            if cur.get("vis_chart") is False or sum(v is not None for v in vis["h_p50"]) < 2:
                vis = None  # the text of the visible band stays; its numbers were taken by hand or from one slot
        tracked = bool(man and any(f["n"] for f in man["frames"])) if man else bool(seen)
        if (folder / "track.csv").exists():
            shutil.copy(folder / "track.csv", REPO / "db" / "tracks" / f"{eid}.csv")
        elif (folder / "look.csv").exists() and s["kind"] == "series":
            shutil.copy(folder / "look.csv", REPO / "db" / "tracks" / f"{eid}.csv")
        elif man and man.get("series"):
            with open(REPO / "db" / "tracks" / f"{eid}.csv", "w", encoding="utf-8", newline="") as f:
                w = csv.DictWriter(f, fieldnames=list(man["series"][0]), lineterminator="\n")
                w.writeheader()
                w.writerows(man["series"])
        sats = satellites(s["sources"])
        base = f"{HEAVY_URL}/{eid}"
        files = []
        if (REPO / "db" / "tracks" / f"{eid}.csv").exists():
            files.append({"kind": "track", "url": f"db/tracks/{eid}.csv", "bytes": (REPO / "db" / "tracks" / f"{eid}.csv").stat().st_size})
        figures = []
        frames = None
        if man:
            for f in man["files"]:
                files.append({"kind": f.get("kind") or ("outline" if f["f"].endswith(".gpkg") else "file"), "name": f["f"], "url": f"{base}/{f['f']}", "bytes": f["bytes"]})
            if man["cogs"]:
                files.append({"kind": "cog", "url": f"{base}/cog/urls.txt", "base": f"{base}/cog/", "count": len(man["cogs"]), "bytes": sum(c["bytes"] for c in man["cogs"]),
                              "names": [c["f"] for c in man["cogs"]]})
            figures = [{"url": f"{base}/fig/{f['f']}", "kind": f["kind"]} for f in man["figures"]]
            frames = None if not man["frames"] else {"base": f"{base}/frames/", "coast": f"{base}/coast.json", "grid": man["grid"], "layers": man["layers"], "h_offset": man["h_offset"], "h_scale": man["h_scale"],
                      "bt_offset": man["bt_offset"], "floor": man["floor"], "ceiling": man["ceiling"], "vmax": man["vmax"], "slots": man["frames"], "bytes": man["frame_bytes"]}
        title_en = f"{vol['name_en']}, {date_en(day)}"
        title_ja = f"{vol['name_ja']} {date_ja(day)}"
        if s.get("title_suffix_en"):
            title_en, title_ja = f"{title_en} ({s['title_suffix_en']})", f"{title_ja} ({s['title_suffix_ja']})"
        tie = option(s.get("track_options", ""), "--offset-class", "land") if "--land-offset" in s.get("track_options", "") else None
        event = {
            "id": eid, "kind": "event", "product": s["kind"] == "product", "title_en": title_en, "title_ja": title_ja, "date": day.isoformat(),
            "volcano": {"name_en": vol["name_en"], "name_ja": vol["name_ja"], "gvp_number": int(vol["gvp_number"]), "region": vol["region"]},
            "vent": s["vent"], "onset_utc": cur.get("onset_utc"), "onset_en": cur.get("onset_en"), "onset_ja": cur.get("onset_ja"),
            "gvp": {"eruption": int(gvp["eruption"]), "vei": num(gvp["vei"]), "start": gvp["start"], "end": gvp["end"], "ongoing": bool(gvp["ongoing"]), "listed": bool(gvp["listed"])} if gvp else None,
            "rank": rank, "rank_reason_en": reason_en, "rank_reason_ja": reason_ja, "review": status,
            "summary_en": cur.get("summary_en"), "summary_ja": cur.get("summary_ja"), "caveats_en": cur.get("caveats_en", []), "caveats_ja": cur.get("caveats_ja", []),
            "check_en": cur.get("check_en", []), "check_ja": cur.get("check_ja", []), "vis_en": cur.get("vis_en"), "vis_ja": cur.get("vis_ja"),
            "pair": {"code": f"{s['platform']}+{s['partner']}", "satellites": sats, "sources": s["sources"], "sources_ja": sources_ja(s["sources"]), "bands": s.get("bands", ""),
                     "reference_is_meteosat": not bt_ok},
            "slots": {"solved": len(rows_), "total": int(num(sm.get("slots")) or 0) or None, "followed": len(seen), "outlined": sum(1 for r in rows_ if num(r.get("area_km2"))), "first": seen[0]["slot"] if seen else None, "last": seen[-1]["slot"] if seen else None,
                      "start": rows_[0]["slot"] if rows_ else None, "end": rows_[-1]["slot"] if rows_ else None},
            "reference": reference, "reported_km": cur.get("reported_km") or sm.get("reported_km") or None,
            "reported": reported_range(cur.get("reported_km") or sm.get("reported_km")), "reported_en": cur.get("reported_en"), "reported_ja": cur.get("reported_ja"),
            "tropopause": {"km": num(tp.get("tropopause_km") or s.get("tropopause_km")), "source": (tp.get("tropopause_source") or s.get("tropopause_source") or "").split(" ", 1)[0] or None,
                           "station": ((tp.get("tropopause_source") or "").split(" ", 1) + [None])[1],
                           "sonde": tp.get("sonde_station") or None} if (tp.get("tropopause_km") or s.get("tropopause_km")) else None,
            "flags": {"followed": bool(seen), "tracked": tracked, "not_eruption": bool(sm.get("not_eruption")), "not_fixed": bool(sm.get("not_fixed")), "tie": tie},
            "series": series, "vis": vis, "frames": frames, "figures": figures, "files": files, "attribution_en": att_en, "attribution_ja": att_ja,
            "links": s.get("links", []),
        }
        (REPO / "db" / "events" / f"{eid}.json").write_text(json.dumps(event, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        thin = lambda a: a if len(a) <= 40 else [a[int(round(i))] for i in np.linspace(0, len(a) - 1, 40)]
        fo = [i for i, v in enumerate(series.get("area", [])) if v]
        spark = None
        if fo and "h_p50" in series:
            t0 = datetime.fromisoformat(series["slot"][fo[0]])
            idx = thin(fo)
            spark = {"m": [int((datetime.fromisoformat(series["slot"][i]) - t0).total_seconds() // 60) for i in idx], "p50": [series["h_p50"][i] for i in idx],
                     "p99": [series.get("h_p99", series["h_p50"])[i] for i in idx]}
        entries.append({
            "id": eid, "kind": "event", "product": event["product"], "title_en": title_en, "title_ja": title_ja, "date": event["date"], "volcano_en": vol["name_en"],
            "volcano_ja": vol["name_ja"], "gvp_number": int(vol["gvp_number"]), "region": vol["region"], "lon": s["vent"][0], "lat": s["vent"][1], "rank": rank,
            "reason_en": reason_en, "reason_ja": reason_ja, "review": status, "pair": event["pair"]["code"], "satellites": sats,
            "vei": event["gvp"]["vei"] if gvp else None, "eruption": event["gvp"]["eruption"] if gvp else None,
            "ref": reference and {k: reference[k] for k in ("slot", "h_p50", "h_p90", "h_p99", "area_km2", "bt_min_K")}, "tropopause_km": event["tropopause"]["km"] if event["tropopause"] else None,
            "reported": event["reported"], "reported_km": event["reported_km"], "followed": len(seen), "solved": len(rows_), "not_eruption": event["flags"]["not_eruption"],
            "not_fixed": event["flags"]["not_fixed"], "vis": vis is not None, "thumb": f"db/thumbs/{eid}.png" if (REPO / "db" / "thumbs" / f"{eid}.png").exists() else None,
            "spark": spark,
        })

    # Events on hold, and eruptions of Volcanoes of the World without a solved event.
    for eid, r in hold.items():
        vol = volcanoes[eid.split("_")[0]]
        day = datetime.strptime(eid.split("_")[1][:8], "%Y%m%d").date()
        gvp = eruption_of(int(vol["gvp_number"]), day)
        if gvp:
            linked.setdefault(gvp["eruption"], []).append(eid)
        entry = {"id": eid, "kind": "event", "product": False, "title_en": f"{vol['name_en']}, {date_en(day)}", "title_ja": f"{vol['name_ja']} {date_ja(day)}", "date": day.isoformat(),
                 "volcano_en": vol["name_en"], "volcano_ja": vol["name_ja"], "gvp_number": int(vol["gvp_number"]), "region": vol["region"], "lon": num(r["lon"]), "lat": num(r["lat"]),
                 "rank": "N", "reason_en": r["reason_en"], "reason_ja": r["reason_ja"], "review": "automatic", "pair": r["pair"], "satellites": [], "vei": num(gvp["vei"]) if gvp else None,
                 "eruption": int(gvp["eruption"]) if gvp else None, "ref": None, "tropopause_km": None, "reported": None, "reported_km": None, "followed": 0, "solved": 0,
                 "not_eruption": False, "not_fixed": False, "vis": False, "thumb": None, "spark": None}
        entries.append(entry)
        (REPO / "db" / "events" / f"{eid}.json").write_text(json.dumps({**entry, "hold": True}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    for e in eruptions:
        if not e["listed"]:
            continue
        vol = by_number[int(e["volcano_number"])]
        mine = [c for c in candidates if c["eruption"] == e["eruption"]]
        n, readable, account = int(e["events"]), int(e["events_readable"]), int(e["events_account"])
        events_here = linked.get(e["eruption"], [])
        acc = [c for c in mine if c["class"] == "account"]
        pairs_acc = sorted({c["best_of_all"].split(" (")[0] for c in acc})
        # GK-2A before February 2023 comes from the KMA archive, for which the project has an account; the other archives are out of reach.
        held = [c for c in acc if "GK-2A" in c["best_of_all"].split(" (")[0] and "account (KMA)" in c["best_of_all"]]
        need_en, need_ja = [], []
        for c in acc:
            text = c["best_of_all"]
            for name in re.findall(r"account \(([^)]+)\)", text):
                if name == "KMA" and "COMS" in text:
                    need_en.append("COMS at KMA: no reader in this project")
                    need_ja.append("KMA の COMS: 本研究に読み込みの実装がない")
                elif name == "KMA":
                    continue
                else:
                    need_en.append(f"{name}: account")
                    need_ja.append(f"{name}: アカウントが必要")
            if "closed" in text:
                need_en.append("Elektro-L: closed archive")
                need_ja.append("Elektro-L: 非公開のアーカイブ")
        need_en, need_ja = sorted(set(need_en)), sorted(set(need_ja))
        if events_here:
            rank, code = None, "solved"
            reason_en = reason_ja = ""
        elif readable:
            rank, code = "N", "not_attempted"
            cls = PAIR_CLASS[e["best_class"]]
            reason_en = (f"Not attempted yet. The survey of the project lists {n} explosive event{'s' if n != 1 else ''} of this eruption since July 2015"
                         f"{' (highest reported cloud top ' + e['highest_reported_km'] + ' km)' if e['highest_reported_km'] else ''}; "
                         f"{'it has' if n == 1 else f'{readable} of them ' + ('have' if readable != 1 else 'has')} a pair of imagers that can be read today "
                         f"(best: {e['best_pair']}; {cls[0]}).")
            reason_ja = (f"未解析です。本研究の調査では、この噴火について 2015 年 7 月以降の爆発的噴火が {n} 件あり"
                         f"{' (報告された雲頂は最高 ' + e['highest_reported_km'] + ' km)' if e['highest_reported_km'] else ''}、{'これは' if n == 1 else f'うち {readable} 件は'}現在読める衛星の組で見えています "
                         f"(最良の組: {sources_ja(e['best_pair'])}、{cls[1]})。")
        elif held:
            rank, code = "N", "account_held"
            reason_en = (f"Not attempted yet. The survey of the project lists {n} explosive event{'s' if n != 1 else ''} of this eruption since July 2015"
                         f"{' (highest reported cloud top ' + e['highest_reported_km'] + ' km)' if e['highest_reported_km'] else ''}; {'all of them' if len(held) == n and n > 1 else f'{len(held)} of them'} "
                         f"{'were' if len(held) != 1 else 'was'} seen by Himawari and GK-2A before February 2023. Those GK-2A images come from the KMA archive, "
                         f"which the project can use with its account (a daily quota applies)."
                         + (f" The other {n - len(held)} {'have' if n - len(held) != 1 else 'has'} no pair of imagers that the project can read." if len(held) < n else ""))
            reason_ja = (f"未解析です。本研究の調査では、この噴火について 2015 年 7 月以降の爆発的噴火が {n} 件あり"
                         f"{' (報告された雲頂は最高 ' + e['highest_reported_km'] + ' km)' if e['highest_reported_km'] else ''}、{'そのすべてが' if len(held) == n and n > 1 else f'うち {len(held)} 件は'} 2023 年 2 月より前の"
                         f"ひまわりと GK-2A の組で見えています。この時期の GK-2A の画像は KMA のアーカイブにあり、本研究のアカウントで取得できます "
                         f"(1 日の上限あり)。" + (f"残りの {n - len(held)} 件には、本研究で読める衛星の組がありません。" if len(held) < n else ""))
        elif n:
            rank, code = "X", "account" if account else "no_pair"
            if account:
                reason_en = (f"No pair of imagers that this project can read. The survey lists {n} explosive event{'s' if n != 1 else ''} of this eruption since July 2015; "
                             f"the {'pairs' if len(pairs_acc) != 1 else 'pair'} that saw {'them' if n != 1 else 'it'} ({'; '.join(pairs_acc)}) "
                             f"{'need' if len(pairs_acc) != 1 else 'needs'} images that are out of reach ({'; '.join(need_en)}).")
                reason_ja = (f"本研究で読める衛星の組がありません。調査では 2015 年 7 月以降の爆発的噴火が {n} 件ありますが、それを見ていた組 ({'、'.join(sources_ja(x) for x in pairs_acc)}) の画像は"
                             f"本研究では使えません ({'、'.join(need_ja)})。")
            else:
                reason_en = f"No second geostationary view: the {n} explosive event{'s' if n != 1 else ''} of the survey {'were' if n != 1 else 'was'} seen by one imager only."
                reason_ja = f"2 機目の静止衛星の視野がありません。調査にある {n} 件の爆発的噴火は 1 機からしか見えていません。"
        else:
            rank, code = "X", "no_event"
            st = e["start_class"]
            pair_en = (f" A pair of imagers that can be read today saw the volcano ({e['start_pair']}; {PAIR_CLASS[st][0]})." if st in PAIR_CLASS
                       else " At the start of the eruption (in July 2015, if it began earlier) no pair of imagers that this project can read saw the volcano.")
            pair_ja = (f"現在読める衛星の組 ({sources_ja(e['start_pair'])}、{PAIR_CLASS[st][1]}) はこの火山を見ています。" if st in PAIR_CLASS
                       else "噴火の開始時 (それより前に始まった噴火では 2015 年 7 月) には、本研究で読める衛星の組はこの火山を見ていません。")
            reason_en = ("The survey of the project lists no explosive event of this eruption since July 2015 (it holds the events reported at 9 km or more, and every event "
                         "of some volcanoes), so there is nothing to solve.") + pair_en
            reason_ja = ("本研究の調査には、この噴火の 2015 年 7 月以降の爆発的噴火がなく、解析の対象がありません "
                         "(調査の対象は、雲頂 9 km 以上と報告された噴火と、一部の火山のすべての噴火です)。") + pair_ja
        first = date.fromisoformat((e["start"] + "-01-01")[:10] if len(e["start"]) < 10 else e["start"])
        page = {"id": f"gvp_{e['eruption']}", "kind": "eruption", "title_en": f"{vol['name_en']}, eruption of {e['start'][:4]}{'' if e['start'][:4] == e['end'][:4] and not e['ongoing'] else ' to ' + ('the present' if e['ongoing'] else e['end'][:4])}",
                "title_ja": f"{vol['name_ja']} {e['start'][:4]} 年{'' if e['start'][:4] == e['end'][:4] and not e['ongoing'] else '〜' + ('継続中' if e['ongoing'] else e['end'][:4] + ' 年')}の噴火",
                "date": first.isoformat(), "volcano": {"name_en": vol["name_en"], "name_ja": vol["name_ja"], "gvp_number": int(e["volcano_number"]), "region": vol["region"]},
                "vent": [float(e["lon"]) % 360.0, float(e["lat"])],
                "gvp": {"eruption": int(e["eruption"]), "vei": num(e["vei"]), "start": e["start"], "end": e["end"], "ongoing": bool(e["ongoing"]), "listed": True},
                "rank": rank, "code": code, "rank_reason_en": reason_en, "rank_reason_ja": reason_ja, "events": events_here,
                "survey": {"events": n, "readable": readable, "account": account, "best_class": e["best_class"], "best_pair": e["best_pair"], "highest_km": e["highest_reported_km"],
                           "start_class": e["start_class"], "start_pair": e["start_pair"], "start_best_of_all": e["start_best_of_all"]},
                "candidates": [{k: c[k] for k in ("event", "onset_utc", "reported_km", "class", "pair", "zenith_deg", "sigma_ir_km", "best_of_all")} for c in mine]}
        (REPO / "db" / "events" / f"gvp_{e['eruption']}.json").write_text(json.dumps(page, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        if rank:
            entries.append({"id": page["id"], "kind": "eruption", "product": False, "title_en": page["title_en"], "title_ja": page["title_ja"], "date": page["date"],
                            "volcano_en": vol["name_en"], "volcano_ja": vol["name_ja"], "gvp_number": int(e["volcano_number"]), "region": vol["region"], "lon": page["vent"][0],
                            "lat": page["vent"][1], "rank": rank, "code": code, "reason_en": reason_en, "reason_ja": reason_ja, "review": "automatic", "pair": e["best_pair"] or "",
                            "satellites": [], "vei": num(e["vei"]), "eruption": int(e["eruption"]), "ref": None, "tropopause_km": None, "reported": None,
                            "reported_km": e["highest_reported_km"] or None, "followed": 0, "solved": 0, "not_eruption": False, "not_fixed": False, "vis": False, "thumb": None,
                            "spark": None, "end": e["end"], "ongoing": bool(e["ongoing"])})

    entries.sort(key=lambda r: (RANKS.index(r["rank"]), r["date"], r["id"]))
    counts = {k: sum(1 for r in entries if r["rank"] == k) for k in RANKS}
    index = {"generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "heavy": HEAVY_URL, "period_start": "2015-07-07", "counts": counts, "listed": sum(1 for e in eruptions if e["listed"]),
             "regions": {k: {"en": v[0], "ja": v[1]} for k, v in REGIONS.items()}, "entries": entries}
    (REPO / "db" / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with open(REPO / "db" / "events.csv", "w", encoding="utf-8", newline="") as f:
        f.write("# VolcanicPlume4D database: one row per entry. rank: A validly analysed, B partly analysed, C for reference only, N not attempted yet, "
                "X could not be analysed. Heights [km above sea level] are those of the followed cloud at the reference slot.\n")
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "kind", "volcano", "gvp_volcano_number", "gvp_eruption_number", "vei", "date", "lon", "lat", "rank", "review", "pair", "reference_slot_utc",
                    "h_p50_km", "h_p90_km", "h_p99_km", "area_km2", "bt_min_K", "tropopause_km", "reported_km", "slots_solved", "slots_followed", "reason"])
        for r in entries:
            ref = r["ref"] or {}
            w.writerow([r["id"], r["kind"], r["volcano_en"], r["gvp_number"], r["eruption"] or "", "" if r["vei"] is None else int(r["vei"]), r["date"], r["lon"], r["lat"], r["rank"],
                        r["review"], r["pair"], ref.get("slot", ""), *[("" if ref.get(k) is None else ref.get(k)) for k in ("h_p50", "h_p90", "h_p99", "area_km2", "bt_min_K")],
                        "" if r["tropopause_km"] is None else r["tropopause_km"], r["reported_km"] or "", r["solved"], r["followed"], r["reason_en"]])
    print(f"db/index.json: {len(entries)} entries, " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    if failed:
        print("FAILED:", " ".join(failed))
    print(f"DONE ok={len(manifests)} failed={len(failed)}")


if __name__ == "__main__":
    main()
