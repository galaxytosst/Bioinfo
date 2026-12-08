/* BioLabor – Dekoration: laufende 3D-Doppelhelix (Canvas) und kleine Pixel-Grafiken.
   Rein gestalterisch, ohne Einfluss auf Daten. Respektiert „Bewegung reduzieren“. */
window.Deko = (function () {
  "use strict";
  const ruhig = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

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
    let breite = 0, hoehe = 0, F = farben(canvas), farbZeit = 0, letzte = performance.now(), weg = 0, laeuft = true;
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
      if (jetzt - farbZeit > 600) { F = farben(canvas); farbZeit = jetzt; }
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

  return {
    helixBand: () => '<canvas class="helix-band" role="img" aria-label="DNA-Doppelhelix, die langsam von rechts nach links läuft"></canvas>',
    starte(container) { container?.querySelectorAll("canvas.helix-band").forEach((c) => { if (!c._laeuft) { c._laeuft = true; helix(c); } }); },
    sprite,
  };
})();
