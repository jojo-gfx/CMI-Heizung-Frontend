// =====================================================================
// Zentrale Konfigurationsdatei für das Heizung & Wärmepumpe Dashboard
// Alle Dateien (bookmarklet.js, heizung-dashboard.user.js, viewer.html,
// index.html) verwenden diese Definitionen.
// Die System-ID "cmi035781" ist an allen URLs enthalten und kann an
// ein anderes System (z. B. eine andere CMI-Instanz) einfach angepasst werden.
// =====================================================================

// CMI-System-URLs (Quellen der Live-Daten)
// 2.cgi  = Speicher (pos0 = max, pos1 = min, pos2 = Außentemp, pos10 = WP-Aktivität)
// 4.cgi  = Vorlauf/Rücklauf
// 12.cgi = Solltemperatur-Zeitprogramme (pos3 = Winter-Base, pos4 = Sommer-Base)
const LIVE_URL = "https://cmi035781.cmi.ta.co.at/webi/schematic_files/2.cgi";
const HEATING_URL = "https://cmi035781.cmi.ta.co.at/webi/schematic_files/4.cgi";
const SET_TEMP_URL = "https://cmi035781.cmi.ta.co.at/webi/schematic_files/12.cgi";

// Zeitliche Parameter
const MAX_AGE = 24 * 60 * 60 * 1000; // Verlauf: letzte 24 h
const KEY = "hp-storage-history-v1"; // Schlüssel für den lokalen Verlauf (localStorage)
const REFRESH = 60000;             // Auto-Refresh: 60 s
const ENERGY_GEHALT_DIVISOR = 4; // Energiegehalt: y = maxV + ((minV - 20) / ENERGY_GEHALT_DIVISOR)
const SMOOTH_STORAGE_TEMPS = false; // Glättung der Speichertemperaturen (true = Ausreiter interpolieren, false = Glättung aus)

// SQLite-Persistenz (Speichern/Laden des Verlaufs)
const SAVE_HISTORY_URL = "http://localhost:8080/heizung-ki-beam/save-history.php";
const LOAD_HISTORY_URL = "http://localhost:8080/heizung-ki-beam/load-history.php";

// IDs der Einzelwerte in den CGI-Ausgaben
// (2.cgi: max=pos0, min=pos1, outdoor=pos2, activity=pos10; 4.cgi: vorlauf=pos0, ruecklauf=pos8; 12.cgi: setWinter=pos3, setSummer=pos4)
const VALUE_IDS = {
  max: "pos0",
  min: "pos1",
  outdoor: "pos2",
  activity: "pos10",
  vorlauf: "pos0",
  ruecklauf: "pos8",
  setWinter: "pos3",
  setSummer: "pos4"
};
