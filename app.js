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
  function buildRoster() {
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
  const PHOTO_KEY = "sid-photos";        // uploaded student photos (data URLs), keyed by student ID
  const SETTINGS_KEY = "sid-settings";   // card settings: text fields + uploaded logo/signature
  const PRINT_KEY = "sid-print-log";            // {id: [ISO time of each card print]}
  const PERM_CLASS = { "Bike": "bike", "Motorbike": "moto", "Electric Motorbike": "emoto", "Walk": "walk" };

  const DEFAULTS = {
    schoolName: "SINGAPORE HELM INSTITUTE OF EDUCATION",
    shortName: "SHINE",
    year: "2026-27",
    signerName: "Tan Seok Ho",
    signerTitle: "Founder/Principal",
    pledge: "I promise to respect the school rules and road traffic law.",
    font: '"Khmer OS Battambang", "Leelawadee UI", "Noto Sans Khmer", Arial, sans-serif',
    align: "left",   // text alignment on the card: left | center | right
    photo: { w: 27, h: 34, x: 0, y: 0, side: "right" },   // size and position in mm; side = right | left
    scale: { logo: 100, titles: 100, details: 100, pledge: 100, sign: 100, photo: 100, stamp: 100 },   // % size of each card part
    // (SCALE_FIELDS, defined after DEFAULTS, maps each part to its settings input.)
    offsets: { logo: { x: 0, y: 0 }, titles: { x: 0, y: 0 }, details: { x: 0, y: 0 }, pledge: { x: 0, y: 0 }, sign: { x: 0, y: 0 }, stamp: { x: 0, y: 0 } },   // mm moved by mouse drag (photo uses photo.x/y)
    logo: "",        // data URL; empty = use assets/logo.png
    signature: "",   // data URL; empty = use assets/signature.png
    stamp: "",       // school stamp image (data URL); empty = no stamp on the card
  };
  const SCALE_FIELDS = { logo: "sScaleLogo", titles: "sScaleTitles", details: "sScaleDetails", pledge: "sScalePledge", sign: "sScaleSign", photo: "sScalePhoto", stamp: "sScaleStamp" };

  const state = { q: "", grade: "", perm: "", status: "", sex: "", selected: new Set(), current: null, draft: null };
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
    Object.keys(SCALE_FIELDS).forEach((k) => root.setProperty("--s-" + k, String(s.scale[k] / 100)));
    Object.keys(s.offsets).forEach((k) => {
      root.setProperty("--o-" + k + "-x", s.offsets[k].x + "mm");
      root.setProperty("--o-" + k + "-y", s.offsets[k].y + "mm");
    });
  }
  function readScale() {
    const out = {};
    Object.keys(SCALE_FIELDS).forEach((k) => { out[k] = clampNum($(SCALE_FIELDS[k]).value, 50, 150, 100); });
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
    const plate = s.plate ? '<div>Plate: <b>' + esc(s.plate) + "</b></div>" : "";
    const stamp = s.allowed ? "" : '<div class="stamp">NOT ALLOWED</div>';
    const schoolStamp = cfg.stamp
      ? '<img class="school-stamp" data-part="stamp" alt="" src="' + esc(cfg.stamp) + '" onerror="this.remove()">'
      : "";
    return (
      '<article class="card' + (s.allowed ? "" : " blocked") + '">' +
        '<div class="card-main' + (cfg.photo.side === "left" ? " photo-left" : "") + '">' +
          '<div class="left">' +
            '<div class="top">' +
              '<div class="logo" data-part="logo"><img alt="" src="' + esc(logoSrc) + '" onerror="this.remove()">' +
                '<div class="logo-txt"><span class="band">' + esc(cfg.schoolName) + "</span>" +
                '<span class="word">' + esc(cfg.shortName) + "</span></div></div>" +
              '<div class="titles" data-part="titles">' +
                '<div class="kh-title">លិខិតអនុញ្ញាត/Permit Card</div>' +
                '<div class="kh-line">ឈ្មោះ: <b>' + esc(dash(s.nameKh)) + "</b></div>" +
                '<div class="en-line">Name: <b>' + esc(s.nameEn) + "</b></div>" +
                '<div class="kh-line small">ថ្នាក់/Class: <b>' + esc(dash(s.gradeLep)) + " / " + esc(dash(s.gradeKep)) + "</b></div>" +
              "</div>" +
            "</div>" +
            '<div class="details" data-part="details">' +
              '<div class="adm">លេខសម្គាល់ / Admission No: <b>' + esc(s.admission) + "</b></div>" +
              '<div>ភេទ/Sex: <b>' + esc(dash(s.sexKh)) + "/" + esc(s.sex) + "</b></div>" +
              '<div>Permit Type: <b>' + esc(s.permission) + "</b></div>" +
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
      "</tr>"
    );
  }

  function render() {
    const list = shown();
    $("rows").innerHTML = list.map(rowHTML).join("");
    $("count").textContent = "Showing " + list.length + " of " + ROSTER.length + " students";
    const selCount = state.selected.size;
    $("btnPrintSel").disabled = selCount === 0;
    $("btnPrintSel").textContent = "Print selected cards" + (selCount ? " (" + selCount + ")" : "");
    $("btnPrintAll").disabled = list.length === 0;
    $("btnPrintAll").textContent = "Print all shown (" + list.length + ")";
    $("selAll").checked = list.length > 0 && list.every((s) => state.selected.has(s.id));
  }

  // ---------- select and move a card part on the card preview ----------
  // Click a part of the card (logo, title, details, pledge, signature or photo) to select it,
  // then drag to move it. Positions are saved in Card settings in mm, so printed cards match.
  (function setupPartDrag() {
    const box = $("modalCard");
    let drag = null;

    box.addEventListener("pointerdown", (e) => {
      const card = box.querySelector(".card");
      if (!card) return;
      box.querySelectorAll(".card [data-part].selected").forEach((p) => p.classList.remove("selected"));
      const el = e.target.closest(".card [data-part]");
      if (!el) return;
      e.preventDefault();
      el.classList.add("selected");
      const key = el.dataset.part;
      const cfg = settings();
      const start = key === "photo" ? cfg.photo : cfg.offsets[key];
      const cardBox = card.getBoundingClientRect();
      const partBox = el.getBoundingClientRect();
      const mmPerPx = 85.6 / cardBox.width;
      const margin = 2 / mmPerPx; // keep each part 2 mm inside the card edge, in px
      drag = {
        key, el, pointerId: e.pointerId,
        x0: e.clientX, y0: e.clientY,
        sx: start.x, sy: start.y,
        mmPerPx,
        // How far the part may move (px) before it would leave the card.
        minDx: cardBox.left + margin - partBox.left, maxDx: cardBox.right - margin - partBox.right,
        minDy: cardBox.top + margin - partBox.top, maxDy: cardBox.bottom - margin - partBox.bottom,
        nx: undefined, ny: undefined,
      };
      el.setPointerCapture(e.pointerId);
    });

    box.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = clampNum(e.clientX - drag.x0, drag.minDx, drag.maxDx, 0);
      const dy = clampNum(e.clientY - drag.y0, drag.minDy, drag.maxDy, 0);
      drag.nx = clampNum(drag.sx + dx * drag.mmPerPx, -20, 20, drag.sx);
      drag.ny = clampNum(drag.sy + dy * drag.mmPerPx, -20, 20, drag.sy);
      // Photo uses --photo-x/-y; other parts use --o-<part>-x/-y (set in applySettings).
      const prefix = drag.key === "photo" ? "--photo" : "--o-" + drag.key;
      const root = document.documentElement.style;
      root.setProperty(prefix + "-x", drag.nx.toFixed(1) + "mm");
      root.setProperty(prefix + "-y", drag.ny.toFixed(1) + "mm");
    });

    function endDrag(e, cancelled) {
      if (!drag) return;
      const d = drag;
      drag = null;
      try { d.el.releasePointerCapture(d.pointerId); } catch (err) { /* already released */ }
      if (cancelled || d.nx === undefined) return applySettings(); // click only, or cancelled: keep saved position
      const cfg = JSON.parse(JSON.stringify(settings()));
      const pos = { x: Math.round(d.nx * 10) / 10, y: Math.round(d.ny * 10) / 10 };
      if (d.key === "photo") {
        cfg.photo.x = pos.x;
        cfg.photo.y = pos.y;
      } else {
        cfg.offsets[d.key] = pos;
      }
      saveSettings(cfg);
      if (d.key === "photo") fillPhotoFields(cfg.photo);
    }
    box.addEventListener("pointerup", (e) => endDrag(e, false));
    box.addEventListener("pointercancel", (e) => endDrag(e, true));
  })();

  // ---------- student preview modal ----------
  function openCard(id) {
    const s = ROSTER.find((x) => x.id === id);
    if (!s) return;
    state.current = s;
    $("modalCard").innerHTML = cardHTML(s);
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
    const e = entries();
    e.overrides[padded] = rec;
    e.deleted = e.deleted.filter((x) => x !== padded);
    saveEntries(e);
    logEvent(isNew ? "add" : "edit", (isNew ? "Added" : "Edited") + " student " + padded + " (" + nameEn + ")");
    afterRosterChange();
    closeEntry();
  }

  function deleteEntry() {
    if (!state.editing) return;
    if (!confirm("Delete student ID " + state.editing + " from the list? You can restore it with Reset all manual entries.")) return;
    const e = entries();
    delete e.overrides[state.editing];
    if (BASE.some((s) => s.id === state.editing) && !e.deleted.includes(state.editing)) e.deleted.push(state.editing);
    saveEntries(e);
    logEvent("delete", "Deleted student " + state.editing);
    state.selected.delete(state.editing);
    afterRosterChange();
    closeEntry();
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

  function importEntries(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || typeof data.overrides !== "object" || !Array.isArray(data.deleted)) throw new Error("bad");
        saveEntries({ overrides: data.overrides, deleted: data.deleted });
        afterRosterChange();
        logEvent("import", "Imported entries: " + Object.keys(data.overrides).length + " student records, " + data.deleted.length + " deletions");
        $("backupNote").textContent = "Imported " + Object.keys(data.overrides).length + " entries and " + data.deleted.length + " deletions.";
      } catch (err) {
        $("backupNote").textContent = "That file is not a valid entries backup.";
      }
    };
    reader.readAsText(file);
  }

  // ---------- wiring ----------
  function init() {
    $("year").textContent = settings().year;
    applySettings();

    refreshRoster();
    fillGradeOptions();

    const bind = (id, key) => $(id).addEventListener("change", (e) => { state[key] = e.target.value; render(); });
    bind("fGrade", "grade"); bind("fPerm", "perm"); bind("fStatus", "status"); bind("fSex", "sex");
    $("q").addEventListener("input", (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });

    $("rows").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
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
    $("eImport").addEventListener("change", (e) => { if (e.target.files[0]) importEntries(e.target.files[0]); e.target.value = ""; });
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
