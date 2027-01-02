import {execFileSync} from 'node:child_process';
import {executable} from './local.mjs';

// Keep paths and file contents out of the prompt. These are review hints,
// never a claim that a test was run or an assertion was weakened.
function counts(paths,watch) {
  let tests=0,config=0,watched=0;
  for(const path of paths){
    if(watch.some(prefix=>path===prefix||path.startsWith(prefix+'/')))watched++;
    if(/(^|\/)(__tests__|tests?|specs?|e2e)(\/|$)|(^|\/)test_|(^|[\/._-])(test|spec)s?\.[^/]+$/i.test(path)||/(?:Tests?|Specs?)\.(java|kt|cs)$/.test(path)) tests++;
    else if(/(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|pyproject\.toml|pytest\.ini|tox\.ini|Cargo\.toml|go\.mod|Makefile|\.hatcher-ci\.yml|tsconfig[^/]*\.json|[^/]+\.config\.[^/]+)$|(^|\/)\.github\/workflows\//i.test(path)) config++;
  }
  return {files:paths.size,tests,config,watched};
}

export function compareBaseline(dir,sha,{pinHead=false,watch=[],details=false}={}) {
  if(!Array.isArray(watch)||watch.length>32||watch.some(s=>typeof s!=='string'||!s||s.length>240||/[\\:\x00-\x1f]/.test(s)||s.split('/').some(x=>!x||x==='.'||x==='..')))
    throw Error('Use up to 32 repository-relative files or folders for --watch.');
  if(!pinHead&&!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha))
    throw Error('Use a full lowercase commit SHA for --baseline.');
  function git(...args){
    return execFileSync(executable('git'),['--no-optional-locks','--no-replace-objects','-c','core.fsmonitor=false',...args],{
      cwd:dir,stdio:['ignore','pipe','pipe'],timeout:10000,windowsHide:true,maxBuffer:8*1024*1024,
      env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''}
    });
  }
  function names(...args){
    const raw=git(...args);
    if(!Buffer.from(raw.toString()).equals(raw))throw Error();
    return raw.toString().split('\0').filter(Boolean);
  }
  const diff=['diff','--name-only','-z','--no-renames','--no-ext-diff','--no-textconv','--ignore-submodules=none'];
  try{
    const head=git('rev-parse','--verify','HEAD').toString().trim();
    if(pinHead)sha=head;
    if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)||sha.length!==head.length||git('cat-file','-t',sha).toString().trim()!=='commit')throw Error();
    const saved=new Set(names(...diff,sha,head,'--'));
    const dirty=new Set([
      ...names(...diff,'--cached',head,'--'),...names(...diff,'--'),
      ...names('ls-files','--others','--exclude-standard','--full-name','-z','--',':/')
    ]);
    const committed=counts(saved,watch),local=counts(dirty,watch);
    if(git('rev-parse','--verify','HEAD').toString().trim()!==head)throw Error();
    const paths=details?{committed:[...saved].slice(0,100),local:[...dirty].slice(0,100)}:undefined;
    return {sha,head,committed,local,paths,reviewRequired:Boolean(committed.tests||committed.config||local.tests||local.config||committed.watched||local.watched)};
  }catch{
    throw Error('Cannot compare baseline. Check the local commit and worktree before retrying.');
  }
}

export function baselineNote({sha,head,committed,local,reviewRequired}){
  const range='Git baseline '+sha.slice(0,12)+' to '+head.slice(0,12)+'. ';
  if(!committed.files&&!local.files) return range+'No changes detected. Reported checks remain unverified.';
  const summary=(n,label)=>n.files+' '+label+' ('+n.tests+' test, '+n.config+' config)';
  return range+summary(committed,'committed')+', '+summary(local,'local')+'. '+
    (committed.watched||local.watched?'Review watched paths. ':'')+
    (reviewRequired?'Review test and config changes before relying on results. ':'')+
    'Recheck reported results against the current code.';
}
