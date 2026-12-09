/* BioLabor – Labore.
 * Praktika: Skripte (PDF) zusammenfassen, chemische Rechner, Messreihen auswerten.
 * Gespeichert wird in Dokumente/BioLabor/labore/<labor>/ (labor.json, skripte/, texte/).
 * Die Rechner und die Statistik laufen in JavaScript, brauchen also kein Python.
 * app.js übergibt den Kontext c (siehe lernen.js, gleiches Muster). */
"use strict";
window.LaboreModul = function (c) {
  const { Z, Ablage, KI, Motor, $, esc, md, meldung, dialog, dialogZu, bestaetigen, jetzt, kuerze, neueId, kurzname, seit, ICON } = c;

  const S = { labore: [], geladen: false, bytes: new Map(), text: new Map(), arbeit: null, rechner: {}, eingang: null };
  const labor = (lid) => S.labore.find((l) => l.id === lid);
  const versuch = (l, vid) => l?.versuche.find((v) => v.id === vid);
  const sortiert = (l) => [...l.versuche].sort((a, b) => (a.nr ?? 1e9) - (b.nr ?? 1e9) || String(a.titel).localeCompare(String(b.titel), "de"));
  const speichern = (l) => Ablage.schreibenJSON(`labore/${l.ordner}/labor.json`, l)
    .catch((e) => meldung("Speichern fehlgeschlagen: " + e.message, "fehler"));
  const zahl = (x, st = 2) => (x == null || !Number.isFinite(x) ? "–" : Number(x).toLocaleString("de-DE", { minimumFractionDigits: st, maximumFractionDigits: st }));

  /* Zahlen über viele Größenordnungen lesbar machen: 0,0000123 → 1,23·10⁻⁵ */
  function zahlAuto(x, stellen = 4) {
    if (x == null || !Number.isFinite(x)) return "–";
    const a = Math.abs(x);
    if (a !== 0 && (a < 1e-4 || a >= 1e7)) {
      const e = Math.floor(Math.log10(a));
      const m = x / Math.pow(10, e);
      const hoch = String(e).replace("-", "⁻").replace(/[0-9]/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+d]);
      return `${zahl(m, 2)}·10${hoch}`;
    }
    const st = a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.1 ? 4 : stellen + 1;
    const t = zahl(x, st);
    return t.includes(",") ? t.replace(/0+$/, "").replace(/,$/, "") : t;
  }

  // ==================================================================
  // Laden und Anlegen
  // ==================================================================
  async function laden() {
    const liste = [];
    for (const e of await Ablage.liste("labore")) {
      if (!e.ordner) continue;
      const l = await Ablage.lesenJSON(`labore/${e.name}/labor.json`);
      if (l && l.id) { l.ordner = e.name; liste.push(l); }
    }
    const bekannt = new Set(liste.map((l) => l.id));
    S.labore = [...liste, ...S.labore.filter((l) => !bekannt.has(l.id))];
    S.geladen = true;
  }

  async function laborAnlegen(name) {
    const id = neueId("lb");
    const l = { id, name: String(name).trim().slice(0, 80) || "Neues Praktikum", ordner: `${kurzname(name, 30)}_${id.slice(-5)}`,
      erstellt: jetzt(), versuche: [] };
    S.labore.push(l);
    await speichern(l);
    return l;
  }

  function versuchAnlegen(l, nr, titel) {
    const v = { id: neueId("vs"), nr: nr == null || nr === "" || isNaN(+nr) ? null : +nr,
      titel: (titel || "Neuer Versuch").trim().slice(0, 100), skripte: [], zusammenfassung: null,
      protokoll: "", mess: { titel: "", x: "Konzentration", y: "Messwert", einheitX: "", einheitY: "", roh: "", unbekannt: "" },
      auswertung: null, chat: [], erledigt: false };
    l.versuche.push(v);
    return v;
  }

  // ==================================================================
  // Chemische Rechner
  // ==================================================================
  // Einheiten als [Faktor zur Basiseinheit, Beschriftung]
  const EH = {
    volumen: [[1, "l"], [1e-3, "ml"], [1e-6, "µl"]],
    konz: [[1, "mol/l"], [1e-3, "mmol/l"], [1e-6, "µmol/l"], [1e-9, "nmol/l"]],
    masse: [[1, "g"], [1e-3, "mg"], [1e-6, "µg"], [1e-9, "ng"]],
    massenkonz: [[1, "g/l"], [1e-3, "mg/l"], [1, "mg/ml"], [1e-3, "µg/ml"]],
  };

  const num = (w, k) => {
    const t = String(w[k] ?? "").trim().replace(",", ".");
    if (!t) return null;
    const x = Number(t);
    return Number.isFinite(x) ? x : null;
  };
  const einheit = (id, k, liste) => liste[S.rechner[id]?.einheit?.[k] ?? 0];
  const wert = (id, w, k, liste) => { const x = num(w, k); return x == null ? null : x * einheit(id, k, liste)[0]; };
  const label = (id, k, liste) => einheit(id, k, liste)[1];

  function fehlt(werte, keys) {
    const leer = keys.filter((k) => werte[k] == null);
    return leer;
  }

  const RECHNER = [
    {
      id: "verduennung", titel: "Verdünnung (c₁·V₁ = c₂·V₂)",
      hinweis: "Lass genau ein Feld leer, das wird berechnet. Beide Konzentrationen in derselben Einheit.",
      felder: [["c1", "Konzentration Stammlösung c₁", "konz"], ["v1", "Volumen Stammlösung V₁", "volumen", null, 1],
        ["c2", "Konzentration gewünscht c₂", "konz"], ["v2", "Endvolumen V₂", "volumen", null, 1]],
      rechne(id, w) {
        const g = { c1: wert(id, w, "c1", EH.konz), v1: wert(id, w, "v1", EH.volumen),
          c2: wert(id, w, "c2", EH.konz), v2: wert(id, w, "v2", EH.volumen) };
        const leer = fehlt(g, ["c1", "v1", "c2", "v2"]);
        if (leer.length !== 1) return { fehler: `Genau ein Feld muss leer bleiben (gerade ${leer.length}).` };
        const k = leer[0];
        if (k === "v1") g.v1 = (g.c2 * g.v2) / g.c1;
        else if (k === "v2") g.v2 = (g.c1 * g.v1) / g.c2;
        else if (k === "c1") g.c1 = (g.c2 * g.v2) / g.v1;
        else g.c2 = (g.c1 * g.v1) / g.v2;
        if (!Number.isFinite(g[k]) || g[k] <= 0) return { fehler: "Das ergibt keinen sinnvollen Wert (Division durch 0?)." };
        const faktor = g.c1 / g.c2;
        const nameVon = { c1: "c₁", v1: "V₁", c2: "c₂", v2: "V₂" }[k];
        const einheitVon = k === "c1" || k === "c2" ? label(id, k, EH.konz) : label(id, k, EH.volumen);
        const teiler = k === "c1" || k === "c2" ? einheit(id, k, EH.konz)[0] : einheit(id, k, EH.volumen)[0];
        const zeilen = [[nameVon, `${zahlAuto(g[k] / teiler)} ${einheitVon}`]];
        if (g.v2 > g.v1) {
          const lab = label(id, "v2", EH.volumen), f = einheit(id, "v2", EH.volumen)[0];
          zeilen.push(["Lösungsmittel zugeben", `${zahlAuto((g.v2 - g.v1) / f)} ${lab}`]);
        }
        zeilen.push(["Verdünnungsfaktor", `1 : ${zahlAuto(faktor)}`]);
        return { zeilen, weg: [`${nameVon} aus c₁·V₁ = c₂·V₂ umgestellt.`,
          `c₁ = ${zahlAuto(g.c1)} mol/l, V₁ = ${zahlAuto(g.v1 * 1000)} ml, c₂ = ${zahlAuto(g.c2)} mol/l, V₂ = ${zahlAuto(g.v2 * 1000)} ml`] };
      },
    },
    {
      id: "molaritaet", titel: "Masse, Molarität, Volumen (m = c·V·M)",
      hinweis: "Lass genau ein Feld leer. M ist die molare Masse in g/mol.",
      felder: [["m", "Masse m", "masse"], ["c", "Konzentration c", "konz"], ["v", "Volumen V", "volumen", null, 1], ["M", "Molare Masse M (g/mol)", null]],
      rechne(id, w) {
        const g = { m: wert(id, w, "m", EH.masse), c: wert(id, w, "c", EH.konz), v: wert(id, w, "v", EH.volumen), M: num(w, "M") };
        const leer = fehlt(g, ["m", "c", "v", "M"]);
        if (leer.length !== 1) return { fehler: `Genau ein Feld muss leer bleiben (gerade ${leer.length}).` };
        const k = leer[0];
        if (k === "m") g.m = g.c * g.v * g.M;
        else if (k === "c") g.c = g.m / (g.v * g.M);
        else if (k === "v") g.v = g.m / (g.c * g.M);
        else g.M = g.m / (g.c * g.v);
        if (!Number.isFinite(g[k]) || g[k] <= 0) return { fehler: "Das ergibt keinen sinnvollen Wert." };
        const faktor = k === "m" ? einheit(id, "m", EH.masse)[0] : k === "c" ? einheit(id, "c", EH.konz)[0] : k === "v" ? einheit(id, "v", EH.volumen)[0] : 1;
        const lab = k === "m" ? label(id, "m", EH.masse) : k === "c" ? label(id, "c", EH.konz) : k === "v" ? label(id, "v", EH.volumen) : "g/mol";
        const zeilen = [[{ m: "Masse m", c: "Konzentration c", v: "Volumen V", M: "Molare Masse M" }[k], `${zahlAuto(g[k] / faktor)} ${lab}`]];
        zeilen.push(["Stoffmenge n = c·V", `${zahlAuto(g.c * g.v * 1000)} mmol`]);
        return { zeilen, weg: [`m = c · V · M, nach ${k} umgestellt.`,
          `c = ${zahlAuto(g.c)} mol/l · V = ${zahlAuto(g.v)} l · M = ${zahlAuto(g.M)} g/mol`] };
      },
    },
    {
      id: "einwaage", titel: "Einwaage mit Reinheit und Hydratwasser",
      hinweis: "Rechnet die Masse, die du abwiegen musst. Reinheit und Hydratform werden mitgerechnet.",
      felder: [["c", "Gewünschte Konzentration c", "konz"], ["v", "Volumen der Lösung V", "volumen", null, 1],
        ["M", "Molare Masse der wasserfreien Form (g/mol)", null], ["Mh", "Molare Masse der Form im Gefäß, z. B. Dihydrat (g/mol, leer = gleich)", null],
        ["rein", "Reinheit (%)", null]],
      rechne(id, w) {
        const cc = wert(id, w, "c", EH.konz), v = wert(id, w, "v", EH.volumen), M = num(w, "M");
        const Mh = num(w, "Mh") || M, rein = num(w, "rein") ?? 100;
        if (cc == null || v == null || M == null) return { fehler: "Konzentration, Volumen und molare Masse brauche ich." };
        if (rein <= 0 || rein > 100) return { fehler: "Die Reinheit muss zwischen 0 und 100 % liegen." };
        const nMol = cc * v;
        const masse = (nMol * Mh) / (rein / 100);
        return {
          zeilen: [["Abzuwiegen", `${zahlAuto(masse)} g  (${zahlAuto(masse * 1000)} mg)`],
            ["Stoffmenge", `${zahlAuto(nMol * 1000)} mmol`],
            ["ohne Reinheitskorrektur", `${zahlAuto(nMol * Mh)} g`]],
          weg: [`n = c · V = ${zahlAuto(cc)} mol/l · ${zahlAuto(v)} l = ${zahlAuto(nMol * 1000)} mmol`,
            `m = n · M(Form im Gefäß) / (Reinheit) = ${zahlAuto(nMol)} mol · ${zahlAuto(Mh)} g/mol / ${zahl(rein / 100, 3)}`],
          hinweis: Mh !== M ? "Gerechnet wurde mit der molaren Masse der Form im Gefäß (mit Hydratwasser). Die Stoffmenge bleibt gleich." : "",
        };
      },
    },
    {
      id: "prozent", titel: "Prozent (w/v) und molar umrechnen",
      hinweis: "w/v in Prozent heißt g pro 100 ml. Lass Prozent oder Konzentration leer.",
      felder: [["p", "Anteil (% w/v)", null], ["cc", "Konzentration", "konz"], ["M", "Molare Masse M (g/mol)", null]],
      rechne(id, w) {
        const p = num(w, "p"), cc = wert(id, w, "cc", EH.konz), M = num(w, "M");
        if (M == null || M <= 0) return { fehler: "Die molare Masse brauche ich." };
        if (p != null && cc == null) {
          const gl = p * 10;                       // % w/v -> g/l
          const mol = gl / M;
          return { zeilen: [["Massenkonzentration", `${zahlAuto(gl)} g/l  (${zahlAuto(gl)} mg/ml)`],
            ["Stoffmengenkonzentration", `${zahlAuto(mol)} mol/l  (${zahlAuto(mol * 1000)} mmol/l)`]],
            weg: [`${zahl(p, 2)} % (w/v) = ${zahl(p, 2)} g / 100 ml = ${zahlAuto(gl)} g/l`, `c = (g/l) / M = ${zahlAuto(gl)} / ${zahlAuto(M)}`] };
        }
        if (cc != null) {
          const gl = cc * M;
          return { zeilen: [["Massenkonzentration", `${zahlAuto(gl)} g/l`], ["Anteil", `${zahlAuto(gl / 10)} % (w/v)`]],
            weg: [`g/l = c · M = ${zahlAuto(cc)} mol/l · ${zahlAuto(M)} g/mol`, `% (w/v) = (g/l) / 10`] };
        }
        return { fehler: "Gib Prozent oder Konzentration ein (eins von beiden leer lassen)." };
      },
    },
    {
      id: "reihe", titel: "Verdünnungsreihe",
      hinweis: "Jede Stufe wird aus der vorherigen verdünnt. Das Endvolumen ist das Volumen je Röhrchen.",
      felder: [["c0", "Ausgangskonzentration", "konz"], ["faktor", "Verdünnungsfaktor je Stufe (z. B. 10)", null],
        ["stufen", "Zahl der Stufen", null], ["vend", "Volumen je Röhrchen", "volumen", null, 1]],
      rechne(id, w) {
        const c0 = wert(id, w, "c0", EH.konz), f = num(w, "faktor"), n = num(w, "stufen"), ve = wert(id, w, "vend", EH.volumen);
        if (c0 == null || f == null || n == null || ve == null) return { fehler: "Alle vier Felder brauche ich." };
        if (f <= 1 || n < 1 || n > 24) return { fehler: "Faktor muss größer 1 sein, Stufen zwischen 1 und 24." };
        const vU = ve / f, vL = ve - vU;
        const lab = label(id, "vend", EH.volumen), fv = einheit(id, "vend", EH.volumen)[0];
        const zeilen = [];
        for (let i = 1; i <= n; i++) {
          const ci = c0 / Math.pow(f, i);
          zeilen.push([`Stufe ${i} (1:${zahlAuto(Math.pow(f, i))})`,
            `${zahlAuto(ci)} mol/l · aus Stufe ${i - 1}: ${zahlAuto(vU / fv)} ${lab} + ${zahlAuto(vL / fv)} ${lab} Lösungsmittel`]);
        }
        return { zeilen, weg: [`Je Stufe: ${zahlAuto(vU / fv)} ${lab} der vorherigen Lösung auf ${zahlAuto(ve / fv)} ${lab} auffüllen.`,
          `Stufe 0 ist die Ausgangslösung mit ${zahlAuto(c0)} mol/l.`],
          hinweis: "Zwischen den Stufen gut mischen und die Pipettenspitze wechseln, sonst wird die Reihe zu konzentriert." };
      },
    },
    {
      id: "titration", titel: "Titration auswerten",
      hinweis: "z ist die Äquivalentzahl: 1 bei HCl/NaOH, 2 bei H₂SO₄ oder Ca²⁺ mit EDTA 1:1 bleibt 1.",
      felder: [["ct", "Konzentration der Titrationslösung", "konz"], ["vt", "Verbrauch bis zum Umschlag", "volumen", null, 1],
        ["zt", "z der Titrationslösung", null], ["vp", "Volumen der Probe", "volumen", null, 1], ["zp", "z der Probe", null],
        ["M", "Molare Masse der Probe (g/mol, optional)", null]],
      rechne(id, w) {
        const ct = wert(id, w, "ct", EH.konz), vt = wert(id, w, "vt", EH.volumen), vp = wert(id, w, "vp", EH.volumen);
        const zt = num(w, "zt") ?? 1, zp = num(w, "zp") ?? 1, M = num(w, "M");
        if (ct == null || vt == null || vp == null) return { fehler: "Konzentration und Verbrauch der Titrationslösung sowie das Probenvolumen brauche ich." };
        if (vp <= 0) return { fehler: "Das Probenvolumen muss größer als 0 sein." };
        const nT = ct * vt * zt;                        // Äquivalente
        const cp = nT / (zp * vp);
        const zeilen = [["Äquivalente verbraucht", `${zahlAuto(nT * 1000)} mmol`],
          ["Konzentration der Probe", `${zahlAuto(cp)} mol/l  (${zahlAuto(cp * 1000)} mmol/l)`]];
        if (M) zeilen.push(["Gehalt", `${zahlAuto(cp * M)} g/l  (${zahlAuto(cp * M * vp)} g in der Probe)`]);
        return { zeilen, weg: [`n(Äquivalente) = c(T) · V(T) · z(T) = ${zahlAuto(ct)} · ${zahlAuto(vt)} · ${zt}`,
          `c(Probe) = n / (z(Probe) · V(Probe)) = ${zahlAuto(nT)} / (${zp} · ${zahlAuto(vp)})`],
          hinweis: "Gerechnet wird der Äquivalenzpunkt. Bei Indikatoren liegt der Umschlagpunkt etwas daneben; der Fehler ist meist unter 1 %." };
      },
    },
    {
      id: "ph", titel: "pH-Wert",
      hinweis: "Starke Säuren und Basen über die Konzentration, schwache über pKs, Puffer über Henderson-Hasselbalch.",
      felder: [["art", "Art", null, ["starke Säure", "starke Base", "schwache Säure", "schwache Base", "Puffer"]],
        ["cc", "Konzentration (Säure oder Base)", "konz"], ["pk", "pKs der Säure (bei Base: pKs der korrespondierenden Säure)", null],
        ["cs", "Konzentration des Salzes / der Base (nur Puffer)", "konz"]],
      rechne(id, w) {
        const art = String(w.art || "starke Säure"), cc = wert(id, w, "cc", EH.konz), pk = num(w, "pk"), cs = wert(id, w, "cs", EH.konz);
        const kw = 14;
        if (art === "starke Säure" || art === "starke Base") {
          if (cc == null || cc <= 0) return { fehler: "Die Konzentration brauche ich." };
          const ph = art === "starke Säure" ? -Math.log10(cc) : kw + Math.log10(cc);
          const grob = cc < 1e-6;
          return { zeilen: [["pH", zahl(ph, 2)], ["pOH", zahl(kw - ph, 2)]],
            weg: [art === "starke Säure" ? `pH = −log c(H₃O⁺) = −log ${zahlAuto(cc)}` : `pOH = −log c(OH⁻); pH = 14 − pOH`],
            hinweis: grob ? "Unter etwa 10⁻⁶ mol/l trägt das Wasser selbst bei; die einfache Formel stimmt dann nicht mehr." : "Annahme: vollständige Dissoziation, 25 °C, Aktivitäten gleich Konzentrationen." };
        }
        if (art === "schwache Säure" || art === "schwache Base") {
          if (cc == null || pk == null) return { fehler: "Konzentration und pKs brauche ich." };
          if (art === "schwache Säure") {
            const ks = Math.pow(10, -pk);
            const h = (-ks + Math.sqrt(ks * ks + 4 * ks * cc)) / 2;    // exakte Lösung der quadratischen Gleichung
            const naeh = 0.5 * (pk - Math.log10(cc));
            return { zeilen: [["pH", zahl(-Math.log10(h), 2)], ["pH nach Näherungsformel", zahl(naeh, 2)],
              ["Dissoziationsgrad", `${zahl((h / cc) * 100, 1)} %`]],
              weg: [`Ks = 10^(−pKs) = ${zahlAuto(ks)}`, `Ks = c(H⁺)²/(c₀ − c(H⁺)) exakt gelöst`, `Näherung: pH = ½(pKs − log c₀)`],
              hinweis: "Die Näherungsformel gilt nur, wenn wenig dissoziiert ist (Dissoziationsgrad unter etwa 5 %)." };
          }
          const kb = Math.pow(10, -(kw - pk));
          const oh = (-kb + Math.sqrt(kb * kb + 4 * kb * cc)) / 2;
          return { zeilen: [["pH", zahl(kw + Math.log10(oh), 2)], ["pOH", zahl(-Math.log10(oh), 2)]],
            weg: [`pKb = 14 − pKs = ${zahl(kw - pk, 2)}`, `Kb = c(OH⁻)²/(c₀ − c(OH⁻)) exakt gelöst`] };
        }
        if (cc == null || cs == null || pk == null) return { fehler: "Für einen Puffer brauche ich pKs, Säure- und Salzkonzentration." };
        const ph = pk + Math.log10(cs / cc);
        const anteil = Math.min(cc, cs) / (cc + cs);
        return { zeilen: [["pH", zahl(ph, 2)], ["Verhältnis Base/Säure", `1 : ${zahlAuto(cc / cs)}`],
          ["Pufferkapazität", anteil > 0.25 ? "gut (pH liegt nahe am pKs)" : "schwach (ein Partner ist stark in der Unterzahl)"]],
          weg: [`pH = pKs + log(c(Base)/c(Säure)) = ${zahl(pk, 2)} + log(${zahlAuto(cs)}/${zahlAuto(cc)})`],
          hinweis: "Henderson-Hasselbalch, 25 °C. Der Puffer wirkt gut im Bereich pKs ± 1." };
      },
    },
    {
      id: "photometer", titel: "Photometrie (Lambert-Beer, A₂₆₀)",
      hinweis: "Oben Lambert-Beer für beliebige Stoffe, unten Nukleinsäuren und Proteine aus der Absorption.",
      felder: [["a", "Absorption A (Extinktion)", null], ["eps", "ε in l/(mol·cm) (für Lambert-Beer)", null],
        ["d", "Schichtdicke d (cm)", null], ["art", "Probe (für A₂₆₀)", null, ["dsDNA", "ssDNA", "RNA", "Oligonukleotid", "Protein (A₂₈₀, ε unbekannt)"]],
        ["verd", "Verdünnungsfaktor der Messprobe", null], ["a280", "A₂₈₀ (für die Reinheit, optional)", null],
        ["a230", "A₂₃₀ (optional)", null]],
      rechne(id, w) {
        const a = num(w, "a"), eps = num(w, "eps"), d = num(w, "d") ?? 1, verd = num(w, "verd") ?? 1;
        const art = String(w.art || "dsDNA"), a280 = num(w, "a280"), a230 = num(w, "a230");
        if (a == null) return { fehler: "Die Absorption A brauche ich." };
        const zeilen = [], weg = [];
        if (eps) {
          const cmol = a / (eps * d);
          zeilen.push(["Konzentration (Lambert-Beer)", `${zahlAuto(cmol)} mol/l  (${zahlAuto(cmol * 1e6)} µmol/l)`]);
          if (verd !== 1) zeilen.push(["in der Originalprobe", `${zahlAuto(cmol * verd)} mol/l`]);
          weg.push(`c = A / (ε · d) = ${zahl(a, 3)} / (${zahlAuto(eps)} · ${zahl(d, 2)} cm)`);
        }
        const FAKTOR = { dsDNA: 50, ssDNA: 33, RNA: 40, Oligonukleotid: 33 };
        if (FAKTOR[art]) {
          const konz = (a / d) * FAKTOR[art] * verd;
          zeilen.push([`Konzentration ${art}`, `${zahlAuto(konz)} µg/ml  (${zahlAuto(konz)} ng/µl)`]);
          weg.push(`c = A₂₆₀ · ${FAKTOR[art]} µg/ml · Verdünnung / d  (A = 1 entspricht ${FAKTOR[art]} µg/ml ${art})`);
        }
        if (a280 && a280 > 0) {
          const r = a / a280;
          const soll = art === "RNA" ? "etwa 2,0" : "etwa 1,8";
          zeilen.push(["A₂₆₀/A₂₈₀", `${zahl(r, 2)} (erwartet ${soll})`]);
          if (r < (art === "RNA" ? 1.8 : 1.6)) zeilen.push(["Hinweis", "deutlich zu niedrig: Protein- oder Phenolrest möglich"]);
        }
        if (a230 && a230 > 0) zeilen.push(["A₂₆₀/A₂₃₀", `${zahl(a / a230, 2)} (gut ab etwa 2,0)`]);
        if (!zeilen.length) return { fehler: "Gib ε für Lambert-Beer ein oder wähle eine Probenart für A₂₆₀." };
        return { zeilen, weg, hinweis: "Die A₂₆₀-Faktoren gelten für neutralen pH und saubere Proben; sie sind Richtwerte, keine exakten Konstanten. A über 1,5 besser verdünnt messen, dort ist der Zusammenhang nicht mehr linear." };
      },
    },
    {
      id: "zentrifuge", titel: "Zentrifuge: rpm und g umrechnen",
      hinweis: "Lass rpm oder g leer. Der Radius ist der Abstand von der Achse zum Boden des Röhrchens.",
      felder: [["r", "Radius r (cm)", null], ["rpm", "Drehzahl (1/min)", null], ["g", "Beschleunigung (× g, RCF)", null]],
      rechne(id, w) {
        const r = num(w, "r"), rpm = num(w, "rpm"), g = num(w, "g");
        if (r == null || r <= 0) return { fehler: "Den Radius in cm brauche ich." };
        if (rpm != null && g == null) {
          const rcf = 1.118e-5 * r * rpm * rpm;
          return { zeilen: [["Beschleunigung", `${zahlAuto(rcf)} × g`]], weg: [`RCF = 1,118·10⁻⁵ · r[cm] · n[1/min]² = 1,118·10⁻⁵ · ${zahl(r, 1)} · ${zahlAuto(rpm)}²`] };
        }
        if (g != null) {
          const n = Math.sqrt(g / (1.118e-5 * r));
          return { zeilen: [["Drehzahl", `${zahlAuto(n)} 1/min`]], weg: [`n = √(RCF / (1,118·10⁻⁵ · r)) = √(${zahlAuto(g)} / (1,118·10⁻⁵ · ${zahl(r, 1)}))`] };
        }
        return { fehler: "Gib Drehzahl oder Beschleunigung ein." };
      },
    },
    {
      id: "pcr", titel: "PCR-Ansatz und Pipettierplan",
      hinweis: "Stammlösung und Zielkonzentration jeweils in derselben Einheit eintragen (z. B. 10 und 0,2 für mM dNTPs).",
      felder: [["n", "Zahl der Reaktionen", null], ["vol", "Volumen je Reaktion (µl)", null], ["ueber", "Überschuss (%)", null],
        ["puffer_s", "Puffer: Stamm (×)", null], ["puffer_z", "Puffer: Ziel (×)", null],
        ["dntp_s", "dNTPs: Stamm (mM)", null], ["dntp_z", "dNTPs: Ziel (mM)", null],
        ["prim_s", "Primer je Primer: Stamm (µM)", null], ["prim_z", "Primer je Primer: Ziel (µM)", null],
        ["pol_s", "Polymerase: Stamm (U/µl)", null], ["pol_z", "Polymerase: Ziel (U je Reaktion)", null],
        ["templ", "Template je Reaktion (µl)", null]],
      rechne(id, w) {
        const n = num(w, "n") ?? 1, vol = num(w, "vol") ?? 25, ueber = num(w, "ueber") ?? 10;
        if (n < 1 || vol <= 0) return { fehler: "Zahl der Reaktionen und Volumen je Reaktion brauche ich." };
        const teile = [];
        const dazu = (name, vje) => { if (vje != null && Number.isFinite(vje) && vje > 0) teile.push({ name, vje }); };
        const paar = (sk, zk) => { const s = num(w, sk), z = num(w, zk); return s && z ? (z / s) * vol : null; };
        dazu("Puffer", paar("puffer_s", "puffer_z"));
        dazu("dNTPs", paar("dntp_s", "dntp_z"));
        const vp = paar("prim_s", "prim_z");
        dazu("Primer vorwärts", vp);
        dazu("Primer rückwärts", vp);
        const ps = num(w, "pol_s"), pz = num(w, "pol_z");
        dazu("Polymerase", ps && pz ? pz / ps : null);
        const templ = num(w, "templ") ?? 1;
        const summeMix = teile.reduce((s, t) => s + t.vje, 0);
        const wasser = vol - summeMix - templ;
        if (wasser < 0) return { fehler: `Die Komponenten brauchen schon ${zahl(summeMix + templ, 2)} µl, mehr als das Reaktionsvolumen (${zahl(vol, 1)} µl).` };
        const faktor = n * (1 + ueber / 100);
        const zeilen = [...teile.map((t) => [t.name, `${zahl(t.vje, 2)} µl je Ansatz · ${zahl(t.vje * faktor, 1)} µl in den Mastermix`]),
          ["Wasser", `${zahl(wasser, 2)} µl je Ansatz · ${zahl(wasser * faktor, 1)} µl in den Mastermix`],
          ["Mastermix gesamt", `${zahl((vol - templ) * faktor, 1)} µl für ${zahl(n, 0)} Reaktionen (+${zahl(ueber, 0)} % Überschuss)`],
          ["Je Reaktionsgefäß", `${zahl(vol - templ, 1)} µl Mastermix + ${zahl(templ, 1)} µl Template`]];
        return { zeilen, weg: ["V(Komponente) = Zielkonzentration / Stammkonzentration · Reaktionsvolumen",
          "Der Überschuss deckt das ab, was beim Pipettieren an den Spitzen bleibt."],
          hinweis: "Mastermix ohne Template ansetzen, kalt halten und erst zum Schluss die Polymerase zugeben." };
      },
    },
  ];

  // ==================================================================
  // Statistik für die Auswertung
  // ==================================================================
  // t-Werte, zweiseitig, 95 % Konfidenz, nach Freiheitsgraden
  const T95 = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
    11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131, 16: 2.120, 17: 2.110, 18: 2.101, 19: 2.093, 20: 2.086,
    21: 2.080, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.060, 26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
    40: 2.021, 50: 2.009, 60: 2.000, 80: 1.990, 100: 1.984 };
  function tWert(df) {
    if (df < 1) return NaN;
    if (T95[df]) return T95[df];
    const stufen = Object.keys(T95).map(Number).sort((a, b) => a - b);
    const passend = stufen.filter((s) => s <= df).pop();
    return df > 100 ? 1.96 : T95[passend];
  }

  function kennwerte(werte) {
    const n = werte.length;
    if (!n) return null;
    const mittel = werte.reduce((s, x) => s + x, 0) / n;
    const sd = n > 1 ? Math.sqrt(werte.reduce((s, x) => s + (x - mittel) ** 2, 0) / (n - 1)) : NaN;
    const sem = n > 1 ? sd / Math.sqrt(n) : NaN;
    const sortiert = [...werte].sort((a, b) => a - b);
    const median = n % 2 ? sortiert[(n - 1) / 2] : (sortiert[n / 2 - 1] + sortiert[n / 2]) / 2;
    return { n, mittel, sd, sem, median, min: sortiert[0], max: sortiert[n - 1],
      vk: n > 1 && mittel !== 0 ? (sd / Math.abs(mittel)) * 100 : NaN,
      ki: n > 1 ? tWert(n - 1) * sem : NaN };
  }

  function regression(punkte) {
    const n = punkte.length;
    if (n < 3) return null;
    const xm = punkte.reduce((s, p) => s + p.x, 0) / n;
    const ym = punkte.reduce((s, p) => s + p.y, 0) / n;
    const sxx = punkte.reduce((s, p) => s + (p.x - xm) ** 2, 0);
    const syy = punkte.reduce((s, p) => s + (p.y - ym) ** 2, 0);
    const sxy = punkte.reduce((s, p) => s + (p.x - xm) * (p.y - ym), 0);
    if (sxx === 0) return null;
    const m = sxy / sxx, b = ym - m * xm;
    const rest = punkte.reduce((s, p) => s + (p.y - (m * p.x + b)) ** 2, 0);
    const df = n - 2;
    const syx = Math.sqrt(rest / df);                     // Reststandardabweichung
    const sm = syx / Math.sqrt(sxx);
    const sb = syx * Math.sqrt(1 / n + (xm * xm) / sxx);
    const r2 = syy === 0 ? NaN : 1 - rest / syy;
    const t = tWert(df);
    return { n, m, b, r2, syx, sm, sb, df, xm, ym, sxx,
      kiM: t * sm, kiB: t * sb, lod: (3.3 * syx) / Math.abs(m), loq: (10 * syx) / Math.abs(m) };
  }

  /* Rückrechnung einer unbekannten Probe über die Standardkurve, mit Unsicherheit
     s(x₀) = s(y|x)/|m| · √(1/k + 1/n + (y₀ − ȳ)²/(m²·Sxx)), k = Zahl der Messungen der Probe */
  function rueckrechnen(R, y0, k = 1) {
    if (!R || !Number.isFinite(y0)) return null;
    const x0 = (y0 - R.b) / R.m;
    const s = (R.syx / Math.abs(R.m)) * Math.sqrt(1 / k + 1 / R.n + ((y0 - R.ym) ** 2) / (R.m * R.m * R.sxx));
    return { x0, s, ki: tWert(R.df) * s, drin: true };
  }

  // Messdaten einlesen: Zeilen "x  y1  y2 …"; Dezimalkomma erlaubt; Kopfzeilen werden übersprungen
  function lesen(text) {
    const zeilen = String(text || "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
    const punkte = [], gruppen = [], fehlerhaft = [];
    for (const z of zeilen) {
      const roh = z.split(/[;\t]|,(?=\s)|\s{1,}/).map((t) => t.trim()).filter((t) => t !== "");
      const zahlen = roh.map((t) => Number(t.replace(/\s/g, "").replace(",", ".")));
      if (!zahlen.length || zahlen.some((x) => !Number.isFinite(x))) { fehlerhaft.push(z); continue; }
      if (zahlen.length === 1) { gruppen.push({ x: null, ys: [zahlen[0]] }); punkte.push({ x: gruppen.length, y: zahlen[0] }); continue; }
      const x = zahlen[0], ys = zahlen.slice(1);
      gruppen.push({ x, ys });
      for (const y of ys) punkte.push({ x, y });
    }
    const nurEineSpalte = gruppen.length > 0 && gruppen.every((g) => g.x === null);
    return { punkte, gruppen, fehlerhaft, nurEineSpalte };
  }

  function auswerten(v) {
    const m = v.mess || {};
    const D = lesen(m.roh);
    if (!D.gruppen.length) return { leer: true, fehlerhaft: D.fehlerhaft };
    const alleY = D.gruppen.flatMap((g) => g.ys);
    const A = { gesamt: kennwerte(alleY), gruppen: D.gruppen.map((g) => ({ x: g.x, ...kennwerte(g.ys) })),
      fehlerhaft: D.fehlerhaft, nurEineSpalte: D.nurEineSpalte, punkte: D.punkte };
    if (!D.nurEineSpalte) A.regression = regression(D.punkte);
    if (A.regression && m.unbekannt?.trim()) {
      A.proben = [];
      for (const z of String(m.unbekannt).split(/\r?\n/).map((t) => t.trim()).filter(Boolean)) {
        const teile = z.split(/[;\t]|,(?=\s)|\s{2,}/).map((t) => t.trim());
        const name = teile.length > 1 && Number.isNaN(Number(teile[0].replace(",", "."))) ? teile.shift() : `Probe ${A.proben.length + 1}`;
        const ys = teile.flatMap((t) => t.split(/\s+/)).map((t) => Number(t.replace(",", "."))).filter(Number.isFinite);
        if (!ys.length) continue;
        const y = ys.reduce((s, x) => s + x, 0) / ys.length;
        const r = rueckrechnen(A.regression, y, ys.length);
        const R = A.regression;
        const xs = A.punkte.map((p) => p.x);
        r.drin = r.x0 >= Math.min(...xs) && r.x0 <= Math.max(...xs);
        A.proben.push({ name, y, k: ys.length, ...r });
      }
    }
    return A;
  }

  // ==================================================================
  // Skripte lesen (PDF über pypdf in Pyodide)
  // ==================================================================
  async function pdfLesen(name, bytes) {
    const pfad = "/tmp/skript.pdf";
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

  async function skripteAblegen(l, v, dateien) {
    for (const d of dateien) {
      S.arbeit = { text: `Skript wird gelesen: ${d.name}` };
      c.renderHaupt();
      let r;
      try { r = await pdfLesen(d.name, d.bytes); } catch (f) { meldung(f.message, "fehler"); continue; }
      const text = r.texte.map((t, k) => `[Seite ${k + 1}]\n${t.trim()}`).join("\n\n");
      const zeichen = text.replace(/\[Seite \d+\]|\s/g, "").length;
      const basis = d.name.replace(/\.pdf$/i, "");
      let name = kurzname(basis, 60) + ".pdf", nr = 2;
      while (l.versuche.some((x) => x.skripte.some((s) => s.name === name))) name = `${kurzname(basis, 56)}_${nr++}.pdf`;
      const dir = `labore/${l.ordner}/skripte`;
      if (Ablage.modus === "desktop") {
        await Ablage.fs.mkdir(Ablage.abs(dir), { recursive: true });
        await Ablage.fs.writeFile(Ablage.abs(`${dir}/${name}`), d.bytes);
      } else S.bytes.set(`${l.id}/${name}`, d.bytes);
      const textDatei = name.replace(/\.pdf$/, ".txt");
      await Ablage.schreiben(`labore/${l.ordner}/texte/${textDatei}`, text);
      S.text.set(`${l.id}/${textDatei}`, text);
      v.skripte.push({ name, original: d.name, seiten: r.seiten, zeichen, text: textDatei, zeit: jetzt() });
      if (zeichen < Math.max(80, r.seiten * 40)) meldung(`${d.name}: kaum Text erkannt (Bilder-PDF oder Scan?). Die KI sieht davon wenig.`, "fehler");
    }
    S.arbeit = null;
    await speichern(l);
    c.renderHaupt();
  }

  async function skriptText(l, v, grenze = 16000) {
    const teile = [];
    for (const s of v.skripte) {
      const schluessel = `${l.id}/${s.text}`;
      let t = S.text.get(schluessel);
      if (t == null) {
        try { t = await Ablage.lesen(`labore/${l.ordner}/texte/${s.text}`); } catch (_) { t = ""; }
        S.text.set(schluessel, t);
      }
      teile.push(`=== ${s.original || s.name} (${s.seiten} Seiten) ===\n${t}`);
    }
    const ganz = teile.join("\n\n");
    return ganz.length <= grenze ? ganz
      : ganz.slice(0, Math.round(grenze * 0.65)) + "\n[… Mitte gekürzt …]\n" + ganz.slice(-Math.round(grenze * 0.3));
  }

  // ==================================================================
  // KI
  // ==================================================================
  const REGELN = `Du bist Assistent für ein Biotechnologie-Praktikum. Antworte auf Deutsch, sachlich und präzise, mit korrekter Fachsprache. ` +
    `Stütze dich auf das Praktikumsskript, das Protokoll und die Messdaten unten. Trenne, was im Skript steht, von dem, was du ergänzt oder herleitest, ` +
    `und sag, wenn du dir unsicher bist. Erfinde keine Quellen, Normwerte oder Messwerte. ` +
    `Bei Sicherheitsfragen gib die Hinweise aus dem Skript wieder und verweise auf die Betreuung und das Sicherheitsdatenblatt; ersetze beides nicht. ` +
    `Die Skripttexte kommen aus PDFs: Formeln, Tabellen und Abbildungen fehlen oder sind verstümmelt.`;

  const AUFTRAG_SKRIPT = `AUFGABE: Fasse das Praktikumsskript für die Vorbereitung zusammen. Gliedere mit fetten Zwischenzeilen genau so:
**Ziel des Versuchs** (2–3 Sätze), **Prinzip** (die Methode und warum sie funktioniert), **Ablauf** (die Schritte als nummerierte Liste, knapp und in der richtigen Reihenfolge),
**Was man braucht** (Geräte, Chemikalien, Lösungen), **Rechnen und Auswerten** (welche Formeln das Skript verlangt, mit Einheiten), **Sicherheit** (nur was im Skript steht),
**Stolperstellen** (2–4 typische Fehler, als Herleitung gekennzeichnet, wenn sie nicht im Skript stehen). Höchstens 450 Wörter.`;

  async function kontext(l, v, mitSkript = true) {
    const z = [`PRAKTIKUM: ${l.name}`, `VERSUCH: ${v.nr != null ? v.nr + ". " : ""}${v.titel}`];
    if (v.protokoll?.trim()) z.push("", "PROTOKOLL DER PERSON:", kuerze(v.protokoll, 4000));
    const A = auswerten(v);
    if (!A.leer) {
      z.push("", "MESSDATEN (Rohwerte):", kuerze(v.mess.roh, 2500));
      z.push(`EINHEITEN: x = ${v.mess.x || "x"} ${v.mess.einheitX || ""}, y = ${v.mess.y || "y"} ${v.mess.einheitY || ""}`);
      z.push("AUSWERTUNG DER APP: " + JSON.stringify({
        gesamt: A.gesamt, gruppen: A.gruppen?.slice(0, 40), regression: A.regression, proben: A.proben }, (k, x) =>
        (typeof x === "number" ? +x.toFixed(6) : x)));
    }
    if (mitSkript) {
      const t = await skriptText(l, v);
      z.push("", t ? "SKRIPTTEXT:" : "SKRIPTTEXT: (kein Skript abgelegt)", t);
    }
    return z.join("\n");
  }

  async function zusammenfassen(l, v) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    if (!v.skripte.length && !v.protokoll.trim()) { meldung("Lege zuerst ein Skript (PDF) ab.", "fehler"); return; }
    S.arbeit = { text: "Die KI fasst das Skript zusammen …" };
    c.renderHaupt();
    try {
      const text = await KI.frage(`${REGELN}\n\n${await kontext(l, v)}\n\n${AUFTRAG_SKRIPT}`);
      v.zusammenfassung = { text, zeit: jetzt() };
      await speichern(l);
    } catch (f) {
      meldung("Zusammenfassung fehlgeschlagen: " + f.message, "fehler");
    } finally {
      S.arbeit = null;
      c.renderHaupt();
    }
  }

  async function auswertungDeuten(l, v) {
    if (!KI.kann()) { meldung("Die KI ist für diese App nicht freigegeben.", "fehler"); return; }
    const A = auswerten(v);
    if (A.leer) { meldung("Trag zuerst Messwerte ein.", "fehler"); return; }
    S.arbeit = { text: "Die KI ordnet die Messreihe ein …" };
    c.renderHaupt();
    try {
      const text = await KI.frage(`${REGELN}\n\n${await kontext(l, v)}\n\nAUFGABE: Ordne die Messreihe ein. Gliedere mit fetten Zwischenzeilen: ` +
        `**Kurz gesagt**, **Was die Zahlen zeigen** (Mittelwerte, Streuung, Regression, zurückgerechnete Proben), ` +
        `**Qualität der Daten** (Streuung, Ausreißer, Linearität, Arbeitsbereich), **Fehlerquellen** (die wahrscheinlichsten, mit Begründung), ` +
        `**Nächster Schritt**. Nenne nur Zahlen, die in der Auswertung stehen. Höchstens 350 Wörter.`);
      v.auswertung = { text, zeit: jetzt() };
      await speichern(l);
    } catch (f) {
      meldung("Einordnung fehlgeschlagen: " + f.message, "fehler");
    } finally {
      S.arbeit = null;
      c.renderHaupt();
    }
  }

  async function chat(l, v, frage) {
    if (!KI.kann() || v.laufendeKi) return;
    v.chat ||= [];
    v.chat.push({ rolle: "du", text: frage, zeit: jetzt() });
    const antwort = { rolle: "ki", wer: "Labor-Assistent", text: "", zeit: jetzt(), laeuft: true, werkzeuge: [] };
    v.chat.push(antwort);
    const ctrl = new AbortController();
    v.laufendeKi = ctrl;
    c.renderHaupt();
    try {
      const kt = `${REGELN}\n\n${await kontext(l, v)}`;
      antwort.text = await KI.frage(c.chatNachrichten(kt, v.chat), { signal: ctrl.signal,
        onText: ({ text }) => { antwort.text = text; const el = $("#lb-chat-letzte"); if (el) { el.innerHTML = md(text); const w = $("#lb-chat"); if (w) w.scrollTop = w.scrollHeight; } } });
    } catch (e) {
      antwort.text = e.message === "abgebrochen" ? "*(abgebrochen)*" : `*KI-Fehler: ${e.message}*`;
    } finally {
      delete antwort.laeuft;
      v.laufendeKi = null;
      await speichern(l);
      c.renderHaupt();
    }
  }

  // ==================================================================
  // Darstellung
  // ==================================================================
  const RECHNER_PIX = { verduennung: "pipette", molaritaet: "waage", einwaage: "waage", prozent: "kolben", reihe: "reihe",
    titration: "buerette", ph: "phstreifen", photometer: "kuevette", zentrifuge: "zentrifuge", pcr: "helix" };
  // Reiter oben wie im Projekt: Übersicht, je Praktikum ein Reiter, rechts die Rechner
  const reiter = (aktiv) => Deko.bereichReiter([
    { titel: "Übersicht", aktiv: aktiv === "uebersicht", a: { a: "zeige", art: "labore" }, sprite: "haus" },
    ...[...S.labore].sort((a, b) => a.name.localeCompare(b.name, "de")).map((l) => ({ titel: l.name, aktiv: aktiv === l.id, a: { a: "lb-labor", lid: l.id } })),
  ], { titel: "Rechner", aktiv: aktiv === "rechner", a: { a: "zeige", art: "rechner" }, sprite: "waage" });
  const pfadLeiste = (...teile) => `<div class="pfad">${teile.map((t, i) => (i ? "<span>›</span>" : "") + t).join("")}</div>`;
  const arbeitBand = () => (S.arbeit ? `<div class="plan" style="display:flex;gap:10px;align-items:center"><div class="dreh"></div>${esc(S.arbeit.text)}</div>` : "");
  const modul = (id, titel, inhalt, extra = "", breite = 6) => `<section class="modul" style="grid-column:span ${breite}" data-modul="lb-${id}" aria-label="${esc(titel)}">
    <div class="modul-kopf"><div class="modul-titel" style="cursor:default"><h2>${esc(titel)}</h2></div><div class="aktionen">${extra}</div></div>
    <div class="modul-inhalt">${inhalt}</div></section>`;

  const ablegeZone = (l, v) => `<div class="datenzone laborzone" id="lb-zone" data-lid="${esc(l?.id || "")}" data-vid="${esc(v?.id || "")}">
      <div class="zone-leer">${Deko.sprite("kolben", 4)}<b>Praktikumsskript (PDF) hierher ziehen</b>
      <span class="leise klein">${v ? "Es gehört dann zu diesem Versuch." : "Die KI legt je Skript einen Versuch an und fasst ihn zusammen."}</span>
      <div class="zone-knoepfe"><button class="knopf haupt" data-a="lb-datei-waehlen">${ICON.hoch} PDFs wählen</button></div></div>
      <input type="file" id="lb-datei" accept=".pdf,application/pdf" multiple hidden></div>`;

  function rechnerKarte(R) {
    const st = S.rechner[R.id] ||= { werte: {}, einheit: {}, offen: false };
    for (const [k, , art, , vor] of R.felder) {            // Vorgabe-Einheit beim ersten Aufbau
      if (art && vor != null && st.einheit[k] == null) st.einheit[k] = vor;
    }
    const feld = ([k, name, art, auswahl]) => {
      if (auswahl) {
        return `<label class="zeile">${esc(name)}<select class="feld" data-a="lb-rw" data-id="${R.id}" data-k="${k}">
          ${auswahl.map((o) => `<option value="${esc(o)}" ${st.werte[k] === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
      }
      const liste = art ? EH[art] : null;
      const sel = liste ? `<select class="feld einheit" data-a="lb-re" data-id="${R.id}" data-k="${k}" aria-label="Einheit">
        ${liste.map((e, i) => `<option value="${i}" ${(st.einheit[k] ?? 0) === i ? "selected" : ""}>${esc(e[1])}</option>`).join("")}</select>` : "";
      return `<label class="zeile">${esc(name)}<span class="mit-einheit"><input class="feld" inputmode="decimal" autocomplete="off"
        data-a="lb-rf" data-id="${R.id}" data-k="${k}" value="${esc(st.werte[k] ?? "")}">${sel}</span></label>`;
    };
    return `<details class="rechner" ${st.offen ? "open" : ""} data-a="lb-rechner" data-id="${R.id}">
      <summary><span class="t-icon">${Deko.sprite(RECHNER_PIX[R.id] || "kolben", 2)}</span><span class="rechner-name"><b>${esc(R.titel)}</b>
        <span class="leise klein">${esc(R.hinweis)}</span></span><span class="pfeil">${ICON.pfeil}</span></summary>
      <div class="rechner-koerper"><div class="rechner-felder">${R.felder.map(feld).join("")}</div>
      <div class="rechner-aus" id="rk-${R.id}">${rechnerAusHtml(R)}</div></div></details>`;
  }

  function rechnerAusHtml(R) {
    const st = S.rechner[R.id] || { werte: {} };
    let e;
    try { e = R.rechne(R.id, st.werte); } catch (f) { e = { fehler: "Rechenfehler: " + f.message }; }
    if (e.fehler) return `<p class="leise klein">${esc(e.fehler)}</p>`;
    return `<table class="rechner-tab"><tbody>${e.zeilen.map(([n, w]) =>
      `<tr><th>${esc(n)}</th><td>${esc(w)}</td></tr>`).join("")}</tbody></table>
      ${e.weg?.length ? `<details class="weg"><summary class="klein">Rechenweg</summary><div class="klein mono">${e.weg.map(esc).join("<br>")}</div></details>` : ""}
      ${e.hinweis ? `<p class="leise klein">${esc(e.hinweis)}</p>` : ""}`;
  }

  function rechnerAktualisieren(id) {
    const R = RECHNER.find((x) => x.id === id);
    const el = $(`#rk-${id}`);
    if (R && el) el.innerHTML = rechnerAusHtml(R);
  }

  function ansichtLabore() {
    const ls = [...S.labore].sort((a, b) => a.name.localeCompare(b.name, "de"));
    const versuche = ls.reduce((s, l) => s + l.versuche.length, 0);
    const fertig = ls.reduce((s, l) => s + l.versuche.filter((v) => v.erledigt).length, 0);
    const karte = (l) => {
      const n = l.versuche.length, f = l.versuche.filter((v) => v.erledigt).length, pdf = l.versuche.reduce((s, v) => s + v.skripte.length, 0);
      return `<button class="t-karte" data-a="lb-labor" data-lid="${esc(l.id)}">
        <div class="oben"><div class="t-icon">${Deko.sprite("kolben", 2)}</div><div><h3>${esc(l.name)}</h3>
          <div class="t-status">${n && f === n ? '<i class="punkt fertig"></i>alle Versuche fertig' : `${f} von ${n} fertig`}</div></div></div>
        <div class="zahlen"><div><b>${n}</b><span>Versuche</span></div><div><b>${f}</b><span>fertig</span></div><div><b>${pdf}</b><span>PDFs</span></div></div></button>`;
    };
    return reiter("uebersicht") + `<div class="projekt bereich">
      ${Ablage.modus === "desktop" ? "" : `<div class="hinweis-band"><p>Hier im Browser bleibt nichts gespeichert. In der installierten App liegen Praktika und Skripte in Dokumente/BioLabor/labore. Die Rechner funktionieren trotzdem.</p></div>`}
      <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">Praktikum und Laborarbeit</p><h1>Labore</h1>
          <p class="p-meta">${ls.length ? `${ls.length} Praktik${ls.length === 1 ? "um" : "a"} · ${versuche} Versuche · ${fertig} fertig` : "Praktikumsskripte zusammenfassen, rechnen und Messreihen auswerten."}</p></div>
        <div class="aktionen"><button class="knopf" data-a="lb-neu">${ICON.plus} Praktikum</button></div></div>
      ${arbeitBand()}
      <div class="module">
        ${modul("praktika", "Praktika", ls.length ? `<div class="thread-raster">${ls.map(karte).join("")}</div>`
          : `<div class="leer-klein">${Deko.sprite("phage", 2, "wackelt")}<p class="leise">Noch keine Praktika. Zieh ein Skript hinein oder lege eins mit „Praktikum“ an.</p></div>`,
          `<button class="knopf mini" data-a="lb-neu">${ICON.plus} Praktikum</button>`, 4)}
        ${modul("ablegen", "Skript ablegen", ablegeZone(null, null), "", 2)}
      </div>
      ${Deko.trenner()}
      <div class="bereich-kopf"><div><h2 class="abschnitt" style="margin:0">Rechner</h2>
        <p class="leise klein" style="margin:4px 0 0">Verdünnungen, Einwaagen, Titration, pH, Photometrie, Zentrifuge und PCR-Ansatz. Alles rechnet sofort, ohne Internet.</p></div>
        <button class="knopf mini" data-a="zeige" data-art="rechner">Alle Rechner</button></div>
      <div class="rechner-liste">${RECHNER.slice(0, 6).map(rechnerKarte).join("")}</div></div>`;
  }

  function ansichtRechner() {
    return reiter("rechner") + `<div class="projekt bereich">
      <div class="p-kopf"><div style="flex:1 1 420px"><p class="vorzeile">Labore</p><h1>Rechner</h1>
        <p class="p-meta">Zehn Rechner für die Laborarbeit. Ein Klick öffnet den Rechner; das Ergebnis steht neben den Feldern, mit Rechenweg.</p></div></div>
      ${Deko.trenner()}
      <div class="rechner-liste">${RECHNER.map(rechnerKarte).join("")}</div>
      <p class="leise klein">Alle Rechner gelten für wässrige Lösungen bei 25 °C und setzen ideale Verhältnisse voraus (Aktivitätskoeffizienten gleich 1).</p></div>`;
  }

  function ansichtLabor(lid) {
    const l = labor(lid);
    if (!l) return reiter("") + `<div class="projekt bereich"><div class="leer">${Deko.sprite("phageTraurig", 3)}<p>Dieses Praktikum gibt es nicht mehr.</p></div></div>`;
    const vs = sortiert(l);
    return reiter(l.id) + `<div class="projekt bereich">
      <div class="p-kopf"><div style="flex:1 1 320px"><h1 contenteditable="true" spellcheck="false" data-a="lb-name" data-lid="${esc(l.id)}" title="Zum Umbenennen klicken">${esc(l.name)}</h1>
          <p class="p-meta">${vs.length} Versuch${vs.length === 1 ? "" : "e"}</p></div>
        <div class="aktionen"><button class="knopf" data-a="lb-versuch-neu" data-lid="${esc(l.id)}">${ICON.plus} Versuch</button>
          ${Ablage.modus === "desktop" ? `<button class="knopf" data-a="lb-ordner" data-lid="${esc(l.id)}">${ICON.ordner} Ordner</button>` : ""}
          <button class="knopf still gefahr" data-a="lb-labor-loeschen" data-lid="${esc(l.id)}" aria-label="Praktikum löschen">${ICON.muell}</button></div></div>
      ${arbeitBand()}
      <div class="module">
        ${modul("versuche", "Versuche", vs.length ? `<div class="thread-raster">${vs.map((v) => `<div class="t-karte vs-karte ${v.erledigt ? "erledigt" : ""}">
          <button class="vs-oeffnen" data-a="lb-versuch" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" aria-label="${esc(v.titel)} öffnen"></button>
          <div class="oben"><div class="t-icon vs-nr">${v.nr ?? "–"}</div><div><h3>${esc(v.titel)}</h3>
            <div class="t-status">${v.erledigt ? '<i class="punkt fertig"></i>fertig' : "offen"}</div></div></div>
          <div class="vs-fuss"><span class="leise klein">${v.skripte.length} PDF${v.skripte.length === 1 ? "" : "s"}${v.zusammenfassung ? " · zusammengefasst" : ""}${(v.mess?.roh || "").trim() ? " · Messdaten" : ""}</span>
            <label class="schalter klein"><input type="checkbox" data-a="lb-fertig" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" ${v.erledigt ? "checked" : ""}> fertig</label></div></div>`).join("")}</div>`
          : `<div class="leer-klein">${Deko.sprite("phage", 2, "wackelt")}<p class="leise">Noch keine Versuche. Zieh ein Skript hinein oder lege einen Versuch an.</p></div>`,
          `<button class="knopf mini" data-a="lb-versuch-neu" data-lid="${esc(l.id)}">${ICON.plus} Versuch</button>`, 4)}
        ${modul("ablegen", "Skript ablegen", ablegeZone(l, null), "", 2)}
      </div></div>`;
  }

  function messDiagramm(v, A) {
    if (A.leer || A.nurEineSpalte || !A.regression) return "";
    const m = v.mess;
    const daten = { titel: m.titel || `${m.y || "Messwert"} gegen ${m.x || "x"}`,
      xName: `${m.x || "x"}${m.einheitX ? " (" + m.einheitX + ")" : ""}`,
      yName: `${m.y || "y"}${m.einheitY ? " (" + m.einheitY + ")" : ""}`,
      gruppen: A.gruppen.map((g) => ({ x: g.x, mittel: g.mittel, sd: Number.isFinite(g.sd) ? g.sd : null, n: g.n })),
      punkte: A.punkte, gerade: { m: A.regression.m, b: A.regression.b, r2: A.regression.r2 },
      proben: (A.proben || []).map((p) => ({ name: p.name, x: p.x0, y: p.y })) };
    return `<div class="diagramm" data-art="messreihe"><script type="application/json">${JSON.stringify(daten).replace(/</g, "\\u003c")}</script></div>`;
  }

  function auswertungHtml(v, A) {
    return `<div class="ergebnis lb-aus">${auswertungInhalt(v, A)}</div>`;
  }

  function auswertungInhalt(v, A) {
    if (A.leer) {
      return `<p class="leise klein" style="margin:0">Trag Messwerte ein: je Zeile ein x-Wert und dahinter die zugehörigen y-Werte
        (Trennzeichen Tabulator, Semikolon oder Leerzeichen; Dezimalkomma ist erlaubt). Eine einzelne Spalte wird als Wiederholungsmessung ausgewertet.</p>
        ${A.fehlerhaft?.length ? `<p class="warnung klein">${A.fehlerhaft.length} Zeile(n) konnte ich nicht lesen.</p>` : ""}`;
    }
    const g = A.gesamt;
    const kachel = (z, t) => `<div class="kachel"><div class="zahl">${z}</div><div class="text">${t}</div></div>`;
    let h = `<div class="kacheln">
      ${kachel(zahlAuto(g.mittel), `Mittelwert aller ${g.n} Werte`)}
      ${kachel(zahlAuto(g.sd), "Standardabweichung (n−1)")}
      ${kachel(Number.isFinite(g.vk) ? zahl(g.vk, 1) + " %" : "–", "Variationskoeffizient")}
      ${A.regression ? kachel(zahl(A.regression.r2, 4), "R² der Regression") : kachel(zahlAuto(g.median), "Median")}</div>`;

    if (!A.nurEineSpalte) {
      h += `<div class="tabelle-huelle"><table><thead><tr><th>${esc(v.mess.x || "x")}</th><th class="zahl">n</th><th class="zahl">Mittelwert</th>
        <th class="zahl">SD</th><th class="zahl">SEM</th><th class="zahl">VK (%)</th><th class="zahl">95 %-Vertrauensbereich</th></tr></thead><tbody>
        ${A.gruppen.map((r) => `<tr><td>${zahlAuto(r.x)}</td><td class="zahl">${r.n}</td><td class="zahl">${zahlAuto(r.mittel)}</td>
          <td class="zahl">${zahlAuto(r.sd)}</td><td class="zahl">${zahlAuto(r.sem)}</td><td class="zahl">${Number.isFinite(r.vk) ? zahl(r.vk, 1) : "–"}</td>
          <td class="zahl">${Number.isFinite(r.ki) ? "± " + zahlAuto(r.ki) : "–"}</td></tr>`).join("")}</tbody></table></div>`;
    }
    h += messDiagramm(v, A);

    const R = A.regression;
    if (R) {
      h += `<h4>Regressionsgerade (kleinste Quadrate)</h4>
        <table class="rechner-tab"><tbody>
        <tr><th>Geradengleichung</th><td>y = ${zahlAuto(R.m)} · x ${R.b < 0 ? "−" : "+"} ${zahlAuto(Math.abs(R.b))}</td></tr>
        <tr><th>Steigung</th><td>${zahlAuto(R.m)} ± ${zahlAuto(R.sm)} (Standardfehler), 95 %: ± ${zahlAuto(R.kiM)}</td></tr>
        <tr><th>Achsenabschnitt</th><td>${zahlAuto(R.b)} ± ${zahlAuto(R.sb)}, 95 %: ± ${zahlAuto(R.kiB)}</td></tr>
        <tr><th>R² (Bestimmtheitsmaß)</th><td>${zahl(R.r2, 4)}</td></tr>
        <tr><th>Reststandardabweichung s(y|x)</th><td>${zahlAuto(R.syx)} bei ${R.df} Freiheitsgraden</td></tr>
        <tr><th>Nachweisgrenze (LOD, 3,3·s/m)</th><td>${zahlAuto(R.lod)} ${esc(v.mess.einheitX || "")}</td></tr>
        <tr><th>Bestimmungsgrenze (LOQ, 10·s/m)</th><td>${zahlAuto(R.loq)} ${esc(v.mess.einheitX || "")}</td></tr></tbody></table>
        <p class="leise klein">Annahmen: linearer Zusammenhang, gleiche Streuung über den ganzen Bereich (Homoskedastizität),
        unabhängige Messungen, Fehler nur in y. 95 %-Bereiche über die t-Verteilung mit ${R.df} Freiheitsgraden.
        LOD und LOQ nach der Kalibriergeraden-Methode mit s(y|x) als Maß für das Rauschen – das ist eine von mehreren üblichen Definitionen.</p>`;
    } else if (!A.nurEineSpalte) {
      h += `<p class="leise klein">Für eine Regression brauche ich mindestens 3 Punkte mit verschiedenen x-Werten.</p>`;
    }

    if (A.proben?.length) {
      h += `<h4>Unbekannte Proben über die Standardkurve</h4>
        <div class="tabelle-huelle"><table><thead><tr><th>Probe</th><th class="zahl">Messwert y</th><th class="zahl">n</th>
          <th class="zahl">${esc(v.mess.x || "x")}</th><th class="zahl">95 %-Vertrauensbereich</th><th>Lage</th></tr></thead><tbody>
          ${A.proben.map((p) => `<tr><td>${esc(p.name)}</td><td class="zahl">${zahlAuto(p.y)}</td><td class="zahl">${p.k}</td>
            <td class="zahl">${zahlAuto(p.x0)}</td><td class="zahl">± ${zahlAuto(p.ki)}</td>
            <td>${p.drin ? "im Kalibrierbereich" : '<b class="warn">außerhalb der Kalibrierung</b>'}</td></tr>`).join("")}</tbody></table></div>
        <p class="leise klein">Rückgerechnet mit x = (y − b) / m. Der Vertrauensbereich berücksichtigt die Unsicherheit der
        Geraden und die Zahl der Messungen der Probe. Außerhalb des kalibrierten Bereichs gilt die Gerade nicht.</p>`;
    }
    if (A.fehlerhaft?.length) h += `<p class="warnung klein">Nicht gelesen (keine Zahlen): ${esc(A.fehlerhaft.slice(0, 3).join(" | "))}${A.fehlerhaft.length > 3 ? " …" : ""}</p>`;
    return h;
  }

  function ansichtVersuch(lid, vid) {
    const l = labor(lid), v = versuch(l, vid);
    if (!v) return reiter(lid) + `<div class="projekt bereich"><div class="leer">${Deko.sprite("phageTraurig", 3)}<p>Diesen Versuch gibt es nicht mehr.</p></div></div>`;
    const m = v.mess || {};
    const A = auswerten(v);
    const skripte = v.skripte.map((s) => `<div class="datei"><div class="datei-icon" style="color:var(--akzent)">${ICON.datei}</div>
        <div><div class="name">${esc(s.original || s.name)}</div><div class="info">${s.seiten} Seiten · ${c.zahl(s.zeichen)} Zeichen Text</div></div>
        <span class="marke">${esc(seit(s.zeit))}</span>
        <span class="aktionen">${Ablage.modus === "desktop" ? `<button class="knopf still mini" data-a="lb-skript-oeffnen" data-lid="${esc(l.id)}" data-name="${esc(s.name)}" aria-label="PDF öffnen" title="PDF öffnen">${ICON.hoch.replace("<svg", '<svg style="transform:rotate(45deg)"')}</button>` : ""}
        <button class="knopf still mini" data-a="lb-skript-loeschen" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" data-name="${esc(s.name)}" aria-label="Skript entfernen">${ICON.zu}</button></span></div>`).join("");
    const chat = v.chat || [];
    return reiter(l.id) + `<div class="projekt bereich vl-ansicht">
      ${pfadLeiste(`<button data-a="zeige" data-art="labore">Labore</button>`, `<button data-a="lb-labor" data-lid="${esc(l.id)}">${esc(l.name)}</button>`, `<span>${esc(kuerze(v.titel, 40))}</span>`)}
      <div class="p-kopf"><div style="flex:1 1 360px"><h1 contenteditable="true" spellcheck="false" data-a="lb-vtitel" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" title="Zum Umbenennen klicken">${esc(v.titel)}</h1>
          <p class="p-meta">${v.nr != null ? `Versuch ${v.nr} · ` : ""}${esc(l.name)}</p></div>
        <div class="aktionen"><label class="schalter klein"><input type="checkbox" data-a="lb-fertig" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" ${v.erledigt ? "checked" : ""}> fertig</label>
          <button class="knopf still gefahr" data-a="lb-versuch-loeschen" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" aria-label="Versuch löschen">${ICON.muell}</button></div></div>
      ${arbeitBand()}
      ${Deko.trenner()}
      <div class="module" style="margin-top:0">
        ${modul("skript", "Skript", (skripte ? `<div class="datei-liste">${skripte}</div>` : "")
          + ablegeZone(l, v).replace('class="datenzone laborzone"', 'class="datenzone laborzone klein"'), "", 3)}
        ${modul("zusammenfassung", "Zusammenfassung", v.zusammenfassung
          ? `<div class="text lernzettel">${md(v.zusammenfassung.text)}</div><p class="leise klein" style="margin:10px 0 0">Erstellt ${esc(seit(v.zusammenfassung.zeit))}</p>`
          : `<p class="leise klein" style="margin:0">${KI.kann() ? (v.skripte.length ? "Die KI fasst das Skript für die Vorbereitung zusammen: Ziel, Prinzip, Ablauf, Material, Formeln, Sicherheit." : "Lege zuerst ein Skript ab.") : "Die KI ist in dieser Ansicht nicht verfügbar."}</p>`,
          KI.kann() ? `<button class="knopf mini" data-a="lb-fassen" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" ${S.arbeit ? "disabled" : ""}>${ICON.ki} ${v.zusammenfassung ? "Neu" : "Zusammenfassen"}</button>` : "", 3)}
        ${modul("protokoll", "Protokoll", `<textarea class="feld" id="lb-protokoll" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" rows="10" placeholder="Was du gemacht und beobachtet hast, Markdown erlaubt …" aria-label="Protokoll">${esc(v.protokoll || "")}</textarea>`, "", 3)}
        ${modul("messdaten", "Messdaten", `<div class="mess-kopf">
            <label class="zeile klein">x-Größe<input class="feld" data-a="lb-mf" data-f="x" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" value="${esc(m.x || "")}" placeholder="Konzentration"></label>
            <label class="zeile klein">Einheit x<input class="feld" data-a="lb-mf" data-f="einheitX" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" value="${esc(m.einheitX || "")}" placeholder="µg/ml"></label>
            <label class="zeile klein">y-Größe<input class="feld" data-a="lb-mf" data-f="y" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" value="${esc(m.y || "")}" placeholder="Absorption"></label>
            <label class="zeile klein">Einheit y<input class="feld" data-a="lb-mf" data-f="einheitY" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" value="${esc(m.einheitY || "")}" placeholder="A"></label></div>
          <textarea class="feld mono" id="lb-mess" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" rows="8" placeholder="0,5&#9;0,121&#9;0,118&#10;1&#9;0,240&#9;0,233&#10;2&#9;0,470&#9;0,465" aria-label="Messwerte">${esc(m.roh || "")}</textarea>
          <label class="zeile klein" style="margin-top:8px">Unbekannte Proben (je Zeile: Name und Messwerte)
            <textarea class="feld mono" id="lb-unbekannt" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" rows="3" placeholder="Probe A&#9;0,312&#10;Probe B&#9;0,180">${esc(m.unbekannt || "")}</textarea></label>`, "", 3)}
        ${modul("auswertung", "Auswertung", auswertungHtml(v, A)
          + (v.auswertung ? `<h4>Einordnung der KI</h4><div class="text">${md(v.auswertung.text)}</div><p class="leise klein">${esc(seit(v.auswertung.zeit))}</p>` : ""),
          KI.kann() && !A.leer ? `<button class="knopf mini" data-a="lb-deuten" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" ${S.arbeit ? "disabled" : ""}>${ICON.ki} ${v.auswertung ? "Neu einordnen" : "KI einordnen lassen"}</button>` : "", 6)}
        ${modul("assistent", "Labor-Assistent", `<div class="chat-verlauf" id="lb-chat" style="max-height:420px">${chat.map((x, i) => c.nachrichtHtml(x, i === chat.length - 1 ? "lb-chat-letzte" : "")).join("")
            || `<div class="koord-leer">Frag nach dem Ablauf, nach einer Rechnung oder lass deine Messwerte prüfen. Der Assistent kennt Skript, Protokoll und Auswertung.</div>`}</div>
          ${KI.kann() ? `<div class="chips">${["Wie läuft dieser Versuch ab?", "Welche Rechnung brauche ich hier?", "Sind meine Messwerte plausibel?", "Was kann hier schiefgehen?"].map((t) =>
            `<button class="chip" data-a="lb-frage" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}" data-text="${esc(t)}">${esc(t)}</button>`).join("")}</div>
          <form class="eingabe" data-a="lb-chat" data-lid="${esc(l.id)}" data-vid="${esc(v.id)}"><textarea rows="1" id="lb-eingabe" placeholder="Frage zu diesem Versuch …" aria-label="Frage an den Labor-Assistenten"></textarea>
            <button class="knopf haupt" type="submit" aria-label="Senden">${v.laufendeKi ? ICON.stopp : ICON.senden}</button></form>` : ""}`, "", 6)}
      </div></div>`;
  }

  const istLabore = (a) => ["labore", "labor", "versuch", "rechner"].includes(a?.art);

  function ansicht(a) {
    if (a.art === "labore") return ansichtLabore();
    if (a.art === "rechner") return ansichtRechner();
    if (a.art === "labor") return ansichtLabor(a.lid);
    return ansichtVersuch(a.lid, a.vid);
  }

  function nach(a) {
    if (a.art === "versuch") {
      const w = $("#lb-chat"); if (w) w.scrollTop = w.scrollHeight;
      const ein = $("#lb-eingabe"); if (ein) c.groesse?.(ein);
      c.diagrammeZeichnen?.($("#haupt"));
    }
  }

  // ==================================================================
  // Bedienung
  // ==================================================================
  function eingabeFrage(titel, platz, wert = "") {
    return dialog(`<h2>${esc(titel)}</h2><form data-a="lb-name-ok"><label class="zeile"><input class="feld" name="wert" value="${esc(wert)}" placeholder="${esc(platz)}" autocomplete="off"></label>
      <div class="unten"><button type="button" class="knopf" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="submit">OK</button></div></form>`);
  }

  const timer = {};
  function spaeterSpeichern(l) {
    clearTimeout(timer[l.id]);
    timer[l.id] = setTimeout(() => speichern(l), 700);
  }

  async function skriptLoeschen(l, v, name) {
    const i = v.skripte.findIndex((x) => x.name === name);
    if (i < 0) return;
    const [s] = v.skripte.splice(i, 1);
    await Ablage.papierkorb(`labore/${l.ordner}/skripte/${s.name}`);
    await Ablage.loeschen(`labore/${l.ordner}/texte/${s.text}`);
    S.bytes.delete(`${l.id}/${s.name}`);
    S.text.delete(`${l.id}/${s.text}`);
    await speichern(l);
  }

  /* Skripte, die ohne Versuch abgelegt werden: je PDF ein Versuch, Titel aus dem Dateinamen.
     Die KI schlägt danach einen Titel vor, wenn sie verfügbar ist. */
  async function annehmen(rohDateien, zielLabor = null, zielVersuch = null) {
    const dateien = await dateienLesen(rohDateien);
    if (!dateien.length) return;
    let l = zielLabor ? labor(zielLabor) : null;
    if (!l) {
      const name = await eingabeFrage("Neues Praktikum", "z. B. Praktikum Biochemie");
      if (!name) return;
      l = await laborAnlegen(name);
    }
    if (zielVersuch) {
      const v = versuch(l, zielVersuch);
      await skripteAblegen(l, v, dateien);
      return;
    }
    for (const d of dateien) {
      const titel = d.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
      const m = titel.match(/^\s*(?:V(?:ersuch)?\s*)?(\d{1,2})[.:)\s-]+(.*)$/i);
      const v = versuchAnlegen(l, m ? m[1] : null, (m ? m[2] : titel) || titel);
      await skripteAblegen(l, v, [d]);
    }
    await speichern(l);
    c.zeige({ art: "labor", lid: l.id });
  }

  async function klick(a, el) {
    const lid = el.dataset.lid, vid = el.dataset.vid;
    const l = lid ? labor(lid) : null;
    const v = l && vid ? versuch(l, vid) : null;
    switch (a) {
      case "lb-labor": c.zeige({ art: "labor", lid }); return true;
      case "lb-versuch": c.zeige({ art: "versuch", lid, vid }); return true;
      case "lb-neu": {
        const w = await eingabeFrage("Neues Praktikum", "z. B. Praktikum Biochemie");
        if (!w) return true;
        const neu = await laborAnlegen(w);
        c.zeige({ art: "labor", lid: neu.id });
        return true;
      }
      case "lb-versuch-neu": {
        const w = await eingabeFrage("Neuer Versuch", "z. B. 3 Proteinbestimmung nach Bradford");
        if (!w) return true;
        const m = String(w).match(/^\s*(\d+)[.:)\s-]*(.*)$/);
        const nv = versuchAnlegen(l, m ? m[1] : null, m ? m[2] || `Versuch ${m[1]}` : w);
        await speichern(l);
        c.zeige({ art: "versuch", lid, vid: nv.id });
        return true;
      }
      case "lb-datei-waehlen": { const ziel = el.closest("#lb-zone") || document; (ziel.querySelector("#lb-datei") || $("#lb-datei"))?.click(); return true; }
      case "lb-fassen": await zusammenfassen(l, v); return true;
      case "lb-deuten": await auswertungDeuten(l, v); return true;
      case "lb-frage": await chat(l, v, el.dataset.text); return true;
      case "lb-rechner": return true;
      case "lb-skript-oeffnen": await Z.desktop.shell.openPath(Ablage.nativ(Ablage.abs(`labore/${l.ordner}/skripte/${el.dataset.name}`))); return true;
      case "lb-ordner": await Z.desktop.shell.openPath(Ablage.nativ(Ablage.abs(`labore/${l.ordner}`))); return true;
      case "lb-skript-loeschen":
        if (await bestaetigen("Skript entfernen?", "Das PDF kommt in den Papierkorb.", "Entfernen")) {
          dialogZu(null); await skriptLoeschen(l, v, el.dataset.name); c.renderHaupt();
        }
        return true;
      case "lb-versuch-loeschen":
        if (await bestaetigen("Versuch löschen?", "Protokoll, Messdaten, Zusammenfassung und Skripte dieses Versuchs gehen verloren. Die PDFs kommen in den Papierkorb.", "Löschen")) {
          dialogZu(null);
          for (const s of [...v.skripte]) await skriptLoeschen(l, v, s.name);
          l.versuche = l.versuche.filter((x) => x.id !== vid);
          await speichern(l);
          c.zeige({ art: "labor", lid });
        }
        return true;
      case "lb-labor-loeschen":
        if (await bestaetigen("Praktikum löschen?", `„${l.name}“ mit allen Versuchen, Protokollen und Skripten wird in den Papierkorb gelegt.`, "Löschen")) {
          dialogZu(null);
          await Ablage.papierkorb(`labore/${l.ordner}`);
          S.labore = S.labore.filter((x) => x.id !== lid);
          c.zeige({ art: "labore" });
        }
        return true;
      default: return false;
    }
  }

  async function absenden(form) {
    const a = form.dataset.a;
    if (a === "lb-name-ok") { dialogZu(form.elements.wert.value.trim() || null); return true; }
    const l = form.dataset.lid ? labor(form.dataset.lid) : null;
    const v = l && form.dataset.vid ? versuch(l, form.dataset.vid) : null;
    if (a === "lb-chat") {
      if (v.laufendeKi) { v.laufendeKi.abort(); return true; }
      const ein = $("#lb-eingabe"), text = ein.value.trim();
      if (!text) return true;
      ein.value = "";
      await chat(l, v, text);
      return true;
    }
    return false;
  }

  async function wahl(el) {
    if (el.id === "lb-datei" && el.files?.length) {
      const z = el.closest("#lb-zone");
      const liste = [...el.files];
      el.value = "";
      await annehmen(liste, z?.dataset.lid || null, z?.dataset.vid || null);
      return true;
    }
    if (el.dataset?.a === "lb-fertig") {
      const l = labor(el.dataset.lid), v = versuch(l, el.dataset.vid);
      if (v) { v.erledigt = el.checked; await speichern(l); c.renderHaupt(); }
      return true;
    }
    if (el.dataset?.a === "lb-re") {              // Einheit eines Rechnerfeldes
      const st = S.rechner[el.dataset.id] ||= { werte: {}, einheit: {} };
      st.einheit[el.dataset.k] = +el.value;
      rechnerAktualisieren(el.dataset.id);
      return true;
    }
    if (el.dataset?.a === "lb-rw") {               // Auswahlfeld eines Rechners
      const st = S.rechner[el.dataset.id] ||= { werte: {}, einheit: {} };
      st.werte[el.dataset.k] = el.value;
      rechnerAktualisieren(el.dataset.id);
      return true;
    }
    return false;
  }

  function eingabe(el) {
    const a = el.dataset?.a;
    if (a === "lb-rf") {
      const st = S.rechner[el.dataset.id] ||= { werte: {}, einheit: {} };
      st.werte[el.dataset.k] = el.value;
      rechnerAktualisieren(el.dataset.id);
      return true;
    }
    if (el.id === "lb-protokoll") {
      const l = labor(el.dataset.lid), v = versuch(l, el.dataset.vid);
      if (v) { v.protokoll = el.value; spaeterSpeichern(l); }
      return true;
    }
    if (el.id === "lb-mess" || el.id === "lb-unbekannt") {
      const l = labor(el.dataset.lid), v = versuch(l, el.dataset.vid);
      if (v) {
        v.mess ||= {};
        v.mess[el.id === "lb-mess" ? "roh" : "unbekannt"] = el.value;
        spaeterSpeichern(l);
        clearTimeout(timer["aus" + v.id]);
        timer["aus" + v.id] = setTimeout(() => {       // Auswertung erst, wenn die Eingabe ruht
          const modulEl = document.querySelector('[data-modul="lb-auswertung"] .modul-inhalt');
          if (modulEl && c.$("#lb-mess")) {
            const A = auswerten(v);
            modulEl.innerHTML = auswertungHtml(v, A)
              + (v.auswertung ? `<h4>Einordnung der KI</h4><div class="text">${md(v.auswertung.text)}</div>` : "");
            c.diagrammeZeichnen?.(modulEl);
          }
        }, 500);
      }
      return true;
    }
    if (el.id === "lb-eingabe") { c.groesse?.(el); return true; }
    if (a === "lb-mf") {
      const l = labor(el.dataset.lid), v = versuch(l, el.dataset.vid);
      if (v) { v.mess ||= {}; v.mess[el.dataset.f] = el.value; spaeterSpeichern(l); }
      return true;
    }
    return false;
  }

  async function umbenennen(el) {
    const a = el.dataset.a;
    const l = labor(el.dataset.lid);
    const name = el.textContent.trim().slice(0, 100);
    if (a === "lb-name") {
      if (!l || !name || name === l.name) { if (l) el.textContent = l.name; return true; }
      l.name = name; await speichern(l); c.renderSeite();
      return true;
    }
    if (a === "lb-vtitel") {
      const v = versuch(l, el.dataset.vid);
      if (!v || !name || name === v.titel) { if (v) el.textContent = v.titel; return true; }
      v.titel = name; await speichern(l);
      return true;
    }
    return false;
  }

  async function ablegen(dateien, lid, vid) { await annehmen(dateien, lid, vid); }

  return { laden, ansicht, nach, klick, absenden, wahl, eingabe, umbenennen, ablegen, istLabore,
    labore: () => S.labore, rechner: RECHNER, statistik: { kennwerte, regression, rueckrechnen, lesen, auswerten, tWert } };
};
