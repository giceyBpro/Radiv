<?php
// Archive des messages du formulaire de contact : conservés RETENTION_DAYS jours (6 mois) dans le dossier privé var/contact/ (un fichier JSON par
// message, droits 0600, dossier fermé au web), consultables et supprimables depuis l'administration (onglet « Messages »), puis supprimés
// automatiquement. Un message est enregistré AVANT l'envoi du courriel (il n'est donc pas perdu si le serveur SMTP est en panne), avec l'état
// de cet envoi. Les messages refusés (robot, lien, limite de requêtes) ne sont jamais enregistrés.
declare(strict_types=1);

namespace Radiv\ContactArchive;

if (!defined('RADIV_ENTRY')) { http_response_code(404); exit; } // jamais exécutable hors de l'API

use Radiv\Config;

const RETENTION_DAYS = 183;   // 6 mois
const MAX_MESSAGE_LENGTH = 20000;

function dir(): string { return Config\var_dir() . '/contact'; }

function valid_id(string $id): bool { return preg_match('/^\d{8}-\d{6}-[0-9a-f]{8}$/', $id) === 1; }

function file_of(string $id): string { return dir() . '/' . $id . '.json'; }

// Enregistre un message ; renvoie son identifiant, ou null si l'écriture est impossible (l'envoi du courriel ne doit alors pas être bloqué).
function save(string $email, string $message, string $ip, ?int $now = null): ?string
{
    $now ??= time();
    if (!Config\ensure_private_dir(dir())) return null;
    purge($now);
    $id = gmdate('Ymd-His', $now) . '-' . bin2hex(random_bytes(4));
    $record = ['id' => $id, 'at' => gmdate('Y-m-d\TH:i:s\Z', $now), 'email' => $email, 'message' => mb_substr($message, 0, MAX_MESSAGE_LENGTH), 'ip' => $ip, 'mail_sent' => null];
    $file = file_of($id);
    if (@file_put_contents($file, json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) === false) return null;
    @chmod($file, 0600);
    return $id;
}

// État de l'envoi du courriel (true : accepté par le serveur SMTP ; false : échec).
function mark_sent(?string $id, bool $sent): void
{
    if ($id === null) return;
    $record = get($id);
    if ($record === null) return;
    $record['mail_sent'] = $sent;
    @file_put_contents(file_of($id), json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
}

function get(string $id): ?array
{
    if (!valid_id($id) || !is_file(file_of($id))) return null;
    $data = json_decode((string) @file_get_contents(file_of($id)), true);
    return is_array($data) ? $data : null;
}

// Messages du plus récent au plus ancien.
function all(): array
{
    $files = glob(dir() . '/*.json') ?: [];
    rsort($files);
    $out = [];
    foreach ($files as $file) {
        $data = json_decode((string) @file_get_contents($file), true);
        if (is_array($data) && isset($data['id'])) $out[] = $data;
    }
    return $out;
}

function delete(string $id): bool
{
    return valid_id($id) && is_file(file_of($id)) && @unlink(file_of($id));
}

// Supprime les messages de plus de RETENTION_DAYS jours (date lue dans le message, pas la date du fichier). Renvoie le nombre supprimé.
function purge(?int $now = null): int
{
    $now ??= time();
    $limit = $now - RETENTION_DAYS * 86400;
    $n = 0;
    foreach (glob(dir() . '/*.json') ?: [] as $file) {
        $data = json_decode((string) @file_get_contents($file), true);
        $at = is_array($data) && isset($data['at']) ? strtotime((string) $data['at']) : @filemtime($file);
        if ($at !== false && $at < $limit && @unlink($file)) $n++;
    }
    return $n;
}
