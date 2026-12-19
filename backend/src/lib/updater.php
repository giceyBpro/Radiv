<?php
// Mise à jour du site depuis GitHub (dépôt privé), déclenchée depuis la page d'administration.
//
// Principe: télécharger l'archive ZIP d'un commit précis, tout valider dans un dossier de
// préparation (aucune écriture sur le site tant que ce n'est pas bon), sauvegarder la version
// en place, remplacer fichier par fichier (renommage atomique), contrôler que l'API répond,
// et revenir en arrière automatiquement sinon. Rien d'autre que la liste blanche ci-dessous
// n'est jamais écrit; la configuration (backend/config/) et les données (backend/data/) ne
// sont jamais touchées.
declare(strict_types=1);

namespace Radiv\Updater;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;
use Radiv\Contact;
use Radiv\Http;
use Radiv\Json;
use Radiv\Measurements;

const MAX_ZIP_BYTES = 20971520;        // 20 Mo: l'archive réelle fait moins de 1 Mo
const MAX_FILE_BYTES = 10485760;       // 10 Mo par fichier extrait
const MAX_TOTAL_BYTES = 52428800;      // 50 Mo au total (protection contre les "bombes" ZIP)

// Les chemins de ce fichier sont ceux du DÉPÔT : « public/... » est copié dans la racine web, « backend/... » dans le
// dossier du backend (voir dest()). Même liste blanche que install.php et update.php.
const FRONTEND_FILES = [
    'index.html', 'app.js', 'print.html', 'contact.html',
    'mentions-legales.html', 'patient.html', 'api-fonctionnement.html', 'test-api.html', 'xplore.html',
    'favicon.ico', 'og-image.png', 'robots.txt',
];

// Fichiers retirés du dépôt, à supprimer des sites existants lors de la prochaine mise à jour (sauvegardés d'abord),
// même s'ils ne figurent pas dans le manifeste. Chemins du dépôt (« public/... »).
const RETIRED_FILES = [
    'public/informations.html',                                    // devenue public/patient.html (adresse /patient)
    'public/fiche-calcul.js',                                      // calculateur intégré aux fiches, abandonné (renvoi vers le calculateur)
    'public/v1.html',                                              // ancienne version de la page d'accueil, supprimée
    'public/explain.html',                                         // « version explicative » (consignes à copier), supprimée
    'core/web/index.html', 'core/web/config.js',                   // page minimale, passée du moteur à demo/web/
];

// Sans ces fichiers dans la version cible, le site ne saurait plus se mettre à jour lui-même
// (cible trop ancienne, archive tronquée): refusé avant toute écriture.
const REQUIRED_FILES = [
    'public/index.html', 'public/api/.htaccess', 'public/api/index.php',
    'backend/src/app.php', 'core/src/bootstrap.php', 'core/src/calculate.php', 'core/data/isotopes.json', 'backend/src/lib/config.php',
    'backend/src/lib/updater.php', 'backend/src/lib/admin_site.php', 'backend/src/lib/google.php', 'backend/src/lib/session.php',
];

function repo(): string
{
    $repo = Config\env('UPDATE_GITHUB_REPO', 'giceyBpro/Radiv');
    return preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#', $repo) ? $repo : 'giceyBpro/Radiv';
}

// UPDATE_GITHUB_API_URL n'existe que pour les essais (faux GitHub local).
function api_base(): string
{
    return rtrim(Config\env('UPDATE_GITHUB_API_URL', 'https://api.github.com'), '/');
}

function gh_headers(string $token, string $accept = 'application/vnd.github+json'): array
{
    return [
        "Authorization: Bearer {$token}",
        "Accept: {$accept}",
        'X-GitHub-Api-Version: 2022-11-28',
        'User-Agent: radiv-site-updater',
    ];
}

// Seuls ces chemins (relatifs à la racine du dépôt) peuvent être écrits, remplacés ou supprimés.
function allowed(string $rel): bool
{
    if ($rel === '' || $rel[0] === '/' || str_contains($rel, "\0") || str_contains($rel, '\\')) return false;
    $parts = explode('/', $rel);
    foreach ($parts as $part) {
        if ($part === '' || $part === '.' || $part === '..') return false;
    }
    $count = count($parts);
    if ($parts[0] === 'public') {
        $sub = implode('/', array_slice($parts, 1));
        if (in_array($sub, FRONTEND_FILES, true)) return true;
        if ($sub === 'api/index.php' || $sub === 'api/.htaccess') return true; // la façade, et rien d'autre dans api/
        if ($count === 3 && $parts[1] === 'img') { // illustrations des pages d'information (images WebP uniquement)
            return preg_match('/^[a-z0-9][a-z0-9-]*\.webp$/', $parts[2]) === 1;
        }
        if ($count === 3 && $parts[1] === 'downloads') {
            return preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]*$/', $parts[2]) === 1;
        }
        if ($parts[1] === 'vendor') { // polices et bibliothèques hébergées sur le site (vendor/ ou vendor/fonts/)
            if ($count < 3 || $count > 4) return false;
            // Jamais de script serveur ici : seuls les fichiers statiques d'extension connue sont acceptés.
            if ($count === 4 && preg_match('/^[A-Za-z0-9][A-Za-z0-9_-]*$/', $parts[2]) !== 1) return false;
            return preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:css|js|woff2?|txt|map)$/', $parts[$count - 1]) === 1;
        }
        return false;
    }
    if ($parts[0] === 'backend') {
        if ($rel === 'backend/.htaccess') return true;
        // Code : src/*.php et src/lib/*.php. Ressources de l'administration : assets/<fichier statique>.
        // Jamais config/ ni data/ (réglages et données du site).
        if ($parts[1] === 'src' && ($count === 3 || ($count === 4 && $parts[2] === 'lib'))) {
            return preg_match('/^[A-Za-z0-9_-]+\.php$/', $parts[$count - 1]) === 1;
        }
        if ($parts[1] === 'assets' && $count === 3) {
            return preg_match('/^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*\.(?:css|js|txt|png|svg|woff2?)$/', $parts[2]) === 1;
        }
        return false;
    }
    if ($parts[0] === 'core') {
        // Moteur de calcul partagé (copié tel quel dans <backend>/core/) : src/*.php, data/*.json et VERSION.
        // Jamais tests/ ni documentation (outillage de développement).
        if ($rel === 'core/VERSION') return true;
        if ($count === 3 && $parts[1] === 'src') return preg_match('/^[A-Za-z0-9_-]+\.php$/', $parts[2]) === 1;
        if ($count === 3 && $parts[1] === 'data') return preg_match('/^[A-Za-z0-9_-]+\.json$/', $parts[2]) === 1;
        return false;
    }
    if ($parts[0] === 'demo') {
        // Application simple (demo/) : seule sa page minimale, copiée dans <backend>/demo/web/ et affichée par l'onglet « Mini-site » de /auth
        // (jamais servie directement : le backend est privé). Jamais api/, tests/ ni l'installeur.
        return $rel === 'demo/web/index.html' || $rel === 'demo/web/config.js';
    }
    return false;
}

// Destination d'un chemin du dépôt : public/ → racine web, backend/ → dossier du backend.
function dest(string $rel): string
{
    if (str_starts_with($rel, 'public/')) return Config\web_root() . '/' . substr($rel, 7);
    if (str_starts_with($rel, 'backend/')) return Config\backend_dir() . '/' . substr($rel, 8);
    if (str_starts_with($rel, 'core/') || str_starts_with($rel, 'demo/')) return Config\backend_dir() . '/' . $rel;
    throw new \RuntimeException('Chemin hors liste blanche: ' . $rel);
}

// Chemins que la mise à jour peut sauvegarder, restaurer ou supprimer: la liste blanche + les pages retirées.
function removable(string $rel): bool
{
    return allowed($rel) || in_array($rel, RETIRED_FILES, true);
}

// --- État persistant (dans var/, jamais écrasé par une mise à jour) -------------------------

function state_dir(): string { return Config\var_dir(); }

function read_json_file(string $file): ?array
{
    $raw = @file_get_contents($file);
    $data = $raw === false ? null : json_decode($raw, true);
    return is_array($data) ? $data : null;
}

function write_json_file(string $file, array $data): void
{
    Config\ensure_private_dir(dirname($file));
    file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
}

function current_version(): ?array { return read_json_file(state_dir() . '/version.json'); }

// Date (AAAA-MM-JJ, fuseau du serveur) d'installation de la version en place; '' si inconnue.
function installed_date(): string
{
    $at = current_version()['at'] ?? '';
    $ts = is_string($at) ? strtotime($at) : false;
    return $ts === false ? '' : date('Y-m-d', $ts);
}
function manifest(): array { return read_json_file(state_dir() . '/manifest.json')['files'] ?? []; }
function backup_dir(): string { return state_dir() . '/backup/prev'; }
function backup_info(): ?array { return read_json_file(backup_dir() . '/backup.json'); }

function journal(array $entry): void
{
    $dir = Config\logs_dir();
    if (!Config\ensure_private_dir($dir)) return;
    file_put_contents($dir . '/updates.jsonl', Json\encode(['at' => Measurements\now_iso()] + $entry) . "\n", FILE_APPEND | LOCK_EX);
}

function recent_journal(int $limit = 8): array
{
    $file = Config\logs_dir() . '/updates.jsonl';
    $lines = is_file($file) ? (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: []) : [];
    $rows = [];
    foreach (array_slice(array_reverse($lines), 0, $limit) as $line) {
        $row = json_decode($line, true);
        if (is_array($row)) $rows[] = $row;
    }
    return $rows;
}

function rrmdir(string $dir): void
{
    if (!is_dir($dir) || is_link($dir)) { @unlink($dir); return; }
    foreach (scandir($dir) ?: [] as $name) {
        if ($name === '.' || $name === '..') continue;
        $path = "{$dir}/{$name}";
        is_dir($path) && !is_link($path) ? rrmdir($path) : @unlink($path);
    }
    @rmdir($dir);
}

// --- GitHub ---------------------------------------------------------------------------------

function github_get(string $path, string $token, string $accept = 'application/vnd.github+json'): ?array
{
    return Http\fetch(api_base() . $path, ['headers' => gh_headers($token, $accept), 'timeout_ms' => 15000]);
}

// $target : dépôt « propriétaire/nom » à contrôler (par défaut, celui du site) — la zone de test du moteur vise un autre dépôt.
function token_valid(string $token, ?string $target = null): bool
{
    if ($token === '' || !preg_match('/^[A-Za-z0-9_\-.]{20,255}$/', $token)) return false;
    if ($target !== null && !preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#', $target)) return false;
    $response = github_get('/repos/' . ($target ?? repo()), $token);
    return $response !== null && $response['status'] === 200;
}

function recent_tags(string $token, int $limit = 10): array
{
    $response = github_get('/repos/' . repo() . '/tags?per_page=' . $limit, $token);
    $data = $response && $response['status'] === 200 ? json_decode($response['body'], true) : null;
    return is_array($data) ? array_values(array_filter(array_map(static fn ($t) => $t['name'] ?? null, $data), 'is_string')) : [];
}

function resolve_sha(string $ref, string $token): ?string
{
    $encoded = str_replace('%2F', '/', rawurlencode($ref));
    $response = github_get('/repos/' . repo() . '/commits/' . $encoded, $token, 'application/vnd.github.sha');
    if (!$response || $response['status'] !== 200) return null;
    $sha = strtolower(trim($response['body']));
    return preg_match('/^[0-9a-f]{40}$/', $sha) ? $sha : null;
}

// Contrôle automatique de la page Site : la dernière version (tag le plus récent, à défaut « main ») est-elle installée, et sinon
// quelles modifications apporte-t-elle ? Compare le commit installé (version.json) à la dernière version via l'API de comparaison de GitHub.
// Résultat : ['ok'=>true, 'ref', 'sha', 'current', 'status' ('identical'|'ahead'|'behind'|'diverged'|'unknown'), 'commits'=>[[sha7, titre, date, auteur]],
// 'ignored' (nombre de commits de fusion masqués), 'files'=>[chemins du site modifiés], 'files_other' (autres fichiers : tests, docs…)]
// ou ['ok'=>false, 'error'=>message].
function check_update(string $token, string $ref): array
{
    $latest = resolve_sha($ref, $token);
    if ($latest === null) return ['ok' => false, 'error' => 'Version « ' . $ref . ' » introuvable sur GitHub.'];
    $out = ['ok' => true, 'ref' => $ref, 'sha' => $latest, 'current' => null, 'status' => 'unknown', 'commits' => [], 'ignored' => 0, 'files' => [], 'files_other' => 0];
    $installed = (string) (current_version()['sha'] ?? '');
    if (preg_match('/^[0-9a-f]{40}$/', $installed) !== 1) return $out;
    $out['current'] = $installed;
    if ($installed === $latest) return ['status' => 'identical'] + $out;
    $response = github_get('/repos/' . repo() . '/compare/' . $installed . '...' . $latest, $token);
    $data = $response && $response['status'] === 200 ? json_decode($response['body'], true) : null;
    if (!is_array($data)) return ['status' => 'unknown'] + $out; // version installée inconnue de GitHub : on propose quand même la mise à jour
    $out['status'] = in_array($data['status'] ?? '', ['identical', 'ahead', 'behind', 'diverged'], true) ? $data['status'] : 'unknown';
    foreach ((array) ($data['commits'] ?? []) as $commit) {
        $title = trim(strtok((string) ($commit['commit']['message'] ?? ''), "\n"));
        if ($title === '') continue;
        if (preg_match('/^Merge (branch|pull request|remote-tracking)/', $title) === 1 || preg_match('/^Merge .+ into /', $title) === 1) { $out['ignored']++; continue; }
        $out['commits'][] = [substr((string) ($commit['sha'] ?? ''), 0, 7), $title, substr((string) ($commit['commit']['author']['date'] ?? ''), 0, 10), (string) ($commit['commit']['author']['name'] ?? '')];
    }
    foreach ((array) ($data['files'] ?? []) as $file) {
        $name = (string) ($file['filename'] ?? '');
        if ($name === '') continue;
        if (allowed($name)) $out['files'][] = $name; else $out['files_other']++;
    }
    return $out;
}

// --- Archive --------------------------------------------------------------------------------

// Extrait dans $staging les seuls fichiers de la liste blanche. Lève RuntimeException au moindre
// doute (chemin piégé, lien symbolique, taille excessive, racines multiples...).
function extract_archive(string $zipFile, string $staging, string $sha): array
{
    $zip = new \ZipArchive();
    if ($zip->open($zipFile) !== true) throw new \RuntimeException('Archive illisible.');
    if ($zip->numFiles > 2000) throw new \RuntimeException('Archive refusée (trop de fichiers).');
    $files = [];
    $root = null;
    $total = 0;
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = (string) $zip->getNameIndex($i);
        $segments = explode('/', $name, 2);
        if ($root === null) $root = $segments[0];
        if ($segments[0] !== $root) throw new \RuntimeException('Archive invalide (plusieurs dossiers racines).');
        // Le dossier racine d'une archive GitHub embarque le SHA court du commit: contrôle croisé
        // avec le commit demandé (écarte une archive qui ne correspond pas à la référence).
        if (!str_contains($root, substr($sha, 0, 7))) throw new \RuntimeException('Archive ne correspondant pas au commit demandé.');
        if (str_contains($name, "\0") || str_contains($name, '\\') || str_starts_with($name, '/') || in_array('..', explode('/', $name), true)) {
            throw new \RuntimeException('Archive refusée (chemin invalide).');
        }
        if (str_ends_with($name, '/') || !isset($segments[1])) continue;
        if ($zip->getExternalAttributesIndex($i, $opsys, $attr) && $opsys === \ZipArchive::OPSYS_UNIX && ((($attr >> 16) & 0170000) === 0120000)) {
            throw new \RuntimeException('Archive refusée (lien symbolique).');
        }
        $rel = $segments[1];
        if (!allowed($rel)) continue; // hors liste blanche: ignoré, jamais écrit
        $stat = $zip->statIndex($i);
        $size = (int) ($stat['size'] ?? -1);
        $total += $size;
        if ($size < 0 || $size > MAX_FILE_BYTES || $total > MAX_TOTAL_BYTES) throw new \RuntimeException('Archive refusée (taille).');
        $dest = $staging . '/' . $rel;
        Config\ensure_dir(dirname($dest));
        $in = $zip->getStream($name);
        $out = @fopen($dest, 'wb');
        if (!$in || !$out) throw new \RuntimeException('Extraction impossible.');
        $written = stream_copy_to_stream($in, $out, MAX_FILE_BYTES + 1);
        fclose($in);
        fclose($out);
        if ($written !== $size) throw new \RuntimeException('Archive corrompue.');
        $files[] = $rel;
    }
    $zip->close();
    sort($files);
    return $files;
}

// Contrôle syntaxique de chaque fichier PHP avec l'analyseur de la version PHP du serveur
// (aucun binaire php en ligne de commande requis sur un hébergement mutualisé).
function lint_php(string $staging, array $files): void
{
    foreach ($files as $rel) {
        if (!str_ends_with($rel, '.php')) continue;
        try {
            token_get_all((string) file_get_contents($staging . '/' . $rel), TOKEN_PARSE);
        } catch (\ParseError $e) {
            throw new \RuntimeException("Erreur de syntaxe PHP dans {$rel} (ligne {$e->getLine()}).");
        }
    }
}

// --- Remplacement ---------------------------------------------------------------------------

function install_file(string $src, string $dest): void
{
    Config\ensure_dir(dirname($dest));
    $tmp = $dest . '.upd' . bin2hex(random_bytes(3));
    if (!@copy($src, $tmp)) throw new \RuntimeException('Écriture impossible: ' . basename($dest));
    @chmod($tmp, 0644);
    if (!@rename($tmp, $dest)) {
        @unlink($tmp);
        throw new \RuntimeException('Remplacement impossible: ' . basename($dest));
    }
    if (function_exists('opcache_invalidate')) @opcache_invalidate($dest, true);
}

// Ordre d'installation: bibliothèques d'abord, point d'entrée en dernier, pour qu'une requête
// arrivant pendant le remplacement ne voie pas un index.php neuf avec d'anciennes bibliothèques.
function install_order(array $files): array
{
    $rank = static fn (string $rel): int => str_starts_with($rel, 'backend/src/lib/') || str_starts_with($rel, 'core/') ? 0
        : ($rel === 'public/api/index.php' ? 2 : (str_starts_with($rel, 'backend/') ? 1 : 3));
    usort($files, static fn ($a, $b) => [$rank($a), $a] <=> [$rank($b), $b]);
    return $files;
}

// Sauvegarde (une seule génération) de tout ce que la mise à jour va remplacer ou supprimer.
function make_backup(array $newFiles, array $oldManifest, array $versionBefore, ?string $toSha): void
{
    $dir = backup_dir();
    rrmdir($dir);
    $existing = [];
    $added = [];
    foreach (array_unique(array_merge($newFiles, $oldManifest)) as $rel) {
        if (!removable($rel)) continue;
        if (is_file(dest($rel))) {
            Config\ensure_dir(dirname("{$dir}/files/{$rel}"));
            if (!copy(dest($rel), "{$dir}/files/{$rel}")) throw new \RuntimeException('Sauvegarde impossible.');
            $existing[] = $rel;
        } elseif (in_array($rel, $newFiles, true)) {
            $added[] = $rel;
        }
    }
    write_json_file($dir . '/backup.json', [
        'at' => Measurements\now_iso(), 'from' => $versionBefore, 'to_sha' => $toSha,
        'existing' => $existing, 'added' => $added, 'manifest' => $oldManifest,
    ]);
}

// Restaure la sauvegarde (fichiers, version, manifeste) puis la supprime.
function restore_backup(): bool
{
    $info = backup_info();
    if (!$info) return false;
    $dir = backup_dir();
    foreach (install_order($info['existing'] ?? []) as $rel) {
        if (removable($rel)) install_file("{$dir}/files/{$rel}", dest($rel));
    }
    foreach ($info['added'] ?? [] as $rel) {
        if (allowed($rel)) { @unlink(dest($rel)); if (function_exists('opcache_invalidate')) @opcache_invalidate(dest($rel), true); }
    }
    write_json_file(state_dir() . '/manifest.json', ['files' => $info['manifest'] ?? []]);
    if (!empty($info['from'])) write_json_file(state_dir() . '/version.json', $info['from']);
    else @unlink(state_dir() . '/version.json');
    rrmdir($dir);
    return true;
}

// 'ok' | 'bad' (le site répond mais pas correctement) | 'unreachable' (appel impossible d'ici)
function health_check(): string
{
    $url = Config\api_public_url() . '/config';
    $verdict = 'unreachable';
    for ($attempt = 0; $attempt < 3; $attempt++) {
        if ($attempt > 0) sleep(1);
        $response = Http\fetch($url, ['timeout_ms' => 8000, 'connect_timeout_ms' => 4000]);
        if (!$response) continue;
        $data = json_decode($response['body'], true);
        if ($response['status'] === 200 && is_array($data) && isset($data['isotopes'])) return 'ok';
        $verdict = 'bad';
    }
    return $verdict;
}

function notify(string $by, string $subject, string $detail): void
{
    $html = '<p>' . Contact\escape_html($detail) . '</p><p>Par : ' . Contact\escape_html($by) . '</p>';
    Contact\smtp_send($by, $subject, $html); // échec silencieux: l'alerte ne doit pas bloquer l'opération
}

function acquire_lock()
{
    Config\ensure_private_dir(state_dir());
    $handle = @fopen(state_dir() . '/update.lock', 'c');
    return ($handle && flock($handle, LOCK_EX | LOCK_NB)) ? $handle : null;
}

// --- Opérations -----------------------------------------------------------------------------

// $force : réinstalle même si le commit demandé est déjà celui installé (répare un site dont des fichiers manquent, par exemple des images
// ajoutées à la liste blanche par cette même mise à jour).
function run(string $ref, string $token, string $by, bool $force = false): array
{
    @set_time_limit(180);
    ignore_user_abort(true); // une page fermée en cours de route ne doit pas laisser un état à moitié remplacé
    if (!class_exists('ZipArchive')) return ['ok' => false, 'message' => "L'extension PHP zip n'est pas disponible sur cet hébergement."];
    if (!preg_match('#^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$#', $ref) || str_contains($ref, '..')) {
        return ['ok' => false, 'message' => 'Référence invalide.'];
    }
    $lock = acquire_lock();
    if (!$lock) return ['ok' => false, 'message' => 'Une opération est déjà en cours.'];
    $tmp = state_dir() . '/tmp/update-' . bin2hex(random_bytes(4));
    $before = current_version();
    $applied = false;
    try {
        $sha = resolve_sha($ref, $token);
        if ($sha === null) throw new \RuntimeException('Référence introuvable ou accès refusé.');
        if (!$force && ($before['sha'] ?? null) === $sha) {
            return ['ok' => true, 'message' => 'Cette version est déjà installée (' . substr($sha, 0, 7) . '). Cochez « Réinstaller » pour recopier tous les fichiers.'];
        }
        Config\ensure_dir($tmp);
        $zipFile = "{$tmp}/repo.zip";
        // L'API GitHub répond par une redirection vers une URL de téléchargement signée. Elle est suivie
        // à la main pour que le jeton ne soit JAMAIS envoyé au second appel (on ne s'en remet pas au
        // comportement de cURL, qui varie selon les versions et selon que l'hôte change ou non).
        $redirect = Http\fetch(api_base() . '/repos/' . repo() . '/zipball/' . $sha, ['headers' => gh_headers($token), 'follow' => false, 'timeout_ms' => 15000]);
        $target = $redirect['location'] ?? null;
        if (!$redirect || $redirect['status'] !== 302 || !is_string($target) || !preg_match('#^https?://#i', $target)) {
            throw new \RuntimeException('Téléchargement impossible.');
        }
        $download = Http\download($target, $zipFile, ['User-Agent: radiv-site-updater'], MAX_ZIP_BYTES);
        if (!$download || $download['status'] !== 200) throw new \RuntimeException('Téléchargement impossible.');
        if (@file_get_contents($zipFile, false, null, 0, 2) !== 'PK') throw new \RuntimeException('Fichier téléchargé invalide.');

        $staging = "{$tmp}/new";
        $files = extract_archive($zipFile, $staging, $sha);
        // Moteur épinglé depuis la zone de test (/auth/moteur) : il vient d'ailleurs, l'archive du site n'a pas à contenir core/.
        $corePinned = is_file(state_dir() . '/core-pin.json');
        $required = $corePinned ? array_values(array_filter(REQUIRED_FILES, static fn ($rel) => !str_starts_with($rel, 'core/'))) : REQUIRED_FILES;
        $missing = array_diff($required, $files);
        if ($missing) throw new \RuntimeException('Version cible incomplète ou trop ancienne (' . implode(', ', array_slice($missing, 0, 3)) . ').');
        lint_php($staging, $files);
        // Moteur épinglé depuis la zone de test (/auth/moteur) : les mises à jour du site n'y touchent pas.
        if ($corePinned) $files = array_values(array_filter($files, static fn ($rel) => !str_starts_with($rel, 'core/')));
        if (in_array('public/robots.txt', $files, true)) merge_robots("{$staging}/public/robots.txt", Config\web_root() . '/robots.txt');
        unlink($zipFile); // plus utile: libère l'espace avant le remplacement

        // À partir d'ici, le site est modifié: toute erreur déclenche un retour arrière.
        $oldManifest = array_values(array_unique(array_merge(manifest(), RETIRED_FILES)));
        if ($corePinned) $oldManifest = array_values(array_filter($oldManifest, static fn ($rel) => !str_starts_with($rel, 'core/')));
        make_backup($files, $oldManifest, $before ?? [], $sha);
        $applied = true;
        foreach (install_order($files) as $rel) install_file("{$staging}/{$rel}", dest($rel));
        foreach (array_diff($oldManifest, $files) as $obsolete) {
            if (removable($obsolete)) { @unlink(dest($obsolete)); if (function_exists('opcache_invalidate')) @opcache_invalidate(dest($obsolete), true); }
        }
        write_json_file(state_dir() . '/manifest.json', ['files' => $files]);
        write_json_file(state_dir() . '/version.json', ['sha' => $sha, 'ref' => $ref, 'at' => Measurements\now_iso(), 'by' => $by]);

        $health = health_check();
        if ($health === 'bad') {
            restore_backup();
            throw new \RuntimeException("La nouvelle version ne répond pas correctement : l'ancienne a été rétablie automatiquement.");
        }
        $note = $health === 'unreachable' ? ' (contrôle de fonctionnement impossible depuis le serveur : vérifiez le site)' : '';
        $message = 'Mise à jour installée : ' . substr($sha, 0, 7) . " ({$ref}).{$note}";
        journal(['action' => 'update', 'by' => $by, 'ref' => $ref, 'from' => $before['sha'] ?? null, 'to' => $sha, 'ok' => true, 'health' => $health]);
        notify($by, '[Radioprotection RIV] Mise à jour du site', $message);
        return ['ok' => true, 'message' => $message];
    } catch (\Throwable $e) {
        if ($applied && backup_info()) {
            try { restore_backup(); } catch (\Throwable $inner) { error_log('[UPDATER] retour arrière échoué: ' . $inner->getMessage()); }
        }
        $message = $e instanceof \RuntimeException ? $e->getMessage() : 'Erreur interne pendant la mise à jour.';
        if (!$e instanceof \RuntimeException) error_log('[UPDATER] ' . get_class($e) . ': ' . $e->getMessage());
        journal(['action' => 'update', 'by' => $by, 'ref' => $ref, 'from' => $before['sha'] ?? null, 'ok' => false, 'error' => $message]);
        return ['ok' => false, 'message' => $message];
    } finally {
        rrmdir($tmp); // l'archive et les fichiers de préparation ne survivent jamais à l'opération
        @rmdir(state_dir() . '/tmp');
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function rollback(string $by): array
{
    $lock = acquire_lock();
    if (!$lock) return ['ok' => false, 'message' => 'Une opération est déjà en cours.'];
    try {
        $info = backup_info();
        if (!$info) return ['ok' => false, 'message' => 'Aucune version précédente à rétablir.'];
        $from = current_version();
        restore_backup();
        $health = health_check();
        $message = 'Version précédente rétablie' . (isset($info['from']['sha']) ? ' (' . substr((string) $info['from']['sha'], 0, 7) . ')' : '') . '.';
        journal(['action' => 'rollback', 'by' => $by, 'from' => $from['sha'] ?? null, 'to' => $info['from']['sha'] ?? null, 'ok' => true, 'health' => $health]);
        notify($by, '[Radioprotection RIV] Retour à la version précédente', $message);
        return ['ok' => true, 'message' => $message . ($health === 'bad' ? ' Attention : le site ne répond pas correctement.' : '')];
    } catch (\Throwable $e) {
        error_log('[UPDATER] rollback: ' . $e->getMessage());
        journal(['action' => 'rollback', 'by' => $by, 'ok' => false]);
        return ['ok' => false, 'message' => 'Retour arrière impossible.'];
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

// robots.txt est remplacé par la version du dépôt, mais la ligne "Sitemap:" ajoutée au déploiement
// (URL absolue propre au domaine) est conservée.
function merge_robots(string $staged, string $existing): void
{
    $old = is_file($existing) ? (string) file_get_contents($existing) : '';
    $new = (string) file_get_contents($staged);
    if (preg_match_all('/^Sitemap:.*$/mi', $old, $m) && !preg_match('/^Sitemap:/mi', $new)) {
        file_put_contents($staged, rtrim($new) . "\n\n" . implode("\n", $m[0]) . "\n");
    }
}

function status(): array
{
    return [
        'version' => current_version(),
        'backup' => backup_info(),
        'zip' => class_exists('ZipArchive'),
        'repo' => repo(),
        'update_enabled' => Config\admin_update_enabled(),
        'journal' => recent_journal(),
        'php' => PHP_VERSION,
    ];
}
