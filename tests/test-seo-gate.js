// Accueil servi aux robots : en service, le HTML brut ne contient plus le portail de maintenance (avis + style qui masque la page) ;
// en maintenance, 503 + noindex. Usage: node tests/test-seo-gate.js
const { spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.join(__dirname, '..'); const PORT = 8101; const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0; let fail = 0;
const t = (n, c, d = '') => { if (c) { pass += 1; console.log(`OK    ${n}`); } else { fail += 1; console.log(`ÉCHEC ${n} ${d}`); } };
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-'));
  // Comme le .htaccess installé : l'accueil passe par la façade PHP (dev-router ne route que /api, /auth, /health).
  const router = path.join(data, 'router.php');
  fs.writeFileSync(router, `<?php $p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); if ($p === '/' || $p === '/index.html' || str_starts_with($p, '/calculateur') || $p === '/informations' || str_starts_with($p, '/informations/') || $p === '/patient' || $p === '/patient.html' || $p === '/sitemap.xml' || str_starts_with($p, '/patient/')) { putenv('RADIV_BACKEND=${ROOT}/backend'); require '${ROOT}/public/api/index.php'; return true; } return require '${ROOT}/tests/dev-router.php';`);
  const srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(ROOT, 'public'), router], { env: { ...process.env, DATA_DIR: data, SITE_PUBLIC_URL: BASE }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  let res = await fetch(`${BASE}/`); let html = await res.text();
  t('page de garde : 200, deux choix (calculateur, fiches patient), canonique /, ni formulaire ni lien SFMN', res.status === 200 && /<h1>/.test(html) && /href="\/calculateur">Ouvrir le calculateur</.test(html) && /href="\/patient">Voir les fiches</.test(html) && html.includes(`<link rel="canonical" href="${BASE}/" />`) && !/id="resultsBody"|SFMN|<!--/.test(html));
  t('page de garde : dessin de la moitié soignant, image de la moitié patient servie', /<svg class="trait"/.test(html) && (await Promise.all([...html.matchAll(/<img src="([^"]+)"/g)].map(async (m) => { const r = await fetch(BASE + m[1]); return r.status === 200 && (await r.arrayBuffer()).byteLength > 3000; }))).filter(Boolean).length === 1);
  const iso = await fetch(`${BASE}/?isotope=psma_177lu`, { redirect: 'manual' }); const slash = await fetch(`${BASE}/calculateur/`, { redirect: 'manual' });
  t('anciens liens /?isotope=… et /calculateur/ : redirigés vers /calculateur, paramètres gardés', iso.status === 301 && iso.headers.get('location') === '/calculateur?isotope=psma_177lu' && slash.status === 301 && slash.headers.get('location') === '/calculateur');
  res = await fetch(`${BASE}/calculateur`); html = await res.text();
  t('calculateur en service : 200 et vrai contenu', res.status === 200 && /<main class="page">/.test(html));
  t('en service : aucun portail de maintenance dans le HTML brut', !/MAINTENANCE-GATE|rivGate|maintenanceNotice/.test(html));
  t('en service : balises de référencement présentes', /rel="canonical"/.test(html) && /application\/ld\+json/.test(html));
  res = await fetch(`${BASE}/patient`); html = await res.text();
  t('choix des fiches (/patient) : 200, fiche générale en premier, canonique, indexable', res.status === 200 && [...html.matchAll(/<a href="(\/patient\/[^"]+)"/g)].map((m) => m[1]).join() === '/patient/comprendre-les-consignes,/patient/video-consignes,/patient/iode-131-hyperthyroidie,/patient/iode-131-cancer-thyroide,/patient/lutetium-177-psma' && html.includes(`<link rel="canonical" href="${BASE}/patient" />`) && !/noindex/.test(html));
  res = await fetch(`${BASE}/patient/comprendre-les-consignes`); html = await res.text();
  t('fiche générale : 200, titre propre, canonique, indexable', res.status === 200 && /<title>Radiothérapie interne : consignes/.test(html) && /rel="canonical" href="[^"]+\/patient\/comprendre-les-consignes"/.test(html) && !/noindex/.test(html));
  t('page Informations : contenu public, lien vers le calculateur, pas de calculateur', /Et le risque de contamination/.test(html) && /href="\/calculateur"/.test(html) && !/id="resultsBody"/.test(html));
  // Séries d'illustrations tirées au sort à chaque ouverture : jamais mélangées, seules les séries actives (3 et 4) sortent, les autres sont en réserve.
  const cache = res.headers.get('cache-control'); const series = {}; const count = {}; let mixed = 0;
  for (let i = 0; i < 60; i += 1) {
    const h = await (await fetch(`${BASE}/patient/comprendre-les-consignes`)).text();
    const s = [...new Set([...h.matchAll(/(?:src|href)="\/img\/[a-z0-9-]+?(-serie-\d)?\.webp"/g)].map((m) => m[1] || ''))];
    if (s.length !== 1) mixed += 1; else { series[s[0]] = h; count[s[0]] = (count[s[0]] || 0) + 1; }
  }
  const complete = ['-serie-3', '-serie-4'];
  t('fiche générale : séries actives tirées au hasard, sans mélange, page redemandée à chaque ouverture', mixed === 0 && Object.keys(series).sort().join() === complete.join() && /no-cache/.test(cache), `${JSON.stringify(count)} mélanges ${mixed} ${cache}`);
  t('fiche générale : texte alternatif accordé à la personne affichée', Object.entries(series).every(([s, h]) => (/-[24]$/.test(s) ? /une patiente sort[^"]*entourée[^"]*elle émet/ : /un patient sort[^"]*il émet/).test(h)), JSON.stringify(count));
  const imgs = Object.values(series).flatMap((h) => [...h.matchAll(/<img src="(\/img\/[a-z0-9-]+\.webp)" width="(?:1448|1152)" height="(?:1086|864)" alt="([^"]{40,})"/g)]);
  const codes = await Promise.all(imgs.map(async (m) => { const r = await fetch(BASE + m[1]); return r.status === 200 && /image\/webp/.test(r.headers.get('content-type') || '') && (await r.arrayBuffer()).byteLength < 250000; }));
  t('page Informations : 6 illustrations par série avec texte alternatif, fichiers WebP servis et légers', imgs.length === 6 * complete.length && new Set(imgs.map((m) => m[1])).size === imgs.length && codes.every(Boolean), String(imgs.length));
  t('illustrations : première image non différée, les cinq autres en chargement différé', !/riv-patient-entourage-informations(?:-serie-\d)?\.webp"[^>]*loading="lazy"/.test(html) && (html.match(/loading="lazy"/g) || []).length === 5);
  const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
  t('plan du site : séries affichées de la fiche générale, sans celles en réserve', !/qui-determine-les-consignes(-serie-2)?\.webp/.test(sm) && imgs.every((m) => sm.includes(`<image:loc>${BASE}${m[1]}</image:loc>`)));
  res = await fetch(`${BASE}/patient/video-consignes`); html = await res.text();
  const vid = JSON.parse(html.match(/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find((g) => g['@type'] === 'VideoObject');
  const mp4 = await fetch(vid.contentUrl); const mp4Size = (await mp4.arrayBuffer()).byteLength;
  t('vidéo : page indexable, au plan du site, lecteur sans préchargement, texte affiché, fichier et image servis (moins de 10 Mo)', res.status === 200 && html.includes(`<link rel="canonical" href="${BASE}/patient/video-consignes" />`) && !/noindex/.test(html) && /<video[^>]*preload="none"/.test(html) && /Le texte de la vidéo/.test(html) && html.includes('<a href="/patient/iode-131-hyperthyroidie">') && sm.includes(`<loc>${BASE}/patient/video-consignes</loc>`) && mp4.status === 200 && mp4Size > 1e6 && mp4Size < 10485760 && (await fetch(vid.thumbnailUrl)).status === 200, String(mp4Size));
  const rd1 = await fetch(`${BASE}/informations`, { redirect: 'manual' }); const rd2 = await fetch(`${BASE}/informations/iode-131-hyperthyroidie`, { redirect: 'manual' });
  t('ancienne adresse /informations : redirection permanente vers /patient (fiches comprises)', rd1.status === 301 && rd1.headers.get('location') === '/patient' && rd2.status === 301 && rd2.headers.get('location') === '/patient/iode-131-hyperthyroidie');
  t('plan du site : accueil, calculateur, patient, fiche générale et mentions légales', sm.includes(`<loc>${BASE}/</loc>`) && /<loc>[^<]+\/calculateur<\/loc>/.test(sm) && /<loc>[^<]+\/comprendre-les-consignes<\/loc>/.test(sm) && /<loc>[^<]+\/patient<\/loc>/.test(sm) && /<loc>[^<]+\/legal<\/loc>/.test(sm));
  t('fiches publiées (iode, Pluvicto) : servies et dans le plan du site ; brouillon (Lutathera) : 404 et absent', (await fetch(`${BASE}/patient/iode-131-hyperthyroidie`)).status === 200 && (await fetch(`${BASE}/patient/iode-131-cancer-thyroide`)).status === 200 && (await fetch(`${BASE}/patient/lutetium-177-psma`)).status === 200 && (await fetch(`${BASE}/patient/lutetium-177-dotatate`)).status === 404 && /iode-131-hyperthyroidie</.test(sm) && /iode-131-cancer-thyroide</.test(sm) && /lutetium-177-psma</.test(sm) && !/dotatate/.test(sm));
  res = await fetch(`${BASE}/calculateur`); html = await res.text();
  t('calculateur : bandeau vers /patient, plus de texte de présentation', /class="audience-banner[^"]*"[^>]*>[^<]*patient[^<]*<a href="\/patient"/.test(html) && !/id="apropos"/.test(html));
  fs.mkdirSync(path.join(data, 'var'), { recursive: true });
  fs.writeFileSync(path.join(data, 'var/maintenance.json'), JSON.stringify({ mode: 'site', since: '2026-01-01T00:00:00Z', by: 'test' }));
  res = await fetch(`${BASE}/`); html = await res.text();
  t('en maintenance : 503, noindex, Retry-After', res.status === 503 && /noindex/.test(res.headers.get('x-robots-tag') || '') && !!res.headers.get('retry-after') && /Site en maintenance/.test(html));
  t('en maintenance : calculateur 503 aussi, fiches patient toujours disponibles', (await fetch(`${BASE}/calculateur`)).status === 503 && (await fetch(`${BASE}/patient`)).status === 200);
  srv.kill(); fs.rmSync(data, { recursive: true, force: true });
  console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
