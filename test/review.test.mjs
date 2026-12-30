import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {estimate,compose,modelHandoff} from '../lib/transfer.mjs';
import {summarize} from '../lib/model.mjs';
import {companion} from '../companion.mjs';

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
