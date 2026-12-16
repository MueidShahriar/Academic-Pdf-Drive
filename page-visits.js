import { formatCount } from "./drive-library.js";
import { firebaseConfig } from "./firebase-config.js";

const ROOT = "resourceHubVisits";
const HEARTBEAT_MS = 40_000;
const ACTIVE_MS = 120_000;
const DAY_FORMAT = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" });

export function createVisitTracker(panel) {
  const fields = Object.fromEntries([...panel.querySelectorAll("[data-visit-field]")].map((field) => [field.dataset.visitField, field]));
  const status = panel.querySelector("[data-visit-status]");
  const tabId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");

  let current;
  let sdk, db, tabRef;
  let connected = false;
  let presenceReady = false;
  let serverOffset = 0;
  let presence = {};
  let watchedDay;
  let stopDay, stopPage;
  let lastConnection = 0;
  let started = false;

  function setStatus(mode, text) {
    panel.dataset.visitState = mode;
    status.textContent = text;
  }

  function unavailable() {
    setStatus("unavailable", "Live stats unavailable");
  }

  function databaseRef(path) {
    return sdk.ref(db, path);
  }

  function renderCount(field, value) {
    fields[field].textContent = formatCount(Number(value) || 0);
  }

  function watchCurrentPage() {
    stopPage?.();
    const view = current;
    stopPage = sdk.onValue(databaseRef(`${ROOT}/pages/${view.page}`), (snapshot) => {
      if (view === current) renderCount("pageViews", snapshot.val());
    }, unavailable);
  }

  function watchCurrentDay() {
    const day = DAY_FORMAT.format(Date.now() + serverOffset);
    if (day !== watchedDay) {
      watchedDay = day;
      stopDay?.();
      stopDay = sdk.onValue(databaseRef(`${ROOT}/days/${day}`), (snapshot) => {
        if (day === watchedDay) renderCount("todayViews", snapshot.val());
      }, unavailable);
    }
    return day;
  }

  function renderPresence() {
    if (!presenceReady) return;
    const cutoff = Date.now() + serverOffset - ACTIVE_MS;
    let siteOnline = 0;
    let pageOnline = 0;
    for (const tabs of Object.values(presence)) {
      for (const visit of Object.values(tabs || {})) {
        if (visit?.seenAt >= cutoff) {
          siteOnline++;
          if (visit.page === current?.page) pageOnline++;
        }
      }
    }
    renderCount("siteOnline", siteOnline);
    renderCount("pageOnline", pageOnline);
  }

  async function recordView(view, day) {
    if (view.counted) return;
    view.counted = true;
    try {
      await sdk.update(databaseRef(ROOT), {
        site: sdk.increment(1),
        [`pages/${view.page}`]: sdk.increment(1),
        [`days/${day}`]: sdk.increment(1),
      });
    } catch {
      view.counted = false;
      throw new Error("Page view could not be recorded");
    }
  }

  async function refresh() {
    if (!presenceReady || !current || document.hidden) return;
    const view = current;
    const day = watchCurrentDay();
    try {
      await Promise.all([
        recordView(view, day),
        sdk.set(tabRef, { page: view.page, seenAt: sdk.serverTimestamp() }),
      ]);
      if (connected && view === current) setStatus("live", "Live");
    } catch {
      if (view === current) unavailable();
    }
  }

  function setPage(page) {
    if (current?.page === page) return;
    current = { page, counted: false };
    fields.pageViews.textContent = "—";
    if (db) watchCurrentPage();
    renderPresence();
    refresh();
  }

  async function start() {
    if (started) return;
    started = true;
    const timeout = window.setTimeout(() => {
      if (panel.dataset.visitState === "loading") unavailable();
    }, 9000);
    try {
      sdk = await import("./assets/vendor/firebase-visits.mjs");
      const app = sdk.initializeApp(firebaseConfig, "cse-page-visits");
      db = sdk.getDatabase(app);
      sdk.onValue(databaseRef(".info/serverTimeOffset"), (snapshot) => {
        serverOffset = Number(snapshot.val()) || 0;
        watchCurrentDay();
      });
      sdk.onValue(databaseRef(`${ROOT}/site`), (snapshot) => renderCount("siteViews", snapshot.val()), unavailable);
      if (current) watchCurrentPage();
      watchCurrentDay();

      const auth = sdk.initializeAuth(app, { persistence: sdk.browserLocalPersistence });
      await auth.authStateReady();
      const user = auth.currentUser || (await sdk.signInAnonymously(auth)).user;
      tabRef = databaseRef(`${ROOT}/presence/${user.uid}/${tabId}`);
      sdk.onValue(databaseRef(`${ROOT}/presence`), (snapshot) => {
        presence = snapshot.val() || {};
        renderPresence();
      }, unavailable);
      sdk.onValue(databaseRef(".info/connected"), async (snapshot) => {
        const connection = ++lastConnection;
        connected = snapshot.val() === true;
        presenceReady = false;
        if (!connected) {
          if (panel.dataset.visitState === "live") setStatus("loading", "Reconnecting");
          return;
        }

        try {
          await sdk.onDisconnect(tabRef).remove();
          if (connection !== lastConnection) return;
          presenceReady = true;
          renderPresence();
          await refresh();
        } catch {
          unavailable();
        }
      }, unavailable);
    } catch (error) {
      unavailable();
      console.warn("Firebase visitor stats could not start:", error.code || error.name);
      window.clearTimeout(timeout);
    }
  }

  window.setInterval(() => {
    if (db) watchCurrentDay();
    renderPresence();
    refresh();
  }, HEARTBEAT_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && presenceReady) sdk.remove(tabRef).catch(() => {});
    else refresh();
  });
  return { setPage, start };
}
