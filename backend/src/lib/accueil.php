<?php
// Page de garde (/) : choix entre le calculateur (soignants) et les informations patient ; page /patient : choix de la fiche à lire.
// Le calculateur est à /calculateur, adresse qui dépend d'une règle du .htaccess racine. Tant que cette règle manque (site mis à jour par
// /auth, avant l'ouverture de l'onglet Site qui l'ajoute), le calculateur reste à l'adresse / : jamais de lien vers une page introuvable.
declare(strict_types=1);

namespace Radiv\Accueil;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;
use Radiv\Contact;
use Radiv\Fiches;
use Radiv\I18n;

const RULE = '# /calculateur (';
const LOGO = '<svg class="brand-mark" viewBox="30 20 190 200" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><polygon points="40,206 40,40 42,46 43,52 44,57 46,63 47,68 49,73 50,78 52,82 53,87 54,91 56,95 57,99 59,103 60,107 62,110 63,114 63,206" fill="#1c4fb0"/><polygon points="63,206 63,114 65,118 67,122 69,126 71,130 73,133 74,137 76,140 78,143 80,146 82,148 84,151 86,154 88,156 89,158 91,161 93,163 93,206" fill="#2f6fe0"/><polygon points="93,206 93,163 96,166 98,168 101,171 104,173 107,175 109,177 112,179 115,181 117,183 120,184 123,186 126,187 128,188 131,189 134,190 136,192 136,206" fill="#6f9fec"/><polygon points="136,206 136,192 141,193 145,194 149,196 154,197 158,198 162,198 167,199 171,200 176,201 180,201 184,202 189,202 193,202 197,203 202,203 206,204 206,206" fill="#c7dcf8"/><path d="M40 40 V206 H210" fill="none" stroke="#10223f" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/><circle cx="40" cy="40" r="13" fill="#c23a5e" stroke="#fff" stroke-width="4"/></svg>';

// Dessin au trait de la moitié « soignant » : calculatrice et fiche de consignes.
const DESSIN_SOIGNANT = '<svg class="trait" viewBox="0 0 330 190" aria-hidden="true" focusable="false" fill="none" stroke="#1c4fb0" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><rect x="52" y="18" width="116" height="154" rx="9" fill="#fff"/><rect x="66" y="32" width="88" height="32" rx="4" fill="#eaf1fc"/><text x="146" y="55" text-anchor="end" font-size="20" font-weight="700" fill="#10223f" stroke="none">µSv/h</text><rect x="66" y="77" width="24" height="20" rx="4"/><rect x="98" y="77" width="24" height="20" rx="4"/><rect x="130" y="77" width="24" height="20" rx="4"/><rect x="66" y="107" width="24" height="20" rx="4"/><rect x="98" y="107" width="24" height="20" rx="4"/><rect x="130" y="107" width="24" height="20" rx="4"/><rect x="66" y="137" width="24" height="20" rx="4"/><rect x="98" y="137" width="24" height="20" rx="4"/><rect x="130" y="137" width="24" height="20" rx="4" fill="#1c4fb0"/><path d="M190 34h64l24 24v114h-88z" fill="#fff"/><path d="M254 34v24h24"/><path d="M204 78l5 5 9-10M204 104l5 5 9-10M204 130l5 5 9-10"/><path d="M228 80h36M228 106h36M228 132h26" stroke="#8fb0e6"/></svg>';

// Vidéo d'information : fichier, durée, date de mise en ligne et texte lu (transcription affichée sous la vidéo).
const VIDEO = '/downloads/video-consignes-radiv.mp4';
const VIDEO_IMAGE = '/img/video-consignes.webp';
const VIDEO_DUREE = [1, 36];
const VIDEO_DATE = '2026-12-28';
const VIDEO_TITRE = 'Après une radiothérapie interne : comprendre les consignes en vidéo';
const VIDEO_RESUME = 'Vidéo d\'une minute et demie pour les patients et leurs proches : pourquoi des précautions après une radiothérapie interne, pour qui, et pendant combien de temps.';
const VIDEO_TEXTE = [
    'Cette patiente vient de recevoir une radiothérapie interne vectorisée. Pendant quelques jours, son corps émet un faible rayonnement.',
    'Pour elle, ce rayonnement fait partie du traitement. Pour ses proches, il n\'apporte aucun bénéfice. On cherche donc à l\'éviter, autant que possible.',
    'Pour limiter ce rayonnement, deux gestes simples : garder un peu de distance, et limiter le temps passé tout près d\'elle.',
    'Pendant quelques jours, certains contacts sont à limiter : dormir dans un même lit, rester près d\'un enfant en bas âge, partager un trajet ou un poste de travail.',
    'On est plus prudent avec les enfants et les femmes enceintes, plus sensibles au rayonnement.',
    'Et de jour en jour, le rayonnement diminue. Le produit perd naturellement de sa radioactivité, et le corps l\'élimine.',
    'Une petite partie du produit peut aussi se retrouver sur la peau ou les objets : c\'est le risque de contamination. Des gestes d\'hygiène simples permettent de le maîtriser, comme bien se laver les mains.',
    'Ces consignes sont des mesures de précaution, pas le signe d\'un danger. Soutenir la personne traitée reste possible, en suivant les consignes de l\'équipe.',
    'Chaque traitement a ses particularités. Retrouvez la fiche qui vous concerne sur radiv.fr, et suivez les consignes de votre équipe.',
    'La durée dépend du traitement et de chaque situation. C\'est votre équipe de médecine nucléaire qui vous la donne. Une question ? Parlez-en avec elle.',
];

// La page de garde peut-elle être servie ? Sans .htaccess (autre serveur qu'Apache), oui.
function ready(): bool
{
    static $ready = null;
    if ($ready !== null) return $ready;
    $ht = rtrim(Config\web_root(), '/') . '/.htaccess';
    return $ready = !is_file($ht) || str_contains((string) @file_get_contents($ht), RULE);
}

// Adresse du calculateur en français.
function calc_path(): string { return ready() ? '/calculateur' : '/'; }

function esc(string $text): string { return Contact\escape_html($text); }

function picture(string $name, int $width, int $height): string
{
    return '<img src="/img/' . $name . '.webp" width="' . $width . '" height="' . $height . '" alt="" decoding="async">';
}

// Page complète ; <!--SEO-HEAD--> est remplacé par seo.php (canonique, Open Graph, données structurées).
function page(string $title, string $description, string $body): string
{
    $t = esc($title);
    $d = esc($description);
    return <<<HTML
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="description" content="{$d}">
<!--SEO-HEAD-->
<meta property="og:type" content="website">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="{$t}">
<meta property="og:description" content="{$d}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#10223f">
<link rel="icon" href="/favicon.ico">
<title>{$t}</title>
<link rel="stylesheet" href="/vendor/fonts.css">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:#fff;color:#1a2433;font-family:"Source Sans 3","Segoe UI",sans-serif;line-height:1.45}
h1,h2,.brand{font-family:Archivo,"Segoe UI",sans-serif;color:#10223f}
a:focus-visible{outline:3px solid #10223f;outline-offset:3px}
.top{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:18px 32px}
.brand{display:flex;align-items:center;gap:10px;font-size:36px;font-weight:700;line-height:1;text-decoration:none}
.brand span span{color:#2f6fe0}.brand-mark{height:48px;width:auto}
.legal{color:#46566d;font-size:16px}.legal a{color:inherit;display:inline-block;padding:6px 0;margin-left:18px}
.intro{text-align:center;padding:4px 24px 22px}.intro h1{margin:0 0 4px;font-size:30px;line-height:1.2;text-wrap:balance}.intro p{margin:0;font-size:18px;color:#46566d}
.choix{flex:1;display:grid;grid-template-columns:1fr 1fr}
.moitie{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;padding:clamp(28px,8vh,100px) 40px 36px}
.moitie img{width:330px;max-width:100%;height:225px;object-fit:cover;border:6px solid #fff;border-radius:24px;margin-bottom:22px}
.moitie h2{margin:0 0 8px;font-size:34px;line-height:1.2}.moitie p{margin:0 0 20px;max-width:400px;font-size:19px;color:#33445a}
.trait{width:370px;max-width:100%;height:225px;margin-bottom:22px}.soignant{background:#eef2f7}.patient{background:#dcf3ee}
.btn{display:inline-block;padding:14px 26px;border-radius:12px;background:#1c4fb0;color:#fff;font-size:18px;font-weight:700;text-decoration:none}
.btn::after{content:"";position:absolute;inset:0}.patient .btn{background:#0c6b62}.moitie:hover .btn{text-decoration:underline}
.langues{position:relative;z-index:1;margin-top:16px;display:flex;flex-wrap:wrap;justify-content:center;gap:2px 18px}.patient .langues a{color:#0c6b62}.langues a{display:inline-flex;align-items:center;gap:7px;padding:6px 0;color:#1c4fb0;font-size:16px}
.page{width:100%;max-width:1060px;margin:0 auto;padding:8px 24px 36px}.page h1{margin:12px 0 6px;font-size:30px;line-height:1.2;text-wrap:balance}
.retour{color:#1c4fb0;font-weight:600;display:inline-block;padding:6px 0}.sous{margin:0 0 24px;font-size:18px;color:#46566d}
.fiches{list-style:none;margin:0;padding:0;border:1px solid #b9ddd6;border-radius:16px;overflow:hidden}
.fiches li+li{border-top:1px solid #cfe6e1}
.fiches a{display:flex;align-items:center;gap:20px;padding:16px 20px;color:inherit;text-decoration:none}.fiches a:focus-visible{outline-offset:-4px}
.fiches a:hover{background:#eef8f6}.fiches a:hover strong{text-decoration:underline}
.fiches img,.sans-image{flex:none;width:118px;height:80px;object-fit:cover;border-radius:12px;background:#dcf3ee}
.fiches strong{display:block;font-family:Archivo,"Segoe UI",sans-serif;font-size:22px;line-height:1.25;color:#10223f}.fiches small{display:block;margin-top:2px;font-size:17px;color:#46566d}
.fiches .double{padding:16px 20px 20px;background:#dcf3ee}.fiches .deux{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:14px}
.fiches .deux a{gap:16px;padding:12px;background:#fff;border:2px solid #0c6b62;border-radius:14px}.fiches .deux strong{font-size:20px;color:#0c6b62}
.vignette{position:relative;flex:none;display:flex}.vignette::after{content:"";position:absolute;inset:0;margin:auto;width:38px;height:38px;border-radius:50%;background:#0c6b62 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M9 6.5v11l9-5.5z' fill='%23fff'/%3E%3C/svg%3E") center/26px no-repeat;border:2px solid #fff}
.video{display:block;width:100%;height:auto;aspect-ratio:16/9;border-radius:14px;background:#dcf3ee}.texte h2{margin:26px 0 8px;font-size:22px}.texte p{margin:0 0 10px;max-width:75ch;font-size:18px}
.fleche{margin-left:auto;color:#0c6b62;font-size:24px;font-weight:700}
.avis{margin:22px 0 0;padding:12px 16px;border:1px solid #e6c36a;border-radius:12px;background:#fff4d6;font-size:17px}
@media (max-width:700px){
.top{padding:12px 16px;flex-wrap:wrap;gap:4px 16px}.brand{font-size:30px}.brand-mark{height:40px}.legal{font-size:15px}.legal a:first-child{margin-left:0}
.intro{padding:4px 16px 16px}.intro h1,.page h1{font-size:24px}.intro p,.sous{font-size:16px}
.choix{grid-template-columns:1fr}.moitie{padding:22px 16px}.moitie img{width:210px;height:125px;margin-bottom:12px}.trait{width:230px;height:130px;margin-bottom:10px}.moitie h2{font-size:25px}.moitie p{font-size:16px;margin-bottom:14px}
.page{padding:4px 16px 28px}.fiches a{gap:12px;padding:12px}.fiches img,.sans-image{width:76px;height:58px}.fiches strong,.fiches .deux strong{font-size:18px}.fiches .double{padding:12px}.fiches .deux{grid-template-columns:1fr;gap:10px;margin-top:10px}.fiches small{font-size:15px}
}
</style>
</head>
<body>
HTML
        . '<header class="top"><a class="brand" href="/">' . LOGO . '<span>Rad<span>IV</span></span></a>'
        . '<nav class="legal" aria-label="Informations sur le site"><a href="/contact">Contact</a><a href="/legal">Mentions légales</a></nav></header>' . "\n"
        . $body . "\n</body>\n</html>\n";
}

// Page de garde.
function home_html(): string
{
    $langs = '';
    foreach (I18n\enabled('site') as $code) {
        if ($code === 'fr') continue;
        $langs .= '<a href="' . I18n\home_path($code) . '" hreflang="' . $code . '" lang="' . $code . '">' . I18n\flag_svg($code) . esc(I18n\ALL[$code][0]) . '</a>';
    }
    $fiches = '';
    foreach (Fiches\published_list() as $f) $fiches .= '<a href="/patient/' . esc($f['slug']) . '">' . esc($f['tile'][0]) . '</a>';
    return page(
        'Radiothérapie interne (RIV) : calculateur et fiches patient',
        'Après une radiothérapie interne (iode 131, lutétium 177, radium 223) : calculateur des durées de restriction de contact pour les soignants, fiches d\'information pour les patients.',
        '<div class="intro"><h1>Après une radiothérapie interne vectorisée</h1><p>Comprendre et appliquer les consignes de radioprotection</p></div>' . "\n"
        . '<main class="choix">' . "\n"
        . '<section class="moitie soignant">' . DESSIN_SOIGNANT . '<h2>Je suis soignant</h2><p>Calculer la durée de restriction de contact et imprimer les consignes du patient.</p>'
        . '<a class="btn" href="' . calc_path() . '">Ouvrir le calculateur</a>' . ($langs !== '' ? '<div class="langues">' . $langs . '</div>' : '') . "</section>\n"
        . '<section class="moitie patient">' . picture('tuile-patients', 800, 500) . '<h2>Je suis patient ou proche</h2><p>Comprendre votre traitement et les précautions à la maison.</p>'
        . '<a class="btn" href="/patient">Voir les fiches</a>' . ($fiches !== '' ? '<div class="langues">' . $fiches . '</div>' : '') . '</section>' . "\n</main>"
    );
}

// Fiches publiées (jamais un brouillon), une ligne par traitement : pages /patient et /patient/video-consignes.
function fiches_items(): string
{
    $item = static fn (string $href, string $title, string $text, string $image): string => '<li><a href="' . esc($href) . '">'
        . ($image !== '' ? picture($image, 354, 240) : '<span class="sans-image"></span>')
        . '<span><strong>' . esc($title) . '</strong><small>' . esc($text) . '</small></span><span class="fleche" aria-hidden="true">→</span></a></li>' . "\n";
    $list = '';
    foreach (Fiches\published_list() as $fiche) {
        [$title, $text, $image] = ($fiche['tile'] ?? []) + [(string) ($fiche['menu'] ?? $fiche['h1']), (string) ($fiche['menu_description'] ?? ''), ''];
        $list .= $item('/patient/' . $fiche['slug'], $title, $text, $image);
    }
    return $list;
}

// Page /patient : la fiche générale d'abord, puis les fiches publiées (jamais un brouillon).
function patient_html(): string
{
    // Fiche générale : une tuile, deux liens (la page à lire, la vidéo).
    [$min, $sec] = VIDEO_DUREE;
    $list = '<li class="double"><strong>Comprendre les consignes</strong><small>Pour tous les traitements : pourquoi des précautions, pour qui et combien de temps. À voir en premier.</small><div class="deux">'
        . '<a href="/patient/comprendre-les-consignes">' . picture('tuile-patients', 354, 240) . '<span><strong>Lire les informations</strong><small>La fiche illustrée</small></span></a>'
        . '<a href="/patient/video-consignes"><span class="vignette">' . picture('video-consignes', 1280, 720) . '</span><span><strong>Regarder la vidéo</strong><small>' . $min . ' min ' . $sec . ', sous-titrée</small></span></a></div></li>' . "\n";
    $list .= fiches_items();
    return page(
        'Radiothérapie interne : fiches pour patients et proches',
        'Fiches pour les patients et leurs proches après une radiothérapie interne : hyperthyroïdie, cancers de la thyroïde et de la prostate, précautions à la maison.',
        '<main class="page"><a class="retour" href="/">← Accueil</a><h1>Informations pour les patients et leurs proches</h1><p class="sous">Choisissez la fiche qui vous concerne.</p>' . "\n"
        . '<ul class="fiches">' . "\n" . $list . "</ul>\n"
        . '<p class="avis">Ces informations sont générales : <strong>suivez toujours les consignes données par votre équipe</strong> de médecine nucléaire.</p></main>'
    );
}

// Statistiques anonymes de la vidéo (POST /api/video-vue, voir pageviews.php) : lecture lancée, puis moitié et 90 % réellement lus, une fois
// chacun par ouverture de la page. Les passages sautés ne comptent pas.
const VIDEO_SCRIPT = <<<'JS'
<script>
(function () {
  var v = document.querySelector('video.video'), sent = {};
  if (!v || !navigator.sendBeacon) return;
  function send(e) { if (!sent[e]) { sent[e] = 1; navigator.sendBeacon('/api/video-vue', e); } }
  function check() {
    var s = 0, i;
    for (i = 0; i < v.played.length; i++) s += v.played.end(i) - v.played.start(i);
    if (s >= v.duration * 0.5) send('moitie');
    if (s >= v.duration * 0.9) send('fin');
  }
  v.addEventListener('playing', function () { send('lecture'); });
  v.addEventListener('timeupdate', check);
  v.addEventListener('ended', check);
})();
</script>
JS;

// Page /patient/video-consignes : la vidéo, les fiches par traitement, son texte et le lien vers la fiche générale. Rien n'est téléchargé avant l'appui sur « lecture ».
function video_html(): string
{
    $fiches = fiches_items();
    $text = implode('', array_map(static fn (string $p): string => '<p>' . esc($p) . "</p>\n", VIDEO_TEXTE));
    return page(
        'Vidéo : comprendre les consignes après radiothérapie interne',
        VIDEO_RESUME,
        '<main class="page"><a class="retour" href="/patient">← Toutes les fiches</a><h1>' . esc(VIDEO_TITRE) . '</h1><p class="sous">Pour les patients et leurs proches, quel que soit le traitement.</p>' . "\n"
        . '<video class="video" controls playsinline preload="none" width="1280" height="720" poster="' . VIDEO_IMAGE . '" aria-label="' . esc(VIDEO_TITRE) . '"><source src="' . VIDEO . '" type="video/mp4">'
        . '<a href="' . VIDEO . '">Télécharger la vidéo</a></video>' . "\n"
        . '<p class="avis">Ces informations sont générales : <strong>suivez toujours les consignes données par votre équipe</strong> de médecine nucléaire.</p>' . "\n"
        . ($fiches !== '' ? '<section class="texte"><h2>Les fiches par traitement</h2><ul class="fiches">' . "\n" . $fiches . "</ul></section>\n" : '')
        . '<section class="texte"><h2>Le texte de la vidéo</h2>' . "\n" . $text
        . '<p><a class="retour" href="/patient/comprendre-les-consignes">Lire la fiche complète : comprendre les consignes →</a></p></section></main>' . "\n" . VIDEO_SCRIPT
    );
}
