import {readFile,stat} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import assert from 'node:assert/strict';

// Validate every emitted manifest entry, including lazy imports, not only the
// initial homepage graph. This runs after asset routing and retention.
export async function verifyReleaseAssets(root=process.cwd()){
 const client=resolve(root,'dist/client');
 const manifest=JSON.parse(await readFile(resolve(client,'.vite/manifest.json'),'utf8'));
 const entries=Object.entries(manifest);
 assert.ok(entries.length,'Empty client manifest');
 const files=new Set();
 for(const [key,entry] of entries){
  assert.ok(typeof entry.file==='string'&&entry.file.length,'Missing file for '+key);
  for(const dependency of [...(entry.imports||[]),...(entry.dynamicImports||[])])
   assert.ok(Object.hasOwn(manifest,dependency),'Missing dependency '+dependency+' from '+key);
  for(const file of [entry.file,...(entry.css||[]),...(entry.assets||[])])files.add(file);
 }
 for(const file of files){
  const path=resolve(client,file);
  assert.ok(path.startsWith(client+sep),'Asset outside client directory: '+file);
  const info=await stat(path);
  assert.ok(info.isFile()&&info.size>0,'Missing or empty asset: '+file);
  if(/\.(?:m?js|css)$/i.test(file)){
   const bytes=await readFile(path,'utf8');
   assert.ok(!/^\s*(?:<!doctype html|<html\b)/i.test(bytes),'HTML instead of asset: '+file);
  }
 }
 return {modules:entries.length,files:files.size};
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname)
 console.log('Release asset integrity:',await verifyReleaseAssets());
