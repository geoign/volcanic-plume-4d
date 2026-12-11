# Formats

## Light files (this repository)

`db/index.json`: `generated`, `heavy` (root URL of the heavy files), `period_start`, `counts` by rank,
`listed` (eruptions of VEI 3 or more), `regions`, and `entries`. An entry is an event (`kind: "event"`)
or an eruption of Volcanoes of the World without a solved event (`kind: "eruption"`, id `gvp_<number>`):
`id`, `title_en/ja`, `date`, `volcano_en/ja`, `gvp_number`, `region`, `lon`, `lat`, `rank`,
`reason_en/ja`, `review`, `pair`, `satellites`, `vei`, `eruption`, `ref` (numbers at the reference slot),
`tropopause_km`, `reported`, `followed`, `solved`, `not_eruption`, `not_fixed`, `vis`, `thumb`, `spark`.

`db/events/<id>.json`, for an event: the texts (`summary`, `caveats`, `check`, `vis`, `rank_reason`,
each with `_en` and `_ja`), `pair` (satellites, bands, sources), `slots` (`solved`: slots shown on the page; `total`: slots solved in the series; `followed`: slots in
which the followed cloud has a height; first and last slot), `reference` (slot and the numbers of the followed cloud in it), `reported` (lowest and highest
reported height, km), `tropopause` (`km`; `source`: `reanalysis` or `radiosonde`; `station`: IGRA number and
distance of the radiosonde), `flags`, `series` (one array per column of the time series; `slot`
holds the nominal start of each scan, UTC), `vis` (the same for the visible-band solve), `frames`,
`figures`, `files`, `attribution_en/ja`. For an eruption: `gvp`, `events` (solved events inside it) and
`candidates` (explosive events of the survey with the pair of imagers that saw each).

`db/tracks/<id>.csv` is the table of the followed cloud as the research project wrote it. Heights are
kilometres above sea level, areas square kilometres, temperatures kelvin, times UTC.

## Heavy files (`https://gis.ikgm.net/volcanicplume4d/<id>/`)

`frames/<YYYYMMDD_HHMM>.bin`: one slot for the viewer, gzip. After decompression, with `n = nx * ny` of
`frames.grid` in the event file, rows from north to south:

| Bytes | Type | Meaning |
|---|---|---|
| `2 n` | uint16, little endian | height: `value * h_scale + h_offset` km (0.01 and -5.0); 0 = no data |
| `n` | uint8 | 0 not accepted, 1 accepted, 2 in the followed cloud, 3 followed and at the end of the height search |
| `n` | uint8 | only when `frames.layers` holds `bt`: 10 um brightness temperature, `value + bt_offset` K (150); 0 = no data |

`grid`: `lon0`, `lat0` are the centre of the north-west node (longitude 0 to 360), `dlon`, `dlat` the
spacing in degrees. Heights of a trial are lowered by the surface offset of the slot (`off` in
`frames.slots`), as in the time series. A window of more than 260,000 nodes is reduced by two.

`cog/height_km_<YYYYMMDD_HHMM>.tif`: the accepted heights of a slot as a float32 cloud-optimised GeoTIFF
(EPSG:4326, kilometres above sea level, no data = -9999), at the full grid and lowered by the surface
offset of the slot like the frames (the tags of the file state the offset). A window across the 180th
meridian is two files (`..._W.tif` west of it, `..._E.tif` east of it). `cog/urls.txt` lists them.

`coast.json`: coastline of the window (GSHHG), as arrays of `[lon, lat]`. `fig/`: figures. Other files
(outlines as GeoPackage, tables, NetCDF, animations) are listed in `files` of the event.
