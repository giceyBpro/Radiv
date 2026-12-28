<?php
// Application de l'API PHP, chargée par la façade publique api/index.php. Toutes les URLs publiques
// (/api/calculate, /api/config, /health, /auth...) arrivent ici : le .htaccess de la façade réécrit tout vers
// elle, aucun ".php" n'apparaît côté client.
declare(strict_types=1);

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de la façade api/index.php

// Les avertissements PHP ne doivent jamais s'afficher dans une réponse JSON.
ini_set('display_errors', '0');
ini_set('log_errors', '1');
// Pas de Content-Type automatique (text/html) sur les réponses sans corps, ex. OPTIONS → 204.
ini_set('default_mimetype', '');

// Moteur de calcul partagé (dossier core/, transférable dans un dépôt indépendant) : installé dans backend/core/,
// ou à la racine du dépôt en développement. Mode d'arrondi : celui du moteur (core/data/settings.json), sauf surcharge par la variable RESTRICTION_ROUNDING_MODE (lue à chaque calcul).
require is_file(__DIR__ . '/../core/src/bootstrap.php') ? __DIR__ . '/../core/src/bootstrap.php' : __DIR__ . '/../../core/src/bootstrap.php';
\RivEngine\set_rounding_mode(static fn () => getenv('RESTRICTION_ROUNDING_MODE') ?: null);
require __DIR__ . '/lib/json.php';
require __DIR__ . '/lib/config.php';
require __DIR__ . '/lib/store.php';
require __DIR__ . '/lib/http.php';
require __DIR__ . '/lib/geo.php';
require __DIR__ . '/lib/disk.php';
require __DIR__ . '/lib/measurements.php';
require __DIR__ . '/lib/providers.php';
require __DIR__ . '/lib/i18n_data.php';
require __DIR__ . '/lib/i18n.php';
require __DIR__ . '/lib/seo.php';
require __DIR__ . '/lib/maintenance.php';
require __DIR__ . '/lib/xplore_access.php';
require __DIR__ . '/lib/sfmn.php';
require __DIR__ . '/lib/captcha.php';
require __DIR__ . '/lib/contact.php';
require __DIR__ . '/lib/session.php';
require __DIR__ . '/lib/google.php';
require __DIR__ . '/lib/admin_login.php';
require __DIR__ . '/lib/admin_security.php';
require __DIR__ . '/lib/fiches.php';
require __DIR__ . '/lib/accueil.php';
require __DIR__ . '/lib/pageviews.php';
require __DIR__ . '/lib/admin_fiches.php';
require __DIR__ . '/lib/contact_archive.php';
require __DIR__ . '/lib/admin_messages.php';
require __DIR__ . '/lib/sfmn_audit.php';
require __DIR__ . '/lib/admin_sfmn_audit.php';
require __DIR__ . '/lib/updater.php';
require __DIR__ . '/lib/core_lab.php';
require __DIR__ . '/lib/isotope_labels.php';
require __DIR__ . '/lib/field_labels.php';
require __DIR__ . '/lib/frontend.php';
require __DIR__ . '/lib/admin_measures.php';
require __DIR__ . '/lib/admin_sfmn.php';
require __DIR__ . '/lib/admin_core.php';
require __DIR__ . '/lib/admin_maintenance.php';
require __DIR__ . '/lib/admin_langues.php';
require __DIR__ . '/lib/admin_xplore.php';
require __DIR__ . '/lib/admin_radiv.php';
require __DIR__ . '/lib/admin_minisite.php';
require __DIR__ . '/lib/admin_site.php';

use Radiv\AdminSite;
use RivEngine as Calculation;
use Radiv\Captcha;
use Radiv\Config;
use Radiv\Contact;
use Radiv\ContactArchive;
use Radiv\Frontend;
use Radiv\Geo;
use Radiv\Http;
use Radiv\I18n;
use Radiv\IsotopeLabels;
use Radiv\Json;
use Radiv\Maintenance;
use Radiv\Measurements;
use Radiv\PageViews;
use Radiv\Providers;
use Radiv\Seo;
use Radiv\Session;
use Radiv\Sfmn;
use Radiv\SfmnAudit;
use Radiv\Store;
use Radiv\Updater;

Config\boot();
Http\set_cors_headers();

$method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
$path = (string) (parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/');

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// Comparaison automatique avec la SFMN (désactivée par défaut, interrupteur dans /auth) : déclenchée par la première consultation du site,
// APRÈS l'envoi de la réponse au visiteur (voir SfmnAudit\maybe_tick) ; jamais sur l'administration ni sur les écritures.
if ($method === 'GET' && !str_starts_with($path, '/auth') && ($path === '/api/config' || $path === '/api/public-config' || Seo\page_for_path($path) !== null)) {
    register_shutdown_function('Radiv\\SfmnAudit\\maybe_tick');
}

try {
    // Maintenance (pilotée depuis /auth) : la page de garde et le calculateur n'affichent que l'avis de maintenance ; en maintenance complète, l'API de
    // calcul répond aussi 503. Le formulaire de contact, /auth, /health et la configuration en lecture seule restent disponibles.
    if (Maintenance\mode() !== 'off') {
        if (($method === 'GET' || $method === 'HEAD') && in_array(Seo\page_for_path($path), ['/', '/calculateur'], true)) {
            Maintenance\send_page($method === 'HEAD');
            exit;
        }
        if (Maintenance\mode() === 'full' && $method === 'POST' && $path === '/api/calculate') {
            header('Retry-After: 3600');
            Http\send_json(503, I18n\localize_result(Maintenance\api_stopped(), I18n\requested($_GET['lang'] ?? null) ?? 'fr'));
            exit;
        }
    }

    // Pages indexables (accueil, mentions légales) et plan du site : HTML du site complété des balises propres à l'adresse du site
    if (Seo\handle($method, $path)) exit;

    // Paramètre « lang » (facultatif, fr par défaut ; une langue inconnue ou désactivée est ignorée) : libellés dans la langue demandée, codes inchangés.
    if ($method === 'GET' && $path === '/api/config') {
        $lang = I18n\requested($_GET['lang'] ?? null);
        Http\send_json(200, I18n\localize_config(Frontend\config(false), $lang ?? 'fr') + ($lang !== null ? ['lang' => $lang] : []));
        exit;
    }

    if ($method === 'GET' && $path === '/api/public-config') {
        $lang = I18n\requested($_GET['lang'] ?? null);
        Http\send_json(200, I18n\localize_public_config(Frontend\public_config(), $lang ?? 'fr') + ['languages' => I18n\public_list($lang ?? 'fr')]);
        exit;
    }

    // Textes de la page imprimable (et du calculateur) dans une langue active.
    if ($method === 'GET' && $path === '/api/i18n') {
        $lang = I18n\requested($_GET['lang'] ?? null);
        if ($lang === null || $lang === 'fr') {
            Http\send_json(404, ['ok' => false, 'error' => 'Not found']);
            exit;
        }
        header('Cache-Control: public, max-age=300');
        Http\send_json(200, I18n\dictionary($lang));
        exit;
    }

    if ($method === 'POST' && $path === '/api/calculate') {
        $ip = Http\client_ip();
        $body = Http\read_body();
        if ($body === null) {
            Http\send_json(413, ['ok' => false, 'error' => I18n\msg('api.too_big')]);
            exit;
        }
        // Appelant : pages du site, ou fournisseur identifié par sa clé d'API (obligatoire pour les appels extérieurs)
        $caller = Providers\identify($ip);
        if (isset($caller['error'])) {
            Http\send_json($caller['status'], ['ok' => false, 'error' => $caller['error'], 'code' => $caller['code']]);
            exit;
        }
        $rateKey = $caller['kind'] === 'key' ? 'p:' . $caller['id'] : $ip;
        if (!Store\rate_limit_hit('calculate', $rateKey, $caller['limit'] ?? Config\int_env('CALCULATE_RATE_LIMIT', 60))) {
            Http\send_json(429, ['ok' => false, 'error' => I18n\msg('api.rate')]);
            exit;
        }
        $payload = [];
        if ($body !== '') {
            $decoded = json_decode($body, true);
            // null = JSON invalide, ou littéral "null" (pas de champs).
            if ($decoded === null) {
                Http\send_json(400, ['error' => I18n\msg('api.json')]);
                exit;
            }
            $payload = is_array($decoded) ? $decoded : []; // scalaire JSON (5, "x"): aucun champ
        }
        // Origine de la requête (site ou logiciel appelant) : retirée du payload pour ne pas fausser le calcul
        $provider = Measurements\clean_provider($payload['provider'] ?? null);
        unset($payload['provider']);
        // Langue des libellés de la réponse (facultatif, voir /api/config) : retirée du payload, le calcul ne dépend pas d'elle.
        $lang = I18n\requested($payload['lang'] ?? ($_GET['lang'] ?? null));
        unset($payload['lang']);
        // Un éventuel « calculation_mode » (ancien paramètre d'API) est ignoré sans erreur : le calcul est toujours celui du moteur.
        unset($payload['calculation_mode']);
        $result = Calculation\calculate($payload);
        $timestamp = Measurements\now_iso();
        Http\send_json(200, $lang !== null ? I18n\localize_result($result, $lang) + ['lang' => $lang] : $result);

        $level = Config\logging_level();
        if ($level !== 'none') {
            // Réponse déjà partie: la géoIP (jusqu'à 3 appels réseau) ne retarde plus l'appelant.
            Http\finish_response();
            Measurements\maintenance();
            Measurements\append([
                'timestamp' => $timestamp,
                'ip' => $ip,
                'ip_geo' => Geo\resolve($ip),
            ] + ($caller['id'] !== null ? ['provider_id' => $caller['id']] : []) + ($provider !== null ? ['provider' => $provider] : []) + ($level === 'full' ? ['input' => Measurements\sanitize_input($payload), 'result' => $result] : []));
        }
        exit;
    }

    // Lecture de la vidéo d'information (envoyé par sa page) : total anonyme par jour, comme les affichages de pages. Réponse toujours vide.
    if ($method === 'POST' && $path === '/api/video-vue') {
        $event = (string) Http\read_body(16);
        if (in_array($event, PageViews\VIDEO_EVENTS, true) && Session\same_origin_request() && Store\rate_limit_hit('video', Http\client_ip(), 30)) PageViews\record('video:' . $event);
        http_response_code(204);
        exit;
    }

    // Défi anti-robots du formulaire de contact (preuve de travail locale : voir lib/captcha.php).
    if ($method === 'GET' && $path === '/api/captcha') {
        if (!Store\rate_limit_hit('captcha', Http\client_ip(), 30)) {
            Http\send_json(429, ['ok' => false, 'error' => 'Trop de demandes. Réessayez dans une minute.']);
            exit;
        }
        header('Cache-Control: no-store');
        $challenge = Captcha\challenge();
        if ($challenge === null) {
            error_log('[CAPTCHA] clé de signature indisponible (dossier de données non accessible en écriture ?).');
            Http\send_json(503, ['ok' => false, 'error' => 'Vérification anti-robots indisponible.']);
            exit;
        }
        Http\send_json(200, $challenge);
        exit;
    }

    // Requête interne de la comparaison SFMN (jeton secret, voir SfmnAudit\loopback_trigger) : sans jeton valide, 404 comme n'importe quelle adresse inconnue.
    if ($method === 'POST' && $path === '/api/audit-tick') {
        if (SfmnAudit\loopback_endpoint()) exit;
    }

    if ($method === 'POST' && $path === '/api/contact') {
        $body = Http\read_body();
        if ($body === null) {
            Http\send_json(413, ['ok' => false, 'error' => 'Requête trop volumineuse.']);
            exit;
        }
        $payload = [];
        if ($body !== '') {
            $decoded = json_decode($body, true);
            if ($decoded === null) {
                Http\send_json(400, ['ok' => false, 'error' => 'JSON invalide']);
                exit;
            }
            $payload = is_array($decoded) ? $decoded : [];
        }
        $email = Contact\clean_field($payload['email'] ?? null);
        $message = Contact\clean_field($payload['message'] ?? null);
        $captcha = Contact\clean_field($payload['captcha'] ?? null);
        $honeypot = Contact\clean_field($payload['website'] ?? null);   // champ piège, invisible : un robot le remplit
        $ip = Http\client_ip();
        if ($email === '' || $message === '') {
            Http\send_json(400, ['ok' => false, 'error' => 'email et message sont obligatoires.']);
            exit;
        }
        if (!Contact\valid_email_shape($email)) {
            Http\send_json(400, ['ok' => false, 'error' => 'Format email invalide.']);
            exit;
        }
        if (!Store\rate_limit_hit('contact', $ip, 5)) {
            Http\send_json(429, ['ok' => false, 'error' => 'Trop de demandes. Réessayez dans une minute.']);
            exit;
        }
        if (Contact\contains_link($message)) {
            error_log('[CONTACT] Message refusé : lien dans le texte (' . $ip . ')');
            Http\send_json(400, ['ok' => false, 'error' => 'Les liens ne sont pas acceptés dans ce formulaire : retirez-les et renvoyez le message.']);
            exit;
        }
        if (!Store\rate_limit_hit('contact-hour', $ip, 3, 3600)) {
            Http\send_json(429, ['ok' => false, 'error' => 'Trop de messages depuis votre adresse. Réessayez dans une heure.']);
            exit;
        }
        if ($honeypot !== '' || !Captcha\verify($captcha)) {
            Http\send_json(400, ['ok' => false, 'error' => 'Échec de la vérification anti-robots : relancez-la et renvoyez le message.']);
            exit;
        }
        $archiveId = ContactArchive\save($email, $message, $ip);   // conservé 6 mois (administration, onglet Messages), avant l'envoi : rien n'est perdu si le SMTP échoue
        $sent = Contact\send_contact_email($email, $message, $ip, Measurements\now_iso());
        ContactArchive\mark_sent($archiveId, !empty($sent['ok']));
        if (!$sent['ok']) {
            Http\send_json(500, ['ok' => false, 'error' => 'Échec envoi email.']);
            exit;
        }
        Http\send_json(200, ['ok' => true]);
        exit;
    }

    // Administration du site (/auth: connexion Google, mesures, mises à jour): 404 générique tant qu'elle n'est pas configurée.
    if (AdminSite\handle($method, $path)) {
        exit;
    }

    if ($method === 'GET' && $path === '/health') {
        Http\send_json(200, ['ok' => true, 'time' => Measurements\now_iso()]);
        exit;
    }

    if (Http\wants_html()) {
        Http\send_html_error(404, 'Page introuvable', 'Cette adresse ne correspond à aucune ressource de l\'API RadIV.');
    } else {
        Http\send_json(404, ['error' => 'Not found']);
    }
} catch (\Throwable $e) {
    error_log('[API] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) Http\send_json(500, ['error' => 'Erreur interne']);
}
