<?php
// Fiches d'information par radiopharmaceutique (grand public) : données dans fiches_data.php, rendu HTML ici. Tant qu'une fiche est au
// statut « draft », elle n'est visible que dans l'administration (/auth/fiches, aperçu avec ses points de relecture) : aucune route
// publique ne la sert. La publication (route /patient/<slug>, plan du site) viendra ensuite, avec le même rendu.
declare(strict_types=1);

namespace Radiv\Fiches;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;
use Radiv\Contact;

// Auteur des fiches et éditeur du site (voir les mentions légales).
const AUTHOR = ['@type' => 'Person', 'name' => 'Jean Cyril Bourre', 'honorificPrefix' => 'Dr', 'jobTitle' => 'Médecin nucléaire'];

// Illustrations des fiches (public/img/<nom>.webp, 1152 × 864) et leur texte alternatif.
const IMAGES = [
    'iode-131-hyperthyroidie-deroulement' => "Schéma du traitement d'une hyperthyroïdie : une gélule à avaler, un retour à la maison le plus souvent le jour même, puis un effet progressif. L'effet apparaît en plusieurs semaines, avec un suivi par prises de sang.",
    'iode-131-cancer-thyroide-role' => "Schéma : après l'opération, l'iode 131 se fixe sur les cellules thyroïdiennes restantes, à la base du cou. Il sert à détruire le tissu thyroïdien restant, diminuer le risque de récidive et faciliter la surveillance.",
    'iode-131-avant-traitement' => "Schéma des bons réflexes avant le traitement. À faire : signaler tous ses médicaments, signaler une grossesse, un désir de grossesse ou un allaitement, suivre le régime pauvre en iode si l'équipe le demande. À éviter : passer un examen avec produit de contraste iodé sans en parler à l'équipe, arrêter un médicament sans l'avis de l'équipe et, pendant le régime, manger du poisson, des fruits de mer et des algues. En cas de doute, demandez à votre équipe de médecine nucléaire.",
    'iode-131-hyperthyroidie-avant-traitement' => "Schéma des bons réflexes avant le traitement. À faire : signaler tous ses médicaments, signaler une grossesse, un désir de grossesse ou un allaitement, suivre le régime pauvre en iode si l'équipe le demande. À éviter : passer un examen avec produit de contraste iodé sans en parler à l'équipe, arrêter un médicament sans l'avis de l'équipe et, pendant le régime, manger du poisson, des fruits de mer et des algues. En cas de doute, demandez à votre équipe de médecine nucléaire.",
    'iode-131-gestes-maison' => "Schéma des bons gestes à la maison : garder ses distances, surtout avec les enfants et les femmes enceintes, dormir séparément, limiter les contacts prolongés, boire régulièrement, bien se laver les mains, ne pas partager ses couverts. Suivez la durée indiquée par votre équipe de médecine nucléaire.",
    'iode-131-hyperthyroidie-gestes-maison' => "Schéma des bons gestes à la maison : garder ses distances, surtout avec les enfants et les femmes enceintes, dormir séparément, limiter les contacts prolongés, boire régulièrement, bien se laver les mains, ne pas partager ses couverts. Suivez la durée indiquée par votre équipe de médecine nucléaire.",
    'iode-131-chambre-protegee' => "Schéma du séjour en chambre protégée : le patient lit dans sa chambre, la soignante lui parle par interphone depuis le couloir. Une gélule à avaler, des visites limitées, une mesure avant la sortie. La sortie est possible quand le rayonnement a suffisamment diminué.",
    'lutetium-177-psma-mode-action' => "Schéma du mode d'action du lutétium 177 PSMA : le produit circule dans le sang, reconnaît les cellules du cancer, et son rayonnement agit sur place. Un examen d'imagerie vérifie d'abord que les lésions fixent le produit.",
    'lutetium-177-psma-deroulement' => "Schéma du traitement : des prises de sang avant et pendant le traitement, une administration dans une veine, un retour à la maison le jour même ou après une courte hospitalisation, une nouvelle administration environ toutes les 6 semaines. La tolérance et l'efficacité sont suivies pour adapter le traitement.",
    'lutetium-177-psma-dates-a-respecter' => "Schéma : votre traitement est préparé pour une date précise. Il est commandé à l'avance, spécialement pour vous ; sa radioactivité diminue en permanence ; il ne peut pas être conservé, même pour le lendemain. Respectez le planning établi avec l'équipe : être présent à tous les rendez-vous, faire les prises de sang et les examens aux dates demandées, prévenir l'équipe au plus tôt en cas d'empêchement.",
    'lutetium-177-psma-gestes-maison' => "Schéma des bons gestes à la maison : garder ses distances, surtout avec les enfants et les femmes enceintes, limiter les contacts prolongés, dormir séparément si l'équipe le demande, boire régulièrement, uriner assis et souvent, bien se laver les mains. Suivez la durée indiquée par votre équipe de médecine nucléaire.",
    'lutetium-177-psma-parler-equipe' => "Schéma : ce qu'il faut signaler à l'équipe : fuites urinaires ou protections, fatigue importante ou fièvre, aide d'une autre personne au quotidien, médicaments en cours, contraception et vie intime, travail et déplacements. En cas d'urgence ou d'hospitalisation, signalez votre traitement récent.",
];

// Date du texte d'une fiche (AAAA-MM-JJ), vide si absente ou invalide.
function updated(array $fiche): string
{
    $date = (string) ($fiche['updated'] ?? '');
    return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) === 1 && checkdate((int) $m[2], (int) $m[3], (int) $m[1]) ? $date : '';
}

// Ligne « Rédigé par… », avec la date du texte si elle est renseignée.
function author_html(array $fiche): string
{
    $out = 'Rédigé par le Dr ' . esc(AUTHOR['name']) . ', médecin nucléaire.';
    $date = updated($fiche);
    if ($date !== '') {
        [$y, $m, $d] = array_map('intval', explode('-', $date));
        $months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
        $out .= ' Dernière mise à jour : <time datetime="' . $date . '">' . ($d === 1 ? '1er' : $d) . ' ' . $months[$m - 1] . ' ' . $y . '</time>.';
    }
    return '<p class="small">' . $out . "</p>\n";
}

function all(): array
{
    static $cache = null;
    return $cache ??= (static function (): array {
        $data = require __DIR__ . '/fiches_data.php';
        return is_array($data) ? $data : [];
    })();
}

function get(string $slug): ?array
{
    if (preg_match('/^[a-z0-9-]{1,60}$/', $slug) !== 1) return null;
    foreach (all() as $fiche) if (($fiche['slug'] ?? '') === $slug) return $fiche;
    return null;
}

function published(array $fiche): bool { return ($fiche['status'] ?? 'draft') === 'published'; }

// Fiches publiées (les brouillons ne sont jamais exposés publiquement).
function published_list(): array
{
    return array_values(array_filter(all(), static fn (array $f): bool => published($f)));
}

// Adresses des illustrations d'une fiche.
function images(array $fiche): array
{
    $names = array_filter(array_column($fiche['blocks'], 'img'), static fn (string $n): bool => isset(IMAGES[$n]));
    return array_values(array_map(static fn (string $n): string => '/img/' . $n . '.webp', $names));
}

// Fiche générale : séries d'illustrations, une seule par page. Clé = fin du nom de fichier (public/img/<nom><clé>.webp ; '' = images de patient.html),
// valeur = [personne traitée, poids du tirage ; 0 = en réserve, non affichée]. Séries autres que '' : 1152 × 864.
const SERIES = ['' => ['homme', 0], '-serie-2' => ['femme', 0], '-serie-3' => ['homme', 1], '-serie-4' => ['femme', 1]];

// Images d'une série : adresse dans patient.html => adresse dans la série. Vide s'il en manque une seule : jamais de personnages mélangés sur une page.
function serie_images(string $html, string $serie): array
{
    preg_match_all('#<img src="(/img/[a-z0-9-]+)\.webp"#', $html, $m);
    $map = [];
    foreach (array_unique($m[1]) as $base) {
        if (!is_file(rtrim(Config\web_root(), '/') . $base . $serie . '.webp')) return [];
        $map[$base . '.webp'] = $base . $serie . '.webp';
    }
    return $map;
}

// Tirage : homme ou femme à parts égales, puis une de ses séries complètes selon les poids. Aucune série active complète : images de patient.html.
function draw_serie(string $html): string
{
    $pool = [];
    foreach (SERIES as $serie => [$who, $weight]) {
        if ($weight > 0 && serie_images($html, $serie)) $pool[$who][$serie] = $weight;
    }
    if (!$pool) return '';
    $series = $pool[array_rand($pool)];
    $n = random_int(1, array_sum($series));
    foreach ($series as $serie => $weight) {
        $n -= $weight;
        if ($n <= 0) return $serie;
    }
    return '';
}

// La page avec les illustrations de la série (adresses, dimensions et texte alternatif de la première image).
function with_serie(string $html, string $serie): string
{
    $map = $serie === '' ? [] : serie_images($html, $serie);
    if (!$map) return $html;
    $map['width="1448" height="1086"'] = 'width="1152" height="864"';
    if (SERIES[$serie][0] === 'femme') $map['un patient sort du service de médecine nucléaire, entouré de ses proches. Pendant quelques jours, il émet'] = 'une patiente sort du service de médecine nucléaire, entourée de ses proches. Pendant quelques jours, elle émet';
    return strtr($html, $map);
}

// Liens vers les autres pages d'information, en bas de chaque fiche (jamais un brouillon). $slug : page affichée.
function others_html(string $slug): string
{
    $links = $slug === 'comprendre-les-consignes' ? '' : '<li><a href="/patient/comprendre-les-consignes">Comprendre les consignes de radioprotection</a> (tous les traitements)</li>';
    foreach (published_list() as $f) {
        if ($f['slug'] !== $slug) $links .= '<li><a href="/patient/' . esc($f['slug']) . '">' . esc($f['tile'][0]) . '</a> (' . esc(mb_strtolower(mb_substr($f['tile'][1], 0, 1)) . mb_substr($f['tile'][1], 1)) . ')</li>';
    }
    return $links === '' ? '' : "<h2>Autres fiches d'information</h2>\n<ul>" . $links . "</ul>\n";
}

function esc(string $text): string { return Contact\escape_html($text); }

// Contenu (HTML) d'une fiche : introduction, sections, questions fréquentes. Les textes des données sont du HTML simple écrit par
// l'éditeur (strong, em, a) : jamais de saisie d'un visiteur.
function body_html(array $fiche): string
{
    $out = '<p>' . $fiche['lead'] . "</p>\n";
    foreach ($fiche['blocks'] as $block) {
        $level = (int) ($block['level'] ?? 2) === 3 ? 3 : 2;
        $out .= "<h{$level}>" . esc((string) $block['h']) . "</h{$level}>\n";
        $img = (string) ($block['img'] ?? '');
        if (isset(IMAGES[$img])) {
            $out .= '<figure class="illus"><a href="/img/' . $img . '.webp" target="_blank" rel="noopener"><img src="/img/' . $img . '.webp" width="1152" height="864" alt="' . esc(IMAGES[$img]) . '" loading="lazy" decoding="async"></a></figure>' . "
";
        }
        foreach ($block['p'] ?? [] as $p) $out .= '<p>' . $p . "</p>\n";
        if (!empty($block['ul'])) $out .= '<ul>' . implode('', array_map(static fn ($li) => '<li>' . $li . '</li>', $block['ul'])) . "</ul>\n";
    }
    if (!empty($fiche['faq'])) {
        $out .= "<h2>Questions fréquentes</h2>\n";
        foreach ($fiche['faq'] as $qa) $out .= '<h3>' . esc((string) $qa['q']) . "</h3>\n<p>" . $qa['a'] . "</p>\n";
    }
    if (!empty($fiche['calc'])) {
        $out .= "<h2 id=\"calcul\">Calculateur de durée de restriction</h2>\n"
            . '<p class="notice">Le calculateur est destiné aux <strong>professionnels de santé</strong>. Les consignes personnalisées vous sont données par votre équipe de médecine nucléaire : elles peuvent différer de celles de ce site, adaptées à votre situation particulière, et ce sont <strong>toujours les consignes de l\'équipe qui doivent être appliquées</strong>.</p>' . "\n<ul>";
        foreach ($fiche['calc'] as $calc) {
            $out .= '<li><a href="' . \Radiv\Accueil\calc_path() . '?isotope=' . esc(rawurlencode((string) $calc['code'])) . '">Ouvrir le calculateur : ' . esc((string) $calc['label']) . '</a> (professionnels de santé)</li>';
        }
        $out .= "</ul>\n";
    }
    if (!empty($fiche['links'])) {
        $out .= "<h2>Pour aller plus loin</h2>\n<ul>";
        foreach ($fiche['links'] as $link) {
            $out .= '<li><a href="' . esc((string) $link['url']) . '" target="_blank" rel="noopener noreferrer">' . esc((string) $link['label']) . '</a></li>';
        }
        $out .= "</ul>\n";
    }
    return $out;
}

// Page complète d'une fiche (même présentation que /patient). $preview : bandeau « brouillon » et points de relecture, noindex.
function page_html(array $fiche, bool $preview): string
{
    $title = esc((string) $fiche['title']);
    $desc = esc((string) $fiche['description']);
    $banner = !$preview ? '' : (published($fiche)
        ? '<p class="draft"><strong>Aperçu administrateur : fiche publiée.</strong> Les points à vérifier (en bas) ne sont visibles que dans l\'administration. <a href="/auth/fiches">← Toutes les fiches</a></p>'
        : '<p class="draft"><strong>BROUILLON : non publié.</strong> Cette page n\'est visible que dans l\'administration. <a href="/auth/fiches">← Toutes les fiches</a></p>');
    $review = '';
    if ($preview && !empty($fiche['review'])) {
        $review = '<section class="review"><h2>Points à vérifier (non publiés)</h2><ul>'
            . implode('', array_map(static fn ($r) => '<li>' . esc((string) $r) . '</li>', $fiche['review'])) . '</ul></section>';
    }
    $h1 = esc((string) $fiche['h1']);
    $robots = $preview ? 'noindex, nofollow' : 'index, follow, max-image-preview:large';
    return <<<HTML
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="{$robots}">
<meta name="description" content="{$desc}">
<title>{$title}</title>
<style>
:root{--paper:#fff;--bg:#eef1f3;--link:#1637b8}
body{margin:0;padding:24px;background:var(--bg);font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.55}
.page{max-width:820px;margin:0 auto;background:var(--paper);border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.12);padding:24px 28px}
h1{margin-top:0;font-size:1.55rem;line-height:1.25}
h2{font-size:1.15rem;border-top:1px solid #e2e6e9;padding-top:16px;margin-top:26px}
h3{font-size:1rem;margin:18px 0 4px}
a{color:var(--link)}a:focus-visible{outline:3px solid #1637b8;outline-offset:2px;border-radius:2px}.links{margin-bottom:14px;font-size:.95rem}
.draft{background:#fff4d6;border:1px solid #e6c36a;border-radius:8px;padding:10px 14px;margin:0 0 16px}
.review{background:#f3f6fb;border:1px solid #c4d6f2;border-radius:10px;padding:4px 16px 8px;margin-top:28px}
.small{color:#555;font-size:.9rem;margin-top:22px}
.illus{margin:14px 0;text-align:center}.illus img{max-width:100%;height:auto;border-radius:12px;border:1px solid #d9e0e6}
.notice{background:#fff4d6;border:1px solid #e6c36a;border-radius:8px;padding:10px 14px}
@media (max-width:560px){body{padding:10px}.page{padding:16px}}
</style>
</head>
<body>
<main class="page">
{$banner}<div class="links"><a href="/patient">← Informations pour le patient et l'entourage</a></div>
<h1>{$h1}</h1>
HTML
        . body_html($fiche) . others_html((string) $fiche['slug']) . author_html($fiche)
        . '<p class="small">Ces informations sont générales et <strong>indicatives</strong> : l\'équipe de médecine nucléaire peut donner des consignes différentes, adaptées au contexte particulier d\'un patient : <strong>ce sont les consignes de l\'équipe qui sont à appliquer</strong>. En cas de doute, contactez-la. <a href="/legal">Mentions légales</a></p>'
        . $review . "\n</main>\n</body>\n</html>\n";
}
