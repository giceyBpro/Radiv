// Archive des messages de contact : enregistrement, état d'envoi, purge à 6 mois, troncature, droits, identifiants piégés, suppression.
// Usage: node tests/test-contact-archive.js
const { execFileSync } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
let pass = 0; let fail = 0;
const t = (n, c, d = '') => { if (c) { pass += 1; console.log(`OK    ${n}`); } else { fail += 1; console.log(`ÉCHEC ${n} ${d}`); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contact-archive-'));
const o = JSON.parse(execFileSync('php', [path.join(__dirname, 'contact-archive-cli.php'), dir], { encoding: 'utf8' }));
t('deux messages enregistrés (le plus récent en premier)', o.avant.length === 2 && o.avant[0] === 'b@example.org', JSON.stringify(o.avant));
t('purge : le message de plus de 6 mois est supprimé, celui de 100 jours reste', o.purge === 1 && JSON.stringify(o.apres) === '["b@example.org"]', JSON.stringify(o));
t('état de l\'envoi du courriel mémorisé (échec)', o.etat === false);
t('message très long tronqué (20 000 caractères)', o.tronque === 20000, String(o.tronque));
t('fichiers en 0600 (lecture réservée)', o.mode === '0600', o.mode);
t('identifiants piégés refusés (get, delete)', o.id_invalide[0] === null && o.id_invalide[1] === false && o.id_invalide[2] === null, JSON.stringify(o.id_invalide));
t('suppression d\'un message', o.suppression[0] === true && o.suppression[1] === null && JSON.stringify(o.reste) === '["c@example.org"]', JSON.stringify(o));
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} réussis, ${fail} échec(s)`); process.exit(fail ? 1 : 0);
