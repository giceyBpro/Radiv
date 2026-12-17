#!/usr/bin/env python3
"""Génère backend/src/lib/i18n_data.php depuis le classeur de traductions (feuilles « Site », « Impression », « Moteur - … », « Compléments »).
Usage : python3 tests/i18n-from-xlsx.py traductions.xlsx   (nécessite openpyxl). Colonnes : A clé, C français, D English, E Deutsch.
Les clés marquées « — » (non traduites) et les lignes vides sont ignorées ; les lignes de la feuille « Glossaire » aussi."""
import sys, openpyxl
SHEETS = ['Site (calculateur)', 'Impression', 'Moteur - scénarios & champs', 'Moteur - isotopes', 'Moteur - messages', 'Compléments']
def php(s): return "'" + str(s).replace('\\', '\\\\').replace("'", "\\'") + "'"
wb = openpyxl.load_workbook(sys.argv[1])
rows = {}
for name in SHEETS:
    for r in wb[name].iter_rows(min_row=2, values_only=True):
        key, fr, en, de = r[0], r[2], r[3], r[4]
        if not key or fr is None or en in (None, '—'): continue
        if key in rows: raise SystemExit('clé en double : ' + key)
        rows[key] = (str(fr), str(en), str(de))
out = ["<?php", "// Textes traduits du site (FR/EN/DE), GÉNÉRÉ par tests/i18n-from-xlsx.py depuis le classeur de traductions : ne pas modifier à la main.",
       "declare(strict_types=1);", "", "namespace Radiv\\I18nData;", "",
       "if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API", "", "const TEXTS = ["]
for k, (fr, en, de) in rows.items():
    out.append("    %s => [%s, %s, %s]," % (php(k), php(fr), php(en), php(de)))
out.append("];")
open('backend/src/lib/i18n_data.php', 'w', encoding='utf-8').write("\n".join(out) + "\n")
print(len(rows), 'textes')
