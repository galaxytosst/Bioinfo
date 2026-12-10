/* BioLabor – Lernen mit der KI im Dokument (Projekte, Editor).
 * Ist in der KI-Spalte „KI schreibt ins Dokument“ an (je Dokument, d.kiSchreibt), darf die KI
 *   - Notizen direkt in den Text setzen (div.ar-ki-notiz),
 *   - Übungsaufgaben aus Mathematik, Chemie, Biochemie, Biologie, Genetik usw. stellen (div.ar-aufgabe), bei Bedarf mit Darstellungen
 *     (Strukturformel, Reaktionsschema, Diagramm, Tabelle, Punnett-Quadrat, Stoffwechselweg, Sequenz; siehe darstellungHtml), mit freiem Platz für die Lösung (unsichtbares div.ar-platz[data-aid], ohne Rahmen),
 *   - die Lösung bewerten: Die Handschrift unter der Aufgabe (bis zur nächsten Aufgabe/Überschrift; sonst alles Geschriebene, die KI sucht die Lösung selbst) geht als Bild an die KI (Tinte.alsBildBereich), die Bewertung steht danach als
 *     div.ar-bewertung unter dem Feld. Die Musterlösung liegt in d.aufgaben und erscheint erst auf Wunsch oder nach dem Bewerten.
 * Alle Blöcke sind oberste Kinder von #ar-seite, nicht bearbeitbar, und zählen nicht zu Wortzahl und Prüfung.
 * Im Fragen-Chat hängt die KI ihre Aktionen als <<<AKTIONEN {json} AKTIONEN>>> an die Antwort an; der Block wird nicht angezeigt. */
"use strict";
window.LernKiModul = function (c) {
  const { KI, $, esc, md, meldung, bestaetigen, jetzt, kuerze, neueId, Formeln, Tinte, Molekuel, DokDiagramm } = c;

  const O = { thema: "", anzahl: "2", niveau: "mittel", fach: "auto", art: "gemischt" };          // Einstellungen im Reiter „Üben“
  const URTEIL = { richtig: "richtig", teilweise: "teilweise richtig", falsch: "noch nicht richtig", unleserlich: "nicht lesbar", leer: "keine Lösung" };
  const HOEHE = { leicht: 200, mittel: 260, schwer: 330 };
  const PLATZ = { klein: 0.75, normal: 1, gross: 1.5 };
  const hoeheVon = (a) => Math.round((HOEHE[a.niveau] || 300) * (PLATZ[a.platz] || 1));
  const MAX_AKTIONEN = 6;

  const S = () => c.zustand();                                     // gemeinsamer Zustand mit arbeiten.js (laufend, arbeit, bereich)
  const ed = () => $("#ar-seite");
  const sel = (x) => CSS.escape(String(x));
  const str = (x) => (x == null ? "" : String(x)).trim();
  const zahl = (x, d) => { const n = parseFloat(String(x).replace(",", ".")); return Number.isFinite(n) ? n : d; };
  const fmt = (n) => (Math.round(n * 2) / 2).toLocaleString("de-DE");

  // ================================================================ Text mit Formeln ($…$) → HTML
  const MATHE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;
  function formelHtml(tex, block) {
    tex = str(tex);
    if (!tex) return "";
    const el = Formeln.element({ tex: block ? `\\displaystyle ${tex}` : tex, art: "mathe" });
    return block ? `<span class="ar-ki-gl">${el}</span>` : el;
  }
  /* Markdown (fett, kursiv, Listen) und Formeln; aller übrige Text wird escaped. */
  function kiText(roh, inline = false) {
    const f = [];
    let t = String(roh || "").replace(/\\\$/g, "\u0001");
    t = t.replace(MATHE, (_, a, b, i1, i2) => { f.push(formelHtml(a ?? b ?? i1 ?? i2, a != null || b != null)); return `⟦${f.length - 1}⟧`; });
    const html = inline
      ? esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\n+/g, "<br>")
      : md(t);
    return html.replace(/⟦(\d+)⟧/g, (_, i) => f[+i] || "").replace(/\u0001/g, "$");
  }

  // ================================================================ JSON der KI lesen
  /* LaTeX in JSON-Strings: \frac, \theta, \nu … wären gültige JSON-Escapes (\f, \t, \n) und gingen still verloren,
     \sqrt, \cdot … ließen JSON.parse scheitern. Darum einzelne Backslashes vor LaTeX-Befehlen verdoppeln. */
  const LATEX_BFNRT = /^(?:beta|binom|bar|bf|bigg?[lr]?|Big[lr]?|boldsymbol|bullet|boxed|backslash|frac|forall|flat|nabla|neq?|nu|not|ni|neg|nleq|ngeq|newline|rho|right(?:arrow)?|rangle|rm|rceil|rfloor|theta|tau|times|text(?:bf|it|rm)?|tfrac|tanh?|top|to|triangle|tilde|therefore|tag)(?![a-zA-Z])/;
  function jsonReparieren(s) {
    let aus = "";
    for (let i = 0; i < s.length; i++) {
      const z = s[i];
      if (z !== "\\") { aus += z; continue; }
      const n = s[i + 1];
      if (n === "\\" || n === '"' || n === "/") { aus += "\\" + n; i++; continue; }
      if (n && "bfnrt".includes(n)) {
        if (LATEX_BFNRT.test(s.slice(i + 1, i + 18))) { aus += "\\\\"; continue; }
        aus += "\\" + n; i++; continue;
      }
      if (n === "u" && /^u[0-9a-fA-F]{4}/.test(s.slice(i + 1, i + 6))) { aus += "\\u"; i++; continue; }
      aus += "\\\\";
    }
    return aus;
  }
  function jsonLesen(text) {
    const s = String(text || "").replace(/```(?:json)?/g, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    const roh = s.slice(a, b + 1);
    for (const v of [jsonReparieren(roh), roh]) { try { return JSON.parse(v); } catch (_) { /* nächster Versuch */ } }
    return null;
  }

  // ================================================================ Dokument als Blöcke [B1] … für die KI
  function blockText(el, d) {
    const cl = el.classList;
    if (cl.contains("ar-ablage-linie")) return "";
    if (cl.contains("ar-platz")) return "";
    if (cl.contains("ar-schreibfeld")) return el.dataset.aid ? "" : "(Schreibfeld für Handschrift)";
    if (cl.contains("ar-litverz")) return "(Literaturverzeichnis)";
    if (cl.contains("ar-ivz")) return "(Inhaltsverzeichnis)";
    if (cl.contains("ar-bewertung")) {
      const a = d.aufgaben?.[el.dataset.aid], v = a?.versuche?.at(-1);
      return v ? `(Bewertung zu ${nrText(el.dataset.aid)}: ${fmt(v.punkte)}/${fmt(v.von)} Punkte, ${URTEIL[v.urteil] || v.urteil})` : "";
    }
    const k = el.cloneNode(true);
    k.querySelectorAll("button,.ar-tinte-x").forEach((x) => x.remove());
    if (cl.contains("ar-aufgabe")) k.querySelectorAll(".ar-ue-darst,.ar-afg-fach").forEach((x) => x.remove());
    c.formelnErsetzen(k);
    let t = k.textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim();
    if (cl.contains("ar-ki-notiz")) return `(KI-Notiz) ${t.replace(/^✦ KI-Notiz( · )?/, "")}`;
    if (cl.contains("ar-aufgabe")) {
      const a = d.aufgaben?.[el.dataset.aid], v = a?.versuche?.at(-1);
      t = t.replace(/^Aufgabe \d*\s*·\s*\d+ Punkte?\s*(\d[\d,]* \/ \d+ P\.)?/, "");
      if (a?.darstellungen?.length) t += " " + darstellungText(a.darstellungen);
      return `(Übungsaufgabe ${nrText(el.dataset.aid).replace("Aufgabe ", "")}, ${a?.punkte ?? "?"} Punkte, ${v ? `bewertet ${fmt(v.punkte)}/${fmt(v.von)}` : "noch nicht bewertet"}) ${t}`;
    }
    if (/^H[1-3]$/.test(el.tagName)) return t ? `(Überschrift ${el.tagName}) ${t}` : "";
    if (el.dataset.antwort) return t ? `(getippte Lösung zu ${nrText(el.dataset.antwort)}) ${t}` : "";
    return t;
  }
  function nrText(aid) {
    const alle = [...(ed()?.querySelectorAll(":scope > .ar-aufgabe") || [])];
    const i = alle.findIndex((x) => x.dataset.aid === aid);
    return i >= 0 ? `Aufgabe ${i + 1}` : "Aufgabe";
  }
  /* Blöcke mit Kennung; karte: Kennung → data-b */
  function bloecke(e, d, budget = 16000) {
    Tinte.blockIds(e);
    const roh = [];
    for (const el of e.children) {
      if (!el.dataset.b) continue;
      const t = blockText(el, d);
      if (t) roh.push({ el, t });
    }
    const gesamt = roh.reduce((s, x) => s + x.t.length, 0);
    const je = gesamt > budget ? Math.max(90, Math.floor(budget / Math.max(1, roh.length))) : Infinity;
    const karte = new Map(), zurueck = new Map();
    const liste = roh.map((x, i) => {
      const k = "B" + (i + 1);
      karte.set(k, x.el.dataset.b); zurueck.set(x.el.dataset.b, k);
      return { k, el: x.el, t: x.t.length > je ? kuerze(x.t, je) : x.t };
    });
    return { liste, karte, zurueck, text: liste.map((x) => `[${x.k}] ${x.t}`).join("\n") };
  }

  /* Bezug: Markierung, sonst der Abschnitt am Cursor (von der Überschrift davor bis zur nächsten gleich hohen). */
  function fokus(e, bl) {
    const r = S().bereich;
    if (!r || !e.contains(r.startContainer)) return null;
    const kinder = [...e.children].filter((x) => x.dataset.b && !x.classList.contains("ar-ablage-linie"));
    let drin = kinder.filter((x) => r.intersectsNode(x));
    if (!drin.length) return null;
    const markiert = r.collapsed ? "" : r.toString().trim();
    if (!markiert) {
      const i = kinder.indexOf(drin[0]);
      let a = i;
      while (a > 0 && !/^H[1-3]$/.test(kinder[a].tagName)) a--;
      const ebene = /^H[1-3]$/.test(kinder[a].tagName) ? +kinder[a].tagName[1] : 9;
      let b = i + 1;
      while (b < kinder.length && !(/^H[1-3]$/.test(kinder[b].tagName) && +kinder[b].tagName[1] <= ebene)) b++;
      drin = kinder.slice(a, b);
    }
    const ks = drin.map((x) => bl.zurueck.get(x.dataset.b)).filter(Boolean);
    if (!ks.length) return null;
    const titel = /^H[1-3]$/.test(drin[0].tagName) ? drin[0].textContent.trim() : "";
    return { els: drin, von: ks[0], bis: ks[ks.length - 1], markiert, titel, letzt: drin[drin.length - 1] };
  }
  const fokusText = (f) => (!f ? "BEZUG: das ganze Dokument." : f.markiert
    ? `BEZUG: die markierte Stelle „${kuerze(f.markiert, 1500)}“ (in ${f.von}${f.bis !== f.von ? `–${f.bis}` : ""}).`
    : `BEZUG: der Abschnitt ${f.von}${f.bis !== f.von ? `–${f.bis}` : ""}${f.titel ? ` („${kuerze(f.titel, 80)}“)` : ""}.`);

  // ================================================================ Fächer
  const FAECHER = {
    auto: { n: "Automatisch (aus Text und Thema)", h: "" },
    mathe: { n: "Mathematik", h: "Rechnen und Herleiten (Ableiten, Integrieren, Gleichungssysteme, Wahrscheinlichkeit). Darstellung nur wenn nötig: Funktionsgraph als Diagramm (Punkte/Linie) oder Wertetabelle." },
    chemie: { n: "Chemie (allgemein, anorganisch)", h: "Reaktionsgleichungen aufstellen und ausgleichen, Stöchiometrie, Konzentrationen, pH und Puffer, Titration, chemisches Gleichgewicht (MWG), Redox, Löslichkeit, Thermochemie. Darstellungen: 'reaktion', 'tabelle', 'diagramm' (z. B. Titrationskurve), 'schema'." },
    orgchem: { n: "Organische Chemie", h: "Strukturformeln zeichnen oder benennen (IUPAC), funktionelle Gruppen erkennen, Isomerie, Reaktionsprodukte vorhersagen (Substitution, Addition, Eliminierung, Veresterung, Oxidation), Reaktionsmechanismen in Stichworten, Säure/Base-Stärke. Darstellungen: 'molekuel' und vor allem 'schema' (Edukt → ?)." },
    biochemie: { n: "Biochemie", h: "Enzymkinetik (Michaelis-Menten, Lineweaver-Burk, Hemmtypen), Stoffwechselwege (Glykolyse, Citratzyklus, β-Oxidation), Aminosäuren (pKs, pI, Peptide), Bioenergetik (ΔG, ATP-Bilanz), Puffer. Darstellungen: 'weg', 'diagramm', 'molekuel', 'tabelle'." },
    biologie: { n: "Biologie (Zelle, Physiologie, Ökologie, Evolution)", h: "Zellorganellen und Membrantransport, Photosynthese und Atmung, Physiologie, Populationswachstum, Ökologie, Evolution. Aufgabentypen: Zuordnen, Abläufe ordnen, Diagramm oder Tabelle auswerten, begründen. Darstellungen: 'diagramm', 'tabelle', 'weg'." },
    genetik: { n: "Genetik", h: "Mendel-Kreuzungen (mono-/dihybrid), Koppelung und Kartierung, Stammbaumanalyse in Worten, Hardy-Weinberg, Transkription und Translation (Codesonne), Mutationsfolgen. Darstellungen: 'punnett', 'sequenz', 'tabelle'." },
    mikrobio: { n: "Mikrobiologie", h: "Wachstumskurven, Generationszeit, Verdünnungsreihen und KBE, Selektiv- und Differentialmedien, Antibiotika, Sterilisation (D-Wert). Darstellungen: 'diagramm' (auch halblogarithmisch als Werte), 'tabelle'." },
    molbio: { n: "Molekularbiologie und Gentechnik", h: "PCR (Primer, Tm, Zyklenzahl), Klonierung und Restriktionsverdau, Gelelektrophorese, qPCR (Ct, ΔΔCt), Plasmidkarten in Worten, Sequenzen lesen. Darstellungen: 'sequenz', 'tabelle', 'diagramm'." },
    physik: { n: "Physik", h: "Mechanik, Wärme, Elektrizität, Optik, Strahlung, Diffusion; Rechnen mit Einheiten. Darstellungen nur wenn nötig: 'diagramm', 'tabelle'." },
    statistik: { n: "Statistik und Messdaten", h: "Mittelwert, Standardabweichung, t-Test, Konfidenzintervall, Regression, Fehlerfortpflanzung, Verteilungen. Darstellungen: 'tabelle', 'diagramm' (Punkte mit Regressionsgerade)." },
    bioinfo: { n: "Bioinformatik", h: "Sequenzvergleich (Alignment, Score), Genfindung (ORF), Phylogenie, Datenbanken. Darstellungen: 'sequenz', 'tabelle'." },
  };
  const ARTEN = {
    gemischt: { n: "Aufgabenart: gemischt", h: "Mische Rechnen, Zeichnen/Aufstellen und Verständnisfragen passend zum Fach." },
    rechnen: { n: "Rechnen", h: "Rechenaufgaben mit Zahlen und Einheiten." },
    zeichnen: { n: "Zeichnen / Aufstellen", h: "Die Person soll etwas zeichnen oder aufstellen (Strukturformel, Reaktionsgleichung, Stoffwechselweg, Kreuzungsschema, Skizze). Setze \"platz\":\"gross\"." },
    auswerten: { n: "Auswerten (Diagramm/Tabelle)", h: "Gib ein Diagramm, eine Tabelle oder ein Schema vor (Darstellung!) und frage nach Ablesen, Berechnen und Deuten." },
    erklaeren: { n: "Erklären / Begründen", h: "Kurze Begründungs- und Verständnisfragen, die in 3–6 Sätzen oder mit einer Skizze beantwortet werden." },
  };
  const fachName = (k) => FAECHER[k]?.n || "";
  const fachRegeln = (fach, art) => {
    const f = FAECHER[fach] || FAECHER.auto;
    return (fach === "auto" ? "FACH: Bestimme das Fach selbst aus Dokument und Thema (Mathematik, Chemie, Organische Chemie, Biochemie, Biologie, Genetik, Mikrobiologie, Molekularbiologie, Physik, Statistik, Bioinformatik)." : `FACH: ${f.n}. ${f.h}`) +
      `\nAUFGABENART: ${(ARTEN[art] || ARTEN.gemischt).h}\nGib bei jeder Aufgabe "fach" an (Kurzname, z. B. "Organische Chemie").`;
  };

  // ================================================================ Darstellungen (Strukturformeln, Schemata, Diagramme, Tabellen …)
  const DARSTELLUNGEN_REGELN = `DARSTELLUNGEN: Eine Aufgabe oder Musterlösung darf "darstellungen" (Liste, höchstens 3) bzw. "loesungsdarstellungen" haben, wenn ein Bild die Aufgabe anschaulich macht oder die Lösung zeigt. Nur verwenden, wenn es der Aufgabe dient; Mathe-Aufgaben brauchen meist keine. Die App zeichnet alles selbst. Erlaubte Arten:
- {"art":"molekuel","smiles":"CC(=O)O","beschriftung":"Verbindung A"}: Strukturformel. SMILES ohne Stereo-Zeichen (@, /, \\\\); Aromaten klein (c1ccccc1) oder als Kekulé-Struktur. Der Name der Verbindung kommt nur in "beschriftung", wenn er nicht Teil der Antwort ist.
- {"art":"schema","teile":[{"smiles":"CCO"},{"text":"+"},{"smiles":"CC(=O)O"},{"pfeil":"H$^+$, Δ"},{"frage":true}]}: Reaktionsschema aus Strukturen, Text ($…$ und \\\\ce{} erlaubt), Pfeil (mit Bedingungen darüber) und Fragekästchen "?". Höchstens 7 Teile.
- {"art":"reaktion","gleichung":"CH4 + O2 -> CO2 + H2O"}: Reaktionsgleichung in mhchem-Schreibweise (ohne \\\\ce).
- {"art":"diagramm","diagrammart":"punkte|linie|balken|kreis","titel":"…","xAchse":"Zeit (min)","yAchse":"A₄₀₅","daten":"x;Probe 1;Probe 2\\n0;0,10;0,12\\n5;0,35;0,40","trend":false}: Daten als Text, erste Zeile Spaltennamen, Trennzeichen ; (bei "punkte" und "linie" ist die erste Spalte der x-Wert). Nur Daten, die für die Aufgabe erfunden oder gesichert sind.
- {"art":"tabelle","titel":"…","kopf":["Spalte A","Spalte B"],"zeilen":[["1","?"],["2","?"]]}: Tabelle; "?" oder "" ergibt eine leere Zelle zum Ausfüllen. Zellen dürfen $…$ enthalten.
- {"art":"punnett","eltern1":"AaBb","eltern2":"Aabb","leer":true}: Kreuzungsquadrat (je Elternteil ein oder zwei Gene, z. B. "Aa" oder "AaBb"). "leer":true zeigt nur die Gameten, die Felder füllt die Person aus; in der Musterlösung "leer":false.
- {"art":"weg","titel":"Glykolyse (Ausschnitt)","stoffe":["Glucose","Glucose-6-phosphat","?"],"enzyme":["Hexokinase","Phosphoglucose-Isomerase"],"kofaktoren":["ATP → ADP",""]}: Stoffwechselweg als Kette; "?" ist ein Kästchen zum Ausfüllen. Höchstens 10 Stoffe.
- {"art":"sequenz","typ":"DNA|RNA|Protein","text":"ATGGCCAAATAG","codons":true,"beschriftung":"codogener Strang 3'→5'"}: Sequenz in Dreierblöcken mit Nummerierung (höchstens 240 Zeichen).
Strukturen, die schon die Antwort verraten würden, gehören nur in "loesungsdarstellungen". Zeichenaufgaben ("Zeichne die Strukturformel von …") bekommen die gesuchte Struktur nur als Musterlösung.`;

  const geneVon = (g) => [...g.matchAll(/../g)].map((p) => p[0]);
  const genotypOk = (g) => /^(?:[A-Za-z]{2}){1,2}$/.test(g) && geneVon(g).every((p) => p[0].toLowerCase() === p[1].toLowerCase());
  /* Gameten: je Gen ein Allel, alle Kombinationen ohne Doppelte */
  function gameten(g) {
    let a = [""];
    for (const gen of geneVon(g)) a = a.flatMap((x) => [...new Set([gen[0], gen[1]])].map((al) => x + al));
    return [...new Set(a)];
  }
  function zygote(g1, g2) {
    const A = [...g1.matchAll(/./g)].map((x) => x[0]), B = [...g2.matchAll(/./g)].map((x) => x[0]);
    let r = "";
    for (let i = 0; i < A.length; i++) { const p = [A[i], B[i]].sort((x, y) => (x === x.toUpperCase() ? 0 : 1) - (y === y.toUpperCase() ? 0 : 1)); r += p.join(""); }
    return r;
  }
  const ZELLE_LEER = (t) => { const x = str(t); return !x || x === "?" || /^_+$/.test(x); };

  function schemaTeile(raw) {
    const teile = [];
    for (const t of (Array.isArray(raw) ? raw : []).slice(0, 7)) {
      if (!t || typeof t !== "object") continue;
      if (str(t.smiles)) { Molekuel.ausSmiles(str(t.smiles)); teile.push({ smiles: str(t.smiles), beschriftung: kuerze(str(t.beschriftung || t.name), 60) }); }
      else if (t.frage) teile.push({ frage: true });
      else if (t.pfeil !== undefined) teile.push({ pfeil: kuerze(str(t.pfeil), 60) });
      else if (str(t.text)) teile.push({ text: kuerze(str(t.text), 60) });
    }
    return teile;
  }
  /* Eine Darstellung der KI prüfen und auf bekannte Felder kürzen. null = unbrauchbar (Fehlertext in fehler). */
  function darstellungPruefen(x) {
    if (!x || typeof x !== "object") return null;
    const art = str(x.art).toLowerCase();
    if (art === "molekuel") { Molekuel.ausSmiles(str(x.smiles)); return { art, smiles: str(x.smiles), beschriftung: kuerze(str(x.beschriftung || x.name), 80) }; }
    if (art === "schema") { const teile = schemaTeile(x.teile); if (!teile.some((t) => t.smiles)) throw new Error("Schema ohne Struktur"); return { art, teile }; }
    if (art === "reaktion") { const g = str(x.gleichung); if (!g || g.length > 200) throw new Error("Gleichung fehlt"); return { art, gleichung: g, beschriftung: kuerze(str(x.beschriftung), 80) }; }
    if (art === "diagramm") {
      let daten = x.daten;
      if (Array.isArray(daten)) daten = daten.map((z) => (Array.isArray(z) ? z.join(";") : String(z))).join("\n");
      daten = str(daten);
      const z = DokDiagramm.zerlegen(daten);
      if (!z.reihen.length || z.kopf.length < 2) throw new Error("Diagrammdaten fehlen");
      const dart = ["balken", "linie", "punkte", "kreis"].includes(str(x.diagrammart || x.typ).toLowerCase()) ? str(x.diagrammart || x.typ).toLowerCase() : "linie";
      return { art, cfg: { art: dart, titel: kuerze(str(x.titel), 120), xAchse: kuerze(str(x.xAchse), 60), yAchse: kuerze(str(x.yAchse), 60), daten: kuerze(daten, 3000), trend: x.trend === true, werte: x.werte === true, breite: 100 } };
    }
    if (art === "tabelle") {
      const kopf = (Array.isArray(x.kopf) ? x.kopf : []).map((c) => kuerze(str(c), 80)).slice(0, 8);
      const zeilen = (Array.isArray(x.zeilen) ? x.zeilen : []).slice(0, 20).map((r) => (Array.isArray(r) ? r : [r]).map((c) => kuerze(str(c), 80)).slice(0, 8));
      if (!zeilen.length) throw new Error("Tabelle ohne Zeilen");
      return { art, titel: kuerze(str(x.titel), 120), kopf, zeilen };
    }
    if (art === "punnett") {
      const e1 = str(x.eltern1 || x.mutter), e2 = str(x.eltern2 || x.vater);
      if (!genotypOk(e1) || !genotypOk(e2) || geneVon(e1).length !== geneVon(e2).length) throw new Error("Genotypen unlesbar");
      return { art, eltern1: e1, eltern2: e2, leer: x.leer === true };
    }
    if (art === "weg") {
      const stoffe = (Array.isArray(x.stoffe) ? x.stoffe : []).map((t) => kuerze(str(t), 60)).slice(0, 10);
      if (stoffe.length < 2) throw new Error("Weg braucht mindestens zwei Stoffe");
      const liste = (v) => (Array.isArray(v) ? v : []).map((t) => kuerze(str(t), 60)).slice(0, stoffe.length - 1);
      return { art, titel: kuerze(str(x.titel), 100), stoffe, enzyme: liste(x.enzyme), kofaktoren: liste(x.kofaktoren) };
    }
    if (art === "sequenz") {
      const t = str(x.text).replace(/\s+/g, "").toUpperCase();
      if (!/^[A-Z*\-]+$/.test(t) || t.length > 240) throw new Error("Sequenz unlesbar");
      const typ = ["DNA", "RNA", "PROTEIN"].includes(str(x.typ).toUpperCase()) ? str(x.typ).toUpperCase() : "DNA";
      return { art, typ, text: t, codons: x.codons !== false && typ !== "PROTEIN", beschriftung: kuerze(str(x.beschriftung), 100) };
    }
    return null;
  }
  /* Liste prüfen: { liste, verworfen } */
  function darstellungenNormal(raw) {
    const liste = [];
    let verworfen = 0;
    for (const x of (Array.isArray(raw) ? raw : []).slice(0, 3)) {
      try { const d = darstellungPruefen(x); if (d) liste.push(d); else verworfen++; } catch (_) { verworfen++; }
    }
    return { liste, verworfen };
  }

  const molSvg = (smiles) => { try { return Molekuel.svg(Molekuel.ausSmiles(smiles), { export: true }); } catch (_) { return ""; } };
  const kap = (t) => (t ? `<figcaption>${kiText(t, true)}</figcaption>` : "");
  function punnettHtml(d) {
    const g1 = gameten(d.eltern1), g2 = gameten(d.eltern2);
    const kopf = `<tr><th class="ar-ue-ecke">♀ \\ ♂</th>${g2.map((g) => `<th>${esc(g)}</th>`).join("")}</tr>`;
    const zeilen = g1.map((a) => `<tr><th>${esc(a)}</th>${g2.map((b) => (d.leer ? '<td class="ue-leer"></td>' : `<td>${esc(zygote(a, b))}</td>`)).join("")}</tr>`).join("");
    return `<figure class="ar-ue-abb"><table class="ar-ue-punnett">${kopf}${zeilen}</table><figcaption>Kreuzung ${esc(d.eltern1)} × ${esc(d.eltern2)}${d.leer ? ": Felder ausfüllen" : ""}</figcaption></figure>`;
  }
  function wegHtml(d) {
    const kn = d.stoffe.map((t, i) => `<span class="ar-ue-stoff${ZELLE_LEER(t) ? " ue-leer" : ""}">${ZELLE_LEER(t) ? "?" : kiText(t, true)}</span>` +
      (i < d.stoffe.length - 1 ? `<span class="ar-ue-schritt"><span class="ar-ue-enz">${d.enzyme[i] === "?" ? "?" : kiText(d.enzyme[i] || "", true)}</span><span class="ar-ue-pf">⟶</span><span class="ar-ue-kof">${kiText(d.kofaktoren[i] || "", true)}</span></span>` : "")).join("");
    return `<figure class="ar-ue-abb"><div class="ar-ue-weg">${kn}</div>${kap(d.titel)}</figure>`;
  }
  function sequenzHtml(d) {
    const t = d.text;
    let aus = "";
    if (d.codons) {
      for (let i = 0; i < t.length; i += 3) aus += `<span class="ar-ue-cod">${esc(t.slice(i, i + 3))}</span>`;
    } else for (let i = 0; i < t.length; i += 10) aus += `<span class="ar-ue-cod">${esc(t.slice(i, i + 10))}</span>`;
    const ende = d.typ === "DNA" || d.typ === "RNA" ? ` <span class="ar-ue-ende">(${t.length} ${d.typ === "PROTEIN" ? "AS" : "nt"})</span>` : ` <span class="ar-ue-ende">(${t.length} AS)</span>`;
    return `<figure class="ar-ue-abb"><div class="ar-ue-seq"><span class="ar-ue-typ">${d.typ === "PROTEIN" ? "Protein" : d.typ}</span>${aus}${ende}</div>${kap(d.beschriftung)}</figure>`;
  }
  function tabelleHtml(d) {
    const zelle = (t, tag = "td") => (tag === "td" && ZELLE_LEER(t) ? '<td class="ue-leer"></td>' : `<${tag}>${kiText(t, true)}</${tag}>`);
    return `<figure class="ar-ue-abb"><table class="ar-ue-tab">${d.kopf.length ? `<thead><tr>${d.kopf.map((t) => zelle(t, "th")).join("")}</tr></thead>` : ""}` +
      `<tbody>${d.zeilen.map((r) => `<tr>${r.map((t) => zelle(t)).join("")}</tr>`).join("")}</tbody></table>${kap(d.titel)}</figure>`;
  }
  function schemaHtml(d) {
    const teile = d.teile.map((t) => {
      if (t.smiles) return `<figure class="ar-ue-mol">${molSvg(t.smiles) || '<span class="ar-ue-frage">?</span>'}${kap(t.beschriftung)}</figure>`;
      if (t.frage) return '<span class="ar-ue-frage" title="Hier ist die Antwort gesucht">?</span>';
      if (t.pfeil !== undefined) return `<span class="ar-ue-pfeil"><span class="ar-ue-bed">${kiText(t.pfeil, true)}</span><span class="ar-ue-pf">⟶</span></span>`;
      return `<span class="ar-ue-op">${kiText(t.text, true)}</span>`;
    }).join("");
    return `<div class="ar-ue-schema">${teile}</div>`;
  }
  function darstellungHtml(liste) {
    const teile = (liste || []).map((d) => {
      switch (d.art) {
        case "molekuel": return `<figure class="ar-ue-abb"><div class="ar-ue-mol">${molSvg(d.smiles)}</div>${kap(d.beschriftung)}</figure>`;
        case "schema": return schemaHtml(d);
        case "reaktion": return `<figure class="ar-ue-abb"><div class="ar-ue-reak">${Formeln.element({ tex: d.gleichung, art: "chemie" })}</div>${kap(d.beschriftung)}</figure>`;
        case "diagramm": return `<figure class="ar-ue-abb"><div class="ar-ue-dia">${DokDiagramm.svg(d.cfg)}</div>${kap(d.cfg.titel)}</figure>`;
        case "tabelle": return tabelleHtml(d);
        case "punnett": return punnettHtml(d);
        case "weg": return wegHtml(d);
        case "sequenz": return sequenzHtml(d);
        default: return "";
      }
    }).filter(Boolean);
    return teile.length ? `<div class="ar-ue-darst">${teile.join("")}</div>` : "";
  }
  /* Beschreibung für die KI (Bewertung, Chat): was die Person sieht */
  function darstellungText(liste) {
    return (liste || []).map((d) => {
      switch (d.art) {
        case "molekuel": return `[Strukturformel, SMILES ${d.smiles}${d.beschriftung ? `, „${d.beschriftung}“` : ""}]`;
        case "schema": return `[Reaktionsschema: ${d.teile.map((t) => (t.smiles ? `SMILES ${t.smiles}` : t.frage ? "?" : t.pfeil !== undefined ? `Pfeil (${t.pfeil})` : t.text)).join(" ")}]`;
        case "reaktion": return `[Reaktionsgleichung: ${d.gleichung}]`;
        case "diagramm": return `[Diagramm (${d.cfg.art}) „${d.cfg.titel}“, x: ${d.cfg.xAchse || "-"}, y: ${d.cfg.yAchse || "-"}, Daten: ${d.cfg.daten.replace(/\n/g, " | ")}]`;
        case "tabelle": return `[Tabelle${d.titel ? ` „${d.titel}“` : ""}: ${[d.kopf, ...d.zeilen].filter((r) => r.length).map((r) => r.join(" ; ")).join(" | ")}]`;
        case "punnett": return `[Kreuzungsquadrat ${d.eltern1} × ${d.eltern2}${d.leer ? ", Felder leer" : ""}]`;
        case "weg": return `[Stoffwechselweg${d.titel ? ` „${d.titel}“` : ""}: ${d.stoffe.map((t, i) => t + (i < d.stoffe.length - 1 ? ` –${d.enzyme[i] || ""}→ ` : "")).join("")}]`;
        case "sequenz": return `[Sequenz ${d.typ}: ${d.text}]`;
        default: return "";
      }
    }).filter(Boolean).join(" ");
  }

  // ================================================================ Blöcke bauen
  const knopf = (a, attr, inhalt, titel, klasse = "") =>
    `<button type="button" class="ar-ki-k ${klasse}" data-a="${a}" ${attr} data-ki-knopf title="${esc(titel)}" aria-label="${esc(titel)}">${inhalt}</button>`;
  function notizHtml(kn, n) {
    return `<div class="ar-ki-notiz ar-ki-block" data-kn="${esc(kn)}" contenteditable="false"><div class="ar-ki-kopf"><span class="ar-ki-marke">✦ KI-Notiz${n.titel ? ` · ${esc(n.titel)}` : ""}</span>` +
      `<span class="ar-ki-knoepfe">${knopf("ar-lk-weg", `data-kn="${esc(kn)}"`, "×", "Notiz entfernen")}</span></div><div class="ar-ki-text">${kiText(n.text)}</div></div>`;
  }
  function aufgabeHtml(aid, a, hoehe) {
    const ad = `data-aid="${esc(aid)}"`;
    return `<div class="ar-aufgabe ar-ki-block" ${ad} contenteditable="false"><div class="ar-ki-kopf"><span class="ar-ki-marke"><span class="ar-afg-nr">Aufgabe</span> · ${a.punkte} ${a.punkte === 1 ? "Punkt" : "Punkte"}</span>` +
      `${a.fach ? `<span class="ar-afg-fach">${esc(a.fach)}</span>` : ""}` +
      `<span class="ar-afg-stand"></span><span class="ar-ki-knoepfe">${knopf("ar-lk-bewerten", ad, "✓ Bewerten", "Deine Lösung unter der Aufgabe von der KI bewerten lassen", "haupt")}` +
      `${knopf("ar-lk-loesung", ad, "Lösung", "Musterlösung zeigen oder verbergen")}${knopf("ar-lk-weg", ad, "×", "Aufgabe entfernen")}</span></div>` +
      `<div class="ar-ki-text">${kiText(a.text)}</div>${darstellungHtml(a.darstellungen)}</div>` +
      `<div class="ar-platz" ${ad} contenteditable="false" style="height:${hoehe}px"></div><p data-antwort="${esc(aid)}"><br></p>`;
  }
  function bewertungHtml(aid, a) {
    const v = a.versuche?.at(-1);
    const ad = `data-aid="${esc(aid)}"`;
    const kopf = v
      ? `<span class="ar-ki-marke">✦ Bewertung${a.versuche.length > 1 ? ` · Versuch ${a.versuche.length}` : ""}</span><b class="ar-bw-pkt">${fmt(v.punkte)} / ${fmt(v.von)} P.</b><span class="ar-bw-urteil">${esc(URTEIL[v.urteil] || v.urteil)}</span>`
      : `<span class="ar-ki-marke">✦ Musterlösung</span>`;
    const schritte = (v?.schritte || []).map((s) => `<li class="${s.ok ? "ok" : "falsch"}"><span class="ar-bw-z">${s.ok ? "✓" : "✗"}</span> ${kiText(s.schritt, true)}` +
      `${s.kommentar ? ` <span class="ar-bw-kom">– ${kiText(s.kommentar, true)}</span>` : ""}</li>`).join("");
    return `<div class="ar-bewertung ar-ki-block u-${esc(v?.urteil || "loesung")}" ${ad} contenteditable="false"><div class="ar-ki-kopf">${kopf}` +
      `<span class="ar-ki-knoepfe">${knopf("ar-lk-bw-weg", ad, "×", "Bewertung ausblenden (bleibt in der Liste unter „Üben“)")}</span></div>` +
      (v ? `${v.gelesen || v.gelesenSmiles ? `<div class="ar-bw-gelesen"><b>Die KI hat gelesen:</b> ${kiText(v.gelesen || "", true)}${v.gelesenSmiles && molSvg(v.gelesenSmiles) ? `<figure class="ar-ue-mol klein">${molSvg(v.gelesenSmiles)}<figcaption>so gelesen</figcaption></figure>` : ""}</div>` : ""}` +
        `${v.rueckmeldung ? `<div class="ar-ki-text">${kiText(v.rueckmeldung)}</div>` : ""}${schritte ? `<ul class="ar-bw-schritte">${schritte}</ul>` : ""}` +
        `${v.tipp ? `<p class="ar-bw-tipp"><b>Tipp:</b> ${kiText(v.tipp, true)}</p>` : ""}${v.nurText ? '<p class="ar-bw-hinweis">Bewertet wurde nur der getippte Text, nicht die Handschrift.</p>' : ""}` : "") +
      (a.loesung ? `<details class="ar-bw-loesung"${a.loesungOffen || !v ? " open" : ""}><summary data-ki-knopf>Musterlösung</summary><div class="ar-ki-text">${kiText(a.loesung)}</div>${darstellungHtml(a.loesungsdarstellungen)}</details>` : "") +
      `</div>`;
  }

  function vonHtml(html) { const t = document.createElement("template"); t.innerHTML = html; return [...t.content.children]; }
  /* Hinter einer Aufgabe gehören Feld, getippte Antwort und Bewertung dazu. */
  function gruppenEnde(el) {
    const id = el.dataset.aid || el.dataset.antwort;
    if (!id) return el;
    let z = el;
    while (z.nextElementSibling && (z.nextElementSibling.dataset.aid === id || z.nextElementSibling.dataset.antwort === id)) z = z.nextElementSibling;
    return z;
  }
  function zielVon(e, karte, nach) {
    const k = str(nach).toUpperCase().replace(/^\[|\]$/g, "");
    const id = karte.get(/^\d+$/.test(k) ? "B" + k : k);
    return id ? e.querySelector(`:scope > [data-b="${sel(id)}"]`) : null;
  }
  function einsetzen(e, nach, knoten) {
    if (nach?.classList.contains("ar-litverz")) nach = nach.previousElementSibling;
    if (nach && nach.parentElement === e) nach.after(...knoten);
    else { const lv = e.querySelector(":scope > .ar-litverz"); if (lv) lv.before(...knoten); else e.append(...knoten); }
    const letzt = knoten[knoten.length - 1];
    if (!letzt.nextElementSibling || letzt.nextElementSibling.classList.contains("ar-litverz")) letzt.after(Object.assign(document.createElement("p"), { innerHTML: "<br>" }));
  }

  function aktionenNormal(liste) {
    const r = [];
    for (const x of (Array.isArray(liste) ? liste : []).slice(0, MAX_AKTIONEN + 2)) {
      if (!x || typeof x !== "object") continue;
      const art = str(x.art || x.typ).toLowerCase();
      if (art === "notiz" && str(x.text)) r.push({ art, nach: str(x.nach), titel: kuerze(str(x.titel), 40), text: kuerze(str(x.text), 3000) });
      else if (art === "aufgabe" && str(x.text)) {
        const dz = darstellungenNormal(x.darstellungen), lz = darstellungenNormal(x.loesungsdarstellungen || x.loesungsdarstellung);
        r.push({ art, nach: str(x.nach), text: kuerze(str(x.text), 3000), loesung: kuerze(str(x.loesung), 6000),
          punkte: Math.max(1, Math.min(20, Math.round(zahl(x.punkte, 3)))), kriterien: (Array.isArray(x.kriterien) ? x.kriterien : []).map(str).filter(Boolean).slice(0, 8),
          fach: kuerze(str(x.fach), 40), platz: ["klein", "normal", "gross"].includes(str(x.platz)) ? str(x.platz) : "",
          darstellungen: dz.liste, loesungsdarstellungen: lz.liste, verworfen: dz.verworfen + lz.verworfen });
      } else if (art === "bewerten") { const n = parseInt(String(x.aufgabe ?? x.nr ?? "").replace(/\D/g, ""), 10); if (n > 0) r.push({ art, nr: n }); }
    }
    return r.slice(0, MAX_AKTIONEN);
  }

  /* Aktionen ins Dokument schreiben. standard: Element, hinter das ohne gültiges „nach“ eingefügt wird. */
  function anwenden(p, d, aktionen, karte, { standard = null, niveau = "mittel", thema = "" } = {}) {
    const e = ed();
    const erg = { kn: [], aid: [], nrBewerten: [], verworfen: 0 };
    if (!e) return erg;
    d.aufgaben ||= {};
    const letzt = new Map();
    for (const x of aktionen) {
      if (x.art === "bewerten") { erg.nrBewerten.push(x.nr); continue; }
      let ziel = zielVon(e, karte, x.nach) || (standard?.isConnected ? standard : null);
      const schluessel = ziel?.dataset.b || "";
      ziel = letzt.get(schluessel) || (ziel ? gruppenEnde(ziel) : null);
      let knoten;
      if (x.art === "notiz") {
        const kn = neueId("kn");
        knoten = vonHtml(notizHtml(kn, x));
        erg.kn.push(kn);
      } else {
        const aid = neueId("af");
        d.aufgaben[aid] = { text: x.text, loesung: x.loesung, punkte: x.punkte, kriterien: x.kriterien, niveau, thema, erstellt: jetzt(), versuche: [],
          fach: x.fach || "", platz: x.platz || "", darstellungen: x.darstellungen || [], loesungsdarstellungen: x.loesungsdarstellungen || [] };
        erg.verworfen += x.verworfen || 0;
        knoten = vonHtml(aufgabeHtml(aid, d.aufgaben[aid], hoeheVon(d.aufgaben[aid])));
        erg.aid.push(aid);
      }
      einsetzen(e, ziel, knoten);
      letzt.set(schluessel, gruppenEnde(knoten[knoten.length - 1]));
    }
    if (erg.kn.length || erg.aid.length) { c.geaendert(p, d, e); Formeln.neuSetzen(e); }
    return erg;
  }
  function entfernen(d, { kn = [], aid = [] }) {
    const e = ed();
    if (!e) return;
    for (const k of kn) e.querySelectorAll(`:scope > .ar-ki-notiz[data-kn="${sel(k)}"]`).forEach((x) => x.remove());
    for (const a of aid) {
      e.querySelectorAll(`:scope > [data-aid="${sel(a)}"]`).forEach((x) => x.remove());
      e.querySelectorAll(`:scope > [data-antwort="${sel(a)}"]`).forEach((x) => { if (!x.textContent.trim() && !x.querySelector("img,.ar-formel")) x.remove(); else x.removeAttribute("data-antwort"); });
      delete d.aufgaben?.[a];
    }
  }
  function zeigen(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ar-ki-blink");
    setTimeout(() => el.classList.remove("ar-ki-blink"), 1700);
  }
  const verworfenHinweis = (erg) => (erg.verworfen ? ` Bei ${erg.verworfen} Darstellung${erg.verworfen === 1 ? "" : "en"} konnte die App die Angaben der KI nicht zeichnen; sie fehlen.` : "");
  const zusammenfassung = (erg) => [erg.kn.length ? `${erg.kn.length} ${erg.kn.length === 1 ? "Notiz" : "Notizen"}` : "", erg.aid.length ? `${erg.aid.length} ${erg.aid.length === 1 ? "Aufgabe" : "Aufgaben"}` : ""].filter(Boolean).join(", ");

  // ================================================================ Nummern, Stand, Aufräumen
  function nummerieren(e) {
    e.querySelectorAll(":scope > .ar-aufgabe .ar-afg-nr").forEach((n, i) => { if (n.textContent !== `Aufgabe ${i + 1}`) n.textContent = `Aufgabe ${i + 1}`; });
  }
  function standSetzen(e, d, aid) {
    const st = e.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(aid)}"] .ar-afg-stand`);
    const v = d.aufgaben?.[aid]?.versuche?.at(-1);
    if (!st) return;
    const text = v ? `${fmt(v.punkte)} / ${fmt(v.von)} P.` : "";
    if (st.textContent !== text) st.textContent = text;
    st.className = `ar-afg-stand${v ? " u-" + v.urteil : ""}`;
  }
  function bewertungSetzen(e, d, aid) {
    const a = d.aufgaben?.[aid];
    const alt = e.querySelector(`:scope > .ar-bewertung[data-aid="${sel(aid)}"]`);
    if (!a || (!a.versuche?.length && !a.loesungOffen)) { alt?.remove(); return null; }
    const [neu] = vonHtml(bewertungHtml(aid, a));
    if (alt) alt.replaceWith(neu);
    else {
      const anker = e.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(aid)}"]`);
      einsetzen(e, anker ? gruppenEnde(anker) : null, [neu]);
    }
    return neu;
  }
  /* Beim Öffnen: Daten gelöschter Aufgaben entfernen, hängengebliebene Markierungen weg. */
  function oeffnen(p, d, e) {
    e.querySelectorAll(".ar-laeuft,.ar-ki-blink").forEach((x) => x.classList.remove("ar-laeuft", "ar-ki-blink"));
    if (!d.aufgaben) return false;
    const da = new Set([...e.querySelectorAll(":scope > .ar-aufgabe")].map((x) => x.dataset.aid));
    let weg = false;
    for (const aid of Object.keys(d.aufgaben)) if (!da.has(aid)) { delete d.aufgaben[aid]; weg = true; }
    return weg;
  }

  // ================================================================ Prompts
  const TUTOR = () => `${c.regeln()}\nIn diesem Modus bist du zusätzlich Tutor für das Biotechnologie-Studium: Mathematik, Chemie, Organische Chemie, Biochemie, Biologie, Genetik, Mikrobiologie, Molekularbiologie, Physik und Statistik.`;
  const FORMAT_FORMELN = `Formeln schreibst du in LaTeX zwischen $…$ (im Satz) oder $$…$$ (abgesetzt); in JSON-Strings verdoppelst du jeden Backslash (z. B. "$\\\\frac{a}{b}$").`;
  const AUFGABEN_REGELN = `Regeln für Aufgaben: eindeutig formuliert und mit Stift auf Papier in 5–15 Minuten lösbar; alle nötigen Angaben (Zahlen mit Einheiten) stehen im Aufgabentext; ` +
    `Zahlen so gewählt, dass man ohne Taschenrechner weit kommt; fachlich gesichert. "loesung" ist eine vollständige Musterlösung mit Rechenweg und Ergebnis. ` +
    `"punkte" 1–10; "kriterien" sagt, wofür es Punkte gibt (z. B. "Ansatz mit Michaelis-Menten-Gleichung (1 P.)"), die Summe passt zu "punkte". ` +
    `Die Person schreibt oder zeichnet die Lösung von Hand frei ins Dokument unter die Aufgabe (Strukturformeln, Tabellen und Skizzen sind also möglich). "platz": "klein", "normal" oder "gross" für den freien Platz unter der Aufgabe. ` +
    `Nutze fachtypische Aufgaben, nicht nur Rechnen: Strukturformeln zeichnen oder benennen, Reaktionen ausgleichen, Produkte vorhersagen, Kreuzungen, Stoffwechselwege ergänzen, Diagramme und Tabellen auswerten, kurz begründen.`;
  const CHAT_REGELN = `DU DARFST INS DOKUMENT SCHREIBEN (die Person hat das in der KI-Spalte erlaubt). Das Dokument steht oben in Blöcken [B1], [B2] ….
Wenn die Person darum bittet oder es eindeutig zu ihrer Frage passt (z. B. „schreib mir das als Notiz hin“, „stell mir Aufgaben dazu“, „bewerte Aufgabe 2“), handelst du; sonst antwortest du nur.
Dazu hängst du GANZ AM ENDE deiner Antwort genau einen Block in dieser Form an:
<<<AKTIONEN
{"aktionen":[{"art":"notiz","nach":"B3","titel":"Merke","text":"…"},{"art":"aufgabe","nach":"B5","text":"…","loesung":"…","punkte":4,"kriterien":["…"]},{"art":"bewerten","aufgabe":1}]}
AKTIONEN>>>
- "nach": Kennung des Blocks, hinter den eingefügt wird (hinter den Absatz, zu dem es gehört).
- notiz: kurz (1–4 Sätze oder eine kurze Liste), fachlich gesichert; "titel" z. B. Merke, Achtung, Beispiel, Eselsbrücke.
- aufgabe: Übungsaufgabe mit Musterlösung. Unter jede Aufgabe kommt freier Platz zum Schreiben mit dem Stift. Verrate die Musterlösung nicht im Antworttext.
- bewerten: lässt die handschriftliche Lösung der Aufgabe mit dieser Nummer bewerten (die Bewertung macht ein eigener Schritt mit Bild).
- Höchstens ${MAX_AKTIONEN} Aktionen. Im sichtbaren Text sagst du in einem Satz, was du eingefügt hast. Ohne Aktion lässt du den Block ganz weg.
${FORMAT_FORMELN}
${AUFGABEN_REGELN}
${DARSTELLUNGEN_REGELN}
Aufgaben dürfen außer text, loesung, punkte, kriterien auch "fach", "platz", "darstellungen" und "loesungsdarstellungen" enthalten.`;

  // ================================================================ Chat: Aktionsblock ausblenden und anwenden
  const START = "<<<AKTIONEN";
  /* Sichtbarer Teil einer (auch halb gestreamten) Antwort */
  function sichtbar(text) {
    const t = String(text || "");
    const i = t.indexOf(START);
    if (i >= 0) return t.slice(0, i).trimEnd();
    for (let n = Math.min(START.length - 1, t.length); n > 0; n--) if (START.startsWith(t.slice(-n))) return t.slice(0, -n).trimEnd();
    return t;
  }
  const schreibtGerade = (text) => String(text || "").includes(START);
  function zerlegen(text) {
    const t = String(text || "");
    const i = t.indexOf(START);
    if (i < 0) return { text: t, aktionen: [], fehlerhaft: false };
    const ende = t.indexOf("AKTIONEN>>>", i);
    const roh = t.slice(i + START.length, ende < 0 ? undefined : ende);
    const j = jsonLesen(roh);
    const aktionen = aktionenNormal(j?.aktionen || (Array.isArray(j) ? j : []));
    const rest = (t.slice(0, i) + (ende >= 0 ? t.slice(ende + 11) : "")).trim();
    return { text: rest, aktionen, fehlerhaft: !j };
  }
  /* Nach der Chat-Antwort: Aktionen ausführen und an der Nachricht vermerken. */
  async function chatAktionen(p, d, m, roh, karte) {
    const z = zerlegen(roh);
    m.text = z.text || (z.aktionen.length ? "Erledigt." : m.text);
    if (z.fehlerhaft) m.text += "\n\n*(Die KI wollte etwas ins Dokument schreiben, das Format war aber fehlerhaft. Bitte noch einmal fragen.)*";
    if (!z.aktionen.length) return [];
    const fo = fokus(ed(), bloecke(ed(), d));
    const erg = anwenden(p, d, z.aktionen, karte, { standard: fo?.letzt || null });
    if (erg.kn.length || erg.aid.length) {
      m.id ||= neueId("m");
      m.aktionen = { kn: erg.kn, aid: erg.aid, text: zusammenfassung(erg), rueck: false };
    }
    return erg.nrBewerten;
  }
  function aktionenHtml(m) {
    const a = m.aktionen;
    if (!a) return "";
    if (a.rueck) return `<div class="ar-ki-aktionen leise">↶ Einfügen rückgängig gemacht (${esc(a.text)})</div>`;
    return `<div class="ar-ki-aktionen"><span>✓ ${esc(a.text)} ins Dokument eingefügt</span>
      <button class="chip" data-a="ar-lk-zeigen" data-m="${esc(m.id)}">Zeigen</button><button class="chip" data-a="ar-lk-rueck" data-m="${esc(m.id)}">↶ Rückgängig</button></div>`;
  }

  // ================================================================ Aufgaben stellen, Notizen setzen
  async function frageMitStopp(p, d, text, arbeit, opts = {}) {
    const ctrl = new AbortController();
    S().laufend = ctrl;
    c.arbeit(arbeit);
    try { return await KI.frage(text, { ...opts, signal: ctrl.signal }); }
    finally { S().laufend = null; c.arbeit(null); }
  }
  async function stellen(p, d) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    if (S().laufend) { meldung("Die KI arbeitet gerade. Warte kurz oder stoppe sie."); return; }
    const e = ed();
    const bl = bloecke(e, d);
    const fo = fokus(e, bl);
    const thema = O.thema.trim();
    if (!bl.liste.length && !thema && O.fach === "auto") { meldung("Wähle ein Fach, schreib ein Thema ins Feld (z. B. „Aldolkondensation“) oder erst etwas ins Dokument.", "fehler"); return; }
    const n = Math.max(1, Math.min(5, parseInt(O.anzahl, 10) || 2));
    try {
      const antwort = await frageMitStopp(p, d, `${TUTOR()}\n\nDOKUMENT „${d.titel}“ in Blöcken:\n${bl.text || "(noch leer)"}\n\n${fokusText(fo)}\n` +
        `${thema ? `WUNSCH DER PERSON (Thema): ${kuerze(thema, 300)}\n` : ""}\nAUFGABE: Stelle ${n} Übungsaufgabe${n === 1 ? "" : "n"} (Niveau: ${O.niveau}) zum Bezug` +
        `${thema ? " und zum Wunsch" : ""}. ${fachRegeln(O.fach, O.art)}\nWenn der Text Rechnungen erlaubt, rechne mit; sonst Aufgaben, die das Verständnis mit einer kurzen Rechnung, Herleitung, Skizze oder Auswertung prüfen. ` +
        `Steigere die Schwierigkeit von der ersten zur letzten Aufgabe leicht und wechsle die Aufgabentypen ab.\n${AUFGABEN_REGELN}\n${DARSTELLUNGEN_REGELN}\n${FORMAT_FORMELN}\n` +
        `Antworte nur mit JSON: {"aufgaben":[{"nach":"B4","fach":"Organische Chemie","text":"Aufgabentext","darstellungen":[],"loesung":"Musterlösung","loesungsdarstellungen":[],"punkte":4,"platz":"normal","kriterien":["…"]}]}\n` +
        `"nach" ist die Kennung des Blocks, hinter den die Aufgabe gehört${fo ? ` (im Zweifel ${fo.bis})` : ""}.`,
      `Die KI stellt ${n} Aufgabe${n === 1 ? "" : "n"} …`);
      const j = jsonLesen(antwort);
      const akt = aktionenNormal((j?.aufgaben || []).map((x) => ({ ...x, art: "aufgabe" })));
      if (!akt.length) { meldung("Die KI hat keine Aufgaben im erwarteten Format geliefert. Bitte noch einmal.", "fehler"); return; }
      const erg = anwenden(p, d, akt, bl.karte, { standard: fo?.letzt || null, niveau: O.niveau, thema });
      meldung(`${zusammenfassung(erg)} eingefügt. Schreib die Lösung mit dem Stift unter die Aufgabe und tippe dann auf „Bewerten“.${verworfenHinweis(erg)}`);
      zeigen(ed()?.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(erg.aid[0])}"]`));
    } catch (f) {
      if (f.message !== "abgebrochen") meldung("Aufgaben stellen fehlgeschlagen: " + f.message, "fehler");
    } finally { c.kiNeu(); }
  }
  async function notizen(p, d) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    if (S().laufend) { meldung("Die KI arbeitet gerade. Warte kurz oder stoppe sie."); return; }
    const e = ed();
    const bl = bloecke(e, d);
    if (!bl.liste.length) { meldung("Das Dokument ist noch leer.", "fehler"); return; }
    const fo = fokus(e, bl);
    try {
      const antwort = await frageMitStopp(p, d, `${TUTOR()}\n\nDOKUMENT „${d.titel}“ in Blöcken:\n${bl.text}\n\n${fokusText(fo)}\n\n` +
        `AUFGABE: Setze 1 bis 3 kurze Lern-Notizen zum Bezug, jeweils hinter den Block, zu dem sie gehören: das Wichtigste zum Merken, eine Formel mit Bedeutung der Größen, ` +
        `ein typischer Fehler oder eine Eselsbrücke. Steht im Text etwas fachlich Falsches, setze dort eine Notiz mit Titel "Achtung" und erkläre es. ` +
        `Wiederhole nicht, was schon als KI-Notiz dasteht. Jede Notiz höchstens 60 Wörter.\n${FORMAT_FORMELN}\n` +
        `Antworte nur mit JSON: {"notizen":[{"nach":"B3","titel":"Merke","text":"…"}]}`, "Die KI schreibt Notizen …");
      const j = jsonLesen(antwort);
      const akt = aktionenNormal((j?.notizen || []).map((x) => ({ ...x, art: "notiz" }))).slice(0, 3);
      if (!akt.length) { meldung("Die KI hat keine Notizen im erwarteten Format geliefert. Bitte noch einmal.", "fehler"); return; }
      const erg = anwenden(p, d, akt, bl.karte, { standard: fo?.letzt || null });
      meldung(`${zusammenfassung(erg)} eingefügt.`);
      zeigen(ed()?.querySelector(`:scope > .ar-ki-notiz[data-kn="${sel(erg.kn[0])}"]`));
    } catch (f) {
      if (f.message !== "abgebrochen") meldung("Notizen fehlgeschlagen: " + f.message, "fehler");
    } finally { c.kiNeu(); }
  }

  // ================================================================ Bewerten
  function antwortText(e, aid) {
    return [...e.querySelectorAll(`:scope > [data-antwort="${sel(aid)}"]`)].map((x) => {
      const k = x.cloneNode(true);
      k.querySelectorAll(".ar-tinte-x").forEach((y) => y.remove());
      c.formelnErsetzen(k);
      return k.textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim();
    }).filter(Boolean).join("\n");
  }
  function gelesenSmilesPruefen(x) {
    const t = str(x);
    if (!t || t.length > 200) return "";
    try { Molekuel.ausSmiles(t); return t; } catch (_) { return ""; }
  }
  /* Erster Block hinter der Aufgabe, der den Lösungsbereich beendet: nächste Aufgabe oder Überschrift (null = Dokumentende) */
  function bereichEnde(blk) {
    for (let z = blk.nextElementSibling; z; z = z.nextElementSibling) if (z.classList.contains("ar-aufgabe") || /^H[1-3]$/.test(z.tagName)) return z;
    return null;
  }
  /* true = bewertet, false = nicht möglich, "abgebrochen" */
  async function bewerten(p, d, aid) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return false; }
    if (S().laufend) { meldung("Die KI arbeitet gerade. Warte kurz oder stoppe sie."); return false; }
    const e = ed(), a = d.aufgaben?.[aid];
    const blk = e?.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(aid)}"]`);
    if (!e || !blk) return false;
    if (!a) { meldung("Zu dieser Aufgabe fehlen die gespeicherten Angaben (Musterlösung). Lass dir eine neue stellen.", "fehler"); return false; }
    const nr = nrText(aid);
    const feld = e.querySelector(`:scope > .ar-schreibfeld[data-aid="${sel(aid)}"]`);      // ältere Dokumente haben noch ein Karofeld
    const ende = bereichEnde(blk);
    let bild = null, weit = false;
    const getippt = antwortText(e, aid);
    if (feld) bild = await Tinte.alsBild(feld);
    else {
      bild = await Tinte.alsBildBereich(blk, ende);                  // Handschrift unter der Aufgabe bis zur nächsten Aufgabe oder Überschrift
      if (!bild && !getippt) { bild = await Tinte.alsBildBereich(blk, null, true); weit = !!bild; }   // sonst alles Geschriebene: die KI sucht die Lösung selbst
    }
    if (!bild && !getippt) { meldung(`Noch keine Lösung zu ${nr}: schreib sie mit dem Stift unter die Aufgabe (oder tippe sie darunter).`, "fehler"); return false; }
    const bilder = bild && (await KI.kannBilder());
    if (bild && !bilder) {
      if (!getippt) { meldung("Diese Ansicht kann der KI keine Bilder schicken, darum kann sie die Handschrift nicht lesen. Tippe die Lösung unter die Aufgabe, dann bewertet die KI den Text.", "fehler"); return false; }
      meldung("Diese Ansicht kann der KI keine Bilder schicken; bewertet wird nur der getippte Text.");
    }
    const vorher = a.versuche?.at(-1);
    const prompt = `${TUTOR()}\n\nDu bewertest die Lösung einer Übungsaufgabe. ` +
      (bilder ? (feld ? `Das Bild zeigt das Karofeld, in das die Person ihre Lösung mit dem Stift geschrieben hat (Handschrift, ${bild.anzahl} Striche). `
        : weit ? `Das Bild zeigt ALLE Handschrift im Dokument (${bild.anzahl} Striche), weil unter dieser Aufgabe nichts steht. Finde selbst den Teil, der zu dieser Aufgabe gehört (Aufgabennummer, Fachbegriffe, Bezug zum Aufgabentext); die übrige Schrift gehört zu anderen Aufgaben oder Notizen. Findest du nichts dazu, urteile "leer". ` +
          `Die Aufgaben im Dokument: ${[...e.querySelectorAll(":scope > .ar-aufgabe")].map((x, i) => `Aufgabe ${i + 1}: ${kuerze(x.querySelector(".ar-ki-text")?.textContent.replace(/\s+/g, " ").trim() || "", 90)}`).join(" | ")}. Diese hier ist ${nr}. `
        : `Das Bild zeigt die Handschrift der Person unter der Aufgabe (${bild.anzahl} Striche); sie steht frei im Dokument, ohne Rahmen. Erkenne selbst, was davon die Lösung ist und was nur Randnotiz. `) : "") +
      (getippt ? `Getippt hat sie dazu: „${kuerze(getippt, 3000)}“. ` : "") +
      `\n\n${a.fach ? `FACH: ${a.fach}.\n` : ""}AUFGABE (${a.punkte} Punkte):\n${a.text}${a.darstellungen?.length ? `\nDARSTELLUNG ZUR AUFGABE (die Person sieht sie als Bild): ${darstellungText(a.darstellungen)}` : ""}\n\n` +
      `MUSTERLÖSUNG (nur für dich):\n${a.loesung || "(keine gespeichert: rechne selbst)"}${a.loesungsdarstellungen?.length ? `\nMuster-Darstellung: ${darstellungText(a.loesungsdarstellungen)}` : ""}\n\n` +
      `BEWERTUNGSKRITERIEN:\n${a.kriterien?.length ? a.kriterien.map((k) => "- " + k).join("\n") : "- Ansatz, Rechenweg und Ergebnis angemessen gewichten"}\n\n` +
      (vorher ? `FRÜHERER VERSUCH: ${fmt(vorher.punkte)}/${fmt(vorher.von)} Punkte; damals gelesen: „${kuerze(vorher.gelesen || "", 400)}“.\n\n` : "") +
      `VORGEHEN:\n1. Lies zuerst genau ab, was dasteht, Zeile für Zeile; Formeln als LaTeX in $…$. Durchgestrichenes zählt nicht.\n` +
      `2. Was du nicht sicher lesen kannst, schreibst du als [unleserlich], statt zu raten. Ist die Lösung im Ganzen nicht lesbar: "urteil":"unleserlich", 0 Punkte.\n` +
      `3. Prüfe jeden Schritt. Ein anderer richtiger Lösungsweg zählt voll. Folgefehler: Ein Fehler kostet nur einmal; richtig weitergerechnet gibt Punkte.\n` +
      `4. Punkte nach den Kriterien, halbe Punkte erlaubt. Sei fair und genau, nicht großzügig.\n` +
      `5. Verrate in "tipp" nicht die Lösung, sondern gib einen Denkanstoß.\n` +
      `6. Zeichnungen: Strukturformeln dürfen als Skelettformel gezeichnet sein (C und H an C weggelassen). Prüfe Atome, Bindungsordnungen, Ladungen, Verknüpfung und, wo gefragt, Stereochemie. ` +
      `Ist die Lösung eine einzelne Struktur, die du sicher lesen kannst, gib sie zusätzlich als "gelesen_smiles" an (SMILES ohne Stereo), sonst lass das Feld leer. ` +
      `Bei Reaktionsgleichungen zähle Atome und Ladungen beider Seiten nach. Bei Tabellen, Kreuzungsquadraten und Stoffwechselwegen prüfe jedes Feld einzeln.\n${FORMAT_FORMELN}\n` +
      `Antworte nur mit JSON: {"gelesen":"was in der Lösung steht","punkte":3,"von":${a.punkte},"urteil":"richtig|teilweise|falsch|unleserlich|leer",` +
      `"gelesen_smiles":"","rueckmeldung":"2–4 Sätze, konkret und ermutigend","schritte":[{"schritt":"was die Person gemacht hat","ok":true,"kommentar":"kurz"}],"tipp":"ein Denkanstoß"}`;
    blk.classList.add("ar-laeuft");
    standSetzen(e, d, aid);
    const st = blk.querySelector(".ar-afg-stand");
    if (st) st.textContent = "wird bewertet …";
    let neu = null;
    try {
      const antwort = await frageMitStopp(p, d, prompt, `Die KI liest und bewertet ${nr} …`, { modelTier: "complex", images: bilder ? [bild.blob] : undefined });
      const j = jsonLesen(antwort);
      if (!j) throw new Error("Die KI hat nicht im erwarteten Format geantwortet.");
      const urteil = Object.keys(URTEIL).includes(str(j.urteil).toLowerCase()) ? str(j.urteil).toLowerCase() : "teilweise";
      const v = { zeit: jetzt(), von: a.punkte, punkte: Math.max(0, Math.min(a.punkte, Math.round(zahl(j.punkte, 0) * 2) / 2)), urteil,
        gelesen: kuerze(str(j.gelesen), 2000), gelesenSmiles: gelesenSmilesPruefen(j.gelesen_smiles), rueckmeldung: kuerze(str(j.rueckmeldung), 2000), tipp: kuerze(str(j.tipp), 600),
        schritte: (Array.isArray(j.schritte) ? j.schritte : []).filter((s) => s && str(s.schritt)).slice(0, 10)
          .map((s) => ({ schritt: kuerze(str(s.schritt), 400), ok: s.ok === true || s.ok === "true", kommentar: kuerze(str(s.kommentar), 400) })),
        nurText: !bilder, striche: bild?.anzahl || 0 };
      (a.versuche ||= []).push(v);
      a.versuche = a.versuche.slice(-8);
      neu = v;
      return true;
    } catch (f) {
      if (f.message === "abgebrochen") return "abgebrochen";
      meldung(`Bewertung von ${nr} fehlgeschlagen: ${f.message}`, "fehler");
      return false;
    } finally {
      const e2 = ed();
      if (e2) {
        e2.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(aid)}"]`)?.classList.remove("ar-laeuft");
        standSetzen(e2, d, aid);
        const bw = bewertungSetzen(e2, d, aid);
        Formeln.neuSetzen(e2);
        c.geaendert(p, d, e2);
        if (bw && neu) { zeigen(bw); meldung(`${nr}: ${fmt(neu.punkte)} von ${fmt(neu.von)} Punkten (${URTEIL[neu.urteil]}).`); }
      }
      c.kiNeu();
    }
  }
  async function alleBewerten(p, d) {
    const e = ed();
    const offen = [...e.querySelectorAll(":scope > .ar-aufgabe")].map((x) => x.dataset.aid).filter((aid) => d.aufgaben?.[aid] && !d.aufgaben[aid].versuche?.length);
    if (!offen.length) { meldung("Keine offenen Aufgaben: Alle sind schon bewertet."); return; }
    let n = 0;
    for (const aid of offen) {
      const blk = ed()?.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(aid)}"]`);
      const feld = ed()?.querySelector(`:scope > .ar-schreibfeld[data-aid="${sel(aid)}"]`);
      if (!blk || !(feld ? Tinte.hatTinte(feld) : Tinte.hatBereich(blk, bereichEnde(blk)) || antwortText(ed(), aid))) continue;   // Aufgaben ohne Lösung überspringen
      const r = await bewerten(p, d, aid);
      if (r === "abgebrochen") break;
      if (r === true) n++;
    }
    if (!n) meldung("Unter den offenen Aufgaben steht noch keine Lösung.");
  }

  // ================================================================ Reiter „Üben“ in der KI-Spalte
  function ueberHtml(p, d, wurzel) {
    const s = S();
    const auf = [...wurzel.querySelectorAll(":scope > .ar-aufgabe")];
    const zeile = (el, i) => {
      const aid = el.dataset.aid, a = d.aufgaben?.[aid], v = a?.versuche?.at(-1);
      const txt = el.querySelector(".ar-ki-text")?.textContent.replace(/\s+/g, " ").trim() || "";
      return `<div class="ar-ue-zeile"><div class="ar-ue-kopf"><b>Aufgabe ${i + 1}${a?.fach ? ` · ${esc(a.fach)}` : ""}</b><span class="marke ${v ? (v.urteil === "richtig" ? "dna" : v.urteil === "teilweise" ? "warn" : "rot") : ""}">${v ? `${fmt(v.punkte)} / ${fmt(v.von)} P.` : "offen"}</span></div>
        <p class="leise klein">${esc(kuerze(txt, 110))}</p>
        <div class="chips" style="padding:0"><button class="chip" data-a="ar-lk-zeige" data-aid="${esc(aid)}">Zeigen</button>
          <button class="chip" data-a="ar-lk-bewerten" data-aid="${esc(aid)}" ${s.laufend ? "disabled" : ""}>✓ Bewerten</button>
          <button class="chip" data-a="ar-lk-loesung" data-aid="${esc(aid)}">Lösung</button></div></div>`;
    };
    const summe = auf.reduce((x, el) => { const v = d.aufgaben?.[el.dataset.aid]?.versuche?.at(-1); return v ? [x[0] + v.punkte, x[1] + v.von] : x; }, [0, 0]);
    const wahl = (k, werte) => `<select class="feld ar-klein" data-a="ar-ue-opt" data-k="${k}" aria-label="${{ anzahl: "Anzahl", niveau: "Niveau", fach: "Fach", art: "Aufgabenart" }[k] || k}">${werte.map(([v, t]) => `<option value="${v}" ${O[k] === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
    return `<div class="ar-ueben">
      <div class="ar-ue-block"><h3 class="abschnitt">Übungsaufgaben</h3>
        <div class="ar-ue-reihe">${wahl("fach", Object.entries(FAECHER).map(([k, f]) => [k, f.n]))}${wahl("art", Object.entries(ARTEN).map(([k, f]) => [k, f.n]))}</div>
        <input class="feld" data-a="ar-ue-opt" data-k="thema" value="${esc(O.thema)}" placeholder="Thema (optional), z. B. Aldolkondensation, pH-Wert, Michaelis-Menten, dihybride Kreuzung" aria-label="Thema der Aufgaben">
        <div class="ar-ue-reihe">${wahl("anzahl", [["1", "1 Aufgabe"], ["2", "2 Aufgaben"], ["3", "3 Aufgaben"], ["4", "4 Aufgaben"], ["5", "5 Aufgaben"]])}
          ${wahl("niveau", [["leicht", "leicht"], ["mittel", "mittel"], ["schwer", "schwer"]])}</div>
        <div class="ar-knoepfe"><button class="knopf haupt" data-a="ar-lk-stellen" ${s.laufend ? "disabled" : ""}>✎ Aufgaben stellen</button>
          <button class="knopf" data-a="ar-lk-notizen" ${s.laufend ? "disabled" : ""} title="Die KI setzt 1–3 Merke-Notizen neben die Absätze">✦ Notizen zum Abschnitt</button></div>
        <p class="leise klein">Bezug ist die Markierung bzw. der Abschnitt am Cursor, sonst das ganze Dokument. Chemie, Biologie und Co. bekommen bei Bedarf Strukturformeln, Reaktionsschemata, Diagramme, Tabellen, Kreuzungsquadrate oder Stoffwechselwege. Unter jede Aufgabe kommt freier Platz: Lösung (auch Zeichnungen) mit dem Stift darunter schreiben, dann „Bewerten“; die KI erkennt selbst, was die Lösung ist.</p></div>
      ${s.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div><span>${esc(s.arbeit)}</span><button class="knopf mini" data-a="ar-stopp">${c.ICON.stopp} Stopp</button></div>` : ""}
      <div class="ar-ue-block"><h3 class="abschnitt">Aufgaben im Dokument (${auf.length})${summe[1] ? ` · ${fmt(summe[0])} / ${fmt(summe[1])} P.` : ""}</h3>
        ${auf.length ? auf.map(zeile).join("") + `<button class="knopf" data-a="ar-lk-alle" ${s.laufend ? "disabled" : ""}>Alle offenen bewerten</button>` : '<p class="leise klein">Noch keine. Oben stellen lassen oder im Reiter „Fragen“ darum bitten.</p>'}
        <p class="leise klein">Die KI liest deine Handschrift aus einem Bild. Unter „Die KI hat gelesen“ siehst du, ob sie richtig gelesen hat; wenn nicht, schreib deutlicher und bewerte noch einmal.</p></div>
    </div>`;
  }

  // ================================================================ Bedienung
  async function klick(a, el, p, d) {
    if (!a.startsWith("ar-lk-") || !p || !d) return false;
    const e = ed();
    const aid = el.dataset.aid;
    switch (a) {
      case "ar-lk-stellen": await stellen(p, d); return true;
      case "ar-lk-notizen": await notizen(p, d); return true;
      case "ar-lk-alle": await alleBewerten(p, d); return true;
      case "ar-lk-bewerten": if (aid) await bewerten(p, d, aid); return true;
      case "ar-lk-zeige": zeigen(e?.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(aid)}"]`)); return true;
      case "ar-lk-loesung": {
        const x = d.aufgaben?.[aid];
        if (!x || !e) { meldung("Zu dieser Aufgabe ist keine Musterlösung gespeichert.", "fehler"); return true; }
        if (!x.loesungOffen && !x.versuche?.length && !(await bestaetigen("Musterlösung zeigen?", "Am meisten lernst du, wenn du es erst selbst versuchst und die KI dann bewertet. Trotzdem zeigen?", "Zeigen"))) return true;
        x.loesungOffen = !x.loesungOffen;
        const bw = bewertungSetzen(e, d, aid);
        Formeln.neuSetzen(e);
        c.geaendert(p, d, e);
        if (bw && x.loesungOffen) zeigen(bw);
        c.kiNeu();
        return true;
      }
      case "ar-lk-bw-weg": {
        const x = d.aufgaben?.[aid];
        if (x) x.loesungOffen = false;
        e?.querySelector(`:scope > .ar-bewertung[data-aid="${sel(aid)}"]`)?.remove();
        c.geaendert(p, d, e);
        return true;
      }
      case "ar-lk-weg": {
        if (el.dataset.kn) { entfernen(d, { kn: [el.dataset.kn] }); c.geaendert(p, d, e); return true; }
        if (!aid) return true;
        const x = d.aufgaben?.[aid];
        if ((x?.versuche?.length || Tinte.hatTinte(e.querySelector(`:scope > .ar-schreibfeld[data-aid="${sel(aid)}"]`))) &&
          !(await bestaetigen("Aufgabe entfernen?", "Die Aufgabe wird mit Bewertung entfernt. Deine Handschrift im Dokument bleibt.", "Entfernen"))) return true;
        entfernen(d, { aid: [aid] });
        c.geaendert(p, d, e);
        c.kiNeu();
        return true;
      }
      case "ar-lk-zeigen": case "ar-lk-rueck": {
        const m = d.chat.find((x) => x.id === el.dataset.m);
        if (!m?.aktionen || !e) return true;
        if (a === "ar-lk-zeigen") {
          const ziel = m.aktionen.kn.map((k) => e.querySelector(`:scope > .ar-ki-notiz[data-kn="${sel(k)}"]`)).concat(m.aktionen.aid.map((k) => e.querySelector(`:scope > .ar-aufgabe[data-aid="${sel(k)}"]`))).find(Boolean);
          if (ziel) zeigen(ziel); else meldung("Die eingefügten Stellen sind nicht mehr im Dokument.");
          return true;
        }
        entfernen(d, m.aktionen);
        m.aktionen.rueck = true;
        c.geaendert(p, d, e);
        c.kiNeu();
        return true;
      }
      default: return false;
    }
  }
  function eingabe(el) {
    if (el.dataset?.a !== "ar-ue-opt") return false;
    O[el.dataset.k] = el.value;
    return true;
  }

  return { kiText, jsonLesen, jsonReparieren, bloecke, CHAT_REGELN, sichtbar, schreibtGerade, zerlegen, chatAktionen, aktionenHtml,
    ueberHtml, klick, eingabe, nummerieren, oeffnen, bewerten, nrZuAid: (n) => ed()?.querySelectorAll(":scope > .ar-aufgabe")[n - 1]?.dataset.aid,
    intern: { O, FAECHER, darstellungenNormal, darstellungHtml, darstellungText, gameten, zygote, aktionenNormal, anwenden, entfernen, bewertungHtml, fokus } };
};
