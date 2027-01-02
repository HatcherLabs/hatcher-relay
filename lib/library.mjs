import {randomUUID,createHash} from 'node:crypto';
import {homedir,tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,lstatSync,statSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {discover,executable} from './local.mjs';
import {compareBaseline} from './baseline.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
const targets=['codex','claude'];
const version='0.8.1';
export function newer(tag){
  if(!/^v\d+\.\d+\.\d+$/.test(tag))return false;
  const diff=tag.slice(1).split('.').map((x,i)=>Number(x)-Number(version.split('.')[i]));
  return diff.find(Boolean)>0;
}
function start(file,args,options){
  return new Promise((ok,fail)=>{
    const child=spawn(file,args,{...options,stdio:'ignore',detached:true});
    child.once('error',fail);
    child.once('spawn',()=>{child.unref();ok();});
  });
}
export async function terminal(target,folder,prompt){
  const binary=executable(target);
  if(process.platform==='darwin'){
    const dir=mkdtempSync(join(tmpdir(),'relay-')), file=join(dir,'Relay.command');
    const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
    const cleanup=()=>rmSync(dir,{recursive:true,force:true});
    try{
      writeFileSync(file,["#!/bin/sh","set -e",'rm -f "$0"', 'cd '+quote(folder),
        'exec '+quote(binary)+' '+quote(prompt),''].join('\n'),{mode:0o700,flag:'wx'});
      await start('/usr/bin/open',['-a','Terminal',file]);
      setTimeout(cleanup,60000).unref();
    }catch(error){cleanup();throw error;}
  }else if(process.platform==='linux'){
    const launcher=['/usr/bin/x-terminal-emulator','/usr/bin/gnome-terminal','/usr/bin/xterm']
      .find(x=>{try{return statSync(x).isFile();}catch{return false;}});
    if(!launcher)throw Error('Terminal unavailable');
    await start(launcher,[launcher.endsWith('gnome-terminal')?'--':'-e',binary,prompt],{cwd:folder});
  }else throw Error('Use the native Windows app');
}
export function library({home=homedir(),launch=terminal,find=discover,client=executable}={}){
  const dir=join(home,'.hatcher-relay');
  const get=name=>{try{return readFileSync(join(dir,name),'utf8');}catch{return '';}};
  function save(name,value){
    mkdirSync(dir,{recursive:true,mode:0o700});
    writeFileSync(join(dir,name),value,{mode:0o600});
  }
  let rows=[],active,last=0,update='';
  function review(folder,action='check',value=''){
    if(!folder)return null;
    const name='git-'+hash(folder);
    if(action==='forget'){save(name,'');return null;}
    let sha;
    try{sha=readFileSync(join(dir,name),'utf8');}
    catch(e){if(e.code!=='ENOENT')return {unavailable:true};}
    if(action==='pin'){
      const report=compareBaseline(folder,value,{pinHead:value==='',details:true});
      save(name,report.sha);
      return report;
    }
    if(!sha)return null;
    try{return compareBaseline(folder,sha,{details:true});}catch{return {unavailable:true};}
  }
  return async msg=>{
    if(msg.kind==='updates') save('updates',msg.enabled?'yes':'no');
    if(msg.kind==='scan'||msg.kind==='updates'){
      const updates=get('updates')==='yes';
      if(updates&&Date.now()-last>86400000){
        last=Date.now();
        try{
          const r=await fetch('https://api.github.com/repos/HatcherLabs/hatcher-relay/releases/latest',
            {signal:AbortSignal.timeout(3500),redirect:'error'});
          const {tag_name}=await r.json();update=newer(tag_name)?tag_name:'';
        }catch{}
      }
      active=null;
      rows=targets.flatMap(agent=>find(agent,null,home,500).map(r=>({...r,agent,key:randomUUID()})))
        .sort((a,b)=>b.modified.localeCompare(a.modified));
      const available=targets.map(agent=>{try{return [agent,!!client(agent)];}catch{return [agent,false];}});
      return {kind:'sessions',updates,update:updates?update:'',rows:rows.map(({file,...r})=>r),...Object.fromEntries(available)};
    }
    if(msg.kind==='read'){
      const row=rows.find(r=>r.key===msg.key);
      if(!row)throw Error();
      const f=lstatSync(row.file);
      if(!f.isFile()||f.size>64*1024*1024)throw Error();
      const full=readFileSync(row.file,'utf8');
      const name=hash(row.file),[size,sum]=get(name).split(' ');
      const offset=Number(size);
      const resume=offset>0&&offset<=full.length&&hash(full.slice(0,offset))===sum;
      let folder;
      try{if(isAbsolute(row.folder)&&statSync(row.folder).isDirectory())folder=realpathSync(row.folder);}catch{}
      active={...row,folder,name,checkpoint:full.length+' '+hash(full)};
      return {kind:'session',key:row.key,agent:row.agent,folder:folder||row.folder,exists:!!folder,
        raw:full,offset:resume?offset:0,git:review(folder)};
    }
    if(msg.kind==='git'&&active?.folder&&active.key===msg.key&&['pin','forget','check'].includes(msg.action)){
      try{
        const git=review(active.folder,msg.action,msg.sha);
        return {kind:'git',key:active.key,git};
      }catch{return {kind:'error',error:'Check Git, the full commit ID and local storage permissions.'};}
    }
    if(msg.kind==='launch'&&active&&active.key===msg.key&&active.folder&&targets.includes(msg.target)
      &&msg.target!==active.agent&&typeof msg.prompt==='string'&&msg.prompt.trim()
      &&!msg.prompt.includes('\0')&&!msg.prompt.trimStart().startsWith('-')&&msg.prompt.length<=16000){
      const row=active;
      const git=review(row.folder);
      if(git&&(git.unavailable||git.committed.files||git.local.files))
        return {kind:'git',key:row.key,git,paused:true};
      active=null;
      try{await launch(msg.target,row.folder,msg.prompt);}
      catch(error){if(!active)active=row;throw error;}
      try{save(row.name,row.checkpoint);}catch{return {kind:'launched',unsaved:true};}
      return {kind:'launched'};
    }
    throw Error();
  };
}
