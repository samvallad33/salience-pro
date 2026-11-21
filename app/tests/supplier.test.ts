import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import manifest from '../../packages/vestige-dashboard/provenance.json';
const root=path.resolve(import.meta.dirname,'../../packages/vestige-dashboard');
describe('immutable supplier',()=>{
  it('matches all reviewed upstream byte hashes',()=>{
    expect(manifest.files).toHaveLength(195);
    for(const item of manifest.files){
      expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,item.path))).digest('hex')).toBe(item.sha256);
    }
  });
  it('contains only allowlisted source and no excluded hosts, fonts or build assets',()=>{
    const actual=fs.readdirSync(path.join(root,'src'),{recursive:true}).map(String).filter(p=>fs.statSync(path.join(root,'src',p)).isFile()).map(p=>'src/'+p.split(path.sep).join('/')).sort();
    expect(actual).toEqual(manifest.files.filter(f=>f.path.startsWith('src/')).map(f=>f.path).sort());
    for(const excluded of ['src/app.html','src/routes/+layout.svelte','build','static'])expect(fs.existsSync(path.join(root,excluded))).toBe(false);
  });
  it('keeps the exact approved pin and attribution aliases',()=>{
    expect(manifest.upstream_commit).toBe('ef95ca71da60fa8e9ddb93d6c580ade84d58274a');
    for(const f of manifest.files) for(const a of f.authors)expect(['<samvalladares21@gmail.com>','<liverpool1.fan10@gmail.com>','<143034159+samvallad33@users.noreply.github.com>']).toContain(a);
  });
});
