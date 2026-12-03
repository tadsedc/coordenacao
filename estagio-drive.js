(() => {
  let credentials = null;
  const previousLogin = studentReqLogin;
  studentReqLogin = async function (event) {
    const code = document.getElementById('studentcode')?.value.trim();
    const password = document.getElementById('studentpass')?.value;
    await previousLogin(event);
    credentials = state.role === 'reqstudent' ? {code,password,accessId:state.studentAccess?.id} : null;
  };
  const previousUpload = uploadStagePdf;
  const requests = new WeakMap();
  const pending = new Set();
  async function invokeUpload(body) {
    const {data,error} = await banco.functions.invoke('estagio-drive-upload',{body});
    if (error) {
      let detail = error.message;
      if (error.context instanceof Response) {
        try { detail = (await error.context.json()).erro || detail; } catch {}
      }
      throw new Error(detail);
    }
    if (data?.erro) throw new Error(data.erro);
    return data;
  }
  uploadStagePdf = async function (type) {
    if (pending.has(type)) return;
    pending.add(type);
    const button = document.querySelector('[data-stageupload="'+type+'"]');
    if (button) button.disabled = true;
    try {
      const {data:config,error} = await banco.from('estagio_drive_config').select('ativo').eq('id',true).maybeSingle();
      if (error) {
        if (error.code === 'PGRST205' || error.code === '42P01') return await previousUpload(type);
        throw new Error('Não foi possível verificar o destino do envio. Tente novamente.');
      }
      if (!config?.ativo) return await previousUpload(type);
      const input = document.getElementById('upload_'+type);
      const file = input?.files?.[0];
      if (!file || file.size>10*1024*1024 || !file.name.toLowerCase().endsWith('.pdf')) {
        throw new Error('Selecione um PDF de até 10 MB.');
      }
      if (!credentials || credentials.accessId !== state.studentAccess?.id) {
        throw new Error('Entre novamente com o código e a senha de estágio para autorizar o envio.');
      }
      if (!requests.has(file)) requests.set(file,crypto.randomUUID());
      const form = new FormData();
      form.set('codigo',credentials.code);
      form.set('senha',credentials.password);
      form.set('tipo',type);
      form.set('envio_id',requests.get(file));
      form.set('arquivo',file);
      const result = await invokeUpload(form);
      if (!result?.enviado) throw new Error('Recebimento não confirmado.');
      input.value = '';
      toast('PDF recebido no Drive. Protocolo '+result.protocolo+'.');
    } catch (error) {
      toast('Não foi possível enviar. '+error.message);
    } finally {
      pending.delete(type);
      if (button?.isConnected) button.disabled = false;
    }
  };
  const previousDownload = downloadStageUpload;
  downloadStageUpload = function (id) {
    const upload = (db.stageUploads||[]).find(item=>String(item.id)===String(id));
    if (!upload?.path?.startsWith('drive:')) return previousDownload(id);
    const fileId = upload.path.slice(6);
    window.open('https://drive.google.com/file/d/'+encodeURIComponent(fileId)+'/view','_blank','noopener');
  };
  const previousDelete = deleteStageUpload;
  deleteStageUpload = async function (id) {
    const upload = (db.stageUploads||[]).find(item=>String(item.id)===String(id));
    if (!upload?.path?.startsWith('drive:')) return previousDelete(id);
    if (!confirm('Mover o PDF de '+upload.student+' para a lixeira do Google Drive e remover o protocolo do painel?')) return;
    try {
      await invokeUpload({acao:'excluir',id});
      await loadData();
      render();
      toast('PDF movido para a lixeira do Drive.');
    } catch (error) { toast(error.message); }
  };
  const previousPanel = stageUploadsPanel;
  let showArchived = false;
  stageUploadsPanel = function () {
    const all = db.stageUploads || [];
    const selected = all.filter(item => Boolean(item.arquivado_em) === showArchived);
    let panel;
    db.stageUploads = selected;
    try { panel = previousPanel(); } finally { db.stageUploads = all; }
    panel = panel.replace(/<button class="mini danger" data-delupload="(\d+)">Apagar PDF<\/button>/g,
      (_, id) => '<button class="mini" data-archive-stage="'+id+'">'+(showArchived?'Restaurar':'Arquivar')+'</button>');
    return '<section class="card" style="margin-top:18px;padding:20px">' +
      '<h2>Google Drive — documentos de estágio</h2>' +
      '<p>Verifique a conexão com a pasta institucional de recebimentos.</p>' +
      '<button class="btn primary" type="button" data-test-stage-drive>Testar conexão com o Drive</button>' +
      '<p id="stage-drive-status" role="status"></p></section>' +
      '<section style="margin-top:18px;display:flex;gap:12px;flex-wrap:wrap" aria-label="Situação dos envios">' +
      '<button class="btn '+(!showArchived?'primary':'')+'" data-stage-view="active" aria-pressed="'+!showArchived+'">Ativos ('+all.filter(item=>!item.arquivado_em).length+')</button>' +
      '<button class="btn '+(showArchived?'primary':'')+'" data-stage-view="archived" aria-pressed="'+showArchived+'">Arquivados ('+all.filter(item=>item.arquivado_em).length+')</button></section>' +
      '<p>Arquivar apenas retira o envio da lista ativa. O PDF e o protocolo são preservados e podem ser restaurados.</p>' + panel;
  };
  document.addEventListener('click', async event => {
    if (state.role !== 'coord') return;
    const view = event.target.closest('[data-stage-view]');
    if (view) { showArchived = view.dataset.stageView === 'archived'; render(); return; }
    const archive = event.target.closest('[data-archive-stage]');
    if (archive) {
      archive.disabled = true;
      try {
        const {error} = await banco.rpc('arquivar_envio_estagio', {p_id:Number(archive.dataset.archiveStage),p_arquivar:!showArchived});
        if (error) throw error;
        await loadData(); render(); toast(showArchived?'Envio restaurado.':'Envio arquivado. PDF preservado.');
      } catch(error) { toast('Não foi possível atualizar o envio. '+error.message); }
      finally { archive.disabled = false; }
      return;
    }
    const button = event.target.closest('[data-test-stage-drive]');
    if (!button || state.role !== 'coord') return;
    const message = document.getElementById('stage-drive-status');
    button.disabled = true;
    message.textContent = 'Verificando conexão…';
    try {
      const { data, error } = await banco.functions.invoke('estagio-drive-verificar', {
        body: {},
      });
      if (error) {
        let detail = error.message;
        if (error.context instanceof Response) {
          try { detail = (await error.context.json()).erro || detail; } catch {}
        }
        throw new Error(detail);
      }
      if (!data?.conectado) throw new Error(data?.erro || 'Conexão não confirmada.');
      message.textContent = 'Conexão confirmada. Pasta de destino: ' + data.pasta;
      message.style.color = '#11684f';
    } catch (error) {
      message.textContent = 'Falha na conexão. ' + error.message;
      message.style.color = '#8f2929';
    } finally {
      button.disabled = false;
    }
  });
})();
