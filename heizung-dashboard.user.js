// ==UserScript==
// @name         Heizung & Wärmepumpe – Dashboard
// @namespace    heatpump-dashboard
// @version      9.16
// @description  Zeigt min/max Speichertemperatur über 24h als Vollbild-Dashboard auf der CMI-Geräteseite (nutzt Browser-Session, keine Cookie-Übergabe).
// @match        https://cmi035781.cmi.ta.co.at/webi/schematic_files/2.cgi*
// @grant        GM_xmlhttpRequest
// @require config.js
// @run-at       document-idle
// ==/UserScript==
(function () {
  if (window.__hpDashboard) { window.__hpDashboard.toggle(); return; }

if (window.__hpDashboard) { 
    // Sicherstellen, dass das Dashboard sichtbar ist
    const d = document.getElementById("hp-dash");
    if (d) d.style.display = "block";
    return; 
  }

  // Ausreisser-Glaettung: max 5 Grad in 5 min (= 1 Grad pro min)
  // Verwendet lastGoodMin/lastGoodMax (letzter nicht-Ausreisser) fuer Vergleich
  let lastGoodMin = null, lastGoodMax = null, lastGoodTs = null;
  let lastTs = null, gapResetUntil = 0;

  function loadHist() { try { const r = localStorage.getItem(KEY); const a = r ? JSON.parse(r) : []; const c = Date.now() - MAX_AGE; return a.filter(p => p && typeof p.t === "number" && p.t >= c); } catch (e) { return []; } }
  function saveHist(h) { try { localStorage.setItem(KEY, JSON.stringify(h)); } catch (e) {}
    try {
      GM_xmlhttpRequest({
        method: "POST",
        url: SAVE_HISTORY_URL,
        headers: { "Content-Type": "application/json" },
        data: JSON.stringify({ history: h }),
        onload: function () {},
        onerror: function () {}
      });
    } catch (e) {}
  }

  function loadHistFromServer(cb) {
    try {
      GM_xmlhttpRequest({
        method: "GET",
        url: LOAD_HISTORY_URL,
        onload: function (resp) {
          try {
            const arr = JSON.parse(resp.responseText);
            if (Array.isArray(arr) && arr.length > 0) {
              const c = Date.now() - MAX_AGE;
              const filtered = arr.filter(p => p && typeof p.t === "number" && p.t >= c);
              const byT = {};
              loadHist().forEach(p => { if (p.t) byT[p.t] = p; });
              filtered.forEach(p => { if (p.t) byT[p.t] = p; });
              const merged = Object.values(byT).sort((a, b) => a.t - b.t);
              try { localStorage.setItem(KEY, JSON.stringify(merged)); } catch (e) {}
              cb(merged);
              return;
            }
          } catch (e) {}
          cb(loadHist());
        },
        onerror: function () { cb(loadHist()); }
      });
    } catch (e) { cb(loadHist()); }
  }

  function parseDoc(doc) {
    const numOf = (id) => { const el = doc.getElementById(id); const t = el ? (el.textContent || "").trim() : ""; const m = t.match(/-?\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(",", ".")) : null; };
    return { min: numOf(VALUE_IDS.min), max: numOf(VALUE_IDS.max), outdoor: numOf(VALUE_IDS.outdoor), activity: numOf(VALUE_IDS.activity) };
  }

  async function fetchSetTemps() {
    try {
      const res = await fetch(SET_TEMP_URL, { cache: "no-store", credentials: "include" });
      if (!res.ok) return { setWinter: null, setSummer: null, setTempIntervals: [] };
      const raw = await res.text();
      const doc = new DOMParser().parseFromString(raw, "text/html");
      const numOf = (id) => { const el = doc.getElementById(id); const t = el ? (el.textContent || "").trim() : ""; const m = t.match(/-?\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(",", ".")) : null; };
      const setWinter = numOf(VALUE_IDS.setWinter);
      const setSummer = numOf(VALUE_IDS.setSummer);
      const setTempIntervals = readSetTempIntervals(doc);
      return { setWinter: setWinter, setSummer: setSummer, setTempIntervals: setTempIntervals };
    } catch (e) {
      return { setWinter: null, setSummer: null, setTempIntervals: [] };
    }
  }

  async function fetchValues() {
    const res = await fetch(LIVE_URL, { cache: "no-store", credentials: "include" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const raw = await res.text();
    const doc = new DOMParser().parseFromString(raw, "text/html");
    const base = parseDoc(doc);
    const setTemps = await fetchSetTemps();
    base.setWinter = setTemps.setWinter;
    base.setSummer = setTemps.setSummer;
    base.setTempIntervals = setTemps.setTempIntervals;
    return base;
  }

  async function fetchHeatingValues() {
    try {
      const res = await fetch(HEATING_URL, { cache: "no-store", credentials: "include" });
      if (!res.ok) return { vorlauf: null, ruecklauf: null };
      const raw = await res.text();
      const doc = new DOMParser().parseFromString(raw, "text/html");
      const numOf = (id) => { const el = doc.getElementById(id); const t = el ? (el.textContent || "").trim() : ""; const m = t.match(/-?\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(",", ".")) : null; };
      return { vorlauf: numOf(VALUE_IDS.vorlauf), ruecklauf: numOf(VALUE_IDS.ruecklauf) };
    } catch (e) {
      return { vorlauf: null, ruecklauf: null };
    }
  }

  // Ausreisser-Glaettung erfolgt beim Erfassen der Werte (siehe refresh())

  function loadChartJs(cb) {
    if (window.Chart && window._chartjsAdapterLoaded) { cb(); return; }
    const loadAdapter = () => {
      if (window._chartjsAdapterLoaded) { cb(); return; }
      const a = document.createElement("script");
      a.src = "https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3/dist/chartjs-adapter-date-fns.bundle.min.js";
      a.onload = () => { window._chartjsAdapterLoaded = true; cb(); };
      a.onerror = () => { console.error("Adapter konnte nicht geladen werden"); cb(); };
      document.head.appendChild(a);
    };
    if (window.Chart) { loadAdapter(); return; }
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js";
    s.onload = loadAdapter;
    s.onerror = () => { console.error("Chart.js konnte nicht geladen werden"); cb(); };
    document.head.appendChild(s);
  }

  // ---- Rohe CGI-Ausgabe in einen Container verschieben und verdecken ----
  const cgiContainer = document.createElement("div");
  cgiContainer.id = "hp-cgi-container";
  cgiContainer.style.cssText = "display:none;";
  while (document.body.firstChild) {
    cgiContainer.appendChild(document.body.firstChild);
  }
  document.body.appendChild(cgiContainer);

  // ---- Dashboard-Container ----
  const dash = document.createElement("div");
  dash.id = "hp-dash";
  dash.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:linear-gradient(135deg,#0b0e14 0%,#11151f 100%);color:#e8ecf4;font-family:system-ui,-apple-system,sans-serif;overflow:auto;padding:20px;display:block;";
  dash.innerHTML = `
    <div style="max-width:1100px;margin:0 auto;">
      <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding-bottom:14px;border-bottom:1px solid #232b3d;margin-bottom:18px;">
        <div>
          <h1 style="font-size:1.5rem;margin:0;letter-spacing:-.02em;">&#128293; Heizung &amp; Wärmepumpe</h1>
          <p style="color:#9aa5ba;font-size:.85rem;margin:4px 0 0;">Speichertemperatur – Live-Monitoring (Browser-Session)</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span id="hp-status" style="padding:8px 14px;border-radius:999px;border:1px solid #232b3d;background:#11151f;font-size:.85rem;color:#9aa5ba;">Aktualisiere…</span>
        </div>
      </header>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin-bottom:18px;">
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Min. Speichertemp.</div>
          <div id="hp-minv" style="font-size:2.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#38bdf8;margin:4px 0;">–</div>
          <div style="font-size:.8rem;color:#9aa5ba;">°C</div>
        </div>
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Max. Speichertemp.</div>
          <div id="hp-maxv" style="font-size:2.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#fb923c;margin:4px 0;">–</div>
          <div style="font-size:.8rem;color:#9aa5ba;">°C</div>
        </div>
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Datenpunkte (24 h)</div>
          <div id="hp-pts" style="font-size:2.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#818cf8;margin:4px 0;">0</div>
          <div style="font-size:.8rem;color:#9aa5ba;">Punkte</div>
        </div>
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Letzte Aktualisierung</div>
          <div id="hp-last" style="font-size:1.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#e8ecf4;margin:4px 0;">–</div>
          <div style="font-size:.8rem;color:#9aa5ba;">Uhrzeit</div>
        </div>
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Außentemperatur</div>
          <div id="hp-outdoor" style="font-size:2.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#4ade80;margin:4px 0;">–</div>
          <div style="font-size:.8rem;color:#9aa5ba;">°C</div>
        </div>
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Heizung Vorlauf</div>
          <div id="hp-vorlauf" style="font-size:2.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#fb923c;margin:4px 0;">–</div>
          <div style="font-size:.8rem;color:#9aa5ba;">°C</div>
        </div>
        <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;">
          <div style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#9aa5ba;">Heizung Rücklauf</div>
          <div id="hp-ruecklauf" style="font-size:2.4rem;font-weight:700;font-family:ui-monospace,Consolas,monospace;color:#38bdf8;margin:4px 0;">–</div>
          <div style="font-size:.8rem;color:#9aa5ba;">°C</div>
        </div>
      </div>
      <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;margin-bottom:18px;">
        <h2 style="margin:0 0 10px;font-size:1.05rem;">Speichertemperatur (min / max) – 24 h</h2>
        <div style="height:340px;position:relative;"><canvas id="hp-chart"></canvas></div>
        <div style="display:flex;gap:18px;margin-top:10px;font-size:.85rem;color:#9aa5ba;flex-wrap:wrap;">
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#38bdf8;margin-right:6px;vertical-align:middle;"></span>Min. Speichertemperatur</span>
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#fb923c;margin-right:6px;vertical-align:middle;"></span>Max. Speichertemperatur</span>
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#f87171;margin-right:6px;vertical-align:middle;"></span>WP-Aktivität (%)</span>
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#9aa5ba;margin-right:6px;vertical-align:middle;"></span>Außentemperatur (°C)</span>
        </div>
      </div>
      <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;margin-bottom:18px;">
        <h2 style="margin:0 0 10px;font-size:1.05rem;">Heizung Vorlauf / Rücklauf – 24 h</h2>
        <div style="height:340px;position:relative;"><canvas id="hp-heating-chart"></canvas></div>
        <div style="display:flex;gap:18px;margin-top:10px;font-size:.85rem;color:#9aa5ba;flex-wrap:wrap;">
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#fb923c;margin-right:6px;vertical-align:middle;"></span>Heizung Vorlauf (°C)</span>
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#38bdf8;margin-right:6px;vertical-align:middle;"></span>Heizung Rücklauf (°C)</span>
          <span><span style="display:inline-block;width:14px;height:3px;border-radius:2px;background:#9aa5ba;margin-right:6px;vertical-align:middle;"></span>Außentemp. (°C)</span>
        </div>
      </div>
      <div style="background:#151a26;border:1px solid #232b3d;border-radius:16px;padding:16px;margin-bottom:18px;">
        <h2 style="margin:0 0 10px;font-size:1.05rem;">Solltemperatur (gültig, 24 h)</h2>
        <div style="height:340px;position:relative;"><canvas id="hp-settemp-chart"></canvas></div>
        <button id="hp-open-edit" style="padding:8px 14px;border-radius:8px;border:1px solid #5eead4;background:#1b3a32;color:#e8ecf4;cursor:pointer;font-size:.85rem;">CMI-Bearbeitungsseite öffnen</button>
        <div id="hp-edit-status" style="font-size:.75rem;color:#9aa5ba;margin-top:6px;">–</div>
      </div>
      <div style="color:#9aa5ba;font-size:.75rem;text-align:center;padding:8px 0;">
        Datenquelle: CMI-Geräteseite (pos0 = max, pos1 = min, 4.cgi = Vorlauf/Rücklauf) · Auto-Refresh 60 s · Verlauf lokal gespeichert (24 h)
      </div>
    </div>
  `;
  document.body.appendChild(dash);
  dash.style.display = "block";
  // Wertekacheln rechts neben die Diagramme verschieben
  (function() {
    var tilesGrid = dash.querySelector('div[style*="display:grid"]');
    if (!tilesGrid) return;
    var tiles = Array.from(tilesGrid.children);
    var storageTiles = tiles.slice(0, 5);
    var heatingTiles = tiles.slice(5);
    var inner = dash.querySelector('div[style*="max-width"]');
    if (!inner) inner = dash.querySelector('div');
    var cards = Array.from(inner.children).filter(function(c) { return c.querySelector && c.querySelector('h2'); });
    var storageChart = null, heatingChart = null, setTemp = null;
    cards.forEach(function(c) {
      var h = c.querySelector('h2');
      if (h) {
        if (h.textContent.indexOf('Speichertemperatur') > -1 && h.textContent.indexOf('Speichersoll') === -1) storageChart = c;
        if (h.textContent.indexOf('Heizung Vorlauf') > -1) heatingChart = c;
        if (h.textContent.indexOf('Solltemperatur') > -1) setTemp = c;
      }
    });
    if (storageChart) {
      var st = document.createElement('div');
      st.style.cssText = 'display:grid;grid-template-columns:1fr;gap:8px;flex:1;min-width:120px;max-width:160px;';      var bottomTiles = [];
      storageTiles.forEach(function(t) {
        var lbl = t.querySelector('div');
        var labelText = lbl ? lbl.textContent.trim() : '';
        if (labelText.indexOf('Datenpunkte') > -1 || labelText.indexOf('Letzte Aktualisierung') > -1) {
          bottomTiles.push(t);
        } else {
          t.style.padding = '8px 10px';
          t.style.maxWidth = '160px';
          t.style.boxSizing = 'border-box';
          t.style.overflow = 'hidden';
          var numEl = t.querySelector('div:nth-child(2)');
          if (numEl) numEl.style.fontSize = '1.4rem';
          var lblEl = t.querySelector('div:first-child');
          if (lblEl) lblEl.style.fontSize = '0.6rem';
          st.appendChild(t);
        }
      });
      var sw = document.createElement('div');
      sw.style.cssText = 'display:flex;gap:14px;margin-bottom:18px;align-items:flex-start;flex-wrap:wrap;';
      storageChart.style.marginBottom = '0'; storageChart.style.flex = '3'; storageChart.style.minWidth = '0';
      sw.appendChild(storageChart); sw.appendChild(st);
      if (setTemp) setTemp.parentNode.insertBefore(sw, setTemp); else dash.querySelector('div').appendChild(sw);
      if (bottomTiles.length > 0) {
        var bottomContainer = document.createElement('div');
        bottomContainer.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:18px;';
        bottomTiles.forEach(function(t) {
          t.style.padding = '8px 10px';
          t.style.maxWidth = '200px';
          t.style.boxSizing = 'border-box';
          var numEl = t.querySelector('div:nth-child(2)');
          if (numEl) numEl.style.fontSize = '1.4rem';
          var lblEl = t.querySelector('div:first-child');
          if (lblEl) lblEl.style.fontSize = '0.6rem';
          bottomContainer.appendChild(t);
        });
        if (setTemp) setTemp.parentNode.insertBefore(bottomContainer, setTemp.nextSibling);
        else dash.querySelector('div').appendChild(bottomContainer);
      }
    }
    if (heatingChart) {
      var ht = document.createElement('div');
      ht.style.cssText = 'display:grid;grid-template-columns:1fr;gap:8px;flex:1;min-width:120px;max-width:160px;';      heatingTiles.forEach(function(t) {
        t.style.padding = '8px 10px';
        t.style.maxWidth = '160px';
        t.style.boxSizing = 'border-box';
        t.style.overflow = 'hidden';
        var numEl = t.querySelector('div:nth-child(2)');
        if (numEl) numEl.style.fontSize = '1.4rem';
        var lblEl = t.querySelector('div:first-child');
        if (lblEl) lblEl.style.fontSize = '0.6rem';
        ht.appendChild(t);
      });
      var hw = document.createElement('div');
      hw.style.cssText = 'display:flex;gap:14px;margin-bottom:18px;align-items:flex-start;flex-wrap:wrap;';
      heatingChart.style.marginBottom = '0'; heatingChart.style.flex = '3'; heatingChart.style.minWidth = '0';
      hw.appendChild(heatingChart); hw.appendChild(ht);
      if (setTemp) setTemp.parentNode.insertBefore(hw, setTemp); else dash.querySelector('div').appendChild(hw);
    }
    if (tilesGrid && tilesGrid.children.length === 0) tilesGrid.remove();
  })();

  // Persistenter Schalter (immer sichtbar, auch wenn Dashboard ausgeblendet)
  const persistBox = document.createElement("div");
  persistBox.style.cssText = "position:fixed;top:12px;right:24px;z-index:2147483647;display:flex;gap:8px;";
  const persistToggle = document.createElement("button");
  persistToggle.style.cssText = "padding:8px 14px;border-radius:10px;border:1px solid #5eead4;background:#1b3a32;color:#e8ecf4;cursor:pointer;font-size:.85rem;";
  persistToggle.textContent = "CGI anzeigen";
  const fullscreenBtn = document.createElement("button");
  fullscreenBtn.textContent = "Fullscreen";
  fullscreenBtn.style.cssText = "padding:8px 14px;border-radius:10px;border:1px solid #5eead4;background:#1b3a32;color:#e8ecf4;cursor:pointer;font-size:.85rem;";
  fullscreenBtn.onclick = function () {
    if (document.fullscreenElement) { document.exitFullscreen(); }
    else if (document.documentElement.requestFullscreen) { document.documentElement.requestFullscreen(); }
  };
  persistBox.appendChild(persistToggle);
  persistBox.appendChild(fullscreenBtn);
  document.body.appendChild(persistBox);

  // Toggle: rohe CGI-Ausgabe ein-/ausblenden
  let cgiVisible = false;
  const toggleBtn = document.getElementById("hp-toggle");
  function doToggle() {
    cgiVisible = !cgiVisible;
    const dash = document.getElementById("hp-dash");
    Array.from(document.body.children).forEach((el) => {
      if (el.id !== "hp-dash" && el !== persistToggle && el !== persistBox) el.style.display = cgiVisible ? "" : "none";
    });
    if (dash) dash.style.display = cgiVisible ? "none" : "block";
    persistToggle.textContent = cgiVisible ? "Dashboard anzeigen" : "CGI anzeigen";
    if (toggleBtn) toggleBtn.textContent = cgiVisible ? "Dashboard anzeigen" : "CGI anzeigen";
  }
  if (toggleBtn) toggleBtn.onclick = doToggle;
  persistToggle.onclick = doToggle;
  // Escape-Taste: zurueck zum Dashboard
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && cgiVisible) { doToggle(); }
  });

  // Werte aendern: CMI-Bearbeitungsseite in neuem Tab oeffnen
  const openBtn = document.getElementById("hp-open-edit");
  const editStatus = document.getElementById("hp-edit-status");
  if (openBtn) {
    openBtn.onclick = () => {
      window.open("https://cmi035781.cmi.ta.co.at/webi/schema.html#12", "_blank");
      if (editStatus) editStatus.textContent = "Bearbeitungs-Tab geoeffnet. Werte setzen, Tab manuell schliessen.";
    };
  }

  // ---- Plugin: Außentemperatur-Wert alle 60 min auf die Linie schreiben ----
  const outdoorLabelPlugin = {
    id: "outdoorLabel",
    afterDraw: function (chart) {
      const ds = chart.data.datasets[4];
      if (!ds) return;
      const meta = chart.getDatasetMeta(4);
      const ctx = chart.ctx;
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      let firstIdx = -1;
      ds.data.forEach(function (pt, i) { if (firstIdx === -1 && pt && pt.y !== null && pt.y !== undefined) firstIdx = i; });
      ds.data.forEach(function (pt, i) {
        if (!pt || pt.y === null || pt.y === undefined) return;
        const p = meta.data[i];
        if (!p) return;
        const isHourly = (new Date(pt.x).getMinutes() === 0);
        if (i !== firstIdx && !isHourly) return;
        const txt = Number(pt.y).toFixed(1) + "\u00b0";
        const tx = p.x - 6;
        const ty = p.y + 18;
        ctx.textAlign = "center";
        ctx.fillStyle = "#e8ecf4";
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillText(txt, tx, ty);
      });
      ctx.restore();
    }
  };

  // ---- Chart + Refresh ----
  let chart = null;
  let heatingChart = null;
  let setTempChart = null;
  let history = [];

  // Ausreisser-Glaettung: Speichertemperaturen aendern sich max. 5 Grad in 5 Minuten.
  // Werte, die diese Regel verletzen, werden durch lineare Interpolation geglaettet.
  function smoothStorageTemps(hist) {
    const FIVE_MIN = 300000;
    const MAX_CHANGE = 5;
    const sorted = [...hist].sort((a, b) => a.t - b.t);
    const result = sorted.map(p => ({ ...p }));
    for (const key of ['min', 'max']) {
      const isOutlier = new Array(result.length).fill(false);
      let lastGood = -1;
      for (let i = 0; i < result.length; i++) {
        if (result[i][key] === null || result[i][key] === undefined) continue;
        if (lastGood === -1) { lastGood = i; continue; }
        const dt = result[i].t - result[lastGood].t;
        const dy = Math.abs(result[i][key] - result[lastGood][key]);
        if (dt > 0 && dt <= FIVE_MIN && dy > MAX_CHANGE) {
          isOutlier[i] = true;
        } else {
          lastGood = i;
        }
      }
      for (let i = 0; i < result.length; i++) {
        if (!isOutlier[i]) continue;
        let prevGood = -1, nextGood = -1;
        for (let j = i - 1; j >= 0; j--) {
          if (!isOutlier[j] && result[j][key] !== null && result[j][key] !== undefined) { prevGood = j; break; }
        }
        for (let j = i + 1; j < result.length; j++) {
          if (!isOutlier[j] && result[j][key] !== null && result[j][key] !== undefined) { nextGood = j; break; }
        }
        if (prevGood >= 0 && nextGood >= 0) {
          const t0 = result[prevGood].t, t1 = result[nextGood].t;
          const v0 = result[prevGood][key], v1 = result[nextGood][key];
          const ti = result[i].t;
          result[i][key] = Math.round((v0 + (v1 - v0) * (ti - t0) / (t1 - t0)) * 10) / 10;
        } else if (prevGood >= 0) {
          result[i][key] = result[prevGood][key];
        } else if (nextGood >= 0) {
          result[i][key] = result[nextGood][key];
        }
      }
    }
    return result;
  }

  function prepareChartData(getValue) {
    const sorted = [...history].sort((a, b) => a.t - b.t);
    const result = [];
    const GAP_MS = 180000;
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const val = getValue(p);
      result.push({ x: p.t, y: (val != null ? val : null) });
      if (i < sorted.length - 1) {
        const next = sorted[i + 1];
        if (next.t - sorted[i].t > GAP_MS) {
          result.push({ x: (sorted[i].t + next.t) / 2, y: null });
        }
      }
    }
    return result;
  }

  function buildEnergyData() {
    const sorted = [...history].sort((a, b) => a.t - b.t);
    const result = [];
    const GAP_MS = 180000;
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const minV = (p && p.min != null) ? p.min : null;
      const maxV = (p && p.max != null) ? p.max : null;
      const y = (minV != null && maxV != null) ? (maxV + ((minV - 20) / ENERGY_GEHALT_DIVISOR)) : null;
      result.push({ x: p.t, y: y });
      if (i < sorted.length - 1) {
        const next = sorted[i + 1];
        if (next.t - sorted[i].t > GAP_MS) {
          result.push({ x: (sorted[i].t + next.t) / 2, y: null });
        }
      }
    }
    return result;
  }

  const energyFillPlugin = {
    id: "energyFill",
    beforeDatasetsDraw: function (chart) {
      const energyData = chart.data.datasets[2] ? chart.data.datasets[2].data : null;
      const maxData = chart.data.datasets[1] ? chart.data.datasets[1].data : null;
      const yScale = chart.scales["y1"];
      const xScale = chart.scales["x"];
      const area = chart.chartArea;
      if (!energyData || !maxData || !yScale || !xScale || !area) { return; }
      const ctx = chart.ctx;
      for (let i = 0; i < energyData.length; i++) {
        const e = energyData[i];
        const m = maxData[i];
        if (e && e.y != null && m && m.y != null) {
          const x = xScale.getPixelForValue(e.x);
          const yE = yScale.getPixelForValue(e.y);
          const yM = yScale.getPixelForValue(m.y);
          const yTop = Math.max(yE, yM);
          const yBot = Math.min(yE, yM);
          if (yTop > yBot) {
            ctx.save();
            ctx.strokeStyle = "#5a1e06";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, yBot);
            ctx.lineTo(x, yTop);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }
  };

  function buildChart() {
    const ctx = document.getElementById("hp-chart").getContext("2d");
    if (chart) chart.destroy();
    const now = Date.now();
    const minTime = now - MAX_AGE;
    chart = new Chart(ctx, {
      type: "line",
      data: {
        datasets: [
          { label: "Min (°C)", data: prepareChartData(p => p.min), borderColor: "#163553", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y1", order: 1 },
          { label: "Max (°C)", data: prepareChartData(p => p.max), borderColor: "#fb923c", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y1" },
          { label: "Energiegehalt Speicher", data: buildEnergyData(), borderColor: "#c2410c", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y1" },
          { label: "WP-Aktivität (%)", data: prepareChartData(p => p.activity), borderColor: "#f87171", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y" },
          { label: "Außentemp. (°C)", data: prepareChartData(p => (p && p.outdoor != null ? p.outdoor : null)), borderColor: "#9aa5ba", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y2" }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: { type: "time", min: minTime, max: now, time: { unit: "hour", displayFormats: { hour: "HH:mm" }, tooltipFormat: "HH:mm:ss" }, ticks: { color: "#9aa5ba", maxTicksLimit: 13, autoSkip: true }, grid: { color: "rgba(35,43,61,.6)" }, title: { display: true, text: "Uhrzeit (letzte 24 h)", color: "#9aa5ba" } },
          y: { type: "linear", position: "left", min: 0, max: 100, title: { display: true, text: "Aktivität (%)", color: "#f87171" }, ticks: { color: "#f87171", stepSize: 20 }, grid: { color: "rgba(35,43,61,.6)" } },
          y1: { type: "linear", position: "right", title: { display: true, text: "Kesseltemperatur (°C)", color: "#9aa5ba" }, ticks: { color: "#9aa5ba" }, grid: { drawOnChartArea: false }, min: 20, max: 60 },
          y2: { type: "linear", position: "right", min: -20, max: 50, display: true, ticks: { display: false }, title: { display: false }, grid: { drawOnChartArea: false } }
        },
        plugins: { legend: { labels: { color: "#9aa5ba", boxWidth: 12 } }, tooltip: { itemSort: (a, b) => b.datasetIndex - a.datasetIndex } }
      },
      plugins: [outdoorLabelPlugin, energyFillPlugin]
    });
  }

  function buildHeatingChart() {
    const canvas = document.getElementById("hp-heating-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (heatingChart) heatingChart.destroy();
    const now = Date.now();
    const minTime = now - MAX_AGE;
    const heatingData = (key) => {
      const sorted = [...history].sort((a, b) => a.t - b.t);
      const result = [];
      const GAP_MS = 300000;
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        const val = p[key];
        result.push({ x: p.t, y: (val != null ? val : null) });
        if (i < sorted.length - 1) {
          const next = sorted[i + 1];
          if (next.t - p.t > GAP_MS) {
            result.push({ x: (p.t + next.t) / 2, y: null });
          }
        }
      }
      return result;
    };
    const outdoorHeatingData = () => {
      const sorted = [...history].sort((a, b) => a.t - b.t);
      const result = [];
      const GAP_MS = 300000;
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        const val = (p && p.outdoor != null ? p.outdoor : null);
        result.push({ x: p.t, y: val });
        if (i < sorted.length - 1) {
          const next = sorted[i + 1];
          if (next.t - p.t > GAP_MS) {
            result.push({ x: (p.t + next.t) / 2, y: null });
          }
        }
      }
      return result;
    };
    heatingChart = new Chart(ctx, {
      type: "line",
      data: {
        datasets: [
          { label: "Heizung Vorlauf (°C)", data: heatingData("vorlauf"), borderColor: "#fb923c", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y" },
          { label: "Heizung Rücklauf (°C)", data: heatingData("ruecklauf"), borderColor: "#38bdf8", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y" },
          { label: "Außentemp. (°C)", data: outdoorHeatingData(), borderColor: "#9aa5ba", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y2" }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: { type: "time", min: minTime, max: now, time: { unit: "hour", displayFormats: { hour: "HH:mm" }, tooltipFormat: "HH:mm:ss" }, ticks: { color: "#9aa5ba", maxTicksLimit: 13, autoSkip: true }, grid: { color: "rgba(35,43,61,.6)" }, title: { display: true, text: "Uhrzeit (letzte 24 h)", color: "#9aa5ba" } },
          y: { type: "linear", position: "left", title: { display: true, text: "Temperatur (°C)", color: "#9aa5ba" }, ticks: { color: "#9aa5ba" }, grid: { color: "rgba(35,43,61,.6)" }, min: 20, max: 40 },
          y2: { type: "linear", position: "right", min: -20, max: 45, title: { display: true, text: "Außentemp. (°C)", color: "#9aa5ba" }, ticks: { color: "#9aa5ba", stepSize: 10 }, grid: { drawOnChartArea: false } }
        },
        plugins: { legend: { labels: { color: "#9aa5ba", boxWidth: 12 } }, tooltip: { itemSort: (a, b) => b.datasetIndex - a.datasetIndex } }
      }
    });
  }

  // Neue Lesehilfe: Solltemperatur-Zeitintervalle (Zeitintervall 1 / Zeitintervall 2) aus der CGI-Antwort (12.cgi).
  // Liefert Array mit Intervalle { temp, startMin, endMin } (Minuten nach Mitternacht).
  function readSetTempIntervals(doc) {
    const intervals = [null, null];
    if (!doc || typeof doc.querySelectorAll !== "function") { return intervals; }
    const timeItems = [];
    const tempItems = [];
    let sawTime = false;
    const nodes = doc.querySelectorAll(".changex2, [adresse]");
    nodes.forEach(function (el) {
      const txt = (el.textContent || "").trim();
      const times = txt.match(/[0-9]{1,2}:[0-9]{2}/g) || [];
      let startMin = null, endMin = null;
      if (times.length > 0) {
        const p = times[0].split(":").map(Number); startMin = p[0] * 60 + p[1];
        if (times.length > 1) { const q = times[times.length - 1].split(":").map(Number); endMin = q[0] * 60 + q[1]; }
        sawTime = true;
        timeItems.push({ startMin: startMin, endMin: endMin, order: timeItems.length });
      }
      const nums = txt.match(/[0-9]+(?:[.,][0-9]+)?/g) || [];
      let temp = null;
      for (let k = nums.length - 1; k >= 0; k--) { const n2 = parseFloat(nums[k].replace(",", ".")); if (!isNaN(n2) && n2 > 5 && n2 < 90) { temp = n2; break; } }
      if (temp != null && times.length === 0) {
        if (!sawTime) { return; }
        tempItems.push({ temp: temp, order: tempItems.length });
      }
    });
    if (timeItems.length < 2) { return intervals; }
    const sorted = timeItems.slice().sort(function (a, b) { return a.startMin - b.startMin; });
    const rawIntervals = [];
    for (let i = 0; i + 1 < sorted.length; i += 2) {
      rawIntervals.push({ startMin: sorted[i].startMin, endMin: (sorted[i].endMin != null ? sorted[i].endMin : sorted[i + 1].startMin), temp: null });
    }
    for (let i = 0; i < rawIntervals.length && i < 2; i++) {
      const temp = (tempItems[i] != null) ? tempItems[i].temp : null;
      if (temp == null) { continue; }
      intervals[i] = { temp: temp, startMin: rawIntervals[i].startMin, endMin: rawIntervals[i].endMin, days: [1, 2, 3, 4, 5, 6, 7] };
    }
    const out = [];
    intervals.forEach(function (iv) { if (iv) { out.push(iv); } });
    return out;
  }
  window.__hpReadSetTempIntervals = readSetTempIntervals;

  // Neue Solltemperatur-Darstellung: gueltige Solltemperatur als Linie im Zeitverlauf.
  // Zeitintervall 1 bzw. 2 (Zeit + Temperatur des Zeitprogramms) ergibt die Solltemperatur,
  // sonst Winter (Monate 10-03) oder Sommer (Monate 4-9). Aktivschaltung der Tage wird ignoriert.
  function isWinterPeriod(d) { const m = d.getMonth(); return m >= 9 || m <= 2; }

  function sollTempValidAt(d, intervals, winterBase, summerBase) {
    const minOfDay = (d.getHours() * 60) + d.getMinutes();
    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      if (iv.temp == null || iv.startMin == null || iv.endMin == null) { continue; }
      if (minOfDay >= iv.startMin && minOfDay < iv.endMin) { return iv.temp; }
    }
    return isWinterPeriod(d) ? winterBase : summerBase;
  }

  function buildSollTempSeries(winterBase, summerBase, intervals) {
    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const series = [];
    const push = function (t, v) { series.push({ x: t, y: v }); };
    const baseT = dayStart.getTime();
    let cur = sollTempValidAt(dayStart, intervals, winterBase, summerBase);
    push(baseT, cur);
    var changeTimes = [];
    intervals.forEach(function (iv) {
      if (iv.startMin != null) { const t = baseT + iv.startMin * 60000; if (t > baseT && t < dayEnd.getTime()) { changeTimes.push(t); } }
      if (iv.endMin != null) { const t = baseT + iv.endMin * 60000; if (t > baseT && t < dayEnd.getTime()) { changeTimes.push(t); } }
    });
    changeTimes.sort(function (a, b) { return a - b; });
    const uniq = [];
    for (let i = 0; i < changeTimes.length; i++) { if (uniq.length === 0 || changeTimes[i] !== uniq[uniq.length - 1]) { uniq.push(changeTimes[i]); } }
    changeTimes = uniq;
    let lastVal = cur;
    for (let i = 0; i < changeTimes.length; i++) {
      const t = changeTimes[i];
      const v = sollTempValidAt(new Date(t), intervals, winterBase, summerBase);
      if (v !== lastVal) {
        push(t, lastVal);
        push(t, v);
        lastVal = v;
      }
    }
    push(dayEnd.getTime(), lastVal);
    return series;
  }

  function buildSollTempChart(winterBase, summerBase, intervals) {
    const canvas = document.getElementById("hp-settemp-chart");
    if (!canvas) { return; }
    const ctx = canvas.getContext("2d");
    if (setTempChart) { setTempChart.destroy(); }
    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const minTime = dayStart.getTime();
    const maxTime = minTime + 86400000;
    const series = buildSollTempSeries(winterBase, summerBase, intervals);
    setTempChart = new Chart(ctx, {
      type: "line",
      data: { datasets: [
        { label: "Solltemperatur", data: series, borderColor: "#5eead4", borderWidth: 2, tension: 0, pointRadius: 0, pointHoverRadius: 4, fill: false, spanGaps: false, yAxisID: "y" },
        { label: "Aktuelle Uhrzeit", data: [ { x: now.getTime(), y: 20 }, { x: now.getTime(), y: 60 } ], borderColor: "#f87171", borderWidth: 2, tension: 0, pointRadius: 0, pointHoverRadius: 0, fill: false, spanGaps: false, yAxisID: "y" }
      ] },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, scales: { x: { type: "time", min: minTime, max: maxTime, time: { unit: "hour", displayFormats: { hour: "HH:mm" }, tooltipFormat: "HH:mm:ss" }, ticks: { color: "#9aa5ba", maxTicksLimit: 13, autoSkip: true }, grid: { color: "rgba(35,43,61,.6)" }, title: { display: true, text: "Uhrzeit (Heute 00:00 - 24:00)", color: "#9aa5ba" } }, y: { type: "linear", position: "right", min: 20, max: 60, title: { display: true, text: "Solltemperatur (C)", color: "#9aa5ba" }, ticks: { color: "#9aa5ba" }, grid: { color: "rgba(35,43,61,.6)" } } }, plugins: { legend: { labels: { color: "#9aa5ba", boxWidth: 12 } } } }
    });
  }

  async function refresh() {
    let min = null, max = null, outdoor = null, activity = null, setWinter = null, setSummer = null, vorlauf = null, ruecklauf = null, ok = false, err = "";
    let sollTempIntervals = [];
    try {
      const v = await fetchValues();
      min = v.min; max = v.max; outdoor = v.outdoor; activity = v.activity; setWinter = v.setWinter; setSummer = v.setSummer;
      sollTempIntervals = v.setTempIntervals || [];
      if (min !== null && max !== null) ok = true;
      else err = "pos0/pos1 nicht in der Antwort gefunden";
    } catch (e) {
      err = e.message;
      const v = parseDoc(document);
      min = v.min; max = v.max; outdoor = v.outdoor; activity = v.activity; setWinter = v.setWinter; setSummer = v.setSummer;
      if (min !== null && max !== null) ok = true;
    }
    const hv = await fetchHeatingValues();
    vorlauf = hv.vorlauf; ruecklauf = hv.ruecklauf;

    if (!ok) {
      document.getElementById("hp-status").textContent = "Keine Daten (Lücke)" + (err ? " · " + err : "");
      document.getElementById("hp-minv").textContent = "–";
      document.getElementById("hp-maxv").textContent = "–";
      const outEl = document.getElementById("hp-outdoor");
      if (outEl) outEl.textContent = "–";
      history.push({ t: Date.now(), min: null, max: null, outdoor: null, activity: null, vorlauf: null, ruecklauf: null });
    } else {
      const now = Date.now();
      // Ausreisser-Glaettung: max 5 Grad in 5 min (= 1 Grad pro min, rate-basiert)
      // Verwendet lastGoodMin/lastGoodMax (letzter nicht-Ausreisser) fuer Vergleich
      // Behandelt bis zu 10 aufeinanderfolgende Ausreisser
      let smoothMin = min, smoothMax = max;
      const isGap = (lastTs !== null && (now - lastTs) > 180000);
      if (isGap) {
        gapResetUntil = now + 300000;
      }
      const inReset = now < gapResetUntil;
      if (inReset) {
        // Keine Glaettung nach Datenluecke, aber lastGood aktualisieren
        lastGoodMin = min;
        lastGoodMax = max;
        lastGoodTs = now;
      } else if (lastGoodMin !== null && lastGoodMax !== null && lastTs !== null) {
        const dt = now - lastTs;
        if (dt > 0 && dt <= 120000) {
          // Rate-basiert: max 5 Grad in 2 min
          const maxChange = 5 * (dt / 120000);
          if (Math.abs(min - lastGoodMin) > maxChange) smoothMin = lastGoodMin;
          if (Math.abs(max - lastGoodMax) > maxChange) smoothMax = lastGoodMax;
        }
        // lastGood nur aktualisieren wenn kein Ausreisser
        if (smoothMin === min) lastGoodMin = min;
        if (smoothMax === max) lastGoodMax = max;
        if (smoothMin === min && smoothMax === max) lastGoodTs = now;
      } else {
        // Erster Wert: als gut akzeptieren
        lastGoodMin = min;
        lastGoodMax = max;
        lastGoodTs = now;
      }
      lastTs = now;
      min = smoothMin;
      max = smoothMax;

      document.getElementById("hp-minv").textContent = min;
      document.getElementById("hp-maxv").textContent = max;
      const outEl = document.getElementById("hp-outdoor");
      if (outEl) outEl.textContent = (outdoor === null ? "–" : outdoor);
      const winterEl = document.getElementById("hp-set-winter-val");
      const summerEl = document.getElementById("hp-set-summer-val");
      if (winterEl) winterEl.textContent = (setWinter === null ? "–" : setWinter);
      if (summerEl) summerEl.textContent = (setSummer === null ? "–" : setSummer);
      const vorlaufEl = document.getElementById("hp-vorlauf");
      const ruecklaufEl = document.getElementById("hp-ruecklauf");
      if (vorlaufEl) vorlaufEl.textContent = (vorlauf === null ? "–" : vorlauf);
      if (ruecklaufEl) ruecklaufEl.textContent = (ruecklauf === null ? "–" : ruecklauf);
      document.getElementById("hp-status").textContent = "Live (Browser-Session) · " + new Date().toLocaleTimeString() + " · neu geladen · min " + min + " / max " + max + " / außen " + (outdoor === null ? "–" : outdoor) + " / WP " + (activity === null ? "–" : activity) + " %";
      document.getElementById("hp-last").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      history.push({ t: now, min, max, outdoor, activity, vorlauf, ruecklauf });
    }
    const c = Date.now() - MAX_AGE; history = history.filter(p => p.t >= c);
    if (SMOOTH_STORAGE_TEMPS) { history = smoothStorageTemps(history); }
    saveHist(history);
    buildChart();
    buildHeatingChart();
    buildSollTempChart(setWinter, setSummer, sollTempIntervals);
    if (chart) chart.resize();
    if (heatingChart) heatingChart.resize();
    if (setTempChart) setTempChart.resize();
    document.getElementById("hp-pts").textContent = history.length;
  }

  window.__hpDashboard = {
    toggle: () => { dash.style.display = dash.style.display === "none" ? "block" : "none"; }
  };

  loadChartJs(() => { loadHistFromServer((h) => { history = h; refresh(); setInterval(refresh, REFRESH); }); });
})();