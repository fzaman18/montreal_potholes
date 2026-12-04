// What the Hole? | Map & Statistics page
// What this file does:
//   1. draws the Island map, then the streets coloured AND sized by how many patch stops they had
//   2. lets the reader switch each year on and off, pick a borough, and reset the view
//   3. at street level (zoom 15 and closer) draws one dot per patch stop
//   4. shows the numbers (the side panel, a monthly chart and a top-5 busiest-streets list)
//      for the whole Island, for one borough, or for the street block the reader clicks
//   5. remembers display settings (theme, dot size, dot opacity) on this device only
//   6. plans a route between two places and counts the patch stops along it (free services: Nominatim, OSRM, Valhalla)
//   7. keeps what the reader saves (patch spots, street blocks, streets, routes) and where they left off, on this device only
//   8. shows potholes that readers report (shared with everyone through Firebase, see reports.js) and lets a reader add one

// ============================================================
// 1. SETTINGS (the numbers you might want to change)
// ============================================================
const YEARS = [2021, 2022, 2023, 2024, 2025];
const DATA = "../data/";                             // where the notebook wrote the files
const ISLAND = [[45.40, -74.00], [45.72, -73.40]];   // south-west and north-east corners of the study area (latitude first)
const POINT_ZOOM = 15;                               // dots appear at this zoom level and closer
const MAX_DOTS = 150000;                             // never draw more dots than this at once (a safety limit; drawing on one canvas is fast)
const BAND_LOWER = [1, 2, 6, 16, 51];                // street classes: the lowest number of stops in each class
const BAND_LABELS = ["1", "2 to 5", "6 to 15", "16 to 50", "51 or more"];
const STREET_WIDTHS = [1.0, 1.9, 3.0, 4.4, 6.2];     // line thickness in pixels for each class (busier = thicker)
const FADED = 0.22;                                  // opacity of streets outside the borough you picked
const PICK_PX = 16;                                  // how close a click must land to a street, in screen pixels ...
const PICK_MIN_M = 10;                               // ... but never less than 10 m ...
const PICK_MAX_M = 120;                              // ... and never more than 120 m on the ground
const UNNAMED = /non[- ]?nomm/i;                   // "Voie Non-nommée" is not a real street name, so it is never ranked or searched
const TOP_STREETS = 5;                               // how many streets the "most frequently patched" list shows
const CHUNK = 2500;                                  // how many things to build before letting the page breathe
const TAU = 2 * Math.PI;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SOURCE_URL = "https://donnees.montreal.ca/dataset/refection-de-chaussee-par-remplissage-mecanise-de-nid-de-poule";
const STORAGE_KEY = "wth-settings";                  // display settings: theme, dot size, dot opacity
const LAST_KEY = "wth-last-visit";                   // where the reader left off (section 13)

const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString("en-CA");
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const pause = () => new Promise(resolve => setTimeout(resolve, 0));   // lets the browser paint between chunks of work

function el(tag, className, text) {                  // a small helper: make an element, with text set safely
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// What the reader has chosen right now.
const state = {
  years: new Set(YEARS),    // the years switched on
  pickedId: null,           // the street block that was clicked (null = none)
  street: null,             // a whole street found with the search bar (null = none)
  borough: null,            // the borough picked in the menu or the search bar (null = whole Island)
  compare: null,            // the second borough in "Compare with" (null = no comparison)
  theme: "light",
  size: 6,                  // dot radius in pixels
  opacity: 80,              // dot opacity in percent
  savedOn: false,           // the Saved layer (the reader's saved places drawn on the map): off when the page opens
  reportedOn: false         // the Reported layer (potholes readers reported, shared with everyone): off when the page opens
};

// ============================================================
// 2. SAVED SETTINGS and THEME (this device only, never sent anywhere)
// ============================================================
function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (err) { saved = {}; }
  if (saved.size >= 2 && saved.size <= 12) state.size = Math.round(saved.size);
  if (saved.opacity >= 20 && saved.opacity <= 100) state.opacity = Math.round(saved.opacity);
  if (lastVisit.data && lastVisit.data.years) state.years = new Set(lastVisit.data.years);
  // the small script in map.html has already set the theme on <html>
  state.theme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: state.theme, size: state.size, opacity: state.opacity }));
  } catch (err) { /* storage is blocked: the page still works, it just forgets */ }
}

// The colours are written once, in theme.css. This reads them so the dots and streets match the page.
let palette = {};
let savedBoroughs = new Set();                       // the boroughs (by index) that the reader saved, while the Saved layer is on: their street lines get a gold line on top
function refreshPalette() {
  palette = {
    year: {},
    street: [1, 2, 3, 4, 5].map(i => cssVar("--s" + i)),
    outline: cssVar("--outline"),
    halo: cssVar("--line-halo"),   // the outline of the picked street and of a planned route: dark (light mode) or black (dark mode)
    pick: cssVar("--pick"),        // the centre of the picked street's line: orange (a little lighter in dark mode)
    saved: cssVar("--saved"),      // the gold of a saved block, street or route
    savedCase: cssVar("--line-case") // the edge around that gold: dark in light mode, black in dark mode
  };
  YEARS.forEach(y => { palette.year[y] = cssVar("--c" + y); });
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  const button = $("theme-toggle");
  button.setAttribute("aria-pressed", String(theme === "dark"));
  button.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  refreshPalette();
  drawSavedLayer();              // the gold of the saved places is a theme colour too
  drawRoute();                   // the route lines and cards use the theme colours too
  renderRoute();
  if (ready) {
    restyleStreets();
    highlight();
    drawLegend();
    dotsOverlay.queue();         // the dot outline and the year colours change with the theme
    renderAll();
  }
}

// ============================================================
// 3. THE MAP
// ============================================================
// preferCanvas draws thousands of lines and dots on one canvas instead of one page element each.
const map = L.map("map", {
  preferCanvas: true,
  zoomSnap: 0.5,
  minZoom: 9,
  maxZoom: 19,
  maxBounds: [[45.20, -74.30], [45.90, -73.10]],     // stops the reader panning away from Montréal
  maxBoundsViscosity: 0.7
});
const lastVisit = { data: readLastVisit(), ready: false, timer: 0 };      // where the reader left off (section 13)
if (lastVisit.data && lastVisit.data.view) map.setView([lastVisit.data.view.lat, lastVisit.data.view.lng], lastVisit.data.view.zoom);
else map.fitBounds(ISLAND);
map.on("moveend", () => queueLastSave());
// The map box can change height (the panel beside it grows when a street is picked), so tell Leaflet whenever its size changes.
if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(document.getElementById("map"));

// Basemap: OpenFreeMap (vector tiles, no key). If its code did not load, fall back to OpenStreetMap tiles.
function addBasemap() {
  const credit = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> ' +
    '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> ' +
    'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  if (typeof L.maplibreGL === "function") {
    try {
      L.maplibreGL({
        style: "https://tiles.openfreemap.org/styles/positron",
        attribution: credit,
        attributionControl: false      // Leaflet shows the credit, so MapLibre must not show a second one
      }).addTo(map);
      return;
    } catch (err) { console.error("The vector basemap failed, using plain tiles instead.", err); }
  }
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);
}
addBasemap();
map.attributionControl.addAttribution('Data: <a href="https://donnees.montreal.ca" target="_blank" rel="noopener">Ville de Montréal</a>');

// Map maths: longitude and latitude -> a flat 0 to 1 square (the same Web Mercator squares the basemap uses).
// Multiply by 256 * 2^zoom to get pixels. Drawing straight from these numbers is what makes the map fast.
function unitX(lon) { return (lon + 180) / 360; }
function unitY(lat) { return 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / TAU; }
function lonOfUnit(x) { return x * 360 - 180; }
function latOfUnit(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI; }

// One canvas that sits inside a map layer (pane) and draws things itself.
// Leaflet's own way is one object per street block or dot (15,000+ lines and up to 150,000 dots), which is slow.
// This draws them all in one pass. The canvas is a little bigger than the screen, so dragging the map just slides
// the finished drawing, and it is only painted again when the drag ends (or runs past the edge of the canvas).
class CanvasOverlay {
  constructor(paneName, draw, onDrawn) {
    this.draw = draw;                // draw(ctx, view) paints everything and returns a small summary
    this.onDrawn = onDrawn || null;
    this.last = null;                // that summary, from the most recent draw
    this.queued = false;
    this.pad = 0.25;                 // extra canvas around the screen, as a share of the screen size
    this._center = null;             // where the map was centred, and how far in, when the canvas was last painted
    this._zoom = null;
    this._tl = null;                 // the canvas's top-left corner (a map layer point)
    this._size = null;               // the canvas's size in screen pixels
    this.canvas = document.createElement("canvas");
    this.canvas.className = "wth-canvas leaflet-zoom-animated";
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.style.position = "absolute";
    this.canvas.style.pointerEvents = "none";        // clicks go through to the map
    map.getPane(paneName).appendChild(this.canvas);
    map.on("move", () => this.onMove());                              // while the reader drags
    map.on("zoom", () => this.scaleTo(map.getCenter(), map.getZoom()));   // while the reader pinches: stretch the picture, paint at the end
    map.on("zoomanim", e => this.scaleTo(e.center, e.zoom));          // during an animated zoom (buttons, double click, scroll wheel)
    map.on("zoomend viewreset resize", () => this.redraw());          // when a zoom or a resize is over
    map.on("moveend", () => this.redrawIfMoved());                    // when a drag is over (a zoom fires this too, but was just painted)
  }
  queue() {                          // paint once per screen refresh, however many times this is called
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { if (this.queued) this.redraw(); });
  }
  onMove() {                         // dragging: only paint again if the screen has slid past the edge of the canvas
    if (this._tl === null || map.getZoom() !== this._zoom) return;
    const tl = map.containerPointToLayerPoint([0, 0]), size = map.getSize();
    const inside = tl.x >= this._tl.x && tl.y >= this._tl.y &&
      tl.x + size.x <= this._tl.x + this._size.x && tl.y + size.y <= this._tl.y + this._size.y;
    if (!inside) this.queue();
  }
  stamp() { const c = map.getCenter(), z = map.getSize(); return [map.getZoom(), c.lat, c.lng, z.x, z.y].join("|"); }
  redrawIfMoved() {                  // skip the work when the picture already matches the map
    if (!this.queued && this._stamp === this.stamp()) return;
    this.redraw();
  }
  redraw() {
    this.queued = false;
    this._stamp = this.stamp();
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const px = Math.round(size.x * this.pad), py = Math.round(size.y * this.pad);
    const cssW = size.x + 2 * px, cssH = size.y + 2 * py;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);        // sharp on phones without using too much memory
    const c = this.canvas;
    const w = Math.round(cssW * ratio), h = Math.round(cssH * ratio);
    if (c.width !== w || c.height !== h) {
      c.width = w; c.height = h;
      c.style.width = cssW + "px"; c.style.height = cssH + "px";
    }
    const view0 = map.containerPointToLayerPoint([0, 0]);
    const topLeft = L.point(view0.x - px, view0.y - py);
    L.DomUtil.setPosition(c, topLeft);                 // keep the canvas over the visible map (this also undoes any zoom stretching)
    this._tl = topLeft;
    this._size = { x: cssW, y: cssH };
    this._center = map.getCenter();
    this._zoom = map.getZoom();
    const origin = map.getPixelOrigin();
    const ctx = c.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    // a point at "unit" coordinates (ux, uy) lands at pixel (ux * scale - offX, uy * scale - offY) on this canvas
    this.last = this.draw(ctx, { w: cssW, h: cssH, ratio: ratio, scale: 256 * Math.pow(2, this._zoom), offX: origin.x + topLeft.x, offY: origin.y + topLeft.y });
    if (this.onDrawn) this.onDrawn(this.last);
  }
  scaleTo(center, zoom) {            // stretch the finished picture to match a zoom (the same maths Leaflet's own canvas uses)
    if (this._center === null || typeof map._getNewPixelOrigin !== "function") return;
    const scale = map.getZoomScale(zoom, this._zoom);
    const half = L.point(this._size.x / 2, this._size.y / 2);
    const offset = half.multiplyBy(-scale).add(map.project(this._center, zoom)).subtract(map._getNewPixelOrigin(center, zoom));
    L.DomUtil.setTransform(this.canvas, offset, scale);
  }
}

// Layers on top of the basemap, in this order: streets, the clicked street, the route, then the dots.
map.createPane("streets").style.zIndex = 420;
map.createPane("picked").style.zIndex = 440;                      // the orange line of the picked street...
map.createPane("route").style.zIndex = 445;                       // ...the orange route lines (solid and dashed)...
map.createPane("dots").style.zIndex = 450;                        // ...with the dots drawn over both
map.createPane("saved").style.zIndex = 430;                       // the gold line of a saved block or street: over the streets, under everything else
const pickedLayer = L.layerGroup().addTo(map);                 // the clicked street (two ordinary Leaflet lines)
const routeLayer = L.layerGroup().addTo(map);                  // the planned routes (two ordinary Leaflet lines each)
const pinLayer = L.layerGroup().addTo(map);                    // the black start dot and the black end pin
const savedLayer = L.layerGroup();                             // the saved places: only on the map while the Saved button is on
const savedRenderer = L.svg({ pane: "saved" });                // the saved lines are SVG, so a whole street can be striped like construction tape (a pattern fill); the rest of the map is canvas
const streetsOverlay = new CanvasOverlay("streets", (ctx, view) => drawStreets(ctx, view));
const dotsOverlay = new CanvasOverlay("dots", (ctx, view) => drawDotsNow(ctx, view), () => updateDotStatus());

// ============================================================
// 4. THE DATA (filled in when the files load)
// ============================================================
let ready = false;                 // true once the streets are on the map
const shapes = new Map();          // block id -> [lon, lat, lon, lat, ...] for EVERY block (used to find the nearest street)
const totals = new Map();          // block id -> stops per year [2021, ..., 2025] (only blocks with at least one stop)
const monthly = new Map();         // block id -> 60 numbers: stops per month, year by year (slot = year index * 12 + month)
const segs = [];                   // one entry per street block with stops: { id, u (flat map coordinates), box, years (stops per year), borough }
let allIds = [];                   // the ids of every block that has at least one stop
let islandByYear = [0, 0, 0, 0, 0];
let summary = null;                // island_summary.json
let info = null;                   // street_info.json: names, boroughs, lengths, pavement scores
let infoFields = {};
let infoPromise = Promise.resolve();
let index = null;                  // built from the info file: which blocks are in which borough
const pointData = {};              // year -> [[lon, lat, day of year], ...], loaded the first time it is needed
const loading = {};                // year -> the loading promise, so each file is only requested once
const failed = new Set();          // years whose file could not be loaded

function getJson(name) {
  return fetch(DATA + name).then(response => {
    if (!response.ok) throw new Error("HTTP " + response.status + " loading " + name);
    return response.json();
  });
}

function setStatus(text, isError) {          // the line under the map (only touches the page when something changed)
  const node = $("status");
  const cls = isError ? "status error" : "status";
  if (node.textContent !== text) node.textContent = text;
  if (node.className !== cls) node.className = cls;
}

// The box on top of the map while files arrive. value = 0 to 100, or nothing for "busy, unknown time".
function showLoading(text, value) {
  $("map-loading").hidden = false;
  $("load-text").textContent = text;
  const bar = $("load-bar");
  bar.hidden = false;
  if (value === undefined) bar.removeAttribute("value"); else bar.value = value;
}
function hideLoading() { $("map-loading").hidden = true; }

// A small grid so a click only has to check the few streets nearby, not all 38,000.
const CELL = 0.002;                // about 150 to 220 m
const grid = new Map();
function cellKey(ix, iy) { return ix * 100000 + iy; }
function addToGrid(id, flat) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < flat.length; i += 2) {
    if (flat[i] < minX) minX = flat[i];
    if (flat[i] > maxX) maxX = flat[i];
    if (flat[i + 1] < minY) minY = flat[i + 1];
    if (flat[i + 1] > maxY) maxY = flat[i + 1];
  }
  for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
    for (let iy = Math.floor(minY / CELL); iy <= Math.floor(maxY / CELL); iy++) {
      const key = cellKey(ix, iy);
      const cell = grid.get(key);
      if (cell) cell.push(id); else grid.set(key, [id]);
    }
  }
}

function latlngsOf(id) {           // the file stores [lon, lat, ...]; Leaflet wants [lat, lon]
  const flat = shapes.get(id);
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i + 1], flat[i]]);
  return out;
}

// Do a big list of jobs a few thousand at a time, so the page stays smooth and the loading bar can move.
async function inChunks(items, perChunk, work, onChunk) {
  for (let i = 0; i < items.length; i += perChunk) {
    const end = Math.min(i + perChunk, items.length);
    for (let j = i; j < end; j++) work(items[j]);
    if (onChunk) onChunk(end / items.length);
    await pause();
  }
}

// Load the three street files, then build everything that needs them.
async function start() {
  let progress = 5;
  let broken = false;               // once one file has failed, a later file arriving must not overwrite the error message
  const reach = (value, text) => { if (broken) return; progress = Math.max(progress, value); showLoading(text, progress); };
  reach(5, "Loading the streets...");
  try {
    const [shapeRows, counts, sum] = await Promise.all([
      getJson("streets_island.json").then(file => { reach(30, "Street shapes arrived..."); return file; }),
      getJson("street_counts.json").then(file => { reach(50, "Street counts arrived..."); return file; }),
      getJson("island_summary.json").catch(() => null)     // the note under the numbers is optional
    ]);
    summary = sum;

    await inChunks(shapeRows, CHUNK * 2, row => { shapes.set(row[0], row[1]); addToGrid(row[0], row[1]); },
      share => reach(50 + 10 * share, "Building the street map..."));

    const keys = Object.keys(counts);
    await inChunks(keys, CHUNK, key => {
      const id = Number(key);
      if (!shapes.has(id)) return;
      const perYear = [0, 0, 0, 0, 0];
      const months = new Uint16Array(YEARS.length * 12);
      for (const year in counts[key]) {
        const slot = Number(year) - YEARS[0];
        if (slot < 0 || slot >= YEARS.length) continue;
        const row = counts[key][year];
        for (let m = 0; m < 12 && m < row.length; m++) { months[slot * 12 + m] = row[m]; perYear[slot] += row[m]; }
      }
      totals.set(id, perYear);
      monthly.set(id, months);
      perYear.forEach((n, slot) => { islandByYear[slot] += n; });
      const flat = shapes.get(id);                          // lon, lat, lon, lat ... turned into flat map coordinates once, so drawing is quick
      const u = new Float64Array(flat.length);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < flat.length; i += 2) {
        const x = unitX(flat[i]), y = unitY(flat[i + 1]);
        u[i] = x; u[i + 1] = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      segs.push({ id: id, u: u, box: [minX, minY, maxX, maxY], years: perYear, borough: -1 });
    }, share => reach(60 + 35 * share, "Preparing " + fmt(Math.round(share * keys.length)) + " street blocks..."));

    allIds = [...totals.keys()];
    ready = true;
    restyleStreets();
    drawLegend();
    renderAll();
    hideLoading();
    // the names and pavement scores are bigger and only needed for names, boroughs and clicks, so they load after the first paint
    infoPromise = getJson("street_info.json")
      .then(file => {
        info = file;
        file.fields.forEach((name, i) => { infoFields[name] = i; });
        buildIndex();
        fillBoroughMenu();
        buildSearchIndex();
        restoreSelection();                       // the borough, comparison and street or block the reader had last time
        restyleStreets();
        renderAll();
        drawSavedLayer();                         // saved streets can be drawn now that their names are known
        applyHandoff();                           // an item the My Saves page asked to show
        restoreTray();                            // Back from another page: the Saved box returns if it was open when the reader left
        prefetchPoints();
      })
      .catch(err => console.error(err));
  } catch (err) {
    console.error(err);                       // the real cause, for me, in the console (F12)
    broken = true;
    showLoading("The street data could not be loaded. Check your connection and reload the page.");
    $("load-bar").hidden = true;
  }
}

// Which blocks are in which borough (needs street_info.json). Also each borough's lengths, totals and map box.
function buildIndex() {
  index = {
    byBorough: info.boroughs.map(() => ({ ids: [], withStops: [], lengthM: 0, byYear: [0, 0, 0, 0, 0], box: [Infinity, Infinity, -Infinity, -Infinity], bounds: null })),
    blockBorough: new Map()
  };
  for (const key in info.streets) {
    const id = Number(key);
    const flat = shapes.get(id);
    if (!flat) continue;
    const row = info.streets[key];
    const b = row[infoFields.borough];
    if (b === null || b === undefined || !index.byBorough[b]) continue;
    const entry = index.byBorough[b];
    index.blockBorough.set(id, b);
    entry.ids.push(id);
    entry.lengthM += row[infoFields.length_m] || 0;
    const perYear = totals.get(id);
    if (perYear) { entry.withStops.push(id); perYear.forEach((n, slot) => { entry.byYear[slot] += n; }); }
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < entry.box[1]) entry.box[1] = flat[i];
      if (flat[i] > entry.box[3]) entry.box[3] = flat[i];
      if (flat[i + 1] < entry.box[0]) entry.box[0] = flat[i + 1];
      if (flat[i + 1] > entry.box[2]) entry.box[2] = flat[i + 1];
    }
  }
  index.byBorough.forEach(entry => {
    if (entry.ids.length > 0) entry.bounds = L.latLngBounds([[entry.box[0], entry.box[1]], [entry.box[2], entry.box[3]]]);
  });
  segs.forEach(seg => { const b = index.blockBorough.get(seg.id); seg.borough = b === undefined ? -1 : b; });
}

function boroughName(b) { return info.boroughs[b] === "Other town" ? "Separate town" : info.boroughs[b]; }

function fillBoroughMenu() {       // the 19 boroughs, in alphabetical order (separate towns are not in the City's data)
  const menu = $("borough");
  menu.textContent = "";
  const first = el("option", "", "Whole Island (all boroughs)");
  first.value = "";
  menu.appendChild(first);
  info.boroughs
    .map((name, i) => ({ name: name, i: i }))
    .filter(b => b.name !== "Other town" && index.byBorough[b.i].bounds)
    .sort((a, b) => a.name.localeCompare(b.name, "fr-CA"))
    .forEach(b => { const option = el("option", "", b.name); option.value = String(b.i); menu.appendChild(option); });
  menu.value = state.borough === null ? "" : String(state.borough);
  menu.disabled = false;
}

// ============================================================
// 4b. SEARCH BAR and COMPARE (both need street_info.json)
// ============================================================
const SEARCH_MAX = 8;                                   // rows in the result list
// short ways people type a name, and what the City's files call it
const ALIASES = { st: "saint", ste: "sainte", w: "ouest", west: "ouest", e: "est", east: "est", n: "nord", north: "nord", s: "sud", south: "sud", blvd: "boulevard" };
const DIRECTION_LETTERS = new Set(["w", "e", "n", "s"]);   // one letter alone is not turned into a direction
const SKIP_WORDS = new Set(["st", "street", "rd", "road"]);   // English words the City's names do not have: dropped if nothing matches with them

const RECENT_KEY = "wth-recent-searches";                // the last searches the reader picked: on this device only, never sent anywhere
const RECENT_MAX = 6;

let searchItems = [];          // every borough and every named street, ready to search
const searchLookup = new Map();   // "street|Rue Jarry|Anjou" -> its row, to turn a remembered search back into a row
let chosenName = "";           // the name the box shows after a pick
let searchShown = [];          // the rows the list shows right now
let searchActive = -1;         // the row picked with the arrow keys (-1 = none)
let searchIsRecent = false;    // the list shows the recent searches (each row then has its own bin)

function plain(text) {         // "Rue Sainte-Catherine Est" -> "rue sainte catherine est": no accents, no punctuation
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function buildSearchIndex() {  // one row per borough, and one per street name inside a borough (all its blocks together)
  searchItems = [];
  info.boroughs.forEach((name, b) => {
    if (name === "Other town" || !index.byBorough[b].bounds) return;
    const text = plain(name);
    searchItems.push({ kind: "borough", b: b, name: name, text: text, words: text.split(" "), stops: index.byBorough[b].byYear.reduce((a, n) => a + n, 0) });
  });
  const groups = new Map();
  for (const key in info.streets) {
    const id = Number(key);
    if (!shapes.has(id)) continue;
    const row = info.streets[key];
    const name = row[infoFields.name], b = row[infoFields.borough];
    if (!name || UNNAMED.test(name) || b === null || b === undefined || info.boroughs[b] === "Other town") continue;
    const groupKey = b + "|" + name;
    let group = groups.get(groupKey);
    if (!group) {
      const text = plain(name);
      group = { kind: "street", b: b, name: name, text: text, words: text.split(" "), ids: [], stops: 0 };
      groups.set(groupKey, group);
    }
    group.ids.push(id);
    const perYear = totals.get(id);
    if (perYear) group.stops += perYear.reduce((a, n) => a + n, 0);
  }
  groups.forEach(group => searchItems.push(group));
  searchLookup.clear();
  searchItems.forEach(item => searchLookup.set(recentKeyOf(item), item));
  const input = $("map-search-input");
  input.disabled = false;
  input.placeholder = searchPlaceholder();
}

function searchPlaceholder() {   // on a narrow phone the bar is short, so the hint is too
  return window.matchMedia("(max-width: 560px)").matches ? "Search a street" : "Search a street or a borough";
}

function recentKeyOf(item) { return item.kind + "|" + item.name + "|" + (item.kind === "street" ? info.boroughs[item.b] : ""); }

function loadRecents() {       // a list of keys, newest first; anything unreadable counts as "no recent searches"
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY));
    return Array.isArray(list) ? list.filter(k => typeof k === "string") : [];
  } catch (err) { return []; }
}
function saveRecents(list) {
  try {
    if (list.length > 0) localStorage.setItem(RECENT_KEY, JSON.stringify(list)); else localStorage.removeItem(RECENT_KEY);
  } catch (err) { /* a private window may refuse: then the search is simply not remembered */ }
}
const BIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L17.5 7"/><path d="M10 11v6M14 11v6"/></svg>';
function deleteButton(label) {      // the small orange bin at the end of a recent search or place: it deletes that one row
  const b = el("button", "so-del");
  b.type = "button";
  b.tabIndex = -1;                  // the Delete key does the same from the keyboard (the cursor stays in the box)
  b.title = "Delete this one";
  b.setAttribute("aria-label", label);
  b.innerHTML = BIN_SVG;
  return b;
}
function rememberSearch(item) {   // the newest pick goes first; picking the same one again does not add a second copy
  const key = recentKeyOf(item);
  saveRecents([key, ...loadRecents().filter(k => k !== key)].slice(0, RECENT_MAX));
}
function recentItems() { return loadRecents().map(k => searchLookup.get(k)).filter(Boolean); }   // a search whose street is no longer in the data is skipped

function matchItems(tokens) {  // every word the reader typed must be the start of a word in the name
  const found = [];
  for (const item of searchItems) {
    let ok = true;
    for (const t of tokens) { if (!item.words.some(w => w.startsWith(t))) { ok = false; break; } }
    if (ok) found.push(item);
  }
  // boroughs first, then the streets with the most stops
  found.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "borough" ? -1 : 1) || b.stops - a.stops || a.name.localeCompare(b.name, "fr-CA"));
  return found;
}

function searchFor(query) {
  const typed = plain(query).split(" ").filter(Boolean);
  if (typed.length === 0) return [];
  const toToken = t => (typed.length === 1 && DIRECTION_LETTERS.has(t)) ? t : (ALIASES[t] || t);
  let found = matchItems(typed.map(toToken));
  if (found.length === 0) {                              // "Sherbrooke St" has no match, but "Sherbrooke" does
    const kept = typed.filter(t => !SKIP_WORDS.has(t));
    if (kept.length > 0 && kept.length < typed.length) found = matchItems(kept.map(toToken));
  }
  return found.slice(0, SEARCH_MAX);
}

function closeSearch() {
  $("search-drop").hidden = true;
  $("search-head").hidden = true;
  const list = $("search-results");
  list.hidden = true;
  list.textContent = "";
  searchShown = [];
  searchActive = -1;
  const input = $("map-search-input");
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function setActiveResult(i) {
  searchActive = i;
  document.querySelectorAll("#search-results .search-option").forEach((row, k) => {
    row.classList.toggle("active", k === i);
    row.setAttribute("aria-selected", String(k === i));
  });
  const input = $("map-search-input");
  if (i >= 0) input.setAttribute("aria-activedescendant", "search-opt-" + i); else input.removeAttribute("aria-activedescendant");
}

function openList(items, emptyText, isRecent) {   // fill the drop-down with rows and show it
  const input = $("map-search-input"), list = $("search-results"), status = $("search-status");
  closeSearch();
  searchShown = items;
  searchIsRecent = !!isRecent;
  if (items.length === 0) {
    const none = el("li", "search-empty", emptyText);
    none.setAttribute("role", "presentation");
    list.appendChild(none);
    status.textContent = "No results";
  } else {
    items.forEach((item, i) => {
      const row = el("li", "search-option");
      row.id = "search-opt-" + i;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      row.appendChild(el("span", "so-name", item.name));
      row.appendChild(el("span", "so-sub", (item.kind === "borough" ? "Borough" : boroughName(item.b)) + " | " + fmt(item.stops) + " stops, all years"));
      if (isRecent) {
        row.classList.add("has-del");
        const del = deleteButton("Delete " + item.name + (item.kind === "street" ? ", " + boroughName(item.b) : "") + " from the recent searches");
        del.addEventListener("click", e => { e.stopPropagation(); forgetOneSearch(item); });
        row.appendChild(del);
      }
      row.addEventListener("mousedown", e => e.preventDefault());      // keep the cursor in the box, so the list does not close before the click lands
      row.addEventListener("mousemove", () => { if (searchActive !== i) setActiveResult(i); });
      row.addEventListener("click", () => chooseResult(item));
      list.appendChild(row);
    });
    status.textContent = items.length + (items.length === 1 ? (isRecent ? " recent search" : " result") : (isRecent ? " recent searches" : " results")) + ". Use the up and down arrow keys, then Enter." + (isRecent ? " Press Delete to remove the highlighted one." : "");
  }
  $("search-head").hidden = !isRecent;
  $("search-drop").hidden = false;
  list.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function renderSearchResults() {   // what the reader typed
  const query = $("map-search-input").value.trim();
  if (query === "" || searchItems.length === 0) { closeSearch(); $("search-status").textContent = ""; return; }
  openList(searchFor(query), "Nothing found. Try the first letters of a name, like \"sherb\". Separate towns on the Island, such as Westmount, are not in the City's data.", false);
}

function showRecents() {           // the box is empty (or still shows the last pick): offer the searches picked before
  const items = recentItems();
  if (items.length === 0) { closeSearch(); return; }
  openList(items, "", true);
}

function boxIsIdle() { const v = $("map-search-input").value.trim(); return v === "" || v === chosenName; }

function forgetSearches() {        // the "Delete all" button: empties the memory
  saveRecents([]);
  closeSearch();
  $("search-status").textContent = "Recent searches deleted.";
}
function forgetOneSearch(item) {   // the bin on one row (or the Delete key on the highlighted row): only that search goes
  const key = recentKeyOf(item);
  saveRecents(loadRecents().filter(k => k !== key));
  const left = recentItems();
  if (left.length === 0) { closeSearch(); $("search-status").textContent = item.name + " deleted. No recent searches left."; return; }
  openList(left, "", true);
  $("search-status").textContent = item.name + " deleted. " + left.length + (left.length === 1 ? " recent search left." : " recent searches left.");
}

function updateClearButton() { $("search-clear").hidden = $("map-search-input").value === ""; }

function clearSearchBox() {    // empty the box (the map selection stays as it is)
  $("map-search-input").value = "";
  chosenName = "";
  $("search-status").textContent = "";
  updateClearButton();
  closeSearch();
}

function releaseStreet() {     // let go of a street that came from the search: its line goes, and the numbers go back to the borough or the Island
  if (!state.street) return;
  state.street = null;
  highlight();
  renderAll();
}

function clearSearch() {       // the x button, the second Escape, or deleting all the text
  clearSearchBox();
  releaseStreet();
}

function chooseResult(item) {
  closeSearch();
  rememberSearch(item);
  if (item.kind === "borough") selectBorough(item.b, true);
  else selectNamedStreet(item);
  $("map-search-input").value = item.name;                 // the box shows what is selected
  chosenName = item.name;
  updateClearButton();
  $("search-status").textContent = "Showing " + item.name + (item.kind === "street" ? ", " + boroughName(item.b) : "") + ".";
}

function setupSearch() {
  const input = $("map-search-input"), form = $("map-search");
  input.addEventListener("input", () => {
    updateClearButton();
    if (input.value.trim() === "") { releaseStreet(); showRecents(); } else renderSearchResults();
  });
  input.addEventListener("focus", () => { if (!input.disabled && boxIsIdle()) showRecents(); });
  input.addEventListener("click", () => { if (!input.disabled && boxIsIdle() && $("search-drop").hidden) showRecents(); });
  input.addEventListener("keydown", e => {
    const open = !$("search-results").hidden;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!open) { if (boxIsIdle()) showRecents(); else renderSearchResults(); }
      if (searchShown.length === 0) return;
      e.preventDefault();
      const n = searchShown.length;
      if (e.key === "ArrowDown") setActiveResult(searchActive < 0 ? 0 : (searchActive + 1) % n);
      else setActiveResult(searchActive <= 0 ? n - 1 : searchActive - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && searchShown.length > 0) chooseResult(searchShown[searchActive >= 0 ? searchActive : 0]);
    } else if (e.key === "Delete" && open && searchIsRecent && searchActive >= 0 && searchActive < searchShown.length) {
      e.preventDefault();                          // Delete on a highlighted recent search removes it, like the bin
      const at = searchActive;
      forgetOneSearch(searchShown[at]);
      if (searchShown.length > 0) setActiveResult(Math.min(at, searchShown.length - 1));
    } else if (e.key === "Escape") {
      e.preventDefault();                          // Chrome would empty a search box by itself on Escape; here the first press only closes the list
      if (open) closeSearch(); else if (input.value !== "") clearSearch();
    }
  });
  $("search-clear").addEventListener("click", () => { clearSearch(); input.focus(); });
  $("search-head").addEventListener("mousedown", e => e.preventDefault());       // pressing Clear must not close the list first (Safari does not focus buttons on click)
  $("search-forget").addEventListener("click", () => { forgetSearches(); input.focus(); });
  form.addEventListener("focusout", e => { if (!form.contains(e.relatedTarget)) closeSearch(); });
  window.addEventListener("resize", () => { if (!input.disabled) input.placeholder = searchPlaceholder(); });
}

function setupHelp() {           // the "?" button: a short box that says how to use the map
  const button = $("map-help-btn"), box = $("map-help");
  const setHelp = (on, giveFocus) => {
    box.hidden = !on;
    button.setAttribute("aria-expanded", String(on));
    if (on) $("map-help-close").focus(); else if (giveFocus) button.focus();
  };
  button.addEventListener("click", () => setHelp(box.hidden, true));
  $("map-help-close").addEventListener("click", () => setHelp(false, true));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !box.hidden) setHelp(false, true); });
  document.addEventListener("pointerdown", e => { if (!box.hidden && !box.contains(e.target) && !button.contains(e.target)) setHelp(false, false); });
}

function fillCompareMenu() {   // "Compare with": every borough except the one picked. It waits until a borough is picked.
  const menu = $("compare");
  menu.textContent = "";
  if (state.borough === null || !info) {
    state.compare = null;
    const only = el("option", "", "Pick a borough first");
    only.value = "";
    menu.appendChild(only);
    menu.disabled = true;
    return;
  }
  const first = el("option", "", "No comparison");
  first.value = "";
  menu.appendChild(first);
  info.boroughs
    .map((name, i) => ({ name: name, i: i }))
    .filter(b => b.name !== "Other town" && b.i !== state.borough && index.byBorough[b.i].bounds)
    .sort((a, b) => a.name.localeCompare(b.name, "fr-CA"))
    .forEach(b => { const option = el("option", "", b.name); option.value = String(b.i); menu.appendChild(option); });
  if (state.compare === state.borough) state.compare = null;
  menu.value = state.compare === null ? "" : String(state.compare);
  menu.disabled = false;
}

function boroughFigures(b) {   // the numbers shown for one borough in the comparison (years switched on)
  const entry = index.byBorough[b];
  let stops = 0;
  state.years.forEach(y => { stops += entry.byYear[y - YEARS[0]]; });
  const km = entry.lengthM / 1000;
  const ranked = rankStreets(b);
  return { name: info.boroughs[b], stops: stops, km: km, perKm: km > 0 ? stops / km : 0, busiest: ranked.length > 0 ? ranked[0].name : "none" };
}

function perKmText(x) { return x < 10 ? x.toFixed(1) : fmt(Math.round(x)); }

function renderCompare() {
  const box = $("compare-out");
  box.textContent = "";
  if (!info || !index || state.borough === null || state.compare === null) return;
  if (state.years.size === 0) { box.appendChild(el("p", "hint", "Switch on at least one year to compare.")); return; }
  const a = boroughFigures(state.borough), b = boroughFigures(state.compare);
  const table = el("table", "compare-table");
  table.appendChild(el("caption", "", "Two boroughs side by side, " + yearsLabel()));
  const head = el("tr");
  [" ", a.name, b.name].forEach((text, i) => { const th = el("th", "", i === 0 ? "" : text); th.scope = "col"; if (i === 0) th.className = "blank"; head.appendChild(th); });
  const thead = el("thead");
  thead.appendChild(head);
  table.appendChild(thead);
  const body = el("tbody");
  const addRow = (label, x, y, bold) => {
    const tr = el("tr");
    const th = el("th", "", label);
    th.scope = "row";
    const tdA = el("td", bold === "a" ? "hi" : "", x), tdB = el("td", bold === "b" ? "hi" : "", y);
    tr.append(th, tdA, tdB);
    body.appendChild(tr);
  };
  addRow("Patch stops", fmt(a.stops), fmt(b.stops), a.stops === b.stops ? "" : a.stops > b.stops ? "a" : "b");
  addRow("Street length", fmt(Math.round(a.km)) + " km", fmt(Math.round(b.km)) + " km", "");
  addRow("Stops per km of street", perKmText(a.perKm), perKmText(b.perKm), a.perKm === b.perKm ? "" : a.perKm > b.perKm ? "a" : "b");
  addRow("Busiest street", a.busiest, b.busiest, "");
  table.appendChild(body);
  box.appendChild(table);
  box.appendChild(el("p", "hint", "Both boroughs stay bright on the map. Stops per km is the fair way to compare boroughs of different sizes. The higher number is in bold."));
}

// ============================================================
// 5. STREETS: colour AND thickness by patch stops in the years that are switched on
// ============================================================
function stopsFor(id) {
  const perYear = totals.get(id);
  if (!perYear) return 0;
  let sum = 0;
  state.years.forEach(y => { sum += perYear[y - YEARS[0]]; });
  return sum;
}

function bandOf(n) {                         // which class a block falls in (-1 = none, not drawn)
  let band = -1;
  for (let i = 0; i < BAND_LOWER.length; i++) if (n >= BAND_LOWER[i]) band = i;
  return band;
}

function widthFor(band, zoom) {              // thicker lines as the reader zooms in, but the order of the classes never changes
  const factor = zoom < 11 ? 0.7 : zoom < 12.5 ? 0.8 : zoom < 14 ? 0.9 : zoom < 16 ? 1 : 1.25;
  return Math.max(0.8, STREET_WIDTHS[band] * factor);
}

function restyleStreets() { streetsOverlay.queue(); }          // anything about the streets changed: draw them again on the next screen refresh

let streetCode = new Int8Array(0);             // which of the ten groups each block belongs to (-1 = not drawn)
function drawStreets(ctx, view) {
  const zoom = map.getZoom();
  const fade = state.borough !== null && index !== null;      // a borough is picked: streets outside it (and outside the compared borough) turn faint
  const slots = [];
  state.years.forEach(y => slots.push(y - YEARS[0]));
  // the part of the flat map that is on screen
  const x0 = view.offX / view.scale, x1 = (view.offX + view.w) / view.scale;
  const y0 = view.offY / view.scale, y1 = (view.offY + view.h) / view.scale;
  if (streetCode.length < segs.length) streetCode = new Int8Array(segs.length);

  // pass 1: decide each block's group: 0 to 4 = faint (outside the borough), 5 to 9 = normal, by class
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    streetCode[i] = -1;
    if (seg.box[2] < x0 || seg.box[0] > x1 || seg.box[3] < y0 || seg.box[1] > y1) continue;   // off screen
    let n = 0;
    for (let k = 0; k < slots.length; k++) n += seg.years[slots[k]];
    const band = bandOf(n);
    if (band < 0) continue;                                    // no stops in the years shown
    streetCode[i] = (fade && seg.borough !== state.borough && seg.borough !== state.compare ? 0 : 5) + band;   // the compared borough stays bright too
  }

  // pass 2: one stroke per group. Faint groups first, then thin classes, so the busiest blocks end up on top.
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  let count = 0;
  const perBand = [0, 0, 0, 0, 0];
  const styles = [];
  for (let group = 0; group < 10; group++) {
    let any = false;
    ctx.beginPath();
    for (let i = 0; i < segs.length; i++) {
      if (streetCode[i] !== group) continue;
      const u = segs[i].u;
      ctx.moveTo(u[0] * view.scale - view.offX, u[1] * view.scale - view.offY);
      for (let k = 2; k < u.length; k += 2) ctx.lineTo(u[k] * view.scale - view.offX, u[k + 1] * view.scale - view.offY);
      any = true;
      count++;
      if (group >= 5) perBand[group - 5]++;
    }
    if (!any) continue;
    const band = group % 5, outside = group < 5;
    ctx.globalAlpha = outside ? FADED : 1;                     // normal lines are fully solid: the dots stand out because they sit on top with a ring
    ctx.strokeStyle = palette.street[band];
    ctx.lineWidth = widthFor(band, zoom) * (outside ? 0.6 : 1);
    ctx.stroke();
    styles.push({ band: band, outside: outside, color: palette.street[band], width: ctx.lineWidth, alpha: ctx.globalAlpha });
  }
  ctx.globalAlpha = 1;

  // pass 3: a saved borough gets a thinner gold line with a dark edge (the gold of a saved route) over every block of it that is drawn, so it stands on the dark street lines.
  // All the edges first, then all the gold, so the lines join cleanly where they meet.
  if (savedBoroughs.size > 0) {
    const mine = [[], [], [], [], []];
    for (let i = 0; i < segs.length; i++) {
      const code = streetCode[i];
      if (code >= 0 && savedBoroughs.has(segs[i].borough)) mine[code % 5].push(i);
    }
    [["edge", palette.savedCase, 2.4], ["gold", palette.saved, 0]].forEach(pass => {
      for (let band = 0; band < 5; band++) {
        if (mine[band].length === 0) continue;
        ctx.beginPath();
        mine[band].forEach(i => {
          const u = segs[i].u;
          ctx.moveTo(u[0] * view.scale - view.offX, u[1] * view.scale - view.offY);
          for (let k = 2; k < u.length; k += 2) ctx.lineTo(u[k] * view.scale - view.offX, u[k + 1] * view.scale - view.offY);
        });
        const gold = clamp(widthFor(band, zoom) + 1.2, 2.6, 5);
        ctx.strokeStyle = pass[1];
        ctx.lineWidth = gold + pass[2];
        ctx.stroke();
      }
    });
  }
  return { segments: count, perBand: perBand, styles: styles };
}

function drawLegend() {
  const box = legend.getContainer();
  box.textContent = "";
  box.appendChild(el("strong", "", "Patch stops on a street block, in the years shown"));
  BAND_LABELS.forEach((label, i) => {
    const row = el("div", "item");
    const swatch = el("span", "swatch");
    swatch.style.height = STREET_WIDTHS[i] + "px";
    swatch.style.background = palette.street[i];
    row.append(swatch, el("span", "", label));
    box.appendChild(row);
  });
}
const legend = L.control({ position: "bottomleft" });
legend.onAdd = function () {
  const box = L.DomUtil.create("div", "legend");
  L.DomEvent.disableClickPropagation(box);   // a click on the legend must not count as a click on the map
  return box;
};
legend.addTo(map);

// ============================================================
// 6. DOTS: one dot per patch stop, only at street level
// ============================================================
let dotWaiters = 0;                // how many draws are waiting for a dot file right now (the loading box stays until none are)

function loadYear(year) {
  if (!loading[year]) {
    loading[year] = getJson("points_" + year + ".json")
      .then(rows => { pointData[year] = buildPoints(rows); })
      .catch(err => {
        console.error(err);
        failed.add(year);
      });
  }
  return loading[year];
}

// On a big screen with a normal connection, fetch the dot files quietly once the streets are showing,
// so the first zoom-in is instant. Phones and slow connections only download what they actually need.
function prefetchPoints() {
  const link = navigator.connection || {};
  const slow = link.saveData || /(^|-)(2g|3g)$/.test(link.effectiveType || "");
  if (slow || window.innerWidth < 900) return;
  const run = () => {
    let chain = Promise.resolve();
    [...YEARS].reverse().forEach(y => { chain = chain.then(() => loadYear(y)); });   // newest year first, one file at a time
  };
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 3000 }); else setTimeout(run, 1500);
}

// Turn a year's list of [lon, lat, day] into compact number arrays plus a small search grid (the same cell size as the street grid).
function buildPoints(rows) {
  const n = rows.length;
  const p = { lon: new Float64Array(n), lat: new Float64Array(n), day: new Uint16Array(n), cells: new Map() };
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    p.lon[i] = r[0];
    p.lat[i] = r[1];
    p.day[i] = r[2];
    const key = cellKey(Math.floor(r[0] / CELL), Math.floor(r[1] / CELL));
    const cell = p.cells.get(key);
    if (cell) cell.push(i); else p.cells.set(key, [i]);
  }
  return p;
}

// Every stop of the years that are switched on within maxMetres of a spot, as [lon, lat, year, day of year, distance].
// Used for clicks and for the pointing finger. Only works at street level, when the dots are on the map.
function dotsNear(lng, lat, maxMetres) {
  const out = [];
  if (map.getZoom() < POINT_ZOOM) return out;
  const mLat = 111320;
  const mLon = 111320 * Math.cos(lat * Math.PI / 180);
  const dLon = maxMetres / mLon, dLat = maxMetres / mLat;
  const cx0 = Math.floor((lng - dLon) / CELL), cx1 = Math.floor((lng + dLon) / CELL);
  const cy0 = Math.floor((lat - dLat) / CELL), cy1 = Math.floor((lat + dLat) / CELL);
  state.years.forEach(y => {
    const p = pointData[y];
    if (!p) return;                                         // this year's file is not loaded
    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iy = cy0; iy <= cy1; iy++) {
        const cell = p.cells.get(cellKey(ix, iy));
        if (!cell) continue;
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          const dist = Math.hypot((p.lon[i] - lng) * mLon, (p.lat[i] - lat) * mLat);
          if (dist <= maxMetres) out.push([p.lon[i], p.lat[i], y, p.day[i], dist]);
        }
      }
    }
  });
  return out;
}

// One small picture of a dot per year (fill and outline, at the chosen size and opacity). Stamping this picture
// thousands of times is much faster than drawing each circle, and dots that overlap still show darker, as before.
const spriteCache = new Map();
function dotSprite(year, ratio) {
  const key = [year, state.size, state.opacity, palette.year[year], palette.outline, ratio].join("|");
  let sprite = spriteCache.get(key);
  if (sprite) return sprite;
  if (spriteCache.size > 40) spriteCache.clear();            // sliders were dragged a lot: forget the old sizes
  const css = Math.ceil(2 * (state.size + 2));
  const c = document.createElement("canvas");
  c.width = c.height = Math.max(1, Math.round(css * ratio));
  const g = c.getContext("2d");
  g.scale(c.width / css, c.height / css);
  g.globalAlpha = state.opacity / 100;
  g.beginPath();
  g.arc(css / 2, css / 2, state.size, 0, TAU);
  g.fillStyle = palette.year[year];
  g.fill();
  g.lineWidth = 0.8;
  g.strokeStyle = palette.outline;
  g.stroke();
  sprite = { canvas: c, css: css };
  spriteCache.set(key, sprite);
  return sprite;
}

// Paint every dot of the years that are switched on.
function drawDotsNow(ctx, view) {
  if (map.getZoom() < POINT_ZOOM || state.years.size === 0) return { dots: 0, capped: false };
  const margin = (state.size + 2) / view.scale;             // a dot half off the edge of the screen is still drawn
  const west = lonOfUnit(view.offX / view.scale - margin), east = lonOfUnit((view.offX + view.w) / view.scale + margin);
  const north = latOfUnit(view.offY / view.scale - margin), south = latOfUnit((view.offY + view.h) / view.scale + margin);
  const cx0 = Math.floor(west / CELL), cx1 = Math.floor(east / CELL);
  const cy0 = Math.floor(south / CELL), cy1 = Math.floor(north / CELL);
  const ratio = view.ratio;
  let total = 0, capped = false;
  for (const y of [...state.years].sort()) {
    const p = pointData[y];
    if (!p) continue;
    const sprite = dotSprite(y, ratio), half = sprite.css / 2;
    scan:
    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iy = cy0; iy <= cy1; iy++) {
        const cell = p.cells.get(cellKey(ix, iy));
        if (!cell) continue;
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          const lon = p.lon[i], lat = p.lat[i];
          if (lon < west || lon > east || lat < south || lat > north) continue;
          if (total >= MAX_DOTS) { capped = true; break scan; }
          const px = Math.round((unitX(lon) * view.scale - view.offX) * ratio) / ratio;     // whole screen pixels keep the dots crisp
          const py = Math.round((unitY(lat) * view.scale - view.offY) * ratio) / ratio;
          ctx.drawImage(sprite.canvas, px - half, py - half, sprite.css, sprite.css);
          total++;
        }
      }
    }
  }
  return { dots: total, capped: capped, west: west, east: east, south: south, north: north };
}

let drawToken = 0;                 // lets a newer check cancel an older one that was waiting for a file
function updateDotStatus() {       // the line under the map: a missing file, or "too many dots", or nothing
  const lost = map.getZoom() >= POINT_ZOOM ? [...state.years].sort().filter(y => failed.has(y)) : [];
  if (lost.length > 0) setStatus("The " + lost.join(", ") + " stops could not be loaded. Reload the page to try again.", true);
  else if (dotsOverlay.last && dotsOverlay.last.capped) setStatus("Showing the first " + fmt(MAX_DOTS) + " stops in view. Zoom in to see them all.");
  else setStatus("");
}

// Make sure the dot files for the years switched on are loaded (needed at street level), then draw.
async function ensureDots() {
  const token = ++drawToken;
  if (map.getZoom() >= POINT_ZOOM && state.years.size > 0) {
    const wanted = [...state.years].sort();
    const missing = wanted.filter(y => !pointData[y] && !loading[y]);
    const waiting = wanted.filter(y => !pointData[y] && !failed.has(y));
    if (waiting.length > 0) {
      showLoading("Loading the " + (missing.length > 0 ? missing : waiting).join(", ") + " stops...");
      dotWaiters++;
      await Promise.all(waiting.map(loadYear));
      dotWaiters--;
      if (dotWaiters === 0) hideLoading();   // hide the box even if this check was replaced meanwhile (for example by zooming back out)
      if (token !== drawToken) return;       // the reader moved on while the files loaded
      dotsOverlay.queue();
    }
  }
  updateDotStatus();
}
function refreshDots() { dotsOverlay.queue(); ensureDots(); }   // the years changed: draw again, and fetch any file that is missing

function updateZoomState() {       // below zoom 15 there are no dots, so the dot sliders are greyed out
  const close = map.getZoom() >= POINT_ZOOM;
  $("size").disabled = !close;
  $("opacity").disabled = !close;
  $("sliders").classList.toggle("is-off", !close);
  $("zoom-hint").hidden = close;
}

// ============================================================
// 7. CLICKS AND THE POINTING FINGER: find the nearest dot and the nearest street
// ============================================================
// How many metres one screen pixel covers on the ground at this latitude and zoom.
function metresPerPixel(lat) {
  return 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, map.getZoom());
}

// Distance from the point (0, 0) to the straight piece of line from (ax, ay) to (bx, by).
function distToPiece(ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : -(ax * dx + ay * dy) / len2;     // how far along a to b the closest point lies
  t = Math.max(0, Math.min(1, t));                          // keep it on the piece, not on the extended line
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// The nearest street block within maxMetres of the click, or null. drawnOnly = skip blocks that are not on the map.
function nearestStreet(latlng, maxMetres, drawnOnly) {
  const mLat = 111320;
  const mLon = 111320 * Math.cos(latlng.lat * Math.PI / 180);
  const x0 = Math.floor((latlng.lng - maxMetres / mLon) / CELL), x1 = Math.floor((latlng.lng + maxMetres / mLon) / CELL);
  const y0 = Math.floor((latlng.lat - maxMetres / mLat) / CELL), y1 = Math.floor((latlng.lat + maxMetres / mLat) / CELL);
  let best = null;
  let bestDist = maxMetres;
  const seen = new Set();
  for (let ix = x0; ix <= x1; ix++) {
    for (let iy = y0; iy <= y1; iy++) {
      const cell = grid.get(cellKey(ix, iy));
      if (!cell) continue;
      for (const id of cell) {
        if (seen.has(id)) continue;
        seen.add(id);
        if (drawnOnly && stopsFor(id) === 0) continue;
        const f = shapes.get(id);
        for (let i = 0; i + 3 < f.length; i += 2) {
          // turn each point into metres east and north of the click, so the click is at (0, 0)
          const d = distToPiece((f[i] - latlng.lng) * mLon, (f[i + 1] - latlng.lat) * mLat,
                                (f[i + 2] - latlng.lng) * mLon, (f[i + 3] - latlng.lat) * mLat);
          if (d < bestDist) { bestDist = d; best = id; }
        }
      }
    }
  }
  return best;
}

function nearestDot(latlng, maxMetres) {
  let best = null;
  dotsNear(latlng.lng, latlng.lat, maxMetres).forEach(d => { if (best === null || d[4] < best[4]) best = d; });
  return best === null ? null : [best[0], best[1], best[2], best[3]];
}

// The dots are drawn on a canvas, not as Leaflet "interactive" layers, so Leaflet never
// switches the cursor to the pointing finger. This does it: finger over a dot or right on a street line.
let hoverQueued = false, lastHover = null;
function setPointer(on) { map.getContainer().classList.toggle("is-pointer", on); }
function updatePointer(latlng) {
  if (!ready) return;
  const mpp = metresPerPixel(latlng.lat);
  let over = nearestDot(latlng, Math.max(state.size + 3, 10) * mpp) !== null;
  if (!over) {
    const reach = clamp(PICK_PX * 0.5 * mpp, 5, 60);        // tighter than a click, so the finger only shows when a click will clearly work
    over = nearestStreet(latlng, reach, map.getZoom() < POINT_ZOOM) !== null;
  }
  setPointer(over);
}
map.on("mousemove", e => {
  lastHover = e.latlng;
  lastHoverEvent = e.originalEvent || null;
  if (hoverQueued) return;
  hoverQueued = true;
  requestAnimationFrame(() => { hoverQueued = false; if (lastHover) { updatePointer(lastHover); updateTip(lastHover, lastHoverEvent); } });
});
map.on("mouseout", () => { lastHover = null; setPointer(false); hideTip(); });

// A small white box with a name next to the pointer, like the boxes that come up on the buttons. Street names show where the patch stops are not drawn yet
// (zoom 13 up to the zoom where the stops start). The labels of saved streets, blocks and routes show at every zoom.
const MAP_TIP_MIN_ZOOM = 13;
const mapTip = el("div", "map-tip");
mapTip.hidden = true;
mapTip.setAttribute("aria-hidden", "true");           // it only repeats what a sighted reader points at
map.getContainer().appendChild(mapTip);
let savedHover = [], lastHoverEvent = null, mapDragging = false;     // savedHover: the lines of the saved streets, blocks and routes, with their labels (filled when the Saved layer is drawn)
function hideTip() { if (!mapTip.hidden) mapTip.hidden = true; }
map.on("dragstart", () => { mapDragging = true; hideTip(); });
map.on("dragend", () => { mapDragging = false; });
map.on("zoomstart", hideTip);
map.getContainer().addEventListener("mouseover", ev => { if (ev.target.closest && ev.target.closest(".leaflet-marker-icon, .leaflet-popup, .leaflet-control")) hideTip(); });   // markers and pop-ups have their own words
function tipName(id) {                                // a block's street name for the box, or null when it has none ("Voie Non-nommée" is not a name)
  if (!info) return null;
  const row = info.streets[String(id)], name = row ? row[infoFields.name] : "";
  return name && !UNNAMED.test(name) ? name : null;
}
function nearestAmong(ids, latlng, maxMetres) {       // the nearest of these blocks to the pointer: { id, d } (d in metres), or null
  const mLon = 111320 * Math.cos(latlng.lat * Math.PI / 180);
  let best = null, bestDist = maxMetres;
  ids.forEach(id => {
    const f = shapes.get(id);
    if (!f) return;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const d = distToPiece((f[i] - latlng.lng) * mLon, (f[i + 1] - latlng.lat) * 111320, (f[i + 2] - latlng.lng) * mLon, (f[i + 3] - latlng.lat) * 111320);
      if (d < bestDist) { bestDist = d; best = { id: id, d: d }; }
    }
  });
  return best;
}
function savedLineAt(latlng, maxMetres) {             // the label of the saved line the pointer is on, or null
  const mLon = 111320 * Math.cos(latlng.lat * Math.PI / 180);
  let best = null, bestDist = maxMetres;
  savedHover.forEach(h => h.paths.forEach(path => {
    for (let i = 0; i + 1 < path.length; i++) {
      const d = distToPiece((path[i][1] - latlng.lng) * mLon, (path[i][0] - latlng.lat) * 111320, (path[i + 1][1] - latlng.lng) * mLon, (path[i + 1][0] - latlng.lat) * 111320);
      if (d < bestDist) { bestDist = d; best = h.text; }
    }
  }));
  return best;
}
function tipTextAt(latlng) {
  const mpp = metresPerPixel(latlng.lat);
  if (state.savedOn && savedHover.length > 0) {       // on a saved street, block or route: its label, at any zoom
    const text = savedLineAt(latlng, 7 * mpp);
    if (text !== null) return text;
  }
  const reach = clamp(PICK_PX * 0.5 * mpp, 5, 60);    // the same reach as the pointing finger
  if (state.savedOn && savedBoroughs.size > 0 && info) {   // on a gold line of a saved borough: its label, at any zoom
    const hit = nearestStreet(latlng, reach, true);
    const row = hit === null ? null : info.streets[String(hit)], b = row ? row[infoFields.borough] : null;
    if (b !== null && savedBoroughs.has(b)) return "Saved borough: " + info.boroughs[b];
  }
  const z = map.getZoom();
  if (z < MAP_TIP_MIN_ZOOM || z >= POINT_ZOOM || !info) return null;
  let id = nearestStreet(latlng, reach, true);
  if (state.street || state.pickedId !== null) {      // the orange line of the picked street or block also covers blocks with no stops (not drawn as street lines): when the pointer is nearer to it than to any other street, it counts
    const mine = nearestAmong(state.street ? state.street.ids : [state.pickedId], latlng, reach);
    const other = id === null ? null : nearestAmong([id], latlng, reach);
    if (mine !== null && (other === null || mine.d <= other.d)) id = mine.id;
  }
  return id === null ? null : tipName(id);
}
function updateTip(latlng, ev) {
  if (!ready || mapDragging || plan.pick || report.mode) { hideTip(); return; }
  if (ev && ev.target && ev.target.closest && ev.target.closest(".leaflet-marker-icon, .leaflet-popup, .leaflet-control")) { hideTip(); return; }
  const text = tipTextAt(latlng);
  if (text === null) { hideTip(); return; }
  if (mapTip.textContent !== text) mapTip.textContent = text;
  mapTip.hidden = false;
  const box = map.getContainer().getBoundingClientRect();
  let x, y;
  if (ev && typeof ev.clientX === "number") { x = ev.clientX - box.left; y = ev.clientY - box.top; }
  else { const p = map.latLngToContainerPoint(latlng); x = p.x; y = p.y; }
  const w = mapTip.offsetWidth, h = mapTip.offsetHeight;
  mapTip.style.left = Math.max(4, Math.min(x + 14, box.width - w - 4)) + "px";                                  // to the lower right of the pointer, kept inside the map
  mapTip.style.top = (y + 22 + h > box.height ? Math.max(4, y - h - 10) : y + 22) + "px";
}

// "2024", day 47  ->  "February 16, 2024"
function dateFromDay(year, dayOfYear) {
  return new Date(Date.UTC(year, 0, dayOfYear)).toLocaleDateString("en-CA", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
}

// Every stop within 3 m of this dot: repeat patches at the same spot are drawn on top of each other, so list them together.
function stackAt(d) {
  return dotsNear(d[0], d[1], 3).sort((a, b) => a[2] - b[2] || a[3] - b[3]);          // oldest first
}

// Keeps a pop-up clear of the search bar and the zoom buttons on top: if there is not enough room above the dot,
// the map slides a little so the whole pop-up fits. A very tall pop-up on a short map scrolls inside itself.
function popupFit() {
  const box = map.getContainer().getBoundingClientRect(), bar = $("map-search").getBoundingClientRect();
  const tip = $("report-banner");
  const clearTip = tip.hidden ? 0 : Math.round(tip.getBoundingClientRect().bottom - box.top) + 8;     // while the report tip is showing, pop-ups also stay below it
  const top = Math.max(76, Math.round(bar.bottom - box.top) + 12, clearTip);
  return { autoPanPaddingTopLeft: [12, top], autoPanPaddingBottomRight: [12, 12], maxHeight: Math.max(140, Math.round(box.height) - top - 70) };
}

function showDot(d) { openStopPopup(stackAt(d), d[1], d[0]); }

// stack: the stops at one spot, [lon, lat, year, day of year], oldest first. Also used to open a saved spot.
function openStopPopup(stack, lat, lon) {
  // build the popup with textContent, so nothing from the data is ever treated as HTML
  const box = el("div", "stop-popup");
  box.appendChild(el("strong", "", stack.length === 1 ? "Pothole patching stop" : stack.length + " patching stops at this spot"));
  stack.slice(0, 6).forEach(s => {                          // one line per stop, with the year's colour
    const line = el("p", "when");
    const swatch = el("span", "y");
    swatch.style.setProperty("--c", palette.year[s[2]]);
    line.append(swatch, document.createTextNode(dateFromDay(s[2], s[3])));
    box.appendChild(line);
  });
  if (stack.length > 6) box.appendChild(el("p", "", "and " + (stack.length - 6) + " more"));
  const keep = el("p", "keep");
  keep.appendChild(spotButton(stack));                         // a bookmark: keeps this spot in the Saved box
  box.appendChild(keep);
  const link = el("a", "", "About this data");
  link.href = SOURCE_URL;
  link.target = "_blank";
  link.rel = "noopener";
  const linkLine = el("p", "small");
  linkLine.appendChild(link);
  box.append(el("p", "small", "A City crew's mechanized patcher logged each stop. One stop can cover several potholes, and the point is placed on the nearest street."), linkLine);
  L.popup(Object.assign({ maxWidth: 260, offset: [0, -4] }, popupFit())).setLatLng([lat, lon]).setContent(box).openOn(map);
}

map.on("click", function (e) {
  if (plan.pick) { pickPoint(e.latlng); return; }       // picking a start or an end for the route: this click is for that
  if (report.mode) { placeReport(e.latlng); return; }  // reporting a pothole: this click is for that
  if (!ready) return;
  const mpp = metresPerPixel(e.latlng.lat);
  const dot = nearestDot(e.latlng, Math.max(state.size + 3, 10) * mpp);   // a dot first (only drawn at street level)
  if (dot) showDot(dot);
  const reach = clamp(PICK_PX * mpp, PICK_MIN_M, PICK_MAX_M);
  // far out, only blocks that are drawn can be picked; at street level every street can
  const hit = nearestStreet(e.latlng, reach, map.getZoom() < POINT_ZOOM);
  if (hit === null) {
    if (!dot) showNoStreet();
    return;
  }
  if (dot && state.street) {                               // a dot on the searched street: its pop-up opens and the whole street stays selected
    const owner = nearestStreet({ lat: dot[1], lng: dot[0] }, 60, false);   // the block that stop belongs to (the click may be nearer a cross street)
    if (state.street.ids.includes(hit) || (owner !== null && state.street.ids.includes(owner))) return;
  }
  if (dot) setTimeout(() => selectStreet(hit), 40);        // let the pop-up appear first, then update the numbers and charts
  else selectStreet(hit);
});

function highlight() {             // an orange line with a dark outline, under the dots: the picked block, or every block of the searched street
  pickedLayer.clearLayers();
  let path = null;
  if (state.pickedId !== null) path = latlngsOf(state.pickedId);
  else if (state.street) path = state.street.ids.map(latlngsOf);
  if (path === null) return;
  L.polyline(path, { pane: "picked", interactive: false, color: palette.halo, weight: 12, opacity: 0.9, lineCap: "round" }).addTo(pickedLayer);
  L.polyline(path, { pane: "picked", interactive: false, color: palette.pick, weight: 6, opacity: 1, lineCap: "round" }).addTo(pickedLayer);
}

async function selectStreet(id) {  // one block, picked by clicking the map
  state.pickedId = id;
  state.street = null;
  clearSearchBox();
  highlight();
  renderAll();                     // the numbers show at once; the name follows when the details file has loaded
  if (!info) {
    await infoPromise;
    if (state.pickedId === id) renderAll();
  }
}

function selectNamedStreet(item, keepView) { // a whole street, picked in the search bar. The Borough menu does not change. keepView: the map stays where it is.
  let lengthM = 0;
  const byYear = [0, 0, 0, 0, 0], withStops = [], box = [Infinity, Infinity, -Infinity, -Infinity];
  item.ids.forEach(id => {
    lengthM += info.streets[String(id)][infoFields.length_m] || 0;
    const perYear = totals.get(id);
    if (perYear) { withStops.push(id); perYear.forEach((n, slot) => { byYear[slot] += n; }); }
    const flat = shapes.get(id);
    for (let i = 0; i < flat.length; i += 2) {
      if (flat[i] < box[1]) box[1] = flat[i];
      if (flat[i] > box[3]) box[3] = flat[i];
      if (flat[i + 1] < box[0]) box[0] = flat[i + 1];
      if (flat[i + 1] > box[2]) box[2] = flat[i + 1];
    }
  });
  state.street = { name: item.name, boroughIndex: item.b, ids: item.ids, withStops: withStops, byYear: byYear, lengthM: lengthM, bounds: L.latLngBounds([[box[0], box[1]], [box[2], box[3]]]) };
  state.pickedId = null;
  map.closePopup();
  highlight();
  if (!keepView) {
    let view = state.street.bounds;
    if (state.borough !== null && index && item.b !== state.borough) {     // the street lies in another borough than the picked one: the map shows both, so the picked borough stays in the back with the street on top of it
      const b = index.byBorough[state.borough].box;
      view = L.latLngBounds([[Math.min(box[0], b[0]), Math.min(box[1], b[1])], [Math.max(box[2], b[2]), Math.max(box[3], b[3])]]);
    }
    map.fitBounds(view, { padding: [40, 40], maxZoom: 17 });
  }
  renderAll();
}

function showNoStreet() {
  state.pickedId = null;
  state.street = null;
  clearSearchBox();
  highlight();
  renderAll("No street within reach of that click. Click directly on a dark highlighted street line on the map.");
}

function fitBoroughs() {           // zoom to the picked borough, and to the compared one as well when there is one
  if (state.borough === null) { map.fitBounds(ISLAND); return; }
  const boxes = [index.byBorough[state.borough].box];
  if (state.compare !== null) boxes.push(index.byBorough[state.compare].box);
  const low = k => Math.min(...boxes.map(b => b[k])), high = k => Math.max(...boxes.map(b => b[k]));
  map.fitBounds(L.latLngBounds([[low(0), low(1)], [high(2), high(3)]]), { padding: [20, 20] });
}

function selectBorough(b, fromSearch) {   // the Borough menu or the search bar: null = the whole Island
  state.borough = b;
  state.pickedId = null;
  state.street = null;
  if (!fromSearch) clearSearchBox();
  highlight();
  map.closePopup();
  $("borough").value = b === null ? "" : String(b);
  fillCompareMenu();
  restyleStreets();
  fitBoroughs();
  renderAll();
}

function showWholeArea() {         // what the "Show whole area" button does: a full reset of the view
  state.pickedId = null;
  state.street = null;
  state.borough = null;
  state.compare = null;
  clearSearchBox();
  highlight();
  map.closePopup();
  $("borough").value = "";
  fillCompareMenu();
  restyleStreets();
  map.fitBounds(ISLAND);
  renderAll();
}

function clearSelection() {        // the "Clear" link in the Selected area box. With a street or block picked inside a picked borough, only the street or block goes and the borough stays (Clear again takes the borough). Otherwise the same reset as "Show whole area", except that the map stays where it is.
  const keepBorough = state.borough !== null && (state.pickedId !== null || state.street !== null);
  state.pickedId = null;
  state.street = null;
  if (!keepBorough) {
    state.borough = null;
    state.compare = null;
    $("borough").value = "";
  }
  clearSearchBox();
  highlight();
  map.closePopup();
  fillCompareMenu();
  restyleStreets();
  if (keepBorough && !boroughOnScreen()) fitBoroughs();     // the picked street was somewhere else: bring the borough back into the map window
  renderAll();
}
function boroughOnScreen() {       // does the picked borough show in the map window now (even partly)?
  const b = index.byBorough[state.borough].box, view = map.getBounds();
  return view.intersects(L.latLngBounds([[b[0], b[1]], [b[2], b[3]]]));
}

// ============================================================
// 8. THE NUMBERS: what is selected, and totals for it
// ============================================================
function scopeKind() { return state.pickedId !== null ? "block" : state.street ? "street" : state.borough !== null ? "borough" : "island"; }

function idsInScope() {            // the blocks (with stops) that the numbers and charts are about
  if (state.pickedId !== null) return [state.pickedId];
  if (state.street) return state.street.withStops;
  if (state.borough !== null && index) return index.byBorough[state.borough].withStops;
  return allIds;
}

function perYearInScope() {        // stops per year [2021, ..., 2025] for the selection (all years, switched on or not)
  if (state.pickedId !== null) return totals.get(state.pickedId) || [0, 0, 0, 0, 0];
  if (state.street) return state.street.byYear;
  if (state.borough !== null && index) return index.byBorough[state.borough].byYear;
  return islandByYear;
}

function streetFacts(id) {         // null until street_info.json has loaded
  if (!info) return null;
  const row = info.streets[String(id)];
  if (!row) return null;
  return {
    name: row[infoFields.name] || "Unnamed street",
    boroughIndex: row[infoFields.borough],
    borough: info.boroughs[row[infoFields.borough]],
    length: row[infoFields.length_m],
    pci: row[infoFields.pci],
    pciYear: row[infoFields.pci_year],
    iri: row[infoFields.iri]
  };
}

function scopeName() {
  const kind = scopeKind();
  if (kind === "block") { const facts = streetFacts(state.pickedId); return facts ? facts.name : "Street block " + state.pickedId; }
  if (kind === "street") return state.street.name;
  if (kind === "borough") return info.boroughs[state.borough];
  return "Whole Island";
}

function yearsLabel() {            // "2021 to 2025", "2022, 2024", "no year selected"
  const list = [...state.years].sort();
  if (list.length === 0) return "no year selected";
  if (list.length === 1) return String(list[0]);
  const run = list.every((y, i) => i === 0 || y === list[i - 1] + 1);
  return run ? list[0] + " to " + list[list.length - 1] : list.join(", ");
}
function totalInScope() {
  let total = 0;
  const perYear = perYearInScope();
  state.years.forEach(y => { total += perYear[y - YEARS[0]]; });
  return total;
}

function blocksPatched() {         // how many blocks in the selection have at least one stop in the years shown
  const ids = idsInScope();
  let count = 0;
  for (let i = 0; i < ids.length; i++) if (stopsFor(ids[i]) > 0) count++;
  return count;
}

// Stops per month for each year that is switched on, for the selection: { series: [{ year, values[12] }], totals[12] }
function monthlySeries() {
  const series = [...state.years].sort().map(y => ({ year: y, values: new Array(12).fill(0) }));
  const ids = idsInScope();
  for (let k = 0; k < ids.length; k++) {
    const months = monthly.get(ids[k]);
    if (!months) continue;
    for (let s = 0; s < series.length; s++) {
      const base = (series[s].year - YEARS[0]) * 12;
      const values = series[s].values;
      for (let m = 0; m < 12; m++) values[m] += months[base + m];
    }
  }
  const sums = new Array(12).fill(0);
  series.forEach(s => s.values.forEach((v, m) => { sums[m] += v; }));
  return { series: series, totals: sums };
}

// Streets ranked by stops (all blocks with the same name are added up). boroughIndex = null: the whole Island.
function rankStreets(boroughIndex) {
  const ids = boroughIndex === null ? allIds : index.byBorough[boroughIndex].withStops;
  const groups = new Map();
  for (let k = 0; k < ids.length; k++) {
    const n = stopsFor(ids[k]);
    if (n === 0) continue;
    const row = info.streets[String(ids[k])];
    const name = row && row[infoFields.name];
    if (!name || UNNAMED.test(name)) continue;               // blocks without a real name cannot be ranked
    let group = groups.get(name);
    if (!group) { group = { name: name, total: 0, boroughs: new Map() }; groups.set(name, group); }
    group.total += n;
    const b = row[infoFields.borough];
    group.boroughs.set(b, (group.boroughs.get(b) || 0) + n);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "fr-CA"));
}

// ============================================================
// 9. DRAWING THE NUMBERS: cards, side panel, monthly chart, busiest streets
// ============================================================
function renderAll(message) {
  renderPanel(message);
  renderMonthly();
  renderRank();
  renderCompare();
  queueLastSave();
}

function addLine(box, text, label, hot) {      // an optional label is shown in bold; the optional "hot" piece of the text (the real result) is shown in orange
  const p = el("p");
  if (label) p.appendChild(el("strong", "", label));
  const at = hot ? text.indexOf(hot) : -1;
  if (at < 0) {
    p.appendChild(document.createTextNode(text));
  } else {
    p.appendChild(document.createTextNode(text.slice(0, at)));
    p.appendChild(el("span", "hot", hot));
    p.appendChild(document.createTextNode(text.slice(at + hot.length)));
  }
  box.appendChild(p);
}

function drawYearBars(perYear) {   // one bar per year; years that are switched off are faded
  const box = $("panel-years");
  box.textContent = "";
  const biggest = Math.max(...perYear, 1);                  // at least 1, so we never divide by 0
  YEARS.forEach((y, slot) => {
    const row = el("div", "bar-row" + (state.years.has(y) ? "" : " off"));
    const track = el("span", "bar-track");
    const fill = el("span", "bar-fill");
    fill.style.width = (100 * perYear[slot] / biggest) + "%";
    fill.style.setProperty("--c", palette.year[y]);
    track.appendChild(fill);
    row.append(el("span", "bar-name", String(y)), track, el("span", "bar-num", fmt(perYear[slot])));
    box.appendChild(row);
  });
}

function renderPanel(message) {
  const kind = scopeKind();
  const picked = state.pickedId;
  const perYear = perYearInScope();
  const total = totalInScope();
  const facts = kind === "block" ? streetFacts(picked) : null;
  const years = yearsLabel();

  const street = kind === "street" ? state.street : null;
  $("panel-eyebrow").textContent = kind === "block" ? "Selected street block" : kind === "street" ? "Selected street" : kind === "borough" ? "Selected borough" : "Selected area";
  $("panel-title").textContent = scopeName();
  if (kind === "island") {
    $("panel-sub").textContent = "The 19 boroughs of the City of Montréal. Separate towns on the Island, such as Westmount, are not in the City's data.";
  } else if (kind === "borough") {
    const entry = index.byBorough[state.borough];
    $("panel-sub").textContent = "Borough of the City of Montréal | " + fmt(entry.ids.length) + " street blocks, " + fmt(Math.round(entry.lengthM / 1000)) + " km";
  } else if (street) {
    const size = street.lengthM >= 1000 ? (street.lengthM / 1000).toFixed(1) + " km" : Math.round(street.lengthM) + " m";
    $("panel-sub").textContent = boroughName(street.boroughIndex) + " | " + fmt(street.ids.length) + (street.ids.length === 1 ? " block, " : " blocks, ") + size;
  } else if (facts) {
    $("panel-sub").textContent = (facts.borough === "Other town" ? "A separate town on the Island" : facts.borough) + " | block of " + fmt(facts.length) + " m";
  } else {
    $("panel-sub").textContent = "Loading the street details...";
  }
  $("panel-big").textContent = ready ? fmt(total) : "...";     // "..." until the street files have loaded
  $("panel-big-label").textContent = "patch stops " + (kind === "block" ? "on this block" : kind === "street" ? "on this street" : kind === "borough" ? "on " + info.boroughs[state.borough] + " streets" : "on Island streets") + ", " + years;

  const msg = $("panel-msg");
  if (message) {
    msg.className = "msg alert";
    msg.textContent = message;
  } else if ((kind === "block" || kind === "street") && perYear.every(n => n === 0)) {
    msg.className = "msg";
    msg.textContent = "No patching stops were recorded on this " + (kind === "block" ? "block" : "street") + " from 2021 to 2025. The City's file only covers mechanized patching by its road service, not the boroughs' own repairs, so this does not mean the road is in good condition.";
  } else {
    msg.className = "msg";
    msg.textContent = "";
  }
  msg.hidden = !msg.textContent;

  drawYearBars(perYear);

  const box = $("panel-facts");
  box.textContent = "";
  if (kind === "borough" && state.years.size > 0) {
    const entry = index.byBorough[state.borough];
    if (entry.lengthM > 0) addLine(box, "About " + fmt(Math.round(total / (entry.lengthM / 1000))) + " stops per km of street, " + years + ".");
  }
  if (street) {
    if (street.lengthM > 0 && state.years.size > 0) {
      addLine(box, "About " + fmt(Math.round(total / (street.lengthM / 1000))) + " stops per km of street, " + years + ".");
    }
    let weighted = 0, surveyed = 0, blocks = 0;               // average PCI of the surveyed blocks, each counted by its length
    street.ids.forEach(id => {
      const row = info.streets[String(id)];
      if (row[infoFields.pci] !== null && row[infoFields.pci] !== undefined) { const len = row[infoFields.length_m] || 1; weighted += row[infoFields.pci] * len; surveyed += len; blocks++; }
    });
    if (blocks > 0) {
      const result = "PCI about " + Math.round(weighted / surveyed) + " out of 100 (average of " + blocks + (blocks === 1 ? " surveyed block" : " surveyed blocks") + ").";
      addLine(box, " " + result + " PCI means Pavement Condition Index: 100 is best, 0 is worst.", "Pavement condition:", result);
    }
    else addLine(box, "No pavement score for this street. The City surveyed local streets in 2022 and main roads in 2024.");
  }
  if (facts) {
    if (facts.length > 0 && state.years.size > 0) {
      addLine(box, "About " + fmt(Math.round(total / (facts.length / 1000))) + " stops per km of street, " + years + ".");
    }
    if (facts.pci !== null && facts.pci !== undefined) {
      const pciResult = "PCI " + facts.pci + " out of 100 (" + facts.pciYear + " survey).";
      addLine(box, " " + pciResult + " PCI means Pavement Condition Index: 100 is best, 0 is worst.", "Pavement condition:", pciResult);
      if (facts.iri !== null && facts.iri !== undefined) {
        const iriResult = facts.iri + " m/km.";
        addLine(box, " " + iriResult + " IRI means International Roughness Index: lower is smoother. Under 1.5 is good, 1.5 to 2.7 is acceptable, over 2.7 is rough (U.S. federal highway ranges).", "Roughness (IRI):", iriResult);
      }
    } else {
      addLine(box, "No pavement score for this block. The City surveyed local streets in 2022 and main roads in 2024.");
    }
  }

  // the links under the facts: the whole borough of a picked street (picking a street never changes the Borough menu by itself), and the two dashboards further down
  const more = $("panel-more");
  more.textContent = "";
  const linkBorough = street ? street.boroughIndex : facts ? facts.boroughIndex : null;
  if (linkBorough !== null && info.boroughs[linkBorough] !== "Other town" && state.borough !== linkBorough && index && index.byBorough[linkBorough].bounds) {
    const button = el("button", "linkbtn", "See the rest of " + info.boroughs[linkBorough]);
    button.type = "button";
    button.addEventListener("click", () => selectBorough(linkBorough));
    more.appendChild(button);
  }
  const dashText = "See monthly stats and street ranking" + (kind === "street" || kind === "block" ? ": " + scopeName() : kind === "borough" ? " for the selected borough" : "");     // for a picked street or block the link names it, for a borough it says "the selected borough" (the borough's name is already in the title), because both dashboards then show that street or borough
  const dash = el("button", "linkbtn", dashText);      // one link for both dashboards: they sit side by side under the map
  dash.type = "button";
  dash.id = "panel-dash";
  dash.addEventListener("click", scrollToDashboards);
  more.appendChild(dash);
  more.className = "panel-links" + (kind === "island" ? "" : " is-dotted");      // under a picked street, block or borough each link starts with an orange dot, so two links never read as one long line
  more.hidden = false;

  let note = "One stop can cover several potholes. Each stop is placed on the nearest street. Repairs the boroughs do themselves are not in the City's file.";
  if (kind === "island" && summary) {
    note += " " + fmt(summary.cleaning.not_matched) + " of " + fmt(summary.cleaning.rows_kept) +
      " stops were more than " + summary.cleaning.snap_limit_m + " m from any street, so they are left out.";
  }
  $("panel-note").textContent = note;
  updatePanelSave();                         // the Save button for a picked block or street
}

// ---------- monthly chart: one stacked bar per month, one colour per year ----------
const SVGNS = "http://www.w3.org/2000/svg";
function svg(tag, attrs, text) {
  const node = document.createElementNS(SVGNS, tag);
  for (const name in attrs) node.setAttribute(name, attrs[name]);
  if (text !== undefined) node.textContent = text;
  return node;
}

function niceScale(biggest) {      // a tidy top for the axis, with about four steps: 1, 2, 2.5, 5 or 10 times a power of ten
  if (biggest <= 0) return { max: 4, step: 1 };
  const raw = biggest / 4;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw);
  return { max: Math.ceil(biggest / step) * step, step: step };
}

function roundedTop(x, y, w, h, r) {   // a bar with rounded top corners (the data end), flat at the bottom
  r = Math.min(r, h, w / 2);
  return "M" + x + "," + (y + h) + " L" + x + "," + (y + r) + " Q" + x + "," + y + " " + (x + r) + "," + y +
    " L" + (x + w - r) + "," + y + " Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + " L" + (x + w) + "," + (y + h) + " Z";
}

function renderMonthly() {
  const { series, totals: byMonth } = monthlySeries();
  const box = $("monthly-chart");
  const table = $("monthly-table");
  const legendBox = $("monthly-legend");
  box.textContent = "";
  table.textContent = "";
  legendBox.textContent = "";
  $("monthly-sub").textContent = ready ? scopeName() + ", " + yearsLabel() : "";

  const grand = byMonth.reduce((a, b) => a + b, 0);
  if (!ready || grand === 0) {
    box.appendChild(el("p", "empty", !ready ? "Loading..." : state.years.size === 0 ? "Switch on at least one year to see the months." : "No patching stops in this selection."));
    return;
  }

  if (series.length > 1) {                                  // a legend whenever there is more than one colour
    series.forEach(s => {
      const item = el("span");
      const swatch = el("i");
      swatch.style.setProperty("--c", "var(--c" + s.year + ")");
      item.append(swatch, document.createTextNode(String(s.year)));
      legendBox.appendChild(item);
    });
  }

  const W = Math.max(280, box.clientWidth || 520), H = Math.max(240, box.clientHeight || 240);      // fills the space the card has (the cards on a row are always the same height)
  const m = { l: 46, r: 6, t: 20, b: 26 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const scale = niceScale(Math.max(...byMonth));
  const y = v => m.t + ph - (v / scale.max) * ph;
  const slot = pw / 12;
  const barW = Math.min(slot * 0.62, 36);
  const peak = byMonth.indexOf(Math.max(...byMonth));
  const initials = slot < 30;

  const chart = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img",
    "aria-label": "Stacked bar chart of patching stops by month. The peak month is " + MONTHS[peak] + " with " + fmt(byMonth[peak]) + " stops. A table with every number is available." });
  for (let v = 0; v <= scale.max + 0.001; v += scale.step) {
    chart.appendChild(svg("line", { class: "gridline", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }));
    chart.appendChild(svg("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, fmt(v)));
  }
  const hots = [];
  for (let k = 0; k < 12; k++) {
    const hot = svg("rect", { class: "hot", x: m.l + k * slot, y: m.t, width: slot, height: ph, rx: 6 });
    chart.appendChild(hot);
    hots.push(hot);
  }
  for (let k = 0; k < 12; k++) {
    const x = m.l + k * slot + (slot - barW) / 2;
    let base = 0;
    const filled = series.filter(s => s.values[k] > 0);
    filled.forEach((s, i) => {
      const h = (s.values[k] / scale.max) * ph;
      const top = y(base + s.values[k]);
      const style = "fill:var(--c" + s.year + ")";
      if (i === filled.length - 1 && h > 4) chart.appendChild(svg("path", { class: "seg", d: roundedTop(x, top, barW, h, 4), style: style }));
      else chart.appendChild(svg("rect", { class: "seg", x: x, y: top, width: barW, height: h, style: style }));
      base += s.values[k];
    });
    chart.appendChild(svg("text", { x: m.l + k * slot + slot / 2, y: H - 8, "text-anchor": "middle" }, initials ? MONTHS[k][0] : MONTHS[k].slice(0, 3)));
  }
  chart.appendChild(svg("text", { class: "peak", x: m.l + peak * slot + slot / 2, y: y(byMonth[peak]) - 6, "text-anchor": "middle" }, fmt(byMonth[peak])));

  const tip = el("div", "tip");
  tip.hidden = true;
  const showTip = k => {
    hots.forEach((h, i) => h.classList.toggle("on", i === k));
    tip.textContent = "";
    tip.appendChild(el("strong", "", MONTHS[k]));
    [...series].reverse().forEach(s => {
      const row = el("div", "r");
      const swatch = el("i");
      swatch.style.setProperty("--c", "var(--c" + s.year + ")");
      row.append(swatch, document.createTextNode(String(s.year)), el("b", "", fmt(s.values[k])));
      tip.appendChild(row);
    });
    const sum = el("div", "t");
    sum.append(document.createTextNode("Total"), el("b", "", fmt(byMonth[k])));
    tip.appendChild(sum);
    tip.hidden = false;
    const centre = m.l + k * slot + slot / 2;
    tip.style.left = clamp(centre - tip.offsetWidth / 2, 0, W - tip.offsetWidth) + "px";
    tip.style.top = clamp(y(byMonth[k]) - tip.offsetHeight - 10, 0, 80) + "px";
  };
  const hideTip = () => { tip.hidden = true; hots.forEach(h => h.classList.remove("on")); };
  for (let k = 0; k < 12; k++) {                            // a wide invisible target per month, bigger than the bar
    const hit = svg("rect", { class: "hit", x: m.l + k * slot, y: m.t, width: slot, height: ph });
    hit.addEventListener("pointerenter", () => showTip(k));
    hit.addEventListener("pointerdown", () => showTip(k));  // taps on a phone
    hit.addEventListener("pointerleave", hideTip);
    chart.appendChild(hit);
  }
  box.append(chart, tip);
  lastSize = { w: box.clientWidth, h: box.clientHeight };

  // the same numbers as a table
  const grid = el("table");
  const head = el("tr");
  head.appendChild(el("th", "", "Month"));
  series.forEach(s => head.appendChild(el("th", "", String(s.year))));
  if (series.length > 1) head.appendChild(el("th", "", "Total"));
  grid.appendChild(head);
  for (let k = 0; k < 12; k++) {
    const row = el("tr");
    row.appendChild(el("td", "", MONTHS[k]));
    series.forEach(s => row.appendChild(el("td", "", fmt(s.values[k]))));
    if (series.length > 1) row.appendChild(el("td", "", fmt(byMonth[k])));
    grid.appendChild(row);
  }
  table.appendChild(grid);
}

// ---------- busiest streets ----------
function renderRank() {
  const list = $("rank-list");
  list.textContent = "";
  $("rank-see-map").hidden = scopeKind() === "island" || scopeKind() === "borough";      // "Show on map" is there while a street or a block is picked; with the whole Island or a borough alone the line under the list ("Click a street on the map...") already points to the map
  const sub = $("rank-sub");
  if (!ready || !info || !index) {
    sub.textContent = "Top " + TOP_STREETS + " streets";
    list.appendChild(el("p", "empty", "Loading street names..."));
    return;
  }
  if (state.years.size === 0) {
    sub.textContent = "";
    list.appendChild(el("p", "empty", "Switch on at least one year to see the streets."));
    return;
  }

  const kind = scopeKind();
  let boroughIndex = null, mine = null;
  if (kind === "borough") boroughIndex = state.borough;
  if (kind === "block") {
    const facts = streetFacts(state.pickedId);
    if (facts) { boroughIndex = facts.boroughIndex; mine = (facts.name === "Unnamed street" || UNNAMED.test(facts.name)) ? null : facts.name; }
  }
  if (kind === "street") { boroughIndex = state.street.boroughIndex; mine = state.street.name; }
  const ranked = rankStreets(boroughIndex);
  const where = boroughIndex === null ? "Whole Island" : boroughName(boroughIndex);
  if (ranked.length === 0) {
    sub.textContent = where + ", " + yearsLabel();
    list.appendChild(el("p", "empty", "No patching stops in this selection."));
    return;
  }

  const myRank = mine === null ? -1 : ranked.findIndex(g => g.name === mine);
  const shown = Math.min(TOP_STREETS, ranked.length);
  sub.textContent = "Top " + shown + " streets in " + where + ", " + yearsLabel() + ". Every block of a street is added up." +
    (myRank >= 0 ? " " + mine + " ranks #" + (myRank + 1) + " of " + fmt(ranked.length) + "." : "");

  const biggest = ranked[0].total;
  const buildRow = (g, rank) => {
    const row = el("div", "rank-row" + (g.name === mine ? " me" : ""));
    row.title = g.name + ": " + fmt(g.total) + " stops";
    const name = el("div", "rank-name");
    name.appendChild(el("span", "rn", g.name));
    if (boroughIndex === null) {                            // across the Island, say where the street is (its busiest borough)
      const top = [...g.boroughs.entries()].sort((p, q) => q[1] - p[1]);
      const label = boroughName(top[0][0]) + (top.length > 1 ? " and " + (top.length - 1) + " more" : "");
      name.appendChild(el("span", "rb", label));
    } else if (g.name === mine) {
      name.appendChild(el("span", "rb", "Your street: #" + rank));
    }
    const track = el("div", "rank-track");
    const fill = el("span", "rank-fill");
    fill.style.width = (100 * g.total / biggest) + "%";
    track.appendChild(fill);
    row.append(name, track, el("div", "rank-num", fmt(g.total)));
    return row;
  };
  ranked.slice(0, TOP_STREETS).forEach((g, i) => list.appendChild(buildRow(g, i + 1)));   // the top 5 always stay, even with a street picked

  // under the top 5 there is always a slot of the same height, so the card never changes size when a street is picked
  const slot = el("div", "rank-slot");
  if (myRank >= TOP_STREETS) {                              // the picked street is not in the top 5: show it below, after a gap
    slot.appendChild(el("p", "rank-gap", "..."));
    slot.appendChild(buildRow(ranked[myRank], myRank + 1));
  } else if (myRank >= 0) {                                 // it is one of the five: it is highlighted in place
    slot.appendChild(el("p", "rank-note", mine + " is one of these five (highlighted)."));
  } else if (kind === "street") {
    slot.appendChild(el("p", "rank-note", "This street has no patching stops in the years shown, so it is not ranked."));
  } else if (kind === "block") {
    slot.appendChild(el("p", "rank-note", "This block has no street name in the City's file, so it cannot be ranked."));
  } else {
    const note = el("p", "rank-note"), link = el("button", "rank-link", "Click a street on the map to see where it ranks here.");
    link.type = "button";
    link.addEventListener("click", scrollToMap);          // the line itself takes the reader up to the map (the map's view stays as it is)
    note.appendChild(link);
    slot.appendChild(note);
  }
  list.appendChild(slot);
}

// ============================================================
// 10. BUTTONS AND SLIDERS
// ============================================================
function update() {                // something about the years or the style changed: redraw everything that depends on it
  if (ready) restyleStreets();
  refreshDots();
  renderAll();
  routeYearsChanged();           // the route cards follow the years too
}

function buildChips() {            // one button per year
  const bar = $("chips");
  YEARS.forEach(y => {
    const chip = el("button", "chip");
    chip.type = "button";
    chip.dataset.year = y;
    chip.setAttribute("aria-pressed", String(state.years.has(y)));
    chip.append(el("span", "dot"), document.createTextNode(String(y)));
    chip.addEventListener("click", () => {
      const on = chip.getAttribute("aria-pressed") === "true";
      chip.setAttribute("aria-pressed", String(!on));
      if (on) state.years.delete(y); else state.years.add(y);
      update();
    });
    bar.appendChild(chip);
  });
}

$("btn-all-years").addEventListener("click", () => {      // years only: the map does not move
  state.years = new Set(YEARS);
  document.querySelectorAll(".chip").forEach(c => c.setAttribute("aria-pressed", "true"));
  update();
});
$("btn-whole-area").addEventListener("click", showWholeArea);
$("borough").addEventListener("change", e => selectBorough(e.target.value === "" ? null : Number(e.target.value)));
$("compare").addEventListener("change", e => {
  state.compare = e.target.value === "" ? null : Number(e.target.value);
  queueLastSave();
  restyleStreets();                // the compared borough turns bright (or faint again)
  fitBoroughs();                   // and the map shows both
  renderCompare();
});
$("theme-toggle").addEventListener("click", () => {
  applyTheme(state.theme === "dark" ? "light" : "dark");
  saveSettings();                  // only a choice the reader made is saved, not the automatic first guess
});
$("monthly-toggle").addEventListener("click", () => {
  const showTable = $("monthly-toggle").getAttribute("aria-pressed") !== "true";
  $("monthly-toggle").setAttribute("aria-pressed", String(showTable));
  $("monthly-toggle").textContent = showTable ? "Show as chart" : "Show as table";
  $("monthly-chart").hidden = showTable;
  $("monthly-legend").hidden = showTable;
  $("monthly-table").hidden = !showTable;
  if (!showTable) renderMonthly();                        // the chart was hidden, so it could not measure its width
  queueLastSave();
});

function setupSliders() {
  const size = $("size"), opacity = $("opacity");
  size.value = state.size;
  opacity.value = state.opacity;
  $("size-out").textContent = state.size + " px";
  $("opacity-out").textContent = state.opacity + "%";
  size.addEventListener("input", () => {
    state.size = Number(size.value);
    $("size-out").textContent = state.size + " px";
    saveSettings();
    dotsOverlay.queue();
  });
  opacity.addEventListener("input", () => {
    state.opacity = Number(opacity.value);
    $("opacity-out").textContent = state.opacity + "%";
    saveSettings();
    dotsOverlay.queue();
  });
}

map.on("zoomend", () => {          // the canvases redraw themselves; this checks the dot files and the sliders for the new zoom
  updateZoomState();
  ensureDots();
});

// The monthly chart is drawn to fit the space its card gives it, so draw it again when that space changes
// (the window is resized, or the street list beside it gets taller or shorter).
let resizeTimer = null, lastSize = { w: 0, h: 0 };
function redrawChartIfResized() {
  const box = $("monthly-chart");
  if (box.hidden || !box.clientWidth) return;
  if (Math.abs(box.clientWidth - lastSize.w) > 6 || Math.abs(box.clientHeight - lastSize.h) > 6) renderMonthly();
}
if (window.ResizeObserver) {
  new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(redrawChartIfResized, 60); }).observe($("monthly-chart"));
} else {
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(redrawChartIfResized, 150); });
}

// ============================================================
// 11. PLAN A ROUTE: a start, an end and a way to travel. Two routes are drawn and the patch stops along each are counted.
// ============================================================
// A stop counts as "along the route" when it is this close to the route's line. The City's stops sit right on the City's street lines
// (half within 0.24 m, none over 1.3 m), so this only has to cover the gap between the route's line (OpenStreetMap) and the City's line.
// Counts on three busy blocks: 10 m = 5,282, 15 m = 5,473, 20 m = 5,568. The page text under the cards follows this number.
const ROUTE_NEAR_M = 15;
const ROUTE_LOWER_SHARE = 0.95;             // Route B is only called "lower" when it has at most 95% of Route A's stops (5% fewer) and fewer stops per km
const ROUTE_EXTRA_MS = 7000;               // the second try, made only to look for another way, gives up sooner
const ROUTE_SAME_M = 20;                   // a route that stays within this many metres of another one for almost all of its length is the same route
const ROUTE_SAME_SHARE = 0.95;
const ROUTE_MIN_MAP = 160;                 // on a short screen the route cards come first, but at least this many pixels of the map stay in view
const ROUTE_MAX_KM = 60;                   // this planner is for trips on and around the Island
const ROUTE_TIMEOUT_MS = 12000;            // how long one service gets to answer before the next one is tried
const GEOCODE_GAP_MS = 1100;               // Nominatim (the address search) asks for at most one search per second
const AREA = { south: 45.30, north: 45.85, west: -74.15, east: -73.30 };   // places outside this box are not offered
const MODE_WORDS = { car: "by car", bike: "by bike", foot: "on foot" };
const M_LAT = 111320;                                          // metres in one degree of latitude
const M_LON = 111320 * Math.cos(45.55 * Math.PI / 180);        // metres in one degree of longitude at Montréal's latitude

// Free routing services, tried in this order. If one is down or too slow, the next one is asked.
// OSRM wants longitude first; Valhalla wants named lat and lon. Both can send a second and third route ("alternatives").
const VALHALLA = "https://valhalla1.openstreetmap.de/route?json=";
const ROUTERS = {
  car: [
    { name: "OSRM", kind: "osrm", base: "https://routing.openstreetmap.de/routed-car/route/v1/driving" },
    { name: "OSRM demo server", kind: "osrm", base: "https://router.project-osrm.org/route/v1/driving" },
    { name: "Valhalla", kind: "valhalla", costing: "auto" }
  ],
  bike: [
    { name: "OSRM", kind: "osrm", base: "https://routing.openstreetmap.de/routed-bike/route/v1/driving" },
    { name: "Valhalla", kind: "valhalla", costing: "bicycle" }
  ],
  foot: [
    { name: "OSRM", kind: "osrm", base: "https://routing.openstreetmap.de/routed-foot/route/v1/driving" },
    { name: "Valhalla", kind: "valhalla", costing: "pedestrian" }
  ]
};

// What the reader has set up in the route box.
//   ends: the start and the end once they are found (text typed, place found, other matches, or a pin dropped on the map)
//   result: the routes on show, or null.  pick: "from" or "to" while the reader is clicking the map for a place.
const plan = { ends: { from: null, to: null }, mode: "car", result: null, pick: null, token: 0, lastSearch: 0, gap: GEOCODE_GAP_MS, rerun: null };

class RouteError extends Error {
  constructor(kind, detail) { super(kind); this.kind = kind; this.detail = detail; }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function inArea(lat, lon) { return lat >= AREA.south && lat <= AREA.north && lon >= AREA.west && lon <= AREA.east; }
function metresBetween(a, b) { return Math.hypot((a.lon - b.lon) * M_LON, (a.lat - b.lat) * M_LAT); }

async function fetchJsonFrom(url, ms) {      // like getJson, but gives up after ms milliseconds
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    const response = await fetch(url, { signal: stop.signal });
    if (!response.ok) { const err = new Error("HTTP " + response.status); err.status = response.status; throw err; }
    return await response.json();
  } finally { clearTimeout(timer); }
}

// ---------- words on the page ----------
function minutesText(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min";
}
function lengthText(metres) { return metres < 1000 ? Math.round(metres) + " m" : (metres / 1000).toFixed(1) + " km"; }

function say(text, isError) {                // the line of news under the buttons (also read out by screen readers)
  const box = $("route-msg");
  box.hidden = !text;
  box.textContent = text || "";
  box.className = isError ? "msg alert" : "msg";
  $("route-live").textContent = text || "";
}
function setBusy(on, text) {
  $("route-go").disabled = on;
  $("route-go").textContent = on ? "Working..." : "Find routes";
  $("route-form").setAttribute("aria-busy", String(on));
  if (on && text) say(text);
}
function routeErrorText(err) {
  switch (err.kind) {
    case "notfound": return "No match for the " + (err.detail === "from" ? "start" : "end") + " in the Montréal area. Try a street number or a well-known name, or use the pin button to pick it on the map.";
    case "geocoder": return "The address search did not answer. Wait a moment and try again, or use the pin buttons to pick the places on the map.";
    case "same": return "The start and the end are the same place.";
    case "far": return "That trip is longer than " + ROUTE_MAX_KM + " km. This planner is made for trips on and around the Island.";
    case "noroute": return "No route " + MODE_WORDS[plan.mode] + " was found between these two places. Try spots closer to a street.";
    case "down": return "No routing service answered. Check your connection and try again in a minute.";
    default: return null;
  }
}

// ---------- 1. finding a place from the words the reader typed ----------
function shortLabel(display) {               // "1455, Boulevard De Maisonneuve Ouest, Quartier ..., Canada" -> "1455 Boulevard De Maisonneuve Ouest, Quartier ..."
  const parts = String(display).split(", ");
  if (parts.length > 1 && /^\d+[A-Za-z]?$/.test(parts[0])) parts.splice(0, 2, parts[0] + " " + parts[1]);
  return parts.slice(0, 3).join(", ");
}
function fromNominatim(rows) {
  return (Array.isArray(rows) ? rows : []).map(r => ({ lat: Number(r.lat), lon: Number(r.lon), label: shortLabel(r.display_name || r.name || ""), full: r.display_name || "" }));
}
function fromPhoton(json) {
  const out = [];
  ((json && json.features) || []).forEach(f => {
    const c = f.geometry && f.geometry.coordinates, p = f.properties || {};
    if (!c) return;
    const street = p.street ? (p.housenumber ? p.housenumber + " " : "") + p.street : "";
    const parts = [p.name, street, p.city || p.district || p.locality].filter((t, i, all) => t && all.indexOf(t) === i);
    out.push({ lat: Number(c[1]), lon: Number(c[0]), label: parts.join(", ") || "Place", full: parts.join(", ") });
  });
  return out;
}
function cleanPlaces(list) {                 // only places inside the Montréal area, no repeats, at most five
  const seen = new Set(), out = [];
  list.forEach(p => {
    if (!isFinite(p.lat) || !isFinite(p.lon) || !inArea(p.lat, p.lon)) return;
    const key = p.label + "|" + p.lat.toFixed(4) + "|" + p.lon.toFixed(4);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p);
  });
  return out.slice(0, 5);
}

// Nominatim first (OpenStreetMap's own address search), Photon if Nominatim does not answer or finds nothing.
// A search only runs when the reader presses the button, never while typing, as the services ask.
async function geocode(text) {
  const typed = text.match(/^\s*(-?\d{1,3}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*$/);     // "45.4972, -73.5788" is taken as it is
  if (typed) {
    const lat = Number(typed[1]), lon = Number(typed[2]);
    return inArea(lat, lon) ? [{ lat: lat, lon: lon, label: "Point " + lat.toFixed(5) + ", " + lon.toFixed(5), full: "" }] : [];
  }
  const box = [AREA.west, AREA.north, AREA.east, AREA.south].join(",");
  let answered = 0;
  try {
    const wait = plan.lastSearch + plan.gap - Date.now();
    if (wait > 0) await sleep(wait);
    plan.lastSearch = Date.now();
    const rows = await fetchJsonFrom("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=ca&bounded=1&viewbox=" + box + "&q=" + encodeURIComponent(text), 10000);
    answered++;
    const found = cleanPlaces(fromNominatim(rows));
    if (found.length > 0) return found;
  } catch (err) { console.warn("Nominatim did not answer.", err); }
  try {
    const json = await fetchJsonFrom("https://photon.komoot.io/api/?limit=5&lat=45.5&lon=-73.6&bbox=" + [AREA.west, AREA.south, AREA.east, AREA.north].join(",") + "&q=" + encodeURIComponent(text), 10000);
    answered++;
    return cleanPlaces(fromPhoton(json));
  } catch (err) { console.warn("Photon did not answer.", err); }
  if (answered === 0) throw new RouteError("geocoder");
  return [];
}

// ---------- 2. asking a routing service for the routes ----------
function decodePolyline(text, precision) {   // Valhalla sends a route's shape as one compact piece of text; this turns it back into [lat, lon] pairs
  const factor = Math.pow(10, precision), out = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let result = 0, shift = 0, b;
    do { b = text.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < text.length);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (i < text.length) {
    lat += next();
    lon += next();
    out.push([lat / factor, lon / factor]);
  }
  return out;
}
function osrmRoutes(json) {
  if (!json || json.code === "NoRoute") throw new RouteError("noroute");
  if (json.code !== "Ok" || !json.routes) return [];
  return json.routes.map(r => ({ coords: r.geometry.coordinates.map(c => [c[1], c[0]]), dist: r.distance, dur: r.duration, counts: {} }));
}
function valhallaRoutes(json) {
  const trips = [json && json.trip].concat(((json && json.alternates) || []).map(a => a.trip)).filter(t => t && t.legs && t.legs.length > 0);
  return trips.map(t => ({ coords: decodePolyline(t.legs[0].shape, 6), dist: t.summary.length * 1000, dur: t.summary.time, counts: {} }));
}
async function callRouter(svc, a, b, ms) {
  if (svc.kind === "osrm") {
    const url = more => svc.base + "/" + a.lon + "," + a.lat + ";" + b.lon + "," + b.lat + "?overview=full&geometries=geojson&steps=false&alternatives=" + more;
    let json;
    try { json = await fetchJsonFrom(url(3), ms); }
    catch (err) { if (err.status === 400) json = await fetchJsonFrom(url("true"), ms); else throw err; }   // an older server may not know "3 routes"
    return osrmRoutes(json);
  }
  const url = extra => VALHALLA + encodeURIComponent(JSON.stringify(Object.assign({ locations: [{ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }], costing: svc.costing }, extra)));
  let json;
  try { json = await fetchJsonFrom(url({ alternates: 2 }), ms); }
  catch (err) { if (err.status === 400) json = await fetchJsonFrom(url({}), ms); else throw err; }
  return valhallaRoutes(json);
}
function followsRoute(r, other) {            // true when almost all of route r runs along the route "other" (within ROUTE_SAME_M)
  const n = other.coords.length, ox = new Float64Array(n), oy = new Float64Array(n);
  for (let i = 0; i < n; i++) { ox[i] = other.coords[i][1] * M_LON; oy[i] = other.coords[i][0] * M_LAT; }
  const step = Math.max(40, r.dist / 300);   // a test point about every 40 m (never more than about 300 in all)
  const test = [];
  let last = null, run = 0;
  r.coords.forEach((c, i) => {
    const x = c[1] * M_LON, y = c[0] * M_LAT;
    if (last) run += Math.hypot(x - last[0], y - last[1]);
    last = [x, y];
    if (i === 0 || i === r.coords.length - 1 || run >= step) { test.push(last); run = 0; }
  });
  const allowedFar = Math.floor(test.length * (1 - ROUTE_SAME_SHARE));
  let far = 0;
  for (const p of test) {
    let best = Infinity;
    for (let i = 0; i + 1 < n && best > ROUTE_SAME_M; i++) best = Math.min(best, distToPiece(ox[i] - p[0], oy[i] - p[1], ox[i + 1] - p[0], oy[i + 1] - p[1]));
    if (best > ROUTE_SAME_M && ++far > allowedFar) return false;
  }
  return true;
}
function distinctRoutes(list) {              // routes that really are another way, in the order given
  const kept = [];
  list.forEach(r => { if (!kept.some(k => followsRoute(r, k))) kept.push(r); });
  return kept;
}
// The first service that answers gives the routes. When it offers only one, the next kind of service is asked too, because
// services differ in how willing they are to offer another way. Its routes replace the single one only if there really is a
// different way among them, so the times in the cards always come from one service and can be compared.
async function getRoutes(a, b, mode, onMore) {
  let why = "down", single = null;
  const done = [];                           // the kinds of service that answered (a second server of the same kind would only repeat the answer)
  for (const svc of ROUTERS[mode]) {
    if (single && done.includes(svc.kind)) continue;
    try {
      if (single && onMore) onMore();
      const routes = await callRouter(svc, a, b, single ? ROUTE_EXTRA_MS : ROUTE_TIMEOUT_MS);
      let unique = [];
      routes.forEach(r => { if (!unique.some(u => Math.abs(u.dist - r.dist) < 1 && Math.abs(u.dur - r.dur) < 1)) unique.push(r); });   // the same route twice is shown once
      if (single) unique = distinctRoutes(unique);
      if (unique.length > 0) done.push(svc.kind);
      if (unique.length >= 2) return { routes: unique.slice(0, 3), via: svc.name };
      if (unique.length === 1 && !single) single = { routes: unique, via: svc.name };
    } catch (err) {
      console.warn(svc.name + " did not give a route.", err);
      if (!single && (err.kind === "noroute" || err.status === 400)) why = "noroute";      // the service answered, but it has no route between these spots
    }
  }
  if (single) return single;
  throw new RouteError(why);
}

// ---------- 3. counting the patch stops along a route ----------
// Each piece of the route is filed in the same small grid squares the stops use, so a stop is only compared with the few pieces near it.
function prepareRoute(r) {
  const n = r.coords.length, x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = r.coords[i][1] * M_LON; y[i] = r.coords[i][0] * M_LAT; }
  const cells = new Map();
  const dLon = ROUTE_NEAR_M / M_LON, dLat = ROUTE_NEAR_M / M_LAT;
  for (let i = 0; i + 1 < n; i++) {
    const a = r.coords[i], b = r.coords[i + 1];
    const x0 = Math.floor((Math.min(a[1], b[1]) - dLon) / CELL), x1 = Math.floor((Math.max(a[1], b[1]) + dLon) / CELL);
    const y0 = Math.floor((Math.min(a[0], b[0]) - dLat) / CELL), y1 = Math.floor((Math.max(a[0], b[0]) + dLat) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const key = cellKey(ix, iy), list = cells.get(key);
        if (list) list.push(i); else cells.set(key, [i]);
      }
    }
  }
  r.x = x; r.y = y; r.cells = cells;
}
function countAlong(r, year) {               // how many of that year's stops lie within ROUTE_NEAR_M of the route
  const p = pointData[year];
  if (!p) return null;
  if (!r.cells) prepareRoute(r);
  let total = 0;
  r.cells.forEach((pieces, key) => {
    const here = p.cells.get(key);
    if (!here) return;
    for (let k = 0; k < here.length; k++) {
      const i = here[k], px = p.lon[i] * M_LON, py = p.lat[i] * M_LAT;
      for (let j = 0; j < pieces.length; j++) {
        const s = pieces[j];
        if (distToPiece(r.x[s] - px, r.y[s] - py, r.x[s + 1] - px, r.y[s + 1] - py) <= ROUTE_NEAR_M) { total++; break; }
      }
    }
  });
  return total;
}
function countRoutes(routes) {               // count every route for every year that is switched on and loaded
  [...state.years].forEach(y => {
    if (!pointData[y]) return;
    routes.forEach(r => { if (r.counts[y] === undefined) r.counts[y] = countAlong(r, y); });
  });
}
function perKmRoute(x) { return x.toLocaleString("en-CA", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }   // 1,079.0 and 16.5
function routeStops(r) {                     // the numbers one route card shows, for the years switched on right now
  const per = [];
  let total = 0, waiting = false;
  [...state.years].sort().forEach(y => {
    if (r.counts[y] !== undefined) { per.push([y, r.counts[y]]); total += r.counts[y]; }
    else if (!failed.has(y)) waiting = true;
  });
  const km = r.dist / 1000;
  return { per: per, total: total, perKm: km > 0 ? total / km : 0, waiting: waiting };
}
function routeYearsChanged() {               // a year was switched on or off: the cards follow
  const res = plan.result;
  if (!res) return;
  renderRoute();
  const need = [...state.years].filter(y => res.shown.some(r => r.counts[y] === undefined) && !failed.has(y));
  if (need.length === 0) return;
  Promise.all(need.map(loadYear)).then(() => {
    if (plan.result !== res) return;         // the reader cleared the route or planned a new one meanwhile
    countRoutes(res.shown);
    renderRoute();
  });
}

// ---------- 4. drawing: the lines, the start dot, the end pin and the two cards ----------
const dotIcon = L.divIcon({ className: "route-dot", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] });
const pinIcon = L.divIcon({
  className: "route-pin", iconSize: [30, 40], iconAnchor: [15, 38],
  html: '<svg viewBox="0 0 30 40" aria-hidden="true"><path d="M15 38S3 25 3 14.5a12 12 0 0 1 24 0C27 25 15 38 15 38z" fill="#14110F" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><circle cx="15" cy="14.5" r="4.6" fill="#fff"/></svg>'
});

function drawRoute() {                       // best route = solid orange line, second route = dashed orange line (both with a dark edge)
  routeLayer.clearLayers();
  const res = plan.result;
  if (!res) return;
  for (let i = res.shown.length - 1; i >= 0; i--) {     // the dashed one first, so the solid one lies on top where they overlap
    const dashed = i === 1;
    const common = { pane: "route", interactive: false, lineJoin: "round", lineCap: dashed ? "butt" : "round", dashArray: dashed ? "12 10" : null };
    L.polyline(res.shown[i].coords, Object.assign({ color: palette.halo, weight: 11, opacity: 0.9 }, common)).addTo(routeLayer);
    L.polyline(res.shown[i].coords, Object.assign({ color: palette.pick, weight: 6, opacity: 1 }, common)).addTo(routeLayer);
  }
}
function drawPins() {                        // a black dot at the start and a black pin at the end
  pinLayer.clearLayers();
  let from = plan.ends.from, to = plan.ends.to;
  const res = plan.result;
  if (res) {                                 // once there is a route, the dot and pin sit where the line really starts and stops
    const c = res.shown[0].coords;
    from = { lat: c[0][0], lon: c[0][1] };
    to = { lat: c[c.length - 1][0], lon: c[c.length - 1][1] };
  }
  if (from) L.marker([from.lat, from.lon], { icon: dotIcon, interactive: false, keyboard: false }).addTo(pinLayer);
  if (to) L.marker([to.lat, to.lon], { icon: pinIcon, interactive: false, keyboard: false, zIndexOffset: 200 }).addTo(pinLayer);
}
function fitRoute(scrolledOff) {             // zoom to both routes. scrolledOff = how many pixels of the map's top are scrolled out of sight
  const res = plan.result;
  if (!res) return;
  const all = [];
  res.shown.forEach(r => r.coords.forEach(c => all.push(c)));
  // under the search bar when the top of the map is on screen; otherwise clear of the part that is scrolled away
  const top = scrolledOff > 0 ? scrolledOff + 24 : 80;
  map.fitBounds(L.latLngBounds(all), { paddingTopLeft: [40, top], paddingBottomRight: [40, 40], maxZoom: 17 });
}
function showMapInView() {                   // the "Show on map" link in the Explore card: the whole map window on screen, and the map on the picked borough
  // the picked borough (and the compared one) fill the map, as when they were picked; with nothing picked, the whole Island.
  // A street or block picked without a borough keeps its own view, so the link only brings the map on screen.
  if (state.borough !== null || (state.street === null && state.pickedId === null)) fitBoroughs();
  scrollToMap();
}
function scrollToMap() {                     // scroll so the whole map window is on screen (centred when it is shorter than the screen)
  const box = $("map").parentElement.getBoundingClientRect();
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const spare = window.innerHeight - box.height;                       // room left over when the map is shorter than the screen: half above, half below
  const y = Math.max(0, box.top + window.scrollY - (spare > 0 ? spare / 2 : 8));
  window.scrollTo({ top: y, behavior: motion });
}
function scrollToDashboards() {              // the "See monthly stats and street ranking" link: the heading of the two dashboards at the top of the screen, and the keyboard focus there too
  const box = document.querySelector(".glance");
  if (!box) return;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  box.scrollIntoView({ behavior: motion, block: "start" });
  const head = $("glance-h");
  head.tabIndex = -1;
  head.focus({ preventScroll: true });
}
function showRouteInView() {                 // a route was found: the lower part of the map (with the whole route) and the route cards on screen together
  const res = plan.result;
  if (!res) return;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  if (window.matchMedia("(max-width: 1000px)").matches) {    // a phone: the cards are far below the map, so show the map; the button on the map jumps down to the numbers
    fitRoute(0);
    $("map").scrollIntoView({ behavior: motion, block: "center" });
    return;
  }
  const now = window.scrollY, m = $("map").getBoundingClientRect(), c = $("route-cards").getBoundingClientRect();
  const mapTop = m.top + now, mapBottom = m.bottom + now, cardsBottom = c.bottom + now;   // c = the two route cards (not the notes under them)
  const furthest = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const y = Math.min(furthest, Math.max(0, Math.min(cardsBottom + 16 - window.innerHeight, mapBottom - ROUTE_MIN_MAP)));   // the route cards end at the bottom of the screen, but keep some map above them
  window.scrollTo({ top: y, behavior: motion });
  fitRoute(Math.max(0, Math.round(y - mapTop)));            // the part of the map above the top of the screen cannot show the route
}

function routeKey(dashed) {                  // a short sample of the line, drawn like the one on the map: orange, dark edge, solid or dashed
  const key = svg("svg", { "class": "rc-key", viewBox: "0 0 38 14", "aria-hidden": "true" });
  const x1 = dashed ? 2 : 7, x2 = dashed ? 36 : 31;
  const style = dashed ? { "stroke-dasharray": "8 5", "stroke-linecap": "butt" } : { "stroke-linecap": "round" };
  key.appendChild(svg("line", Object.assign({ x1: x1, y1: 7, x2: x2, y2: 7, "stroke-width": 12, style: "stroke:var(--text)" }, style)));
  key.appendChild(svg("line", Object.assign({ x1: x1, y1: 7, x2: x2, y2: 7, "stroke-width": 7, style: "stroke:var(--pick)" }, style)));
  return key;
}
function routeTitle(res, i) {                // the bold words under the route name
  if (i === 0) return "Fastest route";
  const a = routeStops(res.shown[0]), b = routeStops(res.shown[1]);
  // "Lower" means really lower: clearly fewer stops in total (not just a tie) AND fewer per km. A longer route with a few more stops is just an alternative.
  if (!a.waiting && !b.waiting && a.per.length > 0) res.better = b.total <= a.total * ROUTE_LOWER_SHARE && b.perKm < a.perKm;     // while counting, the last answer stays
  return res.better ? "Lower historical patching activity" : "Alternative route";
}
function routeCard(res, i) {
  const r = res.shown[i], stats = routeStops(r), none = state.years.size === 0;
  const card = el("article", "route-card");
  card.dataset.route = String(i);
  const head = el("div", "rc-head");
  head.append(routeKey(i === 1), el("h4", "rc-name", "Route " + "AB"[i]), el("span", "rc-time", minutesText(r.dur)));
  const sub = el("p", "rc-sub");
  sub.append(el("strong", "", routeTitle(res, i)), document.createTextNode(" · " + lengthText(r.dist)));
  const grid = el("div", "rc-stats");
  const total = el("div"), perKm = el("div");
  total.append(el("p", "rc-label", "Patching stops"), el("p", "rc-big", none ? "–" : stats.waiting ? "..." : fmt(stats.total)));
  perKm.append(el("p", "rc-label", "Stops per km"), el("p", "rc-big", none ? "–" : stats.waiting ? "..." : perKmRoute(stats.perKm)));
  grid.append(total, perKm);
  card.append(head, sub, grid);
  if (none) {
    card.appendChild(el("p", "rc-wait", "Switch on at least one year above the map to count stops."));
  } else if (stats.waiting) {
    card.appendChild(el("p", "rc-wait", "Counting stops..."));
  } else if (stats.per.length > 0) {
    const bar = el("div", "rc-bar" + (stats.total === 0 ? " is-empty" : ""));    // one coloured piece per year, as wide as that year's share
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", "Stops by year: " + stats.per.map(p => p[0] + ", " + p[1]).join("; "));
    stats.per.forEach(p => {
      if (p[1] === 0) return;
      const piece = el("span");
      piece.style.setProperty("--n", String(p[1]));
      piece.style.setProperty("--c", palette.year[p[0]]);
      bar.appendChild(piece);
    });
    const years = el("ul", "rc-years");
    years.style.setProperty("--cols", String(stats.per.length));
    stats.per.forEach(p => {
      const li = el("li"), name = el("span", "rc-year"), swatch = el("i", "rc-sw");
      swatch.style.setProperty("--c", palette.year[p[0]]);
      name.append(swatch, document.createTextNode(String(p[0])));
      li.append(name, el("strong", "rc-n", fmt(p[1])));
      years.appendChild(li);
    });
    card.append(bar, years);
  }
  return card;
}
function renderRoute() {
  const res = plan.result;
  $("route-results").hidden = res === null;
  $("route-jump").hidden = res === null;
  updateRouteSave();                         // the heart: Save route
  queueLastSave();
  if (res === null) return;
  const cards = $("route-cards");
  cards.textContent = "";
  res.shown.forEach((r, i) => cards.appendChild(routeCard(res, i)));
  const lost = [...state.years].sort().filter(y => failed.has(y));
  $("route-lost").hidden = lost.length === 0;
  $("route-lost").textContent = lost.length > 0 ? "The " + lost.join(", ") + " stops could not be loaded, so they are left out of the counts. Reload the page to try again." : "";
}

// ---------- 5. the start and the end: the words, the place found, other matches, a pin on the map ----------
function updateMatch(end) {                  // the grey line under a field: what was found, and a way to see other matches
  queueLastSave();
  const note = $("route-" + end + "-match"), list = $("route-" + end + "-others"), cur = plan.ends[end];
  note.textContent = "";
  list.textContent = "";
  list.hidden = true;
  note.hidden = cur === null;
  if (cur === null) return;
  note.title = cur.full || "";
  note.appendChild(document.createTextNode(cur.pinned ? "Pin on the map" : "Matched: " + cur.label));
  if (cur.others.length === 0) return;
  const more = el("button", "linkbtn", "Other matches");
  more.type = "button";
  more.setAttribute("aria-expanded", "false");
  more.addEventListener("click", () => {
    list.hidden = !list.hidden;
    more.setAttribute("aria-expanded", String(!list.hidden));
  });
  note.appendChild(more);
  cur.others.forEach(o => {
    const li = el("li"), button = el("button", "", o.label);
    button.type = "button";
    button.title = o.full || "";
    button.addEventListener("click", () => chooseMatch(end, o));
    li.appendChild(button);
    list.appendChild(li);
  });
}
function chooseMatch(end, pick) {            // the reader prefers another match: it becomes the place, the old one joins the list
  const cur = plan.ends[end];
  const rest = [cur].concat(cur.others.filter(o => o !== pick)).map(c => ({ lat: c.lat, lon: c.lon, label: c.label, full: c.full }));
  plan.ends[end] = { query: cur.query, lat: pick.lat, lon: pick.lon, label: pick.label, full: pick.full, others: rest };
  updateMatch(end);
  drawPins();
  if (bothFilled()) findRoutes();
}
function bothFilled() { return $("route-from").value.trim() !== "" && $("route-to").value.trim() !== ""; }

function startPick(end) {                    // "pick on the map": the next click on the map sets that end
  stopReporting();                           // one kind of map click at a time
  plan.pick = end;
  document.querySelectorAll(".route-pick").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.end === end)));
  map.getContainer().classList.add("is-picking");
  map.closePopup();
  $("route-banner-text").textContent = end === "from" ? "Click the map to set the start." : "Click the map to set the end.";
  $("route-banner").hidden = false;
  if (window.matchMedia("(max-width: 1000px)").matches) $("map").scrollIntoView({ behavior: "smooth", block: "center" });   // on a phone the map is above this box
}
function stopPick() {
  plan.pick = null;
  document.querySelectorAll(".route-pick").forEach(b => b.setAttribute("aria-pressed", "false"));
  map.getContainer().classList.remove("is-picking");
  $("route-banner").hidden = true;
}
function pickPoint(latlng) {                 // the reader clicked the map while picking
  const end = plan.pick;
  if (!inArea(latlng.lat, latlng.lng)) { $("route-banner-text").textContent = "That spot is outside the Montréal area. Click closer to the Island."; return; }
  const text = "Pin on the map (" + latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5) + ")";
  plan.ends[end] = { query: text, lat: latlng.lat, lon: latlng.lng, label: text, full: "", others: [], pinned: true };
  $("route-" + end).value = text;
  stopPick();
  updateMatch(end);
  drawPins();
  if (bothFilled()) {
    findRoutes();
  } else {
    $("route-" + (end === "from" ? "to" : "from")).focus();
  }
}

// ---------- 5b. recent places: the places used in earlier routes, kept on this device only (like the street search) ----------
const PLACES_KEY = "wth-recent-places";      // a short list of { label, full, lat, lon }, newest first
const placeBox = { from: { shown: [], active: -1 }, to: { shown: [], active: -1 } };
const placeKey = p => Number(p.lat).toFixed(4) + "," + Number(p.lon).toFixed(4);

function loadPlaces() {                      // anything unreadable counts as "no recent places"
  try {
    const list = JSON.parse(localStorage.getItem(PLACES_KEY));
    return Array.isArray(list) ? list.filter(p => p && typeof p.label === "string" && isFinite(p.lat) && isFinite(p.lon) && inArea(Number(p.lat), Number(p.lon))).slice(0, RECENT_MAX) : [];
  } catch (err) { return []; }
}
function savePlaces(list) {
  try {
    if (list.length > 0) localStorage.setItem(PLACES_KEY, JSON.stringify(list)); else localStorage.removeItem(PLACES_KEY);
  } catch (err) { /* a private window may refuse: then the places are simply not remembered */ }
}
function rememberPlaces() {                  // after a route was found: its two places go to the top (a pin dropped on the map is not remembered)
  let list = loadPlaces();
  [plan.ends.from, plan.ends.to].forEach(p => {
    if (!p || p.pinned) return;
    list = [{ label: p.label, full: p.full || "", lat: p.lat, lon: p.lon }].concat(list.filter(q => placeKey(q) !== placeKey(p)));
  });
  savePlaces(list.slice(0, RECENT_MAX));
}
function forgetPlaces() {                    // the "Delete all" button in the list
  savePlaces([]);
  closePlaces("from");
  closePlaces("to");
  $("route-live").textContent = "Recent places deleted.";
}
function forgetOnePlace(end, p) {            // the bin on one row (or the Delete key on the highlighted row): only that place goes, from both lists
  savePlaces(loadPlaces().filter(q => placeKey(q) !== placeKey(p)));
  const other = end === "from" ? "to" : "from";
  if (!$("route-" + other + "-drop").hidden) openPlaces(other);
  openPlaces(end);
  const left = loadPlaces().length;
  $("route-live").textContent = p.label.split(", ")[0] + " deleted. " + (left === 0 ? "No recent places left." : left + (left === 1 ? " recent place left." : " recent places left."));
}
function placesFor(end) {                    // the whole list while the box is empty or shows a place already found, otherwise the ones that match what is typed
  const typed = $("route-" + end).value.trim(), cur = plan.ends[end], all = loadPlaces();
  if (typed === "" || (cur && cur.query === typed)) return all;
  const words = plain(typed).split(" ").filter(Boolean);
  return all.filter(p => { const hay = " " + plain(p.label); return words.every(w => hay.includes(" " + w)); });
}
function closePlaces(end) {
  $("route-" + end + "-drop").hidden = true;
  $("route-" + end + "-list").textContent = "";
  placeBox[end] = { shown: [], active: -1 };
  const input = $("route-" + end);
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}
function setActivePlace(end, i) {
  placeBox[end].active = i;
  document.querySelectorAll("#route-" + end + "-list .search-option").forEach((row, k) => {
    row.classList.toggle("active", k === i);
    row.setAttribute("aria-selected", String(k === i));
  });
  const input = $("route-" + end);
  if (i >= 0) input.setAttribute("aria-activedescendant", "route-" + end + "-opt-" + i); else input.removeAttribute("aria-activedescendant");
}
function openPlaces(end) {
  const items = placesFor(end);
  closePlaces(end);
  if (items.length === 0) return;
  const list = $("route-" + end + "-list");
  placeBox[end].shown = items;
  items.forEach((p, i) => {
    const parts = p.label.split(", "), row = el("li", "search-option");
    row.id = "route-" + end + "-opt-" + i;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", "false");
    row.appendChild(el("span", "so-name", parts[0]));
    if (parts.length > 1) row.appendChild(el("span", "so-sub", parts.slice(1).join(", ")));
    row.classList.add("has-del");
    const del = deleteButton("Delete " + p.label + " from the recent places");
    del.addEventListener("click", e => { e.stopPropagation(); forgetOnePlace(end, p); });
    row.appendChild(del);
    row.addEventListener("mousedown", e => e.preventDefault());       // keep the cursor in the box, so the list does not close before the click lands
    row.addEventListener("mousemove", () => { if (placeBox[end].active !== i) setActivePlace(end, i); });
    row.addEventListener("click", () => choosePlace(end, p));
    list.appendChild(row);
  });
  $("route-" + end + "-drop").hidden = false;
  $("route-" + end).setAttribute("aria-expanded", "true");
}
function choosePlace(end, p) {               // a recent place becomes the start or the end at once: no new address search
  closePlaces(end);
  $("route-" + end).value = p.label;
  plan.ends[end] = { query: p.label, lat: Number(p.lat), lon: Number(p.lon), label: p.label, full: p.full || "", others: [] };
  updateMatch(end);
  drawPins();
  if (bothFilled()) findRoutes(); else $("route-" + (end === "from" ? "to" : "from")).focus();
}

// ---------- 6. the button: find the places, ask for routes, count, draw ----------
async function findRoutes() {
  const token = ++plan.token;
  clearTimeout(plan.rerun);
  const texts = { from: $("route-from").value.trim(), to: $("route-to").value.trim() };
  if (texts.from === "" || texts.to === "") { say("Type a start and an end first. The pin buttons let you pick them on the map.", true); return; }
  stopPick();
  closePlaces("from");
  closePlaces("to");
  setBusy(true, "Looking up the places...");
  try {
    for (const end of ["from", "to"]) {
      const cur = plan.ends[end];
      if (cur && cur.query === texts[end]) continue;                // already found (or a pin): no new search
      const found = await geocode(texts[end]);
      if (token !== plan.token) return;
      if (found.length === 0) throw new RouteError("notfound", end);
      plan.ends[end] = Object.assign({ query: texts[end], others: found.slice(1) }, found[0]);
      updateMatch(end);
      drawPins();
    }
    const a = plan.ends.from, b = plan.ends.to, gap = metresBetween(a, b);
    if (gap < 30) throw new RouteError("same");
    if (gap > ROUTE_MAX_KM * 1000) throw new RouteError("far");
    setBusy(true, "Finding routes " + MODE_WORDS[plan.mode] + "...");
    const got = await getRoutes(a, b, plan.mode, () => setBusy(true, "Looking for another way..."));
    if (token !== plan.token) return;
    const need = [...state.years].sort().filter(y => !pointData[y]);          // the stop files are needed to count (they load once)
    if (need.length > 0) {
      setBusy(true, "Loading the " + need.join(", ") + " stops to count them...");
      await Promise.all(need.map(loadYear));
      if (token !== plan.token) return;
    }
    countRoutes(got.routes);
    const rest = got.routes.slice(1);                                         // the second route: the other route with the fewest stops in total
    const second = rest.length === 0 ? null : rest.reduce((best, r) => routeStops(r).total < routeStops(best).total ? r : best, rest[0]);
    const res = { mode: plan.mode, via: got.via, shown: second ? [got.routes[0], second] : [got.routes[0]], better: false };
    plan.result = res;
    drawRoute();
    drawPins();
    renderRoute();
    showRouteInView();
    rememberPlaces();
    const words = res.shown.map((r, i) => "Route " + "AB"[i] + ": " + lengthText(r.dist) + ", " + minutesText(r.dur) + ", " + fmt(routeStops(r).total) + " patching stops");
    say(res.shown.length === 1 ? "Only one route was found for this trip. The routing services did not offer a different way." : "", false);
    $("route-live").textContent = "Found " + res.shown.length + (res.shown.length === 1 ? " route. " : " routes. ") + words.join(". ") + ".";
  } catch (err) {
    if (token !== plan.token) return;
    plan.result = null;
    drawRoute();
    drawPins();
    renderRoute();
    const text = err instanceof RouteError ? routeErrorText(err) : null;
    if (!text) console.error(err);
    say(text || "Something went wrong while planning the route. Please try again.", true);
  } finally {
    if (token === plan.token) setBusy(false);
  }
}

function clearRoute() {                      // the Clear button: fields, pins, lines and cards all go
  plan.token++;
  clearTimeout(plan.rerun);
  plan.ends = { from: null, to: null };
  plan.result = null;
  $("route-from").value = "";
  $("route-to").value = "";
  stopPick();
  setBusy(false);
  say("");
  updateMatch("from");
  updateMatch("to");
  drawRoute();
  drawPins();
  renderRoute();
}
function swapEnds() {
  const a = $("route-from").value, b = $("route-to").value;
  $("route-from").value = b;
  $("route-to").value = a;
  plan.ends = { from: plan.ends.to, to: plan.ends.from };
  updateMatch("from");
  updateMatch("to");
  drawPins();
  if (plan.result && bothFilled()) findRoutes();
}
function setMode(mode, giveFocus) {
  plan.mode = mode;
  queueLastSave();
  document.querySelectorAll("#route-modes button").forEach(b => {
    const on = b.dataset.mode === mode;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && giveFocus) b.focus();
  });
  if (plan.result && bothFilled()) {         // a route is on show: ask again for the new way of travelling (a short wait, in case of several quick clicks)
    clearTimeout(plan.rerun);
    plan.rerun = setTimeout(findRoutes, 350);
  }
}

function setupRoute() {
  $("route-near").textContent = ROUTE_NEAR_M + " m";                  // the note under the cards always says the distance the code really uses
  $("route-form").addEventListener("submit", e => { e.preventDefault(); findRoutes(); });
  ["from", "to"].forEach(end => {
    const input = $("route-" + end), field = input.closest(".field");
    input.addEventListener("input", () => {                        // the words changed, so the place that was found no longer fits
      queueLastSave();
      const cur = plan.ends[end];
      if (cur && cur.query !== input.value.trim()) { plan.ends[end] = null; updateMatch(end); drawPins(); }
      openPlaces(end);                                             // recent places that match what is typed (nothing is sent anywhere)
    });
    input.addEventListener("focus", () => openPlaces(end));
    input.addEventListener("click", () => { if ($("route-" + end + "-drop").hidden) openPlaces(end); });
    input.addEventListener("keydown", e => {
      const open = !$("route-" + end + "-drop").hidden, box = placeBox[end], n = box.shown.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!open) openPlaces(end);
        if (placeBox[end].shown.length === 0) return;
        e.preventDefault();
        const k = placeBox[end].shown.length;
        setActivePlace(end, e.key === "ArrowDown" ? (placeBox[end].active < 0 ? 0 : (placeBox[end].active + 1) % k) : (placeBox[end].active <= 0 ? k - 1 : placeBox[end].active - 1));
      } else if (e.key === "Enter" && open && box.active >= 0 && box.active < n) {
        e.preventDefault();                                        // Enter on a highlighted place picks it; otherwise Enter finds the routes
        choosePlace(end, box.shown[box.active]);
      } else if (e.key === "Delete" && open && box.active >= 0 && box.active < n) {
        e.preventDefault();                                        // Delete on a highlighted place removes it, like the bin
        const at = box.active;
        forgetOnePlace(end, box.shown[at]);
        if (placeBox[end].shown.length > 0) setActivePlace(end, Math.min(at, placeBox[end].shown.length - 1));
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        closePlaces(end);
      }
    });
    field.addEventListener("focusout", e => { if (!field.contains(e.relatedTarget)) closePlaces(end); });
    field.querySelector(".search-head").addEventListener("mousedown", e => e.preventDefault());      // pressing Clear must not close the list first
    field.querySelector(".route-forget").addEventListener("click", () => { forgetPlaces(); input.focus(); });
  });
  document.querySelectorAll(".route-pick").forEach(b => b.addEventListener("click", () => { if (plan.pick === b.dataset.end) stopPick(); else startPick(b.dataset.end); }));
  $("route-banner-cancel").addEventListener("click", stopPick);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && plan.pick) stopPick(); });
  const modes = [...document.querySelectorAll("#route-modes button")];
  modes.forEach((b, i) => {
    b.addEventListener("click", () => setMode(b.dataset.mode, false));
    b.addEventListener("keydown", e => {
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (step === 0) return;
      e.preventDefault();
      setMode(modes[(i + step + modes.length) % modes.length].dataset.mode, true);
    });
  });
  $("route-swap").addEventListener("click", swapEnds);
  $("route-clear").addEventListener("click", clearRoute);
  $("route-see-map").addEventListener("click", showRouteInView);
  $("explore-see-map").addEventListener("click", showMapInView);
  $("rank-see-map").addEventListener("click", showMapInView);       // the same "Show on map" as in the Explore card
  $("route-jump").addEventListener("click", () => $("route-h").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
}

// ============================================================
// 12. SAVED: patch spots, street blocks, whole streets and routes the reader keeps (this device only, never sent anywhere)
// The list, the cards and the symbols live in saved-store.js, because the My Saves page uses them too.
// The Saved button above the map is a layer switch. Off when the page opens. When it is on, the saved places are drawn on the map
// and a box shows the newest cards with a link to My Saves. The box has an X, closes when the layer goes off, and never opens on its own
// (except that pressing the browser's Back button from another page brings it back if it was open when the reader left).
// ============================================================
const Saved = window.WTHSaved;
const SAVED_MAX = Saved.MAX;                // the list never holds more than this
const SAVED_RECENT = 4;                     // how many cards the box on the map page shows
const TRAY_KEY = "wth-tray-open";            // in sessionStorage (this tab only): was the box open when the reader left this page?
const SPOT_SAME_M = 4;                      // a saved spot and a stop closer than this are the same spot
const SPOT_STACK_M = 3;                     // stops this close are one spot (the pop-up lists them together)
const MODE_SHORT = Saved.MODES;
let saved = [];                             // newest first
let liveSpotButtons = [];                   // the Save buttons of the pop-up that is open (there is only one pop-up)
let handoff = readHandoff();                // an item the My Saves page asked this page to show: map.html#saved=<id>
let toastTimer = 0;

const bookmarkIcon = on => Saved.icon("bookmark", { on: on });
function setSaveButton(button, icon, text) { button.textContent = ""; button.append(icon, document.createTextNode(" " + text)); }
function setBoxedUnsave(button, icon, lead, word) {   // "Saved." and then Unsave in a box with the bookmark first (also the saved routes). The words read: "Saved. Unsave".
  button.textContent = "";
  const box = el("span", "rm-box");
  box.append(Saved.bookmarkIcon(), document.createTextNode(word));
  button.append(icon, document.createTextNode(" " + lead + " "), box);
}
const cleanEnd = Saved.cleanEnd, validEnd = Saved.validEnd;
function loadSaved() { saved = Saved.load(); }
function persistSaved() { return Saved.persist(saved); }   // false when the browser refuses to keep it
function isSaved(id) { return saved.some(s => s.id === id); }
function findSpot(lat, lon) {               // a saved spot within a few metres of this place
  const mLon = 111320 * Math.cos(lat * Math.PI / 180);
  return saved.find(s => s.type === "point" && Math.hypot((s.lon - lon) * mLon, (s.lat - lat) * 111320) <= SPOT_SAME_M) || null;
}
function savedMessage(text) {               // a short note at the bottom of the screen, wherever the reader is scrolled to
  const box = $("saved-toast");
  clearTimeout(toastTimer);
  box.textContent = "";
  box.hidden = !text;
  if (!text) return;
  box.append(document.createTextNode(text + " "));
  const link = el("a", "", "Open My Saves");
  link.href = "saved.html";
  box.appendChild(link);
  toastTimer = setTimeout(() => { box.hidden = true; }, 9000);
}

// ---------- the layer: saved places drawn on the map ----------
const markIcon = (kind, size, anchor) => L.divIcon({ className: "saved-mark", iconSize: size, iconAnchor: anchor, html: Saved.marks[kind] });
const starMark = markIcon("star", [36, 42], [18, 18]);        // a dark badge with a gold star: a patch spot
const roadMark = markIcon("road", [34, 34], [17, 17]);        // a road badge in the middle of a saved street block
const ringMark = markIcon("ring", [28, 28], [14, 14]);        // the start of a saved route
const flagMark = markIcon("flag", [34, 44], [7, 40]);         // the finish flag at the end of a saved route (its pole stands on the end)
function ensureHazard() {                   // the stripes for a whole street: gold with slanted dark bands, defined once inside the saved layer's SVG
  const root = savedRenderer._container;
  if (!root || root.querySelector("#wth-hazard")) return;
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.innerHTML = '<pattern id="wth-hazard" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><rect class="hz-gold" width="11" height="11"/><rect class="hz-ink" width="4.6" height="11"/></pattern>';
  root.insertBefore(defs, root.firstChild);
}
function middleOf(path) {                   // the point halfway along a line (where the road badge of a block sits)
  const flat = Array.isArray(path[0][0]) ? [].concat.apply([], path) : path;
  const len = [0];
  for (let i = 1; i < flat.length; i++) len.push(len[i - 1] + Math.hypot((flat[i][0] - flat[i - 1][0]) * M_LAT, (flat[i][1] - flat[i - 1][1]) * M_LON));
  const half = len[len.length - 1] / 2;
  let i = 1;
  while (i < flat.length - 1 && len[i] < half) i++;
  const t = len[i] === len[i - 1] ? 0 : (half - len[i - 1]) / (len[i] - len[i - 1]);
  return [flat[i - 1][0] + (flat[i][0] - flat[i - 1][0]) * t, flat[i - 1][1] + (flat[i][1] - flat[i - 1][1]) * t];
}
function tipPlace(e) {                      // a route end in the hover label: the short name of the place, or Point (lat, lon) for a pin on the map or typed coordinates
  if (/^(Pin on the map|Point)\b/.test(e.label)) return "Point (" + Number(e.lat).toFixed(5) + ", " + Number(e.lon).toFixed(5) + ")";
  return Saved.shortPlace(e.label);
}
function drawSavedLayer() {                 // spot: star badge. block: gold line with a road badge. street: striped line. route: gold line along the fastest route, a start ring and a finish flag.
  savedLayer.clearLayers();
  savedHover = [];                          // the labels for the pointer: one entry per saved line
  const before = Array.from(savedBoroughs).sort().join();
  savedBoroughs = new Set();                // a saved borough is drawn on the streets' own canvas (gold over its street lines), so here it only needs to be known
  if (state.savedOn && info) saved.forEach(item => { if (item.type === "borough") { const b = info.boroughs.indexOf(item.name); if (b >= 0) savedBoroughs.add(b); } });
  if (ready && Array.from(savedBoroughs).sort().join() !== before) restyleStreets();
  if (!state.savedOn) return;
  const common = { pane: "saved", renderer: savedRenderer, interactive: false, lineCap: "round", lineJoin: "round" };
  const line = (paths, fill, thin, dashed) => {     // a dark (or, on the dark map, black) edge under the gold or striped centre. dashed: the gold is cut into short rounded dashes, the edge stays whole
    L.polyline(paths, Object.assign({ color: palette.savedCase, weight: thin ? 10 : 12, opacity: 1 }, common)).addTo(savedLayer);
    L.polyline(paths, Object.assign({ color: fill, weight: thin ? 6 : 8, opacity: 1 }, common, dashed ? { dashArray: "8 12" } : {})).addTo(savedLayer);
  };
  const mark = (icon, latlng, text, item, offset) => L.marker(latlng, { icon: icon, title: text, alt: text, riseOnHover: true, zIndexOffset: offset || 0 }).on("click", () => openSaved(item)).addTo(savedLayer);
  // Where saved things lie over each other, from the bottom: a borough (on the streets' canvas, under all of this), a route, a street, a block, a spot on top.
  // Each kind is drawn after the one below it (the sort keeps the list's own order within a kind).
  const LAYER = { route: 0, street: 1, block: 2, point: 3 };
  saved.filter(item => item.type !== "borough").sort((a, b) => LAYER[a.type] - LAYER[b.type]).forEach(item => {
    const name = Saved.title(item);
    if (item.type === "point") {
      mark(starMark, [item.lat, item.lon], "Saved spot: " + name, item, 300);
    } else if (item.type === "route") {
      const lines = Saved.routeLines(item);       // Route A (solid) and/or Route B (dashed), whichever the reader kept
      const ends = lines.length > 0 ? lines.map(l => [l.line[0], l.line[l.line.length - 1]]) : [[[item.from.lat, item.from.lon], [item.to.lat, item.to.lon]]];
      [...lines].reverse().forEach(l => line(l.line, palette.saved, false, l.name === "B"));     // the dashed one first, so the solid one lies on top where they overlap
      const routeText = "Saved route: from " + tipPlace(item.from) + " to " + tipPlace(item.to);
      lines.forEach(l => savedHover.push({ text: routeText, paths: [l.line] }));
      const near = (p, q) => Math.hypot((p[0] - q[0]) * M_LAT, (p[1] - q[1]) * M_LON) < 8;
      ends.forEach((e, k) => {                    // a start ring and a finish flag at the ends of each kept route (one pair where both routes share their ends)
        if (k > 0 && near(e[0], ends[0][0]) && near(e[1], ends[0][1])) return;
        mark(ringMark, e[0], "Saved route, start: " + item.from.label, item, 100);
        mark(flagMark, e[1], "Saved route, end: " + item.to.label, item, 110);
      });
    } else if (item.type === "block") {
      if (ready && shapes.has(item.block)) {
        const path = latlngsOf(item.block);
        line(path, palette.saved, false);
        savedHover.push({ text: "Saved street block: " + name, paths: [path] });
        mark(roadMark, middleOf(path), "Saved street block: " + name, item, 200);
      }
    } else if (item.type === "street") {
      const row = info ? searchLookup.get(item.id) : null;
      if (row) {
        const paths = row.ids.filter(id => shapes.has(id)).map(latlngsOf);
        line(paths, "url(#wth-hazard)", false);
        savedHover.push({ text: "Saved street: " + item.name, paths: paths });
      }
    }
  });
  ensureHazard();
}
function setSavedLayer(on, opts) {          // opts.tray: also open the box (the reader pressed the button)
  state.savedOn = on;
  $("btn-saved").setAttribute("aria-pressed", String(on));
  if (on) { if (!map.hasLayer(savedLayer)) map.addLayer(savedLayer); } else if (map.hasLayer(savedLayer)) map.removeLayer(savedLayer);
  drawSavedLayer();
  updatePanelSave();
  if (on && opts && opts.tray) openTray(); else if (!on) closeTray(false);
  queueLastSave();
}
function rememberTray(open) { try { sessionStorage.setItem(TRAY_KEY, open ? "1" : "0"); } catch (err) { /* storage is blocked: Back just will not bring the box back */ } }
function cameBack() {                       // true when the reader got here with the browser's Back (or Forward) button
  try { const n = performance.getEntriesByType("navigation")[0]; return !!n && n.type === "back_forward"; } catch (err) { return false; }
}
function restoreTray() {                    // Back from another page: the box is there again, if the layer is on and the box was open when the reader left
  let was = false;
  try { was = sessionStorage.getItem(TRAY_KEY) === "1"; } catch (err) { was = false; }
  if (cameBack() && state.savedOn && was) openTray();
}
function openTray() {
  fillTray();
  $("saved").hidden = false;
  rememberTray(true);
  $("saved-live").textContent = "Saved places are on the map. A box shows your " + Math.min(SAVED_RECENT, saved.length) + " newest saves.";
}
function closeTray(giveFocus) {
  $("saved").hidden = true;
  rememberTray(false);
  if (giveFocus) $("btn-saved").focus();
}
function fillTray() {                       // the newest few cards, then where to see them all
  const grid = $("saved-grid"), recent = saved.slice(0, SAVED_RECENT), more = $("saved-more");
  grid.textContent = "";
  recent.forEach(item => grid.appendChild(Saved.card(item, { compact: true, onShow: openSaved, onRemove: it => removeSaved(it.id) })));
  grid.hidden = recent.length === 0;
  $("saved-empty").hidden = saved.length > 0;
  more.textContent = "";
  more.hidden = saved.length === 0;
  if (saved.length === 0) return;
  const link = el("a", "", saved.length > SAVED_RECENT ? "See them all in My Saves" : "Open My Saves");
  link.href = "saved.html";
  more.append(document.createTextNode(saved.length > SAVED_RECENT ? "Showing your " + SAVED_RECENT + " newest of " + saved.length + " saves. " : "That is everything you have saved. "), link, document.createTextNode(saved.length > SAVED_RECENT ? "." : " to browse your saves by type."));
}
function renderSaved() {                    // after any change to the list
  $("saved-count").textContent = "(" + saved.length + ")";
  if (!$("saved").hidden) fillTray();
  drawSavedLayer();
}

// ---------- the Save buttons (they all show the same truth: saved or not) ----------
function currentSavable() {                 // what the button in the Selected area box would save right now
  const kind = scopeKind();
  if (kind === "block") {
    const facts = streetFacts(state.pickedId), t = totals.get(state.pickedId) || [0, 0, 0, 0, 0];
    return { id: "b|" + state.pickedId, noun: "block", item: { type: "block", id: "b|" + state.pickedId, block: state.pickedId, name: facts ? facts.name : "", borough: facts ? facts.borough : "", length: facts ? Math.round(facts.length) : null, counts: t.slice() } };
  }
  if (kind === "borough" && info && index && info.boroughs[state.borough] !== "Other town") {
    const name = info.boroughs[state.borough], entry = index.byBorough[state.borough], id = "borough|" + name;
    return { id: id, noun: "borough", item: { type: "borough", id: id, name: name, length: Math.round(entry.lengthM), counts: entry.byYear.slice(), blocks: entry.ids.length } };
  }
  if (kind === "street" && info) {
    const borough = info.boroughs[state.street.boroughIndex], id = "street|" + state.street.name + "|" + borough;
    return { id: id, noun: "street", item: { type: "street", id: id, name: state.street.name, borough: borough, length: Math.round(state.street.lengthM), counts: state.street.byYear.slice(), blocks: state.street.ids.length } };
  }
  return null;
}
function updatePanelSave() {
  const row = $("panel-save-row"), cand = currentSavable(), kind = scopeKind();
  row.hidden = kind === "island";           // a picked borough, street or block has a row: Clear, and (for a street or block) the Save button before it
  $("panel-save").hidden = cand === null;
  const clear = $("panel-clear");           // what Clear does depends on what is picked
  const text = kind === "borough" ? "Clear the borough and go back to the whole Island. The map stays where it is." : state.borough !== null ? "Clear the " + (kind === "block" ? "block" : "street") + ". The borough stays picked and the map stays where it is." : "Clear the selection and go back to the whole Island. The map stays where it is.";
  clear.title = text;
  clear.setAttribute("aria-label", text.replace(" The map stays where it is.", "").replace(" The borough stays picked and the map stays where it is.", ". The borough stays picked."));
  if (cand === null) { $("panel-saved-street").hidden = true; return; }
  const on = isSaved(cand.id);
  if (on) setBoxedUnsave($("panel-save"), bookmarkIcon(true), "Saved.", "Unsave");          // "Saved." and then Unsave in a box, bookmark first
  else setSaveButton($("panel-save"), bookmarkIcon(false), "Save this " + cand.noun);
  $("panel-save").classList.toggle("has-box", on);
  const link = $("panel-saved-street"), owner = cand.noun === "block" ? savedStreetOf(state.pickedId) : null;    // a block on a saved street: offer the whole street
  link.hidden = owner === null;
  link.textContent = "";
  if (owner !== null) {
    const words = el("span", "ss-text");
    words.append(el("span", "ss-lead", "See saved street: "), el("strong", "ss-name", owner.item.name));
    link.append(Saved.icon("street"), words);
    link.title = "Select the whole of " + owner.item.name + " (" + owner.item.borough + ")";
    link.dataset.id = owner.item.id;
  }
}
function currentRoute() {                   // the trip on show, as one saved item (null when no route is on show)
  const res = plan.result, a = plan.ends.from, b = plan.ends.to;
  if (!res || !a || !b) return null;
  const id = "r|" + a.lat.toFixed(4) + "," + a.lon.toFixed(4) + "|" + b.lat.toFixed(4) + "," + b.lon.toFixed(4) + "|" + plan.mode;
  return { type: "route", id: id, mode: plan.mode, from: cleanEnd(a), to: cleanEnd(b) };
}
function simplifyLine(coords, maxPoints) {  // the same line with fewer points (Douglas-Peucker), so a saved route stays small. Returns [lat, lon] pairs, 5 decimals.
  const pts = coords.map(c => [c[0], c[1]]);
  const thin = tol => {
    const n = pts.length, keep = new Uint8Array(n), stack = [[0, n - 1]];
    keep[0] = keep[n - 1] = 1;
    while (stack.length > 0) {
      const ab = stack.pop(), a = ab[0], b = ab[1];
      let far = -1, worst = tol;
      const ax = pts[a][1] * M_LON, ay = pts[a][0] * M_LAT, bx = pts[b][1] * M_LON, by = pts[b][0] * M_LAT;
      for (let i = a + 1; i < b; i++) {
        const d = distToPiece(ax - pts[i][1] * M_LON, ay - pts[i][0] * M_LAT, bx - pts[i][1] * M_LON, by - pts[i][0] * M_LAT);
        if (d > worst) { worst = d; far = i; }
      }
      if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
    return pts.filter((p, i) => keep[i] === 1);
  };
  let out = pts, tol = 1.5;
  while (out.length > maxPoints && tol < 400) { out = thin(tol); tol *= 1.6; }
  return out.map(p => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]);
}
async function routeSnapshot(res, pick) {   // what a saved route keeps: for each chosen route (0 = Route A, 1 = Route B) its line, time, length and stops over all five years
  let lost = false;
  try { await Promise.all(YEARS.filter(y => !pointData[y]).map(y => loadYear(y))); } catch (err) { lost = true; }
  if (YEARS.some(y => !pointData[y])) lost = true;               // a year that could not load would make the count too low, so no count is kept
  const routes = pick.map(i => {
    const r = res.shown[i];
    let stops = 0;
    if (!lost) YEARS.forEach(y => { if (r.counts[y] === undefined) r.counts[y] = countAlong(r, y); stops += r.counts[y]; });
    return { name: "AB"[i], dur: Math.round(r.dur), dist: Math.round(r.dist), stops: lost ? null : stops, line: simplifyLine(r.coords, 140) };
  });
  return { routes: routes };
}
function savedRouteNames() {                // which routes of the trip on show are saved: [], ["A"], ["B"] or ["A", "B"]
  const r = currentRoute();
  if (!r) return [];
  const have = saved.find(s => s.id === r.id);
  if (!have) return [];
  return have.routes ? have.routes.map(x => x.name) : ["A"];
}
function mergeRoutes(old, add) {            // the kept routes of a trip plus newly kept ones (a route kept again is replaced), Route A first
  const by = new Map((old || []).map(x => [x.name, x]));
  add.forEach(x => by.set(x.name, x));
  return ["A", "B"].filter(n => by.has(n)).map(n => by.get(n));
}
async function saveRoutes(names) {          // names: ["A"], ["B"] or ["A", "B"]
  const r = currentRoute(), res = plan.result;
  if (!r || !res) return;
  const pick = names.map(n => "AB".indexOf(n)).filter(i => i >= 0 && i < res.shown.length);
  if (pick.length === 0) return;
  setRouteSaveBusy(true);                   // counting the stops along the routes for all five years takes a moment
  try {
    const snap = await routeSnapshot(res, pick);
    if (plan.result !== res) return;        // the reader planned another trip meanwhile: nothing is saved
    const have = saved.find(s => s.id === r.id);
    if (!have) { addSaved(Object.assign(r, snap)); return; }
    have.routes = mergeRoutes(have.routes, snap.routes);                 // the trip is saved already: the other route joins it
    have.line = null;
    afterSavedChange("Saved " + (pick.length === 2 ? "both routes" : "route " + names[0]) + " of " + Saved.title(have) + ".");
    if (!state.savedOn) {                   // saving switches the Saved layer on, and the box of newest saves opens with it
      setSavedLayer(true, { tray: true });
      $("saved-live").textContent = "Saved " + (pick.length === 2 ? "both routes" : "route " + names[0]) + " of " + Saved.title(have) + ". Saved places are now on the map, with a box of your newest saves.";
      keepMapInView(true);
    }
  } finally { setRouteSaveBusy(false); }
}
function removeRoutes(names) {              // takes the named routes out of the saved trip; a trip with no route left goes from the list
  const r = currentRoute();
  if (!r) return;
  const have = saved.find(s => s.id === r.id);
  if (!have) return;
  const left = (have.routes || [{ name: "A" }]).filter(x => !names.includes(x.name));
  if (left.length === 0) { removeSaved(have.id); return; }
  have.routes = left;
  afterSavedChange("Removed " + (names.length === 2 ? "both routes" : "route " + names[0]) + " of " + Saved.title(have) + " from saved.");
}
function setRouteSaveBusy(busy) { $("route-save").disabled = busy; document.querySelectorAll("#route-save-menu .save-opt").forEach(b => { b.disabled = busy; }); }
function caretIcon() {                      // the small arrow that says "this opens a menu"
  const icon = svg("svg", { "class": "caret", viewBox: "0 0 12 12", "aria-hidden": "true", focusable: "false" });
  icon.appendChild(svg("path", { d: "M2 4.2l4 3.8 4-3.8" }));
  return icon;
}
function updateRouteSave() {                // two routes: a button with a small menu (Save route A, Save route B, Save both routes). One route: a plain Save button
  const item = currentRoute(), button = $("route-save");
  button.hidden = item === null;
  if (item === null) { closeSaveMenu(false); return; }
  const have = savedRouteNames(), two = plan.result.shown.length > 1, on = have.length > 0;
  const both = have.includes("A") && have.includes("B");
  const label = !on ? "Save route" : both ? "Saved: both routes" : "Saved: route " + have[0];
  if (on && !two) setBoxedUnsave(button, bookmarkIcon(on), "Saved.", "Unsave");
  else setSaveButton(button, bookmarkIcon(on), label);
  button.classList.toggle("has-box", on && !two);
  if (!two) {
    closeSaveMenu(false);
    button.removeAttribute("aria-haspopup");
    button.removeAttribute("aria-expanded");
    return;
  }
  button.append(caretIcon());
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", String(!$("route-save-menu").hidden));
  const fill = (id, saved, lead, word, textOff) => { const b = $(id); if (saved) setBoxedUnsave(b, bookmarkIcon(true), lead, word); else setSaveButton(b, bookmarkIcon(false), textOff); };
  fill("route-save-a", have.includes("A"), "Route A saved.", "Unsave", "Save route A");
  fill("route-save-b", have.includes("B"), "Route B saved.", "Unsave", "Save route B");
  fill("route-save-ab", both, "Both saved.", "Unsave both", "Save both routes");
}
function saveMenuItems() { return [...document.querySelectorAll("#route-save-menu .save-opt")]; }
function openSaveMenu() {
  if ($("route-save").hidden || $("route-save").disabled) return;
  $("route-save-menu").hidden = false;
  $("route-save").setAttribute("aria-expanded", "true");
  saveMenuItems().forEach(b => { b.tabIndex = -1; });
  saveMenuItems()[0].focus();
}
function closeSaveMenu(giveFocus) {
  const menu = $("route-save-menu");
  if (menu.hidden) return;
  menu.hidden = true;
  $("route-save").setAttribute("aria-expanded", "false");
  if (giveFocus) $("route-save").focus();
}
function chooseSaveOption(pick) {           // "A", "B" or "AB": an option that is saved already takes the route out, the others put it in
  closeSaveMenu(true);
  const names = pick.split(""), have = savedRouteNames();
  if (names.every(n => have.includes(n))) removeRoutes(names); else saveRoutes(names);
}
function refreshSaveButtons() {
  updatePanelSave();
  updateRouteSave();
  liveSpotButtons.forEach(b => b.repaint());
}
function afterSavedChange(text) {
  const kept = persistSaved();
  renderSaved();
  refreshSaveButtons();
  $("saved-live").textContent = text;
  if (!kept) savedMessage("This browser is not letting the page keep saved items, so they will be gone when you close the page.");
}
function addSaved(item) {
  if (saved.length >= SAVED_MAX) { savedMessage("The saved list is full (" + SAVED_MAX + " items). Remove one to make room."); return false; }
  item.at = Date.now();                     // the day it was saved, shown on its card
  saved.unshift(item);
  afterSavedChange("Saved " + Saved.title(item) + ".");
  if (!state.savedOn) {                     // saving something switches the Saved layer on, so the reader sees it on the map straight away, and the box of newest saves opens with it
    setSavedLayer(true, { tray: true });
    $("saved-live").textContent = "Saved " + Saved.title(item) + ". Saved places are now on the map, with a box of your newest saves.";
    keepMapInView(item.type === "route");
  }
  return true;
}
function keepMapInView(isRoute) {           // the box of newest saves has just opened above the map and pushed it down: bring the reader back to the map (a saved route goes back to the route view: the route and the route cards)
  if (isRoute && plan.result) showRouteInView(); else scrollToMap();
}
function removeSaved(id) {
  const item = saved.find(s => s.id === id);
  if (!item) return;
  const title = Saved.title(item);
  saved = saved.filter(s => s.id !== id);
  afterSavedChange("Removed " + title + " from saved.");
}
function toggleSaved(item) { if (isSaved(item.id)) removeSaved(item.id); else addSaved(item); }

// ---------- a patch spot: the Save button inside the dot's pop-up ----------
function hitsAt(lon, lat, maxM) {           // every stop of every year (switched on or not) within maxM of a place: [year, day, lon, lat], oldest first
  const mLon = 111320 * Math.cos(lat * Math.PI / 180), dLon = maxM / mLon, dLat = maxM / 111320, out = [];
  const cx0 = Math.floor((lon - dLon) / CELL), cx1 = Math.floor((lon + dLon) / CELL);
  const cy0 = Math.floor((lat - dLat) / CELL), cy1 = Math.floor((lat + dLat) / CELL);
  YEARS.forEach(y => {
    const p = pointData[y];
    if (!p) return;
    for (let ix = cx0; ix <= cx1; ix++) for (let iy = cy0; iy <= cy1; iy++) {
      const cell = p.cells.get(cellKey(ix, iy));
      if (!cell) continue;
      cell.forEach(i => { if (Math.hypot((p.lon[i] - lon) * mLon, (p.lat[i] - lat) * 111320) <= maxM) out.push([y, p.day[i], p.lon[i], p.lat[i]]); });
    }
  });
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
async function makeSpot(stack) {            // the pop-up shows the years switched on; a saved spot keeps its whole history
  await Promise.all(YEARS.filter(y => !pointData[y]).map(y => loadYear(y)));
  let hits = hitsAt(stack[0][0], stack[0][1], SPOT_STACK_M);
  if (hits.length === 0) hits = stack.map(s => [s[2], s[3], s[0], s[1]]);
  const first = hits[0], lat = first[3], lon = first[2];
  const near = nearestStreet({ lat: lat, lng: lon }, 60, false), facts = near !== null && near !== undefined ? streetFacts(near) : null;
  return { type: "point", id: "p|" + lat.toFixed(5) + "," + lon.toFixed(5), lat: lat, lon: lon, hits: hits.slice(0, 60).map(h => [h[0], h[1]]), block: near, name: facts ? facts.name : "", borough: facts ? facts.borough : "" };
}
function spotButton(stack) {
  const button = el("button", "save-spot");
  button.type = "button";
  const lat = stack[0][1], lon = stack[0][0];
  button.repaint = () => {
    const on = findSpot(lat, lon) !== null;
    if (on) setBoxedUnsave(button, bookmarkIcon(true), "Saved.", "Unsave"); else setSaveButton(button, bookmarkIcon(false), "Save this spot");
    button.classList.toggle("has-box", on);
  };
  button.addEventListener("click", async () => {
    const have = findSpot(lat, lon);
    if (have) { removeSaved(have.id); return; }
    button.disabled = true;
    try { addSaved(await makeSpot(stack)); } finally { button.disabled = false; }
  });
  button.repaint();
  liveSpotButtons = [button];
  return button;
}

// ---------- opening a saved item ----------
function openRoute(item) {                  // the two places and the way of travelling go back into the planner, and the routes are found again
  clearTimeout(plan.rerun);
  stopPick();
  [["from", item.from], ["to", item.to]].forEach(pair => {
    const end = pair[0], e = pair[1];
    $("route-" + end).value = e.query;
    plan.ends[end] = { query: e.query, lat: e.lat, lon: e.lon, label: e.label, full: e.full, others: [], pinned: e.pinned };
    updateMatch(end);
  });
  setMode(item.mode);
  drawPins();
  findRoutes();                             // when the routes arrive the page scrolls to them, as always
}
function pickBlockOfSpot(item) {            // the block a saved spot sits on turns orange, exactly as when the reader clicks that dot
  if (!ready) return;
  const own = item.block !== null && item.block !== undefined && shapes.has(item.block) ? item.block : nearestStreet({ lat: item.lat, lng: item.lon }, 60, false);
  if (own === null || own === undefined) return;
  if (state.street && state.street.ids.includes(own)) return;          // the whole street is already picked: it stays, as it does for a dot
  selectStreet(own);
}
function openSaved(item) {
  if (item.type === "route") { openRoute(item); return; }
  if (item.type === "point") {
    map.closePopup();
    map.setView([item.lat, item.lon], Math.max(map.getZoom(), 18));
    openStopPopup(item.hits.map(h => [item.lon, item.lat, h[0], h[1]]), item.lat, item.lon);
    pickBlockOfSpot(item);
    scrollToMap();
    return;
  }
  if (!ready) { savedMessage("The streets are still loading. Try again in a moment."); return; }
  if (item.type === "block") {
    if (!shapes.has(item.block)) { savedMessage("That street block is not in the data any more."); return; }
    selectStreet(item.block);
    map.fitBounds(L.latLngBounds(latlngsOf(item.block)), { padding: [60, 60], maxZoom: 17 });
    scrollToMap();
    return;
  }
  if (item.type === "borough") {
    const b = info ? info.boroughs.indexOf(item.name) : -1;
    if (b < 0 || !index || !index.byBorough[b].bounds) { savedMessage(info ? "That borough is not in the data any more." : "The street names are still loading. Try again in a moment."); return; }
    selectBorough(b);
    scrollToMap();
    return;
  }
  const row = searchLookup.get(item.id);
  if (!row) { savedMessage(info ? "That street is not in the data any more." : "The street names are still loading. Try again in a moment."); return; }
  showStreetRow(row);
  scrollToMap();
}
function showStreetRow(row) {               // the whole street: selected, named in the search bar, the map fitted to it
  selectNamedStreet(row);
  $("map-search-input").value = row.name;
  chosenName = row.name;
  updateClearButton();
}
function savedStreetOf(block) {             // a saved street that this block belongs to (only while the Saved layer is on), or null
  if (!state.savedOn || !info || block === null) return null;
  for (const item of saved) {
    if (item.type !== "street") continue;
    const row = searchLookup.get(item.id);
    if (row && row.ids.includes(block)) return { item: item, row: row };
  }
  return null;
}

// ---------- from the My Saves page: "Show on map" arrives here as map.html#saved=<id> ----------
function readHandoff() {
  const m = /^#saved=(.+)$/.exec(location.hash);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch (err) { return null; }
}
function applyHandoff() {                   // called once the street names have loaded (a block or a street needs them)
  if (handoff === null) return;
  const id = handoff;
  handoff = null;
  try { history.replaceState(null, "", location.pathname + location.search); } catch (err) { /* fine */ }
  const item = saved.find(s => s.id === id);
  if (!item) { savedMessage("That saved item is not in this browser's list any more."); return; }
  setSavedLayer(true, { tray: false });     // the saved places show on the map, the box stays closed
  openSaved(item);
}

function setupSaved() {
  loadSaved();
  if (!cameBack()) rememberTray(false);     // a fresh visit never inherits the box of an earlier one
  $("panel-save").addEventListener("click", () => { const c = currentSavable(); if (c) toggleSaved(c.item); });
  $("panel-clear").addEventListener("click", clearSelection);
  $("route-save").addEventListener("click", () => {
    if (!plan.result) return;
    if (plan.result.shown.length > 1) { if ($("route-save-menu").hidden) openSaveMenu(); else closeSaveMenu(true); return; }
    chooseSaveOption("A");                  // only one route was found: the button saves it, or takes it out again
  });
  $("route-save").addEventListener("keydown", e => { if (e.key === "ArrowDown" && plan.result && plan.result.shown.length > 1) { e.preventDefault(); openSaveMenu(); } });
  saveMenuItems().forEach(b => b.addEventListener("click", () => chooseSaveOption(b.dataset.pick)));
  $("route-save-menu").addEventListener("keydown", e => {
    const items = saveMenuItems(), at = items.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSaveMenu(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(at + 1) % items.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0].focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === "Tab") closeSaveMenu(false);
  });
  document.addEventListener("click", e => { if (!$("route-save-menu").hidden && !$("route-save-wrap").contains(e.target)) closeSaveMenu(false); });
  $("panel-saved-street").addEventListener("click", () => {
    const owner = savedStreetOf(state.pickedId);
    if (owner) showStreetRow(owner.row);
  });
  $("btn-saved").addEventListener("click", () => {
    const on = !state.savedOn;
    setSavedLayer(on, { tray: true });
    if (!on) $("saved-live").textContent = "Saved places are off the map.";
  });
  $("saved-close").addEventListener("click", () => {
    closeTray(true);
    $("saved-live").textContent = "The saved box is closed. Your saved places stay on the map until you press Saved again.";
  });
  window.addEventListener("storage", e => { if (e.key === Saved.KEY) { loadSaved(); renderSaved(); refreshSaveButtons(); } });   // another tab changed the list
  window.addEventListener("pageshow", e => { if (e.persisted) { loadSaved(); renderSaved(); refreshSaveButtons(); } });          // Back to a page the browser kept as it was: the list may have changed on My Saves meanwhile
  renderSaved();
}

// ============================================================
// 13. THE LAST VISIT: the page comes back as the reader left it (this device only, never sent anywhere)
// What is kept: years, map position, borough, comparison, picked street or block, chart or table, and the route fields.
// The routes themselves are not found again until the reader presses Find routes, so the page never contacts a service on its own.
// ============================================================
function readLastVisit() {                  // null when nothing usable is stored
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY));
    if (!v || typeof v !== "object") return null;
    const out = { years: null, view: null, borough: null, compare: null, street: null, block: null, table: false, route: null, saved: false, reported: false };
    if (Array.isArray(v.years)) { const ys = v.years.filter(y => YEARS.includes(y)); if (ys.length > 0) out.years = ys; }   // an empty choice would show a blank map, so it is not brought back
    const w = v.view;
    if (w && isFinite(w.lat) && isFinite(w.lng) && isFinite(w.zoom) && w.lat > 45.2 && w.lat < 45.9 && w.lng > -74.3 && w.lng < -73.1 && w.zoom >= 9 && w.zoom <= 19) out.view = { lat: Number(w.lat), lng: Number(w.lng), zoom: Number(w.zoom) };
    if (typeof v.borough === "string") out.borough = v.borough;
    if (typeof v.compare === "string") out.compare = v.compare;
    if (typeof v.street === "string") out.street = v.street;
    if (Number.isInteger(v.block)) out.block = v.block;
    out.table = v.table === true;
    out.saved = v.saved === true;
    out.reported = v.reported === true;
    if (v.route && typeof v.route === "object") out.route = v.route;
    return out;
  } catch (err) { return null; }
}
function endData(e) { return e ? { query: e.query, label: e.label, full: e.full || "", lat: e.lat, lon: e.lon, pinned: e.pinned === true } : null; }
function atWholeView() {                    // true while the map shows the whole study area, as it does on a first visit
  try {                                     // then no position is kept, so the next visit fits the whole Island to its own window size
    const c = map.getCenter(), lat = (ISLAND[0][0] + ISLAND[1][0]) / 2, lng = (ISLAND[0][1] + ISLAND[1][1]) / 2;
    return Math.abs(map.getZoom() - map.getBoundsZoom(ISLAND)) < 0.01 && Math.abs(c.lat - lat) < 0.02 && Math.abs(c.lng - lng) < 0.02;
  } catch (err) { return false; }
}
function writeLastVisit() {
  lastVisit.timer = 0;
  try {
    const c = map.getCenter();
    localStorage.setItem(LAST_KEY, JSON.stringify({
      years: [...state.years].sort(),
      view: atWholeView() ? null : { lat: Number(c.lat.toFixed(5)), lng: Number(c.lng.toFixed(5)), zoom: map.getZoom() },
      borough: state.borough === null ? null : info.boroughs[state.borough],
      compare: state.compare === null ? null : info.boroughs[state.compare],
      street: state.street ? "street|" + state.street.name + "|" + info.boroughs[state.street.boroughIndex] : null,
      block: state.pickedId,
      table: $("monthly-toggle").getAttribute("aria-pressed") === "true",
      saved: state.savedOn,
      reported: state.reportedOn,
      route: { from: $("route-from").value.slice(0, 200), to: $("route-to").value.slice(0, 200), mode: plan.mode, fromEnd: endData(plan.ends.from), toEnd: endData(plan.ends.to) }
    }));
  } catch (err) { /* storage is blocked: the page works, it just forgets */ }
}
function queueLastSave() {                  // a short wait, so a burst of changes is written once. Nothing is written before the last visit has been brought back.
  if (!lastVisit.ready) return;
  clearTimeout(lastVisit.timer);
  lastVisit.timer = setTimeout(writeLastVisit, 400);
}
function restoreSelection() {               // needs the street names: called once they have loaded
  const last = lastVisit.data;
  if (last) {
    const b = last.borough === null ? -1 : info.boroughs.indexOf(last.borough);
    if (b >= 0 && index.byBorough[b].bounds) {
      state.borough = b;
      $("borough").value = String(b);
      fillCompareMenu();
      const c = last.compare === null ? -1 : info.boroughs.indexOf(last.compare);
      if (c >= 0 && c !== b && index.byBorough[c].bounds) { state.compare = c; fillCompareMenu(); }
    }
    const row = last.street === null ? null : searchLookup.get(last.street);
    if (row) {
      selectNamedStreet(row, true);         // true: the map keeps the position it was restored to
      $("map-search-input").value = row.name;
      chosenName = row.name;
      updateClearButton();
    } else if (last.block !== null && shapes.has(last.block)) {
      state.pickedId = last.block;
      highlight();
    }
    if (last.table) $("monthly-toggle").click();
    if (last.saved) setSavedLayer(true, { tray: false });     // the saved places were on the map: they are again, but the box stays closed
    if (last.reported) setReportedLayer(true);                 // the reported potholes were on the map: they are again (only if reporting is switched on)
  }
  lastVisit.ready = true;
}
function restoreRoute(r) {                  // the fields and the way of travelling come back; the routes wait for a press of Find routes
  if (!r) return;
  const mode = MODE_WORDS[r.mode] ? r.mode : "car";
  if (mode !== plan.mode) setMode(mode);
  ["from", "to"].forEach(end => {
    const text = typeof r[end] === "string" ? r[end].slice(0, 200) : "", e = r[end + "End"];
    $("route-" + end).value = text;
    if (text !== "" && validEnd(e) && e.query === text) {
      plan.ends[end] = { query: text, lat: Number(e.lat), lon: Number(e.lon), label: e.label, full: typeof e.full === "string" ? e.full : "", others: [], pinned: e.pinned === true };
    }
    updateMatch(end);
  });
  drawPins();
  if (plan.ends.from && plan.ends.to) say("Your last trip is filled in. Press Find routes to see the routes again.");
}

// ============================================================
// 14. REPORTED POTHOLES: readers add them, everyone sees them, anyone can take one off the map
//     The shared list lives in Firebase (see reports.js). Nothing here runs, and the two buttons stay hidden,
//     until the four values in firebase-config.js are filled in.
// ============================================================
const REPORT_NEAR_M = 40;             // a report must be within this many metres of a street
const REPORT_SAME_M = 10;             // a click this close to an open report opens that report instead of making a second one
const REPORT_ZOOM = 16;               // the reader must be zoomed in this far to place a report (a real spot, not a guess)
const RP = {                          // every sentence the reporting feature shows, in one place
  clickSpot: "Click the map on the exact spot of the pothole.",
  zoomFirst: "Click near the pothole. The map zooms in, then click its exact spot.",
  outside: "That spot is outside the Montréal area. Click closer to the Island.",
  noStreet: "No street is near that spot. Click right on the road.",
  loading: "Still loading the street names. Try again in a moment.",
  already: "A reader already reported a pothole here. Its details are open.",
  tooMany: "You have sent a lot of reports in the last hour. Please try again later.",
  full: "The map is full right now. Mark some reports as patched to make room.",
  thanks: "Thank you. Your report is on the map for everyone until it is patched.",
  cantLoad: "The shared reports could not be loaded right now. Try again later.",
  cantSend: "The report could not be sent. Check your connection and try again.",
  cantChange: "That did not go through. Check your connection and try again.",
  patched: "Thank you. It is marked patched and is gone from the map.",
  removed: "The report was deleted and is gone from the map.",
  askDelete: { title: "Delete this report?", text: "This pothole report will be taken off the map for everyone.", go: "Delete report" }
};
// The mini pothole: an orange map pin with a cracked hole in it. The shapes are traced from the design image,
// in that picture's own numbers. The colours come from theme.css, so they follow light and dark mode.
const PIN = {
  body: "M215 281L143.1 182.5A90.2 90.2 0 1 1 288.2 183.4Z",
  rim: "M294 135L264 107L258 104L248 91L239 91L212 108L204 108L182 98L173 98L165 102L141 129L137 136L138 146L141 156L167 182L177 182L206 166L256 175L260 170L289 142Z",
  hole: "M269 139L245 114L202 116L167 132L168 135L193 150L240 155Z",
  cracks: "M155.6 201.4L175.9 170.3M256.2 170.2L284.8 189.8M147.2 79.6L170 104.1M259.2 104.1L278.6 75.8"
};
const PIN_SHAPES = '<path class="rp-pin" d="' + PIN.body + '"/><path class="rp-rim" d="' + PIN.rim + '"/><path class="rp-hole" d="' + PIN.hole + '"/><path class="rp-crack" d="' + PIN.cracks + '"/>';
const PIN_MARK = '<svg viewBox="116 36 200 282" aria-hidden="true" focusable="false"><ellipse class="rp-shadow" cx="216" cy="299.5" rx="65" ry="13.5"/><path class="rp-edge" d="' + PIN.body + '"/>' + PIN_SHAPES + '</svg>';   // on the map: the pin and its shadow
const PIN_ICON = '<svg class="rp-ico" viewBox="114 29 204 264" aria-hidden="true" focusable="false"><path class="rp-edge" d="' + PIN.body + '"/>' + PIN_SHAPES + '</svg>';                                                       // in the buttons: the pin alone (behind it, a path for the white edge that only the orange Report button shows)
const potholeIcon = L.divIcon({ className: "saved-mark report-mark", iconSize: [32, 45], iconAnchor: [16, 39], html: PIN_MARK });                                                      // the tip of the pin is the spot
const reportLayer = L.layerGroup();                                     // the pins: only on the map while the Reported button is on
const report = { mode: false, stop: null, list: [], loaded: false, temp: null, year: undefined, yearCells: null, tipClosed: false };   // year: undefined = still counting, null = not available, else this year's two totals
let reportToastTimer = 0;

const reportsOn = () => typeof Reports !== "undefined" && Reports.configured();
const boroughWords = borough => borough === "Other town" ? "A separate town" : borough;
const placeLine = (name, borough) => [name || "Unnamed street", borough === "Other town" ? "a separate town" : borough].filter(Boolean).join(", ");
const whenLine = ms => new Date(ms).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });

function reportMessage(text) {              // a short note at the bottom of the screen
  const box = $("report-toast");
  clearTimeout(reportToastTimer);
  box.textContent = text || "";
  box.hidden = !text;
  if (text) reportToastTimer = setTimeout(() => { box.hidden = true; }, 7000);
}

// ---------- the layer ----------
function drawReports() {
  reportLayer.clearLayers();
  report.list.forEach(r => {
    L.marker([r.lat, r.lon], { icon: potholeIcon, title: "Reported pothole: " + (r.street || "unnamed street"), alt: "Reported pothole", riseOnHover: true, zIndexOffset: 350 })
      .on("click", () => openReport(r)).addTo(reportLayer);
  });
  $("reported-count").textContent = state.reportedOn && report.loaded ? "(" + report.list.length + ")" : "";
}
const mapFull = () => report.loaded && report.list.length >= Reports.MAX_SHOWN;   // the map draws at most this many open reports, so a new one could vanish unseen
function startReports() {                   // starts listening: from now on the list updates by itself when anyone adds or closes a report
  if (report.stop) return;
  report.stop = Reports.subscribe(list => {
    report.list = list;
    report.loaded = true;
    drawReports();
    if (report.mode && mapFull()) { stopReporting(); reportMessage(RP.full); }     // the map filled up while the reader was reporting
  }, err => {
    console.warn("The reports could not be loaded:", err);
    reportMessage(RP.cantLoad);
    setReportedLayer(false);
  }, totals => { report.year = totals; paintYear(); });
  Reports.whoAmI().catch(() => {});         // so a pin the reader made earlier is known as theirs
}
function stopReports() {
  if (report.stop) { report.stop(); report.stop = null; }
  report.list = [];
  report.loaded = false;
  report.year = undefined;
  report.yearCells = null;
}
function setReportedLayer(on) {
  if (!reportsOn()) return;
  state.reportedOn = on;
  $("btn-reported").setAttribute("aria-pressed", String(on));
  if (on) {
    if (!map.hasLayer(reportLayer)) map.addLayer(reportLayer);
    startReports();
  } else {
    if (map.hasLayer(reportLayer)) map.removeLayer(reportLayer);
    stopReports();
    stopReporting();
  }
  drawReports();
  queueLastSave();
}

// ---------- this year's totals (shown at the bottom of a report's facts) ----------
function yearText(which) {
  if (report.year === undefined) return "Counting...";
  if (report.year === null) return "Not available";
  return String(report.year[which]);
}
function paintYear() {                       // a pop-up that is already open catches up when the totals arrive or change
  if (!report.yearCells) return;
  Object.keys(report.yearCells).forEach(k => { report.yearCells[k].textContent = yearText(k); });
}

// ---------- the pop-up box that asks again before something that cannot be undone ----------
function askConfirm(o) {                     // o = { title, text, go }: resolves true only when the reader presses the orange button
  const dlg = $("confirm-dialog"), go = $("confirm-go"), cancel = $("confirm-cancel");
  if (typeof dlg.showModal !== "function") return Promise.resolve(window.confirm(o.title + " " + o.text + " This action cannot be undone."));   // a very old browser without the pop-up box
  return new Promise(resolve => {
    let yes = false;
    const onGo = () => { yes = true; dlg.close(); };
    const onCancel = () => dlg.close();
    const onBackdrop = e => { if (e.target === dlg) dlg.close(); };             // a click on the dimmed page behind the box closes it
    const onClose = () => {                                                       // Escape, Cancel, the backdrop and the orange button all end here
      go.removeEventListener("click", onGo); cancel.removeEventListener("click", onCancel); dlg.removeEventListener("click", onBackdrop);
      resolve(yes);
    };
    $("confirm-h").textContent = o.title;
    $("confirm-p").textContent = o.text;
    go.textContent = o.go;
    go.addEventListener("click", onGo); cancel.addEventListener("click", onCancel); dlg.addEventListener("click", onBackdrop);
    dlg.addEventListener("close", onClose, { once: true });
    dlg.showModal();                                                              // the cursor starts on Cancel, the safe button
  });
}

// ---------- reading a report ----------
function openReport(r) {
  const me = Reports.uid();
  const sev = Reports.SEVERITIES.find(s => s.id === r.severity);
  const yr = report.year ? report.year.year : new Date().getFullYear();
  const cells = {};
  const box = el("div", "stop-popup report-popup");
  box.appendChild(el("strong", "", "Reported pothole"));
  const facts = el("dl", "rp-facts");
  [["Severity", sev ? sev.label : "Not given"],
   ["Reported by", me !== null && r.by === me ? "You" : "An anonymous reader"],
   ["Date added", r.at ? whenLine(r.at) : "Just now"],
   ["Street", r.street || "Unnamed street"],
   ["Borough", r.borough ? boroughWords(r.borough) : "Not given"],
   ["Coordinates", r.lat.toFixed(4) + ", " + r.lon.toFixed(4)],
   ["Reported in " + yr, yearText("reported")],        // this year's totals for the whole map, not just this spot
   ["Patched in " + yr, yearText("patched")]
  ].forEach((pair, i) => {
    const dd = el("dd", "", pair[1]);
    if (i === 6) cells.reported = dd;
    if (i === 7) cells.patched = dd;
    facts.append(el("dt", "", pair[0]), dd);
  });
  report.yearCells = cells;                  // so the two totals can update while the pop-up is open
  box.appendChild(facts);
  const err = el("p", "rp-error small");
  err.hidden = true;
  err.setAttribute("role", "alert");
  const row = el("div", "rp-actions rp-boxes");
  const act = (label, kind, work, thanks, ask) => {
    const b = el("button", "rp-btn rp-" + kind);                    // two boxes of the same shape: Mark it patched (cream, no symbol) and Delete this report (orange, with the bin)
    if (kind === "delete") b.append(Saved.binIcon());
    b.append(document.createTextNode(label));
    b.type = "button";
    const go = () => {
      row.querySelectorAll("button").forEach(x => { x.disabled = true; });
      err.hidden = true;
      work().then(() => { map.closePopup(); reportMessage(thanks); }).catch(e => {
        console.warn("The change was not sent:", e);
        row.querySelectorAll("button").forEach(x => { x.disabled = false; });
        err.textContent = RP.cantChange;
        err.hidden = false;
      });
    };
    b.addEventListener("click", () => {
      if (!ask) { go(); return; }
      askConfirm(ask).then(yes => { if (yes) go(); else b.focus(); });          // Cancel: nothing changes and the cursor goes back to the button
    });
    row.appendChild(b);
  };
  act("Mark it patched", "patched", () => Reports.markPatched(r), RP.patched);
  act("Delete this report", "delete", () => Reports.remove(r), RP.removed, RP.askDelete);
  box.append(err, row, el("p", "small", "Reported by a reader, not checked by the City. Anyone can mark it patched or delete it."));
  L.popup(Object.assign({ maxWidth: 290, offset: [0, -34] }, popupFit())).setLatLng([r.lat, r.lon]).setContent(box).openOn(map);
}

// ---------- making a report ----------
function clearTemp() { if (report.temp) { map.removeLayer(report.temp); report.temp = null; } }
function setReportBanner(text, feedback) {   // the little tip box under the Report button
  if (feedback) report.tipClosed = false;    // a problem with the click is shown even if the X was pressed
  $("report-banner-text").textContent = text;
  $("report-banner").hidden = !report.mode || report.tipClosed;
}
function startReporting() {
  if (!reportsOn()) return;
  if (!Reports.allowed()) { reportMessage(RP.tooMany); return; }
  if (mapFull()) { reportMessage(RP.full); return; }          // no room: say so, instead of saving a report that might not show
  stopPick();
  map.closePopup();
  report.mode = true;
  $("btn-report").setAttribute("aria-pressed", "true");
  map.getContainer().classList.add("is-picking");
  setReportedLayer(true);                    // the reader sees the reports already there, so no one is reported twice
  report.tipClosed = false;
  setReportBanner(map.getZoom() >= REPORT_ZOOM ? RP.clickSpot : RP.zoomFirst);
  if (window.matchMedia("(max-width: 1000px)").matches) $("map").scrollIntoView({ behavior: "smooth", block: "center" });   // on a phone the map is above the buttons
}
function stopReporting() {
  if (report.temp) map.closePopup();         // the "Report a pothole here?" question goes with it
  clearTemp();
  report.mode = false;
  $("btn-report").setAttribute("aria-pressed", "false");
  map.getContainer().classList.remove("is-picking");
  report.tipClosed = false;
  $("report-banner").hidden = true;
}
function placeReport(latlng) {               // the reader clicked the map while reporting
  if (mapFull()) { stopReporting(); reportMessage(RP.full); return; }
  if (!inArea(latlng.lat, latlng.lng)) { setReportBanner(RP.outside, true); return; }
  if (!ready) { setReportBanner(RP.loading, true); return; }
  if (map.getZoom() < REPORT_ZOOM) { map.setView(latlng, REPORT_ZOOM + 1); setReportBanner(RP.clickSpot); return; }
  const same = report.list.find(r => metresBetween({ lat: r.lat, lon: r.lon }, { lat: latlng.lat, lon: latlng.lng }) <= REPORT_SAME_M);
  if (same) { setReportBanner(RP.already, true); openReport(same); return; }
  const id = nearestStreet(latlng, REPORT_NEAR_M, false);
  const facts = id === null ? null : streetFacts(id);
  if (id === null) { setReportBanner(RP.noStreet, true); return; }
  if (!facts) { setReportBanner(RP.loading, true); return; }
  setReportBanner(RP.clickSpot);
  confirmReport(latlng, facts);
}
function confirmReport(latlng, facts) {
  const box = el("div", "stop-popup report-popup");
  box.appendChild(el("strong", "", "Report a pothole here?"));
  box.appendChild(el("p", "rp-place", placeLine(facts.name, facts.borough)));
  box.appendChild(el("p", "rp-ask", "How bad is it?"));
  let chosen = null;
  const go = el("button", "btn btn-dark", "Report it"), no = el("button", "btn", "Cancel");
  go.type = no.type = "button";
  go.disabled = true;                        // until the reader says how bad it is
  const group = el("div", "rp-sev");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "How bad is it?");
  Reports.SEVERITIES.forEach(s => {
    const b = el("button", "rp-opt");
    b.type = "button";
    b.dataset.id = s.id;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", "false");
    b.append(el("span", "rp-opt-name", s.label), el("span", "rp-opt-hint", s.hint));
    b.addEventListener("click", () => {
      chosen = s.id;
      group.querySelectorAll(".rp-opt").forEach(o => o.setAttribute("aria-checked", String(o === b)));
      go.disabled = false;
    });
    group.appendChild(b);
  });
  box.appendChild(group);
  box.appendChild(el("p", "small", "Everyone who opens this map will see it until it is patched. No name or email is kept."));
  const err = el("p", "rp-error small");
  err.hidden = true;
  err.setAttribute("role", "alert");
  go.addEventListener("click", () => {
    if (chosen === null) return;
    go.disabled = no.disabled = true;
    group.querySelectorAll(".rp-opt").forEach(o => { o.disabled = true; });
    go.textContent = "Sending...";
    err.hidden = true;
    Reports.add({ lat: latlng.lat, lon: latlng.lng, street: facts.name, borough: facts.borough, severity: chosen }).then(() => {
      stopReporting();
      reportMessage(RP.thanks);
    }).catch(e => {
      console.warn("The report was not sent:", e);
      go.disabled = no.disabled = false;
      group.querySelectorAll(".rp-opt").forEach(o => { o.disabled = false; });
      go.textContent = "Try again";
      err.textContent = RP.cantSend;
      err.hidden = false;
    });
  });
  no.addEventListener("click", () => { map.closePopup(); clearTemp(); });
  const row = el("div", "rp-actions");
  row.append(go, no);
  box.append(err, row);
  L.popup(Object.assign({ maxWidth: 290, offset: [0, -34] }, popupFit())).setLatLng(latlng).setContent(box).openOn(map);
  clearTemp();                               // after the pop-up opens: opening it closes the old one, which clears the pin
  report.temp = L.marker(latlng, { icon: potholeIcon, interactive: false, keyboard: false, opacity: 0.7, zIndexOffset: 400 }).addTo(map);
}

function setupReports() {
  if (!reportsOn()) return;                  // no Firebase values yet: the buttons stay hidden and the page works as before
  $("btn-reported").insertAdjacentHTML("afterbegin", PIN_ICON);          // the mini pothole, drawn once here so the buttons and the map share it
  $("btn-report").insertAdjacentHTML("afterbegin", PIN_ICON);
  document.querySelector(".mapwrap").classList.add("has-report");        // the search bar makes room for the orange button
  ["btn-reported", "btn-report", "help-reports"].forEach(id => { $(id).hidden = false; });
  $("btn-reported").addEventListener("click", () => setReportedLayer(!state.reportedOn));
  $("btn-report").addEventListener("click", () => { if (report.mode) stopReporting(); else startReporting(); });
  $("report-banner-cancel").addEventListener("click", stopReporting);
  $("report-banner-close").addEventListener("click", () => {      // the X hides the tip only: the reader can still click the map to place a report
    report.tipClosed = true;
    $("report-banner").hidden = true;
    $("btn-report").focus();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && report.mode) stopReporting(); });
  map.on("popupclose", clearTemp);           // closing the question with its x takes the pin away too
}

// ============================================================
// 15. START
// ============================================================
loadSettings();
refreshPalette();
applyTheme(state.theme);           // sets the moon/sun button and the colours
buildChips();
setupSliders();
setupSearch();
setupHelp();
setupRoute();
setupSaved();
setupReports();
restoreRoute(lastVisit.data && lastVisit.data.route);
window.addEventListener("pagehide", () => { rememberTray(!$("saved").hidden); if (lastVisit.ready) { clearTimeout(lastVisit.timer); writeLastVisit(); } });   // the last change is never lost on closing
updateZoomState();
renderAll();
start();