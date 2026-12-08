/* Controle simples de estoque, salvo no navegador deste computador. */
(() => {
 'use strict';
 const el=id=>document.getElementById(id),key='dc_carimbo_estoque_local_v1';
 let state={version:1,items:[],events:[]},editing=null,storageError=false;
 const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const msg=(text,error=false)=>{el('stock-message').textContent=text;el('stock-message').dataset.error=String(error);};
 const count=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000000;
 function validate(data){
  if(!data||data.version!==1||!Array.isArray(data.items)||!Array.isArray(data.events)||data.items.length>10000||data.events.length>50000)throw Error('Backup ou estoque salvo inválido.');
  const ids=new Set(),names=new Set();
  for(const item of data.items){
   if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id)||typeof item.modelo!=='string'||!item.modelo.trim()||item.modelo.length>100||typeof item.cor!=='string'||!item.cor.trim()||item.cor.length>60||!count(item.saldo)||!count(item.minimo))throw Error('Há um cadastro inválido no estoque.');
   const name=norm(item.modelo)+'|'+norm(item.cor);if(names.has(name))throw Error('Há um modelo e cor repetidos no backup.');ids.add(item.id);names.add(name);
  }
  for(const event of data.events)if(!event||typeof event.data!=='string'||typeof event.item!=='string'||typeof event.text!=='string')throw Error('Há um registro inválido no histórico.');
  return data;
 }
 function read(){const raw=localStorage.getItem(key);return raw?validate(JSON.parse(raw)):{version:1,items:[],events:[]};}
 function event(data,item,text){data.events.unshift({data:new Date().toISOString(),item:item.modelo+' / '+item.cor,text});}
 async function write(change){
  const operation=()=>{
   try{const next=read();change(next);validate(next);localStorage.setItem(key,JSON.stringify(next));state=next;storageError=false;render();msg('Estoque salvo.');return true;}
   catch(error){msg('Não foi possível salvar: '+error.message,true);return false;}
  };
  if(navigator.locks?.request)return navigator.locks.request('dc-carimbo-estoque-local',operation);
  return operation();
 }
 const cell=(row,text)=>{const td=document.createElement('td');td.textContent=String(text);row.append(td);return td;};
 const button=(container,label,handler,disabled=false)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.disabled=disabled||storageError;b.addEventListener('click',handler);container.append(b);};
 async function adjust(id,delta){await write(data=>{const item=data.items.find(x=>x.id===id);if(!item)throw Error('Item não encontrado.');if(!count(item.saldo+delta))throw Error('A quantidade não pode ficar negativa ou ultrapassar 1.000.000.');item.saldo+=delta;event(data,item,(delta>0?'Entrada: +':'Saída: ')+delta+' · saldo '+item.saldo);});}
 function edit(id){const item=state.items.find(x=>x.id===id);if(!item)return;editing={...item};el('stock-model').value=item.modelo;el('stock-color').value=item.cor;el('stock-quantity').value=String(item.saldo);el('stock-minimum').value=String(item.minimo);el('stock-save-item').textContent='Salvar alterações';el('stock-cancel-edit').hidden=false;el('stock-model').focus();}
 function cancel(){editing=null;el('stock-add-form').reset();el('stock-save-item').textContent='Adicionar carimbo';el('stock-cancel-edit').hidden=true;}
 function render(){
  const wrap=el('stock-items');wrap.replaceChildren();const words=norm(el('stock-search').value).split(/\s+/).filter(Boolean);
  const items=state.items.filter(item=>words.every(word=>norm(item.modelo+' '+item.cor).includes(word))).sort((a,b)=>(a.modelo+' '+a.cor).localeCompare(b.modelo+' '+b.cor,'pt-BR'));
  for(const item of items){
   const row=document.createElement('tr');cell(row,item.modelo);cell(row,item.cor);cell(row,item.saldo);
   const badge=document.createElement('span');badge.className='stock-badge'+(item.saldo===0?' empty':item.saldo<=item.minimo?' low':'');badge.textContent=item.saldo===0?'Sem estoque':item.saldo<=item.minimo?'Estoque baixo':'Disponível';cell(row,'').append(badge);
   const actions=cell(row,'');actions.className='stock-actions';button(actions,'−',()=>adjust(item.id,-1),item.saldo===0);button(actions,'+',()=>adjust(item.id,1),item.saldo===1000000);button(actions,'Editar',()=>edit(item.id));
   if(item.saldo===0)button(actions,'Remover',()=>write(data=>{const current=data.items.find(x=>x.id===item.id);if(!current||current.saldo!==0)throw Error('Só é possível remover um cadastro sem estoque.');event(data,current,'Cadastro removido (saldo zero)');data.items=data.items.filter(x=>x.id!==item.id);}));
   wrap.append(row);
  }
  if(!items.length){const row=document.createElement('tr');cell(row,state.items.length?'Nenhum item encontrado.':'Cadastre o primeiro modelo e cor acima.').colSpan=5;wrap.append(row);}
  el('stock-units').textContent=String(state.items.reduce((sum,item)=>sum+item.saldo,0));const history=el('stock-events');history.replaceChildren();
  for(const entry of state.events.slice(0,100)){const row=document.createElement('tr');const date=new Date(entry.data);cell(row,Number.isNaN(date.getTime())?entry.data:date.toLocaleString('pt-BR'));cell(row,entry.item);cell(row,entry.text);history.append(row);}
  if(!state.events.length){const row=document.createElement('tr');cell(row,'Nenhuma alteração registrada.').colSpan=3;history.append(row);}
  el('stock-save-item').disabled=storageError;
 }
 el('stock-add-form').addEventListener('submit',async e=>{
  e.preventDefault();const item={modelo:el('stock-model').value.trim(),cor:el('stock-color').value.trim(),saldo:Number(el('stock-quantity').value),minimo:Number(el('stock-minimum').value)},expected=editing?{...editing}:null;
  const saved=await write(data=>{
   if(!item.modelo||!item.cor||!count(item.saldo)||!count(item.minimo))throw Error('Preencha modelo, cor e quantidades inteiras válidas.');
   if(data.items.some(x=>x.id!==expected?.id&&norm(x.modelo)===norm(item.modelo)&&norm(x.cor)===norm(item.cor)))throw Error('Esse modelo e cor já existem. Use Editar ou os botões + e −.');
   if(expected){const current=data.items.find(x=>x.id===expected.id);if(!current||['modelo','cor','saldo','minimo'].some(k=>current[k]!==expected[k]))throw Error('Esse item mudou em outra aba. Cancele a edição e abra o cadastro novamente.');Object.assign(current,item);event(data,current,'Cadastro atualizado · quantidade '+expected.saldo+' → '+item.saldo);}
   else{const created={id:crypto.randomUUID(),...item};data.items.push(created);event(data,created,'Cadastro inicial · quantidade '+item.saldo);}
  });if(saved)cancel();
 });
 el('stock-cancel-edit').addEventListener('click',cancel);el('stock-search').addEventListener('input',render);el('stock-back').addEventListener('click',()=>abrirSetor('carimbo'));
 el('stock-backup').addEventListener('click',()=>{try{const data=read(),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='Estoque_Carimbo_'+new Date().toLocaleDateString('pt-BR').replace(/\//g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){msg(error.message,true);}});
 el('stock-import').addEventListener('change',async e=>{
  try{const file=e.target.files[0];if(!file)return;if(file.size>5000000)throw Error('Arquivo muito grande.');const data=validate(JSON.parse(await file.text()));if(!confirm('Restaurar este backup e substituir o estoque salvo neste navegador?'))return;
   const operation=()=>{localStorage.setItem(key,JSON.stringify(data));state=data;storageError=false;cancel();render();msg('Backup restaurado.');};if(navigator.locks?.request)await navigator.locks.request('dc-carimbo-estoque-local',operation);else operation();
  }catch(error){msg('Não foi possível restaurar: '+error.message,true);}finally{e.target.value='';}
 });
 window.addEventListener('storage',e=>{if(e.key!==key)return;try{state=read();storageError=false;render();}catch(error){storageError=true;render();msg(error.message,true);}});
 if(typeof carimboTabelas!=='undefined')carimboTabelas.automatico.forEach(([modelo])=>el('stock-model-options').append(new Option(modelo,modelo)));
 try{state=read();}catch(error){storageError=true;msg('Não foi possível ler o estoque salvo. Restaure um backup para recuperar os dados.',true);}render();
})();
