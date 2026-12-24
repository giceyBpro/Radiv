#!/usr/bin/env python3
"""Génère backend/src/lib/i18n_data.php depuis le classeur de traductions (feuilles « Site », « Impression », « Moteur - … », « Compléments »).
Usage : python3 tests/i18n-from-xlsx.py traductions.xlsx [impression_langues.xlsx]   (nécessite openpyxl).
Le second classeur (facultatif) ajoute les langues « page imprimable seulement » (es, it, pt, ro, tr, ar) aux clés déjà définies : ses colonnes fr/en/de sont ignorées. Colonnes : A clé, C français, D English, E Deutsch.
Les clés marquées « — » (non traduites) et les lignes vides sont ignorées ; les lignes de la feuille « Glossaire » aussi."""
import sys, openpyxl
SHEETS = ['Site (calculateur)', 'Impression', 'Moteur - scénarios & champs', 'Moteur - isotopes', 'Moteur - messages', 'Compléments']
def php(s): return "'" + str(s).replace('\\', '\\\\').replace("'", "\\'") + "'"
wb = openpyxl.load_workbook(sys.argv[1])
# Colonnes de langue reconnues par leur en-tête (une langue de plus = une colonne de plus avec l'un de ces titres).
LANGS = {'Français': 'fr', 'Français (référence)': 'fr', 'Français (référence)': 'fr', 'English': 'en', 'Deutsch': 'de', 'Español': 'es', 'Italiano': 'it', 'Português': 'pt', 'Română': 'ro', 'Türkçe': 'tr', 'العربية': 'ar'}
# Clés encore présentes dans les classeurs mais que le site n'utilise plus.
RETIRED = ('ref.carlier.post', 'patient.fr_only')
rows = {}
for name in SHEETS:
    ws = wb[name]
    cols = {i: LANGS[str(c.value).strip()] for i, c in enumerate(ws[1]) if c.value and str(c.value).strip() in LANGS}
    for r in ws.iter_rows(min_row=2, values_only=True):
        key = r[0]
        row = {lang: str(r[i]) for i, lang in cols.items() if r[i] is not None and str(r[i]) != '—'}
        if not key or key in RETIRED or 'fr' not in row or len(row) < 2: continue
        if key in rows: raise SystemExit('clé en double : ' + key)
        rows[key] = row
# Classeurs complémentaires : seulement les langues absentes du classeur principal (la clé doit exister déjà).
EXTRA_SKIP = ('Lisez-moi', 'Termes', 'Journal des corrections', 'Glossaire')
for extra in sys.argv[2:]:
    wx = openpyxl.load_workbook(extra)
    for ws in wx:
        if ws.title in EXTRA_SKIP: continue
        cols = {i: LANGS[str(c.value).strip()] for i, c in enumerate(ws[1]) if c.value and str(c.value).strip() in LANGS and LANGS[str(c.value).strip()] not in ('fr', 'en', 'de')}
        fr_col = next(i for i, c in enumerate(ws[1]) if c.value and str(c.value).strip() in LANGS and LANGS[str(c.value).strip()] == 'fr')
        for r in ws.iter_rows(min_row=2, values_only=True):
            key = r[0]
            if not key or key in RETIRED: continue
            if key not in rows: raise SystemExit('clé inconnue du classeur principal : ' + key + ' (' + ws.title + ')')
            if str(r[fr_col]).strip() != rows[key]['fr'].strip(): print('avertissement : français différent pour', key)
            for i, lang in cols.items():
                if r[i] is not None and str(r[i]).strip() != '': rows[key][lang] = str(r[i]).strip()
out = ["<?php", "// Textes traduits du site (FR/EN/DE), GÉNÉRÉ par tests/i18n-from-xlsx.py depuis le classeur de traductions : ne pas modifier à la main.",
       "declare(strict_types=1);", "", "namespace Radiv\\I18nData;", "",
       "if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API", "", "const TEXTS = ["]
for k, row in rows.items():
    out.append("    %s => [%s]," % (php(k), ", ".join("%s => %s" % (php(l), php(t)) for l, t in row.items())))
out.append("];")
open('backend/src/lib/i18n_data.php', 'w', encoding='utf-8').write("\n".join(out) + "\n")
print(len(rows), 'textes')
