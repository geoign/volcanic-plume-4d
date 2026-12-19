# Notes for coding agents (and people) working in this repository

This repository is the public web site of the VolcanicPlume4D database (GitHub Pages, branch `main`,
no build step). Read `README.md` first, then `docs/data_format.md`. `CLAUDE.md` is a copy of this file:
change both.

## Rules

- Everything in Git is written in English. The Japanese strings of the site (the `ja` values in the
  scripts, the `*_ja` fields, the Japanese half of `about.html`) are the one exception.
- The site left its beta on 19 December 2026 (decision of the owner) and is still updated. Do not bring back
  the beta wording or a note at the top of every page; what a reader must know about the state of the data
  stands in `about.html`. The four pages of the site are open to search engines (since 18 December 2026); the
  stand-alone HTML files of the project among the heavy files keep `noindex`.
- Heavy files never enter Git. They are staged by `tools/build_db.py` in the folder `stage` of
  `local.toml` and sent with `tools/sync_heavy.py`. `tools/check.py` refuses files above 20 MB.
- Push only when the owner asks. A push to `main` publishes the site at once.
- The author is shown as name, year and URL. No e-mail address anywhere (`tools/check.py` looks for one).
- Derived data must not look official: every map carries "Derived in this work from ... data; not an
  official product of ...", and the footer says the same.
- Meteosat image data are not redistributed. When the reference satellite of an event is a Meteosat,
  `build_db.py` leaves out the brightness-temperature layer of the viewer (`bt_ok`). The figure of the
  analysis with the image in grey behind the heights is shown (decision of the owner, 11 December 2026):
  `copy_figure` adds the line "Contains modified EUMETSAT Meteosat data <year of the images>" under it,
  and the caption on the page names EUMETSAT. Look at the credit in a new figure of this kind before
  it is published.
- Fields from Volcanoes of the World (eruption dates, VEI, volcano numbers) are credited to the Global
  Volcanism Program and are not under CC BY. The citation names the version of the database and its
  date, as the GVP asks, because earlier versions are not kept online: "Global Volcanism Program, 2026.
  [Database] Volcanoes of the World (v. 5.4.1; 15 Nov 2026). Distributed by Smithsonian Institution,
  compiled by Venzke, E." The version is the one the web service served on the day of the fetch (the CSV
  itself does not name it). Add the DOI of the version series only when it resolves at doi.org (the DOI of
  the 5.4 series in the example of the GVP site answered 404 on 18 December 2026).
- `curation/human_review.csv` holds the verdicts of the owner. Add or change a row only when the owner
  gives a verdict; never fill it from an agent's own judgement.
- Charts follow the rules written at the top of `assets/js/charts.js` (one y axis, a legend for two or
  more series, hover with one tooltip, a table twin, text never in a series colour). Colours come from
  the variables in `assets/css/site.css`; the comparison holds six events at most because the palette
  has six validated colours.

## How the database is made

`tools/build_db.py` reads, in the research project named in `local.toml`:

- `outputs/trials/<id>/` (slots `h_*.npz`, `track.csv`, `track.npz`, `vis.csv`, figures, `gis/track.gpkg`),
  `outputs/trials/summary.csv` and `tropopause.csv`, and the trial tables in `docs/candidates/`;
- the sources listed in `curation/extra_sources.json`: finished products (NetCDF) and older series that
  are not trials;

and in this repository:

- `curation/events/<id>.json`: the texts of the page in English and Japanese, the rank and its reason,
  the reported heights, the points to check. Written from the documents of the project, by a person or
  an agent; `rank` is one of A, B, C, X.
  Two optional switches: `"vis_chart": false` leaves out the chart of the automatic visible-band series
  (where the text quotes numbers taken by hand, or the series holds other cloud); `"temp_height": false`
  leaves out the height of the cloud temperature (near-isothermal air, where that height is not unique).
- `curation/volcanoes.csv`: names in both languages, GVP number and region of every volcano.
- `curation/hold.csv`: events whose analysis is under way (shown as "not attempted yet").
- `curation/human_review.csv`: verdicts of the owner; a row replaces the rank and marks the event as
  checked by eye. On 18 December 2026 the owner checked every solved event and set its rank; after that
  check rank C means "for reference only" (the eruption cloud is barely seen). A new event gets its rank
  from the notes as below and is shown as not checked until the owner gives a verdict.
- `db/gvp_eruptions.csv` and `db/candidates.csv`, made by `tools/build_gvp.py` from the eruption table
  of the Global Volcanism Program (a CSV from its web service; the path is in `local.toml`).

An event is exported again only when its inputs changed; `--force` exports all, `--light` rewrites the
light files from the manifests in the stage without touching heavy files.

## Adding an event

1. Solve and track it in the research project (a row of a trial table and `scripts/run_trial.py`, or a
   product). Its folder in `outputs/trials/` must hold `track.csv`.
2. If the volcano is new, add a row to `curation/volcanoes.csv`.
3. Write `curation/events/<id>.json` (copy one of a similar event). Take every number from the
   documents and tables of the project. Give rank A only when the cloud is followed from the vent and
   its height agrees with an independent measure; B when a stated limit applies; C when an open question
   decides whether the numbers describe the eruption cloud (list the points in `check_en` / `check_ja`);
   X when no height of the eruption cloud was obtained.
4. A source that is not a trial folder gets an entry in `curation/extra_sources.json`.
5. If the event was on hold, remove its row from `curation/hold.csv`.
6. Run `tools/build_db.py`, `tools/check.py`, look at the page with `tools/serve.py`
   (`http://127.0.0.1:8771/event.html?id=<id>`), then `tools/sync_heavy.py <id>` and
   `tools/check.py --remote --sample 3`.
7. Add a line to `CHANGELOG.md`, commit, and push when the owner asks.

An eruption before July 2015 is a special case: add its event as above; it is listed without changing
`PERIOD_START` in `tools/build_gvp.py`.

## Updating the eruption list

Fetch the eruption table of Volcanoes of the World from the GVP web service again (the request is in
`README.md`), note the version of the database that the GVP site names that day, set `GVP_CITATION` and
`GVP_FETCHED` in `tools/build_gvp.py`, run `tools/build_gvp.py`, then `tools/build_db.py --light`. Change the
same citation in `assets/js/event.js` (`GVP_CITATION`), `about.html` (both languages share the list of
sources) and `README.md`.

## Things that bite

- "Followed" counts the slots in which the followed cloud holds accepted nodes (a height), as the research
  project does; a slot in which the outline holds cold cloud without a node is not counted. A page shows the
  slots around the track, not every slot that was solved (`slots.solved` and `slots.total`).
- The date in a title comes from the name of the trial (often the local date); `onset_utc` is UTC.
- Longitudes are 0 to 360 in the grids (areas cross the 180th meridian). GeoTIFFs are split at 180 degrees.
- The pages rewrite `https://gis.ikgm.net/volcanicplume4d/` to `/heavy/` on localhost, which
  `tools/serve.py` maps to the stage. A page that works locally can still fail in public when the
  files were not sent: run `tools/check.py --remote`.
- The file server caches for hours. A changed file with the same name may be served stale for a while;
  frames carry the slot in their name and do not change unless the series is solved again.
- `three` is resolved through the import map in `event.html`; a page that loads `viewer.js` needs it.
- Raise `FORMAT` in `tools/build_db.py` when the format of the frames or of the maps changes; every
  event is then exported again.
- Two volcanoes closer than 0.35 degrees (Klyuchevskoy and Bezymianny, Mauna Loa and Kilauea) are told
  apart in `tools/build_gvp.py` by the nearest volcano of the table.
- The viewer keeps the decompressed frames up to a budget (160 MB, 48 MB on a small device; least recently used first out)
  and fetches a whole series ahead only when it fits that budget. The wheel zooms the 2-D map only after a click on it.
