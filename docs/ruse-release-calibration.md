# Calibrating the Ruse–Giurgiu release demo

The model routes an added release along the Danube. The routing fit uses daily discharge at Novo Selo and Ruse, two gauges 338.0 navigation km apart. The project extracted the discharge column from EAEMDR’s published tables and paired records by date. The project is responsible for the extraction and fit. [EAEMDR open data and reuse terms](https://www.appd-bg.org/pages-en?id=opendata)

| Year | Novo Selo, river km 833.600 | Ruse, river km 495.600 |
| --- | --- | --- |
| 2024, 366 days | [Daily table](https://www.appd-bg.org/documents/kpetrov/14_Apr_2026_13_15_31_Novo_selo_2024.pdf) | [Daily table](https://www.appd-bg.org/documents/kpetrov/14_Apr_2026_13_48_56_Ruse_2024.pdf) |
| 2025, 365 days | [Daily table](https://www.appd-bg.org/documents/kpetrov/14_Apr_2026_13_15_13_Novo_selo_2025.pdf) | [Daily table](https://www.appd-bg.org/documents/kpetrov/14_Apr_2026_13_48_52_Ruse_2025.pdf) |

## Fit and holdout

Lag and K represents travel and spreading in a channel reach. It shifts the upstream discharge by a lag `D`, then routes it through linear storage with time constant `K`. At each step the average outflow is inflow minus the change in storage divided by the step length. Storage evolves analytically under constant inflow during each step. This preserves water volume through the storage calculation. [USACE HEC-HMS Lag and K reference](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model)

The fit tested `D` from 0 to 96 hours and `K` from 0 to 72 hours on a three-hour grid. The daily model splits a fractional-day translation between adjacent day blocks. Each year starts at equilibrium with its initial input. Scoring omits the first 11 calendar days. The objective was root-mean-square error of the day-to-day changes in discharge at Ruse. Fitting changes reduces the influence of a persistent flow offset between sites.

The best 2024 fit has **42 hours of lag** and **30 hours of storage time** over the gauged reach. The 2025 check uses those same parameters. The comparisons include a pure delay fitted to 2024 on the same grid, a same-day gauge reading and a fixed three-day shift.

| Model | 2024 change RMSE | 2024 correlation | 2025 change RMSE | 2025 correlation |
| --- | ---: | ---: | ---: | ---: |
| Lag and K | 42.84 m³/s | 0.9545 | 49.27 m³/s | 0.9450 |
| Fitted delay only, 60 hours | 86.37 m³/s | 0.8845 | 79.26 m³/s | 0.8840 |
| Same-day gauge | 278.40 m³/s | 0.0701 | 217.61 m³/s | 0.2971 |
| Three-day shift | 194.82 m³/s | 0.6192 | 144.79 m³/s | 0.7308 |

The 30 candidate settings within 15% of the best 2024 error had 36–48 hours of pure lag and 63–84 hours of response-centroid delay (`D + K`). These ranges describe sensitivity to the gauge fit. Hourly release arrival remains an extrapolation from daily observations. The holdout validates daily changes only on the Novo Selo–Ruse reach.

## Applying the fit to the demo corridor

Iron Gate II lies near navigation km 863, above the Novo Selo calibration boundary. The scenario scales lag and storage time with distance along the main Danube. The reaches beyond the two calibration gauges use the same per-kilometre parameters as a first approximation. The model routes a prescribed release perturbation and can show its flow response. Stage, inundation, backwater and individual gate operations require more data and a hydraulic model. [Danube navigation lock location](https://www.viadonau.org/en/economy/the-danube-transport-axis/locks) · [ICPDR 2006 Danube floods, Fig. 28](https://www.icpdr.org/sites/default/files/The%20Analysis%20of%20the%20Danube%20Floods%202006%20FINAL.pdf)

## Reproduce

Run the script from the repository root with Python 3.10 or newer and `pypdf` installed. It downloads and checks the four source PDFs, then writes the daily inputs and fit results to `site/data/ruse/release-calibration.json`.

```sh
python pipeline/ruse_release_calibration.py --cache path/to/pdf-cache
```
