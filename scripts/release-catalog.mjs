import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {extname} from 'node:path';

const root='dist/client';
const manifest=JSON.parse(await readFile(root+'/.vite/manifest.json'));
const releases=new Set(Object.values(manifest).map(entry=>entry.file.split('/')[1]));
if(releases.size!==1)throw Error('Expected one release in client manifest');
const [release]=releases;
if(!/^[a-f0-9-]{36}$/.test(release))throw Error('Unexpected release directory');
const types={'.js':'text/javascript','.css':'text/css','.webp':'image/webp','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.avif':'image/avif'};
const files=[];
const sharedStyles=new Set();
for(const name of (await readdir(root+'/assets/'+release)).sort()){
 if(!/^[\w@.-]+$/.test(name)||!types[extname(name)])throw Error('Unsupported release file '+name);
 const source='/assets/'+(extname(name)==='.webp'?'shared-webp':release)+'/'+name;
 const bytes=await readFile(root+'/assets/'+release+'/'+name);
 if(extname(name)==='.css'){
  for(const match of bytes.toString().matchAll(/\/api\/site-assets\/(shared-css\/[0-9a-f]{64}\.css)/g))sharedStyles.add(match[1]);
 }
 files.push({name,source,sha256:createHash('sha256').update(bytes).digest('hex'),type:types[extname(name)]});
}
for(const name of [...sharedStyles].sort()){
 const source='/assets/'+name;
 const sha256=createHash('sha256').update(await readFile(root+source)).digest('hex');
 if(name!=='shared-css/'+sha256+'.css')throw Error('Shared stylesheet digest mismatch: '+name);
 files.push({name,source,sha256,type:'text/css'});
}
await writeFile(root+'/client-release-catalog.json',JSON.stringify({release,files}));
