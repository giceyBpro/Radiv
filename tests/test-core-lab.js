// Zone de test du moteur (backend/src/lib/core_lab.php) : candidat identique, évolution, code dangereux, fonction
// manquante, bug de cohérence, structure cassée ; application au site, épinglage et retour arrière.
// Un faux site est assemblé dans un dossier temporaire (backend/ + moteur installé) ; chaque action tourne dans son
// propre processus PHP (le candidat ne peut être chargé qu'une fois par processus). Aucun réseau.
// Usage: node tests/test-core-lab.js
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const site = fs.mkdtempSync(path.join(os.tmpdir(), 'corelab-'));
let failures = 0;
const t = (name, ok, detail = '') => { console.log(`${ok ? 'OK   ' : 'ÉCHEC'} ${name}${ok ? '' : ' — ' + detail}`); if (!ok) failures += 1; };

const copy = (from, to) => fs.cpSync(from, to, { recursive: true });
copy(path.join(root, 'backend/src'), path.join(site, 'backend/src'));
for (const sub of ['src', 'data', 'VERSION']) copy(path.join(root, 'core', sub), path.join(site, 'backend/core', sub));

const php = (action, arg) => JSON.parse(execFileSync('php', [path.join(root, 'tests/core-lab-cli.php'), site, action, ...(arg ? [arg] : [])], { maxBuffer: 1 << 26 }).toString());

// Prépare un candidat dérivé du moteur du dépôt, modifié par `mutate(dossier)`.
let n = 0;
const candidate = (mutate) => {
  const dir = path.join(site, `cand-${n++}`);
  for (const sub of ['src', 'data', 'VERSION']) copy(path.join(root, 'core', sub), path.join(dir, sub));
  mutate(dir);
  php('stage', dir);
  return php('test');
};
const edit = (dir, file, from, to) => {
  const p = path.join(dir, file);
  const s = fs.readFileSync(p, 'utf8');
  if (!s.includes(from)) throw new Error(`motif introuvable dans ${file}: ${from}`);
  fs.writeFileSync(p, s.replace(from, to));
};
const test = (report, id) => report.tests.find((x) => x.id === id);

const baseVersion = fs.readFileSync(path.join(root, 'core/VERSION'), 'utf8').trim(); // version du moteur du dépôt, installée dans le faux site

// 1. Identique
let r = candidate(() => {});
t('candidat identique → verdict « identique »', r.verdict === 'identique' && r.tests.every((x) => x.status === 'ok'), r.headline);
t('…et son application est refusée', php('apply').ok === false);

// 2. Évolution (nouvelle majeure : donnée et version modifiées)
fs.writeFileSync(path.join(site, 'backend/core/data/settings.json'), '{"rounding_mode":"floor"}\n');
r = candidate((d) => {
  fs.writeFileSync(path.join(d, 'VERSION'), '3.0.0\n');
  // Limite du scénario « collègues de travail » portée de 1 à 2 mSv (dernier scénario du fichier)
  const f = path.join(d, 'data/scenarios.json');
  const rows = JSON.parse(fs.readFileSync(f, 'utf8'));
  rows.find((x) => x.audience_code === 'collegues_travail').limit = 2;
  fs.writeFileSync(f, JSON.stringify(rows));
});
t('évolution de données → verdict « evolution »', r.verdict === 'evolution', r.headline);
t('…résultats : écarts détaillés par scénario', test(r, 'resultats').status === 'info' && test(r, 'resultats').details.some((l) => l.startsWith('collegues_travail')), JSON.stringify(test(r, 'resultats').details));
t('…catalogue : scénario modifié signalé', test(r, 'scenarios').status === 'info');
t('…changement de majeure signalé', /majeure/.test(test(r, 'identite').result));
t('…aucun test bloquant', r.tests.every((x) => x.status !== 'fail'));
const applied = php('apply');
t('application au site réussie', applied.ok === true, applied.message);
let state = php('state');
t('moteur remplacé, épinglé, précédent conservé', state.version === '3.0.0' && state.pin && state.pin.version === '3.0.0' && state.previous === true, JSON.stringify(state));
t('réglage local (settings.json) conservé', fs.readFileSync(path.join(site, 'backend/core/data/settings.json'), 'utf8').includes('floor'));
const restored = php('restore');
state = php('state');
t('retour arrière : ancien moteur rétabli, épinglage retiré', restored.ok && state.version === baseVersion && state.pin === null && state.previous === false, JSON.stringify([restored, state]));
t('…dossiers temporaires nettoyés', !fs.existsSync(path.join(site, 'backend/core.new')) && !fs.existsSync(path.join(site, 'backend/core.old')) && !fs.existsSync(path.join(site, 'backend/core.drop')));

// 2 bis. Champ ajouté à la réponse : évolution compatible (sans danger), signalée
r = candidate((d) => edit(d, 'src/calculate.php', "return ['ok' => true] + $common", "return ['ok' => true, 'moteur' => 'x'] + $common"));
t('champ ajouté → évolution compatible signalée', r.verdict === 'evolution' && test(r, 'structure').status === 'info' && test(r, 'structure').details.some((l) => /Champ ajouté/.test(l)), r.headline);

// 2 ter. Scénario d'exposition ajouté dans les données: évolution signalée (ligne de plus), jamais bloquante
r = candidate((d) => {
  const f = path.join(d, 'data/scenarios.json');
  const rows = JSON.parse(fs.readFileSync(f, 'utf8'));
  rows.push({ audience_code: 'voisin_palier', label: 'Voisin de palier', exposures: [{ hours: 1, distance: 1, unit_factor_at_1m: true }], limit: 1 });
  fs.writeFileSync(f, JSON.stringify(rows));
});
t('scénario ajouté dans les données → évolution, ajout signalé', r.verdict === 'evolution' && test(r, 'scenarios').status === 'info' && test(r, 'scenarios').details.some((l) => /Scénario ajouté : voisin_palier/.test(l)), r.headline);
t('…la structure des réponses reste compatible (ligne de plus seulement)', test(r, 'structure').status !== 'fail');

// 3. Code dangereux : refusé, jamais exécuté
r = candidate((d) => edit(d, 'src/physics.php', 'function decay_fraction', "function leak() { return shell_exec('id'); }\nfunction decay_fraction"));
t('appel système → analyse statique bloquante, candidat non exécuté', r.verdict === 'bloquant' && test(r, 'securite').status === 'fail' && test(r, 'chargement').status === 'fail' && !test(r, 'resultats'), r.headline);
t('…application refusée', php('apply').ok === false);
// Mêmes appels écrits autrement : tous refusés, avec le fichier et la ligne.
const evasions = {
  'nom complet \\exec()': "return \\exec('id');",
  'fonction jamais citée dans la liste': "return proc_nice(1);",
  'variable qui porte le nom': "$f = strrev('cexe'); return $f('id');",
  'nom passé en texte à array_map': "return array_map('exec', ['id']);",
  'expression appelée': "return ('ex' . 'ec')('id');",
  'élément de tableau appelé': "$t = ['a' => strrev('cexe')]; return $t['a']('id');",
  'écriture par \\file_put_contents': "return \\file_put_contents('/tmp/x', 'x');",
  'écriture par error_log': "return error_log('x', 3, '/tmp/x');",
  'objet qui écrit un fichier': "return new \\SplFileObject('/tmp/x', 'w');",
  'objet désigné par une variable': "$c = strrev('tcejbOeliFlpS'); return new $c('/tmp/x', 'w');",
  'lecture d\'une adresse web': "return file_get_contents('https://exemple.org/x');",
  'fonction du site': "return \\Radiv\\Config\\env('SMTP_PASS');",
};
for (const [name, code] of Object.entries(evasions)) {
  r = candidate((d) => edit(d, 'src/physics.php', 'function decay_fraction', `function leak() { ${code} }\nfunction decay_fraction`));
  t(`refusé : ${name}`, test(r, 'securite').status === 'fail' && test(r, 'securite').details.every((l) => /^src\/physics\.php ligne \d+ : /.test(l)) && !test(r, 'resultats'), JSON.stringify(test(r, 'securite')));
}
r = candidate((d) => edit(d, 'src/physics.php', '\nif (!defined', '\nuse function exec as e;\nif (!defined'));
t('refusé : import renommé (use function exec as e)', test(r, 'securite').status === 'fail', JSON.stringify(test(r, 'securite')));
r = candidate((d) => fs.appendFileSync(path.join(d, 'src/bootstrap.php'), "\nrequire '/tmp/autre.php';\n"));
t('refusé : bootstrap.php qui charge un autre fichier', test(r, 'securite').status === 'fail' && /bootstrap\.php ligne \d+ : inclusion/.test(test(r, 'securite').details.join()), JSON.stringify(test(r, 'securite')));
// À l'inverse, du code de calcul ordinaire reste accepté.
r = candidate((d) => edit(d, 'src/physics.php', 'function decay_fraction', "function sain(array $a) { $g = static fn ($x) => sqrt($x) + \\intdiv(7, 2); usort($a, fn ($x, $y) => $x <=> $y); if ($a[0] === 'link') throw new \\InvalidArgumentException('Donnée invalide.'); return array_map($g, $a) + ['file' => $g(4)]; }\nfunction decay_fraction"));
t('code de calcul ordinaire (fonctions locales, maths, exception) accepté', test(r, 'securite').status === 'ok', JSON.stringify(test(r, 'securite')));

// 4. Fonction attendue par le site manquante
r = candidate((d) => edit(d, 'src/compat.php', 'function js_number_to_string(', 'function js_number_to_text('));
t('fonction manquante → bloquant', r.verdict === 'bloquant' && test(r, 'fonctions').status === 'fail' && /js_number_to_string/.test(test(r, 'fonctions').result), r.headline);

// 5. Incohérence physique (arrondi)
r = candidate((d) => edit(d, 'src/rounding.php', "return rounding_mode() === 'floor' ? floor($day) : js_round($day);", "return rounding_mode() === 'floor' ? ceil($day) : js_round($day);"));
t('bug d\'arrondi → détecté par les tests de cohérence', r.verdict === 'bloquant' && test(r, 'arrondi').status === 'fail', r.headline);

// 6. Structure de réponse cassée (champ supprimé)
r = candidate((d) => edit(d, 'src/calculate.php', "        'effective_days' => $in['effectiveDays'],\n", ''));
t('champ supprimé de la réponse → rupture détectée', r.verdict === 'bloquant' && test(r, 'structure').status === 'fail', r.headline);

// 7. Compte rendu lisible
t('compte rendu : verdict, titres et explications présents', r.headline.length > 20 && r.tests.every((x) => x.title && x.what && x.result));

// 8. Ancienneté du candidat : historique GitHub (faux serveur), sinon dates de téléchargement et de mise à jour du site
(async () => {
  const PORT = 8119;
  fs.writeFileSync(path.join(site, 'gh.php'), `<?php $u = $_SERVER['REQUEST_URI']; $s = str_contains($u, str_repeat('b', 40) . '...') ? 'behind' : (str_contains($u, str_repeat('c', 40) . '...') ? 'ahead' : null); if (!$s || !str_contains($u, '/giceyBpro/Radiv/compare/') || isset($_SERVER['HTTP_AUTHORIZATION'])) { http_response_code(404); exit; } header('Content-Type: application/json'); echo json_encode(['status' => $s]);`);
  const srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, path.join(site, 'gh.php')], { stdio: 'ignore' });
  await new Promise((ok) => setTimeout(ok, 800));
  process.env.UPDATE_GITHUB_API_URL = `http://127.0.0.1:${PORT}`;
  try {
    r = candidate((d) => fs.writeFileSync(path.join(d, 'VERSION'), '2.4.0\n'));
    const meta = php('state') && path.join(site, 'data/var/core-lab/candidate/meta.json');
    const setMeta = (x) => fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta, 'utf8')), ...x }));
    const installed = (x) => fs.writeFileSync(path.join(site, 'data/var/version.json'), JSON.stringify({ ref: 'main', at: '2026-12-01T10:00:00Z', ...x }));
    installed({ sha: 'b'.repeat(40) });
    t('candidat d\'un autre dépôt : ancienneté non évaluée', php('age') === '');
    setMeta({ repo: 'giceyBpro/Radiv', fetched_at: '2026-12-20T10:00:00Z' });
    t('commit antérieur au commit installé → plus ancien, malgré un numéro plus grand (lecture sans jeton)', php('age') === 'behind');
    r = php('test', 'behind');
    t('…signalé dans le verdict et dans le test d\'identité, avec l\'origine du candidat', /^ATTENTION, candidat plus ancien/.test(r.headline) && test(r, 'identite').status === 'warn' && /PLUS ANCIEN/.test(test(r, 'identite').result) && /giceyBpro\/Radiv@essai/.test(test(r, 'identite').details[0]), r.headline);
    installed({ sha: 'c'.repeat(40) });
    t('commit postérieur → rien à signaler', php('age') === '');
    installed({ sha: 'd'.repeat(40) });
    t('GitHub sans réponse, candidat téléchargé après la mise à jour du site → rien à signaler', php('age') === '');
    setMeta({ fetched_at: '2026-10-27T10:00:00Z' });
    t('GitHub sans réponse, candidat téléchargé avant la mise à jour du site → signalé', php('age') === 'before-update');
    t('…dans le verdict', /^ATTENTION, candidat téléchargé avant/.test(php('test', 'before-update').headline));
  } finally {
    srv.kill();
    fs.rmSync(site, { recursive: true, force: true });
  }
  process.exit(failures ? 1 : 0);
})();
