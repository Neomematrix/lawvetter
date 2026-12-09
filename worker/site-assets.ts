// Use the live API dispatch path for release assets. Static requests can remain
// pinned to an older hosting Worker after a publication.
export async function siteAssetResponse(request:Request,assets:Fetcher,archive?:R2Bucket):Promise<Response|null>{
 const url=new URL(request.url);
 if(!['GET','HEAD'].includes(request.method))return null;
 const released=/^\/api\/lv-assets-([0-9a-f-]{36})\//.exec(url.pathname);
 if(!released&&!url.pathname.startsWith('/api/site-assets/'))return null;
 url.pathname=released?url.pathname.replace(released[0],'/assets/'+released[1]+'/'):url.pathname.replace('/api/site-assets/','/assets/');
 const failureHeaders={'Cache-Control':'no-store','CDN-Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'};
 let response:Response;
 try{
  // Only allow compiled public asset keys; never expose arbitrary bucket objects.
  const key=released?url.pathname.slice('/assets/'.length):'';
  if(archive&&released&&/^[0-9a-f-]{36}\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:m?js|css|woff2?|png|jpe?g|webp|avif|svg)$/.test(key)&&!key.includes('..')){
   const object=request.method==='HEAD'?await archive.head('release-assets/v1/'+key):await archive.get('release-assets/v1/'+key);
   if(object){
    const headers=new Headers();
    object.writeHttpMetadata(headers);
    headers.set('ETag',object.httpEtag);
    headers.set('X-Content-Type-Options','nosniff');
    response=new Response('body' in object?object.body as ReadableStream:null,{headers});
   }else response=await assets.fetch(new Request(url,request));
  }else response=await assets.fetch(new Request(url,request));
 }
 catch(error){
  console.error('Release asset fetch unavailable',url.pathname,error instanceof Error?error.name:'Unknown error');
  return new Response(request.method==='HEAD'?null:'Asset temporarily unavailable',{status:503,headers:failureHeaders});
 }
 // A hosting fallback may return an HTML document with HTTP 200 for a
 // missing chunk. Never serve that as a script or cache it as an asset.
 const mime=(response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
 const script=/\.(?:m?js)$/.test(url.pathname),css=/\.css$/.test(url.pathname);
 const invalidMime=script?!/^(?:text|application)\/(?:javascript|ecmascript|x-javascript)$/.test(mime):css?mime!=='text/css':mime==='text/html';
 if(response.status===200&&invalidMime){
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
   return cached;
  }
  return response;
 }
 const failure=new Response(response.body,response);
 failure.headers.set('Cache-Control','no-store');
 failure.headers.set('CDN-Cache-Control','no-store');
 return failure;
}
