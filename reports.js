(function () {
  "use strict";

  const TABS = [
    ["summary", "Summary"],
    ["grade", "By grade"],
    ["vehicles", "Vehicle list"],
    ["notallowed", "Not allowed"],
    ["noplate", "Motorbike, no plate"],
    ["roster", "Full roster"],
    ["prints", "Print log"],
  ];
  const $ = (id) => document.getElementById(id);
  const state = { current: "summary" };

  // ---------- helpers ----------
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function roster() { return (window.SID && window.SID.roster()) || []; }
  function isMoto(s) { return s.permission === "Motorbike" || s.permission === "Electric Motorbike"; }
  function needsPlate(s) { return isMoto(s) && !s.plate; }
  function gradeText(s) {
    const parts = [];
    if (s.gradeLep) parts.push("LEP " + s.gradeLep);
    if (s.gradeKep) parts.push("KEP " + s.gradeKep);
    return parts.join(" / ") || "—";
  }
  function today() { return new Date().toLocaleDateString(); }

  // ---------- report builders: each returns {title, headers, rows, note} ----------
  function buildSummary(R) {
    const count = (fn) => R.filter(fn).length;
    const rows = [
      ["Total students", R.length],
      ["Allowed", count((s) => s.allowed)],
      ["Not allowed", count((s) => !s.allowed)],
      ["Bike", count((s) => s.permission === "Bike")],
      ["Motorbike", count((s) => s.permission === "Motorbike")],
      ["Electric motorbike", count((s) => s.permission === "Electric Motorbike")],
      ["Walk", count((s) => s.permission === "Walk")],
      ["Male", count((s) => s.sex === "Male")],
      ["Female", count((s) => s.sex === "Female")],
      ["Motorbike without plate number", count(needsPlate)],
    ];
    return { title: "Summary", headers: ["Item", "Count"], rows: rows.map((r) => [r[0], String(r[1])]) };
  }

  function buildGrade(R) {
    const groups = {};
    R.forEach((s) => {
      const g = s.gradeKep || s.gradeLep || "(no grade)";
      const row = groups[g] || (groups[g] = { total: 0, bike: 0, moto: 0, walk: 0, blocked: 0 });
      row.total++;
      if (s.permission === "Bike") row.bike++;
      else if (isMoto(s)) row.moto++;
      else if (s.permission === "Walk") row.walk++;
      if (!s.allowed) row.blocked++;
    });
    const rows = Object.keys(groups)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((g) => {
        const r = groups[g];
        return [g, String(r.total), String(r.bike), String(r.moto), String(r.walk), String(r.blocked)];
      });
    return {
      title: "Students by grade",
      headers: ["Grade", "Students", "Bike", "Motorbike", "Walk", "Not allowed"],
      rows,
      note: "Grade uses the KEP class, or the LEP class when a student has no KEP class.",
    };
  }

  function buildVehicles(R) {
    const rows = R.filter((s) => s.permission !== "Walk").map((s) => [
      s.id, s.nameEn, gradeText(s), s.permission, s.plate || "—", s.allowed ? "Allowed" : "Not allowed",
    ]);
    return { title: "Vehicle list (bike and motorbike)", headers: ["ID", "Name (EN)", "Grade", "Permission", "Plate", "Status"], rows };
  }

  function buildNotAllowed(R) {
    const rows = R.filter((s) => !s.allowed).map((s) => [s.id, s.nameEn, gradeText(s), s.permission, s.admission]);
    return { title: "Students not allowed", headers: ["ID", "Name (EN)", "Grade", "Permission", "Admission No."], rows };
  }

  function buildNoPlate(R) {
    const rows = R.filter(needsPlate).map((s) => [s.id, s.nameEn, gradeText(s), s.permission, s.parentPhone || "—"]);
    return { title: "Motorbike students with no plate number", headers: ["ID", "Name (EN)", "Grade", "Permission", "Parent phone"], rows };
  }

  function buildRoster(R) {
    const rows = R.map((s) => [
      s.id, s.admission, s.nameEn, s.nameKh, s.sex, s.gradeLep, s.gradeKep,
      s.permission, s.plate, s.parentName, s.parentPhone, s.allowed ? "Allowed" : "Not allowed",
    ]);
    return {
      title: "Full roster",
      headers: ["ID", "Admission", "Name (EN)", "Name (KH)", "Sex", "Grade LEP", "Grade KEP", "Permission", "Plate", "Parent", "Parent phone", "Status"],
      rows,
    };
  }

  function fmtTime(iso) {
    return iso ? new Date(iso).toLocaleString() : "—";
  }

  // Card print counts: how many times each student's card was printed, with the date of each of the first three prints.
  function buildPrints(R) {
    const log = (window.SID && window.SID.printLog()) || {};
    const rows = R.map((s) => {
      const times = log[s.id] || [];
      return {
        s,
        cells: [
          s.id, s.nameEn, gradeText(s), String(times.length),
          fmtTime(times[0]), fmtTime(times[1]), fmtTime(times[2]), fmtTime(times[times.length - 1]),
        ],
        total: times.length,
      };
    });
    // most-printed first, then by ID
    rows.sort((a, b) => b.total - a.total || a.s.id.localeCompare(b.s.id));
    return {
      title: "Card print log",
      headers: [
        "ID", "Name (EN)", "Grade", "Total prints",
        "Print 1 · លើកទី១", "Print 2 · លើកទី២", "Print 3 · លើកទី៣", "Last print",
      ],
      rows: rows.map((r) => r.cells),
      note: "Each card in a print job counts as one print. Students with no prints are listed at the bottom.",
    };
  }

  const BUILDERS = {
    summary: buildSummary, grade: buildGrade, vehicles: buildVehicles,
    notallowed: buildNotAllowed, noplate: buildNoPlate, roster: buildRoster, prints: buildPrints,
  };

  function currentReport() {
    const rep = BUILDERS[state.current](roster());
    rep.rows = rep.rows.map((r) => r.map((c) => (c == null ? "" : String(c))));
    return rep;
  }

  // ---------- rendering ----------
  function tableHTML(rep) {
    const head = "<tr>" + rep.headers.map((h) => "<th>" + esc(h) + "</th>").join("") + "</tr>";
    const body = rep.rows.length
      ? rep.rows.map((r) => "<tr>" + r.map((c) => "<td>" + esc(c) + "</td>").join("") + "</tr>").join("")
      : '<tr><td colspan="' + rep.headers.length + '" class="empty">No records</td></tr>';
    return '<table class="rep"><thead>' + head + "</thead><tbody>" + body + "</tbody></table>" +
      (rep.note ? '<p class="hint small">' + esc(rep.note) + "</p>" : "");
  }

  function renderReports() {
    $("rTabs").innerHTML = TABS.map(([key, label]) =>
      '<button class="rtab' + (key === state.current ? " active" : "") + '" data-key="' + key + '">' + esc(label) + "</button>").join("");
    const rep = currentReport();
    $("rTitle").textContent = rep.title + " · " + rep.rows.length + " row" + (rep.rows.length === 1 ? "" : "s");
    $("rBody").innerHTML = tableHTML(rep);
  }

  function openReports() {
    renderReports();
    $("reports").hidden = false;
  }
  function closeReports() { $("reports").hidden = true; }

  // ---------- export & print ----------
  function exportCsv() {
    const rep = currentReport();
    const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
    const lines = [rep.headers.map(q).join(",")].concat(rep.rows.map((r) => r.map(q).join(",")));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }); // BOM so Excel reads Khmer
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "report-" + state.current + "-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function printReport() {
    const rep = currentReport();
    $("report-print").innerHTML =
      '<div class="rp-head"><h1>' + esc(rep.title) + "</h1><p>Student ID Cards · generated " + esc(today()) +
      " · " + rep.rows.length + " rows</p></div>" + tableHTML(rep);
    document.body.classList.add("print-report");
    window.addEventListener("afterprint", function done() {
      document.body.classList.remove("print-report");
      window.removeEventListener("afterprint", done);
    });
    setTimeout(() => window.print(), 100);
  }

  // ---------- wiring ----------
  $("btnReports").addEventListener("click", openReports);
  $("rClose").addEventListener("click", closeReports);
  $("reports").addEventListener("click", (e) => { if (e.target.id === "reports") closeReports(); });
  $("rTabs").addEventListener("click", (e) => {
    const b = e.target.closest(".rtab");
    if (!b) return;
    state.current = b.dataset.key;
    renderReports();
  });
  $("rCsv").addEventListener("click", exportCsv);
  $("rPrint").addEventListener("click", printReport);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("reports").hidden) closeReports(); });
})();
