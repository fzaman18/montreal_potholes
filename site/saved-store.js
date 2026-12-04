/* What the Hole? | the saved items, shared by the map page and the My Saves page.
   One place keeps the list (in this browser only, never sent anywhere) and draws the cards,
   so a card looks and reads the same on both pages.

   Each saved item keeps a small snapshot of its numbers (name, borough, length, stops per year)
   and the day it was saved, so the My Saves page can show it without loading any map data.
   The City's numbers never change, so the snapshot cannot go out of date.

   Types:  point  (a patch spot: a place, with every date it was patched)
           block  (one street block)
           street (a whole street, from the search bar)
           borough (a whole borough: its name, number of street blocks, length and stops by year)
           route  (a trip: two places, a way of travelling, and the routes the reader chose to keep: Route A (the fastest),
                   Route B (the alternative) or both. Each kept route has its own line and its time, length and patching stops) */
(function () {
  "use strict";

  const KEY = "wth-saved";
  const MAX = 40;                                     // the list never holds more than this
  const YEARS = [2021, 2022, 2023, 2024, 2025];
  const AREA = { south: 45.30, north: 45.85, west: -74.15, east: -73.30 };   // the same box the map offers places in
  const MODES = { car: "By car", bike: "By bike", foot: "On foot" };

  // the five kinds, in the order the My Saves page lists them
  const TYPES = [
    { id: "point", label: "Patch spot", plural: "Patch spots", about: "A single place the City patched, with every date." },
    { id: "block", label: "Street block", plural: "Street blocks", about: "One block of a street, with its stops by year." },
    { id: "street", label: "Street", plural: "Streets", about: "A whole street, added up block by block." },
    { id: "borough", label: "Borough", plural: "Boroughs", about: "A whole borough, added up street by street." },
    { id: "route", label: "Route", plural: "Routes", about: "A trip you plan to make again." }
  ];
  const typeOf = id => TYPES.find(t => t.id === id) || TYPES[0];

  // ---------- small helpers ----------
  const NS = "http://www.w3.org/2000/svg";
  const BIN = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L17.5 7"/><path d="M10 11v6M14 11v6"/></svg>';
  function binIcon(extra) {                   // the bin that goes with every Remove (and Delete); extra = a class that says where it sits
    const holder = document.createElement("span");
    holder.innerHTML = BIN;
    const s = holder.firstChild;
    s.setAttribute("class", "bin-ico" + (extra ? " " + extra : ""));
    return s;
  }
  function bookmarkIcon(extra) {              // the little outline bookmark that goes with every Unsave (same size and line as the bin that goes with Remove)
    const s = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false", "class": "bin-ico bm-ico" + (extra ? " " + extra : "") });
    s.appendChild(svgEl("path", { d: BOOKMARK_PATH }));
    return s;
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function svgEl(tag, attrs) {
    const node = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(k => node.setAttribute(k, attrs[k]));
    return node;
  }
  const fmt = n => Number(n).toLocaleString("en-CA");
  const perKm = x => x.toLocaleString("en-CA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const inArea = (lat, lon) => lat >= AREA.south && lat <= AREA.north && lon >= AREA.west && lon <= AREA.east;
  const dateFromDay = (year, day) => new Date(Date.UTC(year, 0, day)).toLocaleDateString("en-CA", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
  const boroughLabel = name => name === "Other town" ? "A separate town" : name;

  // ---------- the symbols ----------
// Five symbols, one per kind, shared by the map, the filter buttons, the card labels and the headings:
//   a star badge (patch spot), a road badge (street block), a construction-striped bar (whole street), crossing gold street lines (borough), a route with a start ring and a finish flag.
// Colours come from the page's CSS (gold, dark ink, white), so they follow light and dark mode.
function starPath(cx, cy, R, r) {                   // a five-point star
  let d = "";
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R;
    d += (i ? "L" : "M") + (cx + rad * Math.cos(a)).toFixed(2) + " " + (cy + rad * Math.sin(a)).toFixed(2);
  }
  return d + "Z";
}
function checkers(x, y, cols, rows, w, h) {          // the little black and white squares of a finish flag
  let out = '<rect class="sv-white sv-edge" x="' + x + '" y="' + y + '" width="' + (cols * w) + '" height="' + (rows * h) + '"/>';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if ((r + c) % 2 === 0) out += '<rect class="sv-ink" x="' + (x + c * w) + '" y="' + (y + r * h) + '" width="' + w + '" height="' + h + '"/>';
  return out;
}
const ROAD_BADGE = '<rect class="sv-ink sv-goldrim" x="3" y="3" width="26" height="26" rx="7"/><path class="sv-gold" d="M12 7.4h8l4.4 17.2H7.6z"/><path class="sv-dashes" d="M16 9.6v2.8M16 15v3M16 20.6v2.6"/>';
const SV = {
  point: { vb: "0 0 32 32", body: '<circle class="sv-ink sv-ringed" cx="16" cy="16" r="13"/><path class="sv-gold sv-soft" d="' + starPath(16, 16.7, 8.2, 3.5) + '"/>' },
  block: { vb: "0 0 32 32", body: ROAD_BADGE },
  street: { vb: "0 0 56 20", body: '<rect class="sv-gold sv-casing" x="2" y="2.4" width="52" height="15.2" rx="7.6"/><path class="sv-slashes" d="M13 14.6l3.2-9.2M19.4 14.6l3.2-9.2M25.8 14.6l3.2-9.2M32.2 14.6l3.2-9.2M38.6 14.6l3.2-9.2"/>' },
  borough: { vb: "0 0 32 32", body: '<path class="sv-gridcase" d="M11 3V29M21 3V29M3 11H29M3 21H29"/><path class="sv-gridline" d="M11 3V29M21 3V29M3 11H29M3 21H29"/>' },
  route: { vb: "0 0 64 32", body: '<path class="sv-trace" d="M13 25H31V14H46"/><path class="sv-line" d="M13 25H31V14H46"/><circle class="sv-gold sv-casing" cx="9" cy="25" r="5.4"/><circle class="sv-ink" cx="9" cy="25" r="2.1"/><path class="sv-pole" d="M47 15V3.5"/>' + checkers(47, 3.5, 4, 3, 3, 2.8) }
};
const BOOKMARK_PATH = "M6.5 2.8h11A1.5 1.5 0 0 1 19 4.3v16.9l-7-4.7-7 4.7V4.3a1.5 1.5 0 0 1 1.5-1.5z";
const PLAIN = { bookmark: BOOKMARK_PATH };           // the outline bookmark on the Save buttons (orange when not saved, gold and filled when saved)
const PLAIN_VB = { bookmark: "3.8 1.6 16.4 20.8" };  // tight around the bookmark, so it sits close to its words
function icon(name, opts) {                         // opts.on fills the bookmark (used by the Save buttons)
  const kind = SV[name];
  const s = svgEl("svg", { viewBox: kind ? kind.vb : (PLAIN_VB[name] || PLAIN_VB.bookmark), "aria-hidden": "true", focusable: "false", "class": "save-ico ico-" + name + (opts && opts.on ? " on" : "") });
  if (kind) s.innerHTML = kind.body;
  else s.appendChild(svgEl("path", { d: PLAIN[name] || PLAIN.bookmark }));
  return s;
}
// the marks on the map (HTML for a Leaflet divIcon). Sizes and anchors are chosen in map.js.
const MARKS = {
  star: '<svg viewBox="0 0 36 42" aria-hidden="true" focusable="false"><ellipse class="sv-shadow" cx="18" cy="37" rx="10" ry="2.6"/><circle class="sv-ink sv-ringed" cx="18" cy="18" r="14.5"/><path class="sv-gold sv-soft" d="' + starPath(18, 18.8, 9.2, 3.9) + '"/></svg>',
  road: '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">' + ROAD_BADGE + '</svg>',
  ring: '<svg viewBox="0 0 28 28" aria-hidden="true" focusable="false"><circle class="sv-gold sv-casing" cx="14" cy="14" r="9"/><circle class="sv-ink" cx="14" cy="14" r="3.5"/></svg>',
  flag: '<svg viewBox="0 0 34 44" aria-hidden="true" focusable="false"><ellipse class="sv-shadow" cx="7" cy="40" rx="5" ry="1.6"/><path class="sv-pole" d="M7 40V4"/>' + checkers(7, 4, 5, 4, 4.6, 4) + '</svg>'
};

// ---------- what is kept, and reading it back safely ----------
  function cleanEnd(e) {
    return { query: String(e.query || e.label).slice(0, 200), label: String(e.label).slice(0, 200), full: typeof e.full === "string" ? e.full.slice(0, 300) : "", lat: Number(e.lat), lon: Number(e.lon), pinned: e.pinned === true };
  }
  const validEnd = e => !!e && typeof e.label === "string" && e.label !== "" && isFinite(e.lat) && isFinite(e.lon) && inArea(Number(e.lat), Number(e.lon));
  const validHits = list => Array.isArray(list) && list.length > 0 && list.length <= 60 && list.every(h => Array.isArray(h) && YEARS.includes(h[0]) && h[1] >= 1 && h[1] <= 366);
  const text = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
  const lineOf = v => (Array.isArray(v) && v.length >= 2 && v.length <= 400 && v.every(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && p[0] > 44.5 && p[0] < 46.5 && p[1] > -75 && p[1] < -72))
    ? v.map(p => [Number(Number(p[0]).toFixed(5)), Number(Number(p[1]).toFixed(5))]) : null;     // a route, as a line to draw on the map
  const routesOf = (v, oldLine) => {               // the routes that were kept: Route A and/or Route B, each with its time, length, stops and line, as they were when saved
    if (!Array.isArray(v) || v.length < 1 || v.length > 2) return null;
    if (!v.every(r => r && isFinite(r.dur) && r.dur > 0 && isFinite(r.dist) && r.dist > 0)) return null;
    const one = (r, name, line) => ({ name: name, dur: Math.round(r.dur), dist: Math.round(r.dist), stops: Number.isInteger(r.stops) && r.stops >= 0 ? r.stops : null, line: line });
    if (!v.every(r => r.name === "A" || r.name === "B")) return [one(v[0], "A", lineOf(oldLine))];     // saved before routes were kept one by one: only Route A's line was ever kept, so only Route A counts as saved
    const seen = new Set(), list = [];
    v.forEach(r => { if (!seen.has(r.name)) { seen.add(r.name); list.push(one(r, r.name, lineOf(r.line))); } });
    return list.sort((a, b) => a.name < b.name ? -1 : 1);                                              // Route A first
  };
  const countsOf = v => Array.isArray(v) && v.length === YEARS.length && v.every(n => isFinite(n) && n >= 0) ? v.map(n => Math.round(n)) : null;
  const lengthOf = v => isFinite(v) && v >= 0 ? Math.round(Number(v)) : null;

  function clean(list) {                              // anything damaged or odd is dropped, never trusted
    if (!Array.isArray(list)) return [];
    const out = [], seen = new Set();
    list.forEach(it => {
      if (!it || typeof it.id !== "string" || it.id === "" || seen.has(it.id)) return;
      let c = null;
      if (it.type === "point" && isFinite(it.lat) && isFinite(it.lon) && inArea(Number(it.lat), Number(it.lon)) && validHits(it.hits)) {
        c = { type: "point", id: it.id, lat: Number(it.lat), lon: Number(it.lon), hits: it.hits.map(h => [h[0], h[1]]), block: Number.isInteger(it.block) ? it.block : null, name: text(it.name, 200), borough: text(it.borough, 100) };
      } else if (it.type === "block" && Number.isInteger(it.block)) {
        c = { type: "block", id: it.id, block: it.block, name: text(it.name, 200), borough: text(it.borough, 100), length: lengthOf(it.length), counts: countsOf(it.counts) };
      } else if (it.type === "street" && typeof it.name === "string" && it.name !== "" && typeof it.borough === "string") {
        c = { type: "street", id: it.id, name: it.name.slice(0, 200), borough: it.borough.slice(0, 100), length: lengthOf(it.length), counts: countsOf(it.counts), blocks: Number.isInteger(it.blocks) && it.blocks >= 0 ? it.blocks : null };
      } else if (it.type === "borough" && typeof it.name === "string" && it.name !== "") {
        c = { type: "borough", id: it.id, name: it.name.slice(0, 200), length: lengthOf(it.length), counts: countsOf(it.counts), blocks: Number.isInteger(it.blocks) && it.blocks >= 0 ? it.blocks : null };
      } else if (it.type === "route" && validEnd(it.from) && validEnd(it.to) && MODES[it.mode]) {
        const routes = routesOf(it.routes, it.line);
        c = { type: "route", id: it.id, mode: it.mode, from: cleanEnd(it.from), to: cleanEnd(it.to), routes: routes, line: routes ? null : lineOf(it.line) };     // a bare line is only kept for an old save that has no numbers
      }
      if (c) {
        if (isFinite(it.at) && it.at > 0) c.at = Math.round(Number(it.at));       // the day it was saved (milliseconds since 1970)
        seen.add(c.id);
        out.push(c);
      }
    });
    return out.slice(0, MAX);
  }
  function load() {
    try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch (err) { return []; }
  }
  function persist(list) {                            // false when the browser refuses to keep it
    try {
      if (list.length > 0) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY);
      return true;
    } catch (err) { return false; }
  }

  // ---------- words for one saved item ----------
function minutesText(seconds) {                     // the same wording as the route cards on the map page
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min";
}
function lengthText(metres) { return metres < 1000 ? Math.round(metres) + " m" : (metres / 1000).toFixed(1) + " km"; }
function shortPlace(label) {                        // "Concordia University, 7141, Sherbrooke Street West" -> "Concordia University"
  const parts = String(label).split(",").map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return String(label);
  return /^\d+[a-z]?$/i.test(parts[0]) && parts[1] ? parts[0] + " " + parts[1] : parts[0];      // an address starts with its number: keep the street too
}
function fullTitle(item) { return item.type === "route" ? item.from.label + " to " + item.to.label : title(item); }
function title(item) {
  if (item.type === "route") return shortPlace(item.from.label) + " to " + shortPlace(item.to.label);
  if (item.type === "street" || item.type === "borough") return item.name;
  if (item.type === "block") return item.name || "Street block";
  return item.name && item.name !== "Unnamed street" ? item.name : "Patch spot";
}
function sub(item) {
  if (item.type === "borough") {                    // "914 street blocks, 91 km"
    const parts = [];
    if (item.blocks) parts.push(fmt(item.blocks) + (item.blocks === 1 ? " street block" : " street blocks"));
    if (item.length !== null && item.length !== undefined) parts.push(fmt(Math.round(item.length / 1000)) + " km");
    return parts.join(", ");
  }
  if (item.type === "route") return MODES[item.mode] + (item.routes ? " | " + lengthText(item.routes[0].dist) : "");
  const where = item.borough ? boroughLabel(item.borough) : "";
  if (item.type === "block") return [where, item.length !== null && item.length !== undefined ? "block of " + fmt(item.length) + " m" : ""].filter(Boolean).join(" | ");
  if (item.type === "street") return [where, item.blocks ? fmt(item.blocks) + (item.blocks === 1 ? " block" : " blocks") : ""].filter(Boolean).join(" | ");
  return where;
}
function savedOn(item, short) {                     // "December 2, 2026" ("Dec 2, 2026" when short), or "" for an item saved before dates were kept
  if (!item.at) return "";
  return new Date(item.at).toLocaleDateString("en-CA", { year: "numeric", month: short ? "short" : "long", day: "numeric" });
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function whenOf(item) {                             // { year: 2026, month: 11 } (month 0 to 11) for the month and year filters, or null for a save from before dates were kept
  if (!item.at) return null;
  const d = new Date(item.at);
  return { year: d.getFullYear(), month: d.getMonth() };
}
function totalOf(item) { return item.counts ? item.counts.reduce((a, n) => a + n, 0) : null; }

// ---------- one card ----------
function yearBars(card, counts) {                   // the same coloured bar and year numbers as a route card
  const total = counts.reduce((a, n) => a + n, 0);
  const bar = el("div", "rc-bar" + (total === 0 ? " is-empty" : ""));
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", "Stops by year: " + YEARS.map((y, i) => y + ", " + counts[i]).join("; "));
  YEARS.forEach((y, i) => {
    if (counts[i] === 0) return;
    const piece = el("span");
    piece.style.setProperty("--n", String(counts[i]));
    piece.style.setProperty("--c", "var(--c" + y + ")");
    bar.appendChild(piece);
  });
  const years = el("ul", "rc-years");
  const wide = counts.some(n => n >= 1000);          // a number of 1,000 or more is too wide for five columns (boroughs, long streets): the years wrap, three across, then two
  years.style.setProperty("--cols", String(wide ? 3 : YEARS.length));
  if (wide) years.classList.add("is-wrapped");
  YEARS.forEach((y, i) => {
    const li = el("li"), name = el("span", "rc-year"), swatch = el("i", "rc-sw");
    swatch.style.setProperty("--c", "var(--c" + y + ")");
    name.append(swatch, document.createTextNode(String(y)));
    li.append(name, el("strong", "rc-n", fmt(counts[i])));
    years.appendChild(li);
  });
  card.append(bar, years);
}
function routeLines(item) {                         // the lines to draw on the map for a saved route: [{ name: "A", line }, { name: "B", line }], the ones that were kept
  if (item.routes) return item.routes.filter(r => r.line).map(r => ({ name: r.name, line: r.line }));
  return item.line ? [{ name: "A", line: item.line }] : [];
}
function routeKey(dashed) {                         // the same little line sample as on the route cards: solid for Route A, dashed for Route B
  const key = svgEl("svg", { "class": "rc-key", viewBox: "0 0 38 14", "aria-hidden": "true" });
  const x1 = dashed ? 2 : 7, x2 = dashed ? 36 : 31;
  const style = dashed ? { "stroke-dasharray": "8 5", "stroke-linecap": "butt" } : { "stroke-linecap": "round" };
  key.appendChild(svgEl("line", Object.assign({ x1: x1, y1: 7, x2: x2, y2: 7, "stroke-width": 12, style: "stroke:var(--text)" }, style)));
  key.appendChild(svgEl("line", Object.assign({ x1: x1, y1: 7, x2: x2, y2: 7, "stroke-width": 7, style: "stroke:var(--pick)" }, style)));
  return key;
}
function routeRows(li, item) {                      // Route A and the alternative: its line sample, its time, its stops and its stops per km
  if (!item.routes) { li.appendChild(el("p", "rc-wait", "Open the route to see its times and stops.")); return; }
  const list = el("ul", "sc-routes");
  item.routes.forEach((r, i) => {
    const row = el("li", "sc-rt"), head = el("div", "sc-rt-head"), stats = el("div", "sc-rt-stats"), km = r.dist / 1000;
    row.dataset.route = String(i);
    head.append(routeKey(r.name === "B"), el("strong", "sc-rt-name", "Route " + r.name), el("span", "sc-rt-time", minutesText(r.dur)));
    const stat = (value, label) => { const s = el("span", "sc-rt-stat"); s.append(el("strong", "", value), document.createTextNode(" " + label)); return s; };
    stats.append(stat(r.stops === null ? "–" : fmt(r.stops), r.stops === 1 ? "stop" : "stops"), stat(r.stops === null || km <= 0 ? "–" : perKm(r.stops / km), "per km"));
    row.append(head, stats);
    list.appendChild(row);
  });
  li.appendChild(list);
}
/* opts.compact   a smaller card (the box on the map page): the same facts, a tighter layout, a shorter date
   opts.showHref  (item) -> a web address: "Show on map" is then a link (the My Saves page)
   opts.onShow    (item) -> called by the "Show on map" or "Open route" button (the map page)
   opts.onRemove  (item) -> called by "Remove"                                                   */
function card(item, opts) {
  opts = opts || {};
  const li = el("li", "saved-card kind-" + item.type + (opts.compact ? " compact" : ""));
  li.dataset.id = item.id;
  li.dataset.type = item.type;
  const name = title(item), kind = typeOf(item.type);
  const top = el("p", "sc-type");
  top.append(icon(item.type), document.createTextNode(kind.label));
  const heading = el("h4", "sc-title", name);
  if (item.type === "route") heading.title = fullTitle(item);
  li.append(top, heading);
  const where = sub(item);
  if (where) li.appendChild(el("p", "sc-sub", where));

  if (item.type === "route") {
    routeRows(li, item);
  } else if (item.type === "point") {
    const stats = el("div", "rc-stats"), one = el("div");
    one.append(el("p", "rc-label", "Patching stops at this spot"), el("p", "rc-big", fmt(item.hits.length)));
    stats.appendChild(one);
    li.appendChild(stats);
    const per = {}, order = [];                         // a coloured point and the year, for each year the spot was patched
    item.hits.forEach(h => { if (!per[h[0]]) { per[h[0]] = 0; order.push(h[0]); } per[h[0]]++; });
    const chips = el("ul", "sc-yrs");
    order.forEach(y => {
      const row = el("li", "sc-yr"), dot = el("i", "rc-sw dot");
      dot.style.setProperty("--c", "var(--c" + y + ")");
      row.append(dot, document.createTextNode(String(y)));
      if (per[y] > 1) row.appendChild(el("small", "", "x" + per[y]));
      chips.appendChild(row);
    });
    li.appendChild(chips);
    if (!opts.compact) {
      const dates = el("ul", "sc-dates");
      item.hits.slice(0, 6).forEach(h => {
        const row = el("li"), swatch = el("i", "rc-sw dot");
        swatch.style.setProperty("--c", "var(--c" + h[0] + ")");
        row.append(swatch, document.createTextNode(dateFromDay(h[0], h[1])));
        dates.appendChild(row);
      });
      if (item.hits.length > 6) dates.appendChild(el("li", "", "and " + (item.hits.length - 6) + " more"));
      li.appendChild(dates);
    }
  } else if (!item.counts) {
    li.appendChild(el("p", "rc-wait", "Show it on the map to see its numbers."));
  } else {
    const total = totalOf(item), stats = el("div", "rc-stats two"), t = el("div"), k = el("div");
    t.append(el("p", "rc-label", "Patching stops"), el("p", "rc-big", fmt(total)));
    k.append(el("p", "rc-label", "Stops per km"), el("p", "rc-big", item.length > 0 ? perKm(total / (item.length / 1000)) : "–"));
    stats.append(t, k);
    li.appendChild(stats);
    yearBars(li, item.counts);
  }

  const foot = el("div", "sc-foot"), day = savedOn(item, !!opts.compact);
  if (day) foot.appendChild(el("p", "sc-saved", (opts.compact ? "Saved " : "Saved on ") + day));
  const actions = el("div", "sc-actions");
  const verb = item.type === "route" ? "Open route" : "Show on map";
  let show;
  if (opts.showHref) { show = el("a", "linkbtn", verb); show.href = opts.showHref(item); }
  else { show = el("button", "linkbtn", verb); show.type = "button"; show.addEventListener("click", () => { if (opts.onShow) opts.onShow(item); }); }
  show.setAttribute("aria-label", (item.type === "route" ? "Open route " : "Show on map: ") + fullTitle(item));
  // Remove is only a trash icon at the right end of the row, level with "Show on map" / "Open route" (in My Saves and in the box of newest saves on the map).
  // The word stays inside the button, hidden, and the spoken name says which card it removes.
  const remove = el("button", "sc-remove");
  remove.append(binIcon("sc-bin"), el("span", "sr-only", "Remove"));
  remove.type = "button";
  remove.title = "Remove";
  remove.setAttribute("aria-label", "Remove " + fullTitle(item) + " from saved");
  remove.addEventListener("click", () => { if (opts.onRemove) opts.onRemove(item); });
  actions.append(show, remove);
  foot.appendChild(actions);
  li.appendChild(foot);
  return li;
}

window.WTHSaved = {
  KEY: KEY, MAX: MAX, YEARS: YEARS, MODES: MODES, TYPES: TYPES, typeOf: typeOf, AREA: AREA,
  clean: clean, cleanEnd: cleanEnd, validEnd: validEnd, load: load, persist: persist,
  icon: icon, marks: MARKS, card: card, title: title, fullTitle: fullTitle, shortPlace: shortPlace, sub: sub, savedOn: savedOn, whenOf: whenOf, MONTHS: MONTHS, MONTHS_SHORT: MONTHS_SHORT, totalOf: totalOf,
  minutesText: minutesText, lengthText: lengthText, routeLines: routeLines,
  boroughLabel: boroughLabel, dateFromDay: dateFromDay, fmt: fmt, perKm: perKm, el: el, binIcon: binIcon, bookmarkIcon: bookmarkIcon
};
})();
