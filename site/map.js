// What the Hole? | Map & Statistics page
// What this file does:
//   1. draws the Island map, then the streets coloured AND sized by how many patch stops they had
//   2. lets the reader switch each year on and off, pick a borough, and reset the view
//   3. at street level (zoom 15 and closer) draws one dot per patch stop
//   4. shows the numbers (the side panel, a monthly chart and a top-5 busiest-streets list)
//      for the whole Island, for one borough, or for the street block the reader clicks
//   5. remembers display settings (theme, dot size, dot opacity) on this device only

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
const STORAGE_KEY = "wth-settings";                  // the one thing this page saves in the browser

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
  opacity: 80               // dot opacity in percent
};

// ============================================================
// 2. SAVED SETTINGS and THEME (this device only, never sent anywhere)
// ============================================================
function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (err) { saved = {}; }
  if (saved.size >= 2 && saved.size <= 12) state.size = Math.round(saved.size);
  if (saved.opacity >= 20 && saved.opacity <= 100) state.opacity = Math.round(saved.opacity);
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
function refreshPalette() {
  palette = {
    year: {},
    street: [1, 2, 3, 4, 5].map(i => cssVar("--s" + i)),
    outline: cssVar("--outline"),
    halo: cssVar("--text"),        // the outline of the picked street: dark (light mode) or cream (dark mode)
    pick: cssVar("--pick")         // the centre of the picked street's line: orange (a little lighter in dark mode)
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
map.fitBounds(ISLAND);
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

// Three layers on top of the basemap, in this order: streets, then dots, then the clicked street.
map.createPane("streets").style.zIndex = 420;
map.createPane("picked").style.zIndex = 440;                      // the orange line of the picked street...
map.createPane("dots").style.zIndex = 450;                        // ...with the dots drawn over it
const pickedLayer = L.layerGroup().addTo(map);                 // the clicked street (two ordinary Leaflet lines)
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
        restyleStreets();
        renderAll();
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
      row.addEventListener("mousedown", e => e.preventDefault());      // keep the cursor in the box, so the list does not close before the click lands
      row.addEventListener("mousemove", () => { if (searchActive !== i) setActiveResult(i); });
      row.addEventListener("click", () => chooseResult(item));
      list.appendChild(row);
    });
    status.textContent = items.length + (items.length === 1 ? (isRecent ? " recent search" : " result") : (isRecent ? " recent searches" : " results")) + ". Use the up and down arrow keys, then Enter.";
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

function forgetSearches() {        // the "Clear" button: empties the memory
  saveRecents([]);
  closeSearch();
  $("search-status").textContent = "Recent searches cleared.";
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
    } else if (e.key === "Escape") {
      e.preventDefault();                          // Chrome would empty a search box by itself on Escape; here the first press only closes the list
      if (open) closeSearch(); else if (input.value !== "") clearSearch();
    }
  });
  $("search-clear").addEventListener("click", () => { clearSearch(); input.focus(); });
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
  if (hoverQueued) return;
  hoverQueued = true;
  requestAnimationFrame(() => { hoverQueued = false; if (lastHover) updatePointer(lastHover); });
});
map.on("mouseout", () => { lastHover = null; setPointer(false); });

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
  const top = Math.max(76, Math.round(bar.bottom - box.top) + 12);
  return { autoPanPaddingTopLeft: [12, top], autoPanPaddingBottomRight: [12, 12], maxHeight: Math.max(140, Math.round(box.height) - top - 70) };
}

function showDot(d) {
  const stack = stackAt(d);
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
  const link = el("a", "", "About this data");
  link.href = SOURCE_URL;
  link.target = "_blank";
  link.rel = "noopener";
  const linkLine = el("p", "small");
  linkLine.appendChild(link);
  box.append(el("p", "small", "A City crew's mechanized patcher logged each stop. One stop can cover several potholes, and the point is placed on the nearest street."), linkLine);
  L.popup(Object.assign({ maxWidth: 260, offset: [0, -4] }, popupFit())).setLatLng([d[1], d[0]]).setContent(box).openOn(map);
}

map.on("click", function (e) {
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

function selectNamedStreet(item) { // a whole street, picked in the search bar. The Borough menu does not change.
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
  map.fitBounds(state.street.bounds, { padding: [40, 40], maxZoom: 17 });
  renderAll();
}

function showNoStreet() {
  state.pickedId = null;
  state.street = null;
  clearSearchBox();
  highlight();
  renderAll("No street within reach of that click. Zoom in and click on a street.");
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
}

function addLine(box, text, label) {      // an optional label is shown in bold, the rest of the line stays as it is
  const p = el("p");
  if (label) p.appendChild(el("strong", "", label));
  p.appendChild(document.createTextNode(text));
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
    if (blocks > 0) addLine(box, " PCI about " + Math.round(weighted / surveyed) + " out of 100 (average of " + blocks + (blocks === 1 ? " surveyed block" : " surveyed blocks") + "). PCI means Pavement Condition Index: 100 is best, 0 is worst.", "Pavement condition:");
    else addLine(box, "No pavement score for this street. The City surveyed local streets in 2022 and main roads in 2024.");
  }
  if (facts) {
    if (facts.length > 0 && state.years.size > 0) {
      addLine(box, "About " + fmt(Math.round(total / (facts.length / 1000))) + " stops per km of street, " + years + ".");
    }
    if (facts.pci !== null && facts.pci !== undefined) {
      addLine(box, " PCI " + facts.pci + " out of 100 (" + facts.pciYear + " survey). PCI means Pavement Condition Index: 100 is best, 0 is worst.", "Pavement condition:");
      if (facts.iri !== null && facts.iri !== undefined) {
        addLine(box, " " + facts.iri + ". Higher is rougher.", "Roughness (IRI):");
      }
    } else {
      addLine(box, "No pavement score for this block. The City surveyed local streets in 2022 and main roads in 2024.");
    }
  }

  // a street is picked: a link to see its whole borough (picking a street never changes the Borough menu by itself)
  const more = $("panel-more");
  more.textContent = "";
  more.hidden = true;
  const linkBorough = street ? street.boroughIndex : facts ? facts.boroughIndex : null;
  if (linkBorough !== null && info.boroughs[linkBorough] !== "Other town" && state.borough !== linkBorough && index && index.byBorough[linkBorough].bounds) {
    const button = el("button", "linkbtn", "See the rest of " + info.boroughs[linkBorough]);
    button.type = "button";
    button.addEventListener("click", () => selectBorough(linkBorough));
    more.appendChild(button);
    more.hidden = false;
    more.style.margin = "12px 0 0";
  }

  let note = "One stop can cover several potholes. Each stop is placed on the nearest street. Repairs the boroughs do themselves are not in the City's file.";
  if (kind === "island" && summary) {
    note += " " + fmt(summary.cleaning.not_matched) + " of " + fmt(summary.cleaning.rows_kept) +
      " stops were more than " + summary.cleaning.snap_limit_m + " m from any street, so they are left out.";
  }
  $("panel-note").textContent = note;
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
    slot.appendChild(el("p", "rank-note", "Click a street on the map to see where it ranks here."));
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
}

function buildChips() {            // one button per year
  const bar = $("chips");
  YEARS.forEach(y => {
    const chip = el("button", "chip");
    chip.type = "button";
    chip.dataset.year = y;
    chip.setAttribute("aria-pressed", "true");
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
// 11. START
// ============================================================
loadSettings();
refreshPalette();
applyTheme(state.theme);           // sets the moon/sun button and the colours
buildChips();
setupSliders();
setupSearch();
setupHelp();
updateZoomState();
renderAll();
start();