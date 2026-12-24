// Publication des fiches d'information : la page /patient ne liste que les fiches publiées ; une fiche en brouillon n'est jamais
// servie ni listée (ni dans le plan du site) ; une fiche publiée l'est avec canonique et données structurées.
// Usage: node tests/test-fiches-publish.js
const { spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.join(__dirname, '..'); const PORT = 8103; const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0; let fail = 0;
const t = (n, c, d = '') => { if (c) { pass += 1; console.log(`OK    ${n}`); } else { fail += 1; console.log(`ÉCHEC ${n} ${d}`); } };
const start = async (tmp) => {
  const router = path.join(tmp, 'router.php');
  fs.writeFileSync(router, `<?php $p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); if ($p === '/' || $p === '/sitemap.xml' || str_starts_with($p, '/patient')) { putenv('RADIV_BACKEND=${tmp}/backend'); require '${tmp}/public/api/index.php'; return true; } return false;`);
  const srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(tmp, 'public'), router], { env: { ...process.env, DATA_DIR: path.join(tmp, 'var'), SITE_PUBLIC_URL: BASE }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200)); return srv;
};
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-'));
  for (const d of ['public', 'backend', 'core']) fs.cpSync(path.join(ROOT, d), path.join(tmp, d), { recursive: true });
  const dataFile = path.join(tmp, 'backend/src/lib/fiches_data.php');
  const original = fs.readFileSync(dataFile, 'utf8');
  // 1. État du dépôt : les deux fiches de l'iode 131 et Pluvicto sont publiées, Lutathera en brouillon
  let srv = await start(tmp);
  const calcUrl = () => fetch(`${BASE}/patient/iode-131-hyperthyroidie`).then((r) => r.text()).then((h) => (h.match(/href="([^"]*)\?isotope=/) || [])[1]);
  let idx = await (await fetch(`${BASE}/patient`)).text(); const gen = await (await fetch(`${BASE}/patient/comprendre-les-consignes`)).text();
  t('fiche générale : avis « calculateur destiné aux professionnels de santé » en haut, consignes de l\'équipe', /class="notice"[^>]*>[\s\S]{0,200}professionnels de santé[\s\S]{0,300}consignes données par votre équipe/.test(gen));
  t('fiches publiées listées (iode, Pluvicto) ; brouillon (Lutathera) ni listé ni lié', /href="\/patient\/iode-131-hyperthyroidie"/.test(idx) && /href="\/patient\/iode-131-cancer-thyroide"/.test(idx) && /href="\/patient\/lutetium-177-psma"/.test(idx) && !/lutetium-177-dotatate/.test(idx) && idx.indexOf('/patient/comprendre-les-consignes') < idx.indexOf('/patient/iode-131'));
  t('brouillon : /patient/lutetium-177-dotatate répond 404', (await fetch(`${BASE}/patient/lutetium-177-dotatate`)).status === 404);
  const pl = await (await fetch(`${BASE}/patient/lutetium-177-psma`)).text(); const plImgs = [...pl.matchAll(/<img src="(\/img\/[^"]+)"/g)];
  t('fiche Pluvicto : date, cinq illustrations servies, lien vers la fiche générale, notes de relecture absentes', /datetime="2026-12-24"/.test(pl) && plImgs.length === 5 && (await Promise.all(plImgs.map(async (m) => { const r = await fetch(BASE + m[1]); await r.arrayBuffer(); return r.status === 200; }))).every(Boolean) && /href="\/patient\/comprendre-les-consignes"/.test(pl) && !/Points à vérifier|BROUILLON/.test(pl));
  const io = await (await fetch(`${BASE}/patient/iode-131-hyperthyroidie`)).text(); const ld = JSON.parse(io.match(/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'][0];
  t('fiche : auteur et date affichés, repris dans les données structurées', /Rédigé par le Dr Jean Cyril Bourre, médecin nucléaire\. Dernière mise à jour : <time datetime="2026-11-25">25 novembre 2026<\/time>/.test(io) && ld.author.name === 'Jean Cyril Bourre' && ld.dateModified === '2026-11-25');
  const figs = [...io.matchAll(/<img src="(\/img\/[^"]+)"[^>]* alt="([^"]{40,})"/g)];
  t('fiche : trois illustrations servies, avec texte alternatif', figs.length === 3 && (await Promise.all(figs.map(async (m) => { const r = await fetch(BASE + m[1]); return r.status === 200 && (await r.arrayBuffer()).byteLength > 10000; }))).every(Boolean));
  t('fiche : page médicale pour patients, fil d\'Ariane, liens vers les autres fiches (jamais un brouillon), titre court', ld['@type'] === 'MedicalWebPage' && ld.audience.audienceType === 'Patient' && ld.image.length === 3 && /"BreadcrumbList"/.test(io) && /Autres fiches d'information[\s\S]*href="\/patient\/iode-131-cancer-thyroide"/.test(io) && /Autres fiches[\s\S]*href="\/patient\/iode-131-cancer-thyroide"/.test(gen) && !/dotatate/.test(io + gen) && io.match(/<title>([^<]*)/)[1].length <= 60);
  t('fiche : image de partage', io.includes(`property="og:image" content="${BASE}/og-image.png"`) && /twitter:card" content="summary_large_image"/.test(io));
  t('plan du site : date du texte pour les deux fiches', ((await (await fetch(`${BASE}/sitemap.xml`)).text()).match(/<lastmod>2026-11-25<\/lastmod>/g) || []).length === 2);
  // Site mis à jour avant l'ajout de la règle /calculateur au .htaccess : le calculateur reste à l'adresse /, aucun lien vers une page introuvable
  t('règle présente : lien des fiches vers /calculateur', (await calcUrl()) === '/calculateur');
  fs.writeFileSync(path.join(tmp, 'public/.htaccess'), 'RewriteEngine On\n');
  const old = await (await fetch(`${BASE}/`)).text(); const oldGen = await (await fetch(`${BASE}/patient/comprendre-les-consignes`)).text(); const oldSm = await (await fetch(`${BASE}/sitemap.xml`)).text();
  t('règle /calculateur absente du .htaccess : calculateur à /, liens et canonique vers /', /id="resultsBody"/.test(old) && old.includes(`<link rel="canonical" href="${BASE}/" />`) && (await calcUrl()) === '/' && !/\/calculateur/.test(oldGen + oldSm) && (oldSm.match(new RegExp(`<loc>${BASE}/</loc>`, 'g')) || []).length === 1);
  fs.rmSync(path.join(tmp, 'public/.htaccess'));
  srv.kill(); await new Promise((r) => setTimeout(r, 300));
  // 2. On publie en plus la fiche « Lutathera »
  const published = original.replace(/('slug' => 'lutetium-177-dotatate',[\s\S]*?'status' => )'draft'/, "$1'published'");
  t('(préparation) statut de la fiche Lutathera passé à « published »', published !== original);
  fs.writeFileSync(dataFile, published);
  srv = await start(tmp);
  idx = await (await fetch(`${BASE}/patient`)).text();
  t('quatre fiches publiées listées sur /patient avec leur lien', /href="\/patient\/lutetium-177-dotatate"/.test(idx) && /href="\/patient\/lutetium-177-psma"/.test(idx) && /href="\/patient\/iode-131-hyperthyroidie"/.test(idx) && /href="\/patient\/iode-131-cancer-thyroide"/.test(idx));
  const fr = await fetch(`${BASE}/patient/lutetium-177-dotatate`); const html = await fr.text();
  t('fiche publiée : 200, indexable, canonique absolue, FAQ structurée', fr.status === 200 && !/noindex/.test(html) && /rel="canonical" href="[^"]+\/patient\/lutetium-177-dotatate"/.test(html) && /FAQPage/.test(html));
  t('fiche publiée : pas de bandeau « brouillon » ni de points de relecture ; sans date renseignée, l\'auteur seul', /médecin nucléaire\.<\/p>/.test(html) && !/BROUILLON/.test(html) && !/Points à vérifier/.test(html));
  const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
  t('plan du site : toutes les fiches publiées y figurent', /\/patient\/iode-131-cancer-thyroide</.test(sm) && /\/patient\/iode-131-hyperthyroidie</.test(sm) && /\/patient\/lutetium-177-psma</.test(sm) && /lutetium-177-dotatate</.test(sm));
  srv.kill(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
