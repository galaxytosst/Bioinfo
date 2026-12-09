/* BioLabor – Formeln und chemische Gleichungen für den Dokumenten-Editor (Projekte).
 * Satz: Temml (LaTeX → MathML, MIT) mit mhchem für \ce{…}; beides liegt in vendor/temml und wird nicht aus dem Netz geladen.
 * Dazu eine eigene Prüfung, ob eine Reaktionsgleichung ausgeglichen ist (Atome und Ladung), und ein Vorschlag für Koeffizienten
 * über den Nullraum der Stoffmatrix (exakte Bruchrechnung). */
"use strict";
window.FormelModul = function (c) {
  const { esc, dialog, dialogZu, KI, meldung } = c;

  // ================================================================ Satz
  const da = () => typeof window.temml?.renderToString === "function";
  function satz(tex, { block = false, chemie = false } = {}) {
    const quelle = chemie ? `\\ce{${tex}}` : tex;
    if (!da()) return `<code>${esc(quelle)}</code>`;
    try {
      return window.temml.renderToString(quelle, { displayMode: block, throwOnError: true, annotate: true });
    } catch (f) {
      return `<span class="fm-fehler" title="${esc(f.message)}">${esc(quelle)}</span>`;
    }
  }
  function fehlerVon(tex, chemie) {
    if (!da()) return "Der Formelsatz ist nicht geladen.";
    try { window.temml.renderToString(chemie ? `\\ce{${tex}}` : tex, { throwOnError: true }); return ""; } catch (f) { return String(f.message || f).replace(/^Temml parse error:\s*/i, ""); }
  }

  /* HTML eines Formel-Elements im Dokument */
  function element({ tex, art, block }) {
    const chemie = art === "chemie";
    const attr = `contenteditable="false" data-tex="${esc(tex)}" data-art="${chemie ? "chemie" : "mathe"}"`;
    if (block) return `<div class="ar-formel-block" ${attr}><span class="ar-formel-inhalt">${satz(tex, { block: true, chemie })}</span><span class="ar-formel-nr"></span></div>`;
    return `<span class="ar-formel" ${attr}>${satz(tex, { chemie })}</span>`;
  }
  /* Alle Formeln in einem Bereich aus ihrem Quelltext neu setzen (nach dem Laden). */
  function neuSetzen(wurzel) {
    wurzel.querySelectorAll(".ar-formel,.ar-formel-block").forEach((el) => {
      const block = el.classList.contains("ar-formel-block");
      const html = satz(el.dataset.tex || "", { block, chemie: el.dataset.art === "chemie" });
      if (block) { const i = el.querySelector(".ar-formel-inhalt"); if (i) i.innerHTML = html; } else el.innerHTML = html;
      el.contentEditable = "false";
    });
  }
  /* Formeln für die KI als lesbaren Quelltext. */
  const alsText = (el) => (el.dataset.art === "chemie" ? ` [Reaktion: ${el.dataset.tex}] ` : ` $${el.dataset.tex}$ `);

  // ================================================================ Reaktionsgleichungen prüfen und ausgleichen
  const PFEIL = /\s*(<=>>|<<=>|<=>|<->|<-->|->|<-|→|⇌|⇄|=)(\[[^\]]*\])*(\[[^\]]*\])?\s*/;

  const ELEMENTE = new Set(("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe " +
    "Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr D T").split(" "));
  /* Eine Formel wie Ca3(PO4)2, CuSO4*5H2O, [Fe(CN)6]^3-, SO4^2-, Na+, e- in Elemente und Ladung zerlegen. */
  function teilchen(roh) {
    let s = roh.trim().replace(/\s+(\^|v)$/, "").replace(/\((aq|s|l|g|sol|ads)\)$/i, "").trim();
    let ladung = 0;
    const lad = s.match(/\^\{?(\d*)([+-])\}?$/) || s.match(/([+-])$/) && [null, "", s.slice(-1)];
    if (lad) {
      ladung = (lad[1] ? parseInt(lad[1], 10) : 1) * (lad[2] === "+" ? 1 : -1);
      s = s.replace(/\^\{?\d*[+-]\}?$|[+-]$/, "");
    }
    if (s === "e") return { elemente: {}, ladung };
    const elemente = {};
    const teile = s.split(/[*·.]/);
    for (const teil of teile) {
      const m = teil.match(/^(\d+)(.*)$/);
      const faktor = m && /[A-Z([]/.test(m[2][0] || "") ? parseInt(m[1], 10) : 1;
      const rest = m && faktor > 1 ? m[2] : teil;
      const stapel = [{}];
      let i = 0;
      while (i < rest.length) {
        const ch = rest[i];
        if (ch === "(" || ch === "[") { stapel.push({}); i++; continue; }
        if (ch === ")" || ch === "]") {
          i++;
          const z = rest.slice(i).match(/^_?\{?(\d+)\}?/);
          const n = z ? parseInt(z[1], 10) : 1;
          if (z) i += z[0].length;
          const innen = stapel.pop();
          if (!stapel.length) throw new Error(`Klammern passen nicht in „${roh}“`);
          for (const [e, k] of Object.entries(innen)) stapel.at(-1)[e] = (stapel.at(-1)[e] || 0) + k * n;
          continue;
        }
        const el = rest.slice(i).match(/^([A-Z][a-z]?)_?\{?(\d*)\}?/);
        if (!el) throw new Error(`„${rest.slice(i)}“ in „${roh}“ ist kein Elementsymbol`);
        if (!ELEMENTE.has(el[1])) throw new Error(`„${roh}“ ist keine Summenformel (${el[1]} ist kein Element). Abkürzungen wie ATP kann die App nicht bilanzieren.`);
        i += el[0].length;
        stapel.at(-1)[el[1]] = (stapel.at(-1)[el[1]] || 0) + (el[2] ? parseInt(el[2], 10) : 1);
      }
      if (stapel.length !== 1) throw new Error(`Klammern passen nicht in „${roh}“`);
      for (const [e, k] of Object.entries(stapel[0])) elemente[e] = (elemente[e] || 0) + k * faktor;
    }
    return { elemente, ladung };
  }

  function seite(text) {
    return text.split(/\s+\+\s+/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const m = x.match(/^(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(?=[A-Z(\[e])/);
      let koeff = 1, formel = x;
      if (m) { koeff = m[1].includes("/") ? Number(m[1].split("/")[0]) / Number(m[1].split("/")[1]) : parseFloat(m[1].replace(",", ".")); formel = x.slice(m[0].length); }
      return { koeff, formel, ...teilchen(formel) };
    });
  }

  function zerlegen(gleichung) {
    const g = String(gleichung).replace(/\$/g, "").trim();
    const m = g.match(PFEIL);
    if (!m) return { fehler: "Kein Reaktionspfeil gefunden (-> oder <=>)." };
    const links = g.slice(0, m.index), rechts = g.slice(m.index + m[0].length);
    return { links: seite(links), rechts: seite(rechts), pfeil: m[0].trim() };
  }

  /* Prüft Atom- und Ladungsbilanz. */
  function bilanz(gleichung) {
    let z;
    try { z = zerlegen(gleichung); } catch (f) { return { fehler: f.message }; }
    if (z.fehler) return z;
    if (!z.links.length || !z.rechts.length) return { fehler: "Eine Seite der Gleichung ist leer." };
    const summe = (liste) => {
      const e = {}; let q = 0;
      for (const t of liste) { for (const [el, n] of Object.entries(t.elemente)) e[el] = (e[el] || 0) + n * t.koeff; q += t.ladung * t.koeff; }
      return { e, q };
    };
    const L = summe(z.links), R = summe(z.rechts);
    const alle = [...new Set([...Object.keys(L.e), ...Object.keys(R.e)])].sort();
    const zeilen = alle.map((el) => ({ el, links: +(L.e[el] || 0).toFixed(6), rechts: +(R.e[el] || 0).toFixed(6) }));
    const ok = zeilen.every((r) => Math.abs(r.links - r.rechts) < 1e-9) && Math.abs(L.q - R.q) < 1e-9;
    return { ok, zeilen, ladung: [+L.q.toFixed(6), +R.q.toFixed(6)], z };
  }

  // exakte Brüche
  const ggT = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
  const bruch = (z, n = 1) => { if (n < 0) { z = -z; n = -n; } const g = ggT(z, n); return [z / g, n / g]; };
  const mal = (a, b) => bruch(a[0] * b[0], a[1] * b[1]);
  const minus = (a, b) => bruch(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
  const durch = (a, b) => bruch(a[0] * b[1], a[1] * b[0]);

  /* Kleinste ganzzahlige Koeffizienten; null, wenn es keine eindeutige Lösung gibt. */
  function ausgleichen(gleichung) {
    const b = bilanz(gleichung);
    if (b.fehler) return { fehler: b.fehler };
    const { links, rechts } = b.z;
    const stoffe = [...links, ...rechts];
    const zeilenNamen = [...new Set(stoffe.flatMap((t) => Object.keys(t.elemente)))];
    const M = zeilenNamen.map((el) => stoffe.map((t, j) => bruch((t.elemente[el] || 0) * (j < links.length ? 1 : -1))));
    if (stoffe.some((t) => t.ladung)) M.push(stoffe.map((t, j) => bruch(t.ladung * (j < links.length ? 1 : -1))));
    // reduzierte Stufenform
    const n = stoffe.length, piv = [];
    let r = 0;
    for (let s = 0; s < n && r < M.length; s++) {
      const p = M.findIndex((zeile, i) => i >= r && zeile[s][0] !== 0);
      if (p < 0) continue;
      [M[r], M[p]] = [M[p], M[r]];
      const pv = M[r][s];
      M[r] = M[r].map((x) => durch(x, pv));
      for (let i = 0; i < M.length; i++) if (i !== r && M[i][s][0] !== 0) { const f = M[i][s]; M[i] = M[i].map((x, k) => minus(x, mal(f, M[r][k]))); }
      piv.push(s); r++;
    }
    const frei = [...Array(n).keys()].filter((s) => !piv.includes(s));
    if (frei.length !== 1) return { fehler: frei.length ? "Die Gleichung lässt sich nicht eindeutig ausgleichen (mehrere unabhängige Reaktionen)." : "Für diese Stoffe gibt es keine ausgeglichene Gleichung. Fehlt ein Stoff?" };
    const f = frei[0];
    const x = Array(n).fill(null).map(() => bruch(0));
    x[f] = bruch(1);
    piv.forEach((s, i) => { x[s] = bruch(-M[i][f][0], M[i][f][1]); });
    const kgV = x.reduce((a, q) => (a * q[1]) / ggT(a, q[1]), 1);
    let ganz = x.map((q) => (q[0] * kgV) / q[1]);
    if (ganz.every((v) => v <= 0)) ganz = ganz.map((v) => -v);
    if (ganz.some((v) => v <= 0)) return { fehler: "Kein Ausgleich mit positiven Koeffizienten möglich. Steht ein Stoff auf der falschen Seite?" };
    const g = ganz.reduce((a, v) => ggT(a, v));
    ganz = ganz.map((v) => v / g);
    const text = (liste, off) => liste.map((t, i) => `${ganz[off + i] === 1 ? "" : ganz[off + i] + " "}${t.formel}`).join(" + ");
    return { koeff: ganz, gleichung: `${text(links, 0)} ${b.z.pfeil} ${text(rechts, links.length)}` };
  }

  function bilanzHtml(tex) {
    if (!PFEIL.test(tex)) return '<p class="leise klein">Mit Reaktionspfeil (-> oder <=>) prüft die App, ob Atome und Ladung ausgeglichen sind.</p>';
    const b = bilanz(tex);
    if (b.fehler) return `<p class="klein fm-warn">${esc(b.fehler)}</p>`;
    const tab = `<table class="rechner-tab fm-bilanz"><thead><tr><th></th><th>links</th><th>rechts</th></tr></thead><tbody>${b.zeilen.map((r) =>
      `<tr class="${Math.abs(r.links - r.rechts) < 1e-9 ? "" : "fm-falsch"}"><th>${esc(r.el)}</th><td>${r.links}</td><td>${r.rechts}</td></tr>`).join("")}
      ${b.ladung[0] || b.ladung[1] ? `<tr class="${b.ladung[0] === b.ladung[1] ? "" : "fm-falsch"}"><th>Ladung</th><td>${b.ladung[0]}</td><td>${b.ladung[1]}</td></tr>` : ""}</tbody></table>`;
    if (b.ok) return `<p class="klein fm-gut">✓ Ausgeglichen: Atome und Ladung stimmen.</p><details class="klein"><summary>Bilanz</summary>${tab}</details>`;
    return `<p class="klein fm-warn">Nicht ausgeglichen.</p>${tab}<button type="button" class="knopf mini" data-fm="ausgleichen">Koeffizienten vorschlagen</button>`;
  }

  // ================================================================ Dialog
  const MATHE = [["\\frac{a}{b}", "a/b"], ["x^{2}", "x²"], ["x_{i}", "xᵢ"], ["\\sqrt{x}", "√"], ["\\sum_{i=1}^{n}", "Σ"], ["\\int_{a}^{b}", "∫"],
    ["\\pm", "±"], ["\\cdot", "·"], ["\\approx", "≈"], ["\\leq", "≤"], ["\\geq", "≥"], ["\\infty", "∞"], ["\\Delta", "Δ"], ["\\alpha", "α"],
    ["\\beta", "β"], ["\\mu", "μ"], ["\\lambda", "λ"], ["\\sigma", "σ"], ["\\pi", "π"], ["\\overline{x}", "x̄"], ["\\log_{10}", "log₁₀"], ["\\ln", "ln"],
    ["\\mathrm{}", "Text"], ["\\left( \\right)", "( )"]];
  const MATHE_VORLAGEN = [["Michaelis-Menten", "v = \\frac{V_{\\max}\\,[S]}{K_M + [S]}"], ["Henderson-Hasselbalch", "\\mathrm{pH} = \\mathrm{p}K_a + \\log_{10}\\frac{[\\mathrm{A^-}]}{[\\mathrm{HA}]}"],
    ["Lambert-Beer", "A = \\varepsilon \\cdot c \\cdot d"], ["Mittelwert", "\\overline{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i"],
    ["Standardabweichung", "s = \\sqrt{\\frac{1}{n-1}\\sum_{i=1}^{n}(x_i-\\overline{x})^2}"], ["Wachstum", "N(t) = N_0 \\cdot 2^{t/t_d}"],
    ["Gibbs-Energie", "\\Delta G = \\Delta G^{\\circ\\prime} + RT\\ln Q"]];
  const CHEMIE = [["->", "→"], ["<=>", "⇌"], ["->[\\Delta]", "→ mit Δ"], ["->[{Enzym}]", "→ mit Text"], [" ^", "↑ Gas"], [" v", "↓ Niederschlag"],
    ["(aq)", "(aq)"], ["(s)", "(s)"], ["(l)", "(l)"], ["(g)", "(g)"], ["^2+", "²⁺"], ["^-", "⁻"], ["e-", "e⁻"], ["*5H2O", "· Hydrat"], ["H+", "H⁺"], ["OH-", "OH⁻"]];
  const CHEMIE_VORLAGEN = [["Knallgas", "2 H2 + O2 -> 2 H2O"], ["Fotosynthese", "6 CO2 + 6 H2O -> C6H12O6 + 6 O2"],
    ["Zellatmung", "C6H12O6 + 6 O2 -> 6 CO2 + 6 H2O"], ["ATP-Hydrolyse", "ATP + H2O -> ADP + P_i"],
    ["Neutralisation", "H3O+ + OH- -> 2 H2O"], ["Puffer (Acetat)", "CH3COOH + H2O <=> CH3COO- + H3O+"], ["Fällung", "Ag+ + Cl- -> AgCl v"]];

  function bearbeiten(vorher = {}) {
    const art = vorher.art === "chemie" ? "chemie" : "mathe";
    const st = { art, tex: vorher.tex || "", block: !!vorher.block };
    const knoepfe = (liste) => liste.map(([code, name]) => `<button type="button" class="chip" data-fm="einf" data-code="${esc(code)}" title="${esc(code)}">${esc(name)}</button>`).join("");
    const vorlagen = (liste) => liste.map(([name, code]) => `<option value="${esc(code)}">${esc(name)}</option>`).join("");
    const ende = dialog(`<h2>${vorher.tex ? "Formel bearbeiten" : "Formel einfügen"}</h2>
      <div class="fm-dialog">
        <div class="ar-ki-reiter fm-art" role="tablist">
          <button type="button" role="tab" data-fm="art" data-art="mathe" aria-selected="${art === "mathe"}">∑ Mathematische Formel</button>
          <button type="button" role="tab" data-fm="art" data-art="chemie" aria-selected="${art === "chemie"}">⇌ Chemische Gleichung</button></div>
        <div class="chips fm-knoepfe" data-teil="mathe" ${art === "mathe" ? "" : "hidden"}>${knoepfe(MATHE)}</div>
        <div class="chips fm-knoepfe" data-teil="chemie" ${art === "chemie" ? "" : "hidden"}>${knoepfe(CHEMIE)}</div>
        <label class="zeile klein">Vorlage <select class="feld" data-fm="vorlage"><option value="">– wählen –</option>
          <optgroup label="Mathe" data-teil="mathe">${vorlagen(MATHE_VORLAGEN)}</optgroup><optgroup label="Chemie" data-teil="chemie">${vorlagen(CHEMIE_VORLAGEN)}</optgroup></select></label>
        <label class="zeile"><span class="fm-hilfe klein leise"></span>
          <textarea class="feld mono fm-quelle" rows="3" spellcheck="false" autocomplete="off" aria-label="Quelltext der Formel">${esc(st.tex)}</textarea></label>
        ${KI.kann() ? `<div class="fm-ki"><input class="feld" data-fm="beschreibung" placeholder="oder beschreiben, z. B. „Michaelis-Menten mit Hemmstoff“" aria-label="Formel beschreiben">
          <button type="button" class="knopf mini" data-fm="ki">KI schreibt</button></div>` : ""}
        <div class="fm-vorschau" aria-live="polite"></div>
        <div class="fm-bilanzbox"></div>
        <label class="schalter klein"><input type="checkbox" data-fm="block" ${st.block ? "checked" : ""}> eigene Zeile mit Nummer (sonst im Fließtext)</label>
      </div>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button>
        <button class="knopf haupt" type="button" data-fm="ok">${vorher.tex ? "Übernehmen" : "Einfügen"}</button></div>`);

    const d = document.querySelector("#dialog .dialog");
    const q = d.querySelector(".fm-quelle");
    const zeigen = () => {
      st.tex = q.value;
      const chemie = st.art === "chemie";
      d.querySelectorAll("[data-teil]").forEach((x) => { x.hidden = x.dataset.teil !== st.art; });
      d.querySelectorAll('[data-fm="art"]').forEach((x) => x.setAttribute("aria-selected", String(x.dataset.art === st.art)));
      d.querySelector(".fm-hilfe").textContent = chemie
        ? "Schreibweise wie mhchem: 2 H2 + O2 -> 2 H2O, Ladungen mit ^: SO4^2-, Fe^3+; Gleichgewicht <=>."
        : "LaTeX: \\frac{a}{b}, x^{2}, x_{i}, \\sqrt{x}, griechische Buchstaben mit \\alpha …";
      const f = st.tex.trim() ? fehlerVon(st.tex, chemie) : "";
      d.querySelector(".fm-vorschau").innerHTML = !st.tex.trim() ? '<span class="leise klein">Vorschau</span>'
        : f ? `<p class="klein fm-warn">${esc(f)}</p>` : satz(st.tex, { block: true, chemie });
      d.querySelector(".fm-bilanzbox").innerHTML = chemie && st.tex.trim() ? bilanzHtml(st.tex) : "";
    };
    const einfuegen = (code) => {
      const a = q.selectionStart, b = q.selectionEnd;
      const markiert = q.value.slice(a, b);
      let neu = code, cursor = code.length;
      const leer = code.indexOf("{}");
      if (leer >= 0) { neu = code.slice(0, leer + 1) + markiert + code.slice(leer + 1); cursor = leer + 1 + markiert.length; }
      else if (markiert && /\{[a-z]\}/.test(code)) { neu = code.replace(/\{[a-z]\}/, `{${markiert}}`); cursor = neu.length; }
      q.setRangeText(neu, a, b, "end");
      q.focus();
      if (leer >= 0) q.setSelectionRange(a + cursor, a + cursor);
      zeigen();
    };
    d.addEventListener("input", (ev) => { if (ev.target === q) zeigen(); });
    d.addEventListener("change", (ev) => {
      const t = ev.target;
      if (t.dataset.fm === "vorlage" && t.value) { q.value = t.value; t.value = ""; zeigen(); }
      if (t.dataset.fm === "block") st.block = t.checked;
    });
    d.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); d.querySelector('[data-fm="ok"]').click(); } });
    d.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-fm]");
      if (!b || b.tagName === "SELECT" || b.type === "checkbox") return;
      const was = b.dataset.fm;
      if (was === "art") { st.art = b.dataset.art; zeigen(); q.focus(); }
      else if (was === "einf") einfuegen(b.dataset.code);
      else if (was === "ausgleichen") {
        const r = ausgleichen(q.value);
        if (r.fehler) meldung(r.fehler, "fehler"); else { q.value = r.gleichung; zeigen(); }
      } else if (was === "ki") {
        const text = d.querySelector('[data-fm="beschreibung"]').value.trim();
        if (!text) return;
        b.disabled = true; b.textContent = "…";
        try {
          const chemie = st.art === "chemie";
          const antwort = await KI.frage(`Schreibe ${chemie ? "eine chemische Gleichung in mhchem-Schreibweise (Inhalt von \\ce{…}, ohne \\ce selbst)" : "eine Formel in LaTeX (nur Mathematikmodus, ohne $)"} für: ${text}\n` +
            `Antworte nur mit dem Quelltext in einer Zeile, ohne Erklärung. ${chemie ? "Gleiche die Gleichung aus." : "Benutze übliche Symbole aus Biochemie und Biotechnologie."}`);
          q.value = antwort.replace(/```\w*|```/g, "").replace(/^\$+|\$+$/g, "").replace(/^\\ce\{([\s\S]*)\}$/, "$1").trim().split("\n")[0];
          zeigen();
        } catch (f) { meldung("KI: " + f.message, "fehler"); }
        finally { b.disabled = false; b.textContent = "KI schreibt"; }
      } else if (was === "ok") {
        if (!q.value.trim()) { q.focus(); return; }
        dialogZu({ tex: q.value.trim(), art: st.art, block: st.block });
      }
    });
    zeigen();
    setTimeout(() => { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 40);
    return ende;
  }

  return { satz, element, neuSetzen, alsText, bearbeiten, bilanz, ausgleichen, teilchen, bereit: da };
};
