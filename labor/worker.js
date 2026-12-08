/* BioLabor – Rechen-Worker.
 * Lädt Python (Pyodide) mit numpy und matplotlib und die Analysemodule (werkzeuge, analyse, bericht,
 * struktur, labor). Die App schickt Aufrufe {funktion, args}; Antwort ist der JSON-Text aus labor.py.
 * Falls der Browser die Pyodide-Dateien nicht direkt laden darf, holt die installierte App sie mit curl
 * (Nachricht "datei_holen"). */
"use strict";

const PYODIDE_VERSION = "0.26.4";
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const FUNKTIONEN = ["einrichten", "pruefe_dateien", "dateien_setzen", "profil", "plane", "starte",
  "netz_eintragen", "gesamtbericht", "pdf_text"];

let pyodide = null;
let fn = {};
let grafik = null;            // Promise: matplotlib geladen
let brueckeErlaubt = false;   // darf die App Dateien per curl holen?
let brueckeAktiv = false;
const offen = new Map();
let nr = 1;

function melde(info) { postMessage({ art: "status", ...info }); }

const echterFetch = self.fetch.bind(self);
self.fetch = async function (eingabe, optionen) {
  const url = typeof eingabe === "string" ? eingabe : (eingabe && eingabe.url) || String(eingabe);
  if (!url.startsWith(PYODIDE_URL)) return echterFetch(eingabe, optionen);
  if (!brueckeAktiv) {
    try {
      const antwort = await echterFetch(eingabe, optionen);
      if (antwort.ok) return antwort;
      throw new Error("HTTP " + antwort.status);
    } catch (fehler) {
      if (!brueckeErlaubt) throw fehler;
      brueckeAktiv = true;
      melde({ text: "Python wird über die App geladen …" });
    }
  }
  const bytes = await new Promise((resolve, reject) => {
    const id = nr++;
    offen.set(id, { resolve, reject });
    postMessage({ art: "datei_holen", id, url });
  });
  const typ = url.endsWith(".wasm") ? "application/wasm" : url.endsWith(".json") ? "application/json"
    : url.endsWith(".js") ? "text/javascript" : "application/octet-stream";
  return new Response(bytes, { status: 200, headers: { "Content-Type": typ } });
};

async function starte(module, mitBruecke) {
  brueckeErlaubt = !!mitBruecke;
  melde({ text: "Python wird geladen …", stufe: 1 });
  importScripts(PYODIDE_URL + "pyodide.js");
  pyodide = await loadPyodide({ indexURL: PYODIDE_URL, stdout: () => {}, stderr: (t) => console.warn(t) });
  melde({ text: "numpy wird geladen …", stufe: 2 });
  await pyodide.loadPackage("numpy", { messageCallback: () => {} });
  pyodide.FS.mkdirTree("/home/pyodide/biolabor");
  for (const [name, text] of Object.entries(module)) {
    const ziel = "/home/pyodide/biolabor/" + name;
    if (name.includes("/")) pyodide.FS.mkdirTree(ziel.slice(0, ziel.lastIndexOf("/")));
    pyodide.FS.writeFile(ziel, text);
  }
  pyodide.runPython([
    "import os, sys",
    "os.environ['MPLBACKEND'] = 'Agg'",
    "sys.path.insert(0, '/home/pyodide/biolabor')",
    "import labor",
  ].join("\n"));
  const labor = pyodide.pyimport("labor");
  for (const name of FUNKTIONEN) fn[name] = labor[name];
  const info = JSON.parse(fn.einrichten());
  melde({ text: "Grafik-Bibliothek wird geladen …", stufe: 3 });
  grafik = pyodide.loadPackage("matplotlib", { messageCallback: () => {} }).then(() => {
    pyodide.runPython("import matplotlib\nmatplotlib.use('Agg')\nfrom matplotlib.figure import Figure");
    melde({ text: "bereit", stufe: 4 });
  });
  grafik.catch((f) => melde({ text: "Grafik-Bibliothek fehlt: " + f.message, stufe: 4, grafikFehler: true }));
  return info;
}

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.art === "datei") {
    const o = offen.get(m.id);
    offen.delete(m.id);
    if (!o) return;
    if (m.fehler) o.reject(new Error(m.fehler)); else o.resolve(m.bytes);
    return;
  }
  if (m.art === "start") {
    try {
      const info = await starte(m.module, m.bruecke);
      postMessage({ art: "bereit", info, bruecke: brueckeAktiv });
    } catch (f) {
      postMessage({ art: "startfehler", fehler: String((f && f.message) || f), bruecke: brueckeAktiv });
    }
    return;
  }
  if (m.art === "aufruf") {
    try {
      if (!fn[m.funktion]) throw new Error("Unbekannte Funktion " + m.funktion);
      if (m.grafik && grafik) {
        try { await grafik; } catch (_) { /* ohne Grafiken weiterrechnen */ }
      }
      for (const [pfad, bytes] of Object.entries(m.dateien || {})) pyodide.FS.writeFile(pfad, bytes);
      const ergebnis = fn[m.funktion](...(m.args || []));
      postMessage({ art: "antwort", id: m.id, ok: true, ergebnis });
    } catch (f) {
      postMessage({ art: "antwort", id: m.id, ok: false, fehler: String((f && f.message) || f) });
    }
  }
};
