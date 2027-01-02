#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {summarize} from './lib/model.mjs';
import {compareBaseline,baselineNote} from './lib/baseline.mjs';
import {agents,modelHandoff,compose,parseSession,maxBytes,other,suggested} from './lib/transfer.mjs';
import {discover,executable} from './lib/local.mjs';
import {read} from './vendor/agent-skills/base.mjs';
import {compare,capture,persist,root} from './vendor/agent-skills/state.mjs';
import {recover} from './vendor/agent-skills/github.mjs';
import {commitStatus} from './vendor/agent-skills/status.mjs';

const help = [
  'Hatcher Relay   /   claude · codex · cursor · gemini · opencode',
  '',
  '  node relay.mjs list --from codex|claude',
  '  node relay.mjs preview FILE [--from AGENT] [--to AGENT] [--out NEW.md]',
  '  Add --ollama MODEL to preview for an optional local Ollama summary.',
  '  node relay.mjs start FILE --to AGENT [--from AGENT]',
  '  Add --smart for a local brief and --memory FILE for reviewed project notes.',
  '  node relay.mjs save DRAFT.json --out NEW_FOLDER',
  '  node relay.mjs check handoff.json [--runs runs.json | --live]',
  '  node relay.mjs check handoff.json --ci OWNER/REPO (--snapshot FILE | --live)',
  '  Add --baseline FULL_SHA to check, preview or start to review changes since a local commit.',
  '',
  '  Optional --watch FILE,FOLDER and --agentcarry PRIME.txt. Use check --paths for local filenames.',
  'Preview and start support --select 1,3,4 (one-based), --limit 12000,',
  'and optional --runs FILE for saved Hatcher records. Start requires an',
  'interactive confirmation. Only check --live makes a GitHub request.',
  'Use preview --list-messages to see the selectable message numbers.',
  'No commands change an existing agent session.'
].join('\n');

async function main() {
  const [cmd,...args]=process.argv.slice(2);
  if (!cmd || ['help','--help','-h'].includes(cmd)) return console.log(help);
  const flags=new Map([
    ['list',['from']], ['save',['out']],['check',['runs','live','ci','snapshot']],
    ['preview',['from','to','select','limit','runs','out','list-messages','smart','memory','ollama']],
    ['start',['from','to','select','limit','runs','smart','memory']]
  ]);
  if(!flags.has(cmd)) throw Error('Unknown command. Run with --help.');
  if(['check','preview','start'].includes(cmd))flags.get(cmd).push('baseline','watch','agentcarry');
  if(cmd==='check')flags.get(cmd).push('paths');
  if(args.length===1 && ['--help','-h'].includes(args[0])) return console.log(help);
  const options=Object.fromEntries(flags.get(cmd).map(k=>[k,{type:['live','paths','list-messages','smart'].includes(k)?'boolean':'string',multiple:true}]));
  let parsed;
  try {parsed=parseArgs({args,options,allowPositionals:true});} catch {throw Error('Invalid options. See --help.');}
  const opt={};
  for (const [k,v] of Object.entries(parsed.values)) {
    if(v.length!==1||!v[0]) throw Error('Each option must be supplied once with a value.');
    opt[k]=v[0];
  }
  if(parsed.positionals.length!==(cmd==='list'?0:1)) throw Error('Incorrect number of files. See --help.');
  const [file]=parsed.positionals;
  for(const agent of [opt.from,opt.to]) if(agent && !Object.hasOwn(agents,agent)) throw Error('Choose '+Object.keys(agents).join(', ')+'.');
  if(cmd==='list'){
    if(!['claude','codex'].includes(opt.from)) throw Error('List supports claude and codex. Use preview FILE for other exports.');
    return console.log(JSON.stringify(discover(opt.from,root()),null,2));
  }
  if(cmd==='save'){
    if(!opt.out) throw Error('Choose a new private folder outside the project with --out.');
    persist(capture(read(file)),opt.out);
    return console.log('Saved handoff.json and HANDOFF.md.');
  }
  function inspect(record) {
    if(opt.snapshot&&!opt.ci) throw Error('--snapshot requires --ci OWNER/REPO.');
    if(opt.ci && (opt.runs || Boolean(opt.snapshot)===Boolean(opt.live)))
      throw Error('Use --ci with either --snapshot FILE or --live. Check workflow runs separately.');
    const changes=compare(record);
    let github=null;
    if(opt.ci){
      const commit=commitStatus({repo:opt.ci,sha:record.workspace.head},{live:opt.live,input:opt.snapshot});
      return {workspace:changes.length?'changed':'matched',changes,commit,authorizationTransferred:false};
    }else if(opt.runs||opt.live) {
      if(!record.task.github) throw Error('No GitHub reference in this record.');
      github=recover(record.task.github,{live:opt.live,input:opt.runs});
    } else if(record.task.github) github={identity:'unchecked'};
    return {workspace:changes.length?'changed':'matched',changes,github,authorizationTransferred:false};
  }
  if((opt.watch||opt.paths)&&!opt.baseline)throw Error('Use --baseline with --watch or --paths.');
  const baseline=opt.baseline?compareBaseline(root(),opt.baseline,{watch:opt.watch?.split(','),details:opt.paths}):undefined;
  let agentcarry;
  if(opt.agentcarry){
    const info=statSync(opt.agentcarry);
    if(!info.isFile()||info.size>262144)throw Error('Use a saved AgentCarry prime report up to 256 KiB.');
    const report=readFileSync(opt.agentcarry,'utf8');
    const line=report.split(/\r?\n/).find(x=>/^\s*-?\s*currently_provable:/.test(x));
    if(!line)throw Error('Expected plain text from ac prime --changed.');
    agentcarry={source:'unverified export',recheck:/unverified changes since checkpoint|freshness=stale|head_match_only=false|lacks current-tree verification/i.test(report)};
  }
  if(cmd==='check') return console.log(JSON.stringify({...inspect(read(file)),baseline,agentcarry},null,2));
  const stats=statSync(file);
  if(!stats.isFile()||stats.size>maxBytes) throw Error('Choose a local file up to 64 MiB.');
  const parsedSession=parseSession(readFileSync(file,'utf8'),{strict:/\.jsonl?$/i.test(file)});
  const {entries,source:detected,record,masked,malformed,skipped}=parsedSession;
  if(opt.from && detected && opt.from!==detected) throw Error('The transcript belongs to '+agents[detected]+'. Check --from.');
  if(opt['list-messages']) return console.log(JSON.stringify(entries.map((x,i)=>({number:i+1,...x})),null,2));
  const source=detected || opt.from || (opt.to && other(opt.to));
  const target=opt.to || other(source);
  if(!source || (cmd==='start' && !opt.to)) throw Error('Specify the destination with --to AGENT.');
  if(opt.runs&&!record) throw Error('--runs requires a Hatcher handoff record.');
  let selected=opt.smart?new Set(entries.keys()):suggested(entries);
  if(opt.select){
    const nums=opt.select.split(',');
    if(nums.some(n=>!/^[1-9]\d*$/.test(n)||Number(n)>entries.length)) throw Error('Invalid message number.');
    selected=new Set(nums.map(n=>Number(n)-1));
  }
  let evidence='';
  if(record) {
    const report=inspect(record);
    evidence='Workspace '+report.workspace+' '+report.changes.join(', ');
    if(report.github) evidence+='\nGitHub '+report.github.identity+' '+(report.github.candidates||[]).slice(0,6)
      .map(x=>'#'+x.run+' attempt '+x.attempt+' '+(x.conclusion||x.status)).join(', ');
    if(cmd==='start' && report.changes.length) throw Error('Workspace changed. Run check and review with preview before continuing manually.');
  }
  if(baseline){
    evidence=[evidence,baselineNote(baseline)].filter(Boolean).join('\n');
    if(cmd==='start' && baseline.reviewRequired)
      throw Error('Review test and config changes with preview before continuing manually.');
  }
  if(agentcarry)evidence+='\n'+(agentcarry.recheck?'AgentCarry export reports possible drift. Recheck results.':'AgentCarry export supplied. Results remain unverified.');
  let memory='';
  if(opt.memory){
    const info=statSync(opt.memory);
    if(!info.isFile()||info.size>16000) throw Error('Choose a small project memory text file.');
    memory=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(opt.memory));
    if(memory.includes('\0'))throw Error('Use plain text project memory.');
  }
  let {prompt,shortened}=compose({entries,source,target,selected,limit:Number(opt.limit||12000),evidence,smart:opt.smart,memory});
  if(opt.ollama)prompt=modelHandoff(await summarize(opt.ollama,prompt),source,target,Number(opt.limit||12000),evidence);
  console.error(selected.size+'/'+entries.length+' selected | '+masked+' filtered | '+malformed+' malformed | '+skipped+' omitted'+(shortened?' | shortened':''));
  if(opt.out) {
    writeFileSync(opt.out,prompt+'\n',{mode:0o600,flag:'wx'});
    return console.log('Saved a new prompt file.');
  }
  console.log(prompt);
  if(cmd!=='start') return;
  if(!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Start needs an interactive terminal.');
  if(prompt.length>16000) throw Error('Use a smaller budget to launch the destination.');
  const exe=executable(target==='cursor'?'cursor-agent':target);
  const rl=createInterface({input:process.stdin,output:process.stdout});
  let answer;
  try {
    answer=await rl.question('\nStart '+exe+' with this prompt? It will be visible to local processes and may be sent to the provider. Type SEND to continue: ');
  } finally {rl.close();}
  if(answer!=='SEND') return console.log('Cancelled. No agent started.');
  const argsForAgent=target==='gemini'?['--prompt-interactive',prompt]:target==='opencode'?['--prompt',prompt]:[prompt];
  const result=spawnSync(exe,argsForAgent,{stdio:'inherit',shell:false});
  if(result.error||result.signal) throw Error('Destination app did not finish normally.');
  process.exitCode=result.status;
}

main().catch(e=>{
  console.error('Relay:',e.code?'Operation failed ('+e.code+'). Check paths and permissions.':e.message);
  process.exitCode=2;
});
