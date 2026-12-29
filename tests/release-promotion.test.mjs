import test from 'node:test';
import assert from 'node:assert/strict';
import {publishVerifiedRelease} from '../scripts/publish-verified-release.mjs';

const previous={build:'a',version:'v1'},candidate={build:'b',version:'v2',release:'release-b'};
function fixture(){
 let active=previous.build;
 const deployed=[];
 const options={previous,candidate,stage:async()=>candidate.release,liveBuild:async()=>active,
  deploy:async id=>{deployed.push(id);active=id===candidate.version?'b':'a';},verifyBrowser:async()=>{}};
 return {options,deployed,change:value=>{active=value;}};
}
test('incomplete staging cannot switch live traffic',async()=>{
 const {options,deployed}=fixture();options.stage=async()=>null;
 await assert.rejects(publishVerifiedRelease(options),/archive/);assert.deepEqual(deployed,[]);
});
test('failed production browser probe restores and verifies the exact saved version',async()=>{
 const {options,deployed}=fixture(),checks=[];
 options.verifyBrowser=async(release,scope)=>{checks.push([release.build,scope]);if(scope==='production')throw Error('lazy import failed');};
 await assert.rejects(publishVerifiedRelease(options),/lazy import failed/);
 assert.deepEqual(deployed,['v2','v1']);assert.deepEqual(checks,[['b','preview'],['b','production'],['a','restored']]);
});
test('a stale rollback cannot supersede an observed third release',async()=>{
 const {options,deployed,change}=fixture();options.verifyBrowser=async(_,scope)=>{if(scope==='production'){change('c');throw Error('other publication');}};
 await assert.rejects(publishVerifiedRelease(options),/different build/);assert.deepEqual(deployed,['v2']);
});
