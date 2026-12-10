/* BioLabor – KI-Notizen im Dokument (Projekte, Editor).
 * Ist in der KI-Spalte „KI schreibt ins Dokument“ an (je Dokument, d.kiSchreibt), darf die KI Notizen direkt in den Text setzen
 * (div.ar-ki-notiz). Die früheren Übungsaufgaben sind entfernt; oeffnen() räumt ihre Reste in alten Dokumenten auf, Handschrift bleibt.
 * Notizen sind oberste Kinder von #ar-seite, nicht bearbeitbar, und zählen nicht zu Wortzahl und Prüfung.
 * Im Fragen-Chat hängt die KI ihre Aktionen als <<<AKTIONEN {json} AKTIONEN>>> an die Antwort an; der Block wird nicht angezeigt. */
"use strict";
window.LernKiModul = function (c) {
  const { KI, $, esc, md, meldung, bestaetigen, jetzt, kuerze, neueId, Formeln, Tinte } = c;

  const MAX_AKTIONEN = 6;

  const S = () => c.zustand();                                     // gemeinsamer Zustand mit arbeiten.js (laufend, arbeit, bereich)
  const ed = () => $("#ar-seite");
  const sel = (x) => CSS.escape(String(x));
  const str = (x) => (x == null ? "" : String(x)).trim();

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
    if (cl.contains("ar-schreibfeld")) return "(Schreibfeld für Handschrift)";
    if (cl.contains("ar-litverz")) return "(Literaturverzeichnis)";
    if (cl.contains("ar-ivz")) return "(Inhaltsverzeichnis)";
    const k = el.cloneNode(true);
    k.querySelectorAll("button,.ar-tinte-x").forEach((x) => x.remove());
    c.formelnErsetzen(k);
    let t = k.textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim();
    if (cl.contains("ar-ki-notiz")) return `(KI-Notiz) ${t.replace(/^✦ KI-Notiz( · )?/, "")}`;
    if (/^H[1-3]$/.test(el.tagName)) return t ? `(Überschrift ${el.tagName}) ${t}` : "";
    return t;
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

  // ================================================================ Blöcke bauen
  const knopf = (a, attr, inhalt, titel, klasse = "") =>
    `<button type="button" class="ar-ki-k ${klasse}" data-a="${a}" ${attr} data-ki-knopf title="${esc(titel)}" aria-label="${esc(titel)}">${inhalt}</button>`;
  function notizHtml(kn, n) {
    return `<div class="ar-ki-notiz ar-ki-block" data-kn="${esc(kn)}" contenteditable="false"><div class="ar-ki-kopf"><span class="ar-ki-marke">✦ KI-Notiz${n.titel ? ` · ${esc(n.titel)}` : ""}</span>` +
      `<span class="ar-ki-knoepfe">${knopf("ar-lk-weg", `data-kn="${esc(kn)}"`, "×", "Notiz entfernen")}</span></div><div class="ar-ki-text">${kiText(n.text)}</div></div>`;
  }
  function vonHtml(html) { const t = document.createElement("template"); t.innerHTML = html; return [...t.content.children]; }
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
    }
    return r.slice(0, MAX_AKTIONEN);
  }

  /* Aktionen ins Dokument schreiben. standard: Element, hinter das ohne gültiges „nach“ eingefügt wird. */
  function anwenden(p, d, aktionen, karte, { standard = null } = {}) {
    const e = ed();
    const erg = { kn: [] };
    if (!e) return erg;
    const letzt = new Map();
    for (const x of aktionen) {
      let ziel = zielVon(e, karte, x.nach) || (standard?.isConnected ? standard : null);
      const schluessel = ziel?.dataset.b || "";
      ziel = letzt.get(schluessel) || ziel;
      const kn = neueId("kn");
      const knoten = vonHtml(notizHtml(kn, x));
      erg.kn.push(kn);
      einsetzen(e, ziel, knoten);
      letzt.set(schluessel, knoten[knoten.length - 1]);
    }
    if (erg.kn.length) { c.geaendert(p, d, e); Formeln.neuSetzen(e); }
    return erg;
  }
  function entfernen(d, { kn = [] }) {
    const e = ed();
    if (!e) return;
    for (const k of kn) e.querySelectorAll(`:scope > .ar-ki-notiz[data-kn="${sel(k)}"]`).forEach((x) => x.remove());
  }
  function zeigen(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ar-ki-blink");
    setTimeout(() => el.classList.remove("ar-ki-blink"), 1700);
  }
  const zusammenfassung = (erg) => `${erg.kn.length} ${erg.kn.length === 1 ? "Notiz" : "Notizen"}`;

  // ================================================================ Aufräumen
  /* Beim Öffnen: Reste der früheren Übungsaufgaben entfernen (Aufgaben, Bewertungen, freier Platz); Handschrift bleibt. */
  function oeffnen(p, d, e) {
    e.querySelectorAll(".ar-laeuft,.ar-ki-blink").forEach((x) => x.classList.remove("ar-laeuft", "ar-ki-blink"));
    let weg = !!d.aufgaben;
    delete d.aufgaben;
    e.querySelectorAll(":scope > .ar-aufgabe, :scope > .ar-bewertung, :scope > .ar-platz").forEach((x) => { x.remove(); weg = true; });
    e.querySelectorAll(":scope > [data-aid]").forEach((x) => { x.removeAttribute("data-aid"); weg = true; });
    e.querySelectorAll(":scope > [data-antwort]").forEach((x) => { x.removeAttribute("data-antwort"); weg = true; });
    return weg;
  }

  // ================================================================ Prompts
  const TUTOR = () => `${c.regeln()}\nIn diesem Modus bist du zusätzlich Tutor für Mathematik und naturwissenschaftliches Rechnen (Biotechnologie-Studium).`;
  const FORMAT_FORMELN = `Formeln schreibst du in LaTeX zwischen $…$ (im Satz) oder $$…$$ (abgesetzt); in JSON-Strings verdoppelst du jeden Backslash (z. B. "$\\\\frac{a}{b}$").`;
  const CHAT_REGELN = `DU DARFST INS DOKUMENT SCHREIBEN (die Person hat das in der KI-Spalte erlaubt). Das Dokument steht oben in Blöcken [B1], [B2] ….
Wenn die Person darum bittet oder es eindeutig zu ihrer Frage passt (z. B. „schreib mir das als Notiz hin“), handelst du; sonst antwortest du nur.
Dazu hängst du GANZ AM ENDE deiner Antwort genau einen Block in dieser Form an:
<<<AKTIONEN
{"aktionen":[{"art":"notiz","nach":"B3","titel":"Merke","text":"…"}]}
AKTIONEN>>>
- "nach": Kennung des Blocks, hinter den eingefügt wird (hinter den Absatz, zu dem es gehört).
- notiz: kurz (1–4 Sätze oder eine kurze Liste), fachlich gesichert; "titel" z. B. Merke, Achtung, Beispiel, Eselsbrücke.
- Höchstens ${MAX_AKTIONEN} Aktionen. Im sichtbaren Text sagst du in einem Satz, was du eingefügt hast. Ohne Aktion lässt du den Block ganz weg.
${FORMAT_FORMELN}`;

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
    if (!z.aktionen.length) return;
    const fo = fokus(ed(), bloecke(ed(), d));
    const erg = anwenden(p, d, z.aktionen, karte, { standard: fo?.letzt || null });
    if (erg.kn.length) {
      m.id ||= neueId("m");
      m.aktionen = { kn: erg.kn, text: zusammenfassung(erg), rueck: false };
    }
  }
  function aktionenHtml(m) {
    const a = m.aktionen;
    if (!a) return "";
    if (a.rueck) return `<div class="ar-ki-aktionen leise">↶ Einfügen rückgängig gemacht (${esc(a.text)})</div>`;
    return `<div class="ar-ki-aktionen"><span>✓ ${esc(a.text)} ins Dokument eingefügt</span>
      <button class="chip" data-a="ar-lk-zeigen" data-m="${esc(m.id)}">Zeigen</button><button class="chip" data-a="ar-lk-rueck" data-m="${esc(m.id)}">↶ Rückgängig</button></div>`;
  }

  // ================================================================ Notizen setzen
  async function frageMitStopp(p, d, text, arbeit, opts = {}) {
    const ctrl = new AbortController();
    S().laufend = ctrl;
    c.arbeit(arbeit);
    try { return await KI.frage(text, { ...opts, signal: ctrl.signal }); }
    finally { S().laufend = null; c.arbeit(null); }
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

  // ================================================================ Reiter „Notizen“ in der KI-Spalte
  function ueberHtml(p, d, wurzel) {
    const s = S();
    const n = wurzel.querySelectorAll(":scope > .ar-ki-notiz").length;
    return `<div class="ar-ueben">
      <div class="ar-ue-block"><h3 class="abschnitt">KI-Notizen</h3>
        <div class="ar-knoepfe"><button class="knopf haupt" data-a="ar-lk-notizen" ${s.laufend ? "disabled" : ""} title="Die KI setzt 1–3 Merke-Notizen neben die Absätze">✦ Notizen zum Abschnitt</button></div>
        <p class="leise klein">Bezug ist die Markierung bzw. der Abschnitt am Cursor, sonst das ganze Dokument. ${n ? `Im Dokument stehen ${n} KI-Notiz${n === 1 ? "" : "en"}.` : "Noch keine Notizen im Dokument."}</p></div>
      ${s.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div><span>${esc(s.arbeit)}</span><button class="knopf mini" data-a="ar-stopp">${c.ICON.stopp} Stopp</button></div>` : ""}
    </div>`;
  }

  // ================================================================ Bedienung
  async function klick(a, el, p, d) {
    if (!a.startsWith("ar-lk-") || !p || !d) return false;
    const e = ed();
    switch (a) {
      case "ar-lk-notizen": await notizen(p, d); return true;
      case "ar-lk-weg": {
        if (el.dataset.kn) { entfernen(d, { kn: [el.dataset.kn] }); c.geaendert(p, d, e); }
        return true;
      }
      case "ar-lk-zeigen": case "ar-lk-rueck": {
        const m = d.chat.find((x) => x.id === el.dataset.m);
        if (!m?.aktionen || !e) return true;
        if (a === "ar-lk-zeigen") {
          const ziel = m.aktionen.kn.map((k) => e.querySelector(`:scope > .ar-ki-notiz[data-kn="${sel(k)}"]`)).find(Boolean);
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
  function eingabe() { return false; }

  return { kiText, jsonLesen, jsonReparieren, bloecke, CHAT_REGELN, sichtbar, schreibtGerade, zerlegen, chatAktionen, aktionenHtml,
    ueberHtml, klick, eingabe, oeffnen,
    intern: { aktionenNormal, anwenden, entfernen, fokus } };
};
