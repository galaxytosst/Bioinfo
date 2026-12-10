/* BioLabor – Handschrift im Dokument-Editor (Projekte), wie in Samsung Notes.
 *
 * Eine SVG-Ebene (#ar-tinte) liegt über dem A4-Blatt in #ar-stapel, nicht im bearbeitbaren Text. Rechtschreibung, Wortzahl und
 * KI-Prüfung sehen die Tinte deshalb nicht.
 * Jeder Strich hängt am obersten Block (Absatz, Überschrift, Tabelle, Schreibfeld …), in dem er beginnt; der Block trägt dafür data-b.
 * Gespeichert wird x relativ zum Blatt und y relativ zur Oberkante dieses Blocks. Rutscht der Absatz (Text darüber, Seitenumbruch),
 * wandert die Tinte mit. Verschwindet der Block, wird der Strich an der alten Höhe dem Block dort neu zugeordnet.
 *
 *   d.tinte = { v: 1, striche: [{ id, w: "stift"|"marker", f: Farbe, b: Breite in px, a: data-b des Blocks, y0: letzte Oberkante des Blocks,
 *                                 feld: 1 (Strich gehört zu einem Schreibfeld), p: [x·10, dy·10, Druck·100, …] }] }
 *
 * Eingabe: Stift und Maus schreiben, der Finger scrollt (außer „Mit Finger zeichnen“). Berührungen zählen nicht, solange der Stift
 * aufliegt oder vor weniger als einer halben Sekunde über dem Display schwebte (Handballen). Seitenknopf des S Pen (Taste 2) und das
 * Radierer-Ende eines Stifts (Taste 5 / buttons 32) radieren, solange sie gedrückt sind. */
"use strict";
window.TinteModul = function (c) {
  const { esc, meldung, neueId, bestaetigen, einst, einstSpeichern } = c;
  const NS = "http://www.w3.org/2000/svg";
  const BLATT = 794;                        // Breite von #ar-stapel in CSS-Pixeln (A4 bei 96 dpi)
  const FARBEN = { stift: ["#1b1b1d", "#1f5fbf", "#c0392b", "#1e8e5a", "#e2572c", "#7b3fb8"],
    marker: ["#fff176", "#b9f6a8", "#a8dcff", "#ffc2dc", "#ffd59a", "#e0c8ff"] };
  const STAERKEN = { stift: [1.3, 2.2, 3.6], marker: [10, 15, 22] };
  const RADIUS = 9;                         // Radierer, px auf dem Blatt
  const PALME_MS = 500;
  const WERKZEUGE = [["text", "⌶", "Tippen", "Zurück zum Tippen (Esc)"], ["stift", "✎", "Stift", "Stift: schreiben und kommentieren"],
    ["marker", "▬", "Marker", "Textmarker"], ["radierer", "⌫", "Radierer", "Radierer: löscht ganze Striche (auch Seitenknopf des S Pen)"],
    ["lasso", "⬚", "Lasso", "Lasso: Striche auswählen, dann verschieben, umfärben oder löschen"]];

  const T = { d: null, ed: null, ebene: null, stapel: null, leiste: null, an: false, aktion: null, verlauf: [], vor: [],
    tops: new Map(), els: new Map(), gruppen: new Map(), cache: new Map(), edX: 0, edY: 0, oben: null,
    auswahl: null, menue: null, stiftZeit: 0, stiftAuf: false, cb: {} };

  /* Einstellungen in Z.einst.tinte, mit Standardwerten ergänzt */
  function E() {
    const e = einst();
    const t = e.tinte && typeof e.tinte === "object" ? e.tinte : {};
    t.w = ["stift", "marker", "radierer", "lasso"].includes(t.w) ? t.w : "stift";
    t.farbe = { stift: FARBEN.stift[0], marker: FARBEN.marker[0], ...(t.farbe || {}) };
    t.staerke = { stift: 1, marker: 1, ...(t.staerke || {}) };
    if (typeof t.finger !== "boolean") t.finger = false;
    if (typeof t.auto !== "boolean") t.auto = true;
    if (typeof t.zeigen !== "boolean") t.zeigen = true;
    e.tinte = t;
    return t;
  }

  // ------------------------------------------------------------ Geometrie
  const f1 = (v) => Math.round(v * 10) / 10;
  const kopie = (s) => ({ ...s, p: s.p.slice() });
  function punkte(s) {
    const r = [];
    for (let i = 0; i + 2 < s.p.length; i += 3) r.push([s.p[i] / 10, s.p[i + 1] / 10, s.p[i + 2] / 100]);
    return r;
  }
  function kreis(x, y, r) { return `M${f1(x - r)} ${f1(y)}a${f1(r)} ${f1(r)} 0 1 0 ${f1(2 * r)} 0a${f1(r)} ${f1(r)} 0 1 0 ${f1(-2 * r)} 0Z`; }
  /* Glatte Linie durch die Punkte: quadratische Kurven über die Mittelpunkte. Beginnt am aktuellen Punkt (arr[0]). */
  function kurve(arr) {
    let s = "";
    for (let i = 1; i < arr.length - 1; i++) {
      const mx = (arr[i][0] + arr[i + 1][0]) / 2, my = (arr[i][1] + arr[i + 1][1]) / 2;
      s += `Q${f1(arr[i][0])} ${f1(arr[i][1])} ${f1(mx)} ${f1(my)}`;
    }
    const z = arr[arr.length - 1];
    return s + `L${f1(z[0])} ${f1(z[1])}`;
  }
  /* Stift: Umriss mit wechselnder Breite (Druck) als gefüllte Fläche, runde Enden. */
  function pfadStift(pts, b) {
    const n = pts.length;
    if (!n) return "";
    const w = pts.map((q) => b * (0.35 + 1.3 * Math.min(1, Math.max(0.05, q[2]))));
    const ws = w.map((_, i) => (w[Math.max(0, i - 1)] + 2 * w[i] + w[Math.min(n - 1, i + 1)]) / 4);
    const P = pts.map((q, i) => (i === 0 || i === n - 1 ? q
      : [(pts[i - 1][0] + 2 * q[0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * q[1] + pts[i + 1][1]) / 4]));
    let laenge = 0;
    for (let i = 1; i < n; i++) laenge += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    if (n === 1 || laenge < 0.6) return kreis(P[0][0], P[0][1], Math.max(...ws) / 2);
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = P[Math.max(0, i - 1)], z = P[Math.min(n - 1, i + 1)];
      const dx = z[0] - a[0], dy = z[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len, r = ws[i] / 2;
      L.push([P[i][0] + nx * r, P[i][1] + ny * r]);
      R.push([P[i][0] - nx * r, P[i][1] - ny * r]);
    }
    const Rr = R.reverse(), re = ws[n - 1] / 2, ra = ws[0] / 2;
    return `M${f1(L[0][0])} ${f1(L[0][1])}${kurve(L)}A${f1(re)} ${f1(re)} 0 0 0 ${f1(Rr[0][0])} ${f1(Rr[0][1])}${kurve(Rr)}A${f1(ra)} ${f1(ra)} 0 0 0 ${f1(L[0][0])} ${f1(L[0][1])}Z`;
  }
  function pfadMarker(pts) {
    if (!pts.length) return "";
    if (pts.length === 1) return `M${f1(pts[0][0])} ${f1(pts[0][1])}l0.1 0`;
    return `M${f1(pts[0][0])} ${f1(pts[0][1])}${kurve(pts)}`;
  }
  /* Pfad und Begrenzung eines Strichs, zwischengespeichert solange s.p dasselbe Feld ist */
  function info(s) {
    let k = T.cache.get(s.id);
    if (k && k.p === s.p && k.n === s.p.length) return k;
    const pts = punkte(s);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    k = { p: s.p, n: s.p.length, pts, box: [x0, y0, x1, y1], d: s.w === "marker" ? pfadMarker(pts) : pfadStift(pts, s.b) };
    T.cache.set(s.id, k);
    return k;
  }
  function attribute(s) {
    return s.w === "marker"
      ? { fill: "none", stroke: s.f, "stroke-width": s.b, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: ".8" }
      : { fill: s.f };
  }
  function pfadHtml(s) {
    const a = attribute(s);
    return `<path d="${info(s).d}"${Object.entries(a).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join("")}/>`;
  }
  function pfadEl(s) {
    const el = document.createElementNS(NS, "path");
    el.dataset.id = s.id;
    el.setAttribute("d", info(s).d);
    for (const [k, v] of Object.entries(attribute(s))) el.setAttribute(k, v);
    return el;
  }
  function imPolygon(x, y, poly) {
    let drin = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) drin = !drin;
    }
    return drin;
  }
  function abstandStrecke(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  // ------------------------------------------------------------ Blöcke und Lage
  /* Jeder oberste Block bekommt ein festes data-b. Chrome kopiert Attribute, wenn Enter einen Absatz teilt:
     dann behält der Block mit mehr Text die Kennung, der andere bekommt eine neue. */
  function blockIds(ed) {
    if (!ed) return;
    const gesehen = new Map();
    for (const el of ed.children) {
      if (el.classList.contains("ar-ablage-linie")) continue;
      const id = el.dataset.b;
      if (!id) { el.dataset.b = neueId("b"); gesehen.set(el.dataset.b, el); continue; }
      const alt = gesehen.get(id);
      if (!alt) { gesehen.set(id, el); continue; }
      if (el.textContent.trim().length > alt.textContent.trim().length) { alt.dataset.b = neueId("b"); gesehen.set(alt.dataset.b, alt); gesehen.set(id, el); }
      else { el.dataset.b = neueId("b"); gesehen.set(el.dataset.b, el); }
    }
  }
  /* Block an der Höhe y (Koordinaten von #ar-seite): der letzte, der darüber beginnt; über dem ersten der erste. */
  function blockBei(y) {
    let best = null;
    for (const el of T.ed.children) {
      if (!el.dataset?.b || el.classList.contains("ar-ablage-linie")) continue;
      const top = el.offsetTop;
      if (!best || top <= y) best = { el, top };
      if (top > y) break;
    }
    return best ? { id: best.el.dataset.b, top: best.top, el: best.el } : null;
  }
  const istFeld = (el) => !!el?.classList?.contains("ar-schreibfeld");
  /* Strich ohne Block: an der alten Höhe dem Block dort zuordnen (dy verschieben, Lage bleibt gleich). */
  function umhaengen(s) {
    const y = s.y0 + (s.p[1] || 0) / 10;
    const blk = blockBei(y);
    const neuTop = blk ? blk.top : 0, schub = Math.round((s.y0 - neuTop) * 10);
    const p = s.p.slice();
    for (let i = 1; i < p.length; i += 3) p[i] += schub;
    s.p = p;
    s.a = blk ? blk.id : "";
    s.y0 = neuTop;
    if (istFeld(blk?.el)) s.feld = 1; else delete s.feld;
  }
  const striche = () => T.d?.tinte?.striche || [];
  const sichtbar = (s) => !s.a || T.tops.has(s.a);
  const topVon = (s) => (s.a ? T.tops.get(s.a) : 0);

  function lageLesen() {
    T.edX = T.ed.offsetLeft; T.edY = T.ed.offsetTop;
    T.tops.clear(); T.els.clear();
    for (const el of T.ed.children) if (el.dataset?.b) { T.tops.set(el.dataset.b, el.offsetTop); T.els.set(el.dataset.b, el); }
  }
  /* Nach jedem Umbruch der Seiten: Lage der Blöcke lesen und die Gruppen verschieben. */
  function lage() {
    if (!T.ed?.isConnected || !T.ebene?.isConnected || !T.d) return;
    lageLesen();
    let neu = false;
    for (const s of striche()) {
      if (s.a && !T.tops.has(s.a)) { if (s.feld) continue; umhaengen(s); neu = true; }
      else s.y0 = topVon(s);
    }
    if (neu) { rendern(); T.cb.geaendert?.(); return; }
    for (const [a, g] of T.gruppen) gruppeSetzen(g, a);
    if (T.auswahl) auswahlZeigen();
  }
  function gruppeSetzen(g, a) {
    const top = a ? T.tops.get(a) : 0;
    if (top == null) { g.setAttribute("display", "none"); return; }
    g.removeAttribute("display");
    g.setAttribute("transform", `translate(${f1(T.edX)} ${f1(T.edY + top)})`);
  }
  function gruppe(a) {
    let g = T.gruppen.get(a);
    if (!g) {
      g = document.createElementNS(NS, "g");
      g.dataset.a = a;
      T.ebene.insertBefore(g, T.oben);
      T.gruppen.set(a, g);
      gruppeSetzen(g, a);
    }
    return g;
  }
  function rendern() {
    if (!T.ebene) return;
    T.ebene.innerHTML = "";
    T.gruppen.clear();
    T.oben = document.createElementNS(NS, "g");
    T.oben.setAttribute("class", "ar-tl-oben");
    T.ebene.appendChild(T.oben);
    lageLesen();
    for (const s of striche()) gruppe(s.a || "").appendChild(pfadEl(s));
    if (T.aktion?.art === "strich") gruppe(T.aktion.s.a).appendChild(T.aktion.el);     // laufender Strich bleibt sichtbar
    obenSetzen();
    if (T.auswahl) auswahlZeigen();
  }
  function obenSetzen() { T.oben?.setAttribute("transform", `translate(${f1(T.edX)} ${f1(T.edY)})`); }
  function zeigeStrich(s) { gruppe(s.a || "").appendChild(pfadEl(s)); }
  function domWeg(id) { T.ebene?.querySelector(`path[data-id="${CSS.escape(id)}"]`)?.remove(); T.cache.delete(id); }

  /* Unterkante der Tinte (Koordinaten von #ar-seite): wer unten auf der letzten Seite schreibt, bekommt eine neue Seite. */
  function unten() {
    if (!T.d || !T.ed?.isConnected || T.ed !== document.getElementById("ar-seite")) return 0;
    if (!T.tops.size) lageLesen();
    let u = 0;
    for (const s of striche()) if (sichtbar(s)) u = Math.max(u, topVon(s) + info(s).box[3] + s.b);
    return u;
  }

  // ------------------------------------------------------------ Verlauf (eigenes Rückgängig für die Tinte)
  function merken(op) {
    if (!op.plus.length && !op.minus.length) return;
    T.verlauf.push(op);
    if (T.verlauf.length > 200) T.verlauf.shift();
    T.vor = [];
    geaendert();
  }
  function anwenden(op, rueck) {
    const weg = rueck ? op.plus : op.minus, dazu = rueck ? op.minus : op.plus;
    const ids = new Set(weg.map((s) => s.id));
    T.d.tinte.striche = striche().filter((s) => !ids.has(s.id));
    ids.forEach(domWeg);
    for (const s of dazu) { const k = kopie(s); T.d.tinte.striche.push(k); }
    auswahlWeg();
    rendern();
    lage();
  }
  function rueck() { const op = T.verlauf.pop(); if (!op) return; anwenden(op, true); T.vor.push(op); geaendert(); }
  function vorwaerts() { const op = T.vor.pop(); if (!op) return; anwenden(op, false); T.verlauf.push(op); geaendert(); }
  function geaendert() { T.cb.geaendert?.(); leisteAktualisieren(); }

  // ------------------------------------------------------------ Eingabe
  function punktVon(ev) {
    const r = T.stapel.getBoundingClientRect();
    const s = r.width / BLATT || 1;
    return { x: (ev.clientX - r.left) / s - T.edX, y: (ev.clientY - r.top) / s - T.edY, s };
  }
  function druckVon(e, a, pt) {
    if (e.pointerType === "pen") return e.pressure > 0 ? e.pressure : 0.5;
    // Maus und Finger: schneller = dünner, wie mit einem Füller
    const l = a.letzt;
    if (!l) return 0.55;
    const dt = Math.max(1, (e.timeStamp || 0) - l.t), v = Math.hypot(pt.x - l.x, pt.y - l.y) / dt;
    const ziel = Math.max(0.28, Math.min(0.62, 0.62 - v * 0.13));
    a.druck = a.druck * 0.7 + ziel * 0.3;
    return a.druck;
  }
  function punktDazu(e) {
    const a = T.aktion;
    const pt = punktVon(e);
    const s = a.s;
    const dy = pt.y - s.y0;
    if (a.letzt && Math.hypot(pt.x - a.letzt.x, pt.y - a.letzt.y) < 0.6) return;
    const dr = druckVon(e, a, pt);
    s.p.push(Math.round(pt.x * 10), Math.round(dy * 10), Math.round(dr * 100));
    a.letzt = { x: pt.x, y: pt.y, t: e.timeStamp || 0 };
    if (s.feld && a.feldEl?.isConnected && dy > a.feldEl.offsetHeight - 36) {       // Schreibfeld wächst mit
      a.feldEl.style.height = Math.round(a.feldEl.offsetHeight + 120) + "px";
      a.feldGewachsen = true;
    }
  }
  function liveZeichnen() {
    const a = T.aktion;
    if (!a || a.art !== "strich") return;
    a.raf = 0;
    a.el.setAttribute("d", info(a.s).d);
  }
  function scrollerVon(el) {
    for (let x = el.parentElement; x; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (/(auto|scroll)/.test(cs.overflowY) && x.scrollHeight > x.clientHeight + 1) return x;
    }
    return document.scrollingElement;
  }

  function radieren(pt) {
    const a = T.aktion;
    for (const s of striche().slice()) {
      if (!sichtbar(s)) continue;
      const top = topVon(s), k = info(s), r = RADIUS + s.b / 2;
      const [x0, y0, x1, y1] = k.box;
      if (pt.x < x0 - r || pt.x > x1 + r || pt.y < top + y0 - r || pt.y > top + y1 + r) continue;
      const P = k.pts;
      let treffer = P.length === 1 && Math.hypot(pt.x - P[0][0], pt.y - top - P[0][1]) < r;
      for (let i = 1; i < P.length && !treffer; i++) treffer = abstandStrecke(pt.x, pt.y - top, P[i - 1][0], P[i - 1][1], P[i][0], P[i][1]) < r;
      if (!treffer) continue;
      T.d.tinte.striche = striche().filter((x) => x !== s);
      domWeg(s.id);
      a.weg.push(kopie(s));
    }
  }
  function radiererZeigen(pt) {
    let k = T.oben?.querySelector(".ar-tl-rad");
    if (!pt) { k?.remove(); return; }
    if (!k) { k = document.createElementNS(NS, "circle"); k.setAttribute("class", "ar-tl-rad"); k.setAttribute("r", RADIUS); T.oben.appendChild(k); }
    k.setAttribute("cx", f1(pt.x)); k.setAttribute("cy", f1(pt.y));
  }

  function stiftRunter(ev) {
    if (ev.pointerType === "pen") { T.stiftAuf = true; T.stiftZeit = performance.now(); }
  }
  /* Knopf im Dokument unter der Zeichenebene (z. B. „Bewerten“ einer Übungsaufgabe) */
  function knopfUnter(ev) {
    for (const el of document.elementsFromPoint?.(ev.clientX, ev.clientY) || []) {
      if (el === T.ebene || T.ebene?.contains(el)) continue;
      const k = el.closest?.("[data-ki-knopf]");
      if (k && T.ed?.contains(k)) return k;
      if (el === T.ed || T.ed?.contains(el)) return null;
    }
    return null;
  }
  function runter(ev) {
    if (!T.an) return;
    const typ = ev.pointerType;
    stiftRunter(ev);
    if (typ === "touch") {
      ev.preventDefault();
      if (T.stiftAuf || performance.now() - T.stiftZeit < PALME_MS) return;              // Handballen
      if (T.aktion) return;                                                                // zweiter Finger
    }
    const knopf = !T.aktion && knopfUnter(ev);
    if (knopf) {                                                                           // tippen statt zeichnen
      ev.preventDefault();
      T.aktion = { art: "knopf", id: ev.pointerId, el: knopf };
      try { T.ebene.setPointerCapture(ev.pointerId); } catch (_) { /* synthetisch */ }
      return;
    }
    if (typ === "touch") {
      if (!E().finger) {
        T.aktion = { art: "schieben", id: ev.pointerId, x: ev.clientX, y: ev.clientY, scroller: scrollerVon(T.stapel), bahn: T.stapel.closest(".ar-papierbahn") };
        try { T.ebene.setPointerCapture(ev.pointerId); } catch (_) { /* synthetisch */ }
        return;
      }
    }
    if (typ === "mouse" && ev.button !== 0 && ev.button !== 2) return;
    ev.preventDefault();
    if (T.aktion) return;
    try { T.ebene.setPointerCapture(ev.pointerId); } catch (_) { /* synthetisch */ }
    blockIds(T.ed);
    lageLesen();
    const pt = punktVon(ev);
    let w = E().w;
    if ((ev.buttons & 32) || (ev.buttons & 2) || ev.button === 5 || ev.button === 2) w = "radierer";
    if (w === "lasso") {
      if (T.auswahl && imRahmen(pt)) { T.aktion = { art: "ziehen", id: ev.pointerId, x: pt.x, y: pt.y, dx: 0, dy: 0 }; return; }
      auswahlWeg();
      const el = document.createElementNS(NS, "path");
      el.setAttribute("class", "ar-tl-lasso");
      T.oben.appendChild(el);
      T.aktion = { art: "lasso", id: ev.pointerId, pts: [[pt.x, pt.y]], el };
      return;
    }
    auswahlWeg();
    if (w === "radierer") { T.aktion = { art: "radierer", id: ev.pointerId, weg: [] }; radieren(pt); radiererZeigen(pt); return; }
    const blk = blockBei(pt.y);
    const e = E();
    const s = { id: neueId("s"), w, f: e.farbe[w] || FARBEN[w][0], b: STAERKEN[w][e.staerke[w]] ?? STAERKEN[w][1], a: blk ? blk.id : "", y0: blk ? blk.top : 0, p: [] };
    if (istFeld(blk?.el)) s.feld = 1;
    const el = document.createElementNS(NS, "path");
    for (const [k, v] of Object.entries(attribute(s))) el.setAttribute(k, v);
    el.dataset.id = s.id;
    gruppe(s.a).appendChild(el);
    T.aktion = { art: "strich", id: ev.pointerId, s, el, letzt: null, druck: 0.55, feldEl: s.feld ? blk.el : null };
    punktDazu(ev);
    liveZeichnen();
  }
  function bewegen(ev) {
    if (ev.pointerType === "pen") { T.stiftZeit = performance.now(); if (!ev.buttons) T.stiftAuf = false; }
    const a = T.aktion;
    if (!T.an) return;
    if (!a) {
      const radierer = E().w === "radierer" || (ev.pointerType === "pen" && (ev.buttons & 32));
      radiererZeigen(radierer && ev.pointerType !== "touch" ? punktVon(ev) : null);
      return;
    }
    if (ev.pointerId !== a.id) return;
    ev.preventDefault();
    if (a.art === "knopf") return;
    const liste = ev.getCoalescedEvents?.() || [];
    const evs = liste.length ? liste : [ev];
    if (a.art === "schieben") {
      const dx = ev.clientX - a.x, dy = ev.clientY - a.y;
      a.x = ev.clientX; a.y = ev.clientY;
      a.scroller?.scrollBy(0, -dy);
      a.bahn?.scrollBy(-dx, 0);
      return;
    }
    if (a.art === "strich") {
      for (const e of evs) punktDazu(e);
      if (!a.raf) a.raf = requestAnimationFrame(liveZeichnen);
      return;
    }
    const pt = punktVon(ev);
    if (a.art === "radierer") { for (const e of evs) radieren(punktVon(e)); radiererZeigen(pt); return; }
    if (a.art === "lasso") {
      for (const e of evs) { const q = punktVon(e); a.pts.push([q.x, q.y]); }
      a.el.setAttribute("d", `M${a.pts.map((q) => `${f1(q[0])} ${f1(q[1])}`).join("L")}Z`);
      return;
    }
    if (a.art === "ziehen") {
      a.dx = pt.x - a.x; a.dy = pt.y - a.y;
      for (const id of T.auswahl.ids) T.ebene.querySelector(`path[data-id="${CSS.escape(id)}"]`)?.setAttribute("transform", `translate(${f1(a.dx)} ${f1(a.dy)})`);
      auswahlZeigen(a.dx, a.dy);
    }
  }
  function hoch(ev) {
    if (ev.pointerType === "pen") { T.stiftAuf = false; T.stiftZeit = performance.now(); }
    const a = T.aktion;
    if (!a || ev.pointerId !== a.id) return;
    T.aktion = null;
    try { T.ebene.releasePointerCapture(ev.pointerId); } catch (_) { /* egal */ }
    if (a.art === "schieben") return;
    if (a.art === "knopf") { if (ev.type === "pointerup" && knopfUnter(ev) === a.el) a.el.click(); return; }
    if (a.art === "strich") {
      if (a.raf) cancelAnimationFrame(a.raf);
      a.el.remove();
      if (a.s.p.length < 3) return;
      T.d.tinte.striche.push(a.s);
      zeigeStrich(a.s);
      merken({ plus: [kopie(a.s)], minus: [] });
      if (a.feldGewachsen) T.cb.feldGeaendert?.();
      T.cb.seiten?.();
      return;
    }
    if (a.art === "radierer") { radiererZeigen(null); merken({ plus: [], minus: a.weg }); T.cb.seiten?.(); return; }
    if (a.art === "lasso") { a.el.remove(); lassoFertig(a.pts); return; }
    if (a.art === "ziehen") ziehenFertig(a.dx, a.dy);
  }

  // ------------------------------------------------------------ Lasso
  function lassoFertig(poly) {
    if (poly.length < 3) return;
    const ids = new Set();
    for (const s of striche()) {
      if (!sichtbar(s)) continue;
      const top = topVon(s), P = info(s).pts;
      const drin = P.filter((q) => imPolygon(q[0], top + q[1], poly)).length;
      if (drin && drin >= P.length / 2) ids.add(s.id);
    }
    if (!ids.size) { auswahlWeg(); return; }
    T.auswahl = { ids };
    auswahlZeigen();
  }
  function auswahlBox() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of striche()) {
      if (!T.auswahl.ids.has(s.id) || !sichtbar(s)) continue;
      const [a, b, c2, d] = info(s).box, top = topVon(s), r = s.b / 2 + 4;
      x0 = Math.min(x0, a - r); y0 = Math.min(y0, top + b - r); x1 = Math.max(x1, c2 + r); y1 = Math.max(y1, top + d + r);
    }
    return isFinite(x0) ? [x0, y0, x1, y1] : null;
  }
  function imRahmen(pt) { const b = T.auswahl?.box; return !!b && pt.x >= b[0] && pt.x <= b[2] && pt.y >= b[1] && pt.y <= b[3]; }
  function auswahlZeigen(dx = 0, dy = 0) {
    const box = auswahlBox();
    if (!box) { auswahlWeg(); return; }
    T.auswahl.box = box;
    let r = T.oben.querySelector(".ar-tl-rahmen");
    if (!r) { r = document.createElementNS(NS, "rect"); r.setAttribute("class", "ar-tl-rahmen"); T.oben.appendChild(r); }
    r.setAttribute("x", f1(box[0] + dx)); r.setAttribute("y", f1(box[1] + dy));
    r.setAttribute("width", f1(box[2] - box[0])); r.setAttribute("height", f1(box[3] - box[1]));
    if (!T.menue?.isConnected) {
      T.menue = document.createElement("div");
      T.menue.className = "ar-tl-menue";
      T.menue.setAttribute("role", "toolbar");
      T.menue.setAttribute("aria-label", "Auswahl");
      T.menue.innerHTML = `<span class="klein leise">${T.auswahl.ids.size} Strich${T.auswahl.ids.size === 1 ? "" : "e"}</span>
        ${FARBEN.stift.map((f) => `<button type="button" class="ar-tf" data-tl="umfaerben" data-f="${f}" style="--f:${f}" title="Farbe ${f}" aria-label="Farbe ${f}"></button>`).join("")}
        <button type="button" class="ar-wz" data-tl="weg" title="Auswahl löschen (Entf)">🗑 Löschen</button>
        <button type="button" class="ar-wz" data-tl="aufheben" title="Auswahl aufheben (Esc)">✕</button>`;
      T.menue.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      T.menue.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-tl]");
        if (!b) return;
        if (b.dataset.tl === "weg") auswahlLoeschen();
        else if (b.dataset.tl === "umfaerben") auswahlFaerben(b.dataset.f);
        else auswahlWeg();
      });
      T.stapel.appendChild(T.menue);
    }
    T.menue.style.left = `${f1(T.edX + box[0] + dx)}px`;
    T.menue.style.top = `${f1(T.edY + box[3] + dy + 8)}px`;
  }
  function auswahlWeg() {
    T.auswahl = null;
    T.oben?.querySelector(".ar-tl-rahmen")?.remove();
    T.menue?.remove();
    T.menue = null;
  }
  function auswahlLoeschen() {
    if (!T.auswahl) return;
    const weg = striche().filter((s) => T.auswahl.ids.has(s.id));
    T.d.tinte.striche = striche().filter((s) => !T.auswahl.ids.has(s.id));
    weg.forEach((s) => domWeg(s.id));
    auswahlWeg();
    merken({ plus: [], minus: weg.map(kopie) });
    T.cb.seiten?.();
  }
  function auswahlFaerben(f) {
    if (!T.auswahl) return;
    const vorher = [], nachher = [];
    T.d.tinte.striche = striche().map((s) => {
      if (!T.auswahl.ids.has(s.id) || s.w === "marker") return s;
      vorher.push(kopie(s));
      const n = { ...s, f };
      nachher.push(kopie(n));
      return n;
    });
    const ids = T.auswahl.ids;
    rendern();
    T.auswahl = { ids };
    auswahlZeigen();
    merken({ plus: nachher, minus: vorher });
  }
  /* Verschieben: Punkte umrechnen und jeden Strich dem Block an seiner neuen Stelle zuordnen. */
  function ziehenFertig(dx, dy) {
    const ids = T.auswahl.ids;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) { auswahlZeigen(); return; }
    const vorher = [], nachher = [];
    T.d.tinte.striche = striche().map((s) => {
      if (!ids.has(s.id)) return s;
      vorher.push(kopie(s));
      const top = topVon(s), p = s.p.slice();
      const yNeu = top + p[1] / 10 + dy;
      const blk = blockBei(yNeu);
      const neuTop = blk ? blk.top : 0;
      const schub = Math.round((top + dy - neuTop) * 10), sx = Math.round(dx * 10);
      for (let i = 0; i < p.length; i += 3) { p[i] += sx; p[i + 1] += schub; }
      const n = { ...s, p, a: blk ? blk.id : "", y0: neuTop };
      if (istFeld(blk?.el)) n.feld = 1; else delete n.feld;
      nachher.push(kopie(n));
      return n;
    });
    rendern();
    T.auswahl = { ids };
    auswahlZeigen();
    merken({ plus: nachher, minus: vorher });
    T.cb.seiten?.();
  }

  // ------------------------------------------------------------ Modus, Menüband
  function modus(an) {
    if (!T.stapel) return;
    if (an && !E().zeigen) { E().zeigen = true; einstSpeichern(); T.stapel.classList.remove("tinte-aus"); }
    T.an = !!an;
    T.stapel.classList.toggle("zeichnen", T.an);
    if (T.an) {
      if (document.activeElement === T.ed) T.ed.blur();                 // Bildschirmtastatur weg
    } else {
      auswahlWeg();
      radiererZeigen(null);
      T.aktion = null;
    }
    leisteAktualisieren();
  }
  function werkzeugWaehlen(w) {
    if (w === "text") { modus(false); return; }
    E().w = w;
    einstSpeichern();
    if (w !== "lasso") auswahlWeg();
    modus(true);
  }
  function bandHtml() {
    const e = E();
    const farbenFuer = (w) => FARBEN[w].map((f) => `<button type="button" class="ar-tf" data-tt="farbe" data-f="${f}" style="--f:${f}" title="Farbe" aria-label="Farbe ${f}"></button>`).join("");
    return `${WERKZEUGE.map(([k, z, t, titel]) => `<button type="button" class="ar-wz ar-tw" data-tt="werkzeug" data-w="${k}" title="${esc(titel)}" aria-pressed="false"><span aria-hidden="true">${z}</span> ${t}</button>`).join("")}
      <span class="ar-trenn"></span>
      <span class="ar-tfarben" data-fuer="stift">${farbenFuer("stift")}</span><span class="ar-tfarben" data-fuer="marker">${farbenFuer("marker")}</span>
      <label class="ar-wz ar-farbe" title="Eigene Farbe"><span>🎨</span><input type="color" data-tt="farbe-wahl" value="${esc(e.farbe.stift)}" aria-label="Eigene Farbe"></label>
      <span class="ar-trenn"></span>
      ${[0, 1, 2].map((i) => `<button type="button" class="ar-wz ar-ts" data-tt="staerke" data-s="${i}" title="${["Fein", "Mittel", "Dick"][i]}" aria-label="Strichstärke ${["fein", "mittel", "dick"][i]}"><i style="--d:${[3, 6, 10][i]}px"></i></button>`).join("")}
      <span class="ar-trenn"></span>
      <button type="button" class="ar-wz" data-tt="rueck" title="Strich rückgängig (Strg+Z im Zeichenmodus)" aria-label="Strich rückgängig">↶</button>
      <button type="button" class="ar-wz" data-tt="vor" title="Strich wiederholen (Strg+Y)" aria-label="Strich wiederholen">↷</button>
      <span class="ar-trenn"></span>
      <select class="feld ar-klein" data-tt="feld" title="Schreibfeld: freier Platz zum Schreiben und Rechnen im Text" aria-label="Schreibfeld einfügen">
        <option value="">✎ Schreibfeld …</option><option value="kariert">kariert</option><option value="liniert">liniert</option><option value="leer">leer</option></select>
      <span class="ar-topt"><button type="button" class="ar-wz" data-tt="optionen" aria-expanded="false" aria-haspopup="true" title="Stift, Finger und Anzeige">⚙ Optionen ▾</button>
        <div class="ar-tpop" hidden>
          <label class="schalter klein"><input type="checkbox" data-tt="finger" ${e.finger ? "checked" : ""}><span>Mit Finger zeichnen<br><span class="leise">sonst scrollt der Finger und nur Stift und Maus schreiben</span></span></label>
          <label class="schalter klein"><input type="checkbox" data-tt="auto" ${e.auto ? "checked" : ""}><span>Stift schreibt sofort<br><span class="leise">setzt der Stift im Text auf, geht der Zeichenmodus an</span></span></label>
          <label class="schalter klein"><input type="checkbox" data-tt="zeigen" ${e.zeigen ? "checked" : ""}><span>Handschrift zeigen</span></label>
          <button type="button" class="knopf mini" data-tt="alles-weg">🗑 Alle Striche im Dokument löschen</button></div></span>`;
  }
  function leisteAktualisieren() {
    const l = T.leiste;
    if (!l?.isConnected) return;
    const e = E(), w = T.an ? e.w : "text";
    const fw = e.w === "marker" ? "marker" : "stift";
    l.querySelectorAll("[data-tt=werkzeug]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.w === w)));
    l.querySelectorAll(".ar-tfarben").forEach((g) => { g.hidden = g.dataset.fuer !== fw; });
    l.querySelectorAll("[data-tt=farbe]").forEach((b) => b.classList.toggle("an", b.dataset.f.toLowerCase() === String(e.farbe[fw]).toLowerCase()));
    l.querySelectorAll("[data-tt=staerke]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.s === e.staerke[fw])));
    const wahl = l.querySelector("[data-tt=farbe-wahl]"); if (wahl) wahl.value = e.farbe[fw];
    const r = l.querySelector("[data-tt=rueck]"), v = l.querySelector("[data-tt=vor]");
    if (r) r.disabled = !T.verlauf.length;
    if (v) v.disabled = !T.vor.length;
  }
  async function leisteKlick(b) {
    const e = E(), fw = e.w === "marker" ? "marker" : "stift";
    switch (b.dataset.tt) {
      case "werkzeug": werkzeugWaehlen(b.dataset.w); return;
      case "farbe": e.farbe[fw] = b.dataset.f; if (e.w !== "marker") e.w = "stift"; einstSpeichern(); modus(true); return;
      case "staerke": e.staerke[fw] = +b.dataset.s; if (e.w !== "marker") e.w = "stift"; einstSpeichern(); modus(true); return;
      case "optionen": optionen(); return;
      case "rueck": rueck(); return;
      case "vor": vorwaerts(); return;
      case "alles-weg": {
        optionen(false);
        if (!striche().length) { meldung("In diesem Dokument gibt es keine Handschrift."); return; }
        if (!(await bestaetigen("Alle Striche löschen?", `${striche().length} Striche in diesem Dokument werden gelöscht. Rückgängig geht mit ↶.`))) return;
        const weg = striche().map(kopie);
        T.d.tinte.striche = [];
        auswahlWeg();
        rendern();
        merken({ plus: [], minus: weg });
        T.cb.seiten?.();
        return;
      }
      default:
    }
  }
  function optionen(auf) {
    const pop = T.leiste?.querySelector(".ar-tpop"), b = T.leiste?.querySelector("[data-tt=optionen]");
    if (!pop) return;
    pop.hidden = auf === undefined ? !pop.hidden : !auf;
    b?.setAttribute("aria-expanded", String(!pop.hidden));
  }
  document.addEventListener("pointerdown", (ev) => {           // Optionen schließen, wenn daneben getippt wird
    const pop = T.leiste?.querySelector(".ar-tpop");
    if (pop && !pop.hidden && !ev.target.closest?.(".ar-topt")) optionen(false);
  }, true);
  function leisteAendern(el) {
    const e = E();
    switch (el.dataset.tt) {
      case "farbe-wahl": { const fw = e.w === "marker" ? "marker" : "stift"; e.farbe[fw] = el.value; if (e.w !== "marker") e.w = "stift"; einstSpeichern(); modus(true); return; }
      case "finger": e.finger = el.checked; einstSpeichern(); return;
      case "auto": e.auto = el.checked; einstSpeichern(); return;
      case "zeigen":
        e.zeigen = el.checked; einstSpeichern();
        T.stapel?.classList.toggle("tinte-aus", !e.zeigen);
        if (!e.zeigen) modus(false);
        return;
      case "feld":
        if (el.value) { T.cb.feldEinfuegen?.(el.value); if (T.an) T.ed?.blur(); }
        el.value = "";
        return;
      default:
    }
  }

  /* Tasten im Zeichenmodus; true = erledigt */
  function tasten(ev) {
    if (!T.an || !T.ebene?.isConnected) return false;
    const d = document.getElementById("dialog");
    if (d && !d.hidden) return false;
    const ziel = ev.target;
    if (ziel?.closest?.("input,textarea,select,[contenteditable=true]") && ziel !== document.body) return false;
    const strg = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
    if (ev.key === "Escape") { ev.preventDefault(); if (T.leiste?.querySelector(".ar-tpop:not([hidden])")) optionen(false); else if (T.auswahl) auswahlWeg(); else modus(false); return true; }
    if (strg && k === "z" && !ev.shiftKey) { ev.preventDefault(); rueck(); return true; }
    if (strg && (k === "y" || (k === "z" && ev.shiftKey))) { ev.preventDefault(); vorwaerts(); return true; }
    if ((ev.key === "Delete" || ev.key === "Backspace") && T.auswahl) { ev.preventDefault(); auswahlLoeschen(); return true; }
    return false;
  }

  /* Schreibfeld: Höhe mit dem Griff am unteren Rand ziehen (Maus, Finger, Stift), nur im Textmodus. */
  function feldGriff(ev) {
    const feld = ev.target.closest?.(".ar-schreibfeld");
    if (!feld || T.an) return;
    const r = feld.getBoundingClientRect(), s = r.width / feld.offsetWidth || 1;
    if (r.bottom - ev.clientY > 16 * s) return;
    ev.preventDefault();
    const start = ev.clientY, h0 = feld.offsetHeight;
    try { feld.setPointerCapture(ev.pointerId); } catch (_) { /* synthetisch */ }
    const bew = (e) => { feld.style.height = Math.max(60, Math.round(h0 + (e.clientY - start) / s)) + "px"; };
    const los = () => { feld.removeEventListener("pointermove", bew); feld.removeEventListener("pointerup", los); feld.removeEventListener("pointercancel", los); T.cb.feldGeaendert?.(); };
    feld.addEventListener("pointermove", bew);
    feld.addEventListener("pointerup", los);
    feld.addEventListener("pointercancel", los);
  }

  // ------------------------------------------------------------ Anbinden an den Editor
  /* opts: { stapel, ed, ebene, d, leiste, geaendert, seiten, feldEinfuegen, feldGeaendert, reiter } */
  function binden(opts) {
    const neuesDok = T.d !== opts.d;
    const warAn = T.an && !neuesDok;
    Object.assign(T, { d: opts.d, ed: opts.ed, ebene: opts.ebene, stapel: opts.stapel, leiste: opts.leiste, aktion: null, menue: null, auswahl: null, an: false });
    T.cb = { geaendert: opts.geaendert, seiten: opts.seiten, feldEinfuegen: opts.feldEinfuegen, feldGeaendert: opts.feldGeaendert, reiter: opts.reiter };
    if (neuesDok) { T.verlauf = []; T.vor = []; T.cache.clear(); }
    const d = opts.d;
    if (!d.tinte || !Array.isArray(d.tinte.striche)) d.tinte = { v: 1, striche: [] };
    blockIds(T.ed);
    // Striche gelöschter Schreibfelder beim Öffnen endgültig entfernen
    const ids = new Set([...T.ed.children].map((el) => el.dataset.b).filter(Boolean));
    const vorher = d.tinte.striche.length;
    d.tinte.striche = d.tinte.striche.filter((s) => s && Array.isArray(s.p) && (!s.feld || ids.has(s.a)));
    if (d.tinte.striche.length !== vorher) T.cb.geaendert?.();
    T.stapel.classList.toggle("tinte-aus", !E().zeigen);
    rendern();

    const eb = T.ebene;
    eb.addEventListener("pointerdown", runter);
    eb.addEventListener("pointermove", bewegen);
    eb.addEventListener("pointerup", hoch);
    eb.addEventListener("pointercancel", hoch);
    eb.addEventListener("pointerleave", (ev) => { if (!T.aktion) radiererZeigen(null); if (ev.pointerType === "pen") { T.stiftAuf = false; T.stiftZeit = performance.now(); } });
    eb.addEventListener("contextmenu", (ev) => { if (T.an) ev.preventDefault(); });
    // Stift setzt im Textmodus auf: Zeichenmodus an und gleich weiterschreiben
    T.stapel.addEventListener("pointerdown", (ev) => {
      if (T.an || ev.pointerType !== "pen" || !E().auto || ev.target.closest?.(".ar-tl-menue,[data-ki-knopf]")) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!["stift", "marker", "radierer", "lasso"].includes(E().w)) E().w = "stift";
      modus(true);
      T.cb.reiter?.();
      runter(ev);
    }, true);
    // iPad: Apple Pencil soll im Textmodus nicht scrollen, wenn er gleich schreibt
    T.stapel.addEventListener("touchstart", (ev) => {
      if (!T.an && E().auto && [...ev.touches].some((t) => t.touchType === "stylus")) ev.preventDefault();
    }, { passive: false });
    T.ed.addEventListener("pointerdown", feldGriff);
    if (T.leiste) {
      T.leiste.addEventListener("mousedown", (ev) => { if (ev.target.closest("button[data-tt]")) ev.preventDefault(); });
      T.leiste.addEventListener("click", (ev) => { const b = ev.target.closest("button[data-tt]"); if (b) leisteKlick(b); });
      T.leiste.addEventListener("change", (ev) => { if (ev.target.dataset?.tt) leisteAendern(ev.target); });
      T.leiste.addEventListener("input", (ev) => { if (ev.target.dataset?.tt === "farbe-wahl") leisteAendern(ev.target); });
    }
    if (warAn) modus(true); else leisteAktualisieren();
  }

  /* Striche über einem Schreibfeld: am Feld verankert oder mit ihrer Fläche im Feld */
  function stricheIn(feld) {
    if (!T.d || !T.ed || !feld?.isConnected || feld.parentElement !== T.ed) return [];
    lageLesen();
    const y0 = feld.offsetTop, y1 = y0 + feld.offsetHeight, x0 = feld.offsetLeft, x1 = x0 + feld.offsetWidth;
    return striche().filter((s) => {
      if (!sichtbar(s)) return false;
      if (s.a && s.a === feld.dataset.b) return true;
      const top = topVon(s), b = info(s).box;
      return top + b[3] >= y0 && top + b[1] <= y1 && b[2] >= x0 && b[0] <= x1;
    });
  }
  const hatTinte = (feld) => stricheIn(feld).length > 0;
  /* Handschrift eines Schreibfelds als PNG (für die KI): auf die Tinte zugeschnitten, weiß mit zartem Karo,
     so vergrößert, dass das Bild etwa 1 Megapixel hat (die Plattform verkleinert auf ~1,2 MP). */
  async function alsBild(feld, opt = {}) { return bildVon(stricheIn(feld), feld, opt); }
  /* Handschrift zwischen zwei Blöcken (von unterhalb von vonEl bis zur Oberkante von bisEl bzw. zum Ende), ohne Schreibfeld.
     ohneGrenze: alle sichtbaren Striche des Dokuments. */
  function stricheBereich(vonEl, bisEl, ohneGrenze = false) {
    if (!T.d || !T.ed) return [];
    lageLesen();
    const y0 = ohneGrenze ? -Infinity : vonEl.offsetTop + vonEl.offsetHeight - 2;
    const y1 = ohneGrenze || !bisEl ? Infinity : bisEl.offsetTop;
    return striche().filter((s) => {
      if (!sichtbar(s)) return false;
      const top = topVon(s), b = info(s).box, mitte = top + (b[1] + b[3]) / 2;
      return mitte >= y0 && mitte < y1;
    });
  }
  const hatBereich = (vonEl, bisEl) => stricheBereich(vonEl, bisEl).length > 0;
  async function alsBildBereich(vonEl, bisEl, ohneGrenze = false, opt = {}) { return bildVon(stricheBereich(vonEl, bisEl, ohneGrenze), null, opt); }
  async function bildVon(liste, feld, { maxPixel = 1.1e6, rand = 18 } = {}) {
    if (!liste.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of liste) {
      const top = topVon(s), b = info(s).box, h = s.b / 2 + 1;
      x0 = Math.min(x0, b[0] - h); x1 = Math.max(x1, b[2] + h); y0 = Math.min(y0, top + b[1] - h); y1 = Math.max(y1, top + b[3] + h);
    }
    x0 -= rand; y0 -= rand; x1 += rand; y1 += rand;
    const w = x1 - x0, h = y1 - y0;
    const k = Math.max(0.5, Math.min(3, Math.sqrt(maxPixel / (w * h))));
    const cv = document.createElement("canvas");
    cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
    const g = cv.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, cv.width, cv.height);
    if (feld && (feld.classList.contains("kariert") || feld.classList.contains("liniert"))) {          // Papier wie im Feld, nur blasser
      const fx = feld.offsetLeft - 1, fy = feld.offsetTop - 1, karo = feld.classList.contains("kariert");
      const dy = karo ? 18.9 : 34, ay = karo ? 0 : 33;
      g.strokeStyle = "#eef2f7"; g.lineWidth = 1;
      g.beginPath();
      for (let y = fy + ay + Math.ceil((y0 - fy - ay) / dy) * dy; y < y1; y += dy) { g.moveTo(0, (y - y0) * k + 0.5); g.lineTo(cv.width, (y - y0) * k + 0.5); }
      if (karo) for (let x = fx + Math.ceil((x0 - fx) / 18.9) * 18.9; x < x1; x += 18.9) { g.moveTo((x - x0) * k + 0.5, 0); g.lineTo((x - x0) * k + 0.5, cv.height); }
      g.stroke();
    }
    for (const s of liste) {
      g.setTransform(k, 0, 0, k, -x0 * k, (topVon(s) - y0) * k);
      const pfad = new Path2D(info(s).d);
      if (s.w === "marker") {
        g.globalAlpha = 0.8; g.globalCompositeOperation = "multiply";
        g.strokeStyle = s.f; g.lineWidth = s.b; g.lineCap = "round"; g.lineJoin = "round";
        g.stroke(pfad);
        g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
      } else { g.fillStyle = s.f; g.fill(pfad); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
    return blob ? { blob, breite: cv.width, hoehe: cv.height, anzahl: liste.length } : null;
  }

  /* Ausgabe (PDF, Drucken, HTML): jeder Block der Kopie bekommt ein SVG mit seinen Strichen, damit die Tinte auch
     beim Seitenumbruch des Druckers bei ihrem Absatz bleibt. Bei Listen sitzt das SVG im ersten Listenpunkt. */
  function exportieren(kopieWurzel, ed) {
    if (!T.d || !striche().length || !E().zeigen) return;
    if (ed === T.ed) lageLesen();
    const nachBlock = new Map();
    for (const s of striche()) {
      if (!s.a || !T.tops.has(s.a)) continue;
      if (!nachBlock.has(s.a)) nachBlock.set(s.a, []);
      nachBlock.get(s.a).push(s);
    }
    for (const [a, liste] of nachBlock) {
      const live = T.els.get(a), ziel = kopieWurzel.querySelector(`:scope > [data-b="${CSS.escape(a)}"]`);
      if (!live || !ziel) continue;
      let lc = live, zc = ziel;
      if (/^(UL|OL)$/.test(live.tagName)) { lc = live.querySelector(":scope > li") || live; zc = ziel.querySelector(":scope > li") || ziel; }
      else if (live.tagName === "TABLE") { lc = live.querySelector("td,th") || live; zc = ziel.querySelector("td,th") || ziel; }
      const oben = lc === live ? 0 : lc.offsetTop - live.offsetTop;
      const links = lc.offsetLeft;
      let h = 1;
      for (const s of liste) h = Math.max(h, info(s).box[3] + s.b);
      zc.style.position = "relative";
      zc.insertAdjacentHTML("afterbegin", `<svg class="ar-tinte-x" xmlns="${NS}" width="${BLATT}" height="${Math.ceil(h)}" aria-hidden="true"` +
        ` style="position:absolute;z-index:1;left:${f1(-links)}px;top:${f1(-oben)}px;overflow:visible;pointer-events:none;mix-blend-mode:multiply">${liste.map(pfadHtml).join("")}</svg>`);
    }
  }

  return { binden, lage, unten, blockIds, exportieren, tasten, modus, bandHtml, alsBild, alsBildBereich, hatBereich, hatTinte,
    istAn: () => T.an, verlassen: () => { if (T.an) modus(false); T.aktion = null; },
    intern: { T, E, pfadStift, punkte, info, umhaengen, blockBei } };
};
