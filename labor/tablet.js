/* BioLabor auf dem Tablet: Gesten, die es mit Maus schon gibt, für Finger nachreichen.
   - Abbildungen im Editor (Formel, Molekül, Bild, Diagramm, Tabelle): Antippen zeigt eine
     kleine Leiste mit „Bearbeiten“ (statt Doppelklick) und „Nach oben/unten“ (statt Ziehen).
     Bilder behalten ihre eigene Bedienung im Editor; die Leiste ergänzt nur das Verschieben.
   - Text markieren im Ergebnis: nach dem Markieren per Finger erscheint „Erklären“ wie mit der Maus.
   Mit Maus und Stift ändert sich nichts. */
(function () {
  "use strict";
  let letzterZeiger = "mouse";
  document.addEventListener("pointerdown", (ev) => { letzterZeiger = ev.pointerType || "mouse"; }, true);
  const fingerZuletzt = () => letzterZeiger === "touch";

  // ---------------------------------------------------------------- Abbildungen im Editor
  const ABB = ".ar-formel,.ar-formel-block,.ar-molekuel,.ar-bild,.ar-diagramm,.ar-tab-griff";
  const BEARBEITBAR = ".ar-formel,.ar-formel-block,.ar-molekuel,.ar-diagramm";
  let leiste = null, ziel = null;

  function zu() { leiste?.remove(); leiste = null; ziel = null; }

  function block(ed, el) {                     // oberstes Kind des Editors, das el enthält
    let k = el;
    while (k && k.parentElement !== ed) k = k.parentElement;
    return k;
  }

  function nachbar(k, richtung) {             // nächster Block, Seitenumbrüche zählen mit
    return richtung < 0 ? k.previousElementSibling : k.nextElementSibling;
  }

  function verschieben(ed, el, richtung) {
    const k = block(ed, el);
    const n = k && nachbar(k, richtung);
    if (!n) return;
    if (richtung < 0) n.before(k); else n.after(k);
    ed.dispatchEvent(new Event("input", { bubbles: true }));   // Editor nummeriert und speichert
    zeigen(ed, el);
    k.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function zeigen(ed, el) {
    zu();
    ziel = el;
    const fig = el.classList.contains("ar-tab-griff") ? el.closest(".ar-tabelle") : el;
    const inline = el.classList.contains("ar-formel");
    const k = block(ed, fig);
    const knoepfe = [];
    if (el.matches(BEARBEITBAR)) knoepfe.push(["bearbeiten", "Bearbeiten"]);
    if (!inline && k) {
      knoepfe.push(["hoch", "↑ Nach oben", !nachbar(k, -1)]);
      knoepfe.push(["runter", "↓ Nach unten", !nachbar(k, 1)]);
    }
    if (!knoepfe.length) return;
    leiste = document.createElement("div");
    leiste.className = "tb-leiste";
    leiste.setAttribute("role", "toolbar");
    leiste.setAttribute("aria-label", "Abbildung");
    leiste.innerHTML = knoepfe.map(([a, t, aus]) => `<button type="button" data-tb="${a}"${aus ? " disabled" : ""}>${t}</button>`).join("");
    const r = fig.getBoundingClientRect();
    const x = Math.max(110, Math.min(window.innerWidth - 110, r.left + r.width / 2));
    const y = r.top - 8 < 70 ? Math.min(window.innerHeight - 10, r.bottom + 56) : r.top - 8;
    leiste.style.left = x + "px";
    leiste.style.top = y + "px";
    leiste.addEventListener("pointerdown", (e) => e.preventDefault());   // Fokus im Editor lassen
    leiste.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tb]");
      if (!b || !ziel) return;
      const a = b.dataset.tb, el2 = ziel;
      if (a === "bearbeiten") { zu(); el2.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); }
      else verschieben(ed, el2, a === "hoch" ? -1 : 1);
    });
    document.body.appendChild(leiste);
  }

  // Antippen einer Abbildung. Der Editor reagiert zuerst selbst (z. B. Bild wählen oder Bild-Dialog);
  // die Leiste kommt danach dazu, aber nicht, wenn dabei ein Dialog aufgegangen ist.
  document.addEventListener("click", (ev) => {
    if (leiste && leiste.contains(ev.target)) return;
    const ed = document.getElementById("ar-seite");
    const el = ev.target.closest?.(ABB);
    if (!fingerZuletzt() || !ed || !el || !ed.contains(el) || ev.target.closest("figcaption")) { if (leiste) zu(); return; }
    setTimeout(() => {
      const dlg = document.getElementById("dialog");
      if (dlg && !dlg.hidden) return;
      if (el.isConnected) zeigen(ed, el);
    }, 0);
  }, true);
  window.addEventListener("scroll", () => leiste && zu(), true);
  window.addEventListener("resize", () => leiste && zu());
  document.addEventListener("keydown", () => leiste && zu());

  // ---------------------------------------------------------------- Text markieren → „Erklären“
  // app.js zeigt den Knopf nach mouseup. Beim Markieren mit dem Finger gibt es kein mouseup.
  let markierTimer = 0;
  document.addEventListener("selectionchange", () => {
    if (!fingerZuletzt()) return;
    clearTimeout(markierTimer);
    markierTimer = setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      if (!sel.anchorNode?.parentElement?.closest("#t-ergebnis")) return;
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, 450);
  });

  window.Tablet = { leisteZu: zu };
})();
