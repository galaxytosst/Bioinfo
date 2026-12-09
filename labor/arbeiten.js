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
  const { Z, Ablage, KI, Netz, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON, Formeln, Molekuel } = c;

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
  const pfad = (p, rest = "projekt.json") => `arbeiten/${p.ordner}/${rest}`;
  const speichern = (p) => { p.geaendert = jetzt(); return Ablage.schreibenJSON(pfad(p), p).catch((e) => meldung("Projekt konnte nicht gespeichert werden: " + e.message, "fehler")); };

  async function laden() {
    const liste = [];
    for (const e of await Ablage.liste("arbeiten")) {
      if (!e.ordner) continue;
      const p = await Ablage.lesenJSON(`arbeiten/${e.name}/projekt.json`);
      if (p?.id) { p.ordner = e.name; liste.push(p); }
    }
    const bekannt = new Set(liste.map((p) => p.id));
    S.liste = [...liste, ...S.liste.filter((p) => !bekannt.has(p.id))];
  }

  async function anlegen({ name, art, beschreibung, vorlage }) {
    const id = neueId("j");
    const p = { id, ordner: `${kurzname(name, 40)}_${id.slice(-6)}`, name, art: art || "Hausarbeit", beschreibung: beschreibung || "",
      ziel: 0, abgabe: "", erstellt: jetzt(), geaendert: jetzt(), analysen: [], literatur: [], dokumente: [], notizen: "", ki: null };
    S.liste.push(p);
    await dokAnlegen(p, vorlage && vorlage !== "leer" ? "Haupttext" : "Entwurf", vorlage || "leer");
    return p;
  }

  async function dokAnlegen(p, titel, vorlage = "leer") {
    const d = { id: neueId("d"), titel: titel || "Neues Dokument", html: (VORLAGEN[vorlage] || VORLAGEN.leer).html, pruefung: null, chat: [],
      erstellt: jetzt(), geaendert: jetzt() };
    S.doks[d.id] = d;
    p.dokumente.push({ id: d.id, titel: d.titel, woerter: 0, zitate: 0, hinweise: 0, geaendert: d.geaendert });
    await Ablage.schreibenJSON(pfad(p, `dokumente/${d.id}.json`), d);
    await speichern(p);
    return d;
  }

  async function dokLaden(p, did) {
    if (S.doks[did]) return S.doks[did];
    const d = await Ablage.lesenJSON(pfad(p, `dokumente/${did}.json`));
    if (d) { d.chat ||= []; S.doks[did] = d; }
    return d;
  }

  const timer = {};
  function dokSpeichernBald(p, d, ms = 700) {
    clearTimeout(timer[d.id]);
    zustand("ungespeichert");
    timer[d.id] = setTimeout(() => dokSpeichern(p, d), ms);
  }
  async function dokSpeichern(p, d) {
    clearTimeout(timer[d.id]);
    const ed = $("#ar-seite");
    if (ed && ed.dataset.did === d.id) d.html = ed.innerHTML;
    d.geaendert = jetzt();
    const meta = p.dokumente.find((x) => x.id === d.id);
    if (meta) Object.assign(meta, { titel: d.titel, woerter: woerter(d.html), zitate: zitierteIds(d.html).length,
      hinweise: (d.pruefung?.hinweise || []).filter((h) => !h.erledigt).length, geaendert: d.geaendert });
    try {
      await Ablage.schreibenJSON(pfad(p, `dokumente/${d.id}.json`), { ...d, laufendeKi: undefined });
      await speichern(p);
      zustand("gespeichert");
    } catch (e) {
      zustand("Fehler beim Speichern");
      meldung("Dokument konnte nicht gespeichert werden: " + e.message, "fehler");
    }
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
  function reinText(html, { ohneVerzeichnis = true, formeln = true } = {}) {
    const t = formelnErsetzen(html2dom(html), formeln);
    if (ohneVerzeichnis) t.querySelectorAll(".ar-litverz").forEach((x) => x.remove());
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
    wurzel.querySelectorAll("h1,h2,h3,p,li,blockquote,td,th,.ar-formel-block,.ar-molekuel").forEach((el) => {
      if (el.closest(".ar-litverz") || el.querySelector("p,li")) return;
      if (el.classList.contains("ar-molekuel")) { liste.push({ el, text: `Abbildung ${el.querySelector(".ar-abb-nr")?.textContent || ""}${Molekuel.alsText(el).trim()}`, art: "abbildung" }); return; }
      if (el.classList.contains("ar-formel-block")) { liste.push({ el, text: Formeln.alsText(el).trim() + ` (Gleichung ${el.querySelector(".ar-formel-nr")?.textContent || ""})`, art: "formel" }); return; }
      const t = formelnErsetzen(el.cloneNode(true)).textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim();
      if (t) liste.push({ el, text: t, art: el.tagName.toLowerCase() });
    });
    return liste;
  }

  /* Eingefügtes HTML (z. B. aus Word) auf erlaubte Tags reduzieren, alle Attribute weg. */
  const ERLAUBT = new Set(["P", "H1", "H2", "H3", "B", "STRONG", "I", "EM", "U", "SUP", "SUB", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "BLOCKQUOTE", "BR"]);
  function saeubern(html) {
    const quelle = new DOMParser().parseFromString(html, "text/html").body;
    const ziel = document.createElement("div");
    const kopiere = (von, nach) => {
      for (const n of von.childNodes) {
        if (n.nodeType === 3) { nach.append(n.textContent); continue; }
        if (n.nodeType !== 1 || /^(SCRIPT|STYLE|META|LINK|TITLE|XML)$/.test(n.tagName)) continue;
        if (ERLAUBT.has(n.tagName)) { const k = document.createElement(n.tagName); nach.append(k); kopiere(n, k); } else kopiere(n, nach);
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
    ed.querySelectorAll(".ar-zit").forEach((z) => {
      const ids = (z.dataset.lit || "").split(" ").filter(Boolean);
      ids.forEach((id) => { if (!reihe.includes(id)) reihe.push(id); });
      const n = ids.map((id) => reihe.indexOf(id) + 1).sort((x, y) => x - y);
      const text = `[${n.join(", ")}]`;
      if (z.textContent !== text) z.textContent = text;
    });
    ed.querySelectorAll(".ar-molekuel .ar-abb-nr").forEach((n, i) => { if (n.textContent !== `Abb. ${i + 1}: `) n.textContent = `Abb. ${i + 1}: `; });
    ed.querySelectorAll(".ar-formel-block .ar-formel-nr").forEach((n, i) => { if (n.textContent !== `(${i + 1})`) n.textContent = `(${i + 1})`; });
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
    if (ed) d.html = ed.innerHTML;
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
    if (ed) d.html = ed.innerHTML;
    d.chat.push({ rolle: "du", text: frage, zeit: jetzt() });
    const antwort = { rolle: "ki", wer: "Schreibassistent", text: "", zeit: jetzt(), laeuft: true };
    d.chat.push(antwort);
    const ctrl = new AbortController();
    S.laufend = ctrl;
    S.kiReiter = "chat";
    kiNeu();
    const auswahl = S.bereich && !S.bereich.collapsed ? S.bereich.toString().trim() : "";
    const kontext = `${REGELN}\n\nPROJEKT: ${p.name} (${p.art})\nDOKUMENT „${d.titel}“:\n${kuerze(reinText(d.html), 16000)}\n\n` +
      (auswahl ? `MARKIERTE STELLE: „${kuerze(auswahl, 1500)}“\n\n` : "") +
      `EIGENE ANALYSEN:\n${analysenText(p, 3000) || "keine"}\n\nLITERATUR DES PROJEKTS:\n${litKurz(p.literatur, "Q", 500) || "keine"}`;
    const verlauf = d.chat.filter((m) => m.text && !m.laeuft).slice(-10);
    while (verlauf.length && verlauf[0].rolle !== "du") verlauf.shift();
    const nachrichten = verlauf.map((m, i) => ({ role: m.rolle === "du" ? "user" : "assistant", content: i === 0 ? `${kontext}\n\nFRAGE: ${m.text}` : m.text }));
    try {
      antwort.text = await KI.frage(nachrichten, { signal: ctrl.signal,
        onText: ({ text }) => { antwort.text = text; const el = $("#ar-chat-letzte"); if (el) { el.innerHTML = md(text); const w = $("#ar-ki-inhalt"); if (w) w.scrollTop = w.scrollHeight; } } });
    } catch (f) {
      antwort.text = f.message === "abgebrochen" ? "*(abgebrochen)*" : `*KI-Fehler: ${f.message}*`;
    } finally {
      delete antwort.laeuft;
      S.laufend = null;
      await dokSpeichern(p, d);
      kiNeu();
    }
  }

  // ================================================================ Markieren im Text (CSS Custom Highlight API)
  function stelleFinden(ed, stelle) {
    if (!stelle || !ed) return null;
    const knoten = [];
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(".ar-litverz,.ar-formel,.ar-formel-block,.ar-molekuel") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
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
      const t = tageBis(p.abgabe);
      return `<button class="t-karte" data-a="ar-projekt" data-jid="${esc(p.id)}">
        <div class="oben"><div class="t-icon">${Deko.sprite("feder", 2)}</div><div><h3>${esc(p.name)}</h3>
          <div class="t-status">${esc(p.art)} · ${esc(seit(p.geaendert))}${t != null ? ` · <span class="${t < 7 ? "ar-knapp" : ""}">${esc(abgabeText(t))}</span>` : ""}</div></div></div>
        ${p.beschreibung ? `<p class="grund">${esc(kuerze(p.beschreibung, 140))}</p>` : ""}
        <div class="zahlen"><div><b>${summe(p, "woerter").toLocaleString("de-DE")}</b><span>Wörter</span></div><div><b>${p.dokumente.length}</b><span>Dokumente</span></div>
          <div><b>${p.literatur.length}</b><span>Quellen</span></div><div><b>${p.analysen.length}</b><span>Analysen</span></div></div></button>`;
    };
    return reiter("liste") + `<div class="projekt bereich">
      ${Ablage.modus === "desktop" ? "" : `<div class="hinweis-band"><p>Hier im Browser bleibt nichts gespeichert. In der installierten App liegen Projekte und Dokumente in Dokumente/BioLabor/arbeiten.</p></div>`}
      <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">Schreiben</p><h1>Projekte</h1>
        <p class="p-meta">${ls.length ? `${ls.length} Projekt${ls.length === 1 ? "" : "e"} · ${ls.reduce((s, p) => s + summe(p, "woerter"), 0).toLocaleString("de-DE")} Wörter geschrieben`
          : "Hausarbeiten, Paper und Laborberichte schreiben, mit Analysen und Literatur im Blick."}</p></div>
        <div class="aktionen"><button class="knopf haupt" data-a="ar-neu">${ICON.plus} Neues Projekt</button></div></div>
      ${Deko.trenner()}
      ${ls.length ? `<div class="thread-raster">${ls.map(karte).join("")}</div>`
        : `<div class="leer">${Deko.sprite("phage", 3, "wackelt")}<p>Noch keine Projekte. Leg eins an: Die App gibt dir eine Gliederung vor, und die KI liest beim Schreiben mit.</p>
           <button class="knopf haupt" data-a="ar-neu">${ICON.plus} Neues Projekt</button></div>`}</div>`;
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
        <p class="p-meta">${p.beschreibung ? esc(p.beschreibung) : "Angelegt " + esc(seit(p.erstellt))}</p></div>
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
  const WERKZEUGE = [
    ["fett", "B", "Fett (Strg+B)", "bold"], ["kursiv", "I", "Kursiv (Strg+I)", "italic"], ["unter", "U", "Unterstrichen (Strg+U)", "underline"],
    ["hoch", "x²", "Hochgestellt", "superscript"], ["tief", "x₂", "Tiefgestellt", "subscript"], null,
    ["liste", "•", "Aufzählung", "insertUnorderedList"], ["nliste", "1.", "Nummerierte Liste", "insertOrderedList"], ["tabelle", "▦", "Tabelle einfügen"], null,
    ["formel", "∑", "Formel einfügen"], ["reaktion", "⇌", "Chemische Gleichung einfügen"], ["molekuel", "⌬", "Molekül zeichnen (Skelett- und Keilstrichformel)"], null,
    ["zitat", "[1]", "Quelle zitieren"], ["verzeichnis", "Lit.", "Literaturverzeichnis einfügen oder aktualisieren"], null,
    ["undo", "↶", "Rückgängig (Strg+Z)", "undo"], ["redo", "↷", "Wiederholen (Strg+Y)", "redo"],
  ];

  function ansichtDokument(p, d) {
    const leiste = WERKZEUGE.map((w) => (w ? `<button type="button" class="ar-wz ar-wz-${w[0]}" data-ar="${w[0]}" title="${esc(w[2])}" aria-label="${esc(w[2])}">${esc(w[1])}</button>` : '<span class="ar-trenn"></span>')).join("");
    return reiter(d.id, p) + `<div class="t-ansicht ar-editor ${Z.einst.kiZu ? "ki-zu" : ""}">
      <div class="ar-arbeitsflaeche">
        <div class="ar-werkzeuge" role="toolbar" aria-label="Format">
          <select class="feld ar-absatz" data-ar="absatz" aria-label="Absatzformat">
            <option value="p">Text</option><option value="h1">Titel</option><option value="h2">Überschrift 1</option><option value="h3">Überschrift 2</option><option value="blockquote">Zitatblock</option></select>
          ${leiste}
          <span class="ar-rechts"><span class="leise klein" id="ar-woerter"></span><span class="leise klein" id="ar-zustand">gespeichert</span>
            <button type="button" class="knopf mini" data-a="ar-export">${ICON.bericht} Ausgeben</button>
</span>
        </div>
        <div class="ar-papierbahn">
          <input class="ar-doktitel" data-a="ar-doktitel" value="${esc(d.titel)}" aria-label="Titel des Dokuments" spellcheck="false">
          <article class="ar-seite" id="ar-seite" data-did="${esc(d.id)}" contenteditable="true" spellcheck="true" lang="de" aria-label="Dokument ${esc(d.titel)}"></article>
        </div>
      </div>
      <div class="griff" data-var="--k" data-seite="rechts" data-min="300" data-max="680" role="separator" aria-orientation="vertical" aria-label="Breite der KI-Spalte" tabindex="0" title="Ziehen ändert die Breite, Doppelklick setzt sie zurück"></div>
      <aside class="ki-leiste" id="ar-ki" aria-label="Schreibassistent"></aside>
      <button class="knopf haupt ki-knopf-schwebend" data-a="ki-auf">${ICON.ki} Assistent</button>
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
      <div class="ar-ki-reiter" role="tablist">
        <button role="tab" aria-selected="${S.kiReiter === "pruefen"}" data-a="ar-kireiter" data-r="pruefen">Prüfen${pr ? ` (${pr.hinweise.filter((h) => !h.erledigt).length})` : ""}</button>
        <button role="tab" aria-selected="${S.kiReiter === "chat"}" data-a="ar-kireiter" data-r="chat">Fragen</button>
        <button role="tab" aria-selected="${S.kiReiter === "quellen"}" data-a="ar-kireiter" data-r="quellen">Quellen</button></div>`;
    if (!KI.kann()) return kopf + `<div class="ki-verlauf"><p class="leise">Die KI ist für diese App nicht freigegeben. Schreiben, Zitieren und das Literaturverzeichnis gehen trotzdem.</p></div>`;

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
      inhalt = `<div class="chat-verlauf" id="ar-chat">${d.chat.map((m, i) => c.nachrichtHtml(m, i === d.chat.length - 1 ? "ar-chat-letzte" : "")).join("")}</div>
        ${d.chat.length ? "" : `<p class="leise klein">Frag etwas zum Text. Ist eine Stelle markiert, bekommt die KI sie mit.</p>`}`;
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
    const fuss = S.kiReiter === "chat" ? `<div class="ki-fuss"><div class="chips">${["Ist der Absatz fachlich richtig?", "Formuliere die Markierung wissenschaftlicher", "Was fehlt in der Gliederung?"].map((q) =>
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
    if (a.art === "dokument") {
      const d = S.doks[a.did];
      if (!d) return reiter(a.did, p) + `<div class="projekt bereich"><p class="leise">Dokument wird geladen …</p></div>`;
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
      const fehlendeDoks = p.dokumente.filter((m) => !S.doks[m.id]);
      if (fehlendeDoks.length) Promise.all(fehlendeDoks.map((m) => dokLaden(p, m.id))).then(() => { if (Z.ansicht.jid === p.id && Z.ansicht.art === "arbeit") c.renderHaupt(); });
    }
    if (a.art !== "dokument" || !p) return;
    const d = S.doks[a.did];
    if (!d) { dokLaden(p, a.did).then((x) => { if (x && Z.ansicht.did === a.did) c.renderHaupt(); else if (!x) meldung("Dokument nicht gefunden.", "fehler"); }); return; }
    p.analysen.forEach((pid) => analyseHolen(pid));
    const ed = $("#ar-seite");
    ed.innerHTML = d.html || "<p><br></p>";
    ed.querySelectorAll(".ar-zit,.ar-litverz").forEach((x) => { x.contentEditable = "false"; });
    Formeln.neuSetzen(ed);
    Molekuel.neuSetzen(ed);
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (_) { /* egal */ }
    woerterZeigen(d);
    kiNeu();
    markierungen(d);
    editorEinrichten(p, d, ed);
  }

  function woerterZeigen(d) {
    const el = $("#ar-woerter");
    if (el) { const n = woerter(d.html); el.textContent = `${n.toLocaleString("de-DE")} Wörter`; }
  }

  function editorEinrichten(p, d, ed) {
    const leiste = $(".ar-werkzeuge");
    ed.addEventListener("input", () => {
      nummerieren(p, ed);
      d.html = ed.innerHTML;
      woerterZeigen(d);
      dokSpeichernBald(p, d);
    });
    ed.addEventListener("paste", (ev) => {
      const html = ev.clipboardData?.getData("text/html");
      if (!html) return;                                    // reiner Text: Browser macht das richtig
      ev.preventDefault();
      document.execCommand("insertHTML", false, saeubern(html));
    });
    ed.addEventListener("dblclick", (ev) => {
      const mol = ev.target.closest?.(".ar-molekuel");
      if (mol) {
        ev.preventDefault();
        try { molekuelEinfuegen(p, d, { mol: JSON.parse(mol.dataset.mol), name: mol.dataset.name }, mol); } catch (_) { meldung("Die Moleküldaten sind beschädigt.", "fehler"); }
        return;
      }
      const f = ev.target.closest?.(".ar-formel,.ar-formel-block");
      if (!f) return;
      ev.preventDefault();
      formelEinfuegen(p, d, { tex: f.dataset.tex, art: f.dataset.art, block: f.classList.contains("ar-formel-block") }, f);
    });
    ed.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); dokSpeichern(p, d); }
    });
    const merken = () => {
      const sel = document.getSelection();
      if (sel?.rangeCount && ed.contains(sel.anchorNode)) {
        S.bereich = sel.getRangeAt(0).cloneRange();
        const block = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
        const art = block?.closest("h1,h2,h3,blockquote,p,li")?.tagName.toLowerCase();
        const wahl = $(".ar-absatz");
        if (wahl && art && wahl.value !== art && ["p", "h1", "h2", "h3", "blockquote"].includes(art)) wahl.value = art;
      }
    };
    document.addEventListener("selectionchange", merken);
    // beim nächsten Rendern Listener wieder abbauen
    const aufraeumen = new MutationObserver(() => { if (!document.body.contains(ed)) { document.removeEventListener("selectionchange", merken); aufraeumen.disconnect(); } });
    aufraeumen.observe($("#haupt"), { childList: true });

    leiste.addEventListener("mousedown", (ev) => { if (ev.target.closest("button[data-ar]")) ev.preventDefault(); });   // Auswahl im Text behalten
    leiste.addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-ar]");
      if (!b) return;
      befehl(p, d, b.dataset.ar);
    });
    $(".ar-absatz").addEventListener("change", (ev) => { auswahlZurueck(ed); document.execCommand("formatBlock", false, `<${ev.target.value}>`); ed.focus(); });
  }

  function auswahlZurueck(ed) {
    ed.focus({ preventScroll: true });
    if (S.bereich && ed.contains(S.bereich.startContainer)) { const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(S.bereich); }
  }

  function befehl(p, d, art) {
    const ed = $("#ar-seite");
    const w = WERKZEUGE.find((x) => x && x[0] === art);
    if (w?.[3]) { auswahlZurueck(ed); document.execCommand(w[3], false, null); return; }
    if (art === "tabelle") {
      auswahlZurueck(ed);
      const zelle = "<td><br></td>";
      document.execCommand("insertHTML", false, `<table class="ar-tab"><tbody><tr>${"<th><br></th>".repeat(3)}</tr><tr>${zelle.repeat(3)}</tr><tr>${zelle.repeat(3)}</tr></tbody></table><p><br></p>`);
    } else if (art === "formel" || art === "reaktion") {
      formelEinfuegen(p, d, { art: art === "reaktion" ? "chemie" : "mathe" });
    } else if (art === "molekuel") molekuelEinfuegen(p, d, {});
    else if (art === "zitat") zitierDialog(p, d);
    else if (art === "verzeichnis") {
      nummerieren(p, ed, { verzeichnis: true });
      d.html = ed.innerHTML;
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
    d.html = ed.innerHTML;
    woerterZeigen(d);
    dokSpeichernBald(p, d, 50);
  }

  async function molekuelEinfuegen(p, d, vorher, alt = null) {
    const ed = $("#ar-seite");
    const w = await Molekuel.bearbeiten(vorher);
    if (!w || !ed) return;
    const html = Molekuel.element(w);
    if (alt && ed.contains(alt)) alt.replaceWith(html2dom(html).firstElementChild);
    else { auswahlZurueck(ed); document.execCommand("insertHTML", false, html + "<p><br></p>"); }
    nummerieren(p, ed);
    d.html = ed.innerHTML;
    dokSpeichernBald(p, d, 50);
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
    d.html = ed.innerHTML;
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
  function exportHtml(p, d, fuerWord = false) {
    const ed = $("#ar-seite");
    const inhalt = (ed ? ed.innerHTML : d.html).replace(/​/g, "").replace(/ contenteditable="false"/g, "");
    const stil = `body{font-family:"Times New Roman",serif;font-size:12pt;line-height:1.5;max-width:17cm;margin:2cm auto}h1{font-size:18pt}h2{font-size:14pt}h3{font-size:12pt}
      table{border-collapse:collapse}math{font-family:"Cambria Math","STIX Two Math",math}.ar-formel-block{display:flex;align-items:center;margin:.6em 0}.ar-formel-inhalt{flex:1;text-align:center}figure{text-align:center;margin:1em 0}figcaption{font-size:10pt}td,th{border:1px solid #999;padding:4px 8px}blockquote{margin-left:1cm;font-style:italic}.ar-litverz ol{padding-left:1.4em}`;
    return `<!DOCTYPE html><html lang="de"${fuerWord ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"' : ""}><head><meta charset="utf-8"><title>${esc(d.titel)}</title><style>${stil}</style></head><body>${inhalt}</body></html>`;
  }
  function exportieren(p, d) {
    dialog(`<h2>Dokument ausgeben</h2>
      <p class="leise klein">Drucken öffnet den Druckdialog; dort lässt sich auch „Als PDF speichern“ wählen. Die Word-Datei ist ein HTML-Dokument mit .doc-Endung, das Word öffnet (Formatierung einfach gehalten).</p>
      <div class="unten" style="justify-content:flex-start;flex-wrap:wrap">
        <button class="knopf haupt" data-a="ar-drucken">Drucken / PDF</button>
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
  function drucken(p, d) {
    dialogZu(null);
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
    document.body.append(f);
    f.contentDocument.open(); f.contentDocument.write(exportHtml(p, d)); f.contentDocument.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { meldung("Drucken geht hier nicht: " + e.message, "fehler"); } setTimeout(() => f.remove(), 2000); }, 200);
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
      case "ar-dok": c.zeige({ art: "dokument", jid: el.dataset.jid, did: el.dataset.did }); return true;
      case "ar-bearbeiten": {
        const w = await angabenDialog(p);
        if (!w) return true;
        Object.assign(p, { name: w.name, art: w.art, beschreibung: w.beschreibung, ziel: w.ziel, abgabe: w.abgabe });
        await speichern(p); c.renderHaupt(); return true;
      }
      case "ar-projekt-weg": {
        if (!(await bestaetigen("Projekt löschen?", `„${p.name}“ mit ${p.dokumente.length} Dokument(en) wird gelöscht${Ablage.modus === "desktop" ? " (in den Papierkorb)" : ""}.`))) return true;
        await Ablage.papierkorb(`arbeiten/${p.ordner}`).catch(() => {});
        S.liste = S.liste.filter((x) => x.id !== p.id);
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
        await Ablage.papierkorb(pfad(p, `dokumente/${m.id}.json`)).catch(() => {});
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
      case "ar-chat-vorschlag": await chat(p, d, el.dataset.text); return true;
      default: return false;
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
    if (el.id === "ar-eingabe") { c.groesse(el); return true; }
    if (el.id === "ar-seite") return true;
    return false;
  }

  async function wahl(el) {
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
    if (window.CSS?.highlights) { CSS.highlights.delete("ar-warn"); CSS.highlights.delete("ar-fokus"); }
  }

  const istArbeiten = (a) => ["arbeiten", "arbeit", "dokument"].includes(a?.art);
  return { laden, ansicht, nach, klick, absenden, eingabe, wahl, umbenennen, tasten, verlassen, istArbeiten, kiNeu,
    liste: () => S.liste, intern: { S, jsonAus, nummerieren, saeubern, stelleFinden, woerter, reinText, verweis } };
};
