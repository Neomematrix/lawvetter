import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
function compile(file){
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,Request,Response,Headers,URL,TextEncoder,crypto,Uint8Array,console});
 return exports;
}
const {stageRelease}=compile('worker/stage-release.ts');
const {siteAssetResponse}=compile('worker/site-assets.ts');
const release='11111111-1111-4111-8111-111111111111';
const bytes=new TextEncoder().encode('export const version=42;');
const digest=createHash('sha256').update(bytes).digest('hex');
const catalog={release,files:[{name:'entry.js',source:'/assets/'+release+'/entry.js',sha256:digest,type:'text/javascript'}]};
function fixture(){
 const entries=new Map();let seq=0;
 const bucket={
  async get(key){return entries.get(key)||null},
  async head(key){return entries.get(key)||null},
  async put(key,value,opts={}){
   const old=entries.get(key);if(opts.onlyIf?.etagDoesNotMatch==='*'&&old)return null;
   if(opts.onlyIf?.etagMatches&&old?.etag!==opts.onlyIf.etagMatches)return null;
   const data=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value);
   const mime=opts.httpMetadata?.contentType||'';
   const etag=String(++seq);
   const obj={size:data.length,etag,httpEtag:etag,httpMetadata:{contentType:mime},get body(){return new Blob([data]).stream()},async text(){return new TextDecoder().decode(data)},async arrayBuffer(){return data.slice().buffer},writeHttpMetadata(h){if(mime)h.set('Content-Type',mime)}};
   entries.set(key,obj);return obj;
  },async list({prefix}){return {truncated:false,objects:[...entries.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}}
 };
 const assets={fetch:async r=>new URL(r.url).pathname==='/client-release-catalog.json'?Response.json(catalog):new Response(bytes)};
 const call=(path,method='POST',auth='Bearer local-stage-fixture',transaction)=>stageRelease(new Request('https://staging.invalid/api/internal/'+path,{method,headers:{Authorization:auth,...(transaction?{'X-Release-Transaction':transaction}:{})}}),assets,bucket,'local-stage-fixture');
 return {bucket,assets,call,entries};
}
test('isolated R2 emulator: reject unauthenticated requests; cannot seal incomplete archive; complete verified stage enables old module',async()=>{
 const {bucket,call}=fixture();
 assert.equal((await call('stage-release?part=0','POST','Bearer wrong')).status,404);
 assert.equal((await call('stage-release?part=seal')).status,409);
 assert.equal((await call('stage-release?part=0')).status,200);
 assert.equal((await call('stage-release?part=group-0')).status,200);
 const seal=await call('stage-release?part=seal');assert.equal(seal.status,200);assert.equal(await seal.text(),release);
 const s=await call('release-seal/'+release,'GET');assert.deepEqual(await s.json(),catalog);
 for(const prefix of ['/api/lv-assets-','/assets/','/api/site-assets/']){
  const path=prefix+release+'/entry.js';
  const r=await siteAssetResponse(new Request('https://staging.invalid'+path),{fetch(){throw Error('old hosting unavailable')}},bucket);
  assert.equal(r.status,200);assert.equal(await r.text(),new TextDecoder().decode(bytes));
 }
});
test('isolated R2 emulator: lock serializes release ownership',async()=>{
 const {call}=fixture(),a='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 assert.equal((await call('release-lock?action=acquire','POST','Bearer local-stage-fixture',a)).status,200);
 assert.equal((await call('release-lock?action=acquire','POST','Bearer local-stage-fixture',b)).status,409);
 assert.equal((await call('release-lock?action=release','POST','Bearer local-stage-fixture',b)).status,409);
 assert.equal((await call('release-lock?action=release','POST','Bearer local-stage-fixture',a)).status,200);
});
test('archive must not serve wrong MIME or empty CSS as immutable success',async()=>{
 const {bucket}=fixture();
 await bucket.put('client-releases/v1/'+release+'/style.css','<html>bad</html>',{httpMetadata:{contentType:'text/html'}});
 const r=await siteAssetResponse(new Request('https://staging.invalid/api/lv-assets-'+release+'/style.css'),{fetch:async()=>new Response('missing',{status:404})},bucket);
 assert.notEqual(r.status,200);
});
