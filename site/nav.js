/* What the Hole? | the small menu under "Map & Statistics" (it holds the My Saves page).
   It stays hidden until the reader hovers over, focuses or taps the arrow beside Map & Statistics.
   map.html and saved.html already carry the menu in their header. On a page whose header does not
   (Home, About), this script builds the same menu, so adding <script src="nav.js" defer></script> is all it takes. */
(function () {
  "use strict";
  var nav = document.querySelector(".nav");
  if (!nav) return;

  var item = nav.querySelector(".nav-item");
  if (!item) {                                    // build the menu around the existing Map & Statistics link
    var link = nav.querySelector('a[href$="map.html"]');
    if (!link) return;
    item = document.createElement("div");
    item.className = "nav-item has-sub";
    link.parentNode.insertBefore(item, link);
    item.appendChild(link);
    var TILE = '<span class="st-ico"><svg class="st-star" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 2.8h11A1.5 1.5 0 0 1 19 4.3v16.9l-7-4.7-7 4.7V4.3a1.5 1.5 0 0 1 1.5-1.5z"/></svg></span><span class="st-text"><strong>My Saves</strong><small>Your saved spots, blocks, streets and routes</small></span><svg class="st-go" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8h9M8.5 4l4 4-4 4"/></svg>';
    var onSaves = /saved\.html$/.test(location.pathname);
    if (onSaves) link.classList.add("in-section");
    item.insertAdjacentHTML("beforeend",
      '<button class="sub-toggle" type="button" aria-expanded="false" aria-controls="sub-map" aria-label="More pages in Map &amp; Statistics">' +
      '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg></button>' +
      '<ul class="subnav" id="sub-map"><li><a class="sub-tile" href="saved.html"' + (onSaves ? ' aria-current="page"' : "") + '>' + TILE + '</a></li></ul>');
  }

  item.setAttribute("data-js", "1");              // from here the script decides when the menu shows (the CSS hover/focus rules are only for when it cannot run)
  var button = item.querySelector(".sub-toggle"), closing = 0, pinned = false, quiet = false;    // pinned: opened with the arrow, so it stays open until closed
  function setOpen(open, pin) {
    clearTimeout(closing);
    pinned = open && pin;
    item.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", String(open));
  }
  button.addEventListener("click", function (e) { e.stopPropagation(); if (pinned) setOpen(false, false); else setOpen(true, true); });
  item.addEventListener("mouseenter", function () { setOpen(true, pinned); });
  item.addEventListener("mouseleave", function () { closing = setTimeout(function () { if (!pinned) setOpen(false, false); }, 160); });
  item.addEventListener("focusin", function () { if (!quiet) setOpen(true, pinned); });
  item.addEventListener("focusout", function (e) { if (!item.contains(e.relatedTarget)) setOpen(false, false); });
  item.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && item.classList.contains("is-open")) { setOpen(false, false); quiet = true; button.focus(); quiet = false; }
  });
  document.addEventListener("click", function (e) { if (!item.contains(e.target)) setOpen(false, false); });
})();
