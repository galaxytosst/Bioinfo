/* BioLabor – App-Oberfläche.
 * Projekte mit Datenbereich; je nach Daten öffnen sich Analyse-Threads (Python im Worker, siehe worker.js und
 * labor.py). Die KI (Claude über die "sample"-Fähigkeit) ordnet Ergebnisse ein und erklärt sie im Chat.
 * Als installierte App ("desktop"-Fähigkeit) liegen Projekte in Dokumente/BioLabor, NCBI/PDB/UniProt werden
 * mit curl geladen. Im Browser läuft alles nur für die Sitzung. */
"use strict";
{
  const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
  const DREIDMOL_URL = "https://cdn.jsdelivr.net/npm/3dmol@2.4.2/build/3Dmol-min.js";

  // ================================================================ Hilfen
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const neueId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const jetzt = () => new Date().toISOString();
  const zahl = (n) => Number(n).toLocaleString("de-DE");
  function seit(iso) {
    if (!iso) return "";
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return "gerade eben";
    if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
    if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
    return new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });
  }
  function streuwert(text) {           // FNV-1a, für den Datenstand
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16);
  }
  function kurzname(t, n = 40) {
    return String(t).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss")
      .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, n) || "projekt";
  }
  function kuerze(t, n) { t = String(t || ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; }

  const I = (d, extra = "") => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
  const ICON = {
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    start: I('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
    beispiele: I('<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3M7.5 15h9"/>'),
    einstellungen: I('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
    ordner: I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    datei: I('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>'),
    hoch: I('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
    einfuegen: I('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h4"/>'),
    netz: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>'),
    senden: I('<path d="M12 19V5M5 12l7-7 7 7"/>'),
    zu: I('<path d="M6 6l12 12M18 6L6 18"/>'),
    menue: I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    neu: I('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>'),
    muell: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
    bericht: I('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>'),
    ki: I('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>'),
    stopp: I('<rect x="7" y="7" width="10" height="10" rx="2"/>'),
    dna: I('<path d="M7 2c0 5 10 5 10 10S7 17 7 22M17 2c0 5-10 5-10 10s10 5 10 10M9.2 5h5.6M9.2 19h5.6M10.5 12h3"/>'),
    protein: I('<circle cx="5" cy="12" r="2.3"/><circle cx="12" cy="6.5" r="2.3"/><circle cx="19" cy="12" r="2.3"/><circle cx="12" cy="17.5" r="2.3"/><path d="M6.8 10.6l3.3-2.6M13.9 8l3.3 2.6M17.2 13.4l-3.3 2.6M10.1 16l-3.3-2.6"/>'),
    liste: I('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
    regler: I('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
    uebersicht: I('<path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/>'),
    alignment: I('<path d="M3 8h18M3 16h18M6 8v8M10 8v8M14 8v3M14 13v3M18 8v8"/>'),
    varianten: I('<path d="M3 12h5l2-6 4 12 2-6h5"/>'),
    struktur: I('<path d="M12 2.5l8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z"/><path d="M12 12l8.5-4.7M12 12v9.5M12 12L3.5 7.3"/>'),
    lernen: I('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 8h6M9 12h4"/>'),
    pfeil: I('<path d="M6 9l6 6 6-6"/>'),
    gross: I('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>'),
    klein: I('<path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7"/>'),
    sonne: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    mond: I('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
    weg: I('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    stammbaum: I('<path d="M3 5h5M3 11h5M8 5v6M8 8h6M3 19h11M14 8v11M14 13.5h7"/>'),
  };
  ICON.protein_typ = ICON.protein;

  const TYP = {
    uebersicht: { titel: "Übersicht & ORFs", icon: Deko.sprite("orf", 2),
      methode: "Übersicht: Länge, GC-Gehalt, Basenzusammensetzung; ORF-Suche in allen 6 Leserastern (Startcodon ATG, falls nicht anders eingestellt; Mindestlänge in Aminosäuren)." },
    alignment: { titel: "DNA-Vergleich", icon: Deko.sprite("vergleich", 2),
      methode: "Paarweises globales Alignment (Gotoh, affine Lückenstrafe; Punkte wie NCBI BLASTN: Match 2, Mismatch −3, Lücke öffnen 5, verlängern 2). Identität = gleiche Positionen geteilt durch Alignmentlänge. Bei Bedarf wird der Gegenstrang (Reverse Complement) aligniert." },
    varianten: { titel: "Mutationen", icon: Deko.sprite("variante", 2),
      methode: "Varianten gegenüber einer Referenz: Alignment, Benennung nach HGVS (c. und p.), Einordnung der Wirkung (stumm, Missense, Nonsense, Frameshift, In-frame) im Gen (CDS); Austausche bewertet mit BLOSUM62. Bei Mutations-Rezepten werden bekannte Mutationen in die echte Referenz eingebaut." },
    protein: { titel: "Proteine", icon: Deko.sprite("protein", 2),
      methode: "Translation des Gens (längster ORF ab ATG), Protein-Alignment mit BLOSUM62 (Lücken 11/1 wie BLASTP), Identität und Ähnlichkeit (BLOSUM62 > 0), Kennzahlen wie ProtParam: Masse, isoelektrischer Punkt, Ladung bei pH 7,4, GRAVY, Instabilitätsindex, aliphatischer Index." },
    struktur: { titel: "3D-Struktur", icon: Deko.sprite("wuerfel", 2),
      methode: "Passende Struktur aus der PDB (Sequenzsuche bei RCSB) oder AlphaFold-Modell; Zuordnung des Proteins zu einer Kette; relative Lösungsmittel-Zugänglichkeit (Shrake-Rupley); Liganden-Kontakte bis 4 Å; bekannte Stellen und Varianten aus UniProt; Lage der Unterschiede zwischen den Proteinen der Analyse." },
    primer: { titel: "Primer & Klonierung", icon: Deko.sprite("vergleich", 2),
      methode: "PCR-Primer für einen Zielbereich (längster ORF, falls nicht anders eingestellt): Schmelztemperatur nach dem Nächste-Nachbarn-Modell (SantaLucia 1998, Salzkorrektur mit Magnesium als einwertigem Äquivalent nach von Ahsen 2001), GC-Gehalt, GC-Klammer am 3'-Ende, Haarnadeln und Dimere als Zahl zusammenhängender Basenpaarungen, Bindestellen mit höchstens einer Fehlpaarung in den Sequenzen dieser Analyse; dazu eine Restriktionskarte aus 49 Enzymen und die Enzyme, die im Amplikon nicht schneiden." },
    stammbaum: { titel: "Stammbaum", icon: Deko.sprite("baum", 2),
      methode: "Distanzen: Jukes-Cantor aus den paarweisen Alignments oder alignment-freie k-mer-Distanz (Mash) bei langen Sequenzen (bei reinen Proteinprojekten Poisson-korrigierte p-Distanz); Bäume mit UPGMA und Neighbor-Joining (bewurzelt mit Außengruppe, falls angegeben)." },
  };
  const TYP_REIHE = ["uebersicht", "alignment", "varianten", "protein", "struktur", "primer", "stammbaum"];
  const STATUS_TEXT = { wartet: "wartet", laeuft: "rechnet …", fertig: "fertig", fehler: "Fehler", netz: "braucht Internet", veraltet: "Daten geändert" };

  // ================================================================ Zustand
  const Z = {
    ansicht: { art: "start" },
    projekte: [], daten: {}, threads: {}, profil: {}, plan: {}, geladen: {},
    beispiele: null, beispielFilter: { text: "", kat: "" },
    einst: { kiAuto: true, kiStufe: "default", kiFreigegeben: false, fensterGesetzt: false, thema: null, breiten: {}, module: {}, zu: [], kiZu: false },
    desktop: null, installZustand: null, rechte: null, entwurf: {},
  };
  const projekt = (pid) => Z.projekte.find((p) => p.id === pid);
  const threadVon = (pid, tid) => (Z.threads[pid] || {})[tid];
  const threadsVon = (pid) => (projekt(pid)?.threads || []).map((tid) => threadVon(pid, tid)).filter(Boolean);

  // ================================================================ Meldungen und Dialoge
  function meldung(text, art = "") {
    const el = document.createElement("div");
    el.className = "meldung " + art;
    el.textContent = text;
    $("#meldungen").appendChild(el);
    setTimeout(() => el.remove(), art === "fehler" ? 8000 : 4500);
  }
  let dialogEnde = null;
  function dialog(html) {
    const d = $("#dialog");
    d.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`;
    d.hidden = false;
    setTimeout(() => $("input:not([type=hidden]),textarea,select,button.haupt", d)?.focus(), 30);
    return new Promise((r) => { dialogEnde = r; });
  }
  function dialogZu(wert = null) {
    const d = $("#dialog");
    d.hidden = true;
    d.innerHTML = "";
    if (dialogEnde) { const r = dialogEnde; dialogEnde = null; r(wert); }
  }
  async function bestaetigen(titel, text, knopf = "Löschen") {
    return dialog(`<h2>${esc(titel)}</h2><p class="leise">${esc(text)}</p>
      <div class="unten"><button class="knopf" data-a="dialog-zu">Abbrechen</button>
      <button class="knopf haupt" data-a="dialog-ok">${esc(knopf)}</button></div>`);
  }

  // ================================================================ Sitzungsspeicher (IndexedDB)
  /* Solange die App nicht auf die Festplatte schreiben darf (im Browser oder bevor der Dateizugriff erlaubt ist),
   * landet alles zusätzlich in IndexedDB. So geht nichts verloren, wenn die Seite neu lädt (z. B. bei einem Update).
   * Sobald der Dateizugriff da ist, wandert der Inhalt auf die Festplatte (speicherEinrichten). */
  const Sitzung = {
    db: null,
    async oeffnen() {
      if (this.db !== null) return this.db;
      this.db = await new Promise((ok) => {
        try {
          const r = indexedDB.open("biolabor-ablage", 1);
          r.onupgradeneeded = () => r.result.createObjectStore("dateien");
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ok(false);
          r.onblocked = () => ok(false);
        } catch (_) { ok(false); }
      });
      return this.db;
    },
    async tun(modus, f) {
      const db = await this.oeffnen();
      if (!db) return null;
      return new Promise((ok) => {
        try {
          const tx = db.transaction("dateien", modus), st = tx.objectStore("dateien");
          const r = f(st);
          tx.oncomplete = () => ok(r?.result ?? true);
          tx.onerror = tx.onabort = () => ok(null);
        } catch (_) { ok(null); }
      });
    },
    setzen(rel, text, zeit) { return this.tun("readwrite", (st) => st.put({ text, zeit }, rel)); },
    weg(rel) { return this.tun("readwrite", (st) => st.delete(rel)); },
    async alle() {
      const db = await this.oeffnen();
      if (!db) return [];
      return new Promise((ok) => {
        try {
          const aus = [], r = db.transaction("dateien").objectStore("dateien").openCursor();
          r.onsuccess = () => { const c = r.result; if (!c) return ok(aus); aus.push([c.key, c.value]); c.continue(); };
          r.onerror = () => ok(aus);
        } catch (_) { ok([]); }
      });
    },
    leeren() { return this.tun("readwrite", (st) => st.clear()); },
  };

  // ================================================================ Ablage (Dateien)
  const Ablage = {
    modus: "sitzung", basis: "", fs: null, mem: new Map(), memZeit: new Map(), sperren: new Map(),
    abs(rel) { return this.basis + "/" + rel; },
    nativ(abs) { return Z.plattform === "win32" ? abs.replace(/\//g, "\\") : abs; },
    async lesen(rel) {
      if (this.modus === "desktop") return this.fs.readFile(this.abs(rel), "utf8");
      if (!this.mem.has(rel)) throw new Error("ENOENT: " + rel);
      return this.mem.get(rel);
    },
    async lesenJSON(rel, ersatz = null) {
      try { return JSON.parse(await this.lesen(rel)); } catch (_) { return ersatz; }
    },
    async schreiben(rel, text, kodierung = "utf8") {
      const vorher = this.sperren.get(rel) || Promise.resolve();
      const jetztP = vorher.catch(() => {}).then(async () => {
        if (this.modus === "desktop") {
          await this.sicherSchreiben(this.abs(rel), text, kodierung);
        } else if (kodierung === "utf8") {
          const zeit = Date.now();
          this.mem.set(rel, text);
          this.memZeit.set(rel, zeit);
          await Sitzung.setzen(rel, text, zeit);
        }
      });
      this.sperren.set(rel, jetztP);
      try { await jetztP; } finally { if (this.sperren.get(rel) === jetztP) this.sperren.delete(rel); }
    },
    async schreibenJSON(rel, obj) { return this.schreiben(rel, JSON.stringify(obj)); },
    /* Erst in eine Nebendatei schreiben, dann umbenennen: Bricht das Schreiben ab (Absturz, Update, Strom),
     * bleibt die alte Datei heil statt halb geschrieben. */
    async sicherSchreiben(abs, text, kodierung = "utf8") {
      const ordner = abs.split("/").slice(0, -1).join("/");
      await this.fs.mkdir(ordner, { recursive: true });
      const neben = abs + ".schreibt-" + Math.random().toString(36).slice(2, 7);
      try {
        await this.fs.writeFile(neben, text, kodierung);
        await this.fs.rename(neben, abs);
      } catch (f) {
        await this.fs.rm(neben, { force: true }).catch(() => {});
        await this.fs.writeFile(abs, text, kodierung);          // z. B. Virenscanner hält die Datei fest: dann direkt
      }
    },
    /* Absolute Pfade (frei gewählter Speicherort, nur in der installierten App). Gleiche Warteschlange wie oben. */
    async absSchreiben(abs, text) {
      const k = "abs:" + abs;
      const vorher = this.sperren.get(k) || Promise.resolve();
      const jetztP = vorher.catch(() => {}).then(() => this.sicherSchreiben(abs, text));
      this.sperren.set(k, jetztP);
      try { await jetztP; } finally { if (this.sperren.get(k) === jetztP) this.sperren.delete(k); }
    },
    absLesen(abs) { return this.fs.readFile(abs, "utf8"); },
    async absListe(abs) {
      try { return (await this.fs.readdir(abs)).map((e) => ({ name: e.name, ordner: e.isDirectory })); } catch (_) { return []; }
    },
    absExistiert(abs) { return this.fs.exists(abs).catch(() => false); },
    async liste(rel) {
      if (this.modus === "desktop") {
        try {
          return (await this.fs.readdir(this.abs(rel))).map((e) => ({ name: e.name, ordner: e.isDirectory }));
        } catch (_) { return []; }
      }
      const vorne = rel.replace(/\/?$/, "/");
      const namen = new Map();
      for (const k of this.mem.keys()) {
        if (!k.startsWith(vorne)) continue;
        const rest = k.slice(vorne.length).split("/");
        namen.set(rest[0], rest.length > 1);
      }
      return [...namen].map(([name, ordner]) => ({ name, ordner }));
    },
    async loeschen(rel) {
      if (this.modus === "desktop") {
        await this.fs.rm(this.abs(rel), { recursive: true, force: true }).catch(() => {});
        return;
      }
      for (const k of [...this.mem.keys()]) if (k === rel || k.startsWith(rel + "/")) { this.mem.delete(k); this.memZeit.delete(k); Sitzung.weg(k); }
    },
    /* Beim Start: was in einer früheren Sitzung ohne Dateizugriff entstand, wieder in den Speicher holen. */
    async sitzungLaden() {
      for (const [rel, w] of await Sitzung.alle()) {
        if (!w || typeof w.text !== "string" || this.mem.has(rel)) continue;
        this.mem.set(rel, w.text);
        this.memZeit.set(rel, w.zeit || 0);
      }
      return this.mem.size;
    },
    async papierkorb(rel) {
      if (this.modus === "desktop" && Z.desktop?.shell) {
        try { await Z.desktop.shell.trashItem(this.nativ(this.abs(rel))); return; } catch (_) { /* unten */ }
      }
      return this.loeschen(rel);
    },
  };

  async function speicherEinrichten() {
    const d = Z.desktop;
    if (!d?.fs) return false;
    let zustand = "unavailable";
    try { zustand = await d.permissions.state("full-access"); } catch (_) { /* älteres Format */ }
    Z.rechte = zustand;
    if (zustand !== "granted") return false;
    try {
      Z.plattform = await d.os.platform();
      const heim = (await d.os.homedir()).replace(/\\/g, "/").replace(/\/$/, "");
      let dokumente = heim + "/Documents";
      for (const k of [heim + "/Documents", heim + "/OneDrive/Documents", heim + "/OneDrive/Dokumente", heim + "/Dokumente"]) {
        if (await d.fs.exists(k)) { dokumente = k; break; }
      }
      const basis = Z.einst.speicherort || dokumente + "/BioLabor";
      await d.fs.mkdir(basis + "/projekte", { recursive: true });
      const alteMem = Ablage.mem, alteZeit = Ablage.memZeit;
      Ablage.fs = d.fs;
      Ablage.basis = basis;
      Ablage.modus = "desktop";
      // In der Sitzung Angelegtes übernehmen. Ohne Dateizugriff sah die Sitzung die Dateien auf der Festplatte nicht;
      // gibt es eine Datei dort schon (z. B. Merkliste), wird sie nicht überschrieben. Die Sitzungsfassung landet daneben.
      let uebernommen = 0;
      for (const [rel, text] of alteMem) {
        const abs = Ablage.abs(rel);
        try {
          if (rel === "app.json") { await Sitzung.weg(rel); continue; }
          if (await d.fs.exists(abs)) {
            const st = await d.fs.stat(abs);
            if (st.mtimeMs < (alteZeit.get(rel) || 0) && (await d.fs.readFile(abs, "utf8")) !== text)
              await Ablage.schreiben(rel.replace(/(\.[a-z]+)?$/i, (e) => `.aus-sitzung-${new Date(alteZeit.get(rel)).toISOString().slice(0, 10)}${e}`), text);
            await Sitzung.weg(rel);
            continue;
          }
          await Ablage.schreiben(rel, text);
          uebernommen++;
        } catch (f) { console.warn("Übernahme", rel, f); continue; }
        await Sitzung.weg(rel);
      }
      Ablage.mem = new Map();
      Ablage.memZeit = new Map();
      if (uebernommen) setTimeout(() => meldung(`${uebernommen} Datei${uebernommen === 1 ? "" : "en"} aus der Sitzung ohne Dateizugriff auf die Festplatte übernommen.`), 600);
      const gespeichert = await Ablage.lesenJSON("app.json", {});
      Z.einst = { ...Z.einst, ...gespeichert };
      Z.einst.breiten ||= {}; Z.einst.module ||= {}; Z.einst.zu ||= [];
      modusAnwenden();
      breitenAnwenden();
      return true;
    } catch (f) {
      meldung("Der Projektordner ließ sich nicht anlegen: " + f.message, "fehler");
      Ablage.modus = "sitzung";
      return false;
    }
  }
  const einstSpeichern = () => Ablage.schreibenJSON("app.json", Z.einst).catch(() => {});

  async function projekteLaden() {
    const liste = [];
    for (const e of await Ablage.liste("projekte")) {
      if (!e.ordner) continue;
      const p = await Ablage.lesenJSON(`projekte/${e.name}/projekt.json`);
      if (p && p.id) { p.ordner = e.name; liste.push(p); }
    }
    const bekannt = new Set(liste.map((p) => p.id));
    Z.projekte = [...liste, ...Z.projekte.filter((p) => !bekannt.has(p.id))];
    await Lernen.laden().catch((f) => meldung("Lernen konnte nicht geladen werden: " + f.message, "fehler"));
    await Labore.laden().catch((f) => meldung("Labore konnten nicht geladen werden: " + f.message, "fehler"));
    await Literatur.laden().catch(() => {});
    await Arbeiten.laden().catch((f) => meldung("Projekte konnten nicht geladen werden: " + f.message, "fehler"));
  }
  const projektSpeichern = (p) => Ablage.schreibenJSON(`projekte/${p.ordner}/projekt.json`, p);
  const threadSpeichern = (pid, t) => {
    const p = projekt(pid);
    if (!p) return Promise.resolve();
    const kopie = { ...t };
    delete kopie.laufendeKi;
    return Ablage.schreibenJSON(`projekte/${p.ordner}/threads/${t.id}.json`, kopie);
  };

  async function projektOeffnenDaten(pid) {
    if (Z.geladen[pid]) return;
    const p = projekt(pid);
    const daten = {};
    for (const unter of ["daten", "proteine"]) {
      for (const e of await Ablage.liste(`projekte/${p.ordner}/${unter}`)) {
        if (e.ordner) continue;
        try { daten[`${unter}/${e.name}`] = await Ablage.lesen(`projekte/${p.ordner}/${unter}/${e.name}`); } catch (_) { /* fehlt */ }
      }
    }
    Z.daten[pid] = { ...daten, ...(Z.daten[pid] || {}) };
    const threads = Z.threads[pid] || {};
    for (const tid of p.threads || []) {
      if (threads[tid]) continue;
      const t = await Ablage.lesenJSON(`projekte/${p.ordner}/threads/${tid}.json`);
      if (t) {
        if (t.status === "laeuft" || t.status === "wartet") t.status = t.ergebnis ? "veraltet" : "wartet";
        threads[tid] = t;
      }
    }
    Z.threads[pid] = threads;
    p.threads = (p.threads || []).filter((tid) => threads[tid]);
    Z.geladen[pid] = true;
    if (Object.keys(Z.daten[pid]).length) {
      projektPruefen(pid, { automatisch: false }).catch(() => {});
    }
    for (const t of threadsVon(pid)) if (t.status === "wartet") einreihen(pid, t.id);
  }

  // ================================================================ Python-Motor (Worker)
  const Motor = {
    worker: null, offen: new Map(), nr: 1, bereit: false, stufe: 0, text: "startet …", fehler: null,
    warter: [], module: null,
    async start() {
      if (!this.module) {
        const antwort = await fetch("python.json");
        if (!antwort.ok) throw new Error("python.json fehlt (" + antwort.status + ")");
        this.module = await antwort.json();
      }
      this.bereit = false; this.fehler = null; this.stufe = 0; this.text = "startet …";
      try { this.worker?.terminate(); } catch (_) { /* egal */ }
      this.worker = new Worker("worker.js");
      this.worker.onmessage = (e) => this.nachricht(e.data);
      this.worker.onerror = (e) => { this.fehlschlag(e.message || "Worker-Fehler"); };
      this.worker.postMessage({ art: "start", module: this.module, bruecke: true });
      renderMotor();
    },
    fehlschlag(text) {
      this.fehler = text; this.bereit = false;
      for (const w of this.warter) w.reject(new Error(text));
      this.warter = [];
      for (const [, o] of this.offen) o.reject(new Error(text));
      this.offen.clear();
      renderMotor();
    },
    nachricht(m) {
      if (m.art === "status") {
        if (m.stufe) this.stufe = m.stufe;
        this.text = m.text;
        renderMotor();
      } else if (m.art === "bereit") {
        this.bereit = true;
        this.info = m.info;
        for (const w of this.warter) w.resolve();
        this.warter = [];
        renderMotor();
      } else if (m.art === "startfehler") {
        this.fehlschlag(m.fehler);
      } else if (m.art === "antwort") {
        const o = this.offen.get(m.id);
        this.offen.delete(m.id);
        if (o) { if (m.ok) o.resolve(m.ergebnis); else o.reject(new Error(m.fehler)); }
      } else if (m.art === "datei_holen") {
        Netz.pyodideDatei(m.url)
          .then((bytes) => {
            try { this.worker.postMessage({ art: "datei", id: m.id, bytes }, [bytes.buffer]); }
            catch (_) { this.worker.postMessage({ art: "datei", id: m.id, bytes: new Uint8Array(bytes) }); }
          })
          .catch((f) => this.worker.postMessage({ art: "datei", id: m.id, fehler: f.message }));
      }
    },
    warteBereit() {
      if (this.bereit) return Promise.resolve();
      if (this.fehler) return Promise.reject(new Error(this.fehler));
      return new Promise((resolve, reject) => this.warter.push({ resolve, reject }));
    },
    async rufe(funktion, args = [], optionen = {}) {
      await this.warteBereit();
      return new Promise((resolve, reject) => {
        const id = this.nr++;
        this.offen.set(id, { resolve, reject });
        this.worker.postMessage({ art: "aufruf", id, funktion, args, grafik: !!optionen.grafik, dateien: optionen.dateien });
      });
    },
  };

  // ================================================================ Netz (nur installierte App: curl)
  const Netz = {
    programm: null,
    kann() { return !!(Z.desktop?.childProcess && Ablage.modus === "desktop"); },
    lauf(programm, args, ms = 180000) {
      return new Promise((resolve, reject) => {
        let aus = "", fehler = "", fertig = false;
        const ende = (f, wert) => { if (!fertig) { fertig = true; clearTimeout(uhr); f(wert); } };
        let p;
        try { p = Z.desktop.childProcess.spawn(programm, args); } catch (f) { reject(f); return; }
        const uhr = setTimeout(() => { p.kill().catch(() => {}); ende(reject, new Error("Zeitüberschreitung")); }, ms);
        p.stdout.on("data", (c) => { aus += c; });
        p.stderr.on("data", (c) => { fehler += c; });
        p.on("error", (f) => ende(reject, f));
        p.on("close", (code) => ende(resolve, { code, aus, fehler }));
        p.on("exit", (code) => setTimeout(() => ende(resolve, { code, aus, fehler }), 300));
      });
    },
    async hole(url, { methode = "GET", daten = null, ziel = null } = {}) {
      if (!this.kann()) throw new Error("Internet geht nur in der installierten App");
      const tmp = Ablage.abs(".temp");
      await Ablage.fs.mkdir(tmp, { recursive: true });
      const nr = neueId("n");
      const aus = ziel || `${tmp}/${nr}.bin`;
      const koerper = `${tmp}/${nr}.json`;
      if (methode === "POST") await Ablage.fs.writeFile(koerper, daten || "", "utf8");
      const curl = Z.plattform === "win32" ? "curl.exe" : "curl";
      let status = 0;
      try {
        if (this.programm !== "powershell") {
          const args = ["-sSL", "--max-time", "120", "-A", "BioLabor-Lernapp/1.0", "-o", Ablage.nativ(aus), "-w", "%{http_code}"];
          if (methode === "POST") args.push("-X", "POST", "-H", "Content-Type: application/json", "--data-binary", "@" + Ablage.nativ(koerper));
          args.push(url);
          try {
            const r = await this.lauf(curl, args);
            if (r.code !== 0) throw new Error((r.fehler || `curl ${r.code}`).trim().slice(0, 300));
            status = parseInt(r.aus.trim().slice(-3), 10) || 0;
            this.programm = "curl";
          } catch (f) {
            if (this.programm === "curl" || Z.plattform !== "win32" || !/ENOENT|not found|nicht gefunden/i.test(f.message)) throw f;
            this.programm = "powershell";
          }
        }
        if (this.programm === "powershell") {
          const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
          const post = methode === "POST" ? `-Method Post -ContentType 'application/json' -InFile ${q(Ablage.nativ(koerper))}` : "";
          const befehl = `$ProgressPreference='SilentlyContinue'; try { $r = Invoke-WebRequest -UseBasicParsing -Uri ${q(url)} ${post} -OutFile ${q(Ablage.nativ(aus))} -PassThru -Headers @{'User-Agent'='BioLabor-Lernapp/1.0'}; Write-Output $r.StatusCode } catch { if ($_.Exception.Response) { Write-Output ([int]$_.Exception.Response.StatusCode) } else { Write-Error $_; exit 1 } }`;
          const r = await this.lauf("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", befehl]);
          if (r.code !== 0) throw new Error((r.fehler || "PowerShell-Fehler").trim().slice(0, 300));
          status = parseInt(r.aus.trim().split(/\s+/).pop(), 10) || 0;
        }
      } finally {
        if (methode === "POST") Ablage.fs.rm(koerper, { force: true }).catch(() => {});
      }
      return { status, pfad: aus, temporaer: !ziel };
    },
    async text(url, optionen = {}) {
      const r = await this.hole(url, optionen);
      let text = "";
      try { text = await Ablage.fs.readFile(r.pfad, "utf8"); } catch (_) { text = ""; }
      if (r.temporaer) Ablage.fs.rm(r.pfad, { force: true }).catch(() => {});
      return { status: r.status, text };
    },
    async anfrage(a) {                       // für labor.py: {schluessel, url, methode, daten} → Antwort
      const cache = `.cache/netz/${streuwert(a.schluessel)}-${a.schluessel.length}.json`;
      const alt = await Ablage.lesenJSON(cache);
      if (alt && alt.schluessel === a.schluessel) return alt;
      try {
        const r = await this.hole(a.url, { methode: a.methode, daten: a.daten });
        let b64 = "";
        try { b64 = await Ablage.fs.readFile(r.pfad, "base64"); } catch (f) {
          Ablage.fs.rm(r.pfad, { force: true }).catch(() => {});
          if (/^EFBIG/.test(f.message || "")) return { schluessel: a.schluessel, fehler: "Die Antwort ist zu groß für die App." };
          if (!/^ENOENT/.test(f.message || "")) throw f;
        }
        Ablage.fs.rm(r.pfad, { force: true }).catch(() => {});
        const antwort = { schluessel: a.schluessel, status: r.status, b64 };
        if (r.status && r.status < 500) Ablage.schreibenJSON(cache, antwort).catch(() => {});
        return antwort;
      } catch (f) {
        return { schluessel: a.schluessel, fehler: f.message };
      }
    },
    async pyodideDatei(url) {
      await Promise.race([Z.desktopBereit, warte(30000)]);
      if (!this.kann()) throw new Error("Python-Dateien sind nicht erreichbar (keine Verbindung zu cdn.jsdelivr.net)");
      const name = url.slice(PYODIDE_URL.length).replace(/[^A-Za-z0-9._-]/g, "_");
      const rel = `.cache/pyodide-0.26.4/${name}`;
      const abs = Ablage.abs(rel);
      if (!(await Ablage.fs.exists(abs))) {
        await Ablage.fs.mkdir(Ablage.abs(".cache/pyodide-0.26.4"), { recursive: true });
        const r = await this.hole(url, { ziel: abs + ".teil" });
        if (r.status !== 200) throw new Error(`${name}: HTTP ${r.status}`);
        await Ablage.fs.rename(abs + ".teil", abs);
      }
      return this.lesenGross(abs);
    },
    async lesenGross(abs) {                  // readFile hat eine Größengrenze (EFBIG): dann in Stücken über curl file://
      try { return await Ablage.fs.readFile(abs); } catch (f) { if (!/^EFBIG/.test(f.message || "")) throw f; }
      const groesse = (await Ablage.fs.stat(abs)).size;
      const teil = 4 * 1024 * 1024;
      const bytes = new Uint8Array(groesse);
      const curl = Z.plattform === "win32" ? "curl.exe" : "curl";
      const quelle = "file:///" + encodeURI(abs.replace(/^\/+/, ""));
      for (let a = 0, i = 0; a < groesse; a += teil, i++) {
        const stueck = `${abs}.stk${i}`;
        const r = await this.lauf(curl, ["-s", "-r", `${a}-${Math.min(groesse, a + teil) - 1}`, "-o", Ablage.nativ(stueck), quelle]);
        if (r.code !== 0) throw new Error("Datei ließ sich nicht in Teilen lesen: " + (r.fehler || "curl " + r.code).trim().slice(0, 200));
        bytes.set(await Ablage.fs.readFile(stueck), a);
        Ablage.fs.rm(stueck, { force: true }).catch(() => {});
      }
      return bytes;
    },
    async fasta(acc) {
      const uniprot = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/.test(acc);
      const protein = /^[ANXYW]P_\d/.test(acc) || /^[A-Z]{3}\d{5}(\d{2})?(\.\d+)?$/.test(acc);
      const url = uniprot ? `https://rest.uniprot.org/uniprotkb/${encodeURIComponent(acc)}.fasta`
        : `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=${protein ? "protein" : "nuccore"}&id=${encodeURIComponent(acc)}&rettype=fasta&retmode=text`;
      const r = await this.text(url);
      if (r.status >= 400) throw new Error(`nicht gefunden (HTTP ${r.status})`);
      if (!r.text.trim().startsWith(">")) throw new Error("Antwort ist keine FASTA-Datei");
      return r.text.trim() + "\n";
    },
  };

  function sequenzArt(fasta) {
    const seq = fasta.split("\n").filter((z) => !z.startsWith(">")).join("").toUpperCase().replace(/[^A-Z*]/g, "");
    if (!seq) return null;
    const nt = (seq.match(/[ACGTUN]/g) || []).length / seq.length;
    return nt >= 0.9 ? "dna" : "protein";
  }

  // ================================================================ Projekte, Daten, Threads
  async function projektAnlegen(name, extra = {}) {
    const id = neueId("p");
    const p = { id, ordner: `${kurzname(name, 40)}_${id.slice(-6)}`, name, erstellt: jetzt(), geaendert: jetzt(),
      beschreibung: "", threads: [], chat: [], ...extra };
    Z.projekte.push(p);
    Z.daten[id] = {}; Z.threads[id] = {}; Z.geladen[id] = true;
    await projektSpeichern(p);
    return p;
  }

  function datenstand(pid) {
    const d = Z.daten[pid] || {};
    return streuwert(Object.keys(d).sort().map((k) => k + ":" + d[k].length + ":" + streuwert(d[k])).join("|"));
  }

  function freierPfad(pid, pfad, text) {
    const d = Z.daten[pid] || {};
    if (!(pfad in d) || d[pfad] === text) return pfad;
    const [ordner, name] = pfad.split("/");
    const punkt = name.includes(".") ? name.lastIndexOf(".") : name.length;   // "a.fasta" → "a_2.fasta", "a" → "a_2"
    for (let i = 2; i < 100; i++) {
      const neu = `${ordner}/${name.slice(0, punkt)}_${i}${name.slice(punkt)}`;
      if (!(neu in d) || d[neu] === text) return neu;
    }
    return pfad;
  }

  async function datenSchreiben(pid, pfad, text) {
    const p = projekt(pid);
    Z.daten[pid][pfad] = text;
    await Ablage.schreiben(`projekte/${p.ordner}/${pfad}`, text);
  }

  async function datenHinzufuegen(pid, dateien) {
    const p = projekt(pid);
    if (!p || !dateien.length) return;
    Z.arbeit = { pid, text: "Daten werden geprüft …" };
    renderProjektTeile(pid);
    try {
      const teile = JSON.parse(await Motor.rufe("pruefe_dateien", [JSON.stringify(dateien)]));
      const acc = [];
      let neu = 0;
      for (const t of teile) {
        if (t.art === "unbekannt") { meldung(`${t.name}: ${t.hinweis}`, "fehler"); continue; }
        if (t.art === "accessions") { acc.push(...t.eintraege); continue; }
        const pfad = ["dna", "protein"].includes(t.art) ? freierPfad(pid, t.pfad, t.text) : t.pfad;
        await datenSchreiben(pid, pfad, t.text);
        if (t.art === "liesmich" && !p.beschreibung) p.beschreibung = t.text.split("\n\n")[0].slice(0, 600);
        neu++;
      }
      if (acc.length) {
        const alt = Z.daten[pid]["daten/accessions.txt"] || "";
        const vorhanden = new Set(alt.split("\n").map((z) => z.split("#")[0].split("=")[0].trim().replace(/\.\d+$/, "")).filter(Boolean));
        const zeilen = acc.filter(([a]) => !vorhanden.has(a.replace(/\.\d+$/, ""))).map(([a, n]) => (n ? `${a} = ${n}` : a));
        if (zeilen.length) {
          await datenSchreiben(pid, "daten/accessions.txt", (alt.trim() ? alt.trim() + "\n" : "") + zeilen.join("\n") + "\n");
          neu++;
        }
      }
      p.geaendert = jetzt();
      await projektSpeichern(p);
      if (neu) await accessionsLaden(pid);
      await projektPruefen(pid, { automatisch: true });
    } catch (f) {
      meldung("Daten konnten nicht verarbeitet werden: " + f.message, "fehler");
    } finally {
      if (Z.arbeit?.pid === pid) Z.arbeit = null;
      renderProjektTeile(pid);
    }
  }

  function accessionListe(pid) {
    const text = (Z.daten[pid] || {})["daten/accessions.txt"] || "";
    return text.split("\n").map((z) => z.split("#")[0].trim()).filter(Boolean).map((z) => {
      const [a, ...rest] = z.split("=");
      return { acc: a.trim(), name: rest.join("=").trim() };
    });
  }
  function fehlendeAccessions(pid) {
    const d = Z.daten[pid] || {};
    return accessionListe(pid).filter((e) => !(`daten/${e.acc}.fasta` in d) && !(`proteine/${e.acc}.fasta` in d));
  }

  async function accessionsLaden(pid) {
    const fehlend = fehlendeAccessions(pid);
    if (!fehlend.length || !Netz.kann()) return;
    let i = 0, fehler = 0;
    for (const e of fehlend) {
      i++;
      Z.arbeit = { pid, text: `Lade von NCBI: ${e.acc} (${i} von ${fehlend.length}) …` };
      renderProjektTeile(pid);
      try {
        const fasta = await Netz.fasta(e.acc);
        const art = sequenzArt(fasta);
        await datenSchreiben(pid, `${art === "protein" ? "proteine" : "daten"}/${e.acc}.fasta`, fasta);
      } catch (f) {
        fehler++;
        meldung(`${e.acc} konnte nicht geladen werden: ${f.message}`, "fehler");
      }
      await warte(380);                      // NCBI erlaubt ohne Schlüssel etwa 3 Anfragen pro Sekunde
    }
    if (fehler < fehlend.length) meldung(`${fehlend.length - fehler} Sequenz(en) von NCBI geladen.`);
  }

  async function projektPruefen(pid, { automatisch = true } = {}) {
    const p = projekt(pid);
    await Motor.rufe("dateien_setzen", [pid, JSON.stringify(Z.daten[pid] || {})]);
    Z.profil[pid] = JSON.parse(await Motor.rufe("profil", [pid]));
    Z.plan[pid] = JSON.parse(await Motor.rufe("plane", [pid]));
    if (automatisch) {
      const stand = datenstand(pid);
      for (const t of threadsVon(pid)) {
        if (t.ergebnis && t.datenstand !== stand && !["wartet", "laeuft"].includes(t.status)) {
          t.status = "veraltet";
          einreihen(pid, t.id);
        }
      }
      for (const v of Z.plan[pid].vorschlaege) {
        if (threadsVon(pid).some((t) => t.typ === v.typ)) continue;
        const t = await threadAnlegen(pid, v.typ, { grund: v.grund });
        einreihen(pid, t.id);
      }
      p.geaendert = jetzt();
      await projektSpeichern(p);
    }
    render();
  }

  async function threadAnlegen(pid, typ, { grund = "", einstellungen = {}, titel = null } = {}) {
    const p = projekt(pid);
    const t = { id: neueId("t"), typ, titel: titel || TYP[typ].titel, grund, status: "wartet", erstellt: jetzt(),
      geaendert: jetzt(), einstellungen, ergebnis: null, einordnung: null, chat: [] };
    Z.threads[pid][t.id] = t;
    p.threads.push(t.id);
    await threadSpeichern(pid, t);
    await projektSpeichern(p);
    renderSeite();
    return t;
  }

  // ---------------------------------------------------------------- Warteschlange
  const Schlange = { liste: [], laeuft: null };
  function einreihen(pid, tid) {
    const t = threadVon(pid, tid);
    if (!t) return;
    if (Schlange.liste.some((e) => e.tid === tid)) return;
    if (Schlange.laeuft?.tid === tid) { Schlange.nochmal = tid; return; }
    if (t.status !== "veraltet") t.status = "wartet";
    Schlange.liste.push({ pid, tid });
    aktualisiere(pid, tid);
    abarbeiten();
  }
  async function abarbeiten() {
    if (Schlange.laeuft) return;
    while (Schlange.liste.length) {
      const e = Schlange.liste.shift();
      Schlange.laeuft = e;
      try { await threadRechnen(e.pid, e.tid); } catch (f) {
        const t = threadVon(e.pid, e.tid);
        if (t) { t.status = "fehler"; t.fehler = f.message; aktualisiere(e.pid, e.tid); }
      }
      Schlange.laeuft = null;
      if (Schlange.nochmal === e.tid) { Schlange.nochmal = null; einreihen(e.pid, e.tid); }
    }
  }

  // Python-Aufruf, der unterwegs Daten aus dem Netz braucht: Python meldet {status: "netz", anfrage},
  // die App holt die Daten und ruft erneut auf (höchstens 12 Anfragen je Lauf).
  async function rufeMitNetz(funktion, args, beiAnfrage) {
    let erg;
    for (let versuch = 0; versuch < 12; versuch++) {
      erg = JSON.parse(await Motor.rufe(funktion, args, { grafik: true }));
      if (erg.status !== "netz" || !Netz.kann()) break;
      beiAnfrage?.(erg.anfrage);
      await Motor.rufe("netz_eintragen", [JSON.stringify([await Netz.anfrage(erg.anfrage)])]);
    }
    return erg;
  }

  async function threadRechnen(pid, tid) {
    const t = threadVon(pid, tid);
    const p = projekt(pid);
    if (!t || !p) return;
    t.status = "laeuft"; t.fehler = null; t.hinweis = null;
    aktualisiere(pid, tid);
    await Motor.rufe("dateien_setzen", [pid, JSON.stringify(Z.daten[pid] || {})]);
    const erg = await rufeMitNetz("starte", [pid, t.typ, tid, JSON.stringify(t.einstellungen || {})], (anfrage) => {
      t.hinweis = "Lade " + anfrage.url.split("/")[2] + " …";
      aktualisiere(pid, tid);
    });
    t.geaendert = jetzt();
    t.datenstand = datenstand(pid);
    t.hinweis = null;
    if (erg.status === "fertig") {
      const dateien = erg.dateien || [];
      delete erg.dateien;
      t.ergebnis = { ...erg, zeit: jetzt(), dateien: dateien.map((d) => d.name) };
      t.status = "fertig";
      if (t.einordnung) t.einordnung = { ...t.einordnung, veraltet: true };
      if (Ablage.modus === "desktop") {
        const ordner = `projekte/${p.ordner}/ergebnisse/${t.id}`;
        await Ablage.loeschen(ordner);
        for (const d of dateien) {
          if (d.text !== undefined) await Ablage.schreiben(`${ordner}/${d.name}`, d.text);
          else if (d.b64) await Ablage.schreiben(`${ordner}/${d.name}`, d.b64, "base64");
        }
      }
    } else if (erg.status === "netz") {
      t.status = "netz";
      t.hinweis = Netz.kann() ? "Es waren zu viele Anfragen ans Internet nötig." :
        "Diese Auswertung lädt Daten aus dem Internet (PDB, UniProt, AlphaFold). Das geht nur in der installierten App.";
    } else {
      t.status = "fehler";
      t.fehler = erg.fehler;
      t.spur = erg.spur;
    }
    await threadSpeichern(pid, t);
    p.geaendert = jetzt();
    await projektSpeichern(p);
    aktualisiere(pid, tid);
    if (t.status === "fertig" && KI.sample && Z.einst.kiAuto && Z.einst.kiFreigegeben) KI.einreihen(pid, tid);
  }

  // ================================================================ KI (Claude über "sample")
  const KI_REGELN = `Du bist der KI-Assistent in „BioLabor“, einer Lern-App für Bioinformatik. Die Person studiert Biotechnologie und lernt Bioinformatik als Hobby.
Wortwahl der Oberfläche: Was intern „Projekt“ heißt, nennt die App „Analyse“ (ein Datensatz mit Sequenzen); was intern „Analyse“ oder „Thread“ heißt, nennt die App „Auswertung“ (ein Reiter wie DNA-Vergleich oder Stammbaum). Benutze gegenüber der Person diese Wörter.
So antwortest du:
- Auf Deutsch, sachlich und präzise, mit korrekter Fachsprache. Erkläre Fachbegriffe beim ersten Auftreten in einem Halbsatz.
- Trenne erkennbar: was die Ergebnisse direkt zeigen; gesichertes Lehrbuchwissen; deine Herleitungen oder Annahmen; Unsicherheiten und Grenzen der Methode.
- Nenne Zahlen nur, wenn sie in den Ergebnissen stehen oder gesichert sind. Sonst gib einen typischen Bereich mit Annahmen an und markiere ihn als unsicher.
- Erfinde keine Quellen, Studien, Zitate, Datenbankeinträge oder Genfunktionen. Bei Literatur: beschreibe, wonach man suchen sollte.
- Keine Diagnosen oder Gesundheitsempfehlungen für echte Personen; Krankheitsvarianten nur im Lern- und Forschungskontext.
- Wenn die Ergebnisse eine Frage nicht beantworten, sag das und nenne die Auswertung der App, die helfen würde (Übersicht & ORFs, DNA-Vergleich, Mutationen, Proteine, 3D-Struktur, Stammbaum).
- Form: kurze Absätze, Listen wo sinnvoll, Markdown (fett, Listen, \`Code\`) ist erlaubt, keine Tabellen. Meist unter 250 Wörtern, außer die Person möchte mehr.`;

  const AUFTRAG_EINORDNUNG = `AUFGABE: Ordne dieses Ergebnis für die Person ein. Gliedere mit fetten Zwischenzeilen:
**Kurz gesagt** (2–3 Sätze), **Was die Zahlen zeigen** (die 3–5 wichtigsten Werte und was sie bedeuten), **Biologische Einordnung** (kennzeichne, was gesichert ist und was Interpretation), **Grenzen** (Methode und Datenlage), **Nächster Schritt** (1–2 konkrete Vorschläge, gern mit Analysen der App). Höchstens 320 Wörter.`;

  const KI = {
    sample: null, bekannt: false, schlange: [], laeuft: false, pauseBis: 0,
    kann() { return !!this.sample; },
    /* Kann diese Ansicht der KI Bilder schicken? (Handschrift bewerten) */
    async kannBilder() {
      if (!this.sample?.limits) return false;
      try { return !!(await this.sample.limits())?.images; } catch (_) { return false; }
    },
    async frage(eingabe, { onText, signal, tools, images, modelTier } = {}) {
      const opts = { modelTier: modelTier || Z.einst.kiStufe || "default", cache: false };
      if (onText) opts.onText = onText;
      if (signal) opts.signal = signal;
      if (tools) opts.tools = tools;
      if (images?.length) opts.images = images;
      try {
        const r = await this.sample(eingabe, opts);
        if (!Z.einst.kiFreigegeben) { Z.einst.kiFreigegeben = true; einstSpeichern(); }
        return r.text + (r.truncated ? "\n\n*(Antwort wurde gekürzt.)*" : "");
      } catch (f) {
        if (signal?.aborted || f?.name === "AbortError" || f?.code === "aborted" || f?.code === "cancelled") throw new Error("abgebrochen");
        if (f?.code === "images_unavailable") throw new Error("Diese Ansicht kann der KI keine Bilder schicken.");
        if (f?.code === "image_rejected") throw new Error("Das Bild der Handschrift wurde nicht angenommen (zu groß oder nicht lesbar).");
        if (f?.code === "not_granted") { this.sample = null; renderHaupt(); throw new Error("Die KI ist für diese App nicht freigegeben."); }
        if (f?.code === "rate_limited") { this.pauseBis = Date.now() + 60000; throw new Error("Gerade zu viele KI-Anfragen. Bitte in einer Minute noch einmal."); }
        throw new Error(f?.message || String(f));
      }
    },
    einreihen(pid, tid) {
      if (this.schlange.some((e) => e.tid === tid)) return;
      this.schlange.push({ pid, tid });
      this.weiter();
    },
    async weiter() {
      if (this.laeuft) return;
      this.laeuft = true;
      while (this.schlange.length) {
        if (Date.now() < this.pauseBis) break;
        const e = this.schlange.shift();
        const t = threadVon(e.pid, e.tid);
        if (t && t.status === "fertig" && (!t.einordnung || t.einordnung.veraltet)) {
          await einordnen(e.pid, e.tid).catch(() => {});
        }
      }
      this.laeuft = false;
    },
  };

  function projektKontext(pid) {
    const p = projekt(pid);
    const pr = Z.profil[pid] || {};
    const dna = pr.dna || [], prot = pr.proteine || [];
    const z = [`PROJEKT: ${p.name}`];
    const beschreibung = p.beschreibung || pr.liesmich;
    if (beschreibung) z.push("BESCHREIBUNG: " + kuerze(beschreibung, 2200));
    z.push(`DATEN: ${dna.length} DNA-/RNA-Sequenz(en)` + (dna.length ? ": " + dna.slice(0, 30).map((x) => `${x.name} (${x.laenge} bp, GC ${x.gc} %)`).join("; ") : ""));
    if (prot.length) z.push(`PROTEINSEQUENZEN: ` + prot.slice(0, 30).map((x) => `${x.name} (${x.laenge} AS)`).join("; "));
    if (pr.rezept) z.push(`MUTATIONS-REZEPT: Basis ${pr.rezept.basis || "?"}, ${pr.rezept.anzahl} Varianten (${(pr.rezept.namen || []).join(", ")})`);
    if (pr.einstellungen && Object.keys(pr.einstellungen).length) z.push("PROJEKT-EINSTELLUNGEN: " + JSON.stringify(pr.einstellungen));
    return z.join("\n");
  }
  function berichtKuerzen(text, n = 15000) {
    text = String(text || "");
    if (text.length <= n) return text;
    return text.slice(0, 2600) + "\n[… Mitte gekürzt …]\n" + text.slice(-(n - 2700));
  }
  function threadKontext(pid, t) {
    const z = [projektKontext(pid), "", `ANALYSE: ${t.titel}`, `METHODE: ${TYP[t.typ].methode}`];
    if (t.einstellungen && Object.keys(t.einstellungen).length) z.push("GEÄNDERTE EINSTELLUNGEN: " + JSON.stringify(t.einstellungen));
    if (t.ergebnis?.kennzahlen?.length) z.push("KENNZAHLEN: " + t.ergebnis.kennzahlen.map((k) => `${k.name} ${k.wert}`).join(", "));
    z.push("", "ERGEBNIS (Textbericht der App):", berichtKuerzen(t.ergebnis?.text));
    return z.join("\n");
  }

  async function einordnen(pid, tid) {
    const t = threadVon(pid, tid);
    if (!t?.ergebnis || !KI.kann() || t.laufendeKi) return;
    const ctrl = new AbortController();
    t.laufendeKi = ctrl;
    t.einordnung = { text: "", zeit: jetzt(), laeuft: true };
    renderKi(pid, tid);
    try {
      const text = await KI.frage(`${KI_REGELN}\n\n${threadKontext(pid, t)}\n\n${AUFTRAG_EINORDNUNG}`, {
        signal: ctrl.signal,
        onText: ({ text }) => { t.einordnung.text = text; kiStrom(tid, "einordnung", text); },
      });
      t.einordnung = { text, zeit: jetzt() };
    } catch (f) {
      t.einordnung = null;
      if (f.message !== "abgebrochen") meldung("KI: " + f.message, "fehler");
    } finally {
      t.laufendeKi = null;
      await threadSpeichern(pid, t);
      renderKi(pid, tid);
    }
  }

  function chatNachrichten(kontext, verlauf) {
    const liste = verlauf.filter((m) => m.text && !m.laeuft).slice(-12);
    while (liste.length && liste[0].rolle !== "du") liste.shift();
    return liste.map((m, i) => ({
      role: m.rolle === "du" ? "user" : "assistant",
      content: i === 0 ? `${KI_REGELN}\n\n${kontext}\n\nFRAGE: ${m.text}` : m.text,
    }));
  }

  async function threadChat(pid, tid, frage, zusatz = "") {
    const t = threadVon(pid, tid);
    if (!t || !KI.kann() || t.laufendeKi) return;
    t.chat.push({ rolle: "du", text: frage, zeit: jetzt() });
    const antwort = { rolle: "ki", text: "", zeit: jetzt(), laeuft: true };
    t.chat.push(antwort);
    const ctrl = new AbortController();
    t.laufendeKi = ctrl;
    renderKi(pid, tid);
    let kontext = t.ergebnis ? threadKontext(pid, t) : projektKontext(pid) + `\n\nANALYSE: ${t.titel} (noch kein Ergebnis, Status: ${STATUS_TEXT[t.status] || t.status})`;
    if (t.einordnung?.text) kontext += "\n\nDEINE EINORDNUNG DAZU (schon gezeigt):\n" + t.einordnung.text;
    if (zusatz) kontext += "\n\nDIE FRAGE BEZIEHT SICH AUF DIESES DIAGRAMM:\n" + zusatz;
    try {
      antwort.text = await KI.frage(chatNachrichten(kontext, t.chat), {
        signal: ctrl.signal,
        onText: ({ text }) => { antwort.text = text; kiStrom(tid, "letzte", text); },
      });
    } catch (f) {
      antwort.text = f.message === "abgebrochen" ? "*(abgebrochen)*" : `*KI-Fehler: ${f.message}*`;
    } finally {
      delete antwort.laeuft;
      t.laufendeKi = null;
      await threadSpeichern(pid, t);
      renderKi(pid, tid);
    }
  }

  function projektWerkzeuge(pid) {
    return [
      { name: "analysen_auflisten", description: "Listet die Analysen (Threads) dieses Projekts mit Status und Kennzahlen.",
        inputSchema: { type: "object", properties: {} },
        execute: () => threadsVon(pid).map((t) => ({ id: t.id, typ: t.typ, titel: t.titel, status: t.status,
          kennzahlen: (t.ergebnis?.kennzahlen || []).map((k) => `${k.name}: ${k.wert}`).join(", ") })) },
      { name: "ergebnis_lesen", description: "Liest den Textbericht einer Analyse dieses Projekts (gekürzt). analyse = Thread-ID oder Typ (uebersicht, alignment, varianten, protein, struktur, stammbaum).",
        inputSchema: { type: "object", properties: { analyse: { type: "string" } }, required: ["analyse"] },
        execute: ({ analyse }) => {
          const t = threadsVon(pid).find((x) => x.id === analyse) || threadsVon(pid).filter((x) => x.typ === analyse).pop();
          if (!t) throw new Error("Keine solche Auswertung in dieser Analyse.");
          if (!t.ergebnis) return { status: t.status, hinweis: t.hinweis || t.fehler || "noch kein Ergebnis" };
          return { titel: t.titel, status: t.status, text: berichtKuerzen(t.ergebnis.text, 7000) };
        } },
      { name: "analyse_zeigen", description: "Zeigt der Person unter deiner Antwort einen Knopf, mit dem sie eine Analyse (Reiter) oder die Projekt-Übersicht öffnen kann. Nutze das, um sie Schritt für Schritt durch die Module zu führen. analyse = Thread-ID, Typ (uebersicht, alignment, varianten, protein, struktur, stammbaum) oder 'projekt' für die Übersicht mit den Daten.",
        inputSchema: { type: "object", properties: { analyse: { type: "string" } }, required: ["analyse"] },
        execute: ({ analyse }) => {
          if (analyse === "projekt") return { pid, titel: "Übersicht" };
          const t = threadsVon(pid).find((x) => x.id === analyse) || threadsVon(pid).filter((x) => x.typ === analyse).pop();
          if (!t) throw new Error("Keine solche Auswertung in dieser Analyse. Mit analyse_starten kannst du sie anlegen.");
          return { pid, tid: t.id, titel: t.titel, status: t.status };
        } },
      { name: "analyse_starten", description: "Startet eine neue Analyse in diesem Projekt (öffnet einen Thread). typ: uebersicht | alignment | varianten | protein | struktur | primer | stammbaum. einstellungen optional, z. B. {\"REFERENZ\": \"Name\"}, {\"AUSSENGRUPPE\": [\"Name\"]}, {\"STRUKTUR\": \"4HHB\"}, {\"UNIPROT\": \"P68871\"}, {\"ORF_MIN_AMINOSAEUREN\": 50}, {\"NUR_CDS\": true}. Nur starten, wenn die Person das möchte.",
        inputSchema: { type: "object", properties: { typ: { type: "string", enum: TYP_REIHE }, einstellungen: { type: "object" }, titel: { type: "string" } }, required: ["typ"] },
        execute: async ({ typ, einstellungen = {}, titel }) => {
          if (!TYP[typ]) throw new Error("Unbekannter Typ");
          const t = await threadAnlegen(pid, typ, { einstellungen, titel: titel ? kuerze(titel, 60) : null, grund: "Von der KI gestartet" });
          einreihen(pid, t.id);
          aktualisiere(pid, t.id);
          return { id: t.id, titel: t.titel, status: "gestartet" };
        } },
    ];
  }

  async function projektChat(pid, frage) {
    const p = projekt(pid);
    if (!p || !KI.kann() || p.laufendeKi) return;
    p.chat = p.chat || [];
    p.chat.push({ rolle: "du", text: frage, zeit: jetzt() });
    const antwort = { rolle: "ki", text: "", zeit: jetzt(), laeuft: true, werkzeuge: [], links: [] };
    p.chat.push(antwort);
    const ctrl = new AbortController();
    p.laufendeKi = ctrl;
    renderProjektChat(pid);
    const threads = threadsVon(pid).map((t) => `- ${t.titel} [${t.typ}, ${STATUS_TEXT[t.status] || t.status}]` +
      (t.ergebnis?.kennzahlen?.length ? ": " + t.ergebnis.kennzahlen.map((k) => `${k.name} ${k.wert}`).join(", ") : "") +
      (t.einordnung?.text ? `\n  Einordnung: ${kuerze(t.einordnung.text.replace(/\s+/g, " "), 500)}` : "")).join("\n");
    const kontext = `${projektKontext(pid)}\n\nANALYSEN IM PROJEKT:\n${threads || "(noch keine)"}\n\nDu bist der KI-Koordinator dieses Projekts. Die App zeigt oben Reiter: Übersicht (Daten und Module), je Analyse ein Reiter, und dich. Führe die Person durch Daten, Module und Analysen: sag, womit sie anfangen soll und warum, und biete mit analyse_zeigen die passende Analyse zum Öffnen an (höchstens drei pro Antwort). Du kannst Ergebnisse lesen und neue Analysen starten. Lies ein Ergebnis, bevor du Details daraus nennst.`;
    const werkzeuge = projektWerkzeuge(pid).map((w) => ({ ...w, execute: async (eingabe) => {
      if (w.name === "analyse_zeigen") {
        const r = w.execute(eingabe || {});
        if (!antwort.links.some((l) => l.tid === r.tid && l.titel === r.titel)) antwort.links.push({ pid: r.pid, tid: r.tid || null, titel: r.titel });
        renderProjektChat(pid);
        return { gezeigt: true, titel: r.titel, status: r.status };
      }
      antwort.werkzeuge.push(w.name === "analyse_starten" ? `Auswertung gestartet: ${TYP[eingabe?.typ]?.titel || eingabe?.typ}` :
        w.name === "ergebnis_lesen" ? `Ergebnis gelesen: ${eingabe?.analyse}` : "Auswertungen angesehen");
      renderProjektChat(pid);
      return w.execute(eingabe || {});
    } }));
    try {
      antwort.text = await KI.frage(chatNachrichten(kontext, p.chat), {
        signal: ctrl.signal, tools: werkzeuge,
        onText: ({ text }) => { antwort.text = text; projektChatStrom(pid, text); },
      });
    } catch (f) {
      antwort.text = f.message === "abgebrochen" ? "*(abgebrochen)*" : `*KI-Fehler: ${f.message}*`;
    } finally {
      delete antwort.laeuft;
      p.laufendeKi = null;
      await projektSpeichern({ ...p, laufendeKi: undefined });
      renderProjektChat(pid);
    }
  }

  // Markdown (nur Absätze, Listen, Überschriften, fett, kursiv, Code); der Text wird vorher maskiert.
  function md(roh) {
    const inline = (t) => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[\s(„])\*([^*\s][^*]*?)\*(?=[\s).,;:!?“]|$)/g, "$1<i>$2</i>");
    let html = "", liste = null, absatz = [], code = null;
    const absatzEnde = () => { if (absatz.length) { html += "<p>" + absatz.map(inline).join("<br>") + "</p>"; absatz = []; } };
    const listeEnde = () => { if (liste) { html += `</${liste}>`; liste = null; } };
    for (const z of String(roh || "").replace(/\r/g, "").split("\n")) {
      if (code !== null) {
        if (/^\s*```/.test(z)) { html += "<pre><code>" + esc(code.join("\n")) + "</code></pre>"; code = null; } else code.push(z);
        continue;
      }
      if (/^\s*```/.test(z)) { absatzEnde(); listeEnde(); code = []; continue; }
      const h = z.match(/^\s*#{1,6}\s+(.*)/);
      if (h) { absatzEnde(); listeEnde(); html += "<h4>" + inline(h[1]) + "</h4>"; continue; }
      const ul = z.match(/^\s*[-*•]\s+(.*)/), ol = z.match(/^\s*\d+[.)]\s+(.*)/);
      if (ul || ol) {
        absatzEnde();
        const art = ul ? "ul" : "ol";
        if (liste !== art) { listeEnde(); html += `<${art}>`; liste = art; }
        html += "<li>" + inline((ul || ol)[1]) + "</li>";
        continue;
      }
      if (!z.trim()) { absatzEnde(); listeEnde(); continue; }
      listeEnde();
      absatz.push(z);
    }
    if (code !== null) html += "<pre><code>" + esc(code.join("\n")) + "</code></pre>";
    absatzEnde(); listeEnde();
    return html;
  }

  // ================================================================ Bild: App-Icon

  function appIcon() { return Deko.appIcon(); }    // Pixel-Helix, siehe deko.js

  // ================================================================ Darstellung: Seitenleiste
  function render() { renderSeite(); renderHaupt(); }

  function renderSeite() {
    const a = Z.ansicht;
    const liste = [...Z.projekte].sort((x, y) => String(y.geaendert).localeCompare(String(x.geaendert)));
    $("#seite").innerHTML = `
      <div class="seite-oben">
        <div class="logo">${Deko.sprite("marke", 2, "logo-marke")}<span>BioLabor</span></div>
        <button class="knopf haupt" data-a="neues-projekt">${ICON.plus} Neue Analyse</button>
        <button class="such-knopf" id="such-knopf" type="button">${Deko.sprite("lupe", 2)}<span>Suchen</span><kbd>Strg K</kbd></button>
        <nav>
          <button class="nav ${a.art === "start" ? "an" : ""}" data-a="zeige" data-art="start">${Deko.sprite("haus", 2, "nav-pix")} Start</button>
          <button class="nav ${Arbeiten.istArbeiten(a) ? "an" : ""}" data-a="zeige" data-art="arbeiten">${Deko.sprite("feder", 2, "nav-pix")} Projekte</button>
          <button class="nav ${a.art === "beispiele" ? "an" : ""}" data-a="zeige" data-art="beispiele">${Deko.sprite("kolben", 2, "nav-pix")} Beispiele</button>
          <button class="nav ${Lernen.istLernen(a) ? "an" : ""}" data-a="zeige" data-art="lernen">${Deko.sprite("buch", 2, "nav-pix")} Lernen</button>
          <button class="nav ${Labore.istLabore(a) ? "an" : ""}" data-a="zeige" data-art="labore">${Deko.sprite("reihe", 2, "nav-pix")} Labore</button>
          <button class="nav ${Literatur.istLiteratur(a) ? "an" : ""}" data-a="zeige" data-art="literatur">${Deko.sprite("papier", 2, "nav-pix")} Literatur</button>
        </nav>
      </div>
      <div class="seite-liste">
        <div class="seite-titel">Analysen</div>
        ${liste.length ? liste.map(projektEintrag).join("") : '<div class="leer-klein">' + Deko.sprite("phage", 2, "wackelt") + '<p class="leise klein">Noch keine Analysen. Leg eine an oder öffne ein Beispiel.</p></div>'}
      </div>
      <div class="seite-unten">
        <div class="motor" id="motor"></div>
        <div class="leise">${Ablage.modus === "desktop" ? "Gespeichert in " + esc(Ablage.basis.split("/").slice(-2).join("/")) : "Nur für diese Sitzung"}</div>
        <div class="unten-zeile"><button class="nav ${a.art === "einstellungen" ? "an" : ""}" data-a="zeige" data-art="einstellungen">${ICON.einstellungen} Einstellungen</button>
          <button class="modus-knopf" id="modus-knopf" data-a="modus"></button></div>
      </div>`;
    renderMotor();
    modusAnwenden();
  }

  function projektEintrag(p) {
    const offen = Z.ansicht.pid === p.id;
    const n = (p.threads || []).length;
    return `<button class="p-eintrag ${offen ? "an" : ""}" data-a="projekt" data-pid="${esc(p.id)}">
      ${ICON.ordner}<span>${esc(p.name)}</span>${n ? `<small class="leise">${n}</small>` : ""}</button>`;
  }

  function renderMotor() {
    const el = $("#motor");
    if (!el) return;
    if (Motor.fehler) {
      el.innerHTML = `<div class="motor-zeile">${Deko.sprite("phageTraurig", 2)}<b>Python fehlt</b></div>
        <div class="leise">${esc(kuerze(Motor.fehler, 160))}</div>
        <button class="knopf mini" data-a="motor-neu">${ICON.neu} Erneut versuchen</button>`;
      return;
    }
    const anteil = [6, 30, 62, 85, 100][Math.min(4, Motor.stufe)];
    const fertig = Motor.stufe >= 4;
    el.innerHTML = `<div class="motor-zeile">${fertig ? '<i class="punkt fertig"></i>' : Deko.sprite("kolben", 2, "blubbert")}
      <span>${fertig ? "Python bereit" : esc(Motor.text)}</span></div>
      ${fertig ? "" : `<div class="balken"><i style="width:${anteil}%"></i></div>`}`;
  }

  // ================================================================ Darstellung: Hauptbereich
  function renderHaupt() {
    const a = Z.ansicht;
    const haupt = $("#haupt");
    const menue = `<button class="knopf menue-knopf" data-a="menue" aria-label="Menü">${ICON.menue}</button>`;
    if (["projekt", "thread", "koordinator"].includes(a.art) && a.pid) return renderProjektRahmen(a);
    if (Lernen.istLernen(a)) { haupt.innerHTML = menue + Lernen.ansicht(a); Lernen.nach(a); return; }
    if (Labore.istLabore(a)) { haupt.innerHTML = menue + Labore.ansicht(a); Labore.nach(a); Diagramme.zeichneAlle(haupt); Deko.reiterStrich($(".reiterleiste", haupt)); auftritt(haupt.lastElementChild); return; }
    if (Arbeiten.istArbeiten(a)) { haupt.innerHTML = menue + Arbeiten.ansicht(a); Arbeiten.nach(a); Deko.reiterStrich($(".reiterleiste", haupt)); if (a.art !== "dokument") auftritt(haupt.lastElementChild); return; }
    if (Literatur.istLiteratur(a)) { haupt.innerHTML = menue + Literatur.ansicht(a); Literatur.nach(a); Deko.reiterStrich($(".reiterleiste", haupt)); auftritt(haupt.lastElementChild); return; }
    let html = "";
    if (a.art === "beispiele") html = ansichtBeispiele();
    else if (a.art === "einstellungen") html = ansichtEinstellungen();
    else html = ansichtStart();
    haupt.innerHTML = menue + html;
    auftritt(haupt.lastElementChild);
    Deko.starte(haupt);
  }

  // kurze Einblende-Animation nur beim Wechsel der Ansicht, nicht bei jeder Aktualisierung
  function auftritt(el) {
    if (!el || document.body.dataset.wechsel === document.body.dataset.gezeigt) return;
    document.body.dataset.gezeigt = document.body.dataset.wechsel;
    el.classList.add("auftritt");
    Deko.zaehle(el);
  }

  // Projekt: Rahmen mit Reitern oben (Übersicht, Analysen, KI-Koordinator)
  function renderProjektRahmen(a) {
    const haupt = $("#haupt");
    const pid = a.pid;
    if (!projekt(pid)) { Z.ansicht = { art: "start" }; return render(); }
    let rahmen = $(".p-rahmen", haupt);
    if (!rahmen || rahmen.dataset.pid !== pid) {
      haupt.innerHTML = `<div class="p-rahmen" data-pid="${esc(pid)}"><div class="reiterleiste" id="reiter"></div><div id="p-inhalt"></div></div>`;
    }
    renderReiter();
    const inhalt = $("#p-inhalt");
    if (!Z.geladen[pid]) {
      inhalt.dataset.art = "laden";
      inhalt.innerHTML = `<div class="projekt"><div class="leer"><div class="dreh"></div><p>Analyse wird geöffnet …</p></div></div>`;
      projektOeffnenDaten(pid).then(() => { if (Z.ansicht.pid === pid) render(); });
      return;
    }
    if (a.art === "thread") return renderThread(pid, a.tid);
    if (a.art === "koordinator") return renderKoordinator(pid);
    inhalt.dataset.art = "projekt";
    inhalt.innerHTML = ansichtProjekt(pid);
    auftritt(inhalt.firstElementChild);
    nachProjektRender(pid);
  }

  function renderReiter() {
    const el = $("#reiter");
    const a = Z.ansicht;
    const p = projekt(a.pid);
    if (!el || !p) return;
    const pid = esc(p.id);
    const ts = threadsVon(p.id);
    el.innerHTML = `<button class="knopf still menue-knopf" data-a="menue" aria-label="Menü">${ICON.menue}</button>
      <div class="reiter" role="tablist" aria-label="Bereiche der Analyse">
        <button role="tab" class="reiter-knopf" aria-selected="${a.art === "projekt"}" data-a="projekt" data-pid="${pid}" title="Übersicht: ${esc(p.name)}">${ICON.start}<span class="r-titel">Übersicht</span></button>
        ${ts.map((t) => `<button role="tab" class="reiter-knopf" aria-selected="${a.art === "thread" && a.tid === t.id}" data-a="thread" data-pid="${pid}" data-tid="${esc(t.id)}" title="${esc(t.titel)} · ${esc(STATUS_TEXT[t.status] || t.status)}">
          <i class="punkt ${esc(t.status)}"></i><span class="r-titel">${esc(t.titel)}</span></button>`).join("")}
        <button class="reiter-plus" data-a="analyse-menue" data-pid="${pid}" aria-label="Auswertung hinzufügen" title="Auswertung hinzufügen">${ICON.plus}</button>
      </div>
      <button class="reiter-knopf koord-knopf" aria-selected="${a.art === "koordinator"}" data-a="koordinator" data-pid="${pid}">${Deko.sprite("funke", 2)}<span>KI-Koordinator</span></button>`;
    const sel = $('.reiter [aria-selected="true"]', el);
    if (sel) { const r = $(".reiter", el); const l = sel.offsetLeft, w = sel.offsetWidth;
      if (l < r.scrollLeft || l + w > r.scrollLeft + r.clientWidth) r.scrollLeft = Math.max(0, l - 40); }
    Deko.reiterStrich(el);
  }

  function hinweisBand() {
    if (Ablage.modus === "desktop") return "";
    const d = Z.desktop;
    if (d?.fs) {
      if (Z.rechte === "denied") return `<div class="hinweis-band"><p><b>Dateizugriff ist ausgeschaltet.</b> Ohne ihn speichert BioLabor nichts und kann keine Daten von NCBI oder der PDB laden.</p>
        <button class="knopf haupt" data-a="rechte-verwalten">Berechtigungen öffnen</button></div>`;
      return `<div class="hinweis-band"><p><b>Zugriff erlauben${Z.einst.fensterGesetzt || Ablage.mem.size ? " (nach einem Update nötig)" : ""}:</b> Erst dann siehst du deine gespeicherten Analysen und Projekte aus Dokumente/BioLabor. Bis dahin bleibt Neues nur in dieser Sitzung. BioLabor lädt damit auch Sequenzen und Strukturen mit curl (NCBI, PDB, UniProt).</p>
        <button class="knopf haupt" data-a="rechte">Zugriff erlauben</button></div>`;
    }
    if (Z.installZustand === "available") return `<div class="hinweis-band"><p><b>Als App installieren:</b> Dann bleiben deine Analysen gespeichert, und BioLabor lädt Daten von NCBI und 3D-Strukturen aus der PDB. Hier im Browser läuft alles nur für diese Sitzung.</p>
      <button class="knopf haupt" data-a="installieren">${ICON.hoch} Als App installieren</button></div>`;
    if (Z.installZustand === "installed") return `<div class="hinweis-band"><p><b>BioLabor ist installiert.</b> Öffne die App, damit Analysen gespeichert werden und NCBI-Daten laden.</p>
      <button class="knopf haupt" data-a="app-oeffnen">App öffnen</button></div>`;
    return `<div class="hinweis-band"><p>Hier im Browser läuft BioLabor nur für diese Sitzung. Analysen speichern und Daten von NCBI laden geht in der installierten App: in der Claude-Desktop-App über „Als App installieren“.</p></div>`;
  }

  function ansichtStart() {
    const letzte = [...Z.projekte].sort((x, y) => String(y.geaendert).localeCompare(String(x.geaendert))).slice(0, 6);
    return `<div class="start">
      ${hinweisBand()}
      <section class="held">
        <div class="held-text">
          <p class="vorzeile gruss">${Deko.gruss(Z.einst.name)}</p>
          <h1>Dein Labor für DNA und Proteine</h1>
          <p>Leg eine Analyse an und gib Sequenzen hinein. BioLabor erkennt, was in den Daten steckt, und öffnet die passenden Auswertungen. Die KI ordnet die Ergebnisse ein und erklärt sie auf Nachfrage.</p>
          <div class="knoepfe">
            <button class="knopf haupt" data-a="neues-projekt">${ICON.plus} Neue Analyse</button>
            <button class="knopf" data-a="zeige" data-art="beispiele">${ICON.beispiele} Beispiel öffnen</button>
            ${letzte[0] ? `<button class="knopf still weiter" data-a="projekt" data-pid="${esc(letzte[0].id)}">Weiter mit <b>${esc(kuerze(letzte[0].name, 40))}</b> →</button>` : ""}
          </div>
        </div>
      </section>
      <div class="helix-buehne">${Deko.helixBand()}</div>
      ${letzte.length ? `<h2 class="abschnitt">Zuletzt bearbeitet</h2><div class="karten">${letzte.map((p) => {
        const ts = threadsVon(p.id);
        return `<button class="karte" data-a="projekt" data-pid="${esc(p.id)}"><h3>${esc(p.name)}</h3>
          <p>${esc(p.beschreibung || "Eigene Analyse")}</p>
          <div class="fuss">${ts.length ? `<span class="marke">${ts.length} Auswertung${ts.length === 1 ? "" : "en"}</span>` : ""}<span class="marke">${esc(seit(p.geaendert))}</span></div></button>`;
      }).join("")}</div>` : ""}
      ${Deko.trenner()}
      <h2 class="abschnitt">So funktioniert es</h2>
      <div class="schritte">
        <div class="schritt"><div class="nr">01 ${Deko.sprite("schale", 2, "ecke")}</div><b>Daten hinzufügen</b><span class="leise">FASTA- oder GenBank-Dateien hineinziehen, Sequenzen einfügen oder NCBI-Nummern eintippen.</span></div>
        <div class="schritt"><div class="nr">02 ${Deko.sprite("lupe", 2, "ecke")}</div><b>Auswertungen öffnen sich</b><span class="leise">Je nach Daten: Übersicht und ORFs, DNA-Vergleich, Mutationen, Proteine, 3D-Struktur, Stammbaum.</span></div>
        <div class="schritt"><div class="nr">03 ${Deko.sprite("zelle", 2, "ecke")}</div><b>Die KI erklärt</b><span class="leise">Sie ordnet jedes Ergebnis ein, trennt Befund und Deutung und beantwortet deine Fragen.</span></div>
      </div></div>`;
  }

  function ansichtBeispiele() {
    if (!Z.beispiele) {
      beispieleLaden().then(() => { if (Z.ansicht.art === "beispiele") renderHaupt(); });
      return `<div class="seite-inhalt"><div class="leer"><div class="dreh"></div><p>Beispiele werden geladen …</p></div></div>`;
    }
    const f = Z.beispielFilter;
    const kategorien = [...new Set(Z.beispiele.map((b) => b.kategorie))];
    const suche = f.text.trim().toLowerCase();
    const liste = Z.beispiele.filter((b) => (!f.kat || b.kategorie === f.kat) &&
      (!suche || (b.titel + " " + b.text + " " + b.ordner).toLowerCase().includes(suche)));
    return `<div class="seite-inhalt">
      <div class="kopfzeile"><div><h1>Beispiele</h1><p class="leise" style="margin:6px 0 0">${Z.beispiele.length} fertige Analysen mit echten Daten. Öffnen legt eine Kopie als neue Analyse an.</p></div>
        <input class="feld suche" type="search" id="beispiel-suche" placeholder="Suchen, z. B. Prion, Virus, Insulin" value="${esc(f.text)}" aria-label="Beispiele durchsuchen"></div>
      <div class="kategorien"><button class="chip ${!f.kat ? "an" : ""}" data-a="kategorie" data-kat="">Alle</button>
        ${kategorien.map((k) => `<button class="chip ${f.kat === k ? "an" : ""}" data-a="kategorie" data-kat="${esc(k)}">${esc(k)}</button>`).join("")}</div>
      ${!Netz.kann() ? `<p class="leise klein">Die meisten Beispiele laden ihre Sequenzen von NCBI. Das geht in der installierten App; hier im Browser funktionieren die Beispiele 01, 02, 04, 05 und 06.</p>` : ""}
      <div class="karten" id="beispiel-karten">${liste.map((b) => `<button class="karte" data-a="beispiel" data-ordner="${esc(b.ordner)}">
        ${Deko.kategorie(b.kategorie)}<h3>${esc(b.titel)}</h3><p>${esc(b.text)}</p>
        <div class="fuss"><span class="marke">${esc(b.kategorie)}</span><span class="marke">${esc(b.sequenzen)}${/^\d+$/.test(b.sequenzen) ? " Seq." : ""}</span>
        ${b.netz ? `<span class="marke ${Netz.kann() ? "" : "warn"}">${ICON.netz.replace("<svg", '<svg width="12" height="12"')} NCBI</span>` : ""}</div></button>`).join("") ||
        '<div class="leer-klein">' + Deko.sprite("phageTraurig", 3) + '<p class="leise">Nichts gefunden. Versuch es mit einem anderen Wort.</p></div>'}</div></div>`;
  }

  async function beispieleLaden() {
    if (Z.beispiele) return;
    try {
      const r = await fetch("beispiele.json");
      Z.beispiele = await r.json();
    } catch (f) {
      Z.beispiele = [];
      meldung("Beispiele konnten nicht geladen werden: " + f.message, "fehler");
    }
  }

  function ansichtEinstellungen() {
    const e = Z.einst;
    return `<div class="seite-inhalt einstellungen"><div class="kopfzeile"><h1>Einstellungen</h1></div>
      <section><h2>Darstellung</h2>
        <label class="zeile">Dein Name <span class="leise">für die Begrüßung auf der Startseite, optional</span>
          <input class="feld" data-a="name" value="${esc(e.name || "")}" maxlength="40" autocomplete="off"></label>
        <label class="zeile" style="margin:0">Farbthema
          <select class="feld" data-a="farbe"><option value="studio" ${e.farbe !== "laborbuch" ? "selected" : ""}>Studio (Weiß/Schwarz, Orange)</option>
          <option value="laborbuch" ${e.farbe === "laborbuch" ? "selected" : ""}>Laborbuch (Karopapier, Petrol)</option></select></label>
        <p class="leise klein" style="margin:8px 0 0">Hell oder dunkel stellst du unten links um. Strg+K öffnet die Suche.</p>
      </section>
      <section><h2>Speicherort</h2>
        ${Ablage.modus === "desktop" ? `<p>Analysen liegen in <span class="mono">${esc(Ablage.nativ(Ablage.basis))}</span>. Jede Analyse ist ein Ordner mit <span class="mono">daten/</span>, den Analysen (<span class="mono">threads/</span>) und den Ergebnisdateien (<span class="mono">ergebnisse/</span>, z. B. CSV für Excel).</p>
          <button class="knopf" data-a="ordner-oeffnen">${ICON.ordner} Ordner öffnen</button>
          <p style="margin-top:14px">Schreibprojekte sind einzelne Dateien (<span class="mono">.biolabor</span>). Neue landen in <span class="mono">${esc(Ablage.nativ((Z.einst.arOrdner || Ablage.basis + "/Schreibprojekte").replace(/\\/g, "/")))}</span>; jedes Projekt kann mit „Speichern unter …“ an einen anderen Ort.</p>
          <button class="knopf" data-a="ar-standardordner">${ICON.ordner} Ordner für neue Projekte ändern …</button>`
          : `<p class="leise">In dieser Ansicht wird nichts gespeichert. In der installierten App liegen Analysen in Dokumente/BioLabor.</p>`}
      </section>
      <section><h2>KI-Assistent</h2>
        ${KI.kann() ? `<p class="leise">Die KI läuft über dein Claude-Konto. Sie bekommt die Ergebnisse als Text, keine Dateien von deinem Rechner.</p>
          <label class="schalter"><input type="checkbox" data-a="ki-auto" ${e.kiAuto ? "checked" : ""}> Neue Ergebnisse automatisch einordnen</label>
          <label class="zeile" style="margin-top:14px">Gründlichkeit
            <select class="feld" data-a="ki-stufe"><option value="quick" ${e.kiStufe === "quick" ? "selected" : ""}>Schnell</option>
            <option value="default" ${e.kiStufe === "default" ? "selected" : ""}>Standard</option>
            <option value="complex" ${e.kiStufe === "complex" ? "selected" : ""}>Gründlich (langsamer)</option></select></label>`
          : `<p class="leise">Die KI ist in dieser Ansicht nicht verfügbar.</p>`}
      </section>
      <section><h2>Rechenkern</h2>
        <p>Python ${esc(Motor.info?.python || "")} im Browser (Pyodide 0.26.4) mit numpy und matplotlib. Gerechnet wird mit denselben Modulen wie im Colab-Notebook: <span class="mono">werkzeuge.py</span>, <span class="mono">analyse.py</span>, <span class="mono">bericht.py</span>, <span class="mono">struktur.py</span>.</p>
        <p class="leise">Datenquellen: NCBI Nucleotide und Protein (E-utilities), RCSB PDB, AlphaFold DB und UniProt.</p>
        <button class="knopf" data-a="motor-neu">${ICON.neu} Python neu starten</button>
      </section></div>`;
  }

  // ---------------------------------------------------------------- Projekt
  function modul(id, titel, inhalt, extra = "") {
    const st = Z.einst.module?.[id] || {};
    return `<section class="modul ${st.weit ? "weit" : ""} ${st.zu ? "zu" : ""}" data-modul="${id}" aria-label="${esc(titel)}">
      <div class="modul-kopf"><button class="modul-titel" data-a="modul-zu" data-modul="${id}" aria-expanded="${!st.zu}"><span class="pfeil">${ICON.pfeil}</span><h2>${esc(titel)}</h2></button>
        <div class="aktionen">${extra}<button class="knopf still mini" data-a="modul-weit" data-modul="${id}" aria-label="${st.weit ? "Normale Breite" : "Volle Breite"}" title="${st.weit ? "Normale Breite" : "Volle Breite"}">${st.weit ? ICON.klein : ICON.gross}</button></div></div>
      <div class="modul-inhalt">${inhalt}</div></section>`;
  }

  function ansichtProjekt(pid) {
    const p = projekt(pid);
    const daten = modul("daten", "Daten", `<div class="datenzone" id="p-daten" data-pid="${esc(pid)}"></div>
        <input type="file" id="datei-wahl" multiple hidden accept=".fasta,.fa,.fna,.fas,.ffn,.faa,.txt,.gb,.gbk,.genbank,.embl,.seq,.json,.md">`,
      `<button class="knopf mini" data-a="datei-waehlen">${ICON.hoch} Dateien</button>
        <button class="knopf mini" data-a="einfuegen" data-pid="${esc(pid)}">${ICON.einfuegen} Einfügen</button>
        <button class="knopf mini" data-a="ncbi" data-pid="${esc(pid)}">${ICON.netz} NCBI</button>`);
    const analysen = modul("analysen", "Auswertungen", `<div id="p-threads"></div>`,
      `<button class="knopf mini" data-a="analyse-menue" data-pid="${esc(pid)}">${ICON.plus} Auswertung</button>`);
    const koord = modul("koordinator", "KI-Koordinator", `<div class="koord-modul" id="p-koord"></div>`);
    const reihe = threadsVon(pid).length ? [analysen, koord, daten] : [daten, koord, analysen];
    return `<div class="projekt">
      ${Ablage.modus === "desktop" ? "" : hinweisBand()}
      <div class="p-kopf"><div style="flex:1 1 420px">
          <h1 contenteditable="true" spellcheck="false" data-a="titel" data-pid="${esc(pid)}" title="Zum Umbenennen klicken">${esc(p.name)}</h1>
          <p class="p-meta" id="p-meta"></p><div class="seq-band" id="p-band" hidden></div></div>
        <div class="aktionen">
          <button class="knopf" data-a="gesamtbericht" data-pid="${esc(pid)}" ${Ablage.modus === "desktop" ? "" : "disabled title=\"nur in der installierten App\""}>${ICON.bericht} Gesamtbericht</button>
          ${Ablage.modus === "desktop" ? `<button class="knopf" data-a="projekt-ordner" data-pid="${esc(pid)}">${ICON.ordner} Ordner</button>` : ""}
          <button class="knopf still gefahr" data-a="projekt-loeschen" data-pid="${esc(pid)}" aria-label="Analyse löschen">${ICON.muell}</button>
        </div></div>
      ${p.beschreibung ? `<p class="leise" style="max-width:75ch;margin:12px 0 0">${esc(kuerze(p.beschreibung, 420))}</p>` : ""}
      ${Deko.trenner()}
      <div class="module" id="module">${reihe.join("")}</div></div>`;
  }

  function renderKoordModul(pid) {
    const el = $("#p-koord");
    if (!el) return;
    const p = projekt(pid);
    if (!KI.kann()) {
      el.innerHTML = `<p class="leise klein" style="margin:0">Die KI ist in dieser Ansicht nicht verfügbar. Die Auswertungen funktionieren trotzdem.</p>`;
      return;
    }
    const letzte = [...(p.chat || [])].reverse().find((m) => m.rolle === "ki" && m.text && !m.laeuft);
    el.innerHTML = (letzte
      ? `<div class="leise klein" style="margin-bottom:4px">Zuletzt</div><div class="text">${md(kuerze(letzte.text, 420))}</div>`
      : `<p class="klein" style="margin:0">Der Koordinator kennt alle Daten und Auswertungen dieser Analyse. Er führt dich durch die Ergebnisse, erklärt Zusammenhänge und startet auf Wunsch neue Auswertungen.</p>`) +
      `<div class="chips">${["Wo fange ich an?", "Führe mich durch die Ergebnisse"].map((c) =>
        `<button class="chip" data-a="p-frage" data-pid="${esc(pid)}" data-text="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <button class="knopf haupt" data-a="koordinator" data-pid="${esc(pid)}">${ICON.ki} Koordinator öffnen</button>`;
  }

  function nachProjektRender(pid) {
    renderProjektTeile(pid);
  }

  function renderProjektTeile(pid) {
    if (Z.ansicht.art !== "projekt" || Z.ansicht.pid !== pid) { renderSeite(); return; }
    const p = projekt(pid);
    const daten = $("#p-daten");
    if (!daten || !p) return;
    const pr = Z.profil[pid];
    const d = Z.daten[pid] || {};
    const meta = $("#p-meta");
    if (meta) {
      const teile = [`Angelegt ${seit(p.erstellt)}`];
      if (pr) teile.push(`${pr.dna.length} DNA-Sequenz(en)`, ...(pr.proteine.length ? [`${pr.proteine.length} Protein(e)`] : []));
      meta.textContent = teile.join(" · ");
    }
    Deko.sequenzBand($("#p-band"), Object.values(d));
    const dateien = Object.keys(d).filter((k) => !k.endsWith("/accessions.txt")).sort();
    const acc = accessionListe(pid);
    const fehlend = fehlendeAccessions(pid);
    let h = "";
    if (dateien.length || acc.length) {
      h += `<div class="datei-liste">`;
      for (const pfad of dateien) {
        const name = pfad.split("/")[1];
        const info = dateiInfo(pid, pfad);
        h += `<div class="datei"><div class="datei-icon" style="color:${info.farbe}">${info.icon}</div>
          <div><div class="name">${esc(info.titel || name)}</div><div class="info">${esc(info.text)}</div></div>
          <span class="marke ${info.marke}">${esc(info.art)}</span>
          <button class="knopf still mini" data-a="datei-loeschen" data-pid="${esc(pid)}" data-pfad="${esc(pfad)}" aria-label="${esc(name)} entfernen">${ICON.zu}</button></div>`;
      }
      if (acc.length) {
        h += `<div class="datei"><div class="datei-icon" style="color:var(--c)">${ICON.netz}</div>
          <div><div class="name">NCBI-Nummern (${acc.length})</div><div class="info">${esc(acc.map((e) => e.name ? `${e.name} (${e.acc})` : e.acc).join(", "))}</div></div>
          <span class="marke ${fehlend.length ? "warn" : ""}">${fehlend.length ? `${fehlend.length} fehlen` : "geladen"}</span>
          <button class="knopf still mini" data-a="datei-loeschen" data-pid="${esc(pid)}" data-pfad="daten/accessions.txt" aria-label="NCBI-Liste entfernen">${ICON.zu}</button></div>`;
      }
      h += `</div>`;
      if (fehlend.length) {
        h += `<p class="klein" style="margin:0 0 10px">${Netz.kann()
          ? `${fehlend.length} Sequenz(en) fehlen noch. <button class="knopf mini" data-a="ncbi-laden" data-pid="${esc(pid)}">${ICON.netz} Jetzt laden</button>`
          : `<span class="marke warn">${fehlend.length} Sequenz(en) fehlen</span> Sie werden in der installierten App automatisch von NCBI geladen.`}</p>`;
      }
      h += `<div class="zone-knoepfe" style="justify-content:flex-start"><span class="leise klein">Weitere Dateien hierher ziehen oder</span>
        <button class="knopf mini" data-a="datei-waehlen">${ICON.hoch} Dateien wählen</button></div>`;
    } else {
      h += `<div class="zone-leer">${Deko.sprite("schale", 4)}
        <b>Dateien hierher ziehen</b>
        <span class="leise klein">FASTA, GenBank, EMBL oder reine Sequenz · Listen von NCBI-Nummern · varianten.txt · einstellungen.json</span>
        <div class="zone-knoepfe"><button class="knopf haupt" data-a="datei-waehlen">${ICON.hoch} Dateien wählen</button>
        <button class="knopf" data-a="einfuegen" data-pid="${esc(pid)}">${ICON.einfuegen} Sequenz einfügen</button>
        <button class="knopf" data-a="ncbi" data-pid="${esc(pid)}">${ICON.netz} NCBI-Nummern</button></div></div>`;
    }
    if (Z.arbeit?.pid === pid) h += `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div>${esc(Z.arbeit.text)}</div>`;
    else if (Z.plan[pid]?.vorschlaege?.length) {
      const punkte = `<ul>${Z.plan[pid].vorschlaege.map((v) =>
        `<li><b>${esc(v.titel)}</b>: ${esc(v.grund)}${v.netz && !Netz.kann() ? " (braucht die installierte App)" : ""}</li>`).join("")}</ul>`;
      h += threadsVon(pid).length
        ? `<details class="plan"><summary><b>Erkannt:</b> ${esc(planSatz(pid, true))}</summary>${punkte}</details>`
        : `<div class="plan"><b>Erkannt:</b> ${esc(planSatz(pid))}${punkte}</div>`;
    }
    daten.innerHTML = h;

    const m = $("#module");
    const soll = threadsVon(pid).length ? ["analysen", "koordinator", "daten"] : ["daten", "koordinator", "analysen"];
    if (m && [...m.children].map((x) => x.dataset.modul).join() !== soll.join()) soll.forEach((id) => m.appendChild($(`[data-modul=${id}]`, m)));
    renderKoordModul(pid);
    renderReiter();
    const raster = $("#p-threads");
    const ts = threadsVon(pid);
    raster.innerHTML = ts.length ? `<div class="thread-raster">${ts.map(threadKarte).join("")}</div>`
      : `<div class="leer-klein">${Deko.sprite("phage", 2)}<p class="leise">${dateien.length ? "Noch keine Auswertungen. Mit „Auswertung“ kannst du eine starten." : "Sobald Daten da sind, öffnen sich hier die passenden Auswertungen."}</p></div>`;
    Deko.statusWechsel(raster);
    renderSeite();
  }

  function planSatz(pid, kurz = false) {
    const pl = Z.plan[pid];
    const teile = [];
    if (pl.anzahl_dna) teile.push(`${pl.anzahl_dna} DNA-Sequenz(en)`);
    if (pl.anzahl_proteine) teile.push(`${pl.anzahl_proteine} Proteinsequenz(en)`);
    return (teile.join(" und ") || "keine Sequenzen") + (kurz ? ". Warum diese Auswertungen?" : ". Passende Auswertungen:");
  }

  function dateiInfo(pid, pfad) {
    const text = Z.daten[pid][pfad];
    const name = pfad.split("/")[1];
    if (pfad.startsWith("proteine/") || pfad.endsWith(".fasta") || pfad.endsWith(".fa") || pfad.startsWith("daten/") && /\.(fas|fna|ffn|faa|txt)$/.test(name) && text.startsWith(">")) {
      const kopf = text.split("\n").filter((z) => z.startsWith(">"));
      const laenge = text.split("\n").filter((z) => !z.startsWith(">")).join("").replace(/\s/g, "").length;
      const protein = pfad.startsWith("proteine/");
      const acc = accessionListe(pid).find((e) => name === e.acc + ".fasta");
      return { icon: protein ? ICON.protein : ICON.dna, farbe: protein ? "var(--c)" : "var(--gruen)", art: protein ? "Protein" : "DNA",
        marke: protein ? "protein" : "dna", titel: acc?.name ? `${acc.name} (${acc.acc})` : name,
        text: `${kopf.length} Sequenz${kopf.length === 1 ? "" : "en"} · ${zahl(laenge)} ${protein ? "AS" : "Basen"}` + (kopf[0] ? " · " + kopf[0].slice(1, 80) : "") };
    }
    if (name === "varianten.txt") {
      const pr = Z.profil[pid]?.rezept;
      return { icon: ICON.varianten, farbe: "var(--g)", art: "Rezept", marke: "", titel: "Mutations-Rezept (varianten.txt)",
        text: pr ? `${pr.anzahl} Varianten auf Basis ${pr.basis || "?"}: ${(pr.namen || []).join(", ")}` : "bekannte Mutationen in HGVS-Schreibweise" };
    }
    if (name === "einstellungen.json") {
      let werte = {};
      try { werte = JSON.parse(text); } catch (_) { /* leer */ }
      return { icon: ICON.regler, farbe: "var(--leise)", art: "Einstellungen", marke: "", titel: "Einstellungen (einstellungen.json)",
        text: Object.entries(werte).map(([k, v]) => `${k} = ${Array.isArray(v) ? v.join(", ") : v}`).join(" · ") };
    }
    if (name === "LIESMICH.md") return { icon: ICON.bericht, farbe: "var(--leise)", art: "Text", marke: "", titel: "Beschreibung (LIESMICH.md)", text: kuerze(text.replace(/\s+/g, " "), 140) };
    return { icon: ICON.datei, farbe: "var(--leise)", art: "Datei", marke: "", titel: name, text: `${zahl(text.length)} Zeichen` };
  }

  function threadKarte(t) {
    const zahlen = (t.ergebnis?.kennzahlen || []).slice(0, 3);
    return `<button class="t-karte" data-a="thread" data-pid="${esc(Z.ansicht.pid)}" data-tid="${esc(t.id)}">
      <div class="oben"><div class="t-icon">${TYP[t.typ].icon}</div><div><h3>${esc(t.titel)}</h3>
        <div class="t-status"><i class="punkt ${esc(t.status)}"></i>${esc(t.hinweis && t.status === "laeuft" ? t.hinweis : STATUS_TEXT[t.status] || t.status)}${t.geaendert && t.status === "fertig" ? " · " + esc(seit(t.geaendert)) : ""}</div></div></div>
      ${zahlen.length && t.ergebnis ? `<div class="zahlen">${zahlen.map((k) => `<div><b>${esc(k.wert)}</b><span>${esc(k.name)}</span></div>`).join("")}</div>`
        : `<p class="grund">${esc(t.status === "fehler" ? kuerze(t.fehler || "", 120) : t.status === "netz" ? t.hinweis || "" : t.grund || "")}</p>`}
    </button>`;
  }

  function nachrichtHtml(m, id = "") {
    if (m.rolle === "du") return `<div class="nachricht du"><div class="text">${esc(m.text)}</div></div>`;
    const werkzeuge = (m.werkzeuge || []).map((w) => `<div class="werkzeug">${ICON.regler.replace("<svg", '<svg width="13" height="13"')} ${esc(w)}</div>`).join("");
    const links = (m.links || []).filter((l) => !l.tid || threadVon(l.pid, l.tid)).map((l) =>
      `<button class="chip" data-a="${l.tid ? "thread" : "projekt"}" data-pid="${esc(l.pid)}" ${l.tid ? `data-tid="${esc(l.tid)}"` : ""}>${ICON.weg} ${esc(l.titel)} öffnen</button>`).join("");
    return `<div class="nachricht ki"><div class="wer">${esc(m.wer || "KI-Koordinator")}</div>${werkzeuge}<div class="text ${m.laeuft ? "tippen" : ""}" ${id ? `id="${id}"` : ""}>${m.text ? md(m.text) : ""}</div>${links ? `<div class="links">${links}</div>` : ""}</div>`;
  }

  function renderProjektChat(pid) {
    const el = $("#p-chat-verlauf");
    if (!el || Z.ansicht.pid !== pid) return;
    const p = projekt(pid);
    const chat = p.chat || [];
    el.innerHTML = chat.length ? chat.map((m, i) => nachrichtHtml(m, i === chat.length - 1 ? "p-letzte" : "")).join("")
      : `<div class="koord-leer">${Deko.sprite("mikroskop", 3)}Frag zum Beispiel, womit du anfangen sollst. Der Koordinator liest die Ergebnisse und zeigt dir, welche Auswertung du als Nächstes öffnen kannst.</div>`;
    el.scrollTop = el.scrollHeight;
    const knopf = $("form[data-a=p-chat] button[type=submit]");
    if (knopf) {
      knopf.innerHTML = p.laufendeKi ? ICON.stopp : ICON.senden;
      knopf.setAttribute("aria-label", p.laufendeKi ? "Anhalten" : "Senden");
    }
  }
  function projektChatStrom(pid, text) {
    const el = $("#p-letzte");
    if (el && Z.ansicht.pid === pid) { el.innerHTML = md(text); const v = $("#p-chat-verlauf"); v.scrollTop = v.scrollHeight; }
  }

  // ---------------------------------------------------------------- Thread
  function renderThread(pid, tid) {
    const inhalt = $("#p-inhalt");
    const t = threadVon(pid, tid);
    if (!t) { Z.ansicht = { art: "projekt", pid }; return render(); }
    let huelle = $(".t-ansicht", inhalt);
    if (!huelle || huelle.dataset.tid !== tid) {
      inhalt.dataset.art = "thread";
      inhalt.innerHTML = `<div class="t-ansicht ${Z.einst.kiZu ? "ki-zu" : ""}" data-tid="${esc(tid)}">
        <div class="t-inhalt"><div id="t-kopf"></div><div id="t-ergebnis"></div></div>
        <div class="griff" data-var="--k" data-seite="rechts" data-min="300" data-max="680" role="separator" aria-orientation="vertical" aria-label="Breite der KI-Spalte" tabindex="0" title="Ziehen ändert die Breite, Doppelklick setzt sie zurück"></div>
        <aside class="ki-leiste" id="ki-leiste" aria-label="KI-Assistent">
          <div class="ki-kopf"><b>${ICON.ki} KI zu dieser Auswertung</b><div class="aktionen">
            <button class="knopf still mini" data-a="koordinator" data-pid="${esc(pid)}" title="Zum KI-Koordinator dieser Analyse">Koordinator</button>
            <button class="knopf still mini" data-a="ki-zu" aria-label="KI-Spalte einklappen" title="Einklappen">${ICON.zu}</button></div></div>
          <div class="ki-verlauf" id="ki-verlauf"></div>
          <div class="ki-fuss">${KI.kann() ? `<div class="chips">${["Was bedeutet das Ergebnis?", "Wie sicher ist das?", "Erkläre die Methode", "Was als Nächstes?"].map((c) =>
            `<button class="chip" data-a="t-frage" data-text="${esc(c)}">${esc(c)}</button>`).join("")}</div>
            <form class="eingabe" data-a="t-chat"><textarea rows="1" id="t-eingabe" placeholder="Frage zu diesem Ergebnis …" aria-label="Frage an die KI"></textarea>
            <button class="knopf haupt" type="submit" aria-label="Senden">${ICON.senden}</button></form>` : ""}</div>
        </aside>
        <button class="ki-knopf-schwebend maskottchen" data-a="ki-auf" title="Die KI fragen">${Deko.sprite("phage", 3, "wackelt")}<span>Frag mich!</span></button></div>`;
      auftritt(inhalt.firstElementChild);
      huelle = $(".t-ansicht", haupt);
      const ein = $("#t-eingabe");
      if (ein) { ein.value = Z.entwurf["t:" + tid] || ""; groesse(ein); }
    }
    renderThreadKopf(pid, t);
    const schluessel = `${t.status}|${t.ergebnis?.zeit || ""}|${t.fehler || ""}|${t.hinweis || ""}`;
    const erg = $("#t-ergebnis");
    if (erg.dataset.schluessel !== schluessel) {
      erg.dataset.schluessel = schluessel;
      erg.innerHTML = threadErgebnisHtml(pid, t);
      abschnitteBauen(erg, t);
      Diagramme.zeichneAlle(erg);
      Struktur.zeichneAlle(erg);
      if (t.ergebnis?.viewer?.length && t.status !== "laeuft") zeichne3D(erg, t.ergebnis.viewer);
    }
    renderKi(pid, tid);
  }

  function renderThreadKopf(pid, t) {
    const p = projekt(pid);
    const el = $("#t-kopf");
    if (!el) return;
    const e = t.ergebnis;
    el.innerHTML = `<div class="t-kopf"><div><h1><span class="t-icon">${TYP[t.typ].icon}</span>${esc(t.titel)}</h1>
        <div class="t-status" style="margin-top:8px"><i class="punkt ${esc(t.status)}"></i>${esc(STATUS_TEXT[t.status] || t.status)}${e && t.status !== "laeuft" ? ` · ${esc(seit(e.zeit))} · Rechenzeit ${String(e.dauer).replace(".", ",")} s` : ""}${t.status === "veraltet" ? " · neu berechnen empfohlen" : ""}</div></div>
        <div class="aktionen">
          <button class="knopf" data-a="neu-rechnen" ${["laeuft", "wartet"].includes(t.status) ? "disabled" : ""}>${ICON.neu} Neu berechnen</button>
          <button class="knopf" data-a="t-einstellungen">${ICON.regler} Einstellungen</button>
          ${Ablage.modus === "desktop" && e ? `<button class="knopf" data-a="t-ordner">${ICON.ordner} Dateien</button>` : ""}
          <button class="knopf still gefahr" data-a="t-loeschen" aria-label="Auswertung löschen">${ICON.muell}</button></div></div>
      ${e?.kennzahlen?.length ? `<div class="zusammenfassung">${e.kennzahlen.map((k) => `<div class="zahl-kachel"><b>${esc(k.wert)}</b><span>${esc(k.name)}</span></div>`).join("")}</div>` : ""}`;
  }

  function threadErgebnisHtml(pid, t) {
    let h = "";
    if (t.status === "laeuft" || t.status === "wartet") {
      h += `<div class="status-box"><div class="dreh"></div><div><b>${t.status === "wartet" ? "Wartet auf den Rechenkern …" : "Wird berechnet …"}</b>
        <div class="leise klein">${esc(t.hinweis || (Motor.bereit ? (Motor.stufe < 4 ? "Grafik-Bibliothek lädt noch." : "Große Datensätze brauchen etwas länger.") : Motor.text))}</div></div></div>`;
    } else if (t.status === "fehler") {
      h += `<div class="status-box fehler"><div><b>Die Auswertung ist fehlgeschlagen.</b><div class="klein">${esc(t.fehler || "")}</div>
        ${t.spur ? `<details><summary class="klein">Technische Details</summary><pre class="text-bericht">${esc(t.spur)}</pre></details>` : ""}</div></div>`;
    } else if (t.status === "netz") {
      h += `<div class="status-box netz"><div><b>Braucht Internet</b><div class="klein">${esc(t.hinweis || "")}</div></div></div>`;
    }
    if (t.ergebnis && t.status !== "laeuft") {
      if (t.status === "veraltet") h += `<div class="status-box netz" style="margin-bottom:14px"><div><b>Die Daten haben sich geändert.</b><div class="klein">Dieses Ergebnis gehört zum alten Datenstand. „Neu berechnen“ aktualisiert es.</div></div></div>`;
      h += `<div class="ergebnis">${t.ergebnis.html}</div>`;
      h += `<details style="margin-top:22px"><summary class="leise">Textbericht (das bekommt auch die KI)</summary><div class="text-bericht">${esc(t.ergebnis.text)}</div></details>`;
      if (t.ergebnis.dateien?.length) h += `<p class="leise klein" style="margin-top:14px">Ergebnisdateien${Ablage.modus === "desktop" ? "" : " (in der installierten App gespeichert)"}: ${esc(t.ergebnis.dateien.join(", "))}</p>`;
    }
    return h;
  }

  // Ergebnis in einklappbare Abschnitte gliedern: je Überschrift einer, sonst nach Art des Blocks
  const BLOCK_TITEL = { kette: "Sequenz", abb: "Abbildung", tabelle: "Tabelle", kacheln: "Kennzahlen", details: "Details", viewer: "3D-Ansicht", werkbank: "Struktur, Funktion und Wirkstoffe" };
  function blockArt(k) {
    if (k.nodeType !== 1) return null;
    const c = k.classList;
    if (c.contains("kette")) return "kette";
    if (c.contains("abb") || c.contains("diagramm")) return "abb";
    if (c.contains("tabelle-huelle")) return "tabelle";
    if (c.contains("kacheln")) return "kacheln";
    if (c.contains("viewer3d")) return "viewer";
    if (c.contains("struktur-app")) return "werkbank";
    if (k.nodeName === "DETAILS") return "details";
    return null;
  }
  function abschnitteBauen(erg, t) {
    const box = $(".ergebnis", erg);
    if (!box) return;
    const teile = [];
    let ziel = null;
    for (const k of [...box.childNodes]) {
      if (k.nodeType === 3 && !k.textContent.trim()) { (ziel?.knoten || []).push(k); continue; }
      if (k.nodeName === "H3") { ziel = { titel: k.textContent.trim(), auto: false, arten: new Set(), knoten: [] }; teile.push(ziel); continue; }
      const art = blockArt(k);
      const neu = !ziel || (art && (ziel.auto ? ziel.art && ziel.art !== art : ziel.arten.has(art)));
      if (neu) { ziel = { titel: art ? BLOCK_TITEL[art] : "Überblick", auto: true, art, arten: new Set(), knoten: [] }; teile.push(ziel); }
      if (art) { ziel.arten.add(art); if (ziel.auto && !ziel.art) ziel.art = art; }
      ziel.knoten.push(k);
    }
    if (teile.length < 2) return;
    const zaehler = {};
    const frag = document.createDocumentFragment();
    for (const teil of teile) {
      zaehler[teil.titel] = (zaehler[teil.titel] || 0) + 1;
      const key = `${t.typ}|${teil.titel}|${zaehler[teil.titel]}`;
      const zu = (Z.einst.zu || []).includes(key);
      const sek = document.createElement("section");
      sek.className = "abschnitt" + (zu ? " zu" : "");
      sek.dataset.key = key;
      sek.innerHTML = `<button class="abschnitt-kopf" data-a="abschnitt" aria-expanded="${!zu}"><span class="pfeil">${ICON.pfeil}</span><h3></h3></button><div class="abschnitt-inhalt"></div>`;
      $("h3", sek).textContent = teil.titel;
      $(".abschnitt-inhalt", sek).append(...teil.knoten);
      frag.appendChild(sek);
    }
    box.replaceChildren(frag);
  }

  function renderKoordinator(pid) {
    const inhalt = $("#p-inhalt");
    const p = projekt(pid);
    if (inhalt.dataset.art !== "koordinator" || !$(".koord", inhalt)) {
      inhalt.dataset.art = "koordinator";
      inhalt.innerHTML = `<div class="koord">
        <aside class="wegweiser" id="wegweiser" aria-label="Module und Auswertungen"></aside>
        <section class="koord-chat" aria-label="KI-Koordinator">
          <div class="koord-kopf"><h1>KI-Koordinator</h1>
            <p class="leise">Kennt alle Daten und Auswertungen von „${esc(p.name)}“. Er führt dich durch die Module, erklärt Zusammenhänge und startet auf Wunsch neue Auswertungen.</p></div>
          <div class="chat-verlauf" id="p-chat-verlauf"></div>
          ${KI.kann() ? `<div class="chips">${["Wo fange ich an?", "Führe mich durch die Ergebnisse", "Was zeigen die Ergebnisse insgesamt?", "Welche Auswertung fehlt noch?"].map((c) =>
            `<button class="chip" data-a="p-frage" data-pid="${esc(pid)}" data-text="${esc(c)}">${esc(c)}</button>`).join("")}</div>
          <form class="eingabe" data-a="p-chat" data-pid="${esc(pid)}"><textarea rows="1" id="p-eingabe" placeholder="Frag den Koordinator oder bitte ihn, eine Auswertung zu starten …" aria-label="Frage an den KI-Koordinator"></textarea>
            <button class="knopf haupt" type="submit" aria-label="Senden">${ICON.senden}</button></form>`
            : `<p class="leise" style="padding:14px 0">Die KI ist in dieser Ansicht nicht verfügbar. Die Auswertungen funktionieren trotzdem.</p>`}
        </section></div>`;
      const ein = $("#p-eingabe");
      if (ein) { ein.value = Z.entwurf["p:" + pid] || ""; groesse(ein); }
    }
    renderWegweiser(pid);
    renderProjektChat(pid);
  }

  function renderWegweiser(pid) {
    const el = $("#wegweiser");
    if (!el) return;
    const pr = Z.profil[pid];
    const ts = threadsVon(pid);
    el.innerHTML = `<div class="seite-titel">Analyse</div>
      <button class="weg" data-a="projekt" data-pid="${esc(pid)}"><span class="zeile1">${ICON.start.replace("<svg", '<svg width="15" height="15"')} Übersicht</span>
        <span class="zeile2">${pr ? `${pr.dna.length} DNA · ${pr.proteine.length} Protein(e)` : "Daten und Module"}</span></button>
      <div class="seite-titel">Auswertungen</div>
      ${ts.map((t) => `<button class="weg" data-a="thread" data-pid="${esc(pid)}" data-tid="${esc(t.id)}">
        <span class="zeile1"><i class="punkt ${esc(t.status)}"></i>${esc(t.titel)}</span>
        <span class="zeile2">${esc((t.ergebnis?.kennzahlen || []).slice(0, 2).map((k) => `${k.name} ${k.wert}`).join(" · ") || STATUS_TEXT[t.status] || "")}</span></button>`).join("") ||
        '<p class="leise klein" style="padding:0 10px">Noch keine Auswertungen.</p>'}
      <button class="weg" data-a="analyse-menue" data-pid="${esc(pid)}"><span class="zeile1 leise">${ICON.plus.replace("<svg", '<svg width="15" height="15"')} Auswertung hinzufügen</span></button>`;
  }

  function kiAuf() {
    const h = $(".t-ansicht");
    if (!h) return;
    if (window.innerWidth <= 1180) h.classList.add("ki-offen");
    else if (Z.einst.kiZu) { Z.einst.kiZu = false; h.classList.remove("ki-zu"); einstSpeichern(); }
  }
  function kiZu() {
    const h = $(".t-ansicht");
    if (!h) return;
    if (window.innerWidth <= 1180) h.classList.remove("ki-offen");
    else { Z.einst.kiZu = true; h.classList.add("ki-zu"); einstSpeichern(); }
  }

  function renderKi(pid, tid) {
    if (Z.ansicht.art !== "thread" || Z.ansicht.tid !== tid) { if (Z.ansicht.pid === pid) renderSeite(); return; }
    const t = threadVon(pid, tid);
    const el = $("#ki-verlauf");
    if (!t || !el) return;
    let h = "";
    if (!KI.kann()) {
      h = `<div class="einordnung"><h3>${ICON.ki} KI nicht verfügbar</h3><p class="leise klein" style="margin:0">In dieser Ansicht kann BioLabor Claude nicht fragen. In der Claude-App bzw. der installierten App ordnet die KI die Ergebnisse ein und beantwortet Fragen.</p></div>`;
    } else if (!t.ergebnis) {
      h = `<div class="einordnung"><h3>${ICON.ki} Einordnung</h3><p class="leise klein" style="margin:0">Sobald das Ergebnis da ist, kann die KI es einordnen.</p></div>`;
    } else if (t.einordnung) {
      h = `<div class="einordnung"><h3>${ICON.ki} Einordnung${t.einordnung.veraltet ? ' <span class="marke warn">alter Stand</span>' : ""}</h3>
        <div class="text ${t.einordnung.laeuft ? "tippen" : ""}" id="ki-einordnung">${md(t.einordnung.text)}</div>
        ${t.einordnung.laeuft ? `<button class="knopf mini" data-a="ki-stopp" style="margin-top:8px">${ICON.stopp} Anhalten</button>`
          : `<button class="knopf mini still" data-a="einordnen" style="margin-top:8px">${ICON.neu} Neu einordnen</button>`}</div>`;
    } else {
      h = `<div class="einordnung"><h3>${ICON.ki} Einordnung</h3><p class="leise klein">Die KI liest den Textbericht und erklärt, was das Ergebnis bedeutet, was gesichert ist und wo die Grenzen liegen.</p>
        <button class="knopf haupt" data-a="einordnen">${ICON.ki} Ergebnis einordnen</button></div>`;
    }
    const chat = t.chat || [];
    h += chat.map((m, i) => nachrichtHtml(m, i === chat.length - 1 ? "ki-letzte" : "")).join("");
    el.innerHTML = h;
    el.scrollTop = el.scrollHeight;
    const knopf = $("form[data-a=t-chat] button[type=submit]");
    if (knopf) {
      knopf.innerHTML = t.laufendeKi ? ICON.stopp : ICON.senden;
      knopf.setAttribute("aria-label", t.laufendeKi ? "Anhalten" : "Senden");
    }
  }
  function kiStrom(tid, wo, text) {
    if (Z.ansicht.tid !== tid) return;
    const el = wo === "einordnung" ? $("#ki-einordnung") : $("#ki-letzte");
    if (el) el.innerHTML = md(text);
    const v = $("#ki-verlauf");
    if (v && v.scrollHeight - v.scrollTop - v.clientHeight < 160) v.scrollTop = v.scrollHeight;
  }

  // Nur das Nötige neu zeichnen, wenn sich ein Thread ändert
  function aktualisiere(pid, tid) {
    const a = Z.ansicht;
    if (a.pid === pid) {
      if (a.art === "projekt") renderProjektTeile(pid);
      else if (a.art === "thread" && a.tid === tid) renderHaupt();
      else { renderReiter(); if (a.art === "koordinator") renderWegweiser(pid); }
    }
    renderSeite();
  }

  // ---------------------------------------------------------------- 3D (3Dmol)
  let dreiDmol = null;
  function lade3Dmol() {
    if (window.$3Dmol) return Promise.resolve();
    if (!dreiDmol) {
      dreiDmol = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = DREIDMOL_URL;
        s.onload = resolve;
        s.onerror = () => { dreiDmol = null; reject(new Error("3Dmol nicht erreichbar")); };
        document.head.appendChild(s);
      });
    }
    return dreiDmol;
  }
  async function zeichne3D(container, specs) {
    for (const el of $$(".viewer3d", container)) {
      const spec = specs[+el.dataset.nr];
      if (!spec) continue;
      el.innerHTML = '<div class="lade">3D-Ansicht wird geladen …</div>';
      try { await lade3Dmol(); } catch (_) {
        el.innerHTML = '<div class="lade">Die 3D-Ansicht braucht eine Verbindung zu cdn.jsdelivr.net. Die Tabellen gelten trotzdem.</div>';
        continue;
      }
      el.innerHTML = "";
      try {
        const v = window.$3Dmol.createViewer(el, { backgroundColor: "white" });
        v.addModel(spec.pdb, "pdb");
        if (spec.alphafold) {
          v.setStyle({}, { cartoon: { colorfunc: (a) => (a.b > 90 ? "#0053D6" : a.b > 70 ? "#65CBF3" : a.b > 50 ? "#FFDB13" : "#FF7D45") } });
        } else {
          v.setStyle({}, { cartoon: { color: "#d0d0d0" } });
          if (spec.kette) v.setStyle({ chain: spec.kette }, { cartoon: { color: "spectrum" } });
        }
        if (spec.liganden?.length) v.addStyle({ resn: spec.liganden }, { stick: { colorscheme: "greenCarbon", radius: 0.25 } });
        for (const sel of spec.bindestelle || []) v.addStyle(sel, { stick: { colorscheme: "cyanCarbon", radius: 0.18 } });
        for (const sel of spec.merkmale || []) v.addStyle(sel, { stick: { colorscheme: "orangeCarbon", radius: 0.22 } });
        for (const sel of spec.positionen || []) v.addStyle(sel, { sphere: { color: "#D55E00", scale: 0.75 } });
        for (const l of spec.labels || []) v.addLabel(l.text, { fontSize: 13, fontColor: "white", backgroundColor: "#D55E00", backgroundOpacity: 0.85, inFront: true }, l.sel);
        v.zoomTo(spec.kette ? { chain: spec.kette } : {});
        v.render();
      } catch (f) {
        el.innerHTML = `<div class="lade">3D-Ansicht fehlgeschlagen: ${esc(f.message)}</div>`;
      }
    }
  }

  // ================================================================ Dialoge mit Formularen
  function einfuegenDialog(pid) {
    dialog(`<h2>Sequenz einfügen</h2><p class="leise">FASTA (mit &gt;Kopfzeile), GenBank oder nur die Buchstaben. DNA und Proteine werden automatisch erkannt.</p>
      <form data-a="einfuegen-ok" data-pid="${esc(pid)}">
      <label class="zeile">Name <input class="feld" name="name" placeholder="z. B. meine_sequenz" autocomplete="off"></label>
      <label class="zeile">Sequenz <textarea class="feld mono" name="text" rows="9" placeholder=">Mensch HBB&#10;ATGGTGCATCTGACTCCTGAGGAGAAGTCTGCCGTTACTGCC…" required></textarea></label>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Hinzufügen</button></div></form>`);
  }
  function ncbiDialog(pid) {
    dialog(`<h2>Sequenzen von NCBI</h2><p class="leise">Eine Nummer pro Zeile, optional mit Anzeigename: <span class="mono">NM_000518.5 = Mensch HBB</span>. Nukleotid- (NM_, NC_, MN…) und Protein-Nummern (NP_, XP_) gehen, ebenso UniProt (P68871).</p>
      ${Netz.kann() ? "" : `<p class="marke warn" style="margin:0 0 10px">Laden geht nur in der installierten App. Hier werden die Nummern nur gespeichert.</p>`}
      <form data-a="ncbi-ok" data-pid="${esc(pid)}">
      <label class="zeile">Nummern <textarea class="feld mono" name="text" rows="8" placeholder="NM_000518.5 = Mensch HBB&#10;NM_001009093.6 = Schimpanse PRNP" required></textarea></label>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Hinzufügen</button></div></form>`);
  }
  function neuesProjektDialog() {
    dialog(`<h2>Neue Analyse</h2><form data-a="neues-projekt-ok">
      <label class="zeile">Name <input class="feld" name="name" placeholder="z. B. Hämoglobin bei Primaten" required autocomplete="off"></label>
      <label class="zeile">Worum geht es? <span class="leise">optional, hilft auch der KI</span><textarea class="feld" name="beschreibung" rows="3" placeholder="Frage oder Ziel der Analyse"></textarea></label>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Anlegen</button></div></form>`);
  }
  function analyseMenue(pid) {
    const vorhanden = new Set(threadsVon(pid).map((t) => t.typ));
    dialog(`<h2>Auswertung starten</h2><p class="leise">Jede Auswertung öffnet einen eigenen Reiter. Gleiche Auswertungen mit anderen Einstellungen sind möglich.</p>
      <div class="karten" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">${TYP_REIHE.map((typ) => `<button class="karte" data-a="analyse-neu" data-pid="${esc(pid)}" data-typ="${typ}">
        <div class="oben" style="display:flex;gap:10px;align-items:center"><div class="t-icon">${TYP[typ].icon}</div><h3>${esc(TYP[typ].titel)}</h3></div>
        <p>${esc(TYP[typ].methode.split(";")[0].split(":").slice(-1)[0].trim())}</p>${vorhanden.has(typ) ? '<div class="fuss"><span class="marke">schon offen</span></div>' : ""}</button>`).join("")}</div>
      <div class="unten"><button class="knopf" data-a="dialog-zu">Schließen</button></div>`);
  }

  const FELDER = {
    uebersicht: [["ORF_MIN_AMINOSAEUREN", "Mindestlänge eines ORFs (Aminosäuren)", "zahl"], ["STARTCODONS", "Startcodons", "start"]],
    alignment: [["NUR_CDS", "Nur die Gene (CDS) vergleichen, ohne nicht codierende Enden", "schalter"], ["MATCH", "Punkte für gleiche Base", "zahl"], ["MISMATCH", "Punkte für Fehlpaarung", "zahl"], ["LUECKE_OEFFNEN", "Strafe für das Öffnen einer Lücke", "zahl"], ["LUECKE_VERLAENGERN", "Strafe je weitere Lückenposition", "zahl"]],
    varianten: [["REFERENZ", "Referenz", "name"], ["MIN_IDENTITAET_VARIANTEN", "Mindest-Identität zur Referenz (%)", "zahl"], ["CDS", "Gen in der Referenz (Start–Ende, leer = automatisch)", "bereich"], ["NUR_CDS", "Nur die Gene (CDS) vergleichen", "schalter"]],
    protein: [["REFERENZ", "Referenzprotein", "name"]],
    struktur: [["STRUKTUR", "Struktur: PDB-ID (z. B. 4HHB) oder UniProt-Nummer für AlphaFold; leer = automatisch suchen", "text"], ["UNIPROT", "UniProt-Nummer für bekannte Stellen (leer = aus der PDB)", "text"], ["REFERENZ", "Protein, das gezeigt wird", "name"]],
    primer: [["ZIEL", "Sequenz, für die Primer entworfen werden", "name"],
      ["BEREICH", "Zielbereich (Start–Ende, leer = längster ORF)", "bereich"],
      ["SPIEL", "Spielraum um den Zielbereich (bp)", "zahl"],
      ["PRIMER_MIN", "Kürzester Primer (nt)", "zahl"], ["PRIMER_MAX", "Längster Primer (nt)", "zahl"],
      ["TM_MIN", "Tm mindestens (°C)", "zahl"], ["TM_MAX", "Tm höchstens (°C)", "zahl"],
      ["TM_UNTERSCHIED", "Erlaubter Tm-Unterschied im Paar (°C)", "zahl"],
      ["GC_MIN", "GC mindestens (%)", "zahl"], ["GC_MAX", "GC höchstens (%)", "zahl"],
      ["PRODUKT_MIN", "Produkt mindestens (bp, 0 = automatisch)", "zahl"],
      ["PRODUKT_MAX", "Produkt höchstens (bp, 0 = automatisch)", "zahl"],
      ["PAARE", "Wie viele Paare vorgeschlagen werden", "zahl"],
      ["ENZYM_VORWAERTS", "Schnittstelle an den Vorwärts-Primer (Enzymname, z. B. EcoRI)", "text"],
      ["ENZYM_RUECKWAERTS", "Schnittstelle an den Rückwärts-Primer (z. B. BamHI)", "text"]],
    stammbaum: [["AUSSENGRUPPE", "Außengruppe (für Neighbor-Joining)", "namen"], ["NUR_CDS", "Nur die Gene (CDS) vergleichen", "schalter"], ["KMER_K", "k für die k-mer-Distanz (leer = automatisch)", "zahl"]],
  };

  function einstellungenDialog(pid, tid) {
    const t = threadVon(pid, tid);
    const wirksam = { ...(t.ergebnis?.einstellungen || {}), ...(Z.profil[pid]?.einstellungen || {}), ...(t.einstellungen || {}) };
    const namen = t.ergebnis?.namen?.length ? t.ergebnis.namen : [...(Z.profil[pid]?.dna || []), ...(Z.profil[pid]?.proteine || [])].map((x) => x.name);
    const felder = FELDER[t.typ].map(([k, titel, art]) => {
      const w = wirksam[k];
      if (art === "schalter") return `<label class="schalter" style="margin-bottom:14px"><input type="checkbox" name="${k}" ${w ? "checked" : ""}> ${esc(titel)}</label>`;
      if (art === "start") {
        const v = Array.isArray(w) ? w.join(",") : String(w || "ATG");
        return `<label class="zeile">${esc(titel)}<select class="feld" name="${k}"><option value="ATG" ${v === "ATG" ? "selected" : ""}>nur ATG (typisch für Eukaryoten)</option>
          <option value="ATG,GTG,TTG" ${v === "ATG,GTG,TTG" ? "selected" : ""}>ATG, GTG, TTG (Bakterien)</option></select></label>`;
      }
      if (art === "name") return `<label class="zeile">${esc(titel)}<select class="feld" name="${k}"><option value="">automatisch (erste Sequenz)</option>
        ${namen.map((n) => `<option value="${esc(n)}" ${n === w ? "selected" : ""}>${esc(n)}</option>`).join("")}${w && !namen.includes(w) ? `<option value="${esc(w)}" selected>${esc(w)}</option>` : ""}</select></label>`;
      if (art === "namen") {
        const gewaehlt = new Set(Array.isArray(w) ? w : w ? [w] : []);
        return `<fieldset style="border:0;padding:0;margin:0 0 14px"><legend style="font-weight:500;margin-bottom:6px">${esc(titel)}</legend>
          <div style="display:grid;gap:4px;max-height:180px;overflow:auto">${namen.map((n) => `<label class="schalter klein"><input type="checkbox" name="${k}" value="${esc(n)}" ${gewaehlt.has(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div></fieldset>`;
      }
      const v = art === "bereich" && Array.isArray(w) ? w.join("-") : w ?? "";
      return `<label class="zeile">${esc(titel)}<input class="feld" name="${k}" ${art === "zahl" ? 'inputmode="numeric"' : ""} value="${esc(v)}" autocomplete="off"></label>`;
    }).join("");
    dialog(`<h2>Einstellungen: ${esc(t.titel)}</h2><p class="leise">Gelten nur für diesen Thread. Danach wird neu berechnet.</p>
      <form data-a="einstellungen-ok" data-pid="${esc(pid)}" data-tid="${esc(tid)}">
      <label class="zeile">Titel des Threads<input class="feld" name="__titel" value="${esc(t.titel)}" autocomplete="off"></label>${felder}
      <div class="unten"><button class="knopf still" type="button" data-a="einstellungen-zuruecksetzen" data-pid="${esc(pid)}" data-tid="${esc(tid)}">Zurücksetzen</button>
      <button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Übernehmen und rechnen</button></div></form>`);
  }

  function einstellungenAusFormular(form, typ) {
    const e = {};
    for (const [k, , art] of FELDER[typ]) {
      if (art === "schalter") { e[k] = !!form.elements[k]?.checked; continue; }
      if (art === "namen") { const w = $$(`input[name="${k}"]:checked`, form).map((x) => x.value); e[k] = w.length ? w : null; continue; }
      const v = String(form.elements[k]?.value ?? "").trim();
      if (!v) { e[k] = null; continue; }
      if (art === "zahl") { const n = Number(v.replace(",", ".")); if (!Number.isNaN(n)) e[k] = n; continue; }
      if (art === "start") { e[k] = v.split(","); continue; }
      if (art === "bereich") { const m = v.match(/(\d+)\D+(\d+)/); e[k] = m ? [Number(m[1]), Number(m[2])] : null; continue; }
      e[k] = v;
    }
    return e;
  }

  // ================================================================ Aktionen
  function zeige(ansicht) {
    if (Arbeiten.istArbeiten(Z.ansicht)) Arbeiten.verlassen();
    Z.ansicht = ansicht;
    document.body.dataset.wechsel = String(Date.now());          // löst die kurze Einblende-Animation aus
    document.body.classList.remove("menue-offen");
    $("#app").classList.remove("menue-offen");
    render();
    $("#haupt").scrollTop = 0;
  }

  async function beispielOeffnen(ordner) {
    await beispieleLaden();
    const b = Z.beispiele.find((x) => x.ordner === ordner);
    if (!b) return;
    const p = await projektAnlegen(b.titel, { beispiel: ordner, beschreibung: b.text });
    zeige({ art: "projekt", pid: p.id });
    await datenHinzufuegen(p.id, Object.entries(b.dateien).map(([name, text]) => ({ name, text })));
  }

  async function dateienLesen(liste) {
    const dateien = [];
    for (const f of liste) {
      if (f.size > 60 * 1024 * 1024) { meldung(`${f.name} ist zu groß (über 60 MB).`, "fehler"); continue; }
      dateien.push({ name: f.name, text: await f.text() });
    }
    return dateien;
  }

  async function gesamtbericht(pid) {
    const p = projekt(pid);
    const schritte = [...new Set(threadsVon(pid).filter((t) => t.typ !== "uebersicht").map((t) => t.typ))];
    meldung("Gesamtbericht wird erstellt …");
    await Motor.rufe("dateien_setzen", [pid, JSON.stringify(Z.daten[pid] || {})]);
    const erg = await rufeMitNetz("gesamtbericht", [pid, p.name, JSON.stringify(schritte.length ? schritte : ["orfs"]), "{}"]);
    if (erg.status !== "fertig") { meldung("Bericht fehlgeschlagen: " + (erg.fehler || "Netz"), "fehler"); return; }
    const rel = `projekte/${p.ordner}/bericht.html`;
    await Ablage.schreiben(rel, erg.html);
    try { await Z.desktop.shell.openPath(Ablage.nativ(Ablage.abs(rel))); } catch (f) { meldung("Gespeichert als " + Ablage.nativ(Ablage.abs(rel))); }
  }

  async function threadLoeschen(pid, tid) {
    const p = projekt(pid);
    const t = threadVon(pid, tid);
    if (!(await bestaetigen("Auswertung löschen?", `„${t.titel}“ mit Ergebnis und Chat wird gelöscht.`))) return;
    t.laufendeKi?.abort();
    Schlange.liste = Schlange.liste.filter((e) => e.tid !== tid);
    p.threads = p.threads.filter((x) => x !== tid);
    delete Z.threads[pid][tid];
    await Ablage.loeschen(`projekte/${p.ordner}/threads/${tid}.json`);
    await Ablage.loeschen(`projekte/${p.ordner}/ergebnisse/${tid}`);
    await projektSpeichern(p);
    zeige({ art: "projekt", pid });
  }

  async function projektLoeschen(pid) {
    const p = projekt(pid);
    if (!(await bestaetigen("Analyse löschen?", `„${p.name}“ mit allen Daten und Auswertungen wird ${Ablage.modus === "desktop" ? "in den Papierkorb verschoben" : "gelöscht"}.`))) return;
    for (const t of threadsVon(pid)) t.laufendeKi?.abort();
    Schlange.liste = Schlange.liste.filter((e) => e.pid !== pid);
    await Ablage.papierkorb(`projekte/${p.ordner}`);
    Z.projekte = Z.projekte.filter((x) => x.id !== pid);
    delete Z.daten[pid]; delete Z.threads[pid]; delete Z.geladen[pid];
    zeige({ art: "start" });
  }

  async function dateiLoeschen(pid, pfad) {
    const p = projekt(pid);
    const name = pfad === "daten/accessions.txt" ? "die NCBI-Liste" : pfad.split("/")[1];
    if (!(await bestaetigen("Datei entfernen?", `${name} wird aus der Analyse entfernt. Die Auswertungen werden danach neu berechnet.`, "Entfernen"))) return;
    delete Z.daten[pid][pfad];
    await Ablage.loeschen(`projekte/${p.ordner}/${pfad}`);
    await projektPruefen(pid, { automatisch: true });
  }

  function groesse(ta) { ta.style.height = "auto"; ta.style.height = Math.min(200, ta.scrollHeight + 2) + "px"; }

  document.addEventListener("click", async (ev) => {
    const el = ev.target.closest("[data-a]");
    if (!el || el.tagName === "FORM") {
      if (ev.target.id === "dialog") dialogZu(null);
      return;
    }
    const a = el.dataset.a;
    const pid = el.dataset.pid || Z.ansicht.pid;
    const tid = el.dataset.tid || Z.ansicht.tid;
    try {
      switch (a) {
        case "zeige": zeige({ art: el.dataset.art }); break;
        case "menue": $("#app").classList.add("menue-offen"); break;
        case "menue-zu": $("#app").classList.remove("menue-offen"); break;
        case "projekt": zeige({ art: "projekt", pid: el.dataset.pid }); break;
        case "thread": zeige({ art: "thread", pid: el.dataset.pid, tid: el.dataset.tid }); break;
        case "neues-projekt": neuesProjektDialog(); break;
        case "dialog-zu": dialogZu(null); break;
        case "dialog-ok": dialogZu(true); break;
        case "beispiel": await beispielOeffnen(el.dataset.ordner); break;
        case "kategorie": Z.beispielFilter.kat = el.dataset.kat; renderHaupt(); break;
        case "datei-waehlen": $("#datei-wahl")?.click(); break;
        case "einfuegen": einfuegenDialog(pid); break;
        case "ncbi": ncbiDialog(pid); break;
        case "ncbi-laden": await accessionsLaden(pid); await projektPruefen(pid, { automatisch: true }); break;
        case "datei-loeschen": await dateiLoeschen(pid, el.dataset.pfad); break;
        case "analyse-menue": analyseMenue(pid); break;
        case "analyse-neu": {
          dialogZu(null);
          const t = await threadAnlegen(pid, el.dataset.typ, { grund: "Von dir gestartet" });
          einreihen(pid, t.id);
          zeige({ art: "thread", pid, tid: t.id });
          break;
        }
        case "gesamtbericht": await gesamtbericht(pid); break;
        case "projekt-ordner": await Z.desktop.shell.openPath(Ablage.nativ(Ablage.abs(`projekte/${projekt(pid).ordner}`))); break;
        case "ordner-oeffnen": await Z.desktop.shell.openPath(Ablage.nativ(Ablage.basis)); break;
        case "projekt-loeschen": await projektLoeschen(pid); break;
        case "neu-rechnen": einreihen(pid, tid); break;
        case "t-einstellungen": einstellungenDialog(pid, tid); break;
        case "einstellungen-zuruecksetzen": {
          const t = threadVon(el.dataset.pid, el.dataset.tid);
          t.einstellungen = {};
          dialogZu(null);
          einreihen(el.dataset.pid, t.id);
          break;
        }
        case "t-ordner": {
          const dir = Ablage.abs(`projekte/${projekt(pid).ordner}/ergebnisse/${tid}`);
          await Z.desktop.shell.openPath(Ablage.nativ(dir));
          break;
        }
        case "t-loeschen": await threadLoeschen(pid, tid); break;
        case "einordnen": await einordnen(pid, tid); break;
        case "ki-stopp": threadVon(pid, tid)?.laufendeKi?.abort(); break;
        case "t-frage": await threadChat(pid, tid, el.dataset.text); break;
        case "p-frage":
          if (Z.ansicht.art !== "koordinator") zeige({ art: "koordinator", pid });
          await projektChat(pid, el.dataset.text);
          break;
        case "koordinator": zeige({ art: "koordinator", pid: el.dataset.pid || pid }); break;
        case "ki-auf": kiAuf(); break;
        case "ki-zu": kiZu(); break;
        case "modus": modusWechseln(); break;
        case "modul-zu": case "modul-weit": {
          const id = el.dataset.modul;
          const st = (Z.einst.module[id] ||= {});
          const sek = el.closest(".modul");
          if (a === "modul-zu") { st.zu = !st.zu; sek.classList.toggle("zu", st.zu); el.setAttribute("aria-expanded", String(!st.zu)); }
          else {
            st.weit = !st.weit; sek.classList.toggle("weit", st.weit);
            el.innerHTML = st.weit ? ICON.klein : ICON.gross;
            el.title = st.weit ? "Normale Breite" : "Volle Breite"; el.setAttribute("aria-label", el.title);
          }
          einstSpeichern();
          break;
        }
        case "abschnitt": {
          const sek = el.closest(".abschnitt");
          const zu = !sek.classList.contains("zu");
          sek.classList.toggle("zu", zu);
          el.setAttribute("aria-expanded", String(!zu));
          const liste = new Set(Z.einst.zu || []);
          if (zu) liste.add(sek.dataset.key); else liste.delete(sek.dataset.key);
          Z.einst.zu = [...liste].slice(-300);
          einstSpeichern();
          const t = threadVon(pid, tid);
          if (!zu && $(".viewer3d", sek) && t?.ergebnis?.viewer) zeichne3D(sek, t.ergebnis.viewer);
          if (!zu) { Diagramme.zeichneAlle(sek); Struktur.zeichneAlle(sek); }
          break;
        }
        case "motor-neu": await Motor.start(); break;
        case "rechte": {
          const r = await Z.desktop.permissions.request(["full-access"]);
          Z.rechte = r["full-access"];
          if (await speicherEinrichten()) { await projekteLaden(); fensterEinrichten(); }
          if (Motor.fehler) Motor.start();
          render();
          break;
        }
        case "rechte-verwalten": await Z.desktop.permissions.manage(); if (await speicherEinrichten()) await projekteLaden(); render(); break;
        case "installieren": {
          const r = await Z.desktop.install.request();
          if (r === "installed") meldung("BioLabor wird installiert. Danach findest du die App bei deinen Programmen.");
          Z.installZustand = await Z.desktop.install.state().catch(() => null);
          render();
          break;
        }
        case "app-oeffnen": await Z.desktop.install.open?.(); break;
        default: if (!(await Lernen.klick(a, el)) && !(await Labore.klick(a, el)) && !(await Arbeiten.klick(a, el))) await Literatur.klick(a, el); break;
      }
    } catch (f) {
      meldung(f.message || String(f), "fehler");
    }
  });

  document.addEventListener("change", async (ev) => {
    const el = ev.target;
    if (el.id === "datei-wahl" && el.files?.length) {
      const pid = Z.ansicht.pid;
      const dateien = await dateienLesen([...el.files]);
      el.value = "";
      await datenHinzufuegen(pid, dateien);
    } else if (el.dataset.a === "l-fachwahl") {
      Lernen.sortierWahl(el);
    } else if (await Lernen.wahl(el)) {
      /* Lernen: Dateiauswahl */
    } else if (await Labore.wahl(el)) {
      /* Labore: Dateiauswahl, Einheiten, Haken */
    } else if (await Literatur.wahl(el)) {
      /* Literatur: Filter */
    } else if (await Arbeiten.wahl(el)) {
      /* Projekte: Prüf-Optionen */
    } else if (el.dataset.a === "ki-auto") {
      Z.einst.kiAuto = el.checked; einstSpeichern();
    } else if (el.dataset.a === "ki-stufe") {
      Z.einst.kiStufe = el.value; einstSpeichern();
    } else if (el.dataset.a === "name") {
      Z.einst.name = el.value.trim(); einstSpeichern();
      try { localStorage.setItem("biolabor-name", Z.einst.name); } catch (_) { /* egal */ }
    } else if (el.dataset.a === "farbe") {
      Z.einst.farbe = el.value; einstSpeichern();
      try { localStorage.setItem("biolabor-farbe", Z.einst.farbe); } catch (_) { /* egal */ }
      Deko.uebergang(modusAnwenden, el);
    }
  });

  document.addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.id === "beispiel-suche") {
      Z.beispielFilter.text = el.value;
      const pos = el.selectionStart;
      renderHaupt();
      const neu = $("#beispiel-suche");
      if (neu) { neu.focus(); neu.setSelectionRange(pos, pos); }
    } else if (el.id === "p-eingabe") {
      Z.entwurf["p:" + Z.ansicht.pid] = el.value; groesse(el);
    } else if (el.id === "t-eingabe") {
      Z.entwurf["t:" + Z.ansicht.tid] = el.value; groesse(el);
    } else if (!Lernen.eingabe(el) && !Labore.eingabe(el) && !Arbeiten.eingabe(el)) Literatur.eingabe(el);
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !$("#dialog").hidden) { dialogZu(null); return; }
    const el = ev.target;
    if (Arbeiten.tasten(ev)) return;
    if (["p-eingabe", "t-eingabe", "l-eingabe", "lb-eingabe"].includes(el.id) && ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      el.form.requestSubmit();
    }
    if (/^(titel|l-fachname|l-vltitel|lb-name|lb-vtitel)$/.test(el.dataset?.a || "") && ev.key === "Enter") { ev.preventDefault(); el.blur(); }
  });

  document.addEventListener("focusout", async (ev) => {
    const el = ev.target;
    if (/^l-(fachname|vltitel)$/.test(el.dataset?.a || "")) { await Lernen.umbenennen(el); return; }
    if (/^lb-(name|vtitel)$/.test(el.dataset?.a || "")) { await Labore.umbenennen(el); return; }
    if (el.dataset?.a === "ar-name") { await Arbeiten.umbenennen(el); return; }
    if (el.dataset?.a !== "titel") return;
    const p = projekt(el.dataset.pid);
    const name = el.textContent.trim().slice(0, 120);
    if (!p || !name || name === p.name) { if (p) el.textContent = p.name; return; }
    p.name = name;
    p.geaendert = jetzt();
    await projektSpeichern(p);
    renderSeite();
  });

  document.addEventListener("submit", async (ev) => {
    const form = ev.target;
    ev.preventDefault();
    const a = form.dataset.a;
    const pid = form.dataset.pid || Z.ansicht.pid;
    try {
      if (a?.startsWith("l-") && await Lernen.absenden(form)) return;
      if (a?.startsWith("lb-") && await Labore.absenden(form)) return;
      if (a?.startsWith("lt-") && await Literatur.absenden(form)) return;
      if (a?.startsWith("ar-") && await Arbeiten.absenden(form)) return;
      if (a === "neues-projekt-ok") {
        const name = form.elements.name.value.trim() || "Neue Analyse";
        const p = await projektAnlegen(name, { beschreibung: form.elements.beschreibung.value.trim() });
        dialogZu(null);
        zeige({ art: "projekt", pid: p.id });
      } else if (a === "einfuegen-ok") {
        const text = form.elements.text.value;
        let name = form.elements.name.value.trim() || "eingefuegt";
        if (!/\.\w+$/.test(name)) name += ".fasta";
        dialogZu(null);
        await datenHinzufuegen(pid, [{ name, text: text.trim().startsWith(">") || /^LOCUS|^ID\s/.test(text.trim()) ? text : `>${name.replace(/\.\w+$/, "")}\n${text}` }]);
      } else if (a === "ncbi-ok") {
        const text = form.elements.text.value;
        dialogZu(null);
        await datenHinzufuegen(pid, [{ name: "accessions.txt", text }]);
      } else if (a === "einstellungen-ok") {
        const t = threadVon(form.dataset.pid, form.dataset.tid);
        const titel = form.elements.__titel.value.trim();
        if (titel) t.titel = titel.slice(0, 80);
        const neu = einstellungenAusFormular(form, t.typ);
        t.einstellungen = Object.fromEntries(Object.entries(neu).filter(([, v]) => v !== null && v !== ""));
        dialogZu(null);
        await threadSpeichern(form.dataset.pid, t);
        einreihen(form.dataset.pid, t.id);
      } else if (a === "p-chat") {
        const p = projekt(pid);
        if (p.laufendeKi) { p.laufendeKi.abort(); return; }
        const ein = $("#p-eingabe");
        const text = ein.value.trim();
        if (!text) return;
        ein.value = ""; Z.entwurf["p:" + pid] = ""; groesse(ein);
        await projektChat(pid, text);
      } else if (a === "t-chat") {
        const t = threadVon(pid, Z.ansicht.tid);
        if (t?.laufendeKi) { t.laufendeKi.abort(); return; }
        const ein = $("#t-eingabe");
        const text = ein.value.trim();
        if (!text) return;
        ein.value = ""; Z.entwurf["t:" + Z.ansicht.tid] = ""; groesse(ein);
        await threadChat(pid, Z.ansicht.tid, text);
      }
    } catch (f) {
      meldung(f.message || String(f), "fehler");
    }
  });

  // Ziehen und Ablegen von Dateien im Projekt
  const ablageZone = () => (Z.ansicht.art === "projekt" ? $("#p-daten") : null);
  document.addEventListener("dragover", (ev) => {
    if (!ev.dataTransfer?.types?.includes("Files")) return;
    if (Lernen.istLernen(Z.ansicht)) { ev.preventDefault(); $$(".lernzone").forEach((z) => z.classList.add("ziehen")); return; }
    if (Labore.istLabore(Z.ansicht)) { ev.preventDefault(); $$(".laborzone").forEach((z) => z.classList.add("ziehen")); return; }
    if (Z.ansicht.art !== "projekt") return;
    ev.preventDefault();
    $("#p-daten")?.classList.add("ziehen");
  });
  document.addEventListener("dragleave", (ev) => {
    if (!ev.relatedTarget || !document.contains(ev.relatedTarget)) { ablageZone()?.classList.remove("ziehen"); $$(".lernzone, .laborzone").forEach((z) => z.classList.remove("ziehen")); }
  });
  document.addEventListener("drop", async (ev) => {
    if (!ev.dataTransfer?.files?.length) return;
    if (Lernen.istLernen(Z.ansicht)) {
      ev.preventDefault();
      $$(".lernzone").forEach((z) => z.classList.remove("ziehen"));
      const a = Z.ansicht;
      await Lernen.ablegen([...ev.dataTransfer.files], a.fid || null, a.vid || null);
      return;
    }
    if (Labore.istLabore(Z.ansicht)) {
      ev.preventDefault();
      $$(".laborzone").forEach((z) => z.classList.remove("ziehen"));
      const a = Z.ansicht;
      await Labore.ablegen([...ev.dataTransfer.files], a.lid || null, a.vid || null);
      return;
    }
    if (Z.ansicht.art !== "projekt") return;
    ev.preventDefault();
    $("#p-daten")?.classList.remove("ziehen");
    const pid = Z.ansicht.pid;
    await datenHinzufuegen(pid, await dateienLesen([...ev.dataTransfer.files]));
  });

  // Text im Ergebnis markieren → „Erklären“
  let erklaerKnopf = null;
  document.addEventListener("mouseup", () => {
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel && !sel.isCollapsed ? sel.toString().trim() : "";
      erklaerKnopf?.remove();
      erklaerKnopf = null;
      if (!text || text.length > 300 || !KI.kann() || Z.ansicht.art !== "thread") return;
      const anker = sel.anchorNode?.parentElement;
      if (!anker || !anker.closest("#t-ergebnis")) return;
      const r = sel.getRangeAt(0).getBoundingClientRect();
      erklaerKnopf = document.createElement("button");
      erklaerKnopf.className = "knopf haupt mini erklaeren";
      erklaerKnopf.innerHTML = ICON.ki + " Erklären";
      erklaerKnopf.style.left = Math.max(60, Math.min(window.innerWidth - 60, r.left + r.width / 2)) + "px";
      erklaerKnopf.style.top = Math.max(40, r.top - 6) + "px";
      erklaerKnopf.onmousedown = (e) => e.preventDefault();
      erklaerKnopf.onclick = () => {
        erklaerKnopf.remove(); erklaerKnopf = null;
        kiAuf();
        threadChat(Z.ansicht.pid, Z.ansicht.tid, `Erkläre „${text}“ im Zusammenhang dieses Ergebnisses.`);
      };
      document.body.appendChild(erklaerKnopf);
    }, 10);
  });
  $("#haupt").addEventListener("scroll", () => { erklaerKnopf?.remove(); erklaerKnopf = null; }, { passive: true });

  // ================================================================ Lernen (Fächer, Folien, Lernstand), siehe lernen.js
  // Frage aus einem Diagramm oder der Struktur-Werkbank: KI-Spalte öffnen, Daten als Kontext mitgeben
  function ergebnisFrage(frage, zusatz) {
    const z = Z.ansicht;
    if (z?.art !== "thread") return;
    kiAuf();
    threadChat(z.pid, z.tid, frage, zusatz);
  }
  const Diagramme = window.DiagrammModul({ esc, kiFragen: ergebnisFrage });
  const Struktur = window.StrukturModul({ esc, zahl, lade3Dmol, kiFragen: ergebnisFrage,
    viewerSpec: (nr) => { const z = Z.ansicht; return threadVon(z.pid, z.tid)?.ergebnis?.viewer?.[nr]; } });
  const Lernen = window.LernenModul({ Z, Ablage, KI, Motor, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON, zahl,
    nachrichtHtml, chatNachrichten, zeige, groesse, renderHaupt, renderSeite });
  const Labore = window.LaboreModul({ Z, Ablage, KI, Motor, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON, zahl,
    nachrichtHtml, chatNachrichten, zeige, groesse, renderHaupt, renderSeite,
    diagrammeZeichnen: (el) => Diagramme.zeichneAlle(el) });
  const Literatur = window.LiteraturModul({ Z, Ablage, KI, Netz, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, seit, ICON,
    zeige, renderHaupt });
  // Projekte (Schreibprojekte mit Editor), siehe arbeiten.js. Kurzinfo zu einer Analyse für Übersicht und KI:
  async function analyseInfo(pid) {
    const p = projekt(pid);
    if (!p) return null;
    await projektOeffnenDaten(pid);
    return { name: p.name, beschreibung: p.beschreibung || "", auswertungen: threadsVon(pid).map((t) => ({
      titel: t.titel, methode: TYP[t.typ]?.methode || t.typ, status: t.status,
      kennzahlen: (t.ergebnis?.kennzahlen || []).map((k) => ({ name: k.name, wert: k.wert })), einordnung: t.einordnung?.text || "" })) };
  }
  const Formeln = window.FormelModul({ esc, dialog, dialogZu, KI, meldung });
  const Molekuel = window.MolekuelModul({ esc, dialog, dialogZu, meldung, Netz });
  const DokDiagramm = window.DokDiagrammModul({ esc, dialog, dialogZu });
  const Tinte = window.TinteModul({ esc, meldung, neueId, bestaetigen, einst: () => Z.einst, einstSpeichern });
  const Arbeiten = window.ArbeitenModul({ Z, Ablage, KI, Netz, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON,
    zeige, renderHaupt, groesse, nachrichtHtml, einstSpeichern, analyseInfo, Formeln, Molekuel, DokDiagramm, Tinte, hinweisBand,
    Dateiwahl: window.DateiwahlModul({ Z, Ablage, $, esc, dialog, dialogZu, meldung, ICON }),
    merkliste: () => Literatur.merkliste(), literaturHolen: (q, o) => Literatur.holen(q, o) });
  window.__labor = { Z, KI, Netz, Literatur, Arbeiten, Tinte };     // Zugriff für die Playwright-Tests

  // ================================================================ Hell/Dunkel und Breiten
  const systemDunkel = () => window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const istDunkel = () => (Z.einst.thema || (systemDunkel() ? "dark" : "light")) === "dark";
  function modusAnwenden() {
    const wurzel = document.documentElement;
    if (Z.einst.thema) wurzel.dataset.modus = Z.einst.thema; else delete wurzel.dataset.modus;
    wurzel.dataset.farbe = Z.einst.farbe === "laborbuch" ? "laborbuch" : "studio";
    const k = $("#modus-knopf");
    if (k) {
      const d = istDunkel();
      k.innerHTML = Deko.sprite(d ? "sonne" : "mond", 2);
      k.setAttribute("aria-label", d ? "Hellen Modus einschalten" : "Dunklen Modus einschalten");
      k.title = k.getAttribute("aria-label");
    }
  }
  function modusWechseln() {
    Z.einst.thema = istDunkel() ? "light" : "dark";
    try { localStorage.setItem("biolabor-modus", Z.einst.thema); } catch (_) { /* egal */ }
    Deko.uebergang(modusAnwenden, $("#modus-knopf"));
    einstSpeichern();
  }
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", modusAnwenden);

  function breitenAnwenden() {
    for (const [v, px] of Object.entries(Z.einst.breiten || {})) document.documentElement.style.setProperty(v, px + "px");
  }
  function breiteSetzen(g, px) {
    const v = g.dataset.var;
    px = Math.round(Math.max(+g.dataset.min, Math.min(+g.dataset.max, px)));
    document.documentElement.style.setProperty(v, px + "px");
    (Z.einst.breiten ||= {})[v] = px;
    g.setAttribute("aria-valuenow", String(px));
  }
  const breiteJetzt = (v) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)) || 300;
  document.addEventListener("pointerdown", (ev) => {
    const g = ev.target.closest?.(".griff");
    if (!g || ev.button !== 0) return;
    ev.preventDefault();
    g.setPointerCapture?.(ev.pointerId);
    g.classList.add("zieht");
    document.body.classList.add("zieht-gerade");
    const bewegen = (e) => breiteSetzen(g, g.dataset.seite === "rechts" ? window.innerWidth - e.clientX : e.clientX - $("#app").getBoundingClientRect().left);
    const ende = () => {
      g.classList.remove("zieht");
      document.body.classList.remove("zieht-gerade");
      g.removeEventListener("pointermove", bewegen);
      g.removeEventListener("pointerup", ende);
      g.removeEventListener("pointercancel", ende);
      einstSpeichern();
    };
    g.addEventListener("pointermove", bewegen);
    g.addEventListener("pointerup", ende);
    g.addEventListener("pointercancel", ende);
  });
  document.addEventListener("dblclick", (ev) => {
    const g = ev.target.closest?.(".griff");
    if (!g) return;
    delete Z.einst.breiten[g.dataset.var];
    document.documentElement.style.removeProperty(g.dataset.var);
    einstSpeichern();
  });
  document.addEventListener("keydown", (ev) => {
    const g = ev.target.closest?.(".griff");
    if (!g || !["ArrowLeft", "ArrowRight"].includes(ev.key)) return;
    ev.preventDefault();
    const schritt = (ev.key === "ArrowRight" ? 16 : -16) * (g.dataset.seite === "rechts" ? -1 : 1);
    breiteSetzen(g, breiteJetzt(g.dataset.var) + schritt);
    einstSpeichern();
  });

  // ================================================================ Start
  async function fensterEinrichten() {
    const d = Z.desktop;
    if (!d?.app) return;
    d.app.dock.setIcon(appIcon()).catch(() => {});
    if (Ablage.modus === "desktop" && !Z.einst.fensterGesetzt && d.window?.place) {
      try {
        await d.window.place({ anchor: "center", width: 1360, height: 880 });
        Z.einst.fensterGesetzt = true;
        einstSpeichern();
      } catch (_) { /* Fenster gerade versteckt: beim nächsten Start */ }
    }
  }

  // Einträge der Befehlspalette (Strg+K); ausgeführt über die normale Klick-Weiche
  function paletteEintraege() {
    const e = [
      { titel: "Neue Analyse", art: "Aktion", sprite: "kolben", a: { a: "neues-projekt" } },
      { titel: "Start", art: "Bereich", sprite: "haus", a: { a: "zeige", art: "start" } },
      { titel: "Projekte", art: "Bereich", sprite: "feder", a: { a: "zeige", art: "arbeiten" } },
      { titel: "Beispiele", art: "Bereich", sprite: "kolben", a: { a: "zeige", art: "beispiele" } },
      { titel: "Lernen", art: "Bereich", sprite: "buch", a: { a: "zeige", art: "lernen" } },
      { titel: "Labore", art: "Bereich", sprite: "reihe", a: { a: "zeige", art: "labore" } },
      { titel: "Rechner", sub: "Labore", art: "Bereich", sprite: "waage", a: { a: "zeige", art: "rechner" } },
      { titel: "Literatur", art: "Bereich", sprite: "papier", a: { a: "zeige", art: "literatur" } },
      { titel: "Merkliste", sub: "Literatur", art: "Bereich", sprite: "papier", a: { a: "zeige", art: "merkliste" } },
      { titel: "Einstellungen", art: "Bereich", sprite: "zelle", a: { a: "zeige", art: "einstellungen" } },
      { titel: "Hell/Dunkel umschalten", art: "Aktion", sprite: istDunkel() ? "sonne" : "mond", a: { a: "modus" } },
    ];
    for (const j of Arbeiten.liste()) {
      e.push({ titel: j.name, sub: j.art, art: "Projekt", sprite: "feder", a: { a: "ar-projekt", jid: j.id } });
      for (const m of j.dokumente) e.push({ titel: m.titel, sub: j.name, art: "Dokument", sprite: "papier", a: { a: "ar-dok", jid: j.id, did: m.id } });
    }
    for (const p of Z.projekte) {
      e.push({ titel: p.name, sub: p.beschreibung ? kuerze(p.beschreibung, 60) : "", art: "Analyse", sprite: "schale", a: { a: "projekt", pid: p.id } });
      for (const t of threadsVon(p.id)) e.push({ titel: t.titel, sub: p.name, art: "Auswertung", sprite: "lupe", a: { a: "thread", pid: p.id, tid: t.id } });
    }
    return e;
  }

  async function start() {
    try {
      Z.einst.thema = localStorage.getItem("biolabor-modus") || null;
      Z.einst.farbe = localStorage.getItem("biolabor-farbe") || Z.einst.farbe;
      Z.einst.name = localStorage.getItem("biolabor-name") ?? Z.einst.name;
    } catch (_) { /* egal */ }
    Deko.palette(paletteEintraege);
    modusAnwenden();
    let desktopFertig = null;
    Z.desktopBereit = new Promise((r) => { desktopFertig = r; });
    render();
    Motor.start().catch((f) => Motor.fehlschlag(f.message));
    // Was in einer früheren Sitzung ohne Dateizugriff entstand (IndexedDB), gleich zeigen
    if (await Ablage.sitzungLaden().catch(() => 0)) { await projekteLaden().catch(() => {}); render(); }
    for (let i = 0; i < 30 && !window.claude?.use; i++) await warte(100);   // claude.use kommt evtl. etwas später
    const nutze = (name) => (window.claude?.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null));
    nutze("sample").then((s) => { KI.sample = s; KI.bekannt = true; render(); });
    const desktop = await Promise.race([nutze("desktop"), warte(8000).then(() => undefined)]);
    if (desktop === undefined) {
      desktopFertig();
      nutze("desktop").then((d) => { if (d) { Z.desktop = d; nachDesktop(); } });
    } else {
      Z.desktop = desktop;
      await nachDesktop().catch(() => {});
      desktopFertig();
    }
    render();
  }
  async function nachDesktop() {
    const d = Z.desktop;
    if (!d) return;
    if (d.fs) {
      if (await speicherEinrichten()) await projekteLaden();
      else if (Z.rechte === "unavailable") {
        for (let i = 0; i < 6 && Z.rechte === "unavailable"; i++) {
          await warte(2500);
          if (await speicherEinrichten()) { await projekteLaden(); break; }
        }
      }
      fensterEinrichten();
      if (Motor.fehler && Netz.kann()) Motor.start().catch((f) => Motor.fehlschlag(f.message));
      if (Ablage.modus !== "desktop" && Z.rechte === "prompt") rechteDialog();
    } else {
      Z.installZustand = await d.install?.state?.().catch(() => null);
    }
    render();
  }

  /* Nach jedem Update der App fragt die Claude-App den Dateizugriff neu ab. Bis er erlaubt ist, speichert BioLabor
   * nur in der Sitzung (IndexedDB). Deshalb gleich beim Start einmal deutlich fragen. */
  async function rechteDialog() {
    if (!$("#dialog").hidden) return;
    const ja = await dialog(`<h2>Dateizugriff erneut erlauben</h2>
      <p>BioLabor wurde aktualisiert. Die Claude-App fragt nach jedem Update noch einmal, ob die App auf deine Dateien zugreifen darf.</p>
      <p class="leise">Ohne Zugriff siehst du deine gespeicherten Projekte und Analysen nicht, und Neues bleibt nur in dieser Sitzung. Deine Dateien in <span class="mono">Dokumente/BioLabor</span> sind nicht weg.</p>
      <div class="unten"><button class="knopf" data-a="dialog-zu">Später</button><button class="knopf haupt" data-a="dialog-ok">Zugriff erlauben</button></div>`);
    if (!ja) { render(); return; }
    try {
      const r = await Z.desktop.permissions.request(["full-access"]);
      Z.rechte = r["full-access"];
      if (await speicherEinrichten()) { await projekteLaden(); fensterEinrichten(); }
      if (Motor.fehler) Motor.start().catch((f) => Motor.fehlschlag(f.message));
    } catch (f) { meldung("Zugriff konnte nicht angefragt werden: " + f.message, "fehler"); }
    render();
  }

  /* Beim Schließen, Neuladen oder Update: offene Änderungen sofort schreiben. */
  const sofortSpeichern = () => { try { Arbeiten.sofortSpeichern(); } catch (_) { /* egal */ } };
  window.addEventListener("pagehide", sofortSpeichern);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sofortSpeichern(); });
  window.addEventListener("beforeunload", () => { sofortSpeichern(); try { Motor.worker?.terminate(); } catch (_) { /* egal */ } });
  start();
}
