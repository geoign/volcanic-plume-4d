"""The eruptions of Volcanoes of the World that the database lists, and what could be solved in each.

Reads the eruption table of the Global Volcanism Program (a CSV fetched from its web service, see
README.md), the event lists of the research project and its table of satellites. Writes

* ``db/gvp_eruptions.csv``: every eruption with a Volcanic Explosivity Index of 3 or more whose
  period of activity reaches into the time covered by the database (from ``PERIOD_START``), and
  every eruption of that time at a volcano that has a solved event (column ``listed`` is empty
  for those; they only give the eruption number and the index to the events).
* ``db/candidates.csv``: the explosive events that the survey of the project lists inside each of
  these eruptions, with the pair of imagers that sees them.

Usage: build_gvp.py [--today YYYY-MM-DD]
"""

import argparse
import csv
import importlib.util
import math
import shutil
import sys
import tempfile
import tomllib
from datetime import date, timedelta
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
REPO = Path(__file__).resolve().parents[1]
PERIOD_START = date(2015, 7, 7)  # Himawari-8 operational: the first imager of the new generation
MIN_VEI = 3
# The version of Volcanoes of the World that the web service served when the eruption table was fetched, and
# the day of the fetch. Update both (and GVP_CITATION in assets/js/event.js, and about.html) with a new table.
GVP_CITATION = ("Global Volcanism Program, 2026. [Database] Volcanoes of the World (v. 5.4.1; 15 Nov 2026). "
                "Distributed by Smithsonian Institution, compiled by Venzke, E.")
GVP_FETCHED = "11 December 2026"
NEAR_DEG = 0.35  # an event belongs to a volcano when it lies this close
READABLE = ("good", "oblique", "weak", "limb")


def table(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(line for line in f if not line.startswith("#")))


def gvp_date(year: str, month: str, day: str, last: bool) -> tuple[date | None, str]:
    """A date of the eruption table and its text ('2019-06' when the day is not known)."""
    if not year or int(year) < 1900:
        return None, ""
    y, m, d = int(year), int(month or 0), int(day or 0)
    if not m:
        return (date(y, 12, 31) if last else date(y, 1, 1)), f"{y}"
    if not d:
        first = date(y, m, 1)
        end = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1)) if last else first
        return end, f"{y}-{m:02d}"
    return date(y, m, d), f"{y}-{m:02d}-{d:02d}"


def pairs_of(events: list[dict], project: Path) -> dict[str, dict]:
    """Run the pair survey of the project (scripts/survey_pairs.py) on a list of events.

    The script writes next to its inputs, so it runs on a copy of the two satellite tables.
    """
    with tempfile.TemporaryDirectory() as tmp:
        cand = Path(tmp) / "docs" / "candidates"
        cand.mkdir(parents=True)
        for name in ("satellites.csv", "imagers.csv"):
            shutil.copy(project / "docs" / "candidates" / name, cand / name)
        fields = ["id", "region", "part", "volcano", "gvp_number", "lat", "lon", "onset_utc", "duration_h", "height_km", "height_basis", "daylight",
                  "cloud_size_km", "weather", "published_heights", "sources", "notes"]
        with open(cand / "events.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
            w.writeheader()
            w.writerows([{k: e.get(k, "") for k in fields} for e in events])
        sys.path.insert(0, str(project / "scripts"))
        spec = importlib.util.spec_from_file_location("survey_pairs", project / "scripts" / "survey_pairs.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        mod.ROOT = Path(tmp)
        argv, out = sys.argv, sys.stdout
        sys.argv = ["survey_pairs.py", "--events", str(cand / "events.csv")]
        sys.stdout = open(Path(tmp) / "log.txt", "w", encoding="utf-8")
        try:
            mod.main()
        finally:
            sys.stdout.close()
            sys.argv, sys.stdout = argv, out
        return {r["id"]: r for r in table(cand / "events_survey_pairs.csv")}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--today", default=date.today().isoformat())
    args = ap.parse_args()
    today = date.fromisoformat(args.today)
    cfg = tomllib.loads((REPO / "local.toml").read_text(encoding="utf-8"))
    project = Path(cfg["project"])
    solved = {int(r["gvp_number"]) for r in table(REPO / "curation" / "volcanoes.csv") if not r["key"].isdigit()}
    names = {int(r["gvp_number"]): r["name_en"] for r in table(REPO / "curation" / "volcanoes.csv")}

    eruptions = []
    with open(cfg["gvp_eruptions"], encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["Activity_Type"] != "Confirmed Eruption":
                continue
            start, start_text = gvp_date(r["StartDateYear"], r["StartDateMonth"], r["StartDateDay"], False)
            end, end_text = gvp_date(r["EndDateYear"], r["EndDateMonth"], r["EndDateDay"], True)
            if start is None or end is None or end < PERIOD_START:
                continue
            vei = int(r["ExplosivityIndexMax"]) if r["ExplosivityIndexMax"] else None
            number = int(r["Volcano_Number"])
            listed = vei is not None and vei >= MIN_VEI
            if not listed and number not in solved:
                continue
            lon, lat = (float(v) for v in r["GeoLocation"].replace("POINT (", "").replace(")", "").split())
            ongoing = r["EndDateYearModifier"].strip() == ">"
            eruptions.append({"eruption": int(r["Eruption_Number"]), "volcano_number": number, "volcano": r["Volcano_Name"], "vei": vei, "start": start, "end": end,
                              "start_text": start_text, "end_text": end_text, "ongoing": ongoing, "lat": lat, "lon": lon, "listed": listed})
    eruptions.sort(key=lambda e: (e["start"], e["eruption"]))
    unknown = sorted({(e["volcano_number"], e["volcano"]) for e in eruptions if e["listed"] and e["volcano_number"] not in names})
    if unknown:
        sys.exit("curation/volcanoes.csv lacks these volcanoes: " + "; ".join(f"{n} {v}" for n, v in unknown))

    # The events the survey of the project knows: the wide survey and, for the largest events, the first inventory.
    cand_dir = project / "docs" / "candidates"
    survey = table(cand_dir / "events_survey.csv")
    survey_pairs = {r["id"]: r for r in table(cand_dir / "events_survey_pairs.csv")}
    events = [{"id": r["id"], "volcano": r["volcano"], "lat": float(r["lat"]), "lon": float(r["lon"]), "onset": r["onset_utc"], "height_km": r["height_km"],
               "table": "survey"} for r in survey]
    extra = []
    for r in table(cand_dir / "events.csv"):
        lon = float(r["lon"])
        day = date.fromisoformat(r["date"])
        twin = any(abs(e["lat"] - float(r["lat"])) < NEAR_DEG and abs((e["lon"] - lon + 180) % 360 - 180) < NEAR_DEG and abs((date.fromisoformat(e["onset"][:10]) - day).days) <= 1
                   for e in events)
        if day >= PERIOD_START and not twin:
            name = "".join(c for c in r["event"].split("(")[0].lower() if c.isalnum())
            extra.append({"id": f"{name}_{day:%Y%m%d}", "region": "", "part": "first", "volcano": r["event"].split(" (")[0], "lat": r["lat"], "lon": r["lon"],
                          "onset_utc": r["date"] + "T00:00", "height_km": r["height_km"]})
    starts = [{"id": f"gvpstart_{e['eruption']}", "region": "", "part": "gvp", "volcano": e["volcano"], "lat": f"{e['lat']:.3f}", "lon": f"{e['lon']:.3f}",
               "onset_utc": f"{max(e['start'], PERIOD_START).isoformat()}T00:00", "height_km": ""} for e in eruptions if e["listed"]]
    new_pairs = pairs_of(extra + starts, project)
    for r in extra:
        events.append({"id": r["id"], "volcano": r["volcano"], "lat": float(r["lat"]), "lon": float(r["lon"]), "onset": r["onset_utc"], "height_km": r["height_km"],
                       "table": "first inventory"})
    pairs = {**survey_pairs, **new_pairs}

    def top(text: str) -> float:
        nums = [float(v) for v in text.replace("-", " ").split() if v.replace(".", "").isdigit()]
        return max(nums) if nums else math.nan

    # An event belongs to the nearest volcano of the table: Klyuchevskoy and Bezymianny are 10 km apart.
    def away(ev: dict, lat: float, lon: float) -> float:
        return math.hypot(ev["lat"] - lat, ((ev["lon"] - lon + 180) % 360 - 180) * math.cos(math.radians(lat)))

    volcanoes = {e["volcano_number"]: (e["lat"], e["lon"]) for e in eruptions}
    for ev in events:
        ev["nearest"] = min(away(ev, lat, lon) for lat, lon in volcanoes.values())

    rows, cand_rows = [], []
    for e in eruptions:
        mine = [ev for ev in events
                if abs(ev["lat"] - e["lat"]) < NEAR_DEG and abs((ev["lon"] - e["lon"] + 180) % 360 - 180) < NEAR_DEG
                and away(ev, e["lat"], e["lon"]) <= ev["nearest"] + 0.02
                and e["start"] - timedelta(days=2) <= date.fromisoformat(ev["onset"][:10]) <= (today if e["ongoing"] else e["end"]) + timedelta(days=2)
                and date.fromisoformat(ev["onset"][:10]) >= PERIOD_START]
        mine.sort(key=lambda ev: ev["onset"])
        classes = [pairs[ev["id"]]["class"] for ev in mine]
        readable = [c for c in classes if c in READABLE]
        best = min(readable, key=READABLE.index) if readable else ""
        best_pair = next((pairs[ev["id"]]["pair"] for ev in mine if pairs[ev["id"]]["class"] == best), "") if best else ""
        st = new_pairs.get(f"gvpstart_{e['eruption']}", {})
        heights = [top(ev["height_km"]) for ev in mine if not math.isnan(top(ev["height_km"]))]
        rows.append({"eruption": e["eruption"], "listed": "yes" if e["listed"] else "", "volcano_number": e["volcano_number"], "volcano": e["volcano"],
                     "vei": "" if e["vei"] is None else e["vei"], "start": e["start_text"], "end": e["end_text"], "ongoing": "yes" if e["ongoing"] else "",
                     "lat": f"{e['lat']:.4f}", "lon": f"{e['lon']:.4f}", "events": len(mine), "events_readable": len(readable),
                     "events_account": classes.count("account"), "events_none": classes.count("none"), "best_class": best, "best_pair": best_pair,
                     "highest_reported_km": f"{max(heights):g}" if heights else "",
                     "start_class": st.get("class", ""), "start_pair": st.get("pair", ""), "start_best_of_all": st.get("best_of_all", "")})
        for ev in mine:
            p = pairs[ev["id"]]
            cand_rows.append({"eruption": e["eruption"], "event": ev["id"], "volcano": ev["volcano"], "onset_utc": ev["onset"] if ev["table"] == "survey" else ev["onset"][:10],
                              "reported_km": ev["height_km"], "class": p["class"], "pair": p["pair"], "zenith_deg": p["zenith_deg"],
                              "sigma_ir_km": p["sigma_ir_km"], "best_of_all": p["best_of_all"], "list": ev["table"]})

    head = (f"# Eruptions of Volcanoes of the World whose activity reaches into the period of this database (from {PERIOD_START.isoformat()}).\n"
            f"# Source: {GVP_CITATION} Eruption table fetched from the GVP web service on {GVP_FETCHED}.\n"
            f"# listed: Volcanic Explosivity Index of {MIN_VEI} or more (these have a page); the other rows are eruptions of volcanoes with a solved event.\n"
            "# events...: explosive events of the project's survey inside the eruption and the class of their best pair of imagers "
            "(good, oblique, weak, limb: readable today; account; none). start_...: the pair on the first day of the eruption.\n")
    for name, data in (("gvp_eruptions.csv", rows), ("candidates.csv", cand_rows)):
        with open(REPO / "db" / name, "w", encoding="utf-8", newline="") as f:
            f.write(head if name.startswith("gvp") else "# Explosive events of the project's survey inside the eruptions of gvp_eruptions.csv, with the best pair of imagers "
                    "that this project can read today (class) and the best pair of all (best_of_all).\n")
            w = csv.DictWriter(f, fieldnames=list(data[0]), lineterminator="\n")
            w.writeheader()
            w.writerows(data)
    listed = [r for r in rows if r["listed"]]
    print(f"db/gvp_eruptions.csv: {len(rows)} eruptions, {len(listed)} listed (VEI >= {MIN_VEI}); db/candidates.csv: {len(cand_rows)} events")
    print("listed eruptions with events:", sum(1 for r in listed if r["events"]), "; with a readable pair:", sum(1 for r in listed if r["events_readable"]))


if __name__ == "__main__":
    main()
