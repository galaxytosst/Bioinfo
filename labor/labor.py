"""BioLabor: Brücke zwischen der App-Oberfläche (JavaScript) und den Analysewerkzeugen.

Die App läuft im Browser bzw. als installierte Claude-App. Python läuft dort in Pyodide (Python als
WebAssembly). Die App schreibt die Dateien eines Projekts in ein Arbeitsverzeichnis und ruft die Funktionen
hier mit JSON-Text auf; zurück kommt JSON-Text. Gerechnet wird mit denselben Modulen wie in Colab:
werkzeuge.py, analyse.py, bericht.py und struktur.py.

Internet hat das Python im Browser nicht. Braucht ein Schritt eine Antwort aus dem Netz (PDB, UniProt,
AlphaFold), meldet er das mit NetzBenoetigt. Die App lädt die Adresse (in der installierten App mit curl),
trägt die Antwort mit netz_eintragen() ein und startet den Schritt neu.
"""

import base64
import gzip
import json
import math
import os
import re
import shutil
import sys
import time
import traceback
import types
import urllib.error

ARBEIT = os.environ.get("BIOLABOR_ARBEIT", "/labor")

TYPEN = {
    "uebersicht": {"titel": "Übersicht & ORFs", "schritte": "orfs"},
    "alignment": {"titel": "DNA-Vergleich", "schritte": "alignment"},
    "varianten": {"titel": "Mutationen", "schritte": "varianten"},
    "protein": {"titel": "Proteine", "schritte": "protein"},
    "struktur": {"titel": "3D-Struktur", "schritte": "struktur"},
    "stammbaum": {"titel": "Stammbaum", "schritte": "stammbaum"},
    "primer": {"titel": "Primer & Klonierung", "schritte": "primer"},
}
TEXT_ENDUNGEN = (".csv", ".txt", ".fasta", ".nwk", ".pdb", ".tsv", ".html")


# ======================================================================
# Ersatz für scipy.spatial.cKDTree (scipy ist im Browser ein Download von ~30 MB)
# ======================================================================

class GitterSuche:
    """Nachbarsuche über ein Würfelgitter, Ersatz für cKDTree(xyz).query_ball_point(punkte, r).
    Liefert für jeden Punkt die Indizes aller Punkte im Abstand ≤ r, wie scipy."""

    def __init__(self, xyz):
        import numpy as np
        self.xyz = np.asarray(xyz, dtype=float)

    def query_ball_point(self, punkte, r):
        import numpy as np
        xyz, punkte = self.xyz, np.asarray(punkte, dtype=float)
        if len(xyz) == 0:
            return [[] for _ in range(len(punkte))]
        ursprung = xyz.min(0)
        gitter = {}
        for i, z in enumerate(map(tuple, np.floor((xyz - ursprung) / r).astype(np.int64).tolist())):
            gitter.setdefault(z, []).append(i)
        gitter = {z: np.array(v, dtype=np.int64) for z, v in gitter.items()}
        gruppen = {}
        for i, z in enumerate(map(tuple, np.floor((punkte - ursprung) / r).astype(np.int64).tolist())):
            gruppen.setdefault(z, []).append(i)
        ergebnis = [[] for _ in range(len(punkte))]
        nachbarzellen = [(a, b, c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)]
        for (x, y, z), idx in gruppen.items():
            teile = [gitter[k] for k in ((x + a, y + b, z + c) for a, b, c in nachbarzellen) if k in gitter]
            if not teile:
                continue
            kandidaten = np.concatenate(teile)
            d2 = ((punkte[np.array(idx)][:, None, :] - xyz[kandidaten][None, :, :]) ** 2).sum(-1)
            for zeile, i in enumerate(idx):
                ergebnis[i] = kandidaten[d2[zeile] <= r * r].tolist()
        return ergebnis


def _scipy_ersatz(erzwingen=False):
    if not erzwingen:
        try:
            import scipy.spatial  # noqa: F401
            return
        except ImportError:
            pass
    scipy = types.ModuleType("scipy")
    spatial = types.ModuleType("scipy.spatial")
    spatial.cKDTree = GitterSuche
    scipy.spatial = spatial
    sys.modules["scipy"] = scipy
    sys.modules["scipy.spatial"] = spatial


# ======================================================================
# Netz: Antworten kommen von der App
# ======================================================================

class NetzBenoetigt(BaseException):
    """Ein Schritt braucht eine Antwort aus dem Internet, die noch nicht im Zwischenspeicher liegt.
    BaseException statt Exception, damit die Fehlerbehandlung in analyse.py sie nicht abfängt."""

    def __init__(self, anfrage):
        super().__init__(anfrage["url"])
        self.anfrage = anfrage


NETZ = {}


def _schluessel(url, daten=None):
    return url if daten is None else url + "\n" + json.dumps(daten, sort_keys=True, ensure_ascii=False)


def netz_eintragen(antworten_json):
    """Antworten der App eintragen: [{schluessel, status, b64} oder {schluessel, fehler}]."""
    for a in json.loads(antworten_json):
        NETZ[a["schluessel"]] = a
    return json.dumps({"anzahl": len(NETZ)})


def _antwort(url, daten=None):
    k = _schluessel(url, daten)
    a = NETZ.get(k)
    if a is None:
        raise NetzBenoetigt({"schluessel": k, "url": url, "methode": "GET" if daten is None else "POST",
                             "daten": None if daten is None else json.dumps(daten)})
    if a.get("fehler"):
        raise ConnectionError(f"Keine Verbindung zu {url.split('/')[2]} ({a['fehler']}).")
    status = int(a.get("status") or 200)
    if status >= 400:
        raise urllib.error.HTTPError(url, status, f"HTTP {status}", None, None)
    return base64.b64decode(a.get("b64") or "")


def _hole(url, zeitlimit=60):
    roh = _antwort(url)
    if url.endswith(".gz"):
        roh = gzip.decompress(roh)
    return roh.decode("utf-8", errors="replace")


def _post_json(url, daten, zeitlimit=60):
    text = _antwort(url, daten).decode("utf-8", errors="replace")
    return json.loads(text) if text.strip() else {}


def _lade_von_ncbi(accessions, ordner):
    return [(a, "nicht geladen (die App lädt NCBI-Daten beim Hinzufügen, dafür braucht sie Internet)")
            for a in accessions]


_ORIGINAL = {}
_VIEWER = []


def _ansicht_3d_platzhalter(S, pdb_text, kette=None, bindestelle=(), positionen=(), merkmale=(), hoehe=520,
                            max_beschriftungen=12):
    """Statt HTML mit <script> (läuft in der App nicht) eine Beschreibung, die die App mit 3Dmol zeichnet."""
    import struktur as st
    zeilen = [z for z in pdb_text.splitlines()
              if z.startswith(("ATOM", "HETATM", "TER", "HELIX", "SHEET", "MODEL", "ENDMDL"))
              and z[17:20].strip() not in ("HOH", "WAT", "DOD")]
    modell = []
    for z in zeilen:                         # nur das erste Modell
        modell.append(z)
        if z.startswith("ENDMDL"):
            break
    labels = []
    for j, text in (positionen if len(positionen) <= max_beschriftungen else []):
        r = S["reste"][j]
        labels.append({"text": text, "sel": {"chain": r["kette"], "resi": r["nr"], "atom": "CA"}})
    _VIEWER.append({
        "pdb": "\n".join(modell), "alphafold": bool(S["alphafold"]), "kette": kette,
        "liganden": sorted({S["reste"][j]["name"] for j in S["liganden"]}),
        "bindestelle": st._js_auswahl(S, bindestelle),
        "merkmale": st._js_auswahl(S, [j for j, _t in merkmale]),
        "positionen": st._js_auswahl(S, [j for j, _t in positionen]),
        "labels": labels})
    return f'<div class="viewer3d" data-nr="{len(_VIEWER) - 1}"></div>'


def einrichten():
    """Einmal nach dem Import: Netzfunktionen umleiten, scipy ersetzen, Zwischenspeicher festlegen."""
    _scipy_ersatz()
    import werkzeuge
    import analyse
    import struktur
    if not _ORIGINAL:
        _ORIGINAL.update(hole=struktur._hole, post=struktur._post_json, ncbi=werkzeuge.lade_von_ncbi,
                         ansicht=struktur.ansicht_3d_html)
    struktur._hole = _hole
    struktur._post_json = _post_json
    werkzeuge.lade_von_ncbi = _lade_von_ncbi
    analyse.lade_von_ncbi = _lade_von_ncbi
    struktur.ansicht_3d_html = _ansicht_3d_platzhalter
    analyse.STRUKTUR_ORDNER = os.path.join(ARBEIT, "strukturen")
    os.makedirs(analyse.STRUKTUR_ORDNER, exist_ok=True)
    return json.dumps({"ok": True, "python": sys.version.split()[0]})


# ======================================================================
# Dateien erkennen und umwandeln
# ======================================================================

_AS = set("ACDEFGHIKLMNPQRSTVWYBXZJUO*")
_NT = set("ACGTUN")
_ACC = r"(?:[A-Z]{1,6}_?\d{5,9}(?:\.\d+)?|[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})"
_ACC_ZEILE = re.compile(r"^(" + _ACC + r")\s*(?:=\s*(.*))?$")
_UNIPROT = re.compile(r"^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$")


def art_der_sequenz(seq):
    """'dna' (auch RNA), 'protein' oder None."""
    buchstaben = [c for c in seq.upper() if c.isalpha() or c == "*"]
    if not buchstaben:
        return None
    if sum(c in _NT for c in buchstaben) / len(buchstaben) >= 0.9:
        return "dna"
    if all(c in _AS for c in buchstaben):
        return "protein"
    return None


def _fasta_eintraege(text):
    eintraege, kopf, teile = [], None, []
    for zeile in text.splitlines():
        z = zeile.strip()
        if not z or z.startswith(";"):
            continue
        if z.startswith(">"):
            if kopf is not None:
                eintraege.append((kopf, "".join(teile)))
            kopf, teile = z[1:].strip() or f"Sequenz_{len(eintraege) + 1}", []
        elif kopf is not None:
            teile.append("".join(z.split()))
    if kopf is not None:
        eintraege.append((kopf, "".join(teile)))
    return eintraege


def _genbank_eintraege(text):
    eintraege = []
    for block in re.split(r"^//\s*$", text, flags=re.M):
        if "LOCUS" not in block or "ORIGIN" not in block:
            continue
        acc = re.search(r"^VERSION\s+(\S+)", block, re.M) or re.search(r"^ACCESSION\s+(\S+)", block, re.M)
        definition = re.search(r"^DEFINITION\s+(.*?)\n(?=\S)", block, re.M | re.S)
        name = (acc.group(1) if acc else f"Sequenz_{len(eintraege) + 1}")
        if definition:
            name += " " + " ".join(definition.group(1).split()).rstrip(".")
        seq = re.sub(r"[^A-Za-z*]", "", block.split("\nORIGIN", 1)[1])
        eintraege.append((name, seq))
    return eintraege


def _embl_eintraege(text):
    eintraege = []
    for block in re.split(r"^//\s*$", text, flags=re.M):
        if not re.search(r"^ID\s", block, re.M) or not re.search(r"^SQ\s", block, re.M):
            continue
        acc = re.search(r"^AC\s+(\S+?);", block, re.M)
        de = " ".join(m.group(1).strip() for m in re.finditer(r"^DE\s+(.*)$", block, re.M))
        name = (acc.group(1) if acc else f"Sequenz_{len(eintraege) + 1}") + (" " + de if de else "")
        seq = re.sub(r"[^A-Za-z*]", "", re.split(r"^SQ.*$", block, maxsplit=1, flags=re.M)[1])
        eintraege.append((name.strip(), seq))
    return eintraege


def _dateiname(name, endung=".fasta"):
    stamm = re.sub(r"\.(fasta|fa|fna|fas|ffn|faa|txt|gb|gbk|genbank|embl|seq)$", "", os.path.basename(name),
                   flags=re.I)
    stamm = re.sub(r"[^A-Za-z0-9._-]+", "_", stamm).strip("._") or "sequenzen"
    return stamm[:60] + endung


def _als_fasta(eintraege):
    zeilen = []
    for kopf, seq in eintraege:
        zeilen.append(">" + kopf)
        zeilen.extend(seq[i:i + 70] for i in range(0, len(seq), 70))
    return "\n".join(zeilen) + "\n"


def lies_accessions(text):
    """accessions.txt-Zeilen 'NM_000518.5 = Mensch HBB  # Kommentar' → [(acc, anzeigename)]."""
    liste = []
    for zeile in text.splitlines():
        inhalt = zeile.split("#")[0].strip()
        if not inhalt:
            continue
        acc, _, anzeige = inhalt.partition("=")
        if acc.strip():
            liste.append((acc.strip(), anzeige.strip()))
    return liste


def _ist_accession_liste(text):
    zeilen = [z.split("#")[0].strip() for z in text.splitlines()]
    zeilen = [z for z in zeilen if z]
    if not zeilen:
        return None
    eintraege = []
    for z in zeilen:
        m = _ACC_ZEILE.match(z)
        if m:
            eintraege.append((m.group(1), (m.group(2) or "").strip()))
            continue
        teile = [t for t in re.split(r"[\s,;]+", z) if t]
        if teile and all(re.fullmatch(_ACC, t) for t in teile):
            eintraege.extend((t, "") for t in teile)
            continue
        return None
    return eintraege


def pruefe_dateien(dateien_json):
    """Neue Dateien erkennen und in Projektdateien umwandeln.
    Eingabe: [{name, text}]. Ausgabe: [{pfad, text, art, anzahl, laenge, namen, hinweis}].
    art: dna, protein, accessions, rezept, einstellungen, liesmich, unbekannt."""
    import analyse
    teile = []
    for d in json.loads(dateien_json):
        name, text = d.get("name") or "eingefuegt.fasta", (d.get("text") or "").replace("\r\n", "\n")
        klein = name.lower()
        roh = text.strip()
        if not roh:
            teile.append({"art": "unbekannt", "name": name, "hinweis": "Die Datei ist leer."})
            continue
        if klein.endswith(".json") or klein == "einstellungen.json":
            try:
                werte = json.loads(roh)
                unbekannt = [k for k in werte if k not in analyse.STANDARD]
                if unbekannt:
                    raise ValueError("unbekannte Einstellungen: " + ", ".join(unbekannt))
                teile.append({"art": "einstellungen", "name": name, "pfad": "daten/einstellungen.json",
                              "text": json.dumps(werte, ensure_ascii=False, indent=2) + "\n",
                              "anzahl": len(werte), "namen": list(werte)[:8]})
            except Exception as fehler:
                teile.append({"art": "unbekannt", "name": name, "hinweis": f"Keine gültigen Einstellungen ({fehler})."})
            continue
        if klein.endswith(".md"):
            teile.append({"art": "liesmich", "name": name, "pfad": "daten/LIESMICH.md", "text": roh + "\n"})
            continue
        if klein == "varianten.txt" or re.search(r"^\s*BASIS\s*:", roh, re.M | re.I):
            n = sum(1 for z in roh.splitlines()
                    if z.split("#")[0].strip() and not z.strip().upper().startswith("BASIS:"))
            teile.append({"art": "rezept", "name": name, "pfad": "daten/varianten.txt", "text": roh + "\n",
                          "anzahl": n})
            continue
        if roh.startswith("LOCUS"):
            eintraege, herkunft = _genbank_eintraege(roh), "GenBank"
        elif re.match(r"^ID\s", roh):
            eintraege, herkunft = _embl_eintraege(roh), "EMBL"
        elif roh.startswith(">"):
            eintraege, herkunft = _fasta_eintraege(roh), "FASTA"
        else:
            acc = _ist_accession_liste(roh)
            if acc:
                teile.append({"art": "accessions", "name": name, "eintraege": [list(e) for e in acc],
                              "anzahl": len(acc), "namen": [a for a, _n in acc][:8]})
                continue
            nur = re.sub(r"[\s\d]", "", roh)
            if len(nur) >= 10 and re.fullmatch(r"[A-Za-z*]+", nur):
                stamm = _dateiname(name, "")
                eintraege, herkunft = [(stamm, nur)], "Text"
            else:
                teile.append({"art": "unbekannt", "name": name,
                              "hinweis": "Kein bekanntes Format (FASTA, GenBank, EMBL, reine Sequenz, Liste von "
                                         "NCBI-Nummern, varianten.txt, einstellungen.json)."})
                continue
        eintraege = [(k, s) for k, s in eintraege if s]
        if not eintraege:
            teile.append({"art": "unbekannt", "name": name, "hinweis": f"In der {herkunft}-Datei steht keine Sequenz."})
            continue
        gruppen = {"dna": [], "protein": [], None: []}
        for k, s in eintraege:
            gruppen[art_der_sequenz(s)].append((k, s))
        for art, liste in (("dna", gruppen["dna"]), ("protein", gruppen["protein"])):
            if not liste:
                continue
            ordner = "daten" if art == "dna" else "proteine"
            if herkunft == "FASTA" and len(liste) == len(eintraege):
                inhalt = roh + "\n"                       # Original behalten (Kopfzeilen, Zeilenlänge)
            else:
                inhalt = _als_fasta([(k, s.upper()) for k, s in liste])
            endung = ".fasta" if (art == "dna" or not gruppen["dna"]) else "_protein.fasta"
            teile.append({"art": art, "name": name, "pfad": f"{ordner}/{_dateiname(name, endung)}", "text": inhalt,
                          "anzahl": len(liste), "laenge": sum(len(s) for _k, s in liste),
                          "namen": [k.split()[0] for k, _s in liste][:8], "format": herkunft})
        if gruppen[None]:
            teile.append({"art": "unbekannt", "name": name,
                          "hinweis": f"{len(gruppen[None])} Einträge sind weder DNA noch Protein: "
                                     + ", ".join(k.split()[0] for k, _s in gruppen[None][:5])})
    return json.dumps(teile, ensure_ascii=False)


# ======================================================================
# Projekt: Profil und Plan
# ======================================================================

def _ordner(pid):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", pid):
        raise ValueError("ungültige Projekt-ID")
    return os.path.join(ARBEIT, "projekte", pid)


def dateien_setzen(pid, dateien_json):
    """Schreibt die Datendateien eines Projekts neu: {pfad: text} mit pfad 'daten/…' oder 'proteine/…'."""
    o = _ordner(pid)
    for unter in ("daten", "proteine"):
        shutil.rmtree(os.path.join(o, unter), ignore_errors=True)
        os.makedirs(os.path.join(o, unter), exist_ok=True)
    for pfad, text in json.loads(dateien_json).items():
        unter, _, name = pfad.partition("/")
        if unter not in ("daten", "proteine") or not name or "/" in name or name.startswith("."):
            continue
        with open(os.path.join(o, unter, name), "w", encoding="utf-8") as f:
            f.write(text)
    return json.dumps({"ok": True})


def lies_proteine(ordner):
    """Proteinsequenzen aus allen FASTA-Dateien eines Ordners: [(name, sequenz, datei)]."""
    from werkzeuge import beschriftung
    ergebnis, gesehen = [], set()
    if not os.path.isdir(ordner):
        return ergebnis
    for datei in sorted(os.listdir(ordner)):
        if not datei.lower().endswith((".fasta", ".fa", ".faa", ".fas", ".txt")):
            continue
        with open(os.path.join(ordner, datei), encoding="utf-8", errors="replace") as f:
            for kopf, seq in _fasta_eintraege(f.read()):
                name = beschriftung(kopf)
                eindeutig, zaehler = name, 2
                while eindeutig in gesehen:
                    eindeutig, zaehler = f"{name}_{zaehler}", zaehler + 1
                gesehen.add(eindeutig)
                seq = re.sub(r"[^A-Za-z*]", "", seq).upper().rstrip("*")
                if seq:
                    ergebnis.append((eindeutig, seq, datei))
    return ergebnis


def _profil(pid):
    from werkzeuge import lese_ordner, gc_gehalt
    o = _ordner(pid)
    d, pdir = os.path.join(o, "daten"), os.path.join(o, "proteine")
    acc_datei = os.path.join(d, "accessions.txt")
    acc_liste = []
    if os.path.exists(acc_datei):
        with open(acc_datei, encoding="utf-8") as f:
            acc_liste = lies_accessions(f.read())
    anzeige = {a + ".fasta": f"{n} ({a})" for a, n in acc_liste if n}
    seqs, herkunft = lese_ordner(d) if os.path.isdir(d) else ({}, {})
    dna = [{"name": anzeige.get(herkunft[n], n), "datei": herkunft[n], "laenge": len(s),
            "gc": round(gc_gehalt(s), 1), "seq": s} for n, s in seqs.items() if s]
    reihenfolge = {a + ".fasta": i for i, (a, _n) in enumerate(acc_liste)}
    dna.sort(key=lambda x: reihenfolge.get(x["datei"], len(reihenfolge)))
    proteine = [{"name": n, "datei": datei, "laenge": len(s), "seq": s} for n, s, datei in lies_proteine(pdir)]
    acc = [{"acc": a, "name": n, "geladen": os.path.exists(os.path.join(d, a + ".fasta"))
            or os.path.exists(os.path.join(pdir, a + ".fasta"))} for a, n in acc_liste]
    rezept = None
    if os.path.exists(os.path.join(d, "varianten.txt")):
        from werkzeuge import lese_varianten_rezept
        try:
            basis, rezepte = lese_varianten_rezept(os.path.join(d, "varianten.txt"))
            rezept = {"basis": basis, "anzahl": len(rezepte), "namen": [r[0] for r in rezepte][:12]}
        except Exception as fehler:
            rezept = {"basis": None, "anzahl": 0, "fehler": str(fehler)}
    einstellungen = {}
    if os.path.exists(os.path.join(d, "einstellungen.json")):
        try:
            with open(os.path.join(d, "einstellungen.json"), encoding="utf-8") as f:
                einstellungen = json.load(f)
        except Exception:
            einstellungen = {}
    liesmich = ""
    if os.path.exists(os.path.join(d, "LIESMICH.md")):
        with open(os.path.join(d, "LIESMICH.md"), encoding="utf-8") as f:
            liesmich = f.read().strip()
    return {"dna": dna, "proteine": proteine, "accessions": acc, "rezept": rezept, "einstellungen": einstellungen,
            "liesmich": liesmich}


def profil(pid):
    P = _profil(pid)
    for x in P["dna"] + P["proteine"]:
        x.pop("seq")
    return json.dumps(P, ensure_ascii=False)


def _aehnlich(seqs, k=11, schwelle=0.08):
    """Gibt es zur ersten Sequenz eine sehr ähnliche (≥ ca. 80 % Identität)? Schätzung über gemeinsame k-mere:
    Bei Identität p teilen zwei Sequenzen ungefähr den Anteil p^k ihrer k-mere (0,8^11 ≈ 0,085)."""
    from werkzeuge import kmer_menge, reverse_complement
    if len(seqs) < 2:
        return False
    a = kmer_menge(seqs[0], k)
    if not a:
        return False
    for s in seqs[1:8]:
        for kandidat in (s, reverse_complement(s)):
            b = kmer_menge(kandidat, k)
            if b and len(a & b) / min(len(a), len(b)) >= schwelle:
                return True
    return False


def plane(pid):
    """Welche Analysen passen zu den Daten? [{typ, titel, grund, netz}] in sinnvoller Reihenfolge."""
    from werkzeuge import protein_aus_dna
    import analyse
    P = _profil(pid)
    E = dict(analyse.STANDARD)
    E.update({k: v for k, v in P["einstellungen"].items() if k in E})
    dna, prot = P["dna"], P["proteine"]
    vorschlaege = []

    def dazu(typ, grund, netz=False):
        vorschlaege.append({"typ": typ, "titel": TYPEN[typ]["titel"], "grund": grund, "netz": netz})
    gene = []                                   # Proteinlänge je Sequenz mit eindeutigem Gen (wie im Protein-Vergleich)
    for x in dna[:40]:
        if x["laenge"] > 50_000:
            continue
        protein, cds = protein_aus_dna(x["seq"], min_as=30)
        if protein and (cds[1] - cds[0] + 1) / x["laenge"] >= 0.5:
            gene.append(len(protein))
    if dna:
        laengen = [x["laenge"] for x in dna]
        basen = f"{sum(laengen):,}".replace(",", ".")
        dazu("uebersicht", f"{len(dna)} DNA-Sequenz(en) mit {basen} Basen: Länge, GC-Gehalt und offene Leseraster")
        alignierbar = [x for x in dna if x["laenge"] <= E["MAX_ALIGN_LAENGE"]]
        if len(alignierbar) >= 2:
            dazu("alignment", f"{len(dna)} Sequenzen lassen sich paarweise vergleichen (globales Alignment)")
        rezept = P["rezept"] and P["rezept"].get("anzahl")
        if rezept:
            dazu("varianten", f"Mutations-Rezept mit {rezept} bekannten Varianten")
        elif gene and len(alignierbar) >= 2 and _aehnlich([x["seq"] for x in alignierbar]):
            dazu("varianten", "Sehr ähnliche Sequenzen mit Gen: Mutationen gegenüber der Referenz und ihre Wirkung "
                              "auf das Protein")
    n_proteine = len(gene) + len(prot) + (P["rezept"]["anzahl"] if P["rezept"] and gene else 0)
    if prot or (gene and len(gene) >= max(1, len([x for x in dna if x["laenge"] <= 50_000]) // 2)):
        teile = []
        if gene:
            teile.append(f"{len(gene)} Sequenz(en) enthalten ein Gen")
        if prot:
            teile.append(f"{len(prot)} Proteinsequenz(en)")
        dazu("protein", " und ".join(teile) + (": Proteine vergleichen und Kennzahlen berechnen"
                                               if n_proteine >= 2 else ": Kennzahlen des Proteins"))
        laenge = (gene or [x["laenge"] for x in prot])[0]
        if E["STRUKTUR"] or E["UNIPROT"] or laenge <= 1500:
            dazu("struktur", ("Struktur " + str(E["STRUKTUR"]) + " ist in dieser Analyse eingestellt") if E["STRUKTUR"]
                 else f"Protein mit {laenge} Aminosäuren: passende 3D-Struktur in der PDB suchen", netz=True)
    if dna:
        kurz = [x for x in dna if x["laenge"] <= 300_000]
        if kurz:
            dazu("primer", f"{len(kurz)} DNA-Sequenz(en): PCR-Primer für ein Ziel entwerfen und Restriktionskarte zeichnen")
    if len(dna) >= 3:
        dazu("stammbaum", f"{len(dna)} Sequenzen: Verwandtschaft als Stammbaum (UPGMA und Neighbor-Joining)")
    elif len(prot) >= 3 and not dna:
        dazu("stammbaum", f"{len(prot)} Proteine: Stammbaum aus den Protein-Alignments")
    return json.dumps({"vorschlaege": vorschlaege, "anzahl_dna": len(dna), "anzahl_proteine": len(prot),
                       "fehlend": [a["acc"] for a in P["accessions"] if not a["geladen"]]}, ensure_ascii=False)


# ======================================================================
# Eine Analyse ("Thread") ausführen
# ======================================================================

def _uebersicht_html(R, proteine):
    from bericht import (_e, _tabelle, _abbildung, laenge_gc_abbildung, orf_karte_abbildung, daten_laenge_gc,
                         daten_orfs)
    h = []
    seqs = R.get("sequenzen") or []
    if R.get("beschreibung"):
        for absatz in R["beschreibung"].split("\n\n"):
            if not absatz.startswith("#"):
                h.append(f"<p>{_e(absatz)}</p>")
    for w in R.get("warnungen", []):
        h.append(f'<div class="warnung">⚠️ {_e(w)}</div>')
    if seqs:
        basen = sum(s["laenge"] for s in seqs)
        gc = sum(s["gc"] * s["laenge"] for s in seqs) / max(1, basen)
        kacheln = [(len(seqs), "DNA-Sequenzen"), (f"{basen:,}".replace(",", "."), "Basen insgesamt"),
                   (sum(len(s.get("orfs", [])) for s in seqs), "ORFs gefunden"), (f"{gc:.1f} %", "GC-Gehalt")]
        h.append('<div class="kacheln">' + "".join(
            f'<div class="kachel"><div class="zahl">{_e(z)}</div><div class="text">{t}</div></div>'
            for z, t in kacheln) + "</div>")
        h.append("<h3>Sequenzen, GC-Gehalt und ORFs</h3>")
        h.append(_tabelle(["Name", "Datei", "Länge (bp)", "GC %", "N", "ORFs", "Längster ORF (AS)", "Anteil in ORFs"],
                          [[_e(s["name"]), _e(s["datei"]), f"{s['laenge']:,}".replace(",", "."), f"{s['gc']:.1f}",
                            f"{s['N']:,}".replace(",", "."), len(s.get("orfs", [])), s.get("laengster_orf", 0),
                            f"{s.get('orf_anteil', 0):.0f} %"] for s in seqs], zahlspalten=(2, 3, 4, 5, 6, 7)))
        h.append(_abbildung("laenge_gc", daten_laenge_gc(R), lambda: laenge_gc_abbildung(R), "Länge und GC-Gehalt"))
        if any(s.get("orfs") for s in seqs):
            E = R["einstellungen"]
            h.append(f'<p class="leise">ORF-Karte: jedes Kästchen ist ein offenes Leseraster ab '
                     f'{E["ORF_MIN_AMINOSAEUREN"]} Aminosäuren (Startcodon {"/".join(E["STARTCODONS"])}), '
                     f'aufgeteilt auf die 6 Leseraster. Nicht jeder ORF ist ein echtes Gen.</p>')
            h.append(_abbildung("orfs", daten_orfs(R), lambda: orf_karte_abbildung(R), "ORF-Karte"))
    if proteine:
        h.append("<h3>Proteinsequenzen</h3>")
        h.append(_tabelle(["Name", "Datei", "Länge (AS)"],
                          [[_e(n), _e(datei), len(s)] for n, s, datei in proteine], zahlspalten=(2,)))
    if not seqs and not proteine:
        h.append('<div class="box">Keine Sequenzen vorhanden.</div>')
    return "\n".join(h)


def _proteinbaum(R, E, ausgabe_ordner, B):
    """Stammbaum aus Protein-Alignments: p-Distanz mit Poisson-Korrektur d = −ln(1 − p)."""
    from werkzeuge import upgma, neighbor_joining, baum_als_text, newick
    P = R.get("protein") or {}
    namen = [e["name"] for e in P.get("proteine", []) if e["protein"]]
    if len(namen) < 3 or not P.get("paare"):
        B("Für einen Stammbaum braucht man mindestens 3 Proteine.")
        return None
    T = {"warnungen": [], "methode": "Poisson-korrigierte p-Distanz aus den Protein-Alignments (BLOSUM62)"}
    D = {n: {n: 0.0} for n in namen}
    for p in P["paare"]:
        anteil = min(0.99, 1 - p["identitaet"] / 100)
        D[p["a"]][p["b"]] = D[p["b"]][p["a"]] = -math.log(1 - anteil)
    namen = [n for n in namen if all(m in D[n] for m in namen)]
    T["distanzen"] = D
    aussen = E["AUSSENGRUPPE"]
    if aussen and not set(aussen) <= set(namen):
        T["warnungen"].append(f"Außengruppe {aussen} nicht in den Daten gefunden; NJ wird am ersten Namen bewurzelt.")
        aussen = None
    T["aussengruppe"] = aussen
    T["upgma"] = upgma(namen, D)
    T["nj"] = neighbor_joining(namen, D, aussen)
    B.titel("7. STAMMBAUM (Proteine)")
    B(f"Methode: {T['methode']}")
    B("\nUPGMA:")
    B(baum_als_text(T["upgma"]))
    B("\nNeighbor-Joining:")
    B(baum_als_text(T["nj"]))
    for art in ("upgma", "nj"):
        with open(os.path.join(ausgabe_ordner, f"baum_{art}.nwk"), "w") as f:
            f.write(newick(T[art]) + ";\n")
    return T


def _bereich(werte):
    """Prozentbereich, z. B. "68–100 %"; gleiche Werte nur einmal."""
    lo, hi = f"{min(werte):.0f}", f"{max(werte):.0f}"
    return f"{lo} %" if lo == hi else f"{lo}–{hi} %"


def _kennzahlen(typ, R):
    k = []
    seqs = R.get("sequenzen") or []
    if typ == "uebersicht":
        k = [("Sequenzen", len(seqs)), ("Basen", f"{sum(s['laenge'] for s in seqs):,}".replace(",", ".")),
             ("ORFs", sum(len(s.get("orfs", [])) for s in seqs))]
    elif typ == "alignment":
        paare = R.get("paare") or []
        if paare:
            werte = [p["identitaet"] for p in paare]
            k = [("Paare", len(paare)), ("Identität", _bereich(werte))]
        else:
            k = [("Paare", 0)]
    elif typ == "varianten":
        V = R.get("varianten") or {}
        alle = [v for e in V.get("ergebnisse", []) for v in e["varianten"]]
        k = [("Varianten", len(alle))]
        try:
            from bericht import wirkung_kategorie
            arten = {}
            for v in alle:
                a = wirkung_kategorie(v)
                arten[a] = arten.get(a, 0) + 1
            k += sorted(arten.items(), key=lambda x: -x[1])[:4]
        except Exception:
            k.append(("Sequenzen", len(V.get("ergebnisse", []))))
    elif typ == "protein":
        P = R.get("protein") or {}
        mit = [e for e in P.get("proteine", []) if e["protein"]]
        k = [("Proteine", len(mit))]
        if P.get("vergleiche"):
            werte = [v["identitaet"] for v in P["vergleiche"]]
            k.append(("Identität", _bereich(werte)))
        elif mit and mit[0].get("kennzahlen"):
            k.append(("Masse", f"{mit[0]['kennzahlen']['masse'] / 1000:.1f} kDa"))
    elif typ == "struktur":
        T = R.get("struktur") or {}
        if T.get("kennung"):
            k = [("Struktur", T["kennung"])]
            if T.get("alphafold"):
                k.append(("Quelle", "AlphaFold"))
            elif T.get("aufloesung"):
                k.append(("Auflösung", f"{T['aufloesung']:.1f} Å".replace(".", ",")))
            if T.get("positionen"):
                k.append(("Positionen", len(T["positionen"])))
            elif T.get("bindestellen"):
                k.append(("Bindestellen", len(T["bindestellen"])))
        else:
            k = [("Struktur", "keine")]
    elif typ == "primer":
        paare = R.get("paare") or []
        if paare:
            b = paare[0]
            k = [("Paare", len(paare)), ("Produkt", f"{b['produkt']:,} bp".replace(",", ".")),
                 ("Tm", f"{b['f']['tm']:.1f} / {b['r']['tm']:.1f} °C".replace(".", ",")),
                 ("Einzelschneider", len(R.get("einzelschneider") or []))]
        else:
            k = [("Paare", 0)]
    elif typ == "stammbaum":
        T = R.get("baum")
        k = [("Blätter", len((T or {}).get("distanzen", {}))), ("Methode", "Alignment" if T and
                                                                 "Alignment" in T["methode"] else "k-mer")] if T else []
    einzahl = {"Sequenzen": "Sequenz", "Varianten": "Variante", "Proteine": "Protein", "Paare": "Paar",
               "Blätter": "Blatt", "Positionen": "Position", "Bindestellen": "Bindestelle", "ORFs": "ORF"}
    return [{"name": einzahl.get(n, n) if str(w) == "1" else n, "wert": str(w)} for n, w in k]


def _dateien(ordner, max_bytes=8_000_000):
    liste = []
    if not os.path.isdir(ordner):
        return liste
    for name in sorted(os.listdir(ordner)):
        pfad = os.path.join(ordner, name)
        if not os.path.isfile(pfad) or os.path.getsize(pfad) > max_bytes:
            continue
        if name.lower().endswith(TEXT_ENDUNGEN):
            with open(pfad, encoding="utf-8", errors="replace") as f:
                liste.append({"name": name, "text": f.read()})
        else:
            with open(pfad, "rb") as f:
                liste.append({"name": name, "b64": base64.b64encode(f.read()).decode()})
    return liste


# ======================================================================
# Primer-Design und Restriktionskarte
# ======================================================================

def _primer_einstellungen(einstellungen_json):
    import primer as pm
    roh = json.loads(einstellungen_json or "{}")
    E = {}
    for k, v in roh.items():
        if k not in pm.STANDARD or v in (None, ""):
            continue
        if k == "BEREICH" and isinstance(v, (list, tuple)) and len(v) == 2:
            E[k] = [int(v[0]), int(v[1])]
        elif k in ("PRIMER_MIN", "PRIMER_MAX", "SPIEL", "PRODUKT_MIN", "PRODUKT_MAX", "PAARE"):
            E[k] = int(v)
        elif k in ("TM_MIN", "TM_MAX", "TM_UNTERSCHIED", "GC_MIN", "GC_MAX"):
            E[k] = float(v)
        else:
            E[k] = v
    return E


def _primer_analyse(daten, aus, einstellungen_json, proteine):
    """Entwirft Primer für eine Sequenz des Projekts und baut die Restriktionskarte."""
    import primer as pm
    from werkzeuge import lese_ordner
    sequenzen, _herkunft = lese_ordner(daten)
    sequenzen = {n: s for n, s in sequenzen.items() if s and art_der_sequenz(s) == "dna"}
    if not sequenzen:
        return {"name": "", "laenge": 0, "paare": [], "namen": [], "einstellungen": {},
                "warnungen": ["In dieser Analyse ist keine DNA-Sequenz. Primer lassen sich nur für DNA entwerfen."],
                "text": "Keine DNA-Sequenz vorhanden."}
    E = _primer_einstellungen(einstellungen_json)
    namen = list(sequenzen)
    ziel = E.get("ZIEL") if E.get("ZIEL") in sequenzen else namen[0]
    andere = {n: s for n, s in sequenzen.items() if n != ziel}
    R = pm.entwirf_primer(sequenzen[ziel], E, weitere_sequenzen=andere, name=ziel)
    R["namen"] = namen
    R["text"] = pm.text_bericht(R)
    R["einstellungen"] = {k: v for k, v in R.get("einstellungen", {}).items() if v not in (None, "")}
    R["einstellungen"]["ZIEL"] = ziel
    # Dateien zum Mitnehmen
    if R.get("paare"):
        zeilen = ["Paar;Richtung;Sequenz 5'->3';Laenge;Tm (C);GC (%);Position;Produkt (bp)"]
        for i, p in enumerate(R["paare"], 1):
            for rolle, kurz in (("f", "vorwaerts"), ("r", "rueckwaerts")):
                x = p[rolle]
                zeilen.append(f"{i};{kurz};{x['seq']};{x['laenge']};{x['tm']:.1f};{x['gc']:.0f};"
                              f"{x['von']}-{x['bis']};{p['produkt']}")
        with open(os.path.join(aus, "primer.csv"), "w", encoding="utf-8") as f:
            f.write("\n".join(zeilen) + "\n")
        with open(os.path.join(aus, "amplikon.fasta"), "w", encoding="utf-8") as f:
            f.write(f">{ziel}_Amplikon_{R['paare'][0]['f']['von']}-{R['paare'][0]['r']['bis']}\n")
            amp = R.get("amplikon", "")
            for i in range(0, len(amp), 70):
                f.write(amp[i:i + 70] + "\n")
    if R.get("schnittstellen"):
        zeilen = ["Enzym;Erkennungsstelle;Schnitte;Positionen"]
        import primer as pm2
        for name, pos in sorted(R["schnittstellen"].items()):
            zeilen.append(f"{name};{pm2.ENZYME[name][0]};{len(pos)};" + " ".join(str(x) for x in pos[:200]))
        with open(os.path.join(aus, "restriktionskarte.csv"), "w", encoding="utf-8") as f:
            f.write("\n".join(zeilen) + "\n")
    return R


def _primer_karte_svg(R, breite=760, hoehe=92):
    """Einfache Karte: Sequenz als Balken, Zielbereich, Amplikon und Einzelschneider."""
    from bericht import _e
    L = max(1, R.get("laenge", 1))
    x = lambda p: 10 + (breite - 20) * min(max(p, 0), L) / L
    t = [f'<svg class="primer-karte" viewBox="0 0 {breite} {hoehe}" width="100%" height="{hoehe}" role="img" '
         f'aria-label="Karte der Sequenz mit Zielbereich und Schnittstellen">']
    t.append(f'<rect x="10" y="44" width="{breite - 20}" height="8" rx="4" fill="currentColor" opacity="0.18"/>')
    z = R.get("ziel")
    if z:
        t.append(f'<rect x="{x(z["start"]):.1f}" y="40" width="{max(2, x(z["ende"]) - x(z["start"])):.1f}" '
                 f'height="16" rx="4" fill="var(--akzent, #e2572c)" opacity="0.65"/>')
    if R.get("paare"):
        p = R["paare"][0]
        t.append(f'<rect x="{x(p["f"]["von"]):.1f}" y="34" width="{max(2, x(p["r"]["bis"]) - x(p["f"]["von"])):.1f}" '
                 f'height="28" rx="5" fill="none" stroke="var(--akzent, #e2572c)" stroke-width="1.5"/>')
        t.append(f'<text x="{x(p["f"]["von"]):.1f}" y="30" font-size="11" fill="currentColor">Amplikon '
                 f'{p["produkt"]} bp</text>')
    for name in (R.get("einzelschneider") or [])[:14]:
        pos = R["schnittstellen"][name][0]
        t.append(f'<line x1="{x(pos):.1f}" y1="56" x2="{x(pos):.1f}" y2="70" stroke="currentColor" opacity="0.6"/>')
        t.append(f'<text x="{x(pos):.1f}" y="82" font-size="9" text-anchor="middle" fill="currentColor" '
                 f'opacity="0.75">{_e(name)}</text>')
    t.append(f'<text x="10" y="18" font-size="10" fill="currentColor" opacity="0.6">1</text>')
    t.append(f'<text x="{breite - 10}" y="18" font-size="10" text-anchor="end" fill="currentColor" opacity="0.6">'
             f'{L:,} bp</text>'.replace(",", "."))
    t.append("</svg>")
    return "".join(t)


def _primer_html(R):
    import primer as pm
    from bericht import _e, _tabelle
    h = []
    for w in R.get("warnungen", []):
        h.append(f'<div class="warnung">⚠️ {_e(w)}</div>')
    if not R.get("paare"):
        h.append('<div class="box">Es konnte kein Primerpaar entworfen werden. '
                 'Über „Einstellungen“ lassen sich Tm-Bereich, GC-Bereich, Primerlänge und der erlaubte '
                 'Spielraum um den Zielbereich ändern.</div>')
        return "\n".join(h)
    z = R["ziel"]
    tsd = pm._tausend
    h.append(f'<p class="leise">Sequenz <b>{_e(R["name"])}</b> ({tsd(R["laenge"])} bp). Zielbereich: '
             f'{z["start"]}–{z["ende"]} ({tsd(z["laenge"])} bp), {_e(z["beschreibung"])}.</p>')
    if R.get("gelockert"):
        h.append(f'<div class="box">{_e(R["gelockert"])}</div>')
    if R.get("eingerueckt"):
        v, hi = R["eingerueckt"]
        h.append(f'<div class="box">Am Rand des Zielbereichs gab es keine brauchbaren Primer. Das Produkt lässt '
                 f'vorn {v} bp und hinten {hi} bp des Zielbereichs aus. Zum Klonieren eines vollständigen Gens '
                 f'ist das nicht geeignet: dafür den Zielbereich von Hand setzen oder eine Sequenz mit '
                 f'flankierenden Bereichen nehmen.</div>')
    h.append(_primer_karte_svg(R))

    kopf = ["Paar", "Richtung", "Sequenz 5'→3'", "nt", "Tm (°C)", "GC (%)", "3'-Klammer", "Position", "Produkt (bp)"]
    zeilen = []
    for i, p in enumerate(R["paare"], 1):
        for rolle, kurz in (("f", "vorwärts"), ("r", "rückwärts")):
            x = p[rolle]
            zeilen.append([i if rolle == "f" else "", kurz, f'<span class="mono">{_e(x["seq"])}</span>',
                           x["laenge"], f'{x["tm"]:.1f}'.replace(".", ","), f'{x["gc"]:.0f}',
                           x["klammer"], f'{x["von"]}–{x["bis"]}', p["produkt"] if rolle == "f" else ""])
    h.append(_tabelle(kopf, zeilen, zahlspalten=(3, 4, 5, 6, 8)))

    # Einzelheiten zum besten Paar
    p = R["paare"][0]
    teile = []
    for rolle, kurz in (("f", "Vorwärts")        , ("r", "Rückwärts")):
        x = p[rolle]
        eigen, fremd = x.get("treffer_eigen", 0), x.get("treffer_fremd", 0)
        teile.append(f"<li><b>{kurz}:</b> Haarnadel {x['haarnadel']} bp, Selbstdimer {x['selbstdimer']} bp "
                     f"(am 3'-Ende {x['selbstdimer3']} bp), Bindestellen mit höchstens einer Fehlpaarung: "
                     f"{eigen} in dieser Sequenz"
                     + (f", {fremd} in anderen Sequenzen dieser Analyse" if fremd else "") + "</li>")
    teile.append(f"<li><b>Paar:</b> Kreuzdimer {p['kreuzdimer']} bp (am 3'-Ende {p['kreuzdimer3']} bp), "
                 f"Tm-Unterschied {abs(p['f']['tm'] - p['r']['tm']):.1f} °C</li>".replace(".", ","))
    h.append('<div class="box"><b>Bestes Paar im Detail</b><ul class="liste">' + "".join(teile) + "</ul>"
             '<p class="leise klein">Faustregeln: Haarnadel und Dimer über 4–5 zusammenhängende Basen stören, '
             'am 3\'-Ende schon ab 3. Die Werte sind Basenpaarungen, keine freien Energien.</p></div>')

    if any(p[r].get("klonierung") for r in ("f", "r")):
        kl = []
        for rolle, kurz in (("f", "vorwärts"), ("r", "rückwärts")):
            k = p[rolle].get("klonierung")
            if k:
                kl.append(f'<li>{kurz} mit {_e(k["enzym"])} ({_e(k["stelle"])}): '
                          f'<span class="mono">5\'-{_e(k["seq"])}-3\'</span></li>')
        h.append('<div class="box"><b>Primer mit Schnittstelle für die Klonierung</b><ul class="liste">'
                 + "".join(kl) + '</ul><p class="leise klein">Vorn stehen Schutzbasen, damit das Enzym am Ende '
                 'des PCR-Produkts schneiden kann. Die Schmelztemperatur oben gilt für den Teil, der an die '
                 'Matrize bindet; im ersten Zyklus bindet der Überhang nicht.</p></div>')

    # Restriktionskarte
    S = R.get("schnittstellen") or {}
    if S:
        zeilen = []
        for name in sorted(S, key=lambda n: (len(S[n]), n)):
            pos = S[name]
            zeilen.append([name, f'<span class="mono">{_e(pm.ENZYME[name][0])}</span>', len(pos),
                           ", ".join(str(x) for x in pos[:12]) + (" …" if len(pos) > 12 else "")])
        h.append("<h4>Restriktionskarte (Enzyme mit 6–8 bp Erkennungsstelle)</h4>")
        h.append(_tabelle(["Enzym", "Erkennt", "Schnitte", "Positionen"], zeilen, zahlspalten=(2,)))
        if R.get("einzelschneider"):
            h.append(f'<p class="leise">Einzelschneider (schneiden genau einmal, gut zum Linearisieren): '
                     f'<b>{_e(", ".join(R["einzelschneider"]))}</b>.</p>')
    frei = R.get("schneidet_nicht") or []
    if frei:
        h.append(f'<div class="box"><b>Im Amplikon schneiden diese Enzyme nicht</b> ({len(frei)} von '
                 f'{len([n for n in pm.ENZYME if n not in pm.HAEUFIGE])}): '
                 f'{_e(", ".join(frei[:40]))}{" …" if len(frei) > 40 else ""}.'
                 f'<p class="leise klein">Eins davon kann man als Überhang an die Primer hängen, ohne das '
                 f'Produkt selbst zu zerschneiden (Einstellung „Schnittstelle vorwärts/rückwärts“).</p></div>')
    amp = R.get("amplikon") or ""
    if amp:
        h.append('<details><summary>Amplikon-Sequenz ({} bp)</summary><div class="kette mono">{}</div></details>'
                 .format(f"{len(amp):,}".replace(",", "."),
                         "<br>".join(_e(amp[i:i + 60]) for i in range(0, len(amp), 60))))
    return "\n".join(h)


def starte(pid, typ, tid, einstellungen_json="{}"):
    """Führt eine Analyse aus. Ergebnis: {status: fertig|netz|fehler, html, text, kennzahlen, viewer, dateien, …}."""
    import analyse
    if typ not in TYPEN:
        raise ValueError(f"Unbekannte Analyse: {typ}")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", tid):
        raise ValueError("ungültige Thread-ID")
    o = _ordner(pid)
    daten = os.path.join(o, "daten")
    aus = os.path.join(o, "ergebnisse", tid)
    shutil.rmtree(aus, ignore_errors=True)
    os.makedirs(aus, exist_ok=True)
    os.makedirs(daten, exist_ok=True)
    extra = _eigene_einstellungen(einstellungen_json)
    proteine = lies_proteine(os.path.join(o, "proteine"))
    fertige = {n: (s, f"Proteinsequenz ({datei})") for n, s, datei in proteine} \
        if typ in ("protein", "struktur", "stammbaum") else None
    _VIEWER.clear()
    start = time.time()
    if typ == "primer":
        try:
            R = _primer_analyse(daten, aus, einstellungen_json, proteine)
        except Exception as fehler:
            return json.dumps({"status": "fehler", "fehler": f"{type(fehler).__name__}: {fehler}",
                               "spur": traceback.format_exc()[-4000:]}, ensure_ascii=False)
        return json.dumps({
            "status": "fertig", "html": _primer_html(R), "text": R.get("text", ""),
            "kennzahlen": _kennzahlen("primer", R), "viewer": [], "warnungen": R.get("warnungen", []),
            "dauer": round(time.time() - start, 2), "namen": R.get("namen", []),
            "einstellungen": R.get("einstellungen", {}), "dateien": _dateien(aus)}, ensure_ascii=False, default=str)
    try:
        schritte = TYPEN[typ]["schritte"]
        protein_baum = False
        if typ == "stammbaum" and proteine:
            from werkzeuge import lese_ordner
            n_dna = len([s for s in lese_ordner(daten)[0].values() if s])
            if n_dna < 3:
                schritte, protein_baum = "protein", True
        R = analyse.analysiere_ordner(daten, aus, html=False, fertige_proteine=fertige, SCHRITTE=schritte,
                                      TEXT_AUSGABE=False, ZEIGE_GRAFIK=False, **extra)
        if protein_baum:
            B = analyse._Bericht(False)
            B.zeilen = R.get("text", "").split("\n")
            R["baum"] = _proteinbaum(R, R["einstellungen"], aus, B)
            R["text"] = "\n".join(B.zeilen)
            R["schritte"] = ["stammbaum"]
    except NetzBenoetigt as n:
        return json.dumps({"status": "netz", "anfrage": n.anfrage})
    except Exception as fehler:
        return json.dumps({"status": "fehler", "fehler": f"{type(fehler).__name__}: {fehler}",
                           "spur": traceback.format_exc()[-4000:]}, ensure_ascii=False)
    try:
        html = _html(typ, R, proteine)
    except NetzBenoetigt as n:
        return json.dumps({"status": "netz", "anfrage": n.anfrage})
    except Exception as fehler:
        html = (f'<div class="warnung">Die Darstellung ist fehlgeschlagen ({type(fehler).__name__}: '
                f'{fehler}). Der Text unten enthält die Ergebnisse.</div>')
    E = R.get("einstellungen") or {}
    return json.dumps({
        "status": "fertig", "html": html, "text": R.get("text", ""), "kennzahlen": _kennzahlen(typ, R),
        "viewer": list(_VIEWER), "warnungen": R.get("warnungen", []), "dauer": round(time.time() - start, 2),
        "namen": R.get("namen", []) + [n for n, _s, _d in proteine],
        "einstellungen": {k: (list(v) if isinstance(v, tuple) else v) for k, v in E.items()
                          if k not in _FESTE_SCHLUESSEL},
        "dateien": _dateien(aus)}, ensure_ascii=False, default=str)


_FESTE_SCHLUESSEL = ("SCHRITTE", "TEXT_AUSGABE", "ZEIGE_GRAFIK")   # setzt die App selbst


def _eigene_einstellungen(einstellungen_json):
    """Einstellungen aus der App, die analyse.py kennt; leere Felder und feste Schlüssel fallen weg."""
    import analyse
    return {k: v for k, v in json.loads(einstellungen_json or "{}").items()
            if k in analyse.STANDARD and k not in _FESTE_SCHLUESSEL and v not in (None, "")}


def _auswahl_aus_text(rest_texte):
    """'B:His92' → 3Dmol-Auswahl {chain: 'B', resi: [92]} (nach Kette gruppiert)."""
    nach_kette = {}
    for t in rest_texte:
        m = re.match(r"^([^:]*):\D*(-?\d+)", t or "")
        if m:
            nach_kette.setdefault(m.group(1), set()).add(int(m.group(2)))
    return [{"chain": k if k != "_" else "", "resi": sorted(v)} for k, v in nach_kette.items()]


def _struktur_app_html(T):
    """Daten für die Struktur-Werkbank der App (struktur3d.js) statt des statischen Colab-Abschnitts."""
    import struktur as st
    from bericht import _abbildung, _e
    if not T.get("S"):
        return (f'<div class="box">{_e(T.get("hinweis") or "Keine Struktur gefunden.")}</div>'
                + "".join(f'<div class="warnung">⚠️ {_e(w)}</div>' for w in T.get("warnungen", [])))
    S, kette = T["S"], T["kette"]
    _ansicht_3d_platzhalter(S, T["text"], None if T["alphafold"] else kette)
    reste = S["ketten"][kette]["reste"]
    bind, pos = set(T.get("bindestelle_indizes", [])), {p["index"] for p in T.get("positionen", [])}
    daten = {
        "protein": T.get("protein_name"), "kennung": T["kennung"], "quelle": T.get("quelle"), "titel": T.get("titel"),
        "methode": T.get("methode"), "aufloesung": T.get("aufloesung"), "alphafold": bool(T.get("alphafold")),
        "kette": kette, "identitaet": T.get("identitaet"), "abgedeckt": T.get("abgedeckt"),
        "laenge_kette": len(reste), "uniprot": T.get("uniprot"),
        "vorgegeben": bool((T.get("kandidat") or {}).get("vorgegeben")),
        "funktion": T.get("funktion"), "wirkstoffe": T.get("wirkstoffe"), "warnungen": T.get("warnungen", []),
        "liganden": sorted({S["reste"][j]["name"] for j in S["liganden"]} - set(st.ZUSAETZE)),
        "bindestellen": [{**b, "sel": _auswahl_aus_text([c["rest"] for c in b["kontakte"]]),
                          "ligand_sel": _auswahl_aus_text([b["ort"]])} for b in T.get("bindestellen", [])],
        "merkmale": [{k: m[k] for k in ("art", "text", "start", "ende", "orte")} | {"sel": st._js_auswahl(S, m["indizes"])}
                     for m in T.get("uni_merkmale", [])],
        "positionen": [{k: p[k] for k in ("position", "ref", "aenderungen", "rest", "relativ", "lage", "ligand",
                                           "andere_ketten", "hinweise", "bekannt")} | {"sel": st._js_auswahl(S, [p["index"]])}
                       for p in T.get("positionen", [])],
        "statistik": T.get("statistik"), "viewer": len(_VIEWER) - 1,
    }
    zug = [{"nr": S["reste"][j]["nr"], "kurz": S["reste"][j]["kurz"], "as": S["reste"][j]["buchstabe"],
            "frei": None if S["reste"][j].get("relativ") is None else round(S["reste"][j]["relativ"], 1),
            "bind": j in bind, "pos": j in pos,
            "plddt": round(float(S["b"][S["reste"][j]["atome"]].mean()), 1) if T.get("alphafold") else None}
           for j in reste]
    daten["reste"] = zug
    js = json.dumps(daten, ensure_ascii=False, default=str).replace("</", "<\\/")
    return (f'<div class="struktur-app"><script type="application/json">{js}</script></div>'
            + _abbildung("zugaenglichkeit", {"kette": kette, "reste": zug}, lambda: None, "Oberfläche je Aminosäure"))


def _html(typ, R, proteine):
    import bericht
    bericht.INTERAKTIV = True                      # Diagramme zeichnet die App selbst (interaktiv)
    if typ == "uebersicht":
        return _uebersicht_html(R, proteine)
    kopf = []
    for w in R.get("warnungen", []):
        kopf.append(f'<div class="warnung">⚠️ {bericht._e(w)}</div>')
    if typ == "alignment":
        teil = bericht._alignment_html(R)
    elif typ == "varianten":
        teil = bericht._varianten_html(R, R["einstellungen"])
    elif typ == "protein":
        teil = bericht._protein_html(R.get("protein")) or '<div class="box">Kein Protein erkannt.</div>'
    elif typ == "struktur":
        teil = _struktur_app_html(R.get("struktur") or {})
    else:
        teil = bericht._stammbaum_html(R)
    teil = re.sub(r"^\s*<h3>[^<]*</h3>", "", teil, count=1)      # Überschrift zeigt die App selbst
    return "\n".join(kopf) + "\n" + teil


def gesamtbericht(pid, titel, schritte_json, einstellungen_json="{}"):
    """HTML-Bericht wie in Colab mit allen gewählten Schritten, zum Öffnen im Browser oder Weitergeben."""
    import analyse
    import struktur
    import bericht
    from bericht import erstelle_html_bericht
    bericht.INTERAKTIV = False                     # der Bericht zum Weitergeben braucht echte Bilder
    o = _ordner(pid)
    aus = os.path.join(o, "ergebnisse", "gesamt")
    shutil.rmtree(aus, ignore_errors=True)
    os.makedirs(aus, exist_ok=True)
    extra = _eigene_einstellungen(einstellungen_json)
    proteine = lies_proteine(os.path.join(o, "proteine"))
    fertige = {n: (s, f"Proteinsequenz ({datei})") for n, s, datei in proteine}
    schritte = [s for s in json.loads(schritte_json) if s in analyse.ALLE_SCHRITTE]
    struktur.ansicht_3d_html = _ORIGINAL.get("ansicht", struktur.ansicht_3d_html)
    try:
        R = analyse.analysiere_ordner(os.path.join(o, "daten"), aus, html=False, fertige_proteine=fertige,
                                      SCHRITTE=", ".join(schritte) or "alles", TEXT_AUSGABE=False,
                                      ZEIGE_GRAFIK=False, **extra)
        R["titel"] = titel or R["titel"]
        R["ausgabe_ordner"] = "ergebnisse"
        pfad = erstelle_html_bericht([R], os.path.join(aus, "bericht.html"))
    except NetzBenoetigt as n:
        return json.dumps({"status": "netz", "anfrage": n.anfrage})
    except Exception as fehler:
        return json.dumps({"status": "fehler", "fehler": f"{type(fehler).__name__}: {fehler}"}, ensure_ascii=False)
    finally:
        struktur.ansicht_3d_html = _ansicht_3d_platzhalter
    with open(pfad, encoding="utf-8") as f:
        html = f.read()
    return json.dumps({"status": "fertig", "html": html}, ensure_ascii=False)


def pdf_text(pfad, max_seiten=600):
    """Text je Seite aus einem PDF (pypdf). Rückgabe als JSON: {seiten, texte} oder {fehler}.
    Die Datei liegt nur vorübergehend im Python-Speicher und wird danach gelöscht."""
    try:
        from pypdf import PdfReader
    except Exception as f:                                  # pragma: no cover
        return json.dumps({"fehler": "pypdf fehlt: " + str(f)})
    try:
        leser = PdfReader(pfad)
        if leser.is_encrypted:                              # nur ohne Passwort lesbare PDFs
            try:
                offen = leser.decrypt("")
            except Exception:
                offen = False
            if not offen:
                return json.dumps({"fehler": "Das PDF ist passwortgeschützt."})
        seiten = len(leser.pages)
        texte = []
        for i in range(min(seiten, max_seiten)):
            try:
                texte.append((leser.pages[i].extract_text() or "").strip())
            except Exception:
                texte.append("")
        return json.dumps({"seiten": seiten, "texte": texte}, ensure_ascii=False)
    except Exception as f:
        return json.dumps({"fehler": "PDF nicht lesbar: " + str(f)[:160]})
    finally:
        try:
            os.remove(pfad)
        except OSError:
            pass
