// Test de bout en bout de install.php sur un Apache vierge (port 8083) avec le faux GitHub de
// fake-services.js. Usage: node test-install.js <racine_web_vierge> <dossier_zips> <repo>
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const WWW = process.argv[2]; const REPO_DIR = process.argv[4]; const BASE = 'http://127.0.0.1:8083';
const KEY = 'cle-de-test-installation-0123456789abcdef'; const TOKEN = 'ghp_validtokenvalidtokenvalid1234';
const SECRET_SMTP = 'p@ss"w0rd!'; const GSECRET = 'google-secret-value-123';
let pass = 0; let fail = 0;
const t = (name, cond, detail = '') => { if (cond) { pass += 1; console.log(`OK    ${name}`); } else { fail += 1; console.log(`ÉCHEC ${name} ${detail}`); } };
const src = fs.readFileSync(path.join(REPO_DIR, 'install.php'), 'utf8');

function deployInstaller({ key = KEY, extra = {}, envConst = null } = {}) { // dossier vierge + install.php « préparé » par l'utilisateur
  fs.rmSync(WWW, { recursive: true, force: true }); fs.mkdirSync(WWW, { recursive: true });
  let code = src.replace("const INSTALL_KEY = 'CHANGEZ-MOI';", `const INSTALL_KEY = '${key}';`).replace("const GITHUB_API = 'https://api.github.com';", "const GITHUB_API = 'http://127.0.0.1:9202';");
  if (envConst !== null) code = code.replace("const ENV_FILE = '../.env';", `const ENV_FILE = '${envConst}';`);
  fs.writeFileSync(path.join(WWW, 'install.php'), code);
  for (const [f, c] of Object.entries(extra)) { fs.mkdirSync(path.dirname(path.join(WWW, f)), { recursive: true }); fs.writeFileSync(path.join(WWW, f), c); }
  require('child_process').execSync(`chown -R www-data:www-data ${WWW}; chmod -R u+rwX,go+rX ${WWW}`);
}
const post = async (fields) => { const r = await fetch(`${BASE}/install.php`, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual' }); return { status: r.status, text: await r.text(), headers: r.headers }; };
const listing = () => { const out = []; const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.name.startsWith('.install-attempts')) continue; n.isDirectory() ? walk(p) : out.push(path.relative(WWW, p)); } }; walk(WWW); return out.sort(); };
const snapshot = () => crypto.createHash('sha256').update(listing().map((f) => f + fs.readFileSync(path.join(WWW, f))).join('\0')).digest('hex');
const form = (over = {}) => ({ step: 'install', key: KEY, repo: 'giceyBpro/Radiv', ref: 'v1.1', token: TOKEN, site_url: BASE,
  google_id: 'cid.apps.googleusercontent.com', google_secret: GSECRET, admin_emails: 'admin@example.org, second@example.org', update_enabled: '1',
  smtp_host: 'smtp.example.org', smtp_port: '587', smtp_user: 'contact@example.org', smtp_pass: SECRET_SMTP,
  smtp_from: 'Site <no-reply@example.org>', contact_dest: 'dest@example.org', rounding: 'round', logging: 'full', retention: '3', logs_mb: '5', disk_mb: '100', ...over });
const msg = (html) => (html.match(/<p class="msg">([^<]*)</) || [])[1] || '';

(async () => {
  console.log('— Accès à l\'installeur');
  deployInstaller({ key: 'CHANGEZ-MOI' });
  let r = await fetch(`${BASE}/install.php`); t('clé non définie → 403, rien d\'autre', r.status === 403 && /Aucune clé/.test(await r.text()));
  deployInstaller({ key: 'trop-courte' }); r = await fetch(`${BASE}/install.php`); t('clé trop courte → 403', r.status === 403);
  deployInstaller(); r = await fetch(`${BASE}/install.php`); let html = await r.text();
  t('GET: simple formulaire de clé, aucune information sur l\'hébergement', r.status === 200 && /name="key"/.test(html) && !/PHP \d|curl|zip/i.test(html.replace(/<style[\s\S]*?<\/style>/, '')));
  t('en-têtes: noindex, CSP, no-store', /noindex/.test(r.headers.get('x-robots-tag')) && /default-src 'none'/.test(r.headers.get('content-security-policy')) && /no-store/.test(r.headers.get('cache-control')));
  r = await post({ step: 'check', key: 'mauvaise' }); t('clé incorrecte → 403', r.status === 403 && /incorrecte/.test(r.text));
  r = await post({ ...form(), key: 'mauvaise' }); t('installation avec mauvaise clé → 403, rien écrit', r.status === 403 && listing().join() === 'install.php');
  r = await post({ step: 'install' }); t('installation sans clé → 403', r.status === 403);
  r = await post({ step: 'nimporte', key: KEY }); t('étape inconnue avec bonne clé → 404', r.status === 404);

  console.log('\n— Diagnostic');
  r = await post({ step: 'check', key: KEY }); html = r.text;
  t('diagnostic affiché (PHP, extensions, écriture, GitHub)', r.status === 200 && /État de l'hébergement/.test(html) && />OK</.test(html) && /Accès sortant vers GitHub/.test(html));
  t('formulaire d\'installation proposé, clé reportée en champ caché', /name="step" value="install"/.test(html) && html.includes(`name="key" value="${KEY}"`));
  t('aucune erreur critique', !/class="ko"/.test(html), (html.match(/class="ko"[^<]*<\/td><td>[^<]*/) || [''])[0]);

  console.log('\n— Saisies invalides (rien ne doit être écrit)');
  const cases = [['dépôt invalide', { repo: 'pas un depot' }], ['version invalide', { ref: '../x' }], ['jeton de forme invalide', { token: 'court' }], ['adresse sans https', { site_url: 'http://exemple.fr' }],
    ['adresse avec chemin', { site_url: 'https://exemple.fr/chemin' }], ['e-mail administrateur invalide', { admin_emails: 'pas-un-mail' }], ['Google incomplet', { google_secret: '' }],
    ['SMTP incomplet', { smtp_user: '' }], ['port SMTP invalide', { smtp_port: 'abc' }], ['destinataire invalide', { contact_dest: 'x' }],
    ['arrondi invalide', { rounding: 'ceil' }], ['journalisation invalide', { logging: 'tout' }], ['conservation invalide', { retention: '-1' }], ['espace disque invalide', { disk_mb: 'abc' }], ['saut de ligne dans une valeur', { smtp_from: 'a\nINJECT=1' }]];
  for (const [label, over] of cases) { r = await post(form(over)); t(`${label} → refusé, formulaire réaffiché`, r.status === 400 && /name="step" value="install"/.test(r.text) && listing().join() === 'install.php', `${r.status} ${msg(r.text)}`); }
  t('les secrets saisis ne sont pas renvoyés dans le formulaire réaffiché', !(await post(form({ repo: 'x' }))).text.includes(GSECRET) && !(await post(form({ repo: 'x' }))).text.includes(TOKEN));

  console.log('\n— Échecs côté GitHub / archive (le site ne doit pas changer)');
  const before = snapshot();
  r = await post(form({ token: 'ghp_mauvaisjetonmauvaisjeton12345' })); t('jeton refusé par GitHub → interrompu', r.status === 500 && /jeton n(?:'|&#0?39;)est pas valide/.test(r.text) && snapshot() === before);
  r = await post(form({ ref: 'inexistant' })); t('version introuvable → interrompu', r.status === 500 && /introuvable/.test(r.text) && snapshot() === before);
  for (const [ref, re, label] of [['t3', /chemin invalide/, 'traversée de chemin'], ['t4', /lien symbolique/, 'lien symbolique'], ['t5', /syntaxe PHP/, 'erreur de syntaxe'], ['t6', /ne correspondant pas/, 'mauvais dossier racine'], ['t7', /incomplète ou trop ancienne/, 'version sans administration'], ['t8', /taille/, 'fichier trop gros']]) {
    r = await post(form({ ref })); t(`${label} → interrompu, site inchangé`, r.status === 500 && re.test(r.text) && snapshot() === before, msg(r.text));
    t(`${label}: dossier temporaire supprimé`, !fs.readdirSync(WWW).some((n) => n.startsWith('.install-tmp')));
  }
  t('aucun fichier hors de la liste blanche (.env, evil.php...)', listing().join() === 'install.php');

  console.log('\n— Échec d\'écriture en cours d\'installation: retour arrière complet');
  deployInstaller({ extra: { 'app.js': 'ANCIEN app.js', 'contact.html': 'ANCIEN contact', downloads: 'je suis un fichier, pas un dossier' } });
  const pre = snapshot(); r = await post(form());
  t('installation interrompue', r.status === 500 && /Installation interrompue/.test(r.text), msg(r.text));
  t('fichiers préexistants remis tels quels', fs.readFileSync(path.join(WWW, 'app.js'), 'utf8') === 'ANCIEN app.js' && fs.readFileSync(path.join(WWW, 'contact.html'), 'utf8') === 'ANCIEN contact');
  t('rien d\'autre ne reste (état identique à avant)', snapshot() === pre && !fs.existsSync(path.join(WWW, 'api')) && !fs.existsSync(path.join(WWW, 'backend')) && !fs.readdirSync(WWW).some((n) => n.startsWith('.install-tmp')), listing().join());

  console.log('\n— Version qui ne démarre pas: avertissement, installeur conservé, nouvel essai possible');
  deployInstaller({ extra: { '.htaccess': '# regle de l\'hebergeur\nAddDefaultCharset UTF-8\n', 'index.html': 'PAGE D\'ATTENTE' } });
  r = await post(form({ ref: 't9' }));
  t('avertissement (API qui ne répond pas)', /avertissement/.test(r.text) && /Échec/.test(r.text), msg(r.text));
  t('install.php conservé, pas de verrou', fs.existsSync(path.join(WWW, 'install.php')) && !fs.existsSync(path.join(WWW, 'api/.install-done')));

  console.log('\n— Installation réussie (v1.1) avec fichiers préexistants de l\'hébergeur');
  r = await post(form()); html = r.text;
  t('site installé', r.status === 200 && /Site installé/.test(html) && /1111111/.test(html), msg(html));
  t('contrôles: API, santé, administration', (html.match(/class="ok">OK</g) || []).length >= 3 && !/class="ko"/.test(html), (html.match(/<table>[\s\S]*<\/table>/) || [''])[0].replace(/<[^>]+>/g, ' ').slice(0, 300));
  t('install.php supprimé', !fs.existsSync(path.join(WWW, 'install.php')) && /a été supprimé/.test(html));
  t('install.php de l\'archive NON installé (liste blanche)', !fs.existsSync(path.join(WWW, 'install.php')));
  t('verrou posé', fs.existsSync(path.join(WWW, 'api/.install-done')));
  t('app.js de la version v1.1 installé', fs.readFileSync(path.join(WWW, 'app.js'), 'utf8').includes('fixture v1.1')); t('index.html de la page d\'attente remplacé', fs.readFileSync(path.join(WWW, 'index.html'), 'utf8') !== 'PAGE D\'ATTENTE');
  const cfg = fs.readFileSync(path.join(WWW, 'config.js'), 'utf8');
  t('config.js généré', cfg.includes(`RADIOPROTECTION_API_URL = "${BASE}/api"`) && cfg.includes(`RADIOPROTECTION_SITE_URL = "${BASE}"`));
  t('sitemap.xml et ligne Sitemap de robots.txt', fs.readFileSync(path.join(WWW, 'sitemap.xml'), 'utf8').includes(`<loc>${BASE}/</loc>`) && /^Sitemap: /m.test(fs.readFileSync(path.join(WWW, 'robots.txt'), 'utf8')));
  const ht = fs.readFileSync(path.join(WWW, '.htaccess'), 'utf8');
  t('.htaccess: règle de l\'hébergeur conservée', ht.includes('AddDefaultCharset UTF-8'));
  t('.htaccess: /health, /auth et raccourcis ajoutés', ht.includes('RewriteRule ^health/?$ api/index.php') && ht.includes('RewriteRule ^auth(/.*)?$ api/index.php') && ht.includes('RewriteRule ^legal/?$ mentions-legales.html'));
  t('.htaccess: en-têtes de sécurité (une seule fois), pas de HSTS ni de redirection en http local', ht.includes('# En-têtes de sécurité des pages v1') && ht.split('# En-têtes de sécurité').length === 2 && !ht.includes('Strict-Transport-Security') && !ht.includes('R=308'));
  const pageHdr = (await fetch(`${BASE}/index.html`)).headers; const apiHdr = (await fetch(`${BASE}/api/config`)).headers;
  t('pages: en-têtes de sécurité posés', pageHdr.get('x-content-type-options') === 'nosniff' && pageHdr.get('x-frame-options') === 'DENY' && /strict-origin-when-cross-origin/.test(pageHdr.get('referrer-policy') || '') && /frame-ancestors 'none'/.test(pageHdr.get('content-security-policy') || '') && /camera=\(\)/.test(pageHdr.get('permissions-policy') || ''), JSON.stringify([...pageHdr.entries()]));
  t('API: ses propres en-têtes restent prioritaires (CSP stricte, pas de doublon)', apiHdr.get('content-security-policy') === "default-src 'none'; frame-ancestors 'none'" && apiHdr.get('referrer-policy') === 'no-referrer' && apiHdr.get('x-frame-options') === 'DENY');
  t('polices et bibliothèques hébergées installées (vendor/)', fs.existsSync(path.join(WWW, 'vendor/fonts.css')) && fs.readFileSync(path.join(WWW, 'vendor/fonts.css'), 'utf8') === fs.readFileSync(path.join(REPO_DIR, 'public/vendor/fonts.css'), 'utf8'));
  const envFile = path.join(WWW, 'backend/config/runtime.env'); const env = fs.readFileSync(envFile, 'utf8');
  t('.runtime.env: quota disque (DISK_QUOTA_MB) renseigné', env.includes('DISK_QUOTA_MB="100"') && /^# Espace disque$/m.test(env));
  t('.runtime.env en 600', (fs.statSync(envFile).mode & 0o777) === 0o600);
  t('.runtime.env: valeurs et guillemets (mot de passe avec ")', env.includes(`SMTP_PASS='${SECRET_SMTP}'`) && env.includes(`GOOGLE_CLIENT_SECRET="${GSECRET}"`) && env.includes('ADMIN_GOOGLE_EMAILS="admin@example.org, second@example.org"') && env.includes('LOGS_MAX_BYTES="5242880"') && env.includes('ADMIN_UPDATE_ENABLED="true"'));
  t('.runtime.env: pas de jeton GitHub, SFMN sans URL (variables seulement en commentaire « #NOM= »)', !env.includes(TOKEN) && !/^UPDATE_GITHUB_TOKEN=/m.test(env) && !/^SFMN_CALCULATOR_URL=/m.test(env) && /^#UPDATE_GITHUB_TOKEN=$/m.test(env));
  t('.runtime.env lisible: sections et commentaires', /^# Site et API$/m.test(env) && /^# Formulaire de contact$/m.test(env) && /\n\n# Adresses Google autorisées/.test(env) && /^# Généré par install\.php/m.test(env));
  const everything = []; const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); n.isDirectory() ? walk(p) : everything.push(p); } }; walk(WWW);
  t('jeton GitHub jamais écrit sur le disque', !everything.some((f) => fs.readFileSync(f).includes(TOKEN)));
  const ver = JSON.parse(fs.readFileSync(path.join(WWW, 'backend/data/var/version.json'), 'utf8'));
  t('version.json et manifest.json pour les mises à jour futures', ver.sha === '1'.repeat(40) && ver.ref === 'v1.1' && JSON.parse(fs.readFileSync(path.join(WWW, 'backend/data/var/manifest.json'), 'utf8')).files.includes('public/api/index.php'));
  t('journal: opération install', /"action":"install"/.test(fs.readFileSync(path.join(WWW, 'backend/data/logs/updates.jsonl'), 'utf8')));
  t('logs/ et var/ interdits d\'accès HTTP', (await fetch(`${BASE}/backend/data/logs/updates.jsonl`)).status === 403 && (await fetch(`${BASE}/backend/data/var/version.json`)).status === 403 && (await fetch(`${BASE}/backend/config/runtime.env`)).status === 403);
  t('GET /api/config → 200', (await fetch(`${BASE}/api/config`)).status === 200);
  const calc = await (await fetch(`${BASE}/api/calculate`, { method: 'POST', headers: { Origin: BASE }, body: JSON.stringify({ isotope_code: 'radium223', dose_rate: 100, patient_size_cm: 150, calculation_mode: 'local' }) })).json();
  t('POST /api/calculate fonctionne (valeur de référence 38 j)', calc.ok === true && calc.recommendations_days.collegues_travail === 38);
  { const nk = await fetch(`${BASE}/api/calculate`, { method: 'POST', body: JSON.stringify({ isotope_code: 'radium223', dose_rate: 100, patient_size_cm: 150, calculation_mode: 'local' }) });
    t('appel extérieur sans clé d\'API accepté par défaut (clé facultative)', nk.status === 200 && (await nk.json()).ok === true); }
  { // Page de garde
    const garde = await fetch(`${BASE}/`); const gh = await garde.text();
    t('page de garde à / : canonique, liens vers /calculateur et /patient ; choix des fiches et fiche générale servis', garde.status === 200 && gh.includes(`<link rel="canonical" href="${BASE}/" />`) && /href="\/calculateur"/.test(gh) && /href="\/patient"/.test(gh) && (await fetch(`${BASE}/patient`)).status === 200 && (await fetch(`${BASE}/patient/comprendre-les-consignes`)).status === 200);
    const old = await fetch(`${BASE}/?isotope=psma_177lu`, { redirect: 'manual' });
    t('ancien lien /?isotope=… redirigé vers /calculateur', old.status === 301 && /\/calculateur\?isotope=psma_177lu$/.test(old.headers.get('location') || '')); }
  { // Référencement : balises propres à l'adresse du site, plan du site, robots, cache
    const hom = await fetch(`${BASE}/calculateur`); const html = await hom.text();
    const ld = (html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1]; let graph = [];
    try { graph = JSON.parse(ld)['@graph']; } catch (e) { /* signalé ci-dessous */ }
    t('calculateur : canonique absolue, og:url, og:image, nom du site (og:site_name)', hom.status === 200 && html.includes(`<link rel="canonical" href="${BASE}/calculateur" />`) && html.includes(`<meta property="og:url" content="${BASE}/calculateur" />`) && html.includes(`<meta property="og:image" content="${BASE}/og-image.png" />`) && /<meta property="og:site_name" content="127\.0\.0\.1" \/>/.test(html) && !html.includes('<!--SEO-HEAD-->'), html.slice(0, 200));
    t('accueil : lien vers l\'outil de la SFMN (adresse par défaut du fichier HTML tant que SFMN_CALCULATOR_URL est absent)', html.includes('data-sfmn-link href="https://www.acoramen.net/index.php?option=com_evictionperiod&amp;Itemid=5141&amp;lang=fr"') && /La SFMN propose un outil en ligne pour les calculs/.test(html));
    t('accueil : données structurées JSON-LD valides (WebSite, Person, WebApplication)', ['WebSite', 'Person', 'WebApplication'].every((ty) => graph.some((g) => g['@type'] === ty)) && graph.find((g) => g['@type'] === 'WebApplication').url === `${BASE}/calculateur` && graph.find((g) => g['@type'] === 'WebApplication').isAccessibleForFree === true);
    const etag = hom.headers.get('etag'); const r304 = await fetch(`${BASE}/calculateur`, { headers: { 'If-None-Match': etag } }); const head = await fetch(`${BASE}/calculateur`, { method: 'HEAD' });
    t('accueil : ETag, cache public, réponse 304, HEAD sans corps', !!etag && /public/.test(hom.headers.get('cache-control') || '') && r304.status === 304 && head.status === 200 && (await head.text()) === '');
    t('page de garde identique à /index.html', (await (await fetch(`${BASE}/index.html`)).text()) === (await (await fetch(`${BASE}/`)).text()));
    const leg = await (await fetch(`${BASE}/legal`)).text(); const leg2 = await (await fetch(`${BASE}/mentions-legales.html`)).text();
    t('mentions légales : indexables, canonique absolue /legal', leg === leg2 && leg.includes(`<link rel="canonical" href="${BASE}/legal" />`) && /name="robots" content="index, follow"/.test(leg) && /<meta name="description"/.test(leg));
    const sm = await fetch(`${BASE}/sitemap.xml`); const smt = await sm.text();
    t('plan du site : accueil et mentions légales avec date de modification', sm.status === 200 && /xml/.test(sm.headers.get('content-type') || '') && smt.includes(`<loc>${BASE}/</loc>`) && smt.includes(`<loc>${BASE}/legal</loc>`) && (smt.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) || []).length === 2);
    const rb = await (await fetch(`${BASE}/robots.txt`)).text(); const og = await fetch(`${BASE}/og-image.png`);
    t('robots.txt : tout autorisé sauf API et modèles, configuration de la page accessible, plan du site déclaré', /^Allow: \/$/m.test(rb) && /^Disallow: \/api\/$/m.test(rb) && /^Allow: \/api\/config$/m.test(rb) && /^Allow: \/api\/public-config$/m.test(rb) && /^Disallow: \/downloads\/$/m.test(rb) && /^Sitemap: .*\/sitemap\.xml$/m.test(rb) && !/\/auth/.test(rb));
    t('image de partage et icône servies', og.status === 200 && /png/.test(og.headers.get('content-type') || '') && (await fetch(`${BASE}/favicon.ico`)).status === 200);
    t('pages secondaires en « noindex » (test API...)', (await (await fetch(`${BASE}/test-api`)).text()).includes('noindex'));
  }
  t('GET /health → 200', (await fetch(`${BASE}/health`)).status === 200);
  const au = await fetch(`${BASE}/auth`, { redirect: 'manual' }); t('/auth redirige vers Google', au.status === 302 && /accounts\.google\.com/.test(au.headers.get('location')), `${au.status} ${au.headers.get('location')}`);
  const tox = async (u) => { const x = await fetch(`${BASE}${u}`, { redirect: 'manual' }); return [x.status, x.headers.get('location')]; };
  t('/tox → redirection permanente vers tox.radiv.fr', JSON.stringify(await tox('/tox')) === JSON.stringify([301, 'https://tox.radiv.fr/']) && JSON.stringify(await tox('/tox/')) === JSON.stringify([301, 'https://tox.radiv.fr/']) && JSON.stringify(await tox('/tox.html')) === JSON.stringify([301, 'https://tox.radiv.fr/']));
  t('/tox/chemin?x=1 → même chemin et paramètres sur tox.radiv.fr', JSON.stringify(await tox('/tox/page/2?x=1')) === JSON.stringify([301, 'https://tox.radiv.fr/page/2?x=1']));
  t('autres adresses voisines non redirigées (/toxic, /tox-autre)', (await tox('/toxic'))[0] === 404 && (await tox('/tox-autre'))[0] === 404);
  t('règle /tox en tête de .htaccess, une seule fois', ht.indexOf('# /tox (redirection vers tox.radiv.fr) v1') >= 0 && ht.split('# /tox (redirection').length === 2 && ht.indexOf('# /tox (redirection') < ht.indexOf('# /legal') || ht.indexOf('# /tox (redirection') < ht.indexOf('mentions-legales.html'));
  t('/install.php inexistant après installation', (await fetch(`${BASE}/install.php`)).status === 404);

  console.log('\n— Configuration lue dans un .env (hors du dossier public)');
  const ENVDIR = path.dirname(WWW); const ENVF = path.join(ENVDIR, '.env');
  const baseEnv = (extra = '') => ['# déploiement', 'GIT_REPO=https://github.com/giceyBpro/Radiv.git', 'GIT_BRANCH=v1.1', `SITE_PUBLIC_URL="${BASE}"   # commentaire en fin de ligne`,
    'GOOGLE_CLIENT_ID=cid.apps.googleusercontent.com', `GOOGLE_CLIENT_SECRET=${GSECRET}`, 'ADMIN_GOOGLE_EMAILS="admin@example.org, second@example.org"', 'ADMIN_UPDATE_ENABLED=true',
    'SMTP_HOST=smtp.example.org', 'SMTP_PORT=587', 'SMTP_USER=contact@example.org', `SMTP_PASS='${SECRET_SMTP}'`, 'SMTP_FROM=Site <no-reply@example.org>', 'CONTACT_DEST=dest@example.org',
    'SFMN_CALCULATOR_URL=https://sfmn.example.org/calc',
    'CORE_GITHUB_REPO=acme/riv-core-prive', 'CORE_GITHUB_TOKEN=ghp_privatecoretokenprivate12345',
    'RESTRICTION_ROUNDING_MODE=floor', 'MEASUREMENT_LOGGING_LEVEL=user', 'LOGS_RETENTION_MONTHS=6', 'LOGS_MAX_BYTES=3145728', 'CALCULATE_RATE_LIMIT=33', 'TRUSTED_PROXIES=', 'RATE_LIMIT_BACKEND=file', extra].join('\n') + '\n';
  const writeEnv = (text, file = ENVF) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); require('child_process').execSync(`chown -R www-data:www-data ${path.dirname(file)}; chmod 640 ${file}`); };
  const dropEnv = () => { for (const f of [ENVF, path.join(ENVDIR, 'private')]) fs.rmSync(f, { recursive: true, force: true }); };
  const envForm = (over = {}) => ({ step: 'install', key: KEY, use_env: '1', ...over });

  deployInstaller(); writeEnv(baseEnv());
  r = await post({ step: 'check', key: KEY }); html = r.text;
  t('.env trouvé: configuration affichée', /Configuration lue dans le fichier de configuration/.test(html) && html.includes('giceyBpro/Radiv') && html.includes('v1.1') && html.includes(BASE));
  t('secrets masqués, jamais renvoyés au navigateur', ![GSECRET, SECRET_SMTP, 'p@ss'].some((x) => html.includes(x)) && /●●●/.test(html));
  t('seuls la version et le jeton sont demandés', /name="use_env" value="1"/.test(html) && /name="ref"/.test(html) && /name="token"/.test(html) && !/name="smtp_host"/.test(html) && !/name="google_secret"/.test(html));
  const beforeEnv = snapshot();
  r = await post(envForm({ ref: 'v1.1' })); t('sans jeton → refusé, rien écrit', r.status === 400 && /jeton/i.test(r.text) && snapshot() === beforeEnv, msg(r.text));
  r = await post(envForm({ ref: 'v1.1', token: 'ghp_mauvaisjetonmauvaisjeton12345' })); t('jeton refusé par GitHub → interrompu, rien écrit', r.status === 500 && snapshot() === beforeEnv);
  r = await post(envForm({ ref: 'v1.1', token: 'court' })); t('jeton de forme invalide → refusé', r.status === 400 && snapshot() === beforeEnv);

  r = await post(envForm({ ref: 'v1.1', token: TOKEN, site_url: 'https://evil.example', google_id: 'evil', smtp_host: 'evil.example', admin_emails: 'pirate@evil.example', repo: 'evil/repo' }));
  html = r.text;
  t('installation depuis le .env avec le seul jeton saisi', r.status === 200 && /Site installé/.test(html) && /1111111/.test(html), msg(html));
  const env2 = fs.readFileSync(path.join(WWW, 'backend/config/runtime.env'), 'utf8');
  t('champs du formulaire ne peuvent pas écraser le .env (site, Google, SMTP, dépôt)', !/evil/.test(env2) && env2.includes(`SITE_PUBLIC_URL="${BASE}"`) && env2.includes('ADMIN_GOOGLE_EMAILS="admin@example.org, second@example.org"') && env2.includes('SMTP_HOST="smtp.example.org"'));
  t('valeurs du .env reportées (arrondi, journal, limites, SFMN, proxies, rate-limit)', ['RESTRICTION_ROUNDING_MODE="floor"', 'MEASUREMENT_LOGGING_LEVEL="user"', 'LOGS_RETENTION_MONTHS="6"', 'LOGS_MAX_BYTES="3145728"', 'CALCULATE_RATE_LIMIT="33"', 'TRUSTED_PROXIES=""', 'RATE_LIMIT_BACKEND="file"', 'SFMN_CALCULATOR_URL="https://sfmn.example.org/calc"', 'CORE_GITHUB_REPO="acme/riv-core-prive"', 'CORE_GITHUB_TOKEN="ghp_privatecoretokenprivate12345"', 'ADMIN_UPDATE_ENABLED="true"', `SMTP_PASS='${SECRET_SMTP}'`].every((x) => env2.includes(x)), env2);
  { const U = 'https://sfmn.example.org/calc'; const home2 = await (await fetch(`${BASE}/calculateur`)).text(); const leg2 = await (await fetch(`${BASE}/legal`)).text(); const pc = await (await fetch(`${BASE}/api/public-config`)).json();
    t('lien vers l\'outil de la SFMN = SFMN_CALCULATOR_URL du .env (accueil, configuration publique)', home2.includes(`data-sfmn-link href="${U}"`) && pc.sfmn_tool_url === U, `${pc.sfmn_tool_url}`); }
  t('jeton saisi absent du disque', ![...(function* w(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, n.name); if (n.isDirectory()) yield* w(q); else yield q; } })(ENVDIR)].some((f) => fs.readFileSync(f).includes(TOKEN)));
  t('.env d\'origine intact (hors dossier public, conservé)', fs.readFileSync(ENVF, 'utf8') === baseEnv() && /n'a pas été modifié/.test(html.replace(/&#039;/g, "'")));
  { const cfg = await (await fetch(`${BASE}/api/config`)).json();
    t('configuration publique: aucun mode de calcul annoncé (le calcul SFMN n\'est plus proposé)', cfg.calculation_modes === undefined && cfg.default_calculation_mode === undefined && cfg.sfmn_calculator_url === undefined && Array.isArray(cfg.isotopes)); }
  t('version installée = celle du .env (v1.1)', JSON.parse(fs.readFileSync(path.join(WWW, 'backend/data/var/version.json'), 'utf8')).sha === '1'.repeat(40));

  console.log('\n— Jetons présents dans le .env');
  deployInstaller(); writeEnv(baseEnv(`UPDATE_GITHUB_TOKEN=${TOKEN}`));
  r = await post({ step: 'check', key: KEY }); t('UPDATE_GITHUB_TOKEN valide → champ jeton masqué', !/name="token"/.test(r.text) && /name="use_env"/.test(r.text) && !r.text.includes(TOKEN));
  r = await post(envForm({ ref: 'main' })); const envT = fs.readFileSync(path.join(WWW, 'backend/data/var/version.json'), 'utf8');
  t('installation sans rien saisir, version surchargeable (main → v1.2)', /Site installé/.test(r.text) && JSON.parse(envT).sha === '2'.repeat(40) && fs.readFileSync(path.join(WWW, 'app.js'), 'utf8').includes('fixture v1.2'));
  t('UPDATE_GITHUB_TOKEN reporté dans backend/config/runtime.env (600) pour que /auth ne le redemande pas', fs.readFileSync(path.join(WWW, 'backend/config/runtime.env'), 'utf8').includes(`UPDATE_GITHUB_TOKEN="${TOKEN}"`) && (fs.statSync(path.join(WWW, 'backend/config/runtime.env')).mode & 0o777) === 0o600);
  deployInstaller(); writeEnv(baseEnv(`GIT_TOKEN=${TOKEN}`));
  r = await post({ step: 'check', key: KEY }); t('GIT_TOKEN valide → champ jeton masqué', !/name="token"/.test(r.text));
  r = await post(envForm({ ref: 'v1.1' })); t('installation avec GIT_TOKEN', /Site installé/.test(r.text));
  t('GIT_TOKEN (jeton de déploiement) NON reporté dans api/', !fs.readFileSync(path.join(WWW, 'backend/config/runtime.env'), 'utf8').includes(TOKEN));
  deployInstaller(); writeEnv(baseEnv('UPDATE_GITHUB_TOKEN=ghp_perimeperimeperimeperime1234'));
  r = await post({ step: 'check', key: KEY }); t('jeton du .env refusé par GitHub → le champ jeton réapparaît', /name="token"/.test(r.text));
  const snap2 = snapshot(); r = await post(envForm({ ref: 'v1.1' })); t('…et sans jeton saisi, l\'installation échoue proprement', r.status === 500 && /jeton/.test(r.text) && snapshot() === snap2);
  r = await post(envForm({ ref: 'v1.1', token: TOKEN })); t('…avec un jeton saisi elle réussit', /Site installé/.test(r.text));
  t('le jeton périmé du .env n\'est pas reporté', !fs.readFileSync(path.join(WWW, 'backend/config/runtime.env'), 'utf8').includes('ghp_perime'));

  console.log('\n— .env invalide ou absent');
  deployInstaller(); writeEnv(baseEnv().replace('admin@example.org, second@example.org', 'pas-un-mail'));
  r = await post({ step: 'check', key: KEY }); t('valeur invalide signalée, et seuls les champs à corriger sont demandés (e-mails, sans les autres)', /Adresse administrateur invalide/.test(r.text) && /name="use_env"/.test(r.text) && /name="admin_emails"/.test(r.text) && !/name="smtp_host"/.test(r.text) && !/name="site_url"/.test(r.text));
  const snap3 = snapshot(); r = await post(envForm({ ref: 'v1.1', token: TOKEN })); t('installation refusée avec ce .env, rien écrit', r.status === 400 && /Adresse administrateur invalide/.test(r.text) && snapshot() === snap3);
  writeEnv(baseEnv().replace(/^SITE_PUBLIC_URL.*$/m, ''));
  r = await post({ step: 'check', key: KEY }); t('SITE_PUBLIC_URL manquant signalé et demandé', /Adresse du site invalide/.test(r.text) && /name="site_url"/.test(r.text) && !/name="google_id"/.test(r.text));
  writeEnv(baseEnv('SMTP_TIMEOUT_MS=15\nINJECT_ME=1'));
  r = await post({ step: 'check', key: KEY }); t('variables inconnues du .env ignorées (liste blanche)', !/INJECT_ME/.test(r.text) && /name="use_env"/.test(r.text));
  dropEnv(); r = await post({ step: 'check', key: KEY }); t('pas de .env → formulaire manuel + indication de l\'emplacement attendu', /name="smtp_host"/.test(r.text) && /Aucun fichier de configuration lisible/.test(r.text));
  r = await post(envForm({ ref: 'v1.1', token: TOKEN })); t('use_env sans fichier → refusé', r.status === 400 && /introuvable/.test(r.text) && listing().join() === 'install.php');

  console.log('\n— Informations manquantes du fichier de configuration: demandées à l\'installation');
  deployInstaller(); writeEnv(baseEnv().replace('ADMIN_GOOGLE_EMAILS="admin@example.org, second@example.org"\n', '').replace(/^SMTP_PASS.*$/m, ''));
  r = await post({ step: 'check', key: KEY });
  t('adresses admin et mot de passe SMTP manquants → champs demandés (secrets non préremplis)', /Complétez les informations/.test(r.text) && /name="admin_emails"/.test(r.text) && /name="smtp_pass"/.test(r.text) && !r.text.includes(GSECRET));
  const snap4 = snapshot();
  r = await post(envForm({ ref: 'v1.1', token: TOKEN, admin_emails: 'pas-un-mail', smtp_pass: 'x' })); t('saisie invalide → refusée, rien écrit', r.status === 400 && /Adresse administrateur invalide/.test(r.text) && snapshot() === snap4);
  r = await post(envForm({ ref: 'v1.1', token: TOKEN, admin_emails: 'nouveau@example.org', smtp_pass: 'mdp-saisi', site_url: 'https://evil.example', repo: 'evil/repo' }));
  const envM = fs.readFileSync(path.join(WWW, 'backend/config/runtime.env'), 'utf8');
  t('installation avec les valeurs saisies pour ce qui manquait', r.status === 200 && /Site installé/.test(r.text) && envM.includes('ADMIN_GOOGLE_EMAILS="nouveau@example.org"') && envM.includes('SMTP_PASS="mdp-saisi"'), msg(r.text));
  t('…sans pouvoir remplacer ce que le fichier renseigne (site, dépôt), et secrets conservés', !/evil/.test(envM) && envM.includes(`SITE_PUBLIC_URL="${BASE}"`) && envM.includes(`GOOGLE_CLIENT_SECRET="${GSECRET}"`));

  console.log('\n— Ancien config/runtime.env copié dans la racine du site (sert de .env)');
  deployInstaller(); dropEnv();
  const oldRuntime = ['# ancien runtime.env', `SITE_PUBLIC_URL="${BASE}"`, `UPDATE_GITHUB_REPO="giceyBpro/Radiv"`, 'GOOGLE_CLIENT_ID="cid.apps.googleusercontent.com"', `GOOGLE_CLIENT_SECRET="${GSECRET}"`,
    'ADMIN_GOOGLE_EMAILS="admin@example.org"', 'ADMIN_UPDATE_ENABLED="true"', 'RESTRICTION_ROUNDING_MODE="floor"', 'SITE_NAME="Mon site"', 'COPYRIGHT_OWNER="Mon asso"', ''].join('\n');
  writeEnv(oldRuntime, path.join(WWW, '.runtime.env'));
  r = await post({ step: 'check', key: KEY });
  t('.runtime.env de la racine reconnu comme fichier de configuration (dépôt déduit de UPDATE_GITHUB_REPO)', /Configuration lue dans le fichier de configuration/.test(r.text) && r.text.includes('giceyBpro/Radiv') && /dossier public/.test(r.text) && /name="token"/.test(r.text));
  r = await post(envForm({ ref: 'v1.1', token: TOKEN }));
  const envO = fs.readFileSync(path.join(WWW, 'backend/config/runtime.env'), 'utf8');
  t('installation depuis l\'ancien fichier', r.status === 200 && /Site installé/.test(r.text) && envO.includes('SITE_NAME="Mon site"') && envO.includes('COPYRIGHT_OWNER="Mon asso"') && envO.includes(`GOOGLE_CLIENT_SECRET="${GSECRET}"`), msg(r.text));
  t('…et le fichier de la racine publique est supprimé', !fs.existsSync(path.join(WWW, '.runtime.env')) && /a été supprimé/.test(r.text));
  deployInstaller(); writeEnv(oldRuntime, path.join(WWW, '.env'));
  r = await post({ step: 'check', key: KEY }); t('un .env copié dans la racine du site est lu aussi', /Configuration lue dans le fichier de configuration/.test(r.text));
  t('.htaccess du site: fichiers .env / .runtime.env refusés (après installation)', (r = await post(envForm({ ref: 'v1.1', token: TOKEN })), /Site installé/.test(r.text) && fs.readFileSync(path.join(WWW, '.htaccess'), 'utf8').includes('Fichiers de configuration refusés')));
  dropEnv();

  console.log('\n— Emplacement du backend');
  deployInstaller(); r = await post(form()); html = r.text;
  const ht0 = fs.readFileSync(path.join(WWW, '.htaccess'), 'utf8');
  t('par défaut: backend dans la racine web, protégé', /Site installé/.test(html) && fs.existsSync(path.join(WWW, 'backend/src/app.php')) && /Require all denied/.test(fs.readFileSync(path.join(WWW, 'backend/.htaccess'), 'utf8')) && ht0.includes('RewriteRule ^backend(/|$) - [F,L]'), msg(html));
  t('seule la façade est publique dans api/ (et api/backend.php généré)', fs.readdirSync(path.join(WWW, 'api')).sort().join() === '.htaccess,.install-done,backend.php,index.php' && fs.readFileSync(path.join(WWW, 'api/backend.php'), 'utf8').includes(path.join(WWW, 'backend')));
  t('code, configuration et données dans le backend uniquement', ['backend/src/lib/config.php', 'backend/assets/leaflet.js', 'backend/config/runtime.env', 'backend/data/var/version.json', 'backend/data/logs/updates.jsonl'].every((f) => fs.existsSync(path.join(WWW, f))) && !fs.existsSync(path.join(WWW, 'api/lib')) && !fs.existsSync(path.join(WWW, 'api/var')));
  const prot = await Promise.all(['backend/config/runtime.env', 'backend/src/app.php', 'backend/data/var/version.json', 'backend/'].map((u) => fetch(`${BASE}/${u}`).then((x) => x.status)));
  t('backend illisible depuis le web', prot.every((c) => c === 403 || c === 404), prot.join());
  t('contrôle de protection du backend affiché', /Backend protégé/.test(html) && /refus HTTP confirmé/.test(html));
  // Hébergement qui ignorerait les .htaccess : un faux serveur répond 200 « x » à tout, comme si le backend était lisible
  const lax = require('http').createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('x'); });
  await new Promise((ok) => lax.listen(8084, '127.0.0.1', ok));
  deployInstaller(); const snapLax = snapshot();
  r = await post(form({ site_url: 'http://127.0.0.1:8084' }));
  t('backend lisible par HTTP → installation interrompue AVANT d\'écrire les secrets', r.status === 500 && /lisible depuis le web/.test(r.text) && /HORS de la racine web/.test(r.text), msg(r.text));
  t('…et tout est remis en l\'état (aucun backend, aucun secret sur le disque)', snapshot() === snapLax && !fs.existsSync(path.join(WWW, 'backend')) && !fs.existsSync(path.join(WWW, 'api')));
  r = await post(form({ site_url: 'http://127.0.0.1:8084', backend_dir: '../radiv-backend-test' }));
  t('en plaçant le backend hors de la racine web, l\'installation passe (aucun contrôle HTTP nécessaire)', r.status === 200 && /Site installé|avertissement/.test(r.text) && fs.existsSync(path.join(path.dirname(WWW), 'radiv-backend-test/config/runtime.env')), msg(r.text));
  fs.rmSync(path.join(path.dirname(WWW), 'radiv-backend-test'), { recursive: true, force: true });
  await new Promise((ok) => lax.close(ok));
  const OUT = path.join(path.dirname(WWW), 'radiv-backend-test');
  fs.rmSync(OUT, { recursive: true, force: true });
  deployInstaller(); r = await post(form({ backend_dir: '../radiv-backend-test' })); html = r.text;
  t('backend hors de la racine web (../…)', /Site installé/.test(html) && fs.existsSync(path.join(OUT, 'src/app.php')) && !fs.existsSync(path.join(WWW, 'backend')) && fs.existsSync(path.join(OUT, 'config/runtime.env')) && /hors de la racine web/.test(html), msg(html));
  t('pointeur de la façade vers ce dossier, et l\'API répond', fs.readFileSync(path.join(WWW, 'api/backend.php'), 'utf8').includes(OUT) && (await fetch(`${BASE}/api/config`)).status === 200);
  t('aucune règle d\'interdiction du backend dans .htaccess (hors racine web)', !fs.readFileSync(path.join(WWW, '.htaccess'), 'utf8').includes('backend : accès refusé'));
  t('calcul via le backend externe', (await (await fetch(`${BASE}/api/calculate`, { method: 'POST', headers: { Origin: BASE }, body: JSON.stringify({ isotope_code: 'radium223', dose_rate: 100, patient_size_cm: 150, calculation_mode: 'local' }) })).json()).ok === true);
  fs.rmSync(OUT, { recursive: true, force: true });
  deployInstaller(); fs.mkdirSync(path.join(path.dirname(WWW), 'dossier-etranger'), { recursive: true }); fs.writeFileSync(path.join(path.dirname(WWW), 'dossier-etranger/important.txt'), 'x');
  require('child_process').execSync(`chown -R www-data:www-data ${path.dirname(WWW)}/dossier-etranger`);
  const snap5 = snapshot();
  for (const [label, dir] of [['la racine du site', '.'], ['le dossier parent de la racine', '..'], ['le dossier api/', 'api'], ['un dossier existant non vide sans backend', '../dossier-etranger'], ['la racine du disque', '/']]) {
    r = await post(form({ backend_dir: dir })); t(`dossier du backend refusé : ${label}`, r.status === 400 && /Dossier du backend/.test(r.text) && snapshot() === snap5, msg(r.text));
  }
  fs.rmSync(path.join(path.dirname(WWW), 'dossier-etranger'), { recursive: true, force: true });
  deployInstaller(); writeEnv(baseEnv('BACKEND_DIR=../radiv-backend-test'));
  r = await post({ step: 'check', key: KEY }); t('BACKEND_DIR du fichier de configuration pris en compte (affiché)', /radiv-backend-test/.test(r.text));
  r = await post(envForm({ ref: 'v1.1', token: TOKEN })); t('installation dans le dossier du fichier de configuration', /Site installé/.test(r.text) && fs.existsSync(path.join(OUT, 'src/app.php')), msg(r.text));
  fs.rmSync(OUT, { recursive: true, force: true }); dropEnv();

  console.log('\n— Emplacements: dossier public et ~/');
  deployInstaller({ envConst: 'install.env' }); writeEnv(baseEnv(), path.join(WWW, 'install.env'));
  r = await post({ step: 'check', key: KEY }); t('.env dans le dossier public: avertissement', /dossier public/.test(r.text), r.text.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 700));
  r = await post(envForm({ ref: 'v1.1', token: TOKEN })); t('installation réussie…', /Site installé/.test(r.text));
  t('…et ce .env public est supprimé après l\'installation', !fs.existsSync(path.join(WWW, 'install.env')) && /a été supprimé/.test(r.text));
  deployInstaller({ envConst: '~/private/install.env' }); writeEnv(baseEnv(), path.join(ENVDIR, 'private/install.env'));
  r = await post({ step: 'check', key: KEY }); t('chemin ~/... résolu depuis le dossier personnel', /Configuration lue dans le fichier de configuration/.test(r.text), r.text.slice(r.text.indexOf('<h2>'), r.text.indexOf('<h2>') + 200));
  r = await post(envForm({ ref: 'v1.1', token: TOKEN })); t('installation via ~/...', /Site installé/.test(r.text) && !/qui se trouvait dans le dossier public/.test(r.text) && fs.existsSync(path.join(ENVDIR, 'private/install.env')));
  deployInstaller({ envConst: '/srv/install-test/private/install.env' });
  r = await post({ step: 'check', key: KEY }); t('chemin absolu accepté', /Configuration lue dans le fichier de configuration/.test(r.text));
  deployInstaller({ envConst: '' }); writeEnv(baseEnv(), ENVF);
  r = await post({ step: 'check', key: KEY }); t('ENV_FILE vide: lecture du .env désactivée', /name="smtp_host"/.test(r.text) && !/Configuration lue/.test(r.text));
  dropEnv();

  console.log('\n— Limitation des essais de clé');
  deployInstaller(); let last = 0; for (let i = 0; i < 11; i += 1) last = (await post({ step: 'check', key: `mauvaise-${i}` })).status;
  t('au-delà de 10 clés fausses → 429, même avec la bonne clé', last === 429 && (await post({ step: 'check', key: KEY })).status === 429);

  console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
