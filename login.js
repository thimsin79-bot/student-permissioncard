(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // Sign-in screen text, set in Card settings. Read from localStorage because this runs before sign-in.
  const DEFAULT_LOGIN_TEXT = { title: "Student ID Cards", subtitle: "Vehicle permission", signIn: "Sign in", intro: "Enter your username and password." };
  function loginText() {
    try {
      const saved = JSON.parse(localStorage.getItem("sid-settings") || "{}");
      return Object.assign({}, DEFAULT_LOGIN_TEXT, saved.loginText || {});
    } catch (err) { return DEFAULT_LOGIN_TEXT; }
  }

  // Calls the server sign-in API. Accounts and sessions live in the database.
  async function api(body) {
    const res = await fetch("/api/auth", {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    let data = {};
    try { data = await res.json(); } catch (err) { /* empty body */ }
    if (!res.ok) throw new Error(data.error || "Could not reach the server.");
    return data;
  }

  let setupMode = false;

  function setMode() {
    const t = loginText();
    const brand = document.querySelector(".auth-brand");
    brand.childNodes[0].textContent = t.title;
    brand.querySelector("small").textContent = t.subtitle;
    $("authTitle").textContent = setupMode ? "Create admin account" : t.signIn;
    $("authIntro").textContent = setupMode
      ? "First time here. Choose a username and a password (at least 8 characters)."
      : t.intro;
    $("authConfirmWrap").hidden = !setupMode;
    $("authPass2").required = setupMode;
    $("authPass").autocomplete = setupMode ? "new-password" : "current-password";
    $("authBtn").textContent = setupMode ? "Create account" : t.signIn;
  }

  function lockScreen() {
    document.documentElement.classList.add("locked");
    $("whoami").textContent = "";
  }
  function unlockScreen(user) {
    document.documentElement.classList.remove("locked");
    $("whoami").textContent = "Signed in as " + user;
    $("authPass").value = "";
    $("authPass2").value = "";
    $("authErr").textContent = "";
  }

  async function submit(e) {
    e.preventDefault();
    const username = $("authUser").value.trim();
    const password = $("authPass").value;
    $("authErr").textContent = "";
    if (setupMode && password !== $("authPass2").value) {
      $("authErr").textContent = "The two passwords do not match.";
      return;
    }
    $("authBtn").disabled = true;
    try {
      const data = await api({ action: setupMode ? "setup" : "login", username, password });
      setupMode = false;
      setMode();
      unlockScreen(data.user);
      window.dispatchEvent(new Event("sid-signed-in")); // app loads the student list from the database
    } catch (err) {
      $("authErr").textContent = err.message;
      $("authPass").value = "";
      if (/already exists/.test(err.message)) { await refresh(); }
    } finally {
      $("authBtn").disabled = false;
    }
  }

  async function logout() {
    try { await api({ action: "logout" }); } catch (err) { /* still lock the screen below */ }
    lockScreen();
    await refresh();
  }

  // Asks the server whether an account exists and whether this browser is signed in.
  async function refresh() {
    try {
      const data = await api();
      setupMode = !!data.setup;
      setMode();
      if (data.user) unlockScreen(data.user); else lockScreen();
    } catch (err) {
      setupMode = false;
      setMode();
      lockScreen();
      $("authErr").textContent = "Could not reach the sign-in server. " + err.message;
    }
  }

  // ---------- wiring ----------
  $("authForm").addEventListener("submit", submit);
  $("btnLogout").addEventListener("click", logout);

  lockScreen();
  setMode();
  refresh();
})();
