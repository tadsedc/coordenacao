const blocos = [
  ['Aprendizagem e participação dos estudantes',[
    'Quais foram as principais dificuldades relacionadas à aprendizagem, à participação, à frequência ou ao desempenho dos estudantes?',
    'Que ações poderiam ser implementadas ou institucionalizadas no próximo semestre para enfrentar essas dificuldades?']],
  ['Atuação e comunicação da coordenação',[
    'Que ações da coordenação contribuíram para o desenvolvimento do seu trabalho?',
    'Em que situações você considera que poderia ter recebido mais apoio ou orientação da coordenação?',
    'Como você avalia a comunicação da coordenação com os docentes ao longo do último ano?']],
  ['Currículo e desenvolvimento do curso — pauta do NDE',[
    'Há algum componente curricular, conteúdo, ementa ou bibliografia que deveria ser revisto? Qual e por quê?',
    'Que propostas você sugere para melhorar a organização curricular ou o desenvolvimento das competências previstas para o curso?']],
  ['Infraestrutura e recursos',['Existe alguma necessidade de infraestrutura ou de recursos que esteja afetando as atividades do curso?']],
  ['Demandas e encaminhamentos',[
    'Há alguma demanda que deveria ser levada à direção? Qual é a justificativa?',
    'Que encaminhamento ou solução você sugere?',
    'Há algum comentário, sugestão ou assunto que você gostaria de compartilhar conosco? Fique à vontade para registrar o que considerar importante.']]
];
const root = document.querySelector('#conteudo');
const aviso = document.querySelector('#aviso');
const gestao = new URLSearchParams(location.search).has('gestao');
if(!gestao) {
  document.querySelector('main').classList.add('survey');
  const marca=document.querySelector('header small');
  marca.className='brand';
  const simbolo=document.createElement('b');
  simbolo.textContent='</>';simbolo.setAttribute('aria-hidden','true');
  marca.prepend(simbolo);
}
const chave = location.hash.slice(1);
const banco = supabase.createClient('https://uvdnejmdqgwdcipctyur.supabase.co','sb_publishable_Afn5llFEgcHD4Uhmt8N4pA_W0T_NHZk',
  gestao ? {} : {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
function el(tag,text,parent=root) {
  const node=document.createElement(tag);
  if(text) node.textContent=text;
  parent.append(node);
  return node;
}
async function etapa(params={}) {
  const {data,error}=await banco.rpc('avaliacao_etapa',{p_chave:chave,...params});
  if(error) throw Error(error.message);
  return data;
}
const rascunhos = new Map();
function formulario(dados, n=dados.etapa) {
  const {nome,semestre,disciplinas,respostas}=dados;
  root.replaceChildren();
  const meta=el('p',nome+' · '+semestre+' · Respostas identificadas, visíveis à coordenação.');
  meta.className='survey-meta';
  if(n===blocos.length) {el('h2','Questionário concluído');el('p','Obrigado por contribuir com o próximo semestre!');return;}
  const form=el('form');
  const etapaCard=el('section',null,form);etapaCard.className='survey-step';
  el('p','Etapa '+(n+1)+' de '+blocos.length,etapaCard);
  const progress=el('progress',null,etapaCard);progress.max=blocos.length;progress.value=n+1;progress.setAttribute('aria-label','Etapa atual do questionário');
  el('h2',blocos[n][0],etapaCard).tabIndex=-1;
  const campos=blocos[n][1].map((pergunta,i)=>{
    const box=el('section',null,form);box.className='question';
    const titulo=el('h3',pergunta,box);titulo.id='pergunta-'+i;
    box.setAttribute('aria-labelledby',titulo.id);
    const label=el('label',null,box);
    label.className='skip-answer';
    const pular=el('input',null,label);pular.type='checkbox';
    label.append(' Prefiro não responder');
    const anterior=(rascunhos.get(n)||respostas?.[n])?.[i];
    if(n===2&&i===0) {
      const grupo=el('fieldset',null,box);grupo.className='disciplinas-resposta';
      el('legend','Disciplinas e comentários',grupo);
      const lista=el('div',null,grupo);
      const adicionar=el('button','+ Adicionar disciplina',grupo);
      adicionar.type='button';adicionar.className='survey-back';
      const linhas=[];
      function incluir(valor={},focar=false) {
        const linha=el('div',null,lista);linha.className='disciplina-resposta';
        const escolha=el('select',null,el('label','Disciplina da grade (opcional)',linha));
        el('option','Selecione, se desejar',escolha).value='';
        for(const nome of new Set([...(disciplinas||[]),...(valor.opcao?[valor.opcao]:[])])) el('option',nome,escolha);
        escolha.value=valor.opcao||'';
        const texto=el('textarea',null,el('label','Comentário sobre a disciplina (opcional)',linha));
        texto.rows=3;texto.maxLength=1000;texto.value=valor.texto||'';
        const remover=el('button','Remover disciplina',linha);remover.type='button';remover.className='reenviar-convite';
        const registro={escolha,texto,remover};linhas.push(registro);
        remover.onclick=()=>{
          linhas.splice(linhas.indexOf(registro),1);linha.remove();
          atualizar();adicionar.focus();
        };
        atualizar();
        if(focar) escolha.focus();
      }
      function atualizar() {
        for(const linha of linhas) linha.remover.hidden=linhas.length===1;
        adicionar.disabled=linhas.length>=10;
      }
      adicionar.onclick=()=>incluir({},true);
      const salvas=Array.isArray(anterior?.disciplinas)?anterior.disciplinas:[anterior||{}];
      (salvas.length?salvas:[{}]).forEach(valor=>incluir(valor));
      pular.checked=Boolean(anterior?.prefiro_nao_responder);
      pular.onchange=()=>{grupo.disabled=pular.checked;};
      pular.onchange();
      return ()=>({prefiro_nao_responder:pular.checked,texto:'',disciplinas:linhas.map(({escolha,texto})=>({opcao:escolha.value,texto:texto.value}))});
    }
    let escolha;
    if(n===1&&i===2) {
      escolha=el('select',null,el('label','Nota de 1 a 5 ',box));
      el('option','Sem nota',escolha).value='';
      for(const opcao of [1,2,3,4,5]) el('option',String(opcao),escolha);
    }
    const texto=el('textarea',null,el('label',escolha?'Comentários (opcional)':'Sua resposta (opcional)',box));
    texto.rows=3;texto.maxLength=2000;
    pular.checked=Boolean(anterior?.prefiro_nao_responder);
    texto.value=anterior?.texto||'';
    if(escolha) escolha.value=anterior?.opcao||'';
    pular.onchange=()=>{texto.disabled=pular.checked;if(escolha) escolha.disabled=pular.checked;};
    pular.onchange();
    return ()=>({prefiro_nao_responder:pular.checked,texto:texto.value,...(escolha?{opcao:escolha.value}:{})});
  });
  const acoes=el('div',null,form);acoes.className='survey-actions';
  let voltar;
  if(n>0 && Array.isArray(respostas)) {
    voltar=el('button','Voltar',acoes);voltar.type='button';voltar.className='survey-back';
    voltar.onclick=()=>{rascunhos.set(n,campos.map(c=>c()));formulario(dados,n-1);root.querySelector('h2[tabindex]')?.focus();};
  }
  const botao=el('button',n===4?'Enviar e concluir':'Salvar e avançar',acoes);
  form.onsubmit=async e=>{
    e.preventDefault();botao.disabled=true;if(voltar) voltar.disabled=true;aviso.textContent='Salvando etapa…';
    try {
      const atualizado=await etapa({p_etapa:n,p_respostas:campos.map(c=>c()).map(a=>{
        if(a.prefiro_nao_responder)return {prefiro_nao_responder:true};
        if(a.disciplinas)return {disciplinas:a.disciplinas.map(d=>({...d,texto:d.texto.trim()})).filter(d=>d.opcao||d.texto)};
        return {...a,texto:a.texto.trim()};
      })});
      rascunhos.delete(n);
      formulario(atualizado,n+1);
      aviso.textContent='Etapa salva.';root.querySelector('h2[tabindex]')?.focus();
    } catch(error){aviso.textContent=error.message;} finally {botao.disabled=false;if(voltar) voltar.disabled=false;}
  };
}
async function admin(acao,semestre,docente) {
  const {data,error}=await banco.functions.invoke('avaliacao-docente',{body:{acao,semestre,docente}});
  if(error) {
    const detalhe=await error.context?.json?.().catch(()=>null);
    throw Error(detalhe?.erro||'Não foi possível '+(acao==='listar'?'carregar os dados. Entre no painel como coordenador e verifique a instalação do módulo.':acao==='testar-email'?'enviar o teste de e-mail.':'enviar este convite.'));
  }
  return data;
}
function gestaoPainel() {
  const voltar=el('a','Voltar ao painel');voltar.href='/professor/';
  const form=el('form',null,el('section'));
  const periodo=el('input',null,el('label','Semestre (AAAA-1 ou AAAA-2) ',form));
  const hoje=new Date();periodo.value=hoje.getFullYear()+'-'+(hoje.getMonth()<6?1:2);
  periodo.required=true;periodo.pattern='[0-9]{4}-[12]';
  el('button','Consultar semestre',form);
  const teste=el('button','Enviar e-mail de teste',form);
  teste.type='button';teste.className='teste-email';
  teste.onclick=async()=>{
    if(!form.reportValidity()||!confirm('Enviar um e-mail de teste para tads@aems.edu.br?'))return;
    teste.disabled=true;aviso.textContent='Enviando e-mail de teste…';
    try {
      const data=await admin('testar-email',periodo.value);
      if(!data?.enviado) throw Error('O envio de teste não foi confirmado.');
      aviso.textContent='E-mail de teste enviado para tads@aems.edu.br.';
    } catch(error){aviso.textContent=error.message;}
    finally{teste.disabled=false;}
  };
  const lista=el('div');
  async function carregar(semestre) {
    lista.replaceChildren();
    const {docentes,convites}=await admin('listar',semestre);
    const selecao=el('section',null,lista);
    el('h2','Liberar para docentes · '+semestre,selecao);
    const checks=docentes.map(d=>{
      const r=convites.find(c=>c.docente===d.id);
      const linha=el('div',null,selecao);
      linha.className='docente-linha';
      const label=el('label',null,linha);
      const check=el('input',null,label);check.type='checkbox';check.disabled=!d.email||Boolean(r?.enviado_em);
      label.append(' '+d.nome+' — '+(r?.enviado_em?'convite enviado':d.email||'sem e-mail cadastrado'));
      if(r?.enviado_em && d.email && r.respostas.length<5) {
        const reenviar=el('button','Reenviar',linha);
        reenviar.type='button';
        reenviar.className='reenviar-convite';
        reenviar.setAttribute('aria-label','Reenviar convite para '+d.nome);
        reenviar.onclick=async()=>{
          if(!confirm('Reenviar o convite para '+d.nome+'? O link anterior será invalidado e as respostas salvas serão mantidas.'))return;
          reenviar.disabled=true;
          aviso.textContent='Reenviando convite…';
          try {
            await admin('reenviar',semestre,d.id);
            aviso.textContent='Novo convite enviado para '+d.nome+'.';
          } catch(error){aviso.textContent=error.message;}
          try {await carregar(semestre);} catch(error){aviso.textContent+=' '+error.message;}
          finally {reenviar.disabled=false;}
        };
      }
      return {check,d};
    });
    const enviar=el('button','Liberar e enviar aos selecionados',selecao);
    enviar.onclick=async()=>{
      const escolhidos=checks.filter(x=>x.check.checked&&!x.check.disabled);
      if(!escolhidos.length){aviso.textContent='Selecione ao menos um docente.';return;}
      if(!confirm('Enviar '+escolhidos.length+' convite(s) para '+semestre+'?'))return;
      enviar.disabled=true;
      const falhas=[];let enviados=0;
      for(const {d} of escolhidos) {
        aviso.textContent='Enviando convite…';
        try {await admin('enviar',semestre,d.id);enviados++;} catch {falhas.push(d.nome);}
      }
      aviso.textContent=enviados+' enviado(s).'+(falhas.length?' Falha: '+falhas.join(', ')+'. Você pode tentar novamente.':'');
      try {await carregar(semestre);} catch(error){aviso.textContent+=' '+error.message;}
    };
    const resultados=el('section',null,lista);el('h2','Respostas',resultados);
    resultados.className='respostas-painel';
    if(convites.length) {
      const concluidos=convites.filter(c=>c.respostas.length===blocos.length).length;
      const emAndamento=convites.filter(c=>c.respostas.length>0&&c.respostas.length<blocos.length).length;
      const contagem=el('div',null,resultados);contagem.className='respostas-contagem';
      for(const [total,nome] of [[concluidos,'Concluídos'],[emAndamento,'Em andamento'],[convites.length-concluidos-emAndamento,'Não iniciados']]) {
        const bloco=el('div',null,contagem);el('strong',String(total),bloco);el('span',nome,bloco);
      }
    }
    if(!convites.length) el('p','Nenhum convite neste semestre.',resultados);
    for(const c of convites) {
      const item=el('details',null,resultados);
      item.className='respostas-docente';
      const resumo=el('summary',null,item);
      el('strong',c.perfis?.nome||'Docente',resumo);
      const status=el('span',c.respostas.length===5?'Concluído':c.respostas.length?c.respostas.length+' de 5 etapas':'Não iniciado',resumo);
      status.className='resposta-status'+(c.respostas.length===5?' concluido':'');
      if(!c.respostas.length) el('p','Nenhuma etapa enviada até agora.',item).className='resposta-vazia';
      c.respostas.forEach((res,n)=>{
        const etapa=el('details',null,item);etapa.className='respostas-etapa';etapa.open=n===0;
        el('summary',(n+1)+'. '+blocos[n][0],etapa);
        const dl=el('dl',null,etapa);
        blocos[n][1].forEach((q,i)=>{
          const par=el('div',null,dl);par.className='resposta-par';
          el('dt',q,par);const a=res[i];
          const resposta=el('dd',null,par);
          if(a?.prefiro_nao_responder) el('span','Preferiu não responder',resposta).className='resposta-vazia';
          else if(n===2&&i===0&&Array.isArray(a?.disciplinas)) {
            if(!a.disciplinas.length) el('span','Sem resposta',resposta).className='resposta-vazia';
            for(const d of a.disciplinas) {
              const registro=el('div',null,resposta);registro.className='disciplina-registrada';
              el('strong',d?.opcao||'Disciplina não informada',registro);
              el('p',d?.texto||'Sem comentário',registro);
            }
          }
          else {
            if(typeof a?.opcao==='string'&&a.opcao) el('span',(n===1&&i===2?'Nota: ':'Disciplina: ')+a.opcao,resposta).className='resposta-status';
            if(typeof a?.texto==='string'&&a.texto.trim()) el('p',a.texto,resposta);
            else if(!a?.opcao) el('span','Sem resposta',resposta).className='resposta-vazia';
          }
        });
      });
    }
  }
  form.onsubmit=async e=>{e.preventDefault();aviso.textContent='Carregando…';try{await carregar(periodo.value);aviso.textContent='';}catch(error){aviso.textContent=error.message;}};
  form.requestSubmit();
}
if(gestao) gestaoPainel();
else if(/^[a-f0-9-]{36}$/i.test(chave)) etapa().then(formulario).catch(e=>{aviso.textContent=e.message;});
else aviso.textContent='Use o link pessoal recebido por e-mail para abrir o questionário.';
