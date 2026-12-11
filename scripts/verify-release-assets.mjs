import {readFile,readdir,stat} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import assert from 'node:assert/strict';
import {init,parse} from 'es-module-lexer';
import postcss from 'postcss';
import parseValue from 'postcss-value-parser';

function cssReferences(css){
 const references=[];
 function collect(value){
  parseValue(value).walk(node=>{
   if(node.type==='function' && node.value.toLowerCase()==='url'){
    references.push(parseValue.stringify(node.nodes).trim().replace(/^(['"])(.*)\1$/, '$2'));
    return false;
   }
  });
 }
 const stylesheet=postcss.parse(css);
 stylesheet.walkDecls(declaration=>collect(declaration.value));
 stylesheet.walkAtRules('import',rule=>{
  const first=parseValue(rule.params).nodes[0];
  if(first?.type==='string')references.push(first.value);
  else collect(rule.params);
 });
 return references;
}

// Validate every emitted manifest entry, including lazy imports, not only the
// initial homepage graph. This runs after asset routing and retention.
export async function verifyReleaseAssets(root=process.cwd(),sharedImages=false){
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
 // Include emitted chunks even when they are reached through a runtime URL.
 for(const dir of new Set([...files].filter(file=>file.endsWith('.js')).map(file=>file.slice(0,file.lastIndexOf('/'))))){
  for(const name of await readdir(resolve(client,dir))){
   if(/\.m?js$/.test(name))files.add(dir+'/'+name);
  }
 }
 await init;
 for(const file of files){
  const physicalFile=sharedImages?file.replace(/^assets\/[a-f0-9-]{36}\/([\w.-]+\.webp)$/,'assets/shared-webp/$1'):file;
  const path=resolve(client,physicalFile);
  assert.ok(path.startsWith(client+sep),'Asset outside client directory: '+file);
  const info=await stat(path);
  assert.ok(info.isFile()&&info.size>0,'Missing or empty asset: '+file);
  if(/\.(?:m?js|css)$/i.test(file)){
   const bytes=await readFile(path,'utf8');
   assert.ok(!/^\s*(?:<!doctype html|<html\b)/i.test(bytes),'HTML instead of asset: '+file);
   const script=/\.m?js$/i.test(file);
   const refs=script?parse(bytes)[0].flatMap(item=>{
    if(item.n)return [item.n];
    if(item.d<0)return [];
    const expression=bytes.slice(item.s,item.e);
    const literal=/^`([^$`\\]+)`$/.exec(expression);
    return literal?[literal[1]]:[];
   }):cssReferences(bytes);
   for(const ref of refs){
    if(!ref || ref.startsWith('#') || /^(?:data:|blob:|https?:|\/\/)/i.test(ref))continue;
    assert.ok(!script||/^(?:\.|\/)/.test(ref),'Unresolved module '+ref+' in '+file);
    const url=new URL(ref,'https://build.invalid/'+file);
    const physical=decodeURIComponent(url.pathname).replace(/^\/api\/lv-assets-([a-f0-9-]{36})\//,'/assets/$1/').replace(/^\/api\/site-assets\//,'/assets/');
    files.add(physical.slice(1));
   }
  }
 }
 return {modules:entries.length,files:files.size};
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname)
 console.log('Release asset integrity:',await verifyReleaseAssets(process.cwd(),process.argv.includes('--shared-images')));
