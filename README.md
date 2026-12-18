# VolcanicPlume4D: eruption cloud heights from geostationary stereo (beta)

A database of the height and shape of volcanic eruption clouds, solved slot by slot from the parallax
between two geostationary weather satellites. One page per eruption with a viewer of the height fields
(map and 3-D), time series, figures and data files; a page that compares up to six eruptions; English
and Japanese.

Site: https://geoign.github.io/volcanic-plume-4d/

**This is a beta.** The author has checked every solved event by eye and set its rank; most events are
still trial solves. Pages, data files and ranks may change without notice. Not for aviation or hazard decisions. The data were derived
in this work from data of JMA, NOAA, KMA and EUMETSAT and are not an official product of any agency.

## What is listed

- every event the research project tried to solve, ranked by how far the result can be trusted
  (A validly analysed, B partly analysed, C for reference only, X could not be analysed);
- every eruption of Volcanoes of the World (Global Volcanism Program) with a Volcanic Explosivity
  Index of 3 or more whose activity reaches 7 July 2015 or later (the start of Himawari-8), with the
  reason where nothing is solved (N not attempted yet, X no readable pair of imagers or no event).

Earlier eruptions are added one by one when a way to solve them exists.

## Layout

| Path | Contents |
|---|---|
| `index.html`, `event.html`, `compare.html`, `about.html` | the four pages (static; no build step) |
| `assets/` | style sheet, scripts, the land outline of the overview map, Leaflet and three.js |
| `db/index.json` | one entry per event and per listed eruption (what the catalogue reads) |
| `db/events/<id>.json` | everything a page shows: facts, texts, time series, links to the heavy files |
| `db/tracks/<id>.csv` | time series of the followed cloud, slot by slot |
| `db/thumbs/<id>.png` | height map of the reference slot |
| `db/events.csv`, `db/gvp_eruptions.csv`, `db/candidates.csv` | the same lists as tables |
| `curation/` | what a person decides: texts and ranks of each event, names of volcanoes, verdicts |
| `tools/` | scripts that make `db/` and the heavy files from the outputs of the research project |
| `docs/data_format.md` | the formats of the files above and of the heavy files |

Heavy files (height fields of every slot for the viewer, cloud-optimised GeoTIFFs, outlines, figures,
the NetCDF product of Hunga 2022) are not in this repository. They are served from
`https://gis.ikgm.net/volcanicplume4d/<id>/...`, and the pages link to them.

## Updating the database

The research project (its outputs and tables) lives outside this repository; `local.toml` (not in Git)
names its folder, the staging folder of the heavy files and the rclone remote. See `AGENTS.md` for the
steps. In short:

```
python tools/build_gvp.py          # eruption list (after a new GVP table or new survey events)
python tools/build_db.py           # db/ and the staged heavy files; only changed events are exported
python tools/check.py              # consistency of db/, the stage and the repository
python tools/sync_heavy.py         # heavy files to the file server
python tools/check.py --remote --sample 3
python tools/serve.py              # local preview at http://127.0.0.1:8771/ (heavy files from the stage)
```

Then commit and push; GitHub Pages serves the `main` branch.

The eruption table of Volcanoes of the World comes from the web service of the Global Volcanism Program
(no account), saved as the CSV that `gvp_eruptions` in `local.toml` names:

```
https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_Eruptions&outputFormat=csv
```

## Licence and citation

- Data of this work (the `db/` folder, the figures and the files on the file server): CC BY 4.0, see
  `LICENSE-DATA`. Fields taken from Volcanoes of the World (eruption dates, VEI, volcano numbers)
  belong to the Global Volcanism Program; cite them as: Global Volcanism Program, 2026. [Database]
  Volcanoes of the World (v. 5.4.1; 15 Nov 2026). Distributed by Smithsonian Institution, compiled by
  Venzke, E. (eruption table fetched from the GVP web service on 11 December 2026). Satellite images are
  not redistributed.
- Code: MIT, see `LICENSE`. `assets/vendor/` holds Leaflet (BSD 2-Clause) and three.js (MIT).
- Sources of the satellite data and of the other data: the page "About and sources" (`about.html`).

Cite as: Ikegami, F. (2026). VolcanicPlume4D: a database of eruption cloud heights from geostationary
stereo (beta). https://geoign.github.io/volcanic-plume-4d/ (see `CITATION.cff`).
