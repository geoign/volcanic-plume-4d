"""Send the staged heavy files to the file server (Cloudflare R2, through rclone).

The staging folder (``stage`` in ``local.toml``) holds one folder per event, made by
``tools/build_db.py``. This copies it to ``rclone_remote`` of ``local.toml``, which the pages
read as ``https://gis.ikgm.net/volcanicplume4d/<id>/...``. Files are compared by checksum, so a
second run sends only what changed.

Without ``--delete`` nothing is removed on the server. With it, files of the chosen events that
are no longer staged are removed (slots of a series that was solved again with another window).

Usage: sync_heavy.py [ID ...] [--dry-run] [--delete] [--transfers 8]
"""

import argparse
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*", help="only these events (default: everything staged)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--delete", action="store_true", help="remove files on the server that are not staged any more")
    ap.add_argument("--transfers", type=int, default=8)
    args = ap.parse_args()
    cfg = tomllib.loads((REPO / "local.toml").read_text(encoding="utf-8"))
    stage, remote = Path(cfg["stage"]), cfg["rclone_remote"].rstrip("/")
    rclone = cfg.get("rclone") or shutil.which("rclone")
    if not rclone:
        sys.exit("rclone was not found (set rclone in local.toml)")
    missing = [i for i in args.ids if not (stage / i).is_dir()]
    if missing:
        sys.exit("not staged: " + ", ".join(missing))
    jobs = [(stage / i, f"{remote}/{i}") for i in args.ids] or [(stage, remote)]
    failed = 0
    for src, dst in jobs:
        cmd = [rclone, "sync" if args.delete else "copy", str(src), dst, "--checksum", "--fast-list", "--transfers", str(args.transfers),
               "--s3-no-check-bucket", "--stats", "30s", "--stats-one-line", "-v" if args.dry_run else "--stats-log-level=NOTICE"]
        if args.dry_run:
            cmd.append("--dry-run")
        print(" ".join(cmd[1:4]), flush=True)
        failed += subprocess.run(cmd).returncode != 0
    print(f"DONE ok={len(jobs) - failed} failed={failed}", flush=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
