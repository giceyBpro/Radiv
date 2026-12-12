<?php
// Journalisation des mesures (RGPD): fichiers logs/measurements-AAAA-MM.jsonl
// (un fichier par mois, rotation en .1 au-delà de LOGS_MAX_BYTES, purge par
// ancienneté, migration de l'ancien measurements.jsonl). Les fichiers existants restent donc
// lisibles tels quels après bascule.
declare(strict_types=1);

namespace Radiv\Measurements;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use RivEngine as Calculation;
use Radiv\Config;
use Radiv\Json;

const LOGGED_INPUT_FIELDS = [
    'isotope_code', 'dose_rate', 'patient_size_cm',
    'user_period_days', 'user_hours_1', 'user_distance_1', 'user_hours_2', 'user_limit',
    'benign_activity_mbq', 'benign_fixation_pct', 'cure_count',
];

// Résultat conservé dans une ligne de journal : seulement ce qui varie d'un calcul à l'autre (réussite, durées en jours,
// période effective, erreurs). Les textes identiques à chaque ligne (fiche du radiopharmaceutique « selected », libellés et
// conditions des scénarios « rows ») et les données de diagnostic distant (« sfmn_debug ») ne sont jamais écrits.
const LOGGED_RESULT_FIELDS = [
    'ok', 'cure_count', 'computed_dose_rate', 'effective_days', 'effective_hours', 'errors', 'error', 'recommendations_days',
];

function compact_result(array $result): array
{
    return array_intersect_key($result, array_flip(LOGGED_RESULT_FIELDS));
}

// Origine déclarée de la requête (champ « provider » : site ou logiciel appelant l'API). Simple déclaration de l'appelant, jamais une
// preuve : réduite à 64 caractères d'un jeu sûr (lettres, chiffres, espace et . _ : / @ + ( ) -) ; vide ou invalide = non déclaré (null).
function clean_provider(mixed $value): ?string
{
    if (!is_string($value)) return null;
    $s = preg_replace('/[^\p{L}\p{N} ._:\/@+()\-]/u', '', $value);
    $s = trim((string) preg_replace('/ {2,}/', ' ', (string) $s));
    $s = trim(mb_substr($s, 0, 64));
    return $s === '' ? null : $s;
}

function now_iso(): string
{
    return (new \DateTimeImmutable('now', new \DateTimeZone('UTC')))->format('Y-m-d\TH:i:s.v\Z');
}

// Ne journalise que les champs attendus: le payload brut est contrôlé par l'appelant et
// gonflerait le fichier autant qu'il le souhaite. Retourne un objet (jamais une liste) pour
// qu'un input vide reste {} dans le JSON.
function sanitize_input(mixed $payload): object
{
    $safe = [];
    if (!is_array($payload)) return (object) $safe;
    // Champs communs, plus ceux que le moteur déclare dans core/data/fields.json (un champ ajouté au moteur est journalisé sans modifier ce fichier).
    $declared = function_exists('RivEngine\\input_fields') ? array_column(Calculation\input_fields(), 'code') : [];
    foreach (array_unique([...LOGGED_INPUT_FIELDS, ...$declared]) as $field) {
        $value = $payload[$field] ?? null;
        if ($value === null) continue;
        if (is_int($value) || is_float($value) || is_bool($value)) {
            $safe[$field] = $value;
        } elseif (is_string($value)) {
            $safe[$field] = mb_substr($value, 0, 100);
        } else {
            $safe[$field] = '[object Object]'; // String(objet) côté JS; tableau/objet: pas d'usage réel
        }
    }
    return (object) $safe;
}

function log_file_for_period(int $year, int $month): string
{
    return sprintf('%s/measurements-%d-%02d.jsonl', Config\logs_dir(), $year, $month);
}

// [['year'=>int,'month'=>int], ...] du plus récent au plus ancien.
function list_periods(): array
{
    $dir = Config\logs_dir();
    if (!is_dir($dir)) return [];
    $periods = [];
    foreach (scandir($dir) ?: [] as $name) {
        // Le fichier de rotation (.1) compte aussi : juste après une rotation, le fichier du mois n'existe plus
        // jusqu'à la mesure suivante, et ses données ne doivent pas disparaître de l'historique.
        if (preg_match('/^measurements-(\d{4})-(\d{2})\.jsonl(?:\.1)?$/', $name, $m)) {
            $periods["{$m[1]}-{$m[2]}"] = ['year' => (int) $m[1], 'month' => (int) $m[2]];
        }
    }
    $periods = array_values($periods);
    usort($periods, static fn ($a, $b) => ($b['year'] <=> $a['year']) ?: ($b['month'] <=> $a['month']));
    return $periods;
}

function purge_old_logs(): void
{
    $retention = Config\logs_retention_months();
    $dir = Config\logs_dir();
    if (!$retention || !is_dir($dir)) return;
    // Mois calendaire courant ramené au 1er: l'ancienneté de chaque fichier mensuel se calcule
    // indépendamment du jour du mois où la purge tourne.
    $cutoff = (new \DateTimeImmutable('first day of this month 00:00:00', new \DateTimeZone('UTC')))
        ->modify("-{$retention} months");
    foreach (scandir($dir) ?: [] as $name) {
        if (!preg_match('/^measurements-(\d{4})-(\d{2})\.jsonl(\.1)?$/', $name, $m)) continue;
        $fileDate = new \DateTimeImmutable(sprintf('%04d-%02d-01 00:00:00', $m[1], $m[2]), new \DateTimeZone('UTC'));
        if ($fileDate < $cutoff) {
            if (@unlink("{$dir}/{$name}")) {
                error_log("Purge log mesures (rétention {$retention} mois): {$name}");
            } else {
                error_log("Erreur purge log {$name}");
            }
        }
    }
}

// Sans process persistant, la purge se fait au
// plus une fois par 24 h, déclenché par une requête (marqueur = mtime de logs/.last-purge).
function maintenance(): void
{
    $dir = Config\logs_dir();
    if (!Config\ensure_private_dir($dir)) return;
    migrate_legacy_file();
    \Radiv\Disk\guard(); // espace disque : purge des journaux les plus anciens au-delà du seuil (au plus toutes les 10 minutes)
    $marker = "{$dir}/.last-purge";
    if (is_file($marker) && time() - (int) filemtime($marker) < 86400) return;
    @touch($marker);
    purge_old_logs();
    if (function_exists('Radiv\\ContactArchive\\purge')) \Radiv\ContactArchive\purge(); // messages de contact de plus de 6 mois
}

function rotate_if_needed(string $file): void
{
    $max = Config\int_env('LOGS_MAX_BYTES', 50 * 1024 * 1024);
    clearstatcache(true, $file);
    if (is_file($file) && filesize($file) >= $max) {
        if (!@rename($file, "{$file}.1")) error_log('Erreur rotation log mesures');
    }
}

function append(array $entry): void
{
    try {
        $date = new \DateTimeImmutable($entry['timestamp']);
        $date = $date->setTimezone(new \DateTimeZone('UTC'));
        $file = log_file_for_period((int) $date->format('Y'), (int) $date->format('n'));
        if (!Config\ensure_private_dir(Config\logs_dir())) throw new \RuntimeException('logs/ inaccessible');
        rotate_if_needed($file);
        if (file_put_contents($file, Json\encode(compact_entry($entry)) . "\n", FILE_APPEND | LOCK_EX) === false) {
            throw new \RuntimeException('écriture impossible');
        }
    } catch (\Throwable $e) {
        error_log('Erreur log mesures: ' . $e->getMessage());
    }
}

// Compactage à l'écriture d'une ligne : résultat limité à ce qui varie (voir LOGGED_RESULT_FIELDS) et suppression de ce qui est
// exactement dupliqué, l'adresse de ip_geo quand elle est identique à « ip ». Rien d'autre n'est modifié ; expand_row() la rétablit à la lecture, donc les lectures (onglet
// Mesures, export CSV) voient les mêmes données qu'avant, et les anciennes lignes (avec le doublon) restent lisibles.
function compact_entry(array $entry): array
{
    if (isset($entry['result']) && is_array($entry['result'])) {
        $entry['result'] = compact_result($entry['result']);
    }
    if (isset($entry['ip_geo']) && is_array($entry['ip_geo']) && isset($entry['ip_geo']['ip'], $entry['ip']) && $entry['ip_geo']['ip'] === $entry['ip']) {
        unset($entry['ip_geo']['ip']);
    }
    return $entry;
}

function expand_row(object $row): object
{
    $geo = $row->ip_geo ?? null;
    if (is_object($geo) && !property_exists($geo, 'ip') && isset($row->ip) && is_string($row->ip)) {
        // « ip » en tête de l'objet, comme à l'origine (ordre des clés conservé pour l'export)
        $row->ip_geo = (object) (['ip' => $row->ip] + get_object_vars($geo));
    }
    return $row;
}

// Migration ponctuelle: avant le découpage mensuel, tout était dans un seul measurements.jsonl.
function migrate_legacy_file(): void
{
    $legacy = Config\logs_dir() . '/measurements.jsonl';
    if (!is_file($legacy)) return;
    try {
        foreach (file($legacy, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $entry = json_decode($line);
            if (!is_object($entry) || empty($entry->timestamp)) continue;
            try { $date = new \DateTimeImmutable((string) $entry->timestamp); } catch (\Throwable) { continue; }
            $date = $date->setTimezone(new \DateTimeZone('UTC'));
            $file = log_file_for_period((int) $date->format('Y'), (int) $date->format('n'));
            file_put_contents($file, Json\encode($entry) . "\n", FILE_APPEND | LOCK_EX);
        }
        rename($legacy, "{$legacy}.migrated");
        error_log('[MIGRATION] logs/measurements.jsonl scindé par mois, archivé en .migrated.');
    } catch (\Throwable $e) {
        error_log('[MIGRATION] Échec migration logs legacy: ' . $e->getMessage());
    }
}

// Lecture en flux (une ligne à la fois): ne charge jamais tout le fichier en mémoire.
// Les lignes sont décodées en objets (pas en tableaux) pour que {} reste {} à la ré-émission.
function read_file(string $file): array
{
    $rows = [];
    $handle = @fopen($file, 'r');
    if (!$handle) return $rows;
    while (($line = fgets($handle)) !== false) {
        $line = trim($line);
        if ($line === '') continue;
        $row = json_decode($line);
        if (is_object($row)) $rows[] = expand_row($row); // ligne corrompue ignorée
    }
    fclose($handle);
    return $rows;
}

function read_logs(?string $year, ?string $month): array
{
    $has = static fn (?string $v) => $v !== null && $v !== ''; // test de vérité JS: "0" est vrai
    if ($has($year) && $has($month)) {
        $files = [log_file_for_period((int) $year, (int) $month)];
    } elseif ($has($year)) {
        $files = array_map(
            static fn ($p) => log_file_for_period($p['year'], $p['month']),
            array_values(array_filter(list_periods(), static fn ($p) => $p['year'] === (int) $year))
        );
    } else {
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $files = [log_file_for_period((int) $now->format('Y'), (int) $now->format('n'))];
    }
    $rows = [];
    foreach ($files as $file) {
        array_push($rows, ...read_file($file));
        if (is_file("{$file}.1")) array_push($rows, ...read_file("{$file}.1"));
    }
    $ts = static function ($row): int {
        try { return (int) (new \DateTimeImmutable((string) ($row->timestamp ?? '')))->format('Uv'); } catch (\Throwable) { return 0; }
    };
    usort($rows, static fn ($a, $b) => $ts($b) <=> $ts($a));
    return $rows;
}

// Horodatage Unix d'une ligne de journal (0 si illisible).
function row_ts($row): int
{
    $ts = strtotime((string) ($row->timestamp ?? ''));
    return $ts === false ? 0 : (int) $ts;
}

// Lignes dont l'horodatage est dans [$since, $until] (secondes Unix), de la plus récente à la plus ancienne,
// limitées aux $cap plus récentes. Seuls les fichiers mensuels qui recoupent la période sont lus (rotation
// .1 incluse), du plus récent au plus ancien, et la lecture s'arrête dès que $cap est dépassé : un historique
// de plusieurs années ne se charge donc jamais en entier en mémoire.
// Retourne ['rows' => [...], 'truncated' => bool].
function read_range(int $since, int $until, int $cap = 50000): array
{
    $rows = [];
    $truncated = false;
    foreach (list_periods() as $p) { // du plus récent au plus ancien
        $start = gmmktime(0, 0, 0, $p['month'], 1, $p['year']);
        $end = gmmktime(0, 0, 0, $p['month'] + 1, 1, $p['year']) - 1;
        if ($end < $since || $start > $until) continue;
        $file = log_file_for_period($p['year'], $p['month']);
        $chunk = read_file($file);
        if (is_file("{$file}.1")) array_push($chunk, ...read_file("{$file}.1"));
        foreach ($chunk as $row) {
            $ts = row_ts($row);
            if ($ts >= $since && $ts <= $until) $rows[] = $row;
        }
        if (count($rows) > $cap) { $truncated = true; break; }
    }
    usort($rows, static fn ($a, $b) => row_ts($b) <=> row_ts($a));
    if (count($rows) > $cap) {
        $rows = array_slice($rows, 0, $cap);
        $truncated = true;
    }
    return ['rows' => $rows, 'truncated' => $truncated];
}

// String(value ?? '') côté JS, pour les valeurs issues d'un JSON.
function js_str(mixed $value): string
{
    if ($value === null) return '';
    if (is_bool($value)) return $value ? 'true' : 'false';
    if (is_int($value)) return (string) $value;
    if (is_float($value)) return Calculation\js_number_to_string($value);
    return is_string($value) ? $value : Json\encode($value);
}

function csv_escape(mixed $value): string
{
    $text = js_str($value);
    // Neutralise l'injection de formules: Excel/LibreOffice interprètent = + - @ et les
    // caractères de contrôle en tête de cellule comme le début d'une formule.
    if (preg_match('/^[=+\-@\t\r]/', $text)) $text = "'" . $text;
    if (preg_match('/[",\r\n]/', $text)) return '"' . str_replace('"', '""', $text) . '"';
    return $text;
}

function to_csv(array $rows): string
{
    $headers = ['timestamp', 'ip', 'ip_geo', 'provider_id', 'provider', 'isotope_code', 'dose_rate', 'patient_size_cm', 'effective_days', 'ok', 'errors', 'recommendations_days'];
    $lines = [implode(',', $headers)];
    foreach ($rows as $row) {
        $result = $row->result ?? null;
        $input = $row->input ?? null;
        $errors = is_object($result) && isset($result->errors) && is_array($result->errors) ? $result->errors : [];
        $cells = [
            $row->timestamp ?? null,
            $row->ip ?? null,
            Json\encode($row->ip_geo ?? null),
            $row->provider_id ?? null,
            $row->provider ?? null,
            is_object($input) ? ($input->isotope_code ?? null) : null,
            is_object($input) ? ($input->dose_rate ?? null) : null,
            is_object($input) ? ($input->patient_size_cm ?? null) : null,
            is_object($result) ? ($result->effective_days ?? null) : null,
            is_object($result) ? ($result->ok ?? null) : null,
            implode(' | ', array_map('Radiv\Measurements\js_str', $errors)),
            Json\encode(is_object($result) ? ($result->recommendations_days ?? new \stdClass()) : new \stdClass()),
        ];
        $lines[] = implode(',', array_map('Radiv\Measurements\csv_escape', $cells));
    }
    return implode("\n", $lines);
}
