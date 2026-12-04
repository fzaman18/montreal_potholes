/* What the Hole? | the My Saves page.
   Shows what the reader saved on the map, grouped by kind, with a filter for the kinds and two drop-down lists for the month and the year they want to see.
   Each kind is one row of cards (four fit across); when there are more, the row slides sideways with arrows or a swipe.
   The list lives in this browser only (saved-store.js). Nothing here is sent anywhere. */
(function () {
  "use strict";
  var S = window.WTHSaved;
  var $ = function (id) { return document.getElementById(id); };
  var FILTER_KEY = "wth-saves-filter";
  var HOW = {                                  // how to save each kind, shown where there is nothing yet
    point: "Zoom in on the map, click a patch dot, then press Save this spot.",
    block: "Click a street on the map, then press Save this block.",
    street: "Search for a street in the bar on the map, then press Save this street.",
    borough: "Pick a borough from the Borough menu or the search bar on the map, then press Save this borough.",
    route: "Plan a route on the map, then press Save route."
  };
  var saved = S.load();
  var chosen = loadFilter();                   // the kinds picked in the filter. None picked means all of them are shown.
  var months = new Set();                      // the month picked in the list (0 = January ... 11 = December). Nothing picked ("All months") means every month.
  var years = new Set();                       // the year picked in the list (2026, ...), or "none" for saves from before dates were kept. Nothing picked ("All years") means every year.
  var rows = [];                               // the sliding rows on the page now, so their arrows follow the window size
  var chips = {};                              // kind id -> its button ("all" for the first one)
  var started = false;
  var askedFrom = null;                        // the button that opened the "Clear your collection?" box, so the cursor can go back to it
  var pending = null;                          // what the box is asking about: null = every save, or { ids: the saves it will take, kinds: [kind ids picked], n }
  var deleted = false;                         // true once the box was answered with Delete, so the cursor is not sent back to the button afterwards

  // ---------- the theme button (the same choice the map page keeps) ----------
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    var b = $("theme-toggle");
    b.setAttribute("aria-pressed", String(theme === "dark"));
    b.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }
  function setupTheme() {
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    $("theme-toggle").addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark", o = {};
      applyTheme(next);
      try { o = JSON.parse(localStorage.getItem("wth-settings")) || {}; } catch (e) { o = {}; }
      o.theme = next;                          // size and opacity of the map's dots are kept as they were
      try { localStorage.setItem("wth-settings", JSON.stringify(o)); } catch (e) { /* storage is blocked: it just forgets */ }
    });
  }

  // ---------- the filter ----------
  function loadFilter() {
    try {
      var v = JSON.parse(localStorage.getItem(FILTER_KEY));
      if (Array.isArray(v)) return new Set(v.filter(function (id) { return S.TYPES.some(function (t) { return t.id === id; }); }));
    } catch (e) { /* nothing usable */ }
    return new Set();
  }
  function saveFilter() {
    try {
      if (chosen.size > 0) localStorage.setItem(FILTER_KEY, JSON.stringify(Array.from(chosen))); else localStorage.removeItem(FILTER_KEY);
    } catch (e) { /* storage is blocked */ }
  }
  function buildChips() {
    var box = $("saves-chips");
    var all = S.el("button", "chip");
    all.type = "button";
    all.addEventListener("click", function () { chosen.clear(); saveFilter(); render("Showing everything."); });
    box.appendChild(all);
    chips.all = all;
    S.TYPES.forEach(function (t) {
      var b = S.el("button", "chip");
      b.type = "button";
      b.dataset.kind = t.id;
      b.addEventListener("click", function () {
        if (chosen.has(t.id)) chosen.delete(t.id); else chosen.add(t.id);
        saveFilter();
        render();
      });
      box.appendChild(b);
      chips[t.id] = b;
    });
  }
  // ---------- the month and year filter ----------
  // A save passes when its month is ticked (or no month is) and its year is ticked (or no year is). A save with no date passes only when no month is ticked.
  function passes(item) {
    var w = S.whenOf(item);
    if (months.size > 0 && !(w && months.has(w.month))) return false;
    if (years.size > 0 && !(w ? years.has(w.year) : years.has("none"))) return false;
    return true;
  }
  function inWhen() { return saved.filter(passes); }
  function countOf(id) { return inWhen().filter(function (s) { return s.type === id; }).length; }
  function monthCount(m) {                      // how many saves are in that month, within the years ticked
    return saved.filter(function (s) { var w = S.whenOf(s); return !!w && w.month === m && (years.size === 0 || years.has(w.year)); }).length;
  }
  function yearCount(y) {                       // how many saves are in that year, within the months ticked
    return saved.filter(function (s) { var w = S.whenOf(s); if (y === "none") return !w && months.size === 0; return !!w && w.year === y && (months.size === 0 || months.has(w.month)); }).length;
  }
  function yearList() {                         // every year something was saved in, oldest first, then "none" if some saves have no date. New years appear by themselves.
    var list = [], undated = false;
    saved.forEach(function (s) { var w = S.whenOf(s); if (!w) undated = true; else if (list.indexOf(w.year) < 0) list.push(w.year); });
    list.sort(function (a, b) { return a - b; });
    if (undated) list.push("none");
    return list;
  }
  function prune() {                            // a month or year that has nothing left in it (after a removal) is let go
    var again = true, guard = 0;
    while (again && guard++ < 4) {
      again = false;
      months.forEach(function (m) { if (monthCount(m) === 0) { months.delete(m); again = true; } });
      years.forEach(function (y) { if (yearCount(y) === 0) { years.delete(y); again = true; } });
    }
  }
  function orList(items) { return items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " or " + items[items.length - 1]; }
  function whenActive() { return months.size > 0 || years.size > 0; }
  function monthNames() { return Array.from(months).sort(function (a, b) { return a - b; }).map(function (i) { return S.MONTHS[i]; }); }
  function yearNames() { return Array.from(years).sort(function (a, b) { return a === "none" ? 1 : b === "none" ? -1 : a - b; }).map(function (v) { return v === "none" ? "no date kept" : String(v); }); }
  function whenLabel() { return (orList(monthNames()) + " " + orList(yearNames())).trim(); }       // "December 2026", "November or December 2026", "2026", "December"
  function whenSentence() {                     // what is read out after a month or year is ticked
    if (!whenActive()) return "Showing every month and year.";
    return "Showing saves from " + (months.size ? orList(monthNames()) : "any month") + " in " + (years.size ? orList(yearNames()) : "any year") + ".";
  }
  function buildWhen() {                        // the two drop-down lists. The list of years is filled in by fillWhen, because new years appear by themselves.
    var sel = $("saves-month");
    sel.appendChild(new Option("All months", ""));
    S.MONTHS.forEach(function (name, i) { sel.appendChild(new Option(name, String(i))); });
    sel.addEventListener("change", function () {
      months.clear();
      if (sel.value !== "") months.add(Number(sel.value));
      render(whenSentence());
    });
    $("saves-year").addEventListener("change", function () {
      var v = $("saves-year").value;
      years.clear();
      if (v !== "") years.add(v === "none" ? "none" : Number(v));
      render(whenSentence());
    });
    $("saves-reset").addEventListener("click", resetFilters);
  }
  function fillWhen() {
    prune();
    var ms = $("saves-month"), ys = $("saves-year");
    Array.prototype.forEach.call(ms.options, function (o, i) {
      if (i === 0) return;                      // "All months"
      var m = i - 1, n = monthCount(m), on = months.has(m);
      o.disabled = n === 0 && !on;
      o.title = n === 0 ? "Nothing saved in " + S.MONTHS[m] : S.MONTHS[m] + ": " + n + (n === 1 ? " save" : " saves");
    });
    ms.value = months.size ? String(Array.from(months)[0]) : "";
    ys.textContent = "";
    ys.appendChild(new Option("All years", ""));
    yearList().forEach(function (y) {
      var n = yearCount(y), on = years.has(y), o = new Option(y === "none" ? "No date" : String(y), String(y));
      o.disabled = n === 0 && !on;
      o.title = y === "none" ? "Saves from before dates were kept: " + n : y + ": " + n + (n === 1 ? " save" : " saves");
      ys.appendChild(o);
    });
    ys.value = years.size ? String(Array.from(years)[0]) : "";
    ms.parentNode.classList.toggle("is-on", months.size > 0);        // a list with a choice in it turns gold, like the buttons did
    ys.parentNode.classList.toggle("is-on", years.size > 0);
    $("saves-reset").hidden = !(whenActive() || chosen.size > 0);
  }
  function resetFilters() {                     // Reset filters: every kind, every month, every year
    chosen.clear(); saveFilter();
    months.clear(); years.clear();
    render("Filters reset. Showing everything.");
  }
  function updateChips() {
    chips.all.textContent = "All (" + inWhen().length + ")";
    chips.all.setAttribute("aria-pressed", String(chosen.size === 0));
    S.TYPES.forEach(function (t) {
      var b = chips[t.id];
      b.textContent = "";
      b.append(S.icon(t.id), document.createTextNode(t.plural + " (" + countOf(t.id) + ")"));
      b.setAttribute("aria-pressed", String(chosen.has(t.id)));
    });
  }

  // ---------- the page body ----------
  function showHref(item) { return "map.html#saved=" + encodeURIComponent(item.id); }
  function bigIcon(kind) {                      // a symbol inside a dashed ring, for the empty places
    var wrap = S.el("span", "none-ico");
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(S.icon(kind));
    return wrap;
  }
  function mapLink(text) {
    var a = S.el("a", "btn btn-dark", text);
    a.href = "map.html";
    return a;
  }
  function emptyKind(t) {                       // one kind with nothing saved yet (the others have something)
    var box = S.el("div", "saves-none");
    var words = whenActive() ? "No " + t.plural.toLowerCase() + " saved in " + whenLabel() : "No " + t.plural.toLowerCase() + " saved yet";
    box.append(bigIcon(t.id), S.el("p", "none-title", words), S.el("p", "hint", whenActive() ? "Tick another month or year, or clear them." : HOW[t.id]));
    return box;
  }
  function emptyAll(kinds) {                    // nothing saved at all: one even panel per kind, then a way to the map
    var wrap = S.el("div", "saves-empty");
    var grid = S.el("ul", "none-grid");
    kinds.forEach(function (t) {
      var li = S.el("li", "none-card");
      li.dataset.kind = t.id;
      li.append(bigIcon(t.id), S.el("h2", "none-name", t.plural), S.el("p", "none-about", t.about), S.el("p", "hint", HOW[t.id]));
      grid.appendChild(li);
    });
    wrap.append(S.el("p", "empty-lead", "Nothing saved yet. Your saves will appear here."), grid, mapLink("Go to the map"));
    return wrap;
  }
  function arrow(dir, plural) {                // the round button that slides a row
    var b = S.el("button", "row-arrow " + dir);
    b.type = "button";
    b.setAttribute("aria-label", (dir === "prev" ? "Slide back through " : "Slide on through ") + plural.toLowerCase());
    b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="' + (dir === "prev" ? "M10 3L5 8l5 5" : "M6 3l5 5-5 5") + '"/></svg>';
    return b;
  }
  function slidingRow(t, items) {               // four cards across; more than that and the row slides sideways
    var wrap = S.el("div", "saves-row");
    var track = S.el("ul", "saves-track");
    track.setAttribute("aria-label", "Saved " + t.plural.toLowerCase());
    items.forEach(function (item) { track.appendChild(S.card(item, { showHref: showHref, onRemove: removeItem })); });
    var prev = arrow("prev", t.plural), next = arrow("next", t.plural);
    function update() {
      var room = track.scrollWidth - track.clientWidth, slides = room > 2;
      wrap.classList.toggle("is-sliding", slides);
      prev.disabled = !slides || track.scrollLeft <= 2;
      next.disabled = !slides || track.scrollLeft >= room - 2;
      if (slides) track.tabIndex = 0; else track.removeAttribute("tabindex");        // a row that slides can be moved with the arrow keys
    }
    function slide(dir) {
      var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      track.scrollBy({ left: dir * Math.max(track.clientWidth * 0.85, 220), behavior: calm ? "auto" : "smooth" });
    }
    prev.addEventListener("click", function () { slide(-1); });
    next.addEventListener("click", function () { slide(1); });
    track.addEventListener("scroll", update, { passive: true });
    wrap.append(prev, track, next);
    rows.push(update);
    return wrap;
  }
  function section(t) {
    var items = inWhen().filter(function (s) { return s.type === t.id; });
    var sec = S.el("section", "saves-sec");
    sec.dataset.kind = t.id;
    var head = S.el("h2", "sec-head");
    head.id = "sec-" + t.id;
    head.tabIndex = -1;
    var title = S.el("span", "sec-title");
    title.append(S.icon(t.id), document.createTextNode(t.plural), S.el("span", "sec-n", String(items.length)));
    head.append(S.el("span", "rule"), title, S.el("span", "rule"));
    sec.appendChild(head);
    if (items.length === 0) { sec.appendChild(emptyKind(t)); return sec; }
    sec.appendChild(slidingRow(t, items));
    return sec;
  }
  function message(text) { var m = $("saves-msg"); m.textContent = text || ""; m.hidden = !text; }
  function render(announce) {
    var body = $("saves-body"), kinds = S.TYPES.filter(function (t) { return chosen.size === 0 || chosen.has(t.id); });
    fillWhen();
    updateChips();
    updateClear();
    body.textContent = "";
    rows = [];
    if (saved.length === 0) body.appendChild(emptyAll(kinds));
    else kinds.forEach(function (t) { body.appendChild(section(t)); });
    requestAnimationFrame(function () { rows.forEach(function (update) { update(); }); });
    if (announce) $("saves-live").textContent = announce;
    else if (saved.length > 0 && started) $("saves-live").textContent = "Showing " + kinds.map(function (t) { return countOf(t.id) + " " + (countOf(t.id) === 1 ? t.label : t.plural).toLowerCase(); }).join(", ") + ".";
  }

  // ---------- changing the list ----------
  function afterChange(text, focusKind) {
    var kept = S.persist(saved);
    render(text);
    message(kept ? "" : "This browser is not letting the page keep changes to your saves.");
    var target = focusKind ? $("sec-" + focusKind) : null;
    (target || $("saves-h")).focus({ preventScroll: true });
  }
  function removeItem(item) {
    saved = saved.filter(function (s) { return s.id !== item.id; });
    afterChange("Removed " + S.title(item) + " from your saves.", chosen.size === 0 || chosen.has(item.type) ? item.type : null);
  }
  // ---------- the Delete button follows the filters ----------
  // With nothing picked it is "Delete all" and takes everything. With kinds ticked, or a month or year picked, it takes only the saves that are showing, and its words say which.
  function scopeNow() {
    var kinds = S.TYPES.filter(function (t) { return chosen.has(t.id); });
    var items = inWhen().filter(function (s) { return chosen.size === 0 || chosen.has(s.type); });
    return { kinds: kinds, items: items, filtered: chosen.size > 0 || whenActive() };
  }
  function andList(items) { return items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1]; }
  function whenWords() { return years.has("none") ? "with no date" : "in " + whenLabel(); }        // "in January 2027", "in 2027", "with no date"
  function clearLabel(sc) {                    // the words on the button
    var k = sc.kinds.length, w = whenActive();
    if (!sc.filtered) return "Delete all";
    if (k === 0) return "Delete all " + whenWords();
    if (k === 1) return w ? "Delete " + sc.kinds[0].plural.toLowerCase() + " " + whenWords() : "Delete all " + sc.kinds[0].plural.toLowerCase();
    return "Delete selected categories" + (w ? " " + whenWords() : "");
  }
  function clearBody(sc, n) {                  // what the box says will go
    var k = sc.kinds.length, w = whenActive(), from = years.has("none") ? "with no date" : "from " + whenLabel(), save = n === 1 ? "save" : "saves";
    var subject;
    if (k === 1) {
      var noun = (n === 1 ? sc.kinds[0].label : sc.kinds[0].plural).toLowerCase();
      subject = w ? "The " + n + " " + noun + " " + from : n === 1 ? "Your saved " + noun : "All " + n + " saved " + noun;
    } else if (k >= 2) {
      subject = "The " + n + " " + save + " in " + andList(sc.kinds.map(function (t) { return t.plural.toLowerCase(); })) + (w ? " " + from : "");
    } else subject = "The " + n + " " + save + " " + from;
    return subject + " will be permanently removed from your collection. Your other saves stay.";
  }
  function updateClear() {                     // called after every change: the label, and whether there is anything for it to take
    var sc = scopeNow(), b = $("saves-clear");
    b.hidden = sc.items.length === 0;
    b.querySelector("span").textContent = clearLabel(sc);
    b.setAttribute("aria-label", clearLabel(sc) + " (" + sc.items.length + ")");
  }
  // Delete asks again in a pop-up box. Cancel is the button the cursor lands on, so a slip never wipes the list.
  function askDelete() {
    var dlg = $("del-dialog"), sc = scopeNow(), n = sc.items.length;
    if (n === 0) return;
    if (sc.filtered) {
      pending = { ids: sc.items.map(function (s) { return s.id; }), kinds: sc.kinds.map(function (t) { return t.id; }), n: n };
      $("del-h").textContent = clearLabel(sc) + "?";
      $("del-p").textContent = clearBody(sc, n);
      $("del-go").textContent = "Delete (" + n + ")";
    } else {
      pending = null;
      $("del-h").textContent = "Clear your collection?";
      $("del-p").textContent = n === 1
        ? "Your saved item will be permanently removed from your collection."
        : "All " + n + " saved patch spots, street blocks, streets, boroughs and routes will be permanently removed from your collection.";
      $("del-go").textContent = "Delete all (" + n + ")";
    }
    askedFrom = document.activeElement;
    deleted = false;
    if (typeof dlg.showModal === "function") { dlg.showModal(); return; }
    if (window.confirm($("del-h").textContent + " " + $("del-p").textContent + " This action cannot be undone.")) deletePending();      // a very old browser without the pop-up box
  }
  function closeAsk() {
    var dlg = $("del-dialog");
    if (dlg.open) dlg.close();
  }
  function deletePending() {
    if (!pending) { saved = []; afterChange("All saves removed.", null); return; }
    var gone = {}, n = pending.n, one = pending.kinds.length === 1 ? S.TYPES.filter(function (t) { return t.id === pending.kinds[0]; })[0] : null;
    pending.ids.forEach(function (id) { gone[id] = true; });
    pending = null;
    saved = saved.filter(function (s) { return !gone[s.id]; });
    afterChange("Removed " + n + " " + (one ? (n === 1 ? one.label : one.plural).toLowerCase() : n === 1 ? "save" : "saves") + " from your saves.", one ? one.id : null);
  }
  function setupAsk() {
    var dlg = $("del-dialog");
    $("del-cancel").addEventListener("click", closeAsk);
    $("del-go").addEventListener("click", function () { var asked = pending; deleted = true; closeAsk(); pending = asked; deletePending(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) closeAsk(); });             // a click on the dimmed page behind the box closes it too
    dlg.addEventListener("close", function () {                                                    // Escape, Cancel and the backdrop all end here
      pending = null;
      if (!deleted && askedFrom && document.contains(askedFrom) && !askedFrom.hidden && saved.length > 0) askedFrom.focus({ preventScroll: true });
      askedFrom = null;
    });
  }

  // ---------- start ----------
  setupTheme();
  buildChips();
  buildWhen();
  setupAsk();
  window.addEventListener("resize", function () { rows.forEach(function (update) { update(); }); });
  $("saves-clear").addEventListener("click", askDelete);
  window.addEventListener("storage", function (e) { if (e.key === S.KEY) { saved = S.load(); render(); } });   // another tab changed the list
  render();
  started = true;                              // changes are announced to screen readers
})();