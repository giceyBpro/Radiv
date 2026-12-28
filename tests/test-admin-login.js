// Connexion alternative de /auth (identifiant + mot de passe + TOTP) : vecteur RFC 6238, rejeu, mauvais identifiants, session, choix Google/local.
// Usage: node tests/test-admin-login.js
const { spawn, execFileSync } = require('child_process'); const crypto = require('crypto'); const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.join(__dirname, '..'); const PORT = 8099; const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0; let fail = 0;
const t = (n, c, d = '') => { if (c) { pass += 1; console.log(`OK    ${n}`); } else { fail += 1; console.log(`ÉCHEC ${n} ${d}`); } };
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (buf) => { let bits = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); return (bits.match(/.{1,5}/g) || []).map((c) => A[parseInt(c.padEnd(5, '0'), 2)]).join(''); };
const unb32 = (s) => { let bits = ''; for (const c of s) bits += A.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from((bits.match(/.{8}/g) || []).map((x) => parseInt(x, 2))); };
const totp = (secret, time) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(time / 30))); const h = crypto.createHmac('sha1', unb32(secret)).update(c).digest(); const o = h[19] & 15; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0'); };
const php = (code) => execFileSync('php', ['-r', `define('RADIV_ENTRY',1); require '${ROOT}/backend/src/lib/admin_login.php'; ${code}`], { encoding: 'utf8' });
(async () => {
  // Vecteur RFC 6238 : secret ASCII « 12345678901234567890 », t = 59 s → 94287082 (8 chiffres) donc 287082 sur 6.
  const rfc = b32(Buffer.from('12345678901234567890'));
  t('TOTP : vecteur RFC 6238 (côté Node, référence)', totp(rfc, 59) === '287082');
  t('TOTP : le code PHP est identique (RFC 6238)', php(`echo Radiv\\AdminLogin\\code_at(Radiv\\AdminLogin\\base32_decode('${rfc}'), 1);`) === '287082');
  t('base32 : aller-retour', php(`echo Radiv\\AdminLogin\\base32_encode(Radiv\\AdminLogin\\base32_decode('${rfc}'));`) === rfc);

  const secret = b32(crypto.randomBytes(20));
  const hash = execFileSync('php', ['-r', "echo password_hash('Un mot de passe solide', PASSWORD_DEFAULT);"], { encoding: 'utf8' });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'login-data-'));
  // Copie du site dans un dossier temporaire : la page d'administration écrit config/local.env.
  const site = path.join(data, 'site'); fs.mkdirSync(path.join(site, 'tests'), { recursive: true });
  for (const d of ['public', 'backend', 'core']) fs.cpSync(path.join(ROOT, d), path.join(site, d), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tests/dev-router.php'), path.join(site, 'tests/dev-router.php'));
  fs.mkdirSync(path.join(site, 'backend/config'), { recursive: true });
  const localEnv = path.join(site, 'backend/config/local.env');
  fs.writeFileSync(localEnv, `ADMIN_LOGIN_USER="admin"\nADMIN_LOGIN_PASSWORD_HASH='${hash}'\nADMIN_TOTP_SECRET="${secret}"\n`);
  const env = { ...process.env, RATE_LIMIT_BACKEND: 'file', DATA_DIR: path.join(data, 'var'), SITE_PUBLIC_URL: BASE, ADMIN_ALLOW_INSECURE_HTTP: 'true', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', ADMIN_GOOGLE_EMAILS: '' };
  const srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(site, 'public'), path.join(site, 'tests/dev-router.php')], { env, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  let cookie = ''; let from = ''; // from : adresse du visiteur (le serveur de test est un proxy de confiance)
  const req = async (method, url, form) => {
    const res = await fetch(BASE + url, { method, redirect: 'manual', headers: { Cookie: cookie, ...(from ? { 'X-Forwarded-For': from } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, text: await res.text(), loc: res.headers.get('location') };
  };
  const login = async (over = {}) => {
    const page = await req('GET', '/auth');
    const csrf = (page.text.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
    return { page, res: await req('POST', '/auth/connexion', { csrf, login: 'admin', password: 'Un mot de passe solide', code: totp(secret, Date.now() / 1000), ...over }) };
  };
  const first = await req('GET', '/auth');
  t('/auth sans session : formulaire de connexion (Google absent)', first.status === 200 && /name="password"/.test(first.text) && !/avec Google/.test(first.text));
  let r = await login({ password: 'mauvais' });
  t('mauvais mot de passe refusé, message unique', r.res.status === 401 && /Identifiants ou code incorrects/.test(r.res.text));
  cookie = ''; r = await login({ login: 'autre' });
  t('mauvais identifiant : même message', r.res.status === 401 && /Identifiants ou code incorrects/.test(r.res.text));
  cookie = ''; r = await login({ code: '000000' });
  t('mauvais code refusé', r.res.status === 401);
  cookie = ''; r = await login({ csrf: 'faux' });
  t('jeton CSRF invalide : refusé (404 générique)', r.res.status === 404);
  cookie = ''; r = await login();
  t('bons identifiants + code : connecté (303 vers /auth)', r.res.status === 303);
  const home = await req('GET', '/auth');
  t('session ouverte : page d\'administration', home.status === 200 && /Se déconnecter/.test(home.text) && !/name="password"/.test(home.text));
  cookie = ''; r = await login();
  t('même code rejoué : refusé (usage unique)', r.res.status === 401, String(r.res.status));

  // Page « Connexion » de l'administration : remplacement du mot de passe et du secret, puis connexion avec les nouveaux.
  const rl = (function walk(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /^ratelimit-adminlogin/.test(e.name) ? [path.join(d, e.name)] : [])); })(data);
  t('limite de tentatives en vigueur (5 par minute)', rl.length > 0);
  rl.forEach((f) => fs.unlinkSync(f)); // remise à zéro pour la suite
  // Un inconnu qui multiplie les essais (45 adresses) ne bloque pas l'administrateur
  const own = '198.51.100.250'; const statuses = [];
  for (let i = 1; i <= 45; i += 1) { cookie = ''; from = `203.0.113.${i}`; statuses.push((await login({ password: 'mauvais' })).res.status); }
  from = own; cookie = ''; r = await login({ code: totp(secret, Date.now() / 1000 + 30) }); // pas suivant : le précédent est déjà consommé
  t('45 mauvais essais venus d\'autres adresses : l\'administrateur se connecte toujours', statuses.every((s) => s === 401) && r.res.status === 303, `${r.res.status} ${[...new Set(statuses)]}`);
  // Avec le bon mot de passe, la recherche du code reste plafonnée, toutes adresses confondues (10 essais par quart d'heure)
  t('mot de passe connu, code cherché : bloqué après 10 essais, même avec le bon code', php(`foreach (['config','json','store','http'] as $f) require_once '${ROOT}/backend/src/lib/' . $f . '.php';
    putenv('RATE_LIMIT_BACKEND=file'); putenv('DATA_DIR=${path.join(data, 'cap')}'); putenv('ADMIN_LOGIN_USER=admin'); putenv('ADMIN_LOGIN_PASSWORD_HASH=${hash}'); putenv('ADMIN_TOTP_SECRET=${secret}');
    $now = 1700000000; $good = Radiv\\AdminLogin\\code_at(Radiv\\AdminLogin\\base32_decode('${secret}'), intdiv($now, 30)); $bad = $good === '000000' ? '111111' : '000000'; $pw = 'Un mot de passe solide';
    for ($i = 0; $i < 9; $i++) Radiv\\AdminLogin\\verify('admin', $pw, $bad, $now);
    for ($i = 0; $i < 15; $i++) Radiv\\AdminLogin\\verify('admin', 'mauvais', $bad, $now);
    $before = Radiv\\AdminLogin\\verify('admin', $pw, $good, $now); $after = Radiv\\AdminLogin\\verify('admin', $pw, Radiv\\AdminLogin\\code_at(Radiv\\AdminLogin\\base32_decode('${secret}'), intdiv($now, 30) + 1), $now + 30);
    echo $before ? 'oui' : 'non', $after ? 'oui' : 'non';`) === 'ouinon');
  // Fiches d'information (brouillons) : visibles seulement connecté, jamais publiquement.
  // Messages du formulaire de contact : conservés 6 mois, consultables et supprimables dans l'onglet « Messages »
  const msgId = execFileSync('php', [path.join(__dirname, 'contact-archive-cli.php'), path.join(data, 'var'), 'seed'], { encoding: 'utf8' }).trim();
  const ml = await req('GET', '/auth/messages');
  t('onglet Messages : message listé (expéditeur, état de l\'envoi), durée de conservation de 6 mois annoncée', ml.status === 200 && /patient@example\.org/.test(ml.text) && /badge good">envoyé/.test(ml.text) && /6 mois/.test(ml.text));
  const md = await req('GET', `/auth/messages/${msgId}`);
  t('détail : texte du message échappé (aucune balise exécutée), adresse IP affichée', md.status === 200 && /une question &lt;b&gt;test&lt;\/b&gt;/.test(md.text) && !/<b>test<\/b>/.test(md.text) && /203\.0\.113\.9/.test(md.text));
  const csrfM = (md.text.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  await req('POST', '/auth/messages/supprimer', { csrf: csrfM, id: msgId });
  t('suppression d\'un message : il disparaît de la liste', !/patient@example\.org/.test((await req('GET', '/auth/messages')).text) && (await req('GET', `/auth/messages/${msgId}`)).status === 404);
  // Comparaison automatique avec la SFMN : onglet dédié (à côté de « Test SFMN »), interrupteur (désactivée par défaut), bouton de lancement manuel
  const siteHome = await req('GET', '/auth');
  t('onglet « Comparaison SFMN » dans la navigation, la carte n\'est plus dans l\'onglet Site', /href="\/auth\/comparaison-sfmn"[^>]*>Comparaison SFMN/.test(siteHome.text) && !/Comparaison automatique avec la SFMN/.test(siteHome.text));
  const home2 = await req('GET', '/auth/comparaison-sfmn'); const csrfS = (home2.text.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  t('page : désactivée par défaut, bouton de lancement des requêtes du jour, aucun rapport', home2.status === 200 && /badge warn">désactivée/.test(home2.text) && /Lancer maintenant les requêtes d'aujourd'hui/.test(home2.text) && /Aucun rapport/.test(home2.text));
  await req('POST', '/auth/sfmn-audit', { csrf: csrfS, action: 'enable' });
  const home3 = await req('GET', '/auth/comparaison-sfmn');
  t('activation depuis l\'administration : « activée », état enregistré', /badge good">activée/.test(home3.text) && (fs.existsSync(path.join(data, 'var/var/sfmn-audit/state.json')) || fs.existsSync(path.join(data, 'var/sfmn-audit/state.json'))));
  const csrfS2 = (home3.text.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  await req('POST', '/auth/sfmn-audit', { csrf: csrfS2, action: 'disable' });
  t('désactivation : de nouveau « désactivée »', /badge warn">désactivée/.test((await req('GET', '/auth/comparaison-sfmn')).text));
  const langTab = await req('GET', '/auth'); const csrfL = (langTab.text.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  t('onglet Site : carte « Langues » (anglais et allemand désactivés par défaut)', /<h2>Langues<\/h2>/.test(langTab.text) && /name="site_en"(?![^>]*checked)/.test(langTab.text) && /name="print_de"(?![^>]*checked)/.test(langTab.text));
  await req('POST', '/auth/langues', { csrf: csrfL, site_en: '1', print_en: '1', print_de: '1' });
  const langFile = [path.join(data, 'var/var/languages.json'), path.join(data, 'var/languages.json')].find((f) => fs.existsSync(f));
  t('activation d\'une langue depuis l\'administration : enregistrée, relue par la carte', !!langFile && JSON.parse(fs.readFileSync(langFile, 'utf8')).en.site === true && JSON.parse(fs.readFileSync(langFile, 'utf8')).de.site === false && /name="site_en" value="1" checked/.test((await req('GET', '/auth')).text) && /name="print_de" value="1" checked/.test((await req('GET', '/auth')).text));
  t('rapport d\'un jour inexistant : 404 ; sans session : page en 404', (await req('GET', '/auth/sfmn-audit/2026-01-01')).status === 404);
  const fl = await req('GET', '/auth/fiches');
  const fh = await req('GET', '/auth/fiches/iode-131-hyperthyroidie'); const fc = await req('GET', '/auth/fiches/iode-131-cancer-thyroide'); const fl2 = await req('GET', '/auth/fiches/lutetium-177-psma'); const fd = await req('GET', '/auth/fiches/lutetium-177-dotatate');
  t('onglet Fiches : fiches de l\'iode et Pluvicto publiées, Lutathera en brouillon', fl.status === 200 && /iode-131-hyperthyroidie[\s\S]{0,400}publiée/.test(fl.text) && /iode-131-cancer-thyroide[\s\S]{0,400}publiée/.test(fl.text) && /lutetium-177-psma[\s\S]{0,400}publiée/.test(fl.text) && /lutetium-177-dotatate[\s\S]{0,400}brouillon/.test(fl.text));
  t('aperçus : bandeau adapté (publiée / brouillon), points de relecture, noindex ; chaque fiche traite sa maladie', fh.status === 200 && fc.status === 200 && /Aperçu administrateur : fiche publiée/.test(fh.text) && /Aperçu administrateur : fiche publiée/.test(fc.text) && !/BROUILLON/.test(fh.text + fc.text) && /BROUILLON/.test(fd.text) && /Points à vérifier/.test(fc.text) && /noindex/.test(fh.text) && /hyperthyroïdie/.test(fh.text) && !/Si vous êtes traité pour un cancer/.test(fh.text) && /cancer de la thyroïde/.test(fc.text) && !/maladie de Basedow, nodule/.test(fc.text));
  t('fiches : renvoi vers le calculateur avec l\'isotope présélectionné (hyperthyroïdie : bénin ; cancer : néoplasie 0 %), pas de calcul dans la page', /href="\/calculateur\?isotope=iode131_benin"/.test(fh.text) && !/iode131_0_fixation/.test(fh.text) && /href="\/calculateur\?isotope=iode131_0_fixation"/.test(fc.text) && !/iode131_benin/.test(fc.text) && /href="\/calculateur\?isotope=psma_177lu"/.test(fl2.text) && !/fiche-calcul|id="fiche-calc"/.test(fh.text + fc.text + fl2.text) && /professionnels de santé/.test(fh.text));
  // Statistiques : affichages des pages patient, à part des calculs, anonymes
  { const see = (url, ua, ref) => fetch(BASE + url, { headers: { 'User-Agent': ua, ...(ref ? { Referer: ref } : {}) } }).then((x) => x.text());
    const nav = 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0';
    await see('/patient/iode-131-hyperthyroidie', nav, 'https://www.google.fr/'); await see('/patient/iode-131-hyperthyroidie', nav, 'https://notgoogle.example.org/'); await see('/patient/iode-131-hyperthyroidie', 'Mozilla/5.0 (compatible; Googlebot/2.1)');
    await see('/patient', nav); await see('/calculateur', nav); await see('/patient/lutetium-177-dotatate', nav); await see('/patient/nexiste-pas', nav); await req('GET', '/auth/fiches/iode-131-hyperthyroidie');
    const vue = (body, origin, ua = nav) => fetch(`${BASE}/api/video-vue`, { method: 'POST', headers: { 'User-Agent': ua, Origin: origin }, body }).then((r) => r.status);
    const vues = [await vue('lecture', BASE), await vue('lecture', BASE), await vue('moitie', BASE), await vue('lecture', 'https://ailleurs.example.org'), await vue('lecture', BASE, 'Googlebot/2.1'), await vue('autre', BASE)];
    const mp = await req('GET', '/auth/mesures?view=patient&days=1'); const mc = await req('GET', '/auth/mesures');
    t('Mesures > Informations patient : affichages par fiche, arrivées d\'un moteur de recherche et robots comptés à part', mp.status === 200 && /iode-131-hyperthyroidie">[^<]*<\/a><\/td><td>2<\/td><td>1<\/td><td>1<\/td>/.test(mp.text) && /<div class="v">3<\/div><div class="l">Affichages des pages patient/.test(mp.text) && !/dotatate|nexiste-pas/.test(mp.text) && /<svg class="chart"/.test(mp.text), mp.text.slice(mp.text.indexOf('stats'), mp.text.indexOf('stats') + 900));
    t('Mesures > Informations patient : lectures de la vidéo (robots, autre site et étape inconnue ignorés)', vues.every((s) => s === 204) && /Lecture lancée<\/td><td>2<\/td><td>100 %/.test(mp.text) && /moitié regardée<\/td><td>1<\/td><td>50 %/.test(mp.text) && /\(90 %\)<\/td><td>0<\/td><td>0 %/.test(mp.text), vues.join());
    t('Mesures : vue des calculs séparée, lien vers chaque vue', mc.status === 200 && /Calculs \(soignants\)/.test(mc.text) && /view=patient/.test(mc.text) && !/Affichages des pages patient/.test(mc.text));
    t('Mesures > Informations patient : durée, mois précis et tout l\'historique', (await Promise.all(['days=7', 'days=all', `period=${new Date().getFullYear()}-${new Date().getMonth() + 1}`].map((x) => req('GET', `/auth/mesures?view=patient&${x}`)))).every((x) => x.status === 200 && /<div class="v">3<\/div><div class="l">Affichages des pages patient/.test(x.text)));
    const dir = path.join(data, 'var/var'); const raw = fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => /^pages-/.test(f))), 'utf8');
    t('compteur anonyme : ni adresse IP, ni navigateur, ni provenance écrits', !/127\.0|Mozilla|google|Firefox/i.test(raw), raw); }
  const pub = cookie; cookie = '';
  t('sans session : aperçu, liste et comparaison SFMN en 404', (await req('GET', '/auth/fiches/iode-131-hyperthyroidie')).status === 404 && (await req('GET', '/auth/fiches')).status === 404 && (await req('GET', '/auth/comparaison-sfmn')).status === 404 && (await req('GET', '/auth/messages')).status === 404);
  cookie = pub;
  const sec = await req('GET', '/auth/securite');
  t('onglet Connexion : état activé, formulaire de remplacement', sec.status === 200 && /activée/.test(sec.text) && /name="password2"/.test(sec.text));
  const csrf1 = (sec.text.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  let p = await req('POST', '/auth/securite/preparer', { csrf: csrf1, login: 'nouveau', password: 'court', password2: 'court' });
  t('mot de passe trop court refusé', p.status === 303 && /trop court/.test((await req('GET', '/auth/securite')).text));
  const csrf2 = (((await req('GET', '/auth/securite')).text).match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  await req('POST', '/auth/securite/preparer', { csrf: csrf2, login: 'nouveau', password: 'Autre mot de passe 123', password2: 'Autre mot de passe 123' });
  const step2 = (await req('GET', '/auth/securite')).text;
  const uri = (step2.match(/data-uri="([^"]+)"/) || [])[1] || '';
  const newSecret = (uri.match(/secret=([A-Z2-7]+)/) || [])[1] || '';
  t('étape 2 : QR code (otpauth) et script de dessin', /^otpauth:\/\/totp\//.test(uri.replace(/&amp;/g, '&')) && newSecret.length === 32 && /securite\.js/.test(step2));
  const csrf3 = (step2.match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  await req('POST', '/auth/securite/activer', { csrf: csrf3, code: '000000' });
  t('mauvais code : rien n\'est écrit', /admin/.test(fs.readFileSync(localEnv, 'utf8')) && !/nouveau/.test(fs.readFileSync(localEnv, 'utf8')));
  const csrf4 = (((await req('GET', '/auth/securite')).text).match(/name="csrf" value="([0-9a-f]+)"/) || [])[1];
  await req('POST', '/auth/securite/activer', { csrf: csrf4, code: totp(newSecret, Date.now() / 1000) });
  const written = fs.readFileSync(localEnv, 'utf8');
  t('bon code : réglages écrits (identifiant, empreinte, secret), droits 0600', /ADMIN_LOGIN_USER="nouveau"/.test(written) && /ADMIN_LOGIN_PASSWORD_HASH='\$2y\$/.test(written) && written.includes(newSecret) && (fs.statSync(localEnv).mode & 0o077) === 0);
  cookie = ''; r = await login({ login: 'nouveau', password: 'Autre mot de passe 123', code: totp(newSecret, Date.now() / 1000) });
  t('connexion avec les nouveaux identifiants', r.res.status === 303, String(r.res.status));
  cookie = ''; r = await login({ login: 'admin' });
  t('anciens identifiants refusés', r.res.status === 401);
  srv.kill(); fs.rmSync(data, { recursive: true, force: true });
  console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
