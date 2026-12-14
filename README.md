## Live link:
https://fzaman18.github.io/montreal_potholes/site/

# What the Hole? Pothole patching across the Island of Montréal, 2021 to 2025

GEOG 464 Programming for Geospatial Technologies, Fall 2026. A4: final project showcase. Fariha Zaman.

Live site: the link above (it opens the Home page). Repository: https://github.com/fzaman18/montreal_potholes

What the Hole? is a web map of 350,347 pothole-patching stops logged by the City of Montréal's mechanized road crews from 2021 to 2025, across all 19 boroughs and the linked cities of the Island. Stops are moved onto their street, and every street block carries its patch counts by year and month and, where the City surveyed it, a pavement condition score. A reader can search a street, pick or compare boroughs, plan a trip by car, bike or on foot and see how many stops lie along it, save what matters on their own device, and add a pothole they have seen so that other readers can see it too. The site has four pages: Home (`site/index.html`), Map & Statistics (`site/map.html`), My Saves (`site/saved.html`) and About (`site/about.html`).

## The five sentences

1. **Problem.** Drivers, cyclists, walkers and residents of Montréal cannot easily see which streets the City keeps patching, how that changed from year to year, or how their street or borough compares with others.
2. **Audience.** A Montréal driver, cyclist or walker planning a trip, and a resident who wants numbers to take to their borough.
3. **Core action.** Search or click a street, or pick a borough, to see its patching stops by year and month. Plan a route to see the stops along it. Save a place, street, borough or route to come back to. Report a pothole you have seen.
4. **Boundary.** It shows where the City logged patching, not where every pothole is, how bad a street is today or why it was patched. Reader reports are not sent to the City.
5. **Data.** The City of Montréal's records of mechanized pothole patching (GPS position and date), 2021 to 2025; its street network (Géobase), to place each stop on a street; and its pavement condition surveys (PCI and IRI), for a condition score per street block.

## What is new in A4

A3 had one page, two years, one study area and a street click. A4 is the whole project.

| Area | A3 | A4 |
| --- | --- | --- |
| Coverage | Central Montréal box, 2024 and 2025, 21,205 stops | The whole Island, 2021 to 2025, 350,347 stops |
| Dots | Drawn where the City's GPS put them, some inside buildings | Each stop is moved onto its nearest street (within 50 m), so dots sit on streets |
| Pages | One map page and About | Home, Map & Statistics, My Saves and About, with a shared menu, light and dark mode and original drawings |
| Finding things | Click a street | Street search bar, borough menu, click any street block or dot, and a list of the most frequently patched streets |
| Boroughs | None | Pick one for its numbers and charts, or compare two side by side with stops per km of street, so boroughs of different sizes are fair to compare |
| Condition | None | PCI and IRI pavement scores for each street block (2022 survey for local streets, 2024 for main roads) and a length-weighted average per borough |
| Colour | Two year colours | Five year colours checked for colour-blind readers (a separate set for dark mode), and line colour and thickness that grow with the number of stops, so colour is never the only signal |
| Controls | Year switches, "Show everything", "Show whole area" | "Show all years", "Show whole area" (now zooms out to the whole Island), and sliders for dot size (2 to 12) and opacity (20 to 100 percent) |
| Numbers | The dashboard always showed both years | Every number and chart follows the years that are switched on |
| Routes | None | Plan a trip by car, bike or on foot from two places or two pins. Up to two routes are drawn, and the stops within 15 m of each are counted by year |
| Memory | None | Save a patch spot, street block, street, borough or route (My Saves page). The page also reopens as the reader left it, and keeps recent searches and places |
| Reader reports | None | Readers add a pothole (large, small or several) and everyone sees it. Anyone can mark one patched or delete it, and it leaves the map but stays on record |
| Basemap | OpenStreetMap tiles | OpenFreeMap (light and dark), with OpenStreetMap tiles as a backup |
| Phones | A phone layout for the street counts | Map first on a phone, then the numbers. Header, title and filter box are smaller on screens up to 560 px wide, so the map is visible without scrolling |
| Files | `index.html`, `style.css`, `app.js` | The A3 map page became `map.html`, `app.js` became `map.js` and `style.css` became `theme.css`. `index.html` is now the Home page. See "A3 files and A4 files" |

**A3 files and A4 files.** The A4 site was not built by editing the A3 files in place. The A3 code was copied into new files, `app.js` into `map.js` and `style.css` into `theme.css`, and extended there. The original A3 files were not changed and are kept on the `a3` branch. The new names make it clear which files belong to which assignment.

## How the idea changed since the A1 pitch

| A1 pitch (September) | The final site |
| --- | --- |
| "The Streets Montreal Keeps Patching": map where potholes come back again and again | Kept. The map shows how many stops each street block had, and the About and Home pages report that 15,759 of 38,182 street blocks were patched at least once and 2,078 in all five years |
| "10 years of pothole repair records" | Five years, 2021 to 2025. The City's 2016 to 2020 files are CSV and need extra cleaning, and I was worried about file size, so I started at 2021. Earlier years are a next step |
| "Search any street. See its pothole history." | Built: the search bar and the street panel (counts by year and month, plus a condition score) |
| A legend of Frequent, Occasional and Rare dots | Darker and thicker street lines for more stops, instead of three fixed groups |
| Street data "used to compare patch counts across streets of different lengths" | Stops per km of street, used for the borough comparison and the street panel |
| Built for drivers and cyclists choosing safer routes, and residents pushing their borough for repairs | Same audience, with walkers and planners added, and a route planner that counts the stops along a trip |
| "Not this term: tracking brand-new, unreported potholes, or building a way to report them" | I changed my mind. Reader reports are in A4, because the course's memory lab showed how a shared database can keep what readers contribute. The reports are clearly labelled as unverified and are not a City record |

The path in between: A2 was a minimum viable product (MVP) with 2024 and 2025 in a box around central Montréal. A3 added the Géobase and the street click. A4 widened it to the whole Island and five years, moved the dots onto streets, and added search, boroughs, routes, saves and reports.

## What testers asked for in A3, and what A4 did about it

| # | A3 finding | What A4 does |
| --- | --- | --- |
| 3 | All four testers wanted a street search bar | A street and borough search bar sits over the map, with recent searches kept on the device |
| 4 | The dots were too small to click at maximum zoom | Dot size and opacity sliders, and a click reaches the nearest dot or street within a distance that follows the zoom (never more than 120 m on the ground) |
| 5 | Dots should sit inside the streets, and the whole Island should be covered | Stops are moved onto their street, and the Island is covered (5 years, 350,347 stops) |
| 6 | Most testers never pressed "Show whole area" | It is now a dark button that zooms out to the whole Island and clears the selection, and a help box explains it |
| A3 known issue | Year switches changed the dots but not the dashboard | Numbers and charts follow the years that are switched on |
| A3 known issue | "Show everything" was unclear | Renamed "Show all years" |
| Pre-flight 7 | Keyboard users could not reach street counts | The search bar, borough menu and route fields can all be used with the keyboard, so a street's numbers are reachable without a mouse. Clicking a dot or a street on the map itself still needs a mouse or a finger |

## How it works

**The path of the data.** The City's files go into one notebook, `notebooks/a4_island.ipynb`, which writes ten small JSON files to `data/` (14.7 MB in all, none over 5 MB). The page only loads those files and draws them. No server code runs and no key is needed for the map itself.

| Step | What happens | Where |
| --- | --- | --- |
| 1 | Read the five yearly patch files, convert to metres (EPSG:2950), drop second copies of a stop and stops outside the Island box | Notebook cells 1 and 2 |
| 2 | Read the Géobase, give each street block a borough (left side, else right side, else "Other town"), measure its length, leave out tunnels | Cell 3 |
| 3 | Find each stop's nearest street block within 50 m and move the stop onto that street | Cell 4 |
| 4 | Add the 2022 and 2024 pavement survey scores to each street block (2024 wins where both surveyed a block) | Cell 7 |
| 5 | Write the street shapes, the points (one file per year), the street facts, the counts by year and month, the search list and a summary file | Cells 8 to 13 |
| 6 | Read every file back and check it (PASS or FAIL) | Cells 6 and 14 |

**The page code, by section.** Every section of `site/map.js` has a numbered header comment.

| Section | Line | What it does |
| --- | --- | --- |
| 1. Settings | 14 | The numbers that can be changed (dot limit, click reach, route distance and time limits) |
| 2. Saved settings and theme | 65 | Light and dark mode, dot size and opacity, kept on this device |
| 3. The map | 118 | Leaflet map, OpenFreeMap basemap through MapLibre, with OpenStreetMap tiles as a backup |
| 4. The data | 263 | Loads the JSON files and builds the lookups |
| 5. Streets | 820 | Line colour and thickness from the stops in the years that are switched on |
| 6. Dots | 943 | One dot per stop, drawn on one canvas, only at street level, at most 150,000 at once |
| 7. Clicks | 1115 | Finds the nearest dot and the nearest street to a click or tap |
| 8 and 9. The numbers and drawing them | 1460 and 1560 | Totals for what is selected, cards, side panel, monthly chart (with a "Show as table" switch) and busiest streets |
| 10. Buttons and sliders | 1925 | Years, "Show all years", "Show whole area", sliders |
| 11. Plan a route | 2021 | Finds places, asks a routing service, counts stops along each route |
| 12. Saved | 2809 | Saves and the Saved layer |
| 13. The last visit | 3360 | Reopens the page as the reader left it |
| 14. Reported potholes | 3457 | Adds, shows and closes reader reports |
| 15. Start | 3767 | Starts everything |

Other files: `site/saved-store.js` keeps the saved list and draws the cards on both the map page and My Saves, `site/reports.js` talks to Firebase, `site/nav.js` is the menu, `site/pages.js` and `site/pages.css` belong to Home and About, and `site/saved.js` is My Saves.

**Route planning.** The reader types or pins a start and an end, picks car, bike or walk, and presses "Find routes". Places are found with Nominatim (waiting at least 1.1 seconds between searches), with Photon as a backup. Routes come from the OSRM servers at routing.openstreetmap.de, then the OSRM demo server (car only), then Valhalla, each given 12 seconds to answer before the next is tried. Trips over 60 km or outside the Montréal area are refused with a plain message. Two routes are drawn when the service offers an alternative that is not the same road (a route within 20 m of another for 95 percent of its length counts as the same). A stop counts as "along" a route when it is within 15 m of it. I tried 10, 15 and 20 m on three busy blocks and got 5,282, 5,473 and 5,568 stops, so the count changes by less than 4 percent between them and 15 m is a fair middle. The page never contacts a service on its own: nothing is sent until "Find routes" is pressed, not even when the page reopens.

**Reader reports.** A report holds a latitude and longitude, the street and borough names, how bad it is (large, small or several), the date, an anonymous ID and a status. The status starts as "reported" and can change once, to "patched" or "deleted", which removes the pin from the map and records the day and the anonymous ID of whoever closed it. Reports are never erased. The rules that make this safe are in `firestore.rules` and in plain words are:

- Anyone can read reports, because the map is public.
- Only a browser with an anonymous Firebase ID can add one. The report must have exactly the expected fields, a position inside the Montréal area (latitude 45.30 to 45.85, longitude -74.15 to -73.30), one of the three severities, text no longer than 120 characters for the street and 80 for the borough, the server's own clock as its date, and the status "reported".
- A report can be changed only from "reported" to "patched" or "deleted", and nothing else about it can change. Nobody can erase one.
- The page also keeps a polite brake of 30 reports per hour per browser, draws at most 500 open reports, and writes everything it shows with safe text methods, not as HTML, so a report cannot inject code into the page.

## Stored user data and how it is handled

There are no accounts, no names, no email addresses, no cookies set by this site and no analytics or tracking scripts.

| What | Where it is kept | Who can see it | How to remove it |
| --- | --- | --- | --- |
| Settings (light or dark mode, dot size, opacity) | This browser (localStorage `wth-settings`) | Only the reader | Clear site data for the page |
| Saves (patch spots, blocks, streets, boroughs, routes) | This browser (`wth-saved`) | Only the reader | The bin on a card, "Delete all", or clear site data |
| The last visit (years, map position, borough, selection, route fields) | This browser (`wth-last-visit`) | Only the reader | Clear site data |
| Recent searches and recent places | This browser (`wth-recent-searches`, `wth-recent-places`) | Only the reader | "Delete all" in each list, or the bin beside one item |
| Whether the Saved box was open | This tab only (sessionStorage) | Only the reader | Closes with the tab |
| Report times for the 30-an-hour brake | This browser (`wth-report-times`) | Only the reader | Clear site data |
| Anonymous Firebase ID | This browser (kept by Firebase) and Firestore | Only inside the reports the reader makes | Clear site data (a new ID is made next time) |
| Reader reports | Google Firestore, one shared list | Public. A report holds its spot, street, borough, severity, date, status and anonymous ID, with no name or email | Readers can mark a report patched or deleted, which removes it from the map. Closed reports stay in the database as a record. The author can erase one on request |

What leaves the browser, and where it goes: the places typed in the route box go to Nominatim and, if that fails, Photon; the start and end points go to a routing service; map tiles come from OpenFreeMap (or OpenStreetMap); the Inter font comes from Google Fonts; reports go to Firebase. Each of those servers sees the reader's IP address, as any website does. Saves, settings, recent places and the last visit never leave the device. Nothing goes to the City.

## Services and costs

No paid service, no billing account and no secret key is used.

| Service | Used for | Key | Cost and limits | If it fails |
| --- | --- | --- | --- | --- |
| GitHub Pages | Hosting the site (public repository) | None | Free. Soft limits of about 1 GB for the site and 100 GB of traffic a month. The site files and data total about 15 MB | The site is unavailable |
| OpenFreeMap | Basemap tiles | None | Free, no stated request limit. Credit is required and shown on the map | Falls back to OpenStreetMap tiles, which ask for light use and credit |
| OpenStreetMap tile server | Backup basemap | None | Free under the OSM tile policy (no heavy use) | The map shows the dots and streets without a basemap |
| Leaflet and MapLibre (cdnjs and unpkg) | Map libraries | None | Free | The map does not load |
| Google Fonts | The Inter typeface | None | Free | The page uses a system font |
| Nominatim (nominatim.openstreetmap.org) | Finding the places typed in the route box | None | Free. At most 1 request a second, no search-as-you-type, no heavy use, and the app must identify itself (the browser sends the site address). The page waits 1.1 seconds between searches and only searches when "Find routes" is pressed | Photon is tried instead |
| Photon (photon.komoot.io) | Backup place search | None | Free public server, fair use | A plain message says places could not be found |
| OSRM (routing.openstreetmap.de), OSRM demo server, Valhalla (valhalla1.openstreetmap.de) | Drawing the routes | None | Free public servers run by volunteers, fair use, no uptime promise. The page tries them in order and refuses trips over 60 km | A plain message says routes could not be found. The rest of the map still works |
| Firebase: Cloud Firestore and Anonymous Authentication (Spark plan) | Shared reader reports | The Firebase web settings in `site/firebase-config.js`. These are public by design. The reports are protected by `firestore.rules`, not by hiding the settings | Free plan, no billing account linked, so it cannot charge. Daily free quota of 20,000 writes, 50,000 reads and 20,000 deletes and 1 GiB stored. If the quota runs out, reports stop working until it resets and the rest of the map is not affected | The Reported layer shows a plain message. Everything else works |

Reports are read only when a reader turns the Reported layer on. One visit reads each open report and each patched report once, up to 500 open and 1,000 patched. So if the lists ever reached those caps, the free 50,000 reads a day would cover about 33 visits a day, and many more while the lists are short. Today they are short. If the project grew, the next steps would be Firebase App Check, a smaller read cap and a budget alert.

## Pages, files and layers

| Layer | File | What it does |
| --- | --- | --- |
| Data | `data/remplissage_niddepoule_2021.gpkg` to `..._2025.gpkg` | The City's patch records as downloaded, one file per year |
| Data | `data/auscultation-chaussees-2022-local.gpkg`, `data/auscultation-chaussee-2024.gpkg` | The City's pavement condition surveys as downloaded |
| Data | `data/points_2021.json` to `points_2025.json` | One file per year: longitude, latitude and day of the year for every stop on a street (1.20, 1.68, 2.52, 1.20 and 1.77 MB) |
| Data | `data/streets_island.json` | The shape of 38,182 street blocks (2.28 MB) |
| Data | `data/street_info.json` | For each block: name, borough, length, road class, PCI, year of that score and IRI (2.00 MB) |
| Data | `data/street_counts.json` | Stops per block by year and month (1.49 MB) |
| Data | `data/street_names.json` | The search list (0.56 MB) |
| Data | `data/island_summary.json` | The totals and cleaning numbers read by the Home page, About page and map |
| Processing | `notebooks/mtl_potholes.ipynb` | A2: two years, central box, one GeoJSON |
| Processing | `notebooks/a3_streets.ipynb` | A3: matches stops to streets in the central box |
| Processing | `notebooks/a4_island.ipynb` | A4: the whole Island, five years, snapping, pavement scores, all ten JSON files and their checks |
| Structure | `site/index.html`, `site/map.html`, `site/saved.html`, `site/about.html` | Home, Map & Statistics, My Saves and About |
| Presentation | `site/theme.css` | Colours, light and dark mode, layout and the phone rules (shared by all pages) |
| Presentation | `site/pages.css` | The extra styling and drawings of Home and About |
| Behaviour | `site/map.js` | The map, search, boroughs, routes, saves, last visit and reports (see "How it works") |
| Behaviour | `site/saved-store.js`, `site/saved.js` | The saved list, and the My Saves page |
| Behaviour | `site/reports.js`, `site/firebase-config.js`, `firestore.rules` | Reader reports, the public Firebase settings and the database rules |
| Behaviour | `site/nav.js`, `site/pages.js` | The menu, and the Home and About page scripts |

## Running it

1. Open the folder `montreal-potholes` in VS Code (the folder itself, not `site`).
2. The City's yearly patch files and the two pavement files are in `data/` and are licensed to share, so nothing else is needed for them. The Géobase is too big for GitHub (about 43 MB), so it is not in the repository (`raw/` is listed in `.gitignore`). Download the GeoJSON from https://donnees.montreal.ca/dataset/geobase, save it as `raw/geobase.json`, and run `notebooks/a4_island.ipynb` top to bottom. The notebook needs pandas, GeoPandas (1.2.0 was used) and NumPy. The two check cells print `PASS` lines and `All checks passed`, and the nine JSON files in `data/` are rewritten.
3. Right-click `site/index.html` and choose Open with Live Server. The map page is `site/map.html`.
4. Reader reports need a Firebase project. If the values in `site/firebase-config.js` are empty, nothing about reports runs and the rest of the site works.

**Branches.** `a3` keeps the project exactly as it was for A3 (its README included). `a4` is the working branch for this assignment. `main`, which GitHub Pages publishes, holds the same files as `a4`.

## Data sources (the receipts)

All three City of Montréal datasets are shared under Attribution (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/. The files were downloaded by 30 November 2026 and the links were checked again on 1 December 2026.

**Pothole stops**

| Item | Detail |
| --- | --- |
| Title | Travaux de colmatage mécanisé de nid-de-poule des chaussées (earlier title: Réfection de chaussée par remplissage mécanisé de nid-de-poule) |
| Publisher | Ville de Montréal, Service des infrastructures du réseau routier |
| Link | https://donnees.montreal.ca/dataset/refection-de-chaussee-par-remplissage-mecanise-de-nid-de-poule and https://www.donneesquebec.ca/recherche/dataset/vmtl-refection-de-chaussee-par-remplissage-mecanise-de-nid-de-poule |
| Files used | `remplissage_niddepoule_2021.gpkg` to `remplissage_niddepoule_2025.gpkg` (GeoPackage, one per year) |
| Coordinates | Metres in EPSG:2950 (Montréal's MTM zone 8), except the 2021 file, which arrives in degrees. All were converted to EPSG:2950 for measuring and to degrees (EPSG:4326) for the web map |
| Coverage | The City's file starts in December 2016. This site uses 2021 to 2025 |

**Street network**

| Item | Detail |
| --- | --- |
| Title | Géobase - réseau routier |
| Publisher | Ville de Montréal, Service des infrastructures du réseau routier, Division de la géomatique |
| Link | https://donnees.montreal.ca/dataset/geobase and https://www.donneesquebec.ca/recherche/dataset/vmtl-geobase |
| File used | `geobase.json` (GeoJSON, about 43 MB, kept out of GitHub). The portal says it is updated regularly |
| Used for | Street blocks, names, road classes and boroughs, and the place each stop is moved onto |

**Pavement condition**

| Item | Detail |
| --- | --- |
| Title | Indicateurs de condition des chaussées du réseau routier |
| Publisher | Ville de Montréal |
| Link | https://donnees.montreal.ca/dataset/condition-chaussees-reseau-routier and https://www.donneesquebec.ca/recherche/dataset/vmtl-condition-chaussees-reseau-routier |
| Files used | `auscultation-chaussees-2022-local.gpkg` (local streets, 2022) and `auscultation-chaussee-2024.gpkg` (main roads, 2024), GeoPackage |
| Meaning | PCI (Pavement Condition Index) runs from 100 (best) to 0 (worst). IRI (International Roughness Index) measures bumpiness, so a higher number is rougher |

**How to cite them** (the format each portal recommends)

- VILLE DE MONTRÉAL. Travaux de colmatage mécanisé de nid-de-poule des chaussées, [Jeu de données], dans Données Québec, 2017, mis à jour le 27 novembre 2025. https://www.donneesquebec.ca/recherche/dataset/vmtl-refection-de-chaussee-par-remplissage-mecanise-de-nid-de-poule
- VILLE DE MONTRÉAL. Géobase - réseau routier, [Jeu de données], dans Données Québec, 2013, mis à jour le 22 juillet 2026. https://www.donneesquebec.ca/recherche/dataset/vmtl-geobase
- VILLE DE MONTRÉAL. Indicateurs de condition des chaussées du réseau routier, [Jeu de données], dans Données Québec, 2017, mis à jour le 12 mai 2026. https://www.donneesquebec.ca/recherche/dataset/vmtl-condition-chaussees-reseau-routier

**Basemap, software and fonts**

- Basemap: OpenFreeMap (https://openfreemap.org/, terms at https://openfreemap.org/tos/), "OpenFreeMap © OpenMapTiles Data from OpenStreetMap". OpenMapTiles: https://openmaptiles.org/
- Map data: © OpenStreetMap contributors (ODbL): https://www.openstreetmap.org/copyright. The backup tiles follow the OSM tile policy: https://operations.osmfoundation.org/policies/tiles/
- Leaflet 1.9.4 (BSD 2-Clause): https://leafletjs.com/. MapLibre GL JS 5.24.0 (BSD 3-Clause): https://maplibre.org/, with the maplibre-gl-leaflet plugin 0.1.3: https://github.com/maplibre/maplibre-gl-leaflet
- Inter typeface (SIL Open Font Licence), loaded from Google Fonts: https://rsms.me/inter/
- Place search and routing: Nominatim, Photon, OSRM and Valhalla, all with OpenStreetMap data (see "Services and costs").
- Reader reports: Firebase JavaScript SDK 10.14.1 (Apache License 2.0), running under the Firebase Terms of Service: https://firebase.google.com/terms
- Python tools: pandas, GeoPandas 1.2.0, NumPy, plus the built-in os, glob and json.

### What the notebook changed

- Kept only the date, the position and the year of each stop, and dropped the vehicle column. The year comes from each stop's own date.
- Dropped second copies of a stop (the same date, time and spot), counting each removal.
- Dropped stops outside the Island box (south 45.40, north 45.72, west -74.00, east -73.40 in degrees).
- Left tunnels (POSITION 7 to 9) out of the streets that stops can be matched to, because a stop above a tunnel could be matched to the tunnel (37 of the 48,034 Géobase segments, the same choice as A3).
- Matched each stop to its nearest street block within 50 m with `sjoin_nearest`, moved the stop to the closest point on that block, and left a stop where it was, unmatched and not drawn, if no block was within 50 m. The median stop moved 4.3 m, and 95% of stops moved less than 13.8 m.
- Gave each street block a borough from the Géobase (left side, else right side, else "Other town" for the separate towns), trimmed the spaces at the end of street names, and measured its length.
- Joined the pavement scores by block ID. Where both surveys covered a block, the 2024 score is used.
- Simplified street shapes by 2 m and rounded coordinates to 5 decimals (about 1 m), to keep every file under 5 MB.

### Counts

| Step | Rows |
| --- | --- |
| Stops read (five years together) | 352,725 |
| Dropped: second copies of a stop | 2,374 |
| Dropped: outside the Island box | 4 |
| Kept | 350,347 |
| Géobase segments read | 48,034 |
| Left out: tunnel sections | 37 |
| Segments the stops are matched to | 47,997 |
| Placed on a street (within 50 m) | 349,458 |
| Not matched (farther than 50 m) | 889 |
| Street blocks on the map | 38,182 |
| Street blocks with a pavement score | 32,686 (85.6%) |
| Street blocks patched at least once | 15,759 (41.3%) |
| Street blocks patched in all five years | 2,078 (5.4%) |

The totals add up: 349,458 placed + 889 not matched = 350,347 kept, and the five yearly files add up to 350,347.

| Year | Stops kept | On a street | First stop | Last stop |
| --- | --- | --- | --- | --- |
| 2021 | 50,316 | 50,292 | 25 January | 17 March |
| 2022 | 70,022 | 69,854 | 9 February | 20 December |
| 2023 | 105,665 | 105,088 | 4 January | 7 November |
| 2024 | 50,387 | 50,283 | 17 January | 30 May |
| 2025 | 73,957 | 73,941 | 18 January | 20 May |

First stop and last stop use each stop's own date. Five stray stops carry a date outside their file's year: three stops dated 7 November 2023 and one dated 11 April 2023 sit in the 2024 file, and one dated 20 December 2022 sits in the 2023 file. They count toward the year of their date, which is why the last stop of 2023 reads 7 November although almost all of its stops fall between January and early May.

The boroughs with the most stops over the five years are Mercier-Hochelaga-Maisonneuve (41,961), Rosemont-La Petite-Patrie (40,706), Ville-Marie (37,542) and Villeray-Saint-Michel-Parc-Extension (35,597). These are raw totals. A larger borough has more streets to patch, so the page also shows stops per km of street for the comparison.

## What the data can and cannot show

From the City's own description of the data:

- It records only patches made by the City's central road crews with mechanized equipment. Borough repairs and manual repairs are not included.
- Mechanized patching focuses on main roads first, so a quiet street with few dots may simply not be covered.
- One GPS position can cover several potholes patched from the same spot, so a stop is not always one pothole.
- GPS accuracy is usually a few metres, but can be a few dozen metres near tall obstacles. The raw 2025 file is uncorrected, and the City publishes a separate summary table with corrected campaign totals.
- The Géobase is for information only, is not meant for designing works or locating assets, and is not necessarily up to date everywhere.

From my own checks:

- The years do not cover the same dates. 2021 runs for about seven weeks (25 January to 17 March), 2022 has no stops from June to October, 2023 runs mainly from January to early May, and 2024 has no February. The 7 November end of 2023 comes from three stray stops (see the note under the table above), so it says little about coverage. A year with more dots does not mean the City patched more that year.
- Moving a stop onto its street is a choice I made. It puts every dot on a road, but the true spot may have been a few metres away, and a stop near an intersection can be matched to the wrong street.
- The 889 stops farther than 50 m from any street are not drawn and not counted on any street.
- Street counts say how many stops were matched to a block, not how bad the road is. A street can be patched often because it is a busy main road.
- The pavement surveys are older than the newest stops, the 2022 survey covers local streets and the 2024 survey covers main roads, and 14.4% of the blocks on the map have no score.
- Reader reports are a reader's word. Nobody checks them, and they are not a City record.

## Design decisions

- **Streets, not dots, tell the story.** Line colour and thickness grow with the number of stops in the years that are switched on, so a repeated street stands out at any zoom. Dots appear only at street level, on one canvas and capped at 150,000, so a phone can still draw them.
- **Colour is never the only signal.** The five year colours were picked with a palette checker that simulates colour-vision differences, and dark mode has its own checked set. Thickness repeats the message of colour.
- **Fair comparison.** Boroughs are compared by stops per km of street, as well as by totals, because their sizes differ a great deal.
- **Honest words next to the numbers.** The page says "stop", not "pothole", and the Home and About pages say what the numbers do not show. The About page lists the publisher's own warnings, quoted in French with my English translation.
- **Nothing is sent until the reader asks.** The page does not contact a place-search or routing service until "Find routes" is pressed, and the Reported layer loads only when it is turned on.
- **Private by default.** Saves and settings stay on the device. Only reports are shared, and they carry no name or email.
- **Phones first for the map.** On a phone the map comes first and the numbers follow. The header, title and filter box shrink on screens up to 560 px wide.
- **Accessibility.** Skip links, a "Show as table" switch for the monthly chart, labels on controls, keyboard use of the search bar, borough menu and route fields, light and dark mode, and drawings that stop moving when the reader's device asks for less motion.

## Not in this iteration

- **French and English.** I planned an EN | FR switch and built a first version, but I put it on hold to keep the project finishing on time. The site is in English only. The French quotes on the About page are the City's own words.
- **Working offline.** The map needs an internet connection. A saved copy that works offline is a next step.
- **2016 to 2020.** The City's earlier files need extra cleaning and would make the page heavier.
- **Keyboard use of the map itself.** Dots and streets on the map need a mouse or a finger, though the search bar gives a keyboard route to a street's numbers.
- **Moderation of reports.** The rules and the hourly brake limit abuse, but nobody reviews reports. Anyone can mark a report patched or delete it.
- **Reports are not sent to the City.** To get a hole fixed, call 311.
- **Severity, status and time of repair.** The City's data has only a vehicle, a date and a position.
- **Free services.** The place search and routes depend on free public servers that can be slow or unavailable. The page then says so and the rest still works.

## Earlier iterations (A2 and A3), kept for the record

| A2 (MVP): one area, two years | A3: click a street for its counts |
| --- | --- |
| ![The A2 page: a story column on the left, switches for 2024 and 2025 above the map, and a popup with the date of one patching stop](screenshots/Screenshot_a2.png) | ![The A3 page: Avenue Papineau selected, with 52 stops split by year and by month in the side panel, and a popup on the map](screenshots/Screenshot_a3.png) |

**A2, the minimum viable product (MVP).** One area, two years, one map: 21,205 stops in a box around central Montréal (south 45.495, north 45.535, west -73.615, east -73.555) for 2024 and 2025, with a switch for each year and a popup with the date. The notebook read 124,570 rows, found none with no location or date, dropped 4 dated outside 2024 and 2025 and 103,361 outside the box, and kept 21,205 (8,764 in 2024 and 12,441 in 2025) in a 3.22 MB GeoJSON file. The two years did not cover the same months: in the City's files April 2024 has 2,350 stops against 28,399 in April 2025, and in the box 2024 has none in February and 2025 has none in May.

**A3, one feature: click a street.** I added the Géobase, clipped to the same box (3,253 of 48,034 segments, and 3,237 once tunnels were left out), matched each stop to its nearest segment within 30 m (20,931 matched and 274 not), counted the stops per segment by year and month, and let the reader click a street to see them. Three tests were written before the feature code:

- **Test 1, a street with stops.** My first street, De Maisonneuve Ouest in front of the Hall Building, had almost no stops, so the first run showed 0. The page was right and my test was wrong, so I changed the street. Rue Mackay between Rue Sherbrooke Ouest and Boulevard De Maisonneuve Ouest passed: segment 1260403, 23 stops (11 in 2024 and 12 in 2025), the same as my Python check.
- **Test 2, a second click and "Show whole area".** Only the second street stayed highlighted, and the whole-area view came back to 21,205 stops (8,764 and 12,441). Passed.
- **Test 3, a street with no stops.** Avenue Maplewood (segment 1604144) showed 0, a plain sentence that the file covers only central crews on main roads, empty charts and no red errors. Passed.

The A3 usability test (11 November, four people, SUS scores of 75 and 90 from the two who filled it in) found that testers took about 2 minutes to notice that a street can be clicked, and 3 to 5 minutes to find the dashboard on a phone. I fixed both with one change in two parts: a hint in the page header and a phone layout that puts the dashboard under the map. The other four findings are in the table above.

The A3 pre-flight checks on the live link found and fixed four faults: a popup that stayed open after "Show whole area", a dashboard stuck on "..." when the stop data did not load (and a misleading 0 after "Show whole area" in that state), and a dashboard that sat off screen on a phone. The cold start, label reading and edge-case checks passed. The keyboard check found the limit that A4's search bar answers, and Lighthouse Accessibility scored 100 on desktop and on mobile.

## Testing evidence

A2: the check cell reads the saved file back and prints "All checks passed". I switched each year on and off, clicked dots and read the date in the popup, and did the stranger test with two friends, during which we noticed dots inside buildings. I measured how far saving moved the points (5.5 cm) and concluded the offset was GPS error.

A3: three tests written and committed before any feature code (Test 1 revised after it failed once because I picked a street with no stops), the segment check against Python (Rue Mackay, segment 1260403, 23 stops), the eight pre-flight checks on the live link (four faults found and fixed), and a usability test with four people. The full A3 README is on the `a3` branch.

A4:

- **The notebook.** Cell 6 checks that every stop is accounted for, that no stop moved farther than 50 m, that every stop is inside the Island box and that all five years are present. Cell 14 reads every file back and checks that each is 5 MB or less, that street IDs are unique, that every street shape has facts and the reverse, and that the points and the street counts both add up to the 349,458 stops placed on streets. It ends with "All checks passed" and a list of the five most-patched streets as a sense check.
- **One source for the numbers.** The totals on the Home and About pages are read from `data/island_summary.json`, the file the notebook writes, so they cannot drift from the notebook.
- **Automated browser checks.** My AI assistant wrote and ran browser tests in its own workspace (they are not in this repository). They cover the numbers loading from the summary file, the menu, and light and dark mode with text contrast. A much larger set covers the map: search, boroughs and comparison, saving, routes, reports.
- **My own checks.** On my phone the map could not be seen at all, because the header, the title, the intro and the filter box filled the screen. I asked for them to be smaller, and the fix is in the commit "Made map page fit on phones". My assistant then measured the result at phone widths of 390, 360 and 320 px, with no sideways scroll. I tested every feature of my map on a private browser and made sure point, streets, brorughs and routes were saved, and that pothole markers can be added on the map, as well as the route planner provides at least one route for car, bike and walk categories when two points or locations on the map are selected.

## Pre-flight report (A4)

Run on my live link (https://fzaman18.github.io/montreal_potholes/site/) in Microsoft Edge with the F12 tools open, on 4 December 2026.

| Check | Result | What I did |
| --- | --- | --- |
| 1. Cold start | pass | Loaded Home, Map, My Saves and About with the console open. No red errors. The console showed 8 yellow warnings from Edge's Tracking Prevention about third-party storage, which come from the browser and not from my code. |
| 2. Read every label | pass | Read the popups, the street panel, the borough view, the route results for car, bike and walk, and the My Saves page. No undefined, null, NaN or [object Object]. |
| 3. Ask twice | pass | Searched Avenue du Parc twice in a row. Both searches gave the same result and zoomed to the street. |
| 4. The edge | pass | Clicked where there is no street. The panel said "No street within reach of that click. Click directly on a dark highlighted street line on the map." |
| 5. The data does not come | pass | Blocked street_counts.json in the Network tab and reloaded. The street lines did not draw, and the page said "The street data could not be loaded. Check your connection and reload the page." The one red error in the console was the blocked file. |
| 6. On a phone | pass | Opened the live link on my own iPhone. The header, intro and filter box fit the screen, and part of the map shows on the first screen without scrolling. |
| 7. Mouse in my pocket | pass | Pressed Tab from the top of the page. Focus moved to the search bar and into its list of recent searches, so a street can be found without a mouse. The page also starts with a "Skip to the map" link. |
| 8. Accessibility audit | known issue | Lighthouse Accessibility on the Map page scored 96 on desktop and 96 on mobile. The only failing item is colour contrast. The orange link text (#E2733C) is about 3.1 to 1 on white, below the 4.5 to 1 minimum. The year labels also fade when a year is switched off. I kept the brand orange for now. |
| 9. Route planner | pass | Planned a route from Mount Royal to Concordia University (7141 Sherbrooke Street) and the routes and their stops showed on the map. |
| 10. Saving and reporting | pass | Saved places showed as stars and "Saved (10)", and report pins showed on the map. |

Known issues. Link text in the brand orange has low contrast (row 8). Searching for a street in a different borough from the one picked in the Borough menu zooms out to show both. When the street data cannot load, the error message covers the search bar and the "Report a pothole" button until the page is reloaded.

## AI disclosure (A4)

Lane:Green
Tools and models: Claude (Anthropic), chat window, models Sonnet 5.5 and Opus 5.5.

- **What I asked it to do:** draft the notebook (removing second copies, matching stops to streets, adding the pavement scores, and the final the checks), other cells in the notebook were revised or edited; write the JavaScript for the map (search, boroughs and comparison, route planning, saves, reopening the last visit, sliders, dark mode); write the Firebase code and rules for reader reports; build the four pages, all the illustrations and custom map symbols and the phone layout; write and run automated browser tests in its own workspace.
- **What came back, and what I did with it:** I chose the five years (2021 to 2025) and the whole Island, and kept 2016 to 2020 out. I chose the name "What the Hole?" and its tagline, and dropped the first name I had. I chose which features go in: route planning including walking, saves on the device, shared reader reports, colour-blind-safe colours and the size and opacity sliders. I decided saves stay private while reports are shared, and that working offline would wait. I asked for the "In the news" section with an Instagram reel to be removed from the Home page (an older plan I aborted), provided rough sketches and drawings and layout ideas of my own for the custom symbols and title illustrations. I asked for and decided on an approprioate color palette for my website. As to be careful with services and keys, I decided that every service, its cost, key and limits would be documented in the README. I made my own final edits to every page on my website.
- **How I checked it:** the notebook's PASS checks, the page numbers coming from one summary file, the automated browser checks, and my own phone (where I found that the map was hidden, and had it fixed).
- **What I rejected or left out:** the 2016 to 2020 years, working offline, the news/instagram section on the Home page, and the French and English switch for now. The services I kept need no key, and the route search follows the rules of the services it uses (see "Services and costs").
- **What stayed mine:** the topic, the audience, the scope (what to include and what to leave out), the name, the design direction, every decision above, the choice of what to ship, all the written content and the presentation. I reviewed and approved all the AI drafted code.

## AI disclosure (A3)

Lane: Green
Tool and model: Claude (chat window), Sonnet 5.5.

- **What I asked it to do:** the chat assistant helped me write the notebook (starting code for `a3_streets`) one step at a time for clipping the Géobase, matching stops to streets and counting per segment, as well as the final check; and write the JavaScript for the dashboard, the street click and the popup.
- **What came back, and what I did with it:** it first suggested a count within 250 m of a click. I chose the street feature using the Géobase instead, and I stayed with the central study box after seeing that the whole Island would be about 35 to 45 MB. I asked why tunnels were removed (something I did not understand at first), so it ran a check (159 of 21,205 stops), and I kept the removal. My first Test 1 street had almost no stops, so the test failed; I recorded that and changed the street. I asked for the popup beside the dot, for "Show whole area" at the top of the dashboard and to close the popup, for the "no street" message to be bold and to clear the old numbers, and for the title to come first on phones. I ran the pre-flight checks myself and recorded the faults I found.
- **How I tested it:** the three tests written before the code, a Python check of one segment against the page, the totals checks in the notebook, the eight Lab 7 checks on the live link, and my iPhone.
- **A3 Part 3 (usability test and fix):** I ran the sessions and took the notes myself, then used my notes to develop the findings table with severity ratings and to draft the README update. I decided on one key improvement: edit the header sentence to include the line about clicking a street, and change the phone layout, which fixed the problem. All other changes were left for A4.
- **What stayed mine:** the topic, the area and years, the decision to add the Géobase, which streets to test, whether each test passed or failed, the testing itself, which fix to make and all the written content.

## AI disclosure (A2)

Lane: Green
Tool and model: Claude (chat window), Sonnet 5.5.

- **What I asked it to do:** I asked the chat assistant for the notebook code one step at a time, and for the year switches (`index.html`), based on the course samples. It supplied the starting code, including the filter code for the 2024 and 2025 switches, and helped check and change my `index.html`, `app.js` and `style.css` files (screenshots).
- **What came back, and what I did with it:** I ran every step myself and did not accept everything. I dropped its first set of finished files and started again from my own notebook. I questioned its starter box for the area because it did not match my busiest-squares table, so the box was redone around those squares. I did not accept the "0 rows dropped" result until I ran extra checks. I tried a month filter, then removed it. I added a short comment on each major step, and a final check cell modelled on Lab 4.
- **What stayed mine:** the topic, the study area and years, and the choice of what to show (selected data points), design decisions and all the written content all my own work.

## After the demo

At my MVP demo, a classmate questioned whether the data is accurate enough, because many dots sit inside buildings instead of on roads. I measured that saving my file moves each dot by at most 5.5 cm, so I concluded it was most likely GPS error in the City's data, but I could not prove it. For A3 I added the Géobase so that each stop could be matched to its nearest street. For A4 I moved every dot onto its street, within 50 m, and the page says so. That answers the classmate's question in the way the data allows: the dots now sit on roads, and the page says that the true spot may have been a few metres away.

## Sources

- City of Montréal, Travaux de colmatage mécanisé de nid-de-poule des chaussées: https://donnees.montreal.ca/dataset/refection-de-chaussee-par-remplissage-mecanise-de-nid-de-poule
- City of Montréal, Géobase, réseau routier: https://donnees.montreal.ca/dataset/geobase
- City of Montréal, Indicateurs de condition des chaussées du réseau routier: https://donnees.montreal.ca/dataset/condition-chaussees-reseau-routier
- Facts on the Home page: City of Montréal, "Maintaining roads all year long" and "Reporting a pothole" (montreal.ca); the City's news release of 6 May 2026; CTV News, 2 February 2026, "Potholes in Montreal are 'catastrophic,' says mayor"; Office québécois de la langue française, entry "nid-de-poule"; The Weather Network, "Potholes and sinkholes: Uncovering the hidden dangers beneath our roads". The links are listed on the About page.
- Basemap: OpenFreeMap, © OpenMapTiles, data from OpenStreetMap. Map data © OpenStreetMap contributors.
- Firebase pricing and quota: https://firebase.google.com/pricing. Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/

Data used under the Creative Commons Attribution 4.0 licence (CC BY 4.0), credited to Ville de Montréal. My changes are listed under "What the notebook changed".