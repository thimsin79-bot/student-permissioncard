(function () {
  "use strict";

  // Roster exported from the Excel file. Missing on the public deployment (no student data there): start empty.
  const BASE = (window.STUDENT_DATA && window.STUDENT_DATA.students) || [];
  const ENTRY_KEY = "sid-entries";              // manual entries: {overrides: {id: record}, deleted: [id]}
  let ROSTER = [];                              // BASE + manual entries, rebuilt by refreshRoster()

  function entries() {
    try {
      const e = JSON.parse(localStorage.getItem(ENTRY_KEY) || "{}");
      return { overrides: e.overrides || {}, deleted: e.deleted || [] };
    } catch (err) { return { overrides: {}, deleted: [] }; }
  }
  function saveEntries(e) { localStorage.setItem(ENTRY_KEY, JSON.stringify(e)); }
  // Students from the database, loaded after sign-in. null = use this browser's copy (not signed in or offline).
  let SERVER_ROSTER = null;
  function buildRoster() {
    if (SERVER_ROSTER) return SERVER_ROSTER.slice().sort((a, b) => a.id.localeCompare(b.id));
    const e = entries();
    const deleted = new Set(e.deleted);
    const baseIds = new Set(BASE.map((s) => s.id));
    const list = BASE.filter((s) => !deleted.has(s.id)).map((s) => e.overrides[s.id] || s);
    Object.values(e.overrides).forEach((r) => {
      if (!baseIds.has(r.id) && !deleted.has(r.id)) list.push(r);
    });
    return list.sort((a, b) => a.id.localeCompare(b.id));
  }
  function refreshRoster() { ROSTER = buildRoster(); }

  // ---------- student list in the database ----------
  function toRecord(s) {
    return Object.assign({}, s, {
      no: parseInt(s.id, 10),
      permissionRaw: s.permission,
      sexKh: s.sexKh || (s.sex === "Male" ? "ប្រុស" : "ស្រី"),
      dropOutInOldSheet: false,
    });
  }
  async function loadServerRoster() {
    try {
      const res = await fetch("/api/students", { credentials: "same-origin" });
      if (!res.ok) return false;
      SERVER_ROSTER = (await res.json()).map(toRecord);
      afterRosterChange();
      return true;
    } catch (err) {
      return false;
    }
  }
  async function serverRequest(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "The database did not save the change.");
    return data;
  }
  async function saveStudentToServer(rec, isNew) {
    await serverRequest("POST", "/api/students", rec);
    logEvent(isNew ? "add" : "edit", (isNew ? "Added" : "Edited") + " student " + rec.id + " (" + rec.nameEn + ")");
    await loadServerRoster();
  }
  async function deleteStudentFromServer(id) {
    await serverRequest("DELETE", "/api/students?id=" + encodeURIComponent(id));
    logEvent("delete", "Deleted student " + id);
    state.selected.delete(id);
    await loadServerRoster();
  }
  const PHOTO_KEY = "sid-photos";        // uploaded student photos (data URLs), keyed by student ID
  const SETTINGS_KEY = "sid-settings";   // card settings: text fields + uploaded logo/signature
  const PRINT_KEY = "sid-print-log";            // {id: [ISO time of each card print]}
  const PERM_CLASS = { "Bike": "bike", "Motorbike": "moto", "Electric Motorbike": "emoto", "Walk": "walk" };

  const DEFAULTS = {
    // Text on the sign-in screen (edited in Card settings, stored in this browser)
    loginText: { title: "Student ID Cards", subtitle: "Vehicle permission", signIn: "Sign in", intro: "Enter your username and password." },
    schoolName: "SINGAPORE HELM INSTITUTE OF EDUCATION",
    shortName: "SHINE",
    year: "2026-27",
    signerName: "Tan Seok Ho",
    signerTitle: "Founder/Principal",
    pledge: "I promise to respect the school rules and road traffic law.",
    font: '"Khmer OS Battambang", "Leelawadee UI", "Noto Sans Khmer", Arial, sans-serif',
    align: "left",   // text alignment on the card: left | center | right
    photo: { w: 27, h: 34, x: 0, y: 0, side: "right" },   // size and position in mm; side = right | left
    scale: {
      logo: 100, titles: 100, details: 100, pledge: 100, sign: 100, photo: 100, stamp: 100,   // % size of each card part
      // each text line (multiplies with its block's size)
      title: 100, nameKh: 100, nameEn: 100, cls: 100, adm: 100, sex: 100, permit: 100, plate: 100,
    },
    // (SCALE_FIELDS, defined after DEFAULTS, maps each part to its settings input.)
    offsets: {
      logo: { x: 0, y: 0 }, pledge: { x: 0, y: 0 }, sign: { x: 0, y: 0 }, stamp: { x: 0, y: 0 },
      // each text line of the title and details blocks
      title: { x: 0, y: 0 }, nameKh: { x: 0, y: 0 }, nameEn: { x: 0, y: 0 }, cls: { x: 0, y: 0 },
      adm: { x: 0, y: 0 }, sex: { x: 0, y: 0 }, permit: { x: 0, y: 0 }, plate: { x: 0, y: 0 },
    },   // mm moved by mouse drag (photo uses photo.x/y)
    logo: "",        // data URL; empty = use assets/logo.png
    signature: "",   // data URL; empty = use assets/signature.png
    stamp: "",       // school stamp image (data URL); empty = no stamp on the card
    stampLayer: "front",   // "front" = in front of text, "behind" = behind text
    stampLocked: false,    // true = position fixed on the card (cannot be moved in the card editor)
  };
  const SCALE_FIELDS = { logo: "sScaleLogo", titles: "sScaleTitles", details: "sScaleDetails", pledge: "sScalePledge", sign: "sScaleSign", photo: "sScalePhoto", stamp: "sScaleStamp" };
  // Allowed size range in % for each part. The stamp can be made much smaller or larger to fit the need.
  const SCALE_RANGE = (k) => (k === "stamp" ? [10, 300] : [50, 150]);

  const state = { q: "", grade: "", perm: "", status: "", sex: "", selected: new Set(), current: null, draft: null, page: 1, pageSize: 25, filterKey: "" };
  const $ = (id) => document.getElementById(id);

  // ---------- helpers ----------
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function initials(name) {
    return name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  }
  // Settings are read once and kept in memory (cards are drawn many times).
  // Callers that change the object must copy it first (see openSettings).
  let settingsCache = null;
  function settings() {
    if (settingsCache) return settingsCache;
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      settingsCache = Object.assign({}, DEFAULTS, saved, {
        photo: Object.assign({}, DEFAULTS.photo, saved.photo || {}),
        scale: Object.assign({}, DEFAULTS.scale, saved.scale || {}),
        offsets: Object.assign({}, DEFAULTS.offsets, saved.offsets || {}),
      });
    } catch (e) {
      settingsCache = Object.assign({}, DEFAULTS, {
        photo: Object.assign({}, DEFAULTS.photo),
        scale: Object.assign({}, DEFAULTS.scale),
        offsets: Object.assign({}, DEFAULTS.offsets),
      });
    }
    return settingsCache;
  }
  function saveSettings(obj) {
    settingsCache = null;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(obj));
    applySettings();
  }
  // The chosen font drives every text element (CSS variable --font is used by the page and the cards).
  // Photo size/position are CSS variables too (used by .card .photo).
  function applySettings() {
    const s = settings();
    const root = document.documentElement.style;
    root.setProperty("--font", s.font);
    root.setProperty("--card-align", s.align);
    root.setProperty("--photo-w", s.photo.w + "mm");
    root.setProperty("--photo-h", s.photo.h + "mm");
    root.setProperty("--photo-x", s.photo.x + "mm");
    root.setProperty("--photo-y", s.photo.y + "mm");
    Object.keys(s.scale).forEach((k) => root.setProperty("--s-" + k, String(s.scale[k] / 100)));
    Object.keys(s.offsets).forEach((k) => {
      root.setProperty("--o-" + k + "-x", s.offsets[k].x + "mm");
      root.setProperty("--o-" + k + "-y", s.offsets[k].y + "mm");
    });
  }
  function readScale() {
    const out = Object.assign({}, state.draft ? state.draft.scale : DEFAULTS.scale); // keep per-line sizes
    Object.keys(SCALE_FIELDS).forEach((k) => { const [lo, hi] = SCALE_RANGE(k); out[k] = clampNum($(SCALE_FIELDS[k]).value, lo, hi, 100); });
    return out;
  }
  function fillScaleFields(sc) {
    Object.keys(SCALE_FIELDS).forEach((k) => { $(SCALE_FIELDS[k]).value = sc[k]; });
  }
  function clampNum(value, min, max, fallback) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  }
  // Photos are kept in memory after the first read; the table draws every row
  // and parsing the whole photo store per row made the list slow.
  let photosCache = null;
  function uploadedPhotos() {
    if (!photosCache) {
      try { photosCache = JSON.parse(localStorage.getItem(PHOTO_KEY) || "{}"); } catch (e) { photosCache = {}; }
    }
    return photosCache;
  }
  function savePhotos(photos) {
    photosCache = photos;
    localStorage.setItem(PHOTO_KEY, JSON.stringify(photos));
  }
  function photoSrc(s) {
    return uploadedPhotos()[s.id] || "photos/" + s.id + ".jpg";
  }
  function dash(v) { return v ? v : "—"; }
  function needsPlate(s) {
    return (s.permission === "Motorbike" || s.permission === "Electric Motorbike") && !s.plate;
  }
  function matchesFilters(s) {
    if (state.grade && s.gradeKep !== state.grade && s.gradeLep !== state.grade) return false;
    if (state.perm && s.permission !== state.perm) return false;
    if (state.sex && s.sex !== state.sex) return false;
    if (state.status === "allowed" && !s.allowed) return false;
    if (state.status === "blocked" && s.allowed) return false;
    if (state.status === "noplate" && !needsPlate(s)) return false;
    if (state.q) {
      const hay = [s.id, s.admission, s.nameEn, s.nameKh, s.plate, s.parentName, s.parentPhone].join(" ").toLowerCase();
      if (!state.q.split(/\s+/).every((t) => hay.includes(t))) return false;
    }
    return true;
  }
  function shown() { return ROSTER.filter(matchesFilters); }

  // ---------- ID card markup (template layout; used on screen and in print) ----------
  function cardHTML(s) {
    const cfg = settings();
    const logoSrc = cfg.logo || "assets/logo.png";
    const sigSrc = cfg.signature || "assets/signature.png";
    const plate = s.plate ? '<div data-part="plate">Plate: <b>' + esc(s.plate) + "</b></div>" : "";
    const stamp = s.allowed ? "" : '<div class="stamp">NOT ALLOWED</div>';
    // Fixed stamps keep their saved position but leave out data-part, so the card editor cannot select or move them.
    const schoolStamp = cfg.stamp
      ? '<img class="school-stamp ' + (cfg.stampLayer === "behind" ? "behind" : "front") + '"' +
        (cfg.stampLocked ? "" : ' data-part="stamp"') +
        ' alt="" src="' + esc(cfg.stamp) + '" onerror="this.remove()">'
      : "";
    return (
      '<article class="card' + (s.allowed ? "" : " blocked") + '">' +
        '<div class="card-main' + (cfg.photo.side === "left" ? " photo-left" : "") + '">' +
          '<div class="left">' +
            '<div class="top">' +
              '<div class="logo" data-part="logo"><img alt="" src="' + esc(logoSrc) + '" onerror="this.remove()">' +
                '<div class="logo-txt"><span class="band">' + esc(cfg.schoolName) + "</span>" +
                '<span class="word">' + esc(cfg.shortName) + "</span></div></div>" +
              '<div class="titles">' +
                '<div class="kh-title" data-part="title">លិខិតអនុញ្ញាត/Permit Card</div>' +
                '<div class="kh-line" data-part="nameKh">ឈ្មោះ: <b>' + esc(dash(s.nameKh)) + "</b></div>" +
                '<div class="en-line" data-part="nameEn">Name: <b>' + esc(s.nameEn) + "</b></div>" +
                '<div class="kh-line small" data-part="cls">ថ្នាក់/Class: <b>' + esc(dash(s.gradeLep)) + " / " + esc(dash(s.gradeKep)) + "</b></div>" +
              "</div>" +
            "</div>" +
            '<div class="details">' +
              '<div class="adm" data-part="adm">លេខសម្គាល់ / Admission No: <b>' + esc(s.admission) + "</b></div>" +
              '<div data-part="sex">ភេទ/Sex: <b>' + esc(dash(s.sexKh)) + "/" + esc(s.sex) + "</b></div>" +
              '<div data-part="permit">Permit Type: <b>' + esc(s.permission) + "</b></div>" +
              plate +
            "</div>" +
            '<p class="pledge" data-part="pledge">' + esc(cfg.pledge) + "</p>" +
            '<div class="sign" data-part="sign"><img class="sig" alt="" src="' + esc(sigSrc) + '" onerror="this.remove()"><span class="line"></span>' +
              "<b>" + esc(cfg.signerName) + "</b><span>" + esc(cfg.signerTitle) + "</span></div>" +
          "</div>" +
          '<div class="photo" data-part="photo"><span class="initials">' + esc(initials(s.nameEn)) + "</span>" +
            '<img alt="" src="' + esc(photoSrc(s)) + '" onerror="this.remove()"></div>' +
        "</div>" +
        schoolStamp + stamp +
      "</article>"
    );
  }

  // ---------- stats & table ----------
  function renderStats() {
    if (!$("stats")) return; // stats strip was removed; the dashboard shows these numbers
    const count = (fn) => ROSTER.filter(fn).length;
    const items = [
      ["Students", ROSTER.length],
      ["Allowed", count((s) => s.allowed)],
      ["Not allowed", count((s) => !s.allowed), true],
      ["Bike", count((s) => s.permission === "Bike")],
      ["Motorbike", count((s) => s.permission === "Motorbike" || s.permission === "Electric Motorbike")],
      ["Walk", count((s) => s.permission === "Walk")],
      ["Motorbike, no plate", count(needsPlate), true],
    ];
    $("stats").innerHTML = items.map(([label, n, warn]) =>
      '<div class="stat' + (warn && n ? " warn" : "") + '"><b>' + n + "</b><span>" + label + "</span></div>").join("");
  }

  function gradeText(s) {
    const parts = [];
    if (s.gradeLep) parts.push("LEP " + s.gradeLep);
    if (s.gradeKep) parts.push("KEP " + s.gradeKep);
    return parts.join(" · ") || "—";
  }

  function rowHTML(s) {
    const cls = s.allowed ? "" : ' class="blocked"';
    const checked = state.selected.has(s.id) ? " checked" : "";
    const status = s.allowed
      ? '<span class="badge ok">Allowed</span>'
      : '<span class="badge no">Not allowed</span>';
    const plateNote = needsPlate(s) ? ' <span class="badge warn">no plate</span>' : "";
    return (
      "<tr data-id=\"" + esc(s.id) + "\"" + cls + ">" +
        '<td><input type="checkbox" data-sel="' + esc(s.id) + '"' + checked + "></td>" +
        "<td>" + esc(s.id) + "</td>" +
        '<td><span class="thumb"><span>' + esc(initials(s.nameEn)) + "</span>" +
          '<img alt="" src="' + esc(photoSrc(s)) + '" loading="lazy" decoding="async" onerror="this.remove()"></span></td>' +
        "<td><div>" + esc(s.nameEn) + '</div><div class="kh sub-line">' + esc(s.nameKh) + "</div></td>" +
        "<td>" + esc(s.sex) + "</td>" +
        "<td>" + esc(gradeText(s)) + "</td>" +
        '<td><span class="perm ' + (PERM_CLASS[s.permission] || "other") + '">' + esc(s.permission) + "</span></td>" +
        "<td>" + esc(s.plate || "—") + "</td>" +
        "<td>" + status + plateNote + "</td>" +
        '<td><button class="btn ghost del-btn" data-del="' + esc(s.id) + '">Delete</button></td>' +
      "</tr>"
    );
  }

  function render() {
    const all = shown(); // every student that matches the filters
    // Going back to page 1 whenever a filter changes
    const filterKey = [state.q, state.grade, state.perm, state.status, state.sex].join("|");
    if (filterKey !== state.filterKey) { state.page = 1; state.filterKey = filterKey; }
    const pages = Math.max(1, Math.ceil(all.length / state.pageSize));
    state.page = Math.min(Math.max(1, state.page), pages);
    const start = (state.page - 1) * state.pageSize;
    const onPage = all.slice(start, start + state.pageSize);
    $("rows").innerHTML = onPage.map(rowHTML).join("");
    $("count").textContent = "Showing " + all.length + " of " + ROSTER.length + " students";
    renderPager(pages, all.length);
    const selCount = state.selected.size;
    $("btnPrintSel").disabled = selCount === 0;
    $("btnPrintSel").textContent = "Print selected cards" + (selCount ? " (" + selCount + ")" : "");
    $("btnPrintAll").disabled = all.length === 0;
    $("btnPrintAll").textContent = "Print all shown (" + all.length + ")";
    $("selAll").checked = onPage.length > 0 && onPage.every((s) => state.selected.has(s.id));
  }

  function renderPager(pages, total) {
    const el = $("pager");
    el.hidden = total === 0;
    el.innerHTML =
      '<button class="btn ghost" data-page="' + (state.page - 1) + '"' + (state.page <= 1 ? " disabled" : "") + ">‹ Prev</button>" +
      "<span>Page " + state.page + " of " + pages + "</span>" +
      '<button class="btn ghost" data-page="' + (state.page + 1) + '"' + (state.page >= pages ? " disabled" : "") + ">Next ›</button>" +
      '<label class="pager-size">Rows per page <select id="pageSize">' +
      [25, 50, 100].map((n) => "<option" + (n === state.pageSize ? " selected" : "") + ">" + n + "</option>").join("") +
      "</select></label>";
  }

  // ---------- select and move a card part on the card preview ----------
  // ---------- select and move / resize card parts on the card preview ----------
  // Click a part to select it; Shift+click adds or removes parts; Ctrl+A selects all.
  // Drag a selected part to move the whole selection. Arrow keys nudge (Shift = bigger step),
  // + / - resize. Every change is saved in Card settings (mm offsets, % sizes), so prints match.
  let resetPartSelection = () => {};
  (function setupPartEditor() {
    const box = $("modalCard");
    const sel = new Set();
    let drag = null;
    const MARGIN_MM = 1; // parts must stay this far inside the card edge (just inside the 0.6 mm border)
    // How far a part may be moved from its default spot. Set to the card size so any part, including the stamp,
    // can reach any spot. groupInside() still stops a part from leaving the card.
    const OFFSET_MAX_X = 85; // mm (card is 85.6 mm wide)
    const OFFSET_MAX_Y = 58; // mm (card is 58 mm tall)
    const DEFAULT_HINT = ""; // no hint text when nothing is selected

    const cardEl = () => box.querySelector(".card");
    const partEl = (key) => box.querySelector('.card [data-part="' + key + '"]');
    const allKeys = () => [...box.querySelectorAll(".card [data-part]")].map((el) => el.dataset.part);

    function paintSelection() {
      box.querySelectorAll(".card [data-part]").forEach((el) => el.classList.toggle("selected", sel.has(el.dataset.part)));
      $("mHint").textContent = sel.size
        ? sel.size + " part(s) selected · drag, arrow keys (Shift = bigger step) move · + / − resize"
        : DEFAULT_HINT;
    }
    // Current saved position of a part, in mm.
    function baseOffset(key) {
      const cfg = settings();
      if (key === "photo") return { x: cfg.photo.x, y: cfg.photo.y };
      const o = cfg.offsets[key] || { x: 0, y: 0 };
      return { x: o.x, y: o.y };
    }
    // Show a position while editing (CSS variables only; nothing is saved yet).
    function showOffset(key, pos) {
      const prefix = key === "photo" ? "--photo" : "--o-" + key;
      const root = document.documentElement.style;
      root.setProperty(prefix + "-x", pos.x.toFixed(1) + "mm");
      root.setProperty(prefix + "-y", pos.y.toFixed(1) + "mm");
    }
    // True if every given part is still inside the card, with the margin.
    function groupInside(keys) {
      const card = cardEl();
      if (!card) return false;
      const c = card.getBoundingClientRect();
      const m = MARGIN_MM / (85.6 / c.width);
      return keys.every((k) => {
        const el = partEl(k);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.left >= c.left + m - 0.5 && r.right <= c.right - m + 0.5 &&
               r.top >= c.top + m - 0.5 && r.bottom <= c.bottom - m + 0.5;
      });
    }
    // Save positions (mm) for several parts in one go.
    function saveOffsets(map) {
      const cfg = JSON.parse(JSON.stringify(settings()));
      Object.keys(map).forEach((k) => {
        const p = { x: Math.round(map[k].x * 10) / 10, y: Math.round(map[k].y * 10) / 10 };
        if (k === "photo") { cfg.photo.x = p.x; cfg.photo.y = p.y; } else { cfg.offsets[k] = p; }
      });
      saveSettings(cfg);
      fillPhotoFields(cfg.photo);
    }
    function nudge(dxMm, dyMm) {
      const keys = [...sel];
      if (!keys.length) return;
      const before = {};
      const next = {};
      keys.forEach((k) => {
        before[k] = baseOffset(k);
        next[k] = {
          x: clampNum(before[k].x + dxMm, -OFFSET_MAX_X, OFFSET_MAX_X, before[k].x),
          y: clampNum(before[k].y + dyMm, -OFFSET_MAX_Y, OFFSET_MAX_Y, before[k].y),
        };
        showOffset(k, next[k]);
      });
      if (!groupInside(keys)) { keys.forEach((k) => showOffset(k, before[k])); return; } // would leave the card
      saveOffsets(next);
    }
    function resize(delta) {
      const keys = [...sel];
      if (!keys.length) return;
      const before = JSON.parse(JSON.stringify(settings()));
      const cfg = JSON.parse(JSON.stringify(before));
      keys.forEach((k) => { const [lo, hi] = SCALE_RANGE(k); cfg.scale[k] = clampNum(cfg.scale[k] + delta, lo, hi, cfg.scale[k]); });
      saveSettings(cfg); // applies the new sizes to the card
      if (!groupInside(keys)) { saveSettings(before); return; } // would leave the card: undo
      fillScaleFields(cfg.scale);
    }
    function selectAll() {
      sel.clear();
      allKeys().forEach((k) => sel.add(k));
      paintSelection();
    }
    resetPartSelection = () => { sel.clear(); paintSelection(); };

    box.addEventListener("pointerdown", (e) => {
      const card = cardEl();
      if (!card) return;
      const el = e.target.closest(".card [data-part]");
      if (!el) {
        if (!e.shiftKey) { sel.clear(); paintSelection(); }
        return;
      }
      e.preventDefault();
      const key = el.dataset.part;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (sel.has(key)) sel.delete(key); else sel.add(key);
        paintSelection();
        return;
      }
      if (!sel.has(key)) { sel.clear(); sel.add(key); }
      paintSelection();

      // Start dragging the whole selection; it may move only as far as every part can stay inside the card.
      const cardBox = card.getBoundingClientRect();
      const mmPerPx = 85.6 / cardBox.width;
      const m = MARGIN_MM / mmPerPx;
      let minDx = -Infinity, maxDx = Infinity, minDy = -Infinity, maxDy = Infinity;
      const base = {};
      [...sel].forEach((k) => {
        const pe = partEl(k);
        if (!pe) return;
        const r = pe.getBoundingClientRect();
        minDx = Math.max(minDx, cardBox.left + m - r.left);
        maxDx = Math.min(maxDx, cardBox.right - m - r.right);
        minDy = Math.max(minDy, cardBox.top + m - r.top);
        maxDy = Math.min(maxDy, cardBox.bottom - m - r.bottom);
        base[k] = baseOffset(k);
      });
      drag = { keys: Object.keys(base), base, x0: e.clientX, y0: e.clientY, mmPerPx, minDx, maxDx, minDy, maxDy, pointerId: e.pointerId, el, moved: false, result: null };
      el.setPointerCapture(e.pointerId);
    });

    box.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = clampNum(e.clientX - drag.x0, drag.minDx, drag.maxDx, 0);
      const dy = clampNum(e.clientY - drag.y0, drag.minDy, drag.maxDy, 0);
      if (dx || dy) drag.moved = true;
      drag.result = {};
      drag.keys.forEach((k) => {
        const b = drag.base[k];
        const p = {
          x: clampNum(b.x + dx * drag.mmPerPx, -OFFSET_MAX_X, OFFSET_MAX_X, b.x),
          y: clampNum(b.y + dy * drag.mmPerPx, -OFFSET_MAX_Y, OFFSET_MAX_Y, b.y),
        };
        drag.result[k] = p;
        showOffset(k, p);
      });
    });

    function endDrag(e, cancelled) {
      if (!drag) return;
      const d = drag;
      drag = null;
      try { d.el.releasePointerCapture(d.pointerId); } catch (err) { /* already released */ }
      if (cancelled || !d.moved || !d.result) return applySettings(); // click only, or cancelled: keep saved positions
      saveOffsets(d.result);
    }
    box.addEventListener("pointerup", (e) => endDrag(e, false));
    box.addEventListener("pointercancel", (e) => endDrag(e, true));

    $("mSelectAll").addEventListener("click", selectAll);
    document.addEventListener("keydown", (e) => {
      if ($("modal").hidden) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); selectAll(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = e.shiftKey ? 2 : 0.5;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key]) {
        if (!sel.size) return;
        e.preventDefault();
        nudge(moves[e.key][0], moves[e.key][1]);
      } else if (e.key === "+" || e.key === "=") {
        if (sel.size) { e.preventDefault(); resize(5); }
      } else if (e.key === "-" || e.key === "_") {
        if (sel.size) { e.preventDefault(); resize(-5); }
      }
    });
    paintSelection();
  })();

  // ---------- student preview modal ----------
  function openCard(id) {
    const s = ROSTER.find((x) => x.id === id);
    if (!s) return;
    state.current = s;
    $("modalCard").innerHTML = cardHTML(s);
    resetPartSelection();
    const notes = [];
    if (needsPlate(s)) notes.push("No plate number on file for this motorbike.");
    if (s.dropOutInOldSheet) notes.push("Marked Drop Out in the older sheet — please confirm.");
    $("mNote").textContent = notes.join(" ");
    $("mRemovePhoto").disabled = !uploadedPhotos()[s.id];
    $("modal").hidden = false;
  }
  function closeCard() { $("modal").hidden = true; state.current = null; }

  // ---------- image handling ----------
  // Crop-to-fill for student photos (card proportion), JPEG.
  function resizePhoto(file) {
    return loadImage(file).then((img) => {
      const w = 160, h = 200;
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const scale = Math.max(w / img.width, h / img.height);
      const sw = w / scale, sh = h / scale;
      const sx = (img.width - sw) / 2, sy = (img.height - sh) / 2;
      canvas.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      return canvas.toDataURL("image/jpeg", 0.8);
    });
  }
  // Keep proportions, fit inside maxSide, PNG so transparency survives (logo / signature).
  function resizeKeep(file, maxSide) {
    return loadImage(file).then((img) => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    });
  }
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => resolve(img);
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- card settings page ----------
  function openSettings() {
    state.draft = JSON.parse(JSON.stringify(settings())); // copy: the form must not change the saved object until Save
    $("sSchool").value = state.draft.schoolName;
    $("sShort").value = state.draft.shortName;
    $("sYear").value = state.draft.year;
    $("sSigner").value = state.draft.signerName;
    $("sTitle").value = state.draft.signerTitle;
    $("sPledge").value = state.draft.pledge;
    $("sLoginTitle").value = state.draft.loginText.title;
    $("sLoginSub").value = state.draft.loginText.subtitle;
    $("sLoginSignIn").value = state.draft.loginText.signIn;
    $("sLoginIntro").value = state.draft.loginText.intro;
    $("sStampLayer").value = state.draft.stampLayer === "behind" ? "behind" : "front";
    $("sStampLock").value = state.draft.stampLocked ? "fixed" : "move";
    $("sFont").value = state.draft.font;
    $("sAlign").value = state.draft.align;
    fillPhotoFields(state.draft.photo);
    fillScaleFields(state.draft.scale);
    updateFontPreview();
    $("sNote").textContent = "";
    renderUploadPreviews();
    $("settings").hidden = false;
  }
  function closeSettings() { $("settings").hidden = true; state.draft = null; }

  function renderUploadPreviews() {
    const d = state.draft;
    const show = (src, fallback) => src ? '<img src="' + esc(src) + '" alt="">' : '<span class="muted">' + esc(fallback) + "</span>";
    $("pLogo").innerHTML = show(d.logo, "Built-in text logo (or assets/logo.png)");
    $("pSig").innerHTML = show(d.signature, "No signature (or assets/signature.png)");
    $("pStamp").innerHTML = show(d.stamp, "No stamp");
  }

  function readSettingsForm() {
    const d = state.draft;
    d.schoolName = $("sSchool").value.trim() || DEFAULTS.schoolName;
    d.shortName = $("sShort").value.trim() || DEFAULTS.shortName;
    d.year = $("sYear").value.trim() || DEFAULTS.year;
    d.signerName = $("sSigner").value.trim();
    d.signerTitle = $("sTitle").value.trim();
    d.pledge = $("sPledge").value.trim() || DEFAULTS.pledge;
    d.loginText = {
      title: $("sLoginTitle").value.trim() || DEFAULTS.loginText.title,
      subtitle: $("sLoginSub").value.trim() || DEFAULTS.loginText.subtitle,
      signIn: $("sLoginSignIn").value.trim() || DEFAULTS.loginText.signIn,
      intro: $("sLoginIntro").value.trim() || DEFAULTS.loginText.intro,
    };
    d.stampLayer = $("sStampLayer").value === "behind" ? "behind" : "front";
    d.stampLocked = $("sStampLock").value === "fixed";
    d.font = $("sFont").value || DEFAULTS.font;
    d.align = ["left", "center", "right"].includes($("sAlign").value) ? $("sAlign").value : DEFAULTS.align;
    d.photo = {
      w: clampNum($("sPhotoW").value, 10, 60, DEFAULTS.photo.w),
      h: clampNum($("sPhotoH").value, 10, 60, DEFAULTS.photo.h),
      x: clampNum($("sPhotoX").value, -20, 20, DEFAULTS.photo.x),
      y: clampNum($("sPhotoY").value, -20, 20, DEFAULTS.photo.y),
      side: $("sPhotoSide").value === "left" ? "left" : "right",
    };
    d.scale = readScale();
    return d;
  }

  function fillPhotoFields(p) {
    $("sPhotoW").value = p.w;
    $("sPhotoH").value = p.h;
    $("sPhotoX").value = p.x;
    $("sPhotoY").value = p.y;
    $("sPhotoSide").value = p.side;
  }

  function updateFontPreview() {
    const f = state.draft ? state.draft.font : settings().font;
    $("sFontPreview").style.fontFamily = f;
  }

  // ---------- printing & export ----------
  // Activity log: newest first, capped at 1000 entries. Types: print, add, edit, delete, import, reset, settings.
  const LOG_KEY = "sid-log";
  function activityLog() {
    try { return JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); } catch (e) { return []; }
  }
  function logEvent(type, text) {
    const list = activityLog();
    list.unshift({ at: new Date().toISOString(), type: type, text: text });
    localStorage.setItem(LOG_KEY, JSON.stringify(list.slice(0, 1000)));
  }
  function clearLog() { localStorage.setItem(LOG_KEY, "[]"); }

  function printLog() {
    try { return JSON.parse(localStorage.getItem(PRINT_KEY) || "{}"); } catch (e) { return {}; }
  }
  // Each card in a print job counts as one print for that student.
  function recordPrints(list) {
    const log = printLog();
    const now = new Date().toISOString();
    list.forEach((s) => { (log[s.id] = log[s.id] || []).push(now); });
    localStorage.setItem(PRINT_KEY, JSON.stringify(log));
  }

  function printCards(list) {
    if (!list.length) return;
    recordPrints(list);
    const ids = list.map((s) => s.id);
    logEvent("print", "Printed " + list.length + " card" + (list.length === 1 ? "" : "s") + ": ID " +
      ids.slice(0, 10).join(", ") + (ids.length > 10 ? " … (+" + (ids.length - 10) + ")" : ""));
    $("print-area").innerHTML = list.map(cardHTML).join("");
    setTimeout(() => window.print(), 150); // let images paint first
  }

  // Save as PDF: opens the browser print dialog so the user picks "Save as PDF".
  // Unlike printCards, this does not count toward the print log.
  function saveCardsPdf(list) {
    if (!list.length) return;
    const ids = list.map((s) => s.id);
    logEvent("print", "Saved as PDF " + list.length + " card" + (list.length === 1 ? "" : "s") + ": ID " +
      ids.slice(0, 10).join(", ") + (ids.length > 10 ? " … (+" + (ids.length - 10) + ")" : ""));
    $("print-area").innerHTML = list.map(cardHTML).join("");
    // The browser uses the document title as the default PDF file name.
    const prevTitle = document.title;
    document.title = list.length === 1
      ? "ID-card-" + (list[0].admission || list[0].id)
      : "ID-cards-" + list.length;
    const restore = () => { document.title = prevTitle; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    setTimeout(() => window.print(), 150);
  }

  function exportCsv(list) {
    const cols = [
      ["ID", "id"], ["Admission", "admission"], ["Name (EN)", "nameEn"], ["Name (KH)", "nameKh"],
      ["Sex", "sex"], ["Grade LEP", "gradeLep"], ["Grade KEP", "gradeKep"], ["Permission", "permission"],
      ["Plate", "plate"], ["Parent", "parentName"], ["Parent phone", "parentPhone"],
      ["Allowed", (s) => (s.allowed ? "Yes" : "No")],
    ];
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const lines = [cols.map((c) => q(c[0])).join(",")];
    list.forEach((s) => lines.push(cols.map((c) => q(typeof c[1] === "function" ? c[1](s) : s[c[1]])).join(",")));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }); // BOM so Excel reads Khmer
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "student-permission-" + settings().year + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- grade filter ----------
  function fillGradeOptions() {
    const current = $("fGrade").value;
    const grades = [...new Set(ROSTER.flatMap((s) => [s.gradeKep, s.gradeLep]).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    $("fGrade").innerHTML = '<option value="">All grades</option>' +
      grades.map((g) => "<option>" + esc(g) + "</option>").join("");
    if (grades.includes(current)) $("fGrade").value = current;
    else { $("fGrade").value = ""; state.grade = ""; }
  }

  // ---------- student entry form ----------
  function nextId() {
    const max = ROSTER.reduce((m, s) => Math.max(m, parseInt(s.id, 10) || 0), 0);
    return String(max + 1).padStart(4, "0");
  }

  function openEntry(id) {
    const existing = id ? ROSTER.find((s) => s.id === id) : null;
    state.editing = existing ? existing.id : null;
    const v = existing || { id: nextId(), admission: "", nameEn: "", nameKh: "", sex: "Male",
      gradeLep: "", gradeKep: "", permission: "Bike", plate: "", parentName: "", parentPhone: "", allowed: true };
    $("entryTitle").textContent = existing ? "Edit student · ID " + existing.id : "Add student";
    $("eId").value = v.id;
    $("eId").readOnly = !!existing;
    $("eAdm").value = v.admission;
    $("eNameEn").value = v.nameEn;
    $("eNameKh").value = v.nameKh;
    $("eSex").value = v.sex || "Male";
    $("ePerm").value = v.permission || "Bike";
    $("eLep").value = v.gradeLep;
    $("eKep").value = v.gradeKep;
    $("ePlate").value = v.plate;
    $("eParent").value = v.parentName;
    $("ePhone").value = v.parentPhone;
    $("eAllowed").checked = v.allowed !== false;
    $("eDelete").hidden = !existing;
    $("eNote").textContent = "";
    // photo: undefined = unchanged, string = new upload, null = remove on save
    state.entryPhoto = undefined;
    setEntryPhotoPreview(existing ? photoSrc(existing) : "");
    $("entry").hidden = false;
  }
  function closeEntry() { $("entry").hidden = true; state.editing = null; state.entryPhoto = undefined; }

  function setEntryPhotoPreview(src) {
    const box = $("ePhotoPrev");
    if (!src) { box.innerHTML = '<span class="muted">No photo</span>'; return; }
    // if the image file is missing, swap it for the "No photo" text
    box.innerHTML = '<img alt="" src="' + esc(src) + '" onerror="var b=this.parentNode;this.remove();b.innerHTML=\'<span class=muted>No photo</span>\'">';
  }

  function saveEntry() {
    const id = $("eId").value.trim();
    const err = (msg) => { $("eNote").textContent = msg; };
    if (!/^\d{1,4}$/.test(id)) return err("ID must be a number up to 4 digits.");
    const isNew = !state.editing;
    if (isNew && ROSTER.some((s) => s.id === String(id).padStart(4, "0"))) return err("That ID is already used.");
    const padded = String(id).padStart(4, "0");
    const nameEn = $("eNameEn").value.trim();
    let admission = $("eAdm").value.trim();
    if (/^\d+$/.test(admission)) admission = admission.padStart(6, "0");
    if (!admission) return err("Admission No. is required.");
    const clash = ROSTER.find((s) => s.admission === admission && s.id !== padded);
    if (clash) return err("Admission No. " + admission + " is already used by " + clash.nameEn + " (ID " + clash.id + ").");
    const rawPhone = $("ePhone").value.trim();
    if (rawPhone && rawPhone.replace(/\D/g, "").length < 8) return err("Parent phone needs at least 8 digits, or leave it blank.");
    if (!nameEn) return err("English name is required.");
    const sex = $("eSex").value;
    const permission = $("ePerm").value;
    const base = state.editing ? ROSTER.find((s) => s.id === state.editing) : null;

    const rec = {
      id: padded,
      no: base ? base.no : parseInt(padded, 10),
      admission,
      nameEn,
      nameKh: $("eNameKh").value.trim(),
      sex,
      sexKh: sex === "Male" ? "ប្រុស" : "ស្រី",
      gradeLep: $("eLep").value.trim(),
      gradeKep: $("eKep").value.trim(),
      permission,
      permissionRaw: permission,
      plate: $("ePlate").value.trim(),
      parentName: $("eParent").value.trim(),
      parentPhone: $("ePhone").value.replace(/\D/g, ""),
      allowed: $("eAllowed").checked,
      dropOutInOldSheet: base ? base.dropOutInOldSheet : false,
    };
    if (state.entryPhoto !== undefined) {
      const photos = uploadedPhotos();
      if (state.entryPhoto) photos[padded] = state.entryPhoto;
      else delete photos[padded];
      savePhotos(photos);
    }
    if (SERVER_ROSTER) {
      $("eNote").textContent = "Saving…";
      saveStudentToServer(rec, isNew)
        .then(() => closeEntry())
        .catch((err) => { $("eNote").textContent = err.message; });
      return;
    }
    const e = entries();
    e.overrides[padded] = rec;
    e.deleted = e.deleted.filter((x) => x !== padded);
    saveEntries(e);
    logEvent(isNew ? "add" : "edit", (isNew ? "Added" : "Edited") + " student " + padded + " (" + nameEn + ")");
    afterRosterChange();
    closeEntry();
  }

  // Deletes one student (from the database when signed in, otherwise from this browser's list).
  // done() runs after a successful delete; onError(err) runs if the database refuses it.
  function deleteStudent(id, done, onError) {
    const fail = onError || ((err) => { $("backupNote").textContent = err.message; });
    if (SERVER_ROSTER) {
      if (!confirm("Delete student ID " + id + " from the database? This cannot be undone.")) return;
      deleteStudentFromServer(id).then(() => { if (done) done(); }).catch(fail);
      return;
    }
    if (!confirm("Delete student ID " + id + " from the list? You can restore it with Reset all manual entries.")) return;
    const e = entries();
    delete e.overrides[id];
    if (BASE.some((s) => s.id === id) && !e.deleted.includes(id)) e.deleted.push(id);
    saveEntries(e);
    logEvent("delete", "Deleted student " + id);
    state.selected.delete(id);
    afterRosterChange();
    if (done) done();
  }

  function deleteEntry() {
    if (!state.editing) return;
    deleteStudent(state.editing, closeEntry, (err) => { $("eNote").textContent = err.message; });
  }

  function afterRosterChange() {
    refreshRoster();
    fillGradeOptions();
    renderStats();
    render();
  }

  function exportEntries() {
    const blob = new Blob([JSON.stringify(entries(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "student-entries-backup.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- CSV import (Excel: File > Save As > CSV UTF-8) ----------
  const CSV_HEADERS = {
    id: "id", admission: "admission", admissionno: "admission", nameen: "nameEn", name: "nameEn",
    englishname: "nameEn", namekh: "nameKh", khmername: "nameKh", sex: "sex", gradelep: "gradeLep",
    lep: "gradeLep", gradekep: "gradeKep", kep: "gradeKep", permission: "permission", plate: "plate",
    parent: "parentName", parentname: "parentName", parentphone: "parentPhone", phone: "parentPhone",
    allowed: "allowed",
  };

  // Splits CSV text into rows of cells. Handles quoted cells, "" escapes and CRLF line ends.
  function parseCsv(text) {
    const rows = [];
    let row = [], field = "", quoted = false;
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
  }

  // Turns CSV text into student records. Rows that break a rule are skipped and reported.
  function importCsvText(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { error: "The file has no student rows." };
    const col = {};
    rows[0].forEach((h, i) => {
      const key = CSV_HEADERS[h.toLowerCase().replace(/[^a-z]/g, "")];
      if (key && col[key] === undefined) col[key] = i;
    });
    if (col.nameEn === undefined || col.admission === undefined) {
      return { error: "The first row needs Admission and Name (EN) columns." };
    }

    const e = entries();
    const usedIds = new Set(ROSTER.map((s) => s.id));
    const usedAdm = new Set(ROSTER.map((s) => s.admission));
    let maxId = ROSTER.reduce((m, s) => Math.max(m, parseInt(s.id, 10) || 0), 0);
    const perms = Object.keys(PERM_CLASS);
    const added = [];
    const recs = [];
    const problems = [];

    rows.slice(1).forEach((r, n) => {
      const line = n + 2;
      const get = (k) => (col[k] === undefined ? "" : (r[col[k]] || "").trim());
      const fail = (msg) => problems.push("Row " + line + ": " + msg);

      const nameEn = get("nameEn");
      if (!nameEn) return fail("English name is missing.");

      let id = get("id").replace(/\D/g, "");
      if (id) {
        if (id.length > 4) return fail("ID is more than 4 digits.");
        id = id.padStart(4, "0");
        if (usedIds.has(id)) return fail("ID " + id + " is already on the roster.");
      } else {
        id = String(maxId + 1).padStart(4, "0");
      }

      let admission = get("admission");
      if (/^\d+$/.test(admission)) admission = admission.padStart(6, "0");
      if (!admission) return fail("Admission No. is missing.");
      if (usedAdm.has(admission)) return fail("Admission No. " + admission + " is already used.");

      const rawPhone = get("parentPhone");
      if (rawPhone && rawPhone.replace(/\D/g, "").length < 8) return fail("Parent phone needs at least 8 digits.");

      const permRaw = get("permission") || "Bike";
      const permission = perms.find((p) => p.toLowerCase() === permRaw.toLowerCase());
      if (!permission) return fail("Unknown permission \"" + permRaw + "\" (use Bike, Motorbike, Electric Motorbike or Walk).");

      const sex = /^(f|female|ស្រី)/i.test(get("sex")) ? "Female" : "Male";
      const allowed = !/^(no|n|false|0)$/i.test(get("allowed"));

      usedIds.add(id);
      usedAdm.add(admission);
      maxId = Math.max(maxId, parseInt(id, 10));
      const rec = {
        id, no: parseInt(id, 10), admission, nameEn,
        nameKh: get("nameKh"),
        sex, sexKh: sex === "Male" ? "ប្រុស" : "ស្រី",
        gradeLep: get("gradeLep"), gradeKep: get("gradeKep"),
        permission, permissionRaw: permission,
        plate: get("plate"), parentName: get("parentName"),
        parentPhone: rawPhone.replace(/\D/g, ""),
        allowed, dropOutInOldSheet: false,
      };
      e.overrides[id] = rec;
      e.deleted = e.deleted.filter((x) => x !== id);
      added.push(id);
      recs.push(rec);
    });

    if (added.length && !SERVER_ROSTER) { saveEntries(e); afterRosterChange(); }
    return { added: added.length, problems, recs };
  }

  function importCsv(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      const result = importCsvText(String(reader.result || ""));
      if (result.error) { $("backupNote").textContent = result.error; return; }
      let added = result.added;
      let saveProblems = [];
      if (SERVER_ROSTER) {
        // Save each new student to the database. Stop at the first error so nothing is half-saved silently.
        added = 0;
        for (const rec of result.recs) {
          try { await serverRequest("POST", "/api/students", rec); added++; }
          catch (err) { saveProblems.push("ID " + rec.id + ": " + err.message); break; }
        }
        await loadServerRoster();
      }
      logEvent("import", "Imported " + added + " students from CSV" + (result.problems.length ? ", skipped " + result.problems.length : ""));
      const skipped = result.problems.concat(saveProblems);
      $("backupNote").textContent = "Imported " + added + " students from CSV." +
        (skipped.length ? " Skipped " + skipped.length + ": " + skipped.slice(0, 5).join(" ") + (skipped.length > 5 ? " …" : "") : "");
    };
    reader.readAsText(file, "utf-8");
  }

  // ---------- wiring ----------
  function init() {
    $("year").textContent = settings().year;
    applySettings();

    refreshRoster();
    fillGradeOptions();
    loadServerRoster(); // uses the database list when signed in
    window.addEventListener("sid-signed-in", loadServerRoster);

    const bind = (id, key) => $(id).addEventListener("change", (e) => { state[key] = e.target.value; render(); });
    bind("fGrade", "grade"); bind("fPerm", "perm"); bind("fStatus", "status"); bind("fSex", "sex");
    $("q").addEventListener("input", (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });

    $("pager").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-page]");
      if (btn && !btn.disabled) { state.page = Number(btn.dataset.page); render(); }
    });
    $("pager").addEventListener("change", (e) => {
      if (e.target.id === "pageSize") { state.pageSize = Number(e.target.value); state.page = 1; render(); }
    });

    $("rows").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      const delBtn = e.target.closest("[data-del]");
      if (delBtn) { deleteStudent(delBtn.dataset.del, null); return; }
      if (e.target.matches('input[type="checkbox"]')) {
        const id = tr.dataset.id;
        e.target.checked ? state.selected.add(id) : state.selected.delete(id);
        render();
        return;
      }
      openCard(tr.dataset.id);
    });

    $("selAll").addEventListener("change", (e) => {
      shown().forEach((s) => (e.target.checked ? state.selected.add(s.id) : state.selected.delete(s.id)));
      render();
    });
    $("btnClear").addEventListener("click", () => { state.selected.clear(); render(); });
    $("btnPrintSel").addEventListener("click", () => printCards(ROSTER.filter((s) => state.selected.has(s.id))));
    $("btnPrintAll").addEventListener("click", () => printCards(shown()));
    $("btnCsv").addEventListener("click", () => exportCsv(shown()));

    // student preview modal
    $("mClose").addEventListener("click", closeCard);
    $("modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeCard(); });
    $("mPrint").addEventListener("click", () => state.current && printCards([state.current]));
    $("mSavePdf").addEventListener("click", () => state.current && saveCardsPdf([state.current]));
    $("mSave").addEventListener("click", () => {
      // Layout changes are written as they are made; Save writes the current card settings again and confirms.
      saveSettings(JSON.parse(JSON.stringify(settings())));
      $("mNote").textContent = "Card layout saved.";
    });
    $("mApplyAll").addEventListener("click", () => {
      // Card layout is shared by every card, so saving it applies it to all of them.
      saveSettings(JSON.parse(JSON.stringify(settings())));
      const id = state.current && state.current.id;
      if (id) openCard(id); // redraw this preview with the saved layout
      render();             // refresh the student list
      $("mNote").textContent = "Layout applied to all " + ROSTER.length + " cards.";
    });
    $("mFile").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file || !state.current) return;
      try {
        const dataUrl = await resizePhoto(file);
        const photos = uploadedPhotos();
        photos[state.current.id] = dataUrl;
        savePhotos(photos);
        openCard(state.current.id);
        render();
      } catch (err) {
        $("mNote").textContent = "Could not read that image. Try a JPG or PNG file.";
      } finally {
        e.target.value = "";
      }
    });
    $("mRemovePhoto").addEventListener("click", () => {
      if (!state.current) return;
      const photos = uploadedPhotos();
      delete photos[state.current.id];
      savePhotos(photos);
      openCard(state.current.id);
      render();
    });

    // card settings page
    $("btnSettings").addEventListener("click", openSettings);
    $("sFont").addEventListener("change", (e) => { state.draft.font = e.target.value; updateFontPreview(); });
    $("sClose").addEventListener("click", closeSettings);
    $("settings").addEventListener("click", (e) => { if (e.target.id === "settings") closeSettings(); });
    $("sSave").addEventListener("click", () => {
      saveSettings(readSettingsForm());
      logEvent("settings", "Card settings saved");
      $("year").textContent = settings().year;
      closeSettings();
      render();
    });
    $("sReset").addEventListener("click", () => {
      if (!confirm("Reset all card settings to the defaults? Uploaded logo and signature will be removed.")) return;
      state.draft = Object.assign({}, DEFAULTS);
      ["sSchool", "sShort", "sYear", "sSigner", "sTitle", "sPledge", "sFont", "sAlign"].forEach((id) => {
        const key = { sSchool: "schoolName", sShort: "shortName", sYear: "year", sSigner: "signerName", sTitle: "signerTitle", sPledge: "pledge", sFont: "font", sAlign: "align" }[id];
        $(id).value = DEFAULTS[key];
      });
      $("sLoginTitle").value = DEFAULTS.loginText.title;
      $("sLoginSub").value = DEFAULTS.loginText.subtitle;
      $("sLoginSignIn").value = DEFAULTS.loginText.signIn;
      $("sLoginIntro").value = DEFAULTS.loginText.intro;
      $("sStampLayer").value = DEFAULTS.stampLayer;
      $("sStampLock").value = "move";
      fillPhotoFields(DEFAULTS.photo);
      fillScaleFields(DEFAULTS.scale);
      updateFontPreview();
      renderUploadPreviews();
    });
    $("rLogo").addEventListener("click", () => { state.draft.logo = ""; renderUploadPreviews(); });
    $("rSig").addEventListener("click", () => { state.draft.signature = ""; renderUploadPreviews(); });
    $("rStamp").addEventListener("click", () => { state.draft.stamp = ""; renderUploadPreviews(); });
    $("fLogo").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { state.draft.logo = await resizeKeep(file, 400); renderUploadPreviews(); }
      catch (err) { $("sNote").textContent = "Could not read the logo file. Try PNG or JPG."; }
      finally { e.target.value = ""; }
    });
    $("fSig").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { state.draft.signature = await resizeKeep(file, 400); renderUploadPreviews(); }
      catch (err) { $("sNote").textContent = "Could not read the signature file. Try PNG or JPG."; }
      finally { e.target.value = ""; }
    });
    $("fStamp").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { state.draft.stamp = await resizeKeep(file, 400); renderUploadPreviews(); }
      catch (err) { $("sNote").textContent = "Could not read the stamp file. Try PNG or JPG."; }
      finally { e.target.value = ""; }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!$("entry").hidden) closeEntry();
      else if (!$("settings").hidden) closeSettings();
      else if (!$("modal").hidden) closeCard();
    });

    // student entry form
    $("btnAdd").addEventListener("click", () => openEntry(null));
    $("mEdit").addEventListener("click", () => { const id = state.current && state.current.id; closeCard(); if (id) openEntry(id); });
    $("eSave").addEventListener("click", saveEntry);
    $("eFile").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        state.entryPhoto = await resizePhoto(file);
        setEntryPhotoPreview(state.entryPhoto);
      } catch (err) {
        $("eNote").textContent = "Could not read that image. Try a JPG or PNG file.";
      } finally {
        e.target.value = "";
      }
    });
    $("eRemovePhoto").addEventListener("click", () => {
      state.entryPhoto = null;
      setEntryPhotoPreview("");
    });
    $("eDelete").addEventListener("click", deleteEntry);
    $("eCancel").addEventListener("click", closeEntry);
    $("entry").addEventListener("click", (e) => { if (e.target.id === "entry") closeEntry(); });
    $("eExport").addEventListener("click", exportEntries);
    $("eImportCsv").addEventListener("change", (e) => { if (e.target.files[0]) importCsv(e.target.files[0]); e.target.value = ""; });
    $("eResetAll").addEventListener("click", () => {
      if (!confirm("Remove ALL manual entries (added, edited and deleted students) and go back to the Excel roster?")) return;
      saveEntries({ overrides: {}, deleted: [] });
      logEvent("reset", "Reset all manual entries");
      afterRosterChange();
      closeEntry();
    });

    renderStats();
    render();
  }

  // read-only hook for reports.js
  window.SID = {
    roster: () => ROSTER.slice(),
    printLog: () => printLog(),
    activityLog: () => activityLog(),
    clearLog: () => clearLog(),
  };

  init();
})();
