import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';

const source=readFileSync(new URL('../estagio-drive.js',import.meta.url),'utf8');
const messages=[];
const input={files:[new File(['%PDF-test'],'relatorio.pdf',{type:'application/pdf'})],value:'file'};
let active=false, legacy=0, invocations=0, fail=false;
const context={
  state:{role:'reqstudent',studentAccess:{id:'student-1'}},
  db:{stageUploads:[]}, toast:message=>messages.push(message),
  stageUploadsPanel:()=>context.db.stageUploads.map(u=>'<button class="mini danger" data-delupload="'+u.id+'">Apagar PDF</button>').join(''), studentReqLogin:async()=>{},
  uploadStagePdf:async()=>{legacy++},downloadStageUpload:()=>{},deleteStageUpload:()=>{},
  document:{
    addEventListener:()=>{},
    getElementById:id=>id==='studentcode'?{value:'EST-123'}:id==='studentpass'?{value:'test-password'}:input,
    querySelector:()=>null,
  },
  banco:{
    from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{ativo:active}})})})}),
    functions:{invoke:async(name,{body})=>{
      invocations++;
      assert.equal(name,'estagio-drive-upload');
      assert.equal(body.get('codigo'),'EST-123');
      if(fail)throw Error('Falha simulada');
      return {data:{enviado:true,protocolo:12}};
    }},
  },
  WeakMap,Set,FormData,File,Response,crypto,console,
};
vm.createContext(context);
vm.runInContext(source,context);
await context.uploadStagePdf('relatorio');
assert.equal(legacy,1,'modo inativo deve manter o upload anterior');
active=true;
await context.uploadStagePdf('relatorio');
assert.equal(invocations,0,'o envio ao Drive exige reautenticação do estudante');
await context.studentReqLogin({});
fail=true;
await context.uploadStagePdf('relatorio');
assert.equal(input.value,'file','uma falha precisa preservar a seleção');
fail=false;
await context.uploadStagePdf('relatorio');
assert.equal(input.value,'');
assert.match(messages.at(-1),/Protocolo 12/);

context.db.stageUploads=[{id:1},{id:2,arquivado_em:'2026-12-03T01:00:00Z'}];
const allUploads=context.db.stageUploads;
const panel=context.stageUploadsPanel();
assert.match(panel,/Ativos \(1\)/);
assert.match(panel,/Arquivados \(1\)/);
assert.match(panel,/data-archive-stage="1">Arquivar/);
assert.doesNotMatch(panel,/data-archive-stage="2"/);
assert.doesNotMatch(panel,/Apagar PDF/);
assert.equal(context.db.stageUploads,allUploads,'renderização não deve perder os arquivados');

const edge=readFileSync(new URL('../supabase/functions/estagio-drive-upload/index.ts',import.meta.url),'utf8');
const javascript=stripTypeScriptTypes(edge,{mode:'strip'}).replace(/^import .*;$/gm,'');
new vm.Script(javascript);
console.log('Estágio Drive: autenticação, modo anterior, falha e confirmação de envio validados.');
