const publisherUserAgent = 'lawvetter-release-lock/1.0 (+https://lawvetter.com)';

// The caller owns the release lock and supplies the long-lived browser session.
// Deployments use saved Site versions, so restoring the previous version does
// not rebuild its modules or rerun migrations.
export async function publishVerifiedRelease({previous,candidate,stage,liveBuild,deploy,verifyBrowser}) {
 if(!previous?.build || !candidate?.build || !candidate.release || !previous.version || !candidate.version ||
    previous.build===candidate.build || previous.version===candidate.version)
  throw Error('Two distinct, identified release versions are required');
 if(await liveBuild()!==previous.build)throw Error('Production changed before staging');
 const sealed=await stage(candidate);
 if(sealed!==candidate.release)throw Error('Candidate archive is incomplete');
 await verifyBrowser(candidate,'preview');
 if(await liveBuild()!==previous.build)throw Error('Production changed while validating the candidate');
 try{
  await deploy(candidate.version);
  if(await liveBuild()!==candidate.build)throw Error('Candidate build is not active');
  await verifyBrowser(candidate,'production');
 }catch(error){
  const active=await liveBuild();
  if(active===candidate.build){
   await deploy(previous.version);
   if(await liveBuild()!==previous.build)throw Error('Rollback did not restore the previous build',{cause:error});
   await verifyBrowser(previous,'restored');
  }else if(active!==previous.build){
   throw Error('A different build is active; release ownership must be reconciled',{cause:error});
  }
  throw error;
 }
}

// Adapter for the managed Sites publishing runtime. This is the sole step that
// changes public traffic. Stage and browser verification run outside this call.
export function sitesVersionDeployer(tools,projectId){
 async function result(call){
  const response=await call;
  if(response.isError || !response.structuredContent)throw Error('Sites deployment operation failed');
  return response.structuredContent;
 }
 return async versionId=>{
  let deployment=await result(tools.mcp__codex_apps__sites_deploy_site_version({project_id:projectId,version_id:versionId}));
  while(['pending','building','publishing'].includes(deployment.status)){
   await new Promise(resolve=>setTimeout(resolve,2000));
   deployment=await result(tools.mcp__codex_apps__sites_get_deployment_status({project_id:projectId,deployment_id:deployment.id}));
  }
  if(deployment.status!=='succeeded'||deployment.version_id!==versionId)throw Error('Site version publication failed');
 };
}

// The preview must run the exact saved artifact with the production R2 binding.
// Compare the seal visible at the live origin to guard against an isolated
// preview bucket. A failed comparison leaves production at the prior version.
export async function stageHostedCandidate({preview,live,secret,catalog}){
 if(!secret||new URL(preview).protocol!=='https:'||new URL(live).protocol!=='https:')throw Error('Authenticated HTTPS staging is required');
 const request=async (base,path,options={})=>fetch(new URL(path,base),{redirect:'error',cache:'no-store',...options});
 const remote=await request(preview,'/client-release-catalog.json');
 if(!remote.ok||JSON.stringify(await remote.json())!==JSON.stringify(catalog))throw Error('Candidate artifact differs from preview');
 const stage=async part=>{
  const response=await request(preview,'/api/internal/stage-release?part='+part,{method:'POST',headers:{'User-Agent':publisherUserAgent,Authorization:'Bearer '+secret}});
  if(!response.ok)throw Error('Staging failed at '+part+' ('+response.status+')');
  return response.text();
 };
 for(let start=0;start<catalog.files.length;start+=4){
  await Promise.all(catalog.files.slice(start,start+4).map((_,offset)=>stage(start+offset)));
 }
 for(let group=0;group<Math.ceil(catalog.files.length/24);group++)await stage('group-'+group);
 const release=await stage('seal');
 if(release!==catalog.release)throw Error('Unexpected sealed release');
 const response=await request(live,'/api/internal/release-seal/'+release,{headers:{'User-Agent':publisherUserAgent,Authorization:'Bearer '+secret}});
 if(!response.ok||JSON.stringify(await response.json())!==JSON.stringify(catalog))throw Error('Live Worker cannot verify the staged archive');
 return release;
}

export async function publishHostedSite({tools,projectId,previous,candidate,live,preview,secret,catalog,verifyBrowser}) {
 if(!secret||new URL(live).protocol!=='https:'||new URL(preview).protocol!=='https:')throw Error('Missing trusted release configuration');
 const transaction=crypto.randomUUID();
 async function lock(action){
  const response=await fetch(new URL('/api/internal/release-lock?action='+action,live),{method:'POST',redirect:'error',headers:{'User-Agent':publisherUserAgent,Authorization:'Bearer '+secret,'X-Release-Transaction':transaction}});
  if(!response.ok)throw Error('Release lock '+action+' failed ('+response.status+'), transaction '+transaction);
 }
 await lock('acquire');
 try{
  // A successful request for an old URL can come from the outgoing Worker's
  // bundled assets. Require the durable seal before switching that Worker out.
  const activeCatalog=await fetch(new URL('/client-release-catalog.json',live),{cache:'no-store',redirect:'error'});
  if(!activeCatalog.ok)throw Error('Previous release catalog unavailable');
  let prior=await activeCatalog.json();
  if(prior.release!==previous.release){
   const bridge=await fetch(new URL('/bridge-previous-catalog.json',live),{cache:'no-store',redirect:'error'});
   if(!bridge.ok)throw Error('Previous bridge catalog unavailable');
   prior=await bridge.json();
  }
  if(!previous.release || prior.release!==previous.release || !prior.files?.length)
   throw Error('Previous release identity mismatch');
  const seal=await fetch(new URL('/api/internal/release-seal/'+previous.release,live),{cache:'no-store',redirect:'error',headers:{'User-Agent':publisherUserAgent,Authorization:'Bearer '+secret}});
  if(!seal.ok || JSON.stringify(await seal.json())!==JSON.stringify(prior))
   throw Error('Previous release still requires verified archive staging');
  await publishVerifiedRelease({previous,candidate,verifyBrowser,
   liveBuild:async()=>{
    const response=await fetch(new URL('/api/site-release',live),{cache:'no-store',redirect:'error'});
    if(!response.ok)throw Error('Cannot identify the active build');
    return (await response.json()).version;
   },
   stage:()=>stageHostedCandidate({preview,live,secret,catalog}),
   deploy:sitesVersionDeployer(tools,projectId)});
 }finally{await lock('release');}
}
