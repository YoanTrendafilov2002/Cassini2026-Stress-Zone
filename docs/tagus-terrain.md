# Tagus terrain context

The Tagus map uses a continuous shaded terrain patch from Alcántara to the lower Portuguese valley. Higher-detail patches cover Abrantes through Almourol and the Santarém floodplain. The bounds below cover full Web Mercator tiles, including some margin around the focus areas.

| Bundled patch | Bounds W, S, E, N | Raster grid near centre | Rendering mesh spacing |
| --- | --- | ---: | ---: |
| `terrain` | −8.7891, 39.0960, −6.6797, 39.9097 | 59 m | 354 m |
| `terrain-abrantes-almourol` | −8.4814, 39.4362, −8.1299, 39.5040 | 15 m | 74 m |
| `terrain-santarem` | −8.7451, 39.1641, −8.6133, 39.3003 | 15 m | 59 m |

The elevation comes from Mapzen Terrain Tiles Terrarium PNGs served by AWS. All 100 elevation tile headers identify the EU-DEM source tile. Local raster grid spacing describes the resampled web map imagery. EU-DEM’s source cells are 25 m, and uncertain local heights, slopes, levees, and channels limit the map to visual context. The terrain tiles use Copernicus EU-DEM layers funded by the European Union. [AWS data registry](https://registry.opendata.aws/terrain-tiles/) · [Mapzen attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) · [European Digital Elevation Model](https://www.eea.europa.eu/en/datahub/datahubitem-view/d08852bc-7b5f-4835-a776-08362e2fbf4b/folder_contents)

The water gradient comes from the 1984–2021 JRC Global Surface Water Occurrence tiles. The gradient represents long-term observed water frequency. The dated Tagus flood and Sentinel‑1 layers supply event-specific evidence. Source: EC JRC/Google. [JRC Global Surface Water](https://global-surface-water.appspot.com/download)

## Regeneration

Run these from the repository root with Python, NumPy and Pillow. The cache keeps source PNGs and elevation attribution headers for repeatable processing.

```powershell
python pipeline/tagus_terrain.py corridor --cache work/tagus-terrain-cache
python pipeline/tagus_terrain.py abrantes-almourol --cache work/tagus-terrain-cache
python pipeline/tagus_terrain.py santarem --cache work/tagus-terrain-cache
```

The script downloads the expected tile pairs, stitches each grid, calculates shaded relief from the elevation, and writes the occurrence texture separately. `patch.json` records the projections, raster and mesh dimensions, spacing, and attribution. Mesh heights use the app’s `R × 256 + G − 1000` encoding. The browser reads the bundled files locally.
