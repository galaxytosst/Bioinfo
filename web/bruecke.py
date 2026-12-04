"""
bruecke.py – Verbindung zwischen der Webseite (web/index.html) und werkzeuge.py.

Die Webseite lädt Python (Pyodide) direkt im Browser, legt werkzeuge.py und diese Datei
dort ab und ruft die Funktionen unten auf. Jede Funktion bekommt Text aus den Eingabefeldern
und gibt ein Dictionary zurück, das die Seite als Tabelle, Alignment oder Baum anzeigt.
Gerechnet wird also mit genau demselben Code wie in Colab.
"""

import json
import re

import werkzeuge as wz


# ----------------------------------------------------------------------
# Eingabe lesen
# ----------------------------------------------------------------------

def _eintraege(text):
    """Liest Text aus einem Feld: FASTA (auch mehrere Einträge) oder nackte Sequenz.
    Gibt eine Liste [(name, roh)] zurück; roh = nur Buchstaben, Großschreibung."""
    text = (text or "").strip()
    if not text:
        raise ValueError("Das Feld ist leer. Füge eine Sequenz ein oder wähle ein Beispiel.")
    if not text.startswith(">"):
        roh = re.sub(r"[^A-Za-z*]", "", text).upper()
        return [("Eingabe", roh)]
    liste = []
    for block in text.split("\n>"):
        block = block.lstrip(">")
        kopf, _, rumpf = block.partition("\n")
        kopf = kopf.strip()
        name = wz.beschriftung(kopf) if kopf else f"Sequenz_{len(liste) + 1}"
        roh = re.sub(r"[^A-Za-z*]", "", rumpf).upper()
        if roh:
            liste.append((name, roh))
    if not liste:
        raise ValueError("Keine Sequenz gefunden (nur Kopfzeilen?).")
    return liste


def _art(roh):
    """'protein', 'rna' oder 'dna'."""
    if wz.ist_protein(roh.rstrip("*")):
        return "protein"
    if "U" in roh and "T" not in roh:
        return "rna"
    return "dna"


def _dna(roh):
    return wz.saeubern(roh)


def _protein(roh):
    return re.sub(r"[^A-Z*]", "", roh).rstrip("*")


def _antwort(daten):
    return json.dumps(daten, ensure_ascii=False)


# ----------------------------------------------------------------------
# 1. Sequenz ansehen und umwandeln
# ----------------------------------------------------------------------

def sequenz(text):
    eintraege = _eintraege(text)
    name, roh = eintraege[0]
    art = _art(roh)
    erg = {"name": name, "art": art, "hinweise": []}
    if len(eintraege) > 1:
        erg["hinweise"].append(f"{len(eintraege)} FASTA-Einträge gefunden, gezeigt wird der erste.")
    if art == "protein":
        p = _protein(roh)
        erg.update(laenge=len(p), protein=p, kennzahlen=wz.protein_kennzahlen(p))
        return _antwort(erg)
    dna = _dna(roh)
    if dna.count("N"):
        erg["hinweise"].append(f"{dna.count('N')} unklare Zeichen wurden als N gelesen.")
    raster = [wz.uebersetze(dna[r:], bis_stopp=False) for r in range(3)]
    erg.update(
        laenge=len(dna), gc=wz.gc_gehalt(dna), zusammensetzung=wz.zusammensetzung(dna),
        dna=dna, mrna=wz.transkribiere(dna), gegenstrang=wz.reverse_complement(dna), raster=raster)
    protein, cds = wz.protein_aus_dna(dna, min_as=30)
    if protein:
        erg.update(cds=cds, protein=protein, kennzahlen=wz.protein_kennzahlen(protein))
    return _antwort(erg)


# ----------------------------------------------------------------------
# 2. ORFs in allen 6 Leserastern
# ----------------------------------------------------------------------

def orfs(text, min_as=100, alternative_starts=False):
    name, roh = _eintraege(text)[0]
    if _art(roh) == "protein":
        raise ValueError("ORFs sucht man in DNA, nicht in einem Protein.")
    dna = _dna(roh)
    starts = ("ATG", "GTG", "TTG") if alternative_starts else ("ATG",)
    liste = wz.finde_orfs(dna, startcodons=starts, min_as=int(min_as))
    for o in liste:
        o["laenge_as"] = len(o["protein"])
        del o["dna"]
    return _antwort({"name": name, "laenge": len(dna), "gc": wz.gc_gehalt(dna), "orfs": liste})


# ----------------------------------------------------------------------
# 3. Zwei Sequenzen vergleichen
# ----------------------------------------------------------------------

def vergleich(text1, text2, modus="global", gegenstrang=True):
    e1, e2 = _eintraege(text1), _eintraege(text2)
    (n1, r1), (n2, r2) = e1[0], e2[0]
    art1, art2 = _art(r1), _art(r2)
    hinweise = [f"Feld {nr} enthält {len(e)} FASTA-Einträge, verglichen wird der erste ({e[0][0]})."
                for nr, e in ((1, e1), (2, e2)) if len(e) > 1]
    if (art1 == "protein") != (art2 == "protein"):
        # DNA gegen Protein: die DNA wird übersetzt (längster ORF)
        if art1 != "protein":
            p, cds = wz.protein_aus_dna(_dna(r1))
            if not p:
                raise ValueError("In Sequenz 1 wurde kein Gen (ORF ab ATG, mind. 30 AS) gefunden.")
            r1, art1 = p, "protein"
            hinweise.append(f"Sequenz 1 ist DNA: verglichen wird ihr Protein (ORF {cds[0]}–{cds[1]}).")
        else:
            p, cds = wz.protein_aus_dna(_dna(r2))
            if not p:
                raise ValueError("In Sequenz 2 wurde kein Gen (ORF ab ATG, mind. 30 AS) gefunden.")
            r2, art2 = p, "protein"
            hinweise.append(f"Sequenz 2 ist DNA: verglichen wird ihr Protein (ORF {cds[0]}–{cds[1]}).")

    if art1 == "protein":
        p1, p2 = _protein(r1), _protein(r2)
        erg = wz.ausrichten_protein(p1, p2, modus)
        st = wz.protein_statistik(erg["a1"], erg["a2"])
        mitte = "".join("|" if x == y else ("+" if x != "-" and y != "-" and wz.BLOSUM62.get(x, {}).get(y, -4) > 0
                                            else " ") for x, y in zip(erg["a1"], erg["a2"]))
        return _antwort({"art": "protein", "namen": [n1, n2], "laengen": [len(p1), len(p2)], "modus": modus,
                         "alignment": erg, "mitte": mitte, "statistik": st,
                         "unterschiede": wz.protein_unterschiede(erg["a1"], erg["a2"]) if modus == "global" else [],
                         "hinweise": hinweise})

    s1, s2 = _dna(r1), _dna(r2)
    strang = "+"
    if gegenstrang and min(len(s1), len(s2)) >= 8:
        rc = wz.reverse_complement(s2)
        m1 = wz.kmer_menge(s1, 8)
        if len(m1 & wz.kmer_menge(rc, 8)) > len(m1 & wz.kmer_menge(s2, 8)):
            s2, strang = rc, "−"
            hinweise.append("Sequenz 2 passt auf dem Gegenstrang besser und wurde umgedreht (reverse complement).")
    if len(s1) * len(s2) > 25_000_000:
        raise ValueError(f"Zu lang für ein Alignment im Browser ({len(s1):,} × {len(s2):,} bp). "
                         "Grenze etwa 5.000 × 5.000 bp.".replace(",", "."))
    erg = wz.ausrichten(s1, s2, modus)
    st = wz.alignment_statistik(erg["a1"], erg["a2"])
    mitte = "".join("|" if x == y else (" " if "-" in (x, y) else ".") for x, y in zip(erg["a1"], erg["a2"]))
    antwort = {"art": "dna", "namen": [n1, n2], "laengen": [len(s1), len(s2)], "modus": modus, "strang": strang,
               "alignment": erg, "mitte": mitte, "statistik": st, "hinweise": hinweise,
               "distanz": wz.distanz_aus_alignment(erg["a1"], erg["a2"]) if modus == "global" else None}
    if modus == "global":
        varianten = wz.normalisiere_indels(s1, wz.finde_varianten(erg["a1"], erg["a2"]))
        cds = wz.finde_cds(s1)
        if cds:
            wz.wirkung_der_varianten(s1, varianten, cds)
            antwort["cds"] = cds
        antwort["varianten"] = varianten[:500]
        if len(varianten) > 500:
            hinweise.append(f"{len(varianten)} Varianten, gezeigt werden die ersten 500.")
    if antwort.get("distanz") == float("inf"):
        antwort["distanz"] = None
    elif antwort.get("distanz") is not None:
        antwort["distanz"] = abs(antwort["distanz"])      # -0.0 vermeiden
    return _antwort(antwort)


# ----------------------------------------------------------------------
# 4. Stammbaum
# ----------------------------------------------------------------------

def baum_vorbereiten(text):
    """Liest alle Sequenzen und prüft, ob sie für einen Baum taugen."""
    eintraege = _eintraege(text)
    if len(eintraege) < 3:
        raise ValueError("Für einen Stammbaum braucht man mindestens 3 Sequenzen im FASTA-Format (mit >Name).")
    namen, gesehen = [], {}
    for name, _ in eintraege:                    # doppelte Namen eindeutig machen
        gesehen[name] = gesehen.get(name, 0) + 1
        namen.append(name if gesehen[name] == 1 else f"{name} ({gesehen[name]})")
    if any(_art(r) == "protein" for _, r in eintraege):
        raise ValueError("Der Stammbaum arbeitet mit DNA-Sequenzen.")
    global _BAUM_SEQS
    _BAUM_SEQS = {n: _dna(r) for n, (_, r) in zip(namen, eintraege)}
    zu_lang = [n for n, s in _BAUM_SEQS.items() if len(s) > 5000]
    return _antwort({"namen": namen, "laengen": [len(_BAUM_SEQS[n]) for n in namen], "zu_lang": zu_lang})


_BAUM_SEQS = {}


def baum_paar(a, b, kmer=False):
    """Distanz zwischen zwei Sequenzen: Alignment + Jukes-Cantor, oder k-mer (Mash) für lange Sequenzen."""
    s1, s2 = _BAUM_SEQS[a], _BAUM_SEQS[b]
    rc = wz.reverse_complement(s2)
    if kmer:
        k = 16
        m1 = wz.kmer_menge(s1, k)
        d = min(wz.kmer_distanz(m1, wz.kmer_menge(s2, k), k), wz.kmer_distanz(m1, wz.kmer_menge(rc, k), k))
        return _antwort({"distanz": None if d == float("inf") else d, "identitaet": None})
    m1 = wz.kmer_menge(s1, 8)
    if len(m1 & wz.kmer_menge(rc, 8)) > len(m1 & wz.kmer_menge(s2, 8)):
        s2 = rc
    erg = wz.ausrichten(s1, s2, "global")
    d = abs(wz.distanz_aus_alignment(erg["a1"], erg["a2"]))
    st = wz.alignment_statistik(erg["a1"], erg["a2"])
    return _antwort({"distanz": None if d == float("inf") else d, "identitaet": st["identitaet"]})


def baum_bauen(namen_json, distanzen_json, methode="nj", aussengruppe=""):
    namen = json.loads(namen_json)
    D = json.loads(distanzen_json)
    groesste = max([d for z in D.values() for d in z.values() if d is not None] or [1.0])
    ersetzt = 0
    for a in D:
        for b in D[a]:
            if D[a][b] is None:                   # nicht messbar (zu verschieden): groß ansetzen
                D[a][b] = 2 * groesste
                ersetzt += 1
    if methode == "upgma":
        wurzel = wz.upgma(namen, D)
    else:
        aussen = [aussengruppe] if aussengruppe in namen else None
        wurzel = wz.neighbor_joining(namen, D, aussen)

    def umbauen(k):
        return {"name": k["name"], "kinder": [{"laenge": l, **umbauen(kind)} for kind, l in k["kinder"]]}

    return _antwort({"baum": umbauen(wurzel), "newick": wz.newick(wurzel) + ";",
                     "ersetzt": ersetzt // 2})
