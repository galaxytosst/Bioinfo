"""
bauen.py – erzeugt web/index.html aus web/vorlage.html.

In die Vorlage werden eingesetzt:
  - werkzeuge.py (aus dem Hauptordner) und web/bruecke.py als Text, den Pyodide im Browser ausführt
  - die Beispielsequenzen aus dem Repository

So ist index.html eine einzige Datei, die überall läuft (Doppelklick, GitHub Pages, Claude-Artifact).
Nach jeder Änderung an werkzeuge.py oder bruecke.py einfach neu bauen:

    python web/bauen.py
"""

import json
import os
import sys

HIER = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HIER)
sys.path.insert(0, REPO)
import werkzeuge as wz  # noqa: E402


def lies(*pfad):
    with open(os.path.join(REPO, *pfad), encoding="utf-8") as f:
        return f.read()


def fasta_eintraege(text):
    """[(kopfzeile, sequenz)] aus FASTA-Text, Sequenz ohne Zeilenumbrüche."""
    liste = []
    for block in ("\n" + text.strip()).split("\n>")[1:]:      # nur ">" am Zeilenanfang (Kopfzeilen enthalten c.20A>T)
        kopf, _, rumpf = block.partition("\n")
        liste.append((kopf.strip(), "".join(rumpf.split())))
    return liste


def als_fasta(kopf, seq, breite=70):
    return ">" + kopf + "\n" + "\n".join(seq[i:i + breite] for i in range(0, len(seq), breite)) + "\n"


def beispiele():
    hbb_kopf, hbb = fasta_eintraege(lies("beispiele", "01_sichelzellanaemie", "1_HbA_normal_NM_000518.5.fasta"))[0]
    varianten = dict(fasta_eintraege(lies("beispiele", "01_sichelzellanaemie", "2_varianten.fasta")))
    hbs = next(k for k in varianten if k.startswith("HbS"))
    thal = next(k for k in varianten if "Codon41-42" in k)
    hbb_protein, _ = wz.protein_aus_dna(wz.saeubern(hbb))
    # Hämoglobin α (HBA1, UniProt P69905), 142 AS mit Start-Methionin
    hba_protein = ("MVLSPADKTNVKAAWGKVGAHAGEYGAEALERMFLSFPTTKTYFPHFDLSHGSAQVKGHGKKVADALTNAVAHVDDMPNALSALSDLHAHKLRV"
                   "DPVNFKLLSHCLLVTLAAHLPAEFTPAVHASLDKFLASVSTVLTSKYR")
    assert len(hba_protein) == 142
    return {
        "hbb": {"titel": "β-Globin-mRNA (HBB)", "fasta": als_fasta(hbb_kopf, hbb)},
        "hbs": {"titel": "HbS", "fasta": als_fasta(hbs, varianten[hbs])},
        "thal": {"titel": "β-Thalassämie", "fasta": als_fasta(thal, varianten[thal])},
        "hbb_protein": {"titel": "Hämoglobin β (Protein)", "fasta": als_fasta("Haemoglobin_beta HBB Protein", hbb_protein)},
        "hba_protein": {"titel": "Hämoglobin α (Protein)", "fasta": als_fasta("Haemoglobin_alpha HBA1 Protein (P69905)", hba_protein)},
        "ppcp1": {"titel": "Plasmid pPCP1 (Yersinia pestis)", "fasta": lies("00_python_grundlagen", "pPCP1_plasmid.fasta")},
        "orchideen": {"titel": "12 Frauenschuh-Orchideen (ITS)", "fasta": lies("03_phylogenie", "orchideen_ITS.fasta")},
    }


def baue(ziel=os.path.join(HIER, "index.html")):
    seite = lies("web", "vorlage.html")
    teile = {
        "/*WERKZEUGE_PY*/": lies("werkzeuge.py"),
        "/*BRUECKE_PY*/": lies("web", "bruecke.py"),
        "/*BEISPIELE*/": json.dumps(beispiele(), ensure_ascii=False).replace("</", "<\\/"),
    }
    for marke, inhalt in teile.items():
        if marke not in seite:
            raise SystemExit(f"Marke {marke} fehlt in vorlage.html")
        if "</script" in inhalt.lower():
            raise SystemExit(f"{marke}: Text enthält '</script', das würde die Seite zerbrechen")
        seite = seite.replace(marke, inhalt)
    with open(ziel, "w", encoding="utf-8") as f:
        f.write(seite)
    print(f"geschrieben: {ziel} ({len(seite) / 1024:.0f} KB)")


if __name__ == "__main__":
    baue()
