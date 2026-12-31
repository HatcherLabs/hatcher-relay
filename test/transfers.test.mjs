import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clean,parseSession,compose,suggested} from '../lib/transfer.mjs';
const asLines=rows=>rows.map(x=>JSON.stringify(x)).join('\n');
const load=agent=>parseSession(readFileSync('examples/'+agent+'.jsonl','utf8'),{strict:true});
const response=(role,text)=>({type:'response_item',payload:{type:'message',role,content:[{type:'input_text',text}]}});
const event=(type,message)=>({type:'event_msg',payload:{type,message}});

for (const [source,target,expected] of [
  ['claude','codex','from Claude Code to Codex'],
  ['codex','claude','from Codex to Claude Code']
]) test(source+' to '+target,()=>{
  const parsed=load(source);
  assert.equal(parsed.source,source);
  const {prompt}=compose({...parsed,target});
  assert.ok(prompt.includes(expected));
  assert.ok(prompt.includes('header')||prompt.includes('browser test still fails'));
});

test('excludes system messages, tool output, thinking, synthetic turns and subagents',()=>{
  const rows=[
    {type:'user',message:{role:'user',content:'visible'}},
    {type:'system',message:{role:'system',content:'private'}},
    {type:'user',message:{role:'user',content:[{type:'tool_result',content:'private'}]}},
    {type:'assistant',message:{role:'assistant',content:[{type:'thinking',thinking:'private'},{type:'text',text:'result'}]}},
    {type:'assistant',isSidechain:true,message:{role:'assistant',content:'private'}},
    {type:'user',isMeta:true,message:{role:'user',content:'private'}},
    {type:'assistant',message:{role:'assistant',model:'<synthetic>',content:'private'}}
  ];
  assert.deepEqual(parseSession(asLines(rows)).entries.map(x=>x.text),['visible','result']);
});

test('Codex response and event streams do not duplicate turns',()=>{
  const rows=[response('developer','internal'),response('user','<environment_context>omit'),
    response('user','first'),event('user_message','first'),event('agent_message','second'),
    response('assistant','second'),{type:'response_item',payload:{type:'function_call_output',output:'private'}}];
  assert.deepEqual(parseSession(asLines(rows)).entries.map(x=>x.text),['first','second']);
});

test('event-only log with truncated final line',()=>{
  const p=parseSession(asLines([event('user_message','hello'),event('agent_message','world')])+'\n{"type":');
  assert.equal(p.malformed,1);
  assert.equal(p.entries.length,2);
});

test('unsupported data does not silently become a prompt',()=>{
  for (const data of ['[]','{"type":"tool_result","text":"hidden"}','{"oops"', '', 'x\0y'])
    assert.throws(()=>parseSession(data));
  assert.throws(()=>parseSession('bad transcript',{strict:true}));
});

test('mixed agent exports are rejected',()=>{
  assert.throws(()=>parseSession(asLines([response('user','one'),{type:'user',message:{role:'user',content:'two'}}])));
});

test('pattern filters hide common credentials and home folders',()=>{
  const filtered=clean('token=fixture\nAuthorization: Bearer abcdefgh\nsk-123456789xyz\n/home/example/project\nC:\\Users\\someone\\app\n-----BEGIN PRIVATE KEY-----\nprivate\n-----END PRIVATE KEY-----');
  assert.doesNotMatch(filtered,/fixture|abcdefgh|123456789|example|someone|private/i);
  assert.match(filtered,/project/);
});

test('selection excludes messages and supports no selection',()=>{
  const parsed=load('claude');
  const result=compose({...parsed,target:'codex',selected:new Set([0,2])});
  assert.doesNotMatch(result.prompt,/download handler|still fails/);
  assert.equal(compose({...parsed,target:'codex',selected:new Set()}).prompt,'');
});

test('long sessions keep the first and latest entries',()=>{
  const data=Array.from({length:600},(_,i)=>({role:'user',content:String(i)}));
  const parsed=parseSession(JSON.stringify({messages:data}));
  assert.equal(parsed.skipped,100);
  assert.equal(suggested(parsed.entries).size,10);
  assert.equal(parsed.entries.at(0).text,'0');
  assert.equal(parsed.entries.at(-1).text,'599');
});

test('character budget keeps both ends and discloses truncation',()=>{
  const result=compose({...parseSession('First '+'a'.repeat(9000)+' Last'),source:'codex',target:'claude',limit:1500});
  assert.ok(result.shortened);
  assert.ok(result.prompt.length<=1500);
  assert.match(result.prompt,/First[\s\S]+omitted[\s\S]+Last/);
});

test('rejects a budget that leaves no room for excerpts beside fixed evidence',()=>{
  const options={source:'claude',target:'codex',limit:1500,
    entries:[{role:'user',text:'a'.repeat(5000)}],selected:new Set([0])};
  assert.throws(()=>compose({...options,evidence:'x'.repeat(1550)}),/Increase the preview budget/);
});

test('rejects a shortened preview with an empty excerpt slice',()=>{
  const options={source:'claude',target:'codex',limit:1500,
    entries:[{role:'user',text:'a'.repeat(5000)}],selected:new Set([0])};
  const short=compose({...options,entries:[{role:'user',text:'a'}],evidence:'x'});
  const fixed=short.originalLength-'User\n> a'.length;
  const gap='\n\n[Middle omitted to fit the preview budget]\n\n';
  // The current budget reserves two more separator characters than the final prompt.
  const evidence='x'.repeat(1+options.limit-fixed-2-gap.length-2);
  assert.throws(()=>compose({...options,evidence}),/Increase the preview budget/);
  // One extra character permits a nonempty excerpt at each end.
  const fitting=compose({...options,evidence:evidence.slice(1)});
  assert.ok(fitting.prompt.length<=options.limit);
  assert.match(fitting.prompt,/U\n\n\[Middle omitted to fit the preview budget\]\n\naa/);
  assert.ok(fitting.prompt.includes(evidence.slice(1)));
  assert.match(fitting.prompt,/No approvals transfer/);
  assert.match(fitting.prompt,/End of excerpts. Report uncertainties and propose the next step./);
  const complete=compose({...options,evidence,entries:[{role:'user',text:'a'}]});
  assert.equal(complete.shortened,false);
  assert.equal(complete.prompt.length,complete.originalLength);
  assert.match(complete.prompt,/User\n> a/);
});

test('shortening a handoff does not split an emoji surrogate pair',()=>{
  for(const prefix of ['','a']){
    const result=compose({source:'claude',target:'codex',limit:1500,
      entries:[{role:'user',text:prefix+'🟢'.repeat(2500)}],selected:new Set([0])});
    assert.ok(result.shortened);
    assert.ok(result.prompt.length<=1500);
    assert.ok(result.prompt.isWellFormed());
    assert.match(result.prompt,/Middle omitted/);
  }
});

test('Hatcher task notes preserve historical failures and unchecked references',()=>{
  const parsed=parseSession(readFileSync('examples/task.json','utf8'));
  const {prompt}=compose({...parsed,source:'codex',target:'claude'});
  assert.match(prompt,/Reported check/);
  assert.match(prompt,/browser test failed/);
  assert.match(prompt,/unchecked/);
});

test('a same-agent transfer or invalid budget is rejected',()=>{
  assert.throws(()=>compose({...load('claude'),target:'claude'}));
  assert.throws(()=>compose({...load('claude'),target:'codex',limit:20}));
});
