"""
📂 analyse.py – wertet automatisch alle FASTA-Dateien in einem Ordner aus.

Für JEDE Sequenz:      Länge, Basenzusammensetzung, GC-Gehalt, ORFs (mögliche Gene) + Proteine
Für JEDES Paar:        Alignment (Needleman-Wunsch), Identität, Lücken
Gegen eine REFERENZ:   Variantenanalyse: Mutationen (auch Insertionen/Deletionen), Transkription + Translation,
                       Wirkung auf das Protein (stumm, Missense, Nonsense, Frameshift ...)
Für ALLE zusammen:     Distanzmatrix und Stammbaum (UPGMA + Neighbor-Joining), ab 3 Sequenzen

Große Sequenzen: Statistik und ORF-Suche gehen auch für ganze Bakteriengenome (Millionen Basen).
Alignments brauchen Zeit ~ Länge1 × Länge2 und werden deshalb nur bis MAX_ALIGN_LAENGE gemacht.
Für den Stammbaum wird dann automatisch eine alignment-freie k-mer-Distanz benutzt.

Benutzung:
    from analyse import analysiere_ordner, analysiere_alle
    analysiere_ordner("daten")                 # ein Ordner → Textbericht + Dateien + bericht.html
    analysiere_alle("beispiele")               # jeder Unterordner einzeln → EIN gemeinsamer bericht.html

Ein Ordner kann zusätzlich enthalten:
    einstellungen.json   eigene Einstellungen für diesen Ordner, z. B. {"REFERENZ": "...", "AUSSENGRUPPE": [...]}
                         (Namen dürfen auch nur die NCBI-Nummer sein, z. B. "NM_000518.5")
    accessions.txt       NCBI-Nummern (eine pro Zeile, optional "= Anzeigename"); fehlende Sequenzen werden
                         automatisch heruntergeladen
    varianten.txt        Mutations-Rezepte: bekannte Mutationen (HGVS, z. B. c.20A>T) werden beim Start in die
                         Referenz (Zeile "BASIS: NM_…") eingebaut und als eigene Sequenzen ausgewertet
    LIESMICH.md          kurze Beschreibung, erscheint im HTML-Bericht
"""

import functools
import json
import os
import re
import time

from werkzeuge import FASTA_ENDUNGEN
from werkzeuge import (lese_ordner, gc_gehalt, zusammensetzung, finde_orfs, ausrichten,
                       alignment_statistik, alignment_als_text, reverse_complement,
                       distanz_aus_alignment, kmer_menge, kmer_distanz, upgma, neighbor_joining,
                       newick, baum_als_text, transkribiere, uebersetze, finde_cds,
                       finde_varianten, wirkung_der_varianten, variante_auf_referenz_position,
                       vergleiche_proteine, lade_von_ncbi, normalisiere_indels,
                       lese_varianten_rezept, wende_hgvs_an, pruefe_protein_aenderung)
from werkzeuge import (protein_aus_dna, ausrichten_protein, protein_statistik, protein_unterschiede,
                       protein_alignment_text, protein_kennzahlen, EIGENSCHAFT)

ALLE_SCHRITTE = ("orfs", "alignment", "varianten", "protein", "struktur", "stammbaum")
SCHRITT_NAMEN = {"orfs": "ORF-Suche", "alignment": "DNA-Vergleich", "varianten": "Mutationen",
                 "protein": "Protein-Vergleich", "struktur": "3D-Struktur", "stammbaum": "Stammbaum"}


def schritte_aus_text(wert):
    """Macht aus "alles", "Protein, Stammbaum" oder einer Liste die Menge der Analyseschritte."""
    if wert is None or (isinstance(wert, str) and wert.strip().lower() in ("", "alles", "alle")):
        return set(ALLE_SCHRITTE)
    teile = [wert] if isinstance(wert, str) else list(wert)
    text = " ".join(str(t) for t in teile).lower()
    if "alles" in text:
        return set(ALLE_SCHRITTE)
    S = set()
    for wort, schritt in [("orf", "orfs"), ("übersicht", "orfs"), ("uebersicht", "orfs"), ("gen", "orfs"),
                          ("dna", "alignment"), ("alignment", "alignment"), ("vergleich", "alignment"),
                          ("mutation", "varianten"), ("variant", "varianten"), ("protein", "protein"),
                          ("stamm", "stammbaum"), ("baum", "stammbaum"), ("phylo", "stammbaum"),
                          ("3d", "struktur"), ("struktur", "struktur")]:
        if wort in text:
            S.add(schritt)
    if "protein" in text and "dna" not in text and "alignment" not in text:
        S.discard("alignment")                      # "Protein-Vergleich" meint nicht den DNA-Vergleich
    if "struktur" in S:
        S.add("protein")                            # die 3D-Struktur braucht die übersetzten Proteine
    if not S:
        raise ValueError(f"Unbekannte Analyseart: {wert}. Möglich: alles, ORFs, DNA-Vergleich, Mutationen, "
                         f"Protein-Vergleich, 3D-Struktur, Stammbaum (mehrere mit Komma).")
    return S

STANDARD = {
    "ORF_MIN_AMINOSAEUREN": 100,          # kürzere ORFs ignorieren
    "STARTCODONS": ("ATG",),              # für Bakterien realistischer: ("ATG", "GTG", "TTG")
    "MAX_ALIGN_LAENGE": 20_000,           # längere Sequenzen werden nicht aligniert (z. B. mtDNA mit 16.569 bp geht noch)
    "MAX_ALIGN_ZELLEN_GESAMT": 1_000_000_000,  # Summe aller Länge1×Länge2; ca. 40 Sekunden in Colab
    # Alignment-Punkte wie bei NCBI BLASTN; eine Lücke der Länge L kostet LUECKE_OEFFNEN + L × LUECKE_VERLAENGERN
    "MATCH": 2, "MISMATCH": -3, "LUECKE_OEFFNEN": 5, "LUECKE_VERLAENGERN": 2,
    "KMER_K": None,                       # None = automatisch nach Sequenzlänge
    "AUSSENGRUPPE": None,                 # Liste von Namen für den NJ-Baum
    "REFERENZ": None,                     # Referenz für die Variantenanalyse (None = erste Sequenz)
    "CDS": None,                          # (start, ende) des Gens in der Referenz, ab 1; None = automatisch
    "MIN_IDENTITAET_VARIANTEN": 80,       # nur Sequenzen, die der Referenz mindestens so ähnlich sind (%)
    "NUR_CDS": False,                     # True = von jeder Sequenz nur das Gen (längster ORF ab ATG) nehmen
    "SCHRITTE": "alles",                  # oder z. B. "Protein, Stammbaum" (siehe ALLE_SCHRITTE)
    "STRUKTUR": None,                     # 3D-Struktur: PDB-ID (z. B. "4HHB") oder UniProt-Nr.; None = automatisch suchen
    "UNIPROT": None,                      # UniProt-Nr. für bekannte Stellen; None = aus der PDB ermitteln
    "ZEIGE_GRAFIK": True,                 # Stammbaum direkt anzeigen
    "TEXT_AUSGABE": True,                 # Textbericht ausgeben
}


def _k_automatisch(min_laenge):
    if min_laenge >= 100_000:
        return 21          # Standard von Mash für Genome
    if min_laenge >= 5_000:
        return 15
    return 11


def _einstellungen(einstellungen, ordner=None):
    E = dict(STANDARD)
    einstellungen = {k: v for k, v in einstellungen.items() if v is not None}   # None = "nicht gesetzt"
    if ordner and os.path.exists(os.path.join(ordner, "einstellungen.json")):
        with open(os.path.join(ordner, "einstellungen.json")) as f:
            einstellungen = {**json.load(f), **einstellungen}          # Werte aus dem Aufruf haben Vorrang
    for schluessel, wert in einstellungen.items():
        if schluessel not in E:
            raise ValueError(f"Unbekannte Einstellung: {schluessel}. Möglich: {', '.join(E)}")
        E[schluessel] = tuple(wert) if schluessel in ("STARTCODONS", "CDS") and wert else wert
    return E


def finde_namen(wunsch, namen):
    """Erlaubt in REFERENZ/AUSSENGRUPPE auch nur die NCBI-Nummer ("NM_000518.5" oder "NM_000518")
    oder einen eindeutigen Teil des Namens. Sonst bleibt der Wunsch unverändert (dann folgt eine Warnung)."""
    if wunsch in namen:
        return wunsch
    for n in namen:
        if n.endswith(f"({wunsch})") or re.search(r"\(" + re.escape(wunsch) + r"\.\d+\)$", n):
            return n
    treffer = [n for n in namen if wunsch.lower() in n.lower()]
    return treffer[0] if len(treffer) == 1 else wunsch


def _varianten_aus_rezept(datei, sequenzen, herkunft, R, B):
    """varianten.txt: bekannte Mutationen in die Basis-Sequenz einbauen und als neue Sequenzen anhängen."""
    try:
        basis, rezepte = lese_varianten_rezept(datei)
    except ValueError as fehler:
        R["warnungen"].append(str(fehler))
        B("⚠️ " + str(fehler))
        return
    name = finde_namen(basis or "", list(sequenzen)) if basis else next(iter(sequenzen), None)
    if name not in sequenzen:
        R["warnungen"].append(f"varianten.txt: Basis '{basis}' fehlt (noch nicht geladen?).")
        B("⚠️ " + R["warnungen"][-1])
        return
    ref = sequenzen[name]
    cds = finde_cds(ref)
    if not cds:
        R["warnungen"].append(f"varianten.txt: In {name} wurde kein Gen gefunden.")
        return
    B(f"Mutations-Rezepte: {len(rezepte)} Variante(n) werden in {name} eingebaut (Gen an Position {cds[0]}–{cds[1]}).")
    for v_name, c, p, _kommentar in rezepte:
        try:
            neu = wende_hgvs_an(ref, cds, c)
        except ValueError as fehler:
            R["warnungen"].append(f"Rezept {v_name}: {fehler}")
            B("⚠️ " + R["warnungen"][-1])
            continue
        for f in (pruefe_protein_aenderung(ref, cds, neu, p) if p else []):
            R["warnungen"].append(f"Rezept {v_name}: {f}")
            B("⚠️ " + R["warnungen"][-1])
        sequenzen[v_name] = neu
        herkunft[v_name] = "varianten.txt"
        R.setdefault("rezept_cds", {})[v_name] = (cds[0], cds[1] + len(neu) - len(ref))   # Gen wie in der Basis


def _aligniere(s1, s2, E):
    """Globales Alignment mit affiner Lückenstrafe (Gotoh).
    Unterschiedlich lange mRNA-Enden werden so als EINE Lücke am Ende erklärt; die Identität
    wird danach nur über den überlappenden Bereich berechnet (siehe alignment_statistik)."""
    return _ausrichten_gemerkt(s1, s2, E["MATCH"], E["MISMATCH"], E["LUECKE_OEFFNEN"], E["LUECKE_VERLAENGERN"])


@functools.lru_cache(maxsize=1024)
def _ausrichten_gemerkt(s1, s2, match, mismatch, oeffnen, verlaengern):
    """Dieselben Paare werden in mehreren Schritten aligniert (DNA-Vergleich, Mutationen):
    das Ergebnis wird gemerkt statt neu gerechnet. Aufrufer dürfen es nicht verändern."""
    return ausrichten(s1, s2, "global", match, mismatch, oeffnen, verlaengern)


class _Bericht:
    def __init__(self, drucken):
        self.zeilen = []
        self.drucken = drucken

    def __call__(self, text=""):
        if self.drucken:
            print(text)
        self.zeilen.append(text)

    def titel(self, text):
        self("")
        self("=" * 78)
        self(text)
        self("=" * 78)


# ======================================================================
# Hauptfunktion für einen Ordner
# ======================================================================

def analysiere_ordner(ordner, ausgabe_ordner="ergebnisse", html=True, fertige_proteine=None, **einstellungen):
    """Analysiert alle FASTA-Dateien eines Ordners. fertige_proteine: {Name: (Proteinsequenz, Herkunft)} für
    Proteine, die schon als Aminosäuren vorliegen (z. B. aus der App); sie kommen in Protein-Vergleich und 3D-Struktur."""
    E = _einstellungen(einstellungen, ordner)
    os.makedirs(ausgabe_ordner, exist_ok=True)
    B = _Bericht(E["TEXT_AUSGABE"])
    startzeit = time.time()
    S = schritte_aus_text(E["SCHRITTE"])
    R = {"titel": os.path.basename(os.path.normpath(ordner)), "ordner": ordner, "ausgabe_ordner": ausgabe_ordner,
         "einstellungen": E, "beschreibung": "", "warnungen": [], "schritte": sorted(S)}
    liesmich = os.path.join(ordner, "LIESMICH.md")
    if os.path.exists(liesmich):
        with open(liesmich) as f:
            R["beschreibung"] = f.read().strip()

    # ------------------------------------------------------------ 0. Fehlende Daten von NCBI holen
    acc_datei = os.path.join(ordner, "accessions.txt")
    if os.path.exists(acc_datei):
        accessions, anzeigenamen = [], {}
        with open(acc_datei) as f:
            for z in f:
                inhalt = z.split("#")[0].strip()          # Zeile: "NM_000518.5 = Mensch HBB  # Kommentar"
                if inhalt:
                    acc, _, anzeige = inhalt.partition("=")
                    accessions.append(acc.strip())
                    if anzeige.strip():
                        anzeigenamen[acc.strip() + ".fasta"] = f"{anzeige.strip()} ({acc.strip()})"
        fehlend = [a for a in accessions if not os.path.exists(os.path.join(ordner, a + ".fasta"))]
        if fehlend:
            B(f"Lade {len(fehlend)} Sequenz(en) von NCBI: {', '.join(fehlend)}")
            for a, fehler in lade_von_ncbi(fehlend, ordner):
                if fehler:
                    R["warnungen"].append(f"{a} konnte nicht geladen werden: {fehler}")
                    B(f"⚠️ {a} konnte nicht geladen werden: {fehler}")

    # ------------------------------------------------------------ 1. Einlesen
    sequenzen, herkunft = lese_ordner(ordner)
    sequenzen = {n: s for n, s in sequenzen.items() if len(s) > 0}
    if os.path.exists(acc_datei):                     # Reihenfolge und Anzeigenamen wie in accessions.txt
        reihenfolge = {a + ".fasta": i for i, a in enumerate(accessions)}
        sequenzen = dict(sorted(sequenzen.items(), key=lambda x: reihenfolge.get(herkunft[x[0]], len(reihenfolge))))
        umbenannt = {}
        for n, seq in sequenzen.items():
            neu = anzeigenamen.get(herkunft[n], n)
            if neu in umbenannt:
                neu = n
            umbenannt[neu] = seq
            herkunft[neu] = herkunft[n]
        sequenzen = umbenannt
    rezept = os.path.join(ordner, "varianten.txt")
    if os.path.exists(rezept):
        _varianten_aus_rezept(rezept, sequenzen, herkunft, R, B)
    if E["NUR_CDS"]:
        for n in list(sequenzen):
            cds = R.get("rezept_cds", {}).get(n) or finde_cds(sequenzen[n], min_as=E["ORF_MIN_AMINOSAEUREN"])
            if cds:
                sequenzen[n] = sequenzen[n][cds[0] - 1:cds[1]]
                if n in R.get("rezept_cds", {}):
                    R["rezept_cds"][n] = (1, len(sequenzen[n]))
            else:
                R["warnungen"].append(f"{n}: kein Gen gefunden, die ganze Sequenz wird benutzt.")
        B("Nur die Gene (CDS, ATG bis Stopp) werden verglichen, ohne die nicht codierenden Enden der mRNA.")
    namen = list(sequenzen)
    if E["REFERENZ"]:
        E["REFERENZ"] = finde_namen(E["REFERENZ"], namen)
    if E["AUSSENGRUPPE"]:
        E["AUSSENGRUPPE"] = [finde_namen(a, namen) for a in E["AUSSENGRUPPE"]]
    R["namen"] = namen
    fertige_proteine = dict(fertige_proteine or {})
    if not namen and not fertige_proteine:
        B(f"⚠️ Keine FASTA-Sequenzen in '{ordner}' gefunden. Erlaubte Endungen: .fasta .fa .fna .fas .ffn .txt")
        R["sequenzen"] = []
        return R

    if namen:                                         # ohne DNA (nur fertige Proteine) keine Übersicht und ORFs
        B.titel(f"1. ÜBERSICHT: {len(namen)} Sequenz(en) aus '{ordner}'")
        B(f"{'Name':<48} {'Datei':<22} {'Länge':>11} {'GC %':>6} {'N':>7}")
    R["sequenzen"] = []
    for n in namen:
        s = sequenzen[n]
        z = zusammensetzung(s)
        R["sequenzen"].append({"name": n, "datei": herkunft[n], "laenge": len(s), "gc": gc_gehalt(s), **z})
        B(f"{n[:48]:<48} {herkunft[n][:22]:<22} {len(s):>11,} {gc_gehalt(s):>6.1f} {s.count('N'):>7,}")
    with open(os.path.join(ausgabe_ordner, "uebersicht.csv"), "w") as f:
        f.write("name;datei;laenge;gc_prozent;A;C;G;T;N\n")
        for x in R["sequenzen"]:
            f.write(f"{x['name']};{x['datei']};{x['laenge']};{x['gc']:.2f};{x['A']};{x['C']};{x['G']};{x['T']};{x['N']}\n")

    # ------------------------------------------------------------ 2. ORFs
    if namen:
        B.titel(f"2. ORF-SUCHE (6 Leseraster, Start {'/'.join(E['STARTCODONS'])}, mind. {E['ORF_MIN_AMINOSAEUREN']} "
                f"Aminosäuren)")
    with open(os.path.join(ausgabe_ordner, "orfs.csv"), "w") as csv, \
            open(os.path.join(ausgabe_ordner, "orf_proteine.fasta"), "w") as faa:
        csv.write("sequenz;nr;strang;rahmen;start;ende;laenge_bp;laenge_as\n")
        for x in R["sequenzen"]:
            n = x["name"]
            orfs = finde_orfs(sequenzen[n], E["STARTCODONS"], min_as=E["ORF_MIN_AMINOSAEUREN"])
            x["orfs"] = [{k: o[k] for k in ("strang", "rahmen", "start", "ende")} | {"laenge_as": len(o["protein"])}
                         for o in orfs]
            for nr, o in enumerate(orfs, 1):
                csv.write(f"{n};{nr};{o['strang']};{o['rahmen']};{o['start']};{o['ende']};"
                          f"{len(o['dna'])};{len(o['protein'])}\n")
                faa.write(f">{n}_ORF{nr} {o['strang']}{o['rahmen']} {o['start']}-{o['ende']} {len(o['protein'])}aa\n")
                for i in range(0, len(o["protein"]), 70):
                    faa.write(o["protein"][i:i + 70] + "\n")
            x["laengster_orf"] = max((len(o["protein"]) for o in orfs), default=0)
            x["orf_anteil"] = min(100.0, sum(len(o["dna"]) for o in orfs) / len(sequenzen[n]) * 100)
            B(f"{n[:48]:<48} {len(orfs):>6} ORFs   längster: {x['laengster_orf']:>6} AS   "
              f"Anteil der Sequenz in ORFs: {x['orf_anteil']:.0f} %")
    if namen:
        B("→ Alle ORFs: orfs.csv, Proteinsequenzen: orf_proteine.fasta")

    # ------------------------------------------------------------ 3. Paarweise Alignments
    paare = [(namen[i], namen[j]) for i in range(len(namen)) for j in range(i + 1, len(namen))]
    if not S & {"alignment", "varianten", "stammbaum"}:
        paare = []                                    # nicht gewählt und nicht gebraucht
    else:
        B.titel("3. PAARWEISER VERGLEICH (globales Alignment mit affiner Lückenstrafe)")
    alignierbar = [p for p in paare
                   if len(sequenzen[p[0]]) <= E["MAX_ALIGN_LAENGE"] and len(sequenzen[p[1]]) <= E["MAX_ALIGN_LAENGE"]]
    zellen = sum(len(sequenzen[a]) * len(sequenzen[b]) for a, b in alignierbar)
    R["paare"] = []
    R["alignment_hinweis"] = ""
    identitaeten = {}
    distanzen_aln = {}

    if not paare and len(namen) < 2:
        R["alignment_hinweis"] = "Nur eine Sequenz, kein Vergleich möglich."
    elif not paare:
        pass
    elif zellen > E["MAX_ALIGN_ZELLEN_GESAMT"]:
        R["alignment_hinweis"] = (f"Übersprungen: Die Alignments wären zusammen {zellen:,} Rechenschritte "
                                  f"(Limit {E['MAX_ALIGN_ZELLEN_GESAMT']:,}).")
        alignierbar = []
    elif len(alignierbar) < len(paare):
        R["alignment_hinweis"] = (f"{len(paare) - len(alignierbar)} Paar(e) übersprungen, weil eine Sequenz länger "
                                  f"als {E['MAX_ALIGN_LAENGE']:,} bp ist.")
    if R["alignment_hinweis"]:
        B(R["alignment_hinweis"])

    if alignierbar:
        k_test = 8
        kurz = [n for n in namen if len(sequenzen[n]) <= E["MAX_ALIGN_LAENGE"]]
        mengen = {n: kmer_menge(sequenzen[n], k_test) for n in kurz}
        rc_mengen = {n: kmer_menge(reverse_complement(sequenzen[n]), k_test) for n in kurz}
        B(f"{'Sequenz 1':<40} {'Sequenz 2':<40} {'Strang':<7} {'Identität':>9} {'Lücken':>7}")
        with open(os.path.join(ausgabe_ordner, "alignments.txt"), "w") as f:
            for a, b in alignierbar:
                s1, s2 = sequenzen[a], sequenzen[b]
                strang = "+"
                if len(mengen[a] & rc_mengen[b]) > len(mengen[a] & mengen[b]):   # passt der Gegenstrang besser?
                    s2, strang = reverse_complement(s2), "−"
                erg = _aligniere(s1, s2, E)
                st = alignment_statistik(erg["a1"], erg["a2"])
                d = distanz_aus_alignment(erg["a1"], erg["a2"])
                distanzen_aln[(a, b)] = d
                identitaeten[(a, b)] = identitaeten[(b, a)] = st["identitaet"]
                R["paare"].append({"a": a, "b": b, "strang": strang, "identitaet": st["identitaet"],
                                   "luecken": st["luecken"], "mismatches": st["mismatches"], "score": erg["score"],
                                   "distanz": d})
                B(f"{a[:40]:<40} {b[:40]:<40} {strang:<7} {st['identitaet']:>8.1f}% {st['luecken']:>7}")
                f.write(f"### {a}  vs  {b}  (Strang {strang})\n")
                f.write(f"Score {erg['score']}, Identität {st['identitaet']:.1f} %, Mismatches {st['mismatches']}, "
                        f"Lücken {st['luecken']}\n\n")
                f.write(alignment_als_text(erg) + "\n\n")
        B("→ Vollständige Alignments: alignments.txt")
        B("   Strang −: Sequenz 2 passte als Reverse Complement (Gegenstrang) besser und wurde so aligniert.")
        B("   Achtung: Ein globales Alignment findet IMMER ein Ergebnis. Bei DNA sind Identitäten unter etwa")
        B("   50 % mit vielen Lücken auch zwischen zufälligen Sequenzen üblich, also kein Hinweis auf Verwandtschaft.")

    # ------------------------------------------------------------ 4. Variantenanalyse
    R["varianten"] = None
    if "varianten" in S:
        B.titel("4. VARIANTENANALYSE: Mutationen gegenüber einer Referenz und ihre Wirkung")
        R["varianten"] = _variantenanalyse(sequenzen, namen, identitaeten, E, ausgabe_ordner, B)

    # ------------------------------------------------------------ 5. Protein-Vergleich
    R["protein"] = None
    if "protein" in S:
        B.titel("5. PROTEIN-VERGLEICH (Translation, Alignment mit BLOSUM62)")
        R["protein"] = _proteinvergleich(sequenzen, namen + [n for n in fertige_proteine if n not in sequenzen], E,
                                         ausgabe_ordner, B, gen_cds=R.get("rezept_cds"),
                                         fertige_proteine=fertige_proteine)

    # ------------------------------------------------------------ 6. 3D-Struktur
    R["struktur"] = None
    if "struktur" in S:
        B.titel("6. 3D-STRUKTUR (Proteindatenbank PDB, Lage der Unterschiede)")
        R["struktur"] = _strukturanalyse(R["protein"], E, ausgabe_ordner, B)

    # ------------------------------------------------------------ 7. Stammbaum
    R["baum"] = None
    if "stammbaum" in S:
        B.titel("7. STAMMBAUM")
        R["baum"] = _stammbaum(sequenzen, namen, paare, distanzen_aln, E, ausgabe_ordner, B)

    R["dauer"] = time.time() - startzeit
    B("")
    B(f"Fertig in {R['dauer']:.1f} s. Alle Ergebnisse liegen in '{ausgabe_ordner}/'.")
    R["text"] = "\n".join(B.zeilen)
    with open(os.path.join(ausgabe_ordner, "bericht.txt"), "w") as f:
        f.write(R["text"] + "\n")
    if html:
        from bericht import erstelle_html_bericht
        pfad = erstelle_html_bericht([R], os.path.join(ausgabe_ordner, "bericht.html"))
        if E["TEXT_AUSGABE"]:
            print(f"→ Bericht mit Tabellen und Diagrammen: {pfad}")
    return R


# ======================================================================
# 3D-Struktur
# ======================================================================

STRUKTUR_ORDNER = os.path.abspath("strukturen")      # Zwischenspeicher für geladene Strukturen


def _strukturanalyse(P, E, ausgabe_ordner, B):
    """Sucht eine Struktur zum Referenzprotein, findet die Bindestellen und zeigt, wo die
    Unterschiede zwischen den Proteinen des Projekts in 3D liegen (innen, außen, am Liganden)."""
    import struktur as st
    T = {"hinweis": "", "warnungen": []}
    mit = [e for e in (P or {}).get("proteine", []) if e["protein"]]
    if not mit:
        T["hinweis"] = "Kein Protein erkannt, daher keine 3D-Struktur."
        B(T["hinweis"])
        return T
    ref = next((e for e in mit if e["name"] == P.get("referenz")), mit[0])
    T["protein_name"], protein = ref["name"], ref["protein"]
    try:
        wert = str(E["STRUKTUR"] or "").strip()
        if wert.lower() in ("auto", "automatisch", "automatisch suchen", "suchen"):
            wert = ""
        if wert:
            kandidaten = [{"pdb": wert if os.path.isfile(wert) else st.kennung_aus_text(wert), "vorgegeben": True}]
        else:
            B(f"Suche in der PDB (rcsb.org) eine Struktur zu {ref['name']} ({len(protein)} AS) …")
            kandidaten = st.suche_struktur(protein)
            if not kandidaten:
                T["hinweis"] = ("In der PDB gibt es keine Struktur, die mindestens 30 % mit diesem Protein "
                                "übereinstimmt. Tipp: Mit der UniProt-Nummer als STRUKTUR wird das AlphaFold-Modell "
                                "geladen.")
                B(T["hinweis"])
                return T
        text = None
        for k in kandidaten[:4]:
            try:
                text, quelle = st.lade_struktur(k["pdb"], STRUKTUR_ORDNER)
                S = st.lese_pdb(text)
                T["kandidat"] = k
                break
            except ValueError as fehler:        # z. B. nur im mmCIF-Format vorhanden oder Datei ohne Atome
                T["warnungen"].append(str(fehler))
                text = None
        if text is None:
            T["hinweis"] = "Keine der Strukturen ließ sich laden: " + " ".join(T["warnungen"])
            B("⚠️ " + T["hinweis"])
            return T
        st.zugaenglichkeit(S)
        z = st.ordne_protein_zu(S, protein)
        if z["identitaet"] < 30 or z["abgedeckt"] < 20:
            T["hinweis"] = (f"Die Struktur {T['kandidat']['pdb']} passt nicht zum Protein "
                            f"({z['identitaet']:.0f} % gleich).")
            B(T["hinweis"])
            return T
        kennung = st.kennung_aus_text(T["kandidat"]["pdb"]).upper()
        if os.path.isfile(str(T["kandidat"]["pdb"])):           # eigene Datei: Name ohne Endung
            kennung = re.sub(r"\.(pdb|ent)(\.gz)?$", "", os.path.basename(T["kandidat"]["pdb"]), flags=re.I)
        uniprot = E["UNIPROT"]
        if not uniprot and S["alphafold"]:
            uniprot = kennung.replace("AF-", "")
        elif not uniprot and re.fullmatch(r"[0-9][A-Z0-9]{3}", kennung):
            try:
                uniprot = st.uniprot_der_kette(kennung, z["kette"])
            except Exception:
                uniprot = None
        uni = None
        if uniprot:
            try:
                uni = st.uniprot_merkmale(uniprot)
            except Exception as fehler:
                T["warnungen"].append(f"UniProt {uniprot} konnte nicht gelesen werden ({type(fehler).__name__}).")
    except ConnectionError as fehler:
        T["hinweis"] = str(fehler)
        B("⚠️ " + T["hinweis"])
        return T
    except Exception as fehler:                 # 3D ist ein Zusatz: ein Fehler hier soll nicht den ganzen Bericht stoppen
        T["hinweis"] = f"3D-Struktur übersprungen ({type(fehler).__name__}: {fehler})."
        B("⚠️ " + T["hinweis"])
        return T

    kette = z["kette"]
    rueck = {j: p for p, j in z["zuordnung"].items()}
    T.update(kennung=kennung, quelle=quelle, titel=S["titel"], methode=S["methode"], aufloesung=S["aufloesung"],
             alphafold=S["alphafold"], kette=kette, gleiche_ketten=z["gleiche_ketten"],
             identitaet=z["identitaet"], abgedeckt=z["abgedeckt"], uniprot=uniprot, S=S, text=text)
    B(f"Struktur: {kennung} – {S['titel']}")
    B(f"   {S['methode'] or 'Modell'}" + (f", Auflösung {S['aufloesung']:.2f} Å" if S["aufloesung"] else ""))
    B(f"   {ref['name']} entspricht Kette {kette}: {z['identitaet']:.0f} % gleich über {z['abgedeckt']} Positionen")

    # Bindestellen: für jeden Liganden-Typ das Exemplar mit den meisten Kontakten zu "unserer" Kette
    T["bindestellen"], bindestelle = [], set()
    nach_name = {}
    for j in S["liganden"]:
        if S["reste"][j]["name"] not in st.ZUSAETZE:
            nach_name.setdefault(S["reste"][j]["name"], []).append(j)
    for name, js in nach_name.items():
        beste = None
        for j in js:
            k = st.kontakte(S, j, 4.0)
            eigene = sum(1 for a, _d in k if S["reste"][a]["kette"] == kette)
            if eigene and (beste is None or eigene > beste[2]):
                beste = (j, k, eigene)
        if not beste:
            continue
        j, k, _n = beste
        bindestelle.update(a for a, _d in k if S["reste"][a]["kette"] == kette)
        T["bindestellen"].append({
            "ligand": st.ligand_name(name), "ort": f"{S['reste'][j]['kette']}:{S['reste'][j]['kurz']}",
            "anzahl": len(js),
            "kontakte": [{"rest": st.rest_text(S["reste"][a]), "abstand": d, "position": rueck.get(a),
                          "gruppe": EIGENSCHAFT.get(S["reste"][a]["buchstabe"], "?"),
                          "relativ": S["reste"][a].get("relativ")} for a, d in k]})
        B(f"   Bindestelle {st.ligand_name(name)}: " + ", ".join(
            f"{st.rest_text(S['reste'][a])} ({d:.1f} Å)" for a, d in k[:8]) + (" …" if len(k) > 8 else ""))
    T["bindestelle_indizes"] = sorted(bindestelle)

    # Unterschiede aus dem Protein-Vergleich auf die Struktur legen
    orte = {}
    for v in (P or {}).get("vergleiche", []):
        unterschiede = v["unterschiede"]
        if v["laenge"] < 0.9 * len(protein):   # Stopp oder Frameshift: nur die erste veränderte Stelle zählt
            pos = min([u["position"] for u in unterschiede] + [v["laenge"] + 1])
            unterschiede = [{"art": "Austausch", "position": pos, "ende": pos, "ref": protein[pos - 1],
                             "alt": "verkürzt", "punkte": None, "bewertung": "verkürztes Protein"}]
        for d in unterschiede:
            for pos in range(d["position"], d["ende"] + 1):
                j = z["zuordnung"].get(pos)
                if j is None:
                    continue
                eintrag = orte.setdefault(j, {"position": pos, "ref": protein[pos - 1], "aenderungen": []})
                alt = d["alt"] if d["art"] == "Austausch" else ("fehlt" if d["art"] == "Deletion" else "+" + d["alt"])
                eintrag["aenderungen"].append((v["name"], alt))
                if d["art"] == "Insertion":
                    break
    uni_var = {}
    if uni:
        for va in uni["varianten"]:
            uni_var.setdefault(va["position"], []).append(va)
    T["positionen"] = []
    for j, o in sorted(orte.items(), key=lambda t: t[1]["position"]):
        neu = next((a for _n, a in o["aenderungen"] if len(a) == 1), None)
        b = st.bewerte_position(S, j, neu)
        T["positionen"].append({**o, "index": j, "rest": st.rest_text(S["reste"][j]), "relativ": b["relativ"],
                                "lage": b["lage"], "ligand": (st.ligand_name(S["reste"][b["ligand"][0]]["name"]),
                                                              b["ligand"][1]) if b["ligand"] else None,
                                "andere_ketten": b["andere_ketten"], "hinweise": b["hinweise"],
                                "bekannt": uni_var.get(o["position"], [])})
    # Wo liegen die Unterschiede im Vergleich zu allen Aminosäuren der Kette?
    alle = [S["reste"][j].get("relativ") for j in S["ketten"][kette]["reste"]]
    alle = [x for x in alle if x is not None]
    diff = [p["relativ"] for p in T["positionen"] if p["relativ"] is not None]

    def anteile(werte):
        n = max(1, len(werte))
        return {"aussen": 100 * sum(x >= st.OBERFLAECHE_AB for x in werte) / n,
                "innen": 100 * sum(x < st.VERGRABEN_BIS for x in werte) / n, "n": len(werte)}
    T["statistik"] = {"alle": anteile(alle), "unterschiede": anteile(diff),
                      "an_ligand": sum(1 for p in T["positionen"] if p["ligand"] and p["ligand"][1] <= 4.0)}
    if T["positionen"]:
        a, u = T["statistik"]["alle"], T["statistik"]["unterschiede"]
        B(f"   {len(T['positionen'])} Positionen mit Unterschieden: {u['aussen']:.0f} % an der Oberfläche, "
          f"{u['innen']:.0f} % vergraben (alle Aminosäuren der Kette: {a['aussen']:.0f} % / {a['innen']:.0f} %); "
          f"{T['statistik']['an_ligand']} direkt am Liganden")
    if uni:
        T["funktion"] = {k: uni.get(k, "") for k in ("name", "gen", "organismus", "funktion", "nummer")}
    if uniprot and E.get("WIRKSTOFFE", True):
        try:
            T["wirkstoffe"] = st.chembl_wirkstoffe(uniprot)
            n = len(T["wirkstoffe"]["wirkstoffe"])
            B(f"   ChEMBL: {n} gemessene Wirkstoffe mit pChEMBL ≥ 6 (≤ 1 µM)" if n else "   ChEMBL: keine gemessenen Wirkstoffe")
        except Exception as fehler:              # Netzanfragen der App (BaseException) laufen hier durch
            T["warnungen"].append(f"ChEMBL konnte nicht gelesen werden ({type(fehler).__name__}).")
    T["uni_merkmale"] = []
    if uni and uni["sequenz"]:
        zu = st.ordne_protein_zu(S, uni["sequenz"])
        if zu["identitaet"] >= 30:
            for m in uni["merkmale"]:
                orte_m = [zu["zuordnung"].get(p) for p in ([m["start"], m["ende"]] if m["art"] == "Disulfidbrücke"
                                                          else range(m["start"], m["ende"] + 1))]
                orte_m = [j for j in orte_m if j is not None]
                T["uni_merkmale"].append({**m, "indizes": orte_m,
                                          "orte": [st.rest_text(S["reste"][j]) for j in orte_m]})
    # Dateien
    with open(os.path.join(ausgabe_ordner, "struktur_positionen.csv"), "w") as f:
        f.write("position_protein;rest_struktur;aenderungen;frei_prozent;lage;naechster_ligand;abstand_A;"
                "kontakt_kette\n")
        for p in T["positionen"]:
            f.write(f"{p['position']};{p['rest']};{' '.join(f'{n}:{a}' for n, a in p['aenderungen'])};"
                    f"{'' if p['relativ'] is None else round(p['relativ'], 1)};{p['lage']};"
                    f"{p['ligand'][0] if p['ligand'] else ''};{round(p['ligand'][1], 2) if p['ligand'] else ''};"
                    f"{','.join(p['andere_ketten'])}\n")
    with open(os.path.join(ausgabe_ordner, f"{kennung}.pdb"), "w") as f:
        f.write(text)
    B(f"→ {kennung}.pdb, struktur_positionen.csv")
    return T


# ======================================================================
# Variantenanalyse
# ======================================================================

def _variantenanalyse(sequenzen, namen, identitaeten, E, ausgabe_ordner, B):
    V = {"referenz": None, "cds": None, "ergebnisse": [], "hinweis": "", "uebersprungen": []}
    if len(namen) < 2:
        V["hinweis"] = "Braucht mindestens 2 Sequenzen (Referenz + Variante)."
        B(V["hinweis"])
        return V
    ref_name = E["REFERENZ"] or namen[0]
    if ref_name not in sequenzen:
        V["hinweis"] = f"Referenz '{ref_name}' nicht gefunden. Vorhandene Namen: {', '.join(namen)}"
        B("⚠️ " + V["hinweis"])
        return V
    referenz = sequenzen[ref_name]
    kandidaten = [n for n in namen if n != ref_name and identitaeten.get((ref_name, n)) is not None
                  and identitaeten[(ref_name, n)] >= E["MIN_IDENTITAET_VARIANTEN"]]
    V["uebersprungen"] = [n for n in namen if n != ref_name and n not in kandidaten]
    V["referenz"] = ref_name
    if not kandidaten:
        V["hinweis"] = (f"Keine Sequenz ist der Referenz zu mindestens {E['MIN_IDENTITAET_VARIANTEN']} % ähnlich "
                        f"(oder die Sequenzen sind zu lang zum Alignieren). Die Variantenanalyse ist für Varianten "
                        f"DESSELBEN Gens gedacht, z. B. gesund gegen Mutation oder dasselbe Gen nah verwandter Arten.")
        B("Übersprungen: " + V["hinweis"])
        return V

    cds = tuple(E["CDS"]) if E["CDS"] else finde_cds(referenz)
    B(f"Referenz: {ref_name} ({len(referenz):,} bp)")
    if cds and not E["CDS"] and (cds[1] - cds[0] + 1) < 0.5 * len(referenz):
        V["hinweis"] = (f"Kein eindeutiges Gen erkannt: Der längste ORF ({cds[0]}–{cds[1]}) deckt weniger als die "
                        f"Hälfte der Referenz ab (nicht codierende DNA oder mehrere Gene). Es werden nur die "
                        f"Positionen gezeigt. Falls es doch ein Gen ist: CDS = (start, ende) einstellen.")
        B(V["hinweis"])
        cds = None
    elif cds is None:
        V["hinweis"] = "Kein Gen (ORF ab 30 Aminosäuren) in der Referenz gefunden. Es werden nur die Positionen gezeigt."
        B(V["hinweis"])

    protein = mrna = cds_dna = ""
    if cds:
        cds_dna = referenz[cds[0] - 1:cds[1]]
        mrna = transkribiere(cds_dna)
        protein = uebersetze(cds_dna)
        V.update({"cds": cds, "cds_quelle": "eingestellt" if E["CDS"] else "automatisch (längster ORF)",
                  "dna": cds_dna, "mrna": mrna, "protein": protein})
        B(f"Gen (CDS): Position {cds[0]}–{cds[1]} ({V['cds_quelle']}), {len(protein)} Aminosäuren")
        B("")
        B("Vom Gen zum Protein (Referenz):")
        B(f"  DNA  (codierender Strang)  5'-{cds_dna[:45]}{'...' if len(cds_dna) > 45 else ''}-3'")
        B(f"  mRNA (Transkription T→U)   5'-{mrna[:45]}{'...' if len(mrna) > 45 else ''}-3'")
        codons = " ".join(mrna[i:i + 3] for i in range(0, min(len(mrna), 30), 3))
        aminos = " ".join(f"{a:^3}" for a in protein[:10])
        B(f"  Codons                        {codons}{' ...' if len(mrna) > 30 else ''}")
        B(f"  Protein (Translation)         {aminos}{' ...' if len(protein) > 10 else ''}")
    if V["uebersprungen"]:
        B(f"\nNicht analysiert (unter {E['MIN_IDENTITAET_VARIANTEN']} % Identität oder zu lang): "
          f"{', '.join(V['uebersprungen'])}")

    with open(os.path.join(ausgabe_ordner, "varianten.csv"), "w") as csv, \
            open(os.path.join(ausgabe_ordner, "proteine_varianten.fasta"), "w") as faa, \
            open(os.path.join(ausgabe_ordner, "mrna_varianten.fasta"), "w") as fmrna:
        csv.write("referenz;variante;art;position_referenz;ref;alt;c_notation;p_notation;wirkung\n")
        if cds:
            faa.write(f">{ref_name} (Referenz)\n{protein}\n")
            fmrna.write(f">{ref_name} (Referenz)\n{mrna}\n")
        ref_k = kmer_menge(referenz, 8)
        for name in kandidaten:
            variante = sequenzen[name]
            rc = reverse_complement(variante)
            if len(ref_k & kmer_menge(rc, 8)) > len(ref_k & kmer_menge(variante, 8)):
                variante = rc
            erg = _aligniere(referenz, variante, E)
            varianten = normalisiere_indels(referenz, finde_varianten(erg["a1"], erg["a2"]))
            if cds:
                wirkung_der_varianten(referenz, varianten, cds)
            eintrag = {"name": name, "varianten": varianten, "identitaet": identitaeten[(ref_name, name)]}
            B(f"\n▶ {name}: {len(varianten)} Unterschied(e) zur Referenz")
            for nr_v, v in enumerate(varianten):
                v["position"] = (f"{v['start']}" if v["start"] == v["ende"] or v["art"] == "Insertion"
                                 else f"{v['start']}-{v['ende']}")
                if v["art"] == "SNV":
                    v["aenderung"] = f"{v['ref']}→{v['alt']}"
                elif v["art"] == "Deletion":
                    v["aenderung"] = f"−{v['ref'][:12]}{'…' if len(v['ref']) > 12 else ''} ({len(v['ref'])} bp)"
                else:
                    v["aenderung"] = f"+{v['alt'][:12]}{'…' if len(v['alt']) > 12 else ''} ({len(v['alt'])} bp)"
                if nr_v < 25:
                    B(f"   {v['art']:<9} Pos. {v['position']:<11} {v['aenderung']:<22} {v.get('c', ''):<18} "
                      f"{v.get('p', ''):<14} {v.get('wirkung', '')}")
                elif nr_v == 25:
                    B(f"   ... und {len(varianten) - 25} weitere (alle in varianten.csv)")
                csv.write(f"{ref_name};{name};{v['art']};{v['position']};{v['ref']};{v['alt']};{v.get('c', '')};"
                          f"{v.get('p', '')};{v.get('wirkung', '')}\n")
            if cds:
                vstart = variante_auf_referenz_position(erg["a1"], erg["a2"], cds[0])
                if vstart is None:
                    eintrag["protein_vergleich"] = "Startcodon fehlt in der Variante, kein Protein bestimmbar."
                    eintrag["protein"] = ""
                else:
                    v_protein = uebersetze(variante[vstart - 1:])
                    v_mrna = transkribiere(variante[vstart - 1:vstart - 1 + 3 * (len(v_protein) + 1)])
                    eintrag["protein"] = v_protein
                    eintrag["protein_vergleich"] = vergleiche_proteine(protein, v_protein)
                    faa.write(f">{name}\n{v_protein}\n")
                    fmrna.write(f">{name}\n{v_mrna}\n")
                B(f"   Protein: {eintrag['protein_vergleich']}")
            V["ergebnisse"].append(eintrag)
    B("\n→ Alle Varianten: varianten.csv, Proteine: proteine_varianten.fasta, mRNAs: mrna_varianten.fasta")
    B("   c. = Position im Gen (c.1 = A des Startcodons), p. = Aminosäure-Änderung (HGVS-Schreibweise)")
    return V


# ======================================================================
# Protein-Vergleich
# ======================================================================

def _proteinvergleich(sequenzen, namen, E, ausgabe_ordner, B, max_proteine=40, gen_cds=None, fertige_proteine=None):
    """Übersetzt das Gen jeder Sequenz und vergleicht die Proteine (BLOSUM62, affine Lücken wie BLASTP).
    gen_cds: bekannte Genpositionen {Name: (start, ende)}, z. B. für eingebaute Mutationen mit Stoppcodon.
    fertige_proteine: {Name: (Proteinsequenz, Herkunft)} für Sequenzen, die schon Proteine sind."""
    P = {"proteine": [], "paare": [], "referenz": None, "vergleiche": [], "hinweis": ""}
    for n in namen:
        if fertige_proteine and n in fertige_proteine:
            protein, quelle = fertige_proteine[n]
            P["proteine"].append({"name": n, "protein": protein, "quelle": quelle})
            B(f"{n[:48]:<48} {len(protein):>6} AS   {quelle}")
            continue
        s = sequenzen[n]
        if gen_cds and n in gen_cds:
            cds = gen_cds[n]
            protein = uebersetze(s[cds[0] - 1:cds[1]]) or None
        else:
            protein, cds = protein_aus_dna(s, min_as=30)
        eintrag = {"name": n, "protein": None, "quelle": "kein Gen erkannt (kein ORF ab 30 AS)"}
        if protein:
            anteil = (cds[1] - cds[0] + 1) / len(s)
            if anteil >= 0.5:
                eintrag.update(protein=protein, quelle=f"Gen {cds[0]}–{cds[1]}")
            elif len(s) > 5000:
                eintrag.update(protein=protein, quelle=f"längster ORF {cds[0]}–{cds[1]} (Genom, nur ein Gen)")
            else:
                eintrag["quelle"] = f"kein eindeutiges Gen (längster ORF deckt nur {anteil * 100:.0f} % ab)"
        P["proteine"].append(eintrag)
        B(f"{n[:48]:<48} {len(protein or ''):>6} AS   {eintrag['quelle']}")
    mit = [e for e in P["proteine"] if e["protein"]]
    with open(os.path.join(ausgabe_ordner, "proteine.fasta"), "w") as f:
        for e in mit:
            f.write(f">{e['name']} {e['quelle']}\n")
            for i in range(0, len(e["protein"]), 70):
                f.write(e["protein"][i:i + 70] + "\n")
    # Kennzahlen jedes Proteins (Gewicht, pI, Ladung, Hydropathie, Instabilitätsindex)
    with open(os.path.join(ausgabe_ordner, "protein_kennzahlen.csv"), "w") as csv:
        csv.write("protein;laenge_as;masse_da;pI;ladung_ph7_4;lys_arg;asp_glu;gravy;instabilitaetsindex;"
                  "aliphatischer_index;extinktion_280nm\n")
        for e in mit:
            k = e["kennzahlen"] = protein_kennzahlen(e["protein"])
            csv.write(f"{e['name']};{k['laenge']};{k['masse']:.1f};{k['pI']:.2f};{k['ladung_ph74']:.2f};"
                      f"{k['positiv']};{k['negativ']};{k['gravy']:.3f};{k['instabilitaet']:.2f};"
                      f"{k['aliphatisch']:.2f};{k['extinktion']}\n")
    if mit:
        B(f"{'Protein':<48} {'kDa':>6} {'pI':>6} {'GRAVY':>7} {'Instabilität':>13}")
        for e in mit:
            k = e["kennzahlen"]
            B(f"{e['name'][:48]:<48} {k['masse'] / 1000:>6.1f} {k['pI']:>6.2f} {k['gravy']:>7.2f} "
              f"{k['instabilitaet']:>8.1f} ({'stabil' if k['stabil'] else 'instabil'})")
        B("→ protein_kennzahlen.csv")
    if len(mit) < 2:
        P["hinweis"] = "Für einen Protein-Vergleich braucht man mindestens 2 Sequenzen mit erkennbarem Gen."
        B(P["hinweis"])
        return P
    if len(mit) > max_proteine:
        P["hinweis"] = f"Nur die ersten {max_proteine} Proteine werden paarweise verglichen."
        mit = mit[:max_proteine]
    ref = next((e for e in mit if e["name"] == E["REFERENZ"]), mit[0])
    P["referenz"] = ref["name"]
    prot = {e["name"]: e["protein"] for e in mit}
    alignments = {}                                # für den Referenz-Vergleich unten wiederverwendet
    with open(os.path.join(ausgabe_ordner, "protein_alignments.txt"), "w") as f_aln:
        for i in range(len(mit)):
            for j in range(i + 1, len(mit)):
                a, b = mit[i]["name"], mit[j]["name"]
                erg = alignments[(a, b)] = ausrichten_protein(prot[a], prot[b])
                st = protein_statistik(erg["a1"], erg["a2"])
                P["paare"].append({"a": a, "b": b, "identitaet": st["identitaet"], "aehnlichkeit": st["aehnlichkeit"],
                                   "luecken": st["luecken"]})
                f_aln.write(f"### {a}  vs  {b}\nIdentität {st['identitaet']:.1f} %, Ähnlichkeit "
                            f"{st['aehnlichkeit']:.1f} %, Lücken {st['luecken']}\n\n"
                            f"{protein_alignment_text(erg)}\n\n")
    B(f"Referenz: {ref['name']} ({len(ref['protein'])} AS)")
    B(f"{'Protein':<48} {'Länge':>6} {'Identität':>10} {'Ähnlichkeit':>12} {'Unterschiede':>13}")
    with open(os.path.join(ausgabe_ordner, "protein_unterschiede.csv"), "w") as csv:
        csv.write("referenz;protein;art;position;ref;alt;blosum62;bewertung\n")
        for e in mit:
            if e["name"] == ref["name"]:
                continue
            erg = alignments.get((ref["name"], e["name"])) or ausrichten_protein(ref["protein"], e["protein"])
            st = protein_statistik(erg["a1"], erg["a2"])
            unterschiede = protein_unterschiede(erg["a1"], erg["a2"])
            P["vergleiche"].append({"name": e["name"], **st, "alignment_laenge": st["laenge"],
                                    "laenge": len(e["protein"]), "unterschiede": unterschiede})
            B(f"{e['name'][:48]:<48} {len(e['protein']):>6} {st['identitaet']:>9.1f}% {st['aehnlichkeit']:>11.1f}% "
              f"{len(unterschiede):>13}")
            for d in unterschiede:
                csv.write(f"{ref['name']};{e['name']};{d['art']};{d['position']};{d['ref']};{d['alt']};"
                          f"{'' if d['punkte'] is None else d['punkte']};{d['bewertung']}\n")
    B("→ proteine.fasta, protein_alignments.txt, protein_unterschiede.csv")
    B("   Identität = gleiche Aminosäure; Ähnlichkeit = gleich oder ähnlich (BLOSUM62-Wert > 0).")
    return P


def _stammbaum(sequenzen, namen, paare, distanzen_aln, E, ausgabe_ordner, B):
    if len(namen) < 3:
        B("Für einen Stammbaum braucht man mindestens 3 Sequenzen.")
        return None
    T = {"warnungen": []}
    D = {n: {n: 0.0} for n in namen}
    if len(distanzen_aln) == len(paare):
        T["methode"] = "Jukes-Cantor-Distanz aus den Alignments"
        for (a, b), d in distanzen_aln.items():
            D[a][b] = D[b][a] = d
    else:
        k = E["KMER_K"] or _k_automatisch(min(len(s) for s in sequenzen.values()))
        T["methode"] = f"k-mer-Distanz (alignment-frei, k = {k}), weil nicht alle Paare aligniert werden konnten"
        mengen = {n: kmer_menge(sequenzen[n], k) for n in namen}
        rc_mengen = {n: kmer_menge(reverse_complement(sequenzen[n]), k) for n in namen}
        for a, b in paare:
            D[a][b] = D[b][a] = min(kmer_distanz(mengen[a], mengen[b], k), kmer_distanz(mengen[a], rc_mengen[b], k))
    endlich = [D[a][b] for a, b in paare if D[a][b] != float("inf")]
    if len(endlich) < len(paare):
        ersatz = 2 * max(endlich) if endlich else 1.0
        T["warnungen"].append(f"Manche Paare sind so verschieden, dass keine Distanz schätzbar ist. Sie bekommen den "
                              f"Ersatzwert {ersatz:.3f}; der Baum ist dort nicht aussagekräftig.")
        for a, b in paare:
            if D[a][b] == float("inf"):
                D[a][b] = D[b][a] = ersatz
    laengen = [len(sequenzen[n]) for n in namen]
    if max(laengen) > 3 * min(laengen):
        T["warnungen"].append("Die Sequenzen sind sehr unterschiedlich lang. Ein Stammbaum ist nur sinnvoll, wenn alle "
                              "Sequenzen dieselbe Region (z. B. dasselbe Gen) aus verschiedenen Organismen sind.")
    B(f"Methode: {T['methode']}")
    for w in T["warnungen"]:
        B("⚠️ " + w)
    T["distanzen"] = D

    with open(os.path.join(ausgabe_ordner, "distanzmatrix.csv"), "w") as f:
        f.write(";" + ";".join(namen) + "\n")
        for a in namen:
            f.write(a + ";" + ";".join(f"{D[a][b]:.5f}" for b in namen) + "\n")

    aussen = E["AUSSENGRUPPE"]
    if aussen and not set(aussen) <= set(namen):
        T["warnungen"].append(f"Außengruppe {aussen} nicht in den Daten gefunden; NJ wird am ersten Namen bewurzelt.")
        B("⚠️ " + T["warnungen"][-1])
        aussen = None
    T["aussengruppe"] = aussen
    T["upgma"] = upgma(namen, D)
    T["nj"] = neighbor_joining(namen, D, aussen)
    B("\nUPGMA:")
    B(baum_als_text(T["upgma"]))
    B("\nNeighbor-Joining" + (f" (Außengruppe: {', '.join(aussen)})" if aussen else
                              f" (bewurzelt an {namen[0]}, keine Außengruppe angegeben)") + ":")
    B(baum_als_text(T["nj"]))
    for art in ("upgma", "nj"):
        with open(os.path.join(ausgabe_ordner, f"baum_{art}.nwk"), "w") as f:
            f.write(newick(T[art]) + ";\n")
    B("→ Distanzmatrix: distanzmatrix.csv, Bäume im Newick-Format: baum_upgma.nwk, baum_nj.nwk")

    try:
        from bericht import baum_abbildung
        fig = baum_abbildung(T)
        fig.savefig(os.path.join(ausgabe_ordner, "stammbaum.png"), dpi=150, bbox_inches="tight")
        B("→ Grafik: stammbaum.png")
        if E["ZEIGE_GRAFIK"] and E["TEXT_AUSGABE"]:
            try:
                from IPython.display import display
                display(fig)
            except ImportError:
                pass
    except ImportError:
        B("(matplotlib fehlt, keine Grafik)")
    return T


# ======================================================================
# Mehrere Ordner → ein gemeinsamer Bericht
# ======================================================================

def projekte_im_ordner(eltern_ordner, ausgabe_ordner=None):
    """Liste der Projektordner: jeder Unterordner ist ein Projekt; FASTA-Dateien direkt im
    Ordner bilden zusätzlich ein eigenes Projekt."""
    unterordner = sorted(d for d in os.listdir(eltern_ordner)
                         if os.path.isdir(os.path.join(eltern_ordner, d)) and not d.startswith((".", "_"))
                         and (ausgabe_ordner is None or
                              os.path.abspath(os.path.join(eltern_ordner, d)) != os.path.abspath(ausgabe_ordner)))
    eigene_dateien = [f for f in os.listdir(eltern_ordner)
                      if f.lower().endswith(FASTA_ENDUNGEN) and not f.startswith(".")
                      and f.lower() not in ("liesmich.txt", "readme.txt")]
    if eigene_dateien or not unterordner:
        unterordner = ["."] + unterordner
    return [os.path.normpath(os.path.join(eltern_ordner, d)) for d in unterordner]


def analysiere_projekte(projekt_ordner, ausgabe_ordner="ergebnisse_alle", **einstellungen):
    """Analysiert mehrere Projektordner einzeln und fasst alles in EINEM HTML-Bericht zusammen.
    Gibt (Liste der Ergebnisse, Pfad zum Bericht) zurück."""
    from bericht import erstelle_html_bericht
    ergebnisse = []
    for pfad in projekt_ordner:
        ziel = os.path.join(ausgabe_ordner, os.path.basename(os.path.abspath(pfad)))
        print(f"▶ Analysiere {pfad} ...", end=" ", flush=True)
        start = time.time()
        R = analysiere_ordner(pfad, ziel, html=False, **{"ZEIGE_GRAFIK": False, "TEXT_AUSGABE": False, **einstellungen})
        for w in R.get("warnungen", []):
            print(f"\n   ⚠️ {w}", end="")
        if not R.get("sequenzen"):
            print("\n   keine Sequenzen, übersprungen.")
            if R.get("warnungen"):
                ergebnisse.append(R)
            continue
        print(f"{len(R['sequenzen'])} Sequenz(en), {time.time() - start:.1f} s")
        ergebnisse.append(R)
    pfad = erstelle_html_bericht(ergebnisse, os.path.join(ausgabe_ordner, "bericht.html"))
    print(f"\n✅ Gemeinsamer Bericht: {pfad}")
    print(f"   Einzelergebnisse (CSV, FASTA, Bäume) je Projekt im Ordner '{ausgabe_ordner}/'.")
    return ergebnisse, pfad


def analysiere_alle(eltern_ordner, ausgabe_ordner="ergebnisse_alle", **einstellungen):
    """Analysiert jeden Unterordner von eltern_ordner einzeln und fasst alles in EINEM HTML-Bericht zusammen."""
    return analysiere_projekte(projekte_im_ordner(eltern_ordner, ausgabe_ordner), ausgabe_ordner, **einstellungen)


if __name__ == "__main__":
    import sys
    analysiere_ordner(sys.argv[1] if len(sys.argv) > 1 else "daten",
                      sys.argv[2] if len(sys.argv) > 2 else "ergebnisse")
