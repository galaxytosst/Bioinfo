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

  // Gezeichnet wird als Pixelart: ein kleines Raster aus Zellen (PX CSS-Pixel je Zelle), jede Zelle hat genau eine Farbe.
  // Das Canvas hat die Größe des Rasters und wird mit image-rendering: pixelated hochskaliert.
  const PX = 4;
  function helix(canvas) {
    const g = canvas.getContext("2d");
    let B = 0, H = 0, F = farben(canvas), farbZeit = 0, letzte = performance.now(), weg = 0, laeuft = true, stand = farbStand, zuletzt = null;
    function groesse() {
      const r = canvas.getBoundingClientRect();
      B = Math.max(1, Math.ceil(r.width / PX)); H = Math.max(1, Math.ceil(r.height / PX));
      canvas.width = B; canvas.height = H; zuletzt = null;
    }
    const zelle = (x, y, farbe, alpha) => { g.globalAlpha = alpha; g.fillStyle = farbe; g.fillRect(x, y, 1, 1); };
    // Deckkraft in 4 festen Stufen, damit es wie eine kleine Palette wirkt und nicht weich verläuft
    const stufe = (z, min, max) => min + (max - min) * Math.round(((z + 1) / 2) * 3) / 3;
    function strang(phase, cy, A, L, versatz, vorne, farbe) {
      let yAlt = null;
      for (let x = -1; x <= B; x++) {
        const phi = ((x + versatz) / L) * 2 * Math.PI + phase, z = Math.cos(phi);
        const y = Math.round(cy + A * Math.sin(phi));
        if ((z >= 0) === vorne) {
          const a = vorne ? stufe(z, 0.75, 1) : stufe(z, 0.25, 0.5);
          const von = yAlt === null ? y : Math.min(y, yAlt + (y > yAlt ? 1 : -1)), bis = yAlt === null ? y : Math.max(y, yAlt + (y > yAlt ? 1 : -1));
          for (let yy = Math.min(von, bis); yy <= Math.max(von, bis); yy++) zelle(x, yy, farbe, a);   // Lücken an steilen Stellen füllen
        }
        yAlt = y;
      }
    }
    function bild(jetzt) {
      if (!canvas.isConnected) { laeuft = false; return; }
      const dt = Math.min(0.1, (jetzt - letzte) / 1000);
      letzte = jetzt;
      if (!ruhig()) weg += TEMPO * dt;
      if (jetzt - farbZeit > 600 || stand !== farbStand) { F = farben(canvas); farbZeit = jetzt; stand = farbStand; zuletzt = null; }
      const r = canvas.getBoundingClientRect();
      if (Math.abs(Math.ceil(r.width / PX) - B) > 0 || Math.abs(Math.ceil(r.height / PX) - H) > 0) groesse();
      const versatz = Math.round(weg / PX);              // ganze Zellen: die Helix rückt in Pixelschritten
      if (versatz !== zuletzt) {
        zuletzt = versatz;
        g.clearRect(0, 0, B, H);
        const L = LAMBDA / PX, cy = Math.floor(H / 2), A = Math.min(Math.floor(H * 0.36), Math.round(74 / PX));
        strang(FURCHE, cy, A, L, versatz, false, F.leise); strang(0, cy, A, L, versatz, false, F.leise);   // hinten
        const abstand = L / PRO_WINDUNG;
        for (let i = Math.floor(versatz / abstand) - 1; i * abstand - versatz < B + abstand; i++) {          // Basenpaare
          const x = Math.round(i * abstand - versatz), phi = (i * abstand / L) * 2 * Math.PI;
          const y1 = Math.round(cy + A * Math.sin(phi)), y2 = Math.round(cy + A * Math.sin(phi + FURCHE));
          const z = (Math.cos(phi) + Math.cos(phi + FURCHE)) / 2, a = stufe(z, 0.3, 0.95);
          const b = base(i), markiert = i % 47 === 0;
          const oben = Math.min(y1, y2), unten = Math.max(y1, y2), mitte = Math.round((y1 + y2) / 2);
          for (let y = oben + 1; y < unten; y++) {        // Sprosse: zur Hälfte Base, zur Hälfte Partnerbase
            const nah1 = (y1 < y2) === (y < mitte);
            zelle(x, y, markiert ? F.akzent : F[nah1 ? b : PARTNER[b]], markiert ? 1 : a);
          }
        }
        strang(FURCHE, cy, A, L, versatz, true, F.ink); strang(0, cy, A, L, versatz, true, F.ink);           // vorne
        g.globalAlpha = 1;
      }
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
    // Navigation und Knöpfe (9 × 9)
    haus: ["....k....", "...kak...", "..kaaak..", ".kkkkkkk.", "..k...k..", "..k.l.k..", "..k.kkk..", "..k.k.k..", "..kkkkk.."],
    sonne: ["....k....", ".k.....k.", "...kkk...", "..kaaak..", "k.kaaak.k", "..kaaak..", "...kkk...", ".k.....k.", "....k...."],
    mond: ["...kkkk..", ".kkk.....", ".kk......", "kk....a..", "kk.......", "kk..a....", ".kk....kk", ".kkk..kk.", "...kkkk.."],
    funke: ["....a....", "....a....", "...aaa...", "aaaaaaaaa", "...aaa...", "....a....", "....a..k.", "......kkk", ".......k."],
    // Analyse-Arten
    orf: ["......a...", "......a...", "...k..a...", "...k..a.k.", ".k.k..a.k.", ".k.k..a.k.", ".k.k..a.k.", "kkkkkkkkkk"],
    vergleich: ["ACGTACGTA", ".........", "kkkk.kkkk", ".........", "ACGTaCGTA"],
    wuerfel: ["....kk....", "..kkaakk..", "kkaaaaaakk", "k.kkaakk.k", "k...kk...k", "k...kk...k", "k...kk...k", ".kk.kk.kk.", "...kkkk..."],
    // Maskottchen: Bakteriophage (Kopf mit Gesicht, Schwanz, Basisplatte, Beinchen) in drei Stimmungen
    phage: [
      "....kkk....", "...kaaak...", "..kaaaaak..", "..kakakak..", "..kaaaaak..", "...kaaak...", "....kkk....", "....klk....", "....klk....",
      "....klk....", "...kkkkk...", "..k.k.k.k..", ".k..k.k..k.", "k...k.k...k",
    ],
    phageFroh: [
      "....kkk..G.", "...kaaak...", "..kaaaaak.G", "..kakakak..", "..kaakaak..", "...kaaak...", "....kkk....", "....klk....", "....klk....",
      "....klk....", "...kkkkk...", ".kk.k.k.kk.", "k...k.k...k", "...........",
    ],
    phageTraurig: [
      "...........", "....kkk....", "...kaaak...", "..kaaaaak..", "..kalalak..", "..kaakaak..", "...kkkkk...", "....klk....", "....klk....",
      "....klk....", "...kkkkk...", "...kkkkk...", "..k.k.k.k..", "..k.k.k.k..",
    ],
    feder: ["........kk", ".......kak", "......kak.", ".....kak..", "....kak...", "...kak....", "..kak.....", ".kkk......", "kk........", "k..llllll."],
    papier: ["kkkkkk..", "k....kk.", "k.lll.kk", "k......k", "k.llll.k", "k......k", "k.llll.k", "k......k", "k.ll...k", "kkkkkkkk"],
    // Labor-Rechner
    pipette: [".......kk", "......kkk", ".....kak.", "....kak..", "...kak...", "..kak....", ".kak.....", ".kk......", "a........"],
    waage: ["....k....", "kkkkkkkkk", "k...k...k", "k...k...k", "kk..k..kk", "aa..k..CC", "....k....", "...kkk..."],
    reihe: ["k.kk.kk.kk.k", "k.kk.kk.kk.k", "kakk.kk.kk.k", "kakkakk.kk.k", "kakkakkakk.k", "kakkakkakkak", ".k..k..k..k."],
    buerette: ["...k.....", "...k.....", "...kk....", "...k.....", "...a.....", "..kkk....", "..k.k....", ".kaaak...", "kaaaaak..", "kkkkkkk.."],
    phstreifen: ["kkk", "kTk", "kak", "kGk", "kAk", "kCk", "kkk", "k.k", "kkk"],
    kuevette: ["...kkk...", "...k.k...", "...k.k...", "aaakCkaaa", "...kCk...", "...kCk...", "...kkk..."],
    zentrifuge: ["...kkk...", "..k...k..", ".k.a.a.k.", "k...k...k", "k..kkk..k", "k...k...k", ".k.a.a.k.", "..k...k..", "...kkk..."],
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

  // ------------------------------------------------------------ Pixelbild als Daten-URL (Favicon, App-Symbol, CSS)
  const FEST = { k: "#1d1d1f", l: "#9d9ea3", a: "#e2572c", A: "#2e9e5b", C: "#2f6fd6", G: "#d99a00", T: "#d1495b", w: "#ffffff" };
  function spriteUrl(name, farben = FEST) {
    const z = SPRITES[name], w = Math.max(...z.map((r) => r.length));
    let r = "";
    z.forEach((zeile, y) => [...zeile].forEach((c, x) => { if (farben[c]) r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${farben[c]}"/>`; }));
    return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${z.length}" shape-rendering="crispEdges">${r}</svg>`);
  }
  // App-Symbol und Favicon: Pixel-Helix auf dunklem, abgerundetem Quadrat (16 × 16 Zellen)
  function symbolCanvas(groesse) {
    const c = document.createElement("canvas"), n = 16, z = groesse / n;
    c.width = c.height = groesse;
    const g = c.getContext("2d");
    g.fillStyle = "#141416";
    const r = groesse * 0.22;
    g.beginPath(); g.moveTo(r, 0); g.arcTo(groesse, 0, groesse, groesse, r); g.arcTo(groesse, groesse, 0, groesse, r); g.arcTo(0, groesse, 0, 0, r); g.arcTo(0, 0, groesse, 0, r); g.fill();
    const px = (x, y, f) => { g.fillStyle = f; g.fillRect(Math.round(x * z), Math.round(y * z), Math.ceil(z), Math.ceil(z)); };
    const farben = ["#3fbf74", "#4c8df0", "#f2b519", "#e0566b"];
    for (let y = 2; y <= 13; y++) {
      const ph = ((y - 2) / 12) * 2 * Math.PI, x1 = Math.round(7.5 + 4 * Math.sin(ph)), x2 = Math.round(7.5 - 4 * Math.sin(ph));
      if (y % 2 === 0 && Math.abs(x1 - x2) > 1) for (let x = Math.min(x1, x2) + 1; x < Math.max(x1, x2); x++) px(x, y, farben[(y / 2) % 4]);
      px(x2, y, Math.cos(ph) < 0 ? "#f2f1ee" : "#6b6b70");
      px(x1, y, Math.cos(ph) >= 0 ? "#f2f1ee" : "#6b6b70");
    }
    return c;
  }
  function favicon() {
    try {
      let l = document.querySelector('link[rel="icon"]');
      if (!l) { l = document.createElement("link"); l.rel = "icon"; document.head.appendChild(l); }
      l.href = symbolCanvas(64).toDataURL("image/png");
    } catch (_) { /* ohne Favicon */ }
  }

  // ------------------------------------------------------------ Kennzahlen zählen beim ersten Zeigen kurz hoch
  function zaehle(root) {
    if (!root || ruhig()) return;
    const ziele = root.querySelectorAll(".zahl-kachel b, .zahlen b, .kachel .zahl");
    for (const el of ziele) {
      const t = el.textContent.trim(), m = t.match(/^(\d{1,3}(?:\.\d{3})+|\d+)(\s*%)?$/);
      if (!m) continue;                                     // nur ganze Zahlen (deutsche Tausenderpunkte); Spannen und Kommazahlen bleiben
      const ziel = Number(m[1].replace(/\./g, "")), rest = m[2] || "";
      if (!ziel || ziel > 1e9) continue;
      const start = performance.now(), dauer = 650;
      const schreibe = (v) => { el.textContent = v.toLocaleString("de-DE") + rest; };
      schreibe(0);
      const schritt = (jetzt) => {
        if (!el.isConnected) return;
        const f = Math.min(1, (jetzt - start) / dauer), e = 1 - Math.pow(1 - f, 3);
        if (f < 1) { schreibe(Math.round(ziel * e)); requestAnimationFrame(schritt); } else el.textContent = t;
      };
      requestAnimationFrame(schritt);
    }
  }

  // ------------------------------------------------------------ Status-Wechsel: „fertig“-Moment und Meldung mit froher Phage
  const statusAlt = new Map();
  function statusWechsel(root, melden = false) {
    if (!root) return;
    for (const el of root.querySelectorAll("[data-tid]")) {
      const punkt = el.querySelector(".punkt");
      if (!punkt) continue;
      const st = [...punkt.classList].find((k) => k !== "punkt") || "";
      const schluessel = (root.id || "x") + "|" + el.dataset.tid, vorher = statusAlt.get(schluessel);
      statusAlt.set(schluessel, st);
      if (st === "fertig" && (vorher === "laeuft" || vorher === "wartet")) {
        el.classList.add("frisch");
        setTimeout(() => el.classList.remove("frisch"), 1600);
        if (melden) erfolg(((el.querySelector(".r-titel, h3") || {}).textContent || "Analyse") + " ist fertig");
      }
    }
  }
  function erfolg(text) {
    const ziel = document.getElementById("meldungen");
    if (!ziel) return;
    const el = document.createElement("div");
    el.className = "meldung erfolg";
    el.innerHTML = sprite("phageFroh", 2, "hopst") + "<span></span>";
    el.querySelector("span").textContent = text;
    ziel.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  // ------------------------------------------------------------ Sequenz-Band: echte Basen der ersten Sequenz als Pixelzeile
  function erstesRecord(texte) {
    for (const t of texte) {
      if (typeof t !== "string") continue;
      const m = t.match(/^>[^\n]*\n([\s\S]*?)(?=^>|$(?![\s\S]))/m);
      if (m) {
        const seq = m[1].replace(/[^A-Za-z]/g, "").toUpperCase();
        if (seq.length >= 20 && /^[ACGTUN]+$/.test(seq.slice(0, 200))) return { name: (t.match(/^>([^\n]*)/m) || [])[1] || "", seq };
      }
      const roh = t.replace(/\s/g, "").toUpperCase();
      if (roh.length >= 20 && /^[ACGTUN]+$/.test(roh)) return { name: "", seq: roh };
    }
    return null;
  }
  function sequenzBand(el, texte) {
    if (!el) return;
    const r = erstesRecord(texte || []);
    if (!r) { el.hidden = true; return; }
    const n = Math.min(r.seq.length, 240), farbe = { A: "var(--a)", C: "var(--c)", G: "var(--g)", T: "var(--t)", U: "var(--t)" };
    let rects = "";
    for (let i = 0; i < n; i++) {
      const b = r.seq[Math.floor(i * r.seq.length / n)];
      if (farbe[b]) rects += `<rect x="${i}" y="0" width="1" height="1" fill="${farbe[b]}"/>`;
    }
    el.hidden = false;
    trennerMerken(r.seq, r.name.split(" ")[0]);
    const titel = `${r.name.split(" ")[0] || "Erste Sequenz"}: ${r.seq.length.toLocaleString("de-DE")} Basen` + (r.seq.length > n ? `, jede ${(r.seq.length / n).toFixed(1).replace(".", ",")}. Base gezeigt` : "");
    el.innerHTML = `<svg viewBox="0 0 ${n} 1" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg><span class="seq-band-text">${titel.replace(/[<>&]/g, "")}</span>`;
    el.title = titel;
  }

  // ------------------------------------------------------------ Begrüßung nach Tageszeit
  function gruss(name) {
    const h = new Date().getHours();
    const t = h < 5 ? "Gute Nacht" : h < 11 ? "Guten Morgen" : h < 17 ? "Guten Tag" : h < 22 ? "Guten Abend" : "Gute Nacht";
    const nacht = h < 6 || h >= 19;
    return `${sprite(nacht ? "mond" : "sonne", 2, "gruss-pix")}<span>${t}${name ? ", " + String(name).replace(/[<>&"]/g, "") : ""}</span>`;
  }

  // ------------------------------------------------------------ Befehlspalette (Strg+K / ⌘K)
  // quelle() liefert Einträge { titel, sub, art, sprite, a: { a: "...", pid, tid, ... } }. Ausgeführt wird über einen
  // unsichtbaren Knopf mit denselben data-Attributen, also über die normale Klick-Weiche der App.
  let paletteQuelle = null;
  function palette(quelle) {
    paletteQuelle = quelle;
    document.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "k") { ev.preventDefault(); paletteAuf(); }
    });
    document.addEventListener("click", (ev) => { if (ev.target.closest?.("#such-knopf")) paletteAuf(); });
  }
  function ausfuehren(attr) {
    const b = document.createElement("button");
    b.hidden = true;
    for (const [k, v] of Object.entries(attr)) b.dataset[k] = v;
    document.body.appendChild(b);
    b.click();
    b.remove();
  }
  function paletteAuf() {
    if (!paletteQuelle) return;
    let huelle = document.getElementById("palette");
    if (huelle) { huelle.querySelector("input").focus(); return; }
    const alle = paletteQuelle();
    huelle = document.createElement("div");
    huelle.id = "palette";
    huelle.className = "palette-huelle";
    huelle.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Suchen und öffnen">
      <div class="palette-feld">${sprite("lupe", 2)}<input type="text" placeholder="Analyse, Auswertung oder Bereich …" aria-label="Suchen" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
      <div class="palette-liste" role="listbox"></div></div>`;
    document.body.appendChild(huelle);
    const feld = huelle.querySelector("input"), liste = huelle.querySelector(".palette-liste");
    let treffer = [], wahl = 0;
    const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const zeige = () => {
      const woerter = feld.value.toLowerCase().split(/\s+/).filter(Boolean);
      treffer = alle.filter((e) => woerter.every((w) => (e.titel + " " + (e.sub || "") + " " + e.art).toLowerCase().includes(w))).slice(0, 40);
      wahl = Math.min(wahl, Math.max(0, treffer.length - 1));
      liste.innerHTML = treffer.length ? treffer.map((e, i) => `<button class="palette-eintrag ${i === wahl ? "an" : ""}" role="option" aria-selected="${i === wahl}" data-i="${i}">
          <span class="palette-pix">${sprite(e.sprite || "helix", 2)}</span><span class="palette-titel">${esc(e.titel)}${e.sub ? `<small>${esc(e.sub)}</small>` : ""}</span><span class="palette-art">${esc(e.art)}</span></button>`).join("")
        : `<div class="palette-leer">${sprite("phageTraurig", 3)}<span>Nichts gefunden.</span></div>`;
      liste.querySelector(".an")?.scrollIntoView({ block: "nearest" });
    };
    const zu = () => huelle.remove();
    const los = (i) => { const e = treffer[i]; zu(); if (e) ausfuehren(e.a); };
    feld.addEventListener("input", () => { wahl = 0; zeige(); });
    feld.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown") { ev.preventDefault(); wahl = Math.min(treffer.length - 1, wahl + 1); zeige(); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); wahl = Math.max(0, wahl - 1); zeige(); }
      else if (ev.key === "Enter") { ev.preventDefault(); los(wahl); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); zu(); }
    });
    liste.addEventListener("click", (ev) => { const b = ev.target.closest(".palette-eintrag"); if (b) los(Number(b.dataset.i)); });
    huelle.addEventListener("mousedown", (ev) => { if (ev.target === huelle) zu(); });
    zeige();
    feld.focus();
  }

  // ------------------------------------------------------------ Pixel-DNA als Trenner (6 Zellen hoch, Sprossen nach echter Sequenz)
  // Quelle: zuletzt gezeigte Projektsequenz (auch über Neustarts gemerkt), sonst der Anfang der codierenden HBB-Sequenz.
  const HBB = "ATGGTGCATCTGACTCCTGAGGAGAAGTCTGCCGTTACTGCCCTGTGGGGCAAGGTGAACGTGGATGAAGTTGGTGGTGAGGCCCTGGGCAGGCTGCTGGTGGTCTACCCTTGGACCCAGAGGTTCTTTGAGTCCTTTGGGGATCTGTCCACTCCTGATGCTGTTATGGGCAACCCTAAGGTGAAGGCTCATGGCAAGAAAGTGCTCGGTGCCTTTAGTGATGGCCTGGCTCACCTGGACAACCTCAAGGGCACCTTTGCCACACTGAGTGAGCTGCACTGTGACAAGCTGCACGTGGATCCTGAGAACTTCAGG";
  let trennSeq = null, trennName = "";
  try { trennSeq = localStorage.getItem("biolabor-trenner-seq"); trennName = localStorage.getItem("biolabor-trenner-name") || ""; } catch (_) { /* egal */ }
  function trennerMerken(seq, name) {
    if (seq.slice(0, 800) === trennSeq) return;
    trennSeq = seq.slice(0, 800); trennName = name || "";
    try { localStorage.setItem("biolabor-trenner-seq", trennSeq); localStorage.setItem("biolabor-trenner-name", trennName); } catch (_) { /* egal */ }
    document.querySelectorAll(".dna-trenner").forEach((el) => { el.innerHTML = trennerSvg(); el.title = trennerTitel(); });
  }
  const trennerTitel = () => trennSeq ? `Sprossen aus ${trennName || "der Analysesequenz"}` : "Sprossen aus dem Anfang des HBB-Gens";
  function trennerSvg() {
    const seq = (trennSeq || HBB).replace(/[^ACGTU]/g, ""), B = 720, P = 34, F = { A: "var(--a)", C: "var(--c)", G: "var(--g)", T: "var(--t)", U: "var(--t)" };
    let r = "", k = 0;
    for (let x = 0; x < B; x++) {
      const ph = (x / P) * 2 * Math.PI, y1 = Math.round(2.5 + 2.5 * Math.sin(ph)), y2 = 5 - y1, vorne1 = Math.cos(ph) >= 0;
      if (x % 2 === 0 && Math.abs(y1 - y2) >= 2) {                 // Sprosse: eine Base je Spalte, Farbe aus der Sequenz
        const b = seq[k++ % seq.length];
        for (let y = Math.min(y1, y2) + 1; y < Math.max(y1, y2); y++) r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${F[b]}"/>`;
      }
      r += `<rect x="${x}" y="${y1}" width="1" height="1" fill="var(--ink)" opacity="${vorne1 ? 0.7 : 0.2}"/>`;
      if (y2 !== y1) r += `<rect x="${x}" y="${y2}" width="1" height="1" fill="var(--ink)" opacity="${vorne1 ? 0.2 : 0.7}"/>`;
    }
    return `<svg viewBox="0 0 ${B} 6" preserveAspectRatio="xMinYMid slice" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
  }
  const trenner = () => `<div class="dna-trenner" role="separator" title="${trennerTitel()}">${trennerSvg()}</div>`;

  // ------------------------------------------------------------ Reiterleiste für Bereiche (Labore, Literatur) im Stil der Projekte
  // reiter: [{ titel, aktiv, a: {a, ...}, sprite }], rechts: ein Eintrag wie der KI-Koordinator
  function bereichReiter(reiter, rechts) {
    const attr = (a) => Object.entries(a).map(([k, v]) => ` data-${k}="${String(v).replace(/[&<>"]/g, "")}"`).join("");
    const knopf = (r, extra = "") => `<button role="tab" class="reiter-knopf ${extra}" aria-selected="${!!r.aktiv}"${attr(r.a)}>${r.sprite ? sprite(r.sprite, 2) : ""}<span class="r-titel">${String(r.titel).replace(/[&<>]/g, "")}</span></button>`;
    return `<div class="reiterleiste bereich-reiter"><div class="reiter" role="tablist">${reiter.map((r) => knopf(r)).join("")}</div>${rechts ? knopf(rechts, "koord-knopf") : ""}</div>`;
  }

  // beim Laden: Favicon und Pixelbild für das Hineinziehen
  favicon();
  document.documentElement.style.setProperty("--pix-schale", `url("${spriteUrl("schale")}")`);

  return {
    reiterStrich: (leiste) => { reiterStrich(leiste); statusWechsel(leiste, true); },
    statusWechsel,
    trenner,
    bereichReiter,
    zaehle,
    erfolg,
    sequenzBand,
    gruss,
    palette,
    appIcon: () => symbolCanvas(256).toDataURL("image/png"),
    uebergang,
    helixBand: () => '<canvas class="helix-band" role="img" aria-label="DNA-Doppelhelix als Pixelbild, die langsam von rechts nach links läuft"></canvas>',
    starte(container) { container?.querySelectorAll("canvas.helix-band").forEach((c) => { if (!c._laeuft) { c._laeuft = true; helix(c); } }); },
    sprite,
    kategorie: (k, px = 2) => sprite(KATEGORIE[k] || "helix", px, "kat"),
    kategorieName: (k) => KATEGORIE[k] || "helix",
    alle: () => Object.keys(SPRITES),
  };
})();
