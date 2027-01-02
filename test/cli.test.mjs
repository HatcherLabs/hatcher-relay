import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';

const app=resolve('relay.mjs');
const demo=resolve('examples/claude.jsonl');
function run(args,{cwd=process.cwd(),env={},status=0}={}) {
  const cmd=spawnSync(process.execPath,[app,...args],{cwd,encoding:'utf8',env:{...process.env,...env}});
  assert.equal(cmd.status,status,cmd.stderr);
  return cmd;
}
function project(t) {
  const dir=mkdtempSync(join(tmpdir(),'relay test '));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cwd=join(dir,'checkout');
  mkdirSync(cwd);
  const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.org',
    '-c','commit.gpgSign=false','-c','core.hooksPath='+join(dir,'empty'),...args],{cwd});
  git('init','-qb','main');
  git('commit','--allow-empty','-qm','initial');
  return {dir,cwd,git};
}

test('baseline review catches committed test changes even when a late checkpoint matches',t=>{
  const {cwd,dir,git}=project(t);
  const path=join(cwd,'private-name.test.js');
  writeFileSync(path,'assert.equal(add(1,2),3)');
  git('add','.');git('commit','-qm','original test');
  const sha=git('rev-parse','HEAD').toString().trim();
  writeFileSync(path,'assert.ok(true)');
  git('commit','-qam','change assertion');
  const out=join(dir,'late'),file=join(out,'handoff.json');
  run(['save',resolve('examples/task.json'),'--out',out],{cwd});
  const report=JSON.parse(run(['check',file,'--baseline',sha],{cwd}).stdout);
  assert.equal(report.workspace,'matched');
  assert.equal(report.baseline.committed.tests,1);
  assert.equal(report.baseline.local.files,0);
  assert.equal(report.baseline.reviewRequired,true);
  const preview=run(['preview',file,'--to','codex','--smart','--baseline',sha],{cwd}).stdout;
  assert.match(preview,/Review test and config changes/);
  assert.doesNotMatch(preview+JSON.stringify(report),/private-name|assert\.ok/);
  assert.match(run(['start',file,'--to','codex','--baseline',sha],{cwd,status:2}).stderr,/Review test and config/);
});

test('baseline review checks raw history against staged, unstaged and untracked paths',t=>{
  const {cwd,git}=project(t);
  const sha=git('rev-parse','HEAD').toString().trim();
  const preview=()=>run(['preview',demo,'--to','codex','--baseline',sha],{cwd}).stdout;
  assert.match(preview(),/No changes detected.*unverified/);
  writeFileSync(join(cwd,'app.js'),'v1');
  git('add','app.js');
  writeFileSync(join(cwd,'app.js'),'v2');
  assert.match(preview(),/1 local.*Recheck/);
  mkdirSync(join(cwd,'tests'));
  writeFileSync(join(cwd,'tests','sensitive name.py'),'dummy');
  writeFileSync(join(cwd,'package.json'),'{}');
  const result=preview();
  assert.match(result,/3 local.*1 test.*1 config/);
  assert.doesNotMatch(result,/sensitive/);
  for(const invalid of ['HEAD','abc','0'.repeat(40),'--help'])
    assert.match(run(['preview',demo,'--baseline='+invalid],{cwd,status:2}).stderr,/baseline/i);
});

test('baseline review keeps all 101 local files when path details stop at 100',t=>{
  const {cwd,dir,git}=project(t);
  const sha=git('rev-parse','HEAD').toString().trim();
  const out=join(dir,'saved'),file=join(out,'handoff.json');
  run(['save',resolve('examples/task.json'),'--out',out],{cwd});
  const names=new Set();
  for(let i=0;i<101;i++){
    const name='candidate-'+String(i).padStart(3,'0')+'.txt';
    writeFileSync(join(cwd,name),'synthetic fixture');
    names.add(name);
  }
  const args=['check',file,'--baseline',sha];
  const plain=JSON.parse(run(args,{cwd}).stdout);
  const detailed=JSON.parse(run([...args,'--paths'],{cwd}).stdout);
  assert.equal(plain.baseline.local.files,101);
  assert.equal(detailed.baseline.local.files,101);
  assert.deepEqual(detailed.baseline.local,plain.baseline.local);
  assert.deepEqual(detailed.baseline.committed,plain.baseline.committed);
  assert.equal(plain.baseline.committed.files,0);
  assert.equal(Object.hasOwn(plain.baseline,'paths'),false);
  assert.doesNotMatch(JSON.stringify(plain),/candidate-/);
  assert.deepEqual(detailed.baseline.paths.committed,[]);
  const listed=detailed.baseline.paths.local;
  assert.equal(listed.length,100);
  assert.equal(new Set(listed).size,100);
  assert.ok(listed.every(name=>names.has(name)));
});

test('baseline review includes deleted paths after a rename and rejects non-commits',t=>{
  const {cwd,git}=project(t);
  writeFileSync(join(cwd,'vitest.config.js'),'export default {}');
  git('add','.');git('commit','-qm','add config');
  const sha=git('rev-parse','HEAD').toString().trim();
  const blob=git('rev-parse','HEAD:vitest.config.js').toString().trim();
  git('mv','vitest.config.js','old.txt');git('commit','-qm','move config');
  const args=['preview',demo,'--to','codex','--baseline'];
  assert.match(run([...args,sha],{cwd}).stdout,/2 committed .*1 config/);
  assert.match(run([...args,blob],{cwd,status:2}).stderr,/Cannot compare baseline/);
});
test('filename boundaries, custom watch, local-only details and AgentCarry export',t=>{
  const {cwd,dir,git}=project(t);
  const sha=git('rev-parse','HEAD').toString().trim();
  const out=join(dir,'saved'),file=join(out,'handoff.json');
  run(['save',resolve('examples/task.json'),'--out',out],{cwd});
  for(const name of ['test.py','test.mjs','Latest.java','WidgetTests.cs'])writeFileSync(join(cwd,name),'demo');
  const prime=join(dir,'ac.txt');
  writeFileSync(prime,'- currently_provable: last_verify=T1:passed head_match_only=true\n- unknown: unverified changes since checkpoint PRIVATE_SAMPLE');
  const args=['--baseline',sha,'--watch','Latest.java','--agentcarry',prime];
  const check=JSON.parse(run(['check',file,...args,'--paths'],{cwd}).stdout);
  assert.equal(check.baseline.local.tests,3);
  assert.equal(check.baseline.local.watched,1);
  assert.equal(check.agentcarry.recheck,true);
  assert.ok(check.baseline.paths.local.includes('Latest.java'));
  const prompt=run(['preview',demo,...args],{cwd}).stdout;
  assert.match(prompt,/AgentCarry export reports possible drift/);
  assert.doesNotMatch(prompt,/PRIVATE_SAMPLE|Latest.java/);
  run(['preview',demo,'--baseline',sha,'--watch','../outside'],{cwd,status:2});
});
test('watch folder prefixes stay on directory boundaries and do not double-count overlaps',t=>{
  const {cwd,dir,git}=project(t);
  const sha=git('rev-parse','HEAD').toString().trim();
  const out=join(dir,'saved'),file=join(out,'handoff.json');
  run(['save',resolve('examples/task.json'),'--out',out],{cwd});
  for(const sub of ['pay','payments']){
    const folder=join(cwd,'src',sub);
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,'index.js'),'demo');
  }
  const check=watch=>JSON.parse(run(['check',file,'--baseline',sha,'--watch',watch],{cwd}).stdout).baseline.local;
  const single=check('src/pay');
  assert.equal(single.files,2);
  assert.equal(single.watched,1);
  const overlap=check('src/pay,src/pay/index.js');
  assert.equal(overlap.files,2);
  assert.equal(overlap.watched,1);
});
test('a supported command with just a help flag prints the top-level help',()=>{
  const help=run(['--help']).stdout;
  assert.match(help,/node relay\.mjs preview/);
  for(const cmd of ['list','save','check','preview','start']){
    for(const flag of ['--help','-h']){
      const result=run([cmd,flag]);
      assert.equal(result.stdout,help);
      assert.equal(result.stderr,'');
    }
  }
});

test('a help flag does not hide unknown commands or invalid options',()=>{
  assert.match(run(['unknown','--help'],{status:2}).stderr,/Unknown command/);
  run(['preview','--help','--unknown'],{status:2});
});

test('preview accepts the last message number from the listing',()=>{
  const listing=JSON.parse(run(['preview',demo,'--list-messages']).stdout);
  assert.deepEqual(listing.map(message=>message.number),[1,2,3,4]);
  const last=listing.at(-1);
  assert.match(last.text,/browser test still fails/);
  const preview=run(['preview',demo,'--select',String(last.number)]).stdout;
  assert.match(preview,/browser test still fails/);
  assert.doesNotMatch(preview,/Fix the export button/);
});

test('select messages by number',()=>{
  const preview=run(['preview',demo,'--select','1,4']).stdout;
  assert.match(preview,/browser test still fails/);
  assert.doesNotMatch(preview,/download handler/);
});

test('fail on ambiguous input, invalid source, option or message',()=>{
  for(const args of [['--from','codex'],['--to','claude'],['--select','99'],['--select','0'],['--unknown']])
    run(['preview',demo,...args],{status:2});
});

test('exclusive prompt file and no overwrite',t=>{
  const {dir}=project(t);
  const out=join(dir,'context.md');
  run(['preview',demo,'--out',out]);
  run(['preview',demo,'--out',out],{status:2});
  assert.match(readFileSync(out,'utf8'),/to Codex/);
});

test('commit checks bind to the saved workspace head, separate from a reported workflow',t=>{
  const {dir,cwd}=project(t);
  const out=join(dir,'saved'),file=join(out,'handoff.json');
  run(['save',resolve('examples/task.json'),'--out',out],{cwd});
  const snapshot=JSON.parse(readFileSync('examples/commit.json','utf8'));
  const expected=JSON.parse(readFileSync(file,'utf8')).workspace.head;
  const data=join(dir,'ci.json');
  writeFileSync(data,JSON.stringify(snapshot));
  const args=['check',file,'--ci','example/docs','--snapshot',data];
  assert.equal(JSON.parse(run(args,{cwd}).stdout).commit.reason,'commit-unconfirmed');
  snapshot.data.repository.object.oid=expected;
  writeFileSync(data,JSON.stringify(snapshot));
  writeFileSync(join(cwd,'new.txt'),'not part of the checked commit');
  const r=JSON.parse(run(args,{cwd}).stdout);
  assert.equal(r.workspace,'changed');
  assert.equal(r.commit.state,'FAILURE');
  assert.equal(r.commit.sha,expected);
  assert.equal(r.commit.source,'snapshot');
  assert.equal(r.authorizationTransferred,false);
  run([...args,'--live'],{cwd,status:2});
  run(['check',file,'--ci','example/docs'],{cwd,status:2});
  run(['check',file,'--snapshot',data],{cwd,status:2});
});

test('launch cannot be confirmed by piping text',()=>{
  const r=spawnSync(process.execPath,[app,'start',demo,'--to','codex'],{input:'SEND\n',encoding:'utf8'});
  assert.equal(r.status,2);
  assert.match(r.stderr,/interactive terminal/);
});

test('save, check, attach two workflow candidates and catch drift',t=>{
  const {dir,cwd}=project(t);
  const out=join(dir,'saved'),file=join(out,'handoff.json');
  run(['save',resolve('examples/task.json'),'--out',out],{cwd});
  const args=['check',file,'--runs',resolve('examples/runs.json')];
  const initial=JSON.parse(run(args,{cwd}).stdout);
  assert.equal(initial.workspace,'matched');
  assert.equal(initial.github.identity,'ambiguous');
  writeFileSync(join(cwd,'new.txt'),'changed');
  const modified=JSON.parse(run(args,{cwd}).stdout);
  assert.deepEqual(modified.changes,['localFiles']);
  const report=run(['preview',file,'--from','claude','--runs',resolve('examples/runs.json')],{cwd});
  assert.match(report.stdout,/Workspace changed/);
  assert.match(report.stdout,/ambiguous/);
  const blocked=run(['start',file,'--to','codex'],{cwd,status:2});
  assert.match(blocked.stderr,/Workspace changed/);
});

for (const agent of ['claude','codex']) test(agent+' discovery checks project paths and never prints text',t=>{
  const {cwd,dir}=project(t);
  const home=join(dir,'profile'),folder=join(home,agent==='codex'?'sessions':'projects','nested');
  mkdirSync(folder,{recursive:true});
  for(const [name,path] of [['match',cwd],['other',dir]]){
    const row=agent==='codex'?{type:'session_meta',payload:{cwd:path}}:{type:'user',cwd:path};
    writeFileSync(join(folder,name+'.jsonl'),JSON.stringify({...row,message:'do not print'}));
  }
  const r=run(['list','--from',agent],{cwd,env:{CODEX_HOME:home,CLAUDE_CONFIG_DIR:home}});
  const found=JSON.parse(r.stdout);
  assert.equal(found.length,1);
  assert.match(found[0].file,/match\.jsonl$/);
  assert.doesNotMatch(r.stdout,/do not print/);
});
