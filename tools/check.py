"""Checks of the database before it is published.

* every entry of ``db/index.json`` has its page file, and every event its table and thumbnail;
* texts exist in both languages; ranks are valid; an event of rank C that the owner has not checked names what has to be checked;
* every heavy file a page links to is staged (``stage`` in ``local.toml``), with the size the page states;
* nothing in the repository is larger than 20 MB, and no file holds an e-mail address;
* with ``--remote``: every heavy file answers on the file server with the staged size (HEAD requests; ``--sample N``
  checks N files of each event instead of all), and the server sends the header that lets the pages read it.

Usage: check.py [--remote] [--sample 3]
"""

import argparse
import json
import random
import re
import subprocess
import sys
import tomllib
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
REPO = Path(__file__).resolve().parents[1]
HEAVY = "https://gis.ikgm.net/volcanicplume4d/"
MAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}")
MAIL_OK_DOMAINS = ("anthropic.com",)  # the co-author line of commits, quoted in the notes for agents


def heavy_files(d: dict) -> list[tuple[str, int | None]]:
    """(path below the heavy root, size or None) of every heavy file the page of an event uses."""
    out = []
    f = d.get("frames")
    if f:
        base = f["base"].removeprefix(HEAVY)
        out += [(base + s["f"], None) for s in f["slots"]]
        out.append((f["coast"].removeprefix(HEAVY), None))
    out += [(g["url"].removeprefix(HEAVY), None) for g in d.get("figures") or []]
    for g in d.get("files") or []:
        if g["kind"] == "track":
            continue
        if g["kind"] == "cog":
            out.append((g["url"].removeprefix(HEAVY), None))
            out += [(g["base"].removeprefix(HEAVY) + n, None) for n in g["names"]]
        else:
            out.append((g["url"].removeprefix(HEAVY), g["bytes"]))
    return out


def head(path: str) -> tuple[str, int, int, str]:
    req = urllib.request.Request(HEAVY + path, method="HEAD", headers={"Origin": "https://geoign.github.io", "User-Agent": "vp4d-check"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return path, r.status, int(r.headers.get("Content-Length") or -1), r.headers.get("Access-Control-Allow-Origin") or ""
    except Exception as e:  # noqa: BLE001
        return path, getattr(e, "code", 0) or 0, -1, str(e)[:60]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--remote", action="store_true")
    ap.add_argument("--sample", type=int, default=0)
    args = ap.parse_args()
    cfg = tomllib.loads((REPO / "local.toml").read_text(encoding="utf-8")) if (REPO / "local.toml").exists() else {}
    stage = Path(cfg["stage"]) if cfg.get("stage") else None
    problems: list[str] = []
    index = json.loads((REPO / "db" / "index.json").read_text(encoding="utf-8"))
    remote: list[tuple[str, int]] = []
    n_heavy = 0
    for e in index["entries"]:
        eid = e["id"]
        page = REPO / "db" / "events" / f"{eid}.json"
        if not page.exists():
            problems.append(f"{eid}: no db/events file")
            continue
        d = json.loads(page.read_text(encoding="utf-8"))
        if e["rank"] not in ("A", "B", "C", "N", "X"):
            problems.append(f"{eid}: rank {e['rank']!r}")
        for key in ("title", "reason"):
            if not e.get(f"{key}_en") or not e.get(f"{key}_ja"):
                problems.append(f"{eid}: index lacks {key} in one language")
        if d.get("kind") != "event" or d.get("hold"):
            continue
        for key in ("summary", "rank_reason"):
            if not d.get(f"{key}_en") or not d.get(f"{key}_ja"):
                problems.append(f"{eid}: page lacks {key} in one language")
        if d["rank"] == "C" and d.get("review") != "human" and not (d.get("check_en") and d.get("check_ja")):
            problems.append(f"{eid}: rank C without the points to check")
        if d["rank"] in "ABC" and e.get("thumb") and not (REPO / e["thumb"]).exists():
            problems.append(f"{eid}: thumbnail {e['thumb']} is missing")
        if (d.get("series") or {}).get("slot") and not (REPO / "db" / "tracks" / f"{eid}.csv").exists():
            problems.append(f"{eid}: db/tracks file is missing")
        files = heavy_files(d)
        n_heavy += len(files)
        if stage:
            for path, size in files:
                f = stage / path
                if not f.exists():
                    problems.append(f"{eid}: not staged: {path}")
                elif size is not None and f.stat().st_size != size:
                    problems.append(f"{eid}: {path} is {f.stat().st_size} bytes, the page says {size}")
        if args.remote and stage:
            chosen = files if not args.sample else random.sample(files, min(args.sample, len(files)))
            remote += [(path, (stage / path).stat().st_size) for path, _ in chosen if (stage / path).exists()]

    # Pages of eruptions that the index does not list (they give the eruption number to the events of a volcano).
    listed = {e["id"] for e in index["entries"]}
    for page in sorted((REPO / "db" / "events").glob("*.json")):
        if page.stem in listed:
            continue
        d = json.loads(page.read_text(encoding="utf-8"))
        if d.get("kind") != "eruption" or not d.get("title_en") or not d.get("title_ja"):
            problems.append(f"{page.stem}: a page outside the index that is not an eruption with titles")
        for ev in d.get("events") or []:
            if ev not in listed:
                problems.append(f"{page.stem}: names the event {ev}, which the index does not hold")

    tracked = subprocess.run(["git", "-C", str(REPO), "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True).stdout.split("\n")
    for name in filter(None, tracked):
        f = REPO / name
        if not f.is_file():
            continue
        if f.stat().st_size > 20e6:
            problems.append(f"{name}: {f.stat().st_size / 1e6:.0f} MB in the repository")
        if f.suffix in (".html", ".js", ".css", ".json", ".csv", ".md", ".py", ".toml", ".cff", ".txt", "") and "vendor" not in f.parts:
            for m in MAIL.findall(f.read_text(encoding="utf-8", errors="replace")):
                if m.rsplit("@", 1)[1] not in MAIL_OK_DOMAINS:
                    problems.append(f"{name}: e-mail address {m}")

    print(f"{len(index['entries'])} entries, {n_heavy} heavy files referenced")
    if remote:
        with ThreadPoolExecutor(16) as pool:
            for path, status, size, cors in pool.map(head, [p for p, _ in remote]):
                want = dict(remote)[path]
                if status != 200:
                    problems.append(f"remote {path}: HTTP {status} {cors}")
                elif size != want:
                    problems.append(f"remote {path}: {size} bytes, staged {want}")
                elif cors != "*":
                    problems.append(f"remote {path}: Access-Control-Allow-Origin is {cors!r}")
        print(f"{len(remote)} files asked on the server")
    for p in problems[:60]:
        print("PROBLEM", p)
    if len(problems) > 60:
        print(f"... and {len(problems) - 60} more")
    print(f"DONE problems={len(problems)}")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
