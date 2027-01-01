// Extract verbatim evidence locally. Names in a transcript are never treated as authority.
export const verifyFirst='Before editing, check the command and inputs. Ask for approval to reproduce the failure. If approved, compare results. Same failure: continue diagnosis. Different failure: stop and report the difference. Pass: stop and report that the failure no longer reproduces.';

export function changedBlockers(blockers,preview) {
  if(!blockers.length)return [];
  const lines=new Set(preview.split('\n').map(line=>line.replace(/^>\s*/,'').trim().replace(/\s+/g,' ')));
  const changed=blockers.filter(line=>!lines.has(line.replace(/\s+/g,' ')));
  return [...new Set(changed.map(line=>line.split(' ',1)[0]))];
}

export function brief(items) {
  return summarizeSelection(items).text;
}

export function summarizeSelection(items) {
  const groups=['Goal','Decisions','Errors and blockers','Reported checks','Next steps','Latest update','Recent requests','Reproduction details','Already tried'];
  const bins=groups.map(()=>[]);
  const seen=new Set();
  function add(i,item,value) {
    const s=value.replace(/\s+/g,' ').trim();
    if(!s||seen.has(s))return;
    seen.add(s);
    const line='['+item.number+'] '+(s.length>235?s.slice(0,231)+'…':s);
    bins[i].push(line);
    if(bins[i].length>3)bins[i].shift();
  }
  if(!items.length)return {text:'',blockers:[],details:[]};
  const goal=items.find(x=>x.role==='Goal'||x.role==='user'||x.role==='Notes');
  const field=/^(?:repro(?: command)?|command|fixture|observed|exit (?:status|code)|assertion|comand[ăa]|rezultat observat):\s*\S/i;
  const attempt=/^(?:(?:I |We )?(?:tried|attempted|rejected|ruled out)|am [îi]ncercat|am exclus|[îi]ncercare)(?:\s|:)/i;
  const firstLine=goal?.text.split('\n')[0].trim();
  const failure=s=>/(?:\berror\b|\bfail(?:ed|ure|s|ing)?\b|block(?:ed|er)|timeout|unresolved|eroare|erori|e[șs]uat|blocat|nu merge)/i.test(s)&&!/\b(?:0|no|zero|fără)\s+(?:errors?|failures?|erori)\b/i.test(s);
  if(firstLine&&!field.test(firstLine)&&!attempt.test(firstLine)&&!failure(firstLine))add(0,goal,firstLine);
  for(const item of items) {
    const text=item.text;
    // Mark sampled line boundaries so a partial command cannot look complete.
    const sample=text.length>32000?text.slice(0,16000)+'…\n…'+text.slice(-16000):text;
    let fence=false;
    for(const line of sample.split('\n')){
      if(/^\s*(?:\x60{3}|~~~)/.test(line)){fence=!fence;continue;}
      if(fence)continue;
      const trimmed=line.trim();
      if(field.test(trimmed)){
        // Keep punctuation and internal spaces intact, even inside quoted arguments.
        const detail=trimmed.length<=600&&!trimmed.endsWith('…')?trimmed:'[Long reproduction detail omitted. Check the source message.]';
        bins[7].push('['+item.number+'] '+detail);
        if(bins[7].length>6)bins[7].shift();
        continue;
      }
      if(attempt.test(trimmed)){
        add(8,item,trimmed);
        continue;
      }
      for(const sentence of line.split(/(?<=[.!?])\s+/)){
        const s=sentence.trim();
        if(!s)continue;
        if(/(?:\bnext\b|\btodo\b|follow.up|remaining|urmeaz[ăa]|urm[ăa]tor|mai trebuie|de f[ăa]cut)/i.test(s)||item.role==='Proposed next step') add(4,item,s);
        else if(failure(s))add(2,item,s);
        else if(/(?:decid|decision|chose|agreed|we will|we'll|use instead|selected|am ales|am decis|p[ăa]str[ăa]m|folosim|decizie)/i.test(s)||item.role==='Decision') add(1,item,s);
        else if(item.role==='user'&&item!==goal) add(6,item,s);
        else if(/(?:\btests?\b|passed|verified|checked|verificat|teste|trecut|build succeeded)/i.test(s)||item.role==='Reported check') add(3,item,s);
      }
    }
  }
  const last=items.at(-1);
  if(!bins.some(group=>group.some(line=>line.startsWith('['+last.number+'] '))))
    add(5,last,last.text.slice(-420).split('\n').filter(Boolean).at(-1)||'');
  const text=[0,1,2,7,8,3,4,5,6].flatMap(i=>bins[i].length?[groups[i]+'\n'+bins[i].map(s=>'> '+s).join('\n')]:[]).join('\n\n');
  const observedFailures=bins[7].filter(line=>/^\[\d+\] (?:observed|exit (?:status|code)|assertion|rezultat observat):/i.test(line)&&
    (failure(line)||/\bexit(?: status| code)?[: ]+\s*[1-9]\d*\b/i.test(line)));
  return {text,blockers:[...bins[2],...observedFailures],details:bins[7]};
}

export function cursorTranscript(text){
  if(!/(?:^|\n)(?:#{1,4} +|\*\*)Cursor(?:\*\*)?\s*$/im.test(text))return null;
  let role=null,fence='',block=[];
  const messages=[];
  function flush(){
    if(role&&block.join('').trim())messages.push({role,text:block.join('\n').trim()});
    block=[];
  }
  for(const line of text.split(/\r?\n/)){
    const marker=line.trimStart().match(/^(\x60{3,}|~{3,})/)?.[1];
    if(marker)fence=fence?(marker.startsWith(fence)?'':fence):marker;
    const m=!fence && line.match(/^(?:#{1,4} +|\*\*)(User|Cursor)(?:\*\*)?\s*$/i);
    if(m){flush();role=m[1].toLowerCase()==='user'?'user':'assistant';}
    else if(role)block.push(line);
  }
  flush();
  return messages.some(x=>x.role==='user')?messages:null;
}
