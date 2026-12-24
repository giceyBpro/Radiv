// Calculateur et page imprimable en plusieurs langues, dans un vrai navigateur : drapeaux, formulaire traduit, calcul et libellés traduits,
// langue du document de la page imprimable (retraduction par l'API). Usage: node tests/test-browser-i18n.js
const { spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
let chromium; for (const m of ['playwright', '/opt/node-tools/node_modules/playwright']) { try { ({ chromium } = require(m)); break; } catch (e) { /* suivant */ } }
const ROOT = path.join(__dirname, '..'); const PORT = 8105; const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0; let fail = 0;
const t = (n, c, d = '') => { if (c) { pass += 1; console.log(`OK    ${n}`); } else { fail += 1; console.log(`ÉCHEC ${n} ${d}`); } };
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-br-')); fs.mkdirSync(path.join(data, 'var'));
  fs.writeFileSync(path.join(data, 'var/languages.json'), JSON.stringify({ en: { site: true, print: true }, de: { site: true, print: true }, es: { site: false, print: true }, ar: { site: false, print: true } }));
  const router = path.join(data, 'router.php');
  fs.writeFileSync(router, `<?php $p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); if ($p === '/print') { readfile('${ROOT}/public/print.html'); return true; } if (in_array($p, ['/', '/calculateur', '/en/', '/de/', '/sitemap.xml'], true) || str_starts_with($p, '/api/')) { putenv('RADIV_BACKEND=${ROOT}/backend'); require '${ROOT}/public/api/index.php'; return true; } return false;`);
  const php = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(ROOT, 'public'), router], { env: { ...process.env, DATA_DIR: data, SITE_PUBLIC_URL: BASE }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/en/`);
  await page.waitForFunction(() => document.querySelectorAll('#isotope option').length > 3, null, { timeout: 8000 });
  t('liste des traitements en anglais (libellé RadIV traduit)', (await page.$$eval('#isotope option', (o) => o.map((x) => x.textContent))).includes('Lutetium-177 · PSMA (RLT)'));
  t('drapeaux FR / EN / DE en haut à droite, avec liens', await page.$$eval('.lang-switch a', (a) => a.map((x) => new URL(x.href).pathname).join()) === '/calculateur,/en/,/de/' && (await page.locator('.lang-switch').boundingBox()).x > 500);
  t('avertissement d\'application affiché (langue autre que le français)', await page.locator('#countryNote').isVisible());
  t('avant le calcul : ni le bouton de version imprimable ni les boutons de langue ne sont affichés', !(await page.isVisible('#printBtn')) && !(await page.isVisible('#printLangs')));
  await page.selectOption('#isotope', 'psma_177lu'); await page.fill('#doseRate', '60'); await page.fill('#patientSize', '175');
  await page.click('#calculateBtn');
  await page.waitForSelector('#resultsBody tr', { timeout: 8000 });
  const rows = await page.$$eval('#resultsBody tr', (tr) => tr.map((r) => r.innerText));
  t('résultat : situations et conditions en anglais, décimales à l\'anglaise', rows.some((r) => /partner over 60/.test(r) && /0\.3 m \(night\)/.test(r) && /dose limit: 15 mSv/.test(r)), rows[0]);
  t('en-tête et période effective en anglais', /restriction duration/i.test(await page.innerText('#durationHead')) && /Effective half-life used, in days: \d/.test(await page.innerText('#effectiveDaysText')));
  // Page imprimable : ouverte depuis le calculateur anglais ; seuls les textes destinés au patient changent de langue, le contexte reste en anglais
  t('calculateur anglais : boutons des autres langues d\'impression à côté de « version imprimable » (sans EN), avec drapeau et nom de la langue dans la langue du site en info-bulle', await page.isVisible('#printLangs') && await page.isVisible('#printBtn') && (await page.locator('#printBtn').evaluate((b) => b.nextElementSibling.id)) === 'printLangs' && (await page.$$eval('#printLangBtns button', (b) => b.map((x) => x.lastElementChild.textContent).join())) === 'FR,DE,ES,AR' && (await page.$$eval('#printLangBtns button', (b) => b.map((x) => `${x.title}:${!!x.querySelector('svg.flag')}`).join())) === 'French:true,German:true,Spanish:true,Arabic:true');
  const [print] = await Promise.all([ctx.waitForEvent('page'), page.click('#printBtn')]);
  await print.waitForSelector('#printLang option', { state: 'attached', timeout: 8000 });
  await print.waitForFunction(() => document.getElementById('resultRows').children.length > 3, null, { timeout: 8000 });
  t('page imprimable : menu « Langue du document » (FR, EN, DE, ES, AR), langue de la page d\'origine présélectionnée', (await print.$$eval('#printLang option', (o) => o.map((x) => x.value).join())) === 'fr,en,de,es,ar' && (await print.inputValue('#printLang')) === 'en');
  t('page imprimable en anglais : textes fixes et lignes traduits', /Print/.test(await print.innerText('#printNowBtn')) && /Contact restriction durations/.test(await print.innerText('h1')) && /partner/.test(await print.innerText('#resultRows')));
  const ctxEn = async () => /Print/.test(await print.innerText('#printNowBtn')) && /Date:/.test(await print.innerText('.topline')) && /Data entered/.test(await print.innerText('main')) && /Effective half-life used/.test(await print.innerText('#effectiveText')) && /Dose rate|Treatment type/.test(await print.innerText('#inputGrid'));
  await print.selectOption('#printLang', 'de');
  await print.waitForFunction(() => /Partner/.test(document.getElementById('resultRows').innerText), null, { timeout: 8000 });
  t('document en allemand : titre, résultat et mention de traduction en allemand, contexte (boutons, date, saisies) resté en anglais', /Dauer der Kontaktbeschränkungen/.test(await print.innerText('h1')) && /Enger Kontakt/.test(await print.innerText('#resultRows')) && /maßgeblich/.test(await print.innerText('#translationNotes')) && await ctxEn() && (await print.getAttribute('html', 'lang')) === 'en' && (await print.getAttribute('h1', 'lang')) === 'de');
  await print.selectOption('#printLang', 'fr');
  await print.waitForFunction(() => /Proximité/.test(document.getElementById('resultRows').innerText), null, { timeout: 8000 });
  t('document en français depuis une page anglaise : résultat en français, mention de traduction masquée, contexte en anglais', /Durées de restriction/.test(await print.innerText('h1')) && !(await print.locator('#translationNotes').isVisible()) && await ctxEn());
  await print.selectOption('#printLang', 'ar');
  await print.waitForFunction(() => /[\u0600-\u06FF]/.test(document.getElementById('resultRows').innerText), null, { timeout: 8000 });
  t('document en arabe : titre et résultat de droite à gauche en police arabe hébergée, page et contexte restent en anglais de gauche à droite', (await print.getAttribute('h1', 'dir')) === 'rtl' && (await print.getAttribute('table', 'dir')) === 'rtl' && (await print.evaluate(() => document.documentElement.dir)) === 'ltr' && /Noto Sans Arabic/.test(await print.evaluate(() => getComputedStyle(document.querySelector('h1')).fontFamily)) && !/Noto Sans Arabic/.test(await print.evaluate(() => getComputedStyle(document.getElementById('inputGrid')).fontFamily)) && /[\u0600-\u06FF]/.test(await print.innerText('h1')) && await print.locator('#translationNotes').isVisible() && await ctxEn());
  await print.selectOption('#printLang', 'es');
  await print.waitForFunction(() => /Proximidad/.test(document.getElementById('resultRows').innerText), null, { timeout: 8000 });
  t('document en espagnol : titre, résultat et note d\'application en espagnol, sens de lecture rétabli, aucun texte français', (await print.getAttribute('h1', 'dir')) === 'ltr' && /Duración de las restricciones/.test(await print.innerText('h1')) && !/Calcul fondé|Avertissement|Durée|Situation/.test(await print.innerText('main')) && /Cálculo basado en la armonización francesa/.test(await print.innerText('main')) && await ctxEn());
  // Situation personnalisée : absente du document si le médecin ne l'a pas saisie, sinon libellé destiné au patient (français compris)
  t('page imprimable sans situation personnalisée : ligne absente', (await print.locator('#resultRows tr').count()) === 7 && !/personalizada|usuario/.test(await print.innerText('#resultRows')));
  await page.evaluate(() => { for (const [id, v] of [['userHours1', '2'], ['userDistance1', '0.5'], ['userHours2', '1'], ['userLimit', '1']]) document.getElementById(id).value = v; });
  await page.click('#calculateBtn');
  await page.waitForFunction(() => /Personalised situation/.test(document.getElementById('resultsBody').innerText), null, { timeout: 8000 });
  const [custom] = await Promise.all([ctx.waitForEvent('page'), page.click('#printLangBtns button:has-text("FR")')]);
  await custom.waitForFunction(() => /Proximité/.test(document.getElementById('resultRows').innerText), null, { timeout: 8000 });
  t('page imprimable avec situation personnalisée : ligne « Situation personnalisée » et sa durée', /Situation personnalisée\s+\d+/.test(await custom.innerText('#resultRows')) && !/Scénario utilisateur/.test(await custom.innerText('main')));
  await custom.close();
  // Bouton de langue à côté de « version imprimable » : ouvre directement la page dans cette langue
  const [print2] = await Promise.all([ctx.waitForEvent('page'), page.click('#printLangBtns button:has-text("DE")')]);
  await print2.waitForFunction(() => document.getElementById('resultRows').children.length > 3 && /Enger Kontakt/.test(document.getElementById('resultRows').innerText), null, { timeout: 8000 });
  t('bouton DE du calculateur anglais : page imprimable ouverte directement en allemand, contexte en anglais', /[?&]lang=de/.test(print2.url()) && (await print2.inputValue('#printLang')) === 'de' && /Print/.test(await print2.innerText('#printNowBtn')) && /Dauer der Kontaktbeschränkungen/.test(await print2.innerText('h1')));
  await print2.close();
  // Allemand : page /de/ et retour français par le drapeau
  await page.goto(`${BASE}/de/?isotope=psma_177lu`);
  await page.waitForFunction(() => document.querySelectorAll('#isotope option').length > 3);
  t('/de/ : formulaire en allemand, présélection du traitement conservée', /Dauer der Kontaktbeschränkungen/.test(await page.innerText('h1')) && (await page.inputValue('#isotope')) === 'psma_177lu');
  await page.click('.lang-switch a[hreflang="fr"]');
  await page.waitForFunction(() => document.documentElement.lang === 'fr');
  t('drapeau FR : retour à l\'accueil français en gardant ?isotope=', /isotope=psma_177lu/.test(page.url()) && /Durée de restriction des contacts/.test(await page.innerText('h1')));
  t('aucune erreur JavaScript', errors.length === 0, errors.join('|'));
  await browser.close(); php.kill(); fs.rmSync(data, { recursive: true, force: true });
  console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
