/* BioLabor – Literatursuche.
 * Sucht in Europe PMC (enthält PubMed, PMC und Preprints wie bioRxiv/medRxiv), zeigt Abstracts,
 * lässt die KI Treffer einordnen und führt eine Merkliste mit Notizen und BibTeX-Export.
 * Die Suche braucht Internet und läuft deshalb nur in der installierten App (curl-Brücke in app.js).
 * Gespeichert wird in Dokumente/BioLabor/literatur/merkliste.json. */
"use strict";
window.LiteraturModul = function (c) {
  const { Z, Ablage, KI, Netz, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, seit, ICON } = c;

  const BASIS = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
  const PRO_SEITE = 25;
  const S = { suche: "", treffer: [], gesamt: 0, seite: 1, laeuft: false, fehler: "", gesucht: "",
    cursor: "*", filter: { vonJahr: "", bisJahr: "", nurOA: false, sortierung: "relevanz", ohnePreprints: false },
    offen: new Set(), merkliste: [], geladen: false, zusammenfassung: null, arbeit: null };

  const speichern = () => Ablage.schreibenJSON("literatur/merkliste.json", { eintraege: S.merkliste })
    .catch((e) => meldung("Merkliste konnte nicht gespeichert werden: " + e.message, "fehler"));

  async function laden() {
    const d = await Ablage.lesenJSON("literatur/merkliste.json");
    if (d?.eintraege) S.merkliste = d.eintraege;
    S.geladen = true;
  }

  // ================================================================ Suche
  function anfrage(text, cursor) {
    const f = S.filter;
    const teile = [`(${text.trim()})`];
    if (f.vonJahr || f.bisJahr) {
      const von = f.vonJahr || "1800", bis = f.bisJahr || String(new Date().getFullYear());
      teile.push(`(FIRST_PDATE:[${von}-01-01 TO ${bis}-12-31])`);
    }
    if (f.nurOA) teile.push("(OPEN_ACCESS:y)");
    if (f.ohnePreprints) teile.push('NOT (SRC:"PPR")');
    const sortierung = { relevanz: "", neu: "P_PDATE_D desc", zitiert: "CITED desc" }[f.sortierung] || "";
    const p = new URLSearchParams({ query: teile.join(" AND "), format: "json", resultType: "core",
      pageSize: String(PRO_SEITE), cursorMark: cursor || "*", synonym: "true" });
    if (sortierung) p.set("sort", sortierung);
    return `${BASIS}?${p.toString()}`;
  }

  /* Europe PMC liefert viele Felder optional. Deshalb wird alles einzeln abgesichert gelesen. */
  function eintragAus(r) {
    const jahr = String(r.pubYear || (r.firstPublicationDate || "").slice(0, 4) || "");
    const quelle = String(r.source || "");
    return {
      id: `${quelle}:${r.id || r.pmid || r.doi || neueId("lit")}`,
      pmid: r.pmid ? String(r.pmid) : "", pmcid: r.pmcid ? String(r.pmcid) : "", doi: r.doi ? String(r.doi) : "",
      titel: String(r.title || "(ohne Titel)").replace(/\s+/g, " ").replace(/\.$/, ""),
      autoren: String(r.authorString || "").replace(/\s+/g, " "),
      journal: String(r.journalTitle || r.bookOrReportDetails?.publisher || (quelle === "PPR" ? "Preprint" : "")),
      jahr, zitate: Number(r.citedByCount || 0),
      abstract: String(r.abstractText || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      oa: r.isOpenAccess === "Y", preprint: quelle === "PPR", typ: String(r.pubType || ""),
    };
  }

  async function suchen(text, seite = 1) {
    if (!text.trim()) return;
    if (!Netz?.kann()) {
      S.fehler = "Die Suche braucht Internet. In der installierten App geht sie, im Browser nicht.";
      c.renderHaupt();
      return;
    }
    S.laeuft = true; S.fehler = ""; S.seite = seite; S.gesucht = text;
    if (seite === 1) { S.treffer = []; S.zusammenfassung = null; S.offen = new Set(); S.cursor = "*"; }
    c.renderHaupt();
    try {
      const r = await Netz.text(anfrage(text, seite === 1 ? "*" : S.cursor));
      if (r.status && r.status >= 400) throw new Error(`Europe PMC antwortet mit Status ${r.status}.`);
      let d;
      try { d = JSON.parse(r.text); } catch (_) { throw new Error("Die Antwort war kein JSON. Vielleicht blockt ein Netz oder Proxy die Anfrage."); }
      const liste = d?.resultList?.result;
      if (!Array.isArray(liste)) throw new Error("Die Antwort hat nicht die erwartete Form (resultList.result fehlt).");
      S.gesamt = Number(d.hitCount || liste.length);
      S.cursor = d.nextCursorMark || "";
      S.treffer = seite === 1 ? liste.map(eintragAus) : [...S.treffer, ...liste.map(eintragAus)];
    } catch (f) {
      S.fehler = f.message || String(f);
    } finally {
      S.laeuft = false;
      c.renderHaupt();
    }
  }

  /* Für andere Bereiche (Schreibassistent in Projekte): eine Seite Treffer holen, unabhängig von den Filtern der Suche. */
  async function holen(text, { anzahl = 8, vonJahr = "", sortierung = "" } = {}) {
    if (!Netz?.kann()) throw new Error("Die Literatursuche braucht die installierte App.");
    const teile = [`(${String(text).trim()})`];
    if (vonJahr) teile.push(`(FIRST_PDATE:[${vonJahr}-01-01 TO ${new Date().getFullYear()}-12-31])`);
    const p = new URLSearchParams({ query: teile.join(" AND "), format: "json", resultType: "core", pageSize: String(anzahl), cursorMark: "*", synonym: "true" });
    if (sortierung === "neu") p.set("sort", "P_PDATE_D desc");
    const r = await Netz.text(`${BASIS}?${p.toString()}`);
    if (r.status && r.status >= 400) throw new Error(`Europe PMC antwortet mit Status ${r.status}.`);
    const liste = JSON.parse(r.text)?.resultList?.result;
    if (!Array.isArray(liste)) throw new Error("Die Antwort hat nicht die erwartete Form.");
    return liste.map(eintragAus);
  }

  // ================================================================ KI
  const REGELN = `Du hilfst einer Person, die Biotechnologie studiert und Bioinformatik als Hobby lernt, beim Lesen von Fachliteratur. ` +
    `Antworte auf Deutsch, sachlich und präzise. Du siehst nur Titel und Abstracts, nicht die vollen Arbeiten: sag das, wenn es für eine Aussage wichtig ist. ` +
    `Gib nichts wieder, was nicht im Abstract steht, und erfinde keine Zahlen, Methoden oder Ergebnisse. ` +
    `Wenn du etwas aus deinem eigenen Wissen ergänzt, kennzeichne das klar. Nenne Arbeiten als „[Nr]“ mit der Nummer aus der Liste.`;

  const kurzliste = (liste) => liste.map((t, i) =>
    `[${i + 1}] ${t.titel} (${t.autoren.split(",")[0] || "?"} et al., ${t.journal || "?"} ${t.jahr}${t.preprint ? ", Preprint" : ""}; ${t.zitate} Zitierungen)\n` +
    (t.abstract ? kuerze(t.abstract, 1200) : "(kein Abstract vorhanden)")).join("\n\n");

  async function ueberblick() {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    const liste = S.treffer.slice(0, 12);
    if (!liste.length) return;
    S.arbeit = "Die KI liest die Abstracts …";
    c.renderHaupt();
    try {
      const text = await KI.frage(`${REGELN}\n\nSUCHE: „${S.gesucht}“\n\nTREFFER:\n${kurzliste(liste)}\n\n` +
        `AUFGABE: Gib einen Überblick über diese ${liste.length} Arbeiten. Gliedere mit fetten Zwischenzeilen: ` +
        `**Worum es geht** (2–3 Sätze), **Linien in der Literatur** (2–4 Gruppen von Arbeiten mit [Nr]), ` +
        `**Was sich widerspricht oder offen ist**, **Womit anfangen** (2–3 Arbeiten mit [Nr] und je einem Satz, warum). Höchstens 350 Wörter.`);
      S.zusammenfassung = { text, zeit: jetzt(), anzahl: liste.length };
    } catch (f) {
      meldung("Überblick fehlgeschlagen: " + f.message, "fehler");
    } finally {
      S.arbeit = null;
      c.renderHaupt();
    }
  }

  async function erklaeren(t) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    if (!t.abstract) { meldung("Zu dieser Arbeit gibt es hier keinen Abstract.", "fehler"); return; }
    S.arbeit = "Die KI erklärt die Arbeit …";
    c.renderHaupt();
    try {
      t.erklaerung = await KI.frage(`${REGELN}\n\nARBEIT:\n[1] ${t.titel} (${t.autoren}, ${t.journal} ${t.jahr})\n${t.abstract}\n\n` +
        `AUFGABE: Erkläre diese Arbeit. Gliedere mit fetten Zwischenzeilen: **Frage**, **Methode**, **Ergebnis** (nur was im Abstract steht), ` +
        `**Einordnung** (dein Wissen, klar als solches gekennzeichnet), **Grenzen**. Höchstens 220 Wörter.`);
    } catch (f) {
      meldung("Erklären fehlgeschlagen: " + f.message, "fehler");
    } finally {
      S.arbeit = null;
      c.renderHaupt();
    }
  }

  // ================================================================ Merkliste
  const gemerkt = (id) => S.merkliste.some((x) => x.id === id);
  async function merken(t) {
    if (gemerkt(t.id)) S.merkliste = S.merkliste.filter((x) => x.id !== t.id);
    else S.merkliste = [{ ...t, erklaerung: t.erklaerung || "", notiz: "", zeit: jetzt() }, ...S.merkliste];
    await speichern();
    c.renderHaupt();
  }

  function bibtex(t) {
    const erster = (t.autoren.split(",")[0] || "unbekannt").trim().split(/\s+/)[0].replace(/[^A-Za-z]/g, "");
    const schluessel = `${erster || "quelle"}${t.jahr || ""}`;
    const autoren = t.autoren.split(",").map((a) => a.trim()).filter(Boolean).join(" and ");
    const felder = [["title", t.titel], ["author", autoren], ["journal", t.journal], ["year", t.jahr],
      ["doi", t.doi], ["pmid", t.pmid]].filter(([, w]) => w);
    return `@article{${schluessel},\n` + felder.map(([k, w]) => `  ${k} = {${String(w).replace(/[{}]/g, "")}}`).join(",\n") + "\n}";
  }

  function exportieren() {
    if (!S.merkliste.length) return;
    const bib = S.merkliste.map(bibtex).join("\n\n");
    const md = S.merkliste.map((t, i) => `${i + 1}. **${t.titel}** — ${t.autoren} · ${t.journal} ${t.jahr}` +
      (t.doi ? ` · https://doi.org/${t.doi}` : t.pmid ? ` · https://pubmed.ncbi.nlm.nih.gov/${t.pmid}/` : "") +
      (t.notiz ? `\n   Notiz: ${t.notiz}` : "")).join("\n");
    dialog(`<h2>Merkliste ausgeben</h2>
      <p class="leise klein">Zum Kopieren markieren. In der installierten App liegt die Liste auch als Datei in Dokumente/BioLabor/literatur.</p>
      <h3 class="abschnitt">Liste (Markdown)</h3><textarea class="feld mono" rows="7" readonly>${esc(md)}</textarea>
      <h3 class="abschnitt">BibTeX</h3><textarea class="feld mono" rows="10" readonly>${esc(bib)}</textarea>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Schließen</button>
        <button class="knopf haupt" type="button" data-a="lt-datei" >${ICON.datei} Als Dateien speichern</button></div>`);
  }

  async function dateienSchreiben() {
    try {
      await Ablage.schreiben("literatur/merkliste.bib", S.merkliste.map(bibtex).join("\n\n"));
      await Ablage.schreiben("literatur/merkliste.md", S.merkliste.map((t) =>
        `## ${t.titel}\n\n${t.autoren}\n${t.journal} ${t.jahr}${t.doi ? ` · doi:${t.doi}` : ""}\n\n${t.abstract || ""}\n\n${t.notiz ? `**Notiz:** ${t.notiz}\n` : ""}`).join("\n---\n\n"));
      dialogZu(null);
      meldung("Gespeichert in Dokumente/BioLabor/literatur (merkliste.bib und merkliste.md).");
    } catch (f) {
      meldung("Speichern fehlgeschlagen: " + f.message, "fehler");
    }
  }

  // ================================================================ Darstellung
  const link = (t) => (t.doi ? `https://doi.org/${t.doi}`
    : t.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${t.pmid}/`
      : t.pmcid ? `https://europepmc.org/article/PMC/${t.pmcid}` : "");

  function trefferHtml(t, i, inMerkliste = false) {
    const offen = S.offen.has(t.id) || inMerkliste;
    const u = link(t);
    return `<article class="lt-treffer">
      <div class="lt-kopf"><span class="lt-nr">${i + 1}</span>
        <div><h3>${esc(t.titel)}</h3>
          <p class="leise klein">${esc(kuerze(t.autoren, 160) || "Autoren unbekannt")}</p>
          <p class="klein">${esc([t.journal, t.jahr].filter(Boolean).join(" · "))}
            ${t.preprint ? '<span class="marke">Preprint</span>' : ""}${t.oa ? '<span class="marke">frei lesbar</span>' : ""}
            ${t.zitate ? `<span class="marke">${t.zitate}× zitiert</span>` : ""}</p></div></div>
      ${t.abstract ? `<p class="lt-abstract ${offen ? "" : "kurz"}">${esc(t.abstract)}</p>`
        : '<p class="leise klein">Kein Abstract vorhanden.</p>'}
      <div class="chips">
        ${t.abstract ? `<button class="chip" data-a="lt-mehr" data-id="${esc(t.id)}">${offen ? "weniger" : "ganzer Abstract"}</button>` : ""}
        ${u ? `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${ICON.netz} öffnen</a>` : ""}
        ${KI.kann() && t.abstract ? `<button class="chip" data-a="lt-erklaeren" data-id="${esc(t.id)}" ${S.arbeit ? "disabled" : ""}>${ICON.ki} erklären</button>` : ""}
        <button class="chip ${gemerkt(t.id) ? "an" : ""}" data-a="lt-merken" data-id="${esc(t.id)}">${gemerkt(t.id) ? "gemerkt ✓" : "merken"}</button>
      </div>
      ${t.erklaerung ? `<div class="box text">${md(t.erklaerung)}</div>` : ""}
      ${inMerkliste ? `<label class="zeile klein">Notiz<textarea class="feld" rows="2" data-a="lt-notiz" data-id="${esc(t.id)}" placeholder="Warum ist das wichtig?">${esc(t.notiz || "")}</textarea></label>` : ""}
    </article>`;
  }

  // Reiter oben wie im Projekt: Suche und Merkliste
  const reiter = (aktiv) => Deko.bereichReiter([
    { titel: "Suche", aktiv: aktiv === "suche", a: { a: "zeige", art: "literatur" }, sprite: "lupe" },
    { titel: `Merkliste${S.merkliste.length ? ` (${S.merkliste.length})` : ""}`, aktiv: aktiv === "merkliste", a: { a: "zeige", art: "merkliste" }, sprite: "papier" },
  ]);

  function ansicht(a) {
    if (a.art === "merkliste") {
      return reiter("merkliste") + `<div class="projekt bereich">
        <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">Literatur</p><h1>Merkliste</h1>
          <p class="p-meta">${S.merkliste.length} Arbeit${S.merkliste.length === 1 ? "" : "en"} gemerkt</p></div>
          <div class="aktionen">${S.merkliste.length ? `<button class="knopf" data-a="lt-export">${ICON.bericht} Ausgeben</button>` : ""}</div></div>
        ${Deko.trenner()}
        ${S.merkliste.length ? `<div class="lt-liste">${S.merkliste.map((t, i) => trefferHtml(t, i, true)).join("")}</div>`
          : `<div class="leer">${Deko.sprite("phage", 3, "wackelt")}<p>Noch nichts gemerkt. In der Suche auf „merken“ tippen.</p></div>`}</div>`;
    }
    const f = S.filter;
    return reiter("suche") + `<div class="projekt bereich">
      ${Netz?.kann() ? "" : `<div class="hinweis-band"><p>Die Suche braucht Internet und läuft nur in der installierten App. Im Browser kannst du die Merkliste ansehen, aber nicht suchen.</p></div>`}
      <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">Europe PMC</p><h1>Literatur</h1>
        <p class="p-meta">Sucht in PubMed, PMC-Volltexten und Preprints (bioRxiv, medRxiv).</p></div></div>
      <section class="modul lt-suchmodul"><div class="modul-inhalt">
      <form class="lt-suche" data-a="lt-suchen">
        <input class="feld" id="lt-feld" name="q" value="${esc(S.suche)}" placeholder="z. B. prime editing off-target OR „Bradford protein assay“" autocomplete="off" aria-label="Suchbegriff">
        <button class="knopf haupt" type="submit" ${S.laeuft ? "disabled" : ""}>${S.laeuft ? "sucht …" : "Suchen"}</button>
      </form>
      <div class="lt-filter">
        <label class="zeile klein">ab Jahr<input class="feld" data-a="lt-filter" data-k="vonJahr" inputmode="numeric" value="${esc(f.vonJahr)}" placeholder="2015"></label>
        <label class="zeile klein">bis Jahr<input class="feld" data-a="lt-filter" data-k="bisJahr" inputmode="numeric" value="${esc(f.bisJahr)}" placeholder="2026"></label>
        <label class="zeile klein">Reihenfolge<select class="feld" data-a="lt-filter" data-k="sortierung">
          <option value="relevanz" ${f.sortierung === "relevanz" ? "selected" : ""}>Relevanz</option>
          <option value="neu" ${f.sortierung === "neu" ? "selected" : ""}>neueste zuerst</option>
          <option value="zitiert" ${f.sortierung === "zitiert" ? "selected" : ""}>am häufigsten zitiert</option></select></label>
        <label class="schalter klein"><input type="checkbox" data-a="lt-filter" data-k="nurOA" ${f.nurOA ? "checked" : ""}> nur frei lesbare</label>
        <label class="schalter klein"><input type="checkbox" data-a="lt-filter" data-k="ohnePreprints" ${f.ohnePreprints ? "checked" : ""}> ohne Preprints</label>
      </div></div></section>
      ${S.treffer.length || S.gesucht ? Deko.trenner() : ""}
      ${S.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div>${esc(S.arbeit)}</div>` : ""}
      ${S.fehler ? `<div class="hinweis-band warnung"><p>${esc(S.fehler)}</p></div>` : ""}
      ${S.laeuft && !S.treffer.length ? `<p class="leise">Suche läuft …</p>` : ""}
      ${S.treffer.length ? `<div class="lt-kopfzeile"><p class="leise">${S.gesamt.toLocaleString("de-DE")} Treffer, ${S.treffer.length} geladen
          ${S.gesucht ? `· Suche „${esc(S.gesucht)}“` : ""}</p>
          ${KI.kann() ? `<button class="knopf mini" data-a="lt-ueberblick" ${S.arbeit ? "disabled" : ""}>${ICON.ki} Überblick über die ersten ${Math.min(12, S.treffer.length)}</button>` : ""}</div>
        ${S.zusammenfassung ? `<div class="box text">${md(S.zusammenfassung.text)}<p class="leise klein">Aus den Abstracts der ersten ${S.zusammenfassung.anzahl} Treffer, ${esc(seit(S.zusammenfassung.zeit))}.</p></div>` : ""}
        <div class="lt-liste">${S.treffer.map((t, i) => trefferHtml(t, i)).join("")}</div>
        ${S.cursor && S.treffer.length < S.gesamt && S.treffer.length < 200 ? `<p style="margin:14px 0"><button class="knopf" data-a="lt-mehr-laden" ${S.laeuft ? "disabled" : ""}>${S.laeuft ? "lädt …" : "25 weitere laden"}</button></p>` : ""}`
        : S.gesucht && !S.laeuft && !S.fehler ? `<div class="leer-klein">${Deko.sprite("phageTraurig", 3)}<p class="leise">Keine Treffer. Andere Begriffe oder weniger Filter versuchen.</p></div>` : ""}
      ${!S.gesucht ? `<div class="box lt-hilfe">${Deko.sprite("lupe", 3)}<div><b>Wie man sucht</b><p class="klein">Europe PMC versteht Felder und Operatoren:
        <code>AUTH:"Doudna J"</code>, <code>TITLE:crispr</code>, <code>JOURNAL:"Nucleic Acids Res"</code>,
        <code>METHODS:bradford</code>, Anführungszeichen für Wortgruppen, AND / OR / NOT, <code>*</code> als Platzhalter.</p></div></div>` : ""}
    </div>`;
  }

  const istLiteratur = (a) => ["literatur", "merkliste"].includes(a?.art);
  function nach(a) { if (a.art === "literatur") $("#lt-feld")?.focus({ preventScroll: true }); }
  const finde = (id) => S.treffer.find((t) => t.id === id) || S.merkliste.find((t) => t.id === id);

  async function klick(a, el) {
    const t = el.dataset.id ? finde(el.dataset.id) : null;
    switch (a) {
      case "lt-mehr": if (S.offen.has(t.id)) S.offen.delete(t.id); else S.offen.add(t.id); c.renderHaupt(); return true;
      case "lt-merken": await merken(t); return true;
      case "lt-erklaeren": await erklaeren(t); return true;
      case "lt-ueberblick": await ueberblick(); return true;
      case "lt-mehr-laden": await suchen(S.gesucht, S.seite + 1); return true;
      case "lt-export": exportieren(); return true;
      case "lt-datei": await dateienSchreiben(); return true;
      default: return false;
    }
  }

  async function absenden(form) {
    if (form.dataset.a !== "lt-suchen") return false;
    const q = form.elements.q.value.trim();
    S.suche = q;
    await suchen(q, 1);
    return true;
  }

  const timer = {};
  function eingabe(el) {
    const a = el.dataset?.a;
    if (a === "lt-filter") { S.filter[el.dataset.k] = el.value; return true; }
    if (a === "lt-notiz") {
      const t = finde(el.dataset.id);
      if (t) { t.notiz = el.value; clearTimeout(timer.n); timer.n = setTimeout(speichern, 700); }
      return true;
    }
    if (el.id === "lt-feld") { S.suche = el.value; return true; }
    return false;
  }

  async function wahl(el) {
    if (el.dataset?.a !== "lt-filter") return false;
    S.filter[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value;
    if (S.gesucht) await suchen(S.gesucht, 1);
    return true;
  }

  return { laden, ansicht, nach, klick, absenden, eingabe, wahl, istLiteratur, holen,
    merkliste: () => S.merkliste, intern: { anfrage, eintragAus, bibtex, S } };
};
