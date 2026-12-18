<?php
// Carte « Langues » de l'onglet Site de l'administration (voir i18n.php) : activer ou désactiver chaque langue séparément pour le calculateur
// (pages /en/, /de/, drapeaux, paramètre « lang » de l'API) et pour la page imprimable. Le français est toujours actif. Mêmes protections
// que la maintenance : session, CSRF, connexion Google récente.
declare(strict_types=1);

namespace Radiv\AdminSite;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Http;
use Radiv\I18n;
use Radiv\Session;
use Radiv\Store;
use Radiv\Updater;

function langues_card(string $csrf): string
{
    $out = '<section class="card"><h2>Langues</h2>'
        . '<p class="small">Le français est toujours actif. Une langue désactivée disparaît du sélecteur de drapeaux, son adresse (<code>/en/</code>…) répond 404, elle quitte le plan du site et le paramètre <code>lang</code> de l\'API est ignoré. '
        . '« Calculateur » : pages traduites du calculateur ; « Page imprimable » : langue proposée dans le menu de la page imprimable (accessible quelle que soit la langue de l\'interface). '
        . 'Espagnol, italien, portugais, roumain, turc et arabe : page imprimable seulement (pas de pages ni de drapeaux). Activez une langue seulement après relecture de ses traductions par un locuteur natif.</p>'
        . '<form method="post" action="/auth/langues"><input type="hidden" name="csrf" value="' . $csrf . '"><table class="small"><tr><th></th><th>Calculateur</th><th>Page imprimable</th></tr>';
    foreach (I18n\settings() as $code => $scopes) {
        $out .= '<tr><td>' . h(I18n\ALL[$code][0]) . ' (<code>' . h($code) . '</code>)</td>';
        foreach (I18n\SCOPES as $scope) {
            if ($scope === 'site' && in_array($code, I18n\PRINT_ONLY, true)) { $out .= '<td style="text-align:center">—</td>'; continue; } // page imprimable seulement
            $out .= '<td style="text-align:center"><input type="checkbox" name="' . h($scope . '_' . $code) . '" value="1"' . (!empty($scopes[$scope]) ? ' checked' : '') . '></td>';
        }
        $out .= '</tr>';
    }
    return $out . '</table><p><button type="submit">Enregistrer les langues</button></p></form></section>';
}

/** Ajoute à la fin du .htaccess racine les règles qui manquent pour l'accueil par l'API (drapeaux) et /en/ /de/ (mêmes blocs qu'install.php). Renvoie true si tout est en place. */
function ensure_langues_htaccess(): bool
{
    $ht = rtrim(\Radiv\Config\web_root(), '/') . '/.htaccess';
    $seo = '# /seo (accueil, mentions légales et plan du site par l\'API PHP) v1';
    $langs = '# /langues (calculateur traduit par l\'API PHP) v1';
    $blocks = [
        $seo => $seo . "\nRewriteEngine On\nRewriteRule ^(index\\.html)?$ api/index.php [L]\nRewriteRule ^mentions-legales\\.html$ api/index.php [L]\nRewriteRule ^sitemap\\.xml$ api/index.php [L]\n",
        $langs => $langs . "\nRewriteEngine On\nRewriteRule ^(en|de)/?$ api/index.php [L]\n",
    ];
    $current = is_file($ht) ? (string) @file_get_contents($ht) : '';
    $add = '';
    foreach ($blocks as $marker => $block) if (strpos($current, $marker) === false) $add .= "\n" . $block;
    if ($add === '') return true;
    if (!is_file($ht) ? !is_writable(dirname($ht)) : !is_writable($ht)) return false;
    return @file_put_contents($ht, rtrim($current, "\n") . "\n" . $add, LOCK_EX) !== false;
}

function do_langues(): bool
{
    $admin = guard_post(true);
    if ($admin === null) return false;
    if (!Store\rate_limit_hit('adminlang', Http\client_ip(), 20)) return false;
    $wanted = [];
    foreach (I18n\settings() as $code => $_) {
        foreach (I18n\SCOPES as $scope) $wanted[$code][$scope] = ($_POST[$scope . '_' . $code] ?? '') === '1';
    }
    $ok = I18n\save($wanted);
    if ($ok) Updater\journal(['action' => 'langues', 'by' => $admin['email'], 'languages' => $wanted, 'ok' => true]);
    $message = $ok ? 'Langues enregistrées.' : 'Enregistrement impossible (dossier de données non accessible en écriture ?).';
    if ($ok && array_filter($wanted, static fn($s) => !empty($s['site'])) && !ensure_langues_htaccess()) {
        $message .= ' Règle /en/ /de/ non ajoutée au .htaccess (fichier non modifiable) : ajoutez « RewriteRule ^(en|de)/?$ api/index.php [L] » après « RewriteEngine On ».';
    }
    Session\flash_set(['ok' => $ok, 'message' => $message]);
    Http\redirect(home_url(), 303);
    return true;
}
