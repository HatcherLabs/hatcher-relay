import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSession,compose,agents} from '../lib/transfer.mjs';
import {spawnSync} from 'node:child_process';
import {changedBlockers,verifyFirst} from '../lib/brief.mjs';

test('smart preview keeps a reproduction, rejected attempt and passing checks distinct',()=>{
  const parsed=parseSession(readFileSync('examples/claude.jsonl','utf8'));
  const result=compose({...parsed,target:'codex',smart:true});
  const {prompt,blockers}=result;
  assert.match(prompt,/Reproduction details\n> \[4\] Command: npm run test:browser/);
  assert.match(prompt,/\[4\] Fixture: empty-report.json/);
  assert.match(prompt,/\[4\] Observed: exit 1/);
  assert.match(prompt,/Already tried\n> \[4\] Tried: waiting.*still empty\./);
  assert.match(prompt,/\[4\] Unit tests passed/);
  assert.match(prompt,/Wait for my instructions/);
  assert.ok(prompt.includes(verifyFirst));
  assert.equal(blockers.length,2);
  assert.deepEqual(changedBlockers(blockers,prompt.replace('still fails','still    fails')),[]);
  assert.deepEqual(changedBlockers(blockers,prompt.replace('still fails','now passes')),['[4]']);
  assert.deepEqual(changedBlockers(blockers,prompt.replace('exit 1','exit 0')),['[4]']);
  assert.deepEqual(changedBlockers(blockers,''),['[4]']);
  const partial=compose({...parsed,target:'codex',smart:true,selected:new Set([0,1])});
  assert.doesNotMatch(partial.prompt,/empty-report|Tried:|Before editing/);
  assert.deepEqual(partial.blockers,[]);
});

test('reproduction fields preserve quoted spaces, filter secrets and skip fenced commands',()=>{
  const parsed=parseSession('Goal\n~~~\nCommand: ignored\n~~~\nCommand: npm test -- "a.  b"\nFixture: token=private-value\nTried: X. It timed out.');
  const {prompt}=compose({...parsed,source:'codex',target:'claude',smart:true});
  assert.ok(prompt.includes('Command: npm test -- "a.  b"'));
  assert.match(prompt,/Fixture: \[hidden\]/);
  assert.doesNotMatch(prompt,/ignored|private-value/);
  assert.match(prompt,/Tried: X\. It timed out\./);
});

test('a pasted blocker alone is tracked and Romanian attempts keep their reason',()=>{
  const parsed=parseSession('Build eșuat.\nComandă: npm test\nAm încercat din nou. Aceeași eroare.');
  const {prompt,blockers}=compose({...parsed,source:'codex',target:'claude',smart:true});
  assert.deepEqual(blockers,['[1] Build eșuat.']);
  assert.match(prompt,/Comandă: npm test/);
  assert.match(prompt,/Already tried\n> \[1\] Am încercat din nou\. Aceeași eroare\./);
});

test('oversize reproduction details are omitted, never presented as a complete command',()=>{
  const parsed=parseSession('Command: npm test '+ 'x'.repeat(620));
  const {prompt}=compose({...parsed,source:'codex',target:'claude',smart:true});
  assert.match(prompt,/Long reproduction detail omitted/);
  assert.doesNotMatch(prompt,/npm test/);
});

test('a budget cut never leaves a partial reproduction command on either side',()=>{
  const rows=Array.from({length:6},(_,n)=>'Command: echo '+n+' '+'y'.repeat(480)+' END'+n);
  const entries=[{role:'user',text:rows.join('\n')}];
  for(const limit of [1500,1700,2200,3000]){
    const {prompt,shortened}=compose({smart:true,source:'codex',target:'claude',entries,limit});
    assert.ok(shortened&&prompt.length<=limit);
    for(const line of prompt.split('\n').filter(line=>/Command:|yyy|END\d/.test(line)))
      assert.ok(rows.some(row=>line==='> [1] '+row),line);
  }
});

test('trimming or changing the preview flags only the affected source numbers',()=>{
  const entries=['Build failed.','Export blocked.','Browser timeout.'].map(text=>({text,role:'assistant'}));
  const options={entries,source:'codex',target:'claude',smart:true};
  const {prompt,blockers}=compose(options);
  assert.deepEqual(changedBlockers(blockers,prompt.replace('Build failed.','').replace('Browser timeout.','')),['[1]','[3]']);
  const clipped=compose({...options,memory:'x'.repeat(3900),limit:1500});
  assert.ok(clipped.shortened);
  assert.ok(clipped.prompt.length<=1500);
  assert.deepEqual(changedBlockers(clipped.blockers,clipped.prompt),[]);
  const plain=compose({...options,smart:false});
  assert.deepEqual(plain.blockers,[]);
  assert.ok(!plain.prompt.includes(verifyFirst));
});

for(const name of ['cursor.md','opencode.json','gemini.json']){
  test('review a '+name+' fixture with each other destination',()=>{
    const s=parseSession(readFileSync('examples/'+name,'utf8'));
    assert.equal(s.source,name.split('.')[0]);
    assert.deepEqual(s.entries.map(x=>x.role),['user','assistant']);
    for(const target of Object.keys(agents).filter(a=>a!==s.source)){
      const out=compose({...s,target,smart:true});
      assert.ok(out.prompt.includes(' to '+agents[target]));
      assert.match(out.prompt,/Goal\n> \[1\]/);
      assert.match(out.prompt,/Next steps\n> \[2\]/);
    }
  });
}
test('Cursor transcripts ignore role headings inside code blocks and accept JSONL',()=>{
  const text='**User**\n\nHello\n\n**Cursor**\n\n~~~md\n**User**\n~~~\nDone';
  const s=parseSession(text);
  assert.equal(s.entries.length,2);
  assert.match(s.entries[1].text,/Done/);
  const c=parseSession(JSON.stringify({role:'assistant',message:{content:[{type:'text',text:'Hi'},{type:'tool_result',text:'internal'}]}}));
  assert.equal(c.source,'cursor');
  assert.equal(c.entries[0].text,'Hi');
});
test('Gemini text parts exclude thought and tool records',()=>{
  const s=parseSession(JSON.stringify({type:'gemini',content:[{thought:true,text:'hidden'},{functionResponse:{},text:'internal'},{text:'visible'}]}));
  assert.equal(s.entries[0].text,'visible');
});
test('OpenCode synthetic and tool parts are excluded',()=>{
  const s=parseSession(JSON.stringify({info:{role:'assistant'},parts:[{type:'text',synthetic:true,text:'hidden'},{type:'tool',text:'internal'},{type:'text',text:'visible'}]}));
  assert.equal(s.entries[0].text,'visible');
});
test('brief respects exclusions, memory filtering, source numbers and budget',()=>{
  const entries=[{role:'user',text:'Fix the export.'},{role:'assistant',text:'Never include this'},{role:'assistant',text:'Am decis să păstrăm CSV. Build eșuat. Urmează verificarea.'}];
  const options={entries,source:'codex',target:'gemini',selected:new Set([0,2]),smart:true,memory:'Keep headers.\napi_key=fixture'};
  const out=compose(options);
  assert.match(out.prompt,/Keep headers/);
  assert.doesNotMatch(out.prompt,/Never include|fixture/);
  assert.match(out.prompt,/Decisions\n> \[3\]/);
  assert.match(out.prompt,/Errors and blockers\n> \[3\]/);
  assert.match(out.prompt,/Next steps\n> \[3\]/);
  assert.ok(compose({...options,memory:'a'.repeat(3900),limit:1500}).prompt.length<=1500);
  assert.throws(()=>compose({...options,memory:'a'.repeat(4010)}));
  assert.equal(compose({...options,selected:new Set()}).prompt,'');
});
test('CLI supports smart handoff with an explicit project file',()=>{
  const output=spawnSync(process.execPath,['relay.mjs','preview','examples/cursor.md','--to','gemini','--smart','--memory','examples/memory.md'],{encoding:'utf8'});
  assert.equal(output.status,0,output.stderr);
  assert.match(output.stdout,/Project memory/);
  assert.match(output.stdout,/Smart handoff/);
  assert.match(output.stdout,/from Cursor to Gemini CLI/);
});
