# Crocodilian Sighting Atlas — Tampa Bay

An evidence-based map of where American alligators — and the occasional American
crocodile — have been reported around Tampa Bay, and where people have actually
been attacked. Built to answer one question: **which waters should I stay out of?**

**Live maps:** [Leaflet](https://orlandito24.github.io/tampa-crocodilian-atlas/) ·
[OpenLayers](https://orlandito24.github.io/tampa-crocodilian-atlas/openlayers/) ·
[MapLibre GL](https://orlandito24.github.io/tampa-crocodilian-atlas/maplibre/)

**Releases:** every push to `main` builds three unsigned IPAs — Leaflet,
OpenLayers and MapLibre GL — and publishes them as a GitHub Release
(`build-<run>`).

![Tampa Bay crocodilian heat map](atlas-tampa-sightings.png)

## What's in here

| Path | What it is |
|---|---|
| `site/index.html` | Interactive map: place search, heat layer, risk zones, attack markers, year filter, metrics tab |
| `atlas-tampa-sightings.png` | High-resolution static poster of the same data |
| `data/observations.json` | 8,837 raw geotagged iNaturalist records, 2010–2026 |
| `data/incidents.json` | 26 curated incidents (19 since 2021 + 7 earlier), fully sourced |
| `data/signals.json` | 29 warning signals: signs, advisories, removals and public reports |
| `data/incidents.csv` | Flat export of the incident table |
| `data/analysis.json` | Aggregates: counts by year/month, top places, top 1 km cells |
| `site/openlayers/`, `site/maplibre/` | Same atlas built on OpenLayers and MapLibre GL |
| `scripts/` | Reproducible pipeline: fetch → analyse → build → variants → render, plus UI tests |
| `research/notes.md` | Full findings, incident-by-incident detail, sources, caveats |

## Open the map

```bash
cd "Lizard Sightings/site"
python3 -m http.server 8000
# then visit http://localhost:8000
```

Opening `site/index.html` directly in a browser also works — no build step.
The map needs an internet connection for basemap tiles; the heat and incidents
are all local.

**Using it**

- **Search** any town, park or address in the bar at the top — results combine the
  built-in risk zones and incident sites with OpenStreetMap geocoding, and selecting
  one zooms the map there.
- **Theme** — the sun/moon button on the map toggles light and dark mode and
  remembers your choice. The Explore/Metrics tabs scroll with the panel.
- **Explore** tab: filter by year, toggle layers, click a risk zone, incident or
  warning signal to fly to it.
- **Metrics** tab: sightings and attacks by year (click a year bar to filter the
  map), outcomes, warning-signal counts, attacks by county, seasonality and the
  zone ranking.

## How the map is made

**Sightings.** Pulled from the iNaturalist API (taxon *Alligator mississippiensis*
and *Crocodylus acutus*), January 2010 – December 2026, inside
26.95–28.55 °N, 82.95–81.95 °W (Sarasota/Englewood north to Hernando, Tampa Bay
east to Plant City). Records are de-duplicated, and captive animals, obscured
locations and fixes worse than 500 m are dropped, leaving **7,090 map points**.
Density is a kernel-smoothed count, so a cluster means "many separate people
reported an alligator here on many separate days" — not one photographer.

**Warning signals.** Beyond bites, the atlas maps evidence that animals are
established somewhere: documented warning/prohibition signs, official advisories,
specific nuisance removals, and public social reports at named places. Each
record is sourced and carries a confidence level (social posts are marked low).

**Attacks.** Cross-checked against FWC's official bite table
(*Alligator Bites on People in Florida*, updated Feb 2026) and contemporaneous
local reporting. Each incident in `data/incidents.json` carries its own sources.
Coordinates are the published site, or the named water body when the exact spot
was withheld.

**Risk score (0–100).** 55 % sighting density (log of distinct observation days,
so a busy boardwalk cannot dominate) + up to 45 % documented incidents
(fatal 30, serious 11, minor 5). It is a *relative* ranking of places to be
careful, not a probability of being bitten.

## Basemaps and how old they are

The three buttons are different things:

- **Satellite** (default) — Esri World Imagery, a mosaic of county orthophotos.
- **Map** — a cartographic basemap from Esri/HERE, *not* aerial photography,
  refreshed continuously. It follows the theme: dark canvas in dark mode, the
  detailed Street map in light mode.
Satellite imagery ages vary by county. As of December 2026: **Pinellas Jan 2025** (8 cm), **Hillsborough
  Feb 2023** (15 cm), **Pasco Feb 2023**, **Sarasota Jan 2023**, **Hernando Jan
  2023**. The badge under the buttons queries Esri's imagery metadata for the
  current view and shows the real capture month and resolution.
- **2025** — Sentinel-2 cloudless 2025 (10 m/pixel). Free, fresher than the
  Hillsborough orthos, but coarse: useful for "did this shoreline change?", not
  for counting animals.

For months-old aerial photography you need a commercial provider (Nearmap,
Google) or a county imagery service — free imagery over Tampa is typically
2–4 years old.

## What the data says

- **7,090** geotagged sightings in the mapped area since 2010; **5,395** of them
  since 2021. Reports jump five-fold in 2018, tracking iNaturalist adoption rather than
  any change in alligator numbers.
- **19 documented attacks since 2021**, including **5 deaths** and 13 serious
  injuries. 2022 alone produced six serious incidents around the bay.
- **Three of the five deaths were in Pinellas County** (Largo ×2, Palm Harbor),
  one in Sarasota (Englewood) and one in Polk (Tiger Creek).
- The deadliest small area is the **Taylor Lake / McKay Creek canal system in
  Largo**: a non-fatal bite in 2020, a fatal attack in May 2022, and the 13 ft 8 in
  alligator that killed a woman in September 2023 — all within ~1.5 km.
- **Lettuce Lake Park** is the densest sighting cluster in the dataset (1,917
  records on 747 distinct days), but has no recorded attack — a reminder that
  abundance and incidents are different things.
- **29 warning signals** (7 signs, 5 advisories, 9 removals, 8 public reports).
  Signs and advisories cluster at the repeat-incident sites — Taylor Lake, McKay
  Creek, Lake Kissimmee — while removals show how far large animals travel into
  suburbia: Temple Terrace, Seffner, FishHawk, Wesley Chapel and New Tampa all
  had 7–12 ft alligators removed from streets, ponds or parking lots.
- American crocodiles are present but **not established**: confirmed individuals
  reach their Gulf-coast northern limit at **Lake Tarpon**. Exact crocodile
  coordinates are withheld by iNaturalist because the species is federally
  threatened; the map shows approximate localities only.

### Places the record says to treat with real caution

1. **Taylor Park / Taylor Lake, Largo** — fatal 2022, serious bite 2020
2. **McKay Creek & Walsingham canal, Largo** — fatal 2023
3. **Lettuce Lake Park / Hillsborough River, Tampa** — highest sighting density
4. **Myakka River State Park** — dense population, diver attacked 2021
5. **Boca Royale, Englewood** — fatal 2022 at a golf-course pond
6. **Hillsborough River State Park / Sargeant Park** — canoe attack 2014
7. **Lake Maggiore & Boyd Hill, St. Petersburg** — heavy shoreline overlap
8. **Sawgrass Lake Park, St. Petersburg** — gators metres from the boardwalk
9. **Edward Medard Park, Plant City** — airlifted bite 2023
10. **Cliff Stephens Park, Clearwater** — 11-footer bit a disc golfer 2018

## Practical rules (the short version)

- Assume **every** pond, canal, ditch, retention basin and slow river in Florida
  holds alligators. "It's just a subdivision pond" is how most attacks start.
- Don't swim outside posted areas. Avoid swimming at **dawn, dusk and night** —
  that is when alligators hunt, and most bites happen then.
- Keep dogs leashed and **away from the waterline**; dogs look like prey and
  owners get bitten defending them.
- Never feed alligators — fed animals lose their fear of people and are the ones
  that attack.
- Report a problem animal: **FWC 866-392-4286** (866-FWC-GATOR).

## Caveats

- Sighting density measures **human reporting**, not animal density. Places with
  boardwalks, photographers and birders look hotter.
- This is not a legal or safety certification. It is a compilation of public
  records, current to **December 2026**.
- The 26 incidents are those that surfaced in FWC records and press coverage;
  minor bites are under-reported.
- Crocodile localities are approximate by design (species geoprivacy).

Data: iNaturalist contributors (CC-licensed observations) · Florida Fish and
Wildlife Conservation Commission · local press. Basemap © Esri / OpenStreetMap.

## iOS app (unsigned .ipa)

`ios/` contains a WKWebView wrapper that bundles the atlas offline and opens
citation links in Safari. The GitHub Actions job **Build unsigned IPA** compiles
it on a macOS runner and uploads `Atlas-unsigned.ipa`.

**Download:** https://github.com/orlandito24/tampa-crocodilian-atlas/releases/tag/ios-v1.0

Signing, TestFlight and App Store steps: [`ios/SIGNING.md`](ios/SIGNING.md).
Privacy policy: https://orlandito24.github.io/tampa-crocodilian-atlas/privacy.html

- Bundle id: `com.orlandito.tampacrocodilianatlas`
- Deployment target: iOS 15+
- The IPA is **unsigned**: iOS will not install it as-is. Re-sign it with your
  own Apple ID using Sideloadly, AltStore or TrollStore (jailbroken/TrollStore-
  compatible devices only for the latter). A free Apple ID signature expires
  after 7 days; a paid developer account lasts a year.
- The app needs a network connection for basemap tiles and place search.

To rebuild locally on a Mac:

```bash
cd ios
cp -R ../site Web
brew install xcodegen && xcodegen generate
xcodebuild -project Atlas.xcodeproj -target Atlas -configuration Release \
  -sdk iphoneos CODE_SIGNING_ALLOWED=NO build
mkdir -p Payload && cp -R build/Release-iphoneos/Atlas.app Payload/
zip -qry Atlas-unsigned.ipa Payload
```

## Map engines

The interface is shared; only the map engine changes. `scripts/build_variants.py`
assembles the two experimental builds from the Leaflet app's sidebar/search code
plus engine-specific map code, so all three stay in sync.

- **Leaflet** (default) — canvas heat layer with the fade/follow workaround for
  animated flights, Esri raster basemaps.
- **OpenLayers** — native `ol.layer.Heatmap` (redraws every frame, so it travels
  with the map), vector zones/points, overlay popups.
- **MapLibre GL** — WebGL heatmap and vector layers. Esri tiles are loaded from
  `services.arcgisonline.com` because the `server.` host redirects and MapLibre's
  fetch path does not follow it; Sentinel-2 uses the WMTS KVP endpoint.

They are experiments: the Leaflet build remains the reference implementation.

## Tests

`scripts/qa.py` drives the real interface in headless Firefox through
geckodriver: 69 assertions covering boot, click-to-zoom, year filtering, the
metrics charts, search (including keyboard and no-result cases), every layer
toggle, satellite mode, responsive layout and the heat layer's behaviour during
animated flights. It then runs a chaos monkey of randomised interactions and
fails on any uncaught JS error or broken invariant.

```bash
python3 scripts/qa.py --chaos 120                # file:// build
python3 scripts/qa.py --url http://localhost:8765/ --seed 42
```

The map flies with `flyTo`, which changes zoom without a `zoomanim` event, so
leaflet.heat's canvas would otherwise freeze. A reset costs about 10 ms, so the
heat is re-projected ~18×/second during programmatic flights and drag pans and
travels with the map. Pinch/wheel zoom animations still hide it — WKWebView does
not reliably transform the canvas — and restore it on `zoomend`.
