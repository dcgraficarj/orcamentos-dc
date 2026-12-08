/* Estoque compartilhado: nenhum saldo é gravado no armazenamento local. */
(() => {
 'use strict';
 const el=id=>document.getElementById(id), state={connected:false,busy:false,items:[],events:[],total:0,offset:0,credentials:null,generation:0,editing:null,movement:null,pending:null};
 const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const message=(text,error=false)=>{el('stock-message').textContent=text;el('stock-message').dataset.error=String(error);};
 const validCredentials=c=>/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(c.url)&&c.key.length>=32;
 const currentFilter=()=>({itemId:el('stock-event-item').value,from:el('stock-from').value,to:el('stock-to').value});
 function pendingSave(value){state.pending=value;try{if(value)sessionStorage.setItem('dc_stock_pending',JSON.stringify(value));else sessionStorage.removeItem('dc_stock_pending');}catch(e){}controls();}
 function controls(){
  document.querySelectorAll('[data-stock-write]').forEach(button=>button.disabled=!state.connected||state.busy||!!state.pending);
  el('stock-connect').disabled=state.busy;el('stock-refresh').disabled=state.busy;el('stock-filter').disabled=state.busy;
  el('stock-export').disabled=!state.connected||state.busy;el('stock-retry').disabled=!state.connected||state.busy||!state.pending;
  el('stock-pending').hidden=!state.pending;el('stock-prev').disabled=state.busy||!state.connected||state.offset===0;
  el('stock-next').disabled=state.busy||!state.connected||state.offset+100>=state.total;
 }
 async function api(action,args={},credentials=state.credentials){
  if(!credentials||!validCredentials(credentials))throw Error('Conecte a URL e a chave da equipe para consultar o estoque compartilhado.');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
  try{
   const response=await fetch(credentials.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...args,action,key:credentials.key}),redirect:'follow',signal:controller.signal});
   const data=await response.json();
   if(!data.ok){const error=Error(data.error||'Não foi possível concluir.');error.rejected=data.rejected===true;throw error;}
   return data.result;
  }catch(error){if(error.name==='AbortError')throw Error('A conexão demorou a responder. Atualize a consulta ou reenvie o lançamento pendente.');throw error;}
  finally{clearTimeout(timer);}
 }
 const cell=(row,text)=>{const td=document.createElement('td');td.textContent=text;row.append(td);return td;};
 const action=(container,label,handler)=>{const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;button.dataset.stockWrite='';button.addEventListener('click',handler);container.append(button);return button;};
 function renderItems(){
  const wrap=el('stock-items');wrap.replaceChildren();
  const words=norm(el('stock-search').value).trim().split(/\s+/).filter(Boolean),filter=el('stock-alert-filter').value;
  const selected=state.items.filter(item=>words.every(word=>norm(item.modelo+' '+item.cor).includes(word))&&(filter!=='low'||item.saldo<=item.minimo)&&(filter!=='empty'||item.saldo===0));
  for(const item of selected){
   const row=document.createElement('tr');cell(row,item.modelo);cell(row,item.cor);cell(row,String(item.saldo));cell(row,String(item.minimo));
   const badge=document.createElement('span');badge.className='stock-badge'+(item.saldo===0?' empty':item.saldo<=item.minimo?' low':'');badge.textContent=item.saldo===0?'Sem estoque':item.saldo<=item.minimo?'Estoque baixo':'Disponível';cell(row,'').append(badge);
   const buttons=cell(row,'');buttons.className='stock-actions';action(buttons,'Entrada',()=>openMovement(item,'entrada'));action(buttons,'Saída',()=>openMovement(item,'saida'));action(buttons,'Editar cadastro',()=>openItem(item));wrap.append(row);
  }
  if(!selected.length){const row=document.createElement('tr');cell(row,state.items.length?'Nenhum item corresponde ao filtro.':'Nenhum item cadastrado. Cadastre um modelo, uma cor e a quantidade contada.').colSpan=6;wrap.append(row);}
  controls();
 }
 function renderEvents(){
  const wrap=el('stock-events');wrap.replaceChildren();const items=new Map(state.items.map(item=>[item.id,item]));
  for(const event of state.events){
   const item=items.get(event.itemId),row=document.createElement('tr');cell(row,event.data.replace('T',' '));cell(row,item?item.modelo+' / '+item.cor:'Item não encontrado');cell(row,event.type+(event.reversed?' (estornado)':''));cell(row,(event.delta>0?'+':'')+event.delta);cell(row,event.actor);cell(row,[event.reference,event.note].filter(Boolean).join(' · '));
   const buttons=cell(row,'');if(event.action==='move'&&!event.reversed)action(buttons,'Estornar',()=>openMovement(item,'reverse',event));wrap.append(row);
  }
  el('stock-event-count').textContent=state.total?(state.offset+1)+' a '+(state.offset+state.events.length)+' de '+state.total+' registros.':'Nenhuma movimentação neste período.';
  controls();
 }
 function render(data){
  if(data.version!==1||!Array.isArray(data.items)||!Array.isArray(data.events))throw Error('Atualize o serviço Google para ativar o controle de estoque.');
  state.items=data.items;state.events=data.events;state.total=data.total;state.offset=data.offset;state.connected=true;
  el('stock-units').textContent=String(state.items.reduce((sum,item)=>sum+item.saldo,0));el('stock-count').textContent=String(state.items.length);el('stock-low').textContent=String(state.items.filter(item=>item.saldo<=item.minimo).length);
  const select=el('stock-event-item'),value=select.value;select.replaceChildren(new Option('Todos os itens',''));state.items.forEach(item=>select.add(new Option(item.modelo+' / '+item.cor,item.id)));select.value=value;
  el('stock-connection').textContent='Estoque compartilhado conectado · última consulta: '+data.updatedAt.replace('T',' ');renderItems();renderEvents();
 }
 async function refresh(credentials=state.credentials,connecting=false){
  if(state.busy)return;state.busy=true;const generation=state.generation;controls();message('Consultando o estoque da loja…');
  try{
   const data=await api('stock_list',{filter:currentFilter(),offset:state.offset},credentials);if(generation!==state.generation)return;
   render(data);state.credentials=credentials;message('Saldo atualizado.');
   if(connecting){try{localStorage.setItem('dc_stock_url',credentials.url);sessionStorage.setItem('dc_stock_key',credentials.key);}catch(e){}el('stock-config').open=false;}
  }catch(error){if(generation!==state.generation)return;state.connected=false;el('stock-connection').textContent='Estoque sem conexão confirmada. Confira a conexão para consultar o saldo atual.';el('stock-config').open=true;message(/Ação inválida|ativar o controle/.test(error.message)?'A base Google ainda precisa receber a atualização de estoque. Use “Ativar ou atualizar a base Google” abaixo da conexão.':error.message,true);}
  finally{if(generation===state.generation){state.busy=false;controls();}}
 }
 async function submit(actionName,payload,errorTarget){
  if(state.busy||!state.connected||state.pending)return;
  const pending={url:state.credentials.url,id:crypto.randomUUID(),action:actionName,payload};
  try{sessionStorage.setItem('dc_stock_pending',JSON.stringify(pending));}catch(e){el(errorTarget).textContent='O navegador não permitiu guardar a confirmação do lançamento. Libere o armazenamento para prosseguir.';return;}
  pendingSave(pending);await sendPending(errorTarget);
 }
 async function sendPending(errorTarget){
  if(state.busy||!state.connected||!state.pending)return;
  const pending=state.pending;if(pending.url!==state.credentials.url){message('Reconecte a mesma base usada no lançamento pendente antes de reenviar.',true);return;}
  state.busy=true;const generation=state.generation;controls();message('Confirmando lançamento…');
  try{
   await api(pending.action,{id:pending.id,payload:pending.payload});if(generation!==state.generation)return;
   pendingSave(null);el('stock-item-dialog').close();el('stock-move-dialog').close();message('Lançamento confirmado.');
  }catch(error){if(generation!==state.generation)return;if(error.rejected)pendingSave(null);const text=error.message+(state.pending?' O lançamento foi mantido como pendente. Reenvie para confirmar sem duplicar.':'');message(text,true);if(errorTarget)el(errorTarget).textContent=text;}
  finally{if(generation===state.generation){state.busy=false;controls();}}
  if(generation===state.generation&&!state.pending){await refresh();}
 }
 function actorOptions(){
  for(const id of ['stock-item-actor','stock-move-actor']){const select=el(id);select.replaceChildren(...Array.from(el('formal-atendente').options).map(option=>option.cloneNode(true)));try{select.value=sessionStorage.getItem('dc_stock_actor')||'';}catch(e){}}
 }
 function openItem(item){
  state.editing=item||null;el('stock-item-form').reset();actorOptions();el('stock-item-title').textContent=item?'Editar cadastro':'Cadastrar modelo e cor';el('stock-model').value=item?.modelo||'';el('stock-color').value=item?.cor||'';el('stock-minimum').value=String(item?.minimo||0);el('stock-initial-wrap').hidden=!!item;el('stock-item-error').textContent='';el('stock-item-dialog').showModal();controls();
 }
 function openMovement(item,type,event){
  if(!item)return;state.movement={item,type,event};el('stock-move-form').reset();actorOptions();el('stock-move-title').textContent=(type==='reverse'?'Estornar lançamento':type==='entrada'?'Registrar entrada':'Registrar saída')+' · '+item.modelo+' / '+item.cor;el('stock-move-balance').textContent='Saldo na última consulta: '+item.saldo+' unidades.';
  el('stock-move-type').value=type==='reverse'?(event.delta>0?'saida':'entrada'):type;el('stock-move-type').disabled=type==='reverse';el('stock-move-quantity').value=String(event?.quantity||1);el('stock-move-quantity').readOnly=type==='reverse';el('stock-note').required=type==='reverse';el('stock-move-error').textContent='';el('stock-move-dialog').showModal();controls();
 }
 el('stock-item-form').addEventListener('submit',async event=>{
  event.preventDefault();const item=state.editing,payload={modelo:el('stock-model').value.trim(),cor:el('stock-color').value.trim(),minimo:Number(el('stock-minimum').value),actor:el('stock-item-actor').value};
  if(item){payload.itemId=item.id;payload.revision=item.revision;}else payload.initial=Number(el('stock-initial').value);
  el('stock-item-error').textContent='';try{sessionStorage.setItem('dc_stock_actor',payload.actor);}catch(e){}await submit(item?'stock_edit':'stock_create',payload,'stock-item-error');
 });
 el('stock-move-form').addEventListener('submit',async event=>{
  event.preventDefault();const movement=state.movement;if(!movement)return;
  const payload={actor:el('stock-move-actor').value,note:el('stock-note').value.trim(),reference:el('stock-reference').value.trim()};
  if(movement.type==='reverse')payload.eventId=movement.event.id;else{payload.itemId=movement.item.id;payload.type=el('stock-move-type').value;payload.quantity=Number(el('stock-move-quantity').value);}
  el('stock-move-error').textContent='';try{sessionStorage.setItem('dc_stock_actor',payload.actor);}catch(e){}await submit(movement.type==='reverse'?'stock_reverse':'stock_move',payload,'stock-move-error');
 });
 el('abrir-estoque').addEventListener('click',()=>{abrirSetor('estoque');window.scrollTo({top:0,behavior:'smooth'});if(state.credentials)refresh();else el('stock-config').open=true;});
 el('stock-back').addEventListener('click',()=>abrirSetor('carimbo'));
 el('stock-connect').addEventListener('click',()=>{state.offset=0;refresh({url:el('stock-url').value.trim(),key:el('stock-key').value.trim()},true);});
 el('stock-use-history').addEventListener('click',()=>{const c=histCredenciais();el('stock-url').value=c.url;el('stock-key').value=c.key;state.offset=0;refresh(c,true);});
 el('stock-disconnect').addEventListener('click',()=>{
  state.generation++;state.busy=false;state.connected=false;state.credentials=null;state.items=[];state.events=[];el('stock-key').value='';try{sessionStorage.removeItem('dc_stock_key');}catch(e){}
  el('stock-items').replaceChildren();el('stock-events').replaceChildren();for(const id of ['stock-units','stock-count','stock-low'])el(id).textContent='—';el('stock-connection').textContent='Estoque desconectado neste computador.';el('stock-config').open=true;controls();message('Conexão encerrada neste computador.');
 });
 el('stock-refresh').addEventListener('click',()=>refresh());el('stock-filter').addEventListener('click',()=>{state.offset=0;refresh();});
 el('stock-prev').addEventListener('click',()=>{state.offset=Math.max(0,state.offset-100);refresh();});el('stock-next').addEventListener('click',()=>{state.offset+=100;refresh();});
 el('stock-retry').addEventListener('click',()=>sendPending());el('stock-new').addEventListener('click',()=>openItem(null));el('stock-search').addEventListener('input',renderItems);el('stock-alert-filter').addEventListener('change',renderItems);
 document.querySelectorAll('[data-stock-close]').forEach(button=>button.addEventListener('click',()=>el(button.dataset.stockClose).close()));
 el('stock-copy-code').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(histScript);message('Código completo copiado. Cole no Code.gs do projeto da loja e publique uma nova versão.');}catch(e){message('Não foi possível copiar. Abra historico/Code.gs no repositório do site.',true);}});
 el('stock-export').addEventListener('click',()=>{
  const csvValue=value=>'"'+(/^[=+@-]/.test(String(value))?"'":'')+String(value).replace(/"/g,'""')+'"';
  const rows=[['Modelo','Cor','Saldo','Mínimo'],...state.items.map(item=>[item.modelo,item.cor,item.saldo,item.minimo])],csv='\uFEFF'+rows.map(row=>row.map(csvValue).join(';')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='Estoque_Carimbos_'+new Date().toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}).replace(/\//g,'-')+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 try{
  const saved=JSON.parse(sessionStorage.getItem('dc_stock_pending')||'null');if(saved&&saved.id&&saved.url&&saved.payload&&/^stock_(create|edit|move|reverse)$/.test(saved.action))state.pending=saved;
  el('stock-url').value=localStorage.getItem('dc_stock_url')||el('hist-url').value||'';el('stock-key').value=sessionStorage.getItem('dc_stock_key')||el('hist-chave').value||'';
  const c={url:el('stock-url').value.trim(),key:el('stock-key').value.trim()};if(validCredentials(c))state.credentials=c;
 }catch(e){}
 if(typeof carimboTabelas!=='undefined')carimboTabelas.automatico.forEach(([modelo])=>el('stock-model-options').append(new Option(modelo,modelo)));
 actorOptions();controls();setInterval(()=>{if(!el('setor-estoque').hidden&&!document.hidden&&state.connected&&!state.busy)refresh();},30000);
})();
