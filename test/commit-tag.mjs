// Vérification du hook commit-msg : il doit poser le trailer tout seul dans le
// cas courant, et ne bloquer que là où un humain doit trancher.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BIN = path.join(process.cwd(), 'src', 'plan', 'commitStepTag.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'steptag-'));
fs.mkdirSync(path.join(root, '.planning'), { recursive: true });
fs.writeFileSync(path.join(root, '.planning/plan-map.json'),
  JSON.stringify({ _doc: 'ignoré', scopes: { matching: 'D', notes: '·' } }));

const msgFile = path.join(root, 'MSG');
/** @returns {{code:number, msg:string}} */
function run(message) {
  fs.writeFileSync(msgFile, message);
  let code = 0;
  try {
    execFileSync('node', [BIN, msgFile, root], { stdio: ['ignore', 'ignore', 'ignore'] });
  } catch (e) { code = e.status ?? 1; }
  return { code, msg: fs.readFileSync(msgFile, 'utf8') };
}

// Cas courant : le trailer est écrit sans rien demander.
let r = run('fix(matching): seuil\n');
assert.equal(r.code, 0, 'un scope connu ne doit pas bloquer');
assert.match(r.msg, /^Step: D$/m, 'le trailer doit être posé');
// Sans ligne vide, git lit « fix(matching): seuil Step: D » comme sujet.
assert.equal(r.msg, 'fix(matching): seuil\n\nStep: D\n', 'une ligne vide doit séparer sujet et trailer');

// `git commit -v` : tout ce qui suit la ligne de ciseaux est jeté par git, le
// trailer doit donc se poser au-dessus.
r = run('fix(matching): verbeux\n\n# Commentaire\n# ------------------------ >8 ------------------------\n# Ne pas modifier.\ndiff --git a/f b/f\n');
assert.equal(r.code, 0);
assert.ok(r.msg.indexOf('Step: D') !== -1 && r.msg.indexOf('Step: D') < r.msg.indexOf('>8'),
  'le trailer doit précéder la ligne de ciseaux');

// Hors plan : la valeur '·' est légitime.
r = run('docs(notes): une idée\n');
assert.equal(r.code, 0);
assert.match(r.msg, /^Step: ·$/m, "le hors-plan doit être marqué '·'");

// Scope inconnu : c'est une décision, on bloque.
r = run('feat(nouveau): truc\n');
assert.equal(r.code, 1, 'un scope absent de la table doit bloquer');

// Pas de scope conventionnel : on bloque aussi.
assert.equal(run('un commit sans scope\n').code, 1);

// ...sauf si l'auteur déclare explicitement le hors-plan.
r = run('un commit sans scope\n\nStep: ·\n');
assert.equal(r.code, 0, "l'échappatoire explicite doit passer");

// Un Step invalide écrit à la main ne passe pas en douce.
assert.equal(run('fix(matching): x\n\nStep: ZZ\n').code, 1);

// Idempotent : pas de second trailer sur un message déjà tagué.
r = run('fix(matching): y\n\nStep: D\n');
assert.equal(r.code, 0);
assert.equal((r.msg.match(/^Step:/gm) || []).length, 1, 'un seul trailer');

// Commits fabriqués par git : jamais touchés.
for (const s of ['Merge branch \'br\'', 'Revert "fix(matching): x"', 'fixup! fix(matching): x']) {
  r = run(s + '\n');
  assert.equal(r.code, 0, `${s} ne doit pas bloquer`);
  assert.doesNotMatch(r.msg, /^Step:/m, `${s} ne doit pas être tagué`);
}

// Le trailer se range avec les autres, pas au milieu du corps.
r = run('fix(matching): z\n\nCorps.\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n');
assert.equal(r.code, 0);
assert.match(r.msg, /Co-Authored-By:[^\n]*\nStep: D\n$/, 'le trailer doit finir le message');

// De bout en bout, dans un vrai dépôt : git doit relire `Step` comme un trailer
// et garder le sujet intact, avec `-m` comme avec `-v`.
{
  const g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  g('init', '-q');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  fs.mkdirSync(path.join(root, '.githooks'));
  fs.writeFileSync(path.join(root, '.githooks', 'commit-msg'),
    `#!/bin/sh\nexec "${process.execPath}" "${BIN}" "$1"\n`, { mode: 0o755 });
  g('config', 'core.hooksPath', '.githooks');
  const editor = path.join(root, 'editor.sh');
  fs.writeFileSync(editor, "#!/bin/sh\n{ printf 'fix(matching): verbeux\\n'; cat \"$1\"; } > \"$1.n\" && mv \"$1.n\" \"$1\"\n", { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'f'), '1\n');
  g('add', 'f');
  g('commit', '-q', '-m', 'fix(matching): seuil');
  assert.equal(g('log', '-1', '--format=%s').trim(), 'fix(matching): seuil', 'le sujet ne doit pas absorber le trailer');
  assert.equal(g('log', '-1', '--format=%(trailers:key=Step,valueonly)').trim(), 'D', 'git doit lire Step comme trailer');
  fs.writeFileSync(path.join(root, 'f'), '2\n');
  g('add', 'f');
  execFileSync('git', ['commit', '-q', '-v'], { cwd: root, stdio: 'ignore', env: { ...process.env, GIT_EDITOR: editor } });
  assert.equal(g('log', '-1', '--format=%(trailers:key=Step,valueonly)').trim(), 'D', 'commit -v ne doit pas perdre le trailer');
}

// Projet non équipé : le hook s'efface au lieu de bloquer.
fs.rmSync(path.join(root, '.planning/plan-map.json'));
assert.equal(run('n\'importe quoi\n').code, 0, 'sans table, aucun blocage');

fs.rmSync(root, { recursive: true, force: true });
console.log('OK — commitStepTag : 20 assertions vertes');
