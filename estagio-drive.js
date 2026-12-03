(() => {
  const previousPanel = stageUploadsPanel;
  stageUploadsPanel = function () {
    return '<section class="card" style="margin-top:18px;padding:20px">' +
      '<h2>Google Drive — documentos de estágio</h2>' +
      '<p>Verifique a conexão com a pasta institucional de recebimentos.</p>' +
      '<button class="btn primary" type="button" data-test-stage-drive>Testar conexão com o Drive</button>' +
      '<p id="stage-drive-status" role="status"></p></section>' + previousPanel();
  };
  document.addEventListener('click', async event => {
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
