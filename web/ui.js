const get=id=>document.getElementById(id);
const paths={
  question:'M9 9a3 3 0 1 1 4.5 2.6Q12 12 12 14M12 17v.1 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  flask:'M9 2h6M10 2v7L4 19Q3 22 6 22h12q3 0 2-3L14 9V2M7 15h10',
  swap:'M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5',
  upload:'M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9L13 2v5a2 2 0 0 0 2 2h5M12 18v-6m-3 3 3-3 3 3',
  folder:'M2 7V5a1 1 0 0 1 1-1h6l3 3h8a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1ZM2 9h20',
  down:'M6 9l6 6 6-6',
  copy:'M10 8h9q2 0 2 2v10q0 2-2 2h-9q-2 0-2-2V10q0-2 2-2ZM15 5V4q0-2-2-2H4Q2 2 2 4v10q0 2 2 2h1',
  download:'M12 3v12m-5-5 5 5 5-5M3 15v5q0 1 1 1h16q1 0 1-1v-5',
  lock:'M6 10h12q2 0 2 2v8q0 2-2 2H6q-2 0-2-2v-8q0-2 2-2ZM7 10V7a5 5 0 0 1 10 0v3'
};
for(const el of document.querySelectorAll('i[data-icon]')){
  const key=el.dataset.icon;
  const size=({upload:76,swap:27,folder:23,lock:19,download:24})[key]||21;
  el.innerHTML=key==='pages'?
    '<svg width="124" height="106" viewBox="0 0 124 106" aria-hidden="true"><g fill="white" stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><rect x="14" y="21" width="56" height="67" rx="7" transform="rotate(-16 42 54)"/><rect x="37" y="9" width="54" height="73" rx="6" transform="rotate(5 64 46)"/><g transform="rotate(12 83 63)"><path d="M60 26h31l18 18v48q0 6-6 6H60q-6 0-6-6V32q0-6 6-6Z"/><path d="M91 26v18h18M67 55h27M67 67h27M67 79h18"/></g></g></svg>':
    '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[key]+'"/></svg>';
}
const marks={
  claude:'<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">'+Array.from({length:13},(_,i)=>'<path d="M18 18L'+(17+i%3)+' '+(1+i%4)+'" transform="rotate('+(i*360/13)+' 18 18)" stroke="#ea6228" stroke-linecap="round" stroke-width="'+(2.4+i%3*0.6)+'"/>').join('')+'</svg>',
  codex:'<svg width="40" height="34" viewBox="0 0 40 34" aria-hidden="true"><rect width="40" height="34" rx="8" fill="#146aff"/><path d="m10 10 7 7-7 7m11 0h9" fill="none" stroke="white" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
const portable=document.documentElement.dataset.desktop==='portable';
const desktop=portable || document.documentElement.dataset.desktop==='windows' && !!window.chrome?.webview;
let destination='codex', smart=false, memory='', savedNotes='';
const agentList=Object.keys(agents);
for(const name of agentList) if(!marks[name]) marks[name]='<span class="agentMark '+name+'">'+agents[name][0]+'</span>';
let source='claude', session=null, selected=new Set(), modified=false;
let draftBlockers=[];
const editor=get('editor');
let visible=[], selectedOnly=false;
const searchBox=get('findMessage');
function updateSelection(){
  const filtered=selectedOnly || !!searchBox.value.trim();
  const all=visible.length>0 && visible.every(i=>selected.has(i));
  get('count').textContent=selected.size+' of '+session.entries.length+' selected'+(filtered?' · '+visible.length+' shown':'');
  get('toggle').disabled=!visible.length;
  get('toggle').textContent=filtered?(all?'Deselect shown':'Select shown'):(all?'Select none':'Select all');
}
function message(str='',error=false){
  get('status').textContent=str;
  get('status').classList.toggle('error',error);
}
function direction(){
  if(destination===source)destination=other(source);
  for(const [id,value] of [['from',source],['to',destination]]){
    const node=get(id);
    node.innerHTML=marks[value];
    const pick=document.createElement('select');
    pick.setAttribute('aria-label',id==='from'?'Source agent':'Destination agent');
    for(const name of agentList){
      if(id==='to' && name===source)continue;
      pick.add(new Option(agents[name],name));
    }
    pick.value=value;
    pick.disabled=(id==='from'&&!!session?.source)||(desktop&&!!active&&sent);
    pick.onchange=()=>{
      if(!allowReset()){pick.value=value;return;}
      if(id==='to')destination=pick.value;
      else {source=pick.value;if(session)list();}
      render();message();
    };
    node.append(pick);
  }
  get('copy').lastElementChild.textContent='Copy for '+agents[destination];
}
function countChars(){
  updateEstimate();
  const limit=Number(get('budget').value);
  const length=editor.value.length;
  const budget=session?' / '+limit.toLocaleString('en-US'):'';
  const over=session&&length>limit?' · '+(length-limit).toLocaleString('en-US')+' over':'';
  get('chars').textContent=length.toLocaleString('en-US')+budget+' chars'+over;
  if(desktop) updateLaunch();
  get('copy').disabled=get('download').disabled=!editor.value.trim();
}
function render(){
  direction();
  get('empty').hidden=!!session;
  editor.hidden=get('options').hidden=get('tools').hidden=!session;
  get('tabs').hidden=!!session;
  get('reset').hidden=get('review').hidden=!session;
  modified=false;
  draftBlockers=[];
  if(session){
    get('smart').setAttribute('aria-pressed',String(smart));
    get('full').setAttribute('aria-pressed',String(!smart));
    memoryLabel();
    const result=compose({entries:session.entries,source,target:destination,selected,smart,memory,limit:Number(get('budget').value)});
    editor.value=result.prompt;
    draftBlockers=result.blockers||[];
    baseline=smart?compose({entries:session.entries,source,target:destination,selected,memory}).originalLength:result.originalLength;
    get('cut').textContent=result.shortened?'Middle omitted':'';
    updateSelection();
  } else editor.value='';
  countChars();
}
function tab(paste){
  if(desktop) showLibrary(false);
  get('dropbox').hidden=paste;
  get('paste').hidden=!paste;
  get('filetab').setAttribute('aria-pressed',String(!paste));
  get('pastetab').setAttribute('aria-pressed',String(paste));
  message();
}
function allowReset(){
  return !modified || confirm('Replace your handoff edits with a new preview?');
}
function resetSearch(){
  searchBox.value='';
  selectedOnly=false;
  get('selectedOnly').setAttribute('aria-pressed','false');
  visible=[];
  get('messages').scrollTop=0;
}
function list(){
  const fragment=document.createDocumentFragment();
  const term=searchBox.value.trim();
  const needle=term?new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'iu'):null;
  visible=[];
  session.entries.forEach(({role,text},i)=>{
    if(selectedOnly && !selected.has(i))return;
    const hit=needle?.exec(text);
    if(needle && !hit)return;
    visible.push(i);
    const label=document.createElement('label'), box=document.createElement('input');
    const desc=document.createElement('span'), name=document.createElement('b');
    box.type='checkbox';box.checked=selected.has(i);
    box.onchange=()=>{
      if(!allowReset()){box.checked=!box.checked;return;}
      if(box.checked) selected.add(i); else selected.delete(i);
      if(selectedOnly)list();
      render();message();
    };
    name.textContent=(i+1)+' · '+(role==='user'?'User':role==='assistant'?agents[source]:role);
    desc.className='excerpt';desc.append(name);
    if(hit){
      const start=Math.max(0,hit.index-85), end=hit.index+hit[0].length;
      const mark=document.createElement('mark');
      mark.textContent=hit[0];
      desc.append((start?'…':'')+text.slice(start,hit.index).replace(/\s+/g,' '),mark,
        text.slice(end,end+200)+(end+200<text.length?'…':''));
    }else desc.append(text);
    label.append(box,desc);fragment.append(label);
  });
  if(!visible.length){
    const empty=document.createElement('p');
    empty.className='noResults';
    empty.textContent=selectedOnly&&!selected.size?'No messages selected.':
      selectedOnly?'No selected messages match.':'No messages match this search.';
    const clear=document.createElement('button');
    clear.type='button';
    clear.textContent='Clear filters';
    clear.onclick=()=>{
      resetSearch();
      filterMessages();
      searchBox.focus();
    };
    empty.append(clear);
    fragment.append(empty);
  }
  get('messages').replaceChildren(fragment);
  updateSelection();
}
function filterMessages(){
  if(!session)return;
  get('messages').scrollTop=0;
  list();
}
searchBox.oninput=filterMessages;
get('selectedOnly').onclick=()=>{
  selectedOnly=!selectedOnly;
  get('selectedOnly').setAttribute('aria-pressed',String(selectedOnly));
  filterMessages();
};
function load(raw,strict=false,example=false,local=null) {
  try {
    const next=parseSession(raw,{strict});
    if(!allowReset()) return;
    savedNotes=local?.notes||'';memory='';smart=false;
    if(desktop) bindSession(local||{key:'import',agent:next.source||source,folder:null,exists:false});
    session=next;
    source=session.source||source;
    selected=suggested(session.entries);
    resetSearch();
    get('dropbox').hidden=get('paste').hidden=true;
    get('notes').value='';
    get('locate').open=false;
    const notes=['Review for private information before sharing.'];
    if(example) notes.unshift('Example session.');
    if(session.masked) notes.unshift(session.masked+' entries filtered.');
    if(session.malformed) notes.unshift(session.malformed+' malformed lines skipped.');
    if(session.skipped) notes.unshift(session.skipped+' older entries omitted.');
    if(session.record) notes.unshift('Saved notes only. Use the CLI to compare Git state.');
    if (local?.partial) notes.unshift('Large file · first 2 and last 14 MiB only.');
    get('filters').textContent=notes.join(' ');
    list();render();message();
  } catch(e){message(e.message,true);}
}
function reset(){
  if(!allowReset())return;
  if(desktop) bindSession(null);
  memory=savedNotes=get('memoryNotes').value='';smart=false;
  session=null;selected.clear();resetSearch();get('messages').replaceChildren();get('filters').textContent='';
  get('file').value=get('notes').value='';tab(false);render();if(desktop) showLibrary(true);
}
async function file(f){
  if(!f)return;
  get('file').value='';
  if(f.size>maxBytes) return message('Choose a file up to 64 MiB.',true);
  try {load(await f.text(),/\.jsonl?$/i.test(f.name));}
  catch {message('Could not read the file.',true);}
}
get('sample').onclick=()=>load(samples[source],source!=='cursor',true);
get('swap').onclick=()=>{
  const previousSource=source,previousTarget=destination;
  if(session?.source){
    if (!confirm('Clear this session and reverse the transfer direction?')) return;
    modified=false;reset();
  } else if(!allowReset()) return;
  source=previousTarget;destination=previousSource;if(session)list();render();message();
  if(desktop && !get('library').hidden) filterSource(['claude','codex'].includes(source)?source:'all');
};
get('filetab').onclick=()=>tab(false);
get('pastetab').onclick=()=>{tab(true);get('notes').focus();};
get('use').onclick=()=>load(get('notes').value);
get('browse').onclick=()=>get('file').click();
get('file').onchange=e=>file(e.target.files[0]);
document.ondragover=e=>e.preventDefault();
document.ondrop=e=>e.preventDefault();
get('drop').ondragover=e=>{e.preventDefault();get('drop').classList.add('active');};
get('drop').ondragleave=()=>get('drop').classList.remove('active');
get('drop').ondrop=e=>{
  e.preventDefault();get('drop').classList.remove('active');
  if(e.dataTransfer.files.length!==1) return message('Drop one session file at a time.',true);
  file(e.dataTransfer.files[0]);
};
get('reset').onclick=reset;
get('toggle').onclick=()=>{
  if(!allowReset())return;
  const clear=visible.every(i=>selected.has(i));
  for(const i of visible)if(clear)selected.delete(i);else selected.add(i);
  list();render();message();
};
let previous=get('budget').value;
get('budget').onchange=e=>{
  if(!allowReset()){e.target.value=previous;return;}
  previous=e.target.value;render();message();
};
editor.oninput=()=>{modified=true;countChars();get('cut').textContent='Edited';message();};
get('restore').onclick=()=>{if(allowReset()){render();message();}};
get('copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(editor.value);
    message('Copied. Paste into a new '+agents[destination]+' session.');
  }catch{
    editor.focus();editor.select();
    message('Text selected. Use Ctrl+C or ⌘C to copy.');
  }
};
get('download').onclick=()=>{
  const url=URL.createObjectURL(new Blob([editor.value],{type:'text/markdown;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='handoff-for-'+destination+'.md';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);message('Markdown download requested.');
};
get('help').onclick=()=>get('info').showModal();
get('close').onclick=()=>get('info').close();
