<?php
// Onglet « Messages » de l'administration : messages reçus par le formulaire de contact, conservés 6 mois (voir contact_archive.php), avec leur
// détail et la suppression d'un message (sur demande de l'expéditeur, par exemple). Session, CSRF et connexion récente comme les autres actions.
declare(strict_types=1);

namespace Radiv\AdminSite;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;
use Radiv\ContactArchive;
use Radiv\Http;
use Radiv\Session;
use Radiv\Store;

function do_messages(): bool
{
    if (Session\admin() === null) return false;
    ContactArchive\purge();
    $flash = Session\flash_take();
    $out = $flash ? '<p class="msg ' . (!empty($flash['ok']) ? 'ok' : 'ko') . '">' . h($flash['message']) . '</p>' : '';
    $rows = ContactArchive\all();
    $out .= '<section class="card"><h2>Messages du formulaire de contact</h2><p class="small">Conservés ' . (int) round(ContactArchive\RETENTION_DAYS / 30.5) . ' mois sur le serveur (dossier privé), puis supprimés automatiquement. '
        . 'Suppression possible à tout moment (demande de l\'expéditeur). Le message est aussi envoyé par e-mail à l\'adresse du formulaire.</p>';
    if (!$rows) {
        $out .= '<p>Aucun message conservé.</p></section>';
    } else {
        $out .= '<div class="tablewrap"><table><thead><tr><th>Date (UTC)</th><th>Expéditeur</th><th>Début du message</th><th>E-mail</th><th></th></tr></thead><tbody>';
        foreach ($rows as $m) {
            $preview = mb_substr(preg_replace('/\s+/u', ' ', (string) $m['message']) ?? '', 0, 90);
            $status = $m['mail_sent'] === true ? '<span class="badge good">envoyé</span>' : ($m['mail_sent'] === false ? '<span class="badge bad">échec</span>' : '<span class="badge warn">inconnu</span>');
            $out .= '<tr><td class="nowrap">' . h(str_replace('T', ' ', substr((string) $m['at'], 0, 16))) . '</td><td>' . h($m['email']) . '</td><td>' . h($preview) . '</td><td>' . $status
                . '</td><td><a href="/auth/messages/' . h($m['id']) . '">Ouvrir</a></td></tr>';
        }
        $out .= '</tbody></table></div></section>';
    }
    page('messages', 'Messages', $out);
    return true;
}

function do_message_detail(string $id): bool
{
    if (Session\admin() === null) return false;
    $m = ContactArchive\get($id);
    if ($m === null) return false;
    $csrf = h(Session\csrf_token());
    $out = '<section class="card"><h2>' . h($m['email']) . '</h2><p class="small">Reçu le ' . h($m['at']) . ' · adresse IP ' . h($m['ip']) . ' · e-mail '
        . ($m['mail_sent'] === true ? 'envoyé' : ($m['mail_sent'] === false ? 'non envoyé (échec SMTP)' : 'état inconnu')) . '</p>'
        . '<p style="white-space:pre-wrap">' . h($m['message']) . '</p>'
        . '<form method="post" action="/auth/messages/supprimer" style="margin-top:14px"><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="id" value="' . h($m['id']) . '">'
        . '<button type="submit" class="secondary">Supprimer ce message</button> <a href="/auth/messages">← Retour</a></form></section>';
    page('messages', 'Message', $out);
    return true;
}

function do_message_delete(): bool
{
    $admin = guard_post(true);
    if ($admin === null) return false;
    if (!Store\rate_limit_hit('adminmessages', Http\client_ip(), 30)) return false;
    $id = (string) ($_POST['id'] ?? '');
    $ok = ContactArchive\delete($id);
    if ($ok) error_log('[ADMIN] Message de contact ' . $id . ' supprimé par ' . $admin['email']);
    Session\flash_set(['ok' => $ok, 'message' => $ok ? 'Message supprimé.' : 'Message introuvable.']);
    Http\redirect(Config\site_public_url() . '/auth/messages', 303);
    return true;
}
