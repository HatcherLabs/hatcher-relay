import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {agents} from '../lib/transfer.mjs';
import {library,newer} from '../lib/library.mjs';
test('exact append only after reviewed dispatch',async t=>{
  const home=mkdtempSync(join(tmpdir(),'relay-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const file=join(home,'local.jsonl');
  writeFileSync(file,'one\n');
  let launched;
  const handle=library({home,client:()=>true,find:a=>a==='claude'?[{file,folder:home}]:[],launch:(...args)=>{launched=args;}});
  const scan=async()=> (await handle({kind:'scan'})).rows[0];
  const row=await scan();
  assert.equal(row.file,undefined);
  const read=()=>handle({kind:'read',key:row.key});
  assert.equal((await read()).offset,0);
  const send={kind:'launch',target:'codex',prompt:'hello',key:row.key};
  await assert.rejects(handle({...send,target:'claude'}));
  await assert.rejects(handle({...send,prompt:' --run'}));
  await handle(send);
  assert.equal(launched[2],'hello');
  await assert.rejects(handle(send));
  writeFileSync(file,'one\ntwo\n');
  assert.equal((await read()).offset,4);
  writeFileSync(file,'new\ntwo\n');
  assert.equal((await read()).offset,0);
  await scan();
  await assert.rejects(read());
});
test('only newer stable tags',()=>{
  assert.equal(newer('v0.10.0'),true);
  for(const s of ['v0.6.0','v0.4.10','v0.7.0-rc'])assert.equal(newer(s),false);
});
test('project labels keep paths and count sessions by agent',()=>{
  const {projectLabels}=runInNewContext(readFileSync('web/desktop.js','utf8')+';({projectLabels})',{agents,agentList:Object.keys(agents)});
  const labels=projectLabels([
    {folder:'/one',agent:'codex'},{folder:'/mixed project',agent:'codex'},
    {folder:'/mixed project',agent:'claude'},{folder:'/mixed project',agent:'codex'}
  ]);
  assert.equal(labels.get('/one'),'/one (1) · Codex 1');
  assert.equal(labels.get('/mixed project'),'/mixed project (3) · Claude Code 1 · Codex 2');
});
