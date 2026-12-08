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

test('Frontend: connect, register, shared balance, pending retry, navigation and safe empty state',async()=>{
 const {JSDOM,VirtualConsole}=require(process.env.JSDOM_PATH||'jsdom');
 const s=service(),errors=[],vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));let loseNext=false;
 const makeWindow=()=>{
  const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://dcgraficarj.github.io/orcamentos-dc/',runScripts:'dangerously',virtualConsole:vc,beforeParse(w){w.scrollTo=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.fetch=async(url,options)=>{const result=s.call(JSON.parse(options.body));if(loseNext){loseNext=false;throw Error('Simulated lost response');}return {json:async()=>result};};}});
  dom.window.eval(fs.readFileSync(path.join(root,'assets/estoque.js'),'utf8'));return dom;
 };
 const a=makeWindow(),b=makeWindow(),w=a.window,d=w.document,e=id=>d.getElementById(id),tick=()=>new Promise(resolve=>setTimeout(resolve,20));
 try{
  assert.deepEqual(errors,[]);e('tab-carimbo').click();e('abrir-estoque').click();assert.equal(e('setor-estoque').hidden,false);assert.equal(e('stock-units').textContent,'—');assert(e('stock-new').disabled);
  const connect=async dom=>{const x=id=>dom.window.document.getElementById(id);x('stock-url').value='https://script.google.com/macros/s/test/exec';x('stock-key').value='test-key-'.repeat(5);x('stock-connect').click();await tick();};
  await connect(a);assert.equal(e('stock-units').textContent,'0');assert.equal(e('stock-new').disabled,false);
  e('stock-new').click();e('stock-model').value='Carimbo nº 301';e('stock-color').value='Preto';e('stock-initial').value='7';e('stock-minimum').value='2';e('stock-item-actor').value='Samantha Nascimento';e('stock-item-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(e('stock-units').textContent,'7');
  await connect(b);assert.equal(b.window.document.getElementById('stock-units').textContent,'7','Another computer sees the same balance');
  e('stock-items').querySelector('button').click();e('stock-move-quantity').value='3';e('stock-move-actor').value='Paulo Sérgio';loseNext=true;e('stock-move-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(e('stock-pending').hidden,false);assert(e('stock-new').disabled);
  e('stock-retry').click();await tick();assert.equal(e('stock-pending').hidden,true);assert.equal(e('stock-units').textContent,'10');assert.equal(s.call({action:'stock_list'}).result.total,2,'Retry did not duplicate the entry');
  b.window.document.getElementById('stock-refresh').click();await tick();assert.equal(b.window.document.getElementById('stock-units').textContent,'10');
  e('stock-back').click();assert.equal(e('setor-carimbo').hidden,false);assert.equal(e('setor-estoque').hidden,true);assert.deepEqual(errors,[]);
 }finally{a.window.close();b.window.close();}
});
