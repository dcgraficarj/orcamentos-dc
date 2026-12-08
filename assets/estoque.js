/* Controle de estoque local e compartilhado. */
(() => {
 'use strict';
 const el=id=>document.getElementById(id),key='dc_carimbo_estoque_local_v1';
 const model301='Nykon 301';
 let selected301=false,shared=false,initialized=false,remoteBusy=false,remoteReady=false;
 let state={version:1,items:[],events:[]},editing=null,storageError=false;
 const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const is301=model=>['carimbo','301','nykon 301','carimbo nº 301'].includes(norm(model));
 const msg=(text,error=false)=>{el('stock-message').textContent=text;el('stock-message').dataset.error=String(error);};
 const count=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000000;
 function validate(data){
  if(!data||data.version!==1||!Array.isArray(data.items)||!Array.isArray(data.events)||data.items.length>10000||data.events.length>50000)throw Error('Backup ou estoque salvo inválido.');
  const ids=new Set(),names=new Set();
  for(const item of data.items){
   if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id)||typeof item.modelo!=='string'||!item.modelo.trim()||item.modelo.length>100||typeof item.cor!=='string'||!item.cor.trim()||item.cor.length>60||!count(item.saldo)||!count(item.minimo))throw Error('Há um cadastro inválido no estoque.');
   if(item.colorHex!==undefined&&!/^#[0-9a-f]{6}$/i.test(item.colorHex))throw Error('Cor visual inválida.');
   const name=norm(item.modelo)+'|'+norm(item.cor);if(names.has(name))throw Error('Há um modelo e cor repetidos no backup.');ids.add(item.id);names.add(name);
  }
  for(const event of data.events)if(!event||typeof event.data!=='string'||typeof event.item!=='string'||typeof event.text!=='string')throw Error('Há um registro inválido no histórico.');
  return data;
 }
 const model301Colors=[
  ['Preto','#222222'],['Cinza','#969696'],['Roxo','#a374cf'],
  ['Azul bic','#194baf'],['Amarelo','#f5cc32'],['Rosa pink','#ec3980'],
  ['Laranja','#ff821c'],['Vermelho','#e3262e'],['Azul bebê','#acdff3'],
  ['Branco','#ffffff'],['Verde bandeira','#39884b']
 ];
 const colors={marrom:'#805d50','verde agua':'#7ed5c3',...Object.fromEntries(model301Colors.map(([cor,hex])=>[norm(cor),hex]))};
 const previousColorNames=new Map([['azul escuro','Azul bic'],['rosa','Rosa pink'],['verde','Verde bandeira']]);
 function apply301Colors(data){
  if(data.model301CatalogUpdated===true)return data;
  const modelItems=data.items.filter(item=>is301(item.modelo));
  const registeredColors=new Set(modelItems.map(item=>norm(item.cor)));
  for(const item of modelItems){
   if(!data.model301ResetApplied&&item.saldo>0){
    event(data,item,'Ajuste de saldo: '+item.saldo+' → 0');
    item.saldo=0;
   }
   const newName=previousColorNames.get(norm(item.cor));
   if(newName&&!registeredColors.has(norm(newName))){
    item.cor=newName;
    registeredColors.add(norm(newName));
   }
  }
  data.items=data.items.filter(item=>!is301(item.modelo)||item.saldo!==0||!['marrom','verde agua'].includes(norm(item.cor)));
  for(const [cor,colorHex] of model301Colors){
   if(registeredColors.has(norm(cor)))continue;
   let id='nykon-301-'+norm(cor).replaceAll(' ','-');
   while(data.items.some(item=>item.id===id))id+='-novo';
   data.items.push({id,modelo:model301,cor,colorHex,saldo:0,minimo:2});
  }
  data.model301ResetApplied=true;
  data.model301CatalogUpdated=true;
  return data;
 }
 function initial(){
  return apply301Colors({version:1,items:[],events:[]});
 }
 function read(){
  const raw=localStorage.getItem(key);
  if(!raw)return initial();
  const data=validate(JSON.parse(raw));
  return !data.items.length&&!data.events.length&&!data.model301ResetApplied?initial():apply301Colors(data);
 }
 function event(data,item,text){data.events.unshift({data:new Date().toISOString(),item:item.modelo+' / '+item.cor,text});}
 let editPassword='';
 const canEdit=()=>shared&&remoteReady&&!remoteBusy&&!storageError&&!!editPassword;
 function updateControls(){
  el('stock-local-tools').hidden=shared;
  el('stock-refresh').hidden=!shared;
  el('stock-refresh').disabled=remoteBusy;
  el('stock-seed').hidden=!editPassword||initialized;
  el('stock-seed').disabled=!canEdit();
  el('stock-unlock-form').hidden=!shared||!remoteReady||!!editPassword;
  el('stock-unlock').disabled=remoteBusy;
  el('stock-lock').hidden=!editPassword;
  el('stock-add-form').hidden=!editPassword||!initialized;
  el('stock-connect').hidden=shared&&histLigado();
  el('stock-save-item').disabled=!canEdit()||!initialized;
 }
 async function pullShared(){
  const result=await histApi('stock_list');
  if(!Array.isArray(result?.items)||!Array.isArray(result.events)||typeof result.initialized!=='boolean'||result.passwordRequired!==true){
   throw Error('Atualize a implantação do Apps Script com o código do estoque.');
  }
  initialized=result.initialized;
  state={items:result.items,events:result.events.map(entry=>({
   data:entry.data,item:[entry.modelo,entry.cor].filter(Boolean).join(' / ')||'Estoque compartilhado',
   text:entry.type+(entry.delta?' · '+(entry.delta>0?'+':'')+entry.delta:'')+' · '+entry.actor
  }))};
  remoteReady=true;
  el('stock-sync-status').textContent=initialized?'Estoque compartilhado · saldo sincronizado.':'Estoque compartilhado pronto para iniciar.';
 }
 function connectionError(error){
  remoteReady=false;
  el('stock-sync-status').textContent='Estoque compartilhado indisponível. O saldo exibido pode estar desatualizado.';
  msg(error.message,true);
 }
 async function refreshShared(){
  if(!shared||remoteBusy)return;
  if(!histLigado()){
   remoteReady=false;editPassword='';cancel();
   el('stock-sync-status').textContent='Conecte o Histórico para consultar o estoque compartilhado.';
   render();
   return;
  }
  remoteBusy=true;
  updateControls();
  try{await pullShared();}catch(error){connectionError(error);}
  finally{remoteBusy=false;render();}
 }
 async function writeShared(action,payload){
  if(!canEdit()||(!initialized&&action!=='stock_seed'))return false;
  const args={id:crypto.randomUUID(),payload,stockPassword:editPassword};
  remoteBusy=true;
  render();
  let saved=false;
  try{
   try{await histApi(action,args);}
   catch(error){if(error.rejected)throw error;await histApi(action,args);}
   saved=true;
   msg('Estoque compartilhado salvo.');
  }catch(error){
   if(/Senha de edição incorreta|senha de edição do estoque ainda/.test(error.message)){editPassword='';cancel();}
   msg('Não foi possível confirmar a gravação: '+error.message,true);
  }
  try{await pullShared();}catch(error){connectionError(error);}
  finally{remoteBusy=false;render();}
  return saved;
 }
 const cell=(row,text)=>{const td=document.createElement('td');td.textContent=String(text);row.append(td);return td;};
 const button=(container,label,handler,disabled=false)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.disabled=disabled||!canEdit()||!initialized;b.addEventListener('click',handler);container.append(b);return b;};
 async function adjust(id,delta){
  await writeShared('stock_move',{itemId:id,quantity:1,type:delta>0?'entrada':'saida'});
 }
 async function removeColor(item){
  if(!canEdit()||!confirm('Excluir a cor '+item.cor+' de '+item.modelo+'? Saldo atual: '+item.saldo+' un.'))return;
  const removed=await writeShared('stock_delete',{itemId:item.id,revision:item.revision});
  if(removed&&editing?.id===item.id)cancel();
 }
 function edit(id){
  if(!canEdit())return;
  const item=state.items.find(x=>x.id===id);
  if(!item)return;
  editing={...item};
  el('stock-model').value=item.modelo;
  el('stock-color').value=item.cor;
  el('stock-color-visual').value=item.colorHex||colors[norm(item.cor)]||'#cccccc';
  el('stock-quantity').value=String(item.saldo);
  el('stock-minimum').value=String(item.minimo);
  el('stock-color-label').textContent='Editar cor';
  el('stock-save-item').textContent='Salvar alterações';
  el('stock-cancel-edit').hidden=false;
  el('stock-color').focus();
 }
 function cancel(){editing=null;el('stock-add-form').reset();el('stock-color-label').textContent='Nova cor';el('stock-save-item').textContent='Adicionar';el('stock-cancel-edit').hidden=true;}
 function render(){
  const wrap=el('stock-items');wrap.replaceChildren();const words=norm(el('stock-search').value).split(/\s+/).filter(Boolean);
  const modelItems=selected301?state.items.filter(item=>is301(item.modelo)):state.items;
  const items=modelItems.filter(item=>words.every(word=>norm((is301(item.modelo)?model301+' ':'')+item.modelo+' '+item.cor).includes(word)));
  for(const item of items){
   const row=document.createElement('tr'),colorCell=cell(row,''),swatch=document.createElement('span');swatch.className='stock-swatch';swatch.style.backgroundColor=item.colorHex||colors[norm(item.cor)]||'#cccccc';colorCell.append(swatch,document.createTextNode(item.cor));
   if(new Set(state.items.map(x=>x.modelo)).size>1){const model=document.createElement('small');model.className='stock-model-note';model.textContent=item.modelo;colorCell.append(model);}
   cell(row,item.saldo);
   const badge=document.createElement('span');badge.className='stock-badge'+(item.saldo===0?' empty':item.saldo<=item.minimo?' low':'');badge.textContent=item.saldo===0?'Sem estoque':item.saldo<=item.minimo?'Baixo':'Disponível';cell(row,'').append(badge);
   const actions=cell(row,'');actions.className='stock-actions';button(actions,'−',()=>adjust(item.id,-1),item.saldo===0);button(actions,'+',()=>adjust(item.id,1),item.saldo===1000000);
   const editButton=button(actions,'',()=>edit(item.id));
   editButton.title='Editar cor';
   editButton.setAttribute('aria-label','Editar cor '+item.cor);
   editButton.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/></svg>';

   const deleteButton=button(actions,'',()=>removeColor(item));
   deleteButton.title='Excluir cor';
   deleteButton.setAttribute('aria-label','Excluir cor '+item.cor);
   deleteButton.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6m4-6v6"/></svg>';
   wrap.append(row);
  }
  if(!items.length){const row=document.createElement('tr');cell(row,state.items.length?'Nenhum item encontrado.':'Cadastre o primeiro modelo e cor acima.').colSpan=4;wrap.append(row);}
  el('stock-units').textContent=String(modelItems.reduce((sum,item)=>sum+item.saldo,0));el('stock-colors').textContent=String(new Set(modelItems.filter(item=>item.saldo>0).map(item=>norm(item.cor))).size);el('stock-low').textContent=String(modelItems.filter(item=>item.saldo<=item.minimo).length);const history=el('stock-events');history.replaceChildren();
  for(const entry of state.events.slice(0,100)){const row=document.createElement('tr');const date=new Date(entry.data);cell(row,Number.isNaN(date.getTime())?entry.data:date.toLocaleString('pt-BR'));cell(row,entry.item);cell(row,entry.text);history.append(row);}
  if(!state.events.length){const row=document.createElement('tr');cell(row,'Nenhuma alteração registrada.').colSpan=3;history.append(row);}
  updateControls();
 }
 el('stock-add-form').addEventListener('submit',async e=>{
  e.preventDefault();const item={colorHex:el('stock-color-visual').value,modelo:el('stock-model').value.trim(),cor:el('stock-color').value.trim(),saldo:Number(el('stock-quantity').value),minimo:Number(el('stock-minimum').value)},expected=editing?{...editing}:null;
  const saved=expected?await writeShared('stock_edit',{...item,itemId:expected.id,revision:expected.revision}):await writeShared('stock_create',{...item,initial:item.saldo});
  if(saved)cancel();
 });
 el('stock-nykon-301').addEventListener('click',event=>{
  selected301=!selected301;
  event.currentTarget.setAttribute('aria-pressed',String(selected301));
  el('stock-search').value='';
  render();
 });
 el('stock-cancel-edit').addEventListener('click',cancel);el('stock-search').addEventListener('input',render);
 el('stock-backup').addEventListener('click',()=>{try{const data=read(),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='Estoque_Carimbo_'+new Date().toLocaleDateString('pt-BR').replace(/\//g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){msg(error.message,true);}});
 window.addEventListener('storage',e=>{if(e.key!==key||shared)return;try{state=read();storageError=false;render();}catch(error){storageError=true;render();msg(error.message,true);}});
 if(typeof carimboTabelas!=='undefined')carimboTabelas.automatico.forEach(([modelo])=>el('stock-model-options').append(new Option(modelo,modelo)));
 el('stock-unlock-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!shared||!remoteReady||remoteBusy||editPassword)return;
  const field=el('stock-password'),password=field.value;
  remoteBusy=true;updateControls();
  try{
   const result=await histApi('stock_unlock',{stockPassword:password});
   if(result?.unlocked!==true)throw Error('O servidor não confirmou a senha.');
   editPassword=password;
   msg('Edição do estoque liberada nesta aba.');
  }catch(error){msg(error.message,true);}
  finally{field.value='';remoteBusy=false;render();}
 });
 el('stock-lock').addEventListener('click',()=>{editPassword='';cancel();render();msg('Edição do estoque bloqueada.');});
 el('stock-connect').addEventListener('click',()=>{el('abrir-historico').click();el('hist-config').open=true;});
 el('stock-refresh').addEventListener('click',refreshShared);
 el('stock-seed').addEventListener('click',async()=>{
  let items;
  try{items=read().items.map(({modelo,cor,colorHex,saldo,minimo})=>({modelo,cor,colorHex,saldo,minimo}));}
  catch(error){msg(error.message,true);return;}
  if(!confirm('Usar as '+items.length+' cores e os saldos deste computador para iniciar a base compartilhada de toda a equipe?'))return;
  await writeShared('stock_seed',{items});
 });
 function initializeConnection(){
  editPassword='';cancel();
  try{
   shared=shared||!!localStorage.getItem('dc_hist_url');
   if(!shared)state=read();
   else if(!remoteReady)state={items:[],events:[]};
  }catch(error){storageError=true;msg('Não foi possível ler as configurações de estoque.',true);}
  render();
  if(shared)refreshShared();
 }
 window.addEventListener('dc-stock-connection',initializeConnection);
 el('tab-carimbo').addEventListener('click',refreshShared);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshShared();});
 setInterval(()=>{if(shared&&!document.hidden&&!el('setor-carimbo').hidden)refreshShared();},15000);
 initializeConnection();
})();
