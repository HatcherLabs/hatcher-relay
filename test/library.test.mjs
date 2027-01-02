import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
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
  for(const s of ['v0.7.0','v0.6.0','v0.4.10','v0.7.1-rc'])assert.equal(newer(s),false);
});
test('a project baseline is local and rechecked immediately before dispatch',async t=>{
  const home=mkdtempSync(join(tmpdir(),'relay baseline '));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const cwd=join(home,'repo'),folder=join(cwd,'nested'),file=join(home,'demo.jsonl');
  mkdirSync(folder,{recursive:true});
  writeFileSync(file,'example');
  const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.org',
    '-c','commit.gpgSign=false','-c','core.hooksPath='+join(home,'empty'),...args],{cwd});
  git('init','-qb','main');
  const path=join(cwd,'calc.test.js');
  writeFileSync(path,'strict');git('add','.');git('commit','-qm','initial');
  let launched=0;
  const create=()=>library({home,client:()=>true,launch:()=>{launched++;},find:a=>a==='claude'?[{file,folder}]:[]});
  let handle=create(),key;
  async function open(){
    key=(await handle({kind:'scan'})).rows[0].key;
    return handle({kind:'read',key});
  }
  const review=(action,sha='')=>handle({kind:'git',key,action,sha});
  const send=()=>handle({kind:'launch',key,target:'codex',prompt:'hello'});
  assert.equal((await open()).git,null);
  const base=(await review('pin')).git.sha;
  assert.equal((await review('pin','HEAD')).kind,'error');
  handle=create();
  assert.equal((await open()).git.sha,base);
  writeFileSync(join(cwd,'new.txt'),'edit');
  assert.equal((await send()).git.local.files,1);
  rmSync(join(cwd,'new.txt'));
  writeFileSync(path,'weak');git('commit','-qam','alter assertion');
  const stopped=await send();
  assert.equal(stopped.paused,true);
  assert.equal(stopped.git.committed.tests,1);
  assert.equal(launched,0);
  assert.equal((await open()).git.reviewRequired,true);
  assert.equal((await review('pin')).git.committed.files,0);
  assert.equal((await review('forget')).git,null);
  assert.equal((await open()).git,null);
  await send();
  assert.equal(launched,1);
});
test('desktop, extension and companion follow the CLI release',()=>{
  const {version}=JSON.parse(readFileSync('package.json','utf8'));
  assert.equal(JSON.parse(readFileSync('vscode/package.json','utf8')).version,version);
  assert.ok(readFileSync('desktop/HatcherRelay.csproj','utf8').includes('<Version>'+version+'</Version>'));
  const [major,minor,patch]=version.split('.').map(Number);
  assert.equal(newer('v'+version),false);
  assert.equal(newer('v'+[major,minor,patch+1].join('.')),true);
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
test('desktop session list shows exact next batch size and recalculates on filter changes',()=>{
  const makeNode=(tag='div')=>{
    const node={
      tag,children:[],value:'',textContent:'',innerHTML:'',className:'',title:'',type:'',hidden:false,
      setAttribute(){},
      append(...items){
        for(const item of items){
          if(item.tag==='fragment') this.children.push(...item.children);
          else this.children.push(item);
        }
      },
      replaceChildren(...items){this.children=[];this.append(...items);},
      remove(){
        const i=history.children.indexOf(this);
        if(i>=0) history.children.splice(i,1);
      }
    };
    return node;
  };
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id);};
  const history=get('history');
  const marks=Object.fromEntries(Object.keys(agents).map(k=>[k,'']));
  const ctx={
    document:{
      createDocumentFragment:()=>makeNode('fragment'),
      createElement:tag=>makeNode(tag)
    },
    get,agents,marks,clean:s=>s,message(){},request(){},direction(){},
    agentList:Object.keys(agents)
  };
  const api=runInNewContext(
    readFileSync('web/desktop.js','utf8')+';({drawHistory,setCatalog:rows=>{catalog=rows;}})',
    ctx
  );
  const rows=(n,folder='/alpha')=>Array.from({length:n},(_,i)=>({
    key:'k'+i,agent:'codex',folder,title:'Session '+i,modified:1700000000000+i
  }));
  const moreBtn=()=>history.children.find(c=>c.tag==='button'&&c.className==='link');

  // 60 matches: no button
  api.setCatalog(rows(60));
  api.drawHistory();
  assert.equal(moreBtn(),undefined);

  // 61 matches: singular label for 1 remaining session
  api.setCatalog(rows(61));
  api.drawHistory();
  assert.equal(moreBtn()?.textContent,'Show 1 more session');
  assert.equal(moreBtn()?.type,'button');
  moreBtn().onclick();
  assert.equal(moreBtn(),undefined);

  // 125 matches: 60 then 5 then gone
  api.setCatalog(rows(125));
  api.drawHistory();
  assert.equal(moreBtn()?.textContent,'Show 60 more sessions');
  moreBtn().onclick();
  assert.equal(moreBtn()?.textContent,'Show 5 more sessions');
  moreBtn().onclick();
  assert.equal(moreBtn(),undefined);

  // Filtering recalculates the remaining batch count
  api.setCatalog([...rows(65,'/alpha'),...rows(62,'/beta')]);
  get('projects').value='/beta';
  api.drawHistory();
  assert.equal(moreBtn()?.textContent,'Show 2 more sessions');
  get('projects').value='';
  get('query').value='Session 1';
  api.drawHistory();
  assert.equal(moreBtn(),undefined);
});
