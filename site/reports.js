// reports.js: the shared layer of reader-reported potholes.
// A reader reports a pothole, everyone who opens the map sees it, and it disappears once anyone marks it patched or deletes it.
//
// The reports live in Firebase (Google's free database service), in one collection called "reports".
// Think of it as a shared notebook on the internet: every page of the map reads the same notebook.
// Nothing here runs until the reader turns the Reported button on or presses Report a pothole,
// so the map loads exactly as fast as before. If firebase-config.js has an empty value, nothing runs at all.
//
// Each report holds: where (lat, lon), the street and borough names, how bad it is (severity), the date,
// a random anonymous id (no name, no email) and a status:
//   "reported"  the pothole is on the map
//   "patched"   someone marked it patched: gone from the map, still kept in the notebook
//   "deleted"   someone deleted it: gone from the map, still kept in the notebook
// A patched or deleted report also keeps the day it was closed and the anonymous id of whoever closed it.
// The pop-up also shows two yearly totals, worked out in the browser from these same records:
//   "Reported in <year>"  every report added this year that was not deleted (still on the map, or patched)
//   "Patched in <year>"   every report marked patched this year, whenever it was first reported
(function () {
  "use strict";

  const SDK = "https://www.gstatic.com/firebasejs/10.14.1/";    // Google's own copy of the Firebase code, loaded only when needed
  const CONFIG = window.WTH_FIREBASE || {};
  const COLLECTION = "reports";
  const MAX_PER_HOUR = 30;           // a reader can send this many reports an hour from one browser (a polite brake, not security: the real rules live in firestore.rules)
  const LIMIT_KEY = "wth-report-times";
  const MAX_SHOWN = 500;             // the most reports drawn at once (when this many are on the map, the page stops taking new ones until some are patched or deleted)
  const MAX_COUNTED = 1000;          // the most patched reports read, to work out the yearly totals
  const WAIT_MS = 15000;             // a write that takes longer than this is reported as a failure
  const AREA = { south: 45.30, north: 45.85, west: -74.15, east: -73.30 };
  // how bad is it? (id stored in the database, the words readers see, and a short explanation)
  const SEVERITIES = [
    { id: "large", label: "Large hole", hint: "One big or deep hole" },
    { id: "small", label: "Small hole", hint: "One small hole" },
    { id: "several", label: "Several holes", hint: "A group of holes close together" }
  ];

  function configured() {            // true once the four Firebase values are pasted into firebase-config.js
    return ["apiKey", "authDomain", "projectId", "appId"].every(k => typeof CONFIG[k] === "string" && CONFIG[k].trim() !== "");
  }

  // ---------- loading Firebase, once ----------
  let loading = null;
  function load() {
    if (loading) return loading;
    loading = Promise.all([
      import(SDK + "firebase-app.js"),
      import(SDK + "firebase-auth.js"),
      import(SDK + "firebase-firestore.js")
    ]).then(parts => {
      const app = parts[0].initializeApp(CONFIG);
      return { auth: parts[1], store: parts[2], authService: parts[1].getAuth(app), db: parts[2].getFirestore(app) };
    });
    loading.catch(() => { loading = null; });         // a failed load (offline, blocked) can be tried again later
    return loading;
  }

  // ---------- who is this reader? (a random anonymous id kept in the browser) ----------
  let uidNow = null;
  function whoAmI() {                // the id this browser already has, or null if it has never sent anything
    return load().then(fb => new Promise(resolve => {
      let off = null, done = false;
      off = fb.auth.onAuthStateChanged(fb.authService, user => {
        done = true;
        if (off) off();                  // we only want the first answer
        uidNow = user ? user.uid : null;
        resolve(uidNow);
      });
      if (done && off) off();            // (the answer can arrive before onAuthStateChanged has returned)
    }));
  }
  function signIn() {                // anonymous sign-in: no account, no email. Firebase gives this browser a random id and remembers it.
    return load().then(fb => fb.auth.signInAnonymously(fb.authService)).then(cred => { uidNow = cred.user.uid; return uidNow; });
  }

  // ---------- reading what comes back, safely ----------
  const inArea = (lat, lon) => lat >= AREA.south && lat <= AREA.north && lon >= AREA.west && lon <= AREA.east;
  const text = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
  const severityOk = id => SEVERITIES.some(s => s.id === id);
  function millis(v) {               // a date from the database as a number (milliseconds), or null when it is missing
    if (v && typeof v.toMillis === "function") { const m = v.toMillis(); return typeof m === "number" && isFinite(m) ? m : null; }
    return typeof v === "number" && isFinite(v) ? v : null;
  }
  function clean(id, data) {         // one report from the database, or null if it looks wrong or is no longer on the map. Anything odd is dropped, never trusted.
    if (!data || typeof id !== "string") return null;
    const lat = Number(data.lat), lon = Number(data.lon);
    if (!isFinite(lat) || !isFinite(lon) || !inArea(lat, lon)) return null;
    if (data.status !== "reported" || !severityOk(data.severity)) return null;
    return { id: id, lat: lat, lon: lon, street: text(data.street, 120), borough: text(data.borough, 80), severity: data.severity, by: text(data.by, 128), at: millis(data.at) };
  }
  function cleanPatched(data) {      // a patched report, reduced to the two dates the yearly totals need (or null if it is not a patched report)
    if (!data || data.status !== "patched") return null;
    return { at: millis(data.at), closedAt: millis(data.closedAt) };
  }
  // The yearly totals for one calendar year (in the reader's own time zone).
  // reported = reports added that year and not deleted: the ones still on the map plus the ones patched since.
  // patched = reports marked patched that year, even if they were first reported in an earlier year.
  function yearTotals(onMap, patched, year) {
    const inYear = ms => ms !== null && new Date(ms).getFullYear() === year;
    return {
      year: year,
      reported: onMap.filter(r => inYear(r.at)).length + patched.filter(r => inYear(r.at)).length,
      patched: patched.filter(r => inYear(r.closedAt)).length
    };
  }

  // ---------- the live list ----------
  // onList gets the reports that are on the map every time anyone adds or closes one (the map updates by itself).
  // onYear gets this year's two totals (see yearTotals) as soon as both lists have arrived, and again on every change,
  // or null if the patched list cannot be read (the map then says "Not available" and carries on).
  // Returns a function that stops listening.
  function subscribe(onList, onError, onYear) {
    const offs = [];
    let stopped = false, onMap = null, patched = null;
    const sendYear = () => { if (onYear && !stopped && onMap !== null && patched !== null) onYear(yearTotals(onMap, patched, new Date().getFullYear())); };
    load().then(fb => {
      if (stopped) return;
      const s = fb.store, col = s.collection(fb.db, COLLECTION), read = d => d.data({ serverTimestamps: "estimate" });
      offs.push(s.onSnapshot(s.query(col, s.where("status", "==", "reported"), s.limit(MAX_SHOWN)), snap => {
        const list = snap.docs.map(d => clean(d.id, read(d))).filter(Boolean);
        onMap = list;
        onList(list);
        sendYear();
      }, err => { if (!stopped && onError) onError(err); }));
      offs.push(s.onSnapshot(s.query(col, s.where("status", "==", "patched"), s.limit(MAX_COUNTED)), snap => {
        patched = snap.docs.map(d => cleanPatched(read(d))).filter(Boolean);
        sendYear();
      }, () => { if (!stopped && onYear) onYear(null); }));
    }).catch(err => { if (!stopped && onError) onError(err); });
    return function stop() { stopped = true; offs.splice(0).forEach(off => off()); };
  }

  // ---------- the brake on sending ----------
  function recent() {
    try {
      const list = JSON.parse(localStorage.getItem(LIMIT_KEY));
      return Array.isArray(list) ? list.filter(t => isFinite(t) && Date.now() - t < 3600000) : [];
    } catch (err) { return []; }
  }
  const allowed = () => recent().length < MAX_PER_HOUR;
  function noteSent() { try { localStorage.setItem(LIMIT_KEY, JSON.stringify(recent().concat(Date.now()))); } catch (err) { /* storage is blocked: no brake, the page still works */ } }

  function withinTime(promise) {     // gives up waiting after WAIT_MS (a write made offline would otherwise wait for ever)
    let timer = 0;
    const clock = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), WAIT_MS); });
    return Promise.race([promise, clock]).finally(() => clearTimeout(timer));
  }

  // ---------- changing things ----------
  // add({ lat, lon, street, borough, severity }): a new report. Resolves to its id.
  function add(report) {
    if (!severityOk(report.severity)) return Promise.reject(new Error("severity"));
    return withinTime(signIn().then(uid => load().then(fb => {
      const s = fb.store;
      return s.addDoc(s.collection(fb.db, COLLECTION), {
        lat: Math.round(report.lat * 1e5) / 1e5,
        lon: Math.round(report.lon * 1e5) / 1e5,
        street: text(report.street, 120),
        borough: text(report.borough, 80),
        severity: report.severity,
        by: uid,
        at: s.serverTimestamp(),
        status: "reported"
      });
    })).then(ref => { noteSent(); return ref.id; }));
  }
  // close(report, status): anyone can take a report off the map. Nothing is erased: it stays in the notebook
  // with its new status ("patched" or "deleted"), the day it was closed and the anonymous id of whoever closed it.
  function close(report, status) {
    return withinTime(signIn().then(uid => load().then(fb => {
      const s = fb.store;
      return s.updateDoc(s.doc(fb.db, COLLECTION, report.id), { status: status, closedAt: s.serverTimestamp(), closedBy: uid });
    })));
  }
  const markPatched = report => close(report, "patched");
  const remove = report => close(report, "deleted");

  window.Reports = {
    configured: configured, subscribe: subscribe, add: add, markPatched: markPatched, remove: remove,
    whoAmI: whoAmI, uid: () => uidNow, allowed: allowed, clean: clean, cleanPatched: cleanPatched, yearTotals: yearTotals,
    SEVERITIES: SEVERITIES, MAX_PER_HOUR: MAX_PER_HOUR, MAX_SHOWN: MAX_SHOWN
  };
})();