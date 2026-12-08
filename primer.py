"""Primer-Design und Restriktionskarte (Teil 5).

Entwirft PCR-Primerpaare für einen Zielbereich einer DNA-Sequenz und zeichnet eine
Restriktionskarte. Alles ohne Fremdbibliotheken, damit es in Colab und im Browser (Pyodide) läuft.

Grundlagen
----------
* Schmelztemperatur: Nächste-Nachbarn-Modell mit den vereinheitlichten Parametern von
  SantaLucia (1998). Salzkorrektur nach SantaLucia (1998), Magnesium als einwertiges
  Äquivalent nach von Ahsen et al. (2001): [Na+]eq = [Mon+] + 120 * sqrt([Mg2+] - [dNTP]).
  Die Werte gelten für Standardbedingungen; echte PCR-Temperaturen können um 1-3 °C abweichen.
* Haarnadeln und Dimere werden über die Zahl zusammenhängender komplementärer Basen
  abgeschätzt (keine freie Energie). Das ist eine grobe, aber übliche Faustregel.
* Spezifität wird nur gegen die Sequenzen des Projekts geprüft, nicht gegen ein ganzes Genom.
"""

import math
import re

KOMPLEMENT = {"A": "T", "T": "A", "G": "C", "C": "G", "N": "N", "U": "A"}

# --- Nächste-Nachbarn-Parameter, SantaLucia 1998 (dH in kcal/mol, dS in cal/(mol*K)) ---
NN = {
    "AA": (-7.9, -22.2), "TT": (-7.9, -22.2),
    "AT": (-7.2, -20.4), "TA": (-7.2, -21.3),
    "CA": (-8.5, -22.7), "TG": (-8.5, -22.7),
    "GT": (-8.4, -22.4), "AC": (-8.4, -22.4),
    "CT": (-7.8, -21.0), "AG": (-7.8, -21.0),
    "GA": (-8.2, -22.2), "TC": (-8.2, -22.2),
    "CG": (-10.6, -27.2),
    "GC": (-9.8, -24.4),
    "GG": (-8.0, -19.9), "CC": (-8.0, -19.9),
}
INIT_GC = (0.1, -2.8)      # Initiation mit terminalem G/C
INIT_AT = (2.3, 4.1)       # Initiation mit terminalem A/T
R_GAS = 1.9872             # cal/(mol*K)

# Reaktionsbedingungen (typische PCR)
BEDINGUNGEN = {"primer_nM": 500.0, "na_mM": 50.0, "mg_mM": 1.5, "dntp_mM": 0.2}

STANDARD = {
    "ZIEL": None,              # Name der Sequenz (None = erste)
    "BEREICH": None,           # (start, ende) 1-basiert, eingeschlossen; None = längster ORF, sonst ganze Sequenz
    "NUR_CDS": False,          # True: Zielbereich ist der längste ORF, auch wenn BEREICH gesetzt wäre
    "SPIEL": 150,              # wie weit die Primer links/rechts vom Zielbereich liegen dürfen (bp)
    "PRIMER_MIN": 18,
    "PRIMER_MAX": 25,
    "TM_MIN": 57.0,
    "TM_MAX": 63.0,
    "TM_UNTERSCHIED": 2.0,     # erlaubter Tm-Unterschied im Paar
    "GC_MIN": 40.0,
    "GC_MAX": 60.0,
    "PRODUKT_MIN": 0,          # 0 = aus dem Zielbereich abgeleitet
    "PRODUKT_MAX": 0,
    "PAARE": 5,                # wie viele Paare ausgegeben werden
    "ENZYM_VORWAERTS": None,   # Schnittstelle an das 5'-Ende des Vorwärts-Primers anhängen
    "ENZYM_RUECKWAERTS": None,
    "SCHUTZBASEN": "TTTT",     # Basen vor der Schnittstelle, damit das Enzym schneiden kann
}

# --- Restriktionsenzyme: Name -> (Erkennungssequenz mit IUPAC-Code, Schnittposition im oberen Strang) ---
ENZYME = {
    "AatII": ("GACGTC", 5), "AflII": ("CTTAAG", 1), "AgeI": ("ACCGGT", 1), "ApaI": ("GGGCCC", 5),
    "AscI": ("GGCGCGCC", 2), "AvrII": ("CCTAGG", 1), "BamHI": ("GGATCC", 1), "BclI": ("TGATCA", 1),
    "BglII": ("AGATCT", 1), "BsiWI": ("CGTACG", 1), "BspEI": ("TCCGGA", 1), "BsrGI": ("TGTACA", 1),
    "BstBI": ("TTCGAA", 2), "ClaI": ("ATCGAT", 2), "DraI": ("TTTAAA", 3), "EcoRI": ("GAATTC", 1),
    "EcoRV": ("GATATC", 3), "FseI": ("GGCCGGCC", 6), "HindIII": ("AAGCTT", 1), "HpaI": ("GTTAAC", 3),
    "KpnI": ("GGTACC", 5), "MfeI": ("CAATTG", 1), "MluI": ("ACGCGT", 1), "NcoI": ("CCATGG", 1),
    "NdeI": ("CATATG", 2), "NheI": ("GCTAGC", 1), "NotI": ("GCGGCCGC", 2), "NruI": ("TCGCGA", 3),
    "NsiI": ("ATGCAT", 5), "PacI": ("TTAATTAA", 5), "PciI": ("ACATGT", 1), "PmeI": ("GTTTAAAC", 4),
    "PstI": ("CTGCAG", 5), "PvuI": ("CGATCG", 4), "PvuII": ("CAGCTG", 3), "SacI": ("GAGCTC", 5),
    "SacII": ("CCGCGG", 4), "SalI": ("GTCGAC", 1), "SbfI": ("CCTGCAGG", 6), "ScaI": ("AGTACT", 3),
    "SmaI": ("CCCGGG", 3), "SnaBI": ("TACGTA", 3), "SpeI": ("ACTAGT", 1), "SphI": ("GCATGC", 5),
    "StuI": ("AGGCCT", 3), "SwaI": ("ATTTAAAT", 4), "XbaI": ("TCTAGA", 1), "XhoI": ("CTCGAG", 1),
    "XmaI": ("CCCGGG", 1),
    # Häufige Schneider (4-5 bp), nur für die Fragmentkarte interessant
    "AluI": ("AGCT", 2), "HaeIII": ("GGCC", 2), "HhaI": ("GCGC", 3), "MspI": ("CCGG", 1),
    "RsaI": ("GTAC", 2), "TaqI": ("TCGA", 1),
}
HAEUFIGE = {"AluI", "HaeIII", "HhaI", "MspI", "RsaI", "TaqI"}

IUPAC = {"A": "A", "C": "C", "G": "G", "T": "T", "R": "[AG]", "Y": "[CT]", "S": "[GC]",
         "W": "[AT]", "K": "[GT]", "M": "[AC]", "B": "[CGT]", "D": "[AGT]", "H": "[ACT]",
         "V": "[ACG]", "N": "[ACGT]"}


def reverse_complement(dna):
    return "".join(KOMPLEMENT.get(b, "N") for b in reversed(dna.upper()))


def gc_anteil(seq):
    seq = seq.upper()
    return 100.0 * sum(b in "GC" for b in seq) / len(seq) if seq else 0.0


# ======================================================================
# Schmelztemperatur
# ======================================================================

def schmelztemperatur(seq, primer_nM=None, na_mM=None, mg_mM=None, dntp_mM=None):
    """Tm in °C nach dem Nächste-Nachbarn-Modell (SantaLucia 1998) mit Salzkorrektur."""
    seq = seq.upper().replace("U", "T")
    if len(seq) < 2 or any(b not in "ACGT" for b in seq):
        return float("nan")
    b = BEDINGUNGEN
    primer_nM = b["primer_nM"] if primer_nM is None else primer_nM
    na_mM = b["na_mM"] if na_mM is None else na_mM
    mg_mM = b["mg_mM"] if mg_mM is None else mg_mM
    dntp_mM = b["dntp_mM"] if dntp_mM is None else dntp_mM

    dH, dS = 0.0, 0.0
    for i in range(len(seq) - 1):
        h, s = NN[seq[i:i + 2]]
        dH += h
        dS += s
    for ende in (seq[0], seq[-1]):
        h, s = INIT_GC if ende in "GC" else INIT_AT
        dH += h
        dS += s

    # einwertiges Salz-Äquivalent: freies Mg2+ (nach Abzug der dNTPs) nach von Ahsen 2001
    frei_mg = max(0.0, mg_mM - dntp_mM)
    na_eq = (na_mM + 120.0 * math.sqrt(frei_mg)) / 1000.0        # in mol/l
    if na_eq <= 0:
        na_eq = 1e-6
    dS += 0.368 * (len(seq) - 1) * math.log(na_eq)

    ct = primer_nM * 1e-9
    tm = (dH * 1000.0) / (dS + R_GAS * math.log(ct / 4.0)) - 273.15
    return tm


# ======================================================================
# Primer-Eigenschaften
# ======================================================================

def laengster_lauf(seq):
    """Längste Folge gleicher Basen (Poly-N-Strecke)."""
    best = lauf = 1
    for i in range(1, len(seq)):
        lauf = lauf + 1 if seq[i] == seq[i - 1] else 1
        best = max(best, lauf)
    return best if seq else 0


def gc_klammer(seq):
    """Zahl der G/C unter den letzten 5 Basen (3'-Ende). 1-3 gilt als gut."""
    return sum(b in "GC" for b in seq[-5:])


def _paarungen(a, b):
    """Längste zusammenhängende Komplementarität zwischen a und b (b wird gegen a verschoben),
    und die beste Paarung, an der das 3'-Ende von a beteiligt ist."""
    bc = b[::-1]                                   # b von 3' nach 5' lesen: dann paart a[i] mit bc[j]
    best = best3 = 0
    for versatz in range(-(len(bc) - 1), len(a)):
        lauf = 0
        for i in range(len(a)):
            j = i - versatz
            if 0 <= j < len(bc) and KOMPLEMENT.get(a[i]) == bc[j]:
                lauf += 1
                best = max(best, lauf)
                if i >= len(a) - 4:                # 3'-Ende von a (letzte 4 Basen) beteiligt
                    best3 = max(best3, lauf)
            else:
                lauf = 0
    return best, best3


def haarnadel(seq):
    """Grobe Haarnadel-Abschätzung: längste Selbstkomplementarität mit mindestens 3 nt Schleife."""
    best = 0
    n = len(seq)
    for schleife in range(3, n - 7):
        for i in range(0, n - schleife - 4):
            links = seq[:i + 1]
            rechts = seq[i + 1 + schleife:]
            lauf = 0
            for k in range(min(len(links), len(rechts))):
                if KOMPLEMENT.get(links[len(links) - 1 - k]) == rechts[k]:
                    lauf += 1
                    best = max(best, lauf)
                else:
                    break
    return best


def primer_eigenschaften(seq):
    seq = seq.upper()
    dimer, dimer3 = _paarungen(seq, seq)
    return {
        "seq": seq, "laenge": len(seq), "tm": schmelztemperatur(seq), "gc": gc_anteil(seq),
        "klammer": gc_klammer(seq), "lauf": laengster_lauf(seq),
        "haarnadel": haarnadel(seq), "selbstdimer": dimer, "selbstdimer3": dimer3,
    }


def _tauglich(p, E, stufe=0):
    """Harte Ausschlusskriterien für einen Primer-Kandidaten. stufe > 0 lockert sie schrittweise."""
    zugabe = (0.0, 3.0, 6.0)[min(stufe, 2)]
    gc = (0.0, 5.0, 10.0)[min(stufe, 2)]
    return (E["TM_MIN"] - zugabe <= p["tm"] <= E["TM_MAX"] + zugabe
            and E["GC_MIN"] - gc <= p["gc"] <= E["GC_MAX"] + gc
            and (1 <= p["klammer"] <= 3 if stufe == 0 else p["klammer"] <= 4)
            and p["lauf"] <= (4 if stufe == 0 else 5)
            and p["haarnadel"] <= (4 if stufe == 0 else 5)
            and p["selbstdimer"] <= (7 if stufe == 0 else 9)
            and p["selbstdimer3"] <= (3 if stufe == 0 else 4))


# ======================================================================
# Spezifität: wo bindet der Primer sonst noch?
# ======================================================================

def _index(seq, k=12):
    idx = {}
    for i in range(len(seq) - k + 1):
        idx.setdefault(seq[i:i + k], []).append(i)
    return idx


def bindestellen(primer, sequenzen, k=12, max_fehler=1):
    """Zählt Stellen, an denen der Primer mit höchstens max_fehler Fehlpaarungen bindet
    (3'-Ende muss exakt passen, sonst verlängert die Polymerase nicht).
    sequenzen: {Name: (Sequenz, Index 3'-k-mer -> Positionen, Index des Gegenstrangs)}"""
    treffer = []
    p = primer.upper()
    for name, (seq, idx_v, idx_r) in sequenzen.items():
        gegen = None
        for strang, idx in (("+", idx_v), ("-", idx_r)):
            ziel = seq if strang == "+" else (gegen if gegen is not None else reverse_complement(seq))
            if strang == "-":
                gegen = ziel
            for pos in idx.get(p[-k:], ()):
                start = pos - (len(p) - k)
                if start < 0:
                    continue
                stueck = ziel[start:start + len(p)]
                if len(stueck) < len(p):
                    continue
                fehler = sum(1 for a, b in zip(p, stueck) if a != b)
                if fehler <= max_fehler:
                    treffer.append({"name": name, "strang": strang, "fehler": fehler})
    return treffer


# ======================================================================
# Restriktionskarte
# ======================================================================

def _muster(stelle):
    return re.compile("".join(IUPAC[b] for b in stelle))


def schnittstellen(seq, enzyme=None, ohne_haeufige=True):
    """{Enzym: [Schnittpositionen 1-basiert]} für die gegebene Sequenz (nur oberer Strang gezählt)."""
    seq = seq.upper()
    namen = enzyme or [n for n in ENZYME if not (ohne_haeufige and n in HAEUFIGE)]
    aus = {}
    for name in namen:
        stelle, schnitt = ENZYME[name]
        stellen = [m.start() + schnitt + 1 for m in _muster(stelle).finditer(seq)]
        # palindromische Stellen findet man auf beiden Strängen gleich; nicht-palindromische zusätzlich rückwärts
        if stelle != reverse_complement(stelle):
            rc = _muster(reverse_complement(stelle))
            stellen += [m.start() + (len(stelle) - schnitt) + 1 for m in rc.finditer(seq)]
        if stellen:
            aus[name] = sorted(set(stellen))
    return aus


def fragmente(positionen, laenge, zirkulaer=False):
    """Fragmentlängen eines Verdaus aus den Schnittpositionen."""
    p = sorted(positionen)
    if not p:
        return [laenge]
    if zirkulaer:
        return [p[i + 1] - p[i] for i in range(len(p) - 1)] + [laenge - p[-1] + p[0]]
    return [p[0]] + [p[i + 1] - p[i] for i in range(len(p) - 1)] + [laenge - p[-1]]


# ======================================================================
# Hauptfunktion
# ======================================================================

def _zielbereich(seq, E):
    """(start, ende) 1-basiert eingeschlossen, plus Beschreibung."""
    if E.get("BEREICH") and not E.get("NUR_CDS"):
        a, b = E["BEREICH"]
        a, b = max(1, int(a)), min(len(seq), int(b))
        if a < b:
            return a, b, f"Bereich {a}–{b} (von Hand gesetzt)"
    try:
        from werkzeuge import finde_orfs
        orfs = [o for o in finde_orfs(seq, min_as=50) if o["strang"] == "+"]
        if orfs:
            o = max(orfs, key=lambda x: abs(x["ende"] - x["start"]))
            return o["start"], o["ende"], f"längster offener Leserahmen (ORF) auf dem Plusstrang, {o['start']}–{o['ende']}"
    except Exception:
        pass
    return 1, len(seq), "ganze Sequenz"


def _kandidaten(seq, von, bis, rueckwaerts, E, stufe=0):
    """Primer-Kandidaten; von/bis sind 0-basierte Startpositionen des 5'-Endes im oberen Strang."""
    aus = []
    for start in range(max(0, von), min(len(seq), bis) + 1):
        for laenge in range(E["PRIMER_MIN"], E["PRIMER_MAX"] + 1):
            if rueckwaerts:
                ende = start + laenge                       # Bindestelle [start, ende) im oberen Strang
                if ende > len(seq):
                    continue
                roh = reverse_complement(seq[start:ende])
                pos = (start + 1, ende)
            else:
                ende = start + laenge
                if ende > len(seq):
                    continue
                roh = seq[start:ende]
                pos = (start + 1, ende)
            if any(b not in "ACGT" for b in roh):
                continue
            p = primer_eigenschaften(roh)
            if not _tauglich(p, E, stufe):
                continue
            p["von"], p["bis"] = pos
            aus.append(p)
    return aus


def _kandidaten_rueck(seq, zs, ze, E, stufe=0, innen=0):
    """Rückwärts-Primer: binden im oberen Strang bei [start, ende), ende muss hinter dem Zielende liegen."""
    aus = []
    spiel = int(E["SPIEL"])
    ze_min = max(zs + 40, ze - innen)
    for start in range(max(0, ze_min - E["PRIMER_MAX"]), min(len(seq), ze + spiel)):
        for laenge in range(E["PRIMER_MIN"], E["PRIMER_MAX"] + 1):
            ende = start + laenge
            if ende > len(seq) or ende < ze_min:
                continue
            roh = reverse_complement(seq[start:ende])
            if any(b not in "ACGT" for b in roh):
                continue
            p = primer_eigenschaften(roh)
            if not _tauglich(p, E, stufe):
                continue
            p["von"], p["bis"] = start + 1, ende
            aus.append(p)
    return aus


def _strafe(f, r, E):
    mitte = (E["TM_MIN"] + E["TM_MAX"]) / 2
    s = abs(f["tm"] - mitte) + abs(r["tm"] - mitte) + 3 * abs(f["tm"] - r["tm"])
    s += 0.5 * (abs(f["gc"] - 50) + abs(r["gc"] - 50)) / 5
    s += 2 * (f["haarnadel"] + r["haarnadel"] + f["selbstdimer3"] + r["selbstdimer3"]) / 4
    kreuz, kreuz3 = _paarungen(f["seq"], r["seq"])
    s += max(0, kreuz - 6) + 3 * max(0, kreuz3 - 3)
    return s, kreuz, kreuz3


def entwirf_primer(seq, einstellungen=None, weitere_sequenzen=None, name="Sequenz"):
    """Entwirft Primerpaare und baut die Restriktionskarte. Gibt ein Ergebnis-Dict zurück."""
    E = dict(STANDARD)
    E.update({k: v for k, v in (einstellungen or {}).items() if k in STANDARD and v not in (None, "")})
    seq = re.sub(r"[^A-Za-z]", "", seq).upper().replace("U", "T")
    R = {"name": name, "laenge": len(seq), "einstellungen": E, "warnungen": [], "paare": []}
    if len(seq) < 60:
        R["warnungen"].append("Die Sequenz ist zu kurz für ein Primer-Design (unter 60 bp).")
        return R

    zs, ze, beschreibung = _zielbereich(seq, E)
    if zs > ze:
        zs, ze = ze, zs
    R["ziel"] = {"start": zs, "ende": ze, "laenge": ze - zs + 1, "beschreibung": beschreibung}

    spiel = int(E["SPIEL"])
    moeglich = min(60, max(20, (ze - zs) // 10))
    stufe, innen = 0, 0
    vorwaerts, rueck = [], []
    for stufe, innen in [(0, 0), (0, moeglich), (1, moeglich), (2, moeglich)]:
        vorwaerts = _kandidaten(seq, zs - 1 - spiel, zs - 1 + innen, False, E, stufe)
        rueck = _kandidaten_rueck(seq, zs, ze, E, stufe, innen)
        if len(vorwaerts) >= 3 and len(rueck) >= 3:
            break
    if stufe:
        R["gelockert"] = (f"Mit den eingestellten Kriterien gab es zu wenige Kandidaten. Gelockert wurde auf "
                          f"Tm {E['TM_MIN'] - 3 * stufe:.0f}–{E['TM_MAX'] + 3 * stufe:.0f} °C und "
                          f"GC {E['GC_MIN'] - 5 * stufe:.0f}–{E['GC_MAX'] + 5 * stufe:.0f} %. "
                          f"Solche Primer laufen oft, brauchen aber eine Testreihe mit verschiedenen "
                          f"Anlagerungstemperaturen (Gradienten-PCR).")

    R["kandidaten"] = {"vorwaerts": len(vorwaerts), "rueckwaerts": len(rueck), "stufe": stufe}
    if not vorwaerts or not rueck:
        fehlt = "Vorwärts" if not vorwaerts else "Rückwärts"
        R["warnungen"].append(
            f"Für die {fehlt}-Richtung erfüllt kein Kandidat alle Kriterien "
            f"(Tm {E['TM_MIN']}–{E['TM_MAX']} °C, GC {E['GC_MIN']}–{E['GC_MAX']} %, GC-Klammer, keine Haarnadel). "
            "Hilft meist: Tm-Bereich oder GC-Bereich weiter stellen, oder mehr Spielraum um den Zielbereich erlauben.")
        return R

    p_min = int(E["PRODUKT_MIN"]) or max(60, ze - zs + 1 - 2 * innen)
    p_max = int(E["PRODUKT_MAX"]) or (ze - zs + 1 + 2 * spiel)
    paare = []
    for f in vorwaerts:
        for r in rueck:
            produkt = r["bis"] - f["von"] + 1
            if produkt < p_min or produkt > p_max:
                continue
            if abs(f["tm"] - r["tm"]) > E["TM_UNTERSCHIED"]:
                continue
            s, kreuz, kreuz3 = _strafe(f, r, E)
            paare.append({"f": f, "r": r, "produkt": produkt, "punkte": s, "kreuzdimer": kreuz, "kreuzdimer3": kreuz3})
    if not paare:
        R["warnungen"].append("Es gibt taugliche Einzelprimer, aber kein Paar mit passender Produktgröße und "
                              f"ähnlicher Tm (Unterschied höchstens {E['TM_UNTERSCHIED']} °C).")
        return R
    paare.sort(key=lambda x: x["punkte"])

    # überlappende Vorschläge aussortieren, damit die Liste verschiedene Möglichkeiten zeigt
    gewaehlt = []
    for p in paare:
        gleich_f = sum(1 for g in gewaehlt if g["f"]["seq"] == p["f"]["seq"])
        gleich_r = sum(1 for g in gewaehlt if g["r"]["seq"] == p["r"]["seq"])
        verschieden = all(abs(p["f"]["von"] - g["f"]["von"]) >= 3 or abs(p["r"]["bis"] - g["r"]["bis"]) >= 3
                          for g in gewaehlt)
        if verschieden and gleich_f < 2 and gleich_r < 2:
            gewaehlt.append(p)
        if len(gewaehlt) >= int(E["PAARE"]):
            break

    if gewaehlt and (gewaehlt[0]["f"]["von"] > zs or gewaehlt[0]["r"]["bis"] < ze):
        fehlt_vorn = max(0, gewaehlt[0]["f"]["von"] - zs)
        fehlt_hinten = max(0, ze - gewaehlt[0]["r"]["bis"])
        R["eingerueckt"] = (fehlt_vorn, fehlt_hinten)

    # Spezifität gegen alle Sequenzen des Projekts
    alle = {name: seq}
    alle.update(weitere_sequenzen or {})
    index = {}
    for n, s in alle.items():
        s = s.upper()
        if len(s) > 2_000_000:
            continue
        index[n] = (s, _index(s), _index(reverse_complement(s)))
    for p in gewaehlt:
        for rolle in ("f", "r"):
            treffer = bindestellen(p[rolle]["seq"], index)
            p[rolle]["treffer"] = treffer
            p[rolle]["treffer_eigen"] = sum(1 for t in treffer if t["name"] == name)
            p[rolle]["treffer_fremd"] = sum(1 for t in treffer if t["name"] != name)

    # Schnittstellen anhängen (Klonierung)
    for p in gewaehlt:
        for rolle, schluessel in (("f", "ENZYM_VORWAERTS"), ("r", "ENZYM_RUECKWAERTS")):
            enzym = E.get(schluessel)
            if enzym and enzym in ENZYME:
                stelle = ENZYME[enzym][0]
                p[rolle]["klonierung"] = {"enzym": enzym, "stelle": stelle,
                                          "seq": E["SCHUTZBASEN"] + stelle + p[rolle]["seq"]}
            elif enzym:
                R["warnungen"].append(f"Das Enzym „{enzym}“ kenne ich nicht. Bekannt sind: "
                                      + ", ".join(sorted(ENZYME)) + ".")

    for enzym in {E.get("ENZYM_VORWAERTS"), E.get("ENZYM_RUECKWAERTS")} - {None, ""}:
        if enzym in ENZYME:
            amp = seq[gewaehlt[0]["f"]["von"] - 1:gewaehlt[0]["r"]["bis"]]
            drin = schnittstellen(amp, [enzym])
            if drin:
                R["warnungen"].append(
                    f"{enzym} schneidet auch im PCR-Produkt selbst ({len(drin[enzym])}-mal). Als Überhang für die "
                    f"Klonierung ist das Enzym damit ungeeignet; nimm eines aus der Liste „schneidet im Amplikon nicht“.")

    R["paare"] = gewaehlt
    R["amplikon"] = seq[gewaehlt[0]["f"]["von"] - 1:gewaehlt[0]["r"]["bis"]]
    R["schnittstellen"] = schnittstellen(seq)
    R["schnittstellen_amplikon"] = schnittstellen(R["amplikon"])
    R["einzelschneider"] = sorted(n for n, p in R["schnittstellen"].items() if len(p) == 1)
    R["schneidet_nicht"] = sorted(n for n in ENZYME
                                  if n not in HAEUFIGE and n not in R["schnittstellen_amplikon"])
    return R


# ======================================================================
# Textbericht (für die Konsole und als Kontext für die KI)
# ======================================================================

def _tausend(n):
    return f"{int(n):,}".replace(",", ".")


def text_bericht(R):
    z = [f"PRIMER-DESIGN: {R['name']} ({_tausend(R['laenge'])} bp)"]
    if R.get("ziel"):
        t = R["ziel"]
        z.append(f"Zielbereich: {t['start']}–{t['ende']} ({_tausend(t['laenge'])} bp), {t['beschreibung']}")
    if R.get("gelockert"):
        z.append("HINWEIS: " + R["gelockert"])
    if R.get("eingerueckt"):
        v, hi = R["eingerueckt"]
        z.append(f"HINWEIS: Am Rand des Zielbereichs gab es keine brauchbaren Primer. Das Produkt lässt vorn "
                 f"{v} bp und hinten {hi} bp des Zielbereichs aus. Zum Klonieren eines vollständigen Gens ist "
                 f"das nicht geeignet; dafür den Zielbereich von Hand setzen oder flankierende Sequenz mitnehmen.")
    for w in R["warnungen"]:
        z.append("WARNUNG: " + w)
    for i, p in enumerate(R["paare"], 1):
        f, r = p["f"], p["r"]
        z.append("")
        z.append(f"Paar {i}: Produkt {_tausend(p['produkt'])} bp")
        for rolle, pr in (("vorwärts", f), ("rückwärts", r)):
            z.append(f"  {rolle:10s} 5'-{pr['seq']}-3'  {pr['laenge']} nt, Tm {pr['tm']:.1f} °C, "
                     f"GC {pr['gc']:.0f} %, Position {pr['von']}–{pr['bis']}, "
                     f"Bindestellen: {pr.get('treffer_eigen', '?')} eigen / {pr.get('treffer_fremd', '?')} in anderen Sequenzen")
            if pr.get("klonierung"):
                k = pr["klonierung"]
                z.append(f"             mit {k['enzym']}-Schnittstelle: 5'-{k['seq']}-3'")
    if R.get("einzelschneider"):
        z.append("")
        z.append("Einzelschneider in der Sequenz: " + ", ".join(R["einzelschneider"]))
    return "\n".join(z)
