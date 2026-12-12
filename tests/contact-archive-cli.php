<?php
// Pilote de tests (archive des messages de contact) : « seed » enregistre un message de test ; sans argument, déroule des scénarios et affiche un JSON.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('RADIV_ENTRY', true);
putenv('DATA_DIR=' . $argv[1]);
foreach (['json', 'config', 'contact_archive'] as $f) require __DIR__ . "/../backend/src/lib/{$f}.php";
use Radiv\ContactArchive as C;
if (($argv[2] ?? '') === 'seed') { $id = C\save('patient@example.org', "Bonjour,\nune question <b>test</b>", '203.0.113.9'); C\mark_sent($id, true); echo $id; exit; }
$now = 1790000000; $out = [];
$a = C\save('a@example.org', 'premier', '203.0.113.1', $now - 200 * 86400);   // plus de 6 mois
$b = C\save('b@example.org', 'deuxième', '203.0.113.2', $now - 100 * 86400);
C\mark_sent($b, false);
$out['avant'] = array_column(C\all(), 'email');
$out['purge'] = C\purge($now);
$out['apres'] = array_column(C\all(), 'email');
$out['etat'] = C\get($b)['mail_sent'];
$c = C\save('c@example.org', str_repeat('x', 30000), '203.0.113.3', $now);
$out['tronque'] = strlen(C\get($c)['message']);
$out['mode'] = substr(sprintf('%o', fileperms(C\file_of($c))), -4);
$out['id_invalide'] = [C\get('../../etc/passwd'), C\delete('../x'), C\get('20200101-000000-zzzzzzzz')];
$out['suppression'] = [C\delete($b), C\get($b)];
$out['reste'] = array_column(C\all(), 'email');
echo json_encode($out, JSON_UNESCAPED_UNICODE);
