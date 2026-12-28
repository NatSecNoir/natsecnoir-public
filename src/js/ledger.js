// Ledger table interactions: keyword filter, list-chip filter (OR within lists, AND with keyword),
// column sort, resizable columns (persisted per-browser), and per-row expand. All client-side and
// no-JS-degradation-safe — rows and source links are visible without this script (the U4 offline
// archive inlines this same source).
(function () {
  "use strict";
  var table = document.getElementById("ledger");
  if (!table) return;
  var tbody = table.querySelector("tbody");
  var q = document.getElementById("q");
  var count = document.getElementById("count");
  var chips = Array.prototype.slice.call(document.querySelectorAll(".chip"));
  var noun = table.getAttribute("data-noun") || "entities";
  var noresults = tbody.querySelector(".noresults");
  // ITC 337 only: the import-ban filter and the tag that rows can be narrowed to.
  var banf = document.getElementById("banf"), tagoff = document.getElementById("tagoff"), tagged = false;

  function rowPairs() {
    var out = [], rows = tbody.querySelectorAll("tr.row");
    for (var i = 0; i < rows.length; i++) {
      out.push({ main: rows[i], detail: rows[i].nextElementSibling });
    }
    return out;
  }
  var pairs = rowPairs();

  function activeByGroup() {
    var g = {};
    chips.forEach(function (c) {
      if (c.getAttribute("aria-pressed") !== "true") return;
      var grp = c.getAttribute("data-group") || "";
      (g[grp] = g[grp] || []).push(c.getAttribute("data-list"));
    });
    return g;
  }
  function apply() {
    var words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    var groups = activeByGroup();
    var shown = 0;
    pairs.forEach(function (p) {
      var hay = p.main.getAttribute("data-search") || "";
      var rowLists = (p.main.getAttribute("data-lists") || "").split(/\s+/);
      var textOk = words.every(function (w) { return hay.indexOf(w) >= 0; });
      var listOk = Object.keys(groups).every(function (grp) {
        return groups[grp].some(function (s) { return rowLists.indexOf(s) >= 0; });
      });
      var banOk = !banf || !banf.value || (p.main.getAttribute("data-ban") || "").split(" ").indexOf(banf.value) >= 0;
      var show = textOk && listOk && banOk && (!tagged || p.main.getAttribute("data-tag") === "1");
      p.main.hidden = !show;
      if (p.detail && !show) { p.detail.hidden = true; }
      if (show) shown++;
    });
    if (noresults) noresults.hidden = shown !== 0;
    if (tagoff) tagoff.hidden = !tagged;
    if (banf) { // two-tone rows: the shading follows the rows that are shown
      var n = 0;
      pairs.slice().sort(function (a, b) { return a.main.sectionRowIndex - b.main.sectionRowIndex; }).forEach(function (p) {
        var alt = !p.main.hidden && ++n % 2 === 0;
        p.main.classList.toggle("alt", alt);
        if (p.detail) p.detail.classList.toggle("alt", alt);
      });
    }
    if (count) count.textContent = shown + " of " + pairs.length + " " + noun;
  }

  if (q) {
    q.addEventListener("input", apply);
  }
  chips.forEach(function (c) {
    c.addEventListener("click", function () {
      c.setAttribute("aria-pressed", c.getAttribute("aria-pressed") === "true" ? "false" : "true");
      apply();
    });
  });

  if (banf) banf.addEventListener("change", apply);
  if (tagoff) tagoff.addEventListener("click", function () { tagged = false; apply(); });

  tbody.addEventListener("click", function (ev) {
    if (tagoff && ev.target.closest && ev.target.closest(".rtag")) { tagged = true; apply(); return; }
    var btn = ev.target.closest && ev.target.closest(".expand");
    if (!btn) return;
    var main = btn.closest("tr");
    var detail = main.nextElementSibling;
    if (!detail) return;
    var open = detail.hidden;
    detail.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.textContent = open ? "\u2212" : "+"; // minus sign when expanded
    btn.setAttribute("aria-label", open ? "Hide details" : "Show details");
  });

  // Header-row cells only.
  var headers = Array.prototype.slice.call(table.tHead.rows[0].cells);
  function cellValue(pair, idx, key) {
    if (key === "status") return pair.main.getAttribute("data-status") || "zzz";
    if (key === "added") {
      var t = pair.main.cells[idx].textContent.trim();
      return t || "0000-00-00";
    }
    return pair.main.cells[idx].textContent.trim().toLowerCase();
  }
  headers.forEach(function (th, idx) {
    th.setAttribute("tabindex", "0");
    th.setAttribute("role", "button");
    var key = th.getAttribute("data-key");
    function sort() {
      var dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
      headers.forEach(function (h) { h.removeAttribute("aria-sort"); });
      th.setAttribute("aria-sort", dir);
      var sign = dir === "ascending" ? 1 : -1;
      var sorted = pairs.slice().sort(function (a, b) {
        var av = cellValue(a, idx, key), bv = cellValue(b, idx, key);
        return av < bv ? -sign : av > bv ? sign : 0;
      });
      sorted.forEach(function (p) {
        tbody.appendChild(p.main);
        if (p.detail) tbody.appendChild(p.detail);
      });
      if (noresults) tbody.appendChild(noresults);
      apply();
    }
    th.addEventListener("click", sort);
    th.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); sort(); }
    });
  });

  // Column resizing: drag a header's right edge. On first drag we freeze every
  // column to its current pixel width, then adjust only the dragged one — so a
  // column grows (and the panel scrolls) rather than squeezing its neighbours,
  // the way a spreadsheet behaves. Widths persist per-browser.
  (function () {
    var colgroup = table.querySelector("colgroup");
    if (!colgroup || !window.localStorage) return;
    var cols = Array.prototype.slice.call(colgroup.children);
    var ths = Array.prototype.slice.call(table.tHead.rows[0].cells);
    if (cols.length !== ths.length) return;
    // One saved layout per page: the ledgers share a column count, so a single key let one page's
    // widths squeeze another's last column to a sliver (seen on Conditional Approvals, 2026-11-22).
    var STORE = "nsn-ledger-colw:" + location.pathname;
    var LAST_MIN = 140; // px the auto-width last column always keeps
    function keepLast() {
      var sum = 0;
      cols.forEach(function (c, i) { if (i < last) sum += parseFloat(c.style.width) || 0; });
      table.style.minWidth = sum ? (sum + LAST_MIN) + "px" : "";
    }
    function saved() { try { return JSON.parse(localStorage.getItem(STORE) || "null"); } catch (e) { return null; } }
    function store() {
      try { localStorage.setItem(STORE, JSON.stringify(cols.map(function (c) { return parseFloat(c.style.width) || 0; }))); } catch (e) {}
    }
    var last = cols.length - 1;
    var init = saved();
    if (init && init.length === cols.length) {
      // Restore every column but the last as a fixed width; the last stays
      // auto so it absorbs any slack and the table always fills 100%.
      cols.forEach(function (c, i) { if (i < last && init[i] > 0) c.style.width = init[i] + "px"; });
      keepLast();
    }
    function freeze() {
      // Pin every column except the last to its current pixel width. Leaving
      // the last auto lets it soak up freed space when a column shrinks, so
      // the table never ends up narrower than the page — and overflows into
      // the scroll wrapper when a column grows past the available width.
      ths.forEach(function (th, i) { if (i < last) cols[i].style.width = th.getBoundingClientRect().width + "px"; });
      cols[last].style.width = "";
      keepLast();
    }
    ths.forEach(function (th, i) {
      var grip = document.createElement("span");
      grip.className = "col-grip";
      grip.setAttribute("aria-hidden", "true");
      th.appendChild(grip);
      grip.addEventListener("click", function (ev) { ev.stopPropagation(); });
      grip.addEventListener("pointerdown", function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        var startX = ev.clientX, startW = ths[i].getBoundingClientRect().width;
        freeze();
        grip.classList.add("active");
        document.body.classList.add("col-resizing");
        try { grip.setPointerCapture(ev.pointerId); } catch (e) {}
        function move(mv) { cols[i].style.width = Math.max(44, startW + (mv.clientX - startX)) + "px"; keepLast(); }
        function up() {
          grip.classList.remove("active");
          document.body.classList.remove("col-resizing");
          grip.removeEventListener("pointermove", move);
          grip.removeEventListener("pointerup", up);
          store();
        }
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", up);
      });
    });
  })();

  apply();
})();
