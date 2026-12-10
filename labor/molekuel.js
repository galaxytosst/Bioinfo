/* BioLabor – Molekül-Zeichner für den Dokumenten-Editor (Projekte).
 * Eigenes SVG-Werkzeug ohne fremde Bibliothek: Skelettformel (C und H an C werden weggelassen, Heteroatome mit
 * berechneten H), Keil- und Strichbindungen für die räumliche Lage, Doppel- und Dreifachbindungen, Ringe, Ladungen.
 * Daraus: Summenformel (Hill), molare Masse, SMILES (ohne Stereo) und Warnungen bei überschrittener Wertigkeit.
 * In der installierten App lässt sich eine Struktur per Name aus PubChem laden (2D-Koordinaten als Molfile). */
"use strict";
window.MolekuelModul = function (c) {
  const { esc, dialog, dialogZu, meldung, Netz } = c;

  // ================================================================ Chemie-Daten
  const WERTIGKEIT = { C: [4], N: [3], O: [2], S: [2, 4, 6], P: [3, 5], H: [1], F: [1], Cl: [1], Br: [1], I: [1], B: [3], Si: [4], Se: [2], Na: [1], K: [1], Mg: [2], Ca: [2], Fe: [2, 3], Zn: [2] };
  const MASSE = { H: 1.008, C: 12.011, N: 14.007, O: 15.999, S: 32.06, P: 30.974, F: 18.998, Cl: 35.45, Br: 79.904, I: 126.904, B: 10.81, Si: 28.085,
    Se: 78.971, Na: 22.990, K: 39.098, Mg: 24.305, Ca: 40.078, Fe: 55.845, Zn: 65.38 };
  const FARBE = { N: "#2f5fd0", O: "#d1302a", S: "#b08900", P: "#d4730b", F: "#1f9e4a", Cl: "#1f9e4a", Br: "#a5402a", I: "#7b3fa0", B: "#c07a5a" };
  const ORGANISCH = new Set(["B", "C", "N", "O", "P", "S", "F", "Cl", "Br", "I"]);

  const leer = () => ({ atome: [], bindungen: [], naechste: 1 });
  const kopie = (m) => JSON.parse(JSON.stringify(m));
  const atom = (m, id) => m.atome.find((a) => a.id === id);
  const nachbarn = (m, id) => m.bindungen.filter((b) => b.a === id || b.b === id).map((b) => ({ b, n: atom(m, b.a === id ? b.b : b.a) }));
  const bindungZwischen = (m, x, y) => m.bindungen.find((b) => (b.a === x && b.b === y) || (b.a === y && b.b === x));

  const ONIUM = new Set(["N", "P", "O", "S", "Se", "F", "Cl", "Br", "I"]);
  const bindSumme = (m, a) => nachbarn(m, a.id).reduce((s, { b }) => s + b.ord, 0);
  /* Verschiebung der Wertigkeit durch eine Ladung: C+ und C− haben 3 Bindungen, N+ 4 (Ammonium), O+ 3 (Oxonium),
     S+ 3 (Sulfonium), Cl+ 2 (Chloronium), B− 4 (Borat). */
  function verschiebung(el, q) {
    if (el === "C" || el === "Si") return -Math.abs(q);
    if (el === "B") return -q;
    if (ONIUM.has(el)) return q;
    return -Math.abs(q);
  }
  /* Formalladung automatisch aus der Bindungszahl, solange der Nutzer sie nicht selbst gesetzt hat (a.qFest).
     Eine Bindung über der kleinsten Wertigkeit ergibt ein Onium-Ion (+1), B mit 4 Bindungen ein Borat (−1).
     Was sich so nicht erklären lässt (C mit 5, O mit 4 Bindungen), bleibt ungeladen und wird als Fehler markiert. */
  function autoLadung(m, a) {
    const werte = WERTIGKEIT[a.el], summe = bindSumme(m, a);
    if (!werte || werte.includes(summe)) return 0;
    if (ONIUM.has(a.el) && summe === Math.min(...werte) + 1) return 1;
    if (a.el === "B" && summe === 4) return -1;
    return 0;
  }
  function ladungenAnpassen(m) {
    for (const a of m.atome) if (!a.qFest) { const q = autoLadung(m, a); if (q) { a.ladung = q; a.qAuto = true; } else if (a.qAuto || !a.ladung) { a.ladung = 0; delete a.qAuto; } }
    return m;
  }
  function hAnzahl(m, a) {
    const summe = bindSumme(m, a), q = a.ladung || 0;
    const werte = WERTIGKEIT[a.el];
    if (!werte) return 0;
    const d = verschiebung(a.el, q);
    const passend = werte.map((v) => v + d).find((v) => v >= summe);
    return Math.max(0, (passend ?? Math.max(...werte) + d) - summe);
  }
  function zuViel(m, a) {
    const werte = WERTIGKEIT[a.el];
    if (!werte) return false;
    return bindSumme(m, a) > Math.max(...werte) + verschiebung(a.el, a.ladung || 0);
  }
  const maxBindungen = (a) => Math.max(...(WERTIGKEIT[a.el] || [0])) + verschiebung(a.el, a.ladung || 0);

  function summenformel(m) {
    ladungenAnpassen(m);
    const z = {};
    let q = 0;
    for (const a of m.atome) { z[a.el] = (z[a.el] || 0) + 1; const h = hAnzahl(m, a); if (h) z.H = (z.H || 0) + h; q += a.ladung || 0; }
    const teil = (el) => (z[el] ? el + (z[el] > 1 ? z[el] : "") : "");
    const rest = Object.keys(z).filter((e) => !(z.C && (e === "C" || e === "H"))).sort();
    let f = z.C ? teil("C") + teil("H") + rest.map(teil).join("") : rest.map(teil).join("");
    if (q) f += (Math.abs(q) > 1 ? Math.abs(q) : "") + (q > 0 ? "+" : "−");
    const masse = Object.entries(z).reduce((s, [e, n]) => s + (MASSE[e] || 0) * n, 0);
    return { text: f, masse, unbekannt: Object.keys(z).filter((e) => !MASSE[e]) };
  }
  const formelHtml = (f) => esc(f).replace(/(\d+)/g, "<sub>$1</sub>").replace(/<sub>(\d+)<\/sub>([+−])$/, "<sup>$1$2</sup>").replace(/([^>])([+−])$/, "$1<sup>$2</sup>");

  /* SMILES per Tiefensuche, Ringschlüsse mit Ziffern. Ohne Aromatizität und ohne Stereo. */
  function smiles(m) {
    if (!m.atome.length) return "";
    ladungenAnpassen(m);
    const besucht = new Set(), teile = [];
    const ringe = new Map();      // Bindungs-id → Ringnummer
    let nr = 1;
    const sym = (a) => {
      const q = a.ladung || 0;
      if (ORGANISCH.has(a.el) && !q) return a.el;
      const h = hAnzahl(m, a);
      return `[${a.el}${h ? "H" + (h > 1 ? h : "") : ""}${q ? (q > 0 ? "+" : "-") + (Math.abs(q) > 1 ? Math.abs(q) : "") : ""}]`;
    };
    const zeichen = (b) => (b.ord === 2 ? "=" : b.ord === 3 ? "#" : "");
    // 1. Spannbaum finden, Rest sind Ringschlüsse
    const baum = new Set(), reihenfolge = new Map();
    const tief = (id, von) => {
      besucht.add(id);
      for (const { b, n } of nachbarn(m, id)) {
        if (b.id === von) continue;
        if (!besucht.has(n.id)) { baum.add(b.id); tief(n.id, b.id); }
      }
    };
    const start = [];
    for (const a of m.atome) if (!besucht.has(a.id)) { start.push(a.id); tief(a.id, null); }
    const schluss = m.bindungen.filter((b) => !baum.has(b.id));
    // 2. schreiben
    const schreiben = (id, von) => {
      const a = atom(m, id);
      let s = sym(a);
      for (const b of schluss.filter((x) => x.a === id || x.b === id)) {
        if (ringe.has(b.id)) { s += ringe.get(b.id).t; ringe.delete(b.id); }
        else { const n = nr++; const t = n > 9 ? "%" + n : String(n); ringe.set(b.id, { t }); s += zeichen(b) + t; }
      }
      const kinder = nachbarn(m, id).filter(({ b }) => baum.has(b.id) && b.id !== von);
      kinder.forEach(({ b, n }, i) => {
        const teil = zeichen(b) + schreiben(n.id, b.id);
        s += i < kinder.length - 1 ? `(${teil})` : teil;
      });
      return s;
    };
    for (const id of start) teile.push(schreiben(id, null));
    reihenfolge.clear();
    return teile.join(".");
  }

  // ================================================================ Geometrie
  const L = 1;                                 // Bindungslänge in Modell-Einheiten
  const abstand = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const winkel = (p, q) => Math.atan2(q.y - p.y, q.x - p.x);
  function freieRichtung(m, a) {
    const nb = nachbarn(m, a.id).map(({ n }) => n);
    if (!nb.length) return -Math.PI / 6;
    if (nb.length === 1) {
      const n = nb[0];
      const zurueck = winkel(a, n);
      const kand = [zurueck + (2 * Math.PI) / 3, zurueck - (2 * Math.PI) / 3];
      const vor = nachbarn(m, n.id).map(({ n: x }) => x).filter((x) => x.id !== a.id)[0];
      if (vor) {
        const kreuz = (p, q, r) => (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
        const s1 = Math.sign(kreuz(vor, n, a));
        const gut = kand.find((w) => Math.sign(kreuz(n, a, { x: a.x + Math.cos(w), y: a.y + Math.sin(w) })) === -s1);
        if (gut != null) return gut;
      }
      return Math.abs(Math.sin(kand[0])) <= Math.abs(Math.sin(kand[1])) ? kand[0] : kand[1];
    }
    const w = nb.map((n) => winkel(a, n)).sort((x, y) => x - y);
    let best = 0, luecke = -1;
    w.forEach((x, i) => { const y = i === w.length - 1 ? w[0] + 2 * Math.PI : w[i + 1]; if (y - x > luecke) { luecke = y - x; best = x + (y - x) / 2; } });
    return best;
  }
  const FANG = { f: 1 };                       // Fangradius: mit dem Finger größer
  function trefferAtom(m, p, r = 0.32 * FANG.f) {
    let best = null, d = r;
    for (const a of m.atome) { const x = abstand(a, p); if (x < d) { d = x; best = a; } }
    return best;
  }
  function trefferBindung(m, p) {
    let best = null, d = 0.2 * FANG.f;
    for (const b of m.bindungen) {
      const A = atom(m, b.a), B = atom(m, b.b);
      const vx = B.x - A.x, vy = B.y - A.y, t = Math.max(0, Math.min(1, ((p.x - A.x) * vx + (p.y - A.y) * vy) / (vx * vx + vy * vy || 1)));
      const x = Math.hypot(A.x + t * vx - p.x, A.y + t * vy - p.y);
      if (x < d) { d = x; best = b; }
    }
    return best;
  }
  function neuesAtom(m, x, y, el = "C") {
    const da = trefferAtom(m, { x, y }, 0.25);
    if (da) return da;
    const a = { id: m.naechste++, el, x, y, ladung: 0 };
    m.atome.push(a);
    return a;
  }
  function verbinden(m, a, b, ord = 1, stereo = 0) {
    if (a.id === b.id) return null;
    const alt = bindungZwischen(m, a.id, b.id);
    if (alt) return alt;
    const x = { id: m.naechste++, a: a.id, b: b.id, ord, stereo };
    m.bindungen.push(x);
    return x;
  }
  function ring(m, n, aromatisch, p, treffer) {
    const R = L / (2 * Math.sin(Math.PI / n));
    const apo = L / (2 * Math.tan(Math.PI / n));
    let punkte = [], vorhanden = [];
    if (treffer?.bindung) {
      const A = atom(m, treffer.bindung.a), B = atom(m, treffer.bindung.b);
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      let nx = -(B.y - A.y), ny = B.x - A.x;
      const len = Math.hypot(nx, ny); nx /= len; ny /= len;
      // auf die Seite mit weniger Atomen
      const seite = m.atome.reduce((s, a) => s + Math.sign((a.x - mx) * nx + (a.y - my) * ny), 0);
      if (seite > 0) { nx = -nx; ny = -ny; }
      const cx = mx + nx * apo, cy = my + ny * apo;
      const wA = Math.atan2(A.y - cy, A.x - cx), wB = Math.atan2(B.y - cy, B.x - cx);
      let schritt = wB - wA; while (schritt > Math.PI) schritt -= 2 * Math.PI; while (schritt < -Math.PI) schritt += 2 * Math.PI;
      for (let i = 0; i < n; i++) punkte.push({ x: cx + R * Math.cos(wA + i * schritt), y: cy + R * Math.sin(wA + i * schritt) });
      vorhanden = [A, B];
    } else if (treffer?.atom) {
      const A = treffer.atom;
      if (nachbarn(m, A.id).length) {                       // Ring als Substituent über eine Einfachbindung
        const w = freieRichtung(m, A);
        const B = neuesAtom(m, A.x + L * Math.cos(w), A.y + L * Math.sin(w));
        verbinden(m, A, B);
        const cx = B.x + R * Math.cos(w), cy = B.y + R * Math.sin(w);
        for (let i = 0; i < n; i++) { const t = w + Math.PI + (i * 2 * Math.PI) / n; punkte.push({ x: cx + R * Math.cos(t), y: cy + R * Math.sin(t) }); }
        vorhanden = [B];
      } else {
        const cx = A.x, cy = A.y + R;
        for (let i = 0; i < n; i++) { const t = -Math.PI / 2 + (i * 2 * Math.PI) / n; punkte.push({ x: cx + R * Math.cos(t), y: cy + R * Math.sin(t) }); }
        vorhanden = [A];
      }
    } else {
      for (let i = 0; i < n; i++) { const t = -Math.PI / 2 + (i * 2 * Math.PI) / n; punkte.push({ x: p.x + R * Math.cos(t), y: p.y + R * Math.sin(t) }); }
    }
    const at = punkte.map((q, i) => vorhanden[i] || neuesAtom(m, q.x, q.y));
    for (let i = 0; i < n; i++) verbinden(m, at[i], at[(i + 1) % n]);
    if (aromatisch) {
      // Kekulé-Form: freie Atome des Rings paarweise der Reihe nach mit Doppelbindungen versehen
      const hatDoppel = (x) => nachbarn(m, x.id).some(({ b: y }) => y.ord === 2);
      const frei = at.map((x) => !hatDoppel(x));
      let s = frei.findIndex((f, i) => f && !frei[(i - 1 + n) % n]);
      if (s < 0) s = 0;
      for (let k = 0; k < n; k++) {
        const i = (s + k) % n, j = (i + 1) % n;
        if (frei[i] && frei[j]) { const b = bindungZwischen(m, at[i].id, at[j].id); if (b) { b.ord = 2; frei[i] = frei[j] = false; k++; } }
      }
    }
  }

  // ================================================================ Formatieren (gleichmäßige Skelettformel)
  /* Kleinste Ringe: je Bindung der kürzeste andere Weg zwischen ihren Enden (bis 8 Atome). */
  function ringeFinden(m) {
    const ringe = [], gesehen = new Set();
    for (const b of m.bindungen) {
      const vor = new Map([[b.a, null]]), schlange = [b.a];
      while (schlange.length && !vor.has(b.b)) {
        const x = schlange.shift();
        for (const { b: y, n } of nachbarn(m, x)) if (y.id !== b.id && !vor.has(n.id)) { vor.set(n.id, x); schlange.push(n.id); }
      }
      if (!vor.has(b.b)) continue;
      const weg = []; for (let x = b.b; x != null; x = vor.get(x)) weg.push(x);
      if (weg.length > 8) continue;
      const k = [...weg].sort((x, y) => x - y).join(",");
      if (!gesehen.has(k)) { gesehen.add(k); ringe.push(weg); }
    }
    return ringe;
  }

  /* Abstandsbedingungen (Bindung = 1, Winkel über 1-3-Abstände, Ringe als regelmäßige Vielecke, Ketten im Zickzack),
   * iterativ erfüllt; danach so gedreht, dass die Lage der alten möglichst gleicht und viele Bindungen auf 30°-Rastern liegen. */
  function formatieren(m) {
    if (m.atome.length < 2) return m;
    const idx = new Map(m.atome.map((a, i) => [a.id, i]));
    const P = m.atome.map((a) => ({ x: a.x, y: a.y }));
    const alt = P.map((p) => ({ ...p }));
    const B = [];                                   // [i, j, soll, gewicht, nurAbstossen]
    const paare = new Set();
    const setze = (i, j, soll, w, nurAb = false) => { const k = i < j ? `${i},${j}` : `${j},${i}`; if (paare.has(k) && !nurAb) return; paare.add(k); B.push([i, j, soll, w, nurAb]); };
    const ringe = ringeFinden(m);
    for (const r of ringe) {                        // regelmäßige Vielecke
      const n = r.length, R = L / (2 * Math.sin(Math.PI / n));
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const k = Math.min(b - a, n - (b - a));
        setze(idx.get(r[a]), idx.get(r[b]), 2 * R * Math.sin((k * Math.PI) / n), 1);
      }
    }
    for (const b of m.bindungen) setze(idx.get(b.a), idx.get(b.b), L, 1);
    const imRing = new Set(ringe.flat());
    for (const a of m.atome) {
      const nb = nachbarn(m, a.id);
      const linear = nb.some(({ b }) => b.ord === 3) || (nb.length === 2 && nb.every(({ b }) => b.ord === 2));
      const grad = nb.length;
      const soll = linear ? 2 * L : grad >= 4 ? L * Math.SQRT2 : L * Math.sqrt(3);
      for (let x = 0; x < nb.length; x++) for (let y = x + 1; y < nb.length; y++) {
        const i = idx.get(nb[x].n.id), j = idx.get(nb[y].n.id);
        // an Ringatomen gibt der Ring den Winkel vor; Substituenten bekommen den größten Abstand
        const beideRing = imRing.has(a.id) && imRing.has(nb[x].n.id) && imRing.has(nb[y].n.id) && ringe.some((r) => r.includes(a.id) && r.includes(nb[x].n.id) && r.includes(nb[y].n.id));
        if (!beideRing) setze(i, j, imRing.has(a.id) && grad === 3 ? L * Math.sqrt(3) : soll, 0.6, grad >= 4 && !linear);
      }
    }
    // Zickzack: 1-4-Abstand in Ketten (trans)
    for (const b of m.bindungen) {
      if (imRing.has(b.a) && imRing.has(b.b)) continue;
      for (const { n: x } of nachbarn(m, b.a)) for (const { n: y } of nachbarn(m, b.b)) {
        if (x.id === b.b || y.id === b.a || x.id === y.id) continue;
        if (nachbarn(m, b.a).length === 2 && nachbarn(m, b.b).length === 2) setze(idx.get(x.id), idx.get(y.id), L * Math.sqrt(7), 0.3);
      }
    }
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (!paare.has(`${i},${j}`)) setze(i, j, L * 1.25, 0.5, true);
    // lösen
    for (let it = 0; it < 600; it++) {
      const s = it < 450 ? 1 : 0.5;
      for (const [i, j, soll, w, nurAb] of B) {
        const dx = P[j].x - P[i].x, dy = P[j].y - P[i].y;
        let d = Math.hypot(dx, dy);
        if (d < 1e-6) { P[j].x += 0.01 * (Math.random() - 0.5); P[j].y += 0.01; continue; }
        if (nurAb && d >= soll) continue;
        const k = ((d - soll) / d) * 0.5 * w * s;
        P[i].x += dx * k; P[i].y += dy * k; P[j].x -= dx * k; P[j].y -= dy * k;
      }
    }
    // Lage an die alte anpassen (Drehung um den Schwerpunkt, ohne Spiegeln)
    const mitte = (Q) => ({ x: Q.reduce((s, p) => s + p.x, 0) / Q.length, y: Q.reduce((s, p) => s + p.y, 0) / Q.length });
    const ca = mitte(alt), cn = mitte(P);
    let sxx = 0, sxy = 0;
    P.forEach((p, i) => { const ax = alt[i].x - ca.x, ay = alt[i].y - ca.y, nx = p.x - cn.x, ny = p.y - cn.y; sxx += nx * ax + ny * ay; sxy += nx * ay - ny * ax; });
    let dreh = Math.atan2(sxy, sxx);
    // auf das 30°-Raster einrasten, das die meisten Bindungen trifft
    const winkelNach = (w) => m.bindungen.map((b) => { const p = P[idx.get(b.a)], q = P[idx.get(b.b)]; return Math.atan2(q.y - p.y, q.x - p.x) + w; });
    let besteZahl = -1, besterDreh = dreh;
    for (const w0 of winkelNach(dreh)) {
      const korr = Math.round(w0 / (Math.PI / 6)) * (Math.PI / 6) - w0;
      if (Math.abs(korr) > Math.PI / 12) continue;
      const zahl = winkelNach(dreh + korr).filter((w) => Math.abs(w - Math.round(w / (Math.PI / 6)) * (Math.PI / 6)) < 0.035).length;
      if (zahl > besteZahl) { besteZahl = zahl; besterDreh = dreh + korr; }
    }
    const cos = Math.cos(besterDreh), sin = Math.sin(besterDreh);
    m.atome.forEach((a, i) => { const x = P[i].x - cn.x, y = P[i].y - cn.y; a.x = ca.x + x * cos - y * sin; a.y = ca.y + x * sin + y * cos; });
    return m;
  }

  // ================================================================ Zeichnen (SVG)
  function beschriftung(m, a) {
    const h = hAnzahl(m, a), nb = nachbarn(m, a.id);
    const zeigen = a.el !== "C" || !nb.length || a.ladung || a.zeigen;
    if (!zeigen) return null;
    const hZahl = a.el === "C" && nb.length ? 0 : h;
    const links = !!(nb.length && nb.every(({ n }) => n.x > a.x + 0.05) && hZahl);   // HO–, H2N– links vom Atom
    const sub = (n) => (n > 1 ? `<tspan dy="0.13" font-size="0.32">${n}</tspan>` : "");
    const zurueck = (n) => (n > 1 ? ' dy="-0.13"' : "");
    const qText = a.ladung ? `${Math.abs(a.ladung) > 1 ? Math.abs(a.ladung) : ""}${a.ladung > 0 ? "+" : "−"}` : "";
    const q = (dy) => (qText ? `<tspan dy="${dy}" font-size="0.32">${qText}</tspan>` : "");
    let html;
    if (!hZahl) html = `<tspan>${a.el}</tspan>${q(-0.2)}`;
    else if (links) html = `<tspan>H</tspan>${sub(hZahl)}<tspan${zurueck(hZahl)}>${a.el}</tspan>${q(-0.2)}`;
    else html = `<tspan>${a.el}H</tspan>${sub(hZahl)}${q(hZahl > 1 ? -0.33 : -0.2)}`;
    return { html, links, breite: 0.16 * a.el.length };
  }

  function svg(m, { auswahl = null, export: aus = false, rand = 0.7 } = {}) {
    if (!m.atome.length) return "";
    ladungenAnpassen(m);
    const xs = m.atome.map((a) => a.x), ys = m.atome.map((a) => a.y);
    const x0 = Math.min(...xs) - rand, y0 = Math.min(...ys) - rand, w = Math.max(...xs) - x0 + rand, h = Math.max(...ys) - y0 + rand;
    const strich = aus ? "#1b1b1d" : "currentColor";
    const lab = new Map(m.atome.map((a) => [a.id, beschriftung(m, a)]));
    let linien = "";
    const kuerzen = (A, B) => {
      const d = abstand(A, B) || 1, ux = (B.x - A.x) / d, uy = (B.y - A.y) / d;
      const ka = lab.get(A.id) ? 0.28 : 0, kb = lab.get(B.id) ? 0.28 : 0;
      return { x1: A.x + ux * ka, y1: A.y + uy * ka, x2: B.x - ux * kb, y2: B.y - uy * kb, ux, uy };
    };
    for (const b of m.bindungen) {
      const A = atom(m, b.a), B = atom(m, b.b);
      const k = kuerzen(A, B);
      const nx = -k.uy, ny = k.ux;
      const fehlt = auswahl?.bindung === b.id ? ' stroke="#e2572c"' : "";
      if (b.stereo === 1) {                         // Keil: schmal an a, breit an b
        const s = 0.12;
        linien += `<polygon points="${k.x1},${k.y1} ${k.x2 + nx * s},${k.y2 + ny * s} ${k.x2 - nx * s},${k.y2 - ny * s}" fill="${fehlt ? "#e2572c" : strich}" stroke="none" data-b="${b.id}"/>`;
      } else if (b.stereo === 6) {                  // Strichkeil
        const n = 7;
        for (let i = 1; i <= n; i++) {
          const t = i / n, s = 0.12 * t, cx = k.x1 + (k.x2 - k.x1) * t, cy = k.y1 + (k.y2 - k.y1) * t;
          linien += `<line x1="${cx + nx * s}" y1="${cy + ny * s}" x2="${cx - nx * s}" y2="${cy - ny * s}" stroke="${fehlt ? "#e2572c" : strich}" stroke-width="0.045"/>`;
        }
        linien += `<line x1="${k.x1}" y1="${k.y1}" x2="${k.x2}" y2="${k.y2}" stroke="transparent" stroke-width="0.25" data-b="${b.id}"/>`;
      } else {
        const linie = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${strich}" stroke-width="0.055" stroke-linecap="round"${fehlt}/>`;
        if (b.ord === 1) linien += linie(k.x1, k.y1, k.x2, k.y2);
        else if (b.ord === 3) { const o = 0.13; linien += linie(k.x1, k.y1, k.x2, k.y2) + linie(k.x1 + nx * o, k.y1 + ny * o, k.x2 + nx * o, k.y2 + ny * o) + linie(k.x1 - nx * o, k.y1 - ny * o, k.x2 - nx * o, k.y2 - ny * o); }
        else {
          // Doppelbindung: zweite Linie zur Seite mit mehr Nachbarn (Ringinnenseite), sonst mittig
          const andere = [...nachbarn(m, A.id), ...nachbarn(m, B.id)].map(({ n }) => n).filter((n) => n.id !== A.id && n.id !== B.id);
          const seite = andere.reduce((s, n) => s + Math.sign((n.x - A.x) * nx + (n.y - A.y) * ny), 0);
          if (!seite || (lab.get(A.id) && lab.get(B.id))) {
            const o = 0.07;
            linien += linie(k.x1 + nx * o, k.y1 + ny * o, k.x2 + nx * o, k.y2 + ny * o) + linie(k.x1 - nx * o, k.y1 - ny * o, k.x2 - nx * o, k.y2 - ny * o);
          } else {
            const o = 0.15 * Math.sign(seite), kz = 0.14;
            linien += linie(k.x1, k.y1, k.x2, k.y2) + linie(k.x1 + nx * o + k.ux * kz, k.y1 + ny * o + k.uy * kz, k.x2 + nx * o - k.ux * kz, k.y2 + ny * o - k.uy * kz);
          }
        }
        if (!aus) linien += `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="transparent" stroke-width="0.25" data-b="${b.id}"/>`;
      }
    }
    let texte = "", punkte = "";
    for (const a of m.atome) {
      const l = lab.get(a.id);
      const falsch = zuViel(m, a);
      if (l) {
        const farbe = falsch ? "#d1302a" : FARBE[a.el] || strich;
        texte += `<text x="${l.links ? a.x + l.breite : a.x - l.breite}" y="${a.y + 0.17}" font-size="0.48" font-family="Arial, Helvetica, sans-serif" fill="${farbe}" text-anchor="${l.links ? "end" : "start"}">${l.html}</text>`;
      } else if (falsch) texte += `<circle cx="${a.x}" cy="${a.y}" r="0.16" fill="none" stroke="#d1302a" stroke-width="0.05"/>`;
      if (!aus) punkte += `<circle cx="${a.x}" cy="${a.y}" r="0.24" class="mz-punkt ${auswahl?.atom === a.id ? "an" : ""}" data-a="${a.id}"/>`;
    }
    const breitePx = Math.round(w * 30), hoehePx = Math.round(h * 30);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0.toFixed(3)} ${y0.toFixed(3)} ${w.toFixed(3)} ${h.toFixed(3)}" ${aus ? `width="${breitePx}" height="${hoehePx}"` : ""} role="img">${linien}${texte}${punkte}</svg>`;
  }

  // ================================================================ Molfile (PubChem)
  function ausMolfile(text) {
    const z = text.split(/\r?\n/);
    const kopf = z[3] || "";
    const na = parseInt(kopf.slice(0, 3), 10), nb = parseInt(kopf.slice(3, 6), 10);
    if (!(na > 0)) throw new Error("Kein gültiges Molfile.");
    const m = leer();
    const LADUNG = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };
    const roh = [];
    for (let i = 0; i < na; i++) {
      const l = z[4 + i];
      roh.push({ id: i + 1, x: parseFloat(l.slice(0, 10)), y: -parseFloat(l.slice(10, 20)), el: l.slice(31, 34).trim(), ladung: LADUNG[parseInt(l.slice(36, 39), 10)] || 0 });
    }
    const bd = [];
    for (let i = 0; i < nb; i++) {
      const l = z[4 + na + i];
      bd.push({ a: parseInt(l.slice(0, 3), 10), b: parseInt(l.slice(3, 6), 10), ord: Math.min(3, parseInt(l.slice(6, 9), 10) || 1), stereo: parseInt(l.slice(9, 12), 10) || 0 });
    }
    for (const l of z) {
      if (!l.startsWith("M  CHG")) continue;
      const w = l.slice(6).trim().split(/\s+/).map(Number);
      for (let i = 1; i + 1 < w.length; i += 2) { const a = roh.find((x) => x.id === w[i]); if (a) a.ladung = w[i + 1]; }
    }
    // H an Kohlenstoff ohne Keil weglassen; die App rechnet H selbst
    const weg = new Set(roh.filter((a) => a.el === "H" && bd.filter((b) => b.a === a.id || b.b === a.id).every((b) => b.stereo === 0)).map((a) => a.id));
    const laengen = bd.filter((b) => !weg.has(b.a) && !weg.has(b.b)).map((b) => { const A = roh[b.a - 1], B = roh[b.b - 1]; return Math.hypot(A.x - B.x, A.y - B.y); }).sort((x, y) => x - y);
    const f = laengen.length ? L / laengen[Math.floor(laengen.length / 2)] : 1;
    const neu = new Map();
    for (const a of roh) if (!weg.has(a.id)) { const x = { id: m.naechste++, el: a.el, x: a.x * f, y: a.y * f, ladung: a.ladung, ...(a.ladung ? { qFest: true } : {}) }; m.atome.push(x); neu.set(a.id, x.id); }
    for (const b of bd) if (neu.has(b.a) && neu.has(b.b)) m.bindungen.push({ id: m.naechste++, a: neu.get(b.a), b: neu.get(b.b), ord: b.ord === 4 ? 1 : b.ord, stereo: [1, 6].includes(b.stereo) ? b.stereo : 0 });
    return m;
  }

  // ================================================================ SMILES lesen (für Übungsaufgaben)
  /* Liest SMILES ohne Stereo: Organische Atome, [Klammeratome] mit H und Ladung, = # – Bindungen, Verzweigungen, Ringe (1–9, %nn),
   * aromatische Kleinbuchstaben (werden in eine Kekulé-Struktur umgewandelt) und getrennte Teile mit ".". Die Lage entsteht aus einem
   * groben Zickzack und wird mit formatieren() geglättet. Wirft einen Fehler bei unlesbarer Eingabe. */
  function ausSmiles(text) {
    const s = String(text || "").trim().replace(/\s+/g, "");
    if (!s) throw new Error("Leeres SMILES.");
    const m = leer();
    const ORG = ["Cl", "Br", "B", "C", "N", "O", "P", "S", "F", "I"], ARO = ["b", "c", "n", "o", "p", "s"];
    const arom = new Set(), mitH = new Map();
    let vorher = null, bindung = null, i = 0;
    const keller = [], ring = new Map();
    const neu = (el, extra = {}) => {
      if (!WERTIGKEIT[el]) throw new Error(`Unbekanntes Element „${el}“.`);
      const a = { id: m.naechste++, el, x: 0, y: 0, ladung: 0, ...extra };
      m.atome.push(a);
      return a;
    };
    const binde = (x, y, ord, aro = false) => {
      if (x.id === y.id) throw new Error("Atom mit sich selbst verbunden.");
      if (bindungZwischen(m, x.id, y.id)) throw new Error("Doppelte Bindung zwischen zwei Atomen.");
      const b = { id: m.naechste++, a: x.id, b: y.id, ord, stereo: 0 };
      if (aro) b.aro = true;
      m.bindungen.push(b);
    };
    const anfuegen = (a, aromatisch) => {
      if (aromatisch) arom.add(a.id);
      if (vorher) {
        const ord = bindung === "=" ? 2 : bindung === "#" ? 3 : 1;
        binde(vorher, a, ord, bindung === null && arom.has(vorher.id) && aromatisch);
      }
      vorher = a; bindung = null;
    };
    while (i < s.length) {
      const z = s[i];
      if (z === "(") { if (!vorher) throw new Error("Verzweigung ohne Atom."); keller.push(vorher); i++; }
      else if (z === ")") { vorher = keller.pop(); if (!vorher) throw new Error("Klammer ')' ohne '('."); bindung = null; i++; }
      else if (z === ".") { vorher = null; bindung = null; i++; }
      else if (z === "=" || z === "#" || z === "-" || z === ":") { bindung = z === "-" || z === ":" ? null : z; i++; }
      else if (z === "/" || z === "\\") { i++; }
      else if (z === "[") {
        const e = s.indexOf("]", i);
        if (e < 0) throw new Error("Eckige Klammer nicht geschlossen.");
        const w = /^(\d*)([A-Z][a-z]?|[bcnops]|se|as)(@{0,2})(H(\d?))?((?:\+{1,3}|-{1,3}|[+-]\d)?)(?::\d+)?$/.exec(s.slice(i + 1, e));
        if (!w) throw new Error(`Klammeratom „${s.slice(i, e + 1)}“ nicht lesbar.`);
        const aromatisch = w[2] === w[2].toLowerCase();
        const el = aromatisch ? w[2].toUpperCase() : w[2];
        let q = 0;
        if (w[6]) { const mm = /^([+-])(\d)?$/.exec(w[6]); q = mm ? (mm[1] === "+" ? 1 : -1) * (mm[2] ? +mm[2] : 1) : (w[6][0] === "+" ? 1 : -1) * w[6].length; }
        const a = neu(el, { ladung: q, ...(q ? { qFest: true } : {}) });
        if (w[4]) mitH.set(a.id, w[5] ? +w[5] : 1);
        anfuegen(a, aromatisch);
        i = e + 1;
      } else if (z >= "0" && z <= "9" || z === "%") {
        let nr, l = 1;
        if (z === "%") { nr = s.slice(i + 1, i + 3); l = 3; if (!/^\d\d$/.test(nr)) throw new Error("Ringnummer nach % unlesbar."); } else nr = z;
        if (!vorher) throw new Error("Ringnummer ohne Atom.");
        if (ring.has(nr)) {
          const r = ring.get(nr); ring.delete(nr);
          const ord = bindung === "=" ? 2 : bindung === "#" ? 3 : r.bindung === "=" ? 2 : r.bindung === "#" ? 3 : 1;
          binde(r.atom, vorher, ord, ord === 1 && !bindung && !r.bindung && arom.has(r.atom.id) && arom.has(vorher.id));
        } else ring.set(nr, { atom: vorher, bindung });
        bindung = null; i += l;
      } else {
        const zwei = s.slice(i, i + 2);
        let el = null, aromatisch = false;
        if (zwei === "Cl" || zwei === "Br") el = zwei;
        else if (ORG.includes(z)) el = z;
        else if (ARO.includes(z)) { el = z.toUpperCase(); aromatisch = true; }
        else throw new Error(`Unbekanntes Zeichen „${z}“ im SMILES.`);
        anfuegen(neu(el), aromatisch);
        i += el.length;
      }
    }
    if (keller.length) throw new Error("Klammer '(' nicht geschlossen.");
    if (ring.size) throw new Error("Ringschluss nicht geschlossen.");
    if (m.atome.length > 80) throw new Error("Struktur zu groß.");

    // Aromaten → Kekulé: Atome, die eine Doppelbindung brauchen, per Rückverfolgung paaren
    const braucht = [];
    for (const a of m.atome) {
      if (!arom.has(a.id)) continue;
      const nb = nachbarn(m, a.id);
      if (nb.some(({ b }) => b.ord > 1)) continue;                       // hat schon eine Doppelbindung (z. B. c=O)
      const ringNb = nb.filter(({ b }) => b.aro).length;
      const gebunden = nb.length + (mitH.get(a.id) || 0);
      const zweiElektronen = a.el === "O" || a.el === "S" || (a.el === "N" && (mitH.get(a.id) || gebunden >= 3)) || (a.el === "P" && gebunden >= 3);
      if (zweiElektronen || ringNb < 2 && a.el !== "N" && a.el !== "C") continue;
      if (a.ladung && a.el !== "N" && a.el !== "C") continue;
      braucht.push(a.id);
    }
    const frei = new Set(braucht);
    const bAro = m.bindungen.filter((b) => b.aro);
    const paaren = (liste) => {
      if (!liste.length) return true;
      const [x, ...rest] = liste;
      for (const b of bAro) {
        const y = b.a === x ? b.b : b.b === x ? b.a : null;
        if (y == null || !frei.has(y) || !rest.includes(y)) continue;
        b.ord = 2; frei.delete(y);
        if (paaren(rest.filter((r) => r !== y))) return true;
        b.ord = 1; frei.add(y);
      }
      return false;
    };
    if (braucht.length && !paaren(braucht)) throw new Error("Aromatisches System lässt sich nicht als Kekulé-Struktur schreiben.");
    for (const b of m.bindungen) delete b.aro;

    // Anfangslage: Ringe als regelmäßige Vielecke (verschmolzene Ringe über die gemeinsame Kante), Ketten nach außen
    const pos = new Map();
    const alleRinge = ringeFinden(m);
    const radius = (n) => 1 / (2 * Math.sin(Math.PI / n));
    const polygon = (r, mx, my, w0, dir) => r.forEach((id, k) => pos.set(id, { x: mx + radius(r.length) * Math.cos(w0 + dir * k * 2 * Math.PI / r.length), y: my + radius(r.length) * Math.sin(w0 + dir * k * 2 * Math.PI / r.length) }));
    const ringVonAtom = (id) => alleRinge.find((r) => r.includes(id) && !r.every((x) => pos.has(x)));
    const verschmolzen = () => {
      let fertig = false;
      while (!fertig) {
        fertig = true;
        for (const r of alleRinge) {
          if (r.every((x) => pos.has(x))) continue;
          const n = r.length;
          const i = r.findIndex((x, k) => pos.has(x) && pos.has(r[(k + 1) % n]));
          if (i < 0) continue;
          const u = pos.get(r[i]), v = pos.get(r[(i + 1) % n]);
          const mx = (u.x + v.x) / 2, my = (u.y + v.y) / 2, ex = v.x - u.x, ey = v.y - u.y, nl = Math.hypot(ex, ey) || 1;
          const ap = radius(n) * Math.cos(Math.PI / n);
          let nx = -ey / nl, ny = ex / nl;
          const platziert = [...pos.values()];
          const sx = platziert.reduce((t, q) => t + q.x, 0) / platziert.length, sy = platziert.reduce((t, q) => t + q.y, 0) / platziert.length;
          if ((mx + nx - sx) ** 2 + (my + ny - sy) ** 2 < (mx - nx - sx) ** 2 + (my - ny - sy) ** 2) { nx = -nx; ny = -ny; }
          const cx = mx + nx * ap, cy = my + ny * ap;
          const wu = Math.atan2(u.y - cy, u.x - cx), wv = Math.atan2(v.y - cy, v.x - cx);
          let dw = wv - wu; while (dw > Math.PI) dw -= 2 * Math.PI; while (dw < -Math.PI) dw += 2 * Math.PI;
          const dir = dw > 0 ? 1 : -1;
          r.forEach((id, k) => { if (!pos.has(id)) { const w = wu + dir * (((k - i + n) % n) * 2 * Math.PI) / n; pos.set(id, { x: cx + radius(n) * Math.cos(w), y: cy + radius(n) * Math.sin(w) }); } });
          fertig = false;
        }
      }
    };
    let versatz = 0;
    for (const wurzel of m.atome) {
      if (pos.has(wurzel.id)) continue;
      const r0 = alleRinge.find((r) => r.includes(wurzel.id) && !r.some((x) => pos.has(x)));
      if (r0) polygon(r0, versatz + radius(r0.length), 0, Math.PI, 1); else pos.set(wurzel.id, { x: versatz, y: 0 });
      verschmolzen();
      const stapel = [...pos.keys()].filter((id) => !m.atome.find((a) => a.id === id)?.fertig);
      for (let k = 0; k < stapel.length; k++) {
        const id = stapel[k], P = pos.get(id);
        const nb = nachbarn(m, id).map(({ n }) => n);
        const gesetzt = nb.filter((n) => pos.has(n.id)).map((n) => Math.atan2(pos.get(n.id).y - P.y, pos.get(n.id).x - P.x));
        const neue = nb.filter((n) => !pos.has(n.id));
        for (const n of neue) {
          if (pos.has(n.id)) continue;
          let beste = 0, bestAbst = -1;
          for (let c = 0; c < 24; c++) {
            const w = (c * Math.PI) / 12;
            const ab = Math.min(Math.PI, ...gesetzt.map((g) => Math.abs(Math.atan2(Math.sin(w - g), Math.cos(w - g)))));
            if (ab > bestAbst + 1e-9) { bestAbst = ab; beste = w; }
          }
          const ring = alleRinge.find((r) => r.includes(n.id) && !r.some((x) => pos.has(x)));
          if (ring) {
            const R = radius(ring.length), cx = P.x + Math.cos(beste) * (1 + R), cy = P.y + Math.sin(beste) * (1 + R);
            const i = ring.indexOf(n.id), w0 = Math.atan2(P.y - cy, P.x - cx);
            ring.forEach((rid, kk) => pos.set(rid, { x: cx + R * Math.cos(w0 + (((kk - i + ring.length) % ring.length) * 2 * Math.PI) / ring.length), y: cy + R * Math.sin(w0 + (((kk - i + ring.length) % ring.length) * 2 * Math.PI) / ring.length) }));
            verschmolzen();
            for (const rid of ring) if (!stapel.includes(rid)) stapel.push(rid);
          } else { pos.set(n.id, { x: P.x + Math.cos(beste), y: P.y + Math.sin(beste) }); stapel.push(n.id); }
          gesetzt.push(beste);
        }
        for (const q of pos.keys()) if (!stapel.includes(q)) stapel.push(q);
      }
      versatz = Math.max(...[...pos.values()].map((q) => q.x)) + 1.8;
    }
    for (const a of m.atome) { const q = pos.get(a.id) || { x: 0, y: 0 }; a.x = q.x; a.y = q.y; }
    ladungenAnpassen(m);
    for (let versuch = 0; versuch < 2; versuch++) formatieren(m);
    return m;
  }

  // ================================================================ Dokument
  function element({ mol, name }) {
    const f = summenformel(mol);
    return `<figure class="ar-molekuel" contenteditable="false" data-mol="${esc(JSON.stringify(mol))}" data-name="${esc(name || "")}">${svg(mol, { export: true })}
      <figcaption><span class="ar-abb-nr"></span>${name ? esc(name) + " · " : ""}${formelHtml(f.text)}</figcaption></figure>`;
  }
  function neuSetzen(wurzel) {
    wurzel.querySelectorAll(".ar-molekuel").forEach((el) => {
      try {
        const mol = JSON.parse(el.dataset.mol || "{}");
        const nr = el.querySelector(".ar-abb-nr")?.textContent || "";
        el.outerHTML = element({ mol, name: el.dataset.name }).replace('<span class="ar-abb-nr"></span>', `<span class="ar-abb-nr">${esc(nr)}</span>`);
      } catch (_) { /* kaputte Daten: so lassen */ }
    });
  }
  function alsText(el) {
    try {
      const mol = JSON.parse(el.dataset.mol);
      return ` [Strukturformel${el.dataset.name ? ` „${el.dataset.name}“` : ""}: Summenformel ${summenformel(mol).text}, SMILES ${smiles(mol)}] `;
    } catch (_) { return " [Strukturformel] "; }
  }

  // ================================================================ Dialog
  const WERKZEUGE = [["zeichnen", "✎", "Zeichnen: Klick setzt C oder verlängert die Kette, Ziehen zieht eine Bindung, Klick auf Bindung erhöht die Ordnung"],
    ["keil", "◀", "Keilbindung (zum Betrachter): Klick auf eine Bindung, nochmal klicken dreht sie um"],
    ["strich", "┆", "Strichkeil (vom Betrachter weg): Klick auf eine Bindung"],
    ["kette", "〰", "Kette ziehen: von einem Atom aus ziehen"], ["ladung", "±", "Ladung: Klick wechselt + → − → 0 → automatisch"],
    ["schieben", "✥", "Verschieben: Atom ziehen"], ["radierer", "⌫", "Löschen: Klick auf Atom oder Bindung"]];
  const ELEMENT_KNOEPFE = ["C", "N", "O", "S", "P", "H", "F", "Cl", "Br", "I"];
  const RINGE = [["benzol", "⌬", 6, true, "Benzolring"], ["r6", "⬡", 6, false, "Sechsring"], ["r5", "⬠", 5, false, "Fünfring"], ["r3", "△", 3, false, "Dreiring"]];

  function bearbeiten(vorher = {}) {
    let m = vorher.mol ? kopie(vorher.mol) : leer();
    const st = { werkzeug: "zeichnen", element: "C", ring: null, rueck: [], vor: [], auswahl: null, zieh: null };
    const knopf = (art, id, zeichen, titel) => `<button type="button" class="mz-knopf" data-mz="${art}" data-id="${id}" title="${esc(titel)}" aria-label="${esc(titel)}">${esc(zeichen)}</button>`;
    const ende = dialog(`<div class="mz"><h2>${vorher.mol ? "Molekül bearbeiten" : "Molekül zeichnen"}</h2>
      <div class="mz-leiste">
        ${WERKZEUGE.map(([id, z, t]) => knopf("werkzeug", id, z, t)).join("")}<span class="ar-trenn"></span>
        ${ELEMENT_KNOEPFE.map((e) => knopf("element", e, e, `Element ${e}: Klick auf ein Atom ändert es, Klick ins Leere setzt es`)).join("")}<span class="ar-trenn"></span>
        ${RINGE.map(([id, z, , , t]) => knopf("ring", id, z, t + ": Klick ins Leere, auf eine Bindung (anellieren) oder ein Atom (als Substituent)")).join("")}<span class="ar-trenn"></span>
        <button type="button" class="mz-knopf mz-text" data-mz="formatieren" title="Gleiche Bindungslängen, 120°-Winkel, regelmäßige Ringe, Zickzack-Ketten (Strg+F)">✦ Formatieren</button><span class="ar-trenn"></span>
        ${knopf("rueck", "", "↶", "Rückgängig (Strg+Z)")}${knopf("vor", "", "↷", "Wiederholen")}${knopf("leeren", "", "✕", "Alles löschen")}
      </div>
      <div class="mz-bereich"><svg class="mz-flaeche" tabindex="0" aria-label="Zeichenfläche"></svg><p class="mz-tipp leise klein"></p></div>
      <div class="mz-unten">
        <div class="mz-info" aria-live="polite"></div>
        <div class="mz-name"><input class="feld" data-mz="name" value="${esc(vorher.name || "")}" placeholder="Name, z. B. L-Alanin" aria-label="Name des Moleküls">
          ${Netz?.kann() ? `<button type="button" class="knopf mini" data-mz="pubchem" title="Struktur mit 2D-Koordinaten aus PubChem laden">Aus PubChem laden</button>` : ""}</div>
      </div>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button>
        <button class="knopf haupt" type="button" data-mz="ok">${vorher.mol ? "Übernehmen" : "Einfügen"}</button></div></div>`);

    const d = document.querySelector("#dialog .dialog");
    const flaeche = d.querySelector(".mz-flaeche");
    const SKALA = 46;                               // px je Bindungslänge
    let ansicht = { x: -6, y: -4, w: 12, h: 8 };
    const sichern = () => { st.rueck.push(JSON.stringify(m)); if (st.rueck.length > 80) st.rueck.shift(); st.vor = []; };
    const tipp = () => {
      const t = { zeichnen: "Klick ins Leere setzt ein Atom, Klick auf ein Atom hängt eine Bindung an (Zickzack), Ziehen zieht eine Bindung, Klick auf eine Bindung: Einfach → Doppel → Dreifach.",
        keil: "Klick auf eine Bindung macht sie zum Keil (zeigt zum Betrachter). Die schmale Seite liegt am Stereozentrum; nochmal klicken dreht.",
        strich: "Klick auf eine Bindung macht sie zum Strichkeil (zeigt vom Betrachter weg).", kette: "Von einem Atom (oder ins Leere) ziehen: Zickzack-Kette in Zugrichtung.",
        ladung: "Formalladungen setzt der Zeichner selbst (z. B. N mit 4 Bindungen = N⁺). Klick auf ein Atom legt sie fest: + → − → 0 → wieder automatisch.", schieben: "Atom ziehen verschiebt es.", radierer: "Klick auf Atom oder Bindung löscht." }[st.werkzeug];
      d.querySelector(".mz-tipp").textContent = st.ring ? "Ring: Klick ins Leere, auf eine Bindung (anellieren) oder ein Atom (als Substituent)." : st.element !== "C" && st.werkzeug === "zeichnen" ? `Element ${st.element}: Klick auf ein Atom ändert es, Klick ins Leere setzt es, Ziehen hängt es an.` : t;
    };
    const zeichnen = () => {
      // Ansicht wächst mit, schrumpft aber nicht beim Zeichnen
      if (m.atome.length) {
        const xs = m.atome.map((a) => a.x), ys = m.atome.map((a) => a.y);
        const x0 = Math.min(...xs, ansicht.x + 1) - 1, y0 = Math.min(...ys, ansicht.y + 1) - 1;
        const x1 = Math.max(...xs, ansicht.x + ansicht.w - 1) + 1, y1 = Math.max(...ys, ansicht.y + ansicht.h - 1) + 1;
        ansicht = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
      const r = flaeche.getBoundingClientRect();
      const verh = (r.width || 700) / (r.height || 420);
      let { x, y, w, h } = ansicht;
      if (w / h < verh) { const nw = h * verh; x -= (nw - w) / 2; w = nw; } else { const nh = w / verh; y -= (nh - h) / 2; h = nh; }
      w = Math.max(w, (r.width || 700) / SKALA); h = Math.max(h, (r.height || 420) / SKALA);
      flaeche.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
      const innen = svg(m, { auswahl: st.auswahl }).replace(/^<svg[^>]*>|<\/svg>$/g, "");
      const vorschau = st.zieh?.ziel ? `<line x1="${st.zieh.von.x}" y1="${st.zieh.von.y}" x2="${st.zieh.ziel.x}" y2="${st.zieh.ziel.y}" stroke="#e2572c" stroke-width="0.05" stroke-dasharray="0.12 0.08"/>` : "";
      flaeche.innerHTML = innen + vorschau + (m.atome.length ? "" : `<text x="${x + w / 2}" y="${y + h / 2}" font-size="0.4" text-anchor="middle" fill="currentColor" opacity="0.45" font-family="sans-serif">Klick zum Anfangen, ziehen für Bindungen</text>`);
      d.querySelectorAll(".mz-knopf").forEach((k) => {
        const an = (k.dataset.mz === "werkzeug" && k.dataset.id === st.werkzeug && !st.ring) || (k.dataset.mz === "element" && k.dataset.id === st.element && !st.ring) || (k.dataset.mz === "ring" && k.dataset.id === st.ring);
        k.setAttribute("aria-pressed", String(an));
      });
      const f = summenformel(m);
      const probleme = [...new Set(m.atome.filter((a) => zuViel(m, a)).map((a) => `${a.el}${a.ladung ? (a.ladung > 0 ? "⁺" : "⁻") : ""} hat ${bindSumme(m, a)} Bindungen, möglich sind höchstens ${maxBindungen(a)}`))];
      const auto = m.atome.filter((a) => a.qAuto && a.ladung).length;
      d.querySelector(".mz-info").innerHTML = m.atome.length ? `<b>${formelHtml(f.text)}</b> · M = ${f.masse.toFixed(2).replace(".", ",")} g/mol
        <br><span class="leise klein mono">SMILES ${esc(smiles(m))}</span>
        ${probleme.length ? `<br><span class="fm-warn klein">Wertigkeit überschritten (rot markiert): ${esc(probleme.join("; "))}</span>` : ""}
        ${auto ? `<br><span class="leise klein">${auto === 1 ? "Eine Formalladung wurde" : auto + " Formalladungen wurden"} aus der Bindungszahl gesetzt. Mit dem Werkzeug ± lässt sie sich festlegen.</span>` : ""}
        ${m.bindungen.some((b) => b.stereo) ? '<br><span class="leise klein">Keil- und Strichbindungen sind gezeichnet, im SMILES aber nicht enthalten.</span>' : ""}` : '<span class="leise klein">Noch leer.</span>';
      tipp();
    };
    const punkt = (ev) => {
      const pt = flaeche.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
      const q = pt.matrixTransform(flaeche.getScreenCTM().inverse());
      return { x: q.x, y: q.y };
    };
    const einrasten = (von, p, frei = false) => {
      const w0 = Math.atan2(p.y - von.y, p.x - von.x), schritt = Math.PI / 6;
      const w = Math.round(w0 / schritt) * schritt;
      const n = frei ? Math.max(1, Math.round(abstand(von, p) / (L * 0.866))) : 1;
      return { x: von.x + L * Math.cos(w), y: von.y + L * Math.sin(w), w, n };
    };

    flaeche.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      flaeche.focus();
      FANG.f = ev.pointerType === "touch" ? 1.45 : 1;
      const p = punkt(ev);
      const a = trefferAtom(m, p), b = a ? null : trefferBindung(m, p);
      st.zieh = { start: p, von: a || p, atom: a, bindung: b, bewegt: false, id: ev.pointerId };
      flaeche.setPointerCapture(ev.pointerId);
    });
    flaeche.addEventListener("pointermove", (ev) => {
      const z = st.zieh;
      const p = punkt(ev);
      if (!z) { const a = trefferAtom(m, p); const b = a ? null : trefferBindung(m, p); const neu = a ? { atom: a.id } : b ? { bindung: b.id } : null;
        if (JSON.stringify(neu) !== JSON.stringify(st.auswahl)) { st.auswahl = neu; zeichnen(); } return; }
      if (abstand(z.start, p) < 0.15 && !z.bewegt) return;
      if (!z.bewegt && st.werkzeug === "schieben" && z.atom) sichern();
      z.bewegt = true;
      if (st.werkzeug === "schieben" && z.atom) { z.atom.x = p.x; z.atom.y = p.y; zeichnen(); return; }
      if (st.ring || ["radierer", "ladung"].includes(st.werkzeug) || (["keil", "strich"].includes(st.werkzeug) && !z.atom)) return;
      const ziel = trefferAtom(m, p);
      z.ziel = ziel && ziel !== z.atom ? ziel : einrasten(z.von, p, st.werkzeug === "kette");
      zeichnen();
    });
    flaeche.addEventListener("pointerup", (ev) => {
      const z = st.zieh;
      st.zieh = null;
      if (!z) return;
      const p = punkt(ev);
      if (st.werkzeug === "schieben") { zeichnen(); return; }
      sichern();
      if (st.ring) {
        const [, , n, arom] = RINGE.find((r) => r[0] === st.ring);
        ring(m, n, arom, p, z.atom ? { atom: z.atom } : z.bindung ? { bindung: z.bindung } : null);
      } else if (z.bewegt && z.ziel) {
        const von = z.atom || neuesAtom(m, z.von.x, z.von.y);
        const stereo = st.werkzeug === "keil" ? 1 : st.werkzeug === "strich" ? 6 : 0;
        if (z.ziel.id) { const b = verbinden(m, von, z.ziel); if (b && stereo) Object.assign(b, { stereo, ord: 1, a: von.id, b: z.ziel.id }); }
        else if (st.werkzeug === "kette") {
          let akt = von, w = z.ziel.w;
          for (let i = 0; i < z.ziel.n; i++) {
            const dw = (i % 2 === 0 ? 1 : -1) * (Math.PI / 6);
            const neu = neuesAtom(m, akt.x + L * Math.cos(w + dw), akt.y + L * Math.sin(w + dw));
            verbinden(m, akt, neu); akt = neu;
          }
        } else {
          const neu = neuesAtom(m, z.ziel.x, z.ziel.y, st.element);
          verbinden(m, von, neu, 1, stereo);
        }
      } else if (st.werkzeug === "radierer") {
        if (z.atom) { m.atome = m.atome.filter((x) => x.id !== z.atom.id); m.bindungen = m.bindungen.filter((x) => x.a !== z.atom.id && x.b !== z.atom.id); }
        else if (z.bindung) m.bindungen = m.bindungen.filter((x) => x.id !== z.bindung.id);
        else st.rueck.pop();
      } else if (st.werkzeug === "ladung") {
        if (z.atom) { const a = z.atom; if (!a.qFest) { a.qFest = true; a.ladung = a.ladung > 0 ? -1 : 1; } else if (a.ladung > 0) a.ladung = -1; else if (a.ladung < 0) a.ladung = 0; else { delete a.qFest; delete a.qAuto; a.ladung = 0; } delete a.qAuto; } else st.rueck.pop();
      } else if (st.werkzeug === "keil" || st.werkzeug === "strich") {
        const sollen = st.werkzeug === "keil" ? 1 : 6;
        if (z.bindung) {
          if (z.bindung.stereo === sollen) { const t = z.bindung.a; z.bindung.a = z.bindung.b; z.bindung.b = t; }
          z.bindung.stereo = sollen; z.bindung.ord = 1;
        } else if (z.atom) {
          const w = freieRichtung(m, z.atom);
          const neu = neuesAtom(m, z.atom.x + L * Math.cos(w), z.atom.y + L * Math.sin(w), st.element);
          verbinden(m, z.atom, neu, 1, sollen);
        } else st.rueck.pop();
      } else {
        // zeichnen / kette: Klick
        if (z.atom) {
          if (st.element !== z.atom.el) z.atom.el = st.element;
          else {
            const w = freieRichtung(m, z.atom);
            const neu = neuesAtom(m, z.atom.x + L * Math.cos(w), z.atom.y + L * Math.sin(w), st.element);
            verbinden(m, z.atom, neu);
          }
        } else if (z.bindung) z.bindung.ord = z.bindung.stereo ? 1 : (z.bindung.ord % 3) + 1, z.bindung.stereo = 0;
        else neuesAtom(m, p.x, p.y, st.element);
      }
      zeichnen();
    });
    flaeche.addEventListener("pointercancel", () => { if (st.zieh) { st.zieh = null; zeichnen(); } });
    flaeche.addEventListener("pointerleave", () => { if (!st.zieh && st.auswahl) { st.auswahl = null; zeichnen(); } });

    const rueck = () => { if (!st.rueck.length) return; st.vor.push(JSON.stringify(m)); m = JSON.parse(st.rueck.pop()); zeichnen(); };
    const vor = () => { if (!st.vor.length) return; st.rueck.push(JSON.stringify(m)); m = JSON.parse(st.vor.pop()); zeichnen(); };
    d.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); ev.shiftKey ? vor() : rueck(); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") { ev.preventDefault(); vor(); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "f") { ev.preventDefault(); d.querySelector('[data-mz="formatieren"]').click(); }
      else if ((ev.key === "Delete" || ev.key === "Backspace") && ev.target === flaeche && st.auswahl) {
        sichern();
        if (st.auswahl.atom) { m.atome = m.atome.filter((x) => x.id !== st.auswahl.atom); m.bindungen = m.bindungen.filter((x) => x.a !== st.auswahl.atom && x.b !== st.auswahl.atom); }
        else m.bindungen = m.bindungen.filter((x) => x.id !== st.auswahl.bindung);
        st.auswahl = null; zeichnen();
      }
    });
    d.addEventListener("click", async (ev) => {
      const k = ev.target.closest("[data-mz]");
      if (!k || k.tagName === "INPUT") return;
      const was = k.dataset.mz;
      if (was === "werkzeug") { st.werkzeug = k.dataset.id; st.ring = null; }
      else if (was === "element") { st.element = k.dataset.id; st.ring = null; if (!["zeichnen", "kette", "keil", "strich"].includes(st.werkzeug)) st.werkzeug = "zeichnen"; }
      else if (was === "ring") st.ring = st.ring === k.dataset.id ? null : k.dataset.id;
      else if (was === "rueck") return rueck();
      else if (was === "vor") return vor();
      else if (was === "formatieren") { if (m.atome.length > 1) { sichern(); formatieren(m); } }
      else if (was === "leeren") { if (m.atome.length) { sichern(); m = leer(); ansicht = { x: -6, y: -4, w: 12, h: 8 }; } }
      else if (was === "pubchem") {
        const name = d.querySelector('[data-mz="name"]').value.trim();
        if (!name) { meldung("Erst einen Namen eintragen.", "fehler"); return; }
        k.disabled = true; k.textContent = "lädt …";
        try {
          const r = await Netz.text(`https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(name)}/SDF?record_type=2d`);
          if (r.status === 404) throw new Error(`PubChem kennt „${name}“ nicht. Englischen Namen versuchen (z. B. alanine).`);
          if (r.status && r.status >= 400) throw new Error(`PubChem antwortet mit Status ${r.status}.`);
          sichern();
          m = ausMolfile(r.text);
          ansicht = { x: -6, y: -4, w: 12, h: 8 };
          const xs = m.atome.map((a) => a.x), ys = m.atome.map((a) => a.y);
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
          m.atome.forEach((a) => { a.x -= cx; a.y -= cy; });
        } catch (f) { meldung(f.message, "fehler"); }
        finally { k.disabled = false; k.textContent = "Aus PubChem laden"; }
      } else if (was === "ok") {
        if (!m.atome.length) { meldung("Das Molekül ist noch leer.", "fehler"); return; }
        dialogZu({ mol: m, name: d.querySelector('[data-mz="name"]').value.trim().slice(0, 120) });
        return;
      }
      zeichnen();
    });
    setTimeout(zeichnen, 30);
    zeichnen();
    return ende;
  }

  return { bearbeiten, element, neuSetzen, alsText, svg, summenformel, smiles, ausSmiles, ausMolfile, hAnzahl, formatieren, intern: { ring, freieRichtung, leer, neuesAtom, verbinden, ringeFinden, zuViel, ladungenAnpassen } };
};
