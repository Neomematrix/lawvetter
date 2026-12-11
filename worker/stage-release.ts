// This handler only reads files named in the candidate build's own catalog.
// The publisher cannot supply bytes, asset paths, bucket keys or target URLs.
type Catalog = {release:string; files:{name:string; source:string; sha256:string; type:string}[]};
const headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex'};
const reply=(message:string,status:number)=>new Response(message,{status,headers});

async function digest(bytes:ArrayBuffer){
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function stageRelease(request:Request,assets:Fetcher,bucket:R2Bucket,secret:string|undefined){
 const url=new URL(request.url);
 const seal=/^\/api\/internal\/release-seal\/([0-9a-f-]{36})$/.exec(url.pathname);
 if(!secret || request.method!==(seal?'GET':'POST'))return reply('Unavailable',404);
 const actual=await digest(new TextEncoder().encode(request.headers.get('Authorization')||'').buffer);
 const expected=await digest(new TextEncoder().encode('Bearer '+secret).buffer);
 if(actual!==expected)return reply('Unavailable',404);
 if(url.pathname==='/api/internal/release-lock'){
  const id=request.headers.get('X-Release-Transaction');
  if(!id||!/^[0-9a-f-]{36}$/.test(id))return reply('Invalid transaction',400);
  const key='client-releases/control/publisher-lock';
  const current=await bucket.get(key);
  const owner=current?await current.text():'';
  const acquire=url.searchParams.get('action')==='acquire';
  if(!acquire&&url.searchParams.get('action')!=='release')return reply('Unknown action',400);
  if(acquire?!!owner:owner!==id)return reply('Release ownership conflict',409);
  const saved=await bucket.put(key,acquire?id:'',{onlyIf:current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'}});
  return saved?reply('OK',200):reply('Concurrent publication',409);
 }
 if(seal){
  const stored=await bucket.get('client-releases/v1/'+seal[1]+'/_verified.json');
  return stored?new Response(stored.body,{headers:{...headers,'Content-Type':'application/json'}}):reply('Missing seal',404);
 }
 const response=await assets.fetch(new Request(new URL('/client-release-catalog.json',url.origin)));
 if(response.status!==200)return reply('Missing catalog',503);
 const catalog:Catalog=await response.json();
 if(!/^[a-f0-9-]{36}$/.test(catalog.release)||!Array.isArray(catalog.files)||!catalog.files.length||catalog.files.length>4096)return reply('Invalid catalog',503);
 const prefix='client-releases/v1/'+catalog.release+'/';
 const objectKey=(name:string)=>/^shared-css\/[0-9a-f]{64}\.css$/.test(name)?'client-releases/'+name:prefix+name;
 const part=url.searchParams.get('part');
 const catalogText=JSON.stringify(catalog);
 const batchSize=24,groups=Math.ceil(catalog.files.length/batchSize);
 const fingerprint=await digest(new TextEncoder().encode(catalogText).buffer);
 const receiptPrefix=prefix+'_receipts/'+fingerprint+'/';
 if(part?.startsWith('group-')){
  const index=Number(part.slice(6));
  if(!Number.isInteger(index)||index<0||index>=groups)return reply('Invalid group',400);
  for(const file of catalog.files.slice(index*batchSize,(index+1)*batchSize)){
   const object=await bucket.get(objectKey(file.name));
   if(!object||object.httpMetadata?.contentType!==file.type||await digest(await object.arrayBuffer())!==file.sha256)return reply('Unverified asset',409);
  }
  await bucket.put(receiptPrefix+index,'verified',{onlyIf:{etagDoesNotMatch:'*'}});
  return reply('Verified group',200);
 }
 if(part==='seal'){
  const receipts=await bucket.list({prefix:receiptPrefix,limit:groups+1});
  if(receipts.truncated||receipts.objects.length!==groups)return reply('Incomplete release',409);
  const sealKey=prefix+'_verified.json';
  await bucket.put(sealKey,catalogText,{onlyIf:{etagDoesNotMatch:'*'}});
  if(await (await bucket.get(sealKey))?.text()!==catalogText)return reply('Conflicting release seal',409);
  return reply(catalog.release,200);
 }
 if(part===null||!/^\d+$/.test(part))return reply('Invalid part',400);
 const file=catalog.files[Number(part)];
 if(!file)return reply('Unknown part',404);
 const key=objectKey(file.name);
 const source=await assets.fetch(new Request(new URL(file.source,url.origin)));
 if(source.status!==200)return reply('Missing build asset',409);
 const bytes=await source.arrayBuffer();
 if(await digest(bytes)!==file.sha256)return reply('Build digest mismatch',409);
 await bucket.put(key,bytes,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{sha256:file.sha256},httpMetadata:{contentType:file.type}});
 const stored=await bucket.get(key);
 if(!stored||await digest(await stored.arrayBuffer())!==file.sha256||stored.httpMetadata?.contentType!==file.type)return reply('Archive verification failed',409);
 return reply('Verified',200);
}
