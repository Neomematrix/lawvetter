import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
const exports={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('worker/site-assets.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,Request,Response,Headers,URL});
test('Live asset endpoint fetches the exact compiled file with the correct content type',async()=>{
 let fetched;
 const response=await exports.siteAssetResponse(new Request('https://www.lawvetter.com/api/site-assets/release/index.css?v=1'),{fetch:async req=>{fetched=req;return new Response('body{}',{headers:{'Content-Type':'text/css'}});}});
 assert.equal(fetched.url,'https://www.lawvetter.com/assets/release/index.css?v=1');
 assert.equal(response.headers.get('content-type'),'text/css');
 assert.equal(await response.text(),'body{}');
});
test('Other APIs and mutations are not handled as public assets',async()=>{
 for(const request of [new Request('https://www.lawvetter.com/api/admin'),new Request('https://www.lawvetter.com/api/site-assets/file.js',{method:'POST'})])assert.equal(await exports.siteAssetResponse(request,{fetch(){throw Error('unexpected asset fetch');}}),null);
});
test('Missing assets are never cached as reusable failed module responses',async()=>{
 const response=await exports.siteAssetResponse(new Request('https://www.lawvetter.com/api/site-assets/release/missing.js'),{fetch:async()=>new Response('missing',{status:404,headers:{'Cache-Control':'public, max-age=3600'}})});
 assert.equal(response.status,404);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('CDN-Cache-Control'),'no-store');
});
test('Release-specific API route serves its exact versioned asset',async()=>{
 let fetched;
 const release='11111111-2222-3333-4444-555555555555';
 const response=await exports.siteAssetResponse(new Request('https://www.lawvetter.com/api/lv-assets-'+release+'/entry.js'),{fetch:async req=>{fetched=req;return new Response('export {}',{headers:{'Content-Type':'text/javascript'}});}});
 assert.equal(fetched.url,'https://www.lawvetter.com/assets/'+release+'/entry.js');
 assert.equal(response.status,200);
});

test('Only successful release-addressed assets receive immutable browser caching',async()=>{
 const release='11111111-2222-3333-4444-555555555555';
 const fetchAsset=async(path,status=200,headers={})=>exports.siteAssetResponse(new Request('https://www.lawvetter.com'+path),{fetch:async()=>new Response('asset',{status,headers:{'Content-Type':'text/javascript',...headers}})});
 const current=await fetchAsset('/api/lv-assets-'+release+'/entry.js');
 assert.equal(current.headers.get('Cache-Control'),'public, max-age=31536000, immutable');
 assert.equal(await current.text(),'asset');
 for(const [path,headers]of [
  ['/api/site-assets/entry.js',{}],
  ['/api/lv-assets-'+release+'/entry.js',{'Set-Cookie':'private=session'}],
  ['/api/lv-assets-'+release+'/entry.js',{'Content-Type':'text/html'}],
 ])assert.notEqual((await fetchAsset(path,200,headers)).headers.get('Cache-Control'),'public, max-age=31536000, immutable');
 assert.equal((await fetchAsset('/api/lv-assets-'+release+'/missing.js',404)).headers.get('Cache-Control'),'no-store');
});

test('Release WebP URLs preserve GET, HEAD and range requests after image sharing', async()=>{
 const release='11111111-2222-3333-4444-555555555555';
 for(const path of ['/assets/'+release,'/api/site-assets/'+release,'/api/lv-assets-'+release]){
  for(const method of ['GET','HEAD']){
   const request=new Request('https://www.lawvetter.com'+path+'/photo-hash.webp?v=1',{method,headers:{Range:'bytes=0-10'}});
   await exports.siteAssetResponse(request,{fetch:async incoming=>{
    assert.equal(new URL(incoming.url).pathname,'/assets/shared-webp/photo-hash.webp');
    assert.equal(new URL(incoming.url).search,'?v=1');
    assert.equal(incoming.method,method);
    assert.equal(incoming.headers.get('Range'),'bytes=0-10');
    return new Response(null,{status:206});
   }});
  }
 }
});

test('HTML fallback and wrong MIME types are rejected without caching',async()=>{
 const release='11111111-2222-3333-4444-555555555555';
 for(const [file,type] of [['entry.js','text/html'],['entry.js','text/plain'],['entry.js',''],['style.css','application/javascript']]){
  const response=await exports.siteAssetResponse(new Request('https://www.lawvetter.com/api/lv-assets-'+release+'/'+file),{fetch:async()=>new Response('invalid',{headers:{'Content-Type':type,'Cache-Control':'public, max-age=3600'}})});
  assert.equal(response.status,502);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal(response.headers.get('CDN-Cache-Control'),'no-store');
 }
});
test('Binding errors return an uncached 503 rather than an uncaught exception',async()=>{
 const response=await exports.siteAssetResponse(new Request('https://www.lawvetter.com/api/site-assets/entry.js'),{fetch:async()=>{throw new Error('unavailable');}});
 assert.equal(response.status,503);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
});

test('an earlier release module loads from the archive without the current deployment',async()=>{
 const release='11111111-1111-4111-8111-111111111111';
 const archive={get:async key=>{
  assert.equal(key,'client-releases/v1/'+release+'/lazy.js');
  return {body:'export default 42',size:17,httpEtag:'"v1"',writeHttpMetadata(headers){headers.set('Content-Type','text/javascript');}};
 }};
 for(const prefix of ['/api/lv-assets-','/assets/']){
  const url='https://www.lawvetter.com'+prefix+release+'/lazy.js';
  const response=await exports.siteAssetResponse(new Request(url),{fetch(){throw Error('missing deployment');}},archive);
  assert.equal(await response.text(),'export default 42');
  assert.equal(response.headers.get('Content-Type'),'text/javascript');
 }
});

test('a warm versioned module stays available when archive and binding go offline',async()=>{
 const url='https://www.lawvetter.com/api/lv-assets-11111111-1111-4111-8111-111111111111/lazy.js';
 const copies=new Map(),pending=[];
 const edge={cache:{match:async req=>copies.get(req.url)?.clone(),put:async(req,res)=>{copies.set(req.url,res);}},waitUntil:work=>pending.push(work)};
 const binding={fetch(){throw Error('offline');}};
 const archive={get:async()=>({body:'export {}',size:9,httpEtag:'"1"',writeHttpMetadata(h){h.set('Content-Type','text/javascript');}})};
 await exports.siteAssetResponse(new Request(url+'?v=1'),binding,archive,edge);
 await Promise.all(pending);
 const recovered=await exports.siteAssetResponse(new Request(url),binding,undefined,edge);
 assert.equal(await recovered.text(),'export {}');
 assert.equal(copies.size,1);
});

test('Invalid archive CSS, empty assets and HTML fallback cannot become immutable successes',async()=>{
 const release='11111111-1111-4111-8111-111111111111';
 for(const [path,size,mime] of [
  ['/api/lv-assets-'+release+'/style.css',15,'text/html'],
  ['/api/lv-assets-'+release+'/style.css',0,'text/css'],
  ['/api/site-assets/shared-css/'+'a'.repeat(64)+'.css',15,'text/plain'],
  ['/assets/'+release+'/photo.webp',15,'text/html'],
  ['/assets/'+release+'/photo.webp',0,'image/webp'],
  ['/api/lv-assets-'+release+'/entry.js',0,'text/javascript'],
 ]){
  const archive={get:async()=>({size,httpEtag:'"bad"',body:new ReadableStream({start(c){c.close()}}),writeHttpMetadata(h){h.set('Content-Type',mime)}})};
  const result=await exports.siteAssetResponse(new Request('https://www.lawvetter.com'+path),{fetch:async()=>new Response('missing',{status:404})},archive);
  assert.equal(result.status,404);
  assert.equal(result.headers.get('Cache-Control'),'no-store');
 }
});
