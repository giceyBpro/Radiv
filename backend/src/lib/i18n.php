<?php
// Langues du site : le français est la langue de référence (le moteur de calcul, les pages et l'API en français ne changent pas) ; les autres langues
// traduisent le calculateur (pages /en/, /de/...), la page imprimable et les libellés renvoyés par l'API quand l'appelant passe « lang ».
// Les textes viennent de i18n_data.php (généré depuis le classeur de traductions, voir tests/i18n-from-xlsx.py). Les codes et noms de paramètres
// de l'API ne sont jamais traduits. Chaque langue s'active séparément pour le calculateur (« site ») et pour la page imprimable (« print »)
// depuis /auth (carte « Langues » de l'onglet Site), état mémorisé dans data/var/languages.json.
declare(strict_types=1);

namespace Radiv\I18n;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;
use Radiv\I18nData;

// code => [nom dans sa propre langue, locale Open Graph, sens d'écriture, locale d'affichage des nombres et dates]
const ALL = [
    'fr' => ['Français', 'fr_FR', 'ltr', 'fr-FR'],
    'en' => ['English', 'en_GB', 'ltr', 'en-GB'],
    'de' => ['Deutsch', 'de_DE', 'ltr', 'de-DE'],
    'es' => ['Español', 'es_ES', 'ltr', 'es-ES'],
    'it' => ['Italiano', 'it_IT', 'ltr', 'it-IT'],
    'pt' => ['Português', 'pt_PT', 'ltr', 'pt-PT'],
    'ro' => ['Română', 'ro_RO', 'ltr', 'ro-RO'],
    'tr' => ['Türkçe', 'tr_TR', 'ltr', 'tr-TR'],
    'ar' => ['العربية', 'ar_AR', 'rtl', 'ar-u-nu-latn'],
];
// Langues proposées seulement pour la page imprimable (pas de pages /xx/, pas de drapeaux, pas de plan du site) : textes limités à « print. », aux
// situations, traitements et messages ; relecture par un locuteur natif nécessaire avant activation.
const PRINT_ONLY = ['es', 'it', 'pt', 'ro', 'tr', 'ar'];
// Nom de chaque langue dans la langue du site (info-bulle des boutons de langue d'impression).
const NAMES = [
    'fr' => ['fr' => 'Français', 'en' => 'Anglais', 'de' => 'Allemand', 'es' => 'Espagnol', 'it' => 'Italien', 'pt' => 'Portugais', 'ro' => 'Roumain', 'tr' => 'Turc', 'ar' => 'Arabe'],
    'en' => ['fr' => 'French', 'en' => 'English', 'de' => 'German', 'es' => 'Spanish', 'it' => 'Italian', 'pt' => 'Portuguese', 'ro' => 'Romanian', 'tr' => 'Turkish', 'ar' => 'Arabic'],
    'de' => ['fr' => 'Französisch', 'en' => 'Englisch', 'de' => 'Deutsch', 'es' => 'Spanisch', 'it' => 'Italienisch', 'pt' => 'Portugiesisch', 'ro' => 'Rumänisch', 'tr' => 'Türkisch', 'ar' => 'Arabisch'],
];
const SCOPES = ['site', 'print'];
// Familles de textes qui ne servent pas au navigateur du calculateur (restent côté serveur) : pas injectées dans la page.
const SERVER_ONLY = ['iso.', 'eng.', 'scenarios.', 'fields.', 'api.'];
// Textes de la page imprimable : envoyés seulement à elle (GET /api/i18n), pas au calculateur.
const PRINT_PREFIX = 'print.';

function file(): string { return Config\var_dir() . '/languages.json'; }

// ['en' => ['site' => bool, 'print' => bool], ...] pour chaque langue autre que le français (toujours active). Absent = tout désactivé.
function settings(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $raw = @file_get_contents(file());
    $data = $raw === false ? null : json_decode($raw, true);
    $out = [];
    foreach (ALL as $code => $_) {
        if ($code === 'fr') continue;
        $has = in_array($code, PRINT_ONLY, true) ? 'print.title' : 'seo.title'; // texte témoin : la langue a ses traductions
        foreach (SCOPES as $scope) {
            $out[$code][$scope] = is_array($data) && ($data[$code][$scope] ?? false) === true && isset(I18nData\TEXTS[$has][$code])
                && !($scope === 'site' && in_array($code, PRINT_ONLY, true));
        }
    }
    return $cache = $out;
}

// Enregistre l'état complet (['en' => ['site' => bool, 'print' => bool], ...]) ; un fichier absent vaut « tout désactivé ».
function save(array $wanted): bool
{
    $data = [];
    foreach (settings() as $code => $scopes) {
        foreach (SCOPES as $scope) $data[$code][$scope] = ($wanted[$code][$scope] ?? false) === true;
    }
    Config\ensure_private_dir(dirname(file()));
    $ok = file_put_contents(file(), json_encode($data, JSON_UNESCAPED_UNICODE), LOCK_EX) !== false;
    return $ok;
}

// Langues actives pour un usage ('site' : pages du calculateur ; 'print' : page imprimable), le français en premier.
function enabled(string $scope): array
{
    $out = ['fr'];
    foreach (settings() as $code => $scopes) if (!empty($scopes[$scope])) $out[] = $code;
    return $out;
}

// Code de langue reconnu ET actif (pour le calculateur ou la page imprimable), sinon null : une langue désactivée est ignorée comme une inconnue.
function requested(mixed $value): ?string
{
    if (!is_string($value)) return null;
    $code = strtolower(trim($value));
    return in_array($code, array_unique(array_merge(enabled('site'), enabled('print'))), true) ? $code : null;
}

function site_enabled(string $code): bool { return in_array($code, enabled('site'), true); }

function dir_of(string $lang): string { return ALL[$lang][2] ?? 'ltr'; }

function text(string $key, string $lang): string
{
    $row = I18nData\TEXTS[$key] ?? null;
    if ($row === null) return $key;
    return $row[$lang] ?? $row['fr'];
}

// Message d'erreur de l'API dans la langue demandée par la requête en cours (?lang=...).
function msg(string $key): string
{
    return text($key, requested($_GET['lang'] ?? null) ?? 'fr');
}

// Nombre écrit à la française (« 0,3 ») dans la langue demandée (« 0.3 » en anglais).
function number(string $frNumber, string $lang): string
{
    return $lang === 'en' ? str_replace(',', '.', $frNumber) : $frNumber;
}

function norm(string $text): string
{
    return trim((string) preg_replace('/\s+/u', ' ', html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8')));
}

// Français normalisé => traduction, pour les textes d'une famille de clés (voir SERVER_ONLY pour celles exclues).
function map_for(string $lang, bool $print = false): array
{
    $map = [];
    foreach (I18nData\TEXTS as $key => $row) {
        if (is_server_only($key) || (str_starts_with($key, PRINT_PREFIX) && !$print)) continue;
        if (isset($row[$lang]) && !isset($map[norm($row['fr'])])) $map[norm($row['fr'])] = $row[$lang];
    }
    return $map;
}

function is_server_only(string $key): bool
{
    foreach (SERVER_ONLY as $prefix) if (str_starts_with($key, $prefix)) return true;
    return false;
}

// Textes (clé => traduction) transmis à app.js, ou à la page imprimable avec 'print.' en plus.
function texts_for(string $lang, bool $print = false): array
{
    $out = [];
    foreach (I18nData\TEXTS as $key => $row) {
        if (!isset($row[$lang])) continue;
        if (!is_server_only($key) && ($print || !str_starts_with($key, PRINT_PREFIX))) $out[$key] = $row[$lang];
    }
    return $out;
}

// ---- Page HTML --------------------------------------------------------------------------------------------------------------------

// Traduit les textes visibles d'une page HTML du site (nœuds de texte et attributs placeholder, title, aria-label, alt, content) en cherchant
// leur texte français exact dans les textes traduits : aucune modification des pages françaises n'est nécessaire.
function translate_html(string $html, string $lang): string
{
    $map = map_for($lang);
    $tr = static function (string $raw) use ($map): ?string {
        $n = norm($raw);
        return $n !== '' ? ($map[$n] ?? null) : null;
    };
    $parts = preg_split('#(<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->)#is', $html, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [$html];
    foreach ($parts as $i => $part) {
        if ($i % 2 === 1) continue; // script, style, commentaire : inchangés
        $part = (string) preg_replace_callback('#>([^<>]+)<#u', static function (array $m) use ($tr): string {
            $t = $tr($m[1]);
            if ($t === null) return $m[0];
            preg_match('/^(\s*).*?(\s*)$/su', $m[1], $ws);
            return '>' . ($ws[1] ?? '') . htmlspecialchars($t, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . ($ws[2] ?? '') . '<';
        }, $part);
        $parts[$i] = (string) preg_replace_callback('#(\s(?:placeholder|title|aria-label|alt|content)=")([^"]*)(")#u', static function (array $m) use ($tr): string {
            $t = $tr($m[2]);
            return $t === null ? $m[0] : $m[1] . htmlspecialchars($t, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . $m[3];
        }, $part);
    }
    return implode('', $parts);
}

function flag_svg(string $code): string
{
    $svg = static fn (string $body): string => '<svg class="flag" viewBox="0 0 30 20" width="24" height="16" aria-hidden="true" focusable="false">' . $body . '</svg>';
    return match ($code) {
        'fr' => $svg('<rect width="10" height="20" fill="#1f3f9f"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#d9293b"/>'),
        'en' => $svg('<rect width="30" height="20" fill="#1f2f7a"/><path d="M0 0L30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0L30 20M30 0L0 20" stroke="#c8102e" stroke-width="1.6"/><path d="M15 0V20M0 10H30" stroke="#fff" stroke-width="6"/><path d="M15 0V20M0 10H30" stroke="#c8102e" stroke-width="3.4"/>'),
        'de' => $svg('<rect width="30" height="7" fill="#111"/><rect y="7" width="30" height="6.5" fill="#d00"/><rect y="13.5" width="30" height="6.5" fill="#ffce00"/>'),
        'es' => $svg('<rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/>'),
        'it' => $svg('<rect width="10" height="20" fill="#009246"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#ce2b37"/>'),
        'pt' => $svg('<rect width="30" height="20" fill="#ff0000"/><rect width="12" height="20" fill="#006600"/><circle cx="12" cy="10" r="3.6" fill="#ffcc00"/><circle cx="12" cy="10" r="2.2" fill="#fff" stroke="#c00" stroke-width="0.7"/>'),
        'ro' => $svg('<rect width="10" height="20" fill="#002b7f"/><rect x="10" width="10" height="20" fill="#fcd116"/><rect x="20" width="10" height="20" fill="#ce1126"/>'),
        'tr' => $svg('<rect width="30" height="20" fill="#e30a17"/><circle cx="11" cy="10" r="5" fill="#fff"/><circle cx="12.4" cy="10" r="4" fill="#e30a17"/><polygon points="17.20,7.50 17.79,9.19 19.58,9.23 18.15,10.31 18.67,12.02 17.20,11.00 15.73,12.02 16.25,10.31 14.82,9.23 16.61,9.19" fill="#fff"/>'),
        // Pas de drapeau pour l'arabe (langue de plusieurs pays) : pastille neutre avec la lettre « ع ».
        'ar' => $svg('<rect width="30" height="20" rx="2" fill="#0b6b4f"/><text x="15" y="15.5" text-anchor="middle" font-size="14" font-weight="700" fill="#fff" font-family="Arial, sans-serif">ع</text>'),
        default => '',
    };
}

// Adresse publique de la page d'accueil dans une langue.
// Adresse du calculateur dans une langue.
function home_path(string $lang): string { return $lang === 'fr' ? \Radiv\Accueil\calc_path() : '/' . $lang . '/'; }

// Sélecteur de langue (drapeaux, en haut à droite) : vide quand une seule langue est active.
function switcher_html(string $current): string
{
    $langs = enabled('site');
    if (count($langs) < 2) return '';
    $items = '';
    foreach ($langs as $code) {
        $name = htmlspecialchars(ALL[$code][0], ENT_QUOTES, 'UTF-8');
        $items .= '<a href="' . home_path($code) . '" hreflang="' . $code . '" lang="' . $code . '" title="' . $name . '" aria-label="' . $name . '" data-lang-link' . ($code === $current ? ' aria-current="true"' : '') . '>'
            . flag_svg($code) . '<span>' . strtoupper($code) . '</span></a>';
    }
    return '<nav class="lang-switch no-print" aria-label="' . htmlspecialchars(text('lang.aria', $current), ENT_QUOTES, 'UTF-8') . '">' . $items . '</nav>';
}

// Page d'accueil complète dans une langue (HTML déjà débarrassé du portail de maintenance), sans les balises dépendant de l'adresse du site.
function render_home(string $html, string $lang): string
{
    if ($lang !== 'fr') {
        $html = translate_html($html, $lang);
        $html = str_replace('<html lang="fr">', '<html lang="' . $lang . '"' . (dir_of($lang) === 'rtl' ? ' dir="rtl"' : '') . '>', $html);
        $html = str_replace('content="fr_FR"', 'content="' . ALL[$lang][1] . '"', $html);
        // Adresses relatives de la page (feuille de style, config.js, app.js) : la page n'est plus à la racine.
        $html = (string) preg_replace('#(\s(?:href|src)=")(vendor/|config\.js|app\.js)#', '$1/$2', $html);
        $json = json_encode(texts_for($lang), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
        $tag = '<script src="/config.js"></script>';
        $pos = strpos($html, $tag);
        if ($pos !== false) $html = substr_replace($html, '<script>window.RADIV_I18N=' . $json . ';</script>' . "\n  ", $pos, 0);
    }
    return str_replace('<!--LANG-SWITCH-->', switcher_html($lang), $html);
}

// ---- Résultats de l'API ------------------------------------------------------------------------------------------------------------

// « Exposition : 8 h à 0,3 m (nuit) + 3 h à 1 m · limite de dose : 15 mSv » (et ses variantes) dans une autre langue ; texte inchangé s'il n'a pas cette forme.
function localize_condition(string $fr, string $lang): string
{
    if ($lang === 'fr' || $fr === '-' || $fr === '') return $fr;
    $tpl = text('scn.cond.std', $lang);
    if (preg_match('/^(.*?)\{h1\}(.*?)\{d1\}(.*?)\{h2\}(.*?)\{limit\}(.*)$/su', $tpl, $t) !== 1) return $fr;
    [$lead, $hs, $ds, $hs2, $tail] = [$t[1], $t[2], $t[3], $t[4], $t[5]];
    // « m + » : l'unité de distance (avec les mots qui la suivent, ex. « m mesafede » en turc) puis le séparateur « + » ; « h à 1 m · limite de dose : » répète l'unité.
    if (preg_match('/^(.*?)(\s*\+\s*[\x{2066}-\x{2069}]*)$/su', $ds, $u) !== 1 || !str_starts_with($hs2, $hs . '1' . $u[1])) return $fr;
    [$unit, $sep] = [$u[1], $u[2]];
    $between = substr($hs2, strlen($hs . '1' . $unit));
    if (preg_match('/^Exposition : (.+) · limite de dose : ([0-9.,]+) mSv(.*)$/su', $fr, $m) !== 1) return $fr;
    $parts = [];
    foreach (explode(' + ', $m[1]) as $part) {
        if (preg_match('/^([0-9.,]+) h à ([0-9.,]+) m(?: \((.+)\))?$/su', $part, $p) !== 1) return $fr;
        $note = ($p[3] ?? '') === 'nuit' ? ' ' . text('scn.cond.night', $lang) : (($p[3] ?? '') !== '' ? ' (' . $p[3] . ')' : '');
        $parts[] = number($p[1], $lang) . $hs . number($p[2], $lang) . $unit . $note;
    }
    $suffix = $m[3];
    $note2 = '';
    if (preg_match('/^ \(par cure, non cumulée\)$/u', $suffix) === 1) $note2 = ' ' . text('scn.cond.cure', $lang);
    elseif (preg_match('/^ \(répartie sur (\d+) cures\)$/u', $suffix, $s) === 1) $note2 = ' ' . str_replace('{n}', $s[1], text('scn.cond.shared', $lang));
    elseif ($suffix !== '') return $fr;
    return $lead . implode($sep, $parts) . $between . number($m[2], $lang) . $tail . $note2;
}

// Modèles de messages du moteur (clés « eng.* ») : expression régulière construite d'après le texte français, les plus précis d'abord.
function message_patterns(): array
{
    static $patterns = null;
    if ($patterns !== null) return $patterns;
    $list = [];
    foreach (I18nData\TEXTS as $key => $row) {
        if (!str_starts_with($key, 'eng.') || $key === 'eng.fix_hint' || $key === 'eng.maint_api') continue;
        $names = [];
        $quoted = preg_split('/\{(\w+)\}/u', $row['fr'], -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];
        $re = '';
        $literal = 0;
        foreach ($quoted as $i => $piece) {
            if ($i % 2 === 0) { $re .= preg_quote($piece, '/'); $literal += strlen($piece); }
            else { $re .= '(?P<' . $piece . '>.+?)'; $names[] = $piece; }
        }
        $list[] = ['key' => $key, 'literal' => $literal, 're' => '/^' . $re . '$/su'];
    }
    usort($list, static fn (array $a, array $b): int => $b['literal'] <=> $a['literal']);
    return $patterns = $list;
}

function localize_message(string $fr, string $lang): string
{
    if ($lang === 'fr' || $fr === '') return $fr;
    foreach (message_patterns() as $p) {
        if (preg_match($p['re'], $fr, $m) !== 1) continue;
        $out = text($p['key'], $lang);
        foreach ($m as $name => $value) if (is_string($name)) $out = str_replace('{' . $name . '}', $value, $out);
        return $out;
    }
    return $fr;
}

function iso_text(string $code, string $part, string $fr, string $lang): string
{
    $key = 'iso.' . $code . '.' . $part;
    return isset(I18nData\TEXTS[$key][$lang]) ? I18nData\TEXTS[$key][$lang] : $fr;
}

function localize_result(array $result, string $lang): array
{
    if ($lang === 'fr') return $result;
    if (isset($result['selected']) && is_array($result['selected'])) {
        $s = &$result['selected'];
        $code = (string) ($s['api_code'] ?? '');
        foreach (['label' => 'label', 'situation' => 'situation', 'remark' => 'remark', 'reference' => 'reference'] as $field => $part) {
            if (isset($s[$field]) && is_string($s[$field])) $s[$field] = iso_text($code, $part, $s[$field], $lang);
        }
        unset($s);
    }
    if (isset($result['rows']) && is_array($result['rows'])) {
        foreach ($result['rows'] as &$row) {
            $code = (string) ($row['audience_code'] ?? '');
            $key = $code === 'scenario_utilisateur' ? 'scn.user' : 'scenarios.' . $code . '.label';
            if (isset(I18nData\TEXTS[$key][$lang])) $row['label'] = I18nData\TEXTS[$key][$lang];
            if (isset($row['condition']) && is_string($row['condition'])) $row['condition'] = localize_condition($row['condition'], $lang);
        }
        unset($row);
    }
    if (isset($result['errors']) && is_array($result['errors'])) {
        $result['errors'] = array_map(static fn ($e) => is_string($e) ? localize_message($e, $lang) : $e, $result['errors']);
    }
    if (isset($result['error']) && is_array($result['error'])) {
        foreach (['message', 'reason'] as $field) {
            if (isset($result['error'][$field]) && is_string($result['error'][$field])) $result['error'][$field] = localize_message($result['error'][$field], $lang);
        }
        if (isset($result['error']['expected_payload']) && is_array($result['error']['expected_payload'])) {
            $hint = text('eng.fix_hint', $lang);
            array_walk_recursive($result['error']['expected_payload'], static function (&$v) use ($hint): void {
                if (is_string($v)) $v = str_replace(' (en %, ex. 15)', $hint, $v);
            });
        }
        if (isset($result['error']['message']) && $result['error']['message'] === 'Le site est en maintenance : l\'API est momentanément arrêtée. Réessayez plus tard.') {
            $result['error']['message'] = text('eng.maint_api', $lang);
        }
    }
    return $result;
}

// /api/config : isotopes, scénarios et champs du moteur dans la langue demandée (les codes restent ceux du moteur).
function localize_config(array $config, string $lang): array
{
    if ($lang === 'fr') return $config;
    foreach ($config['isotopes'] ?? [] as $i => $iso) {
        $code = (string) ($iso['api_code'] ?? '');
        foreach (['label', 'situation', 'remark', 'reference'] as $part) {
            if (isset($iso[$part]) && is_string($iso[$part])) $config['isotopes'][$i][$part] = iso_text($code, $part, $iso[$part], $lang);
        }
    }
    foreach ($config['scenarios'] ?? [] as $i => $sc) {
        $key = 'scenarios.' . (string) ($sc['audience_code'] ?? '') . '.label';
        if (isset(I18nData\TEXTS[$key][$lang])) $config['scenarios'][$i]['label'] = I18nData\TEXTS[$key][$lang];
        if (isset($sc['condition']) && is_string($sc['condition'])) $config['scenarios'][$i]['condition'] = localize_condition($sc['condition'], $lang);
    }
    foreach ($config['fields'] ?? [] as $i => $field) {
        $code = (string) ($field['code'] ?? '');
        foreach (['label', 'help'] as $part) {
            $key = 'fields.' . $code . '.' . $part;
            if (isset(I18nData\TEXTS[$key][$lang])) $config['fields'][$i][$part] = I18nData\TEXTS[$key][$lang];
        }
    }
    return $config;
}

// /api/public-config : intitulés d'isotopes et noms des champs propres au site dans la langue demandée.
function localize_public_config(array $config, string $lang): array
{
    if ($lang === 'fr') return $config;
    foreach ($config['isotope_labels'] ?? [] as $code => $label) {
        $config['isotope_labels'][$code] = iso_text((string) $code, 'display', (string) $label, $lang);
    }
    foreach ($config['field_labels'] ?? [] as $code => $label) {
        $key = 'fields.' . $code . ($code === 'patient_size_cm' ? '.site' : '.label');
        if (isset(I18nData\TEXTS[$key][$lang])) $config['field_labels'][$code] = I18nData\TEXTS[$key][$lang];
    }
    return $config;
}

// Langues proposées par le site (page d'accueil : « site » ; page imprimable : « print »), avec leur nom dans leur langue et leur sens d'écriture.
function public_list(string $lang = 'fr'): array
{
    $out = [];
    foreach (SCOPES as $scope) {
        // « label » : nom de la langue dans la langue du site (info-bulle) ; « flag » : drapeau en SVG (pastille neutre pour l'arabe).
        $out[$scope] = array_map(static fn (string $c): array => ['code' => $c, 'name' => ALL[$c][0], 'dir' => ALL[$c][2], 'label' => NAMES[$lang][$c] ?? ALL[$c][0], 'flag' => flag_svg($c)], enabled($scope));
    }
    return $out;
}

// Réponse de GET /api/i18n?lang=xx : textes de la page imprimable (et du calculateur) dans la langue demandée.
function dictionary(string $lang): array
{
    return ['ok' => true, 'lang' => $lang, 'dir' => dir_of($lang), 'locale' => ALL[$lang][3], 'texts' => texts_for($lang, true), 'map' => map_for($lang, true)];
}
