/* BioLabor – Dekoration: laufende 3D-Doppelhelix (Canvas) und kleine Pixel-Grafiken.
   Rein gestalterisch, ohne Einfluss auf Daten. Respektiert „Bewegung reduzieren“. */
window.Deko = (function () {
  "use strict";
  const ruhig = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let farbStand = 0;          // steigt bei jedem Hell/Dunkel-Wechsel → Canvas holt die Farben sofort neu

  // ------------------------------------------------------------ 3D-Helix, läuft von rechts nach links
  // Modell: B-DNA von der Seite. Jedes Basenpaar hat eine feste Weltposition u; sichtbar ist x = u − v·t.
  // Winkel φ = 2π·u/λ; Strang 1 bei φ, Strang 2 bei φ + Furche (kleine/große Furche wie bei echter DNA).
  // Tiefe z = cos(φ): hinten dünn und blass, vorne kräftig. Gezeichnet wird von hinten nach vorne.
  const LAMBDA = 340;          // px je Windung
  const PRO_WINDUNG = 10.5;    // Basenpaare je Windung (B-DNA)
  const FURCHE = 2.35;         // rad Versatz der Stränge → große und kleine Furche
  const TEMPO = 16;            // px pro Sekunde
  const BASEN = "ACGT", PARTNER = { A: "T", T: "A", C: "G", G: "C" };

  function base(i) {              // feste Pseudo-Sequenz je Basenpaar (stabil beim Laufen)
    let h = (i * 2654435761) >>> 0;
    h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
    return BASEN[h & 3];
  }

  // CSS-Farben auflösen (light-dark() und Variablen versteht das Canvas nicht direkt)
  function farben(el) {
    const probe = document.createElement("span");
    probe.style.display = "none";
    el.parentElement.appendChild(probe);
    const f = {};
    for (const [k, v] of Object.entries({ ink: "--ink", leise: "--leise", akzent: "--akzent", A: "--a", C: "--c", G: "--g", T: "--t" })) {
      probe.style.color = `var(${v})`;
      f[k] = getComputedStyle(probe).color;
    }
    probe.remove();
    return f;
  }

  function helix(canvas) {
    const g = canvas.getContext("2d");
    let breite = 0, hoehe = 0, F = farben(canvas), farbZeit = 0, letzte = performance.now(), weg = 0, laeuft = true, stand = farbStand;
    function groesse() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      breite = r.width; hoehe = r.height;
      canvas.width = Math.round(breite * dpr); canvas.height = Math.round(hoehe * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function strang(phase, cy, A, vorne) {
      // Abschnitte gleicher Tiefe (6 Stufen) als ein Pfad: Breite und Deckkraft folgen der Tiefe,
      // ohne dass sich halbdurchsichtige Linienenden überlagern
      const schritt = 3, stufe = (z) => Math.round(((z + 1) / 2) * 5);
      let pfad = null, aktuell = -1;
      const zeichne = () => {
        if (!pfad) return;
        g.globalAlpha = 0.3 + 0.7 * aktuell / 5;
        g.lineWidth = 1.2 + 2.0 * aktuell / 5;
        g.stroke(pfad);
      };
      for (let x = -schritt; x < breite + schritt; x += schritt) {
        const p1 = ((x + weg) / LAMBDA) * 2 * Math.PI + phase, p2 = p1 + (schritt / LAMBDA) * 2 * Math.PI;
        const z = Math.cos((p1 + p2) / 2);
        if ((z >= 0) !== vorne) { zeichne(); pfad = null; aktuell = -1; continue; }
        const st = stufe(z), y1 = cy + A * Math.sin(p1), y2 = cy + A * Math.sin(p2);
        if (st !== aktuell) { zeichne(); pfad = new Path2D(); pfad.moveTo(x, y1); aktuell = st; }
        pfad.lineTo(x + schritt, y2);
      }
      zeichne();
    }
    function bild(jetzt) {
      if (!canvas.isConnected) { laeuft = false; return; }
      const dt = Math.min(0.1, (jetzt - letzte) / 1000);
      letzte = jetzt;
      if (!ruhig()) weg += TEMPO * dt;
      if (jetzt - farbZeit > 600 || stand !== farbStand) { F = farben(canvas); farbZeit = jetzt; stand = farbStand; }
      const r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - breite) > 1 || Math.abs(r.height - hoehe) > 1) groesse();
      g.clearRect(0, 0, breite, hoehe);
      const cy = hoehe / 2, A = Math.min(hoehe * 0.36, 74);
      g.lineCap = "butt"; g.lineJoin = "round";
      g.strokeStyle = F.leise; strang(FURCHE, cy, A, false); strang(0, cy, A, false);    // hintere Hälften
      const abstand = LAMBDA / PRO_WINDUNG;
      const erstes = Math.floor(weg / abstand) - 1;
      for (let i = erstes; i * abstand - weg < breite + abstand; i++) {                 // Basenpaare
        const x = i * abstand - weg, phi = (i * abstand / LAMBDA) * 2 * Math.PI;
        const y1 = cy + A * Math.sin(phi), y2 = cy + A * Math.sin(phi + FURCHE);
        const z = (Math.cos(phi) + Math.cos(phi + FURCHE)) / 2;
        const tiefe = 0.18 + 0.62 * (z + 1) / 2;
        const b = base(i), markiert = i % 47 === 0;
        g.globalAlpha = markiert ? 0.95 : tiefe;
        g.strokeStyle = markiert ? F.akzent : F.ink;
        g.lineWidth = markiert ? 2.6 : 1.1 + 0.6 * (z + 1) / 2;
        g.beginPath(); g.moveTo(x, y1); g.lineTo(x, y2); g.stroke();
        for (const [y, n, zz] of [[y1, b, Math.cos(phi)], [y2, PARTNER[b], Math.cos(phi + FURCHE)]]) {
          g.globalAlpha = 0.35 + 0.65 * (zz + 1) / 2;
          g.fillStyle = F[n];
          g.beginPath(); g.arc(x, y, 1.6 + 1.6 * (zz + 1) / 2, 0, 2 * Math.PI); g.fill();
        }
      }
      g.strokeStyle = F.ink; strang(FURCHE, cy, A, true); strang(0, cy, A, true);       // vordere Hälften
      g.globalAlpha = 1;
      if (laeuft && !ruhig() && !document.hidden) requestAnimationFrame(bild);
      else if (laeuft && !ruhig()) document.addEventListener("visibilitychange", () => { letzte = performance.now(); requestAnimationFrame(bild); }, { once: true });
    }
    groesse();
    requestAnimationFrame(bild);
  }

  // ------------------------------------------------------------ Pixel-Grafiken (eigene, 1 Zeichen = 1 Pixel)
  // k = Tinte, l = leise, a = Akzent, A/C/G/T = Basenfarben, w = Papier, . = leer
  const SPRITES = {
    helix: [
      "k.....k", ".k...k.", "..AAT..", ".k...k.", "k.....k", ".k...k.", "..GGC..", ".k...k.", "k.....k", ".k...k.", "..TTA..", ".k...k.", "k.....k",
    ],
    kolben: [
      "...kkkk...", "...k..k...", "...k..k...", "...k..k...", "..k....k..", ".k..l...k.", ".k....l.k.", "k.aaaaaa.k", "kaawaaaaak", "kaaaaawaak", ".kkkkkkkk.",
    ],
    zelle: [
      "...kkkkk...", ".kk.....kk.", ".k..l....k.", "k....kkk..k", "k...kaaak.k", "k...kaaak.k", "k.l..kkk..k", "k.........k", ".k....l..k.", ".kk.....kk.", "...kkkkk...",
    ],
    schale: [
      ".kkkkkkkkkk.", "k..A....G..k", "k....C...l.k", "k.T.....A..k", ".kkkkkkkkkk.",
    ],
    lupe: [
      "..kkkk....", ".k....k...", "k..CC..k..", "k.C..G.k..", "k..GG..k..", ".k....k...", "..kkkkkk..", "......kk..", ".......kk.", "........kk",
    ],
    buch: [
      "kkkkk.kkkkk", "k...kk...lk", "k.l.kk.l..k", "k...kk...lk", "k.l.kk.l..k", "k...kk....k", "kkkkkkkkkkk",
    ],
    // Logo: kurze Doppelhelix mit zwei Basenpaaren im Akzent
    marke: ["k...k", ".k.k.", "..a..", ".k.k.", "k...k", ".k.k.", "..a..", ".k.k.", "k...k"],
    // Kategorien der Beispiele
    virus: [
      ".....k.....", "..k..k..k..", "...kkkkk...", "..kTTTTTk..", "kkkTTwTTkkk", "..kTTTTTk..", "..kTwTTTk..", "...kkkkk...", "..k..k..k..", ".....k.....",
    ],
    bakterium: [
      "..kkkkkkkk....", ".kAAAAAAAAk...", "kAAlAAAAlAAk..", "kAAAAAlAAAAkk.", "kAlAAAAAAlAk.k", ".kAAAAAAAAk..k", "..kkkkkkkk..k.",
    ],
    mito: [
      "..kkkkkkkkk..", ".kaaaaaaaaak.", "kaakaakaakaak", "kakakakakakak", "kaakaakaakaak", ".kaaaaaaaaak.", "..kkkkkkkkk..",
    ],
    blatt: [
      "....kk...", "...kAAk..", "..kAAlAk.", ".kAlAlAAk", ".kAAlAlAk", "kAAlAAlAk", ".kAAlAAk.", "..kAlAk..", "...kkk...", "..k......", ".k.......",
    ],
    chromosom: [
      ".kk...kk.", "kCCk.kCCk", "kClk.klCk", ".kCCkCCk.", "..kkakk..", ".kCCkCCk.", "kClk.klCk", "kCCk.kCCk", "kCCk.kCCk", ".kk...kk.",
    ],
    baum: [
      "......kkkkA", "......k....", "...kkkk....", "...k..kkkkC", "...k.......", "kkkk.......", "...k...kkkG", "...k...k...", "...kkkkk...", ".......kkkT",
    ],
    protein: [
      "..kkk......", ".k...k.....", ".k.a.k.....", "..k..k..kk.", "...kk..k..k", "......k.a.k", "..kk..k..k.", ".k..k..kk..", ".k.a.k.....", "..kkk......",
    ],
    variante: [
      "k.....k", ".k...k.", "..CCG..", ".k...k.", "k.....k", ".k...k.", "..aaa..", ".k...k.", "k.....k", ".k...k.", "..TTA..",
    ],
    mikroskop: [
      "....kk.....", "....kk.....", "...kaak....", "...kaak....", "...kkkk.k..", "....kk..k..", "....kk...k.", "..kkkkkk.k.", "........k..", "...kkk.kk..", "..kkkkkkkk.",
    ],
  };
  const KATEGORIE = {
    "Erste Beispiele": "kolben", "Prionen": "protein", "Erbkrankheiten": "chromosom", "Variation beim Menschen": "variante",
    "Ein Gen in vielen Arten": "baum", "Genfamilien": "baum", "Viren": "virus", "Bakterien": "bakterium",
    "Mitochondrien-DNA": "mito", "Pflanzen": "blatt",
  };
  const FARBE = { k: "var(--ink)", l: "var(--leise)", a: "var(--akzent)", A: "var(--a)", C: "var(--c)", G: "var(--g)", T: "var(--t)", w: "var(--bg)" };

  function sprite(name, px = 3, klasse = "") {
    const zeilen = SPRITES[name];
    if (!zeilen) return "";
    const w = Math.max(...zeilen.map((z) => z.length)), h = zeilen.length;
    let r = "";
    zeilen.forEach((z, y) => [...z].forEach((c, x) => {
      if (FARBE[c]) r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${FARBE[c]}"/>`;
    }));
    return `<svg class="pixel ${klasse}" viewBox="0 0 ${w} ${h}" width="${w * px}" height="${h * px}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
  }

  // ------------------------------------------------------------ Reiter: gleitender Strich unter dem aktiven Reiter
  // Die Reiterleiste wird bei jedem Render neu geschrieben; der Strich startet an der alten Stelle und gleitet zur neuen.
  let strichAlt = null;
  function reiterStrich(leiste) {
    if (!leiste) return;
    let s = leiste.querySelector(":scope > .reiter-strich");
    if (!s) { s = document.createElement("i"); s.className = "reiter-strich"; s.setAttribute("aria-hidden", "true"); leiste.appendChild(s); }
    leiste.classList.add("hat-strich");
    const form = (p) => `translateX(${p.x}px) scaleX(${p.w})`;
    const setze = (weich) => {
      const sel = leiste.querySelector('[aria-selected="true"]');
      if (!sel || !sel.offsetWidth) { s.style.opacity = "0"; return; }
      const lr = leiste.getBoundingClientRect(), r = sel.getBoundingClientRect();
      const neu = { x: r.left - lr.left, w: r.width };
      s.style.transition = weich && !ruhig() ? "" : "none";
      s.style.opacity = "1";
      s.style.transform = form(neu);
      strichAlt = neu;
    };
    if (strichAlt) { s.style.transition = "none"; s.style.transform = form(strichAlt); void s.offsetWidth; }
    setze(!!strichAlt);
    const r = leiste.querySelector(".reiter");
    if (r && !r._strich) { r._strich = true; r.addEventListener("scroll", () => setze(false), { passive: true }); }
    if (!leiste._strich && window.ResizeObserver) { leiste._strich = new ResizeObserver(() => setze(false)); leiste._strich.observe(leiste); }
  }

  // ------------------------------------------------------------ Hell/Dunkel: Kreis wächst vom Knopf aus (View Transitions)
  function uebergang(aendern, knopf) {
    const fertig = () => { aendern(); farbStand++; };
    if (!document.startViewTransition || ruhig()) return fertig();
    const r = knopf?.getBoundingClientRect();
    const x = r ? r.left + r.width / 2 : innerWidth - 40, y = r ? r.top + r.height / 2 : innerHeight - 40;
    const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const wurzel = document.documentElement;
    wurzel.classList.add("vt-modus");
    const t = document.startViewTransition(fertig);
    t.ready.then(() => wurzel.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] },
      { duration: 560, easing: "cubic-bezier(.3,.7,.2,1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
    t.finished.finally(() => wurzel.classList.remove("vt-modus"));
  }

  return {
    reiterStrich,
    uebergang,
    helixBand: () => '<canvas class="helix-band" role="img" aria-label="DNA-Doppelhelix, die langsam von rechts nach links läuft"></canvas>',
    starte(container) { container?.querySelectorAll("canvas.helix-band").forEach((c) => { if (!c._laeuft) { c._laeuft = true; helix(c); } }); },
    sprite,
    kategorie: (k, px = 2) => sprite(KATEGORIE[k] || "helix", px, "kat"),
    alle: () => Object.keys(SPRITES),
  };
})();
