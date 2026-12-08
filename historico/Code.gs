/** DC Gráfica — histórico compartilhado. Instale na conta Google da loja. */
function configurarHistorico() {
 const props=PropertiesService.getScriptProperties();
 if (!props.getProperty('PLANILHA_ID')) {
  const ss=SpreadsheetApp.create('DC Gráfica — Histórico de Orçamentos');
  const sh=ss.getSheets()[0];sh.setName('Orcamentos');
  sh.appendRow(['ID','Número','Emissão','Cliente','Atendente','Total','Status','Atualizado em','Dados originais (JSON)']);
  const eventos=ss.insertSheet('Eventos');eventos.appendRow(['Data','ID','Ação','Status anterior','Status novo']);
  [sh,eventos].forEach(s=>{s.setFrozenRows(1);s.getRange(1,1,1,s.getLastColumn()).setBackground('#f97316').setFontColor('#ffffff').setFontWeight('bold');});
  sh.getRange('F2:F').setNumberFormat('"R$" #,##0.00');sh.setColumnWidth(4,280);sh.hideColumns(9);
  props.setProperty('PLANILHA_ID',ss.getId());
 }
 if(!props.getProperty('CHAVE'))props.setProperty('CHAVE',Utilities.getUuid()+Utilities.getUuid());
 console.log('Planilha: https://docs.google.com/spreadsheets/d/'+props.getProperty('PLANILHA_ID'));
 console.log('Chave de acesso (somente equipe): '+props.getProperty('CHAVE'));
}
function doGet(){return ContentService.createTextOutput('DC Gráfica — serviço de histórico. Acesso autenticado por POST.');}
function doPost(e){
 let lock;
 try{
  const req=JSON.parse(e.postData.contents),props=PropertiesService.getScriptProperties();
  const key=props.getProperty('CHAVE');
  if(!key||req.key!==key)throw Error('Chave de acesso inválida.');
  const stockAction=typeof req.action==='string'&&req.action.startsWith('stock_');
  if(stockAction&&req.action!=='stock_list'){
   const password=props.getProperty('ESTOQUE_SENHA');
   if(!password||password.length<12)throw estoqueErro('A senha de edição do estoque ainda não foi configurada.');
   if(typeof req.stockPassword!=='string'||req.stockPassword!==password)throw estoqueErro('Senha de edição incorreta.');
   if(req.action==='stock_unlock')return historicoResposta({ok:true,result:{unlocked:true}});
  }
  lock=LockService.getScriptLock();lock.waitLock(30000);
  const ss=SpreadsheetApp.openById(props.getProperty('PLANILHA_ID'));
  if(stockAction)return historicoResposta({ok:true,result:estoqueDispatch(ss,req)});
  const sh=ss.getSheetByName('Orcamentos');
  const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,9).getValues():[];
  const idx=rows.findIndex(r=>r[0]===req.id);
  let result;
  if(req.action==='list'){
   const filter=req.filter||{},q=String(filter.q||'').toLowerCase();
   const selected=rows.filter(r=>{
    const p=JSON.parse(r[8]),date=String(r[2]).slice(0,10);
    return (!q||[r[1],r[3],r[4],p.dados.cnpj||''].join(' ').toLowerCase().includes(q))&&(!filter.from||date>=filter.from)&&(!filter.to||date<=filter.to);
   }).reverse();
   result={total:selected.length,records:selected.slice(Number(req.offset)||0,(Number(req.offset)||0)+100).map(r=>({id:r[0],numero:r[1],emissao:r[2],cliente:r[3],atendente:r[4],total:r[5],status:r[6]})),planilha:'https://docs.google.com/spreadsheets/d/'+ss.getId()};
  }else if(req.action==='get'){
   if(idx<0)throw Error('Orçamento não encontrado.');
   result={...JSON.parse(rows[idx][8]),numero:rows[idx][1],status:rows[idx][6]};
  }else if(req.action==='save'){
   if(idx>=0)result={id:req.id,numero:rows[idx][1]};
   else{
    const p=req.payload;
    if(!/^[a-zA-Z0-9-]{10,80}$/.test(req.id||'')||!p||!p.dados||!String(p.dados.cliente||'').trim()||!Array.isArray(p.itens)||!p.itens.length)throw Error('Dados do orçamento inválidos.');
    if(p.itens.some(i=>!String(i.descricao||'').trim()||!Number.isInteger(i.quantidade)||i.quantidade<1||!Number.isFinite(i.valor)||i.valor<0))throw Error('Itens inválidos.');
    const json=JSON.stringify({id:req.id,dados:p.dados,itens:p.itens});if(json.length>45000)throw Error('Orçamento muito extenso para registro.');
    const now=new Date(),emissao=Utilities.formatDate(now,'America/Sao_Paulo',"yyyy-MM-dd'T'HH:mm:ss"),year=emissao.slice(0,4);
    const next=Number(props.getProperty('SEQ_'+year)||0)+1;props.setProperty('SEQ_'+year,String(next));
    const numero=year+'-'+String(next).padStart(5,'0'),total=Math.round(p.itens.reduce((a,i)=>a+i.valor,0)*100)/100;
    // Escape texto de cliente para impedir fórmulas na planilha.
    const safe=v=>/^[=+@-]/.test(String(v))?"'"+v:String(v||'');
    sh.appendRow([req.id,numero,emissao,safe(p.dados.cliente),safe(p.dados.atendente),total,'Emitido',emissao,json]);
    ss.getSheetByName('Eventos').appendRow([emissao,req.id,'Emissão','','Emitido']);
    result={id:req.id,numero};
   }
  }else if(req.action==='status'){
   if(idx<0)throw Error('Orçamento não encontrado.');
   if(!['Emitido','Enviado','Aprovado','Recusado','Cancelado'].includes(req.status))throw Error('Status inválido.');
   if(req.previous!==rows[idx][6])throw Error('Outro computador alterou o status. Atualize a lista antes de tentar novamente.');
   const now=Utilities.formatDate(new Date(),'America/Sao_Paulo',"yyyy-MM-dd'T'HH:mm:ss");
   ss.getSheetByName('Eventos').appendRow([now,req.id,'Mudança de status',rows[idx][6],req.status]);
   sh.getRange(idx+2,7,1,2).setValues([[req.status,now]]);result={status:req.status};
  }else throw Error('Ação inválida.');
  return historicoResposta({ok:true,result});
 }catch(err){return historicoResposta({ok:false,error:err.message,rejected:!!err.stockRejected});}
 finally{if(lock)lock.releaseLock();}
}
function historicoResposta(data){return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);}

/** Estoque de carimbos: um evento por gravação, sob o mesmo lock do histórico. */
function estoqueErro(message){const e=new Error(message);e.stockRejected=true;return e;}
function estoqueTexto(valor, limite, obrigatorio) {
 const texto=String(valor==null?'':valor).trim();
 if((obrigatorio&&!texto)||texto.length>limite)throw estoqueErro('Preencha os campos obrigatórios e respeite o tamanho máximo.');
 return texto;
}
function estoqueNumero(valor, minimo) {
 if(typeof valor!=='number'||!Number.isSafeInteger(valor)||valor<minimo||valor>1000000000)throw estoqueErro('Informe uma quantidade inteira válida.');
 return valor;
}
function estoqueNomeChave(modelo,cor) {
 return (modelo+'|'+cor).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
}
function estoqueLer(sh) {
 const linhas=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,4).getValues():[];
 const eventos=linhas.map(function(r){return JSON.parse(r[3]);}),itens=Object.create(null);
 eventos.forEach(function(e){
  if(e.action==='seed'){
   e.items.forEach(function(item,index){const id=e.id+'-'+index;itens[id]=Object.assign({},item,{id:id,revision:e.id});});
   return;
  }
  if(e.action==='create')itens[e.itemId]={id:e.itemId,modelo:e.modelo,cor:e.cor,colorHex:e.colorHex,minimo:e.minimo,saldo:0,revision:e.id};
  const item=itens[e.itemId];if(!item)throw estoqueErro('Histórico do estoque inconsistente. Verifique a planilha.');
  if(e.action==='edit'){item.modelo=e.modelo;item.cor=e.cor;item.colorHex=e.colorHex;item.minimo=e.minimo;}
  item.saldo+=e.delta;item.revision=e.id;
  if(e.action==='delete')delete itens[e.itemId];
  if(!Number.isSafeInteger(item.saldo)||item.saldo<0)throw estoqueErro('Saldo inconsistente na planilha de estoque.');
 });
 return {eventos:eventos,itens:itens};
}
function estoqueRespostaEstado(state, req) {
 const filtro=req.filter||{},itemId=String(filtro.itemId||''),de=String(filtro.from||''),ate=String(filtro.to||'');
 const reversos={};state.eventos.forEach(function(e){if(e.reverses)reversos[e.reverses]=true;});
 const eventos=state.eventos.filter(function(e){return (!itemId||e.itemId===itemId)&&(!de||e.data.slice(0,10)>=de)&&(!ate||e.data.slice(0,10)<=ate);}).reverse();
 const offset=Math.max(0,Math.floor(Number(req.offset)||0));
 return {version:1,items:Object.keys(state.itens).map(function(id){return state.itens[id];}),events:eventos.slice(offset,offset+100).map(function(e){return Object.assign({},e,{reversed:!!reversos[e.id]});}),passwordRequired:true,initialized:state.eventos.length>0,total:eventos.length,offset:offset,updatedAt:Utilities.formatDate(new Date(),'America/Sao_Paulo',"yyyy-MM-dd'T'HH:mm:ss")};
}
function estoqueDispatch(ss,req) {
 const actions=['stock_list','stock_create','stock_edit','stock_move','stock_reverse','stock_seed','stock_delete'];
 if(actions.indexOf(req.action)<0)throw estoqueErro('Ação de estoque inválida.');
 let sh=ss.getSheetByName('EstoqueCarimbosEventos');
 if(!sh){sh=ss.insertSheet('EstoqueCarimbosEventos');sh.appendRow(['ID','Data','Origem','Evento (JSON)']);sh.setFrozenRows(1);sh.getRange(1,1,1,4).setBackground('#f97316').setFontColor('#ffffff').setFontWeight('bold');sh.setColumnWidth(3,200);sh.setColumnWidth(4,500);}
 const state=estoqueLer(sh);
 if(req.action==='stock_list')return estoqueRespostaEstado(state,req);
 const id=estoqueTexto(req.id,80,true);if(!/^[a-zA-Z0-9-]{10,80}$/.test(id))throw estoqueErro('Identificador inválido.');
 const p=req.payload||{},signature=JSON.stringify({action:req.action,payload:p});
 const anterior=state.eventos.find(function(e){return e.id===id;});
 if(anterior){if(anterior.signature!==signature)throw estoqueErro('Esse identificador já foi usado para outro lançamento.');return {id:id,duplicate:true};}
 const actor='Edição por senha',data=Utilities.formatDate(new Date(),'America/Sao_Paulo',"yyyy-MM-dd'T'HH:mm:ss");
 const e={id:id,data:data,actor:actor,delta:0,signature:signature};
 function cadastro(item){
  const colorHex=estoqueTexto(item.colorHex,7,false);
  if(colorHex&&!/^#[0-9a-f]{6}$/i.test(colorHex))throw estoqueErro('Cor visual inválida.');
  return {modelo:estoqueTexto(item.modelo,100,true),cor:estoqueTexto(item.cor,60,true),minimo:estoqueNumero(item.minimo,0),colorHex:colorHex||undefined};
 }
 if(req.action==='stock_seed'){
  if(state.eventos.length)throw estoqueErro('O estoque compartilhado já foi iniciado.');
  if(!Array.isArray(p.items)||p.items.length<1||p.items.length>100)throw estoqueErro('Selecione de 1 a 100 cores para iniciar o estoque.');
  const names=new Set();
  e.items=p.items.map(function(item){
   const row=Object.assign(cadastro(item),{saldo:estoqueNumero(item.saldo,0)}),name=estoqueNomeChave(row.modelo,row.cor);
   if(names.has(name))throw estoqueErro('Há uma cor repetida na lista inicial.');
   names.add(name);
   return row;
  });
  e.action='seed';e.type='Estoque compartilhado iniciado';
 }else if(req.action==='stock_delete'){
  const item=state.itens[estoqueTexto(p.itemId,80,true)];
  if(!item||item.revision!==p.revision)throw estoqueErro('O item mudou. Confira o saldo antes de excluir.');
  Object.assign(e,{action:'delete',itemId:item.id,modelo:item.modelo,cor:item.cor,type:'Cor excluída · saldo anterior: '+item.saldo+' un.'});
 }else if(req.action==='stock_create'||req.action==='stock_edit'){
  Object.assign(e,cadastro(p));
  const itemId=req.action==='stock_create'?id:estoqueTexto(p.itemId,80,true);
  const repetido=Object.keys(state.itens).some(function(k){return k!==itemId&&estoqueNomeChave(state.itens[k].modelo,state.itens[k].cor)===estoqueNomeChave(e.modelo,e.cor);});
  if(repetido)throw estoqueErro('Este modelo e cor já estão cadastrados. Registre uma entrada no item existente.');
  e.action=req.action==='stock_create'?'create':'edit';e.itemId=itemId;
  if(e.action==='create'){e.quantity=estoqueNumero(p.initial,0);e.delta=e.quantity;e.type='Saldo inicial';}
  else{const item=state.itens[itemId];if(!item)throw estoqueErro('Item não encontrado.');if(p.revision!==item.revision)throw estoqueErro('Outro computador alterou este item. Atualize e confira antes de salvar.');if(p.saldo!==undefined)e.delta=estoqueNumero(p.saldo,0)-item.saldo;e.type='Cadastro atualizado';}
 }else{
  e.action=req.action==='stock_move'?'move':'reverse';
  e.note=estoqueTexto(p.note,300,e.action==='reverse');e.reference=estoqueTexto(p.reference,100,false);
  if(e.action==='move'){
   e.itemId=estoqueTexto(p.itemId,80,true);e.quantity=estoqueNumero(p.quantity,1);
   if(['entrada','saida'].indexOf(p.type)<0)throw estoqueErro('Escolha entrada ou saída.');
   e.delta=p.type==='entrada'?e.quantity:-e.quantity;e.type=p.type==='entrada'?'Entrada':'Saída';
  }else{
   const original=state.eventos.find(function(x){return x.id===p.eventId;});
   if(!original||original.action!=='move')throw estoqueErro('Só é possível estornar uma entrada ou saída.');
   if(state.eventos.some(function(x){return x.reverses===original.id;}))throw estoqueErro('Este lançamento já foi estornado.');
   e.itemId=original.itemId;e.quantity=original.quantity;e.delta=-original.delta;e.reverses=original.id;e.type='Estorno de '+original.type.toLowerCase();
  }
  const item=state.itens[e.itemId];if(!item)throw estoqueErro('Item não encontrado.');
  e.modelo=item.modelo;e.cor=item.cor;
  if(item.saldo+e.delta<0)throw estoqueErro('Saldo insuficiente. Estoque atual: '+item.saldo+'.');
  if(!Number.isSafeInteger(item.saldo+e.delta)||item.saldo+e.delta>1000000000)throw estoqueErro('Quantidade acima do limite.');
 }
 const json=JSON.stringify(e);if(json.length>12000)throw estoqueErro('Lançamento muito extenso.');
 // Os campos livres ficam em JSON. O único campo de texto visível é protegido contra fórmulas.
 const safeActor=/^[=+@-]/.test(actor)?"'"+actor:actor;
 sh.appendRow([id,data,safeActor,json]);SpreadsheetApp.flush();
 return {id:id};
}
