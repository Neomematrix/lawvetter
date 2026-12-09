import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyReleaseAssets} from '../scripts/verify-release-assets.mjs';

test('release integrity covers lazy modules, their CSS and referenced assets',async()=>{
 const root=await mkdtemp(join(tmpdir(),'lv-integrity-'));
 const client=join(root,'dist/client');
 try{
  await mkdir(join(client,'.vite'),{recursive:true});
  await mkdir(join(client,'assets'),{recursive:true});
  const manifest={entry:{file:'assets/entry.js',dynamicImports:['firm']},firm:{file:'assets/firm.js',css:['assets/firm.css'],assets:['assets/icon.svg']}};
  const save=()=>writeFile(join(client,'.vite/manifest.json'),JSON.stringify(manifest));
  await save();
  await writeFile(join(client,'assets/entry.js'),'export {}');
  await assert.rejects(verifyReleaseAssets(root),{code:'ENOENT'});
  await writeFile(join(client,'assets/firm.js'),'export {}');
  await writeFile(join(client,'assets/firm.css'),'body{}');
  await writeFile(join(client,'assets/icon.svg'),'<svg/>');
  assert.deepEqual(await verifyReleaseAssets(root),{modules:2,files:4});
  await writeFile(join(client,'assets/firm.js'),'<!doctype html><html></html>');
  await assert.rejects(verifyReleaseAssets(root),/HTML instead of asset/);
  await writeFile(join(client,'assets/firm.js'),'export {}');
  await writeFile(join(client,'assets/entry.js'),"import('./unlisted.js')");
  await assert.rejects(verifyReleaseAssets(root),/unlisted\.js/);
  await writeFile(join(client,'assets/entry.js'),'export {}');
  await writeFile(join(client,'assets/orphan.js'),'import(`./missing-template.js`)');
  await assert.rejects(verifyReleaseAssets(root),/missing-template/);
  await rm(join(client,'assets/orphan.js'));
  await writeFile(join(client,'assets/firm.css'),'body{background:url("./unlisted.svg")}');
  await assert.rejects(verifyReleaseAssets(root),/unlisted\.svg/);
  manifest.entry.dynamicImports=['missing'];
  await save();
  await assert.rejects(verifyReleaseAssets(root),/Missing dependency/);
 }finally{await rm(root,{recursive:true,force:true});}
});
