import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {agents,estimate,compose,modelHandoff,clean} from '../lib/transfer.mjs';
import {changedBlockers,verifyFirst} from '../lib/brief.mjs';
import {summarize} from '../lib/model.mjs';
import {companion} from '../companion.mjs';

test('adding a repro requires review after filtering and respects edits and budget',()=>{
  const nodes=new Map();
  function get(id){
    if(!nodes.has(id))nodes.set(id,{value:'',setAttribute(){},focus(){}});
    return nodes.get(id);
  }
  const editor=get('editor'),form=get('reproForm');
  const ctx={get,editor,clean,changedBlockers,verifyFirst,estimate,desktop:false,window:{},
    matchMedia:()=>({matches:false}),document:{documentElement:{classList:{toggle(){}}}},
    draftBlockers:['[1] Test failed.'],session:{},baseline:0};
  runInNewContext(readFileSync('web/review.js','utf8'),ctx);
  form.elements={namedItem:get};
  get('reproDialog').close=()=>{form.closed=true;};
  const submit=()=>form.onsubmit({preventDefault(){}});
  editor.oninput=ctx.updateEstimate;
  editor.value='My edited draft';
  get('budget').value='3000';
  get('command').value='npm test';
  get('fixture').value='token=private-value';
  get('tried').value='Waited.\nStill empty.';
  submit();
  assert.match(get('reproNote').textContent,/filtered/);
  assert.equal(get('fixture').value,'[hidden]');
  assert.equal(editor.value,'My edited draft');
  get('budget').value='10';
  submit();
  assert.match(get('reproNote').textContent,/exceed/);
  assert.equal(editor.value,'My edited draft');
  get('budget').value='3000';
  submit();
  assert.ok(form.closed);
  assert.ok(editor.value.startsWith('My edited draft'));
  assert.match(editor.value,/> Command: npm test/);
  assert.match(editor.value,/> Tried: Waited\.\n> Still empty\./);
  assert.doesNotMatch(editor.value,/private-value/);
  assert.equal(get('blockerWarning').hidden,false);
  editor.value+='\n> [1] Test failed.';
  editor.oninput();
  assert.equal(get('blockerWarning').hidden,true);
});

test('token estimate compares untrimmed excerpts with the edited preview',()=>{
  const x={entries:[{role:'user',text:'abc'.repeat(1000)}],source:'claude',target:'codex'};
  const clipped=compose({...x,limit:1500});
  assert.equal(clipped.originalLength,compose(x).prompt.length);
  assert.ok(estimate(clipped.originalLength,clipped.prompt.length).saved>0);
  assert.deepEqual(estimate(5,8),{tokens:2,saved:0});
  assert.equal(compose({...x,selected:new Set()}).originalLength,0);
});
test('local model receives only a filtered preview after model verification',async()=>{
  const calls=[];
  const answer=await summarize('demo:1','Improve export\npassword=example-value',async(url,options)=>{
    assert.equal(options.redirect,'error');
    calls.push([url,JSON.parse(options.body)]);
    return Response.json(calls.length===1?{details:{format:'gguf'}}:{done:true,response:'Check export\npassword=private-value'});
  });
  assert.deepEqual(calls[0],['http://127.0.0.1:11434/api/show',{model:'demo:1'}]);
  assert.equal(calls[1][0],'http://127.0.0.1:11434/api/generate');
  assert.equal(calls[1][1].stream,false);
  assert.doesNotMatch(calls[1][1].prompt,/example-value/);
  assert.doesNotMatch(answer,/private-value/);
  const wrapped=modelHandoff(answer,'claude','codex');
  assert.match(wrapped,/No approvals transfer/);
  assert.match(wrapped,/Unverified model summary/);
  const withEvidence=modelHandoff(answer,'claude','codex',1500,'Review test and config changes.');
  assert.ok(withEvidence.indexOf('Review test and config changes.')>0);
  assert.ok(withEvidence.indexOf('Review test and config changes.')<withEvidence.indexOf('Unverified model summary'));
  assert.throws(()=>modelHandoff('a'.repeat(4000),'claude','codex',1500));
});
test('cloud, invalid names and nonlocal metadata stop before sending a preview',async()=>{
  let count=0;
  const check=async()=>{count++;return Response.json({details:{format:'gguf'},remote_model:'remote'});};
  for(const name of ['demo:cloud','--invalid','a/b','a\nb',''])await assert.rejects(summarize(name,'notes',check));
  assert.equal(count,0);
  await assert.rejects(summarize('demo','notes',check));
  assert.equal(count,1);
});
test('local summary allows 64,000 characters and rejects 64,001 before contacting Ollama',async()=>{
  let calls=0;
  const stub=async(url,options)=>{
    calls++;
    assert.equal(options.redirect,'error');
    if(url.endsWith('/api/show')) return Response.json({details:{format:'gguf'}});
    if(url.endsWith('/api/generate')) return Response.json({done:true,response:'Concise summary'});
    assert.fail('unexpected URL: '+url);
  };
  const ok=await summarize('demo:1','a'.repeat(64000),stub);
  assert.equal(ok,'Concise summary');
  assert.equal(calls,2);

  let rejectedCalls=0;
  await assert.rejects(
    summarize('demo:1','a'.repeat(64001),async()=>{rejectedCalls++;return Response.json({});}),
    /64,000/
  );
  assert.equal(rejectedCalls,0);
});
test('the offline document has no companion or network permission',()=>{
  const body=readFileSync(new URL('../Hatcher-Relay.html',import.meta.url),'utf8');
  assert.match(body,/connect-src 'none'/);
  assert.doesNotMatch(body,/fetch\(|127\.0\.0\.1|localStorage/);
});
test('preview counter shows over-budget character hint only when draft exceeds budget',()=>{
  const nodes=new Map();
  const el=id=>{
    if(!nodes.has(id)) nodes.set(id,{
      value:'',textContent:'',hidden:false,disabled:false,open:false,innerHTML:'',
      lastElementChild:{textContent:''},classList:{toggle(){},add(){},remove(){}},
      setAttribute(){},replaceChildren(){},append(){},focus(){},select(){},showModal(){},close(){}
    });
    return nodes.get(id);
  };
  el('budget').value='3000';
  const ctx={
    document:{
      documentElement:{dataset:{}},
      getElementById:el,
      querySelectorAll:()=>[],
      createDocumentFragment:()=>({append(){}}),
      createElement:()=>el('tmp')
    },
    window:{},
    agents,
    other:a=>a==='claude'?'codex':'claude',
    updateEstimate(){},
    updateLaunch(){},
    compose:()=>({prompt:'',originalLength:0,shortened:false}),
    parseSession:()=>({source:'claude',entries:[{role:'user',text:'hi'}]}),
    suggested:()=>new Set([0]),
    memoryLabel(){},
    samples:{claude:''},
    maxBytes:1024
  };
  const api=runInNewContext(
    readFileSync('web/ui.js','utf8')+';({countChars,setSession:s=>{session=s;}})',
    ctx
  );
  api.setSession(null);
  el('editor').value='';
  api.countChars();
  assert.equal(el('chars').textContent,'0 chars');

  api.setSession({entries:[]});
  el('editor').value='a'.repeat(2999);
  api.countChars();
  assert.equal(el('chars').textContent,'2,999 / 3,000 chars');

  el('editor').value='a'.repeat(3000);
  api.countChars();
  assert.equal(el('chars').textContent,'3,000 / 3,000 chars');

  el('editor').value='a'.repeat(3001);
  api.countChars();
  assert.equal(el('chars').textContent,'3,001 / 3,000 chars · 1 over');

  el('editor').value='a'.repeat(4250);
  api.countChars();
  assert.equal(el('chars').textContent,'4,250 / 3,000 chars · 1,250 over');

  el('editor').value='a'.repeat(2999);
  api.countChars();
  assert.equal(el('chars').textContent,'2,999 / 3,000 chars');
});
test('companion serves only a per-launch page and a same-origin summary endpoint',async t=>{
  let called=0;
  const {server,url}=await companion(async(model,preview)=>{called++;return model+' '+preview;});
  t.after(()=>server.close());
  const {origin}=new URL(url);
  assert.equal((await fetch(origin)).status,404);
  const doc=await fetch(url);
  assert.equal(doc.headers.get('cache-control'),'no-store');
  assert.match(await doc.text(),/connect-src 'self'/);
  const post=origin=>fetch(url+'summary',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({model:'demo',preview:'notes'})});
  assert.equal((await post('https://invalid.example')).status,403);
  assert.equal(called,0);
  assert.deepEqual(await (await post(origin)).json(),{summary:'demo notes'});
  assert.equal(called,1);
});
