# tanDAM presentation walkthrough

This walkthrough follows the presentation’s Europe overview, satellite comparison, and operator warning flow. Start the local app from the repository root with `python -m http.server 8000 --directory site` and open the [Europe map](http://127.0.0.1:8000/). [CASSINI presentation](https://www.canva.com/design/DAHcQohpG1k/BBjybrfpntBOGg6Tjt5l4A/view)

## Europe and the operator experience

| Presentation beat | What to show | What to say |
| --- | --- | --- |
| **0:00 · Watch** | Start at the Europe map. Open **Sensors** to show Sentinel‑1 radar and Sentinel‑2 optical. The footer provides the pass timeline. | “The map contains 16,225 mapped dam features. This Europe-wide pass schedule illustrates the monitoring workflow.” |
| **0:20 · Detect** | Choose **7 days** in the footer to see multiple pass dates, then **Latest** to restore the latest fixture. Search **Ruse**, open **Danube at Ruse–Giurgiu**, click an acquisition dot and Shift-click another. Read the dates in **Data** and the difference in **Changes**. | “The archived Sentinel‑2 masks at Ruse give the observed water-area change between the two selected dates. Most Europe-wide events in this demo use fixtures.” |
| **0:40 · Inspect the change** | Return to **Latest**. In the report, choose **Kardzhali · Reservoir level drop**. Use its **Operator view** entry in the alerts card. | “Kardzhali illustrates a change on the Arda. Its storage example is simulated. The operator card lists connected dams and towns downstream.” |
| **1:00 · Warn** | In **Dam operator**, select **Iron Gate I** to switch to the Danube example. Show the distance and indicative arrival next to each town. Choose **None**, select **Kladovo**, then press **Notify 1 town** to show the local demo log. | “Kladovo is about 6 km downstream in this mapped example. The indicative ETA assumes 4 km/h. This step records a demo alert on this page.” |

## Ruse–Giurgiu case study

Open **Ruse–Giurgiu Case Study** from the Europe map. The archive panel compares the selected Sentinel-2 scenes. The release slider adds a one-day flow pulse at Iron Gate II and shows the routed response at Giurgiu. **Show river reach** frames the mapped main channel. [Routing fit](ruse-release-calibration.md) · [Mapped reach](ruse-release-route.md)

## Other cases

Open **Other cases** and choose **Tagus Case Study**. **Monitor** gives the February 2026 replay, including station measurements, corridor flows and official or archived satellite products. **Sentinel‑1 story** adds the dated before-and-after radar series. Choose a **Mapped town** and select **View buildings** to inspect a settlement with detailed terrain and 3D footprints. **Dam operator** opens the scenario controls and shows how an illustrative change propagates through connected dams and gauges. [Archive and method](tagus-model.md) · [Radar story](tagus-story.md) · [Terrain](tagus-terrain.md) · [Buildings](tagus-buildings.md)

For **Kakhovka**, use the case chart or its date buttons. **Data** shows the reservoir and downstream Sentinel-1 scene dates. **Changes** uses the saved reference for each scene.

Building heights can be estimated and the 3D display represents mapped structures. Flood depths require a calibrated hydraulic model. The presentation’s roadmap places live Danube ingestion, broader dam coverage, gauge-validated arrival and delivery by email, SMS or API in future work. [CASSINI presentation](https://www.canva.com/design/DAHcQohpG1k/BBjybrfpntBOGg6Tjt5l4A/view)
