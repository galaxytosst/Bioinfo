/* BioLabor – Lernen.
 * Fächer, Vorlesungen, Folien (PDF), Notizen, Lehrzettel, Probeklausuren und ein Lernstand je Vorlesung.
 * Die KI sortiert Folien in Fächer und Vorlesungen, schreibt Lehrzettel und Klausuren, bewertet Antworten
 * und schlägt den Lernstand vor. Der Lernstand lässt sich von Hand überschreiben (dann bleibt die KI beim Vorschlag).
 * Gespeichert wird in Dokumente/BioLabor/lernen/<fach>/ (fach.json, folien/, texte/). app.js übergibt den Kontext c. */
"use strict";
window.LernenModul = function (c) {
  const { Z, Ablage, KI, Motor, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON } = c;

  const STUFEN = [
    { n: "Offen", t: "Noch nicht angeschaut" },
    { n: "Angelesen", t: "Folien gelesen, noch Lücken" },
    { n: "Verstanden", t: "Zusammenhänge erklären können" },
    { n: "Sicher", t: "In der Klausur abrufbar" },
  ];
  const S = { faecher: [], geladen: false, bytes: new Map(), text: new Map(), eingang: null, arbeit: null, klausurEntwurf: {} };
  const fach = (fid) => S.faecher.find((f) => f.id === fid);
  const vorl = (f, vid) => f?.vorlesungen.find((v) => v.id === vid);
  const sortiert = (f) => [...f.vorlesungen].sort((a, b) => (a.nr ?? 1e9) - (b.nr ?? 1e9) || String(a.titel).localeCompare(String(b.titel), "de"));
  const speichern = (f) => Ablage.schreibenJSON(`lernen/${f.ordner}/fach.json`, f).catch((e) => meldung("Speichern fehlgeschlagen: " + e.message, "fehler"));

  // ------------------------------------------------------------------ Laden
  async function laden() {
    const liste = [];
    for (const e of await Ablage.liste("lernen")) {
      if (!e.ordner) continue;
      const f = await Ablage.lesenJSON(`lernen/${e.name}/fach.json`);
      if (f && f.id) { f.ordner = e.name; liste.push(f); }
    }
    const bekannt = new Set(liste.map((f) => f.id));
    S.faecher = [...liste, ...S.faecher.filter((f) => !bekannt.has(f.id))];
    S.geladen = true;
  }

  // ------------------------------------------------------------------ Lernstand
  const stufeVon = (v) => v.stand?.stufe ?? 0;
  const fortschritt = (f) => (f.vorlesungen.length ? f.vorlesungen.reduce((s, v) => s + stufeVon(v), 0) / (3 * f.vorlesungen.length) : 0);
  function kiStand(v, stufe, grund) {
    stufe = Math.max(0, Math.min(3, Math.round(stufe)));
    v.ki = { stufe, grund: grund || "", zeit: jetzt() };
    if (v.stand?.quelle !== "manuell") v.stand = { stufe, quelle: "ki", grund: grund || "", zeit: jetzt() };
  }
  const balken = (f, klein = false) => `<div class="lbalken ${klein ? "klein" : ""}" role="img" aria-label="${Math.round(fortschritt(f) * 100)} % Lernstand">${
    sortiert(f).map((v) => `<i class="s s${stufeVon(v)}" title="${esc((v.nr != null ? v.nr + ". " : "") + v.titel)}: ${STUFEN[stufeVon(v)].n}"></i>`).join("") || '<i class="s s0 leer"></i>'}</div>`;
  const stufenKnoepfe = (f, v) => `<div class="stufen" role="group" aria-label="Lernstand">${STUFEN.map((s, i) =>
    `<button class="${stufeVon(v) === i ? "an" : ""}" data-a="l-stufe" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" data-stufe="${i}" title="${esc(s.t)}" aria-pressed="${stufeVon(v) === i}">${s.n}</button>`).join("")}</div>`;
  const quelleHinweis = (f, v) => {
    if (!v.stand) return "";
    if (v.stand.quelle === "manuell") {
      return v.ki && v.ki.stufe !== v.stand.stufe
        ? `<span class="leise klein">von dir gesetzt · KI schätzt „${STUFEN[v.ki.stufe].n}“ <button class="knopf still mini" data-a="l-ki-uebernehmen" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}">übernehmen</button></span>`
        : `<span class="leise klein">von dir gesetzt</span>`;
    }
    return `<span class="leise klein" title="${esc(v.stand.grund || "")}">${ICON.ki.replace("<svg", '<svg width="12" height="12"')} von der KI${v.stand.grund ? ": " + esc(kuerze(v.stand.grund, 90)) : ""}</span>`;
  };

  // ------------------------------------------------------------------ KI-Hilfen
  const REGELN = `Du bist Lern-Tutor für ein Biotechnologie-Studium. Antworte auf Deutsch, sachlich und präzise, mit korrekter Fachterminologie. ` +
    `Stütze dich auf die Folientexte und Notizen unten. Nenne Seitenzahlen, wenn du dich auf eine Folie beziehst ("Folie 12"). ` +
    `Trenne, was auf den Folien steht, von dem, was du ergänzt oder herleitest, und sag, wenn du dir unsicher bist. Erfinde keine Quellen. ` +
    `Die Folientexte kommen aus PDFs: Formeln, Tabellen und Abbildungen fehlen oder sind verstümmelt.`;
  function jsonAus(text) {
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("Die KI hat keine auswertbare Antwort geliefert.");
    return JSON.parse(text.slice(a, b + 1));
  }
  async function fragJSON(prompt) {
    const t = await KI.frage(prompt);
    try { return jsonAus(t); } catch (_) {
      const t2 = await KI.frage(prompt + "\n\nAntworte ausschließlich mit gültigem JSON, ohne Text davor oder danach.");
      return jsonAus(t2);
    }
  }
  const mitte = (t, n) => (t.length <= n ? t : t.slice(0, Math.round(n * 0.65)) + "\n[… gekürzt …]\n" + t.slice(-Math.round(n * 0.3)));

  async function folienText(f, v, grenze = 14000) {
    const teile = [];
    for (const fo of v.folien) {
      const schluessel = `${f.id}/${fo.text}`;
      let t = S.text.get(schluessel);
      if (t == null) {
        try { t = await Ablage.lesen(`lernen/${f.ordner}/texte/${fo.text}`); } catch (_) { t = ""; }
        S.text.set(schluessel, t);
      }
      teile.push(`=== ${fo.name} (${fo.seiten} Seiten) ===\n${t}`);
    }
    return mitte(teile.join("\n\n"), grenze);
  }
  async function kontext(f, v) {
    const z = [`FACH: ${f.name}`, `VORLESUNG: ${v.nr != null ? v.nr + ". " : ""}${v.titel}`,
      `LERNSTAND: ${STUFEN[stufeVon(v)].n}${v.stand?.quelle === "manuell" ? " (von der Person gesetzt)" : ""}`];
    if (v.notiz?.trim()) z.push("", "NOTIZEN DER PERSON:", mitte(v.notiz, 4000));
    const ft = await folienText(f, v);
    z.push("", ft ? "FOLIENTEXT:" : "FOLIENTEXT: (keine Folien in dieser Vorlesung)", ft);
    return z.join("\n");
  }

  // ------------------------------------------------------------------ Folien aufnehmen
  async function pdfLesen(name, bytes) {
    const pfad = "/tmp/folie.pdf";
    const r = JSON.parse(await Motor.rufe("pdf_text", [pfad], { dateien: { [pfad]: bytes } }));
    if (r.fehler) throw new Error(`${name}: ${r.fehler}`);
    return r;
  }
  async function dateienLesen(liste) {
    const aus = [];
    for (const d of liste) {
      if (!/\.pdf$/i.test(d.name)) { meldung(`${d.name} ist kein PDF und wird übersprungen.`, "fehler"); continue; }
      if (d.size > 150 * 1024 * 1024) { meldung(`${d.name} ist zu groß (über 150 MB).`, "fehler"); continue; }
      aus.push({ name: d.name, bytes: new Uint8Array(await d.arrayBuffer()) });
    }
    return aus;
  }
  async function vorbereiten(dateien) {
    S.arbeit = { text: "Python wird geladen …" };
    c.renderHaupt();
    const ok = [];
    let i = 0;
    for (const d of dateien) {
      S.arbeit = { text: `Folien werden gelesen (${++i} von ${dateien.length}): ${d.name}` };
      c.renderHaupt();
      try {
        const r = await pdfLesen(d.name, d.bytes);
        const text = r.texte.map((t, k) => `[Folie ${k + 1}]\n${t.trim()}`).join("\n\n");
        ok.push({ ...d, seiten: r.seiten, text, zeichen: text.replace(/\[Folie \d+\]|\s/g, "").length });
      } catch (f) { meldung(f.message, "fehler"); }
    }
    S.arbeit = null;
    c.renderHaupt();
    return ok;
  }
  async function ablegen(f, v, e) {
    const basis = e.name.replace(/\.pdf$/i, "");
    let name = kurzname(basis, 60) + ".pdf", n = 2;
    while (f.vorlesungen.some((x) => x.folien.some((fo) => fo.name === name))) name = `${kurzname(basis, 56)}_${n++}.pdf`;
    const dir = `lernen/${f.ordner}/folien`;
    if (Ablage.modus === "desktop") {
      await Ablage.fs.mkdir(Ablage.abs(dir), { recursive: true });
      await Ablage.fs.writeFile(Ablage.abs(`${dir}/${name}`), e.bytes);
    } else S.bytes.set(`${f.id}/${name}`, e.bytes);
    const textDatei = name.replace(/\.pdf$/, ".txt");
    await Ablage.schreiben(`lernen/${f.ordner}/texte/${textDatei}`, e.text);
    S.text.set(`${f.id}/${textDatei}`, e.text);
    v.folien.push({ name, original: e.name, seiten: e.seiten, zeichen: e.zeichen, text: textDatei, zeit: jetzt() });
  }
  const bildPdf = (e) => e.zeichen < Math.max(80, e.seiten * 40);

  async function fachAnlegen(name) {
    const id = neueId("f");
    const f = { id, name: name.trim().slice(0, 80) || "Neues Fach", ordner: `${kurzname(name, 30)}_${id.slice(-5)}`, erstellt: jetzt(), vorlesungen: [] };
    S.faecher.push(f);
    await speichern(f);
    return f;
  }
  function vorlesungAnlegen(f, nr, titel) {
    const v = { id: neueId("v"), nr: nr == null || nr === "" || isNaN(+nr) ? null : +nr, titel: (titel || "Neue Vorlesung").trim().slice(0, 100), notiz: "", folien: [],
      stand: null, ki: null, lehrzettel: [], klausuren: [], chat: [] };
    f.vorlesungen.push(v);
    return v;
  }
  function findeVorlesung(f, nr, titel) {
    if (nr != null && !isNaN(+nr)) { const v = f.vorlesungen.find((x) => x.nr === +nr); if (v) return v; }
    const t = String(titel || "").trim().toLowerCase();
    return t ? f.vorlesungen.find((x) => x.titel.toLowerCase() === t) : null;
  }

  // ------------------------------------------------------------------ Sortieren (Übersicht und Fach)
  async function ablegenAnnehmen(rohDateien, zielFach = null, zielVl = null) {
    const dateien = await dateienLesen(rohDateien);
    if (!dateien.length) return;
    if (zielFach && zielVl) {
      const f = fach(zielFach), v = vorl(f, zielVl);
      const fertig = await vorbereiten(dateien);
      for (const e of fertig) { await ablegen(f, v, e); if (bildPdf(e)) meldung(`${e.original || e.name}: kaum Text erkannt (Bilder-PDF?). Die KI sieht davon wenig.`, "fehler"); }
      if (!v.stand) v.stand = { stufe: 0, quelle: "ki", zeit: jetzt() };
      await speichern(f);
      c.renderHaupt();
      return;
    }
    const fertig = await vorbereiten(dateien);
    if (!fertig.length) return;
    S.eingang = fertig.map((e) => ({ ...e, fach: zielFach ? fach(zielFach).name : "", neu: false, nr: "", titel: "", mitmachen: true }));
    S.arbeit = { text: "Die KI sortiert die Folien …" };
    c.renderHaupt();
    try {
      if (KI.kann()) await vorschlagKi(zielFach);
    } catch (f) { meldung("Sortieren durch die KI fehlgeschlagen: " + f.message + " Du kannst die Zuordnung von Hand eintragen.", "fehler"); }
    S.arbeit = null;
    c.renderHaupt();
    sortierDialog(zielFach);
  }
  async function vorschlagKi(zielFach) {
    const faecher = zielFach ? [fach(zielFach)] : S.faecher;
    const kennt = faecher.map((f) => `- ${f.name}: ${sortiert(f).map((v) => `${v.nr ?? "?"} ${v.titel}`).join("; ") || "(noch keine Vorlesungen)"}`).join("\n") || "(noch keine Fächer)";
    const liste = S.eingang.map((e, i) => ({ i, datei: e.original || e.name, seiten: e.seiten, anfang: e.text.replace(/\s+/g, " ").slice(0, 900) }));
    const prompt = `Du sortierst Vorlesungsfolien (PDF-Texte) eines Biotechnologie-Studiums in Fächer und Vorlesungen.\n\nBEKANNTE FÄCHER UND VORLESUNGEN:\n${kennt}\n\nDATEIEN:\n${JSON.stringify(liste)}\n\n` +
      `Ordne jede Datei zu. Nutze ein bekanntes Fach und eine bekannte Vorlesung, wenn es passt (Name und Nummer exakt übernehmen). ` +
      `Sonst gib ein neues Fach (kurzer Name wie "Zellbiologie") oder eine neue Vorlesung an. Die Vorlesungsnummer entnimmst du dem Dateinamen oder dem Folientext, sonst null. ` +
      `Raten nur, wenn es nahe liegt, sonst fach leer lassen.\n` +
      `Antworte NUR mit JSON: {"zuordnung":[{"i":0,"fach":"Name","nr":3,"titel":"Kurztitel der Vorlesung"}]}`;
    const r = await fragJSON(prompt);
    for (const z of r.zuordnung || []) {
      const e = S.eingang[z.i];
      if (!e) continue;
      if (z.fach) {
        const ex = S.faecher.find((f) => f.name.toLowerCase() === String(z.fach).toLowerCase());
        e.fach = ex ? ex.name : String(z.fach);
        e.neu = !ex;
      }
      e.nr = z.nr == null ? "" : String(z.nr);
      e.titel = String(z.titel || "");
    }
  }
  function sortierDialog(zielFach) {
    const opt = (e) => S.faecher.map((f) => `<option value="${esc(f.name)}" ${e.fach === f.name ? "selected" : ""}>${esc(f.name)}</option>`).join("") +
      (e.neu && e.fach ? `<option value="${esc(e.fach)}" selected>Neu: ${esc(e.fach)}</option>` : "") + `<option value="__neu">Neues Fach …</option>`;
    dialog(`<h2>Folien einsortieren</h2>
      <p class="leise">${KI.kann() ? "Die KI hat einen Vorschlag gemacht. Prüfe ihn und ändere, was nicht stimmt." : "Trage Fach und Vorlesung ein."}</p>
      <form data-a="l-sortieren-ok" ${zielFach ? `data-fid="${esc(zielFach)}"` : ""}><div class="sortierliste">${S.eingang.map((e, i) => `
        <div class="sortier">
          <label class="schalter"><input type="checkbox" name="mit${i}" ${e.mitmachen ? "checked" : ""}> <b>${esc(e.original || e.name)}</b> <span class="leise klein">${e.seiten} Seiten${bildPdf(e) ? " · kaum Text" : ""}</span></label>
          <div class="sortier-felder">
            <select class="feld" name="fach${i}" ${zielFach ? "disabled" : ""} data-a="l-fachwahl">${zielFach ? `<option>${esc(fach(zielFach).name)}</option>` : `<option value="">Fach wählen …</option>${opt(e)}`}</select>
            <input class="feld nr" name="nr${i}" value="${esc(e.nr)}" placeholder="Nr." inputmode="numeric" aria-label="Vorlesungsnummer">
            <input class="feld" name="titel${i}" value="${esc(e.titel)}" placeholder="Titel der Vorlesung" aria-label="Titel der Vorlesung">
          </div></div>`).join("")}</div>
        <div class="unten"><button type="button" class="knopf" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">Ablegen</button></div></form>`);
  }
  async function sortierenFertig(form) {
    const fid = form.dataset.fid || null;
    const eingang = S.eingang || [];
    S.eingang = null;
    dialogZu(null);
    S.arbeit = { text: "Folien werden abgelegt …" };
    c.renderHaupt();
    const geaendert = new Set();
    try {
      for (let i = 0; i < eingang.length; i++) {
        if (!form.elements["mit" + i]?.checked) continue;
        let name = fid ? fach(fid).name : form.elements["fach" + i].value;
        if (!name || name === "__neu") name = "Ohne Fach";
        let f = S.faecher.find((x) => x.name.toLowerCase() === name.toLowerCase()) || (await fachAnlegen(name));
        const nr = form.elements["nr" + i].value.trim();
        const titel = form.elements["titel" + i].value.trim();
        const v = findeVorlesung(f, nr === "" ? null : nr, titel) || vorlesungAnlegen(f, nr, titel || eingang[i].original.replace(/\.pdf$/i, ""));
        await ablegen(f, v, eingang[i]);
        if (!v.stand) v.stand = { stufe: 0, quelle: "ki", zeit: jetzt() };
        geaendert.add(f);
      }
      for (const f of geaendert) await speichern(f);
      meldung(`${eingang.filter((_, i) => form.elements["mit" + i]?.checked).length} Folien abgelegt.`);
    } catch (f) { meldung("Ablegen fehlgeschlagen: " + f.message, "fehler"); }
    S.arbeit = null;
    c.renderHaupt();
    c.renderSeite();
  }

  // ------------------------------------------------------------------ Ansichten
  const pfadLeiste = (...teile) => `<div class="pfad">${teile.map((t, i) => (i ? "<span>›</span>" : "") + t).join("")}</div>`;
  const arbeitBand = () => (S.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div>${esc(S.arbeit.text)}</div>` : "");
  const ablegeZone = (f, v) => `<div class="datenzone lernzone" id="l-zone" data-fid="${esc(f?.id || "")}" data-vid="${esc(v?.id || "")}">
      <div class="zone-leer">${ICON.hoch}<b>${f ? "Folien (PDF) hierher ziehen" : "Folien hierher ziehen, die KI sortiert sie ein"}</b>
      <span class="leise klein">${f && !v ? "Die KI ordnet sie den Vorlesungen dieses Fachs zu." : f ? "Sie gehören dann zu dieser Vorlesung." : "Mehrere PDFs auf einmal gehen. Fach und Vorlesung schlägt die KI vor, du bestätigst."}</span>
      <div class="zone-knoepfe"><button class="knopf haupt" data-a="l-datei-waehlen">${ICON.hoch} PDFs wählen</button></div></div>
      <input type="file" id="l-datei" accept=".pdf,application/pdf" multiple hidden></div>`;

  function ansichtLernen() {
    const fs = [...S.faecher].sort((a, b) => a.name.localeCompare(b.name, "de"));
    const gesamt = fs.reduce((s, f) => s + f.vorlesungen.length, 0);
    const stand = fs.length && gesamt ? Math.round((fs.reduce((s, f) => s + fortschritt(f) * f.vorlesungen.length, 0) / gesamt) * 100) : 0;
    return `<div class="seite-inhalt">
      <div class="kopfzeile"><div><h1>Lernen</h1><p class="leise" style="margin:6px 0 0">${fs.length ? `${fs.length} Fächer · ${gesamt} Vorlesungen · Lernstand gesamt ${stand} %` : "Lege Fächer an oder zieh Folien hinein. Die KI sortiert sie in Fächer und Vorlesungen und führt den Lernstand."}</p></div>
        <div class="aktionen"><button class="knopf" data-a="l-fach-neu">${ICON.plus} Fach</button></div></div>
      ${Ablage.modus === "desktop" ? "" : `<div class="hinweis-band"><p>Hier im Browser bleibt nichts gespeichert. In der installierten App liegen Fächer und Folien in Dokumente/BioLabor/lernen.</p></div>`}
      ${arbeitBand()}${ablegeZone(null, null)}
      ${fs.length ? `<h2 class="abschnitt">Deine Fächer</h2><div class="karten">${fs.map((f) => {
        const letzte = [...f.vorlesungen].sort((a, b) => String(b.stand?.zeit || "").localeCompare(String(a.stand?.zeit || "")))[0];
        return `<button class="karte" data-a="l-fach" data-fid="${esc(f.id)}"><h3>${esc(f.name)}</h3>${balken(f, true)}
          <div class="fuss"><span class="marke">${f.vorlesungen.length} Vorlesung${f.vorlesungen.length === 1 ? "" : "en"}</span><span class="marke">${f.vorlesungen.reduce((s, v) => s + v.folien.length, 0)} PDF${f.vorlesungen.reduce((s, v) => s + v.folien.length, 0) === 1 ? "" : "s"}</span><b class="proz">${Math.round(fortschritt(f) * 100)} %</b></div>
          ${letzte?.stand?.zeit ? `<span class="leise klein">zuletzt ${esc(seit(letzte.stand.zeit))}</span>` : ""}</button>`;
      }).join("")}</div>` : ""}</div>`;
  }

  function ansichtFach(fid) {
    const f = fach(fid);
    if (!f) return `<div class="seite-inhalt"><p class="leise">Dieses Fach gibt es nicht mehr.</p></div>`;
    const vs = sortiert(f);
    return `<div class="seite-inhalt">
      ${pfadLeiste(`<button data-a="zeige" data-art="lernen">Lernen</button>`, `<span>${esc(f.name)}</span>`)}
      <div class="p-kopf"><div style="flex:1 1 320px"><h1 contenteditable="true" spellcheck="false" data-a="l-fachname" data-fid="${esc(f.id)}" title="Zum Umbenennen klicken">${esc(f.name)}</h1>
          <p class="p-meta">${vs.length} Vorlesung${vs.length === 1 ? "" : "en"} · Lernstand ${Math.round(fortschritt(f) * 100)} %</p></div>
        <div class="aktionen"><button class="knopf" data-a="l-vl-neu" data-fid="${esc(f.id)}">${ICON.plus} Vorlesung</button>
          ${Ablage.modus === "desktop" ? `<button class="knopf" data-a="l-ordner" data-fid="${esc(f.id)}">${ICON.ordner} Ordner</button>` : ""}
          <button class="knopf still gefahr" data-a="l-fach-loeschen" data-fid="${esc(f.id)}" aria-label="Fach löschen">${ICON.muell}</button></div></div>
      <div style="margin:18px 0">${balken(f)}<div class="legende">${STUFEN.map((s, i) => `<span><i class="s s${i}"></i>${s.n}</span>`).join("")}</div></div>
      ${arbeitBand()}
      <div class="vl-liste">${vs.map((v) => `<div class="vl-zeile">
          <button class="vl-titel" data-a="l-vl" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}"><span class="nr">${v.nr ?? "–"}</span><span><b>${esc(v.titel)}</b>
            <span class="leise klein">${v.folien.length} PDF${v.folien.length === 1 ? "" : "s"}${v.folien.length ? ` · ${v.folien.reduce((s, x) => s + x.seiten, 0)} Folien` : ""}${v.klausuren.length ? ` · ${v.klausuren.length} Klausur${v.klausuren.length === 1 ? "" : "en"}` : ""}</span></span></button>
          <div class="vl-stand">${stufenKnoepfe(f, v)}${quelleHinweis(f, v)}</div></div>`).join("") ||
        `<p class="leise">Noch keine Vorlesungen. Zieh Folien hinein oder lege eine Vorlesung an.</p>`}</div>
      <h2 class="abschnitt">Folien ablegen</h2>${ablegeZone(f, null)}</div>`;
  }

  function ansichtVorlesung(fid, vid) {
    const f = fach(fid), v = vorl(f, vid);
    if (!v) return `<div class="seite-inhalt"><p class="leise">Diese Vorlesung gibt es nicht mehr.</p></div>`;
    const modul = (id, titel, inhalt, extra = "", breite = 6) => `<section class="modul" style="grid-column:span ${breite}" data-modul="l-${id}" aria-label="${esc(titel)}">
      <div class="modul-kopf"><div class="modul-titel" style="cursor:default"><h2>${esc(titel)}</h2></div><div class="aktionen">${extra}</div></div><div class="modul-inhalt">${inhalt}</div></section>`;
    const folien = v.folien.map((fo) => `<div class="datei"><div class="datei-icon" style="color:var(--akzent)">${ICON.datei}</div>
        <div><div class="name">${esc(fo.original || fo.name)}</div><div class="info">${fo.seiten} Folien · ${c.zahl(fo.zeichen)} Zeichen Text${fo.zeichen < Math.max(80, fo.seiten * 40) ? " · kaum Text (Bilder-PDF?)" : ""}</div></div>
        <span class="marke">${esc(seit(fo.zeit))}</span>
        <span class="aktionen">${Ablage.modus === "desktop" ? `<button class="knopf still mini" data-a="l-folie-oeffnen" data-fid="${esc(f.id)}" data-name="${esc(fo.name)}" aria-label="PDF öffnen" title="PDF öffnen">${ICON.hoch.replace("<svg", '<svg style="transform:rotate(45deg)"')}</button>` : ""}
        <button class="knopf still mini" data-a="l-folie-loeschen" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" data-name="${esc(fo.name)}" aria-label="Folie entfernen">${ICON.zu}</button></span></div>`).join("");
    const lz = v.lehrzettel[0];
    const kl = v.klausuren[0];
    const chat = v.chat || [];
    return `<div class="seite-inhalt vl-ansicht">
      ${pfadLeiste(`<button data-a="zeige" data-art="lernen">Lernen</button>`, `<button data-a="l-fach" data-fid="${esc(f.id)}">${esc(f.name)}</button>`, `<span>${esc(kuerze(v.titel, 40))}</span>`)}
      <div class="p-kopf"><div style="flex:1 1 360px"><h1 contenteditable="true" spellcheck="false" data-a="l-vltitel" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" title="Zum Umbenennen klicken">${esc(v.titel)}</h1>
          <p class="p-meta">${v.nr != null ? `Vorlesung ${v.nr} · ` : ""}${f.name}</p></div>
        <div class="aktionen"><button class="knopf still gefahr" data-a="l-vl-loeschen" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" aria-label="Vorlesung löschen">${ICON.muell}</button></div></div>
      <div class="lernstand-kopf"><b>Lernstand</b>${stufenKnoepfe(f, v)}${quelleHinweis(f, v)}</div>
      ${arbeitBand()}
      <div class="module" style="margin-top:14px">
        ${modul("folien", "Folien", (folien ? `<div class="datei-liste">${folien}</div>` : "") + ablegeZone(f, v).replace('class="datenzone lernzone"', 'class="datenzone lernzone klein"'), "", 3)}
        ${modul("notizen", "Notizen", `<textarea class="feld" id="l-notiz" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" rows="9" placeholder="Eigene Notizen, Markdown erlaubt …" aria-label="Notizen">${esc(v.notiz || "")}</textarea>
          <div class="aktionen" style="margin-top:8px"><button class="knopf mini" data-a="l-notiz-datei">${ICON.hoch} Notiz-Datei anhängen</button>
          ${KI.kann() ? `<button class="knopf mini" data-a="l-notiz-ki" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}">${ICON.ki} KI ergänzt Lücken</button>` : ""}</div>
          <input type="file" id="l-notiz-wahl" accept=".txt,.md,text/plain,text/markdown" hidden>`, "", 3)}
        ${modul("lehrzettel", "Lehrzettel", lz ? `<div class="text lernzettel">${md(lz.text)}</div><p class="leise klein" style="margin:10px 0 0">Erstellt ${esc(seit(lz.zeit))}</p>` :
          `<p class="leise klein" style="margin:0">${KI.kann() ? (v.folien.length ? "Die KI fasst die Vorlesung auf einer Seite zusammen: Begriffe, Zusammenhänge, Merksätze." : "Lege zuerst Folien oder Notizen ab.") : "Die KI ist in dieser Ansicht nicht verfügbar."}</p>`,
          KI.kann() ? `<button class="knopf mini" data-a="l-lehrzettel" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" ${S.arbeit ? "disabled" : ""}>${ICON.ki} ${lz ? "Neu erstellen" : "Erstellen"}</button>` : "", 3)}
        ${modul("klausur", "Probeklausur", klausurHtml(f, v, kl),
          KI.kann() ? `<button class="knopf mini" data-a="l-klausur-neu" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" ${S.arbeit ? "disabled" : ""}>${ICON.ki} ${kl ? "Neue Klausur" : "Erstellen"}</button>` : "", 3)}
        ${modul("tutor", "KI-Tutor", `<div class="chat-verlauf" id="l-chat" style="max-height:420px">${chat.map((m, i) => c.nachrichtHtml(m, i === chat.length - 1 ? "l-chat-letzte" : "")).join("") ||
            `<div class="koord-leer">Frag nach Erklärungen oder lass dich abfragen. Wenn du etwas richtig erklärst, passt der Tutor den Lernstand an.</div>`}</div>
          ${KI.kann() ? `<div class="chips">${["Erkläre mir diese Vorlesung in einfachen Worten", "Frag mich die wichtigsten Punkte ab", "Was ist hier klausurrelevant?"].map((t) => `<button class="chip" data-a="l-frage" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" data-text="${esc(t)}">${esc(t)}</button>`).join("")}</div>
          <form class="eingabe" data-a="l-chat" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}"><textarea rows="1" id="l-eingabe" placeholder="Frage zu dieser Vorlesung …" aria-label="Frage an den Tutor">${esc(S.klausurEntwurf["c" + v.id] || "")}</textarea>
            <button class="knopf haupt" type="submit" aria-label="Senden">${v.laufendeKi ? ICON.stopp : ICON.senden}</button></form>` : ""}`, "", 6)}
      </div></div>`;
  }

  function klausurHtml(f, v, k) {
    if (!k) return `<p class="leise klein" style="margin:0">${KI.kann() ? "Die KI stellt Fragen aus den Folien (Multiple Choice und offene Fragen), bewertet deine Antworten und passt den Lernstand an." : "Die KI ist in dieser Ansicht nicht verfügbar."}</p>`;
    const kopf = `<p class="leise klein" style="margin:0 0 10px">${esc(seit(k.zeit))}${k.punkte != null ? ` · <b>${k.punkte} von ${k.max} Punkten (${Math.round((k.punkte / k.max) * 100)} %)</b>` : ""}</p>`;
    const form = `<form data-a="l-klausur-ok" data-fid="${esc(f.id)}" data-vid="${esc(v.id)}" data-kid="${esc(k.id)}">${k.fragen.map((q, i) => {
      const fertig = k.punkte != null;
      const a = k.antworten?.[i];
      const b = k.bewertung?.[i];
      return `<fieldset class="frage"><legend>Frage ${i + 1} <span class="leise klein">(${q.punkte} Punkt${q.punkte === 1 ? "" : "e"})</span></legend><p>${esc(q.frage)}</p>
        ${q.typ === "mc" ? (q.optionen || []).map((o, j) => `<label class="schalter"><input type="radio" name="q${i}" value="${j}" ${a == j && a !== undefined ? "checked" : ""} ${fertig ? "disabled" : ""}> ${esc(o)}${fertig && j === q.richtig ? ' <b style="color:var(--gruen)">✓</b>' : ""}</label>`).join("") :
          `<textarea class="feld" name="q${i}" rows="3" ${fertig ? "disabled" : ""} placeholder="Deine Antwort …">${esc(a || "")}</textarea>`}
        ${fertig ? `<div class="bewertung"><b>${b?.punkte ?? 0} / ${q.punkte}</b> ${esc(b?.feedback || "")}${q.typ !== "mc" && q.musterantwort ? `<details><summary class="klein">Musterantwort</summary><p class="klein">${esc(q.musterantwort)}</p></details>` : ""}</div>` : ""}</fieldset>`;
    }).join("")}${k.punkte == null ? `<button class="knopf haupt" type="submit" ${S.arbeit ? "disabled" : ""}>${ICON.ki} Abgeben und bewerten</button>` : `<p class="klein" style="margin:10px 0 0">${esc(k.kommentar || "")}</p>`}</form>`;
    return kopf + form;
  }

  function ansicht(a) {
    if (a.art === "lernen") return ansichtLernen();
    if (a.art === "fach") return ansichtFach(a.fid);
    return ansichtVorlesung(a.fid, a.vid);
  }
  function nach(a) {
    if (a.art === "vorlesung") {
      const v = c.$("#l-chat"); if (v) v.scrollTop = v.scrollHeight;
      const ein = c.$("#l-eingabe"); if (ein) c.groesse?.(ein);
    }
  }

  // ------------------------------------------------------------------ KI-Funktionen
  async function mitArbeit(text, fn) {
    S.arbeit = { text };
    c.renderHaupt();
    try { return await fn(); } catch (f) { meldung(f.message, "fehler"); } finally { S.arbeit = null; c.renderHaupt(); }
  }
  async function lehrzettel(f, v) {
    await mitArbeit("Lehrzettel wird geschrieben …", async () => {
      const text = await KI.frage(`${REGELN}\n\n${await kontext(f, v)}\n\nAUFTRAG: Schreibe einen Lehrzettel zu dieser Vorlesung (Markdown, höchstens etwa 450 Wörter, etwa eine DIN-A4-Seite): ` +
        `1. Kernaussagen in einem Absatz, 2. wichtige Begriffe mit Kurzdefinition, 3. Zusammenhänge und Mechanismen als Stichpunkte, 4. Merksätze, 5. drei typische Prüfungsfragen. ` +
        `Nur Inhalte aus Folien und Notizen. Was auf den Folien fehlt oder unklar ist, kennzeichnest du.`);
      v.lehrzettel.unshift({ id: neueId("l"), zeit: jetzt(), text });
      v.lehrzettel = v.lehrzettel.slice(0, 5);
      if (!v.stand) v.stand = { stufe: 1, quelle: "ki", zeit: jetzt() };
      await speichern(f);
    });
  }
  async function klausurNeu(f, v) {
    await mitArbeit("Probeklausur wird erstellt …", async () => {
      if (!v.folien.length && !(v.notiz || "").trim()) throw new Error("Für eine Klausur braucht die KI Folien oder Notizen.");
      const r = await fragJSON(`${REGELN}\n\n${await kontext(f, v)}\n\nAUFTRAG: Erstelle eine Probeklausur mit genau 5 Fragen zu dieser Vorlesung: 2 Multiple-Choice-Fragen (4 Optionen, genau eine richtig, 1 Punkt) und 3 offene Fragen (je 3 Punkte, davon eine Verständnis- oder Transferfrage). ` +
        `Fragen nur zu Inhalten, die in Folien oder Notizen vorkommen. Antworte NUR mit JSON: {"fragen":[{"typ":"mc","frage":"…","optionen":["…","…","…","…"],"richtig":0,"punkte":1},{"typ":"offen","frage":"…","musterantwort":"…","punkte":3}]}`);
      const fragen = (r.fragen || []).filter((q) => q && q.frage).slice(0, 8).map((q) => ({
        typ: q.typ === "mc" ? "mc" : "offen", frage: String(q.frage), optionen: q.typ === "mc" ? (q.optionen || []).map(String) : undefined,
        richtig: q.typ === "mc" ? +q.richtig || 0 : undefined, musterantwort: q.musterantwort ? String(q.musterantwort) : undefined, punkte: q.typ === "mc" ? 1 : Math.max(1, Math.min(5, +q.punkte || 3)),
      }));
      if (fragen.length < 2) throw new Error("Die KI hat zu wenige Fragen geliefert. Bitte noch einmal versuchen.");
      v.klausuren.unshift({ id: neueId("k"), zeit: jetzt(), fragen, antworten: null, punkte: null, max: fragen.reduce((s, q) => s + q.punkte, 0) });
      v.klausuren = v.klausuren.slice(0, 10);
      await speichern(f);
    });
  }
  async function klausurAbgeben(f, v, form) {
    const k = v.klausuren.find((x) => x.id === form.dataset.kid);
    if (!k || k.punkte != null) return;
    const antworten = k.fragen.map((q, i) => {
      const el = form.elements["q" + i];
      if (q.typ === "mc") { const w = [...form.querySelectorAll(`input[name=q${i}]`)].find((x) => x.checked); return w ? +w.value : null; }
      return (el?.value || "").trim();
    });
    if (antworten.every((a) => a === null || a === "")) { meldung("Beantworte mindestens eine Frage.", "fehler"); return; }
    await mitArbeit("Antworten werden bewertet …", async () => {
      const bewertung = {};
      let punkte = 0;
      const offen = [];
      k.fragen.forEach((q, i) => {
        if (q.typ === "mc") {
          const ok = antworten[i] === q.richtig;
          bewertung[i] = { punkte: ok ? q.punkte : 0, feedback: ok ? "Richtig." : `Falsch. Richtig wäre: ${q.optionen?.[q.richtig] ?? "?"}` };
          punkte += bewertung[i].punkte;
        } else offen.push({ i, frage: q.frage, musterantwort: q.musterantwort || "", max: q.punkte, antwort: antworten[i] || "" });
      });
      let kommentar = "";
      if (offen.length) {
        if (KI.kann()) {
          const r = await fragJSON(`${REGELN}\n\n${await kontext(f, v)}\n\nAUFTRAG: Bewerte diese Antworten einer Probeklausur streng, aber fair. Leere Antworten bekommen 0 Punkte. ` +
            `Gib je Frage Punkte (ganze Zahlen von 0 bis max) und ein kurzes Feedback (ein bis zwei Sätze: was stimmt, was fehlt). Dazu ein Gesamtkommentar mit den wichtigsten Lücken.\n\nANTWORTEN:\n${JSON.stringify(offen)}\n\n` +
            `Antworte NUR mit JSON: {"bewertungen":[{"i":2,"punkte":2,"feedback":"…"}],"kommentar":"…"}`);
          for (const q of offen) {
            const b = (r.bewertungen || []).find((x) => x.i === q.i) || {};
            const p = Math.max(0, Math.min(q.max, Math.round(+b.punkte || 0)));
            bewertung[q.i] = { punkte: p, feedback: String(b.feedback || "") };
            punkte += p;
          }
          kommentar = String(r.kommentar || "");
        } else throw new Error("Offene Fragen kann nur die KI bewerten. Sie ist in dieser Ansicht nicht verfügbar.");
      }
      k.antworten = antworten; k.bewertung = bewertung; k.punkte = punkte; k.kommentar = kommentar;
      const anteil = punkte / k.max;
      kiStand(v, anteil >= 0.85 ? 3 : anteil >= 0.6 ? 2 : 1, `Probeklausur ${punkte}/${k.max} Punkte (${Math.round(anteil * 100)} %)`);
      await speichern(f);
    });
  }
  async function notizErgaenzen(f, v) {
    await mitArbeit("Die KI prüft deine Notizen …", async () => {
      if (!(v.notiz || "").trim()) throw new Error("Schreib zuerst ein paar Notizen.");
      const text = await KI.frage(`${REGELN}\n\n${await kontext(f, v)}\n\nAUFTRAG: Vergleiche die Notizen der Person mit den Folien. Antworte mit Markdown: "Fehlt noch" (wichtige Inhalte der Folien, die in den Notizen nicht vorkommen, als Stichpunkte, mit Folienzahl) und "Prüfen" (Stellen in den Notizen, die den Folien widersprechen oder ungenau sind). Schreib nichts um.`);
      const stamp = new Date().toLocaleDateString("de-DE");
      v.notiz = (v.notiz || "").replace(/\s+$/, "") + `\n\n---\n**KI-Ergänzung (${stamp}):**\n\n` + text + "\n";
      await speichern(f);
    });
  }
  function chatWerkzeuge(f, v) {
    return [{ name: "lernstand_setzen", description: "Setzt den Lernstand dieser Vorlesung (0 offen, 1 angelesen, 2 verstanden, 3 sicher). Nur aufrufen, wenn die Person im Gespräch klar gezeigt hat, dass sie den Stoff auf dieser Stufe beherrscht oder nicht. Die Person kann den Wert später überschreiben.",
      inputSchema: { type: "object", properties: { stufe: { type: "integer", minimum: 0, maximum: 3 }, begruendung: { type: "string" } }, required: ["stufe", "begruendung"] },
      execute: async ({ stufe, begruendung }) => { kiStand(v, stufe, begruendung); await speichern(f); c.renderHaupt(); return { gesetzt: stufe, von: v.stand?.quelle }; } }];
  }
  async function chat(f, v, frage) {
    if (!KI.kann() || v.laufendeKi) return;
    v.chat ||= [];
    v.chat.push({ rolle: "du", text: frage, zeit: jetzt() });
    const antwort = { rolle: "ki", wer: "KI-Tutor", text: "", zeit: jetzt(), laeuft: true, werkzeuge: [] };
    v.chat.push(antwort);
    const ctrl = new AbortController();
    v.laufendeKi = ctrl;
    c.renderHaupt();
    try {
      const kt = `${REGELN}\n\n${await kontext(f, v)}\n\nStelle Verständnisfragen, wenn die Person abgefragt werden will, eine nach der anderen. Setze mit dem Werkzeug lernstand_setzen den Lernstand, wenn die Antworten der Person ihn klar belegen, und sag ihr das in einem Satz.`;
      const tools = chatWerkzeuge(f, v).map((w) => ({ ...w, execute: async (e) => { antwort.werkzeuge.push(`Lernstand gesetzt: ${STUFEN[e?.stufe]?.n ?? e?.stufe}`); return w.execute(e || {}); } }));
      antwort.text = await KI.frage(c.chatNachrichten(kt, v.chat), { signal: ctrl.signal, tools,
        onText: ({ text }) => { antwort.text = text; const el = c.$("#l-chat-letzte"); if (el) { el.innerHTML = md(text); const w = c.$("#l-chat"); if (w) w.scrollTop = w.scrollHeight; } } });
    } catch (e) {
      antwort.text = e.message === "abgebrochen" ? "*(abgebrochen)*" : `*KI-Fehler: ${e.message}*`;
    } finally {
      delete antwort.laeuft; v.laufendeKi = null;
      await speichern({ ...f, vorlesungen: f.vorlesungen.map((x) => ({ ...x, laufendeKi: undefined })) }).catch(() => {});
      await speichern(f);
      c.renderHaupt();
    }
  }

  // ------------------------------------------------------------------ Aktionen
  async function loeschenFolie(f, v, name) {
    const i = v.folien.findIndex((x) => x.name === name);
    if (i < 0) return;
    const [fo] = v.folien.splice(i, 1);
    await Ablage.papierkorb(`lernen/${f.ordner}/folien/${fo.name}`);
    await Ablage.loeschen(`lernen/${f.ordner}/texte/${fo.text}`);
    S.bytes.delete(`${f.id}/${fo.name}`); S.text.delete(`${f.id}/${fo.text}`);
    await speichern(f);
  }
  const speicherTimer = {};
  function notizAendern(fid, vid, wert) {
    const f = fach(fid), v = vorl(f, vid);
    if (!v) return;
    v.notiz = wert;
    clearTimeout(speicherTimer[vid]);
    speicherTimer[vid] = setTimeout(() => speichern(f), 700);
  }
  function eingabeFrage(titel, platz, wert = "") {
    return dialog(`<h2>${esc(titel)}</h2><form data-a="l-name-ok"><label class="zeile"><input class="feld" name="wert" value="${esc(wert)}" placeholder="${esc(platz)}" autocomplete="off"></label>
      <div class="unten"><button type="button" class="knopf" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">OK</button></div></form>`);
  }

  // Klicks. Gibt true zurück, wenn das Ereignis zu Lernen gehörte.
  async function klick(a, el) {
    const fid = el.dataset.fid, vid = el.dataset.vid;
    const f = fid ? fach(fid) : null;
    const v = f && vid ? vorl(f, vid) : null;
    switch (a) {
      case "l-fach": c.zeige({ art: "fach", fid }); return true;
      case "l-vl": c.zeige({ art: "vorlesung", fid, vid }); return true;
      case "l-fach-neu": {
        const w = await eingabeFrage("Neues Fach", "z. B. Zellbiologie");
        if (!w) return true;
        const neu = await fachAnlegen(w);
        c.zeige({ art: "fach", fid: neu.id });
        return true;
      }
      case "l-vl-neu": {
        const w = await eingabeFrage("Neue Vorlesung", "z. B. 3 Zellzyklus");
        if (!w) return true;
        const m = String(w).match(/^\s*(\d+)[.:)\s-]*(.*)$/);
        const nv = vorlesungAnlegen(f, m ? m[1] : null, m ? m[2] || `Vorlesung ${m[1]}` : w);
        nv.stand = { stufe: 0, quelle: "ki", zeit: jetzt() };
        await speichern(f);
        c.zeige({ art: "vorlesung", fid, vid: nv.id });
        return true;
      }
      case "l-stufe": v.stand = { stufe: +el.dataset.stufe, quelle: "manuell", zeit: jetzt() }; await speichern(f); c.renderHaupt(); c.renderSeite(); return true;
      case "l-ki-uebernehmen": v.stand = { ...v.ki, quelle: "ki" }; await speichern(f); c.renderHaupt(); return true;
      case "l-datei-waehlen": { const ziel = el.closest("#l-zone") || document; (ziel.querySelector("#l-datei") || c.$("#l-datei"))?.click(); return true; }
      case "l-notiz-datei": c.$("#l-notiz-wahl")?.click(); return true;
      case "l-notiz-ki": await notizErgaenzen(f, v); return true;
      case "l-lehrzettel": await lehrzettel(f, v); return true;
      case "l-klausur-neu": await klausurNeu(f, v); return true;
      case "l-frage": await chat(f, v, el.dataset.text); return true;
      case "l-folie-oeffnen": await Z.desktop.shell.openPath(Ablage.nativ(Ablage.abs(`lernen/${f.ordner}/folien/${el.dataset.name}`))); return true;
      case "l-folie-loeschen": if (await bestaetigen("Folie entfernen?", "Das PDF kommt in den Papierkorb.", "Entfernen")) { dialogZu(null); await loeschenFolie(f, v, el.dataset.name); c.renderHaupt(); } return true;
      case "l-vl-loeschen":
        if (await bestaetigen("Vorlesung löschen?", "Notizen, Lehrzettel, Klausuren und Folien dieser Vorlesung gehen verloren. Die PDFs kommen in den Papierkorb.", "Löschen")) {
          dialogZu(null);
          for (const fo of [...v.folien]) await loeschenFolie(f, v, fo.name);
          f.vorlesungen = f.vorlesungen.filter((x) => x.id !== vid);
          await speichern(f);
          c.zeige({ art: "fach", fid });
        }
        return true;
      case "l-fach-loeschen":
        if (await bestaetigen("Fach löschen?", `„${f.name}“ mit allen Vorlesungen, Notizen und Folien wird in den Papierkorb gelegt.`, "Löschen")) {
          dialogZu(null);
          await Ablage.papierkorb(`lernen/${f.ordner}`);
          S.faecher = S.faecher.filter((x) => x.id !== fid);
          c.zeige({ art: "lernen" });
        }
        return true;
      case "l-ordner": await Z.desktop.shell.openPath(Ablage.nativ(Ablage.abs(`lernen/${f.ordner}`))); return true;
      default: return false;
    }
  }

  async function absenden(form) {
    const a = form.dataset.a;
    if (a === "l-sortieren-ok") { await sortierenFertig(form); return true; }
    if (a === "l-name-ok") { dialogZu(form.elements.wert.value.trim() || null); return true; }
    const f = form.dataset.fid ? fach(form.dataset.fid) : null;
    const v = f && form.dataset.vid ? vorl(f, form.dataset.vid) : null;
    if (a === "l-klausur-ok") { await klausurAbgeben(f, v, form); return true; }
    if (a === "l-chat") {
      if (v.laufendeKi) { v.laufendeKi.abort(); return true; }
      const ein = c.$("#l-eingabe"), text = ein.value.trim();
      if (!text) return true;
      ein.value = ""; delete S.klausurEntwurf["c" + v.id];
      await chat(f, v, text);
      return true;
    }
    return false;
  }

  async function wahl(el) {
    if (el.id === "l-datei" && el.files?.length) {
      const z = el.closest("#l-zone");
      const liste = [...el.files]; el.value = "";
      await ablegenAnnehmen(liste, z?.dataset.fid || null, z?.dataset.vid || null);
      return true;
    }
    if (el.id === "l-notiz-wahl" && el.files?.length) {
      const a = Z.ansicht, f = fach(a.fid), v = vorl(f, a.vid);
      for (const d of el.files) v.notiz = (v.notiz || "").replace(/\s+$/, "") + `\n\n--- ${d.name} ---\n` + (await d.text());
      el.value = "";
      await speichern(f); c.renderHaupt();
      return true;
    }
    return false;
  }
  function eingabe(el) {
    if (el.id === "l-notiz") { notizAendern(el.dataset.fid, el.dataset.vid, el.value); return true; }
    if (el.id === "l-eingabe") { S.klausurEntwurf["c" + Z.ansicht.vid] = el.value; c.groesse?.(el); return true; }
    return false;
  }
  async function umbenennen(el) {
    const f = fach(el.dataset.fid);
    const name = el.textContent.trim().slice(0, 100);
    if (el.dataset.a === "l-fachname") {
      if (!f || !name || name === f.name) { if (f) el.textContent = f.name; return; }
      f.name = name; await speichern(f); c.renderSeite();
    } else if (el.dataset.a === "l-vltitel") {
      const v = vorl(f, el.dataset.vid);
      if (!v || !name || name === v.titel) { if (v) el.textContent = v.titel; return; }
      v.titel = name; await speichern(f);
    }
  }
  const istLernen = (a) => ["lernen", "fach", "vorlesung"].includes(a?.art);

  return { laden, ansicht, nach, klick, absenden, wahl, eingabe, umbenennen, ablegen: ablegenAnnehmen, istLernen,
    faecher: () => S.faecher, sortierWahl: (sel) => {       // „Neues Fach …“: Auswahlfeld wird zum Textfeld
      if (sel.value !== "__neu") return;
      const inp = document.createElement("input");
      inp.className = "feld"; inp.name = sel.name; inp.placeholder = "Name des neuen Fachs";
      sel.replaceWith(inp); inp.focus();
    } };
};
