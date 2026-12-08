(async()=>{
 const $=id=>document.getElementById(id);
 const db=window.supabase.createClient('https://uvdnejmdqgwdcipctyur.supabase.co','sb_publishable_Afn5llFEgcHD4Uhmt8N4pA_W0T_NHZk');
 const params=new URLSearchParams(location.search);
 const staff=params.get('acesso')==='equipe';
 if(staff&&params.get('integrado')==='1')document.body.classList.add('tcc-integrated');
 const dates=['inicial_abre','inicial_fecha','final_abre','final_fecha'];
 const labels={pendente:'Aguardando o orientador',aprovado:'Aprovado para a banca',ajustes:'Ajustes solicitados pelo orientador'};
 const format=value=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Campo_Grande',dateStyle:'short',timeStyle:'short'}).format(new Date(value));
 const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
 function feedback(el,tone,title,...details){
  el.dataset.tone=tone;
  const icon=node('span',({success:'✓',warning:'!',error:'×',info:'i'})[tone]);
  icon.className='tcc-status-icon';icon.setAttribute('aria-hidden','true');
  const body=node('span','');body.className='tcc-status-body';
  body.append(node('strong',title));
  for(const detail of details.filter(Boolean)){
   const line=node('span',detail);line.className='tcc-status-detail';body.append(line);
  }
  el.replaceChildren(icon,body);
  return body;
 }
 let periods={}, credentials=null, work=null;
 async function call(action,data={}){
  const result=await db.rpc('tcc_portal',{p_acao:action,p_dados:data});
  if(result.error)throw new Error(result.error.message);
  return result.data;
 }
 async function driveConfig(){
  const {data,error}=await db.rpc('tcc_drive_ativo');
  if(error&&error.code!=='PGRST202')throw new Error('Não foi possível verificar o armazenamento do TCC.');
  return data===true;
 }
 async function driveCall(acao,dados,file){
  const form=new FormData();
  form.set('acao',acao);
  form.set('dados',JSON.stringify(dados));
  if(dados.id)form.set('id',dados.id);
  if(dados.etapa)form.set('etapa',dados.etapa);
  if(file)form.set('pdf',file);
  const {data,error}=await db.functions.invoke('tcc-drive',{body:form});
  if(error){
   const detalhe=await error.context?.json?.().catch(()=>null);
   throw new Error(detalhe?.erro||'Não foi possível acessar o armazenamento do TCC.');
  }
  return data;
 }
 async function enviarPdf(acao,dados,file){
  if(await driveConfig())return (await driveCall(acao,dados,file)).registro;
  if(acao!=='ata')return call(acao,{...dados,pdf:await pdf(file)});
  const {error}=await db.rpc('tcc_ata_assinada',{p_acao:'enviar',p_id:dados.id,p_pdf:await pdf(file)});
  if(error)throw new Error(error.message);
 }
 async function notify(data){
  try{
   const result=await db.functions.invoke('tcc-mail',{body:data});
   return !result.error&&result.data?.sent===true;
  }catch{return false}
 }
 function bind(form,status,fn){
  form.addEventListener('submit',async e=>{
   e.preventDefault();const button=e.submitter||form.querySelector('button');
   if(button.disabled)return;
   button.disabled=true;feedback(status,'info','Processando…');
   try{await fn(new FormData(form),button)}catch(error){feedback(status,'error','Não foi possível concluir',error.message)}
   finally{button.disabled=false}
  });
 }
 function windowState(stage){
  const start=periods[stage+'_abre'],end=periods[stage+'_fecha'],now=Date.now();
  if(!start||!end)return {open:false,tone:'info',label:'Prazos ainda não publicados'};
  const upcoming=now<Date.parse(start),open=!upcoming&&now<Date.parse(end);
  return {open,start,end,tone:open?'success':upcoming?'info':'warning',label:open?'Envios abertos':upcoming?'Envios ainda não abertos':'Envios encerrados'};
 }
 function showPeriod(el,period){
  const badge=node('strong',period.label);badge.className='tcc-period-badge';badge.dataset.tone=period.tone;
  el.replaceChildren(badge);
  if(!period.start)return;
  const dates=node('div','');dates.className='tcc-period-dates';
  for(const [label,value] of [['Abertura',period.start],['Encerramento',period.end]]){
   const field=node('div',''),time=node('time',format(value));time.dateTime=value;
   field.append(node('span',label),time);dates.append(field);
  }
  const timezone=node('small','Horário de MS (UTC−4)');
  el.append(dates,timezone);
 }
 async function pdf(file){
  if(!file?.size||file.size>5*1024*1024)throw new Error('Selecione um PDF de até 5 MB.');
  if(await file.slice(0,5).text()!=='%PDF-')throw new Error('O arquivo selecionado não é um PDF.');
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));reader.readAsDataURL(file);
  });
 }
 function refreshStudent(){
  const initial=windowState('inicial'),final=windowState('final');
  showPeriod($('initial-period'),initial);showPeriod($('final-period'),final);
  $('submit-initial').hidden=!initial.open;
  $('submit-final').hidden=!(work?.situacao==='aprovado'&&!work.final_em&&final.open);
  $('final-state').textContent=!work?'Consulte seu trabalho para acompanhar esta etapa.':work.final_em?'Versão final recebida em '+format(work.final_em)+'.':work.situacao!=='aprovado'?'A versão final exige o OK do orientador.':final.open?'Seu trabalho está liberado para o envio final.':'Seu trabalho tem o OK do orientador. Confira o período de envio acima.';
 }
 async function students(){
  const advisors=await call('orientadores');
  for(const advisor of advisors)$('submit-initial').elements.orientador.add(new Option(advisor.nome,advisor.id));
  bind($('submit-initial'),$('receipt'),async f=>{
   const result=await enviarPdf('inicial',{titulo:f.get('titulo'),email:f.get('email'),orientador:f.get('orientador'),autores:f.get('autores').split(/\r?\n/).map(x=>x.trim()).filter(Boolean)},f.get('pdf'));
   $('lookup').elements.codigo.value=result.codigo;$('lookup').elements.email.value=f.get('email');
   const body=feedback($('receipt'),'success','TCC recebido','Enviado em '+format(result.enviado_em)+'.','Guarde o código para consultar seu trabalho.');
   const row=node('span','');row.className='tcc-code-row';
   const code=node('code',result.codigo), copy=node('button','Copiar código');
   copy.type='button';
   const copyStatus=node('span','');copyStatus.setAttribute('aria-live','polite');
   copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(result.codigo);copy.textContent='Copiado ✓';copyStatus.textContent='Código copiado.'}
    catch{copyStatus.textContent='Não foi possível copiar automaticamente. Selecione e copie o código acima.'}
   };
   row.append(code,copy);body.append(row,copyStatus);
   $('submit-initial').reset();$('submit-initial').hidden=true;
   const mail=node('span','Enviando aviso por e-mail…');mail.className='tcc-mail-status';body.append(mail);
   const sent=await notify({codigo:result.codigo});
   mail.dataset.tone=sent?'success':'warning';
   mail.textContent=sent?'✓ Aviso aceito pelo serviço de e-mail.':'! E-mail não confirmado. Sua entrega está registrada.';
  });
  $('lookup').addEventListener('input',()=>{work=null;credentials=null;$('progress').textContent='';refreshStudent()});
  bind($('lookup'),$('progress'),async f=>{
   work=null;credentials=null;refreshStudent();
   const next={codigo:f.get('codigo').trim(),email:f.get('email').trim()};
   if(!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(next.codigo))throw new Error('Confira o código de acompanhamento.');
   const current=await call('acompanhar',next);
   periods=await call('periodos');
   if($('lookup').elements.codigo.value.trim()!==next.codigo||$('lookup').elements.email.value.trim()!==next.email)return;
   work=current;credentials=next;
   feedback($('progress'),work.situacao==='aprovado'?'success':work.situacao==='ajustes'?'warning':'info',labels[work.situacao],
    work.titulo+' · Orientador: '+work.orientador_nome,
    work.analisado_em?'Parecer registrado em '+format(work.analisado_em)+'.':'',
    work.situacao==='aprovado'&&!work.final_em?'Aguarde o agendamento da banca pela coordenação. Este parecer não é a aprovação final do trabalho.':'',
    work.parecer?'Observações: '+work.parecer:'');
   refreshStudent();
  });
  bind($('submit-final'),$('final-feedback'),async f=>{
   const access=credentials;
   if(!access)throw new Error('Consulte o trabalho novamente.');
   const result=await enviarPdf('final',access,f.get('pdf'));
   if(credentials===access){work=result;refreshStudent()}
   feedback($('final-feedback'),'success','Versão final recebida','Enviada em '+format(result.final_em)+'.');
   $('submit-final').reset();
  });
  refreshStudent();
 }
 async function download(id,stage){
  await baixarPdf(id,stage,()=>call('baixar',{id,etapa:stage}),'TCC-'+id+'-'+stage+'.pdf');
 }
 async function baixarPdf(id,etapa,legado,nome){
  const ativo=await driveConfig();
  if(!ativo){
   const anterior=await legado();
   if(anterior?.pdf){savePdf(anterior,nome);return;}
  }
  const result=await driveCall('baixar',{id,etapa});
  if(result instanceof Blob){saveBlob(result,nome);return;}
  if(ativo&&result?.legado){savePdf(await legado(),nome);return;}
  throw new Error('O arquivo não está disponível.');
 }
 function savePdf(result,nome){
  if(!result?.pdf)throw new Error('O arquivo não está disponível.');
  const bytes=Uint8Array.from(atob(result.pdf),c=>c.charCodeAt(0));
  saveBlob(new Blob([bytes],{type:'application/pdf'}),nome);
 }
 function saveBlob(blob,nome){
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download=nome;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 function confirmDeletion(title){
  const dialog=$('delete-work');
  $('delete-work-name').textContent=title;
  dialog.returnValue='cancelar';
  return new Promise(resolve=>{
   dialog.showModal();
   dialog.addEventListener('close',()=>resolve(dialog.returnValue==='excluir'),{once:true});
  });
 }
 async function staffView(){
  $('students').hidden=true;
  const {data:{user}}=await db.auth.getUser();
  if(!user)throw new Error('Entre no painel do portal e abra TCC novamente.');
  const {data:profile,error}=await db.from('perfis').select('papel,ativo').eq('id',user.id).single();
  if(error||!profile?.ativo||!['coordenador','professor'].includes(profile.papel))throw new Error('Acesso exclusivo da equipe do portal.');
  const coord=profile.papel==='coordenador';
  async function ataApi(acao,id=null,arquivo=null){
   const {data,error}=await db.rpc('tcc_ata_assinada',{p_acao:acao,p_id:id,p_pdf:arquivo});
   if(error)throw new Error(error.message);
   return data;
  }
  async function draw(){
   const works=await call('listar'),list=$('work-list');list.replaceChildren();
   const atas=await ataApi('listar').catch(e=>{
    if(!/schema cache|could not find the function/i.test(e.message))feedback($('page-feedback'),'warning','Atas indisponíveis',e.message);
    return {};
   });
   if(!works.length)list.textContent='Nenhum trabalho recebido.';
   for(const item of works){
    const article=node('article','');article.className='work';article.id='trabalho-'+item.id;
    article.append(node('h3',item.titulo),node('p',item.autores.join(', ')+' · Orientador: '+item.orientador_nome),
     node('p','Submissão: '+format(item.enviado_em)+' · '+labels[item.situacao]+(item.analisado_em?' em '+format(item.analisado_em):'')+(item.final_em?' · Versão final: '+format(item.final_em):'')));
    if(item.parecer)article.append(node('p','Observações: '+item.parecer));
    for(const stage of [...(item.teste?[]:['inicial']),...(item.final_em?['final']:[])]){
     const button=node('button',stage==='inicial'?'Baixar trabalho inicial':'Baixar versão final');
     button.onclick=async()=>{button.disabled=true;try{await download(item.id,stage)}catch(e){$('page-feedback').textContent=e.message}finally{button.disabled=false}};
     article.append(button);
    }
    const registroAta=atas[item.id];
    if(registroAta){
     const bloco=node('section','');bloco.className='ata-assinada';
     const status=node('p','');status.setAttribute('role','status');
     bloco.append(node('h4','Ata assinada da banca'),node('p',registroAta.enviado_em?'Recebida em '+format(registroAta.enviado_em):'Aguardando envio do orientador.'+(registroAta.solicitado_em?' Última solicitação: '+format(registroAta.solicitado_em)+'.':'')));
     if(registroAta.enviado_em){
      const baixar=node('button','Baixar ata assinada');
      baixar.onclick=async()=>{baixar.disabled=true;try{await baixarPdf(item.id,'ata',()=>ataApi('baixar',item.id),'Ata-'+item.id+'.pdf');}catch(e){feedback(status,'error','Falha ao baixar',e.message);}finally{baixar.disabled=false;}};
      bloco.append(baixar);
     }
     if(coord&&!registroAta.enviado_em){
      const pedir=node('button','Solicitar ata por e-mail');
      pedir.onclick=async()=>{
       if(!confirm('Enviar um lembrete ao orientador deste trabalho?'))return;
       pedir.disabled=true;
       try{
        const {data,error}=await db.functions.invoke('tcc-ata-mail',{body:{trabalho:item.id}});
        if(error||!data?.sent)throw new Error('Confira se o orientador tem e-mail cadastrado e tente novamente.');
        await draw();feedback($('page-feedback'),'success','Solicitação enviada ao orientador');
       }catch(e){feedback(status,'error','Envio não confirmado',e.message);}finally{pedir.disabled=false;}
      };
      bloco.append(pedir);
     }
     if(coord&&item.teste&&registroAta.enviado_em){
      const reset=node('button','Redefinir teste');reset.type='button';
      reset.onclick=async()=>{
       if(!confirm('Voltar a ata deste teste para pendente? A banca, o parecer e o PDF anterior serão preservados.'))return;
       reset.disabled=true;
       try{
        const {error}=await db.rpc('tcc_redefinir_teste',{p_id:item.id});
        if(error)throw new Error(error.code==='PGRST202'?'Aplique o SQL de redefinição de TCC de teste no Supabase.':error.message);
        await draw();
        feedback($('page-feedback'),'success','Ata de teste voltou para pendente','Já é possível solicitar a ata por e-mail novamente.');
       }catch(e){feedback(status,'error','Não foi possível redefinir o teste',e.message);}
       finally{reset.disabled=false;}
      };
      bloco.append(reset);
     }
     if(!coord){
      const form=document.createElement('form');
      form.innerHTML='<label>Ata assinada e escaneada em PDF (até 5 MB)<input name="pdf" type="file" accept=".pdf,application/pdf" required></label>';
      form.append(node('button',registroAta.enviado_em?'Substituir ata':'Enviar ata assinada'));
      bind(form,status,async f=>{
       if(registroAta.enviado_em&&!confirm('Substituir o PDF da ata já enviado?'))return;
       await enviarPdf('ata',{id:item.id},f.get('pdf'));
       await draw();feedback($('page-feedback'),'success','Ata assinada recebida');
      });
      bloco.append(form);
     }
     bloco.append(status);article.append(bloco);
    }
    if(coord){
     if(item.situacao==='aprovado'){
      const ata=node('button','Configurar banca e gerar ata');ata.type='button';
      ata.onclick=()=>window.TccAta.open(db,item);
      article.append(ata);
     }
     const remove=node('button','Excluir trabalho');remove.type='button';remove.className='tcc-danger';
     remove.onclick=async()=>{
      remove.disabled=true;
      const status=$('page-feedback');
      try{
       if(!await confirmDeletion(item.titulo))return;
       status.textContent='Excluindo trabalho…';
       const {error}=await db.rpc('tcc_excluir_trabalho',{p_id:item.id});
       if(error)throw new Error(error.message);
       article.remove();
       feedback(status,'success','Trabalho e arquivos excluídos');
       if(!list.children.length)list.textContent='Nenhum trabalho recebido.';
      }catch(error){feedback(status,'error','Não foi possível excluir',error.message)}
      finally{remove.disabled=false}
     };
     article.append(remove);
    }
    if(!coord&&!item.final_em){
     const form=document.createElement('form');
     form.innerHTML='<label>Observações<textarea name="parecer" maxlength="2000"></textarea></label><button value="aprovado">Aprovar para a banca</button><button value="ajustes">Solicitar ajustes</button>';
     form.elements.parecer.value=item.parecer||'';
     const status=node('p','');status.setAttribute('role','status');form.append(status);
     bind(form,status,async(f,button)=>{
      await call('parecer',{id:item.id,situacao:button.value,parecer:f.get('parecer')});
      status.textContent='Parecer registrado. Enviando aviso…';
      const sent=item.teste?false:await notify({trabalho:item.id});
      feedback($('page-feedback'),sent||item.teste?'success':'warning','Parecer registrado',item.teste?'Registro de teste: nenhum aviso de parecer foi enviado.':sent?'O serviço de e-mail aceitou o aviso.':'E-mail não confirmado. O estudante pode consultar o parecer no portal.');
      await draw();
     });
     article.append(form);
    }
    list.append(article);
   }
  }
  if(coord){
   const ferramenta=node('section','');
   ferramenta.append(node('h3','Criar TCC de teste'),node('p','Cria um registro identificado como teste, sem PDF inicial, sem enviar convite e sem alterar os prazos.'));
   const criar=document.createElement('form');
   const rotulo=node('label','Orientador do teste');
   const seletor=document.createElement('select');seletor.name='orientador';seletor.required=true;
   seletor.add(new Option('Selecione o professor',''));
   for(const docente of await call('orientadores'))seletor.add(new Option(docente.nome,docente.id));
   rotulo.append(seletor);criar.append(rotulo,node('button','Criar ou localizar TCC de teste'));
   const retorno=node('p','');retorno.setAttribute('role','status');criar.append(retorno);
   ferramenta.append(criar);$('work-list').before(ferramenta);
   bind(criar,retorno,async f=>{
    const {data,error}=await db.rpc('tcc_criar_teste',{p_orientador:f.get('orientador')});
    if(error)throw new Error(error.code==='PGRST202'?'Aplique o SQL de criação de TCC de teste no Supabase.':error.message);
    await draw();
    document.getElementById('trabalho-'+data)?.scrollIntoView({block:'center'});
    feedback(retorno,'success','TCC de teste disponível','Entre como orientador para registrar o parecer.');
   });
   const form=$('save-periods');$('period-settings').hidden=false;
   for(const key of dates)if(periods[key])form.elements[key].value=new Date(Date.parse(periods[key])-14400000).toISOString().slice(0,16);
   bind(form,$('period-feedback'),async f=>{
    const payload=Object.fromEntries(dates.map(k=>[k,f.get(k)+'-04:00']));
    const [a,b,c,d]=dates.map(k=>Date.parse(payload[k]));
    if(!(a<b&&c<d))throw new Error('Em cada período, o encerramento deve ser após a abertura.');
    await call('salvar_periodos',payload);feedback($('period-feedback'),'success','Prazos salvos');
   });
  }
  await draw();$('staff').hidden=false;
 }
 if(staff)$('students').hidden=true;
 periods=await call('periodos')||{};
 if(staff)await staffView();else await students();
})().catch(error=>{document.getElementById('page-feedback').textContent='Não foi possível carregar o TCC: '+error.message});
