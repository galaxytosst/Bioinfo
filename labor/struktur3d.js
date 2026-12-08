/* BioLabor – Struktur-Werkbank.
   Zeigt, WELCHE Struktur zu WELCHER Sequenz gehört (und warum), was das Protein tut (UniProt),
   wo Liganden binden (PDB), welche Wirkstoffe gemessen wurden (ChEMBL) und wo die eigenen
   Unterschiede liegen. 3D mit 3Dmol: Darstellung, Färbung und Ebenen umschaltbar, Klick auf
   einen Listeneintrag zoomt dorthin. */
window.StrukturModul = function (ctx) {
  "use strict";
  const { esc, lade3Dmol, kiFragen, zahl } = ctx;
  const z1 = (x) => (x == null ? "–" : zahl(Math.round(x * 10) / 10));
  const AKZENT = "#e2572c" /* Ersatz, falls --akzent fehlt */, LIGAND = "#2e9e5b", BIND = "#257de0", STELLE = "#d99a00", POS = "#f47230";   // Bind/Pos wie im Diagramm darunter

  function kopf(d) {
    const quelle = d.alphafold ? "AlphaFold-Vorhersage (keine Messung)"
      : d.vorgegeben ? "von dir im Projekt vorgegeben"
      : "automatisch gesucht: beste Übereinstimmung in der PDB";
    const f = d.funktion || {};
    return `<header class="sw-kopf">
      <div class="sw-zuordnung">
        <span class="sw-kasten"><small>Deine Sequenz</small><b>${esc(d.protein || "Protein")}</b></span>
        <span class="sw-pfeil" aria-hidden="true"><i></i><em>${z1(d.identitaet)} % gleich · ${d.abgedeckt} Positionen</em></span>
        <span class="sw-kasten"><small>${d.alphafold ? "AlphaFold" : "PDB"}</small><b>${esc(d.kennung)} · Kette ${esc(d.kette)}</b></span>
      </div>
      <h3 class="sw-titel">${esc(f.name || d.titel || "")}${f.gen ? ` <span class="leise">(${esc(f.gen)})</span>` : ""}</h3>
      <p class="sw-unterzeile leise">${esc(d.titel || "")}${f.organismus ? " · " + esc(f.organismus) : ""} · ${esc(d.methode || "Modell")}${d.aufloesung ? `, ${z1(d.aufloesung)} Å` : ""} · ${esc(quelle)}</p>
      ${d.identitaet < 90 ? `<p class="sw-warn">Nur ${z1(d.identitaet)} % gleich: Die Struktur ist ein verwandtes Protein. Lage und Form stimmen grob, Details nicht unbedingt.</p>` : ""}
    </header>`;
  }

  const REITER = [["funktion", "Funktion"], ["bindung", "Bindungen"], ["wirkstoffe", "Wirkstoffe"], ["unterschiede", "Deine Unterschiede"]];

  function seite(d, reiter) {
    const anzahl = { bindung: d.bindestellen.length + d.merkmale.length, wirkstoffe: d.wirkstoffe?.wirkstoffe?.length || 0, unterschiede: d.positionen.length };
    const knoepfe = REITER.map(([k, n]) => `<button type="button" role="tab" data-sw="reiter" data-wert="${k}" aria-selected="${k === reiter}">${n}${anzahl[k] ? ` <span class="zahl">${anzahl[k]}</span>` : ""}</button>`).join("");
    let inhalt = "";
    if (reiter === "funktion") {
      const f = d.funktion || {};
      inhalt = f.funktion ? `<p class="sw-text">${esc(f.funktion)}</p><p class="leise klein">Quelle: UniProt ${esc(f.nummer || d.uniprot || "")}. Der Text ist englisch, die KI erklärt ihn gern auf Deutsch.</p>`
        : `<p class="leise">Keine Funktionsbeschreibung gefunden${d.uniprot ? "" : " (keine UniProt-Nummer zur Struktur)"}. Trag im Projekt unter Einstellungen eine UniProt-Nummer ein, dann kommen Funktion, aktive Zentren und Wirkstoffe dazu.</p>`;
      inhalt += `<button type="button" class="knopf klein sw-ki" data-sw="ki-funktion">✦ Erklär mir dieses Protein</button>`;
    } else if (reiter === "bindung") {
      inhalt = (d.bindestellen.length ? `<h4>Gebundene Moleküle in der Struktur</h4>` + d.bindestellen.map((b, i) => `
        <button type="button" class="sw-eintrag" data-sw="zeige" data-art="bindestelle" data-i="${i}">
          <i class="sw-farbe" style="background:${LIGAND}"></i><span><b>${esc(b.ligand)}</b> <span class="leise">bei ${esc(b.ort)}${b.anzahl > 1 ? ` · ${b.anzahl}× in der Struktur` : ""}</span>
          <small>${b.kontakte.length} Aminosäuren im Abstand ≤ 4 Å: ${esc(b.kontakte.slice(0, 6).map((c) => c.rest).join(", "))}${b.kontakte.length > 6 ? " …" : ""}</small></span></button>`).join("")
        : '<p class="leise">In dieser Struktur ist kein Ligand gebunden.</p>') +
        (d.merkmale.length ? `<h4>Bekannte Stellen aus UniProt</h4>` + d.merkmale.map((m, i) => `
        <button type="button" class="sw-eintrag" data-sw="zeige" data-art="merkmal" data-i="${i}">
          <i class="sw-farbe" style="background:${STELLE}"></i><span><b>${esc(m.art)}</b> <span class="leise">${m.start === m.ende ? m.start : `${m.start}–${m.ende}`}</span>
          <small>${esc(m.text || m.orte.slice(0, 4).join(", "))}</small></span></button>`).join("") : "");
    } else if (reiter === "wirkstoffe") {
      const w = d.wirkstoffe;
      if (!w?.wirkstoffe?.length) {
        inhalt = `<p class="leise">${w ? "ChEMBL kennt für dieses Protein keine Wirkstoffe mit gemessener Wirkung unter 1 µM." : "Keine Wirkstoffdaten (ChEMBL braucht eine UniProt-Nummer und Internet)."}</p>`;
      } else {
        const zugelassen = new Map((w.zugelassen || []).map((z) => [z.id, z]));
        const max = 11, min = 5.5;
        inhalt = `<p class="leise klein">Gemessene Laborwerte aus ChEMBL (${esc(w.ziel)}${w.ziel_name ? ", " + esc(w.ziel_name) : ""}). pChEMBL 6 = wirkt bei 1 µM, 9 = bei 1 nM: je höher, desto fester die Bindung.</p>
          <div class="sw-wirkstoffe">${w.wirkstoffe.map((s, i) => {
            const z = zugelassen.get(s.id);
            return `<a class="sw-wirkstoff" href="https://www.ebi.ac.uk/chembl/compound_report_card/${esc(s.id)}/" target="_blank" rel="noopener" title="${esc(s.typ)} ${esc(s.wert ?? "")} ${esc(s.einheit)}">
              <span class="name">${esc(s.name ? s.name.toLowerCase() : s.id)}${z ? ` <span class="marke-klein">${z.phase >= 4 ? "zugelassen" : "klinisch"}</span>` : ""}</span>
              <span class="balken"><i style="width:${Math.max(4, ((s.pchembl - min) / (max - min)) * 100)}%;--d:${i * 50}ms"></i></span>
              <span class="wert">${zahl(Math.round(s.pchembl * 10) / 10)}</span></a>`;
          }).join("")}</div>
          ${(w.zugelassen || []).length ? `<p class="leise klein">Wirkmechanismen: ${esc([...new Set(w.zugelassen.map((z) => z.mechanismus).filter(Boolean))].slice(0, 3).join("; "))}</p>` : ""}
          <button type="button" class="knopf klein sw-ki" data-sw="ki-wirkstoffe">✦ Was sagen mir diese Wirkstoffe?</button>`;
      }
      inhalt += `<div class="sw-docking" id="sw-docking"></div>`;
    } else {
      inhalt = d.positionen.length ? d.positionen.map((p, i) => `
        <button type="button" class="sw-eintrag" data-sw="zeige" data-art="position" data-i="${i}">
          <i class="sw-farbe" style="background:${POS}"></i><span><b>Position ${p.position}</b> <span class="leise">${esc(p.rest)} · ${esc(p.lage)}${p.relativ != null ? ` (${z1(p.relativ)} % frei)` : ""}</span>
          <small>${esc(p.aenderungen.map(([n, a]) => `${n}: ${p.ref}→${a}`).join(" · "))}</small>
          ${p.hinweise.length ? `<small class="sw-hinweis">${esc(p.hinweise[0])}</small>` : ""}</span></button>`).join("")
        : '<p class="leise">Keine Unterschiede zwischen deinen Proteinen, die in dieser Struktur liegen. Füge veränderte Sequenzen hinzu, um sie hier zu sehen.</p>';
    }
    return `<div class="sw-reiter" role="tablist">${knoepfe}</div><div class="sw-liste">${inhalt}</div>`;
  }

  function werkzeug(d, z) {
    const seg = (name, werte) => `<span class="dg-segment" role="group" aria-label="${name}">${werte.map(([k, n]) =>
      `<button type="button" data-sw="${name}" data-wert="${k}" aria-pressed="${z[name] === k}">${n}</button>`).join("")}</span>`;
    const ebene = (k, n, farbe) => `<button type="button" class="sw-ebene" data-sw="ebene" data-wert="${k}" aria-pressed="${!!z.ebenen[k]}"><i style="background:${farbe}"></i>${n}</button>`;
    return `<div class="sw-werkzeug">
      ${seg("stil", [["band", "Band"], ["flaeche", "Oberfläche"], ["stab", "Stäbchen"]])}
      ${seg("farbe", [["kette", "Ketten"], ["frei", "Zugänglichkeit"], ["sek", "Helix/Faltblatt"], ...(d.alphafold ? [["plddt", "pLDDT"]] : [])])}
      <span class="sw-ebenen">${ebene("liganden", "Liganden", LIGAND)}${ebene("bind", "Bindestellen", BIND)}${ebene("stellen", "UniProt-Stellen", STELLE)}${ebene("pos", "Unterschiede", POS)}</span>
      <button type="button" class="dg-knopf" data-sw="mitte" title="Ansicht zurücksetzen">⟲</button></div>`;
  }

  // ------------------------------------------------------------ 3D
  function freiFarbe(wert) {                    // 0 % (vergraben) dunkelblau → 100 % (frei) hellgelb
    const t = Math.max(0, Math.min(1, (wert ?? 0) / 100));
    const a = [23, 74, 148], b = [250, 220, 120];
    return "#" + a.map((x, i) => Math.round(x + (b[i] - x) * t).toString(16).padStart(2, "0")).join("");
  }

  // Akzentfarbe des aktuellen Farbthemas als Hex (3Dmol versteht keine CSS-Variablen)
  function akzent(el) {
    const p = document.createElement("span");
    p.style.cssText = "display:none;color:var(--akzent)";
    el.appendChild(p);
    const m = getComputedStyle(p).color.match(/\d+/g);
    p.remove();
    return m ? "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("") : AKZENT;
  }

  function anwenden(el) {
    const { v, d, z } = el._sw;
    if (!v) return;
    const AKZENT = akzent(el);
    const kette = { chain: d.kette };
    const frei = new Map(d.reste.map((r) => [String(r.nr), r.frei]));
    const farbe = z.farbe === "kette" ? { colorscheme: "chain" } : z.farbe === "sek" ? { colorscheme: "ssJmol" }
      : z.farbe === "plddt" ? { colorfunc: (a) => (a.b > 90 ? "#0053D6" : a.b > 70 ? "#65CBF3" : a.b > 50 ? "#FFDB13" : "#FF7D45") }
      : { colorfunc: (a) => (a.chain === d.kette ? freiFarbe(frei.get(String(a.resi))) : "#c9c9c9") };
    const legende = { kette: `Akzentfarbe: deine Kette ${d.kette}, grau: weitere Ketten.`, frei: `Dunkelblau = vergraben, hellgelb = frei an der Oberfläche (Kette ${d.kette}).`,
      sek: "Helix und Faltblatt in Jmol-Farben (Helix magenta, Faltblatt gelb).", plddt: "AlphaFold-Sicherheit: dunkelblau sehr hoch, hellblau hoch, gelb gering, orange sehr gering." }[z.farbe];
    const zeile = el.querySelector(".sw-legende");
    if (zeile) zeile.textContent = legende + " Ziehen dreht, Mausrad zoomt, Überfahren zeigt die Aminosäure.";
    v.removeAllSurfaces();
    v.removeAllLabels();
    // „Ketten“: deine Kette in Akzentfarbe, alle anderen ruhig grau-blau
    const stil = (f) => (z.stil === "stab" ? { stick: { radius: 0.14, ...f } } : { cartoon: { ...f, opacity: z.stil === "flaeche" ? 0.55 : 1 } });
    if (z.farbe === "kette") {
      v.setStyle({}, stil({ color: "#aeb9cc" }));
      v.setStyle(kette, stil({ color: AKZENT }));
    } else v.setStyle({}, stil(farbe));
    if (z.stil === "flaeche") v.addSurface(window.$3Dmol.SurfaceType.VDW, { opacity: 0.72, ...(z.farbe === "kette" ? { colorfunc: (a) => (a.chain === d.kette ? AKZENT : "#aeb9cc") } : farbe) }, { hetflag: false });
    if (z.ebenen.liganden && d.liganden.length) v.addStyle({ resn: d.liganden }, { stick: { colorscheme: "greenCarbon", radius: 0.28 } });
    if (z.ebenen.bind) for (const b of d.bindestellen) for (const s of b.sel) v.addStyle(s, { stick: { color: BIND, radius: 0.18 } });
    if (z.ebenen.stellen) for (const m of d.merkmale) for (const s of m.sel) v.addStyle(s, { stick: { color: STELLE, radius: 0.22 } });
    if (z.ebenen.pos) for (const p of d.positionen) for (const s of p.sel) v.addStyle({ ...s, atom: "CA" }, { sphere: { color: POS, radius: 1.3 } });
    if (z.fokus) {
      for (const s of z.fokus.sel) v.addStyle(s, { stick: { color: AKZENT, radius: 0.3 } });
      v.addLabel(z.fokus.text, { fontSize: 13, fontColor: "white", backgroundColor: "#1d1d1f", backgroundOpacity: 0.85, inFront: true, alignment: "bottomCenter" }, z.fokus.sel[0]);
    }
    v.render();
  }

  async function viewerStarten(el) {
    const { d } = el._sw;
    const box = el.querySelector(".sw-3d");
    const spec = ctx.viewerSpec(d.viewer);
    if (!spec?.pdb) { box.innerHTML = '<div class="lade">Keine Strukturdaten.</div>'; return; }
    box.innerHTML = '<div class="lade"><div class="dreh"></div>3D-Ansicht wird geladen …</div>';
    try { await lade3Dmol(); } catch (_) {
      box.innerHTML = '<div class="lade">Die 3D-Ansicht braucht eine Verbindung zu cdn.jsdelivr.net. Die Listen rechts gelten trotzdem.</div>';
      return;
    }
    box.innerHTML = '<div class="sw-schild" hidden></div>';
    const v = window.$3Dmol.createViewer(box, { backgroundColor: "white" });
    v.setBackgroundColor(0xffffff, 0);
    v.addModel(spec.pdb, "pdb");
    el._sw.v = v;
    const schild = box.querySelector(".sw-schild");
    v.setHoverable({}, true, (atom) => {
      if (!atom || atom.hetflag && ["HOH", "WAT"].includes(atom.resn)) return;
      const r = d.reste.find((x) => x.nr === atom.resi) || {};
      schild.textContent = `${atom.chain}:${atom.resn}${atom.resi}${atom.chain === d.kette && r.frei != null ? ` · ${z1(r.frei)} % frei` : ""}`;
      schild.hidden = false;
    }, () => { schild.hidden = true; });
    anwenden(el);
    v.zoomTo({ chain: d.kette });
    v.zoom(0.9);
    v.render();
  }

  function fokus(el, art, i) {
    const { d, z } = el._sw;
    const quelle = art === "bindestelle" ? d.bindestellen[i] : art === "merkmal" ? d.merkmale[i] : d.positionen[i];
    if (!quelle) return;
    const sel = art === "bindestelle" ? [...quelle.ligand_sel, ...quelle.sel] : quelle.sel;
    const text = art === "bindestelle" ? quelle.ligand : art === "merkmal" ? quelle.art : `Position ${quelle.position}`;
    z.fokus = { sel, text };
    el.querySelectorAll(".sw-eintrag").forEach((x) => x.classList.toggle("aktiv", x.dataset.art === art && +x.dataset.i === i));
    if (!el._sw.v) return;
    anwenden(el);
    el._sw.v.zoomTo({ or: sel }, 700);
  }

  function kiText(d, was) {
    const kurz = { protein: d.protein, struktur: `${d.kennung} Kette ${d.kette}`, titel: d.titel, identitaet: d.identitaet,
      funktion: d.funktion, bindestellen: d.bindestellen.map((b) => ({ ligand: b.ligand, kontakte: b.kontakte.slice(0, 12).map((c) => c.rest) })),
      merkmale: d.merkmale.map((m) => ({ art: m.art, start: m.start, ende: m.ende, text: m.text })),
      unterschiede: d.positionen.map((p) => ({ position: p.position, lage: p.lage, frei: p.relativ, aenderungen: p.aenderungen, hinweise: p.hinweise })),
      wirkstoffe: d.wirkstoffe };
    const frage = was === "wirkstoffe" ? `Ordne die gemessenen Wirkstoffe gegen ${d.funktion?.name || d.protein} ein: Was bedeuten die pChEMBL-Werte, und welche davon sind bekannt?`
      : was === "funktion" ? `Erklär mir ${d.funktion?.name || d.protein}: Was macht das Protein, und welche Stellen in der Struktur sind dafür wichtig?`
      : `Was zeigt mir diese Struktur über ${d.protein}, und wo liegen meine Unterschiede?`;
    let json = JSON.stringify(kurz);
    if (json.length > 9000) json = json.slice(0, 9000) + " …(gekürzt)";
    return [frage, "3D-STRUKTUR UND DATEN DAZU (JSON):\n" + json];
  }

  function zeichne(el) {
    if (el._sw) return;
    let d;
    try { d = JSON.parse(el.querySelector("script")?.textContent || "null"); } catch (_) { d = null; }
    if (!d) return;
    const z = { stil: "band", farbe: "kette", ebenen: { liganden: true, bind: true, stellen: false, pos: d.positionen.length > 0 }, reiter: d.positionen.length ? "unterschiede" : "funktion" };
    el._sw = { d, z, v: null };
    el.innerHTML = `${kopf(d)}
      <div class="sw-raster"><div class="sw-buehne">${werkzeug(d, z)}<div class="sw-3d"></div>
        <p class="sw-legende leise klein"></p></div>
      <aside class="sw-seite">${seite(d, z.reiter)}</aside></div>
      <div class="sw-fuss"><button type="button" class="dg-knopf ki" data-sw="ki">✦ KI fragen: Was zeigt mir diese Struktur?</button></div>`;
    el.addEventListener("click", (ev) => {
      const k = ev.target.closest("[data-sw]");
      if (!k) return;
      const a = k.dataset.sw;
      if (a === "reiter") { z.reiter = k.dataset.wert; el.querySelector(".sw-seite").innerHTML = seite(d, z.reiter); ctx.nachReiter?.(el, z.reiter, d); return; }
      if (a === "zeige") { fokus(el, k.dataset.art, +k.dataset.i); return; }
      if (a === "ki" || a === "ki-funktion" || a === "ki-wirkstoffe") { const [f, zus] = kiText(d, a.slice(3)); kiFragen(f, zus); return; }
      if (a === "mitte") { z.fokus = null; el.querySelectorAll(".sw-eintrag.aktiv").forEach((x) => x.classList.remove("aktiv")); anwenden(el); el._sw.v?.zoomTo({ chain: d.kette }, 500); return; }
      if (a === "ebene") z.ebenen[k.dataset.wert] = !z.ebenen[k.dataset.wert];
      else z[a] = k.dataset.wert;
      el.querySelector(".sw-werkzeug").outerHTML = werkzeug(d, z);
      anwenden(el);
    });
    viewerStarten(el);
  }

  return {
    zeichneAlle(container) { container?.querySelectorAll(".struktur-app").forEach((el) => { if (!el.closest(".zu")) zeichne(el); }); },
  };
};
