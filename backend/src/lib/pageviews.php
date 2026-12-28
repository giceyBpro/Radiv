<?php
// Affichages des pages publiques, comptés de façon anonyme : seuls des totaux par jour et par page sont écrits (data/var/pages-AAAA-MM.json),
// sans adresse IP, cookie, identifiant ni détail d'un visiteur. Une page relue depuis le cache du navigateur n'est pas comptée.
declare(strict_types=1);

namespace Radiv\PageViews;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;

const SEARCH_ENGINES = '/(^|\.)(google|bing|qwant|ecosia|duckduckgo|yahoo|startpage|lilo)\.[a-z.]+$|^search\.brave\.com$/';
const BOTS = '/bot|crawl|spider|slurp|preview|inspection|monitor|headless|lighthouse|facebookexternalhit|curl|wget|python|java\/|go-http|axios|^node$|^$/i';

const VIDEO_EVENTS = ['lecture', 'moitie', 'fin']; // étapes de lecture de la vidéo, comptées comme des pages « video:… »

function file_for(string $month): string { return Config\var_dir() . '/pages-' . $month . '.json'; }

function is_bot(string $agent): bool { return preg_match(BOTS, trim($agent)) === 1; }

function from_search(string $referer): bool
{
    return preg_match(SEARCH_ENGINES, strtolower((string) (parse_url($referer, PHP_URL_HOST) ?: ''))) === 1;
}

// Ajoute un affichage : [visiteurs, dont arrivés depuis un moteur de recherche, robots]. Une erreur d'écriture n'empêche jamais la page.
function record(string $page): void
{
    if (preg_match('/prefetch|prerender/i', ($_SERVER['HTTP_SEC_PURPOSE'] ?? '') . ($_SERVER['HTTP_PURPOSE'] ?? '')) === 1) return;
    $bot = is_bot((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
    $search = !$bot && from_search((string) ($_SERVER['HTTP_REFERER'] ?? ''));
    $now = new \DateTimeImmutable('now', new \DateTimeZone('Europe/Paris'));
    $file = file_for($now->format('Y-m'));
    if (!Config\ensure_private_dir(dirname($file))) return;
    $fh = @fopen($file, 'c+');
    if ($fh === false) return;
    if (flock($fh, LOCK_EX)) {
        $data = json_decode((string) stream_get_contents($fh), true);
        if (!is_array($data)) $data = [];
        $day = $now->format('Y-m-d');
        $row = $data[$day][$page] ?? [0, 0, 0];
        if ($bot) $row[2]++;
        else { $row[0]++; if ($search) $row[1]++; }
        $data[$day][$page] = $row;
        rewind($fh);
        ftruncate($fh, 0);
        fwrite($fh, (string) json_encode($data, JSON_UNESCAPED_SLASHES));
        fflush($fh);
        flock($fh, LOCK_UN);
    }
    fclose($fh);
}

// Mois disponibles, du plus récent au plus ancien : [['year' => 2026, 'month' => 12], ...]
function list_periods(): array
{
    $out = [];
    foreach (glob(Config\var_dir() . '/pages-*.json') ?: [] as $f) {
        if (preg_match('/pages-(\d{4})-(\d{2})\.json$/', $f, $m) === 1) $out[$m[1] . $m[2]] = ['year' => (int) $m[1], 'month' => (int) $m[2]];
    }
    krsort($out);
    return array_values($out);
}

// Totaux entre deux jours inclus (AAAA-MM-JJ) : [jour => [page => [visiteurs, recherche, robots]]]
function read_days(string $from, string $to): array
{
    $out = [];
    foreach (list_periods() as $p) {
        $month = sprintf('%04d-%02d', $p['year'], $p['month']);
        if ($month < substr($from, 0, 7) || $month > substr($to, 0, 7)) continue;
        $data = json_decode((string) @file_get_contents(file_for($month)), true);
        foreach (is_array($data) ? $data : [] as $day => $pages) if ($day >= $from && $day <= $to && is_array($pages)) $out[$day] = $pages;
    }
    ksort($out);
    return $out;
}
