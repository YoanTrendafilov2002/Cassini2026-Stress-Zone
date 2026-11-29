# tanDAM user guide

[Open the live app on Cloudflare Pages](https://cassini2026-stress-zone.pages.dev/)

## Open a case

The app starts on the Europe map. Use search to find a dam, river, basin, or site. For the main case, select **Ruse–Giurgiu Case Study** in the toolbar. **Other cases** opens **Tagus Case Study** and **Kakhovka Case Study**. Use **×** to close the case.

![The Europe map with the case study buttons and acquisition timeline](images/tandam-europe.jpg)

## Try a release

1. Open Ruse–Giurgiu or Tagus. Both have a **Dam release scenario** panel.
2. Move the slider to set the extra flow in cubic metres per second. The model holds that increase for one day.
3. Read the downstream flow on the chart. Open **Routing and sources** for the estimated arrival, peak, and data behind the model.
4. Select **Show river reach** to follow the mapped channel. The Danube route runs from **Iron Gate II** to **Giurgiu**. The Tagus route runs from **Cedillo** to **Almourol**. Use the return button to go back to the case view.

**Ruse–Giurgiu.** A one-day increase of 500 m³/s at Iron Gate II, with the mapped reach open.

![Ruse–Giurgiu release slider, downstream flow chart, and reach labels](images/tandam-ruse-release.jpg)

**Tagus.** The same slider workflow at Cedillo, with the downstream flow chart for Almourol.

![Tagus release slider, downstream chart, and labelled river corridor](images/tandam-tagus-release.jpg)

For a Tagus scenario with several dams or different release times, select **Dam operator**. Choose a preset or use **Detailed** to change the release settings. Select **Play run** to see how the scenario progresses. [Tagus model](tagus-model.md)

## Read the imagery and observations

- In either case, click a date dot in the **Site** chart. Shift-click a second dot to compare scenes. **Data** lists the selected dates and **Changes** shows the first and last mapped water areas and their difference. Use the arrow keys and Enter to select chart dates with a keyboard.
- **Ruse–Giurgiu** uses Sentinel-2 optical scenes. **True colour** shows the optical image and **Water** toggles the classified layer. [Demo walkthrough](tandam-demo.md)
- **Tagus** uses Sentinel-1 VV radar. **Radar** shows backscatter and **Water** toggles the classified layer. The map opens at Abrantes and the chart reports areas across the archived lower Tagus footprint. Open **Flood replay** for station readings, corridor flows, and the event log. Use **Sentinel-1 story** for the radar swipe and Spanish reservoir scenes. [Flood archive and source notes](tagus-model.md) · [Sentinel-1 method](tagus-story.md)
- At **Kakhovka**, use the case chart or its date buttons. **Data** identifies the reservoir and downstream Sentinel-1 scenes. **Changes** shows the comparison for the selected scenes. [Demo walkthrough](tandam-demo.md)

![Ruse–Giurgiu’s Sentinel-2 study with a date chart, water layer, and change summary](images/tandam-ruse-study.jpg)

![Tagus’s Sentinel-1 study with the same boards and a 3D view of Abrantes](images/tandam-tagus-study.jpg)

The Tagus radar swipe below compares 15 January and 8 February 2026. [Methodology paper](methodology-paper.md)

![Sentinel-1 radar comparison and mapped water gains along the lower Tagus](images/tandam-tagus-sentinel1.jpg)

## Interpret a release scenario

The Danube model was fitted to 2024 daily discharge at Novo Selo and Ruse and checked on 2025 readings. The fit is extended to Iron Gate II and Giurgiu along the mapped channel. [Calibration](ruse-release-calibration.md) · [Mapped reach](ruse-release-route.md)

The Tagus model uses illustrative travel times and spreads the release as it moves downstream. It assumes downstream dams pass the added flow through. The chart shows the first 48 hours. [Model assumptions](tagus-model.md) · [Mapped reach](tagus-river-route.md)

Use the charts to compare hypothetical releases. Operational decisions require current measurements, dam operating limits, and a model validated for the specific reach and decision.
