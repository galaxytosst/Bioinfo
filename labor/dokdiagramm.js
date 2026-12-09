/* BioLabor – Diagramme im Dokument-Editor (Projekte).
 * Eigenes SVG ohne Bibliothek: Balken (gruppiert), Linie, Punkte (Streudiagramm, optional mit Regressionsgerade) und Kreis.
 * Daten als kleine Tabelle (erste Zeile Spaltennamen, erste Spalte Beschriftung bzw. x-Wert; Trennzeichen Tab, ; oder |).
 * Gespeichert als <figure class="ar-diagramm" data-diag="{json}"> mit fertigem SVG, damit Export und PDF es ohne Skript zeigen.
 * Interaktiv im Editor: Hover zeigt Werte (data-tipp), Klick auf die Legende blendet eine Reihe aus, Doppelklick öffnet den Dialog. */
"use strict";
window.DokDiagrammModul = function (c) {
  const { esc, dialog, dialogZu } = c;
  const FARBEN = ["#257de0", "#f47230", "#00b894", "#f2a600", "#8e5bd6", "#e0457b", "#5f6b7a"];
  const ARTEN = [["balken", "Balken"], ["linie", "Linie"], ["punkte", "Punkte (x/y)"], ["kreis", "Kreis"]];
  const zahl = (x) => (x == null || !isFinite(x) ? "–" : Number(x).toLocaleString("de-DE", { maximumFractionDigits: Math.abs(x) >= 100 ? 1 : 3 }));
  const lies = (t) => { const s = String(t ?? "").trim().replace(/\s/g, ""); if (!s) return null; const v = parseFloat(s.includes(",") && !s.includes(".") ? s.replace(",", ".") : s.replace(/,/g, "")); return isFinite(v) ? v : null; };

  // ------------------------------------------------------------ Daten
  function zerlegen(text) {
    const zeilen = String(text || "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
    if (!zeilen.length) return { kopf: [], reihen: [] };
    const trenn = zeilen[0].includes("\t") ? "\t" : zeilen[0].includes(";") ? ";" : zeilen[0].includes("|") ? "|" : /\s{2,}/.test(zeilen[0]) ? /\s{2,}/ : ",";
    const zellen = zeilen.map((z) => z.split(trenn).map((x) => x.trim()));
    let kopf = zellen[0], rest = zellen.slice(1);
    if (kopf.slice(1).every((x) => lies(x) !== null) && kopf.length > 1) { kopf = ["", ...kopf.slice(1).map((_, i) => `Reihe ${i + 1}`)]; rest = zellen; }
    return { kopf, reihen: rest.map((r) => ({ name: r[0] ?? "", x: lies(r[0]), werte: kopf.slice(1).map((_, i) => lies(r[i + 1])) })) };
  }
  function ticks(min, max, n = 5) {
    if (min === max) { min -= 1; max += 1; }
    const roh = (max - min) / n, p = Math.pow(10, Math.floor(Math.log10(roh))), s = [1, 2, 2.5, 5, 10].map((f) => f * p).find((f) => f >= roh) || roh;
    const a = Math.floor(min / s) * s, b = Math.ceil(max / s) * s, t = [];
    for (let v = a; v <= b + s / 2; v += s) t.push(+v.toFixed(10));
    return t;
  }
  function regression(P) {
    const n = P.length; if (n < 2) return null;
    const mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n;
    const sxx = P.reduce((s, p) => s + (p[0] - mx) ** 2, 0), sxy = P.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), syy = P.reduce((s, p) => s + (p[1] - my) ** 2, 0);
    if (!sxx) return null;
    const m = sxy / sxx, b = my - m * mx;
    return { m, b, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
  }

  // ------------------------------------------------------------ Zeichnen
  function svg(cfg, aus = []) {
    const { kopf, reihen } = zerlegen(cfg.daten);
    const namen = kopf.slice(1);
    const W = 600, H = cfg.art === "kreis" ? 300 : 320;
    const sichtbar = namen.map((_, i) => !aus.includes(i));
    const txt = (x, y, inhalt, { s = 11, a = "middle", f = "#46464a", extra = "" } = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${s}" text-anchor="${a}" fill="${f}" ${extra}>${esc(inhalt)}</text>`;
    let innen = "";
    const legende = namen.length > 1 || cfg.art === "kreis";
    if (!reihen.length || !namen.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 120" width="${W}" height="120" font-family="Arial, Helvetica, sans-serif">${txt(W / 2, 64, "Keine Daten", { s: 14 })}</svg>`;

    if (cfg.art === "kreis") {
      const werte = reihen.map((r) => Math.max(0, r.werte[0] || 0)), summe = werte.reduce((s, v) => s + v, 0) || 1;
      const cx = 170, cy = H / 2, r = 120;
      let w0 = -Math.PI / 2;
      reihen.forEach((rr, i) => {
        const anteil = werte[i] / summe, w1 = w0 + anteil * 2 * Math.PI, gross = anteil > 0.5 ? 1 : 0;
        const p0 = [cx + r * Math.cos(w0), cy + r * Math.sin(w0)], p1 = [cx + r * Math.cos(w1), cy + r * Math.sin(w1)];
        const tipp = `${rr.name}: ${zahl(werte[i])} (${zahl(anteil * 100)} %)`;
        const pfad = anteil >= 0.9999 ? `<circle cx="${cx}" cy="${cy}" r="${r}"` : `<path d="M${cx},${cy} L${p0[0].toFixed(1)},${p0[1].toFixed(1)} A${r},${r} 0 ${gross} 1 ${p1[0].toFixed(1)},${p1[1].toFixed(1)} Z"`;
        innen += `${pfad} fill="${FARBEN[i % FARBEN.length]}" stroke="#fff" stroke-width="1.5" class="dd-teil" data-tipp="${esc(tipp)}"><title>${esc(tipp)}</title>${anteil >= 0.9999 ? "</circle>" : "</path>"}`;
        if (anteil > 0.06) { const wm = (w0 + w1) / 2; innen += txt(cx + r * 0.62 * Math.cos(wm), cy + r * 0.62 * Math.sin(wm) + 4, `${zahl(anteil * 100)} %`, { s: 11, f: "#fff", extra: 'font-weight="600" pointer-events="none"' }); }
        w0 = w1;
      });
      reihen.forEach((rr, i) => { const y = 40 + i * 22; innen += `<rect x="330" y="${y - 10}" width="12" height="12" rx="2" fill="${FARBEN[i % FARBEN.length]}"/>` + txt(350, y, `${rr.name} (${zahl(werte[i])})`, { a: "start", s: 12, f: "#1b1b1d" }); });
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Helvetica, sans-serif">${innen}</svg>`;
    }

    const xy = cfg.art === "punkte" || (cfg.art === "linie" && reihen.every((r) => r.x !== null));
    const L = 62, R = 16, O = legende ? 34 : 14, U = 48 + (cfg.xAchse ? 16 : 0);
    const bw = W - L - R, bh = H - O - U;
    const alle = reihen.flatMap((r) => r.werte.filter((v, i) => v !== null && sichtbar[i]));
    let ymin = Math.min(0, ...alle), ymax = Math.max(...alle, 0);
    if (cfg.art !== "balken" && alle.length && Math.min(...alle) > 0 && Math.min(...alle) > (ymax - Math.min(...alle)) * 0.8) ymin = Math.min(...alle);
    const yt = ticks(ymin, ymax || 1); ymin = yt[0]; ymax = yt[yt.length - 1];
    const Y = (v) => O + bh - ((v - ymin) / (ymax - ymin || 1)) * bh;
    let X, xt = null;
    if (xy) {
      const xs = reihen.map((r) => r.x).filter((v) => v !== null);
      xt = ticks(Math.min(...xs), Math.max(...xs)); const x0 = xt[0], x1 = xt[xt.length - 1];
      X = (v) => L + ((v - x0) / (x1 - x0 || 1)) * bw;
    }
    // Raster und Achsen
    yt.forEach((v) => { innen += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#e4e2dd" stroke-width="1"/>` + txt(L - 8, Y(v) + 4, zahl(v), { a: "end" }); });
    innen += `<line x1="${L}" x2="${L}" y1="${O}" y2="${O + bh}" stroke="#8a8a8e"/><line x1="${L}" x2="${W - R}" y1="${Y(Math.max(ymin, 0)).toFixed(1)}" y2="${Y(Math.max(ymin, 0)).toFixed(1)}" stroke="#8a8a8e"/>`;
    if (xy) xt.forEach((v) => { innen += `<line x1="${X(v).toFixed(1)}" x2="${X(v).toFixed(1)}" y1="${O + bh}" y2="${O + bh + 4}" stroke="#8a8a8e"/>` + txt(X(v), O + bh + 18, zahl(v)); });
    if (cfg.yAchse) innen += txt(16, O + bh / 2, cfg.yAchse, { s: 12, f: "#1b1b1d", extra: `transform="rotate(-90 16 ${(O + bh / 2).toFixed(1)})"` });
    if (cfg.xAchse) innen += txt(L + bw / 2, H - 10, cfg.xAchse, { s: 12, f: "#1b1b1d" });

    const nGrp = reihen.length, nSer = namen.filter((_, i) => sichtbar[i]).length || 1;
    if (cfg.art === "balken" || !xy) {
      const grp = bw / nGrp;
      reihen.forEach((r, g) => {
        const mitte = L + grp * (g + 0.5);
        const kurz = r.name.length > Math.max(4, Math.floor(grp / 6.5)) ? r.name.slice(0, Math.max(3, Math.floor(grp / 6.5)) - 1) + "…" : r.name;
        innen += `<text x="${mitte.toFixed(1)}" y="${(O + bh + 18).toFixed(1)}" font-size="11" text-anchor="middle" fill="#46464a">${esc(kurz)}<title>${esc(r.name)}</title></text>`;
      });
    }
    if (cfg.art === "balken") {
      const grp = bw / nGrp, breite = Math.min(48, (grp * 0.78) / nSer);
      reihen.forEach((r, g) => {
        let k = 0;
        r.werte.forEach((v, s) => {
          if (!sichtbar[s] || v === null) { if (sichtbar[s]) k++; return; }
          const x = L + grp * (g + 0.5) - (breite * nSer) / 2 + k * breite, y0 = Y(Math.max(ymin, 0)), y1 = Y(v);
          const tipp = `${r.name}${namen.length > 1 ? " · " + namen[s] : ""}: ${zahl(v)}`;
          innen += `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${(breite - 2).toFixed(1)}" height="${Math.abs(y1 - y0).toFixed(1)}" rx="2" fill="${FARBEN[s % FARBEN.length]}" class="dd-teil" data-tipp="${esc(tipp)}"><title>${esc(tipp)}</title></rect>`;
          if (cfg.werte) innen += txt(x + breite / 2 - 1, Math.min(y0, y1) - 4, zahl(v), { s: 10 });
          k++;
        });
      });
    } else {
      namen.forEach((n, s) => {
        if (!sichtbar[s]) return;
        const f = FARBEN[s % FARBEN.length];
        const P = reihen.map((r, g) => [xy ? r.x : g, r.werte[s], r.name]).filter((p) => p[1] !== null && p[0] !== null);
        const px = (p) => (xy ? X(p[0]) : L + (bw / nGrp) * (p[0] + 0.5));
        if (cfg.art === "linie" && P.length > 1) innen += `<polyline points="${P.map((p) => `${px(p).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")}" fill="none" stroke="${f}" stroke-width="2.2" stroke-linejoin="round"/>`;
        if (cfg.trend && xy) {
          const rg = regression(P.map((p) => [p[0], p[1]]));
          if (rg) { const a = xt[0], b = xt[xt.length - 1];
            innen += `<line x1="${X(a).toFixed(1)}" y1="${Y(rg.m * a + rg.b).toFixed(1)}" x2="${X(b).toFixed(1)}" y2="${Y(rg.m * b + rg.b).toFixed(1)}" stroke="${f}" stroke-width="1.4" stroke-dasharray="6 4" opacity=".85" clip-path="url(#dd-flaeche)"/>`;
            innen += txt(W - R - 4, O + 14 + s * 15, `${namen.length > 1 ? n + ": " : ""}y = ${zahl(rg.m)}·x ${rg.b < 0 ? "−" : "+"} ${zahl(Math.abs(rg.b))}   R² = ${zahl(rg.r2)}`, { a: "end", s: 11, f }); }
        }
        P.forEach((p) => {
          const tipp = `${xy ? `x = ${zahl(p[0])}` : p[2]}${namen.length > 1 ? " · " + n : ""}: ${zahl(p[1])}`;
          innen += `<circle cx="${px(p).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="${cfg.art === "punkte" ? 4.5 : 3.6}" fill="${f}" stroke="#fff" stroke-width="1.2" class="dd-teil" data-tipp="${esc(tipp)}"><title>${esc(tipp)}</title></circle>`;
          if (cfg.werte) innen += txt(px(p), Y(p[1]) - 8, zahl(p[1]), { s: 10 });
        });
      });
    }
    if (legende) {
      let x = L;
      namen.forEach((n, s) => {
        innen += `<g class="dd-leg" data-reihe="${s}" opacity="${sichtbar[s] ? 1 : 0.35}" style="cursor:pointer"><rect x="${x}" y="8" width="12" height="12" rx="2" fill="${FARBEN[s % FARBEN.length]}"/>${txt(x + 17, 18, n, { a: "start", s: 12, f: "#1b1b1d" })}<title>Klick blendet die Reihe ein oder aus</title></g>`;
        x += 30 + n.length * 7;
      });
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Helvetica, sans-serif"><defs><clipPath id="dd-flaeche"><rect x="${L}" y="${O}" width="${bw}" height="${bh}"/></clipPath></defs>${innen}</svg>`;
  }

  function element(cfg) {
    return `<figure class="ar-diagramm" contenteditable="false" data-diag="${esc(JSON.stringify(cfg))}" style="width:${cfg.breite || 100}%">${svg(cfg)}
      <figcaption><span class="ar-abb-nr"></span>${esc(cfg.titel || "Diagramm")}</figcaption></figure>`;
  }
  function lesen(fig) { try { return JSON.parse(fig.dataset.diag); } catch (_) { return null; } }
  function neuZeichnen(fig, aus) {
    const cfg = lesen(fig); if (!cfg) return;
    const alt = fig.querySelector("svg");
    const neu = new DOMParser().parseFromString(svg(cfg, aus), "image/svg+xml").documentElement;
    if (alt) alt.replaceWith(document.importNode(neu, true));
  }

  const BEISPIEL = "Probe;Kontrolle;Behandelt\nTag 1;0,42;0,45\nTag 2;0,61;0,88\nTag 3;0,79;1,35\nTag 4;0,95;1,72";
  function bearbeiten(vorher = {}) {
    const st = { art: "balken", titel: "", xAchse: "", yAchse: "", daten: BEISPIEL, trend: false, werte: false, breite: 100, ...vorher };
    const ende = dialog(`<h2>${vorher.daten ? "Diagramm bearbeiten" : "Diagramm einfügen"}</h2>
      <div class="dd-dialog">
        <div class="ar-ki-reiter fm-art" role="tablist">${ARTEN.map(([k, n]) => `<button type="button" role="tab" data-dd="art" data-art="${k}" aria-selected="${st.art === k}">${n}</button>`).join("")}</div>
        <div class="dd-raster">
          <div class="dd-links">
            <label class="zeile klein">Titel (Bildunterschrift)<input class="feld" data-dd="titel" value="${esc(st.titel)}" placeholder="z. B. Wachstum der Kultur"></label>
            <div class="dd-zwei"><label class="zeile klein">x-Achse<input class="feld" data-dd="xAchse" value="${esc(st.xAchse)}" placeholder="Zeit (h)"></label>
              <label class="zeile klein">y-Achse<input class="feld" data-dd="yAchse" value="${esc(st.yAchse)}" placeholder="OD₆₀₀"></label></div>
            <label class="zeile klein">Daten: erste Zeile Spaltennamen, dann eine Zeile je Punkt (Trennzeichen ; oder Tab, aus Excel einfügbar)
              <textarea class="feld mono" data-dd="daten" rows="8" spellcheck="false">${esc(st.daten)}</textarea></label>
            <div class="chips" style="padding:0">
              <label class="schalter klein"><input type="checkbox" data-dd="werte" ${st.werte ? "checked" : ""}> Werte anzeigen</label>
              <label class="schalter klein"><input type="checkbox" data-dd="trend" ${st.trend ? "checked" : ""}> Regressionsgerade (x/y)</label>
              <label class="klein">Breite <select class="feld ar-klein" data-dd="breite">${[50, 70, 85, 100].map((b) => `<option value="${b}" ${+st.breite === b ? "selected" : ""}>${b} %</option>`).join("")}</select></label></div>
            <p class="klein leise dd-hinweis"></p>
          </div>
          <div class="dd-vorschau" aria-live="polite"></div>
        </div>
      </div>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button>
        <button class="knopf haupt" type="button" data-dd="ok">${vorher.daten ? "Übernehmen" : "Einfügen"}</button></div>`);
    const d = document.querySelector("#dialog .dialog");
    d.classList.add("breit");
    const zeigen = () => {
      d.querySelectorAll('[data-dd="art"]').forEach((x) => x.setAttribute("aria-selected", String(x.dataset.art === st.art)));
      d.querySelector(".dd-vorschau").innerHTML = svg(st);
      const z = zerlegen(st.daten);
      const leer = z.reihen.filter((r) => r.werte.every((v) => v === null)).length;
      d.querySelector(".dd-hinweis").textContent = `${z.reihen.length} Zeilen, ${Math.max(0, z.kopf.length - 1)} Reihe(n)` +
        (leer ? ` · ${leer} Zeile(n) ohne Zahl` : "") + (st.art === "punkte" && z.reihen.some((r) => r.x === null) ? " · Für x/y muss die erste Spalte Zahlen enthalten." : "") +
        (st.art === "kreis" ? " · Kreis nutzt nur die erste Wertespalte." : "");
    };
    d.addEventListener("input", (ev) => { const k = ev.target.dataset.dd; if (!k || k === "art") return; st[k] = ev.target.type === "checkbox" ? ev.target.checked : ev.target.value; if (k === "breite") st.breite = +st.breite; zeigen(); });
    d.addEventListener("change", (ev) => { const k = ev.target.dataset.dd; if (k === "breite") { st.breite = +ev.target.value; zeigen(); } });
    d.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-dd]"); if (!b) return;
      if (b.dataset.dd === "art") { st.art = b.dataset.art; zeigen(); }
      if (b.dataset.dd === "ok") dialogZu({ ...st });
    });
    zeigen();
    return ende;
  }

  /* Interaktion im Editor: Tooltip, Legende. */
  function binden(wurzel) {
    let tipp = document.querySelector(".dd-tipp");
    if (!tipp) { tipp = Object.assign(document.createElement("div"), { className: "dd-tipp" }); tipp.hidden = true; document.body.append(tipp); }
    wurzel.addEventListener("mousemove", (ev) => {
      const t = ev.target.closest?.(".ar-diagramm .dd-teil");
      if (!t) { tipp.hidden = true; return; }
      tipp.textContent = t.dataset.tipp; tipp.hidden = false;
      tipp.style.left = ev.clientX + 14 + "px"; tipp.style.top = ev.clientY + 12 + "px";
    });
    wurzel.addEventListener("mouseleave", () => { tipp.hidden = true; });
    wurzel.addEventListener("click", (ev) => {
      const g = ev.target.closest?.(".ar-diagramm .dd-leg"); if (!g) return;
      const fig = g.closest(".ar-diagramm"), s = +g.dataset.reihe;
      const aus = (fig._aus = fig._aus || []);
      const i = aus.indexOf(s); if (i >= 0) aus.splice(i, 1); else aus.push(s);
      neuZeichnen(fig, aus);
    });
  }

  return { bearbeiten, element, svg, lesen, neuZeichnen, binden, zerlegen, regression };
};
