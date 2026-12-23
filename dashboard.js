(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const COLORS = {
    bike: "#2e7d32", moto: "#1565c0", emoto: "#00838f", walk: "#607d8b",
    male: "#1565c0", female: "#ad1457", brand: "#1f4e79", ok: "#2e7d32", bad: "#c62828", muted: "#9aa5b1",
  };

  // ---------- helpers ----------
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function roster() { return (window.SID && window.SID.roster()) || []; }
  function printLog() { return (window.SID && window.SID.printLog()) || {}; }
  function isMoto(s) { return s.permission === "Motorbike" || s.permission === "Electric Motorbike"; }
  function dayKey(d) {
    const x = new Date(d);
    return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
  }
  function pct(part, whole) { return whole ? Math.round((part / whole) * 100) + "%" : "0%"; }

  // ---------- SVG charts (no external libraries) ----------
  function donut(items) {
    const total = items.reduce((a, b) => a + b.value, 0);
    if (!total) return '<p class="dash-empty">No data</p>';
    const R = 58, C = 2 * Math.PI * R;
    let acc = 0, arcs = "";
    items.forEach((it) => {
      if (!it.value) return;
      const len = (it.value / total) * C;
      arcs += '<circle r="' + R + '" cx="80" cy="80" fill="none" stroke="' + it.color + '" stroke-width="24"' +
        ' stroke-dasharray="' + len + " " + (C - len) + '" stroke-dashoffset="' + (-acc) + '"' +
        ' transform="rotate(-90 80 80)"/>';
      acc += len;
    });
    const legend = items.map((it) =>
      "<li><i style=\"background:" + it.color + '"></i>' + esc(it.label) + " <b>" + it.value + "</b> <span>" + pct(it.value, total) + "</span></li>").join("");
    return '<div class="donut"><svg viewBox="0 0 160 160" width="150" height="150">' + arcs +
      '<text x="80" y="78" text-anchor="middle" class="dn-num">' + total + '</text>' +
      '<text x="80" y="96" text-anchor="middle" class="dn-lbl">students</text></svg>' +
      '<ul class="legend">' + legend + "</ul></div>";
  }

  function bars(items) {
    if (!items.length) return '<p class="dash-empty">No data</p>';
    const max = Math.max(1, ...items.map((i) => i.value));
    const slot = 46, bw = 30, H = 170, padB = 34, padT = 18;
    const W = Math.max(260, items.length * slot);
    let s = "";
    items.forEach((it, i) => {
      const x = i * slot + (slot - bw) / 2;
      const bh = Math.max(it.value ? 2 : 0, (H - padB - padT) * (it.value / max));
      const y = H - padB - bh;
      s += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + bh + '" rx="3" fill="' + (it.color || COLORS.brand) + '"/>';
      s += '<text x="' + (x + bw / 2) + '" y="' + (y - 4) + '" text-anchor="middle" class="bar-val">' + it.value + "</text>";
      s += '<text x="' + (x + bw / 2) + '" y="' + (H - padB + 14) + '" text-anchor="middle" class="bar-lbl">' + esc(it.label) + "</text>";
    });
    return '<div class="bars"><svg viewBox="0 0 ' + W + " " + H + '" width="100%" preserveAspectRatio="xMinYMid meet">' + s + "</svg></div>";
  }

  function kpi(label, value, sub, tone) {
    return '<div class="kpi' + (tone ? " " + tone : "") + '"><b>' + esc(value) + "</b><span>" + esc(label) + "</span>" +
      (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>";
  }

  // ---------- render ----------
  function render() {
    const R = roster();
    const log = printLog();
    const total = R.length;
    const allowed = R.filter((s) => s.allowed).length;
    const blocked = total - allowed;
    const vehicles = R.filter((s) => s.permission !== "Walk").length;
    const noPlate = R.filter((s) => isMoto(s) && !s.plate).length;

    // print statistics (only for students still on the roster)
    const counts = R.map((s) => (log[s.id] || []).length);
    const printedStudents = counts.filter((n) => n > 0).length;
    const totalPrints = counts.reduce((a, b) => a + b, 0);
    const today = dayKey(new Date());
    const printsToday = R.reduce((sum, s) => sum + (log[s.id] || []).filter((t) => dayKey(t) === today).length, 0);

    const kpis = [
      kpi("Students", total, "on the roster"),
      kpi("Allowed", allowed, pct(allowed, total) + " of students", "good"),
      kpi("Not allowed", blocked, blocked ? "check the list" : "none", blocked ? "bad" : ""),
      kpi("Vehicles", vehicles, "bike + motorbike"),
      kpi("Motorbike, no plate", noPlate, noPlate ? "needs a plate" : "all recorded", noPlate ? "bad" : "good"),
      kpi("Cards printed", totalPrints, printedStudents + " students printed"),
      kpi("Printed today", printsToday, "cards today"),
      kpi("Never printed", total - printedStudents, "no card yet"),
    ].join("");

    // permission donut
    const perm = [
      { label: "Bike", value: R.filter((s) => s.permission === "Bike").length, color: COLORS.bike },
      { label: "Motorbike", value: R.filter((s) => s.permission === "Motorbike").length, color: COLORS.moto },
      { label: "Electric motorbike", value: R.filter((s) => s.permission === "Electric Motorbike").length, color: COLORS.emoto },
      { label: "Walk", value: R.filter((s) => s.permission === "Walk").length, color: COLORS.walk },
    ];

    // sex donut
    const sex = [
      { label: "Male", value: R.filter((s) => s.sex === "Male").length, color: COLORS.male },
      { label: "Female", value: R.filter((s) => s.sex === "Female").length, color: COLORS.female },
    ];

    // top grades
    const gradeMap = {};
    R.forEach((s) => { const g = s.gradeKep || s.gradeLep || "(none)"; gradeMap[g] = (gradeMap[g] || 0) + 1; });
    const grades = Object.keys(gradeMap)
      .map((g) => ({ label: g, value: gradeMap[g], color: COLORS.brand }))
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
      .slice(0, 12);

    // prints per day, last 14 days
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = dayKey(d);
      const value = R.reduce((sum, s) => sum + (log[s.id] || []).filter((t) => dayKey(t) === key).length, 0);
      days.push({ label: String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0"), value, color: COLORS.brand });
    }

    // how many students have been printed 0, 1, 2, 3, 4+ times
    const dist = [
      { label: "0", value: counts.filter((n) => n === 0).length, color: COLORS.muted },
      { label: "1", value: counts.filter((n) => n === 1).length, color: COLORS.brand },
      { label: "2", value: counts.filter((n) => n === 2).length, color: COLORS.brand },
      { label: "3", value: counts.filter((n) => n === 3).length, color: COLORS.brand },
      { label: "4+", value: counts.filter((n) => n >= 4).length, color: COLORS.brand },
    ];

    $("dashboard").innerHTML =
      '<div class="dash-head"><h2>Dashboard</h2><span>' + esc(new Date().toLocaleDateString()) + "</span></div>" +
      '<div class="kpis">' + kpis + "</div>" +
      '<div class="dash-grid">' +
        '<section class="dcard"><h3>Permission</h3>' + donut(perm) + "</section>" +
        '<section class="dcard"><h3>Sex</h3>' + donut(sex) + "</section>" +
        '<section class="dcard wide"><h3>Print activity (last 14 days)</h3>' + bars(days) + "</section>" +
        '<section class="dcard"><h3>Students by grade (top 12)</h3>' + bars(grades) + "</section>" +
        '<section class="dcard"><h3>Card prints per student</h3>' + bars(dist) + '<p class="hint small">Number of students printed 0, 1, 2, 3 or 4+ times.</p></section>' +
      "</div>";
  }

  // ---------- views ----------
  // views: "dash" | "list" | "log"
  function showView(name) {
    const dash = $("dashboard");
    const list = document.querySelector(".app");
    const log = $("logView");
    dash.hidden = name !== "dash";
    list.hidden = name !== "list";
    log.hidden = name !== "log";
    $("btnViewDash").classList.toggle("active", name === "dash");
    $("btnViewList").classList.toggle("active", name === "list");
    $("btnViewLog").classList.toggle("active", name === "log");
    if (name === "dash") render();
    if (name === "log" && window.SID && window.SID.renderLog) window.SID.renderLog();
  }

  $("btnViewDash").addEventListener("click", () => showView("dash"));
  $("btnViewList").addEventListener("click", () => showView("list"));
  $("btnViewLog").addEventListener("click", () => showView("log"));
  showView("dash");
})();
