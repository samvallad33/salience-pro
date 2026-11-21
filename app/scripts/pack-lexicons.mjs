import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const dataDir = 'C:/Users/Sam/.gemini/antigravity/worktrees/vestige/check_connection/crates/vestige-core/data';
const outDir = path.resolve('public/data/lexicons');
fs.mkdirSync(outDir, { recursive: true });

const files = [
  ['conceptnet', 'conceptnet-5.7-4rel.tsv'],
  ['roget', 'roget/10681-body.txt'],
  ['wikidata', 'wikidata-cc0-4rel.tsv'],
  ['geo_country', 'geonames/countryInfo.txt'],
  ['geo_admin1', 'geonames/admin1CodesASCII.txt'],
  ['geo_cities', 'geonames/cities15000.txt'],
  ['wn_noun', 'wordnet-3.1/data.noun'],
  ['wn_verb', 'wordnet-3.1/data.verb'],
  ['wn_adj', 'wordnet-3.1/data.adj'],
  ['wn_adv', 'wordnet-3.1/data.adv'],
];

let totalRaw = 0, totalGz = 0;
for (const [key, rel] of files) {
  const src = path.join(dataDir, rel);
  const raw = fs.readFileSync(src);
  const gz = zlib.gzipSync(raw, { level: 9 });
  const dst = path.join(outDir, `${key}.gz`);
  fs.writeFileSync(dst, gz);
  totalRaw += raw.length;
  totalGz += gz.length;
  console.log(`${key.padEnd(12)} ${(raw.length/1048576).toFixed(2)} MB -> ${(gz.length/1048576).toFixed(2)} MB`);
}
console.log(`TOTAL: ${(totalRaw/1048576).toFixed(2)} MB raw -> ${(totalGz/1048576).toFixed(2)} MB gzip`);
