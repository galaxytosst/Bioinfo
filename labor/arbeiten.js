/* BioLabor – Projekte: Schreibprojekte (Hausarbeit, Paper, Laborbericht) mit Übersicht und Dokumenten-Editor.
 * In der Oberfläche heißt der Bereich „Projekte“. Intern heißt er „arbeiten“, weil „projekte/“ schon der Ordner der Analysen ist.
 *
 * Etappe 1: Projektliste, Projekt-Übersicht (Statistiken, KI-Zusammenfassung, verknüpfte Analysen und Literatur, Notizen).
 * Etappe 2: Dokumenten-Editor wie ein Textprogramm mit KI-Spalte. Die KI gleicht den Text mit der verknüpften Literatur
 *           und mit neu gesuchter Literatur aus Europe PMC ab und warnt bei Fehlern.
 *
 * Gespeichert in Dokumente/BioLabor/arbeiten/<name>_<id>/projekt.json und dokumente/<dokument-id>.json. */
"use strict";
window.ArbeitenModul = function (c) {
  const { Z, Ablage, KI, Netz, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON, Formeln, Molekuel, DokDiagramm, Tinte } = c;

  const S = { liste: [], doks: {}, analysen: {}, arbeit: null, kiReiter: "pruefen", fokus: null, bereich: null,
    pruefOpt: { neu: true, vonJahr: String(new Date().getFullYear() - 5) }, laufend: null };

  const ARTEN = ["Hausarbeit", "Paper", "Laborbericht", "Abschlussarbeit", "Sonstiges"];
  const VORLAGEN = {
    leer: { titel: "Leeres Dokument", html: "<p><br></p>" },
    hausarbeit: { titel: "Hausarbeit", html: "<h1>Titel der Arbeit</h1><h2>1 Einleitung</h2><p><br></p><h2>2 Hauptteil</h2><p><br></p><h2>3 Fazit</h2><p><br></p>" },
    paper: { titel: "Paper (IMRaD)", html: "<h1>Titel</h1><h2>Zusammenfassung</h2><p><br></p><h2>Einleitung</h2><p><br></p><h2>Material und Methoden</h2><p><br></p><h2>Ergebnisse</h2><p><br></p><h2>Diskussion</h2><p><br></p>" },
    laborbericht: { titel: "Laborbericht", html: "<h1>Versuch: …</h1><h2>Ziel</h2><p><br></p><h2>Theorie</h2><p><br></p><h2>Material und Methoden</h2><p><br></p><h2>Ergebnisse</h2><p><br></p><h2>Diskussion</h2><p><br></p>" },
  };

  const projekt = (jid) => S.liste.find((p) => p.id === jid);
  const pfad = (p, rest) => `arbeiten/${p.ordner}/${rest}`;           // nur noch für Ausgaben (HTML/PDF) und das alte Format

  // ================================================================ Projektdateien
  /* Jedes Projekt ist eine Datei „Name.biolabor“: JSON mit den Projektangaben und allen Dokumenten (Text, Bilder,
   * Handschrift, KI-Verlauf). Wo die Datei liegt, sucht man sich aus (Speichern unter, Standardordner).
   * Die App merkt sich die Dateien in arbeiten/dateien.json. Ohne Dateizugriff (Browser, oder nach einem Update,
   * bevor der Zugriff wieder erlaubt ist) liegen sie unter projektdateien/<id>.biolabor im Sitzungsspeicher
   * (IndexedDB) und wandern auf die Festplatte, sobald der Zugriff da ist. */
  const ENDUNG = ".biolabor";
  const REGISTER = "arbeiten/dateien.json";
  const SITZ = "projektdateien";
  const desktop = () => Ablage.modus === "desktop";
  const norm = (x) => String(x || "").replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  const standardOrdner = () => norm(Z.einst.arOrdner || Ablage.basis + "/Schreibprojekte");
  const gleich = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
  function dateiname(name) {
    const n = String(name || "").replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 80);
    return (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? "Projekt" : n) + ENDUNG;
  }
  async function frei(abs) {
    if (!(await Ablage.absExistiert(abs))) return abs;
    const stamm = abs.slice(0, -ENDUNG.length);
    for (let i = 2; i < 500; i++) if (!(await Ablage.absExistiert(`${stamm} (${i})${ENDUNG}`))) return `${stamm} (${i})${ENDUNG}`;
    return `${stamm} ${Date.now()}${ENDUNG}`;
  }
  const ortText = (p) => (p.datei ? Ablage.nativ(p.datei) : desktop() ? "noch nicht gespeichert" : "nur in dieser Sitzung (Browser-Speicher)");

  let register = { dateien: [], migriert: [] };
  const registerSpeichern = () => (desktop() ? Ablage.schreibenJSON(REGISTER, register).catch(() => {}) : Promise.resolve());
  function registerSetzen(p) {
    register.dateien = register.dateien.filter((e) => e.id !== p.id && !gleich(e.datei, p.datei));
    if (p.datei) register.dateien.push({ id: p.id, datei: p.datei, name: p.name });
    return registerSpeichern();
  }

  function dateiInhalt(p) {
    const fehlt = p.dokumente.filter((m) => !S.doks[m.id]);
    if (fehlt.length) throw new Error(`${fehlt.length} Dokument(e) sind nicht geladen. Gespeichert wird nicht, damit nichts überschrieben wird.`);
    const kopie = { ...p };
    delete kopie.datei; delete kopie.fehlt;
    return JSON.stringify({ format: "biolabor-projekt", version: 1, gespeichert: jetzt(), projekt: kopie,
      dokumente: p.dokumente.map((m) => { const d = { ...S.doks[m.id] }; delete d.laufendeKi; return d; }) });
  }
  function dateiLesen(text, quelle) {
    let j;
    try { j = JSON.parse(text); } catch (_) { throw new Error(`„${quelle}“ ist keine lesbare Projektdatei.`); }
    if (j?.format !== "biolabor-projekt" || !j.projekt?.id) throw new Error(`„${quelle}“ ist keine BioLabor-Projektdatei.`);
    if (j.version > 1) throw new Error(`„${quelle}“ stammt aus einer neueren BioLabor-Version.`);
    const p = j.projekt, doks = {};
    for (const d of j.dokumente || []) if (d?.id) { d.chat ||= []; doks[d.id] = d; }
    Object.assign(p, { dokumente: (p.dokumente || []).filter((m) => doks[m.id]), analysen: p.analysen || [], literatur: p.literatur || [],
      notizen: p.notizen || "", art: p.art || "Hausarbeit", name: p.name || "Projekt" });
    for (const d of Object.values(doks)) if (!p.dokumente.some((m) => m.id === d.id)) p.dokumente.push({ id: d.id, titel: d.titel || "Dokument", woerter: 0, zitate: 0, hinweise: 0, geaendert: d.geaendert });
    p.ordner ||= `${kurzname(p.name, 40)}_${p.id.slice(-6)}`;
    return { p, doks };
  }

  /* Schreiben: immer die ganze Datei. Kommt während des Schreibens eine Änderung, wird danach genau einmal nachgeschrieben. */
  const schreibt = new Map();
  function dateiSchreiben(p) {
    const lauf = schreibt.get(p.id);
    if (lauf) { lauf.nochmal = true; return lauf.fertig; }
    const z = { nochmal: false };
    z.fertig = (async () => {
      try {
        do {
          z.nochmal = false;
          const text = dateiInhalt(p);
          if (desktop() && p.datei) await Ablage.absSchreiben(p.datei, text);
          else await Ablage.schreiben(`${SITZ}/${p.id}${ENDUNG}`, text);
        } while (z.nochmal);
      } finally { schreibt.delete(p.id); }
    })();
    schreibt.set(p.id, z);
    return z.fertig;
  }
  async function speichern(p) {
    if (!p || p.fehlt) return false;
    p.geaendert = jetzt();
    try {
      if (desktop() && !p.datei) { p.datei = await frei(standardOrdner() + "/" + dateiname(p.name)); await dateiSchreiben(p); await registerSetzen(p); }
      else await dateiSchreiben(p);
      return true;
    } catch (e) {
      zustand("Fehler beim Speichern");
      meldung("Projekt konnte nicht gespeichert werden: " + e.message, "fehler");
      return false;
    }
  }

  /* Tägliche Sicherung (die letzten 10 Tage) in BioLabor/.sicherung/<projekt-id>/: falls eine Datei kaputtgeht oder
   * versehentlich überschrieben wird. */
  async function sichern(p, text) {
    if (!desktop() || !p.datei) return;
    const ordner = `${Ablage.basis}/.sicherung/${p.id}`, heute = new Date().toISOString().slice(0, 10);
    try {
      if (await Ablage.absExistiert(`${ordner}/${heute}${ENDUNG}`)) return;
      await Ablage.absSchreiben(`${ordner}/${heute}${ENDUNG}`, text);
      const alt = (await Ablage.absListe(ordner)).filter((e) => !e.ordner && e.name.endsWith(ENDUNG)).map((e) => e.name).sort().slice(0, -10);
      for (const n of alt) await Ablage.fs.rm(`${ordner}/${n}`, { force: true }).catch(() => {});
    } catch (_) { /* Sicherung ist ein Zusatz */ }
  }

  async function laden() {
    const liste = [], doks = {}, texte = new Map();
    let geaendert = false;
    const dazu = (p, dd, datei, text) => {
      if (liste.some((x) => x.datei && datei && gleich(x.datei, datei))) return null;
      if (liste.some((x) => x.id === p.id)) { p.id = neueId("j"); p.neueId = true; }      // Kopie einer Datei, die schon offen ist
      p.datei = datei || null;
      Object.assign(doks, dd);
      liste.push(p);
      if (text) texte.set(p.id, text);
      return p;
    };
    if (desktop()) {
      register = (await Ablage.lesenJSON(REGISTER, null)) || { dateien: [], migriert: [] };
      register.dateien ||= []; register.migriert ||= [];
      // 1. Bekannte Projektdateien, wo immer sie liegen
      for (const e of register.dateien) {
        try {
          const text = await Ablage.absLesen(e.datei);
          const { p, doks: dd } = dateiLesen(text, e.datei);
          dazu(p, dd, e.datei, text);
        } catch (f) {
          liste.push({ id: e.id || neueId("j"), name: e.name || e.datei.split("/").pop().replace(ENDUNG, ""), datei: e.datei, art: "", dokumente: [], analysen: [], literatur: [],
            fehlt: /ENOENT/.test(f.message) ? "Datei nicht gefunden (verschoben, umbenannt oder gelöscht?)" : f.message });
        }
      }
      // 2. Projektdateien im Standardordner, die noch nicht in der Liste stehen (z. B. hineinkopiert)
      for (const e of await Ablage.absListe(standardOrdner())) {
        if (e.ordner || !e.name.toLowerCase().endsWith(ENDUNG)) continue;
        const abs = standardOrdner() + "/" + e.name;
        if (liste.some((x) => gleich(x.datei, abs))) continue;
        try { const text = await Ablage.absLesen(abs); const { p, doks: dd } = dateiLesen(text, e.name); if (dazu(p, dd, abs, text)) geaendert = true; } catch (_) { /* fremde Datei */ }
      }
      // 3. Was ohne Dateizugriff entstand (lag im Sitzungsspeicher und wurde gerade nach BioLabor/projektdateien kopiert)
      for (const e of await Ablage.liste(SITZ)) {
        if (e.ordner || !e.name.endsWith(ENDUNG)) continue;
        try {
          const { p, doks: dd } = dateiLesen(await Ablage.lesen(`${SITZ}/${e.name}`), e.name);
          const ziel = await frei(standardOrdner() + "/" + dateiname(p.name));
          if (!dazu(p, dd, ziel)) continue;
          Object.assign(S.doks, dd);
          await Ablage.absSchreiben(ziel, dateiInhalt(p));
          await Ablage.loeschen(`${SITZ}/${e.name}`);
          geaendert = true;
          setTimeout(() => meldung(`„${p.name}“ war nur in der Sitzung gespeichert und liegt jetzt in ${Ablage.nativ(ziel)}.`), 800);
        } catch (f) { console.warn("Sitzungsprojekt", e.name, f); }
      }
      // 4. Altes Format (arbeiten/<ordner>/projekt.json + dokumente/*.json) einmalig in eine Projektdatei umwandeln.
      //    Der alte Ordner bleibt als Sicherung liegen.
      for (const e of await Ablage.liste("arbeiten")) {
        if (!e.ordner || register.migriert.includes(e.name)) continue;
        const p = await Ablage.lesenJSON(`arbeiten/${e.name}/projekt.json`);
        if (!p?.id) continue;
        if (liste.some((x) => x.id === p.id)) { register.migriert.push(e.name); geaendert = true; continue; }
        p.ordner = e.name;
        const dd = {};
        for (const m of p.dokumente || []) {
          const d = await Ablage.lesenJSON(`arbeiten/${e.name}/dokumente/${m.id}.json`);
          if (d) { d.chat ||= []; dd[m.id] = d; }
        }
        p.dokumente = (p.dokumente || []).filter((m) => dd[m.id]);
        p.analysen ||= []; p.literatur ||= [];
        try {
          const ziel = await frei(standardOrdner() + "/" + dateiname(p.name));
          if (!dazu(p, dd, ziel)) continue;
          Object.assign(S.doks, dd);
          const inhalt = dateiInhalt(p);
          await Ablage.absSchreiben(ziel, inhalt);
          texte.set(p.id, inhalt);
          await Ablage.schreiben(`arbeiten/${e.name}/UMGEWANDELT.txt`, `Dieses Projekt wurde am ${new Date().toLocaleString("de-DE")} in eine Projektdatei umgewandelt:\r\n${Ablage.nativ(ziel)}\r\n\r\nDieser Ordner ist nur noch eine Sicherung und wird von BioLabor nicht mehr gelesen.\r\n`).catch(() => {});
          register.migriert.push(e.name);
          geaendert = true;
        } catch (f) { meldung(`Projekt „${p.name}“ ließ sich nicht umwandeln: ${f.message}`, "fehler"); }
      }
    } else {
      for (const e of await Ablage.liste(SITZ)) {
        if (e.ordner || !e.name.endsWith(ENDUNG)) continue;
        try { const { p, doks: dd } = dateiLesen(await Ablage.lesen(`${SITZ}/${e.name}`), e.name); dazu(p, dd, null); } catch (_) { /* kaputt */ }
      }
    }
    Object.assign(S.doks, doks);
    const bekannt = new Set(liste.map((p) => p.id));
    S.liste = [...liste, ...S.liste.filter((p) => !bekannt.has(p.id))];
    for (const p of liste) if (p.neueId) { delete p.neueId; await speichern(p); geaendert = true; }
    if (desktop()) {
      for (const p of liste) if (p.datei && !p.fehlt && !register.dateien.some((e) => e.id === p.id)) register.dateien.push({ id: p.id, datei: p.datei, name: p.name });
      if (geaendert) await registerSpeichern();
      for (const p of liste) if (texte.has(p.id)) sichern(p, texte.get(p.id));
    }
  }

  async function anlegen({ name, art, beschreibung, vorlage }) {
    const id = neueId("j");
    const p = { id, ordner: `${kurzname(name, 40)}_${id.slice(-6)}`, name, art: art || "Hausarbeit", beschreibung: beschreibung || "",
      ziel: 0, abgabe: "", erstellt: jetzt(), geaendert: jetzt(), analysen: [], literatur: [], dokumente: [], notizen: "", ki: null, datei: null };
    if (desktop()) p.datei = await frei(standardOrdner() + "/" + dateiname(name));
    S.liste.push(p);
    await dokAnlegen(p, vorlage && vorlage !== "leer" ? "Haupttext" : "Entwurf", vorlage || "leer");
    if (p.datei) await registerSetzen(p);
    return p;
  }

  async function dokAnlegen(p, titel, vorlage = "leer") {
    const d = { id: neueId("d"), titel: titel || "Neues Dokument", html: (VORLAGEN[vorlage] || VORLAGEN.leer).html, pruefung: null, chat: [],
      erstellt: jetzt(), geaendert: jetzt() };
    S.doks[d.id] = d;
    p.dokumente.push({ id: d.id, titel: d.titel, woerter: 0, zitate: 0, hinweise: 0, geaendert: d.geaendert });
    await speichern(p);
    return d;
  }

  async function dokLaden(p, did) { return S.doks[did] || null; }

  const timer = {};
  function dokSpeichernBald(p, d, ms = 700) {
    clearTimeout(timer[d.id]);
    zustand("ungespeichert");
    timer[d.id] = setTimeout(() => dokSpeichern(p, d), ms);
  }
  async function dokSpeichern(p, d) {
    clearTimeout(timer[d.id]);
    delete timer[d.id];
    const ed = $("#ar-seite");
    if (ed && ed.dataset.did === d.id) d.html = dokHtml(ed);
    d.geaendert = jetzt();
    const meta = p.dokumente.find((x) => x.id === d.id);
    if (meta) Object.assign(meta, { titel: d.titel, woerter: woerter(d.html), zitate: zitierteIds(d.html).length,
      hinweise: (d.pruefung?.hinweise || []).filter((h) => !h.erledigt).length, geaendert: d.geaendert });
    if (await speichern(p)) zustand(desktop() ? "gespeichert" : "nur in der Sitzung gespeichert");
    seitenVorschauBald();
  }
  /* Beim Schließen/Neuladen der App: alles, was noch auf seinen Speicher-Zeitpunkt wartet, sofort schreiben. */
  function sofortSpeichern() {
    for (const did of Object.keys(timer)) {
      if (did === "notiz") continue;
      const p = S.liste.find((x) => x.dokumente.some((m) => m.id === did)), d = S.doks[did];
      if (p && d) dokSpeichern(p, d);
    }
    if (timer.notiz) { clearTimeout(timer.notiz); delete timer.notiz; const { p } = aktuell(); if (p) speichern(p); }
  }
  function zustand(text) { const el = $("#ar-zustand"); if (el) el.textContent = text; }

  // ================================================================ Text-Hilfen
  const html2dom = (html) => { const t = document.createElement("div"); t.innerHTML = html || ""; return t; };
  /* Formeln als Quelltext ($…$ bzw. [Reaktion: …]) oder ganz weg (zum Wörterzählen). */
  function formelnErsetzen(wurzel, alsQuelle = true) {
    wurzel.querySelectorAll(".ar-formel,.ar-formel-block").forEach((f) => f.replaceWith(alsQuelle ? Formeln.alsText(f) : " "));
    wurzel.querySelectorAll(".ar-molekuel").forEach((f) => f.replaceWith(alsQuelle ? Molekuel.alsText(f) : " "));
    return wurzel;
  }
  function reinText(html, { ohneVerzeichnis = true, formeln = true, ohneKi = true } = {}) {
    const t = formelnErsetzen(html2dom(html), formeln);
    if (ohneVerzeichnis) t.querySelectorAll(".ar-litverz,.ar-ivz").forEach((x) => x.remove());
    t.querySelectorAll(ohneKi ? ".ar-ki-block" : ".ar-ki-block button").forEach((x) => x.remove());   // Notizen, Aufgaben, Bewertungen der KI
    t.querySelectorAll("p,h1,h2,h3,li,blockquote,tr,div").forEach((x) => x.append("\n"));
    return t.textContent.replace(/ /g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }
  const woerter = (html) => (reinText(html, { formeln: false }).match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
  function zitierteIds(html) {
    const ids = [];
    html2dom(html).querySelectorAll(".ar-zit").forEach((z) => { for (const id of (z.dataset.lit || "").split(" ")) if (id && !ids.includes(id)) ids.push(id); });
    return ids;
  }
  /* Absätze mit Kennung A1, A2 … für die KI. */
  function absaetze(wurzel) {
    const liste = [];
    const fe = wurzel.id === "ar-seite" ? freiEbene() : null;
    [...wurzel.querySelectorAll("h1,h2,h3,p,li,blockquote,td,th,.ar-formel-block,.ar-molekuel,.ar-bild figcaption,.ar-diagramm,.ar-tabelle figcaption"),
      ...(fe ? fe.querySelectorAll(".ar-bild figcaption,.ar-diagramm") : [])].forEach((el) => {
      if (el.closest(".ar-ki-block")) return;
      if (el.classList.contains("ar-diagramm")) { const g = DokDiagramm.lesen(el); if (g) liste.push({ el, text: `Abbildung ${el.querySelector(".ar-abb-nr")?.textContent || ""}Diagramm (${g.art}) „${g.titel || ""}“, x: ${g.xAchse || "-"}, y: ${g.yAchse || "-"}, Daten: ${String(g.daten).replace(/\n/g, " | ")}`, art: "abbildung" }); return; }
      if (el.tagName === "FIGCAPTION" && el.closest(".ar-tabelle")) { liste.push({ el, text: `Tabelle ${el.textContent.trim()}`, art: "tabelle" }); return; }
      if (el.closest(".ar-litverz,.ar-ivz,.ar-ki-block") || el.querySelector("p,li")) return;
      if (el.tagName === "FIGCAPTION") { liste.push({ el, text: `Abbildung (Bild) ${el.textContent.trim()}`, art: "abbildung" }); return; }
      if (el.classList.contains("ar-molekuel")) { liste.push({ el, text: `Abbildung ${el.querySelector(".ar-abb-nr")?.textContent || ""}${Molekuel.alsText(el).trim()}`, art: "abbildung" }); return; }
      if (el.classList.contains("ar-formel-block")) { liste.push({ el, text: Formeln.alsText(el).trim() + ` (Gleichung ${el.querySelector(".ar-formel-nr")?.textContent || ""})`, art: "formel" }); return; }
      const t = formelnErsetzen(el.cloneNode(true)).textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim();
      if (t) liste.push({ el, text: t, art: el.tagName.toLowerCase() });
    });
    return liste;
  }

  /* Eingefügtes HTML (z. B. aus Word) auf erlaubte Tags reduzieren, alle Attribute weg. */
  const ERLAUBT = new Set(["P", "H1", "H2", "H3", "B", "STRONG", "I", "EM", "U", "SUP", "SUB", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "BLOCKQUOTE", "BR"]);
  /* Reiner Text: Leerzeile trennt Absätze, einzelne Zeilenumbrüche bleiben als <br>. */
  function textAbsaetze(text) {
    return text.replace(/\r/g, "").split(/\n[ \t]*\n+/).map((a) => a.trim()).filter(Boolean)
      .map((a) => `<p>${esc(a).replace(/\n/g, "<br>")}</p>`).join("");
  }
  /* Struktur aufräumen, damit jede Zeile einem Absatz gehört: lose Texte in <p>, <p> an Leerzeilen (<br><br>) teilen,
     klassenlose <div> auflösen. Ändert nur die Gliederung, nicht den Text. */
  const BLOCK = /^(P|H1|H2|H3|H4|H5|H6|UL|OL|LI|BLOCKQUOTE|TABLE|FIGURE|DIV|SECTION|ARTICLE|PRE|HR)$/;
  function normalisieren(ed) {
    let geaendertJa = loseBilder(ed);
    ed.querySelectorAll(".ar-gewaehlt").forEach((x) => x.classList.remove("ar-gewaehlt"));
    ed.querySelectorAll(":scope > div:not([class]), :scope > section, :scope > article").forEach((dv) => {
      if ([...dv.children].some((x) => BLOCK.test(x.tagName))) dv.replaceWith(...dv.childNodes);
      else { const p = document.createElement("p"); p.append(...dv.childNodes); dv.replaceWith(p); }
      geaendertJa = true;
    });
    let lose = [];
    const packen = () => { if (lose.some((n) => n.nodeType === 1 || n.textContent.trim())) { const p = document.createElement("p"); lose[0].before(p); p.append(...lose); geaendertJa = true; } lose = []; };
    [...ed.childNodes].forEach((n) => { if (n.nodeType === 3 || (n.nodeType === 1 && !BLOCK.test(n.tagName) && !n.className)) lose.push(n); else packen(); });
    packen();
    ed.querySelectorAll(":scope > p").forEach((p) => {
      if (!/<br>\s*(<br>\s*)+/i.test(p.innerHTML)) return;
      const teile = p.innerHTML.split(/<br>\s*(?:<br>\s*)+/i).filter((x) => x.replace(/<br>|\s|&nbsp;/g, ""));
      if (teile.length < 2) return;
      const stil = p.getAttribute("style");
      p.replaceWith(...teile.map((t) => { const q = document.createElement("p"); q.innerHTML = t.replace(/^(<br>\s*)+|(<br>\s*)+$/g, ""); if (stil) q.setAttribute("style", stil); return q; }));
      geaendertJa = true;
    });
    return geaendertJa;
  }
  /* Ein <img> ohne Bildrahmen (z. B. aus dem Browser hineingezogen oder aus einem alten Dokument) hätte keine
     Breitengrenze und ragte über die Seite hinaus: in <figure class="ar-bild"> packen wie ein eingefügtes Bild. */
  const BILD_HUELLE = ".ar-bild,.ar-molekuel,.ar-formel,.ar-formel-block,.ar-diagramm,.ar-ki-block";
  function loseBilder(ed) {
    const lose = [...ed.querySelectorAll("img")].filter((im) => !im.closest(BILD_HUELLE) && !im.closest("td,th"));
    for (const im of lose) {
      let block = im; while (block.parentElement && block.parentElement !== ed) block = block.parentElement;
      const f = document.createElement("figure");
      f.className = "ar-bild lay-oben aus-mitte ohne-titel"; f.setAttribute("contenteditable", "false"); f.setAttribute("draggable", "true");
      const w = parseFloat(im.getAttribute("width")) || im.naturalWidth || 0;
      f.style.width = w ? Math.max(10, Math.min(100, (w / 624) * 100)).toFixed(0) + "%" : "60%";
      const neu = document.createElement("img"); neu.src = im.getAttribute("src") || ""; neu.alt = im.getAttribute("alt") || "Bild"; f.append(neu);
      f.insertAdjacentHTML("beforeend", '<figcaption contenteditable="true"><span class="ar-abb-nr" contenteditable="false"></span>Bild</figcaption>');
      if (block === im) im.replaceWith(f);
      else { im.remove(); if (!block.textContent.trim() && !block.querySelector("img,svg,math,.ar-formel")) block.replaceWith(f); else block.after(f); }
    }
    return lose.length > 0;
  }
  function saeubern(html) {
    const quelle = new DOMParser().parseFromString(html, "text/html").body;
    const ziel = document.createElement("div");
    const kopiere = (von, nach) => {
      for (const n of von.childNodes) {
        if (n.nodeType === 3) { nach.append(n.textContent); continue; }
        if (n.nodeType !== 1 || /^(SCRIPT|STYLE|META|LINK|TITLE|XML)$/.test(n.tagName)) continue;
        if (n.tagName === "IMG" && /^(data:image\/|https:\/\/)/.test(n.getAttribute("src") || "")) {
          const f = document.createElement("figure"); f.className = "ar-bild lay-oben aus-mitte ohne-titel"; f.setAttribute("contenteditable", "false"); f.setAttribute("draggable", "true");
          const w = parseFloat(n.getAttribute("width")); f.style.width = w ? Math.min(100, w / 6.24).toFixed(0) + "%" : "60%";
          const im = document.createElement("img"); im.src = n.getAttribute("src"); im.alt = n.getAttribute("alt") || ""; f.append(im);
          f.insertAdjacentHTML("beforeend", '<figcaption contenteditable="true"><span class="ar-abb-nr" contenteditable="false"></span>Bild</figcaption>');
          ziel.append(f); continue;
        }
        if (ERLAUBT.has(n.tagName)) { const k = document.createElement(n.tagName); nach.append(k); kopiere(n, k); }
        else if (/^(H4|H5|H6)$/.test(n.tagName)) { const k = document.createElement("h3"); nach.append(k); kopiere(n, k); }
        else if (/^(DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|DD|DT|FIGCAPTION|CAPTION|PRE)$/.test(n.tagName) && nach === ziel) {
          if ([...n.children].some((x) => /^(P|H\d|UL|OL|TABLE|BLOCKQUOTE|DIV|SECTION|ARTICLE|PRE)$/.test(x.tagName))) kopiere(n, nach);
          else if (n.textContent.trim()) { const k = document.createElement("p"); nach.append(k); kopiere(n, k); }
        } else kopiere(n, nach);
      }
    };
    kopiere(quelle, ziel);
    return ziel.innerHTML;
  }

  // ================================================================ Zitate und Literaturverzeichnis
  const litVon = (p, id) => p.literatur.find((t) => t.id === id) || (c.merkliste?.() || []).find((t) => t.id === id);
  function verweis(t) {
    const autoren = String(t.autoren || "").replace(/\.$/, "").split(",").map((a) => a.trim()).filter(Boolean);
    const a = autoren.length > 6 ? autoren.slice(0, 6).join(", ") + ", et al." : autoren.join(", ") + (autoren.length ? "." : "");
    return `${a} ${t.titel}. ${t.journal ? t.journal + ". " : ""}${t.jahr || "o. J."}.${t.doi ? ` doi:${t.doi}` : t.pmid ? ` PMID: ${t.pmid}` : ""}`.trim();
  }
  /* Nummern nach erster Nennung, Verzeichnis neu schreiben, falls vorhanden. */
  function nummerieren(p, ed, { verzeichnis = false } = {}) {
    const reihe = [];
    ziehbar(ed);
    ed.querySelectorAll(".ar-zit").forEach((z) => {
      const ids = (z.dataset.lit || "").split(" ").filter(Boolean);
      ids.forEach((id) => { if (!reihe.includes(id)) reihe.push(id); });
      const n = ids.map((id) => reihe.indexOf(id) + 1).sort((x, y) => x - y);
      const text = `[${n.join(", ")}]`;
      if (z.textContent !== text) z.textContent = text;
    });
    const ivz = ed.querySelector(".ar-ivz");
    if (ivz) {
      const kopf = $$("h2,h3", ed).filter((h) => !h.closest(".ar-litverz,.ar-ivz") && h.textContent.trim());
      const html = `<h2>Inhalt</h2><ol class="ar-ivz-liste">${kopf.map((h, i) => `<li class="${h.tagName === "H3" ? "unter" : ""}" data-ziel="${i}">${esc(h.textContent.trim())}</li>`).join("")}</ol>`;
      if (ivz.innerHTML !== html) ivz.innerHTML = html;
    }
    tabellenEinhuellen(ed);
    ed.querySelectorAll(".ar-tab-nr").forEach((n, i) => { if (n.textContent !== `Tab. ${i + 1}: `) n.textContent = `Tab. ${i + 1}: `; });
    const fe = ed.id === "ar-seite" ? freiEbene() : null;
    let abb = [...ed.querySelectorAll(".ar-abb-nr"), ...(fe ? fe.querySelectorAll(".ar-abb-nr") : [])].filter((n) => !n.closest(".ohne-titel"));
    if (fe?.querySelector(".ar-abb-nr") && ed.isConnected) {        // Reihenfolge wie auf den Seiten: von oben nach unten, dann links nach rechts
      const lage = new Map(abb.map((n) => { const r = (n.closest(ABB_WAHL + ",.ar-molekuel") || n).getBoundingClientRect(); return [n, [Math.round(r.top), r.left]]; }));
      abb = abb.sort((a, b) => lage.get(a)[0] - lage.get(b)[0] || lage.get(a)[1] - lage.get(b)[1]);
    }
    abb.forEach((n, i) => { if (n.textContent !== `Abb. ${i + 1}: `) n.textContent = `Abb. ${i + 1}: `; });
    ed.querySelectorAll(".ar-formel-block .ar-formel-nr").forEach((n, i) => { if (n.textContent !== `(${i + 1})`) n.textContent = `(${i + 1})`; });
    LernKi.nummerieren(ed);
    let v = ed.querySelector(".ar-litverz");
    if (!v && !verzeichnis) return reihe;
    const html = `<h2>Literatur</h2>${reihe.length ? `<ol>${reihe.map((id) => { const t = litVon(p, id); return `<li>${esc(t ? verweis(t) : "Quelle nicht mehr im Projekt (" + id + ")")}</li>`; }).join("")}</ol>`
      : "<p>Noch keine Zitate im Text.</p>"}`;
    if (!v) { v = document.createElement("div"); v.className = "ar-litverz"; v.contentEditable = "false"; ed.append(v); ed.append(Object.assign(document.createElement("p"), { innerHTML: "<br>" })); }
    if (v.innerHTML !== html) v.innerHTML = html;
    return reihe;
  }
  function litVerknuepfen(p, t) {
    if (p.literatur.some((x) => x.id === t.id)) return false;
    const { erklaerung, notiz, ...rest } = t;
    p.literatur.push({ ...rest, notiz: notiz || "", zeit: jetzt() });
    return true;
  }

  // ================================================================ Analysen (aus dem Bereich „Analysen“)
  async function analyseHolen(pid) {
    if (S.analysen[pid]) return S.analysen[pid];
    try { S.analysen[pid] = await c.analyseInfo(pid); } catch (_) { S.analysen[pid] = null; }
    return S.analysen[pid];
  }
  function analysenText(p, n = 5000) {
    return p.analysen.map((pid) => {
      const a = S.analysen[pid];
      if (!a) return "";
      return `ANALYSE „${a.name}“${a.beschreibung ? ": " + kuerze(a.beschreibung, 300) : ""}\n` + a.auswertungen.map((t) =>
        `- ${t.titel} (${t.methode})${t.kennzahlen.length ? ": " + t.kennzahlen.map((k) => `${k.name} ${k.wert}`).join(", ") : ""}` +
        (t.einordnung ? `\n  Einordnung: ${kuerze(t.einordnung.replace(/\s+/g, " "), 500)}` : "")).join("\n");
    }).filter(Boolean).join("\n\n").slice(0, n);
  }

  // ================================================================ KI: Projekt-Zusammenfassung
  const REGELN = `Du bist ein wissenschaftlicher Schreibassistent für eine Person, die Biotechnologie studiert und Bioinformatik als Hobby lernt. ` +
    `Antworte auf Deutsch, sachlich und präzise. Trenne klar zwischen dem, was in Text, Analysen oder Quellen steht, und deiner eigenen Einschätzung. ` +
    `Erfinde keine Quellen, Zahlen oder Zitate. Von Quellen kennst du nur Titel und Abstract.`;

  const litKurz = (liste, vorsatz = "Q", n = 900) => liste.map((t, i) =>
    `[${vorsatz}${i + 1}] ${t.titel} (${(t.autoren || "").split(",")[0] || "?"} et al., ${t.journal || "?"} ${t.jahr || "?"}${t.preprint ? ", Preprint" : ""})\n` +
    (t.abstract ? kuerze(t.abstract, n) : "(kein Abstract)")).join("\n\n");

  async function zusammenfassen(p) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    S.arbeit = "Die KI liest Dokumente, Analysen und Literatur …";
    c.renderHaupt();
    try {
      await Promise.all(p.analysen.map(analyseHolen));
      const doks = [];
      for (const m of p.dokumente) { const d = await dokLaden(p, m.id); if (d) doks.push(`DOKUMENT „${d.titel}“ (${m.woerter} Wörter):\n${kuerze(reinText(d.html), 6000)}`); }
      const text = await KI.frage(`${REGELN}\n\nPROJEKT: ${p.name} (${p.art})\nBESCHREIBUNG: ${p.beschreibung || "–"}\n` +
        `${p.ziel ? `ZIEL: ${p.ziel} Wörter\n` : ""}${p.abgabe ? `ABGABE: ${p.abgabe}\n` : ""}${p.notizen ? `NOTIZEN: ${kuerze(p.notizen, 1500)}\n` : ""}\n` +
        `${doks.join("\n\n") || "Noch kein Text geschrieben."}\n\nEIGENE ANALYSEN:\n${analysenText(p) || "keine verknüpft"}\n\n` +
        `VERKNÜPFTE LITERATUR:\n${litKurz(p.literatur, "Q", 500) || "keine"}\n\n` +
        `AUFGABE: Fasse den Stand dieses Projekts zusammen. Gliedere mit fetten Zwischenzeilen: **Worum es geht** (2 Sätze), ` +
        `**Stand des Textes** (was steht schon, was fehlt), **Was die eigenen Analysen beitragen**, **Literaturlage** (mit [Q-Nr]), ` +
        `**Lücken und Risiken** (fachlich und formal), **Nächste Schritte** (3 konkrete Punkte). Höchstens 350 Wörter.`);
      p.ki = { text, zeit: jetzt() };
      await speichern(p);
    } catch (f) {
      meldung("Zusammenfassung fehlgeschlagen: " + f.message, "fehler");
    } finally {
      S.arbeit = null;
      c.renderHaupt();
    }
  }

  // ================================================================ KI: Text prüfen und mit Literatur abgleichen
  function jsonAus(text) {
    const s = String(text || "").replace(/```(?:json)?/g, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (_) { return null; }
  }
  function schritt(t) { S.arbeit = t; kiNeu(); }

  async function pruefen(p, d, { nurAuswahl = false } = {}) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    if (S.laufend) return;
    const ed = $("#ar-seite");
    if (ed) d.html = dokHtml(ed);
    const wurzel = ed || html2dom(d.html);
    let liste = absaetze(wurzel);
    if (nurAuswahl) {
      const r = S.bereich;
      const drin = r && !r.collapsed ? liste.filter((x) => r.intersectsNode(x.el)) : [];
      if (!drin.length) { meldung("Erst eine Textstelle markieren (oder den Cursor in einen Absatz setzen).", "fehler"); return; }
      liste = drin;
    }
    if (!liste.length) { meldung("Das Dokument ist noch leer.", "fehler"); return; }
    let textTeil = "", gekuerzt = false;
    for (const [i, a] of liste.entries()) {
      const z = `[A${i + 1}]${/^h/.test(a.art) ? " (Überschrift)" : ""} ${a.text}\n`;
      if (textTeil.length + z.length > 24000) { gekuerzt = true; break; }
      textTeil += z;
    }
    const ctrl = new AbortController();
    S.laufend = ctrl;
    const suche = S.pruefOpt.neu && Netz?.kann();
    const neu = [], anfragen = [];
    try {
      await Promise.all(p.analysen.map(analyseHolen));
      if (suche) {
        schritt("1/3 Die KI sucht passende Suchbegriffe …");
        const a = jsonAus(await KI.frage(`${REGELN}\n\nTEXT:\n${kuerze(textTeil, 12000)}\n\nAUFGABE: Nenne 2 bis 4 Suchanfragen für Europe PMC (englisch, Fachbegriffe, ` +
          `gern mit AND/OR und Anführungszeichen, keine Feldnamen), mit denen man aktuelle Arbeiten findet, die die zentralen fachlichen Aussagen des Textes bestätigen ` +
          `oder widerlegen könnten. Antworte nur mit JSON: {"suchen":["…"]}`, { signal: ctrl.signal }));
        anfragen.push(...(a?.suchen || []).filter((x) => typeof x === "string" && x.trim()).slice(0, 4));
        schritt(`2/3 Sucht in Europe PMC (${anfragen.length} Anfragen) …`);
        const bekannt = new Set(p.literatur.map((t) => t.id));
        for (const q of anfragen) {
          try {
            for (const t of await c.literaturHolen(q, { anzahl: 6, vonJahr: S.pruefOpt.vonJahr })) {
              if (!bekannt.has(t.id) && t.abstract && neu.length < 18) { bekannt.add(t.id); neu.push(t); }
            }
          } catch (f) { meldung(`Suche „${kuerze(q, 40)}“ fehlgeschlagen: ${f.message}`, "fehler"); }
        }
      }
      const quellen = [...p.literatur, ...neu];
      schritt(`${suche ? "3/3 " : ""}Die KI gleicht den Text mit ${quellen.length} Quelle${quellen.length === 1 ? "" : "n"} ab …`);
      const zitiert = zitierteIds(d.html);
      const zitInfo = zitiert.length ? `IM TEXT ZITIERT (Nummer im Text → Quelle): ${zitiert.map((id, i) => `[${i + 1}] = Q${quellen.findIndex((t) => t.id === id) + 1 || "?"}`).join(", ")}` : "Im Text wird noch nichts zitiert.";
      const antwort = await KI.frage(`${REGELN}\n\nDu prüfst einen Text (${p.art}) streng auf fachliche Fehler und vergleichst ihn mit den Quellen. ` +
        `Melde nur, was du begründen kannst. Wenn ein Hinweis auf deinem eigenen Wissen statt auf einer Quelle beruht, setze "grundlage":"eigenes Wissen". ` +
        `Nenne Quellen nur mit ihrer Kennung aus der Liste (Q1, Q2 …). Prüfe auch, ob Zahlen im Text zu den eigenen Analysen passen und ob zitierte Quellen die Aussage stützen.\n\n` +
        `TEXT (Absätze mit Kennung):\n${textTeil}\n${zitInfo}\n\nEIGENE ANALYSEN:\n${analysenText(p, 4000) || "keine verknüpft"}\n\n` +
        `QUELLEN (Q1–Q${p.literatur.length} sind mit dem Projekt verknüpft${neu.length ? `, Q${p.literatur.length + 1}–Q${quellen.length} sind neu gefunden ab ${S.pruefOpt.vonJahr}` : ""}):\n${litKurz(quellen) || "keine"}\n\n` +
        `AUFGABE: Antworte nur mit JSON in dieser Form:\n{"hinweise":[{"absatz":"A3","stelle":"wörtliches Zitat aus dem Absatz, höchstens 15 Wörter",` +
        `"art":"fachfehler|widerspruch|veraltet|beleg_fehlt|zitat_passt_nicht|ungenau|sprache","schwere":"hoch|mittel|gering",` +
        `"text":"was falsch oder fraglich ist, 1–3 Sätze","vorschlag":"bessere Formulierung oder was zu tun ist","quellen":["Q2"],"grundlage":"Quelle|eigenes Wissen"}],` +
        `"fazit":"2–3 Sätze zum Gesamteindruck"}\nHöchstens 12 Hinweise, die wichtigsten zuerst. Rechtschreibung nur, wenn sie den Sinn ändert.`, { signal: ctrl.signal });
      const j = jsonAus(antwort);
      const hinweise = (j?.hinweise || []).filter((h) => h && h.text).map((h) => ({
        id: neueId("h"), absatz: String(h.absatz || ""), stelle: String(h.stelle || ""), art: String(h.art || "hinweis"),
        schwere: ["hoch", "mittel", "gering"].includes(h.schwere) ? h.schwere : "mittel", text: String(h.text), vorschlag: String(h.vorschlag || ""),
        quellen: (Array.isArray(h.quellen) ? h.quellen : []).map((q) => quellen[parseInt(String(q).replace(/\D/g, ""), 10) - 1]?.id).filter(Boolean),
        grundlage: String(h.grundlage || ""), erledigt: false }));
      const rang = { hoch: 0, mittel: 1, gering: 2 };
      hinweise.sort((x, y) => rang[x.schwere] - rang[y.schwere]);
      d.pruefung = { zeit: jetzt(), hinweise, fazit: j ? String(j.fazit || "") : String(antwort || ""), gekuerzt, auswahl: nurAuswahl,
        anfragen, neu, suche: !!suche, quellen: quellen.map((t) => t.id), ohneJson: !j };
      S.kiReiter = "pruefen";
      await dokSpeichern(p, d);
    } catch (f) {
      if (f.message !== "abgebrochen") meldung("Prüfung fehlgeschlagen: " + f.message, "fehler");
    } finally {
      S.laufend = null;
      S.arbeit = null;
      kiNeu();
      markierungen(d);
    }
  }

  async function chat(p, d, frage) {
    if (!KI.kann() || S.laufend || !frage.trim()) return;
    const ed = $("#ar-seite");
    if (ed) d.html = dokHtml(ed);
    d.chat.push({ rolle: "du", text: frage, zeit: jetzt() });
    const antwort = { rolle: "ki", wer: "Schreibassistent", text: "", zeit: jetzt(), laeuft: true };
    d.chat.push(antwort);
    const ctrl = new AbortController();
    S.laufend = ctrl;
    S.kiReiter = "chat";
    kiNeu();
    const auswahl = S.bereich && !S.bereich.collapsed ? S.bereich.toString().trim() : "";
    const schreibt = !!d.kiSchreibt && !!ed;                     // Schalter „KI schreibt ins Dokument“
    const bl = schreibt ? LernKi.bloecke(ed, d) : null;
    const kontext = `${REGELN}\n\nPROJEKT: ${p.name} (${p.art})\n` +
      (schreibt ? `DOKUMENT „${d.titel}“ in Blöcken:\n${bl.text || "(noch leer)"}\n\n` : `DOKUMENT „${d.titel}“:\n${kuerze(reinText(d.html, { ohneKi: false }), 16000)}\n\n`) +
      (auswahl ? `MARKIERTE STELLE: „${kuerze(auswahl, 1500)}“\n\n` : "") +
      `EIGENE ANALYSEN:\n${analysenText(p, 3000) || "keine"}\n\nLITERATUR DES PROJEKTS:\n${litKurz(p.literatur, "Q", 500) || "keine"}` +
      (schreibt ? `\n\n${LernKi.CHAT_REGELN}` : "");
    const verlauf = d.chat.filter((m) => m.text && !m.laeuft).slice(-10);
    while (verlauf.length && verlauf[0].rolle !== "du") verlauf.shift();
    const nachrichten = verlauf.map((m, i) => ({ role: m.rolle === "du" ? "user" : "assistant", content: i === 0 ? `${kontext}\n\nFRAGE: ${m.text}` : m.text }));
    let roh = "", bewerten = [];
    try {
      roh = await KI.frage(nachrichten, { signal: ctrl.signal,
        onText: ({ text }) => {
          antwort.text = schreibt ? LernKi.sichtbar(text) : text;
          const el = $("#ar-chat-letzte");
          if (el) {
            el.innerHTML = md(antwort.text) + (schreibt && LernKi.schreibtGerade(text) ? '<p class="leise klein">✎ schreibt ins Dokument …</p>' : "");
            const w = $("#ar-ki-inhalt"); if (w) w.scrollTop = w.scrollHeight;
          }
        } });
      antwort.text = roh;
      if (schreibt) bewerten = await LernKi.chatAktionen(p, d, antwort, roh, bl.karte);
    } catch (f) {
      antwort.text = f.message === "abgebrochen" ? (antwort.text ? antwort.text + "\n\n*(abgebrochen)*" : "*(abgebrochen)*") : `*KI-Fehler: ${f.message}*`;
    } finally {
      delete antwort.laeuft;
      S.laufend = null;
      await dokSpeichern(p, d);
      kiNeu();
    }
    for (const nr of bewerten) {                                  // „bewerte Aufgabe 2“ aus dem Chat
      const aid = LernKi.nrZuAid(nr);
      if (!aid) { meldung(`Aufgabe ${nr} gibt es im Dokument nicht.`, "fehler"); continue; }
      if ((await LernKi.bewerten(p, d, aid)) === "abgebrochen") break;
    }
  }

  // ================================================================ Markieren im Text (CSS Custom Highlight API)
  function stelleFinden(ed, stelle) {
    if (!stelle || !ed) return null;
    const knoten = [];
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(".ar-litverz,.ar-ivz,.ar-formel,.ar-formel-block,.ar-molekuel,.ar-ki-block") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    let gesamt = "";
    for (let n = w.nextNode(); n; n = w.nextNode()) { knoten.push({ n, start: gesamt.length }); gesamt += n.data; }
    const norm = (s) => s.replace(/[ \s]+/g, " ").toLowerCase();
    // Abbildung normierter Positionen auf echte Positionen
    let flach = "", karte = [];
    for (let i = 0; i < gesamt.length; i++) {
      const ch = /[ \s]/.test(gesamt[i]) ? " " : gesamt[i].toLowerCase();
      if (ch === " " && flach.endsWith(" ")) continue;
      flach += ch; karte.push(i);
    }
    let such = norm(stelle).trim().replace(/^[„"“'»]+|[“"”'«.]+$/g, "");
    let pos = flach.indexOf(such);
    if (pos < 0 && such.length > 30) { such = such.slice(0, 30); pos = flach.indexOf(such); }
    if (pos < 0) return null;
    const von = karte[pos], bis = karte[pos + such.length - 1] + 1;
    const wo = (i, ende) => { for (let k = knoten.length - 1; k >= 0; k--) if (knoten[k].start <= i - (ende ? 1 : 0)) return { n: knoten[k].n, o: i - knoten[k].start }; return null; };
    const a = wo(von, false), b = wo(bis, true);
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(a.n, Math.min(a.o, a.n.length)); r.setEnd(b.n, Math.min(b.o, b.n.length));
    return r;
  }
  function markierungen(d) {
    if (!window.CSS?.highlights || !window.Highlight) return;
    const ed = $("#ar-seite");
    CSS.highlights.delete("ar-warn"); CSS.highlights.delete("ar-fokus");
    if (!ed || !d?.pruefung) return;
    const rs = d.pruefung.hinweise.filter((h) => !h.erledigt).map((h) => stelleFinden(ed, h.stelle)).filter(Boolean);
    if (rs.length) CSS.highlights.set("ar-warn", new Highlight(...rs));
  }
  function zeigeStelle(d, h) {
    const ed = $("#ar-seite");
    const r = stelleFinden(ed, h.stelle);
    S.fokus = h.id;
    if (!r) { meldung("Die Stelle steht so nicht mehr im Text.", ""); kiNeu(); return; }
    if (window.CSS?.highlights && window.Highlight) CSS.highlights.set("ar-fokus", new Highlight(r));
    const box = r.getBoundingClientRect(), haupt = $("#haupt");
    if (haupt) haupt.scrollBy({ top: box.top - haupt.getBoundingClientRect().top - 160, behavior: "smooth" });
    kiNeu();
  }

  // ================================================================ Darstellung
  const pfadLeiste = (...teile) => `<div class="pfad">${teile.map((t, i) => (i ? "<span>›</span>" : "") + t).join("")}</div>`;
  const arbeitBand = () => (S.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div>${esc(S.arbeit)}</div>` : "");
  const modul = (id, titel, inhalt, extra = "", breite = 6) => `<section class="modul" style="grid-column:span ${breite}" data-modul="ar-${id}" aria-label="${esc(titel)}">
    <div class="modul-kopf"><div class="modul-titel" style="cursor:default"><h2>${esc(titel)}</h2></div><div class="aktionen">${extra}</div></div>
    <div class="modul-inhalt">${inhalt}</div></section>`;
  const summe = (p, k) => p.dokumente.reduce((s, m) => s + (m[k] || 0), 0);
  function tageBis(datum) {
    if (!datum) return null;
    const ziel = new Date(datum + "T23:59:59"), heute = new Date();
    return Math.ceil((ziel - heute) / 86400000);
  }
  const abgabeText = (t) => (t == null ? "" : t < 0 ? `Abgabe vor ${-t} Tag${t === -1 ? "" : "en"}` : t === 0 ? "Abgabe heute" : `noch ${t} Tag${t === 1 ? "" : "e"}`);

  function reiter(aktiv, p) {
    const r = [{ titel: "Alle Projekte", aktiv: aktiv === "liste", a: { a: "zeige", art: "arbeiten" }, sprite: "haus" }];
    if (p) {
      r.push({ titel: p.name, aktiv: aktiv === "uebersicht", a: { a: "ar-projekt", jid: p.id }, sprite: "feder" });
      for (const m of p.dokumente) r.push({ titel: m.titel, aktiv: aktiv === m.id, a: { a: "ar-dok", jid: p.id, did: m.id }, sprite: "papier" });
    }
    return Deko.bereichReiter(r);
  }

  function ansichtListe() {
    const ls = [...S.liste].sort((a, b) => String(b.geaendert).localeCompare(String(a.geaendert)));
    const karte = (p) => {
      if (p.fehlt) return `<div class="t-karte ar-fehltkarte"><div class="oben"><div class="t-icon">${Deko.sprite("phageTraurig", 2)}</div><div><h3>${esc(p.name)}</h3>
          <div class="t-status ar-knapp">${esc(p.fehlt)}</div></div></div><p class="grund mono klein">${esc(Ablage.nativ(p.datei || ""))}</p>
        <div class="aktionen"><button class="knopf mini" data-a="ar-fehlt-suchen" data-jid="${esc(p.id)}">Datei suchen …</button>
          <button class="knopf mini" data-a="ar-fehlt-weg" data-jid="${esc(p.id)}">Aus der Liste nehmen</button></div></div>`;
      const t = tageBis(p.abgabe);
      return `<button class="t-karte" data-a="ar-projekt" data-jid="${esc(p.id)}">
        <div class="oben"><div class="t-icon">${Deko.sprite("feder", 2)}</div><div><h3>${esc(p.name)}</h3>
          <div class="t-status">${esc(p.art)} · ${esc(seit(p.geaendert))}${t != null ? ` · <span class="${t < 7 ? "ar-knapp" : ""}">${esc(abgabeText(t))}</span>` : ""}</div></div></div>
        ${p.beschreibung ? `<p class="grund">${esc(kuerze(p.beschreibung, 140))}</p>` : ""}
        ${p.datei ? `<p class="ar-dateiort klein leise mono" title="${esc(Ablage.nativ(p.datei))}">${esc(p.datei.split("/").slice(-2).join(Z.plattform === "win32" ? "\\" : "/"))}</p>` : ""}
        <div class="zahlen"><div><b>${summe(p, "woerter").toLocaleString("de-DE")}</b><span>Wörter</span></div><div><b>${p.dokumente.length}</b><span>Dokumente</span></div>
          <div><b>${p.literatur.length}</b><span>Quellen</span></div><div><b>${p.analysen.length}</b><span>Analysen</span></div></div></button>`;
    };
    return reiter("liste") + `<div class="projekt bereich">
      ${desktop() ? "" : c.hinweisBand?.() || ""}
      ${desktop() ? "" : `<div class="hinweis-band"><p><b>Ohne Dateizugriff</b> liegen Projekte nur im Speicher dieser App-Ansicht (sie überstehen ein Neuladen, aber nicht das Löschen der Browserdaten). Sichere wichtige Projekte mit „Als Datei herunterladen“. Sobald der Dateizugriff erlaubt ist, werden sie automatisch als Dateien gespeichert.</p></div>`}
      <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">Schreiben</p><h1>Projekte</h1>
        <p class="p-meta">${ls.length ? `${ls.length} Projekt${ls.length === 1 ? "" : "e"} · ${ls.reduce((s, p) => s + (p.fehlt ? 0 : summe(p, "woerter")), 0).toLocaleString("de-DE")} Wörter geschrieben`
          : "Hausarbeiten, Paper und Laborberichte schreiben, mit Analysen und Literatur im Blick."}</p></div>
        <div class="aktionen">${desktop() ? `<button class="knopf" data-a="ar-oeffnen">${ICON.ordner} Öffnen …</button>` : ""}
          <button class="knopf" data-a="ar-import" title="Eine heruntergeladene .biolabor-Datei hinzufügen">${ICON.hoch || ICON.plus} Importieren</button>
          <button class="knopf haupt" data-a="ar-neu">${ICON.plus} Neues Projekt</button>
          <input type="file" id="ar-importdatei" accept=".biolabor,application/json" multiple hidden></div></div>
      ${desktop() ? `<p class="leise klein ar-speicherzeile">Neue Projekte werden als Datei gespeichert in <span class="mono">${esc(Ablage.nativ(standardOrdner()))}</span>
        <button class="knopf mini" data-a="ar-standardordner">Ordner ändern …</button></p>` : ""}
      ${Deko.trenner()}
      ${ls.length ? `<div class="thread-raster">${ls.map(karte).join("")}</div>`
        : `<div class="leer">${Deko.sprite("phage", 3, "wackelt")}<p>Noch keine Projekte. Leg eins an: Die App gibt dir eine Gliederung vor, und die KI liest beim Schreiben mit.</p>
           <button class="knopf haupt" data-a="ar-neu">${ICON.plus} Neues Projekt</button></div>`}</div>`;
  }

  function ansichtFehlt(p) {
    return reiter("uebersicht", p) + `<div class="projekt bereich"><div class="leer">${Deko.sprite("phageTraurig", 3)}
      <p><b>${esc(p.name)}</b>: ${esc(p.fehlt)}</p><p class="mono klein">${esc(Ablage.nativ(p.datei || ""))}</p>
      <div class="knoepfe"><button class="knopf haupt" data-a="ar-fehlt-suchen" data-jid="${esc(p.id)}">Datei suchen …</button>
      <button class="knopf" data-a="ar-fehlt-weg" data-jid="${esc(p.id)}">Aus der Liste nehmen</button></div></div></div>`;
  }

  function ansichtProjekt(p) {
    const w = summe(p, "woerter"), zit = new Set(), offen = summe(p, "hinweise");
    for (const m of p.dokumente) { const d = S.doks[m.id]; if (d) zitierteIds(d.html).forEach((id) => zit.add(id)); }
    const zitiertN = p.dokumente.some((m) => S.doks[m.id]) ? zit.size : summe(p, "zitate");
    const t = tageBis(p.abgabe);
    const auswertungen = p.analysen.reduce((s, pid) => s + (S.analysen[pid]?.auswertungen.length || 0), 0);
    const kachel = (zahl, text, extra = "") => `<div class="zahl-kachel ${extra}"><b>${zahl}</b><span>${text}</span></div>`;
    const kiAlt = p.ki && p.dokumente.some((m) => m.geaendert > p.ki.zeit);

    const doks = p.dokumente.length ? `<div class="ar-dokliste">${p.dokumente.map((m) => `<div class="ar-dokzeile">
        <button class="ar-dokknopf" data-a="ar-dok" data-jid="${esc(p.id)}" data-did="${esc(m.id)}">${Deko.sprite("papier", 2)}<span><b>${esc(m.titel)}</b>
          <small class="leise">${m.woerter.toLocaleString("de-DE")} Wörter · ${m.zitate} Quellen zitiert${m.hinweise ? ` · <span class="ar-knapp">${m.hinweise} KI-Hinweis${m.hinweise === 1 ? "" : "e"} offen</span>` : ""} · ${esc(seit(m.geaendert))}</small></span></button>
        <button class="knopf mini" data-a="ar-dok-weg" data-jid="${esc(p.id)}" data-did="${esc(m.id)}" title="Dokument löschen" aria-label="Dokument ${esc(m.titel)} löschen">${ICON.muell}</button></div>`).join("")}</div>`
      : '<p class="leise">Noch kein Dokument.</p>';

    const analysen = p.analysen.length ? p.analysen.map((pid) => {
      const a = S.analysen[pid];
      if (a === undefined) return `<div class="ar-verkn"><div class="dreh"></div><span class="leise klein">lädt …</span></div>`;
      if (!a) return `<div class="ar-verkn"><span class="leise">Analyse nicht mehr vorhanden</span><button class="knopf mini" data-a="ar-ana-weg" data-pid="${esc(pid)}">${ICON.zu}</button></div>`;
      return `<div class="ar-verkn"><div style="flex:1;min-width:0"><button class="ar-link" data-a="projekt" data-pid="${esc(pid)}">${ICON.ordner} <b>${esc(a.name)}</b></button>
        <p class="leise klein" style="margin:2px 0 6px">${a.auswertungen.length} Auswertung${a.auswertungen.length === 1 ? "" : "en"}</p>
        ${a.auswertungen.slice(0, 4).map((x) => `<div class="klein ar-auswertung"><b>${esc(x.titel)}</b>${x.kennzahlen.length ? ` <span class="leise">${esc(x.kennzahlen.slice(0, 3).map((k) => `${k.name} ${k.wert}`).join(" · "))}</span>` : ""}</div>`).join("")}</div>
        <button class="knopf mini" data-a="ar-ana-weg" data-pid="${esc(pid)}" title="Verknüpfung lösen" aria-label="Verknüpfung zu ${esc(a.name)} lösen">${ICON.zu}</button></div>`;
    }).join("") : `<p class="leise">Keine Analyse verknüpft. Die KI nutzt verknüpfte Analysen für die Zusammenfassung und prüft Zahlen im Text dagegen.</p>`;

    const literatur = p.literatur.length ? p.literatur.map((x) => `<div class="ar-verkn"><div style="flex:1;min-width:0"><b class="klein">${esc(x.titel)}</b>
        <p class="leise klein" style="margin:2px 0 0">${esc(kuerze(x.autoren, 80))} · ${esc([x.journal, x.jahr].filter(Boolean).join(" "))}${zit.has(x.id) ? ' · <span class="marke">zitiert</span>' : ""}</p></div>
        <button class="knopf mini" data-a="ar-lit-weg" data-id="${esc(x.id)}" title="Verknüpfung lösen" aria-label="Quelle lösen">${ICON.zu}</button></div>`).join("")
      : `<p class="leise">Noch keine Quelle verknüpft. Quellen kommen aus der Merkliste im Bereich Literatur oder aus der KI-Prüfung im Editor.</p>`;

    return reiter("uebersicht", p) + `<div class="projekt bereich">
      ${pfadLeiste(`<button data-a="zeige" data-art="arbeiten">Projekte</button>`, esc(p.name))}
      <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">${esc(p.art)}</p>
        <h1 contenteditable="true" spellcheck="false" data-a="ar-name" data-jid="${esc(p.id)}">${esc(p.name)}</h1>
        <p class="p-meta">${p.beschreibung ? esc(p.beschreibung) : "Angelegt " + esc(seit(p.erstellt))}</p>
        <p class="ar-speicherzeile klein leise">${ICON.ordner} <span class="mono">${esc(ortText(p))}</span>
          ${desktop() && p.datei ? `<button class="knopf mini" data-a="ar-im-ordner">Im Ordner zeigen</button>` : ""}
          <button class="knopf mini" data-a="ar-speichern-unter">${desktop() ? "Speichern unter …" : "Als Datei herunterladen"}</button>
          ${desktop() ? `<button class="knopf mini" data-a="ar-herunterladen" title="Eine Kopie als Sicherung an einem anderen Ort speichern">Kopie speichern …</button>` : ""}</p></div>
        <div class="aktionen">
          <button class="knopf" data-a="ar-bearbeiten">${ICON.regler} Angaben</button>
          <button class="knopf" data-a="ar-projekt-weg">${ICON.muell} Löschen</button>
          <button class="knopf haupt" data-a="ar-dok-neu">${ICON.plus} Neues Dokument</button></div></div>
      <div class="zusammenfassung">
        ${kachel(w.toLocaleString("de-DE"), p.ziel ? `von ${p.ziel.toLocaleString("de-DE")} Wörtern` : "Wörter")}
        ${kachel(p.dokumente.length, "Dokumente")}
        ${kachel(`${zitiertN}<small class="leise"> / ${p.literatur.length}</small>`, "Quellen zitiert / verknüpft")}
        ${kachel(p.analysen.length, `Analysen${auswertungen ? ` · ${auswertungen} Auswertungen` : ""}`)}
        ${kachel(offen, "offene KI-Hinweise", offen ? "ar-warnkachel" : "")}
        ${t != null ? kachel(t < 0 ? "vorbei" : t, abgabeText(t) + " · " + new Date(p.abgabe).toLocaleDateString("de-DE"), t < 7 ? "ar-warnkachel" : "") : ""}
      </div>
      ${p.ziel ? `<div class="ar-ziel" role="progressbar" aria-valuemin="0" aria-valuemax="${p.ziel}" aria-valuenow="${w}" aria-label="Fortschritt zum Wortziel"><i style="width:${Math.min(100, (100 * w) / p.ziel).toFixed(1)}%"></i></div>` : ""}
      ${arbeitBand()}
      <div class="module">
        ${modul("ki", "KI-Zusammenfassung", p.ki ? `<div class="text">${md(p.ki.text)}</div><p class="leise klein">Erstellt ${esc(seit(p.ki.zeit))}${kiAlt ? " · der Text hat sich seitdem geändert" : ""}.</p>`
          : `<p class="leise">${KI.kann() ? "Die KI liest Dokumente, verknüpfte Analysen und Literatur und fasst den Stand zusammen: was steht, was fehlt, was als Nächstes kommt." : "Die KI ist für diese App nicht freigegeben. Ohne KI geht alles andere trotzdem."}</p>`,
          KI.kann() ? `<button class="knopf mini" data-a="ar-ki" ${S.arbeit ? "disabled" : ""}>${ICON.ki} ${p.ki ? "Neu zusammenfassen" : "Zusammenfassen"}</button>` : "", 4)}
        ${modul("doks", "Dokumente", doks, `<button class="knopf mini" data-a="ar-dok-neu">${ICON.plus} Neu</button>`, 2)}
        ${modul("analysen", "Verknüpfte Analysen", analysen, `<button class="knopf mini" data-a="ar-ana-plus">${ICON.plus} Verknüpfen</button>`, 3)}
        ${modul("literatur", "Literatur", literatur, `<button class="knopf mini" data-a="ar-lit-plus">${ICON.plus} Aus Merkliste</button>
          <button class="knopf mini" data-a="zeige" data-art="literatur">${ICON.netz} Suchen</button>`, 3)}
        ${modul("notizen", "Notizen", `<textarea class="feld" rows="5" data-a="ar-notizen" placeholder="Ideen, Gliederung, offene Fragen …">${esc(p.notizen || "")}</textarea>`, "", 6)}
      </div></div>`;
  }

  // ---------------------------------------------------------------- Editor
  /* Menüband wie in Word: Reiter Start, Einfügen, Ansicht. Einträge: [id, Zeichen, Titel, execCommand?] oder "|" als Trenner. */
  const BAND = {
    start: [["undo", "↶", "Rückgängig (Strg+Z)", "undo"], ["redo", "↷", "Wiederholen (Strg+Y)", "redo"], "zeile",
      ["pinsel", "🖌", "Format übertragen: Format an der Cursorstelle aufnehmen, dann Text markieren. Doppelklick: mehrmals übertragen, Esc beendet"],
      ["weg", "⌫A", "Formatierung löschen", "removeFormat"], "|",
      "schrift", "groesse", ["kleiner", "A−", "Schrift verkleinern"], ["groesser", "A+", "Schrift vergrößern"], "fall", "zeile",
      ["fett", "B", "Fett (Strg+B)", "bold"], ["kursiv", "I", "Kursiv (Strg+I)", "italic"], ["unter", "U", "Unterstrichen (Strg+U)", "underline"],
      ["durch", "S", "Durchgestrichen", "strikeThrough"], ["hoch", "x²", "Hochgestellt", "superscript"], ["tief", "x₂", "Tiefgestellt", "subscript"],
      ["kapit", "Aᴀ", "Kapitälchen"], "farben", "sperr", "|",
      ["links", "⇤", "Linksbündig", "justifyLeft"], ["mitte", "↔", "Zentriert", "justifyCenter"], ["rechts", "⇥", "Rechtsbündig", "justifyRight"], ["block", "☰", "Blocksatz", "justifyFull"],
      ["liste", "•", "Aufzählung", "insertUnorderedList"], ["nliste", "1.", "Nummerierte Liste", "insertOrderedList"],
      ["einzug-", "⇠", "Einzug verkleinern"], ["einzug+", "⇢", "Einzug vergrößern"], "zeile",
      ["erstzeile", "↳", "Erstzeileneinzug (1,25 cm) an/aus"], "abstand", "absatzabstand", "rahmen", "|",
      "vorlagen"],
    einfuegen: [["tabelle", "▦ Tabelle", "Tabelle einfügen"], ["diagramm", "📊 Diagramm", "Interaktives Diagramm einfügen (Balken, Linie, Punkte, Kreis)"], ["bild", "🖼 Bild", "Bild einfügen (PNG, JPG, SVG)"], ["link", "🔗 Link", "Link einfügen"],
      ["zeichen", "Ω Symbol", "Sonderzeichen einfügen (°, µ, ±, α …)"], ["schreibfeld", "✎ Schreibfeld", "Schreibfeld für Handschrift einfügen (kariert); Stift-Werkzeuge im Reiter Zeichnen"], "|",
      ["formel", "∑ Formel", "Formel einfügen"], ["reaktion", "⇌ Reaktion", "Chemische Gleichung einfügen"], ["molekuel", "⌬ Molekül", "Molekül zeichnen (Skelett- und Keilstrichformel)"], "|",
      ["zitat", "[1] Zitat", "Quelle zitieren"], ["verzeichnis", "Literatur", "Literaturverzeichnis einfügen oder aktualisieren"],
      ["ivz", "≡ Inhalt", "Inhaltsverzeichnis an der Cursorstelle einfügen oder aktualisieren"], ["umbruch", "⤓ Seitenumbruch", "Seitenumbruch: der Text danach beginnt auf einer neuen Seite (Strg+Enter)"]],
    bild: [["b-zeile", "▭ Mit Text in Zeile", "Bild steht wie ein Buchstabe in der Textzeile"], ["b-oben", "☰ Oben und unten", "Bild in eigener Zeile, Text darüber und darunter"],
      ["b-links", "◧ Links, Text umfließt", "Bild links, Text fließt rechts daneben"], ["b-rechts", "◨ Rechts, Text umfließt", "Bild rechts, Text fließt links daneben"],
      ["b-frei", "✥ Frei", "Frei auf der Seite: mit der Maus an jede Stelle ziehen, auch auf andere Seiten (liegt vor dem Text, wandert mit dem Absatz darüber)"], "|",
      ["ba-links", "⇤", "Bild links ausrichten"], ["ba-mitte", "↔", "Bild zentrieren"], ["ba-rechts", "⇥", "Bild rechts ausrichten"], "bildbreite", "|",
      ["b-titel", "Beschriftung", "Bildunterschrift „Abb. n“ an/aus"], ["b-rahmen", "▢ Rahmen", "Dünnen Rahmen an/aus"], ["b-ersetzen", "↻ Ersetzen", "Anderes Bild an dieser Stelle"], ["b-weg", "🗑 Löschen", "Bild löschen (Entf)"]],
    tabelle: [["z-oben", "⤒ Zeile oben", "Zeile oberhalb einfügen"], ["z-unten", "⤓ Zeile unten", "Zeile unterhalb einfügen"],
      ["s-links", "⇤ Spalte links", "Spalte links einfügen"], ["s-rechts", "⇥ Spalte rechts", "Spalte rechts einfügen"], "|",
      ["z-weg", "Zeile löschen", "Zeile löschen"], ["s-weg", "Spalte löschen", "Spalte löschen"], ["t-weg", "🗑 Tabelle", "Ganze Tabelle löschen"], "|",
      ["kopf", "Kopfzeile", "Erste Zeile als Kopfzeile an/aus"], ["t-titel", "Beschriftung", "Tabellenbeschriftung „Tab. n“ an/aus"], "tabstil", "zellfarbe", "|",
      ["gleich", "⇹ gleich breit", "Alle Spalten gleich breit"], ["t-hoch", "↑", "Tabelle einen Block nach oben"], ["t-runter", "↓", "Tabelle einen Block nach unten"]],
    ansicht: [["zoom-", "−", "Verkleinern (Strg+−, Strg+Mausrad)"], "zoom", ["zoom+", "+", "Vergrößern (Strg++, Strg+Mausrad)"], "|", ["suchen", "🔍 Suchen & Ersetzen", "Suchen und Ersetzen (Strg+H)"], ["statistik", "Wörter zählen", "Wörter, Zeichen, Absätze"],
      ["rechtschreib", "abc Rechtschreibung", "Rechtschreibprüfung des Browsers an/aus"]],
  };
  const SCHRIFTEN = [["", "Standard (Source Serif)"], ['"Times New Roman", Times, serif', "Times New Roman"], ["Georgia, serif", "Georgia"],
    ["Cambria, Georgia, serif", "Cambria"], ["Arial, Helvetica, sans-serif", "Arial"], ["Calibri, Carlito, sans-serif", "Calibri"],
    ['"Hanken Grotesk", sans-serif', "Hanken Grotesk"], ['Consolas, "JetBrains Mono", monospace', "Consolas (Code)"]];
  const GROESSEN = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48];
  const TABSTILE = [["gitter", "Gitter"], ["wiss", "Wissenschaftlich (3 Linien)"], ["streifen", "Gestreift"], ["ohne", "Ohne Rahmen"]];
  const ZOOMSTUFEN = [50, 67, 75, 90, 100, 110, 125, 150, 175, 200];
  const GRUPPEN = { start: ["Verlauf", "Schrift", "Absatz", "Formatvorlagen"], einfuegen: ["Objekte", "Wissenschaft", "Verweise & Seiten"],
    ansicht: ["Zoom", "Werkzeuge"], tabelle: ["Zeilen & Spalten", "Löschen", "Format", "Anordnen"], bild: ["Layout", "Ausrichtung & Größe", "Bild"] };
  const FVORLAGEN = [["p", "", "Standard"], ["h1", "", "Titel"], ["h2", "", "Überschrift 1"], ["h3", "", "Überschrift 2"], ["blockquote", "", "Zitat"],
    ["p", "ar-vl-hinweis", "Hinweis"], ["p", "ar-vl-merk", "Merksatz"], ["p", "ar-vl-code", "Code"]];
  const VL_KLASSEN = FVORLAGEN.map((v) => v[1]).filter(Boolean);
  const RAHMEN = [["", "ohne"], ["ar-ab-rahmen", "Rahmen"], ["ar-ab-links", "Linie links"], ["ar-ab-grau", "grau hinterlegt"], ["ar-ab-akzent", "farbig hinterlegt"]];
  const ABSATZABSTAND = [["", "¶ Abstand"], ["0/0", "kein Abstand"], ["0/6", "6 pt danach"], ["0/12", "12 pt danach"], ["6/6", "6 pt davor und danach"], ["12/12", "12 pt davor und danach"], ["18/6", "18 pt davor"]];
  const SPERR = [["", "normal"], ["-0.02em", "eng"], ["0.04em", "weit"], ["0.1em", "sehr weit"]];
  const alleWerkzeuge = () => Object.values(BAND).flat().filter(Array.isArray);

  function bandHtml(name) {
    const namen = GRUPPEN[name] || [];
    const teile = [[]];
    BAND[name].forEach((w) => { if (w === "|") teile.push([]); else teile[teile.length - 1].push(w); });
    return teile.map((t, i) => `<div class="ar-bgruppe" role="group" aria-label="${esc(namen[i] || "")}"><div class="ar-bgruppe-inhalt">${werkzeugHtml(t)}</div>${namen[i] ? `<span class="ar-bgruppe-name">${esc(namen[i])}</span>` : ""}</div>`).join("");
  }
  function werkzeugHtml(liste) {
    const zeilen = [[]];
    liste.forEach((w) => { if (w === "zeile") zeilen.push([]); else zeilen[zeilen.length - 1].push(w); });
    return zeilen.map((z) => `<div class="ar-bzeile">${werkzeugZeile(z)}</div>`).join("");
  }
  function werkzeugZeile(liste) {
    return liste.map((w) => {
      if (w === "schrift") return `<select class="feld ar-schrift" data-ar="schrift" title="Schriftart" aria-label="Schriftart">${SCHRIFTEN.map(([v, t]) => `<option value="${esc(v)}" style="font-family:${esc(v) || "var(--serif)"}">${esc(t)}</option>`).join("")}</select>`;
      if (w === "groesse") return `<select class="feld ar-klein ar-groesse" data-ar="groesse" title="Schriftgröße" aria-label="Schriftgröße in Punkt"><option value="">–</option>${GROESSEN.map((g) => `<option value="${g}">${String(g).replace(".", ",")}</option>`).join("")}</select>`;
      if (w === "fall") return `<select class="feld ar-klein ar-icon-wahl" data-ar="fall" title="Groß- und Kleinschreibung ändern" aria-label="Groß- und Kleinschreibung"><option value="">Aa</option>
        <option value="satz">Satzanfang groß</option><option value="klein">kleinbuchstaben</option><option value="gross">GROSSBUCHSTABEN</option><option value="wort">Jedes Wort Groß</option><option value="umkehren">gROSS/kLEIN tauschen</option></select>`;
      if (w === "sperr") return `<select class="feld ar-klein" data-ar="sperr" title="Zeichenabstand" aria-label="Zeichenabstand">${SPERR.map(([v, t]) => `<option value="${v}">${v ? "↔ " + t : "↔ Abstand"}</option>`).join("")}</select>`;
      if (w === "absatzabstand") return `<select class="feld ar-klein" data-ar="absatzabstand" title="Abstand vor und nach dem Absatz" aria-label="Absatzabstand">${ABSATZABSTAND.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>`;
      if (w === "rahmen") return `<select class="feld ar-klein" data-ar="rahmen" title="Rahmen und Schattierung des Absatzes" aria-label="Rahmen und Schattierung">${RAHMEN.map(([v, t]) => `<option value="${v}">${v ? t : "▢ Rahmen"}</option>`).join("")}</select>`;
      if (w === "vorlagen") return `<div class="ar-vorlagen" role="listbox" aria-label="Formatvorlagen">${FVORLAGEN.map(([tag, kl, n], i) =>
        `<button type="button" class="ar-vl ar-vl-v-${tag}${kl ? " " + kl.replace("ar-vl-", "ar-vl-v-") : ""}" data-ar="vl" data-vl="${i}" role="option" title="Formatvorlage „${n}“">${n}</button>`).join("")}</div>`;
      return werkzeugEinzeln(w);
    }).join("");
  }
  function werkzeugEinzeln(w) {
    {
      if (w === "farben") return `<label class="ar-wz ar-farbe" title="Schriftfarbe"><span class="ar-farbbalken" id="ar-farbe-jetzt" style="border-bottom:3px solid #c0392b">A</span>
          <input type="color" data-ar="farbe" value="#c0392b" aria-label="Schriftfarbe"></label>
        <label class="ar-wz ar-farbe" title="Hervorheben (Textmarker)"><span class="ar-marker" id="ar-marker-jetzt">ab</span><input type="color" data-ar="marker" value="#fff176" aria-label="Textmarker-Farbe"></label>
        <button type="button" class="ar-wz" data-ar="marker-weg" title="Hervorhebung entfernen" aria-label="Hervorhebung entfernen">⊘</button>`;
      if (w === "abstand") return `<select class="feld ar-klein" data-ar="abstand" title="Zeilenabstand" aria-label="Zeilenabstand"><option value="">☰ Zeilen</option>
        ${["1.0", "1.15", "1.5", "2.0"].map((x) => `<option value="${x}">${x.replace(".", ",")}</option>`).join("")}</select>`;
      if (w === "bildbreite") return `<select class="feld ar-klein" data-ar="bildbreite" title="Breite" aria-label="Bildbreite"><option value="">Breite …</option>
        ${[15, 25, 33, 50, 66, 75, 100].map((b) => `<option value="${b}">${b} %</option>`).join("")}<option value="orig">Originalgröße</option></select>`;
      if (w === "tabstil") return `<select class="feld ar-klein" data-ar="tabstil" title="Tabellenformat" aria-label="Tabellenformat"><option value="">Format …</option>
        ${TABSTILE.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select>
        <select class="feld ar-klein" data-ar="tabausr" title="Ausrichtung und Breite" aria-label="Tabellenbreite"><option value="">Breite …</option>
        <option value="auto">automatisch</option><option value="voll">volle Breite</option><option value="mitte">zentriert</option></select>`;
      if (w === "zellfarbe") return `<label class="ar-wz ar-farbe" title="Zellfarbe"><span>▧</span><input type="color" data-ar="zellfarbe" value="#eef4fb" aria-label="Zellfarbe"></label>
        <button type="button" class="ar-wz" data-ar="zellfarbe-weg" title="Zellfarbe entfernen" aria-label="Zellfarbe entfernen">⊘</button>`;
      if (w === "zoom") return `<label class="klein leise ar-zoom">Zoom <select class="feld ar-klein" data-ar="zoom" aria-label="Zoom">${ZOOMSTUFEN.map((z) =>
        `<option value="${z}" ${Z.einst.arZoom === z ? "selected" : ""}>${z} %</option>`).join("")}<option value="0" ${!Z.einst.arZoom ? "selected" : ""}>Seitenbreite</option></select></label>`;
      return `<button type="button" class="ar-wz ar-wz-${w[0].replace(/[^a-z]/g, "")}" data-ar="${w[0]}" title="${esc(w[2])}" aria-label="${esc(w[2])}" ${w[3] || ["kapit", "erstzeile", "pinsel"].includes(w[0]) ? 'aria-pressed="false"' : ""}>${esc(w[1])}</button>`;
    }
  }

  function ansichtDokument(p, d) {
    const band = S.band || "start";
    return reiter(d.id, p) + `<div class="t-ansicht ar-editor ${Z.einst.kiZu ? "ki-zu" : ""}">
      <div class="ar-arbeitsflaeche">
        <div class="ar-menue">
          <div class="ar-band-reiter" role="tablist">${[["start", "Start"], ["einfuegen", "Einfügen"], ["zeichnen", "✎ Zeichnen"], ["ansicht", "Ansicht"], ["tabelle", "Tabelle"], ["bild", "Bildformat"]].map(([k, t]) =>
            `<button type="button" role="tab" data-band="${k}" aria-selected="${band === k}" ${k === "tabelle" || k === "bild" ? 'class="ar-kontext" hidden' : ""}>${t}</button>`).join("")}
            <span class="ar-rechts"><span class="ar-zoomleiste"><button type="button" class="ar-wz" data-a="ar-zoom" data-z="-1" title="Verkleinern (Strg+−)" aria-label="Verkleinern">−</button><button type="button" class="ar-zoomwert klein" data-a="ar-zoom" data-z="0" title="Seitenbreite" id="ar-zoomwert">100 %</button><button type="button" class="ar-wz" data-a="ar-zoom" data-z="1" title="Vergrößern (Strg++)" aria-label="Vergrößern">+</button></span>
              <span class="leise klein" id="ar-woerter"></span><span class="leise klein ${desktop() ? "" : "ar-knapp"}" id="ar-zustand" title="${esc(ortText(p))}">${desktop() ? "gespeichert" : "nur in der Sitzung"}</span>
              <button type="button" class="knopf mini ar-seitenknopf" data-a="ar-seiten" aria-pressed="${!!Z.einst.arSeiten}" title="Seitenübersicht mit Vorschaubildern ein-/ausblenden">▤ Seiten</button>
              <button type="button" class="knopf mini" data-a="ar-export">${ICON.bericht} Ausgeben</button></span></div>
          <div class="ar-werkzeuge" role="toolbar" aria-label="Format">
            <div class="ar-gruppe" data-band-inhalt="start" ${band === "start" ? "" : "hidden"}>${bandHtml("start")}</div>
            <div class="ar-gruppe" data-band-inhalt="einfuegen" ${band === "einfuegen" ? "" : "hidden"}>${bandHtml("einfuegen")}</div>
            <div class="ar-gruppe ar-zeichnen" data-band-inhalt="zeichnen" ${band === "zeichnen" ? "" : "hidden"}>${Tinte.bandHtml()}</div>
            <div class="ar-gruppe" data-band-inhalt="ansicht" ${band === "ansicht" ? "" : "hidden"}>${bandHtml("ansicht")}</div>
            <div class="ar-gruppe" data-band-inhalt="tabelle" hidden>${bandHtml("tabelle")}</div>
            <div class="ar-gruppe" data-band-inhalt="bild" hidden>${bandHtml("bild")}</div>
          </div>
          <input type="file" id="ar-bilddatei" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" multiple hidden>
        </div>
        <div class="ar-bahnzeile">
        <aside class="ar-seitenleiste" id="ar-seitenleiste" aria-label="Seitenübersicht" ${Z.einst.arSeiten ? "" : "hidden"}>
          <div class="ar-sl-kopf"><b>Seiten</b><span class="leise klein" id="ar-sl-zahl"></span>
            <button type="button" class="knopf mini" data-a="ar-seiten" title="Seitenübersicht schließen" aria-label="Seitenübersicht schließen">${ICON.zu}</button></div>
          <div class="ar-sl-strip" id="ar-sl-strip"></div>
        </aside>
        <div class="ar-papierbahn">
          <input class="ar-doktitel" data-a="ar-doktitel" value="${esc(d.titel)}" aria-label="Titel des Dokuments" spellcheck="false">
          <div class="ar-stapel" id="ar-stapel" style="zoom:${Z.einst.arZoom ? Z.einst.arZoom / 100 : 1}">
            <article class="ar-seite a4" id="ar-seite" data-did="${esc(d.id)}" contenteditable="true" spellcheck="${Z.einst.arRechtschreib === false ? "false" : "true"}" lang="de"
              aria-label="Dokument ${esc(d.titel)}"></article>
            <div class="ar-nummern" id="ar-nummern" aria-hidden="true"></div>
            <div class="ar-frei-ebene" id="ar-frei" aria-label="Frei platzierte Abbildungen"></div>
            <svg class="ar-tinte" id="ar-tinte" xmlns="http://www.w3.org/2000/svg" aria-label="Handschrift"></svg><div class="ar-bildgriff" id="ar-bildgriff" hidden>${["nw", "ne", "sw", "se"].map((g) =>
              `<span data-g="${g}" title="Ziehen ändert die Größe (Seitenverhältnis bleibt)"></span>`).join("")}<span class="ar-masse" hidden></span></div></div>
        </div>
        </div>
      </div>
      <div class="griff" data-var="--k" data-seite="rechts" data-min="300" data-max="680" role="separator" aria-orientation="vertical" aria-label="Breite der KI-Spalte" tabindex="0" title="Ziehen ändert die Breite, Doppelklick setzt sie zurück"></div>
      <aside class="ki-leiste" id="ar-ki" aria-label="Schreibassistent"></aside>
      <button class="ki-knopf-schwebend maskottchen" data-a="ki-auf" title="Den Schreibassistenten fragen">${Deko.sprite("phage", 3, "wackelt")}<span>Frag mich!</span></button>
    </div>`;
  }

  const ARTNAME = { fachfehler: "Fachfehler", widerspruch: "Widerspruch zur Literatur", veraltet: "veraltet", beleg_fehlt: "Beleg fehlt",
    zitat_passt_nicht: "Zitat passt nicht", ungenau: "ungenau", sprache: "Sprache" };

  function kiHtml(p, d) {
    const pr = d.pruefung;
    const quelleChip = (id) => { const t = litVon(p, id) || pr?.neu?.find((x) => x.id === id); if (!t) return "";
      const im = p.literatur.some((x) => x.id === id);
      return `<span class="ar-quelle"><button class="chip" data-a="ar-quelle" data-id="${esc(id)}" title="${esc(t.titel)}">${esc(((t.autoren || "").split(/[ ,]/)[0] || "Quelle") + " " + (t.jahr || ""))}${im ? "" : " · neu"}</button></span>`; };
    const hinweis = (h) => `<div class="ar-hinweis ${h.schwere} ${h.erledigt ? "erledigt" : ""} ${S.fokus === h.id ? "fokus" : ""}" data-a="ar-hinweis" data-id="${esc(h.id)}" tabindex="0" role="button" aria-label="Stelle im Text zeigen">
        <div class="ar-h-kopf"><span class="marke ${h.schwere === "hoch" ? "rot" : h.schwere === "mittel" ? "warn" : ""}">${esc(ARTNAME[h.art] || h.art)}</span>
          ${h.grundlage === "eigenes Wissen" ? '<span class="marke">KI-Wissen</span>' : ""}<span class="leise klein">${esc(h.absatz)}</span>
          <button class="knopf mini ar-erledigt" data-a="ar-h-erledigt" data-id="${esc(h.id)}" title="${h.erledigt ? "wieder öffnen" : "als erledigt markieren"}" aria-label="${h.erledigt ? "wieder öffnen" : "erledigt"}">${h.erledigt ? "↺" : "✓"}</button></div>
        ${h.stelle ? `<p class="ar-stelle">„${esc(h.stelle)}“</p>` : ""}
        <p class="klein">${esc(h.text)}</p>
        ${h.vorschlag ? `<p class="klein ar-vorschlag"><b>Vorschlag:</b> ${esc(h.vorschlag)}</p>` : ""}
        ${h.quellen.length ? `<div class="chips" style="padding:4px 0 0">${h.quellen.map(quelleChip).join("")}</div>` : ""}</div>`;

    const kopf = `<div class="ki-kopf"><b>${ICON.ki} Schreibassistent</b><div class="aktionen">
        <button class="knopf mini" data-a="ki-zu" title="Spalte schließen" aria-label="KI-Spalte schließen">${ICON.zu}</button></div></div>
      ${KI.kann() ? `<label class="ar-ki-schreibt" title="Die KI darf in diesem Dokument Notizen setzen, Übungsaufgaben stellen und deine Lösungen bewerten">
        <input type="checkbox" role="switch" data-a="ar-ki-schreibt" ${d.kiSchreibt ? "checked" : ""}><span><b>KI schreibt ins Dokument</b><br>
        <span class="leise">${d.kiSchreibt ? "Notizen, Übungsaufgaben und Bewertung sind an" : "aus: die KI liest nur mit"}</span></span></label>` : ""}
      <div class="ar-ki-reiter" role="tablist">
        <button role="tab" aria-selected="${S.kiReiter === "pruefen"}" data-a="ar-kireiter" data-r="pruefen">Prüfen${pr ? ` (${pr.hinweise.filter((h) => !h.erledigt).length})` : ""}</button>
        <button role="tab" aria-selected="${S.kiReiter === "chat"}" data-a="ar-kireiter" data-r="chat">Fragen</button>
        ${d.kiSchreibt ? `<button role="tab" aria-selected="${S.kiReiter === "ueben"}" data-a="ar-kireiter" data-r="ueben">Üben</button>` : ""}
        <button role="tab" aria-selected="${S.kiReiter === "quellen"}" data-a="ar-kireiter" data-r="quellen">Quellen</button></div>`;
    if (!KI.kann()) return kopf + `<div class="ki-verlauf"><p class="leise">Die KI ist für diese App nicht freigegeben. Schreiben, Zitieren und das Literaturverzeichnis gehen trotzdem.</p></div>`;
    if (S.kiReiter === "ueben" && !d.kiSchreibt) S.kiReiter = "chat";

    let inhalt = "";
    if (S.kiReiter === "pruefen") {
      const netz = Netz?.kann();
      inhalt = `<div class="ar-pruefen">
        <div class="ar-knoepfe"><button class="knopf haupt" data-a="ar-pruefen" ${S.laufend ? "disabled" : ""}>${ICON.ki} Dokument prüfen</button>
          <button class="knopf" data-a="ar-pruefen-auswahl" ${S.laufend ? "disabled" : ""} title="Nur die markierten Absätze prüfen">Markierung prüfen</button></div>
        <label class="schalter klein"><input type="checkbox" data-a="ar-opt" data-k="neu" ${S.pruefOpt.neu && netz ? "checked" : ""} ${netz ? "" : "disabled"}>
          neue Literatur suchen (Europe PMC) ab <input class="feld ar-jahr" data-a="ar-opt" data-k="vonJahr" value="${esc(S.pruefOpt.vonJahr)}" inputmode="numeric" aria-label="ab Jahr" ${netz ? "" : "disabled"}></label>
        ${netz ? "" : '<p class="leise klein">Die Suche nach neuer Literatur geht nur in der installierten App. Hier gleicht die KI mit den verknüpften Quellen und ihrem eigenen Wissen ab.</p>'}
        ${S.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div><span>${esc(S.arbeit)}</span>
          <button class="knopf mini" data-a="ar-stopp">${ICON.stopp} Stopp</button></div>` : ""}
        ${pr ? `<div class="ar-ergebnis"><p class="leise klein">Geprüft ${esc(seit(pr.zeit))}${pr.auswahl ? " (nur Markierung)" : ""} · ${pr.quellen.length} Quellen${pr.suche ? ` · ${pr.neu.length} neu gefunden` : ""}${pr.gekuerzt ? " · Text gekürzt, Rest nicht geprüft" : ""}</p>
          ${pr.fazit ? `<div class="box text">${md(pr.fazit)}</div>` : ""}
          ${pr.ohneJson ? '<p class="leise klein">Die KI hat nicht im erwarteten Format geantwortet; oben steht ihre Antwort als Text.</p>' : ""}
          ${pr.hinweise.length ? pr.hinweise.map(hinweis).join("") : pr.ohneJson ? "" : `<div class="leer-klein">${Deko.sprite("phageFroh", 3)}<p class="leise">Keine Fehler gefunden.</p></div>`}
          ${pr.anfragen?.length ? `<details class="klein"><summary>Suchanfragen der KI</summary><ul>${pr.anfragen.map((q) => `<li><code>${esc(q)}</code></li>`).join("")}</ul></details>` : ""}</div>`
        : `<p class="leise klein">Die KI liest den Text, sucht ${netz ? "neue Arbeiten in Europe PMC" : "in den verknüpften Quellen"} und warnt bei fachlichen Fehlern, Widersprüchen zur Literatur, fehlenden Belegen und Zahlen, die nicht zu deinen Analysen passen. Ein Klick auf einen Hinweis markiert die Stelle im Text.</p>`}
      </div>`;
    } else if (S.kiReiter === "chat") {
      inhalt = `<div class="chat-verlauf" id="ar-chat">${d.chat.map((m, i) => c.nachrichtHtml(m, i === d.chat.length - 1 ? "ar-chat-letzte" : "") + LernKi.aktionenHtml(m)).join("")}</div>
        ${d.chat.length ? "" : `<p class="leise klein">Frag etwas zum Text. Ist eine Stelle markiert, bekommt die KI sie mit.${d.kiSchreibt ? " Die KI kann auch ins Dokument schreiben, z. B. „Schreib mir das Wichtigste als Notiz hin“ oder „Stell mir 2 Aufgaben dazu“." : ""}</p>`}`;
    } else if (S.kiReiter === "ueben") {
      const e = $("#ar-seite");
      inhalt = LernKi.ueberHtml(p, d, e && e.dataset.did === d.id && e.childElementCount ? e : html2dom(d.html));
    } else {
      const neu = (pr?.neu || []).filter((t) => !p.literatur.some((x) => x.id === t.id));
      const zeile = (t, imProjekt) => `<div class="ar-qzeile"><b class="klein">${esc(t.titel)}</b>
        <p class="leise klein" style="margin:2px 0 6px">${esc(kuerze(t.autoren, 70))} · ${esc([t.journal, t.jahr].filter(Boolean).join(" "))}</p>
        <div class="chips" style="padding:0">${t.abstract ? `<button class="chip" data-a="ar-quelle" data-id="${esc(t.id)}">Abstract</button>` : ""}
          ${imProjekt ? "" : `<button class="chip" data-a="ar-q-plus" data-id="${esc(t.id)}">${ICON.plus} zum Projekt</button>`}
          <button class="chip" data-a="ar-q-zitieren" data-id="${esc(t.id)}">zitieren</button></div></div>`;
      inhalt = `<h3 class="abschnitt">Im Projekt (${p.literatur.length})</h3>${p.literatur.map((t) => zeile(t, true)).join("") || '<p class="leise klein">Keine. Über „Aus Merkliste“ in der Übersicht oder unten aus der Prüfung hinzufügen.</p>'}
        ${neu.length ? `<h3 class="abschnitt">Bei der letzten Prüfung neu gefunden (${neu.length})</h3>${neu.map((t) => zeile(t, false)).join("")}` : ""}`;
    }
    const fuss = S.kiReiter === "chat" ? `<div class="ki-fuss"><div class="chips">${(d.kiSchreibt ? ["Schreib mir das Wichtigste als Notiz hin", "Stell mir 2 Aufgaben zur Markierung", "Ist der Absatz fachlich richtig?"]
        : ["Ist der Absatz fachlich richtig?", "Formuliere die Markierung wissenschaftlicher", "Was fehlt in der Gliederung?"]).map((q) =>
        `<button class="chip" data-a="ar-chat-vorschlag" data-text="${esc(q)}">${esc(q)}</button>`).join("")}</div>
      <form class="eingabe" data-a="ar-chat"><textarea id="ar-eingabe" rows="1" placeholder="Frage zum Text …" aria-label="Frage an den Schreibassistenten"></textarea>
        <button class="knopf haupt rund" type="submit" aria-label="${S.laufend ? "Stopp" : "Senden"}">${S.laufend ? ICON.stopp : ICON.senden}</button></form></div>` : "";
    return kopf + `<div class="ki-verlauf" id="ar-ki-inhalt">${inhalt}</div>` + fuss;
  }

  function kiNeu() {
    const z = Z.ansicht;
    const el = $("#ar-ki");
    if (!el || z.art !== "dokument") return;
    const p = projekt(z.jid), d = S.doks[z.did];
    if (!p || !d) return;
    const eingabe = $("#ar-eingabe")?.value || "";
    el.innerHTML = kiHtml(p, d);
    const ta = $("#ar-eingabe");
    if (ta && eingabe) ta.value = eingabe;
    const w = $("#ar-ki-inhalt");
    if (w && S.kiReiter === "chat") w.scrollTop = w.scrollHeight;
  }

  function ansicht(a) {
    if (a.art === "arbeiten") return ansichtListe();
    const p = projekt(a.jid);
    if (!p) return ansichtListe();
    if (p.fehlt) return ansichtFehlt(p);
    if (a.art === "dokument") {
      const d = S.doks[a.did];
      if (!d) return reiter(a.did, p) + `<div class="projekt bereich"><p class="leise">Dieses Dokument steht nicht in der Projektdatei.</p></div>`;
      return ansichtDokument(p, d);
    }
    return ansichtProjekt(p);
  }

  // ---------------------------------------------------------------- nach dem Rendern
  function nach(a) {
    const p = projekt(a.jid);
    if (a.art === "arbeit" && p) {
      const fehlt = p.analysen.filter((pid) => !(pid in S.analysen));
      if (fehlt.length) Promise.all(fehlt.map(analyseHolen)).then(() => { if (Z.ansicht.jid === p.id && Z.ansicht.art === "arbeit") c.renderHaupt(); });
    }
    if (a.art !== "dokument" || !p) return;
    const d = S.doks[a.did];
    if (!d) return;
    p.analysen.forEach((pid) => analyseHolen(pid));
    const ed = $("#ar-seite");
    ed.innerHTML = d.html || "<p><br></p>";
    freiLaden(ed);
    ed.querySelectorAll(".ar-zit,.ar-litverz").forEach((x) => { x.contentEditable = "false"; });
    Formeln.neuSetzen(ed);
    Molekuel.neuSetzen(ed);
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (_) { /* egal */ }
    woerterZeigen(d);
    kiNeu();
    markierungen(d);
    if (normalisieren(ed)) { nummerieren(p, ed); d.html = dokHtml(ed); dokSpeichernBald(p, d, 500); }
    if (LernKi.oeffnen(p, d, ed)) { d.html = dokHtml(ed); dokSpeichernBald(p, d, 500); }
    editorEinrichten(p, d, ed);
  }

  /* ---------------------------------------------------------------- A4-Seiten
     Das Dokument bleibt ein einziges bearbeitbares Element. Die Seiten entstehen nur in der Darstellung:
     Ein Block, der über den unteren Rand (2 cm) einer Seite ragen würde, bekommt einen zusätzlichen Abstand oben,
     sodass er am Anfang der nächsten Seite (2,5 cm Rand) beginnt. Die Abstände stehen in einem eigenen <style>,
     nicht im Text, und werden deshalb nicht mitgespeichert. Nach einem manuellen Umbruch (.ar-umbruch) beginnt
     der nächste Block immer auf einer neuen Seite. Listenpunkte werden einzeln umbrochen.
     Grenzen: Ein einzelner Absatz oder eine Tabelle, die höher als eine ganze Seite ist, wird nicht geteilt. */
  const A4 = { h: 1123, luecke: 28, oben: 94, unten: 76 };     // 297 mm bei 96 dpi; Ränder 2,5 cm / 2 cm wie im PDF
  /* Zoom: fester Wert oder „Seitenbreite“ (Standard), dann so groß, dass das A4-Blatt in die Spalte passt (höchstens 125 %). */
  function zoomSetzen() {
    const st = $("#ar-stapel"), bahn = $(".ar-papierbahn");
    if (!st || !bahn) return;
    const z = Z.einst.arZoom ? Z.einst.arZoom / 100 : Math.max(0.4, Math.min(1.25, (bahn.clientWidth - 40) / 794));
    if (Math.abs((parseFloat(st.style.zoom) || 1) - z) > 0.005) st.style.zoom = z.toFixed(3);
    const w = $("#ar-zoomwert"); if (w) w.textContent = `${Math.round(z * 100)} %`;
    const sel = $('[data-ar="zoom"]'); if (sel) sel.value = String(Z.einst.arZoom || 0);
  }
  function zoomSchritt(richtung) {
    const jetzt = Math.round((parseFloat($("#ar-stapel")?.style.zoom) || 1) * 100);
    const neu = richtung > 0 ? ZOOMSTUFEN.find((z) => z > jetzt + 1) ?? 200 : [...ZOOMSTUFEN].reverse().find((z) => z < jetzt - 1) ?? 50;
    Z.einst.arZoom = richtung === 0 ? 0 : neu;
    c.einstSpeichern();
    zoomSetzen();
    const ed = $("#ar-seite"); if (ed) seitenBald(ed);
  }
  function seitenBald(ed) {
    if (S.seitenRaf) return;
    S.seitenRaf = requestAnimationFrame(() => { S.seitenRaf = 0; if (ed.isConnected) seitenUmbrechen(ed); });
  }
  function seitenUmbrechen(ed) {
    let stil = document.getElementById("ar-umbr-stil");
    if (!stil) { stil = document.createElement("style"); stil.id = "ar-umbr-stil"; document.head.appendChild(stil); }
    stil.textContent = "";
    const T = A4.h + A4.luecke, nutz = A4.h - A4.oben - A4.unten;
    const anfang = (k) => k * T + A4.oben, ende = (k) => k * T + A4.h - A4.unten;
    const regeln = [], neueSeite = [];
    let schub = 0, erzwingen = false, letzt = 0, vorher = null;
    const zoom = parseFloat($("#ar-stapel")?.style.zoom) || 1, edOben = ed.getBoundingClientRect().top;
    const lage = (el) => { const r = el.getBoundingClientRect(); return { top: (r.top - edOben) / zoom, h: r.height / zoom }; };
    // Behälter, deren Kinder einzeln umbrochen werden dürfen (Listen, Zitatblöcke, eingefügte div-Gruppen)
    const behaelter = (el) => /^(UL|OL|BLOCKQUOTE|DIV|SECTION|ARTICLE)$/.test(el.tagName) && !el.className && el.children.length > 1;
    const gehen = (eltern, pfad) => {
      [...eltern.children].forEach((el, i) => {
        const sel = `${pfad} > :nth-child(${i + 1})`;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.position === "absolute") return;
        const { top: top0, h } = lage(el), top = top0 + schub;
        const k = Math.max(0, Math.floor(top / T));
        let ziel = null;
        if (erzwingen) { if (top > anfang(k) + 1) ziel = anfang(k + 1); }
        else if (top > ende(k) - 1) ziel = anfang(k + 1);                                  // beginnt im unteren Rand
        else if (top + h > ende(k) + 1 && top > anfang(k) + 1) {
          if (behaelter(el)) { erzwingen = false; gehen(el, sel); vorher = el; return; }
          if (h <= nutz) ziel = anfang(k + 1);
          else if (el.classList.contains("ar-tabelle")) { zeilenUmbrechen(el, sel); vorher = el; return; }
        } else if (h > nutz && el.classList.contains("ar-tabelle")) { zeilenUmbrechen(el, sel); vorher = el; return; }
        if (ziel !== null) {
          const dy = ziel - top;
          const mt = parseFloat(cs.marginTop) || 0;
          const mbVor = vorher && vorher.parentElement === el.parentElement ? parseFloat(getComputedStyle(vorher).marginBottom) || 0 : 0;
          regeln.push(`${sel}{margin-top:${(Math.max(mt, mbVor) + dy).toFixed(1)}px!important}`);
          neueSeite.push(el);
          schub += dy;
        }
        erzwingen = el.classList.contains("ar-umbruch");
        letzt = Math.max(letzt, top0 + schub + h);
        vorher = el;
      });
    };
    /* Tabelle höher als eine Seite: Zeilen einzeln auf die nächste Seite schieben (Abstand über padding-top der Zellen). */
    const zeilenUmbrechen = (fig, sel) => {
      const t = fig.querySelector(":scope > table"); if (!t) return;
      [...t.rows].forEach((tr) => {
        const { top: top0, h } = lage(tr), top = top0 + schub, k = Math.max(0, Math.floor(top / T));
        if ((top + h > ende(k) + 1 && top > anfang(k) + 1 && h <= nutz) || top > ende(k) - 1) {
          const dy = anfang(k + 1) - top;
          const teil = tr.parentElement === t ? "" : ` > ${tr.parentElement.tagName.toLowerCase()}:nth-of-type(${[...t.children].filter((x) => x.tagName === tr.parentElement.tagName).indexOf(tr.parentElement) + 1})`;
          const pt = parseFloat(getComputedStyle(tr.cells[0] || tr).paddingTop) || 0;
          const zs = `${sel} > table${teil} > tr:nth-child(${[...tr.parentElement.children].indexOf(tr) + 1}) > *`;
          regeln.push(`${zs}{padding-top:${(pt + dy).toFixed(1)}px!important}`);
          // Gitterlinien nicht durch die Lücke zwischen den Seiten ziehen: senkrechte Linien erst ab der neuen Seite zeichnen
          if (fig.classList.contains("gitter")) regeln.push(`${zs}{border-left-color:transparent!important;border-right-color:transparent!important;background-color:transparent!important;
            background-image:linear-gradient(#bdbbb6,#bdbbb6),linear-gradient(#bdbbb6,#bdbbb6),linear-gradient(#bdbbb6,#bdbbb6)!important;background-repeat:no-repeat!important;
            background-size:1px calc(100% - ${dy.toFixed(1)}px),1px calc(100% - ${dy.toFixed(1)}px),100% 1px!important;background-position:left bottom,right bottom,left ${dy.toFixed(1)}px!important}`);
          neueSeite.push(tr);
          schub += dy;
        }
        letzt = Math.max(letzt, top0 + schub + h);
      });
      vorher = fig;
    };
    gehen(ed, "#ar-seite");
    S.neueSeite = neueSeite;
    stil.textContent = regeln.join("\n");
    Tinte.lage();                                            // Handschrift wandert mit ihren Absätzen
    letzt = Math.max(letzt, freiLage(ed));                   // frei platzierte Abbildungen wandern mit ihrem Anker
    const tinte = Tinte.unten();                             // wer in den unteren Rand einer Seite schreibt, bekommt die nächste Seite
    if (tinte) letzt = Math.max(letzt, tinte > ende(Math.floor(tinte / T)) - 40 ? anfang(Math.floor(tinte / T) + 1) + 1 : tinte);
    const seiten = Math.max(1, Math.floor(Math.max(0, letzt - 1) / T) + 1 + (erzwingen ? 1 : 0));
    stil.textContent += `\n#ar-seite.a4{min-height:${seiten * T - A4.luecke}px}`;
    const nr = $("#ar-nummern");
    if (nr && nr.childElementCount !== seiten) nr.innerHTML = Array.from({ length: seiten }, (_, k) => `<span style="top:${k * T + A4.h - 46}px">${k + 1}</span>`).join("");
    griffSetzen();
    if (S.seiten !== seiten) { S.seiten = seiten; const d = S.doks[ed.dataset.did]; if (d) woerterZeigen(d); }
    seitenVorschauBald();
  }

  // ---------------------------------------------------------------- Seitenübersicht (Vorschaubilder)
  /* Links neben dem Papier: alle A4-Seiten verkleinert. Dafür wird der Seitenstapel einmal geklont und auf die Breite
   * der Leiste skaliert; die Lücken zwischen den Seiten bleiben, so sieht jede Seite wie ein eigenes Vorschaubild aus.
   * Die Umbruch-Regeln (#ar-umbr-stil) gelten für den Klon über eine eigene Kopie mit anderem Selektor. */
  let vorschauTimer = 0;
  function seitenVorschauBald(ms = 900) {
    if (!Z.einst.arSeiten || !$("#ar-sl-strip")) return;
    clearTimeout(vorschauTimer);
    vorschauTimer = setTimeout(() => { vorschauTimer = 0; (window.requestIdleCallback || ((f) => f()))(() => seitenVorschau(), { timeout: 600 }); }, ms);
  }
  function seitenVorschau() {
    const strip = $("#ar-sl-strip"), stapel = $("#ar-stapel"), ed = $("#ar-seite"), leiste = $("#ar-seitenleiste");
    if (!strip || !stapel || !ed || !leiste || leiste.hidden) return;
    const T = A4.h + A4.luecke, seiten = Math.max(1, S.seiten || 1);
    const breite = Math.max(80, strip.clientWidth || 150), s = breite / 794;
    const klon = stapel.cloneNode(true);
    klon.removeAttribute("id");
    klon.style.zoom = "";
    klon.classList.remove("zeichnen");
    klon.classList.add("ar-sl-klon");
    klon.style.transform = `scale(${s})`;
    klon.querySelectorAll(".ar-nummern,.ar-bildgriff,.ar-tab-griff,button,input,textarea,select").forEach((x) => x.remove());
    klon.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    klon.querySelectorAll("[contenteditable]").forEach((x) => x.removeAttribute("contenteditable"));
    const seite = klon.querySelector(".ar-seite");
    if (seite) { seite.classList.add("ar-vorschau-seite"); seite.removeAttribute("spellcheck"); seite.removeAttribute("aria-label"); }
    klon.setAttribute("aria-hidden", "true");
    klon.inert = true;
    let stil = document.getElementById("ar-umbr-vorschau");
    if (!stil) { stil = document.createElement("style"); stil.id = "ar-umbr-vorschau"; document.head.appendChild(stil); }
    stil.textContent = (document.getElementById("ar-umbr-stil")?.textContent || "").replaceAll("#ar-seite", ".ar-sl-klon .ar-vorschau-seite");
    const hoehe = (seiten * T - A4.luecke) * s;
    strip.style.height = hoehe + "px";
    strip.replaceChildren(klon, ...Array.from({ length: seiten }, (_, k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ar-sl-seite";
      b.dataset.a = "ar-seite-hin";
      b.dataset.k = String(k);
      b.style.top = (k * T * s) + "px";
      b.style.height = (A4.h * s) + "px";
      b.setAttribute("aria-label", `Zu Seite ${k + 1}`);
      b.innerHTML = `<span>${k + 1}</span>`;
      return b;
    }));
    const z = $("#ar-sl-zahl"); if (z) z.textContent = `${seiten}`;
    aktiveSeite();
  }
  function seitenleisteUmschalten() {
    Z.einst.arSeiten = !Z.einst.arSeiten;
    c.einstSpeichern();
    const l = $("#ar-seitenleiste");
    if (l) l.hidden = !Z.einst.arSeiten;
    document.querySelectorAll(".ar-seitenknopf").forEach((b) => b.setAttribute("aria-pressed", String(!!Z.einst.arSeiten)));
    if (Z.einst.arSeiten) { leisteMessen(); seitenVorschau(); }
    zoomSetzen();
  }
  /* Wie hoch die oben klebende Menüleiste ist: darunter klebt die Seitenübersicht. */
  function leisteMessen() {
    const m = $(".ar-menue"), w = $(".ar-werkzeuge");
    const el = m && getComputedStyle(m).position === "sticky" ? m : w;
    if (el) document.documentElement.style.setProperty("--ar-wh", Math.round(el.getBoundingClientRect().height) + "px");
  }
  function zurSeite(k) {
    const stapel = $("#ar-stapel"), haupt = $("#haupt");
    if (!stapel || !haupt) return;
    const zoom = parseFloat(stapel.style.zoom) || 1;
    const oben = ($(".ar-werkzeuge")?.getBoundingClientRect().bottom || haupt.getBoundingClientRect().top) + 12;
    haupt.scrollBy({ top: stapel.getBoundingClientRect().top + k * (A4.h + A4.luecke) * zoom - oben, behavior: "smooth" });
  }
  function aktiveSeite() {
    const stapel = $("#ar-stapel"), haupt = $("#haupt"), strip = $("#ar-sl-strip");
    if (!stapel || !haupt || !strip || $("#ar-seitenleiste")?.hidden) return;
    const zoom = parseFloat(stapel.style.zoom) || 1, hr = haupt.getBoundingClientRect();
    const oben = Math.max(hr.top, $(".ar-menue")?.getBoundingClientRect().bottom || hr.top);
    const mitte = oben + (hr.bottom - oben) * 0.3 - stapel.getBoundingClientRect().top;
    const amEnde = haupt.scrollTop + haupt.clientHeight >= haupt.scrollHeight - 4;      // ganz unten: die letzte sichtbare Seite
    const bezug = amEnde ? hr.bottom - 80 - stapel.getBoundingClientRect().top : mitte;
    const k = Math.max(0, Math.min((S.seiten || 1) - 1, Math.floor(bezug / zoom / (A4.h + A4.luecke))));
    strip.querySelectorAll(".ar-sl-seite").forEach((b) => b.classList.toggle("an", +b.dataset.k === k));
    const b = strip.querySelector(`.ar-sl-seite[data-k="${k}"]`), l = $("#ar-seitenleiste");
    if (b && l && l.dataset.k !== String(k)) {
      l.dataset.k = String(k);
      const br = b.getBoundingClientRect(), lr = l.getBoundingClientRect(), kopf = $(".ar-sl-kopf")?.offsetHeight || 40;
      if (br.top < lr.top + kopf || br.bottom > lr.bottom) l.scrollBy({ top: br.top - lr.top - kopf - 10, behavior: "smooth" });
    }
  }

  function woerterZeigen(d) {
    const el = $("#ar-woerter");
    if (el) { const n = woerter(d.html); el.textContent = `${n.toLocaleString("de-DE")} Wörter${S.seiten ? ` · ${S.seiten} ${S.seiten === 1 ? "Seite" : "Seiten"}` : ""}`; }
  }

  function editorEinrichten(p, d, ed) {
    const leiste = $(".ar-werkzeuge");
    S.seitenBeob?.disconnect(); S.seitenGroesse?.disconnect();
    S.seitenBeob = new MutationObserver(() => seitenBald(ed));
    S.seitenBeob.observe(ed, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
    S.seitenGroesse = new ResizeObserver(() => seitenBald(ed));
    S.seitenGroesse.observe(ed);
    S.bahnGroesse?.disconnect();
    S.bahnGroesse = new ResizeObserver(() => zoomSetzen());
    S.bahnGroesse.observe($(".ar-papierbahn"));
    $(".ar-papierbahn").addEventListener("wheel", (ev) => { if (!ev.ctrlKey && !ev.metaKey) return; ev.preventDefault(); zoomSchritt(ev.deltaY < 0 ? 1 : -1); }, { passive: false });
    $(".ar-zoomleiste").addEventListener("mousedown", (ev) => ev.preventDefault());
    $(".ar-zoomleiste").addEventListener("click", (ev) => { const b = ev.target.closest("[data-z]"); if (b) zoomSchritt(+b.dataset.z); });
    DokDiagramm.binden(ed);
    griffeEinrichten(p, d, ed);
    freiEinrichten(p, d, ed);
    spaltenZiehen(p, d, ed);
    Tinte.binden({ d, ed, stapel: $("#ar-stapel"), ebene: $("#ar-tinte"), leiste: $(".ar-zeichnen"),
      geaendert: () => dokSpeichernBald(p, d, 400), seiten: () => seitenBald(ed), reiter: () => bandWaehlen("zeichnen"),
      feldEinfuegen: (art) => schreibfeldEinfuegen(p, d, ed, art), feldGeaendert: () => geaendert(p, d, ed) });
    zoomSetzen();
    seitenUmbrechen(ed);
    woerterZeigen(d);
    leisteMessen();
    S.menueGroesse?.disconnect();
    S.menueGroesse = new ResizeObserver(() => leisteMessen());
    S.menueGroesse.observe($(".ar-menue"));
    seitenVorschau();
    const haupt = $("#haupt");
    if (S.seitenScroll) S.seitenScroll.el.removeEventListener("scroll", S.seitenScroll.f);
    let raf = 0;
    const f = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; aktiveSeite(); }); };
    haupt?.addEventListener("scroll", f, { passive: true });
    S.seitenScroll = haupt ? { el: haupt, f } : null;
    ed.addEventListener("input", () => {
      loseBilder(ed);                                       // z. B. ein aus dem Browser gezogenes <img>
      Tinte.blockIds(ed);
      nummerieren(p, ed);
      d.html = dokHtml(ed);
      woerterZeigen(d);
      dokSpeichernBald(p, d);
      if (ed.querySelector(":scope > .ar-aufgabe") || S.kiReiter === "ueben") uebenBald();
    });
    ed.addEventListener("paste", (ev) => {
      const bilder = [...(ev.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type));
      if (bilder.length) { ev.preventDefault(); auswahlZurueck(ed); (async () => { for (const f of bilder) await bildEinfuegen(p, d, f); })(); return; }
      const html = ev.clipboardData?.getData("text/html");
      const text = ev.clipboardData?.getData("text/plain") || "";
      if (!html && !/\n/.test(text)) return;                // eine Zeile reiner Text: Browser macht das richtig
      ev.preventDefault();
      document.execCommand("insertHTML", false, html ? saeubern(html) : textAbsaetze(text));
      normalisieren(ed);
      geaendert(p, d, ed);
    });
    ed.addEventListener("dblclick", (ev) => {
      const dg = ev.target.closest?.(".ar-diagramm");
      if (dg) { ev.preventDefault(); diagrammEinfuegen(p, d, DokDiagramm.lesen(dg) || {}, dg); return; }
      const mol = ev.target.closest?.(".ar-molekuel");
      if (mol) {
        ev.preventDefault();
        try { molekuelEinfuegen(p, d, { mol: JSON.parse(mol.dataset.mol), name: mol.dataset.name }, mol); } catch (_) { meldung("Die Moleküldaten sind beschädigt.", "fehler"); }
        return;
      }
      const f = ev.target.closest?.(".ar-formel,.ar-formel-block");
      if (!f || f.closest(".ar-ki-block")) return;                 // Formeln der KI-Blöcke nicht bearbeiten
      ev.preventDefault();
      formelEinfuegen(p, d, { tex: f.dataset.tex, art: f.dataset.art, block: f.classList.contains("ar-formel-block") }, f);
    });
    ed.addEventListener("click", (ev) => {
      const li = ev.target.closest?.(".ar-ivz li[data-ziel]");
      if (li) { const h = $$("h2,h3", ed).filter((x) => !x.closest(".ar-litverz,.ar-ivz") && x.textContent.trim())[+li.dataset.ziel]; h?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const a = ev.target.closest?.("a[href]");
      if (a && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); window.open(a.href, "_blank", "noopener"); }
      const bild = ev.target.closest?.(ABB_WAHL);
      if (bild && !ev.target.closest("figcaption")) bildWaehlen(bild); else if (S.bildWahl) bildWaehlen(null);
    });
    ed.addEventListener("toggle", () => { d.html = dokHtml(ed); dokSpeichernBald(p, d, 400); }, true);   // Musterlösung auf/zu
    ed.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "h") { ev.preventDefault(); suchDialog(p, d, ed); return; }
      if (S.bildWahl && abbDa(S.bildWahl) && (ev.key === "Delete" || ev.key === "Backspace")) { ev.preventDefault(); bildLayout(p, d, ed, "b-weg"); return; }
      if (S.bildWahl && istFrei(S.bildWahl) && /^Arrow(Left|Right|Up|Down)$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {   // frei: mit Pfeiltasten schieben
        ev.preventDefault();
        const f = S.bildWahl, s = ev.shiftKey ? 10 : 1, dx = ev.key === "ArrowLeft" ? -s : ev.key === "ArrowRight" ? s : 0, dy = ev.key === "ArrowUp" ? -s : ev.key === "ArrowDown" ? s : 0;
        f.style.left = Math.max(0, Math.min(BLATT.b - f.offsetWidth, (parseFloat(f.style.left) || 0) + dx)).toFixed(1) + "px";
        f.style.top = Math.max(0, (parseFloat(f.style.top) || 0) + dy).toFixed(1) + "px";
        freiAbgelegt(p, d, ed, f);
        return;
      }
      if (S.bildWahl && ev.key === "Escape") { bildWaehlen(null); return; }
      if (S.pinsel && ev.key === "Escape") { pinselAus(ed); return; }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); befehl(p, d, "umbruch"); return; }
      if ((ev.ctrlKey || ev.metaKey) && ["+", "=", "-", "0"].includes(ev.key)) { ev.preventDefault(); zoomSchritt(ev.key === "-" ? -1 : ev.key === "0" ? 0 : 1); return; }
      if (ev.key === "Tab" && ev.target.closest && zelleVon(ed)) { ev.preventDefault(); zelleWeiter(p, d, ed, ev.shiftKey ? -1 : 1); return; }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); dokSpeichern(p, d); }
    });
    const merken = () => {
      const sel = document.getSelection();
      if (sel?.rangeCount && ed.contains(sel.anchorNode)) {
        S.bereich = sel.getRangeAt(0).cloneRange();
        tabReiter(!!zelleVon(ed));
        const block = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
        const art = block?.closest("h1,h2,h3,blockquote,p,li")?.tagName.toLowerCase();
        const wahl = $(".ar-absatz");
        if (wahl && art && wahl.value !== art && ["p", "h1", "h2", "h3", "blockquote"].includes(art)) wahl.value = art;
        zustandZeigen(ed);
        if (block) {                                        // Schriftart und -größe an der Cursorstelle anzeigen
          const cs = getComputedStyle(block);
          const pt = Math.round((parseFloat(cs.fontSize) * 0.75) * 2) / 2;
          const g = $(".ar-groesse"); if (g) g.value = GROESSEN.includes(pt) ? String(pt) : "";
          const sw = $(".ar-schrift");
          if (sw) { const erst = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim(); const o = SCHRIFTEN.find(([v]) => v && v.split(",")[0].replace(/["']/g, "").trim() === erst); sw.value = o ? o[0] : ""; }
        }
      }
    };
    document.addEventListener("selectionchange", merken);
    // beim nächsten Rendern Listener wieder abbauen
    const aufraeumen = new MutationObserver(() => { if (!document.body.contains(ed)) { document.removeEventListener("selectionchange", merken); aufraeumen.disconnect(); } });
    aufraeumen.observe($("#haupt"), { childList: true });

    leiste.addEventListener("mousedown", (ev) => { if (ev.target.closest("button[data-ar]")) ev.preventDefault(); });   // Auswahl im Text behalten
    const randZeigen = () => leiste.querySelectorAll(".ar-gruppe").forEach((g) => { g.classList.toggle("ar-mehr-rechts", g.scrollLeft + g.clientWidth < g.scrollWidth - 4); g.classList.toggle("ar-mehr-links", g.scrollLeft > 4); });
    leiste.querySelectorAll(".ar-gruppe").forEach((g) => g.addEventListener("scroll", randZeigen, { passive: true }));
    new ResizeObserver(randZeigen).observe(leiste); setTimeout(randZeigen, 0);
    $(".ar-band-reiter").addEventListener("click", () => setTimeout(randZeigen, 0));
    leiste.addEventListener("wheel", (ev) => { const g = ev.target.closest(".ar-gruppe"); if (!g || g.scrollWidth <= g.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return; ev.preventDefault(); g.scrollLeft += ev.deltaY; }, { passive: false });
    leiste.addEventListener("dblclick", (ev) => { if (ev.target.closest('[data-ar="pinsel"]')) { pinselAus(ed); formatAufnehmen(ed, true); } });
    ed.addEventListener("mouseup", () => { if (S.pinsel) setTimeout(() => formatAnwenden(p, d, ed), 0); });
    leiste.addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-ar]");
      if (!b) return;
      if (b.dataset.ar === "vl") { vorlageSetzen(ed, +b.dataset.vl); geaendert(p, d, ed); zustandZeigen(ed); return; }
      befehl(p, d, b.dataset.ar);
      zustandZeigen(ed);
    });
    $(".ar-band-reiter").addEventListener("mousedown", (ev) => { if (ev.target.closest("[data-band]")) ev.preventDefault(); });
    $(".ar-band-reiter").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-band]");
      if (b) bandWaehlen(b.dataset.band);
    });
    leiste.addEventListener("change", (ev) => {
      const el = ev.target, art = el.dataset.ar;
      if (!art) return;
      if (art === "bildbreite") { bildLayout(p, d, ed, "breite", el.value); el.value = ""; return; }
      if (art === "fall") { if (el.value && fallAendern(ed, el.value)) geaendert(p, d, ed); el.value = ""; return; }
      if (art === "sperr") { inlineStil(ed, "letterSpacing", el.value); geaendert(p, d, ed); zustandZeigen(ed); return; }
      if (art === "absatzabstand") { const [v, n] = el.value ? el.value.split("/").map(Number) : [null, null];
        for (const b of bloeckeInAuswahl(ed)) { b.style.marginTop = v === null ? "" : v + "pt"; b.style.marginBottom = n === null ? "" : n + "pt"; }
        geaendert(p, d, ed); zustandZeigen(ed); return; }
      if (art === "rahmen") { for (const b of bloeckeInAuswahl(ed)) { b.classList.remove(...RAHMEN.map(([k]) => k).filter(Boolean)); if (el.value) b.classList.add(el.value); if (!b.className) b.removeAttribute("class"); }
        geaendert(p, d, ed); zustandZeigen(ed); return; }
      if (art === "tabstil" || art === "tabausr" || art === "zellfarbe") { tabelleAendern(p, d, ed, art, el.value); if (art !== "zellfarbe") el.value = ""; return; }
      if (art === "absatz") {
        auswahlZurueck(ed);
        const vor = obersterBlock(ed), id = vor?.dataset.b;
        document.execCommand("formatBlock", false, `<${el.value}>`);
        const nach = obersterBlock(ed);                    // Handschrift bleibt am Absatz, auch wenn Chrome ihn ersetzt
        if (id && nach && nach !== vor && !ed.querySelector(`:scope > [data-b="${CSS.escape(id)}"]`)) nach.dataset.b = id;
      }
      else if (art === "schrift") stilSetzen(ed, "fontFamily", el.value);
      else if (art === "groesse" && el.value) stilSetzen(ed, "fontSize", el.value + "pt");
      else if (art === "abstand") { for (const b of bloeckeInAuswahl(ed)) b.style.lineHeight = el.value; }
      else if (art === "farbe") { auswahlZurueck(ed); document.execCommand("styleWithCSS", false, true); document.execCommand("foreColor", false, el.value); }
      else if (art === "marker") { auswahlZurueck(ed); document.execCommand("styleWithCSS", false, true); document.execCommand("hiliteColor", false, el.value); }
      else if (art === "zoom") { Z.einst.arZoom = parseInt(el.value, 10) || 0; c.einstSpeichern(); zoomSetzen(); seitenBald(ed); return; }
      else return;
      if (art !== "farbe" && art !== "marker") ed.focus({ preventScroll: true });
      geaendert(p, d, ed);
    });
    $("#ar-bilddatei").addEventListener("change", async (ev) => {
      const dateien = [...(ev.target.files || [])];
      ev.target.value = "";
      if (S.bildErsetzen && dateien[0]) { const alt = S.bildErsetzen; S.bildErsetzen = null; await bildEinfuegen(p, d, dateien[0], alt); return; }
      for (const f of dateien) await bildEinfuegen(p, d, f);
    });
    ziehenEinrichten(p, d, ed);
    ziehbar(ed);
  }

  const $$ = (sel, wurzel = document) => [...wurzel.querySelectorAll(sel)];
  function geaendert(p, d, ed) {
    Tinte.blockIds(ed);
    nummerieren(p, ed);
    ziehbar(ed);
    d.html = dokHtml(ed);
    woerterZeigen(d);
    dokSpeichernBald(p, d, 300);
    uebenBald();
  }
  /* Liste im Reiter „Üben“ nachziehen, wenn sich das Dokument ändert (z. B. Aufgabe per Tastatur gelöscht) */
  function uebenBald() {
    if (S.kiReiter !== "ueben") return;
    clearTimeout(timer.ueben);
    timer.ueben = setTimeout(() => { if (S.kiReiter === "ueben" && !document.activeElement?.closest?.("#ar-ki")) kiNeu(); }, 700);
  }

  function bandWaehlen(name) {
    S.band = name;
    $$(".ar-band-reiter [data-band]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.band === name)));
    $$("[data-band-inhalt]").forEach((x) => { x.hidden = x.dataset.bandInhalt !== name; });
  }
  /* Oberster Block (direktes Kind von #ar-seite) an der Cursorstelle */
  function obersterBlock(ed) {
    const sel = document.getSelection();
    let n = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null;
    if (n && n.nodeType !== 1) n = n.parentElement;
    while (n && n.parentElement !== ed) n = n.parentElement;
    return n && ed.contains(n) ? n : null;
  }
  /* Schreibfeld: freier Platz im Text für Handschrift (kariert, liniert oder leer). Ohne Cursor im Text kommt es ans Ende. */
  function schreibfeldEinfuegen(p, d, ed, art = "kariert") {
    const html = `<div class="ar-schreibfeld ${["kariert", "liniert", "leer"].includes(art) ? art : "kariert"}" contenteditable="false" style="height:300px"></div><p><br></p>`;
    if (S.bereich && ed.contains(S.bereich.startContainer)) { auswahlZurueck(ed); document.execCommand("insertHTML", false, html); }
    else ed.insertAdjacentHTML("beforeend", html);
    geaendert(p, d, ed);
    meldung("Schreibfeld eingefügt. Mit dem Stift hineinschreiben; schreibst du unten weiter, wird es größer.");
  }

  /* Blöcke (Absätze, Überschriften, Listenpunkte), die die Auswahl berührt; ohne Auswahl der Block am Cursor. */
  /* Aktive Werkzeuge markieren (aria-pressed bzw. .ar-aktiv an Auswahlfeldern), wie in Word. */
  const ZUSTAND = ["bold", "italic", "underline", "strikeThrough", "superscript", "subscript", "insertUnorderedList", "insertOrderedList", "justifyLeft", "justifyCenter", "justifyRight", "justifyFull"];
  function zustandZeigen(ed) {
    const leiste = $(".ar-werkzeuge"); if (!leiste) return;
    const r = S.bereich; if (!r || !ed.contains(r.startContainer)) return;
    const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const block = el.closest("p,h1,h2,h3,li,blockquote,td,th") || el;
    const cs = getComputedStyle(el), bs = getComputedStyle(block);
    const an = (k, ja) => leiste.querySelectorAll(`[data-ar="${k}"]`).forEach((b) => { if (b.getAttribute("aria-pressed") !== String(!!ja)) b.setAttribute("aria-pressed", String(!!ja)); });
    for (const w of alleWerkzeuge()) if (w[3] && ZUSTAND.includes(w[3])) { let st = false; try { st = document.queryCommandState(w[3]); } catch (_) { /* egal */ } an(w[0], st); }
    an("kapit", cs.fontVariantCaps === "small-caps" || cs.fontVariant === "small-caps");
    an("erstzeile", parseFloat(bs.textIndent) > 1);
    an("pinsel", !!S.pinsel);
    // Felder: aktuellen Wert zeigen und markieren, wenn vom Standard abweichend
    const feld = (k, wert, aktiv) => { const f = leiste.querySelector(`[data-ar="${k}"]`); if (!f) return; if (wert !== undefined && [...f.options].some((o) => o.value === wert)) f.value = wert; else if (wert !== undefined) f.value = ""; f.classList.toggle("ar-aktiv", !!aktiv); };
    const fs = parseFloat(bs.fontSize), lh = parseFloat(bs.lineHeight) / fs;
    const lhw = isFinite(lh) ? ["1.0", "1.15", "1.5", "2.0"].find((x) => Math.abs(parseFloat(x) - lh) < 0.04) : undefined;
    feld("abstand", block.style.lineHeight ? lhw || "" : "", !!block.style.lineHeight);
    const ls = el.closest("[style*='letter-spacing']")?.style.letterSpacing || "";
    feld("sperr", ls, !!ls);
    const mt = block.style.marginTop, mb = block.style.marginBottom;
    const pt = (v) => (/pt$/.test(v) ? parseFloat(v) : Math.round(parseFloat(v || 0) * 0.75));
    const abw = mt || mb ? `${pt(mt || "0")}/${pt(mb || "0")}` : "";
    feld("absatzabstand", abw, !!(mt || mb));
    const rk = RAHMEN.find(([k]) => k && block.classList.contains(k))?.[0] || "";
    feld("rahmen", rk, !!rk);
    const sw = leiste.querySelector('[data-ar="schrift"]'); if (sw) sw.classList.toggle("ar-aktiv", !!el.closest("[style*='font-family']"));
    const gr = leiste.querySelector('[data-ar="groesse"]'); if (gr) gr.classList.toggle("ar-aktiv", !!el.closest("[style*='font-size']"));
    // Farben
    const farbe = el.closest("[style*='color']:not([style*='background'])") || el.closest("font[color]");
    const fj = $("#ar-farbe-jetzt"); if (fj) { fj.style.borderBottomColor = farbe ? cs.color : "#c0392b"; fj.closest("label")?.classList.toggle("ar-aktiv", !!farbe && !/rgb\(27, 27, 29\)/.test(cs.color)); }
    let hg = null; for (let x = el; x && x !== block.parentElement; x = x.parentElement) { const b = x.style?.backgroundColor; if (b) { hg = b; break; } }
    const mj = $("#ar-marker-jetzt"); if (mj) { mj.style.background = hg || ""; mj.closest("label")?.classList.toggle("ar-aktiv", !!hg); }
    // Formatvorlage
    const tag = block.tagName.toLowerCase(), kl = VL_KLASSEN.find((k) => block.classList.contains(k)) || "";
    const vi = FVORLAGEN.findIndex(([t, k]) => t === tag && k === kl);
    leiste.querySelectorAll(".ar-vl").forEach((b) => b.setAttribute("aria-selected", String(+b.dataset.vl === vi)));
  }

  /* Format übertragen (Pinsel): Format der Cursorstelle merken, beim nächsten Markieren anwenden. */
  function formatAufnehmen(ed, dauer) {
    auswahlZurueck(ed);
    const r = S.bereich; if (!r || !ed.contains(r.startContainer)) { meldung("Setze den Cursor zuerst in Text mit dem gewünschten Format.", "fehler"); return; }
    const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const cs = getComputedStyle(el), q = (c) => { try { return document.queryCommandState(c); } catch (_) { return false; } };
    let hg = ""; for (let x = el; x && x !== ed; x = x.parentElement) { if (x.style?.backgroundColor) { hg = x.style.backgroundColor; break; } }
    S.pinsel = { dauer, bold: q("bold"), italic: q("italic"), underline: q("underline"), strikeThrough: q("strikeThrough"),
      superscript: q("superscript"), subscript: q("subscript"),
      fontFamily: el.closest("[style*='font-family']")?.style.fontFamily || "", fontSize: el.closest("[style*='font-size']")?.style.fontSize || "",
      color: el.closest("[style*='color']:not([style*='background'])") ? cs.color : "", hg, caps: cs.fontVariantCaps === "small-caps", sperr: el.closest("[style*='letter-spacing']")?.style.letterSpacing || "" };
    ed.classList.add("ar-pinsel-an");
    zustandZeigen(ed);
    meldung(dauer ? "Format aufgenommen – markiere Text, so oft du willst. Esc beendet." : "Format aufgenommen – jetzt den Zieltext markieren.");
  }
  function formatAnwenden(p, d, ed) {
    const f = S.pinsel; if (!f) return;
    const sel = document.getSelection(); if (!sel.rangeCount || sel.isCollapsed || !ed.contains(sel.anchorNode)) return;
    S.bereich = sel.getRangeAt(0).cloneRange();
    const blockStil = bloeckeInAuswahl(ed).map((b) => [b, b.getAttribute("style"), b.getAttribute("class")]);
    document.execCommand("removeFormat");
    for (const [b, st, kl] of blockStil) { if (!b.isConnected) continue; if (st) b.setAttribute("style", st); if (kl) b.setAttribute("class", kl); }
    document.execCommand("styleWithCSS", false, true);
    for (const k of ["bold", "italic", "underline", "strikeThrough", "superscript", "subscript"]) if (f[k]) document.execCommand(k);
    if (f.color) document.execCommand("foreColor", false, f.color);
    if (f.hg) document.execCommand("hiliteColor", false, f.hg);
    S.bereich = sel.getRangeAt(0).cloneRange();
    if (f.fontFamily) stilSetzen(ed, "fontFamily", f.fontFamily);
    S.bereich = document.getSelection().rangeCount ? document.getSelection().getRangeAt(0).cloneRange() : S.bereich;
    if (f.fontSize) stilSetzen(ed, "fontSize", f.fontSize);
    if (f.caps) inlineStil(ed, "fontVariant", "small-caps");
    if (f.sperr) inlineStil(ed, "letterSpacing", f.sperr);
    for (const b of bloeckeInAuswahl(ed)) b.querySelectorAll("span[style]").forEach((x) => {     // Reste von removeFormat aufräumen
      [...x.style].filter((k) => /^font-variant-/.test(k) && x.style.getPropertyValue(k) === "normal").forEach((k) => x.style.removeProperty(k));
      if (!x.getAttribute("style").trim()) x.replaceWith(...x.childNodes);
    });
    if (!f.dauer) pinselAus(ed);
    geaendert(p, d, ed);
  }
  function pinselAus(ed) { S.pinsel = null; ed.classList.remove("ar-pinsel-an"); zustandZeigen(ed); }

  /* Beliebige Zeicheneigenschaft auf die Markierung (je Block ein <span>), ohne Markierung auf den ganzen Absatz. */
  function inlineStil(ed, prop, wert) {
    auswahlZurueck(ed);
    const r = S.bereich;
    if (!r || r.collapsed) { for (const b of bloeckeInAuswahl(ed)) { b.style[prop] = wert; b.querySelectorAll("span").forEach((x) => { x.style[prop] = ""; }); } return; }
    const bloecke = bloeckeInAuswahl(ed);
    const neu = document.createRange(); let erst = null, letzt = null;
    for (const b of bloecke) {
      const t = document.createRange(); t.selectNodeContents(b);
      if (b.contains(r.startContainer)) t.setStart(r.startContainer, r.startOffset);
      if (b.contains(r.endContainer)) t.setEnd(r.endContainer, r.endOffset);
      if (t.collapsed) continue;
      const span = document.createElement("span"); span.style[prop] = wert;
      span.append(t.extractContents());
      span.querySelectorAll("span").forEach((x) => { x.style[prop] = ""; if (!x.getAttribute("style")) x.replaceWith(...x.childNodes); });
      t.insertNode(span);
      erst = erst || span; letzt = span;
    }
    if (erst) { neu.setStartBefore(erst); neu.setEndAfter(letzt); const s2 = document.getSelection(); s2.removeAllRanges(); s2.addRange(neu); S.bereich = neu.cloneRange(); }
  }
  /* Groß-/Kleinschreibung: ändert die Buchstaben selbst (wie Word), nur in der Markierung. */
  function fallAendern(ed, art) {
    auswahlZurueck(ed);
    const r = S.bereich; if (!r || r.collapsed) { meldung("Markiere zuerst den Text.", "fehler"); return false; }
    const knoten = []; const w = document.createTreeWalker(r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentElement : r.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (r.intersectsNode(n) && !n.parentElement.closest(".ar-formel,.ar-zit,[contenteditable=false]")) knoten.push(n);
    let anfang = true;
    for (const n of knoten) {
      const von = n === r.startContainer ? r.startOffset : 0, bis = n === r.endContainer ? r.endOffset : n.data.length;
      const t = n.data.slice(von, bis);
      let neu;
      if (art === "gross") neu = t.toLocaleUpperCase("de-DE");
      else if (art === "klein") neu = t.toLocaleLowerCase("de-DE");
      else if (art === "umkehren") neu = [...t].map((c) => (c === c.toLocaleUpperCase("de-DE") ? c.toLocaleLowerCase("de-DE") : c.toLocaleUpperCase("de-DE"))).join("");
      else if (art === "wort") neu = t.toLocaleLowerCase("de-DE").replace(/(^|[\s\-–(„"])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase("de-DE"));
      else neu = [...t.toLocaleLowerCase("de-DE")].map((c) => { if (anfang && /\p{L}/u.test(c)) { anfang = false; return c.toLocaleUpperCase("de-DE"); } if (/[.!?]/.test(c)) anfang = true; return c; }).join("");
      n.data = n.data.slice(0, von) + neu + n.data.slice(bis);
    }
    return true;
  }
  function vorlageSetzen(ed, i) {
    const [tag, kl] = FVORLAGEN[i];
    auswahlZurueck(ed);
    document.execCommand("formatBlock", false, `<${tag}>`);
    for (const b of bloeckeInAuswahl(ed)) { b.classList.remove(...VL_KLASSEN); if (kl) b.classList.add(kl); if (!b.className) b.removeAttribute("class"); }
  }

  function bloeckeInAuswahl(ed) {
    const jetzt = document.getSelection();
    if (jetzt?.rangeCount && ed.contains(jetzt.anchorNode)) S.bereich = jetzt.getRangeAt(0).cloneRange();
    const r = S.bereich && ed.contains(S.bereich.startContainer) ? S.bereich : null;
    if (!r) return [];
    const SEL = "p,h1,h2,h3,li,blockquote";
    const alle = $$(SEL, ed).filter((b) => !b.querySelector(SEL));
    const drin = alle.filter((b) => r.intersectsNode(b));
    if (drin.length) return drin;
    const n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const b = n?.closest(SEL);
    return b && ed.contains(b) ? [b] : [];
  }

  /* Schriftart oder -größe: mit markiertem Text nur dort, sonst für den ganzen Absatz. */
  function stilSetzen(ed, prop, wert) {
    auswahlZurueck(ed);
    const sel = document.getSelection();
    const r = sel.rangeCount ? sel.getRangeAt(0) : null;
    if (!r || r.collapsed) {
      for (const b of bloeckeInAuswahl(ed)) {
        b.style[prop] = wert;
        b.querySelectorAll("span,font").forEach((x) => { if (x.style) x.style[prop] = ""; });
      }
      return;
    }
    document.execCommand("styleWithCSS", false, true);
    if (prop === "fontFamily") document.execCommand("fontName", false, "ar-marke");
    else document.execCommand("fontSize", false, "7");
    $$('span[style*="ar-marke"], font[face="ar-marke"], span[style*="xxx-large"], font[size="7"]', ed).forEach((x) => {
      if (prop === "fontFamily" && !/ar-marke/.test(x.getAttribute("style") || x.getAttribute("face") || "")) return;
      if (prop === "fontSize" && !/xxx-large/.test(x.getAttribute("style") || "") && x.getAttribute("size") !== "7") return;
      const span = document.createElement("span");
      span.setAttribute("style", (x.getAttribute("style") || "").replace(prop === "fontFamily" ? /font-family:[^;]*;?/g : /font-size:[^;]*;?/g, ""));
      span.style[prop] = wert;
      if (!span.getAttribute("style")?.trim()) span.removeAttribute("style");
      span.append(...x.childNodes);
      x.replaceWith(span);
      span.querySelectorAll("span").forEach((y) => { y.style[prop] = ""; });
    });
  }

  function schrittGroesse(ed, richtung) {
    const n = S.bereich?.startContainer;
    const el = n ? (n.nodeType === 1 ? n : n.parentElement) : ed;
    const jetztPt = parseFloat(getComputedStyle(el).fontSize) * 0.75 / (parseFloat($("#ar-stapel")?.style.zoom) || 1);
    const liste = GROESSEN;
    const naechste = richtung > 0 ? liste.find((g) => g > jetztPt + 0.1) || 72 : [...liste].reverse().find((g) => g < jetztPt - 0.1) || 6;
    stilSetzen(ed, "fontSize", naechste + "pt");
  }

  /* Formeln, Moleküle, Bilder per Ziehen verschieben */
  const ZIEHBAR = ".ar-formel,.ar-formel-block,.ar-molekuel,.ar-bild,.ar-diagramm,.ar-tab-griff";
  function ziehbar(ed) { ed.querySelectorAll(ZIEHBAR).forEach((x) => { if (x.getAttribute("draggable") !== "true" && !x.closest(".ar-ki-block")) x.setAttribute("draggable", "true"); }); }
  function ziehenEinrichten(p, d, ed) {
    let el = null;
    const linie = document.createElement("div");
    linie.className = "ar-ablage-linie";
    let innen = false;                                       // Ziehen beginnt im Editor (Text verschieben macht der Browser)
    ed.addEventListener("dragstart", (ev) => {
      innen = true;
      el = ev.target.closest?.(ZIEHBAR);
      if (el?.closest(".ar-ki-block")) { ev.preventDefault(); el = null; return; }
      if (el?.classList.contains("ar-tab-griff")) { el = el.closest(".ar-tabelle"); ev.dataTransfer.setDragImage?.(el, 10, 10); }
      if (!el || !ed.contains(el)) { el = null; return; }
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", " ");
      el.classList.add("ar-zieht");
    });
    const istBlock = () => el && !el.classList.contains("ar-formel") && !el.classList.contains("lay-zeile");
    const dateienDabei = (ev) => [...(ev.dataTransfer?.types || [])].includes("Files");
    ed.addEventListener("dragover", (ev) => { if (!el && dateienDabei(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = "copy"; } });
    /* Bild aus dem Browser oder einer anderen App (ohne Datei): selbst einfügen statt als <img> ohne Breitengrenze */
    ed.addEventListener("drop", (ev) => {
      if (el || innen || dateienDabei(ev)) return;
      const html = ev.dataTransfer?.getData("text/html") || "";
      const uri = (ev.dataTransfer?.getData("text/uri-list") || "").split(/\r?\n/).find((u) => u && !u.startsWith("#")) || "";
      if (!/<img\b/i.test(html) && !/^data:image\//.test(uri)) return;
      ev.preventDefault();
      const r = document.caretRangeFromPoint?.(ev.clientX, ev.clientY);
      if (r && ed.contains(r.startContainer)) { const s2 = document.getSelection(); s2.removeAllRanges(); s2.addRange(r); S.bereich = r.cloneRange(); }
      auswahlZurueck(ed);
      const sauber = saeubern(/<img\b/i.test(html) ? html : `<img src="${esc(uri)}">`);
      if (!/ar-bild/.test(sauber)) { meldung("Dieses Bild lässt sich nicht übernehmen. Speichere es als Datei und ziehe die Datei hinein.", "fehler"); return; }
      document.execCommand("insertHTML", false, sauber);
      geaendert(p, d, ed);
    });
    ed.addEventListener("drop", (ev) => {
      if (el || !dateienDabei(ev)) return;
      const bilder = [...ev.dataTransfer.files].filter((f) => /^image\//.test(f.type));
      ev.preventDefault();
      if (!bilder.length) { meldung("Nur Bilddateien (PNG, JPG, GIF, WebP, SVG) lassen sich hier ablegen.", "fehler"); return; }
      const r = document.caretRangeFromPoint?.(ev.clientX, ev.clientY);
      if (r && ed.contains(r.startContainer)) { const s2 = document.getSelection(); s2.removeAllRanges(); s2.addRange(r); S.bereich = r.cloneRange(); }
      (async () => { for (const f of bilder) await bildEinfuegen(p, d, f); })();
    });
    const ziel = (ev) => {
      const r = document.caretRangeFromPoint?.(ev.clientX, ev.clientY);
      if (!r || !ed.contains(r.startContainer) || el.contains(r.startContainer)) return null;
      if (!istBlock()) return { r };
      let k = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      while (k && k.parentElement !== ed) k = k.parentElement;
      if (!k || k === el || k === linie) return null;
      const box = k.getBoundingClientRect();
      return { k, nachher: ev.clientY > box.top + box.height / 2 };
    };
    ed.addEventListener("dragover", (ev) => {
      if (!el) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "move";
      if (!istBlock()) return;
      const z = ziel(ev);
      if (!z) { linie.remove(); return; }
      if (z.nachher) z.k.after(linie); else z.k.before(linie);
    });
    ed.addEventListener("dragleave", (ev) => { if (!ed.contains(ev.relatedTarget)) linie.remove(); });
    ed.addEventListener("drop", (ev) => {
      if (!el) return;
      ev.preventDefault();
      const z = ziel(ev);
      linie.remove();
      if (z) {
        if (z.r) {
          const luecke = el.nextSibling?.nodeType === 3 && el.nextSibling.data === "\u200b" ? el.nextSibling : null;
          z.r.insertNode(el);
          el.after(luecke || document.createTextNode("\u200b"));
        } else if (z.nachher) z.k.after(el); else z.k.before(el);
        geaendert(p, d, ed);
      }
    });
    ed.addEventListener("dragend", () => { el?.classList.remove("ar-zieht"); el = null; innen = false; linie.remove(); });
  }

  async function bildEinfuegen(p, d, datei, ersetzen = null) {
    const ed = $("#ar-seite");
    if (datei.size > 15 * 1024 * 1024) { meldung("Das Bild ist größer als 15 MB.", "fehler"); return; }
    const url = await new Promise((ok, f) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = f; r.readAsDataURL(datei); });
    let quelle = url;
    if (!/svg/.test(datei.type)) {                         // große Fotos verkleinern, damit das Dokument nicht riesig wird
      const img = await new Promise((ok, f) => { const i = new Image(); i.onload = () => ok(i); i.onerror = f; i.src = url; });
      const max = 1800, f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      if (f < 1 || datei.size > 1.5 * 1024 * 1024) {
        const cv = Object.assign(document.createElement("canvas"), { width: Math.round(img.naturalWidth * f), height: Math.round(img.naturalHeight * f) });
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        quelle = datei.type === "image/png" && cv.width * cv.height < 1.2e6 ? cv.toDataURL("image/png") : cv.toDataURL("image/jpeg", 0.88);
      }
    }
    if (ersetzen && abbDa(ersetzen)) { const im = ersetzen.querySelector("img"); im.src = quelle; im.alt = datei.name; geaendert(p, d, ed); bildWaehlen(ersetzen); return; }
    auswahlZurueck(ed);
    const name = esc(datei.name.replace(/\.\w+$/, "").replace(/^image$/i, "Bild"));
    document.execCommand("insertHTML", false, `<figure class="ar-bild lay-oben aus-mitte" contenteditable="false" draggable="true" style="width:60%"><img src="${quelle}" alt="${name}">` +
      `<figcaption contenteditable="true"><span class="ar-abb-nr" contenteditable="false"></span>${name}</figcaption></figure><p><br></p>`);
    geaendert(p, d, ed);
  }

  function auswahlZurueck(ed) {
    const jetzt = document.getSelection();
    if (jetzt?.rangeCount && ed.contains(jetzt.anchorNode)) S.bereich = jetzt.getRangeAt(0).cloneRange();   // aktueller als das letzte selectionchange
    ed.focus({ preventScroll: true });
    if (S.bereich && ed.contains(S.bereich.startContainer)) { const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(S.bereich); }
  }

  function befehl(p, d, art) {
    const ed = $("#ar-seite");
    const w = alleWerkzeuge().find((x) => x[0] === art);
    if (w?.[3]) {
      auswahlZurueck(ed);
      if (/^justify/.test(w[3])) document.execCommand("styleWithCSS", false, true);
      document.execCommand(w[3], false, null);
      if (w[3] === "removeFormat") for (const b of bloeckeInAuswahl(ed)) { b.style.fontFamily = ""; b.style.fontSize = ""; }
      geaendert(p, d, ed);
      return;
    }
    if (art === "pinsel") { if (S.pinsel) pinselAus(ed); else formatAufnehmen(ed, false); return; }
    if (art === "kapit") { const aktiv = $('[data-ar="kapit"]')?.getAttribute("aria-pressed") === "true"; inlineStil(ed, "fontVariant", aktiv ? "normal" : "small-caps"); geaendert(p, d, ed); zustandZeigen(ed); return; }
    if (art === "erstzeile") { const bl = bloeckeInAuswahl(ed); const an = !bl.some((b) => parseFloat(b.style.textIndent) > 0); bl.forEach((b) => { b.style.textIndent = an ? "1.25cm" : ""; }); geaendert(p, d, ed); zustandZeigen(ed); return; }
    if (art === "kleiner" || art === "groesser") { schrittGroesse(ed, art === "groesser" ? 1 : -1); geaendert(p, d, ed); return; }
    if (art === "marker-weg") { auswahlZurueck(ed); document.execCommand("styleWithCSS", false, true); document.execCommand("hiliteColor", false, "transparent"); geaendert(p, d, ed); return; }
    if (art === "einzug+" || art === "einzug-") {
      auswahlZurueck(ed);
      const bl = bloeckeInAuswahl(ed);
      if (bl.some((b) => b.tagName === "LI")) document.execCommand(art === "einzug+" ? "indent" : "outdent");
      else for (const b of bl) { const jetzt = parseFloat(b.style.marginLeft) || 0; const neu = Math.max(0, jetzt + (art === "einzug+" ? 1.25 : -1.25)); b.style.marginLeft = neu ? neu + "cm" : ""; }
      geaendert(p, d, ed);
      return;
    }
    if (art === "bild") { $("#ar-bilddatei").click(); return; }
    if (art === "link") { linkDialog(p, d, ed); return; }
    if (art === "zeichen") { zeichenDialog(p, d, ed); return; }
    if (art === "schreibfeld") { schreibfeldEinfuegen(p, d, ed, "kariert"); return; }
    if (art === "umbruch") { auswahlZurueck(ed); document.execCommand("insertHTML", false, '<div class="ar-umbruch" contenteditable="false"></div><p><br></p>'); geaendert(p, d, ed); return; }
    if (art === "ivz") {
      if (!ed.querySelector(".ar-ivz")) { auswahlZurueck(ed); document.execCommand("insertHTML", false, '<div class="ar-ivz" contenteditable="false"></div><p><br></p>'); }
      nummerieren(p, ed);
      geaendert(p, d, ed);
      meldung("Inhaltsverzeichnis aktualisiert. Es aktualisiert sich beim Schreiben selbst.");
      return;
    }
    if (art === "suchen") { suchDialog(p, d, ed); return; }
    if (art === "statistik") { statistik(ed); return; }
    if (art === "rechtschreib") { Z.einst.arRechtschreib = Z.einst.arRechtschreib === false; c.einstSpeichern(); ed.spellcheck = Z.einst.arRechtschreib !== false; meldung(`Rechtschreibprüfung ${ed.spellcheck ? "an" : "aus"}.`); return; }
    if (art === "tabelle") {
      auswahlZurueck(ed);
      const zelle = "<td><br></td>";
      document.execCommand("insertHTML", false, `<figure class="ar-tabelle gitter">${TAB_GRIFF}<figcaption><span class="ar-tab-nr" contenteditable="false"></span>Beschriftung</figcaption><table class="ar-tab"><tbody><tr>${"<th><br></th>".repeat(3)}</tr><tr>${zelle.repeat(3)}</tr><tr>${zelle.repeat(3)}</tr></tbody></table></figure><p><br></p>`);
      geaendert(p, d, ed);
    } else if (art === "formel" || art === "reaktion") {
      formelEinfuegen(p, d, { art: art === "reaktion" ? "chemie" : "mathe" });
    } else if (art === "molekuel") molekuelEinfuegen(p, d, {});
    else if (art === "diagramm") diagrammEinfuegen(p, d, {});
    else if (["z-oben", "z-unten", "s-links", "s-rechts", "z-weg", "s-weg", "t-weg", "kopf", "t-titel", "gleich", "t-hoch", "t-runter", "zellfarbe-weg"].includes(art)) tabelleAendern(p, d, ed, art);
    else if (art === "zoom-" || art === "zoom+") zoomSchritt(art === "zoom+" ? 1 : -1);
    else if (/^(b-|ba-)/.test(art)) bildLayout(p, d, ed, art);
    else if (art === "zitat") zitierDialog(p, d);
    else if (art === "verzeichnis") {
      nummerieren(p, ed, { verzeichnis: true });
      d.html = dokHtml(ed);
      dokSpeichernBald(p, d, 50);
      meldung("Literaturverzeichnis steht am Ende des Dokuments.");
    }
  }

  /* Neue Formel an der Cursorstelle oder eine vorhandene (alt) ersetzen. */
  async function formelEinfuegen(p, d, vorher, alt = null) {
    const ed = $("#ar-seite");
    const w = await Formeln.bearbeiten(vorher);
    if (!w || !ed) return;
    const html = Formeln.element(w);
    if (alt && ed.contains(alt)) {
      const neu = html2dom(html).firstElementChild;
      if (w.block && !alt.classList.contains("ar-formel-block") && alt.closest("p,li,h1,h2,h3,blockquote")) {
        alt.closest("p,li,h1,h2,h3,blockquote").after(neu); alt.remove();
      } else alt.replaceWith(neu);
    } else {
      auswahlZurueck(ed);
      if (w.block) document.execCommand("insertHTML", false, html + "<p><br></p>");
      else {                                 // inline per Range: insertHTML würde den Absatz um das MathML herum teilen
        const sel = document.getSelection();
        const r = sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
        const knoten = html2dom(html).firstElementChild, luecke = document.createTextNode("\u200b");
        if (r) { r.deleteContents(); r.insertNode(luecke); r.insertNode(knoten); } else (ed.querySelector("p:last-of-type") || ed).append(knoten, luecke);
        const neu = document.createRange(); neu.setStartAfter(luecke); neu.collapse(true);
        sel.removeAllRanges(); sel.addRange(neu);
      }
    }
    nummerieren(p, ed);
    d.html = dokHtml(ed);
    woerterZeigen(d);
    dokSpeichernBald(p, d, 50);
  }

  async function diagrammEinfuegen(p, d, vorher, alt = null) {
    const ed = $("#ar-seite");
    const w = await DokDiagramm.bearbeiten(vorher);
    if (!w || !ed) return;
    const html = DokDiagramm.element(w);
    if (alt && abbDa(alt)) {
      const neu = html2dom(html).firstElementChild, vorherBreite = +(DokDiagramm.lesen(alt)?.breite || 100), breiteGleich = +(w.breite || 100) === vorherBreite;
      neu.classList.add(...[...alt.classList].filter((k) => /^(lay-|aus-)/.test(k) || k === "ohne-titel" || k === "rahmen"));
      if (istFrei(alt)) {
        neu.style.cssText = alt.style.cssText;
        if (!breiteGleich) neu.style.width = ((SPALTE * (+w.breite || 100)) / 100).toFixed(1) + "px";
        for (const k of ["anker", "dy"]) if (alt.dataset[k]) neu.dataset[k] = alt.dataset[k];
        freiVorbereiten(neu);
      } else if (breiteGleich && alt.style.width) neu.style.width = alt.style.width;   // mit der Maus gezogene Breite bleibt
      const gewaehlt = S.bildWahl === alt;
      alt.replaceWith(neu);
      if (gewaehlt) bildWaehlen(neu);
      if (istFrei(neu)) { freiAbgelegt(p, d, ed, neu); return; }
    }
    else { auswahlZurueck(ed); document.execCommand("insertHTML", false, html + "<p><br></p>"); }
    geaendert(p, d, ed);
  }

  /* ---------------------------------------------------------------- Tabellen
     Jede Tabelle steckt in <figure class="ar-tabelle STIL"> mit Griff zum Verschieben (⠿) und optionaler Beschriftung „Tab. n“.
     Spaltenbreiten stehen in <colgroup> (in %), damit sie im Export und PDF gleich bleiben. */
  const TAB_GRIFF = '<span class="ar-tab-griff" contenteditable="false" draggable="true" title="Tabelle verschieben (ziehen)">⠿</span>';
  function tabellenEinhuellen(ed) {
    ed.querySelectorAll("table").forEach((t) => {
      if (t.closest(".ar-tabelle") || t.closest(".ar-litverz,.fm-bilanz")) return;
      const fig = document.createElement("figure");
      fig.className = "ar-tabelle gitter";
      t.before(fig); fig.append(t);
      t.classList.add("ar-tab");
    });
    ed.querySelectorAll(".ar-tabelle").forEach((fig) => {
      if (!fig.querySelector(":scope > table")) { fig.remove(); return; }
      if (!fig.querySelector(":scope > .ar-tab-griff")) fig.insertAdjacentHTML("afterbegin", TAB_GRIFF);
    });
  }
  const zelleVon = (ed) => { const n = (S.bereich || document.getSelection()?.getRangeAt?.(0))?.startContainer; const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && ed.contains(el) ? el.closest("td,th") : null; };
  function tabReiter(an) {
    const r = $('.ar-band-reiter [data-band="tabelle"]');
    if (!r || r.hidden === !an) return;
    r.hidden = !an;
    if (!an && S.band === "tabelle") $('.ar-band-reiter [data-band="start"]')?.click();
  }
  function raster(t) {                       // Zellen als Matrix (ohne verbundene Zellen)
    return [...t.rows].map((r) => [...r.cells]);
  }
  function cursorIn(el) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(true); const s = document.getSelection(); s.removeAllRanges(); s.addRange(r); S.bereich = r.cloneRange(); }
  function zelleWeiter(p, d, ed, schritt) {
    const z = zelleVon(ed); if (!z) return;
    const t = z.closest("table"), alle = [...t.querySelectorAll("td,th")];
    let i = alle.indexOf(z) + schritt;
    if (i >= alle.length) { tabelleAendern(p, d, ed, "z-unten"); return; }
    if (i < 0) i = 0;
    cursorIn(alle[i]);
  }
  function tabelleAendern(p, d, ed, art, wert) {
    auswahlZurueck(ed);
    const z = zelleVon(ed);
    if (!z) { meldung("Setze den Cursor zuerst in eine Tabellenzelle.", "fehler"); return; }
    const t = z.closest("table"), fig = t.closest(".ar-tabelle");
    const zeile = z.parentElement, spalte = z.cellIndex, M = raster(t);
    const neueZelle = (wie) => { const x = document.createElement(wie.tagName === "TH" && wie.parentElement.rowIndex === 0 ? "th" : "td"); x.innerHTML = "<br>"; if (wie.style.backgroundColor) x.style.backgroundColor = wie.style.backgroundColor; return x; };
    const cols = () => { let cg = t.querySelector("colgroup"); return cg ? [...cg.children] : null; };
    if (art === "z-oben" || art === "z-unten") {
      const neu = document.createElement("tr");
      [...zeile.cells].forEach((c) => { const x = document.createElement(art === "z-oben" && zeile.rowIndex === 0 && c.tagName === "TH" ? "th" : "td"); x.innerHTML = "<br>"; neu.append(x); });
      if (art === "z-oben") zeile.before(neu); else zeile.after(neu);
      cursorIn(neu.cells[Math.min(spalte, neu.cells.length - 1)]);
    } else if (art === "s-links" || art === "s-rechts") {
      M.forEach((r) => { const ref = r[Math.min(spalte, r.length - 1)]; const x = neueZelle(ref); if (art === "s-links") ref.before(x); else ref.after(x); });
      const cg = cols(); if (cg) { const c0 = cg[spalte]; const nc = document.createElement("col"); if (art === "s-links") c0?.before(nc); else c0?.after(nc); spaltenGleich(t); }
    } else if (art === "z-weg") {
      if (t.rows.length <= 1) { tabelleAendern(p, d, ed, "t-weg"); return; }
      const nach = zeile.nextElementSibling || zeile.previousElementSibling; zeile.remove(); cursorIn(nach.cells[Math.min(spalte, nach.cells.length - 1)]);
    } else if (art === "s-weg") {
      if (M[0].length <= 1) { tabelleAendern(p, d, ed, "t-weg"); return; }
      M.forEach((r) => r[spalte]?.remove()); cols()?.[spalte]?.remove(); if (cols()) spaltenGleich(t);
      cursorIn(zeile.cells[Math.max(0, spalte - 1)]);
    } else if (art === "t-weg") {
      const nach = (fig || t).nextElementSibling; (fig || t).remove(); if (nach) cursorIn(nach);
    } else if (art === "kopf") {
      const r0 = t.rows[0], istKopf = [...r0.cells].every((c) => c.tagName === "TH");
      [...r0.cells].forEach((c) => { const x = document.createElement(istKopf ? "td" : "th"); x.innerHTML = c.innerHTML; x.style.cssText = c.style.cssText; c.replaceWith(x); });
    } else if (art === "t-titel" && fig) {
      const cap = fig.querySelector(":scope > figcaption");
      if (cap) cap.remove(); else fig.querySelector(".ar-tab-griff").insertAdjacentHTML("afterend", '<figcaption><span class="ar-tab-nr" contenteditable="false"></span>Beschriftung</figcaption>');
    } else if (art === "gleich") spaltenGleich(t);
    else if ((art === "t-hoch" || art === "t-runter") && fig) {
      if (art === "t-hoch" && fig.previousElementSibling) fig.previousElementSibling.before(fig);
      if (art === "t-runter" && fig.nextElementSibling) fig.nextElementSibling.after(fig);
      fig.scrollIntoView({ block: "nearest" });
    } else if (art === "tabstil" && fig && wert) { TABSTILE.forEach(([k]) => fig.classList.remove(k)); fig.classList.add(wert); }
    else if (art === "tabausr" && fig && wert) { fig.classList.remove("voll", "mitte"); if (wert !== "auto") fig.classList.add(wert); }
    else if (art === "zellfarbe" || art === "zellfarbe-weg") {
      const r = S.bereich; const zellen = [...t.querySelectorAll("td,th")].filter((c) => r && !r.collapsed ? r.intersectsNode(c) : c === z);
      zellen.forEach((c) => { c.style.backgroundColor = art === "zellfarbe" ? wert : ""; });
    }
    geaendert(p, d, ed);
  }
  function spaltenGleich(t) {
    const n = Math.max(...[...t.rows].map((r) => r.cells.length));
    t.querySelector("colgroup")?.remove();
    t.insertAdjacentHTML("afterbegin", `<colgroup>${`<col style="width:${(100 / n).toFixed(2)}%">`.repeat(n)}</colgroup>`);
    t.style.width = "100%"; t.style.tableLayout = "fixed";
  }
  /* Spaltenbreite mit Maus oder Finger: am rechten Rand einer Zelle ziehen. */
  function spaltenZiehen(p, d, ed) {
    const RAND = 5, RAND_FINGER = 14;
    const amRand = (ev, rand = RAND) => { const c = ev.target.closest?.("td,th"); if (!c || !ed.contains(c) || !c.closest(".ar-tabelle")) return null; const r = c.getBoundingClientRect(); return r.right - ev.clientX <= rand && ev.clientX <= r.right + 1 && c.nextElementSibling ? c : null; };
    const beginnen = (c, x0) => {
      const t = c.closest("table"), n = Math.max(...[...t.rows].map((r) => r.cells.length));
      const breiten = [...t.rows[0].cells].map((x) => x.getBoundingClientRect().width);
      const gesamt = t.getBoundingClientRect().width;
      if (!t.querySelector("colgroup") || t.querySelector("colgroup").children.length !== n) { t.querySelector("colgroup")?.remove(); t.insertAdjacentHTML("afterbegin", `<colgroup>${breiten.map((b) => `<col style="width:${(b / gesamt * 100).toFixed(2)}%">`).join("")}</colgroup>`); }
      t.style.width = t.style.width || (gesamt / (t.closest(".ar-tabelle")?.getBoundingClientRect().width || gesamt) * 100).toFixed(1) + "%"; t.style.tableLayout = "fixed";
      const col = t.querySelectorAll("col"), i = c.cellIndex, a0 = breiten[i], b0 = breiten[i + 1];
      S.spalteZieh = true;
      return {
        bew: (x) => {
          const dx = Math.max(24 - a0, Math.min(b0 - 24, x - x0));
          col[i].style.width = ((a0 + dx) / gesamt * 100).toFixed(2) + "%";
          col[i + 1].style.width = ((b0 - dx) / gesamt * 100).toFixed(2) + "%";
        },
        ende: () => { S.spalteZieh = false; ed.classList.remove("ar-spaltenrand"); geaendert(p, d, ed); },
      };
    };
    ed.addEventListener("mousemove", (ev) => { if (S.spalteZieh) return; const c = amRand(ev); ed.classList.toggle("ar-spaltenrand", !!c); });
    ed.addEventListener("mousedown", (ev) => {
      const c = amRand(ev); if (!c || ev.button !== 0 || S.spalteZieh) return;
      ev.preventDefault();
      const z = beginnen(c, ev.clientX);
      const bew = (e) => z.bew(e.clientX);
      const los = () => { document.removeEventListener("mousemove", bew); document.removeEventListener("mouseup", los); z.ende(); };
      document.addEventListener("mousemove", bew); document.addEventListener("mouseup", los);
    });
    // Finger und Stift: gleiche Geste über Pointer-Events; solange gezogen wird, scrollt die Seite nicht
    ed.addEventListener("touchmove", (ev) => { if (S.spalteZieh && ev.cancelable) ev.preventDefault(); }, { passive: false });
    ed.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType === "mouse") return;
      const c = amRand(ev, RAND_FINGER); if (!c || S.spalteZieh) return;
      const z = beginnen(c, ev.clientX), id = ev.pointerId;
      const bew = (e) => { if (e.pointerId === id) z.bew(e.clientX); };
      const los = (e) => { if (e.pointerId !== id) return; ["pointermove", "pointerup", "pointercancel"].forEach((t) => document.removeEventListener(t, t === "pointermove" ? bew : los)); z.ende(); };
      document.addEventListener("pointermove", bew); document.addEventListener("pointerup", los); document.addEventListener("pointercancel", los);
    });
  }

  async function molekuelEinfuegen(p, d, vorher, alt = null) {
    const ed = $("#ar-seite");
    const w = await Molekuel.bearbeiten(vorher);
    if (!w || !ed) return;
    const html = Molekuel.element(w);
    if (alt && ed.contains(alt)) alt.replaceWith(html2dom(html).firstElementChild);
    else { auswahlZurueck(ed); document.execCommand("insertHTML", false, html + "<p><br></p>"); }
    nummerieren(p, ed);
    d.html = dokHtml(ed);
    dokSpeichernBald(p, d, 50);
  }

  /* ---------------------------------------------------------------- Bilder und Diagramme wie in Word
     Layout als Klasse an <figure class="ar-bild"> bzw. <figure class="ar-diagramm">: lay-oben (eigene Zeile, aus-links/-mitte/-rechts),
     lay-links / lay-rechts (umflossen), lay-zeile (nur Bilder: steht in der Textzeile; dann <span> im Absatz statt <figure>),
     lay-frei (frei auf der Seite, vor dem Text). Ohne Beschriftung: ohne-titel. Größe: an einer der vier Ecken ziehen.

     Frei platzierte Abbildungen liegen NICHT im bearbeitbaren Text, sondern in einer eigenen Ebene #ar-frei über den Seiten.
     Im Text würde Chrome sie beim Löschen neben ihnen mitnehmen (Entf am Absatzende) oder den Absatz danach zerreißen (Rücktaste).
     Jede hängt an einem Block (data-anker = data-b des Absatzes, data-dy = Abstand zu seiner Oberkante) und wandert mit ihm,
     wenn sich der Text davor ändert, wie „Mit Text verschieben“ in Word. Gespeichert wird die Ebene am Ende von d.html
     (<div class="ar-frei-ebene">…</div>, siehe dokHtml/freiLaden). Koordinaten in px wie #ar-seite ohne Zoom. */
  const ABB_WAHL = ".ar-bild,.ar-diagramm";
  const BLATT = { b: 794, links: 94, rechts: 76 }, SPALTE = BLATT.b - BLATT.links - BLATT.rechts;   // 21 cm, Ränder 2,5 / 2 cm
  const freiEbene = () => $("#ar-frei");
  const istFrei = (f) => !!f?.parentElement?.classList?.contains("ar-frei-ebene");
  const istDiagramm = (f) => !!f?.classList?.contains("ar-diagramm");
  const abbDa = (f) => !!f?.isConnected && (!!$("#ar-seite")?.contains(f) || !!freiEbene()?.contains(f));
  const innenVon = (f) => f?.querySelector(":scope > img, :scope > svg") || f?.querySelector("img, svg");
  const zoomVon = () => parseFloat($("#ar-stapel")?.style.zoom) || 1;
  const cm = (px) => (px / (96 / 2.54)).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const ankerVon = (ed, f) => (f.dataset.anker ? ed.querySelector(`:scope > [data-b="${CSS.escape(f.dataset.anker)}"]`) : null);

  /* Dokument-HTML zum Speichern: Text plus die Ebene mit den frei platzierten Abbildungen. */
  function dokHtml(ed) {
    const fe = ed?.id === "ar-seite" ? freiEbene() : null;
    if (!fe || !fe.children.length) return ed.innerHTML;
    return ed.innerHTML + `<div class="ar-frei-ebene">${fe.innerHTML.replace(/ ar-(gewaehlt|frei-zieht)\b/g, "")}</div>`;
  }
  function freiLaden(ed) {
    const fe = freiEbene();
    if (!fe) return;
    fe.innerHTML = "";
    ed.querySelectorAll(":scope > .ar-frei-ebene").forEach((e) => { fe.append(...e.children); e.remove(); });
    [...fe.children].forEach((f) => { if (f.matches(ABB_WAHL)) freiVorbereiten(f); else f.remove(); });
  }
  function freiVorbereiten(f) {
    f.removeAttribute("draggable");
    f.classList.remove("ar-gewaehlt", "ar-frei-zieht", "lay-oben", "lay-links", "lay-rechts", "lay-zeile", "aus-links", "aus-mitte", "aus-rechts");
    f.classList.add("lay-frei");
    f.querySelectorAll("img").forEach((im) => im.setAttribute("draggable", "false"));
  }
  /* Nicht in die Lücke zwischen zwei Blättern und nicht über die Blattkante hinaus. */
  function aufBlatt(top, h) {
    const T = A4.h + A4.luecke;
    top = Math.max(0, top);
    let k = Math.floor(top / T);
    if (top > k * T + A4.h - 1) { k++; top = k * T + A4.oben; }
    if (top + h > k * T + A4.h) top = Math.max(k * T, k * T + A4.h - h);
    return top;
  }
  /* Anker: der letzte Block, der über der Oberkante der Abbildung beginnt (über dem ersten Block: der erste). */
  function freiAnkern(ed, f, top) {
    Tinte.blockIds(ed);
    let best = null;
    for (const el of ed.children) {
      if (!el.dataset.b || el.classList.contains("ar-ablage-linie")) continue;
      if (!best || el.offsetTop <= top + 0.5) best = el; else break;
    }
    if (best) { f.dataset.anker = best.dataset.b; f.dataset.dy = (top - best.offsetTop).toFixed(1); }
    else { delete f.dataset.anker; delete f.dataset.dy; }
  }
  /* Nach jedem Seitenumbruch: frei platzierte Abbildungen an ihre Anker setzen. Gibt die tiefste Unterkante zurück. */
  function freiLage(ed) {
    const fe = freiEbene();
    if (!fe || !ed?.isConnected) return 0;
    fe.style.left = ed.offsetLeft + "px"; fe.style.top = ed.offsetTop + "px";
    let unten = 0;
    for (const f of fe.children) {
      let top = parseFloat(f.style.top) || 0;
      if (S.freiZieh !== f) {                                  // die gerade gezogene springt nicht
        const a = ankerVon(ed, f);
        if (a) top = a.offsetTop + (parseFloat(f.dataset.dy) || 0); else freiAnkern(ed, f, top);
        top = aufBlatt(top, f.offsetHeight);
        if (Math.abs((parseFloat(f.style.top) || 0) - top) > 0.4) f.style.top = top.toFixed(1) + "px";
      }
      unten = Math.max(unten, top + f.offsetHeight);
    }
    return unten;
  }
  /* Nach Ziehen, Größe oder Layout: aufs Blatt holen, neu verankern, speichern, Seitenzahl prüfen. */
  function freiAbgelegt(p, d, ed, f) {
    const top = aufBlatt(parseFloat(f.style.top) || 0, f.offsetHeight);
    f.style.top = top.toFixed(1) + "px";
    freiAnkern(ed, f, top);
    geaendert(p, d, ed);
    seitenBald(ed);
    griffSetzen();
  }
  /* Aus dem Text in die freie Ebene: bleibt zunächst genau dort stehen, wo es war. */
  function inFreiEbene(ed, fig) {
    const fe = freiEbene();
    if (!fe) return fig;
    const z = zoomVon(), r = fig.getBoundingClientRect(), r0 = ed.getBoundingClientRect();
    const w = r.width / z, left = (r.left - r0.left) / z, top = (r.top - r0.top) / z;
    const luecke = fig.nextSibling?.nodeType === 3 && fig.nextSibling.data === "​" ? fig.nextSibling : null;
    luecke?.remove();
    fe.append(fig);
    freiVorbereiten(fig);
    fig.style.width = w.toFixed(1) + "px";
    fig.style.left = Math.max(0, Math.min(BLATT.b - w, left)).toFixed(1) + "px";
    fig.style.top = top.toFixed(1) + "px";
    freiAnkern(ed, fig, top);
    return fig;
  }
  /* Aus der freien Ebene zurück in den Text: hinter (bzw. vor) den Block, an dem es hängt. */
  function ausFreiEbene(ed, fig) {
    const top = parseFloat(fig.style.top) || 0, w = fig.offsetWidth;
    let a = ankerVon(ed, fig);
    if (!a) { freiAnkern(ed, fig, top); a = ankerVon(ed, fig); }
    const davor = (parseFloat(fig.dataset.dy) || 0) < 0;
    fig.classList.remove("lay-frei");
    fig.style.left = ""; fig.style.top = "";
    fig.style.width = Math.max(5, Math.min(100, (w / SPALTE) * 100)).toFixed(1) + "%";
    delete fig.dataset.anker; delete fig.dataset.dy;
    fig.setAttribute("contenteditable", "false"); fig.setAttribute("draggable", "true");
    fig.querySelectorAll("img").forEach((im) => im.removeAttribute("draggable"));
    if (a) { if (davor) a.before(fig); else a.after(fig); } else ed.append(fig);
    return fig;
  }

  function bildWaehlen(fig) {
    $$(".ar-bild.ar-gewaehlt,.ar-diagramm.ar-gewaehlt").forEach((x) => { if (x !== fig) x.classList.remove("ar-gewaehlt"); });
    S.bildWahl = fig || null;
    if (!fig) griffSetzen();
    const r = $('.ar-band-reiter [data-band="bild"]');
    if (fig) {
      fig.classList.add("ar-gewaehlt");
      if (r) { r.hidden = false; if (S.band !== "bild") { S.bandVorBild = S.band; r.click(); } }
      bildLeisteZeigen(fig);
    } else if (r && !r.hidden) {
      r.hidden = true;
      if (S.band === "bild") $(`.ar-band-reiter [data-band="${S.bandVorBild && S.bandVorBild !== "bild" ? S.bandVorBild : "start"}"]`)?.click();
    }
  }
  /* Auswahlrahmen mit den vier Griffen genau über das Bild bzw. Diagramm legen. */
  function griffSetzen() {
    const g = $("#ar-bildgriff"), f = S.bildWahl, st = $("#ar-stapel");
    if (!g) return;
    const im = f && f.isConnected ? innenVon(f) : null;
    if (!im || !st) { g.hidden = true; return; }
    const z = zoomVon(), r = im.getBoundingClientRect(), r0 = st.getBoundingClientRect();
    g.hidden = false;
    g.style.left = ((r.left - r0.left) / z).toFixed(1) + "px"; g.style.top = ((r.top - r0.top) / z).toFixed(1) + "px";
    g.style.width = (r.width / z).toFixed(1) + "px"; g.style.height = (r.height / z).toFixed(1) + "px";
  }
  function bildLeisteZeigen(fig) {
    griffSetzen();
    const an = (k, ja) => { const b = $(`[data-ar="${k}"]`); if (b) b.setAttribute("aria-pressed", String(!!ja)); };
    const lay = istFrei(fig) ? "frei" : fig.classList.contains("lay-zeile") ? "zeile" : fig.classList.contains("lay-links") ? "links" : fig.classList.contains("lay-rechts") ? "rechts" : "oben";
    ["zeile", "oben", "links", "rechts", "frei"].forEach((k) => an("b-" + k, lay === k));
    ["links", "mitte", "rechts"].forEach((k) => an("ba-" + k, lay === "oben" && (fig.classList.contains("aus-" + k) || (k === "mitte" && !/aus-(links|rechts)/.test(fig.className)))));
    an("b-titel", !fig.classList.contains("ohne-titel") && lay !== "zeile");
    an("b-rahmen", fig.classList.contains("rahmen"));
    const dg = istDiagramm(fig), zeile = $('[data-ar="b-zeile"]'), ers = $('[data-ar="b-ersetzen"]');
    if (zeile) zeile.disabled = dg;
    if (ers) { ers.textContent = dg ? "✎ Bearbeiten" : "↻ Ersetzen"; ers.title = dg ? "Daten und Art des Diagramms ändern (Doppelklick)" : "Anderes Bild an dieser Stelle"; ers.setAttribute("aria-label", ers.title); }
  }
  function bildLayout(p, d, ed, art, wert) {
    let fig = S.bildWahl;
    if (!fig || !abbDa(fig)) { meldung("Klicke zuerst auf ein Bild oder Diagramm.", "fehler"); return; }
    const LAY = ["lay-oben", "lay-links", "lay-rechts", "lay-zeile", "lay-frei"];
    const setzeLay = (k) => { fig.classList.remove(...LAY); fig.classList.add(k); };
    const alsSpan = () => {                                    // in die Textzeile: <span> an den Anfang des nächsten Absatzes
      const sp = document.createElement("span");
      sp.className = fig.className; sp.setAttribute("contenteditable", "false"); sp.setAttribute("draggable", "true");
      sp.style.cssText = fig.style.cssText; if (!sp.style.width || parseFloat(sp.style.width) > 50) sp.style.width = "30%";
      sp.append(fig.querySelector("img"));
      const cap = fig.querySelector("figcaption"); if (cap) sp.dataset.titel = cap.innerHTML;
      let ziel = fig.nextElementSibling;
      if (!ziel || ziel.tagName !== "P") { ziel = document.createElement("p"); fig.after(ziel); }
      ziel.prepend(sp, document.createTextNode("​"));
      fig.remove(); return sp;
    };
    const alsFigur = () => {                                   // aus der Textzeile heraus: eigener Block nach dem Absatz
      const f = document.createElement("figure");
      f.className = fig.className; f.setAttribute("contenteditable", "false"); f.setAttribute("draggable", "true");
      f.style.cssText = fig.style.cssText;
      f.append(fig.querySelector("img"));
      f.insertAdjacentHTML("beforeend", `<figcaption contenteditable="true">${fig.dataset.titel || '<span class="ar-abb-nr" contenteditable="false"></span>Bild'}</figcaption>`);
      let block = fig; while (block.parentElement && block.parentElement !== ed) block = block.parentElement;
      const nach = fig.nextSibling; if (nach?.nodeType === 3 && nach.data === "​") nach.remove();
      fig.remove(); block.after(f); return f;
    };
    const dg = istDiagramm(fig), frei = istFrei(fig), inZeile = fig.tagName === "SPAN";
    const natur = () => { const im = innenVon(fig); return im?.tagName === "IMG" ? im.naturalWidth : im?.viewBox?.baseVal?.width || 600; };
    if (art === "b-frei") { if (!frei) fig = inFreiEbene(ed, inZeile ? alsFigur() : fig); }
    else if (art === "b-zeile") {
      if (dg) { meldung("Diagramme stehen nicht in der Textzeile. Wähle „Oben und unten“, „Text umfließt“ oder „Frei“.", "fehler"); return; }
      if (!inZeile) { if (frei) fig = ausFreiEbene(ed, fig); setzeLay("lay-zeile"); fig = alsSpan(); }
    } else if (["b-oben", "b-links", "b-rechts"].includes(art)) {
      if (inZeile) fig = alsFigur();
      if (frei) fig = ausFreiEbene(ed, fig);
      setzeLay("lay-" + art.slice(2));
      if (art !== "b-oben" && (!fig.style.width || parseFloat(fig.style.width) > 45)) fig.style.width = "40%";
      if (art === "b-oben" && !/aus-(links|mitte|rechts)/.test(fig.className)) fig.classList.add("aus-mitte");
    } else if (art.startsWith("ba-")) {
      if (frei) {                                             // frei: waagerecht im Satzspiegel ausrichten, bleibt frei
        const w = fig.offsetWidth, k = art.slice(3);
        fig.style.left = Math.max(0, k === "links" ? BLATT.links : k === "rechts" ? BLATT.b - BLATT.rechts - w : BLATT.links + (SPALTE - w) / 2).toFixed(1) + "px";
      } else {
        if (inZeile) fig = alsFigur();
        setzeLay("lay-oben"); fig.classList.remove("aus-links", "aus-mitte", "aus-rechts"); fig.classList.add("aus-" + art.slice(3));
      }
    } else if (art === "breite") {
      if (!wert) return;
      if (frei) {
        const w = Math.min(BLATT.b, wert === "orig" ? natur() : (SPALTE * +wert) / 100);
        fig.style.width = w.toFixed(1) + "px";
        const l = parseFloat(fig.style.left) || 0; if (l + w > BLATT.b) fig.style.left = Math.max(0, BLATT.b - w).toFixed(1) + "px";
      } else if (wert === "orig") {
        const eltern = inZeile ? fig.parentElement : ed, cs = getComputedStyle(eltern);
        const bahn = eltern.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        fig.style.width = Math.min(100, (natur() / bahn) * 100).toFixed(1) + "%";
      } else fig.style.width = wert + "%";
    } else if (art === "b-titel") { if (inZeile) { meldung("Bilder in der Textzeile haben keine Beschriftung. Wähle „Oben und unten“ oder „Text umfließt“.", "fehler"); return; } fig.classList.toggle("ohne-titel"); }
    else if (art === "b-rahmen") fig.classList.toggle("rahmen");
    else if (art === "b-ersetzen") {
      if (dg) { diagrammEinfuegen(p, d, DokDiagramm.lesen(fig) || {}, fig); return; }
      S.bildErsetzen = fig; $("#ar-bilddatei").click(); return;
    }
    else if (art === "b-weg") { const nach = frei ? null : fig.nextElementSibling; fig.remove(); bildWaehlen(null); if (nach) cursorIn(nach); geaendert(p, d, ed); seitenBald(ed); return; }
    if (istFrei(fig)) freiAbgelegt(p, d, ed, fig); else { geaendert(p, d, ed); seitenBald(ed); }
    bildWaehlen(fig);
  }

  /* Größe ändern: an einer der vier Ecken ziehen, mit Maus, Stift oder Finger. Das Seitenverhältnis bleibt;
     die gegenüberliegende Ecke bleibt stehen (zentrierte Bilder wachsen nach beiden Seiten). Beim Ziehen steht die Größe in cm da. */
  function griffeEinrichten(p, d, ed) {
    const g = $("#ar-bildgriff");
    if (!g) return;
    g.addEventListener("mousedown", (ev) => ev.preventDefault());
    g.addEventListener("pointerdown", (ev) => {
      const h = ev.target.closest?.("[data-g]"), f = S.bildWahl;
      if (!h || !f || !abbDa(f) || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      const innen = innenVon(f);
      if (!innen) return;
      ev.preventDefault(); ev.stopPropagation();
      const z = zoomVon(), frei = istFrei(f), links = h.dataset.g.includes("w"), oben = h.dataset.g.includes("n");
      const ri = innen.getBoundingClientRect(), verh = ri.width ? ri.height / ri.width : 1;
      const w0 = f.getBoundingClientRect().width / z, h0 = f.offsetHeight;
      const l0 = parseFloat(f.style.left) || 0, t0 = parseFloat(f.style.top) || 0;
      const eltern = f.tagName === "SPAN" ? f.parentElement : ed, cs = getComputedStyle(eltern);
      const bahn = eltern.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const mitte = !frei && f.tagName !== "SPAN" && !/lay-(links|rechts)|aus-(links|rechts)/.test(f.className);
      const maxW = frei ? Math.min(links ? l0 + w0 : BLATT.b - l0, (A4.h - 60) / Math.max(verh, 0.05)) : bahn;
      const masse = g.querySelector(".ar-masse"), x0 = ev.clientX, y0 = ev.clientY;
      if (!frei) f.setAttribute("draggable", "false");
      const bew = (e) => {
        let dx = (e.clientX - x0) / z, dy = (e.clientY - y0) / z;
        if (links) dx = -dx;
        if (oben) dy = -dy;
        let dw = Math.abs(dy / verh) > Math.abs(dx) ? dy / verh : dx;
        if (mitte) dw *= 2;
        const w = Math.max(30, Math.min(maxW, w0 + dw));
        if (frei) {
          f.style.width = w.toFixed(1) + "px";
          if (links) f.style.left = (l0 + w0 - w).toFixed(1) + "px";
          if (oben) f.style.top = (t0 + h0 - f.offsetHeight).toFixed(1) + "px";
        } else f.style.width = Math.max(5, Math.min(100, (w / bahn) * 100)).toFixed(1) + "%";
        griffSetzen();
        if (masse) { const r = innenVon(f).getBoundingClientRect(); masse.textContent = `${cm(r.width / z)} × ${cm(r.height / z)} cm`; masse.hidden = false; }
      };
      const los = () => {
        h.removeEventListener("pointermove", bew); h.removeEventListener("pointerup", los); h.removeEventListener("pointercancel", los);
        if (masse) masse.hidden = true;
        if (frei) freiAbgelegt(p, d, ed, f);
        else { f.setAttribute("draggable", "true"); geaendert(p, d, ed); }
        bildWaehlen(f);
      };
      try { h.setPointerCapture(ev.pointerId); } catch (_) { /* egal */ }
      h.addEventListener("pointermove", bew); h.addEventListener("pointerup", los); h.addEventListener("pointercancel", los);
    });
  }

  /* Frei platzierte Abbildungen verschieben: anfassen und ziehen, auch auf eine andere Seite (am Fensterrand rollt die Ansicht mit).
     Mit dem Finger: erst antippen (wählt aus), dann ziehen; sonst rollt die Seite. Pfeiltasten schieben um 1 px, mit Umschalt um 10 px. */
  function freiEinrichten(p, d, ed) {
    const fe = freiEbene();
    if (!fe) return;
    const sichern = () => { d.html = dokHtml(ed); woerterZeigen(d); dokSpeichernBald(p, d); };
    fe.addEventListener("input", sichern);                                           // Beschriftung geändert
    fe.addEventListener("keydown", (ev) => {
      if (!ev.target.closest?.("figcaption")) return;
      if (ev.key === "Enter") ev.preventDefault();
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); dokSpeichern(p, d); }
    });
    fe.addEventListener("paste", (ev) => {
      if (!ev.target.closest?.("figcaption")) return;
      ev.preventDefault();
      document.execCommand("insertText", false, (ev.clipboardData?.getData("text/plain") || "").replace(/\s+/g, " "));
    });
    fe.addEventListener("dragstart", (ev) => ev.preventDefault());
    fe.addEventListener("dblclick", (ev) => {
      const dg = ev.target.closest?.(".ar-diagramm");
      if (!dg || ev.target.closest("figcaption")) return;
      ev.preventDefault(); diagrammEinfuegen(p, d, DokDiagramm.lesen(dg) || {}, dg);
    });
    DokDiagramm.binden(fe);
    fe.addEventListener("mousedown", (ev) => { if (ev.target.closest?.(ABB_WAHL) && !ev.target.closest("figcaption")) ev.preventDefault(); });
    fe.addEventListener("pointerdown", (ev) => {
      const f = ev.target.closest?.(ABB_WAHL);
      if (!f || f.parentElement !== fe || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      if (ev.target.closest("figcaption")) { if (S.bildWahl) bildWaehlen(null); return; }
      ev.preventDefault();
      if (document.activeElement !== ed) ed.focus({ preventScroll: true });   // Entf, Esc und Pfeiltasten gehen an den Editor
      bildWaehlen(f);
      const scroller = $("#haupt"), z = zoomVon();
      const lage = (cx, cy) => { const r = fe.getBoundingClientRect(); return [(cx - r.left) / z, (cy - r.top) / z]; };
      const [px0, py0] = lage(ev.clientX, ev.clientY);
      const l0 = parseFloat(f.style.left) || 0, t0 = parseFloat(f.style.top) || 0, w = f.offsetWidth;
      let letzt = [ev.clientX, ev.clientY], bewegt = false, raf = 0;
      const setzen = () => {
        const [px, py] = lage(letzt[0], letzt[1]);
        if (!bewegt && Math.hypot(px - px0, py - py0) * z < 4) return;
        if (!bewegt) { bewegt = true; S.freiZieh = f; f.classList.add("ar-frei-zieht"); }
        f.style.left = Math.max(0, Math.min(BLATT.b - w, l0 + px - px0)).toFixed(1) + "px";
        f.style.top = Math.max(0, t0 + py - py0).toFixed(1) + "px";
        griffSetzen();
      };
      const rollen = () => {                                // am oberen/unteren Rand weiterrollen
        raf = 0;
        if (!bewegt || !scroller) return;
        const r = scroller.getBoundingClientRect(), y = letzt[1];
        const v = y < r.top + 48 ? -Math.ceil((r.top + 48 - y) / 3) : y > r.bottom - 48 ? Math.ceil((y - r.bottom + 48) / 3) : 0;
        if (v) { scroller.scrollTop += v; setzen(); raf = requestAnimationFrame(rollen); }
      };
      const bew = (e) => { letzt = [e.clientX, e.clientY]; setzen(); if (!raf) raf = requestAnimationFrame(rollen); };
      const beimRollen = () => setzen();
      const los = (e) => {
        f.removeEventListener("pointermove", bew); f.removeEventListener("pointerup", los); f.removeEventListener("pointercancel", los);
        scroller?.removeEventListener("scroll", beimRollen);
        cancelAnimationFrame(raf); raf = 0;
        if (!bewegt) return;
        S.freiZieh = null; f.classList.remove("ar-frei-zieht");
        if (e.type === "pointercancel") { f.style.left = l0 + "px"; f.style.top = t0 + "px"; griffSetzen(); return; }
        freiAbgelegt(p, d, ed, f);
      };
      try { f.setPointerCapture(ev.pointerId); } catch (_) { /* egal */ }
      f.addEventListener("pointermove", bew); f.addEventListener("pointerup", los); f.addEventListener("pointercancel", los);
      scroller?.addEventListener("scroll", beimRollen, { passive: true });
    });
  }

  /* Export: frei platzierte Abbildungen in ihren Ankerblock setzen (position:absolute relativ zum Block), so landen sie
     im PDF auf derselben Seite an derselben Stelle wie im Editor. Für Word als normaler Block hinter dem Anker. */
  function freiExportieren(kopie, ed, fuerWord) {
    const live = ed ? freiEbene() : null;
    const figs = live ? [...live.children] : [...kopie.querySelectorAll(":scope > .ar-frei-ebene > *")];
    kopie.querySelectorAll(":scope > .ar-frei-ebene").forEach((x) => x.remove());
    const z = zoomVon();
    for (const f of figs) {
      if (!f.matches(ABB_WAHL)) continue;
      const dg = istDiagramm(f), w = parseFloat(f.style.width) || f.offsetWidth || 300;
      const sel = f.dataset.anker ? `:scope > [data-b="${CSS.escape(f.dataset.anker)}"]` : null;
      let ziel = (sel && kopie.querySelector(sel)) || kopie.firstElementChild;
      let liveZiel = live && sel ? ed.querySelector(sel) : null;
      if (!ziel) continue;
      if (/^(UL|OL|TABLE)$/.test(ziel.tagName)) { ziel = ziel.querySelector("li,td,th") || ziel; liveZiel = liveZiel?.querySelector("li,td,th") || liveZiel; }
      let dx = (parseFloat(f.style.left) || 0) - BLATT.links, dy = parseFloat(f.dataset.dy) || 0;
      if (liveZiel) {
        const rf = f.getBoundingClientRect(), rz = liveZiel.getBoundingClientRect();
        dx = (rf.left - rz.left) / z - liveZiel.clientLeft; dy = (rf.top - rz.top) / z - liveZiel.clientTop;
      }
      const g = f.cloneNode(true);
      if (dg) { const cfg = DokDiagramm.lesen(g), alt = g.querySelector("svg"); if (cfg && alt) alt.outerHTML = DokDiagramm.svg(cfg); }
      const cap = g.querySelector("figcaption"), titel = cap && !g.classList.contains("ohne-titel") ? cap.innerHTML : "";
      cap?.remove();
      const klassen = [...g.classList].filter((k) => /^(ar-bild|ar-diagramm|rahmen)$/.test(k)).join(" ");
      const capStil = "display:block;font:13.5px/1.4 'Source Serif 4',Georgia,serif;color:#46464a;margin-top:6px;text-align:center";
      if (fuerWord) {
        let block = ziel; while (block.parentElement && block.parentElement !== kopie) block = block.parentElement;
        block.insertAdjacentHTML("afterend", `<div class="${klassen}" style="width:${w.toFixed(0)}px;margin:1em auto;text-align:center">${g.innerHTML}${titel ? `<p style="${capStil}">${titel}</p>` : ""}</div>`);
        continue;
      }
      ziel.style.position = "relative";
      ziel.insertAdjacentHTML("afterbegin", `<span class="${klassen}" style="position:absolute;display:block;box-sizing:border-box;margin:0;padding:${dg ? "4px 0" : "0"};` +
        `left:${dx.toFixed(1)}px;top:${dy.toFixed(1)}px;width:${w.toFixed(1)}px;z-index:1;text-align:center;text-indent:0;font-style:normal;font-weight:400;line-height:1.4;color:#1b1b1d">` +
        `${g.innerHTML}${titel ? `<span style="${capStil}">${titel}</span>` : ""}</span>`);
    }
  }

  async function linkDialog(p, d, ed) {
    const r = S.bereich?.cloneRange();
    const text = r && !r.collapsed ? r.toString() : "";
    const w = await dialog(`<h2>Link einfügen</h2><form data-a="ar-linkform">
      <label class="zeile">Adresse<input class="feld" name="url" placeholder="https://…" required></label>
      ${text ? "" : '<label class="zeile">Angezeigter Text<input class="feld" name="text" placeholder="z. B. UniProt P69905"></label>'}
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Einfügen</button></div></form>`);
    if (!w?.url) return;
    const url = /^[a-z]+:/i.test(w.url) ? w.url : "https://" + w.url;
    if (!/^(https?|mailto):/i.test(url)) { meldung("Nur http-, https- und mailto-Links.", "fehler"); return; }
    auswahlZurueck(ed);
    if (text) document.execCommand("createLink", false, url);
    else document.execCommand("insertHTML", false, `<a href="${esc(url)}">${esc(w.text || url)}</a>&nbsp;`);
    geaendert(p, d, ed);
  }

  const ZEICHEN = ["°", "µ", "±", "×", "÷", "·", "≈", "≠", "≤", "≥", "→", "←", "↔", "⇌", "↑", "↓", "∞", "‰", "Å", "℃", "α", "β", "γ", "δ", "ε", "κ", "λ", "π", "σ", "τ", "φ", "χ", "ψ", "ω",
    "Δ", "Σ", "Ω", "½", "¼", "²", "³", "⁻", "⁺", "₁", "₂", "₃", "„", "“", "–", "—", "…", "§", "©", "†", "✓"];
  async function zeichenDialog(p, d, ed) {
    const z = await dialog(`<h2>Sonderzeichen</h2><div class="ar-zeichen">${ZEICHEN.map((x) => `<button type="button" class="ar-wz" data-a="ar-zeichen-wahl" data-z="${esc(x)}">${esc(x)}</button>`).join("")}</div>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Schließen</button></div>`);
    if (!z) return;
    auswahlZurueck(ed);
    document.execCommand("insertText", false, z);
    geaendert(p, d, ed);
  }

  function textKnoten(ed) {
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(".ar-litverz,.ar-ivz,.ar-formel,.ar-formel-block,.ar-molekuel math") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const l = []; for (let n = w.nextNode(); n; n = w.nextNode()) l.push(n); return l;
  }
  function treffer(ed, such, gross) {
    if (!such) return [];
    const l = [], s = gross ? such : such.toLowerCase();
    for (const n of textKnoten(ed)) {
      const t = gross ? n.data : n.data.toLowerCase();
      for (let i = t.indexOf(s); i >= 0; i = t.indexOf(s, i + s.length)) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + s.length); l.push(r); }
    }
    return l;
  }
  function suchDialog(p, d, ed) {
    const vorher = S.bereich && !S.bereich.collapsed ? S.bereich.toString().slice(0, 80) : "";
    let pos = -1;
    dialog(`<h2>Suchen und Ersetzen</h2><div class="ar-suchen">
      <label class="zeile">Suchen<input class="feld" data-s="such" value="${esc(vorher)}" autocomplete="off"></label>
      <label class="zeile">Ersetzen durch<input class="feld" data-s="neu" autocomplete="off"></label>
      <label class="schalter klein"><input type="checkbox" data-s="gross"> Groß-/Kleinschreibung beachten</label>
      <p class="leise klein" data-s="info"></p></div>
      <div class="unten" style="flex-wrap:wrap"><button class="knopf" type="button" data-s="weiter">Weitersuchen</button><button class="knopf" type="button" data-s="ersetzen">Ersetzen</button>
        <button class="knopf" type="button" data-s="alle">Alle ersetzen</button><button class="knopf haupt" type="button" data-a="dialog-zu">Fertig</button></div>`).then(() => { CSS.highlights?.delete("ar-such"); CSS.highlights?.delete("ar-fokus"); });
    const dlg = document.querySelector("#dialog .dialog");
    dlg.classList.add("ar-dialog-seitlich");
    const f = (k) => dlg.querySelector(`[data-s="${k}"]`);
    const zeigen = () => {
      const l = treffer(ed, f("such").value, f("gross").checked);
      if (window.Highlight && CSS.highlights) { if (l.length) CSS.highlights.set("ar-such", new Highlight(...l)); else CSS.highlights.delete("ar-such"); }
      f("info").textContent = f("such").value ? `${l.length} Treffer` : "";
      return l;
    };
    const naechster = () => {
      const l = zeigen();
      if (!l.length) return null;
      pos = (pos + 1) % l.length;
      const r = l[pos];
      if (window.Highlight && CSS.highlights) CSS.highlights.set("ar-fokus", new Highlight(r));
      r.startContainer.parentElement.scrollIntoView({ block: "center", behavior: "smooth" });
      f("info").textContent = `Treffer ${pos + 1} von ${l.length}`;
      return r;
    };
    dlg.addEventListener("input", () => { pos = -1; zeigen(); });
    dlg.addEventListener("click", (ev) => {
      const k = ev.target.closest("[data-s]")?.dataset.s;
      if (k === "weiter") naechster();
      else if (k === "ersetzen") {
        const l = zeigen();
        const r = l[Math.max(0, pos)];
        if (!r) return;
        r.deleteContents(); r.insertNode(document.createTextNode(f("neu").value));
        pos = Math.max(-1, pos - 1); geaendert(p, d, ed); naechster();
      } else if (k === "alle") {
        const l = zeigen();
        for (const r of l.reverse()) { r.deleteContents(); r.insertNode(document.createTextNode(f("neu").value)); }
        ed.normalize(); geaendert(p, d, ed); zeigen();
        f("info").textContent = `${l.length} ersetzt`;
      }
    });
    dlg.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); naechster(); } });
    zeigen();
  }

  function statistik(ed) {
    const t = reinText(ed.innerHTML, { formeln: false });
    const w = woerter(ed.innerHTML);
    const absaetzeN = $$("p,li,h1,h2,h3,blockquote", ed).filter((x) => x.textContent.trim() && !x.closest(".ar-litverz,.ar-ivz")).length;
    dialog(`<h2>Wörter zählen</h2><table class="rechner-tab"><tbody>
      <tr><th>Wörter</th><td>${w.toLocaleString("de-DE")}</td></tr>
      <tr><th>Zeichen mit Leerzeichen</th><td>${t.replace(/\n/g, "").length.toLocaleString("de-DE")}</td></tr>
      <tr><th>Zeichen ohne Leerzeichen</th><td>${t.replace(/\s/g, "").length.toLocaleString("de-DE")}</td></tr>
      <tr><th>Absätze</th><td>${absaetzeN}</td></tr>
      <tr><th>Normseiten (1500 Zeichen)</th><td>${(t.replace(/\n/g, "").length / 1500).toFixed(1).replace(".", ",")}</td></tr>
      <tr><th>Lesezeit (≈ 200 Wörter/min)</th><td>${Math.max(1, Math.round(w / 200))} min</td></tr></tbody></table>
      <p class="leise klein">Ohne Literaturverzeichnis, Inhaltsverzeichnis und Formeln.</p>
      <div class="unten"><button class="knopf haupt" type="button" data-a="dialog-zu">Schließen</button></div>`);
  }

  function zitatEinfuegen(p, d, t) {
    const ed = $("#ar-seite");
    if (!ed) return;
    if (litVerknuepfen(p, t)) speichern(p);
    auswahlZurueck(ed);
    const sel = document.getSelection();
    if (sel.rangeCount && !sel.getRangeAt(0).collapsed) sel.collapseToEnd();
    // direkt hinter einem Zitat: Quelle ins selbe Zitat aufnehmen, z. B. [1, 2]
    const r = sel.rangeCount ? sel.getRangeAt(0) : null;
    const davor = r && r.startContainer.nodeType === 3 && /^\u200b?$/.test(r.startContainer.data.slice(0, r.startOffset)) ? r.startContainer.previousSibling
      : r && r.startContainer.nodeType === 1 ? r.startContainer.childNodes[r.startOffset - 1] : null;
    if (davor?.classList?.contains("ar-zit")) {
      const ids = davor.dataset.lit.split(" ");
      if (!ids.includes(t.id)) davor.dataset.lit = [...ids, t.id].join(" ");
    } else {
      document.execCommand("insertHTML", false, `<span class="ar-zit" contenteditable="false" data-lit="${esc(t.id)}">[?]</span>&#8203;`);
    }
    nummerieren(p, ed);
    d.html = dokHtml(ed);
    dokSpeichernBald(p, d, 50);
    kiNeu();
  }

  function zitierDialog(p, d) {
    const merk = (c.merkliste?.() || []).filter((t) => !p.literatur.some((x) => x.id === t.id));
    const zeile = (t, gruppe) => `<button class="ar-wahlzeile" data-a="ar-zit-wahl" data-id="${esc(t.id)}" data-g="${gruppe}"><b>${esc(t.titel)}</b>
      <span class="leise klein">${esc(kuerze(t.autoren, 70))} · ${esc([t.journal, t.jahr].filter(Boolean).join(" "))}</span></button>`;
    dialog(`<h2>Quelle zitieren</h2>
      <p class="leise klein">Die Quelle kommt als Nummer an die Cursorstelle. Steht der Cursor direkt hinter einem Zitat, wird sie dort ergänzt, z. B. [1, 2].</p>
      <h3 class="abschnitt">Im Projekt</h3>${p.literatur.map((t) => zeile(t, "p")).join("") || '<p class="leise klein">Noch keine.</p>'}
      ${merk.length ? `<h3 class="abschnitt">Aus der Merkliste</h3>${merk.map((t) => zeile(t, "m")).join("")}` : ""}
      ${!p.literatur.length && !merk.length ? '<p class="leise">Keine Quellen da. Im Bereich Literatur suchen und merken oder im Editor die KI-Prüfung mit neuer Literatur laufen lassen.</p>' : ""}
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button></div>`).then((id) => {
      if (!id) return;
      const t = litVon(p, id) || d.pruefung?.neu?.find((x) => x.id === id);
      if (t) zitatEinfuegen(p, d, t);
    });
  }

  function quelleZeigen(p, d, id) {
    const t = litVon(p, id) || d?.pruefung?.neu?.find((x) => x.id === id);
    if (!t) return;
    const im = p.literatur.some((x) => x.id === id);
    const u = t.doi ? `https://doi.org/${t.doi}` : t.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${t.pmid}/` : "";
    dialog(`<h2>${esc(t.titel)}</h2><p class="leise klein">${esc(t.autoren)}<br>${esc([t.journal, t.jahr].filter(Boolean).join(" · "))}${t.preprint ? " · Preprint" : ""}</p>
      <p class="klein">${esc(t.abstract || "Kein Abstract vorhanden.")}</p>
      <div class="unten">${u ? `<a class="knopf" href="${esc(u)}" target="_blank" rel="noopener">${ICON.netz} Öffnen</a>` : ""}
        ${im ? "" : `<button class="knopf" data-a="ar-q-plus" data-id="${esc(id)}">${ICON.plus} Zum Projekt</button>`}
        ${d ? `<button class="knopf haupt" data-a="ar-q-zitieren" data-id="${esc(id)}">Zitieren</button>` : ""}
        <button class="knopf" data-a="dialog-zu">Schließen</button></div>`);
  }

  // ---------------------------------------------------------------- Ausgeben
  /* Export mit denselben Regeln wie im Editor: alle CSS-Regeln für .ar-seite und die eingebetteten Blöcke werden aus den
     Stylesheets der App übernommen (.ar-seite → body, CSS-Variablen durch ihre Werte ersetzt). Seite A4, Ränder 2,5/2/2/2,5 cm
     wie die A4-Ansicht des Editors, Grundschrift 16 px = 12 pt. */
  const EXPORT_AUSLASSEN = /:hover|:focus|\.a4|ar-ablage-linie|ar-zieht|ar-spaltenrand|ar-gewaehlt|ar-bildecke|ar-pinsel|ar-vl-v-|caret/;
  function dokCss() {
    const wurzel = getComputedStyle(document.documentElement);
    const wert = (n) => { const v = wurzel.getPropertyValue(n).trim(); const m = /^light-dark\((.*?),(.*)\)$/.exec(v); return m ? m[1].trim() : v; };
    const ersetzen = (t) => { let alt; do { alt = t; t = t.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, n, f) => wert(n) || f || "initial"); } while (t !== alt && /var\(/.test(t)); return t; };
    const regeln = [];
    for (const sh of document.styleSheets) {
      if (sh.ownerNode?.id === "ar-umbr-stil") continue;
      let liste; try { liste = sh.cssRules; } catch (_) { continue; }
      const temml = /temml/i.test(sh.href || "");
      for (const r of liste) {
        if (r.type === CSSRule.FONT_FACE_RULE) continue;
        if (r.type !== CSSRule.STYLE_RULE) continue;
        const sel = r.selectorText;
        if (!temml && !/\.ar-|\.dd-|^math/.test(sel)) continue;
        if (EXPORT_AUSLASSEN.test(sel)) continue;
        if (/\.ar-(seite|formel|formel-block|formel-inhalt|formel-nr|molekuel|bild|zit|litverz|ivz|ivz-liste|tabelle|tab|tab-nr|tab-griff|diagramm|umbruch|abb-nr|schreibfeld|ki-[\w-]+|aufgabe|afg-[\w-]+|bewertung|bw-[\w-]+|ab-[a-z]+|vl-[a-z]+)\b|^math/.test(sel) || temml)
          regeln.push(ersetzen(r.cssText.replace(/\.ar-seite(?![\w-])/g, "body")));
      }
    }
    return regeln.join("\n");
  }
  function exportHtml(p, d, fuerWord = false) {
    const ed = $("#ar-seite");
    if (ed) { seitenUmbrechen(ed); (S.neueSeite || []).forEach((el) => el.setAttribute("data-ns", "")); }
    const kopie = (ed || html2dom(d.html || "")).cloneNode(true);
    if (ed) ed.querySelectorAll("[data-ns]").forEach((el) => el.removeAttribute("data-ns"));
    kopie.querySelectorAll(".ar-tab-griff").forEach((x) => x.remove());
    kopie.querySelectorAll(".ar-gewaehlt").forEach((x) => x.classList.remove("ar-gewaehlt"));
    kopie.querySelectorAll(".ar-ki-block button, .ar-ki-block details:not([open])").forEach((x) => x.remove());   // KI-Blöcke: ohne Knöpfe, Musterlösung nur aufgedeckt
    kopie.querySelectorAll(".ar-laeuft,.ar-ki-blink").forEach((x) => x.classList.remove("ar-laeuft", "ar-ki-blink"));
    if (ed && !fuerWord) Tinte.exportieren(kopie, ed);                     // Handschrift (nicht in Word)
    kopie.querySelectorAll(".ar-diagramm").forEach((f) => { const g = DokDiagramm.lesen(f), alt = f.querySelector("svg"); if (g && alt) alt.outerHTML = DokDiagramm.svg(g); });
    freiExportieren(kopie, ed, fuerWord);
    const inhalt = kopie.innerHTML.replace(/\u200b/g, "").replace(/ contenteditable="(false|true)"/g, "").replace(/ draggable="true"/g, "").replace(/ data-(b|ki-knopf|antwort|anker|dy)="[^"]*"/g, "");
    const seite = `@page{size:A4;margin:2.5cm 2cm 2cm 2.5cm}
      html{background:#fff}
      body{margin:0 auto;padding:2.5cm 2cm 2cm 2.5cm;max-width:21cm;width:auto;min-height:0;border:0;box-shadow:none;background:#fff;color:#1b1b1d;font:16px/1.65 "Source Serif 4",Georgia,"Times New Roman",serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;overflow-wrap:break-word;word-wrap:break-word}
      img,svg,table,math{max-width:100%}
      @media print{body{padding:0;max-width:none}h1,h2,h3{break-after:avoid}figure,.ar-formel-block,tr,.ar-diagramm{break-inside:avoid}.ar-umbruch{border:0!important;height:0;margin:0;break-after:page;page-break-after:always}.ar-umbruch::after{display:none}}
      .ar-umbruch{break-after:page;page-break-after:always}.ar-tab-griff{display:none}
      /* Seitenumbrüche genau wie in der A4-Ansicht des Editors: dort beginnt ein Block auf einer neuen Seite (data-ns), sonst wird kein Block geteilt */
      [data-ns]{break-before:page;page-break-before:always;margin-top:0!important}
      p,li,h1,h2,h3,blockquote,figure,table,tr,.ar-formel-block,.ar-molekuel,.ar-bild,.ar-diagramm,.ar-tabelle,.ar-schreibfeld,.ar-ki-notiz,.ar-aufgabe{break-inside:avoid;page-break-inside:avoid}
      .ar-aufgabe{break-after:avoid;page-break-after:avoid}
      .ar-umbruch + *{margin-top:0!important}`;
    const stil = (fuerWord ? `body{font-family:"Times New Roman",serif;font-size:12pt;line-height:1.5}h1{font-size:18pt}h2{font-size:14pt}h3{font-size:12pt}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}` : "")
      + dokCss() + "\n" + seite;
    const schrift = fuerWord ? "" : '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&display=swap" rel="stylesheet">';
    return `<!DOCTYPE html><html lang="de"${fuerWord ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"' : ""}><head><meta charset="utf-8"><title>${esc(d.titel)}</title>${schrift}<style>${stil}</style></head><body>${inhalt}</body></html>`;
  }
  function exportieren(p, d) {
    dialog(`<h2>Dokument ausgeben</h2>
      <p class="leise klein">${Netz?.kann() ? "„Als PDF speichern“ erzeugt die PDF über Microsoft Edge bzw. Chrome auf deinem Rechner (A4, ohne Kopfzeile) und öffnet sie." : "Hier im Browser kann die App keine PDF-Datei schreiben. Speichere als HTML, öffne die Datei im Browser und wähle dort Drucken → „Als PDF speichern“. In der installierten App geht es mit einem Klick."}
        Die Word-Datei ist ein HTML-Dokument mit .doc-Endung, das Word öffnet (Formatierung einfach gehalten, Formeln und Moleküle eventuell nicht).
        Handschrift erscheint in PDF, Druck und HTML, nicht in der Word-Datei.</p>
      <div class="unten" style="justify-content:flex-start;flex-wrap:wrap">
        ${Netz?.kann() ? '<button class="knopf haupt" data-a="ar-pdf">Als PDF speichern</button>' : ""}
        <button class="knopf ${Netz?.kann() ? "" : "haupt"}" data-a="ar-drucken">Drucken</button>
        <button class="knopf" data-a="ar-datei" data-f="doc">Für Word (.doc)</button>
        <button class="knopf" data-a="ar-datei" data-f="html">Als HTML</button>
        <button class="knopf" data-a="dialog-zu">Schließen</button></div>`);
  }
  async function dateiAusgeben(p, d, format) {
    const name = `${kurzname(d.titel, 50)}.${format}`;
    const html = exportHtml(p, d, format === "doc");
    if (Ablage.modus === "desktop") {
      await Ablage.schreiben(pfad(p, `ausgabe/${name}`), html);
      meldung(`Gespeichert in Dokumente/BioLabor/arbeiten/${p.ordner}/ausgabe/${name}`);
    } else {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([html], { type: format === "doc" ? "application/msword" : "text/html" })), download: name });
      document.body.append(a); a.click(); a.remove();
    }
    dialogZu(null);
  }
  /* PDF in der installierten App: HTML-Datei schreiben und von Edge/Chrome ohne Fenster als PDF drucken lassen. */
  async function pdfSpeichern(p, d, knopf) {
    const fs = Z.desktop?.fs;
    if (!Netz?.kann() || !fs) { meldung("PDF geht nur in der installierten App.", "fehler"); return; }
    const win = Z.plattform === "win32";
    const kandidaten = win ? ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"]
      : ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
    let exe = null;
    for (const k of kandidaten) { try { if (await fs.exists(k)) { exe = k; break; } } catch (_) { /* weiter */ } }
    if (!exe) { meldung("Weder Microsoft Edge noch Chrome gefunden. Bitte „Als HTML“ speichern und im Browser als PDF drucken.", "fehler"); return; }
    const name = kurzname(d.titel, 50) || "dokument";
    const relHtml = pfad(p, `ausgabe/${name}.html`), relPdf = pfad(p, `ausgabe/${name}.pdf`);
    if (knopf) { knopf.disabled = true; knopf.textContent = "erzeugt PDF …"; }
    try {
      await Ablage.schreiben(relHtml, exportHtml(p, d));
      const html = Ablage.abs(relHtml), pdf = Ablage.abs(relPdf);
      const url = "file:///" + html.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:");
      const profil = Ablage.abs(".cache/pdf-profil");
      await fs.mkdir(profil, { recursive: true }).catch(() => {});
      const r = await Netz.lauf(win ? exe.replace(/\//g, "\\") : exe, ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
        `--user-data-dir=${Ablage.nativ(profil)}`, "--no-pdf-header-footer", "--print-to-pdf-no-header", "--virtual-time-budget=8000", "--run-all-compositor-stages-before-draw", `--print-to-pdf=${Ablage.nativ(pdf)}`, url], 90000);
      if (!(await fs.exists(pdf))) throw new Error((r.fehler || "Der Browser hat keine PDF geschrieben.").trim().slice(0, 300));
      dialogZu(null);
      meldung(`PDF gespeichert: Dokumente/BioLabor/arbeiten/${p.ordner}/ausgabe/${name}.pdf`);
      try { await Z.desktop.shell.openPath(Ablage.nativ(pdf)); } catch (_) { /* nur speichern */ }
    } catch (f) {
      meldung("PDF fehlgeschlagen: " + f.message, "fehler");
    } finally {
      if (knopf?.isConnected) { knopf.disabled = false; knopf.textContent = "Als PDF speichern"; }
    }
  }

  function drucken(p, d) {
    dialogZu(null);
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
    document.body.append(f);
    f.contentDocument.open(); f.contentDocument.write(exportHtml(p, d)); f.contentDocument.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { meldung("Drucken geht hier nicht: " + e.message, "fehler"); } setTimeout(() => f.remove(), 2000); }, 200);
  }

  // ---------------------------------------------------------------- Projektdateien: Speichern unter, Öffnen, Import/Export
  async function speichernUnter(p) {
    if (!p) return;
    if (!desktop()) { await herunterladen(p); return; }
    const ziel = await c.Dateiwahl.waehlen({ modus: "speichern", titel: "Projekt speichern unter", endung: ENDUNG,
      start: p.datei ? c.Dateiwahl.ueber(p.datei) : standardOrdner(), name: p.datei ? p.datei.split("/").pop() : dateiname(p.name) });
    if (!ziel) return;
    if (p.datei && gleich(ziel, p.datei)) { await speichern(p); meldung("Gespeichert."); return; }
    if (await Ablage.absExistiert(ziel)) {
      const fremd = S.liste.find((x) => x.id !== p.id && gleich(x.datei, ziel));
      if (fremd) { meldung(`Dort liegt schon das offene Projekt „${fremd.name}“. Bitte einen anderen Namen wählen.`, "fehler"); return; }
      if (!(await bestaetigen("Datei ersetzen?", `${Ablage.nativ(ziel)} gibt es schon. Soll sie durch dieses Projekt ersetzt werden?`, "Ersetzen"))) return;
    }
    const alt = p.datei;
    p.datei = ziel;
    if (!(await speichern(p))) { p.datei = alt; return; }
    await registerSetzen(p);
    meldung(`Gespeichert in ${Ablage.nativ(ziel)}.${alt ? " Die alte Datei bleibt liegen." : ""}`);
    c.renderHaupt();
  }

  /* Eine .biolabor-Datei öffnen (irgendwo auf dem Rechner). Mit „fehlt“: eine verschobene Datei neu zuordnen. */
  async function projektOeffnen(fehlt = null) {
    const datei = await c.Dateiwahl.waehlen({ modus: "oeffnen", titel: fehlt ? `„${fehlt.name}“ suchen` : "Projektdatei öffnen", endung: ENDUNG,
      start: fehlt?.datei ? c.Dateiwahl.ueber(fehlt.datei) : standardOrdner() });
    if (!datei) return;
    const schon = S.liste.find((x) => !x.fehlt && gleich(x.datei, datei));
    if (schon) { c.zeige({ art: "arbeit", jid: schon.id }); return; }
    let r;
    try { r = dateiLesen(await Ablage.absLesen(datei), datei.split("/").pop()); }
    catch (f) { meldung(f.message, "fehler"); return; }
    if (fehlt) { S.liste = S.liste.filter((x) => x.id !== fehlt.id); register.dateien = register.dateien.filter((e) => e.id !== fehlt.id); }
    if (S.liste.some((x) => x.id === r.p.id)) r.p.id = neueId("j");       // Kopie eines schon offenen Projekts
    r.p.datei = datei;
    Object.assign(S.doks, r.doks);
    S.liste.push(r.p);
    await registerSetzen(r.p);
    c.zeige({ art: "arbeit", jid: r.p.id });
  }

  async function standardOrdnerWaehlen() {
    const ordner = await c.Dateiwahl.waehlen({ modus: "ordner", titel: "Ordner für neue Projekte", start: standardOrdner() });
    if (!ordner) return;
    Z.einst.arOrdner = norm(ordner);
    c.einstSpeichern();
    meldung("Neue Projekte werden jetzt in " + Ablage.nativ(ordner) + " gespeichert. Bestehende bleiben, wo sie sind (verschieben mit „Speichern unter“).");
    c.renderHaupt();
  }

  /* Sicherung als Download (geht auch im Browser) und Import einer heruntergeladenen Datei. */
  /* Installiert: Kopie über den Dateidialog an einen beliebigen Ort. Im Browser: Download über die downloads-Fähigkeit. */
  async function herunterladen(p) {
    if (!p) return;
    let text;
    try { text = dateiInhalt(p); } catch (f) { meldung(f.message, "fehler"); return; }
    const name = p.datei ? p.datei.split("/").pop() : dateiname(p.name);
    if (desktop()) {
      const ziel = await c.Dateiwahl.waehlen({ modus: "speichern", titel: "Kopie speichern", endung: ENDUNG, start: standardOrdner(), name: name.replace(ENDUNG, " (Kopie)" + ENDUNG) });
      if (!ziel) return;
      if (S.liste.some((x) => gleich(x.datei, ziel))) { meldung("Dort liegt ein geöffnetes Projekt. Bitte einen anderen Namen wählen.", "fehler"); return; }
      if (await Ablage.absExistiert(ziel) && !(await bestaetigen("Datei ersetzen?", `${Ablage.nativ(ziel)} gibt es schon.`, "Ersetzen"))) return;
      try { await Ablage.absSchreiben(ziel, text); meldung("Kopie gespeichert: " + Ablage.nativ(ziel)); } catch (f) { meldung("Kopie ging nicht: " + f.message, "fehler"); }
      return;
    }
    try {
      const dl = await window.claude?.use?.("downloads").catch(() => null);
      if (dl?.save) { await dl.save({ filename: name, data: text }); return; }
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (f) { meldung("Herunterladen ging nicht: " + f.message, "fehler"); }
  }
  async function importieren(dateien) {
    for (const f of dateien) {
      try {
        const { p, doks } = dateiLesen(await f.text(), f.name);
        if (S.liste.some((x) => x.id === p.id)) { p.id = neueId("j"); p.name += " (importiert)"; }
        p.datei = desktop() ? await frei(standardOrdner() + "/" + dateiname(p.name)) : null;
        Object.assign(S.doks, doks);
        S.liste.push(p);
        if (await speichern(p)) { if (p.datei) await registerSetzen(p); meldung(`„${p.name}“ importiert${p.datei ? ": " + Ablage.nativ(p.datei) : ""}.`); }
      } catch (e) { meldung(e.message, "fehler"); }
    }
    c.renderHaupt();
  }

  // ---------------------------------------------------------------- Dialoge Projekt
  function angabenDialog(p) {
    const neu = !p;
    p ||= { name: "", art: "Hausarbeit", beschreibung: "", ziel: 0, abgabe: "" };
    return dialog(`<h2>${neu ? "Neues Projekt" : "Angaben zum Projekt"}</h2>
      <form data-a="ar-angaben" class="einstellungen">
        <label class="zeile">Name<input class="feld" name="name" value="${esc(p.name)}" required placeholder="z. B. Hausarbeit Proteinfaltung"></label>
        <label class="zeile">Art<select class="feld" name="art">${ARTEN.map((x) => `<option ${p.art === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        ${neu ? `<label class="zeile">Vorlage<select class="feld" name="vorlage">${Object.entries(VORLAGEN).map(([k, v]) => `<option value="${k}" ${k === "hausarbeit" ? "selected" : ""}>${esc(v.titel)}</option>`).join("")}</select></label>` : ""}
        <label class="zeile">Worum geht es?<textarea class="feld" name="beschreibung" rows="3" placeholder="Fragestellung in ein, zwei Sätzen">${esc(p.beschreibung)}</textarea></label>
        <label class="zeile">Wortziel<input class="feld" name="ziel" inputmode="numeric" value="${p.ziel || ""}" placeholder="z. B. 4000"></label>
        <label class="zeile">Abgabe<input class="feld" type="date" name="abgabe" value="${esc(p.abgabe || "")}"></label>
        <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">${neu ? "Anlegen" : "Speichern"}</button></div>
      </form>`);
  }

  function auswahlDialog(titel, hinweis, eintraege) {
    return dialog(`<h2>${esc(titel)}</h2><p class="leise klein">${esc(hinweis)}</p>
      <form data-a="ar-auswahl"><div class="ar-auswahl">${eintraege.map((e) => `<label class="schalter"><input type="checkbox" name="w" value="${esc(e.id)}" ${e.an ? "checked" : ""}>
        <span><b>${esc(e.titel)}</b>${e.sub ? `<br><span class="leise klein">${esc(e.sub)}</span>` : ""}</span></label>`).join("") || '<p class="leise">Nichts zum Auswählen da.</p>'}</div>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Übernehmen</button></div></form>`);
  }

  // ================================================================ Ereignisse
  const aktuell = () => { const z = Z.ansicht; return { p: projekt(z.jid), d: z.did ? S.doks[z.did] : null }; };

  async function klick(a, el) {
    const { p, d } = aktuell();
    switch (a) {
      case "ar-neu": {
        const w = await angabenDialog(null);
        if (!w) return true;
        const neu = await anlegen(w);
        Object.assign(neu, { ziel: w.ziel, abgabe: w.abgabe });
        await speichern(neu);
        c.zeige({ art: "arbeit", jid: neu.id });
        return true;
      }
      case "ar-projekt": c.zeige({ art: "arbeit", jid: el.dataset.jid }); return true;
      // Projektdateien
      case "ar-speichern": if (p) { const dd = d || null; if (dd) await dokSpeichern(p, dd); else if (await speichern(p)) meldung("Gespeichert in " + ortText(p)); } return true;
      case "ar-speichern-unter": await speichernUnter(p); return true;
      case "ar-im-ordner": if (p?.datei) await Z.desktop.shell.showItemInFolder(Ablage.nativ(p.datei)).catch((f) => meldung(f.message, "fehler")); return true;
      case "ar-oeffnen": await projektOeffnen(); return true;
      case "ar-herunterladen": await herunterladen(p); return true;
      case "ar-import": $("#ar-importdatei")?.click(); return true;
      case "ar-standardordner": await standardOrdnerWaehlen(); return true;
      case "ar-fehlt-suchen": await projektOeffnen(projekt(el.dataset.jid)); return true;
      case "ar-fehlt-weg": {
        const x = projekt(el.dataset.jid);
        if (!x) return true;
        S.liste = S.liste.filter((y) => y.id !== x.id);
        register.dateien = register.dateien.filter((e) => e.id !== x.id && !gleich(e.datei, x.datei));
        await registerSpeichern(); c.renderHaupt(); return true;
      }
      case "ar-seiten": seitenleisteUmschalten(); return true;
      case "ar-seite-hin": zurSeite(+el.dataset.k); return true;
      case "ar-dok": c.zeige({ art: "dokument", jid: el.dataset.jid, did: el.dataset.did }); return true;
      case "ar-bearbeiten": {
        const w = await angabenDialog(p);
        if (!w) return true;
        Object.assign(p, { name: w.name, art: w.art, beschreibung: w.beschreibung, ziel: w.ziel, abgabe: w.abgabe });
        await speichern(p); c.renderHaupt(); return true;
      }
      case "ar-projekt-weg": {
        if (!(await bestaetigen("Projekt löschen?", `„${p.name}“ mit ${p.dokumente.length} Dokument(en) wird gelöscht${desktop() && p.datei ? `: Die Datei ${Ablage.nativ(p.datei)} kommt in den Papierkorb` : ""}.`))) return true;
        if (desktop() && p.datei) {
          try { await Z.desktop.shell.trashItem(Ablage.nativ(p.datei)); }
          catch (f) { if (await Ablage.absExistiert(p.datei)) { meldung("Die Datei ließ sich nicht in den Papierkorb legen: " + f.message, "fehler"); return true; } }
          await Ablage.papierkorb(`arbeiten/${p.ordner}`).catch(() => {});
        } else await Ablage.loeschen(`${SITZ}/${p.id}${ENDUNG}`).catch(() => {});
        S.liste = S.liste.filter((x) => x.id !== p.id);
        register.dateien = register.dateien.filter((e) => e.id !== p.id);
        await registerSpeichern();
        c.zeige({ art: "arbeiten" }); return true;
      }
      case "ar-dok-neu": {
        const titel = await dialog(`<h2>Neues Dokument</h2><form data-a="ar-dokneu">
          <label class="zeile">Titel<input class="feld" name="titel" value="Neues Dokument" required></label>
          <label class="zeile">Vorlage<select class="feld" name="vorlage">${Object.entries(VORLAGEN).map(([k, v]) => `<option value="${k}">${esc(v.titel)}</option>`).join("")}</select></label>
          <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Anlegen</button></div></form>`);
        if (!titel) return true;
        const nd = await dokAnlegen(p, titel.titel, titel.vorlage);
        c.zeige({ art: "dokument", jid: p.id, did: nd.id }); return true;
      }
      case "ar-dok-weg": {
        const m = p.dokumente.find((x) => x.id === el.dataset.did);
        if (!m || !(await bestaetigen("Dokument löschen?", `„${m.titel}“ (${m.woerter} Wörter) wird gelöscht.`))) return true;
        p.dokumente = p.dokumente.filter((x) => x.id !== m.id);
        delete S.doks[m.id];
        await speichern(p); c.renderHaupt(); return true;
      }
      case "ar-ki": await zusammenfassen(p); return true;
      case "ar-ana-plus": {
        const ids = await auswahlDialog("Analysen verknüpfen", "Die KI nutzt Kennzahlen und Einordnungen dieser Analysen für Zusammenfassung und Prüfung.",
          [...Z.projekte].sort((x, y) => x.name.localeCompare(y.name, "de")).map((x) => ({ id: x.id, titel: x.name, sub: `${(x.threads || []).length} Auswertungen`, an: p.analysen.includes(x.id) })));
        if (!ids) return true;
        p.analysen = ids;
        await speichern(p); c.renderHaupt(); return true;
      }
      case "ar-ana-weg": p.analysen = p.analysen.filter((x) => x !== el.dataset.pid); await speichern(p); c.renderHaupt(); return true;
      case "ar-lit-plus": {
        const merk = c.merkliste?.() || [];
        const ids = await auswahlDialog("Literatur aus der Merkliste", "Verknüpfte Quellen stehen beim Zitieren oben und die KI gleicht den Text mit ihnen ab.",
          merk.map((t) => ({ id: t.id, titel: t.titel, sub: [kuerze(t.autoren, 60), t.journal, t.jahr].filter(Boolean).join(" · "), an: p.literatur.some((x) => x.id === t.id) })));
        if (!ids) return true;
        for (const t of merk) if (ids.includes(t.id)) litVerknuepfen(p, t);
        p.literatur = p.literatur.filter((t) => ids.includes(t.id) || !merk.some((m) => m.id === t.id));
        await speichern(p); c.renderHaupt(); return true;
      }
      case "ar-lit-weg": p.literatur = p.literatur.filter((x) => x.id !== el.dataset.id); await speichern(p); c.renderHaupt(); return true;
      // Editor
      case "ar-export": exportieren(p, d); return true;
      case "ar-drucken": drucken(p, d); return true;
      case "ar-pdf": await pdfSpeichern(p, d, el); return true;
      case "ar-datei": await dateiAusgeben(p, d, el.dataset.f); return true;
      case "ar-kireiter": S.kiReiter = el.dataset.r; kiNeu(); return true;
      case "ar-pruefen": await pruefen(p, d); return true;
      case "ar-pruefen-auswahl": await pruefen(p, d, { nurAuswahl: true }); return true;
      case "ar-stopp": S.laufend?.abort(); return true;
      case "ar-hinweis": { const h = d.pruefung?.hinweise.find((x) => x.id === el.dataset.id); if (h) zeigeStelle(d, h); return true; }
      case "ar-h-erledigt": {
        const h = d.pruefung?.hinweise.find((x) => x.id === el.dataset.id);
        if (h) { h.erledigt = !h.erledigt; markierungen(d); kiNeu(); dokSpeichernBald(p, d, 100); }
        return true;
      }
      case "ar-quelle": quelleZeigen(p, d, el.dataset.id); return true;
      case "ar-q-plus": {
        const t = d?.pruefung?.neu?.find((x) => x.id === el.dataset.id) || litVon(p, el.dataset.id);
        if (t && litVerknuepfen(p, t)) { await speichern(p); meldung("Quelle mit dem Projekt verknüpft."); }
        dialogZu(null); kiNeu(); return true;
      }
      case "ar-q-zitieren": {
        const t = d?.pruefung?.neu?.find((x) => x.id === el.dataset.id) || litVon(p, el.dataset.id);
        dialogZu(null);
        if (t) zitatEinfuegen(p, d, t);
        return true;
      }
      case "ar-zit-wahl": dialogZu(el.dataset.id); return true;
      case "ar-zeichen-wahl": dialogZu(el.dataset.z); return true;
      case "ar-chat-vorschlag": await chat(p, d, el.dataset.text); return true;
      default: return LernKi.klick(a, el, p, d);
    }
  }

  async function absenden(form) {
    const a = form.dataset.a;
    const f = form.elements;
    if (a === "ar-angaben") {
      dialogZu({ name: f.name.value.trim().slice(0, 120) || "Neues Projekt", art: f.art.value, beschreibung: f.beschreibung.value.trim(),
        vorlage: f.vorlage?.value, ziel: Math.max(0, parseInt(f.ziel.value, 10) || 0), abgabe: f.abgabe.value || "" });
      return true;
    }
    if (a === "ar-linkform") { dialogZu({ url: f.url.value.trim(), text: f.text?.value.trim() || "" }); return true; }
    if (a === "ar-dokneu") { dialogZu({ titel: f.titel.value.trim().slice(0, 120) || "Neues Dokument", vorlage: f.vorlage.value }); return true; }
    if (a === "ar-auswahl") { dialogZu([...form.querySelectorAll("input[name=w]:checked")].map((x) => x.value)); return true; }
    if (a === "ar-chat") {
      const { p, d } = aktuell();
      if (S.laufend) { S.laufend.abort(); return true; }
      const ta = $("#ar-eingabe");
      const text = ta.value.trim();
      ta.value = "";
      await chat(p, d, text);
      return true;
    }
    return false;
  }

  function eingabe(el) {
    const a = el.dataset?.a;
    const { p, d } = aktuell();
    if (a === "ar-notizen" && p) { p.notizen = el.value; clearTimeout(timer.notiz); timer.notiz = setTimeout(() => speichern(p), 700); return true; }
    if (a === "ar-doktitel" && p && d) {
      d.titel = el.value.trim().slice(0, 120) || "Dokument";
      const r = $(`.reiter-knopf[aria-selected="true"] .r-titel`);
      if (r) r.textContent = d.titel;
      dokSpeichernBald(p, d);
      return true;
    }
    if (a === "ar-opt") { if (el.type !== "checkbox") S.pruefOpt[el.dataset.k] = el.value.replace(/\D/g, "").slice(0, 4); return true; }
    if (LernKi.eingabe(el)) return true;
    if (el.id === "ar-eingabe") { c.groesse(el); return true; }
    if (el.id === "ar-seite") return true;
    return false;
  }

  async function wahl(el) {
    if (el.id === "ar-importdatei") { const f = [...(el.files || [])]; el.value = ""; if (f.length) await importieren(f); return true; }
    if (el.dataset?.a === "ar-ki-schreibt") {
      const { p, d } = aktuell();
      if (!p || !d) return true;
      d.kiSchreibt = el.checked;
      if (d.kiSchreibt) { S.kiReiter = "ueben"; meldung("Die KI darf jetzt in dieses Dokument schreiben: Notizen, Übungsaufgaben und Bewertungen. Ausschalten geht jederzeit hier."); }
      else if (S.kiReiter === "ueben") S.kiReiter = "chat";
      dokSpeichernBald(p, d, 100);
      kiNeu();
      return true;
    }
    if (LernKi.eingabe(el)) return true;
    if (el.dataset?.a !== "ar-opt") return false;
    if (el.type === "checkbox") S.pruefOpt[el.dataset.k] = el.checked;
    return true;
  }

  async function umbenennen(el) {
    const p = projekt(el.dataset.jid);
    const name = el.textContent.trim().slice(0, 120);
    if (!p || !name || name === p.name) { if (p) el.textContent = p.name; return; }
    p.name = name;
    await speichern(p);
    c.renderHaupt();
  }

  function tasten(ev) {
    if (Tinte.tasten(ev)) return true;
    const el = ev.target;
    if (el.id === "ar-eingabe" && ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); el.form.requestSubmit(); return true; }
    if (el.dataset?.a === "ar-name" && ev.key === "Enter") { ev.preventDefault(); el.blur(); return true; }
    if (el.dataset?.a === "ar-hinweis" && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); el.click(); return true; }
    return false;
  }

  /* Vor dem Verlassen eines Dokuments sofort speichern. */
  function verlassen() {
    const { p, d } = aktuell();
    if (p && d && timer[d.id]) dokSpeichern(p, d);
    Tinte.verlassen();
    if (window.CSS?.highlights) { CSS.highlights.delete("ar-warn"); CSS.highlights.delete("ar-fokus"); }
  }

  /* Lernen mit der KI im Dokument (Notizen, Übungsaufgaben, Bewertung): lernki.js */
  const LernKi = window.LernKiModul({ KI, $, esc, md, meldung, bestaetigen, jetzt, kuerze, neueId, Formeln, Tinte, ICON,
    zustand: () => S, regeln: () => REGELN, formelnErsetzen: (el) => formelnErsetzen(el), geaendert: (p, d, ed) => geaendert(p, d, ed), kiNeu: () => kiNeu(),
    arbeit: (t) => { S.arbeit = t; kiNeu(); } });

  const istArbeiten = (a) => ["arbeiten", "arbeit", "dokument"].includes(a?.art);
  return { laden, ansicht, nach, klick, absenden, eingabe, wahl, umbenennen, tasten, verlassen, istArbeiten, kiNeu, sofortSpeichern,
    liste: () => S.liste, intern: { S, LernKi, zustandZeigen, inlineStil, fallAendern, vorlageSetzen, bildLayout, bildWaehlen, normalisieren, textAbsaetze, exportHtml, dokCss, tabelleAendern, stilSetzen, jsonAus, nummerieren, saeubern, stelleFinden, woerter, reinText, verweis } };
};
