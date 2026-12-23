(function () {
  "use strict";

  const ACCOUNT_KEY = "sid-auth";        // {user, salt, hash, created}
  const FAIL_KEY = "sid-auth-fails";     // {n, until} failed sign-in attempts
  const SESSION_KEY = "sid-session";     // sessionStorage: signed-in user (ends when the tab closes)
  const MAX_FAILS = 5;
  const LOCK_SECONDS = 60;
  const enc = new TextEncoder();
  const $ = (id) => document.getElementById(id);

  // ---------- hashing (salted, iterated SHA-256 via Web Crypto) ----------
  function toHex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
  async function hashPassword(salt, password) {
    let h = salt + ":" + password;
    for (let i = 0; i < 5000; i++) {
      h = toHex(await crypto.subtle.digest("SHA-256", enc.encode(h)));
    }
    return h;
  }
  function randomSalt() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return toHex(bytes);
  }

  // ---------- storage ----------
  function account() {
    try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null"); } catch (e) { return null; }
  }
  function fails() {
    try { return JSON.parse(localStorage.getItem(FAIL_KEY) || "{}"); } catch (e) { return {}; }
  }

  // ---------- screen state ----------
  function lockScreen() {
    sessionStorage.removeItem(SESSION_KEY);
    document.documentElement.classList.add("locked");
    $("whoami").textContent = "";
  }
  function unlockScreen(user) {
    sessionStorage.setItem(SESSION_KEY, user);
    document.documentElement.classList.remove("locked");
    $("whoami").textContent = "Signed in as " + user;
    $("authPass").value = "";
    $("authPass2").value = "";
    $("authErr").textContent = "";
  }

  // Sign-in screen text, set in Card settings. Read straight from localStorage because this runs before sign-in.
  const DEFAULT_LOGIN_TEXT = { title: "Student ID Cards", subtitle: "Vehicle permission", signIn: "Sign in", intro: "Enter your username and password." };
  function loginText() {
    try {
      const saved = JSON.parse(localStorage.getItem("sid-settings") || "{}");
      return Object.assign({}, DEFAULT_LOGIN_TEXT, saved.loginText || {});
    } catch (err) { return DEFAULT_LOGIN_TEXT; }
  }

  function setMode() {
    const setup = !account();
    const t = loginText();
    const brand = document.querySelector(".auth-brand");
    brand.childNodes[0].textContent = t.title;
    brand.querySelector("small").textContent = t.subtitle;
    $("authTitle").textContent = setup ? "Create admin account" : t.signIn;
    $("authIntro").textContent = setup
      ? "First time here. Choose a username and a password (at least 8 characters)."
      : t.intro;
    $("authConfirmWrap").hidden = !setup;
    $("authPass2").required = setup;
    $("authPass").autocomplete = setup ? "new-password" : "current-password";
    $("authBtn").textContent = setup ? "Create account" : t.signIn;
  }

  // ---------- actions ----------
  async function submit(e) {
    e.preventDefault();
    const user = $("authUser").value.trim();
    const pass = $("authPass").value;
    const err = (msg) => { $("authErr").textContent = msg; };

    if (!account()) {
      // first run: create the admin account
      const pass2 = $("authPass2").value;
      if (user.length < 3) return err("Username must be at least 3 characters.");
      if (pass.length < 8) return err("Password must be at least 8 characters.");
      if (pass !== pass2) return err("The two passwords do not match.");
      const salt = randomSalt();
      const hash = await hashPassword(salt, pass);
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ user, salt, hash, created: new Date().toISOString() }));
      setMode();
      unlockScreen(user);
      return;
    }

    // sign in, with a short lock after repeated failures
    const f = fails();
    if (f.until && Date.now() < f.until) {
      const secs = Math.ceil((f.until - Date.now()) / 1000);
      return err("Too many failed attempts. Try again in " + secs + " seconds.");
    }
    const acc = account();
    const hash = await hashPassword(acc.salt, pass);
    const nameOk = user.toLowerCase() === acc.user.toLowerCase();
    if (nameOk && hash === acc.hash) {
      localStorage.removeItem(FAIL_KEY);
      unlockScreen(acc.user);
      return;
    }
    const n = (f.n || 0) + 1;
    const next = n >= MAX_FAILS ? { n: 0, until: Date.now() + LOCK_SECONDS * 1000 } : { n, until: 0 };
    localStorage.setItem(FAIL_KEY, JSON.stringify(next));
    $("authPass").value = "";
    err(n >= MAX_FAILS ? "Too many failed attempts. Locked for " + LOCK_SECONDS + " seconds." : "Wrong username or password.");
  }

  // ---------- wiring ----------
  $("authForm").addEventListener("submit", submit);
  $("btnLogout").addEventListener("click", () => {
    lockScreen();
    setMode();
    $("authPass").value = "";
    $("authErr").textContent = "";
  });

  setMode();
  const session = sessionStorage.getItem(SESSION_KEY);
  if (session && account()) unlockScreen(session);
  else lockScreen();
})();
