"""Baut die BioLabor-App aus den Quellen im Repo.

Aufruf im Repo-Ordner:
    python labor/bauen.py

Ergebnis ist der Ordner labor/dist/ mit
    index.html, app.js, worker.js   (Oberfläche, aus labor/ kopiert)
    python.json                     (alle Python-Module, die im Browser laufen)
    beispiele.json                  (die Beispielprojekte aus beispiele/)
Diese Dateien werden als Claude-App veröffentlicht.
"""
import json
import os
import re
import shutil

HIER = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HIER)
ZIEL = os.path.join(HIER, "dist")

# Python-Module, die der Web Worker (Pyodide) lädt
MODULE = {
    "werkzeuge.py": os.path.join(REPO, "werkzeuge.py"),
    "analyse.py": os.path.join(REPO, "analyse.py"),
    "bericht.py": os.path.join(REPO, "bericht.py"),
    "struktur.py": os.path.join(REPO, "struktur.py"),
    "primer.py": os.path.join(REPO, "primer.py"),
    "labor.py": os.path.join(HIER, "labor.py"),
}
OBERFLAECHE = ["index.html", "app.js", "lernen.js", "labore.js", "literatur.js", "arbeiten.js", "dateiwahl.js", "formeln.js", "molekuel.js", "dokdiagramm.js", "tinte.js", "lernki.js", "vendor/temml/temml.min.js", "vendor/temml/mhchem.min.js", "vendor/temml/Temml-Local.css", "vendor/temml/LICENSE", "diagramme.js", "struktur3d.js", "deko.js", "tablet.js", "tablet.css", "worker.js"]

# Kurze Titel für die Beispielkarten (Ordnernummer -> Titel)
TITEL = {
    "01": "Sichelzellanämie (HBB)", "02": "Hämoglobin β in 7 Säugetieren",
    "03": "Coronaviren: SARS-CoV-2, SARS, MERS", "04": "Frauenschuh-Orchideen (ITS)",
    "05": "Pest-Plasmid pPCP1", "06": "Chloroplast der Ackerschmalwand",
    "07": "Prionprotein in 18 Wirbeltieren", "08": "Erbliche Prionkrankheiten",
    "09": "Scrapie beim Schaf", "10": "Chronic Wasting Disease (Hirsche)",
    "11": "Prionprotein-Familie: PrP, Doppel, Shadoo", "12": "Prionen der Hefe",
    "13": "Prion-ähnliche Proteine", "14": "α-Synuclein und Parkinson",
    "15": "Mukoviszidose (CFTR)", "16": "Brustkrebs-Gen BRCA1",
    "17": "Tumorsuppressor p53 (TP53)", "18": "Alzheimer-Risiko APOE",
    "19": "Faktor-V-Leiden (Thrombose)", "20": "Phenylketonurie (PAH)",
    "21": "ALS und SOD1", "22": "Weitere Hämoglobin-Varianten",
    "23": "HIV-Resistenz CCR5-Δ32", "24": "Eisenspeicherkrankheit (HFE)",
    "25": "Folsäure-Stoffwechsel MTHFR", "26": "Blutgruppen AB0",
    "27": "Rote Haare (MC1R)", "28": "Insulin in vielen Arten",
    "29": "Cytochrom c", "30": "Myoglobin", "31": "Hämoglobin α",
    "32": "p53 in vielen Arten", "33": "Rhodopsin (Sehpigment)",
    "34": "Fellfarbe MC1R", "35": "Leptin", "36": "Lysozym", "37": "Histon H3.3",
    "38": "Aktin", "39": "Erythropoetin (EPO)", "40": "GAPDH", "41": "Tyrosinase",
    "42": "PAX6, das Augen-Gen", "43": "SRY, das Geschlechts-Gen",
    "44": "FOXP2, das Sprach-Gen", "45": "Myostatin",
    "46": "Globin-Familie des Menschen", "47": "Opsine fürs Farbensehen",
    "48": "Fluoreszenzproteine", "49": "Dengue-Serotypen", "50": "Flaviviren",
    "51": "HIV und SIV", "52": "Ebola und Marburg", "53": "Papillomaviren",
    "54": "Pockenviren", "55": "Bakteriophagen", "56": "Masern und Paramyxoviren",
    "57": "Polio und Enteroviren", "58": "Herpesviren",
    "59": "Coronaviren des Menschen", "60": "Hepatitisviren",
    "61": "Influenza-Hämagglutinin", "62": "Klonierungsvektoren",
    "63": "Antibiotikaresistenz-Gene", "64": "16S-rRNA von Bakterien",
    "65": "Die kleinsten Bakteriengenome", "66": "mtDNA: Menschenaffen und Neandertaler",
    "67": "mtDNA von Haustieren", "68": "mtDNA: Elefanten und Mammut",
    "69": "mtDNA von Bären", "70": "mtDNA: Wale und Flusspferd",
    "71": "rbcL der Landpflanzen", "72": "Chloroplasten-Genome",
}


def _uebersicht():
    """Liest beispiele/UEBERSICHT.md: Ordner -> (Kategorie, Sequenzen)."""
    pfad = os.path.join(REPO, "beispiele", "UEBERSICHT.md")
    kategorie, zeilen = "", {}
    with open(pfad, encoding="utf-8") as f:
        for zeile in f:
            zeile = zeile.strip()
            if zeile.startswith("## "):
                # "Erbkrankheiten (Mutations-Rezepte)" -> "Erbkrankheiten"
                kategorie = re.sub(r"\s*\(.*\)\s*$", "", zeile[3:]).strip()
                continue
            m = re.match(r"^\|\s*`([^`]+)`\s*\|(.*)\|([^|]*)\|$", zeile)
            if m:
                zeilen[m.group(1)] = (kategorie, m.group(3).strip())
    return zeilen


def _kurztext(liesmich):
    """Erster Absatz der LIESMICH.md als Kartentext."""
    absatz = liesmich.strip().split("\n\n")[0]
    absatz = " ".join(absatz.split())
    if absatz.endswith(":"):
        absatz = absatz[:-1] + "."
    return absatz


def beispiele():
    """Alle Beispielordner als Liste für beispiele.json."""
    tabelle = _uebersicht()
    basis = os.path.join(REPO, "beispiele")
    liste = []
    for ordner in sorted(os.listdir(basis)):
        pfad = os.path.join(basis, ordner)
        if not os.path.isdir(pfad) or not re.match(r"^\d\d_", ordner):
            continue
        dateien = {}
        for name in sorted(os.listdir(pfad)):
            if os.path.isfile(os.path.join(pfad, name)):
                with open(os.path.join(pfad, name), encoding="utf-8") as f:
                    dateien[name] = f.read()
        kategorie, sequenzen = tabelle.get(ordner, ("Weitere", ""))
        nummer = ordner[:2]
        liste.append({
            "ordner": ordner,
            "titel": TITEL.get(nummer, ordner[3:].replace("_", " ").capitalize()),
            "kategorie": kategorie,
            "text": _kurztext(dateien.get("LIESMICH.md", "")),
            "sequenzen": sequenzen,
            "netz": "accessions.txt" in dateien,
            "dateien": dateien,
        })
    return liste


def bauen():
    os.makedirs(ZIEL, exist_ok=True)
    for name in OBERFLAECHE:
        os.makedirs(os.path.dirname(os.path.join(ZIEL, name)), exist_ok=True)
        shutil.copyfile(os.path.join(HIER, name), os.path.join(ZIEL, name))
    module = {}
    for name, pfad in MODULE.items():
        with open(pfad, encoding="utf-8") as f:
            module[name] = f.read()
    # pypdf (BSD, siehe vendor/pypdf_LICENSE): liest den Text aus den Folien-PDFs
    vendor = os.path.join(HIER, "vendor")
    for wurzel, _, dateien in os.walk(os.path.join(vendor, "pypdf")):
        for name in dateien:
            if name.endswith(".py"):
                pfad = os.path.join(wurzel, name)
                with open(pfad, encoding="utf-8") as f:
                    module[os.path.relpath(pfad, vendor).replace(os.sep, "/")] = f.read()
    with open(os.path.join(ZIEL, "python.json"), "w", encoding="utf-8") as f:
        json.dump(module, f, ensure_ascii=False)
    bsp = beispiele()
    with open(os.path.join(ZIEL, "beispiele.json"), "w", encoding="utf-8") as f:
        json.dump(bsp, f, ensure_ascii=False)
    groesse = sum(os.path.getsize(os.path.join(ZIEL, n)) for n in os.listdir(ZIEL))
    print(f"dist/ gebaut: {len(module)} Python-Dateien, {len(bsp)} Beispiele, {groesse / 1024:.0f} KB")


if __name__ == "__main__":
    bauen()
