// Le binaire cockpit-generate : seul point d'entrée des projets consommateurs,
// il doit écrire la page là où on le lui dit, `--out` avant ou après la racine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(here, '..', 'src', 'cli.js');
const fixture = path.join(here, 'fixtures', 'mini');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-cli-'));

const run = (...args) => execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

const a = path.join(out, 'a', 'cockpit.html');
let log = run(fixture, '--out', a);
assert.ok(fs.existsSync(a), '--out après la racine : fichier écrit, dossiers créés');
assert.match(fs.readFileSync(a, 'utf8'), /^<!doctype html>/);
assert.match(log, /fixture-co/, 'le résumé nomme le projet');
assert.match(log, /phase courante : P1/, 'le résumé donne la phase courante');

const b = path.join(out, 'b.html');
run('--out', b, fixture);
assert.ok(fs.existsSync(b), '--out avant la racine : même résultat');
assert.match(fs.readFileSync(b, 'utf8'), /Cockpit fixture-co/, 'la racine est bien celle passée après --out');

fs.rmSync(out, { recursive: true, force: true });
console.log('OK — cockpit-generate : 6 assertions vertes');
