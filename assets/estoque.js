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
 async function write(change){
  const operation=()=>{
   try{const next=read();change(next);validate(next);localStorage.setItem(key,JSON.stringify(next));state=next;storageError=false;render();msg('Estoque salvo.');return true;}
   catch(error){msg('Não foi possível salvar: '+error.message,true);return false;}
  };
  if(navigator.locks?.request)return navigator.locks.request('dc-carimbo-estoque-local',operation);
  return operation();
 }
 function updateControls(){
  el('stock-reset').hidden=shared;
  el('stock-local-tools').hidden=shared;
  el('stock-refresh').hidden=!shared;
  el('stock-refresh').disabled=remoteBusy;
  el('stock-seed').hidden=!shared||!remoteReady||initialized;
  el('stock-seed').disabled=remoteBusy;
  el('stock-operator-wrap').hidden=!shared;
  el('stock-connect').hidden=shared&&histLigado();
  el('stock-save-item').disabled=storageError||(shared&&(!remoteReady||remoteBusy||!initialized));
 }
 async function pullShared(){
  const result=await histApi('stock_list');
  if(!Array.isArray(result?.items)||!Array.isArray(result.events)||typeof result.initialized!=='boolean'){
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
   remoteReady=false;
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
  if(!remoteReady||remoteBusy||(!initialized&&action!=='stock_seed'))return false;
  const actor=el('stock-operator').value;
  if(!actor){msg('Selecione o atendente para registrar a alteração.',true);el('stock-operator').focus();return false;}
  const args={id:crypto.randomUUID(),payload:{...payload,actor}};
  remoteBusy=true;
  render();
  let saved=false;
  try{
   try{await histApi(action,args);}
   catch(error){if(error.rejected)throw error;await histApi(action,args);}
   saved=true;
   msg('Estoque compartilhado salvo.');
  }catch(error){msg('Não foi possível confirmar a gravação: '+error.message,true);}
  try{await pullShared();}catch(error){connectionError(error);}
  finally{remoteBusy=false;render();}
  return saved;
 }
 const cell=(row,text)=>{const td=document.createElement('td');td.textContent=String(text);row.append(td);return td;};
 const button=(container,label,handler,disabled=false)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.disabled=disabled||storageError||(shared&&(!remoteReady||remoteBusy||!initialized));b.addEventListener('click',handler);container.append(b);return b;};
 async function adjust(id,delta){
  if(shared){await writeShared('stock_move',{itemId:id,quantity:1,type:delta>0?'entrada':'saida'});return;}
  await write(data=>{const item=data.items.find(x=>x.id===id);if(!item)throw Error('Item não encontrado.');if(!count(item.saldo+delta))throw Error('A quantidade não pode ficar negativa ou ultrapassar 1.000.000.');item.saldo+=delta;event(data,item,(delta>0?'Entrada: +':'Saída: ')+delta+' · saldo '+item.saldo);});}
 async function removeColor(item){
  if(!confirm('Excluir a cor '+item.cor+' de '+item.modelo+'? Saldo atual: '+item.saldo+' un.'))return;
  const removed=shared?await writeShared('stock_delete',{itemId:item.id,revision:item.revision}):await write(data=>{
   const index=data.items.findIndex(current=>current.id===item.id);
   const current=data.items[index];
   if(!current||['modelo','cor','colorHex','saldo','minimo'].some(key=>current[key]!==item[key])){
    throw Error('A cor mudou em outra aba. Confira os dados antes de excluir.');
   }
   data.items.splice(index,1);
   event(data,current,'Cor excluída · saldo anterior: '+current.saldo+' un.');
  });
  if(removed&&editing?.id===item.id)cancel();
 }
 function edit(id){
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
  if(shared){
   const saved=expected?await writeShared('stock_edit',{...item,itemId:expected.id,revision:expected.revision}):await writeShared('stock_create',{...item,initial:item.saldo});
   if(saved)cancel();
   return;
  }
  const saved=await write(data=>{
   if(!item.modelo||!item.cor||!count(item.saldo)||!count(item.minimo))throw Error('Preencha modelo, cor e quantidades inteiras válidas.');
   if(data.items.some(x=>x.id!==expected?.id&&(norm(x.modelo)===norm(item.modelo)||(is301(x.modelo)&&is301(item.modelo)))&&norm(x.cor)===norm(item.cor)))throw Error('Esse modelo e cor já existem. Use Editar ou os botões + e −.');
   if(expected){const current=data.items.find(x=>x.id===expected.id);if(!current||['modelo','cor','colorHex','saldo','minimo'].some(k=>current[k]!==expected[k]))throw Error('Esse item mudou em outra aba. Cancele a edição e abra o cadastro novamente.');Object.assign(current,item);event(data,current,'Cadastro atualizado · quantidade '+expected.saldo+' → '+item.saldo);}
   else{const created={id:crypto.randomUUID(),...item};data.items.push(created);event(data,created,'Cadastro inicial · quantidade '+item.saldo);}
  });if(saved)cancel();
 });
 el('stock-nykon-301').addEventListener('click',event=>{
  selected301=!selected301;
  event.currentTarget.setAttribute('aria-pressed',String(selected301));
  el('stock-search').value='';
  render();
 });
 el('stock-cancel-edit').addEventListener('click',cancel);el('stock-search').addEventListener('input',render);el('stock-reset').addEventListener('click',()=>{if(!confirm('Restaurar as quantidades iniciais? O saldo atual será substituído: todas as cores do Nykon 301 começam com 0 unidades.'))return;write(data=>{data.items=initial().items;data.events.unshift({data:new Date().toISOString(),item:'Estoque de carimbos',text:'Estoque inicial restaurado · 0 unidades'});});});
 el('stock-backup').addEventListener('click',()=>{try{const data=read(),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='Estoque_Carimbo_'+new Date().toLocaleDateString('pt-BR').replace(/\//g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){msg(error.message,true);}});
 el('stock-import').addEventListener('change',async e=>{
  try{const file=e.target.files[0];if(!file)return;if(file.size>5000000)throw Error('Arquivo muito grande.');const data=apply301Colors(validate(JSON.parse(await file.text())));if(!confirm('Restaurar este backup e substituir o estoque salvo neste navegador?'))return;
   const operation=()=>{localStorage.setItem(key,JSON.stringify(data));state=data;storageError=false;cancel();render();msg('Backup restaurado.');};if(navigator.locks?.request)await navigator.locks.request('dc-carimbo-estoque-local',operation);else operation();
  }catch(error){msg('Não foi possível restaurar: '+error.message,true);}finally{e.target.value='';}
 });
 window.addEventListener('storage',e=>{if(e.key!==key||shared)return;try{state=read();storageError=false;render();}catch(error){storageError=true;render();msg(error.message,true);}});
 if(typeof carimboTabelas!=='undefined')carimboTabelas.automatico.forEach(([modelo])=>el('stock-model-options').append(new Option(modelo,modelo)));
 const operator=el('stock-operator');
 operator.replaceChildren(...Array.from(el('formal-atendente').options,option=>option.cloneNode(true)));
 try{operator.value=sessionStorage.getItem('dc_stock_operator')||'';}catch{}
 operator.addEventListener('change',()=>{try{sessionStorage.setItem('dc_stock_operator',operator.value);}catch{}});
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
