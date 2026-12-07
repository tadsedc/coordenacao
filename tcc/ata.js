(()=>{
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const XML='http://www.w3.org/XML/1998/namespace';
 const courses={ADS:'Análise e Desenvolvimento de Sistemas',EDC:'Engenharia de Computação'};
 const $=id=>document.getElementById(id);
 const texts=p=>[...p.getElementsByTagNameNS(W,'t')];
 const content=p=>texts(p).map(t=>t.textContent).join('');
 function replace(p,old,value,black=false){
  const pos=content(p).indexOf(old);
  if(pos<0)return false;
  let offset=0,inserted=false;
  for(const t of texts(p)){
   const current=t.textContent,start=offset,end=start+current.length;
   offset=end;
   if(end<=pos||start>=pos+old.length)continue;
   t.textContent=current.slice(0,Math.max(0,pos-start))+(inserted?'':value)+current.slice(Math.min(current.length,pos+old.length-start));
   t.setAttributeNS(XML,'xml:space','preserve');
   if(black){
    const run=t.parentNode;
    const properties=run.getElementsByTagNameNS(W,'rPr')[0]||run.insertBefore(p.ownerDocument.createElementNS(W,'w:rPr'),run.firstChild);
    const color=properties.getElementsByTagNameNS(W,'color')[0]||properties.appendChild(p.ownerDocument.createElementNS(W,'w:color'));
    for(const attr of ['themeColor','themeTint','themeShade'])color.removeAttributeNS(W,attr);
    color.setAttributeNS(W,'w:val','000000');
   }
   inserted=true;
  }
  return true;
 }
 function renderXml(xml,work,data,part){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw Error('O modelo da ata não pôde ser lido.');
  const paragraphs=[...doc.getElementsByTagNameNS(W,'p')];
  const course=courses[data.curso];
  if(!course)throw Error('Selecione o curso.');
  for(const p of paragraphs)if(data.curso==='EDC'){
   replace(p,'Curso Superior de Tecnologia em Análise e Desenvolvimento de Sistemas','Curso de Engenharia de Computação');
   replace(p,'Tecnólogo em Análise e Desenvolvimento de Sistemas','Engenheiro de Computação');
  }
  if(part==='word/document.xml'){
   const date=new Date(data.data+'T12:00:00Z');
   const day=new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeZone:'UTC'}).format(date);
   const shortDay=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'UTC'}).format(date);
   const intro=paragraphs.find(p=>content(p).includes('[DATA DA DEFESA DE TCC POR EXTENSO]'));
   const author1='[NOME COMPLETO DO 1º ESTUDANTE]',author2='[NOME COMPLETO DO 2º ESTUDANTE]';
   const signature1=paragraphs.find(p=>content(p).trim()===author1);
   const signature2=paragraphs.find(p=>content(p).trim()===author2);
   const authors=work.autores;
   if(!intro||!signature1||!signature2||!authors?.length)throw Error('Confira os campos de autores do modelo da ata.');
   if(authors.length===1){
    replace(intro,'dos estudantes','do(a) estudante');
    replace(intro,'regularmente matriculados','regularmente matriculado(a)');
    replace(intro,'os estudantes apresentaram e defenderam','o(a) estudante apresentou e defendeu');
    const result=paragraphs.find(p=>content(p).includes('Os acadêmicos foram considerados'));
    if(result)replace(result,'Os acadêmicos foram considerados','O(A) acadêmico(a) foi considerado(a)');
    signature2.remove();
   }
   const template=signature2.cloneNode(true);
   let last=signature2;
   for(const author of authors.slice(2)){
    const signature=template.cloneNode(true);
    const word14='http://schemas.microsoft.com/office/word/2010/wordml';
    for(const attr of ['paraId','textId'])signature.removeAttributeNS(word14,attr);
    replace(signature,author2,author,true);
    last.after(signature);last=signature;
   }
   const values={
    '[DATA DA DEFESA DE TCC POR EXTENSO]':day,
    '[DATA DA DEFESA]':shortDay,
    '[SEMESTRE]':data.periodo,
    '[NOME COMPLETO DO TRABALHO]':work.titulo,
    '[NOME COMPLETO DO ORIENTADOR]':work.orientador_nome,
    '[NOME COMPLETO E TITULAÇÃO DO ORIENTADOR]':data.tituloOrientador+' '+work.orientador_nome,
    '[NOME COMPLETO E TITULAÇÃO DO PRIMEIRO EXAMINADOR]':data.titulo1+' '+data.nome1,
    '[NOME COMPLETO E TITULAÇÃO DO SEGUNDO EXAMINADOR]':data.titulo2+' '+data.nome2,
    '[NOME COMPLETO E TITULAÇÃO DO 1º EXAMINADOR]':data.titulo1+' '+data.nome1,
    '[NOME COMPLETO E TITULAÇÃO DO 2º EXAMINADOR]':data.titulo2+' '+data.nome2
   };
   const filled=new Set();
   for(const p of paragraphs){
    if(p===signature2&&authors.length===1)continue;
    const matches=[...content(p).matchAll(/\[[^\[\]]+\]/g)].reverse();
    for(const [field] of matches){
     let value=values[field];
     if(field===author1)value=authors[0];
     if(field===author2)value=authors[1];
     if(value===undefined)throw Error('Campo não reconhecido no modelo: '+field+'.');
     if(p===intro&&(field===author1||field===author2))continue;
     replace(p,field,value,true);filled.add(field);
    }
   }
   if(!replace(intro,author1+' e '+author2,new Intl.ListFormat('pt-BR').format(authors),true))throw Error('Campo de autores ausente.');
   for(const field of Object.keys(values))if(!filled.has(field))throw Error('Campo ausente no modelo: '+field+'.');
  }
  return new XMLSerializer().serializeToString(doc);
 }
 async function download(work,data){
  const response=await fetch('/tcc/modelo-ata-aems-v2.docx',{cache:'no-store'});
  if(!response.ok)throw Error('Não foi possível carregar o modelo da ata.');
  const buffer=await response.arrayBuffer();
  const signature=new Uint8Array(buffer,0,Math.min(buffer.byteLength,4));
  if(signature.length<4||signature[0]!==0x50||signature[1]!==0x4b||signature[2]!==3||signature[3]!==4){
   throw Error('O download do modelo da ata retornou um arquivo inválido. Confira a conexão e tente gerar novamente.');
  }
  let zip;
  try{
   zip=new PizZip(new Uint8Array(buffer));
   if(!zip.file('word/document.xml'))throw Error('Modelo sem documento Word.');
  }catch{
   throw Error('O modelo da ata foi recebido incompleto ou corrompido. Tente gerar novamente.');
  }
  for(const part of Object.keys(zip.files).filter(name=>/^word\/(document|header\d+|footer\d+)\.xml$/.test(name))){
   zip.file(part,renderXml(zip.file(part).asText(),work,data,part));
  }
  const url=URL.createObjectURL(zip.generate({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
  const link=document.createElement('a');
  link.href=url;link.download='Ata de defesa - '+courses[data.curso]+' - '+data.data+'.docx';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 const dialog=$('tcc-ata'),form=$('tcc-ata-form'),status=form.querySelector('[role=status]');
 const submit=form.querySelector('[type=submit]');
 let selection;
 $('tcc-ata-close').onclick=()=>dialog.close();
 form.onsubmit=async event=>{
  event.preventDefault();
  const current=selection;
  submit.disabled=true;status.textContent='Salvando os dados da banca…';
  try{
   const payload=Object.fromEntries(new FormData(form));
   const {data,error}=await current.db.rpc('tcc_configurar_banca',{p_id:current.work.id,p_dados:payload});
   if(error)throw Error(error.message);
   await download(current.work,data);
   if(selection===current)status.textContent='Banca salva. Ata gerada em Word.';
  }catch(error){if(selection===current)status.textContent=error.message}
  finally{if(selection===current)submit.disabled=false}
 };
 window.TccAta={async open(db,work){
  const current={db,work};selection=current;
  form.reset();submit.disabled=true;$('tcc-ata-work').textContent=work.titulo+' · Orientador: '+work.orientador_nome;
  status.textContent='Carregando dados da banca…';dialog.showModal();
  try{
   const {data,error}=await db.rpc('tcc_configurar_banca',{p_id:work.id});
   if(selection!==current)return;
   if(error)throw Error(error.message);
   for(const [key,value] of Object.entries(data||{}))if(form.elements[key])form.elements[key].value=value;
   status.textContent='Resultado, média e assinaturas ficam em branco para preenchimento na banca.';
   submit.disabled=false;
  }catch(error){if(selection===current)status.textContent=error.message}
 }};
})();
