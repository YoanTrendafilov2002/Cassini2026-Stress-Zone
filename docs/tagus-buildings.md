# Tagus building detail

The local Tagus scenes use building footprints from the Overture Maps Buildings release `2026-11-18.0`. The data covers bounded extracts around Alcántara and Cedillo in Spain and Fratel, Belver, Abrantes, Constância, Vila Nova da Barquinha and Santarém in Portugal. The focus boxes are display areas around the settlements and nearby reaches. [Release catalogue](https://stac.overturemaps.org/2026-11-18.0/buildings/building/collection.json)

The renderer uses each footprint’s exterior ring, simplified by approximately one metre and quantized to `0.00001°`. It fills interior holes, repairs corners collapsed by quantization, and skips degenerate or very small rings. Building height comes from the Overture `height` value when available. The display estimates missing heights as three metres per mapped floor or a six-metre extrusion when floor counts are also missing. The 25,526-footprint bundle includes 92 source heights, 221 floor-based estimates and 25,213 default extrusions. The manifest counts each height method by settlement.

Building coverage and heights reflect the Overture release snapshot. The buildings provide geographic context for the replay and scenario. Dates and water evidence retain the sources in the Tagus archive. [Buildings guide](https://docs.overturemaps.org/guides/buildings/)

Run `python pipeline/tagus_buildings.py` with `pyarrow` and `shapely` installed to regenerate the static files. The extractor reads Overture’s STAC index, then uses the selected Parquet files’ row-group bounds to constrain the download. The runtime reads the bundled products locally.

Building footprint data © Overture Maps Foundation and OpenStreetMap contributors. The selected footprints also draw on Microsoft Global ML Building Footprints under ODbL and work derived from Spain’s Instituto Geográfico Nacional BTN 2024 under CC BY 4.0. [Overture attribution and licensing](https://docs.overturemaps.org/attribution/#buildings) · [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
