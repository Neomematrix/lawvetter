// Use the live API dispatch path for release assets. Static requests can remain
// pinned to an older hosting Worker after a publication.
export async function siteAssetResponse(request:Request,assets:Fetcher,archive?:R2Bucket,edge?:{cache:Cache;waitUntil:(work:Promise<void>)=>void}):Promise<Response|null>{
 const url=new URL(request.url);
 if(!['GET','HEAD'].includes(request.method))return null;
 const released=/^\/api\/lv-assets-([0-9a-f-]{36})\//.exec(url.pathname);
 const directImage=/^\/assets\/[0-9a-f-]{36}\/[\w.-]+\.webp$/.test(url.pathname);
 const directRelease=/^\/assets\/[a-f0-9-]{36}\//.test(url.pathname);
 const sharedStyle=/^\/(?:api\/site-assets|assets)\/shared-css\/([0-9a-f]{64}\.css)$/.exec(url.pathname);
 if(!released&&!sharedStyle&&!directRelease&&!directImage&&!url.pathname.startsWith('/api/site-assets/'))return null;
 url.pathname=released?url.pathname.replace(released[0],'/assets/'+released[1]+'/'):url.pathname.replace('/api/site-assets/','/assets/');
 // Only compiled release files can be addressed through this bucket prefix.
 const archived=/^\/assets\/([a-f0-9-]{36})\/([a-zA-Z0-9_@.-]+\.(?:m?js|css|woff2?|webp|png|svg|jpe?g|avif))$/.exec(url.pathname);
 const key=sharedStyle?'client-releases/shared-css/'+sharedStyle[1]:archived?'client-releases/v1/'+archived[1]+'/'+archived[2]:null;
 // Cache only complete, public, versioned modules read from the immutable archive.
 // The normalized key carries no cookies, credentials or visitor query parameters.
 const module = archived && /\.m?js$/.test(archived[2]);
 const cacheKey = module && edge && request.method==='GET' &&
  !['range','if-match','if-none-match','if-modified-since','if-unmodified-since'].some(name=>request.headers.has(name))
  ? new Request(url.origin+'/api/lv-assets-'+archived[1]+'/'+archived[2]) : null;
 if(cacheKey && edge){
  const cached=await edge.cache.match(cacheKey).catch(()=>undefined);
  if(cached)return cached;
 }
 if(archive && key){
  let object:R2Object|null=null;
  try{object=request.method==='HEAD'?await archive.head(key):await archive.get(key);}
  catch{console.error('Release archive unavailable',url.pathname);}
  if(object){
   const headers=new Headers({'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','ETag':object.httpEtag});
   object.writeHttpMetadata(headers);
   headers.set('Content-Length',String(object.size));
   const mime=(headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
   const stylesheet=/\.css$/i.test(url.pathname);
   const validAsset=object.size>0 && (module
    ? /^(?:text|application)\/(?:javascript|ecmascript|x-javascript)$/.test(mime)
    : stylesheet ? mime==='text/css' : !!mime && mime!=='text/html');
   if(validAsset){
    const result=new Response('body' in object ? (object as R2ObjectBody).body : null,{headers});
    if(cacheKey && edge)edge.waitUntil(edge.cache.put(cacheKey,result.clone()).catch(()=>{}));
    return result;
   }
   console.error('Invalid archived release asset',url.pathname);
   if('body' in object)void (object as R2ObjectBody).body.cancel().catch(()=>{});
  }
 }
 url.pathname=url.pathname.replace(/^\/assets\/[0-9a-f-]{36}\/([\w.-]+\.webp)$/,'/assets/shared-webp/$1');
 const failureHeaders={'Cache-Control':'no-store','CDN-Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'};
 let response:Response;
 try{response=await assets.fetch(new Request(url,request));}
 catch(error){
  console.error('Release asset fetch unavailable',url.pathname,error instanceof Error?error.name:'Unknown error');
  return new Response(request.method==='HEAD'?null:'Asset temporarily unavailable',{status:503,headers:failureHeaders});
 }
 // A hosting fallback may return an HTML document with HTTP 200 for a
 // missing chunk. Never serve that as a script or cache it as an asset.
 const mime=(response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
 const script=/\.(?:m?js)$/.test(url.pathname),css=/\.css$/.test(url.pathname);
 const invalidMime=script?!/^(?:text|application)\/(?:javascript|ecmascript|x-javascript)$/.test(mime):css?mime!=='text/css':mime==='text/html';
 if(((response.status===200||response.status===206)&&invalidMime)||
    ((script||css)&&response.status>=300&&response.status<400&&response.status!==304)){
  console.error('Release asset content type mismatch',url.pathname,mime||'missing');
  void response.body?.cancel().catch(()=>{});
  return new Response(request.method==='HEAD'?null:'Invalid asset response',{status:502,headers:failureHeaders});
 }
 if(response.status<400){
  // Only immutable release URLs may bypass revalidation. Never apply this to
  // HTML, account/API responses, mutable public files, or failed asset fetches.
  if(released&&response.status===200&&!response.headers.has('Set-Cookie')&&
   /\.(?:js|css|woff2?|png|jpe?g|webp|avif|svg)$/.test(url.pathname)&&
   !/text\/html/i.test(response.headers.get('Content-Type')||'')){
   const cached=new Response(response.body,response);
   cached.headers.set('Cache-Control','public, max-age=31536000, immutable');
   cached.headers.set('CDN-Cache-Control','public, max-age=31536000, immutable');
   return cached;
  }
  return response;
 }
 if(released&&(script||css))console.error('Release module fetch failed',url.pathname,response.status);
 const failure=new Response(response.body,response);
 failure.headers.set('Cache-Control','no-store');
 failure.headers.set('CDN-Cache-Control','no-store');
 return failure;
}
