# Tagus river route

The replay map follows the mapped Tagus main stem from Alcántara to Almourol. The bundled [GeoJSON](../site/data/tagus/river-route.geojson) provides one upstream-to-downstream line per connection in the replay archive. Stationary arrows show direction. Reach highlights reflect routed flow changes at the selected model hour. Scenario calculations use the [routing model](tagus-model.md).

The source is the OpenStreetMap Tagus waterway relation 2127463, version 61, with a relation timestamp of 27 August 2026 at 07:34 UTC. This timestamp identifies the map relation revision. The February replay uses its own observation and imagery timestamps. [OpenStreetMap relation](https://www.openstreetmap.org/relation/2127463)

The extractor reads the relation's ordered `main_stream` ways, verifies that consecutive ways share an endpoint, and projects each archive station coordinate to the nearest main-stem segment. It cuts the chain at those positions and simplifies each part to a 10 m tolerance in a local metric approximation. Consecutive lines share the same snapped coordinate. The tolerance describes geometry simplification. The positional accuracy of the original mapping depends on its source.

| Archive location | Distance to mapped main stem |
| --- | ---: |
| Alcántara | 686 m |
| Cedillo | 89 m |
| Fratel | 99 m |
| Belver | 104 m |
| Tramagal | 78 m |
| Almourol | 146 m |

To regenerate the file from the live source, run `python pipeline/tagus_river_route.py` from the repository root. To regenerate from a saved full-relation response, pass `--snapshot PATH`. The GeoJSON records a SHA-256 of the canonicalized OpenStreetMap elements. The site reads the bundled GeoJSON with no runtime request to OpenStreetMap.

River geometry © OpenStreetMap contributors, available under the Open Data Commons Open Database License 1.0. [Attribution and license](https://www.openstreetmap.org/copyright)
