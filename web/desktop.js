// Enabled only by the desktop shell. The standalone HTML never touches session directories.
let catalog=[], filter='all', active=null, waiting=false, clients={}, sent=false;
function request(kind,data={}) {
  if(waiting) return;
  waiting=true;
  document.body.classList.add('waiting');
  get('refresh').disabled=true;
  updateLaunch();
  if(portable)return window.relayRequest({kind,...data});
  window.chrome.webview.postMessage({kind,...data});
}
function showLibrary(open) {
  get('library').hidden=!open;
  get('sessiontab').setAttribute('aria-pressed',String(open));
  if(open) {
    get('paste').hidden=get('dropbox').hidden=true;
    for(const id of ['filetab','pastetab']) get(id).setAttribute('aria-pressed','false');
    drawHistory();
  }
}
function filterSource(agent){
  filter=agent;
  if(agent!=='all'){source=agent;direction();}
  drawHistory();
}
function drawHistory(){
  const target=get('history');
  target.replaceChildren();
  const search=get('query').value.toLowerCase().trim();
  const found=catalog.filter(row=>(!get('projects').value || row.folder===get('projects').value) && (filter==='all'||filter===row.agent) &&
      [row.title,row.folder,agents[row.agent]].join(' ').toLowerCase().includes(search));
  for (const id of ['all','claude','codex','cursor','gemini']){
    const count=id==='all'?catalog.length:catalog.filter(x=>x.agent===id).length;
    get(id).hidden=!count && ['cursor','gemini'].includes(id) && filter!==id;
    get(id).textContent=(agents[id]||'All')+'  '+count;
    get(id).setAttribute('aria-pressed',String(filter===id));
  }
  if(!found.length) {
    const p=document.createElement('p');
    p.textContent=waiting?'Looking for local sessions…':catalog.length?'No matching sessions. Try another project or agent.':'No sessions found. Open a file or paste text to continue.';
    target.append(p);
    return;
  }
  let shown=0;
  function more() {
    const frag=document.createDocumentFragment();
    for(const row of found.slice(shown,shown+60)) {
      const btn=document.createElement('button'),desc=document.createElement('span');
      const title=document.createElement('b'),sub=document.createElement('small');
      const when=document.createElement('time');
      btn.className='historyRow';
      btn.innerHTML=marks[row.agent];
      title.textContent=clean(row.title)||'Local session';
      sub.textContent=agents[row.agent]+' · '+(row.folder||'Choose project on open');
      btn.title=title.textContent+'\n'+sub.textContent;
      const date=new Date(row.modified);
      when.textContent=date.toLocaleDateString(undefined,{month:'short',day:'numeric'})+
        '\n'+date.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
      desc.append(title,sub);btn.append(desc,when);
      btn.onclick=()=>{message('Reading selected session…');request('read',{key:row.key});};
      frag.append(btn);
    }
    target.append(frag);shown+=60;
    if(shown<found.length) {
      const next=document.createElement('button');
      const count=Math.min(60,found.length-shown);
      next.type='button';
      next.className='link';
      next.textContent='Show '+count+' more '+(count===1?'session':'sessions');
      next.onclick=()=>{next.remove();more();};target.append(next);
    }
  }
  more();
}
function bindSession(row) {
  active=row;sent=false;
  get('continueTransfer').hidden=true;
  get('choose').hidden=portable;
  showLibrary(false);
  get('reset').textContent=active?'← Sessions':'Clear';
  const compact=!!row;
  get('copy').classList.toggle('compact',compact);
  get('copy').title=compact?'Copy preview':'';
  get('copy').setAttribute('aria-label',compact?'Copy preview':'Copy handoff');
  get('launch').hidden=get('destination').hidden=!row;
}
function gitStatus(report){
  if(!report)return {title:'Git review off',detail:''};
  if(report.unavailable)return {title:'Git check unavailable',detail:'Check Git and the saved commit. Reported results are unverified.',pause:true};
  const {sha,head,committed,local,reviewRequired}=report;
  const id=sha.slice(0,9);
  if(!committed.files&&!local.files)return {title:'No Git changes · '+id,detail:'Reported checks remain unverified.'};
  return {title:reviewRequired?'Tests or config changed':'Results may be stale',pause:true,
    detail:'Since '+id+' → '+head.slice(0,9)+' · '+committed.files+' committed, '+local.files+' local. '+
      (reviewRequired?'Review the test or configuration changes. ':'')+'Recheck reported results.'};
}
const comparisonLog=new Map();
let displayedGit;
function drawGit(){
  const panel=get('gitPanel'),status=gitStatus(active.git);
  if(displayedGit!==active.git){
    displayedGit=active.git;
    const rows=comparisonLog.get(active.folder)||[];
    const lines=[];
    if(active.git){
      rows.unshift(new Date().toLocaleTimeString()+' · '+status.title);
      comparisonLog.set(active.folder,rows.slice(0,8));
      for(const field of ['committed','local']){
        const group=active.git[field];
        if(!group)continue;
        for(const name of (group.paths||active.git.paths?.[field]||[]))
          lines.push(field+'  '+JSON.stringify(name));
        if(group.files>100)lines.push('… '+(group.files-100)+' more');
      }
    }else comparisonLog.delete(active.folder);
    get('gitFiles').hidden=!active.git;
    get('gitFiles').open=false;
    get('gitList').textContent=[...lines,...rows.slice(0,8)].join('\n');
  }
  panel.hidden=!active.folder||!active.exists;
  panel.dataset.state=status.pause?'warn':active.git?'match':'off';
  get('gitState').textContent=status.title;
  get('gitDetail').textContent=status.detail;
  get('gitSet').textContent=active.git?'Manage':'Set baseline';
  get('gitCheck').hidden=!active.git;
  get('gitAttach').hidden=!status.pause;
  for(const id of ['gitSet','gitPin','gitForget','gitCheck','gitAttach'])get(id).disabled=waiting||sent;
  return status.pause;
}
function updateLaunch() {
  if(!active)return;
  const paused=drawGit();
  const agent=destination;
  const title=agents[agent];
  get('project').textContent=active.folder||'Select a project folder';
  get('project').title=active.folder||'';
  const issue=paused?'Transfer paused. Review the changes, then copy manually or update the baseline after verification.':
    !clients[agent]?title+' CLI was not detected. Use Copy or install the CLI and refresh.':
    !active.exists?'Select a project folder that exists on this PC.':
    editor.value.length>16000?'Shorten the preview to 16,000 characters for direct transfer.':
    editor.value.trimStart().startsWith('-')?'Start your handoff with text.':'';
  get('notice').textContent=sent?'Launch requested. Check the destination terminal before trying again.':
    issue||'Opens a new CLI session in this folder and sends the preview to '+title+'. Choose a trusted project. Your provider may charge for use.';
  get('launch').textContent=sent?'Launch requested':'Transfer to '+title+' ↗';
  get('launch').disabled=waiting||sent||!!issue||!editor.value.trim();
  get('choose').disabled=waiting||sent;
}
function projectLabels(rows) {
  const groups=new Map();
  for(const {folder,agent} of rows)if(folder){
    if(!groups.has(folder))groups.set(folder,[]);
    groups.get(folder).push(agent);
  }
  for(const [path,list] of groups){
    const counts=agentList.filter(id=>list.includes(id)).map(id=>agents[id]+' '+list.filter(agent=>agent===id).length);
    groups.set(path,path+' ('+list.length+') · '+counts.join(' · '));
  }
  return groups;
}
function receive({data}) {
  waiting=false;document.body.classList.remove('waiting');get('refresh').disabled=false;
  message();
  if(data.kind==='summary') finishSummary(data.summary);
  if(data.kind==='error'){
    if(get('gitDialog').open)get('gitError').textContent=data.error;
    else if(memoryDialog.open)noteStatus(data.error);
    else message(data.error,true);
  }
  if(data.kind==='sessions'){
    const projects=get('projects'),previous=projects.value;
    const groups=projectLabels(data.rows);
    projects.replaceChildren(new Option('All projects · '+groups.size,''));
    for(const [path,label] of groups)projects.add(new Option(label,path));
    if(groups.has(previous))projects.value=previous;
    get('updates').checked=!!data.updates;get('wsl').checked=!!data.wsl;
    get('newVersion').hidden=!data.update;
    get('newVersion').textContent=data.update?'Relay '+data.update+' available at github.com/HatcherLabs/hatcher-relay/releases':'';
    catalog=data.rows; clients={codex:data.codex,claude:data.claude,cursor:data.cursor,gemini:data.gemini,opencode:data.opencode};
    if(catalog.length && filter==='all'){source=catalog[0].agent;direction();}
    drawHistory();
  }
  if(data.kind==='session'){
    function openPart(delta,current=data){
      const {key,agent,folder,exists,partial,notes,git}=current;
      const row={key,agent,folder,exists,partial,notes,git};
      load(delta?data.raw.slice(data.offset):data.raw,true,false,row);
      if(active!==row)return;
      const button=get('continueTransfer');
      button.hidden=!data.offset;
      button.disabled=data.offset===data.raw.length;
      button.textContent=button.disabled?'No new messages':delta?'Show full conversation':'Continue from last transfer';
      button.onclick=()=>openPart(!delta,{...active,notes:savedNotes});
    }
    openPart(false);
  }
  if(data.kind==='folder'&&active){
    active.git=data.git;
    if(active.folder!==data.folder){
      active.folder=data.folder;active.exists=data.exists;
      savedNotes=data.notes||'';
      if(memory){memory='';render();}
      memoryLabel();message('Project changed. Review the preview.');
    }
  }
  if(data.kind==='git'&&active?.key===data.key){
    active.git=data.git;
    get('gitDialog').close();
    if(data.paused)message('Git review paused transfer. No agent was started.',true);
  }
  if(data.kind==='memory'&&active){
    savedNotes=data.notes||'';memoryLabel();
    get('forgetMemory').hidden=!savedNotes;
    if(!savedNotes)notesBox.value='';
    noteStatus(savedNotes?'Saved for this project. Attach separately to include in the preview.':'Saved notes deleted. Existing preview text is unchanged.');
  }
  if(data.kind==='launched'||data.kind==='closed'){
    sent=true;
    if(data.unsaved)message('Launch requested. Checkpoint could not be saved.',true);
    else if(data.kind==='launched')message('Started '+agents[destination]+' in a new terminal.');
    else message('Terminal exited with code '+data.code+'. Check the CLI before retrying.',true);
  }
  updateLaunch();
}
function initDesktop(){
  const dialog=get('gitDialog');
  const gitRequest=action=>request('git',{key:active.key,action,sha:get('gitSha').value.trim().toLowerCase()});
  get('gitSet').onclick=()=>{
    get('gitFolder').textContent=active.folder;
    get('gitSha').value=get('gitError').textContent='';
    get('gitSaved').textContent=active.git?.sha?'Saved commit '+active.git.sha:'';
    get('gitForget').hidden=!active.git;
    dialog.showModal();
  };
  get('gitPin').onclick=()=>gitRequest('pin');
  get('gitForget').onclick=()=>gitRequest('forget');
  get('gitCancel').onclick=()=>dialog.close();
  get('gitCheck').onclick=()=>gitRequest('check');
  get('gitAttach').onclick=()=>{
    const state=gitStatus(active.git);
    const text='Git review: '+state.title+'. '+state.detail;
    if(!editor.value.includes(text)){
      editor.value+='\n\n'+text;
      editor.dispatchEvent(new Event('input'));
    }
  };
  get('projects').onchange=()=>filterSource('all');
  get('linux').hidden=portable;
  for(const id of ['updates','wsl'])get(id).onchange=()=>request(id,{enabled:get(id).checked});
  setInterval(()=>{if(!document.hidden&&!session&&!waiting&&!get('library').hidden&&!document.querySelector('dialog[open]'))request('scan');},60000);
  if(!portable)window.chrome.webview.addEventListener('message',receive);
  get('sessiontab').hidden=false;
  get('sessiontab').onclick=()=>showLibrary(true);
  for(const id of ['all','claude','codex','cursor','gemini']) get(id).onclick=()=>filterSource(id);
  get('query').oninput=drawHistory;
  get('refresh').onclick=()=>{message('Refreshing local sessions…');request('scan');};
  get('choose').onclick=()=>{if(!memory||allowReset())request('folder',{key:active.key});};
  get('launch').onclick=()=>{
    if(!active||sent||waiting||get('launch').disabled)return;
    message('Starting destination…');
    request('launch',{key:active.key,prompt:editor.value,target:destination});
  };
  document.querySelector('.local').textContent='Local sessions';
  document.querySelector('footer span').lastChild.textContent='Preview locally. Transfer sends only the preview.';
  get('info').querySelector('.guide').firstElementChild.textContent='Select a local session, review the project folder and edit the handoff. Transfer opens an interactive CLI in that project. Your agent may contact its provider. No existing conversation is overwritten.';
  get('empty').querySelector('p').textContent='Select a session, then review the handoff.';
  request('scan');showLibrary(true);
}
