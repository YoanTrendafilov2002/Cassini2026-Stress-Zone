# Satellite observations for cross-border dam operations

**tanDAM project team**

*Methods and prototype evaluation · Tagus and Lower Danube case studies*

## Abstract

Satellite imagery is the primary evidence for where and how much surface water changed in tanDAM. River gauges provide the timing and magnitude of local flow changes. Placing the two on the same river network lets operators examine a floodplain observation alongside the flow recorded upstream and downstream, even when national data differ in coverage or timing. The February 2026 Tagus archive illustrates flood mapping with Sentinel-1 radar. A 26-date Sentinel-2 series at Ruse–Giurgiu shows changes in mapped water area and checks local river alignment. A separate one-dimensional release model tests how a hypothetical discharge change propagates downstream. The evidence supports retrospective spatial analysis and comparative flow scenarios. Operational forecasting requires further calibration with synchronized release and gauge records.

## 1. Study areas and evidence

The Tagus case links Alcántara and Cedillo in Spain with Fratel, Belver, Tramagal and Almourol in Portugal. It pairs an archived Sentinel-1 time series with selected observations from the February 2026 flood. The Ruse–Giurgiu case spans the Danube along the Bulgarian–Romanian border. Its optical water masks cover the local cross-border reach, while the model routes a hypothetical release along the main channel from Iron Gate II. Geographic context comes from OpenStreetMap waterways, terrain and long-term surface-water occurrence. The two cases demonstrate a common workflow with different satellite sensors and different gauge constraints. [Tagus archive](tagus-model.md#historical-validation-and-river-conditions) · [Danube route](ruse-release-route.md)

Each record carries the source, observed quantity, spatial footprint and the finest time precision available. The Tagus event replay uses verified public availability where it can be established and keeps retrospectively assembled evidence on its observation timeline. This distinction matters when testing what an operator could have known at a given hour.

## 2. Satellite methods

### 2.1 Tagus flood extent from Sentinel-1

Sentinel-1 C-band radar can image through cloud and in darkness. Smooth open water often returns less radar energy than surrounding ground. A threshold can therefore map open-water extent across both sides of a border on the same observation, including low-lying areas beyond the reach of river gauges. Rough water, radar shadows, buildings and inundated vegetation complicate this interpretation. The published Sentinel-1 flood-mapping literature establishes the basis for radar classification and the importance of quality flags [1, 2].

The project bundles 19 VV backscatter frames over Spanish reservoirs and 19 over the lower Tagus from November 2025 to March 2026. It preserves the encoded imagery and the original analysis masks. The default is the source-saved −17 dB threshold, with a four-of-eight water-neighbour cleanup. Gain or loss uses pixels valid in both scenes and requires a backscatter change of at least 3 dB in the corresponding direction. Automatic comparison prefers a pre-event reference on the same inferred 12-day date phase, then the latest eligible earlier frame. Relative orbit remains unverified. Areas are pixel counts multiplied by 0.01 km² per nominal 100 m reservoir cell or 0.0225 km² per nominal 150 m downstream cell. [Tagus raster methods and scene manifest](tagus-story.md)

The 8 February frame shows **181.6 km² newly classified as water** relative to 15 January, with **98.9% paired coverage** of the analysis mask. The value describes the chosen footprint, threshold and image pair. Paired coverage measures where a comparison was possible. Classification accuracy requires separate reference evidence. Product identifiers, exact acquisition times and public availability remain unresolved for these supplied frames. The separate event archive includes Copernicus Global Flood Monitoring (GFM) products and an ICEYE rapid-mapping delivery, each with its own footprint and timing. GFM also uses Sentinel-1, so agreement can corroborate processing results without providing a fully independent observation [3]. [Copernicus rapid-mapping activation EMSR864](https://mapping.emergency.copernicus.eu/activations/EMSR864/)

### 2.2 Ruse–Giurgiu surface water from Sentinel-2

Sentinel-2 optical imagery gives a visible shoreline and spectral detail for interpreting water masks on clear dates [4]. The prototype imports 26 dated RGB images and corresponding masks for 1 April to 11 October 2026. It retains the supplied area values and calculates a local occurrence raster as the fraction of masks with water in each cell. The product identifiers, original classifier and cloud-quality records are unverified. The grid aligned for this archive has nominal 19.5 m spacing. The source masks map 25.116 km² on 1 April and 17.501 km² on 11 October within the case footprint. The reported values describe mapped surface area and are sensitive to mask quality and sampling dates.

JRC Global Surface Water supplies a separate Landsat-derived baseline of water occurrence over many years [5]. The alignment script matches the optical masks to this historical pattern. A local check sampled the mapped Danube centreline at 253 positions inside the optical footprint. All intersected pixels classified as water in more than half the scenes, and 252 intersected pixels classified as water in every scene. This supports the planform placement near Ruse and Giurgiu. [Danube geometry and alignment check](ruse-release-route.md)

![Archived mapped water area in two case study footprints](images/methodology-water-area.png)

*Figure 1. Total mapped water area from the bundled case-study arrays. Ruse–Giurgiu uses supplied Sentinel-2 masks. The lower Tagus uses Sentinel-1 at the saved thresholds. Each point is an acquisition. The panels have different footprints and scales, and dates between observations are unsampled.*

### 2.3 Kakhovka as a second radar example

The Lower Dnipro archive displays dated Sentinel-1 masks and pre-event comparisons for the Kakhovka reservoir and downstream floodplain. Thresholds and reference scenes come from the supplied archive. The preliminary UNOSAT product published on 9 June 2023 provides external context from ICEYE and Sentinel-3. It aggregates observations from 6–9 June over its own footprint. A comparison with tanDAM’s single-date maps would require matched spatial and temporal coverage. [Kakhovka viewer notes](tandam-demo.md) · [UNOSAT cumulative water extent](https://unosat.org/products/3616)

## 3. Release routing and validation

The release slider prescribes an added discharge over 24 hours. The model first delays the input hydrograph and then spreads it through linear storage. With delayed inflow `I`, storage `S` and time constant `K`, it solves `dS/dt = I − Q` with outflow `Q = S/K`. Outflow volume for each time step equals inflow volume plus the decrease in storage. This is the Lag and K family of hydrologic routing methods [6]. The route follows the mapped main stem through ordered dams and gauges. On the Danube, the computed 367.7 km route length from Iron Gate II to Giurgiu is within about 0.6% of the 370 km navigation chainage. Channel length and water-mask agreement support the geometry. Travel time needs separate hydrologic evidence.

The Danube fit uses changes in daily discharge at the Novo Selo and Ruse gauges over 338 navigation km. Fitting 2024 records yielded a 42-hour lag and a 30-hour storage time constant. With those parameters fixed, the 2025 holdout yielded a change RMSE of **49.27 m³/s**, compared with **79.26 m³/s** for a fitted delay only and **217.61 m³/s** for a same-day upstream gauge. This quantifies performance on daily changes over the gauged reach. Applying these parameters per kilometre across the demonstration corridor and reading hourly arrivals are extrapolations. [EAEMDR gauge data and calibration procedure](ruse-release-calibration.md)

The Tagus slider uses an illustrative 10-hour combined lag from Cedillo to Almourol and a 2-hour storage constant per reach. It assumes intervening dams pass on the added volume. Its discharge response is conditional on those assumptions. Published Tagus research evaluated operating strategies with a two-dimensional hydraulic model and illustrates the additional evidence required to assess inundation under alternative releases [7]. [Tagus model parameters](tagus-model.md)

## 4. Interpretation and reproducibility

Satellite maps show where water expanded at the time of an overpass. Gauges show when flow or stage changed at a station. Used together, they can test whether a proposed hydraulic explanation fits both the timing and the observed inundation footprint [8]. Optical cloud, radar geometry and observation gaps constrain that evidence. Independent reference samples spanning wet, dry and uncertain areas would allow an accuracy assessment and uncertainty intervals for area [9]. Estimating reservoir volume, flood depth and the contribution of any individual dam calls for local elevation or storage relationships, synchronized release and tributary records, and a hydraulic model evaluated against independent gauge and extent observations.

The repository bundles scene dates, source-saved thresholds, comparison choices, valid coverage and area calculations. The [Tagus archive manifest](../site/data/tagus/story/manifest.json) preserves source metadata and checksums. The [Ruse calibration dataset](../site/data/ruse/release-calibration.json) contains the fit and holdout inputs and results. The local method notes document the extraction scripts, geometry checks and assumptions for reproducing the figures and flow scenarios. [Project repository](https://github.com/YoanTrendafilov2002/Cassini2026-Stress-Zone)

## References

1. Torres, R., et al. (2012). GMES Sentinel-1 mission. *Remote Sensing of Environment*, 120, 9–24. [DOI 10.1016/j.rse.2011.05.028](https://doi.org/10.1016/j.rse.2011.05.028)
2. Twele, A., Cao, W., Plank, S., & Martinis, S. (2016). Sentinel-1-based flood mapping: a fully automated processing chain. *International Journal of Remote Sensing*, 37(13), 2990–3004. [DOI 10.1080/01431161.2016.1192304](https://doi.org/10.1080/01431161.2016.1192304)
3. Wagner, W., et al. (2026). The fully-automatic Sentinel-1 Global Flood Monitoring service: Scientific challenges and future directions. *Remote Sensing of Environment*, 333, 115108. [DOI 10.1016/j.rse.2025.115108](https://doi.org/10.1016/j.rse.2025.115108)
4. Drusch, M., et al. (2012). Sentinel-2: ESA’s optical high-resolution mission for GMES operational services. *Remote Sensing of Environment*, 120, 25–36. [DOI 10.1016/j.rse.2011.11.026](https://doi.org/10.1016/j.rse.2011.11.026)
5. Pekel, J.-F., Cottam, A., Gorelick, N., & Belward, A. S. (2016). High-resolution mapping of global surface water and its long-term changes. *Nature*, 540, 418–422. [DOI 10.1038/nature20584](https://doi.org/10.1038/nature20584) · [JRC Global Surface Water data](https://global-surface-water.appspot.com/download)
6. U.S. Army Corps of Engineers, Hydrologic Engineering Center. *HEC-HMS Technical Reference Manual*. [Lag and K model](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model)
7. Fernández-Nóvoa, D., et al. (2024). How to mitigate flood events similar to the 1979 catastrophic floods in the lower Tagus. *Natural Hazards and Earth System Sciences*, 24, 609–630. [DOI 10.5194/nhess-24-609-2024](https://doi.org/10.5194/nhess-24-609-2024)
8. Horritt, M. S., & Bates, P. D. (2002). Evaluation of 1D and 2D numerical models for predicting river flood inundation. *Journal of Hydrology*, 268, 87–99. [DOI 10.1016/S0022-1694(02)00121-X](https://doi.org/10.1016/S0022-1694(02)00121-X)
9. Olofsson, P., Foody, G. M., Herold, M., Stehman, S. V., Woodcock, C. E., & Wulder, M. A. (2014). Good practices for estimating area and assessing accuracy of land change. *Remote Sensing of Environment*, 148, 42–57. [DOI 10.1016/j.rse.2014.02.015](https://doi.org/10.1016/j.rse.2014.02.015)
