# Tagus–Tejo release simulation

The prototype compares release edits at Alcántara, Cedillo, Fratel and Belver and shows the resulting simulated flow at Tramagal and Almourol. The chain follows the real corridor. The training case uses synthetic schedules, initial storage, operating limits, side inflows and routing parameters. Its outputs describe a conditional scenario in elapsed hours. The February 2026 replay provides separately dated observations and source material.

The one-slider scenario prescribes a 24-hour increase at Cedillo and plots the modeled hourly flow change at Almourol for the first 48 hours. The mapped main-stem route covers about 95 km through Fratel, Belver and Tramagal. The perturbation model assumes downstream dams pass through the added flow, uses the existing 10 hours of combined reach lag and uses a 2-hour storage time constant per reach. These are illustrative routing parameters. Event-matched gate operations and gauge-based travel times remain unverified. [Mapped Tagus reaches](tagus-river-route.md) · [HEC‑HMS Lag and K model](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model)

## Network and timestep

Alcántara → Cedillo → Fratel → Belver → Tramagal → Almourol. Flow progresses downstream in the model regardless of which site a reviewer opens first. The four reservoir nodes track storage and river releases. Tramagal and Almourol are observation locations represented as flow-through nodes in the training model. The Iberdrola and EDP responsibilities belong to the relevant assets. CHT and APA are the Spanish and Portuguese reporting and water-management agencies. [CHT, Cedillo](https://www.chtajo.es/embalse-Cedillo) · [Iberdrola, Alcántara](https://www.iberdrola.com/conocenos/generacion-electrica-power/energia-hidroelectrica/central-hidroelectrica-alcantara) · [APA register, EDP Tejo–Mondego](https://emas.apambiente.pt/content/edp_tejo_mondego)

Each reported training flow is an average over a one-hour interval, in m³/s. Each storage value is a volume in m³ at an interval boundary. A node adds its **incremental** local inflow to the routed flow reaching that node. This matters at dams in series and at tributary junctions. A cumulative downstream or tributary series can already contain water represented upstream. A downstream operator can hold a release while part of an upstream increase goes into storage. The model accounts for each flow in the reach or storage it actually enters. [HEC‑ResSim network](https://www.hec.usace.army.mil/confluence/ResSimDocs/rsum/developing-a-reservoir-network) · [ResSim tandem and parallel systems](https://www.hec.usace.army.mil/confluence/ResSimDocs/rsum/reservoir-systems) · [RiverWare on incremental and cumulative inflows](https://www.riverware.org/HelpSystem/8.1-Help/USACE_SWD/USACE_Simulation.3.04.html)

Ocreza joins between Fratel and Belver. The model includes the reach's lateral contribution in the synthetic increment at Belver. Zêzere joins between Tramagal and Almourol and enters the model at Almourol. Pracana and Castelo do Bode are regulated tributary sources whose event-matched releases would be needed for calibration. [APA Alvito assessment, p. 27](https://siaia.apambiente.pt/AIADOC/AIA2158/ParecerCA.pdf) · [Silva, Maia and Pinto, Tagus network, Fig. 1](https://fe.up.pt/shrha/publicacoes/pdf/JHRHA_6as/12_TSilva_EstudoDeEscoamentos.pdf)

## Reservoir storage and release

The model integrates inflow and release volumes for each reservoir and hour.

\[
S_{end} = S_{start} + (Q_{in} - Q_{gate} - Q_{spill})\Delta t.
\]

Here \(\Delta t=3600\) seconds. The training case uses gate and spillway flow as its two outflow components. The requested gate flow equals the base gate flow plus \((S_{start}-S_{target})/(12\times3600)\) plus the sum of selected edits for that hour. The gate ramp bounds are the previous controlled rate ±80 m³/s, with a zero lower bound. The final controlled rate also stays within gate capacity and available water above the reserve. If the reserve or capacity conflicts with the minimum ramp rate, the model honors the physical bound and reports the conflict. The spillway then passes water above the storage ceiling up to the modeled spill capacity. If the required spill exceeds that capacity, the model carries the residual excess into the next hour and reports the storage breach. The outputs show requests, applied rates and any exceeded training bounds. [HEC‑ResSim release decision and rules](https://www.hec.usace.army.mil/confluence/ResSimDocs/rs4um/reservoir-operations/reservoir-operations-the-rules) · [RiverWare mass balance and timestep conventions](https://www.riverware.org/PDF/RiverWare/documentation/SolutionApproaches.pdf)

Compare the two cases using the same starting storage, reach state, lateral flows, duration and rule parameters. Review both peak flow and ending storage, since postponing a release can retain water upstream. Compare the flow-through nodes in m³/s. Stage requires a suitable local stage–discharge relationship or a calibrated hydraulic model. [HEC‑ResSim alternatives](https://www.hec.usace.army.mil/confluence/ResSimDocs/rsum/alternative-editor) · [ResSim downstream control and local flows](https://www.hec.usace.army.mil/confluence/ResSimDocs/rsum/reservoir-operations/reservoir-operations-the-rules/the-downstream-control-function-rule)

## Reach travel and attenuation

A reach first delays each interval's release by its configured travel lag. The delayed flow then enters an attenuation store with \(Q_{out}=S_r/K\). \(K\) is the linear store's time constant. The equations below assume a constant delayed inflow \(I\) over the interval and express both duration and \(K\) in seconds.

\[
S_{r,end}=S_{r,start}e^{-\Delta t/K}+I K(1-e^{-\Delta t/K}),
\qquad
V_{out}=I\Delta t + S_{r,start}-S_{r,end}.
\]

The downstream interval average is \(V_{out}/\Delta t\). Integrating volume passes the full interval outflow to the receiving node. The configured lags are whole-hour queue offsets. At the start, the queues and stores hold water consistent with steady baseline flows. At the end, count water still in the queues and attenuation stores in the reach volume. This implementation draws on the published translation and linear storage concepts. The hydrographs and parameter values come from this prototype. [HEC‑HMS Lag model](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-model) · [HEC‑HMS Lag and K model](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model)

For the network balance, add the change of reservoir volumes to the change of volumes in the reaches. This should equal external inflow volume minus external outflow volume. Internal transfers cancel. The sensitivity comparison shows how the predicted peak depends on attenuation. Backwater, floodplain hydraulics and structures such as gates and weirs in a reach require separate hydraulic representation. [HEC‑HMS reach methods](https://www.hec.usace.army.mil/confluence/hmsdocs/hmsum/latest/reach-elements/selecting-a-reach-routing-method)

## Training case and repeatability

The run covers 48 hours, each with a one-hour step. Hour 0 is the interval from the start to the first hour. Hour 48 is the final storage boundary. The following values belong to the training fixture.

| Reservoir | Initial and target storage, million m³ | Storage bounds, million m³ | Base gate, m³/s | Maximum gate, m³/s |
| --- | ---: | ---: | ---: | ---: |
| Alcántara | 12 | 2–14 | 100 | 220 |
| Cedillo | 9 | 2–11 | 120 | 240 |
| Fratel | 8 | 2–10 | 140 | 260 |
| Belver | 6 | 1–8 | 160 | 280 |

- Each reservoir uses a 12-hour target-storage correction horizon, maximum gate movement of 80 m³/s per hour, and spill capacity of 200 m³/s.
- In corridor order, reach lags are 1, 2, 3, 2 and 3 hours. Nominal \(K\) is 2 hours. The attenuation sensitivity uses 1 and 4 hours.
- In corridor order, incremental local inflows are 100, 20, 20, 20, 20 and 40 m³/s. An additional synthetic Zêzere pulse at Almourol adds 20, 50, 80, 50 and 20 m³/s in elapsed hours 23–27.
- The default proposal increases Cedillo's gate request by 60 m³/s for hours 9–12 and Fratel's by 55 m³/s for hours 11–14. The nominal fixture gives an Almourol peak of about 300.00 m³/s in the baseline and 305.09 m³/s in the proposal, both in hour 25. The proposed peak is about 310.81 m³/s at \(K=1\) hour and 301.42 m³/s at \(K=4\) hours. These numbers illustrate how the same release edits can produce different downstream results under different routing assumptions.

A repeatable comparison needs the same model revision, fixture, baseline, selected asset IDs, edited intervals and amounts, route parameters, initial queue and storage states, duration, and reporting interval. Record applied flow, storage, spill, checks and mass-balance residual alongside the results. A no-change comparison should be identical. A one-hour pulse of 100 m³/s contains 360,000 m³, which should appear in downstream outflow plus water still stored or in transit. A serial-chain check must confirm that a pulse enters downstream storage or outflow only once. [HEC‑ResSim alternatives](https://www.hec.usace.army.mil/confluence/ResSimDocs/rsum/alternative-editor) · [RiverWare multiple runs](https://www.riverware.org/HelpSystem/9.4-Help/SolutionApproaches/Solutions_MRM.4.2.html)

From the repository root, run `node --test tests/tagus-engine.test.mjs`. The test fixture checks zero-edit equivalence, the default peak and sensitivity cases, routing and storage through the chain, end-of-run water still in transit, and what happens when two training limits conflict.

The engine rejects edit volumes and reach inventories beyond its numerical precision. The training interface offers the three documented attenuation settings.

## Historical validation and river conditions

The archive covers 1–8 February 2026. It retains original observations, later reports and public evidence clocks so that a reviewer can reproduce a dated cut. CHT email dispatch and confirmed receipt are separate. A blank availability time means the event-time public availability could not be established. The app uses exact UTC instants where the sources support them and keeps source-clock and date-only values at their original precision.

| Source and site | Quantity and coverage | Decision-time treatment |
| --- | --- | --- |
| CHT SAIH E_45 Alcántara and E_47 Cedillo | Daily mean total outflow in m³/s, 1–8 February | Retrospective. Original day cutoff and posting times remain unresolved. The archive links the station-specific SAIH charts. |
| CHT February event report | Approximate hourly Alcántara and Cedillo outflow digitized from charts. Separate dispatch record. | Retrospective. Report published in April. Hourly chart offset and message receipt are unresolved. [CHT event report](https://www.chtajo.es/documents/d/guest/informe_episodio_febrero2026-pdf) |
| APA Tagus flow clarification | Daily total release volume for Cedillo and Belver and daily river volume for Almourol, in hm³ | Retrospective. October publication and native reporting dates retained. [APA clarification](https://apambiente.pt/destaque2/esclarecimento-apa-sobre-os-caudais-do-rio-tejo) |
| APA InfoÁgua Belver | 48 hourly inflow, outflow and reservoir-elevation readings per series, 3 February 19:00 through 5 February 18:00 UTC | Public by the 5 February 18:40:12 UTC archive capture. [Belver archive capture](https://web.archive.org/web/20260205184012id_/https://infoagua.apambiente.pt/pt/cheias/cheia-detalhe/1627743544) |
| Fratel spot report | One VOST-sourced reading of 6,292.2 m³/s on 5 February at about 13:00 UTC | Public by the cited report at 15:42:30 UTC. [Contemporaneous report](https://noticiasdosorraia.sapo.pt/albufeiras-de-belver-e-fratel-estao-a-descarregar-mais-de-7-mil-metros-cubicos-por-segundo/) |
| APA/SNIRH through +ATLANTIC CoLAB ERDDAP | 192 hourly stage samples and 192 discharge samples at Almourol. Raw quality codes retained. Gauge datum and code interpretation are unspecified in the supplied metadata. | Retrospective. Original issue times remain unresolved. Cite APA/SNIRH and the archive. The provider requests prior contact for commercial use. [Almourol metadata and terms](https://erddap.colabatlantic.com/erddap/info/RS_PT_Tagus_Almourol/index.htmlTable) |
| APA Tramagal 17H/02H | Connected gauge. InfoÁgua exposes a rolling record, and an event-matched historical sample could not be recovered. | Shown as a coverage gap in the replay. The simulation represents a flow-through node at this location. [APA Tramagal InfoÁgua](https://infoagua.apambiente.pt/pt/cheias/cheia-detalhe/1627759478) |
| ANEPC and contemporaneous reporting | Dated public notices, evacuations, agency actions, tributary warnings and reported releases | The official 5 February 14:00 UTC notice appears at that checkpoint. Date-only or unresolved original publication events stay retrospective. [ANEPC flood notice](https://prociv.gov.pt/media/dqdiuu4d/aviso-%C3%A0-popula%C3%A7%C3%A3o-_-risco-de-cheias-e-inunda%C3%A7%C3%B5es-_-medidas-preventivas_05fev.pdf) |
| Copernicus GFM Sentinel‑1 | Seven lower Tagus observed-flood mosaics on 1, 2, 7 and 8 February. The product includes background and exclusions. | Retrospective. Catalogue creation gives product timing context, with original public availability unresolved. [GFM product guide](https://extwiki.eodc.eu/GFM/PUM/Products) · [GFM terms](https://global-flood.emergency.copernicus.eu/terms-of-service) |
| Sentinel‑2 L2A Earth Search | 5 February acquisitions over tiles 29SND and 29SMD. Tile-wide cloud metadata only. | Retrospective. Local usable coverage and public issue times are unresolved. [29SND catalogue item](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2B_29SND_20260205_1_L2A) · [29SMD catalogue item](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2B_29SMD_20260205_1_L2A) |
| Copernicus EMSR864 AOI03 ICEYE | Partial Salvaterra de Magos flood delineation from the 6 February 23:08 UTC acquisition. | Public from the 7 February 05:12:58 UTC delivery. Separate from the 8 February Sentinel‑1 delivery noted in the event log. [Copernicus rapid mapping activation](https://mapping.emergency.copernicus.eu/activations/EMSR864/) |

The committed archive and PNGs serve locally. The [archive generator](../tools/build_tagus_archive.py) assembles the same files from the saved research CSVs, event JSON, catalogue extracts and georeferenced image derivatives. Use `python tools/build_tagus_archive.py --source-dir <research-work> --output-dir <comparison-directory>` to rebuild away from the checkout. The generator verifies the data shape before writing the result.

Calibration for historical release comparisons requires the following work.

1. Obtain synchronized, subdaily inflows, storage and outlet-specific releases for the four dams, with source clocks, quality markers, local storage–level curves, approved operating bands, ramp rates, outlet capacities and any spill or diversion records.
2. Confirm incremental inflow and routing from intervening tributaries, including exchanges with the regulated Zêzere. Use independent stage and discharge series at intermediate and downstream sites, with gauge datum and rating limits.
3. Calibrate reach parameters across appropriate flows. Keep a separate event or interval for validation and check errors in volume, crest magnitude and timing, plus uncertainty and the recession. Define the acceptable errors and operating range with the relevant data owners before applying the model to another release comparison. [HEC calibration procedure](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/calibration/summary-of-the-calibration-procedure)
4. If the question calls for flood extent or depth, use surveyed channel and floodplain geometry, structures and downstream stage boundaries in a hydraulic model. Compare water levels and flood extents independently, retaining imagery acquisition time, valid coverage and classification uncertainty. Sentinel‑1 and EMS products show observed inundation at specific times, including gaps and later deliveries. [Copernicus EMSR864](https://mapping.emergency.copernicus.eu/activations/EMSR864/)

Fernández‑Nóvoa et al. (2024) used Iber+ and the 1979 Lower Tagus flood as a benchmark for conceptual Alcántara operating alternatives. Their roughly 60% Alcántara contribution to flow reaching Almourol is a long-period average used for that study. The training network represents individual dams and incremental inflows. Apply operator-supplied rules for any future operational limits. [NHESS study, Sections 4–5](https://doi.org/10.5194/nhess-24-609-2024)

RIVERSAR used measured boundary flows and levels, terrain, and levees to set up a 2D Lower Tagus inundation model. It compared flood extents from SAR imagery for the 2001 and 2006 events and used Almourol levels and flood marks to evaluate the 1979 event. That work supports the separation between observed imagery and hydraulic modelling. Calibrating the prototype for a recorded event would require its own measurements and validation. [RIVERSAR calibration study, LNEC repository](https://repositorio.lnec.pt/xmlui/handle/123456789/1007375)
