#!/usr/bin/env python3
"""Génère backend/src/lib/i18n_data.php depuis le classeur de traductions (feuilles « Site », « Impression », « Moteur - … », « Compléments »).
Usage : python3 tests/i18n-from-xlsx.py traductions.xlsx   (nécessite openpyxl). Colonnes : A clé, C français, D English, E Deutsch.
Les clés marquées « — » (non traduites) et les lignes vides sont ignorées ; les lignes de la feuille « Glossaire » aussi."""
import sys, openpyxl
SHEETS = ['Site (calculateur)', 'Impression', 'Moteur - scénarios & champs', 'Moteur - isotopes', 'Moteur - messages', 'Compléments']
def php(s): return "'" + str(s).replace('\\', '\\\\').replace("'", "\\'") + "'"
wb = openpyxl.load_workbook(sys.argv[1])
# Colonnes de langue reconnues par leur en-tête (une langue de plus = une colonne de plus avec l'un de ces titres).
LANGS = {'Français': 'fr', 'Français (référence)': 'fr', 'Français (référence)': 'fr', 'English': 'en', 'Deutsch': 'de', 'Español': 'es', 'Italiano': 'it', 'Português': 'pt', 'Română': 'ro', 'Türkçe': 'tr', 'العربية': 'ar'}
rows = {}
for name in SHEETS:
    ws = wb[name]
    cols = {i: LANGS[str(c.value).strip()] for i, c in enumerate(ws[1]) if c.value and str(c.value).strip() in LANGS}
    for r in ws.iter_rows(min_row=2, values_only=True):
        key = r[0]
        row = {lang: str(r[i]) for i, lang in cols.items() if r[i] is not None and str(r[i]) != '—'}
        if not key or 'fr' not in row or len(row) < 2: continue
        if key in rows: raise SystemExit('clé en double : ' + key)
        rows[key] = row
out = ["<?php", "// Textes traduits du site (FR/EN/DE), GÉNÉRÉ par tests/i18n-from-xlsx.py depuis le classeur de traductions : ne pas modifier à la main.",
       "declare(strict_types=1);", "", "namespace Radiv\\I18nData;", "",
       "if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API", "", "const TEXTS = ["]
for k, row in rows.items():
    out.append("    %s => [%s]," % (php(k), ", ".join("%s => %s" % (php(l), php(t)) for l, t in row.items())))
out.append("];")
open('backend/src/lib/i18n_data.php', 'w', encoding='utf-8').write("\n".join(out) + "\n")
print(len(rows), 'textes')
