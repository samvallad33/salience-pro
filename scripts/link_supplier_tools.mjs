import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const link=path.join(root,'packages/vestige-dashboard/node_modules');
const target=path.join(root,'app/node_modules');
if(fs.existsSync(link)){
 if(fs.realpathSync(link)!==fs.realpathSync(target))throw new Error('Existing supplier tool directory belongs to another install');
}else fs.symlinkSync(path.relative(path.dirname(link),target),link,'junction');
console.log('Private supplier tests resolve the locked app dependencies.');
