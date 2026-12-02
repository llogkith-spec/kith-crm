// Puts the repo's 4 Apps Script files into the "KITH whatsapp" project (run by .github/workflows/apps-script-deploy.yml).
// The project was pulled into ./as first; each repo file overwrites the project file whose NAME matches it.
// Stops (nothing pushed) if a file is missing, a stranger file is in the project (e.g. kith-feeds), or the 4 don't load together.
const fs = require('fs'), path = require('path'), vm = require('vm');
const cfg = JSON.parse(fs.readFileSync('apps-script.json', 'utf8'));
const dir = 'as';
const code = fs.readdirSync(dir).filter(f => /\.(js|gs)$/.test(f));
const fail = m => { console.error('✗ ' + m); process.exit(1); };
const used = new Set();
for (const [repoFile, key] of Object.entries(cfg.files)) {
  const hit = code.filter(f => f.toLowerCase().replace(/[\s_]+/g, '-').includes(key));
  if (hit.length !== 1) fail(`project file for ${repoFile} (name containing "${key}"): found ${hit.length} — ${hit.join(', ') || 'none'}`);
  const src = fs.readFileSync(repoFile, 'utf8');
  if (!new RegExp('^/\\* ' + key.toUpperCase().replace('-', '[- ]?'), 'i').test(src)) fail(`${repoFile} line 1 doesn't say ${key.toUpperCase()}`);
  fs.writeFileSync(path.join(dir, hit[0]), src);
  used.add(hit[0]); console.log(`✓ ${repoFile} → ${hit[0]}`);
}
const extra = code.filter(f => !used.has(f) && !cfg.allowedExtra.some(a => f.toLowerCase().startsWith(a)));
if (extra.length) fail('unexpected file(s) in the project — remove them first: ' + extra.join(', '));
// all project code must load together (one global scope in Apps Script)
const all = code.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n;\n');
try { new vm.Script(all); } catch (e) { fail('the project files clash or don\'t parse: ' + e.message); }
console.log('✓ ' + code.length + ' files load together');
