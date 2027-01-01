// User-saved snapshots live in this window. Persistence requires an explicit export.
const shelf=get('shelf'), dialog=get('modelDialog');
let snapshots=[], baseline=0, pending=null;
function setDark(on){
  document.documentElement.classList.toggle('dark',on);
  get('theme').textContent=on?'☀':'☾';
  get('theme').setAttribute('aria-pressed',String(on));
}
setDark(matchMedia('(prefers-color-scheme: dark)').matches);
get('theme').onclick=()=>setDark(!document.documentElement.classList.contains('dark'));
function updateEstimate(){
  const warning=get('blockerWarning');
  const missing=changedBlockers(draftBlockers,editor.value);
  warning.hidden=!missing.length;
  warning.textContent=missing.length?'Blocker changed or missing. Check '+missing.join(', ')+' in the source before sharing.':'';
  get('reviewBar').hidden=!session;
  if(!session)return;
  get('ai').hidden=!desktop&&!window.relayModel;
  get('ai').disabled=get('keep').disabled=!editor.value.trim()||editor.value.length>64000;
  get('addRepro').disabled=!editor.value.trim();
  const {tokens,saved}=estimate(baseline,editor.value.length);
  get('estimate').textContent='~'+tokens.toLocaleString('en-US')+' tokens'+
    (saved>0?' · ~'+saved.toLocaleString('en-US')+' saved':'');
}
const reproDialog=get('reproDialog'),reproForm=get('reproForm');
get('addRepro').onclick=()=>reproDialog.showModal();
get('cancelRepro').onclick=()=>reproDialog.close();
reproDialog.onclose=()=>{reproForm.reset();get('reproNote').textContent='';};
reproForm.onsubmit=e=>{
  e.preventDefault();
  const lines=[];
  let filtered=false;
  for(const name of ['Command','Fixture','Observed','Tried']){
    const input=reproForm.elements.namedItem(name.toLowerCase());
    const value=clean(input.value);
    if(value!==input.value.trim()){input.value=value;filtered=true;}
    if(value)lines.push('> '+name+': '+value.replace(/\n/g,'\n> '));
  }
  const note=get('reproNote');
  if(filtered){note.textContent='Some text was filtered. Review it and try again.';return;}
  if(!lines.length){note.textContent='Enter at least one detail.';return;}
  const guidance=editor.value.includes(verifyFirst)?'':verifyFirst+'\n\n';
  const addition='\n\n'+guidance+'Reproduction notes (unverified)\n'+lines.join('\n');
  if(editor.value.length+addition.length>Number(get('budget').value)){
    note.textContent='These details exceed the budget. Shorten them or increase the preview budget first.';return;
  }
  editor.value+=addition;
  editor.oninput();
  reproDialog.close();editor.focus();editor.scrollTop=editor.scrollHeight;
};
function restoreSnapshot(row){
  if(session&&!confirm('Open this saved preview as a new import? This replaces the current selection and edits.'))return;
  modified=false;
  source=row.source;destination=row.target;
  load('Saved handoff\n'+row.text);
  editor.value=row.text;modified=true;baseline=row.text.length;
  countChars();shelf.close();
  message('Restored as an import. Verify the destination and project before sharing.');
}
function drawShelf(){
  const list=get('savedRows'),query=get('searchShelf').value.toLowerCase();
  list.replaceChildren();
  for(const row of snapshots) {
    const title=agents[row.source]+' → '+agents[row.target];
    if(!(title+' '+row.text).toLowerCase().includes(query))continue;
    const block=document.createElement('div'),open=document.createElement('button'),remove=document.createElement('button');
    open.textContent=title+' · '+new Date(row.time).toLocaleString();
    open.onclick=()=>restoreSnapshot(row);
    remove.textContent='Forget';
    remove.onclick=()=>{snapshots=snapshots.filter(s=>s!==row);drawShelf();};
    block.append(open,remove);list.append(block);
  }
  if(!list.children.length)list.textContent=snapshots.length?'No matching previews.':'No saved previews yet.';
  get('clearShelf').disabled=get('exportShelf').disabled=!snapshots.length;
}
get('archive').onclick=()=>{
  get('searchShelf').value=get('shelfNote').textContent='';
  drawShelf();shelf.showModal();
};
get('keep').onclick=()=>{
  if(snapshots.length>=20)return message('History is full. Export or forget a saved handoff first.',true);
  snapshots.unshift({source,target:destination,time:Date.now(),text:editor.value});
  message('Saved in this window. Open history to export.');
};
get('closeShelf').onclick=()=>shelf.close();
get('searchShelf').oninput=drawShelf;
get('clearShelf').onclick=()=>{
  if(confirm('Forget all saved previews in this window?')){snapshots=[];drawShelf();}
};
get('exportShelf').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(snapshots)],{type:'application/json'}));
  link.download='relay-history.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
get('importShelf').onclick=()=>get('shelfFile').click();
get('shelfFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file)return;
  try {
    if(file.size>8000000)throw Error();
    const rows=JSON.parse(await file.text());
    if(!Array.isArray(rows)||!rows.length||rows.length+snapshots.length>20)throw Error();
    const imported=rows.map(({source,target,text,time})=>{
      if(!agentList.includes(source)||!agentList.includes(target)||source===target||
         typeof text!=='string'||text.length>64000||!clean(text)||!Number.isFinite(new Date(time).getTime())||
         !Number.isSafeInteger(time))throw Error();
      return {source,target,time,text:clean(text)};
    });
    snapshots=[...imported,...snapshots];get('searchShelf').value='';drawShelf();
    get('shelfNote').textContent='Imported. Review each preview before using it.';
  }catch{get('shelfNote').textContent='Use a valid Relay history export. Keep up to 20 items total.';}
};
function clearCandidate(){
  get('candidate').value=get('modelNote').textContent='';
  get('candidate').hidden=get('accept').disabled=true;
}
get('modelName').oninput=clearCandidate;
get('ai').onclick=()=>{
  if(waiting||pending)return message('Wait for the current request to finish.',true);
  clearCandidate();dialog.showModal();
};
get('closeModel').onclick=()=>dialog.close();
dialog.onclose=clearCandidate;
function finishSummary(text){
  const before=pending;
  pending=null;
  get('generate').disabled=get('modelName').disabled=false;
  if(!dialog.open)return;
  if(before!==editor.value||!text||!clean(text)){
    get('modelNote').textContent='No summary applied. Check the installed model and local Ollama service.';
    return;
  }
  try{
    get('candidate').value=modelHandoff(text,source,destination,Number(get('budget').value));
    get('candidate').hidden=get('accept').disabled=false;
    get('modelNote').textContent='Proposed preview · check for omissions and invented details.';
  }catch(e){get('modelNote').textContent=e.message;}
}
get('generate').onclick=async()=>{
  if(pending||waiting)return;
  clearCandidate();
  const model=get('modelName').value.trim();
  if(!/^[\w][\w.:-]{0,95}$/.test(model)||/cloud/i.test(model)){
    get('modelNote').textContent='Enter a local model name, for example llama3.2.';return;
  }
  pending=editor.value;
  get('generate').disabled=get('modelName').disabled=true;
  get('modelNote').textContent='Summarizing locally…';
  const data={model,preview:clean(pending)};
  if(desktop&&!portable)return request('ollama',data);
  try{finishSummary(await window.relayModel(data));}catch{finishSummary('');}
};
get('accept').onclick=()=>{
  if(!get('candidate').value)return;
  editor.value=get('candidate').value;editor.oninput();dialog.close();editor.focus();
};
