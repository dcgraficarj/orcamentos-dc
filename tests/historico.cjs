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
 const raw=(request)=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({key:props.CHAVE,...request})}}).content);
 return {raw,sheets,failFlush:()=>flushFailure=true};
}

test('O histórico continua recebendo orçamentos com autenticação',()=>{
 const {raw}=service();
 assert.equal(raw({action:'list',key:'incorreta'}).ok,false);
 const proposal={dados:{cliente:'Cliente teste',atendente:'Samantha'},itens:[{descricao:'Produto teste',quantidade:1,valor:10}]};
 assert.equal(raw({action:'save',id:'proposal-test-001',payload:proposal}).ok,true);
 assert.equal(raw({action:'list'}).result.total,1);
 assert.equal(raw({action:'stock_list'}).ok,false);
});

test('A aba de carimbo continua disponível sem controles de estoque',()=>{
 const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const {window}=new JSDOM(html,{url:'https://dcgraficarj.github.io/orcamentos-dc/',runScripts:'dangerously',beforeParse(w){w.scrollTo=()=>{};}});
 try{
  const el=id=>window.document.getElementById(id);
  el('tab-carimbo').click();
  assert.equal(el('setor-carimbo').hidden,false);
  assert.ok(el('carimbo-tabela').rows.length);
  assert.ok(el('carimbo-copiar'));
  assert.equal(el('setor-estoque'),null);
 }finally{window.close();}
});
