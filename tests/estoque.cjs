const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');

function service(){
 let locked=false,flushFailure=false;
 class Sheet{
  constructor(rows=[]){this.rows=rows;}
  appendRow(row){assert(locked,'Writes must hold the script lock');this.rows.push([...row]);}
  getLastRow(){return this.rows.length;}
  getRange(row,column,rows=1,columns=1){return {getValues:()=>this.rows.slice(row-1,row-1+rows).map(r=>r.slice(column-1,column-1+columns)),setValues:values=>{assert(locked);values.forEach((v,i)=>v.forEach((x,j)=>this.rows[row-1+i][column-1+j]=x));},setBackground(){return this;},setFontColor(){return this;},setFontWeight(){return this;}};}
  setFrozenRows(){}setColumnWidth(){}
 }
 const sheets={Orcamentos:new Sheet([['ID','Número','Emissão','Cliente','Atendente','Total','Status','Atualizado','JSON']]),Eventos:new Sheet([['Data','ID','Ação','Antes','Depois']])};
 const ss={getSheetByName:name=>sheets[name],insertSheet:name=>(sheets[name]=new Sheet()),getId:()=> 'test-sheet'};
 const props={CHAVE:'test-key-'.repeat(5),PLANILHA_ID:'test-sheet'};
 const ctx={console,Date,JSON,PropertiesService:{getScriptProperties:()=>({getProperty:key=>props[key],setProperty:(key,value)=>props[key]=value})},LockService:{getScriptLock:()=>({waitLock:()=>{assert(!locked);locked=true;},releaseLock:()=>{locked=false;}})},SpreadsheetApp:{openById:()=>ss,flush:()=>{if(flushFailure){flushFailure=false;throw Error('Simulated connection loss after append');}}},Utilities:{formatDate:()=> '2026-12-08T12:00:00',getUuid:()=> 'test-uuid'},ContentService:{MimeType:{JSON:'json'},createTextOutput:content=>({content,setMimeType(){return this;}})}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'historico/Code.gs'),'utf8'),ctx);
 const call=(request)=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({key:props.CHAVE,...request})}}).content);
 return {call,sheets,ctx,failFlush:()=>flushFailure=true};
}
const create=(id,initial=7)=>({action:'stock_create',id,payload:{modelo:'Carimbo nº 301',cor:'Preto',minimo:2,initial,actor:'Samantha Nascimento'}});
const move=(id,itemId,type,quantity)=>({action:'stock_move',id,payload:{itemId,type,quantity,actor:'Paulo Sérgio',note:'',reference:'Pedido 123'}});

test('Shared ledger: idempotent writes, concurrent sales, reversals and edit conflicts',()=>{
 const s=service(),call=s.call;assert.equal(call({action:'stock_list',key:'wrong'}).ok,false);
 const first=create('item-create-0001');assert(call(first).ok);assert(call(first).ok);
 let list=call({action:'stock_list'}).result;assert.equal(list.items[0].saldo,7);assert.equal(list.total,1);
 assert.equal(call({...first,payload:{...first.payload,initial:8}}).ok,false);
 assert.equal(call({...create('duplicate-0001'),payload:{...first.payload,cor:'PRETO'}}).ok,false);
 const out=move('sale-one-0001',first.id,'saida',5);assert(call(out).ok);
 const rejected=call(move('sale-two-0001',first.id,'saida',5));assert.equal(rejected.ok,false);assert.equal(rejected.rejected,true);
 const stale=call({action:'stock_edit',id:'edit-stale-001',payload:{itemId:first.id,revision:first.id,modelo:first.payload.modelo,cor:'Preto',minimo:1,actor:'Thamires Alves'}});assert.equal(stale.ok,false);
 assert(call({action:'stock_reverse',id:'reverse-sale-01',payload:{eventId:out.id,actor:'Samantha Nascimento',note:'Lançamento incorreto',reference:''}}).ok);
 assert.equal(call({action:'stock_reverse',id:'reverse-sale-02',payload:{eventId:out.id,actor:'Samantha Nascimento',note:'Repetido'}}).ok,false);
 list=call({action:'stock_list'}).result;assert.equal(list.items[0].saldo,7);assert(list.events.find(e=>e.id===out.id).reversed);
 assert.equal(call(move('negative-00001',first.id,'saida',-1)).ok,false);
 assert.equal(call(move('fraction-00001',first.id,'entrada',1.5)).ok,false);
 assert.equal(call({...create('missing-actor1'),payload:{...first.payload,modelo:'302',actor:''}}).ok,false);
 assert.equal(call({action:'list'}).ok,true,'Existing history route still works');
 const proposal={dados:{cliente:'Cliente teste',atendente:'Samantha'},itens:[{descricao:'Produto teste',quantidade:1,valor:10}]};
 assert.equal(call({action:'save',id:'proposal-test-001',payload:proposal}).ok,true);assert.equal(call({action:'list'}).result.total,1);
});

test('A lost response after append is safe to retry; formulas remain literal',()=>{
 const s=service(),req=create('retry-create-01');req.payload.actor='=1+1';s.failFlush();const uncertain=s.call(req);assert.equal(uncertain.ok,false);assert.equal(uncertain.rejected,false);
 assert.equal(s.call(req).result.duplicate,true);const list=s.call({action:'stock_list'}).result;assert.equal(list.total,1);assert.equal(list.items[0].saldo,7);
 assert.equal(s.sheets.EstoqueCarimbosEventos.rows[1][2],"'=1+1");assert.equal(s.call({action:'stock_list',filter:{itemId:'other'}}).result.events.length,0);
});

test('Frontend: inline color stock, counters, adjustments, persistence and existing data',async()=>{
 const {JSDOM,VirtualConsole}=require(process.env.JSDOM_PATH||'jsdom');
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));
 const key='dc_carimbo_estoque_local_v1';
 const makeWindow=saved=>{const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://dcgraficarj.github.io/orcamentos-dc/',runScripts:'dangerously',virtualConsole:vc,beforeParse(w){w.scrollTo=()=>{};w.confirm=()=>true;w.fetch=()=>{throw Error('No server needed');};if(saved)w.localStorage.setItem(key,saved);}});dom.window.eval(fs.readFileSync(path.join(root,'assets/estoque.js'),'utf8'));return dom;};
 const a=makeWindow(),w=a.window,d=w.document,e=id=>d.getElementById(id),tick=()=>new Promise(r=>setTimeout(r,10));let b,c,reloaded;
 try{
  assert.deepEqual(errors,[]);e('tab-carimbo').click();assert.equal(e('setor-carimbo').hidden,false);assert.equal(e('setor-estoque').hidden,false);assert(e('setor-carimbo').contains(e('setor-estoque')));assert.equal(e('abrir-estoque'),null);
  assert(e('carimbo-tabela').compareDocumentPosition(e('setor-estoque'))&w.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(e('stock-units').textContent,'0');assert.equal(e('stock-colors').textContent,'0');assert.equal(e('stock-items').rows.length,11);
  const modelButton=e('stock-nykon-301');
  modelButton.click();assert.equal(modelButton.getAttribute('aria-pressed'),'true');
  assert.equal(e('stock-units').textContent,'0');
  const rowFor=color=>Array.from(e('stock-items').rows).find(row=>row.cells[0].textContent===color);
  assert.deepEqual(Array.from(e('stock-items').rows,row=>row.cells[0].textContent),['Preto','Cinza','Roxo','Azul bic','Amarelo','Rosa pink','Laranja','Vermelho','Azul bebê','Branco','Verde bandeira']);
  const preto=()=>rowFor('Preto');
  const editButton=preto().querySelector('button[aria-label="Editar cor Preto"]');
  assert(editButton.querySelector('svg'));
  assert.equal(editButton.textContent,'');
  editButton.click();
  assert.equal(e('stock-color').value,'Preto');
  e('stock-color').value='Preto fosco';e('stock-color-visual').value='#111111';
  e('stock-add-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
  assert(rowFor('Preto fosco'));assert.equal(rowFor('Preto fosco').cells[1].textContent,'0');
  assert.equal(JSON.parse(w.localStorage.getItem(key)).items.find(item=>item.cor==='Preto fosco').colorHex,'#111111');
  e('stock-reset').click();await tick();
  assert.equal(preto().cells[1].textContent,'0');assert(preto().querySelector('button').disabled);
  preto().querySelectorAll('button')[1].click();await tick();assert.equal(e('stock-units').textContent,'1');
  b=makeWindow(w.localStorage.getItem(key));assert.equal(b.window.document.getElementById('stock-units').textContent,'1');
  preto().querySelector('button').click();await tick();assert.equal(e('stock-units').textContent,'0');
  e('stock-reset').click();await tick();assert.equal(e('stock-units').textContent,'0');
  e('stock-color').value='Bege';e('stock-color-visual').value='#cc1122';e('stock-quantity').value='3';e('stock-add-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
  assert.equal(e('stock-units').textContent,'3');assert(rowFor('Bege'));assert.equal(JSON.parse(w.localStorage.getItem(key)).items.find(item=>item.cor==='Bege').colorHex,'#cc1122');
  const deleteButton=rowFor('Bege').querySelector('button[aria-label="Excluir cor Bege"]');
  assert(deleteButton.querySelector('svg'));
  w.confirm=()=>false;deleteButton.click();await tick();assert(rowFor('Bege'));
  w.confirm=prompt=>{assert(prompt.includes('3 un.'));return true;};
  deleteButton.click();await tick();assert.equal(rowFor('Bege'),undefined);
  assert.equal(e('stock-units').textContent,'0');
  assert(e('stock-events').textContent.includes('Cor excluída'));
  reloaded=makeWindow(w.localStorage.getItem(key));
  assert(!reloaded.window.document.getElementById('stock-items').textContent.includes('Bege'));
  c=makeWindow(JSON.stringify({version:1,model301ColorsApplied:true,items:[{id:'old',modelo:'301',cor:'Marrom',saldo:4,minimo:2},{id:'old-other',modelo:'302',cor:'Roxo',saldo:6,minimo:2}],events:[]}));
  const ce=id=>c.window.document.getElementById(id);
  assert.equal(ce('stock-units').textContent,'6');
  ce('stock-nykon-301').click();assert.equal(ce('stock-units').textContent,'0');
  assert.equal(ce('stock-items').rows.length,11);
  assert.deepEqual(errors,[]);

 }finally{a.window.close();if(b)b.window.close();if(c)c.window.close();if(reloaded)reloaded.window.close();}
});

test('Two computers share initialization, balances, color edits and deletions',async()=>{
 const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
 const {call}=service();
 const url='https://script.google.com/macros/s/test/exec';
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const js=fs.readFileSync(path.join(root,'assets/estoque.js'),'utf8');
 const open=()=>{
  const dom=new JSDOM(html,{url:'https://dcgraficarj.github.io/orcamentos-dc/',runScripts:'dangerously',beforeParse(w){
   w.scrollTo=()=>{};w.confirm=()=>true;
   w.localStorage.setItem('dc_hist_url',url);w.sessionStorage.setItem('dc_hist_key','test-key-'.repeat(5));
   w.fetch=async(received,request)=>{assert.equal(received,url);return {json:async()=>call(JSON.parse(request.body))};};
  }});
  const w=dom.window;
  w.eval(js);
  const el=id=>w.document.getElementById(id);
  el('stock-operator').value='Samantha Nascimento';
  return {w,el,rows:()=>Array.from(el('stock-items').rows)};
 };
 const tick=()=>new Promise(resolve=>setTimeout(resolve,25));
 const a=open(),b=open();
 try{
  await tick();
  assert.equal(a.el('stock-seed').hidden,false);
  a.el('stock-seed').click();await tick();
  b.el('stock-refresh').click();await tick();
  assert.equal(b.rows().length,11);
  a.rows()[0].querySelectorAll('button')[1].click();await tick();
  b.el('stock-refresh').click();await tick();
  assert.equal(b.el('stock-units').textContent,'1');
  b.rows()[0].querySelector('button[aria-label="Editar cor Preto"]').click();
  b.el('stock-color').value='Preto fosco';b.el('stock-color-visual').value='#121212';
  b.el('stock-add-form').dispatchEvent(new b.w.Event('submit',{cancelable:true}));await tick();
  a.el('stock-refresh').click();await tick();
  assert(a.rows().some(row=>row.cells[0].textContent==='Preto fosco'));
  assert.equal(call({action:'stock_list'}).result.items.find(item=>item.cor==='Preto fosco').colorHex,'#121212');
  a.rows()[0].querySelector('button[aria-label="Excluir cor Preto fosco"]').click();await tick();
  b.el('stock-refresh').click();await tick();
  assert.equal(b.rows().length,10);assert.equal(b.el('stock-units').textContent,'0');
  assert.equal(b.el('stock-seed').hidden,true);
  assert.equal(b.w.localStorage.getItem('dc_carimbo_estoque_local_v1'),null);
 }finally{a.w.close();b.w.close();}
});
