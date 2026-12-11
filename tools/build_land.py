"""Land outline for the map of the catalogue: assets/data/land.json.

GSHHG (Wessel and Smith, 1996), level 1 of the low-resolution set, simplified. Run once; the file is
kept in the repository. Usage: python tools/build_land.py
"""
from __future__ import annotations

import json
import tomllib
from pathlib import Path

import geopandas as gpd

REPO = Path(__file__).resolve().parents[1]


def main() -> None:
    cfg = tomllib.loads((REPO / "local.toml").read_text(encoding="utf-8"))
    g = gpd.read_file(Path(cfg["gshhg"]) / "l" / "GSHHS_l_L1.shp")
    polys = []
    for geom in g.geometry:
        for poly in getattr(geom, "geoms", [geom]):
            if poly.area < 0.03:  # square degrees: islets do not show on a world map
                continue
            s = poly.simplify(0.06)
            if s.is_empty or s.geom_type != "Polygon":
                continue
            ring = [[round(x, 2), round(y, 2)] for x, y in s.exterior.coords]
            if len(ring) >= 4:
                polys.append([ring])
    out = {"type": "Feature", "properties": {"source": "GSHHG (Wessel and Smith, 1996), low resolution, level 1, simplified"},
           "geometry": {"type": "MultiPolygon", "coordinates": polys}}
    dest = REPO / "assets" / "data" / "land.json"
    dest.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"{dest}: {len(polys)} polygons, {dest.stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
