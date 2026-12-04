# Bioinfo-Werkbank (Weboberfläche)

`index.html` ist eine einzelne Webseite mit vier Werkzeugen:

| Reiter | Was es macht | Funktionen aus `werkzeuge.py` |
|---|---|---|
| Sequenz | Länge, GC-Gehalt, Basen, Gegenstrang, mRNA, 3 Leseraster, längstes Gen, Protein-Kennzahlen (auch für eingefügte Proteine) | `gc_gehalt`, `reverse_complement`, `transkribiere`, `uebersetze`, `protein_aus_dna`, `protein_kennzahlen` |
| ORF-Finder | ORFs in 6 Leserastern, Karte und Tabelle, Klick zeigt Protein | `finde_orfs` |
| Vergleichen | DNA oder Protein, global oder lokal; Identität, Varianten mit HGVS und Wirkung, Alignment | `ausrichten`, `ausrichten_protein`, `finde_varianten`, `wirkung_der_varianten`, `protein_unterschiede` |
| Stammbaum | Paarweise Alignments → Jukes-Cantor-Distanzen → NJ oder UPGMA, Newick, Distanzmatrix | `ausrichten`, `distanz_aus_alignment`, `neighbor_joining`, `upgma`, `newick` |

## Wie das funktioniert

Die Seite lädt **Pyodide** (Python als WebAssembly) aus dem Internet und führt darin deinen
`werkzeuge.py` aus. Es rechnet also derselbe Code wie in Colab, nur im Browser. Die Sequenzen
verlassen deinen Rechner nicht.

```
Eingabefeld ──► JavaScript ──► bruecke.py ──► werkzeuge.py ──► Ergebnis (JSON) ──► Tabelle / Grafik
```

- `vorlage.html` – Aussehen und Bedienung (HTML, CSS, JavaScript)
- `bruecke.py` – liest die Eingabefelder, ruft `werkzeuge.py` auf, gibt Ergebnisse als JSON zurück
- `bauen.py` – setzt `werkzeuge.py`, `bruecke.py` und die Beispielsequenzen in die Vorlage ein und schreibt `index.html`

Nach einer Änderung an `werkzeuge.py`, `bruecke.py` oder `vorlage.html`:

```
python web/bauen.py
```

## Öffnen

- Datei `index.html` herunterladen und doppelklicken (Internet nötig, für Pyodide)
- oder über GitHub Pages: Repository → Settings → Pages → Branch `main`, Ordner `/ (root)`; dann
  `https://galaxytosst.github.io/Bioinfo/web/`

Grenzen: Alignments bis etwa 5.000 × 5.000 bp (Speicher im Browser). Längere Sequenzen im
Stammbaum werden mit k-mer-Distanzen verglichen (Näherung).
