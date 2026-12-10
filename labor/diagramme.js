/* BioLabor – interaktive Diagramme.
   Python (bericht.py, INTERAKTIV = True) liefert statt eines Bildes einen Platzhalter
   <div class="diagramm" data-art="…"><script type="application/json">{Daten}</script></div>.
   Dieses Modul zeichnet daraus ein SVG mit Hover-Infos, Tabellenansicht und „KI fragen“.
   Farben: feste Reihenfolge der geprüften Kategorie-Palette (--dg-1 … --dg-7), nie zyklisch. */
window.DiagrammModul = function (ctx) {
  "use strict";
  const esc = ctx.esc;
  const zahl = (x, st = 0) => (x == null || Number.isNaN(x) ? "–" : Number(x).toLocaleString("de-DE", { minimumFractionDigits: st, maximumFractionDigits: st }));
  const NS = 'xmlns="http://www.w3.org/2000/svg"';
  const MAX_ZEILEN_NAME = 34;
  const kurz = (t, n = MAX_ZEILEN_NAME) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  // Platz für Zeilennamen links: so breit wie nötig, höchstens 38 % der Fläche; zu lange Namen werden gekürzt
  const ZEICHEN_PX = 6.7;
  function namensSpalte(namen, breite, extra = 0) {
    const noetig = Math.max(...namen.map((n) => n.length)) * ZEICHEN_PX + extra + 16;
    const links = Math.round(Math.max(80, Math.min(noetig, breite * 0.38)));
    const zeichen = Math.floor((links - extra - 16) / ZEICHEN_PX);
    return { links, name: (t) => kurz(t, zeichen) };
  }

  // Kategorien der Varianten in Palettenreihenfolge (Stapelreihenfolge = Farbreihenfolge)
  const WIRKUNG = [["stumm", 1], ["Missense", 2], ["Frameshift", 3], ["In-frame", 4], ["Startcodon", 5],
    ["Stoppverlust", 6], ["Nonsense", 7], ["außerhalb", 0], ["ohne Gen", 0]];
  const farbe = (slot) => (slot ? `var(--dg-${slot})` : "var(--dg-grau)");

  // ------------------------------------------------------------ Grundgerüst
  function rahmen(el, { titel, legende = [], svg, tabelle, hoehe, ki }) {
    el.innerHTML = `<figure class="dg">
      <figcaption class="dg-kopf"><span class="dg-titel">${esc(titel)}</span>
        <span class="dg-legende">${legende.map(([name, f, form]) => `<span><i class="${form === "linie" ? "linie" : ""}" style="--f:${f}"></i>${esc(name)}</span>`).join("")}</span>
        <span class="dg-knoepfe"><button type="button" class="dg-knopf" data-dg="tabelle" aria-pressed="false">Tabelle</button>
        <button type="button" class="dg-knopf ki" data-dg="ki">✦ KI fragen</button></span></figcaption>
      <div class="dg-flaeche" style="height:${hoehe}px">${svg}</div>
      <div class="dg-tabelle" hidden>${tabelle}</div>
      <div class="dg-tip" role="status" hidden></div></figure>`;
    el._ki = ki;
  }
  const tabelleHtml = (kopf, zeilen, zahlen = []) => `<div class="tabelle-huelle"><table><thead><tr>${kopf.map((k, i) => `<th${zahlen.includes(i) ? ' class="z"' : ""}>${esc(k)}</th>`).join("")}</tr></thead>
    <tbody>${zeilen.map((z) => `<tr>${z.map((w, i) => `<td${zahlen.includes(i) ? ' class="z"' : ""}>${esc(w)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

  function achseTicks(max, n = 5) {
    const roh = max / n, p = Math.pow(10, Math.floor(Math.log10(roh || 1)));
    const schritt = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= roh) || p * 10;
    const t = [];
    for (let v = 0; v <= max + 1e-9; v += schritt) t.push(+v.toFixed(10));
    return t;
  }

  // ------------------------------------------------------------ 1. Länge und GC-Gehalt
  function laengeGc(daten, breite) {
    const n = daten.length, zh = 26, oben = 30, { links, name } = namensSpalte(daten.map((d) => d.name), breite);
    const lucke = 28, b = (breite - links - lucke - 16) / 2;
    const maxL = Math.max(...daten.map((d) => d.laenge)), minL = Math.min(...daten.map((d) => d.laenge));
    const log = maxL > 50 * minL;
    const xL = log ? (v) => (Math.log10(v) / Math.log10(maxL)) * b : (v) => (v / maxL) * b;
    const x2 = links + b + lucke;
    const tipps = [];
    let s = `<text class="dg-achse-titel" x="${links}" y="14">Länge (bp${log ? ", logarithmisch" : ""})</text>
      <text class="dg-achse-titel" x="${x2}" y="14">GC-Gehalt (%)</text>
      <line class="dg-ref" x1="${x2 + b / 2}" x2="${x2 + b / 2}" y1="${oben - 6}" y2="${oben + n * zh}"/>
      <text class="dg-ref-text" x="${x2 + b / 2 + 4}" y="${oben + n * zh + 12}">50 %</text>`;
    daten.forEach((d, i) => {
      const y = oben + i * zh, h = zh - 10, verz = Math.min(i * 40, 600);
      tipps.push(`<b>${esc(d.name)}</b><br>${zahl(d.laenge)} bp · GC ${zahl(d.gc, 1)} %`);
      s += `<g class="dg-zeile" data-i="${i}"><rect class="dg-treffer" x="0" y="${y - 3}" width="${breite}" height="${zh}"/>
        <text class="dg-name" x="${links - 10}" y="${y + h / 2 + 4}" text-anchor="end">${esc(name(d.name))}</text>
        <rect class="dg-balken wachsen" style="--d:${verz}ms" x="${links}" y="${y}" width="${Math.max(2, xL(d.laenge))}" height="${h}" rx="3" fill="var(--dg-1)"/>
        <rect class="dg-balken wachsen" style="--d:${verz + 80}ms" x="${x2}" y="${y}" width="${Math.max(2, (d.gc / 100) * b)}" height="${h}" rx="3" fill="var(--dg-3)"/>
        <text class="dg-wert" x="${x2 + (d.gc / 100) * b + 5}" y="${y + h / 2 + 4}">${zahl(d.gc, 1)}</text></g>`;
    });
    const hoehe = oben + n * zh + 18;
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: "Länge und GC-Gehalt", legende: [],
      tabelle: tabelleHtml(["Sequenz", "Länge (bp)", "GC (%)"], daten.map((d) => [d.name, zahl(d.laenge), zahl(d.gc, 1)]), [1, 2]),
    };
  }

  // ------------------------------------------------------------ 2. ORF-Karte
  const RASTER = ["+1", "+2", "+3", "-1", "-2", "-3"];
  function orfKarte(daten, breite) {
    const links = 44, rechts = 14, spur = 9, abstand = 3, kopf = 22, block = kopf + 6 * (spur + abstand) + 26;
    const tipps = [];
    let s = "", y0 = 0;
    daten.forEach((seq, si) => {
      const w = breite - links - rechts, x = (p) => links + (p / seq.laenge) * w;
      s += `<text class="dg-name" x="${links}" y="${y0 + 14}"><tspan font-weight="600">${esc(kurz(seq.name, 60))}</tspan>  <tspan class="leise">${seq.orfs.length} ORFs · ${zahl(seq.laenge)} bp</tspan></text>`;
      RASTER.forEach((r, ri) => {
        const y = y0 + kopf + ri * (spur + abstand) + (ri >= 3 ? 4 : 0);
        s += `<text class="dg-klein" x="${links - 8}" y="${y + spur - 1}" text-anchor="end">${r.replace("-", "−")}</text>
          <rect class="dg-spur" x="${links}" y="${y}" width="${w}" height="${spur}" rx="2"/>`;
      });
      seq.orfs.forEach((o, oi) => {
        const ri = RASTER.indexOf((o.strang === "+" ? "+" : "-") + o.rahmen);
        const y = y0 + kopf + ri * (spur + abstand) + (ri >= 3 ? 4 : 0);
        const i = tipps.length;
        tipps.push(`<b>ORF ${o.strang === "+" ? "+" : "−"}${o.rahmen}</b> in ${esc(seq.name)}<br>${zahl(o.von)}–${zahl(o.bis)} bp · ${zahl(o.bis - o.von + 1)} bp${o.as ? ` · ${zahl(o.as)} Aminosäuren` : ""}`);
        s += `<rect class="dg-orf einblenden" data-i="${i}" style="--d:${Math.min(oi * 12, 500) + si * 120}ms" x="${x(o.von - 1)}" y="${y}" width="${Math.max(2, x(o.bis) - x(o.von - 1))}" height="${spur}" rx="2" fill="${o.strang === "+" ? "var(--dg-1)" : "var(--dg-2)"}"/>`;
      });
      const ya = y0 + kopf + 6 * (spur + abstand) + 6;
      achseTicks(seq.laenge, 6).forEach((t) => {
        s += `<text class="dg-klein" x="${x(t)}" y="${ya + 10}" text-anchor="middle">${zahl(t)}</text>`;
      });
      y0 += block;
    });
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${y0}" width="${breite}" height="${y0}">${s}</svg>`, hoehe: y0, tipps,
      titel: "ORF-Karte (6 Leseraster)", legende: [["+ Strang", "var(--dg-1)"], ["Gegenstrang", "var(--dg-2)"]],
      tabelle: tabelleHtml(["Sequenz", "Raster", "von (bp)", "bis (bp)", "Aminosäuren"],
        daten.flatMap((seq) => seq.orfs.map((o) => [seq.name, (o.strang === "+" ? "+" : "−") + o.rahmen, zahl(o.von), zahl(o.bis), zahl(o.as)])), [2, 3, 4]),
    };
  }

  // ------------------------------------------------------------ 3. Heatmap (sequenziell, ein Farbton)
  function heatmap(daten, breite) {
    const n = daten.namen.length;
    const M = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 100 : null)));
    for (const [a, b, w] of daten.werte) M[a][b] = M[b][a] = w;
    const werte = daten.werte.map((w) => w[2]);
    const min = Math.max(0, Math.floor(Math.min(...werte, 100)) - 1);
    const anteil = (v) => (v - min) / (100 - min || 1);
    const { links, name: nameK } = namensSpalte(daten.namen, breite, 3 * ZEICHEN_PX), oben = 26;
    const zelle = Math.max(16, Math.min(46, (breite - links - 20) / n));
    const tipps = [];
    let s = "";
    daten.namen.forEach((name, i) => {
      s += `<text class="dg-name" x="${links - 8}" y="${oben + i * zelle + zelle / 2 + 4}" text-anchor="end">${i + 1}  ${esc(nameK(name))}</text>
        <text class="dg-klein" x="${links + i * zelle + zelle / 2}" y="${oben - 8}" text-anchor="middle">${i + 1}</text>`;
      for (let j = 0; j < n; j++) {
        const v = M[i][j];
        if (v == null) continue;
        const k = tipps.length, p = Math.round(anteil(v) * 100);
        tipps.push(`<b>${esc(daten.namen[i])}</b><br>vs. <b>${esc(daten.namen[j])}</b><br>${i === j ? "dieselbe Sequenz" : `${zahl(v, 1)} % identisch`}`);
        const dunkel = p > 55;
        s += `<g class="dg-zelle einblenden" data-i="${k}" data-r="${i}" data-c="${j}" style="--d:${Math.min((i + j) * 25, 700)}ms">
          <rect x="${links + j * zelle + 1}" y="${oben + i * zelle + 1}" width="${zelle - 2}" height="${zelle - 2}" rx="3" style="fill:color-mix(in oklab, var(--dg-seq-hoch) ${p}%, var(--dg-seq-tief))"/>
          ${n <= 12 && zelle >= 30 ? `<text x="${links + j * zelle + zelle / 2}" y="${oben + i * zelle + zelle / 2 + 4}" text-anchor="middle" class="dg-zellwert${dunkel ? " hell" : ""}">${v >= 99.995 ? "100" : zahl(Math.min(v, 99.9), n <= 8 ? 1 : 0)}</text>` : ""}</g>`;
      }
    });
    const hoehe = oben + n * zelle + 40, yl = oben + n * zelle + 16;
    s += `<defs><linearGradient id="dg-verlauf"><stop offset="0" style="stop-color:var(--dg-seq-tief)"/><stop offset="1" style="stop-color:var(--dg-seq-hoch)"/></linearGradient></defs>
      <rect x="${links}" y="${yl}" width="160" height="8" rx="4" fill="url(#dg-verlauf)"/>
      <text class="dg-klein" x="${links}" y="${yl + 21}">${zahl(min)} %</text><text class="dg-klein" x="${links + 160}" y="${yl + 21}" text-anchor="end">100 %</text>`;
    const paare = daten.werte.map(([a, b, w]) => [daten.namen[a], daten.namen[b], zahl(w, 1)]);
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: daten.titel || "Paarweise Identität (%)", legende: [],
      tabelle: tabelleHtml(["Sequenz A", "Sequenz B", "Identität (%)"], paare, [2]),
    };
  }

  // ------------------------------------------------------------ 4. Varianten nach Wirkung (gestapelt)
  function varianten(daten, breite) {
    const zeilen = daten.zeilen.filter((z) => z.varianten.length);
    const da = WIRKUNG.filter(([k]) => zeilen.some((z) => z.varianten.some((v) => v.kat === k)));
    const { links, name } = namensSpalte(zeilen.map((z) => z.name), breite), zh = 30, oben = 8, w = breite - links - 50;
    const max = Math.max(...zeilen.map((z) => z.varianten.length));
    const tipps = [];
    let s = "";
    zeilen.forEach((z, i) => {
      const y = oben + i * zh;
      let x = links;
      s += `<text class="dg-name" x="${links - 10}" y="${y + 15}" text-anchor="end">${esc(name(z.name))}</text>`;
      da.forEach(([k, slot], ki) => {
        const liste = z.varianten.filter((v) => v.kat === k);
        if (!liste.length) return;
        const bw = (liste.length / max) * w;
        tipps.push(`<b>${esc(z.name)}</b><br><span class="dg-punkt" style="--f:${farbe(slot)}"></span>${esc(k)}: ${liste.length}<br>` +
          liste.slice(0, 6).map((v) => `<span class="mono">${esc(v.c || v.aenderung)}${v.p ? " " + esc(v.p) : ""}</span>`).join("<br>") + (liste.length > 6 ? `<br>… und ${liste.length - 6} weitere` : ""));
        s += `<rect class="dg-balken wachsen" data-i="${tipps.length - 1}" style="--d:${i * 60 + ki * 40}ms" x="${x}" y="${y}" width="${Math.max(2, bw - 2)}" height="20" rx="3" fill="${farbe(slot)}"/>`;
        x += bw;
      });
      s += `<text class="dg-wert" x="${x + 4}" y="${y + 15}">${z.varianten.length}</text>`;
    });
    const hoehe = oben + zeilen.length * zh + 4;
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: "Unterschiede zur Referenz nach Wirkung", legende: da.map(([k, slot]) => [k, farbe(slot)]),
      tabelle: tabelleHtml(["Sequenz", "Position", "Änderung", "c.", "p.", "Wirkung"],
        zeilen.flatMap((z) => z.varianten.map((v) => [z.name, zahl(v.pos), v.aenderung, v.c, v.p, v.wirkung])), [1]),
    };
  }

  // ------------------------------------------------------------ 5. Protein-Unterschiede entlang der Kette
  function proteinUnterschiede(daten, breite) {
    const { links, name } = namensSpalte(daten.zeilen.map((z) => z.name), breite), rechts = 56, zh = 30, oben = 6;
    const L = daten.laenge || Math.max(...daten.zeilen.flatMap((z) => z.unterschiede.map((d) => d.pos))) + 1;
    const w = breite - links - rechts, x = (p) => links + (p / L) * w;
    const art = (d) => (d.art !== "Austausch" ? ["Lücke (Indel)", "var(--dg-grau)"] : d.punkte > 0 ? ["ähnlich (BLOSUM62 > 0)", "var(--dg-1)"] : ["nicht ähnlich (≤ 0)", "var(--dg-2)"]);
    const tipps = [];
    let s = "";
    daten.zeilen.forEach((z, i) => {
      const y = oben + i * zh;
      s += `<text class="dg-name" x="${links - 10}" y="${y + 15}" text-anchor="end">${esc(name(z.name))}</text>
        <rect class="dg-spur" x="${links}" y="${y + 8}" width="${w}" height="4" rx="2"/>
        <text class="dg-wert" x="${breite - rechts + 8}" y="${y + 15}">${zahl(z.identitaet, 1)} %</text>`;
      z.unterschiede.forEach((d, di) => {
        const [name, f] = art(d);
        tipps.push(`<b>Position ${d.pos}</b> · ${esc(z.name)}<br><span class="mono">${esc(d.ref || "–")} → ${esc(d.alt || "–")}</span>${d.punkte != null ? ` · BLOSUM62 ${d.punkte}` : ""}<br>${esc(name)}${d.bewertung ? "<br>" + esc(d.bewertung) : ""}`);
        s += `<rect class="dg-strich einblenden" data-i="${tipps.length - 1}" style="--d:${i * 70 + Math.min(di * 15, 400)}ms" x="${x(d.pos) - 1.5}" y="${y}" width="3" height="20" rx="1.5" fill="${f}"/>`;
      });
    });
    const ya = oben + daten.zeilen.length * zh + 4;
    achseTicks(L, 8).forEach((t) => { s += `<text class="dg-klein" x="${x(t)}" y="${ya + 10}" text-anchor="middle">${t}</text>`; });
    const hoehe = ya + 16;
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: `Unterschiede entlang des Proteins (Referenz: ${daten.referenz || "?"})`,
      legende: [["ähnlich", "var(--dg-1)"], ["nicht ähnlich", "var(--dg-2)"], ["Lücke", "var(--dg-grau)"]],
      tabelle: tabelleHtml(["Protein", "Position", "Referenz", "neu", "BLOSUM62", "Bewertung"],
        daten.zeilen.flatMap((z) => z.unterschiede.map((d) => [z.name, d.pos, d.ref, d.alt, d.punkte ?? "", d.bewertung || art(d)[0]])), [1, 4]),
    };
  }

  // ------------------------------------------------------------ 6. Stammbaum (Phylogramm)
  function blaetter(k) { return k.kinder ? k.kinder.flatMap(blaetter) : [k.name]; }
  function baum(daten, breite, zustand) {
    const methode = zustand.methode || "nj";
    const wurzel = daten[methode];
    const namen = blaetter(wurzel), zh = 24, oben = 12;
    const gattungen = [...new Set(namen.map((n) => (n.split(/[_ ]/)[0] || n)))];
    const slot = (n) => { const g = gattungen.indexOf(n.split(/[_ ]/)[0] || n); return g < 7 && gattungen.length > 1 ? g + 1 : 0; };
    let tiefe = 0;
    const lage = (k, x) => { k._x = x; tiefe = Math.max(tiefe, x); (k.kinder || []).forEach((c) => lage(c, x + (c.laenge || 0))); };
    lage(wurzel, 0);
    let zeile = 0;
    const yy = (k) => (k.kinder ? (k._y = k.kinder.map(yy).reduce((a, b) => a + b) / k.kinder.length) : (k._y = oben + zeile++ * zh + zh / 2));
    yy(wurzel);
    const textBreite = Math.min(280, breite * 0.36), w = breite - textBreite - 30;
    const X = (v) => 10 + (v / (tiefe || 1)) * w;
    const tipps = [];
    let s = "", nr = 0;
    const zeichne = (k) => {
      for (const c of k.kinder || []) {
        tipps.push(c.kinder ? `<b>Ast</b> zu ${blaetter(c).length} Sequenzen<br>Länge ${zahl(c.laenge, 4)}` : `<b>${esc(c.name)}</b><br>Astlänge ${zahl(c.laenge, 4)}`);
        s += `<path pathLength="1" class="dg-ast zeichnen" data-i="${tipps.length - 1}" style="--d:${Math.min(nr++ * 30, 900)}ms" d="M${X(k._x)},${c._y}H${X(c._x)}"/>`;
        zeichne(c);
      }
      if (k.kinder) s += `<path pathLength="1" class="dg-ast zeichnen" style="--d:${Math.min(nr * 30, 900)}ms" d="M${X(k._x)},${Math.min(...k.kinder.map((c) => c._y))}V${Math.max(...k.kinder.map((c) => c._y))}"/>`;
      else {
        tipps.push(`<b>${esc(k.name)}</b>`);
        s += `<g class="dg-blatt einblenden" data-i="${tipps.length - 1}" style="--d:${300 + Math.min(nr * 30, 900)}ms"><circle cx="${X(k._x)}" cy="${k._y}" r="4" fill="${farbe(slot(k.name))}"/>
          <text class="dg-name" x="${X(k._x) + 10}" y="${k._y + 4}">${esc(kurz(k.name.replace(/_/g, " "), 44))}</text></g>`;
      }
    };
    zeichne(wurzel);
    const hoehe = oben + namen.length * zh + 34, ys = hoehe - 14;
    const ticks = achseTicks(tiefe, 4), massstab = ticks[1] || tiefe;
    s += `<path class="dg-ast" d="M10,${ys}H${X(massstab)}"/><text class="dg-klein" x="${X(massstab) + 6}" y="${ys + 4}">${zahl(massstab, massstab < 0.01 ? 4 : 3)} Substitutionen pro Position</text>`;
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: `Stammbaum: ${methode === "nj" ? "Neighbor-Joining" : "UPGMA"}`,
      legende: gattungen.length > 1 ? gattungen.slice(0, 7).map((g, i) => [g, farbe(i + 1)]).concat(gattungen.length > 7 ? [["weitere", farbe(0)]] : []) : [],
      umschalter: [["nj", "Neighbor-Joining"], ["upgma", "UPGMA"]], aktiv: methode,
      tabelle: tabelleHtml(["Sequenz", "Abstand zur Wurzel"], namen.map((n) => {
        const finde = (k) => (k.name === n ? k : (k.kinder || []).map(finde).find(Boolean));
        return [n, zahl(finde(wurzel)._x, 4)];
      }), [1]),
    };
  }

  // ------------------------------------------------------------ 7. Zugänglichkeit je Aminosäure (Struktur)
  function zugaenglichkeit(daten, breite) {
    const reste = daten.reste, n = reste.length, links = 34, oben = 10, h = 150;
    const w = breite - links - 10, bw = w / n, y = (v) => oben + h - (v / 100) * h;
    const tipps = [];
    let s = `<line class="dg-ref" x1="${links}" x2="${links + w}" y1="${y(20)}" y2="${y(20)}"/>
      <text class="dg-ref-text" x="${links + 4}" y="${y(20) - 4}">unter 20 % = vergraben</text>`;
    [0, 50, 100].forEach((t) => { s += `<text class="dg-klein" x="${links - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`; });
    reste.forEach((r, i) => {
      const v = r.frei ?? 0, f = r.pos ? "var(--dg-2)" : r.bind ? "var(--dg-1)" : "var(--dg-grau)";
      tipps.push(`<b>${esc(daten.kette)}:${esc(r.as)}${esc(r.kurz)}</b><br>${r.frei == null ? "keine Angabe" : zahl(r.frei, 0) + " % frei zugänglich"}` +
        `${r.bind ? "<br>berührt einen Liganden" : ""}${r.pos ? "<br>Position mit Unterschied" : ""}${r.plddt != null ? `<br>pLDDT ${zahl(r.plddt, 0)}` : ""}`);
      s += `<rect class="dg-balken hoch" data-i="${i}" style="--d:${Math.min(i * 4, 800)}ms" x="${links + i * bw + (bw > 3 ? 0.5 : 0)}" y="${y(Math.max(v, 1.5))}" width="${Math.max(1, bw - (bw > 3 ? 1 : 0))}" height="${(Math.max(v, 1.5) / 100) * h}" fill="${f}" ${r.pos || r.bind ? "" : 'opacity=".55"'}/>`;
    });
    const ya = oben + h + 14;
    achseTicks(reste[n - 1].nr - reste[0].nr, 8).forEach((t) => {
      const i = reste.findIndex((r) => r.nr >= reste[0].nr + t);
      if (i >= 0) s += `<text class="dg-klein" x="${links + (i + 0.5) * bw}" y="${ya}" text-anchor="middle">${reste[i].nr}</text>`;
    });
    const hoehe = ya + 8;
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: `Kette ${daten.kette}: Wie frei liegt jede Aminosäure? (% der Oberfläche)`,
      legende: [["berührt Ligand", "var(--dg-1)"], ["dein Unterschied", "var(--dg-2)"], ["übrige", "var(--dg-grau)"]],
      tabelle: tabelleHtml(["Rest", "frei (%)", "Ligand", "Unterschied"], reste.map((r) => [`${r.as}${r.kurz}`, r.frei == null ? "–" : zahl(r.frei, 1), r.bind ? "ja" : "", r.pos ? "ja" : ""]), [1]),
    };
  }

  // ------------------------------------------------------------ 8. Messreihe mit Regressionsgerade (Labore)
  function messreihe(daten, breite) {
    const G = (daten.gruppen || []).filter((g) => Number.isFinite(g.x) && Number.isFinite(g.mittel));
    const P = (daten.punkte || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    const proben = (daten.proben || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!P.length) return { svg: "", hoehe: 0, tipps: [], titel: daten.titel || "Messreihe", tabelle: "" };
    const links = 64, unten = 44, oben = 18, rechts = 16;
    const hoehe = Math.max(240, Math.min(360, Math.round(breite * 0.42)));
    const bz = breite - links - rechts, hz = hoehe - oben - unten;
    const xs = [...P.map((p) => p.x), ...proben.map((p) => p.x)];
    const ys = [...P.map((p) => p.y), ...proben.map((p) => p.y),
      ...G.flatMap((g) => (g.sd ? [g.mittel + g.sd, g.mittel - g.sd] : []))];
    const spanne = (werte) => {
      let lo = Math.min(...werte), hi = Math.max(...werte);
      if (lo === hi) { lo -= 1; hi += 1; }
      const luft = (hi - lo) * 0.08;
      lo -= luft; hi += luft;
      if (lo > 0 && lo < (hi - lo) * 0.6) lo = 0;        // Null mitnehmen, wenn sie nah liegt
      return [lo, hi];
    };
    const [x0, x1] = spanne(xs), [y0, y1] = spanne(ys);
    const X = (v) => links + ((v - x0) / (x1 - x0)) * bz;
    const Y = (v) => oben + hz - ((v - y0) / (y1 - y0)) * hz;
    const ticks = (lo, hi, n = 5) => {
      const roh = (hi - lo) / n, pot = Math.pow(10, Math.floor(Math.log10(roh || 1)));
      const schritt = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((x) => x >= roh) || pot * 10;
      const t = [];
      for (let v = Math.ceil(lo / schritt) * schritt; v <= hi + 1e-9; v += schritt) t.push(+v.toFixed(10));
      return t;
    };
    const kurzZahl = (v) => (Math.abs(v) >= 1000 || (v !== 0 && Math.abs(v) < 0.01)
      ? Number(v).toExponential(1).replace(".", ",").replace("e", "·10^") : zahl(v, Math.abs(v) < 10 ? 2 : 0));
    let s = "";
    for (const t of ticks(y0, y1)) {
      s += `<line class="dg-gitter" x1="${links}" x2="${links + bz}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}"/>
        <text class="dg-tick" x="${links - 8}" y="${(Y(t) + 4).toFixed(1)}" text-anchor="end">${esc(kurzZahl(t))}</text>`;
    }
    for (const t of ticks(x0, x1)) {
      s += `<text class="dg-tick" x="${X(t).toFixed(1)}" y="${oben + hz + 18}" text-anchor="middle">${esc(kurzZahl(t))}</text>`;
    }
    s += `<text class="dg-achse-titel" x="${links + bz / 2}" y="${oben + hz + 36}" text-anchor="middle">${esc(daten.xName || "x")}</text>
      <text class="dg-achse-titel" x="${links - 48}" y="${oben + hz / 2}" transform="rotate(-90 ${links - 48} ${oben + hz / 2})" text-anchor="middle">${esc(daten.yName || "y")}</text>
      <line class="dg-achse" x1="${links}" x2="${links + bz}" y1="${oben + hz}" y2="${oben + hz}"/>
      <line class="dg-achse" x1="${links}" x2="${links}" y1="${oben}" y2="${oben + hz}"/>`;
    const gr = daten.gerade;
    if (gr && Number.isFinite(gr.m)) {
      const ax = x0, bx = x1;
      s += `<line class="dg-regression" x1="${X(ax).toFixed(1)}" y1="${Y(gr.m * ax + gr.b).toFixed(1)}"
        x2="${X(bx).toFixed(1)}" y2="${Y(gr.m * bx + gr.b).toFixed(1)}" stroke="var(--dg-2)" stroke-width="1.8"/>`;
    }
    const tipps = [];
    G.forEach((g, i) => {
      if (g.sd) {
        s += `<line x1="${X(g.x).toFixed(1)}" x2="${X(g.x).toFixed(1)}" y1="${Y(g.mittel + g.sd).toFixed(1)}" y2="${Y(g.mittel - g.sd).toFixed(1)}" stroke="var(--dg-1)" stroke-width="1.2" opacity="0.7"/>`;
      }
      tipps.push(`<b>${esc(kurzZahl(g.x))}</b><br>Mittelwert ${esc(zahl(g.mittel, 3))}${g.sd ? ` ± ${esc(zahl(g.sd, 3))}` : ""} (n = ${g.n})`);
      s += `<g class="dg-zeile" data-i="${i}"><circle class="dg-treffer" cx="${X(g.x).toFixed(1)}" cy="${Y(g.mittel).toFixed(1)}" r="12" fill="transparent"/>
        <circle cx="${X(g.x).toFixed(1)}" cy="${Y(g.mittel).toFixed(1)}" r="4.2" fill="var(--dg-1)"/></g>`;
    });
    if (!G.length) {
      P.forEach((p, i) => {
        tipps.push(`x = ${esc(kurzZahl(p.x))}<br>y = ${esc(zahl(p.y, 3))}`);
        s += `<g class="dg-zeile" data-i="${i}"><circle class="dg-treffer" cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="10" fill="transparent"/>
          <circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.4" fill="var(--dg-1)"/></g>`;
      });
    }
    proben.forEach((p, k) => {
      const i = tipps.length;
      tipps.push(`<b>${esc(p.name)}</b><br>Messwert ${esc(zahl(p.y, 3))} → ${esc(kurzZahl(p.x))}`);
      const cx = X(p.x), cy = Y(p.y);
      s += `<g class="dg-zeile" data-i="${i}"><circle class="dg-treffer" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="12" fill="transparent"/>
        <path d="M${(cx - 5).toFixed(1)} ${(cy - 5).toFixed(1)}l10 10M${(cx + 5).toFixed(1)} ${(cy - 5).toFixed(1)}l-10 10" stroke="var(--dg-3)" stroke-width="2"/>
        <line class="dg-gitter" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" y2="${(oben + hz).toFixed(1)}" stroke-dasharray="3 3"/></g>`;
    });
    const legende = [["Messpunkte (Mittelwert ± SD)", "var(--dg-1)"]];
    if (gr) legende.push([`Gerade${Number.isFinite(gr.r2) ? ` (R² = ${zahl(gr.r2, 4)})` : ""}`, "var(--dg-2)", "linie"]);
    if (proben.length) legende.push(["unbekannte Proben", "var(--dg-3)"]);
    return {
      svg: `<svg ${NS} viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${s}</svg>`, hoehe, tipps,
      titel: daten.titel || "Messreihe", legende,
      tabelle: tabelleHtml([daten.xName || "x", "n", "Mittelwert", "SD"],
        G.map((g) => [kurzZahl(g.x), g.n, zahl(g.mittel, 4), g.sd ? zahl(g.sd, 4) : "–"]), [1, 2, 3]),
    };
  }

  const ARTEN = { laenge_gc: laengeGc, orfs: orfKarte, heatmap, varianten, protein_unterschiede: proteinUnterschiede, baum, zugaenglichkeit, messreihe };

  // ------------------------------------------------------------ Zeichnen und Bedienung
  function zeichne(el) {
    const art = el.dataset.art, fn = ARTEN[art];
    if (!fn) return;
    if (!el._daten) {
      try { el._daten = JSON.parse(el.querySelector("script")?.textContent || "null"); } catch (_) { el._daten = null; }
      el._zustand = {};
    }
    if (!el._daten) return;
    const breite = Math.max(320, Math.round(el.clientWidth || el.parentElement?.clientWidth || 760));
    if (el._breite === breite && el.querySelector(".dg")) return;
    el._breite = breite;
    const tabelleOffen = el.querySelector('[data-dg="tabelle"]')?.getAttribute("aria-pressed") === "true";
    const d = fn(el._daten, breite, el._zustand);
    rahmen(el, { ...d, ki: { titel: d.titel, daten: el._daten } });
    if (d.umschalter) {
      el.querySelector(".dg-knoepfe").insertAdjacentHTML("afterbegin", `<span class="dg-segment" role="group">${d.umschalter.map(([k, name]) =>
        `<button type="button" data-dg="methode" data-wert="${k}" aria-pressed="${k === d.aktiv}">${esc(name)}</button>`).join("")}</span>`);
    }
    el._tipps = d.tipps;
    if (tabelleOffen) tabelleUmschalten(el, true);
  }

  function tabelleUmschalten(el, an) {
    const k = el.querySelector('[data-dg="tabelle"]');
    an = an ?? k.getAttribute("aria-pressed") !== "true";
    k.setAttribute("aria-pressed", String(an));
    el.querySelector(".dg-tabelle").hidden = !an;
    el.querySelector(".dg-flaeche").hidden = an;
  }

  function tipp(el, ziel, ev) {
    const box = el.querySelector(".dg-tip");
    const svg = el.querySelector("svg");
    svg?.querySelectorAll(".aktiv").forEach((x) => x.classList.remove("aktiv"));
    svg?.classList.toggle("dg-fokus", !!ziel);
    if (!ziel) { box.hidden = true; return; }
    ziel.classList.add("aktiv");
    if (ziel.dataset.r != null) {       // Heatmap: Zeile und Spalte mit hervorheben
      svg.querySelectorAll(`[data-r="${ziel.dataset.r}"],[data-c="${ziel.dataset.c}"]`).forEach((x) => x.classList.add("aktiv"));
    }
    box.innerHTML = el._tipps[+ziel.dataset.i] || "";
    box.hidden = false;
    const fig = el.querySelector(".dg").getBoundingClientRect();
    const x = ev.clientX - fig.left, y = ev.clientY - fig.top;
    const bw = box.offsetWidth, bh = box.offsetHeight;
    box.style.left = Math.max(4, Math.min(x + 14, fig.width - bw - 4)) + "px";
    box.style.top = (y - bh - 12 < 0 ? y + 18 : y - bh - 12) + "px";
  }

  function kiText(el) {
    const { titel, daten } = el._ki;
    let json = JSON.stringify(daten);
    if (json.length > 7000) json = json.slice(0, 7000) + " …(gekürzt)";
    return { frage: `Was zeigt das Diagramm „${titel}“, und was fällt daran auf?`, zusatz: `DIAGRAMM „${titel}“ (Daten als JSON):\n${json}` };
  }

  function binde(container) {
    if (container._dgGebunden) return;
    container._dgGebunden = true;
    const zeigeTipp = (ev) => {
      const el = ev.target.closest?.(".diagramm");
      if (!el?._tipps) return;
      tipp(el, ev.target.closest("[data-i]"), ev);
    };
    container.addEventListener("pointermove", zeigeTipp);
    container.addEventListener("pointerdown", (ev) => {        // Finger: Antippen zeigt den Wert, Tippen daneben schließt
      if (ev.pointerType === "mouse") return;
      container.querySelectorAll(".diagramm").forEach((el) => el._tipps && !el.contains(ev.target) && tipp(el, null));
      zeigeTipp(ev);
    });
    container.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "touch") return; container.querySelectorAll(".diagramm").forEach((el) => el._tipps && tipp(el, null)); }, true);
    container.addEventListener("click", (ev) => {
      const k = ev.target.closest("[data-dg]");
      const el = k?.closest(".diagramm");
      if (!el) return;
      ev.stopPropagation();
      if (k.dataset.dg === "tabelle") tabelleUmschalten(el);
      else if (k.dataset.dg === "ki") { const { frage, zusatz } = kiText(el); ctx.kiFragen(frage, zusatz); }
      else if (k.dataset.dg === "methode") { el._zustand.methode = k.dataset.wert; el._breite = 0; zeichne(el); }
    });
  }

  const beobachter = "ResizeObserver" in window ? new ResizeObserver((eintraege) => {
    for (const e of eintraege) if (e.target.isConnected && Math.abs((e.target._breite || 0) - e.contentRect.width) > 24) { e.target._breite = 0; zeichne(e.target); }
  }) : null;

  return {
    zeichneAlle(container) {
      if (!container) return;
      binde(container);
      container.querySelectorAll(".diagramm[data-art]").forEach((el) => {
        if (el.closest("[hidden]") || el.closest(".zu")) return;      // eingeklappt: später beim Aufklappen
        zeichne(el);
        beobachter?.observe(el);
      });
    },
  };
};
