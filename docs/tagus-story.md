# Sentinel‑1 Tagus flood story

The supplied `story_stepA.html` contains 19 acquisitions for the Spanish reservoirs and 19 for the downstream Tagus valley. The sequences span 17 November 2025 to 5 March 2026 and 16 November 2025 to 4 March 2026 respectively. The embedded imagery uses Sentinel‑1 VV backscatter. The attachment provides dates, geographic bounds, encoded backscatter, and area per cell. Product IDs, UTC acquisition times, and public release times are unresolved.

The **Sentinel‑1 story** view is retrospective and uses its own acquisition timeline. The February event replay retains its dated gauge, release, GFM, Sentinel‑2, and ICEYE evidence. **Known at the time** uses verified public availability for those records. The story’s date-only images supply independent evidence of surface water. The GFM archive retains its own acquisition gap.

The Tagus case opens on the 19 downstream acquisitions in the shared Site, Data, and Changes boards. The default pair is 15 January and 8 February 2026. The saved classified areas are 62.55 and 246.26 km², a net increase of 183.71 km² across the archived footprint. The water layer applies the saved threshold to each selected scene and uses the 3 dB rule below for the change colours. **Flood replay** opens the separate event clock, and **Radar story** adds the reservoir scenes, swipe, and threshold controls.

## Raster measurements

- The reservoir raster has nominal 100 m cells at 0.01 km² per cell. The downstream raster has nominal 150 m cells at 0.0225 km² per cell.
- The browser classifies valid pixels within the supplied occurrence masks at the selected threshold. It uses the source’s four-of-eight neighbor cleanup and requires a 3 dB change between valid paired pixels to label water gain or loss.
- Automatic comparison prefers an earlier scene with the same 12-day date phase, then an earlier scene. The date phase is inferred and acquisition orbit is unverified. The earliest scene in each area has no comparison.
- The source-saved threshold is −17 dB throughout. The attachment also supplies per-image automatic candidates. The story defaults to saved thresholds and offers the candidates as an explicit option. The overview charts and catalogue use the saved thresholds, while the comparison cards and threshold CSV reflect edits.
- The downstream 8 February scene produces 181.5975 km² of newly classified water relative to 15 January, with 98.939% valid paired coverage of the analysis mask. The area is specific to this raster, threshold and reference. Wind, rain, narrow reaches, coverage gaps and the classification rule affect the result.

The story quotes a media-reported Almourol peak of 9,057 m³/s and a roughly 3,900 m³/s Cedillo release on 6 February. The February replay separately records an APA hourly Almourol sample of 8,104.62 m³/s at 01:00 UTC. These observations have different reporting sources and should be interpreted at their original time grain. Radar shows the distribution of surface water. Attribution to individual dam releases requires release series, upstream and tributary inflows, and validated routing.

## Bundled source

The [manifest](../site/data/tagus/story/manifest.json) includes the source file digest, the scene dates, both masks, thresholds, reference scenes, area metrics, coverage, approximate landmarks, and the original case notes. All 38 scene PNGs and both masks are byte-preserved. The playback viewer loads the chosen area and date on demand. To reproduce the bundle with Python, NumPy, and Pillow, run `python pipeline/tagus_story.py path/to/story_stepA.html`. The extractor reads the embedded data literal without executing the document.
