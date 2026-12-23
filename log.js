(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const TYPES = [
    ["all", "All activity"], ["print", "Card prints"], ["add", "Added"], ["edit", "Edited"],
    ["delete", "Deleted"], ["import", "Imported"], ["reset", "Reset"], ["settings", "Settings"],
  ];
  const LABEL = Object.fromEntries(TYPES);
  const state = { type: "all", q: "" };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function entries() { return (window.SID && window.SID.activityLog()) || []; }
  function fmt(iso) { return new Date(iso).toLocaleString(); }

  function filtered() {
    return entries().filter((e) => {
      if (state.type !== "all" && e.type !== state.type) return false;
      if (state.q && !(e.text || "").toLowerCase().includes(state.q)) return false;
      return true;
    });
  }

  function render() {
    const all = entries();
    const list = filtered();
    const counts = {};
    all.forEach((e) => { counts[e.type] = (counts[e.type] || 0) + 1; });

    $("logFilter").innerHTML = TYPES.map(([key, label]) =>
      '<option value="' + key + '"' + (key === state.type ? " selected" : "") + ">" +
      esc(label) + (key === "all" ? " (" + all.length + ")" : " (" + (counts[key] || 0) + ")") + "</option>").join("");

    $("logCount").textContent = "Showing " + list.length + " of " + all.length + " entries (newest first)";
    $("logRows").innerHTML = list.length
      ? list.map((e) =>
          "<tr><td>" + esc(fmt(e.at)) + '</td><td><span class="lbadge lt-' + esc(e.type) + '">' +
          esc(LABEL[e.type] || e.type) + "</span></td><td>" + esc(e.text) + "</td></tr>").join("")
      : '<tr><td colspan="3" class="empty">No activity yet</td></tr>';
  }

  function exportCsv() {
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const lines = [["Time", "Type", "Details"].map(q).join(",")]
      .concat(filtered().map((e) => [fmt(e.at), LABEL[e.type] || e.type, e.text].map(q).join(",")));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }); // BOM so Excel reads Khmer
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "activity-log-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function clearLog() {
    if (!window.confirm("Clear the whole activity log? This cannot be undone.")) return;
    window.SID.clearLog();
    render();
  }

  // exposed so dashboard.js can show the page
  window.SID = window.SID || {};
  window.SID.renderLog = render;

  $("logFilter").addEventListener("change", (e) => { state.type = e.target.value; render(); });
  $("logSearch").addEventListener("input", (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
  $("logCsv").addEventListener("click", exportCsv);
  $("logClear").addEventListener("click", clearLog);
})();
