/* What the Hole? | the small script behind the Home and About pages.
   It does four jobs: the theme button, the scroll-in effect, the live numbers (read from the same
   island_summary.json the map uses), and the contents list on the About page.
   If it cannot run, the pages still read fine: only the live numbers show a dash. */
(function () {
  "use strict";

  var DATA = "../data/";                            // the same folder the map page reads
  var NS_REDUCED = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function $(id) { return document.getElementById(id); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function fmt(n) { return Math.round(n).toLocaleString("en-CA"); }
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // ---------- the theme button (the same choice the map page keeps) ----------
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    var b = $("theme-toggle");
    if (!b) return;
    b.setAttribute("aria-pressed", String(theme === "dark"));
    b.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }
  function setupTheme() {
    var b = $("theme-toggle");
    if (!b) return;
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    b.addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark", o = {};
      applyTheme(next);
      try { o = JSON.parse(localStorage.getItem("wth-settings")) || {}; } catch (e) { o = {}; }
      o.theme = next;                               // the map's size and opacity choices are kept as they were
      try { localStorage.setItem("wth-settings", JSON.stringify(o)); } catch (e) { /* storage is blocked: it just forgets */ }
    });
  }

  // ---------- things slide in as they come into view ----------
  function setupReveal() {
    var items = all(".reveal");
    if (!items.length) return;
    if (NS_REDUCED || !("IntersectionObserver" in window)) { items.forEach(function (el) { el.classList.add("in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }

  // ---------- the numbers, worked out from island_summary.json ----------
  function sum(arr) { return arr.reduce(function (a, b) { return a + b; }, 0); }
  function work(s) {
    var yrs = Object.keys(s.years).sort(), perMonth = [], i, y, v = {};
    for (i = 0; i < 12; i++) perMonth.push(0);
    yrs.forEach(function (k) { s.years[k].by_month.forEach(function (n, m) { perMonth[m] += n; }); });
    var top = 0;
    perMonth.forEach(function (n, m) { if (n > perMonth[top]) top = m; });
    v.stops = sum(yrs.map(function (k) { return s.years[k].stops_kept; }));
    v.onstreets = sum(yrs.map(function (k) { return s.years[k].on_streets; }));
    v.blocks = s.streets.patched_at_least_once;
    v.allfive = s.streets.patched_all_five_years;
    v.onmap = s.streets.on_map;
    v.scored = s.streets.with_score;
    v.peak = MONTHS[top];
    v.peaktop = perMonth[top];
    v.peakshare = Math.round(100 * perMonth[top] / v.stops);
    v.period = yrs[0] + "–" + yrs[yrs.length - 1].slice(2);
    v.periodlong = yrs[0] + " to " + yrs[yrs.length - 1];
    v.nyears = yrs.length;
    v.read = s.cleaning.rows_read;
    v.dupes = s.cleaning.second_copies_dropped;
    v.outside = s.cleaning.outside_island_dropped;
    v.kept = s.cleaning.rows_kept;
    v.matched = s.cleaning.on_streets;
    v.unmatched = s.cleaning.not_matched;
    v.snap = s.cleaning.snap_limit_m;
    v.boroughs = Object.keys(s.boroughs).filter(function (k) { return k !== "Other town"; }).length;   // "Other town" holds the linked cities, so it is not a borough
    return { v: v, years: yrs, months: perMonth };
  }

  function countUp(el, to) {
    if (NS_REDUCED || !("IntersectionObserver" in window)) { el.textContent = fmt(to); return; }
    var started = false;
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting || started) return;
      started = true; io.disconnect();
      var t0 = null, ms = 1300;
      function step(t) {
        if (t0 === null) t0 = t;
        var p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
        el.textContent = fmt(to * e);
        if (p < 1) requestAnimationFrame(step); else el.textContent = fmt(to);
      }
      requestAnimationFrame(step);
    }, { threshold: 0.4 });
    el.textContent = "0";
    io.observe(el);
  }

  function fill(w) {
    var v = w.v;
    all("[data-v]").forEach(function (el) {
      var k = el.getAttribute("data-v"), x = v[k];
      if (x === undefined) return;
      if (typeof x === "number") {
        if (el.hasAttribute("data-count")) countUp(el, x); else el.textContent = fmt(x);
      } else {
        el.textContent = x;
      }
    });
  }

  // when the machines ran: one row per year, one column per month, shaded by the number of stops
  function heat(s, w) {
    var box = $("heat-box");
    if (!box) return;
    var max = 0, rows = "", head = "<th scope=\"col\">Year</th>";
    w.years.forEach(function (y) { s.years[y].by_month.forEach(function (n) { if (n > max) max = n; }); });
    SHORT.forEach(function (m) { head += "<th scope=\"col\">" + m + "</th>"; });
    head += "<th scope=\"col\">First to last day</th>";
    function day(iso) { var p = iso.split("-"); return parseInt(p[2], 10) + " " + SHORT[parseInt(p[1], 10) - 1]; }
    w.years.forEach(function (y) {
      var r = "<th scope=\"row\">" + y + "</th>";
      s.years[y].by_month.forEach(function (n, m) {
        var share = max ? Math.sqrt(n / max) : 0, cls = n === 0 ? "zero" : (share > 0.62 ? "hi" : "");
        var show = n === 0 ? "0" : (n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));
        r += "<td class=\"" + cls + "\" style=\"--v:" + share.toFixed(3) + "\"><span aria-hidden=\"true\">" + show + "</span><span class=\"sr-only\">" + fmt(n) + " stops in " + MONTHS[m] + " " + y + "</span></td>";
      });
      r += "<td style=\"text-align:left;white-space:nowrap\">" + day(s.years[y].first) + " to " + day(s.years[y].last) + "</td>";
      rows += "<tr>" + r + "</tr>";
    });
    box.innerHTML = "<table class=\"tbl heat\"><caption>Number of recorded patching stops in each month. A darker orange means more stops. A 0 means the machines logged nothing that month. \"k\" means thousand.</caption><thead><tr>" + head + "</tr></thead><tbody>" + rows + "</tbody></table>";
  }

  function loadNumbers() {
    if (!document.querySelector("[data-v], #heat-box")) return;
    fetch(DATA + "island_summary.json").then(function (r) {
      if (!r.ok) throw new Error("status " + r.status);
      return r.json();
    }).then(function (s) {
      var w = work(s);
      fill(w);
      heat(s, w);
      document.documentElement.setAttribute("data-numbers", "ok");
    }).catch(function () {
      document.documentElement.setAttribute("data-numbers", "missing");   // the dashes stay where the numbers would be
    });
  }

  // ---------- the contents list on the About page follows the reader ----------
  function setupToc() {
    var links = all(".toc a");
    if (!links.length) return;
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    function mark(id) { links.forEach(function (a) { var on = a === byId[id]; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); }); }
    var secs = all(".doc section[id]");
    if (!secs.length) return;
    var ticking = false;
    function update() {
      ticking = false;
      var line = window.innerHeight * 0.28, id = secs[0].id;     // the section whose top has passed this line
      secs.forEach(function (s) { if (s.getBoundingClientRect().top <= line) id = s.id; });
      mark(id);
    }
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  setupTheme();
  setupReveal();
  loadNumbers();
  setupToc();
})();
