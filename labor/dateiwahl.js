/* BioLabor – Dateiwahl: eigener Dialog zum Aussuchen eines Ordners oder einer Datei auf dem Rechner.
 * Die Claude-App bietet installierten Apps keinen System-Dialog „Speichern unter“. Deshalb blättert dieser Dialog
 * selbst durch die Ordner (desktop.fs.readdir). Nur in der installierten App mit Dateizugriff.
 *
 * waehlen({ modus: "ordner" | "speichern" | "oeffnen", titel, start, name, endung })
 *   → Promise mit dem absoluten Pfad (Schrägstriche „/“) oder null bei Abbruch. */
"use strict";
window.DateiwahlModul = function (c) {
  const { Z, Ablage, $, esc, dialog, dialogZu, meldung, ICON } = c;
  const S = { ordner: "", modus: "ordner", endung: "", eintraege: [], orte: [], name: "" };

  const norm = (p) => String(p || "").replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  const ueber = (p) => { const t = norm(p).split("/"); t.pop(); const r = t.join("/"); return /^[A-Za-z]:$/.test(r) ? r + "/" : r || "/"; };
  const verbinde = (a, b) => (a.endsWith("/") ? a + b : a + "/" + b);
  const VERSTECKT = /^(\$|\.|desktop\.ini$|thumbs\.db$|ntuser|System Volume Information$|Recovery$|Config\.Msi$|PerfLogs$)/i;

  async function orteSammeln() {
    const fs = Z.desktop.fs;
    const heim = norm(await Z.desktop.os.homedir());
    const kandidat = [
      ["Dokumente", [heim + "/Documents", heim + "/OneDrive/Documents", heim + "/OneDrive/Dokumente", heim + "/Dokumente"]],
      ["Desktop", [heim + "/Desktop", heim + "/OneDrive/Desktop", heim + "/Schreibtisch"]],
      ["Downloads", [heim + "/Downloads"]],
      ["OneDrive", [heim + "/OneDrive"]],
      ["Benutzerordner", [heim]],
    ];
    const orte = [{ name: "BioLabor", pfad: Ablage.basis }];
    for (const [name, liste] of kandidat) {
      for (const k of liste) if (await fs.exists(k).catch(() => false)) { orte.push({ name, pfad: k }); break; }
    }
    if (Z.plattform === "win32") {
      const buchst = "CDEFGHIJKLMNOPQRSTUVWXYZ".split("");
      const da = await Promise.all(buchst.map((b) => fs.exists(b + ":/").catch(() => false)));
      buchst.forEach((b, i) => { if (da[i]) orte.push({ name: `Laufwerk ${b}:`, pfad: b + ":/", laufwerk: true }); });
    } else orte.push({ name: "Rechner (/)", pfad: "/", laufwerk: true });
    return orte;
  }

  async function lesen(ordner) {
    const fs = Z.desktop.fs;
    const roh = await fs.readdir(ordner);
    const aus = [];
    for (const e of roh) {
      if (VERSTECKT.test(e.name)) continue;
      if (e.isDirectory) aus.push({ name: e.name, ordner: true });
      else if (S.endung && e.name.toLowerCase().endsWith(S.endung)) aus.push({ name: e.name, ordner: false });
    }
    aus.sort((a, b) => (a.ordner === b.ordner ? a.name.localeCompare(b.name, "de", { sensitivity: "base" }) : a.ordner ? -1 : 1));
    return aus;
  }

  function html() {
    const posix = norm(S.ordner).startsWith("/");
    let auf = "";
    const krumen = norm(S.ordner).split("/").filter(Boolean).map((t, i) => {
      auf = i === 0 && !posix ? t + "/" : posix ? auf + "/" + t : verbinde(auf, t);
      return `<button type="button" class="dw-krume" data-dw="geh" data-pfad="${esc(auf)}">${esc(t)}</button>`;
    }).join('<span class="leise">›</span>');
    const liste = S.eintraege.length ? S.eintraege.map((e) => `<button type="button" class="dw-eintrag ${e.ordner ? "" : "datei"}" data-dw="${e.ordner ? "geh" : "datei"}"
        data-pfad="${esc(verbinde(S.ordner, e.name))}" data-name="${esc(e.name)}">${e.ordner ? ICON.ordner : ICON.bericht}<span>${esc(e.name)}</span></button>`).join("")
      : `<p class="leise klein dw-leer">${S.fehler ? esc(S.fehler) : S.modus === "oeffnen" ? `Keine Ordner und keine ${esc(S.endung)}-Dateien hier.` : "Keine Unterordner."}</p>`;
    return `<div class="dw-kopf"><button type="button" class="knopf mini" data-dw="hoch" title="Übergeordneter Ordner" aria-label="Übergeordneter Ordner">↑</button>
        <div class="dw-pfad">${krumen || esc(S.ordner)}</div>
        <button type="button" class="knopf mini" data-dw="neu" title="Neuen Ordner anlegen">${ICON.plus} Ordner</button></div>
      <div class="dw-rumpf"><nav class="dw-orte" aria-label="Orte">${S.orte.map((o) => `<button type="button" class="dw-ort ${norm(o.pfad) === norm(S.ordner) ? "an" : ""}" data-dw="geh" data-pfad="${esc(o.pfad)}">${esc(o.name)}</button>`).join("")}</nav>
        <div class="dw-liste" role="listbox" aria-label="Inhalt von ${esc(S.ordner)}">${liste}</div></div>`;
  }

  async function geh(ordner) {
    const ziel = norm(ordner) || "/";
    try {
      S.eintraege = await lesen(/^[A-Za-z]:$/.test(ziel) ? ziel + "/" : ziel);
      S.ordner = /^[A-Za-z]:$/.test(ziel) ? ziel + "/" : ziel;
      S.fehler = "";
    } catch (f) {
      if (!S.ordner) { S.ordner = ziel; S.eintraege = []; S.fehler = "Ordner lässt sich nicht lesen: " + f.message; }
      else { meldung("Ordner lässt sich nicht öffnen: " + f.message, "fehler"); return; }
    }
    const box = $("#dw-box");
    if (box) box.innerHTML = html();
    const ziel2 = $("#dw-ziel");
    if (ziel2) ziel2.textContent = Ablage.nativ(S.modus === "speichern" ? verbinde(S.ordner, ($("#dw-name")?.value || "").trim()) : S.ordner);
  }

  async function ok() {
    if (S.modus === "ordner") return dialogZu(S.ordner);
    if (S.modus === "oeffnen") { if (S.gewaehlt) dialogZu(S.gewaehlt); else meldung("Bitte eine Datei anklicken."); return; }
    let name = ($("#dw-name")?.value || "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").trim();
    if (!name) { meldung("Bitte einen Dateinamen eingeben."); return; }
    if (S.endung && !name.toLowerCase().endsWith(S.endung)) name += S.endung;
    dialogZu(verbinde(S.ordner, name));
  }

  async function klick(ev) {
    const b = ev.target.closest("[data-dw]");
    if (!b) return;
    ev.preventDefault();
    ev.stopPropagation();
    const was = b.dataset.dw;
    if (was === "geh") { S.gewaehlt = null; return geh(b.dataset.pfad); }
    if (was === "hoch") return geh(ueber(S.ordner));
    if (was === "ok") return ok();
    if (was === "datei") {
      document.querySelectorAll(".dw-eintrag.gewaehlt").forEach((x) => x.classList.remove("gewaehlt"));
      b.classList.add("gewaehlt");
      if (S.modus === "speichern") { const n = $("#dw-name"); if (n) n.value = b.dataset.name; }
      if (S.modus === "oeffnen") {
        if (S.gewaehlt === b.dataset.pfad) return dialogZu(S.gewaehlt);       // Doppelklick-Ersatz: zweimal anklicken öffnet
        S.gewaehlt = b.dataset.pfad;
        const z = $("#dw-ziel"); if (z) z.textContent = Ablage.nativ(S.gewaehlt);
      }
      return;
    }
    if (was === "neu") {
      const kopf = b.closest(".dw-kopf");
      if (kopf.querySelector(".dw-neu")) return;
      const f = document.createElement("span");
      f.className = "dw-neu";
      f.innerHTML = `<input class="feld" id="dw-neuname" placeholder="Name des Ordners" maxlength="80"><button type="button" class="knopf mini haupt" data-dw="neu-ok">Anlegen</button>`;
      kopf.appendChild(f);
      $("#dw-neuname").focus();
      return;
    }
    if (was === "neu-ok") {
      const n = ($("#dw-neuname")?.value || "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").trim();
      if (!n) return;
      try { await Z.desktop.fs.mkdir(verbinde(S.ordner, n), { recursive: true }); await geh(verbinde(S.ordner, n)); }
      catch (f) { meldung("Ordner ließ sich nicht anlegen: " + f.message, "fehler"); }
    }
  }

  async function waehlen({ modus = "ordner", titel, start, name = "", endung = "" } = {}) {
    if (!(Z.desktop?.fs && Ablage.modus === "desktop")) { meldung("Speicherort wählen geht nur in der installierten App mit Dateizugriff.", "fehler"); return null; }
    Object.assign(S, { modus, endung: endung.toLowerCase(), gewaehlt: null, ordner: "", fehler: "" });
    S.orte = await orteSammeln().catch(() => [{ name: "BioLabor", pfad: Ablage.basis }]);
    let anfang = norm(start || Ablage.basis);
    if (!(await Z.desktop.fs.exists(anfang).catch(() => false))) anfang = Ablage.basis;
    await geh(anfang);
    const knopf = modus === "ordner" ? "Diesen Ordner wählen" : modus === "speichern" ? "Speichern" : "Öffnen";
    const p = dialog(`<h2>${esc(titel || knopf)}</h2>
      <div class="dateiwahl" id="dw-box">${html()}</div>
      ${modus === "speichern" ? `<label class="zeile" style="margin-top:10px">Dateiname<input class="feld" id="dw-name" value="${esc(name)}" spellcheck="false"></label>` : ""}
      <p class="leise klein dw-zielzeile">${modus === "oeffnen" ? "Gewählt" : "Ziel"}: <span class="mono" id="dw-ziel">${esc(Ablage.nativ(modus === "speichern" ? verbinde(S.ordner, name) : modus === "oeffnen" ? "–" : S.ordner))}</span></p>
      <div class="unten"><button class="knopf" type="button" data-a="dialog-zu">Abbrechen</button><button class="knopf haupt" type="button" data-dw="ok">${knopf}</button></div>`);
    const fenster = $("#dialog .dialog");
    fenster.classList.add("dw-dialog");
    fenster.addEventListener("click", klick, true);
    fenster.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter") return;
      if (ev.target.id === "dw-neuname") { ev.preventDefault(); fenster.querySelector('[data-dw="neu-ok"]').click(); }
      else if (ev.target.id === "dw-name") { ev.preventDefault(); ok(); }
    });
    fenster.addEventListener("input", (ev) => {
      if (ev.target.id === "dw-name") $("#dw-ziel").textContent = Ablage.nativ(verbinde(S.ordner, ev.target.value.trim()));
    });
    return p;
  }

  return { waehlen, ueber, norm };
};
