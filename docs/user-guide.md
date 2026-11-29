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

- At **Ruse–Giurgiu**, click a date dot in the site chart. Shift-click a second date to compare Sentinel-2 water area. **Data** lists the imagery dates and **Changes** shows the difference in mapped water area. [Demo walkthrough](tandam-demo.md)
- On the **Tagus**, select **Monitor** and use the bottom timeline or choose a checkpoint. Open **Station readings** or **Corridor flows** for archived observations. Choose **Sentinel-1 story** for before-and-after radar imagery. [Flood archive and source notes](tagus-model.md) · [Sentinel-1 method](tagus-story.md)
- At **Kakhovka**, use the case chart or its date buttons. **Data** identifies the reservoir and downstream Sentinel-1 scenes. **Changes** shows the comparison for the selected scenes. [Demo walkthrough](tandam-demo.md)

The Tagus radar swipe below compares 15 January and 8 February 2026. [Methodology paper](methodology-paper.md)

![Sentinel-1 radar comparison and mapped water gains along the lower Tagus](images/tandam-tagus-sentinel1.jpg)

## Interpret a release scenario

The Danube model was fitted to 2024 daily discharge at Novo Selo and Ruse and checked on 2025 readings. The fit is extended to Iron Gate II and Giurgiu along the mapped channel. [Calibration](ruse-release-calibration.md) · [Mapped reach](ruse-release-route.md)

The Tagus model uses illustrative travel times and spreads the release as it moves downstream. It assumes downstream dams pass the added flow through. The chart shows the first 48 hours. [Model assumptions](tagus-model.md) · [Mapped reach](tagus-river-route.md)

Use the charts to compare hypothetical releases. Operational decisions require current measurements, dam operating limits, and a model validated for the specific reach and decision.
