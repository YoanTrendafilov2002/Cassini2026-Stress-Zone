# tanDAM

[Open the live app](https://cassini2026-stress-zone.pages.dev/) · [User guide](docs/user-guide.md) · [Methodology paper](docs/methodology-paper.md) · [System diagram](docs/images/tandam-release-decision-diagram.png)

Explore European dams, compare Sentinel imagery, and try a one-slider release scenario on the Danube or Tagus.

The app opens on Europe. Select **Ruse–Giurgiu Case Study** to start, or open **Other cases** and select **Tagus Case Study**. In either case, move the slider under **Dam release scenario** to see the modelled change in downstream flow.

## Run locally

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory site
```

Open [the Europe map](http://127.0.0.1:8000/) and select **Ruse–Giurgiu Case Study**. Find Tagus and Kakhovka under **Other cases**. Cloudflare Pages can serve `site/` directly with no build command.

## Demo

- **Ruse–Giurgiu** combines archived Sentinel-2 scenes and a 3D waterfront with a release scenario from Iron Gate II to Giurgiu. [Routing fit](docs/ruse-release-calibration.md) · [Mapped reach](docs/ruse-release-route.md)
- **Tagus** pairs a release scenario from Cedillo to Almourol with a 19-date Sentinel-1 water-area chart. Open **Flood replay** for the dated gauge, release, and event archive. [Satellite sources](docs/tagus-story.md) · [3D buildings](docs/tagus-buildings.md) · [Terrain](docs/tagus-terrain.md)
- **Dam operator** on the Tagus lets you compare more than one release. Choose a preset or use **Detailed** to edit the dams, then play back the scenario. [Model and data](docs/tagus-model.md) · [River trace](docs/tagus-river-route.md)
- The presentation starts in Europe and visits Kardzhali, Iron Gate, and Ruse. [Demo walkthrough](docs/tandam-demo.md)

## Tests

Run `node --test` for the archive, model, and satellite checks.

For the optional browser smoke test, start the local site and run the following in PowerShell with Playwright and its Chromium browser available.

```powershell
$env:TAGUS_BROWSER_URL = 'http://127.0.0.1:8000/'
node --test tests/tagus-browser.test.cjs
```

Set `TAGUS_PLAYWRIGHT_MODULE` to an absolute Playwright package path if needed. Set `TAGUS_CHROMIUM_EXECUTABLE` to use an installed Chrome or Chromium, and `TAGUS_BROWSER_WEBGL=1` to test the Tagus terrain and overlay with WebGL. The automated checks for the four existing routes use a renderer stub.

## Structure
- `site/index.html` – the whole app (CSS at the top, then the JS). Main pieces:
  - `init()` – builds the scene once data is loaded.
  - Terrain shader (`TU` uniforms: gain, uFlat = 2D map look, dim, water, fog).
  - `loadSite()` / `drawSite()` – Ruse high-res terrain + Sentinel-2 water overlay (drying coral, wetting blue, shorelines per date).
  - `ensureBuildings()` – extruded 3D buildings layer.
  - `BOARDS` / `applyBoards()` – board hiding, saved in localStorage key `damHidden`.
  - Sensors (S1, S2, SWOT, Landsat thermal, S3 thermal) and change events are **simulated** with a seeded random generator; replace with a real API feed.
- `site/data/` – terrain.jpg (hillshade + JRC water gradient), height.png (heights: R*256+G-1000 m), geo.json (rivers, lakes, basins, dams), places.json, ruse/ (26 real Sentinel-2 masks + RGB, occurrence, terrain, buildings.json).

## Dam operator view and warnings
- `renderOp()` builds the operator console; `renderAl()` builds dam warnings with the chain of downstream towns and dams.
- `data/downstream.json` holds, per dam, the river path below it, towns within ~7 km (with river km) and dams downstream/upstream.
- "Notify" is a demo and sends nothing; wire `opSend` to your alerting backend.

## River highlights and clouds
- River selection, released water and the likely-spread zone are painted into a canvas texture (`paintHL`) that the terrain shader reads, so the real river bed lights up instead of a drawn line.
- Decorative clouds come from `pipeline/clouds.py` and fade in at continental zoom. Sentinel-2 cloud percentages belong to the separate satellite evidence records.
- All European dams come from `pipeline/dams_all.py` (Overture infrastructure, class=dam) -> data/dams_eu.json.

## Changing the look
- Colours: CSS variables in `:root` (top of index.html): `--teal`, `--blue`, `--dry`, `--ink`, `--mute`, `--card`.
- Map tone: `TU` uniforms in the JS (`gain`, fog colour) and the colour ramp in `pipeline/tex2.py` (water gradient lo/hi values), then rebuild terrain.jpg.
- Fonts: `--mono` and the body font in the CSS.

## Data pipeline (Python 3: numpy, pillow, scikit-image, pyarrow, fsspec)
Run from a working folder in this order:
1. `dem.py` – AWS Terrain Tiles (Terrarium) z7 mosaic of Europe -> dem.npy
2. `geo.py` – Natural Earth rivers/lakes + basin watersheds -> geo.json
3. `export.py` – writes site/data/geo.json incl. the curated dam list (positions approximate)
4. `gsw8.py` – JRC Global Surface Water occurrence z8 tiles
5. `tex2.py` – builds site/data/terrain.jpg
6. `ovt2.py` – Overture Maps buildings for the Ruse bbox
7. `ter13.py`, `gsw13.py`, `align3.py`, `ruse.py` – Ruse high-res terrain, water masks from slider.html, georeferencing, site/data/ruse/*
8. `patch.py <name> lon0 lat0 lon1 lat1 z step` – high-res terrain patches (Bulgaria: `bg 22.3 41.2 28.7 44.25 10 4`, Kakhovka: `kak 32.15 46.3 35.35 47.95 10 3`)
9. `skirt.py` – low-res fading terrain around Europe (no hard map edge)
10. `towns.py` – towns with population from Overture divisions
11. `downstream.py` – downstream river path, towns and dams for every dam (graph over Natural Earth rivers, follows terrain downhill)
12. `kak.py <story.html>`, `kakfilt.py` – Kakhovka radar water masks from the case study, limited to the floodplain
13. `ovt3.py`, `bldkak.py` – Overture buildings for Kakhovka towns, simplified to blocks
14. `fp.py` – flood-prone layer (data/fp.jpg): ground that was wet only sometimes in JRC history, or sits under ~6 m above the nearest river. Drives the red likely-spread prediction.
Raw inputs (tiles, Natural Earth files) are downloaded by the scripts or noted at their top; paths may need adjusting.

## Real vs simulated
Real: terrain, JRC water gradient, Ruse Sentinel-2 masks (from slider.html), Overture buildings.
Simulated: satellite passes, EU change events (except Ruse), dam storage values, alerts not tagged REAL.
Ruse placement was matched automatically to JRC water (~19.5 m/px); confirm against the original bounds.

## Production suggestions
Swap the static files for tiled data (e.g. COG/PMTiles via a tile server), move change detection to a backend (Google Earth Engine or openEO / Copernicus Data Space), and port the view to deck.gl or CesiumJS if global streaming terrain is needed.
