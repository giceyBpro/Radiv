<?php
// Référencement : pages publiques indexables servies avec les balises qui dépendent de l'adresse du site (canonique absolue, Open Graph,
// données structurées JSON-LD, nom du site dans le titre de page) et plan du site (sitemap.xml) à jour. Ces balises ne peuvent pas être écrites
// dans les fichiers HTML (l'adresse du site est propre à chaque installation) : le fichier HTML du site est lu tel quel et complété ici.
// Si l'adresse du site n'est pas configurée ou si le fichier manque, la page est servie sans modification (jamais d'erreur visible).
declare(strict_types=1);

namespace Radiv\Seo;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;
use Radiv\Updater;

// Pages indexables : adresse publique => [fichier HTML de la racine web (vide : page écrite par accueil.php), priorité du plan du site, fréquence, nom].
// Le calculateur garde l'adresse / tant que la page de garde ne peut pas être servie (voir Accueil\ready).
const PAGES = [
    '/' => ['', '1.0', 'monthly', 'Radiothérapie interne vectorisée (RIV) : calculateur et informations patient'],
    '/calculateur' => ['index.html', '1.0', 'monthly'],
    '/patient' => ['', '0.9', 'monthly', 'Informations pour les patients et leurs proches'],
    '/patient/comprendre-les-consignes' => ['patient.html', '0.9', 'monthly', 'Informations pour le patient et l\'entourage après une radiothérapie interne vectorisée (RIV)'],
    '/patient/video-consignes' => ['', '0.8', 'monthly', 'Après une radiothérapie interne : comprendre les consignes en vidéo'],
    '/legal' => ['mentions-legales.html', '0.3', 'yearly', 'Mentions légales, conditions d\'utilisation et données personnelles'],
];

const GENERALE = '/patient/comprendre-les-consignes';

// Adresse demandée => adresse publique de la page (ou null si ce n'est pas une page gérée ici).
function page_for_path(string $path): ?string
{
    if (preg_match('#^/([a-z]{2})/?$#', $path, $l) === 1 && isset(\Radiv\I18n\ALL[$l[1]]) && !in_array($l[1], \Radiv\I18n\PRINT_ONLY, true) && $l[1] !== 'fr') return '/calculateur';
    return match (rtrim($path, '/') === '' ? '/' : rtrim($path, '/')) {
        '/', '/index.html' => \Radiv\Accueil\ready() ? '/' : '/calculateur',
        '/calculateur' => '/calculateur',
        '/patient', '/patient.html' => '/patient',
        '/patient/comprendre-les-consignes' => '/patient/comprendre-les-consignes',
        '/patient/video-consignes' => '/patient/video-consignes',
        '/legal', '/mentions-legales.html' => '/legal',
        default => null,
    };
}

function esc(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

// Page complète : fichier HTML + balises dépendant de l'adresse du site. null si le fichier est introuvable.
function render(string $publicPath, string $lang = 'fr'): ?string
{
    $name = PAGES[$publicPath][0] ?? '';
    if ($name !== '') {
        $file = rtrim(Config\web_root(), '/') . '/' . $name;
        $html = is_file($file) ? @file_get_contents($file) : false;
    } else {
        $html = match ($publicPath) {
            '/' => \Radiv\Accueil\home_html(),
            '/patient/video-consignes' => \Radiv\Accueil\video_html(),
            default => \Radiv\Accueil\patient_html(),
        };
    }
    if (!is_string($html) || $html === '') return null;
    // Ici le site est en service (en maintenance, app.php répond avant d'arriver ici) : le « portail » de maintenance de l'accueil
    // (avis + style qui masque la page, levé par un script) est retiré, pour que les robots sans JavaScript lisent le vrai contenu.
    $html = (string) preg_replace('#<!--MAINTENANCE-GATE-->.*?<!--/MAINTENANCE-GATE-->#s', '', $html);
    if (str_contains($html, '<!--FICHES-->')) $html = str_replace('<!--FICHES-->', \Radiv\Fiches\others_html('comprendre-les-consignes'), $html);
    // Fiche générale : série d'illustrations tirée au sort une fois pour toute la page à chaque ouverture.
    if ($publicPath === GENERALE) $html = \Radiv\Fiches\with_serie($html, \Radiv\Fiches\draw_serie($html));
    $html = str_replace('href="/calculateur"', 'href="' . \Radiv\Accueil\calc_path() . '"', $html);
    // Calculateur : langue demandée (textes traduits, sélecteur de drapeaux) ; les autres pages restent en français.
    if ($publicPath === '/calculateur') $html = \Radiv\I18n\render_home($html, $lang);
    $site = Config\site_public_url();
    if ($site === '' || preg_match('#^https?://[^/\s]+$#', $site) !== 1) return $html;
    $name = Config\site_name();
    $url = $site . ($publicPath === '/calculateur' ? \Radiv\I18n\home_path($lang) : $publicPath);
    $image = $site . '/og-image.png';

    $head = '<link rel="canonical" href="' . esc($url) . '" />' . "\n"
        . '  <meta property="og:url" content="' . esc($url) . '" />' . "\n"
        . '  <meta property="og:site_name" content="' . esc($name) . '" />' . "\n"
        . '  <meta property="og:image" content="' . esc($image) . '" />' . "\n"
        . '  <meta property="og:image:width" content="1200" />' . "\n"
        . '  <meta property="og:image:height" content="630" />' . "\n"
        . '  <meta name="twitter:image" content="' . esc($image) . '" />' . "\n"
        . ($publicPath === '/calculateur' ? alternates($site) : '')
        . '  <script type="application/ld+json">' . json_ld($publicPath, $site, $url, $name, $lang) . '</script>';
    $html = str_replace('<!--SEO-HEAD-->', $head, $html, $n);
    // Lien vers l'outil en ligne de la SFMN : adresse de SFMN_CALCULATOR_URL (celle du fichier HTML sert de repli)
    $tool = Config\sfmn_tool_url();
    if ($tool !== '') {
        $html = (string) preg_replace_callback('/(data-sfmn-link href=")[^"]*(")/', static fn (array $m): string => $m[1] . esc($tool) . $m[2], $html);
    }
    // Le navigateur garde app.js en cache (jusqu'à une heure) : la version dans l'adresse change dès que le fichier change.
    $app = rtrim(Config\web_root(), '/') . '/app.js';
    if (is_file($app)) $html = preg_replace('#(<script src="app\.js)(?:\?v=[0-9A-Za-z]*)?(")#', '$1?v=' . dechex((int) filemtime($app)) . '$2', $html) ?? $html;
    return $html;
}

// Fiche publiée (statut « published » dans fiches_data.php) demandée à /patient/<slug>, sinon null : un brouillon n'est jamais servi.
function fiche_for_path(string $path): ?array
{
    if (preg_match('#^/patient/([a-z0-9-]{1,60})/?$#', $path, $m) !== 1) return null;
    $fiche = \Radiv\Fiches\get($m[1]);
    return ($fiche !== null && \Radiv\Fiches\published($fiche)) ? $fiche : null;
}

// Page d'une fiche publiée : HTML de fiches.php complété des balises propres à l'adresse du site (canonique, Open Graph, données structurées).
function render_fiche(array $fiche): string
{
    $html = \Radiv\Fiches\page_html($fiche, false);
    $site = Config\site_public_url();
    if ($site === '' || preg_match('#^https?://[^/\s]+$#', $site) !== 1) return $html;
    $url = $site . '/patient/' . $fiche['slug'];
    $updated = \Radiv\Fiches\updated($fiche);
    $images = array_map(static fn (string $img): string => $site . $img, \Radiv\Fiches\images($fiche));
    $image = $site . '/og-image.png'; // image de partage commune à tout le site (1200 × 630)
    $name = Config\site_name();
    $graph = [
        ['@type' => 'MedicalWebPage', '@id' => $url . '#page', 'url' => $url, 'name' => (string) $fiche['h1'], 'description' => (string) $fiche['description'], 'inLanguage' => 'fr',
         'isPartOf' => ['@type' => 'WebSite', '@id' => $site . '/#website', 'url' => $site . '/', 'name' => $name],
         'author' => \Radiv\Fiches\AUTHOR, 'publisher' => \Radiv\Fiches\AUTHOR] + ($updated !== '' ? ['dateModified' => $updated, 'lastReviewed' => $updated] : [])
         + ['about' => ['@type' => 'MedicalCondition', 'name' => (string) $fiche['tile'][0]], 'audience' => ['@type' => 'MedicalAudience', 'audienceType' => 'Patient'], 'breadcrumb' => ['@id' => $url . '#fil']]
         + ($images ? ['image' => $images] : []),
        breadcrumb($site, $url, (string) $fiche['tile'][0]),
    ];
    if (!empty($fiche['faq'])) {
        $graph[] = ['@type' => 'FAQPage', 'mainEntity' => array_map(static fn (array $qa): array => [
            '@type' => 'Question', 'name' => (string) $qa['q'], 'acceptedAnswer' => ['@type' => 'Answer', 'text' => strip_tags((string) $qa['a'])],
        ], $fiche['faq'])];
    }
    $head = '<link rel="canonical" href="' . esc($url) . '" />' . "\n"
        . '<meta property="og:type" content="article" />' . "\n"
        . '<meta property="og:locale" content="fr_FR" />' . "\n"
        . '<meta property="og:image" content="' . esc($image) . '" />' . "\n"
        . '<meta property="og:image:width" content="1200" />' . "\n"
        . '<meta property="og:image:height" content="630" />' . "\n"
        . '<meta name="twitter:card" content="summary_large_image" />' . "\n"
        . '<meta property="og:url" content="' . esc($url) . '" />' . "\n"
        . '<meta property="og:site_name" content="' . esc($name) . '" />' . "\n"
        . '<meta property="og:title" content="' . esc((string) $fiche['title']) . '" />' . "\n"
        . '<meta property="og:description" content="' . esc((string) $fiche['description']) . '" />' . "\n"
        . '<script type="application/ld+json">' . json_encode(['@context' => 'https://schema.org', '@graph' => $graph], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>' . "\n";
    return str_replace('</head>', $head . '</head>', $html);
}

// Fil d'Ariane : Accueil > Informations patients > page.
function breadcrumb(string $site, string $url, string $name): array
{
    $items = [[$site . '/', 'Accueil'], [$site . '/patient', 'Informations patients'], [$url, $name]];
    return ['@type' => 'BreadcrumbList', '@id' => $url . '#fil', 'itemListElement' => array_map(
        static fn (int $i, array $it): array => ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $it[1], 'item' => $it[0]], array_keys($items), $items)];
}

// Liens « hreflang » entre les versions du calculateur (langues actives du calculateur) ; rien tant que seul le français est actif.
function alternates(string $site): string
{
    $langs = \Radiv\I18n\enabled('site');
    if (count($langs) < 2) return '';
    $out = '';
    foreach ($langs as $code) $out .= '  <link rel="alternate" hreflang="' . $code . '" href="' . esc($site . \Radiv\I18n\home_path($code)) . '" />' . "\n";
    return $out . '  <link rel="alternate" hreflang="x-default" href="' . esc($site . \Radiv\I18n\home_path('fr')) . '" />' . "\n";
}

function json_ld(string $publicPath, string $site, string $url, string $name, string $lang = 'fr'): string
{
    $modified = Updater\installed_date();
    $publisher = ['@id' => $site . '/#publisher', 'url' => $site . '/'] + \Radiv\Fiches\AUTHOR;
    $graph = [
        ['@type' => 'WebSite', '@id' => $site . '/#website', 'url' => $site . '/', 'name' => $name, 'inLanguage' => $lang, 'publisher' => ['@id' => $site . '/#publisher']],
        $publisher,
    ];
    if ($publicPath === '/calculateur') {
        $graph[] = array_filter([
            '@type' => 'WebApplication', '@id' => $site . '/#calculateur', 'url' => $url,
            'name' => $lang === 'fr' ? 'Calculateur des durées de restriction de contact après radiothérapie interne vectorisée (RIV)' : \Radiv\I18n\text('h1', $lang),
            'description' => $lang === 'fr' ? 'Calcul des durées de restriction de contact (conjoint, enfants, collègues, transports) après un traitement par radiothérapie interne vectorisée : iode-131, PSMA-177Lu, radium-223, lutétium-177, microsphères.' : \Radiv\I18n\text('seo.description', $lang),
            'applicationCategory' => 'HealthApplication', 'operatingSystem' => 'Tous (navigateur web)', 'inLanguage' => $lang,
            'isAccessibleForFree' => true, 'offers' => ['@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'EUR'],
            'isPartOf' => ['@id' => $site . '/#website'], 'publisher' => ['@id' => $site . '/#publisher'],
            'dateModified' => $modified !== '' ? $modified : null,
        ], static fn ($v) => $v !== null);
    } else {
        $graph[] = array_filter([
            '@type' => 'WebPage', '@id' => $url . '#page', 'url' => $url, 'name' => PAGES[$publicPath][3] ?? 'Mentions légales, conditions d\'utilisation et données personnelles',
            'inLanguage' => 'fr', 'isPartOf' => ['@id' => $site . '/#website'], 'dateModified' => $modified !== '' ? $modified : null,
        ], static fn ($v) => $v !== null);
        if ($publicPath === '/patient/comprendre-les-consignes') $graph[] = breadcrumb($site, $url, 'Comprendre les consignes');
        if ($publicPath === '/patient/video-consignes') {
            [$min, $sec] = \Radiv\Accueil\VIDEO_DUREE;
            $graph[] = breadcrumb($site, $url, 'Vidéo : comprendre les consignes');
            $graph[] = ['@type' => 'VideoObject', '@id' => $url . '#video', 'name' => \Radiv\Accueil\VIDEO_TITRE, 'description' => \Radiv\Accueil\VIDEO_RESUME,
                'thumbnailUrl' => $site . \Radiv\Accueil\VIDEO_IMAGE, 'contentUrl' => $site . \Radiv\Accueil\VIDEO, 'uploadDate' => \Radiv\Accueil\VIDEO_DATE . 'T12:00:00+01:00',
                'duration' => 'PT' . $min . 'M' . $sec . 'S', 'inLanguage' => 'fr', 'transcript' => implode(' ', \Radiv\Accueil\VIDEO_TEXTE), 'publisher' => ['@id' => $site . '/#publisher']];
        }
    }
    return (string) json_encode(['@context' => 'https://schema.org', '@graph' => $graph], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
}

// sitemap.xml : une entrée par page indexable, avec la date de dernière modification du fichier.
function sitemap(): ?string
{
    $site = Config\site_public_url();
    if ($site === '' || preg_match('#^https?://[^/\s]+$#', $site) !== 1) return null;
    $out = '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">' . "\n";
    $langs = \Radiv\I18n\enabled('site');
    foreach (PAGES as $path => [$file, $priority, $freq]) {
        $full = $file === '' ? __DIR__ . '/accueil.php' : rtrim(Config\web_root(), '/') . '/' . $file;
        if (!is_file($full) || ($path === '/' && !\Radiv\Accueil\ready())) continue;
        // Fiche générale : les séries d'illustrations affichées (la page n'en montre qu'une à la fois).
        $images = '';
        if ($path === GENERALE) {
            $html = (string) @file_get_contents($full);
            foreach (\Radiv\Fiches\SERIES as $serie => [, $weight]) {
                if ($weight === 0) continue;
                foreach (\Radiv\Fiches\serie_images($html, $serie) as $img) $images .= '    <image:image><image:loc>' . esc($site . $img) . '</image:loc></image:image>' . "\n";
            }
        }
        // Le calculateur existe dans chaque langue active du calculateur, avec les liens « hreflang » vers les autres versions.
        foreach ($path === '/calculateur' ? $langs : ['fr'] as $code) {
            $alt = '';
            if ($path === '/calculateur' && count($langs) > 1) {
                foreach ($langs as $other) $alt .= '    <xhtml:link rel="alternate" hreflang="' . $other . '" href="' . esc($site . \Radiv\I18n\home_path($other)) . '"/>' . "\n";
            }
            $out .= '  <url>' . "\n" . '    <loc>' . esc($site . ($path === '/calculateur' ? \Radiv\I18n\home_path($code) : $path)) . '</loc>' . "\n" . $alt
                . '    <lastmod>' . gmdate('Y-m-d', (int) filemtime($full)) . '</lastmod>' . "\n"
                . '    <changefreq>' . $freq . '</changefreq>' . "\n" . '    <priority>' . $priority . '</priority>' . "\n" . $images . '  </url>' . "\n";
        }
    }
    foreach (\Radiv\Fiches\published_list() as $fiche) {
        $images = implode('', array_map(static fn (string $img): string => '    <image:image><image:loc>' . esc($site . $img) . '</image:loc></image:image>' . "\n", \Radiv\Fiches\images($fiche)));
        $out .= '  <url>' . "\n" . '    <loc>' . esc($site . '/patient/' . $fiche['slug']) . '</loc>' . "\n"
            . (\Radiv\Fiches\updated($fiche) !== '' ? '    <lastmod>' . \Radiv\Fiches\updated($fiche) . '</lastmod>' . "\n" : '')
            . '    <changefreq>monthly</changefreq>' . "\n" . '    <priority>0.9</priority>' . "\n" . $images . '  </url>' . "\n";
    }
    return $out . '</urlset>' . "\n";
}

// Envoie une réponse mise en cache côté navigateur (ETag, 304). $body null = rien à servir (la requête continue vers le 404 général).
function send(string $contentType, ?string $body, bool $headOnly, string $cache = 'public, max-age=300'): bool
{
    if ($body === null) return false;
    $etag = '"' . substr(sha1($body), 0, 24) . '"';
    // Page web (et non réponse d'API) : ni en-têtes CORS ni politique de l'API ; les en-têtes de sécurité des pages viennent du .htaccess
    foreach (['Access-Control-Allow-Origin', 'Access-Control-Allow-Headers', 'Access-Control-Allow-Methods', 'Referrer-Policy', 'Strict-Transport-Security'] as $h) header_remove($h);
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Content-Type: ' . $contentType);
    header('Cache-Control: ' . $cache);
    header('Vary: Accept-Encoding');
    header('ETag: ' . $etag);
    if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) {
        http_response_code(304);
        return true;
    }
    http_response_code(200);
    header('Content-Length: ' . strlen($body));
    if (!$headOnly) echo $body;
    return true;
}

// Compte l'affichage d'une page envoyée (totaux anonymes, voir pageviews.php).
function counted(string $page, string $method, bool $sent): bool
{
    if ($sent && $method === 'GET') \Radiv\PageViews\record($page);
    return $sent;
}

// Point d'entrée de app.php : true si la requête a été traitée.
function handle(string $method, string $path): bool
{
    if ($method !== 'GET' && $method !== 'HEAD') return false;
    try {
        if ($path === '/sitemap.xml') return send('application/xml; charset=utf-8', sitemap(), $method === 'HEAD');
        // Ancienne adresse /informations (devenue /patient) : redirection permanente, fiches comprises.
        if (preg_match('#^/informations(?:\.html)?(/[a-z0-9/-]*)?$#', $path, $old) === 1) {
            http_response_code(301);
            header('Location: /patient' . ($old[1] ?? ''));
            header('Cache-Control: public, max-age=3600');
            return true;
        }
        // Anciens liens vers le calculateur (/?isotope=…) et barre oblique finale (adresses relatives de la page) : redirection, paramètres gardés.
        if ($path === '/calculateur/' || (($path === '/' || $path === '/index.html') && isset($_GET['isotope']) && \Radiv\Accueil\ready())) {
            $query = (string) ($_SERVER['QUERY_STRING'] ?? '');
            http_response_code(301);
            header('Location: /calculateur' . ($query !== '' ? '?' . $query : ''));
            header('Cache-Control: public, max-age=3600');
            return true;
        }
        // Calculateur dans une autre langue (/en/, /de/) : seulement si la langue est active pour le calculateur, sinon 404 comme une adresse inconnue.
        if (preg_match('#^/([a-z]{2})/?$#', $path, $l) === 1 && $l[1] !== 'fr' && isset(\Radiv\I18n\ALL[$l[1]]) && !in_array($l[1], \Radiv\I18n\PRINT_ONLY, true)) {
            return \Radiv\I18n\site_enabled($l[1]) && counted('/calculateur', $method, send('text/html; charset=utf-8', render('/calculateur', $l[1]), $method === 'HEAD'));
        }
        $fiche = fiche_for_path($path);
        if ($fiche !== null) return counted('/patient/' . $fiche['slug'], $method, send('text/html; charset=utf-8', render_fiche($fiche), $method === 'HEAD'));
        $page = page_for_path($path);
        if ($page === null) return false;
        // Fiche générale : redemandée à chaque ouverture, sinon le navigateur garderait la même série d'illustrations.
        return counted($page, $method, send('text/html; charset=utf-8', render($page), $method === 'HEAD', $page === GENERALE ? 'private, no-cache' : 'public, max-age=300'));
    } catch (\Throwable $e) {
        error_log('[SEO] ' . get_class($e) . ': ' . $e->getMessage());
        return false;
    }
}
