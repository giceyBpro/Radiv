// Multilingue : pages /en/ et /de/ (activation depuis le backend), libellés de l'API avec « lang », dictionnaire de la page imprimable.
// Usage: node tests/test-i18n.js
const { spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.join(__dirname, '..'); const PORT = 8103; const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0; let fail = 0;
const t = (n, c, d = '') => { if (c) { pass += 1; console.log(`OK    ${n}`); } else { fail += 1; console.log(`ÉCHEC ${n} ${d}`); } };
const post = (body, q = '') => fetch(`${BASE}/api/calculate${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const BODY = { isotope_code: 'iode131_25_fixation', dose_rate: 100, patient_size_cm: 170, cure_count: 1 };
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-'));
  const router = path.join(data, 'router.php');
  fs.writeFileSync(router, `<?php $p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); if (in_array($p, ['/', '/calculateur', '/en', '/en/', '/de/', '/es/', '/ar/', '/fr/', '/sitemap.xml'], true) || str_starts_with($p, '/api/')) { putenv('RADIV_BACKEND=${ROOT}/backend'); require '${ROOT}/public/api/index.php'; return true; } return false;`);
  const srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(ROOT, 'public'), router], { env: { ...process.env, DATA_DIR: data, SITE_PUBLIC_URL: BASE }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  const varDir = path.join(data, 'var'); fs.mkdirSync(varDir, { recursive: true });

  // 1. Rien d'actif par défaut : tout reste en français, aucune langue ne fuit
  let res = await fetch(`${BASE}/en/`);
  t('langue désactivée : /en/ répond 404', res.status === 404);
  let fr = await (await fetch(`${BASE}/calculateur`)).text();
  t('une seule langue active : aucun sélecteur de drapeaux ni hreflang', !/lang-switch"|hreflang/.test(fr.replace(/\.lang-switch[^{]*\{/g, '')) && /<html lang="fr">/.test(fr));
  const frCalc = await post(BODY);
  t('API sans « lang » : réponse du moteur inchangée (aucun champ « lang »)', frCalc.ok === true && !('lang' in frCalc) && frCalc.rows[0].label.startsWith('Proximité'));
  const ignored = await post({ ...BODY, lang: 'en' });
  t('« lang » d\'une langue désactivée : ignoré (français, pas de champ lang)', !('lang' in ignored) && ignored.rows[0].label.startsWith('Proximité'));
  t('/api/i18n : 404 tant que la langue est désactivée', (await fetch(`${BASE}/api/i18n?lang=en`)).status === 404);
  const pc = await (await fetch(`${BASE}/api/public-config`)).json();
  t('public-config : seules les langues françaises annoncées', JSON.stringify(pc.languages.site.map((l) => l.code)) === '["fr"]' && JSON.stringify(pc.languages.print.map((l) => l.code)) === '["fr"]');

  // 2. Activation : calculateur en anglais seulement, impression en anglais et allemand
  fs.writeFileSync(path.join(varDir, 'languages.json'), JSON.stringify({ en: { site: true, print: true }, de: { site: false, print: true } }));
  res = await fetch(`${BASE}/en/`); const en = await res.text();
  t('/en/ : 200, <html lang="en">, canonique /en/ et hreflang', res.status === 200 && /<html lang="en">/.test(en) && en.includes(`<link rel="canonical" href="${BASE}/en/" />`) && en.includes(`hreflang="fr" href="${BASE}/calculateur"`) && en.includes(`hreflang="en" href="${BASE}/en/"`) && /hreflang="x-default"/.test(en));
  t('/de/ : 404 (calculateur désactivé pour cette langue)', (await fetch(`${BASE}/de/`)).status === 404);
  const text = en.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
  t('/en/ : titre, H1, formulaire et avertissement traduits', /<title>Radiation protection instructions after targeted radionuclide therapy \(TRT\)/.test(en) && /Duration of contact restrictions after targeted radionuclide therapy/.test(en) && /Calculate restriction durations/.test(text) && /Warning: only external exposure/.test(text) && /placeholder="empty"/.test(en));
  t('/en/ : plus aucun libellé français du formulaire', !/Calculer les durées|Débit de dose relevé|Taille du patient|Période effective|Informations indispensables|Mentions légales/.test(text), (text.match(/Calculer les durées|Débit de dose relevé|Taille du patient|Période effective|Informations indispensables|Mentions légales/) || [''])[0]);
  t('/en/ : sélecteur de drapeaux (FR, EN), langue courante marquée', /<nav class="lang-switch no-print"/.test(en) && /href="\/calculateur" hreflang="fr"/.test(en) && /href="\/en\/" hreflang="en"[^>]*aria-current="true"/.test(en) && !/href="\/de\/"/.test(en));
  t('/en/ : adresses relatives de la page rendues absolues (config.js, app.js, feuille de style) et textes injectés', /src="\/config\.js"/.test(en) && /src="\/app\.js/.test(en) && /href="\/vendor\/fonts\.css"/.test(en) && /window\.RADIV_I18N=\{/.test(en));
  t('/en/ : note d\'application de la méthode française présente (cachée en français par le script)', /id="countryNote" hidden>Calculation based on|id="countryNote" hidden>The calculation is based on the French/.test(en));
  fr = await (await fetch(`${BASE}/calculateur`)).text();
  t('calculateur français : hreflang vers /en/ et sélecteur', fr.includes(`hreflang="en" href="${BASE}/en/"`) && /href="\/en\/" hreflang="en"/.test(fr) && /<html lang="fr">/.test(fr) && !/RADIV_I18N/.test(fr));
  const garde = await (await fetch(`${BASE}/`)).text();
  t('page de garde : lien vers le calculateur dans chaque langue active', /href="\/en\/" hreflang="en"[^>]*>.*English/.test(garde) && !/href="\/de\/"/.test(garde));
  const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
  t('plan du site : /en/ avec liens hreflang', sm.includes(`<loc>${BASE}/en/</loc>`) && /xhtml:link rel="alternate" hreflang="fr"/.test(sm) && !sm.includes('/de/'));

  // 3. API
  const e = await post({ ...BODY, lang: 'en', user_hours_1: 2, user_distance_1: 0.5, user_hours_2: 1, user_limit: 1 });
  t('calcul avec lang=en : libellés et conditions en anglais, codes et valeurs inchangés, champ lang', e.lang === 'en' && e.rows[0].audience_code === 'conjoint_plus_60' && e.rows[0].label === 'Close contact, including at night, with a partner over 60 years old' && e.rows[0].condition === 'Exposure: 8 h at 0.3 m (night) + 3 h at 1 m · dose limit: 15 mSv' && e.rows[0].value === frCalc.rows[0].value && e.rows[7].condition === 'Exposure: 2 h at 0.5 m + 1 h at 1 m · dose limit: 1 mSv', JSON.stringify(e.rows[0]));
  t('calcul lang=en : isotope traduit (libellé, situation, remarque), référence bibliographique inchangée', e.selected.api_code === 'iode131_25_fixation' && e.selected.situation === 'Neoplasia' && e.selected.remark === 'half-life used: that of the thyroid' && e.selected.reference === frCalc.selected.reference, JSON.stringify(e.selected));
  const bad = await post({ isotope_code: 'radium223', lang: 'en' });
  t('erreurs du moteur traduites (messages, raison), noms de paramètres inchangés', bad.ok === false && bad.error.message === 'Calculation failed for isotope_code=radium223.' && /^For radium223, required fields: dose_rate, patient_size_cm/.test(bad.error.reason) && bad.lang === 'en', JSON.stringify(bad.error));
  const q = await post({ ...BODY, cure_count: 4 }, '?lang=en');
  t('« lang » aussi accepté en paramètre d\'adresse', q.lang === 'en');
  t('lang=de (impression seulement) : accepté par l\'API', (await post({ ...BODY, lang: 'de' })).rows[0].label.startsWith('Enger Kontakt'));
  const cfg = await (await fetch(`${BASE}/api/config?lang=de`)).json();
  t('/api/config?lang=de : scénarios et champs traduits, codes inchangés', cfg.lang === 'de' && cfg.scenarios[3].label === 'Fahrt mit öffentlichen Verkehrsmitteln' && cfg.scenarios[0].condition === 'Exposition: 8 h im Abstand von 0,3 m (nachts) + 3 h im Abstand von 1 m · Dosisgrenzwert: 15 mSv' && cfg.fields[0].code === 'dose_rate' && /Dosisleistung/.test(cfg.fields[0].label));
  const pce = await (await fetch(`${BASE}/api/public-config?lang=en`)).json();
  t('/api/public-config?lang=en : libellés de la liste et du champ taille traduits', pce.isotope_labels.psma_177lu === 'Lutetium-177 · PSMA (RLT)' && pce.field_labels.patient_size_cm === 'Patient height, in cm' && JSON.stringify(pce.languages.site.map((l) => l.code)) === '["fr","en"]' && JSON.stringify(pce.languages.print.map((l) => l.code)) === '["fr","en","de"]');
  t('public-config : langues d\'impression avec nom dans la langue du site et drapeau', pce.languages.print.find((l) => l.code === 'de').label === 'German' && /<svg class="flag"/.test(pce.languages.print[0].flag) && (await (await fetch(`${BASE}/api/public-config`)).json()).languages.print.find((l) => l.code === 'en').label === 'Anglais');
  const d = await (await fetch(`${BASE}/api/i18n?lang=de`)).json();
  t('/api/i18n?lang=de : textes de la page imprimable et correspondance français → allemand', d.ok && d.lang === 'de' && d.texts['print.btn.print'] === 'Drucken' && d.map['Imprimer'] === 'Drucken' && d.map['Durées de restriction des contacts après radiothérapie interne (RIV)'] !== undefined && d.locale === 'de-DE');
  const big = await fetch(`${BASE}/api/calculate?lang=en`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  t('erreur de l\'API traduite (JSON invalide)', (await big.json()).error === 'Invalid JSON');
  t('langue inconnue : ignorée', !('lang' in await post({ ...BODY, lang: 'xx' })));

  // 4. Couverture : chaque texte français de la page se retrouve dans le HTML ou le script (aucune traduction orpheline)
  const { execFileSync } = require('child_process');
  const out = execFileSync('php', ['-r', `
    define('RADIV_ENTRY', 1); require '${ROOT}/backend/src/lib/i18n_data.php';
    foreach (Radiv\\I18nData\\TEXTS as $k => $r) { if (!isset($r['en'], $r['de']) || trim($r['en']) === '' || trim($r['de']) === '') echo "VIDE $k\\n"; }
    $cnt = []; foreach (Radiv\\I18nData\\TEXTS as $k => $r) { $cnt[$r['fr']][] = $k; }
    foreach ($cnt as $fr => $keys) { if (count($keys) > 1) { $tr = array_unique(array_map(fn($k) => Radiv\\I18nData\\TEXTS[$k]['en'] . '|' . Radiv\\I18nData\\TEXTS[$k]['de'], $keys)); if (count($tr) > 1) echo "CONFLIT " . implode(',', $keys) . "\\n"; } }
  `]).toString();
  t('textes : aucune traduction vide, aucun même texte français traduit de deux façons', out.trim() === '', out);

  // 5. Langues « page imprimable seulement » (es, it, pt, ro, tr, ar) : jamais de pages /xx/ ni de drapeaux, textes et sens d'écriture pour l'impression
  fs.writeFileSync(path.join(varDir, 'languages.json'), JSON.stringify({ en: { site: true, print: true }, es: { site: true, print: true }, ar: { site: true, print: true }, tr: { site: false, print: true }, it: { site: false, print: false } }));
  t('langue d\'impression seule : /es/ répond 404 même si « site » est demandé', (await fetch(`${BASE}/es/`)).status === 404 && (await fetch(`${BASE}/ar/`)).status === 404);
  const pc5 = await (await fetch(`${BASE}/api/public-config`)).json();
  t('public-config : es et ar seulement pour l\'impression, jamais pour le calculateur ; langue non activée absente', JSON.stringify(pc5.languages.site.map((l) => l.code)) === '["fr","en"]' && JSON.stringify(pc5.languages.print.map((l) => l.code)) === '["fr","en","es","tr","ar"]' && pc5.languages.print.find((l) => l.code === 'ar').dir === 'rtl' && pc5.languages.print.find((l) => l.code === 'es').name === 'Español');
  const fr5 = await (await fetch(`${BASE}/calculateur`)).text();
  t('accueil : aucun drapeau ni hreflang pour une langue d\'impression seule', !/hreflang="(es|ar|tr)"|href="\/(es|ar)\/"/.test(fr5));
  const sm5 = await (await fetch(`${BASE}/sitemap.xml`)).text();
  t('plan du site : aucune adresse /es/ ni /ar/', !/\/(es|ar|tr)\//.test(sm5));
  const ar = await (await fetch(`${BASE}/api/i18n?lang=ar`)).json();
  t('/api/i18n?lang=ar : sens de droite à gauche, chiffres occidentaux, textes de la page imprimable', ar.ok && ar.dir === 'rtl' && ar.locale === 'ar-u-nu-latn' && ar.texts['print.btn.print'] === 'طباعة' && ar.texts['print.in.dx'] === 'المسافة X (m)' && /\{j\}.*\{h\}/.test(ar.texts['print.per']));
  t('/api/i18n?lang=it : ignorée tant qu\'elle n\'est pas activée', (await fetch(`${BASE}/api/i18n?lang=it`)).status === 404);
  const rows = {}; for (const l of ['es', 'tr', 'ar']) rows[l] = await post({ ...BODY, lang: l });
  t('calcul lang=es : libellé et condition en espagnol, valeurs et codes inchangés', rows.es.lang === 'es' && rows.es.rows[0].label === 'Proximidad, incluso por la noche, con su pareja mayor de 60 años' && rows.es.rows[0].condition === 'Exposición: 8 h a 0,3 m (noche) + 3 h a 1 m · límite de dosis: 15 mSv' && rows.es.rows[0].value === frCalc.rows[0].value, JSON.stringify(rows.es.rows[0]));
  t('calcul lang=tr : unités (h, m, mSv) en caractères latins, remarque « nuit » après la distance', rows.tr.rows[0].condition === 'Maruziyet: 8 h boyunca 0,3 m mesafede (gece) + 3 h boyunca 1 m mesafede · doz sınırı: 15 mSv', rows.tr.rows[0].condition);
  t('calcul lang=ar : conditions en arabe avec unités latines (isolats bidirectionnels), isotope traduit', rows.ar.lang === 'ar' && rows.ar.rows[0].condition === 'التعرّض: \u20668 h\u2069 على بُعد \u20660,3 m\u2069 (ليلاً) + \u20663 h\u2069 على بُعد \u20661 m\u2069 · حدّ الجرعة: \u206615 mSv\u2069' && /^[\u0600-\u06FF]/.test(rows.ar.rows[0].label) && rows.ar.selected.situation === 'ورم', rows.ar.rows[0].condition + ' | ' + rows.ar.selected.situation);
  const cure = await post({ ...BODY, cure_count: 4, lang: 'es' });
  t('conditions « par cure » / « répartie sur n cures » traduites en espagnol', cure.rows.every((r) => !/cure/.test(r.condition)), JSON.stringify(cure.rows.map((r) => r.condition).filter((c) => /cure/.test(c))));
  const out5 = execFileSync('php', ['-r', `
    define('RADIV_ENTRY', 1); require '${ROOT}/backend/src/lib/i18n_data.php';
    foreach (Radiv\\I18nData\\TEXTS as $k => $r) { if (!preg_match('/^(print\\.|scenarios\\.|iso\\..*\\.(display|situation|remark|reference)$|eng\\.|scn\\.|fields\\.(dose_rate|benign_activity_mbq|benign_fixation_pct|user_period_days|patient_size_cm)\\.(label|site))/', $k)) continue;
      foreach (['es','it','pt','ro','tr','ar'] as $l) { if (!isset($r[$l]) || trim($r[$l]) === '') echo "MANQUE $k $l\\n";
        else { preg_match_all('/\\{[^}]+\\}/', $r['fr'], $a); preg_match_all('/\\{[^}]+\\}/', $r[$l], $b); sort($a[0]); sort($b[0]); if ($a[0] !== $b[0]) echo "VARIABLES $k $l\\n"; } }
    }
  `]).toString();
  t('six langues d\'impression : chaque texte de la page, des situations, des traitements et des messages est traduit, variables {…} intactes', out5.trim() === '', out5);
  srv.kill(); fs.rmSync(data, { recursive: true, force: true });
  console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
