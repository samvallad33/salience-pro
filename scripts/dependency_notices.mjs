// Inventory exact installed artifacts. Never infer a copyright from an author field.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'app/package-lock.json')));
const rows = [], notices = [];
for (const [location, record] of Object.entries(lock.packages)) {
  if (!location.startsWith('node_modules/')) continue;
  const dir = path.join(root, 'app', location);
  if (!fs.existsSync(dir)) continue; // Other platforms' optional binaries stay in the lockfile.
  const metadata = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
  const files = fs.readdirSync(dir).filter(n => /^(license|copying|notice|third.party.license)/i.test(n) && fs.statSync(path.join(dir, n)).isFile());
  if (files.length === 0) files.push('package.json');
  if (['is-reference', 'locate-character', 'stackback'].includes(metadata.name)) files.push('README.md');
  if (metadata.name === 'stackback') files.push('formatstack.js');
  const evidence = files.map(file => {
    const bytes = fs.readFileSync(path.join(dir, file));
    notices.push(`\n===== ${metadata.name}@${metadata.version}: ${file} =====\n${bytes.toString()}`);
    return {file, sha256: crypto.createHash('sha256').update(bytes).digest('hex')};
  });
  rows.push({name: metadata.name, version: metadata.version, license: metadata.license,
    integrity: record.integrity, development: !!record.dev, evidence});
}
fs.mkdirSync(path.join(root, 'docs/licenses'), {recursive:true});
fs.writeFileSync(path.join(root, 'docs/licenses/npm-inventory.json'), JSON.stringify({
  lock_sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'app/package-lock.json'))).digest('hex'),
  scope: 'Installed Mac ARM spike dependencies; other platform artifacts remain distribution gates.', packages: rows
}, null, 2)+'\n');
fs.writeFileSync(path.join(root, 'docs/licenses/npm-notices.txt'), notices.join('\n'));
console.log(`Inventoried ${rows.length} installed artifacts and preserved their shipped notices.`);
