import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://tadsedc.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => Response.json(body, { headers, status });
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

function conviteHtml(nome: string, semestre: string, link: string, teste = false) {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f3f6fb;color:#10213d;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6fb"><tr><td align="center" style="padding:20px 12px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px">
  <tr><td bgcolor="#084879" style="padding:20px 24px;color:#fff;border-radius:18px 18px 0 0">
    <strong style="font-size:21px">&lt;/&gt;&nbsp; Coordenação</strong><br><span style="color:#d9eafa;font-size:13px">TADS e EDC · AEMS</span>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="padding:24px;border:1px solid #dfe6f1;border-radius:0 0 18px 18px;font-size:16px;line-height:1.55">
    <span style="color:#116bb0;font-size:12px;letter-spacing:1px;font-weight:bold">AVALIAÇÃO DOCENTE · ${escapeHtml(semestre)}</span>
    <h1 style="margin:8px 0 12px;font-size:26px;line-height:1.2">Questionário de final de semestre</h1>
    ${teste ? '<p style="padding:12px;background:#edf5fc;border-radius:10px"><strong>E-mail de teste.</strong> O botão não abre um convite válido.</p>' : ''}
    <p>Olá, ${escapeHtml(nome)}.</p>
    <p>Queremos ouvir sua experiência neste semestre para planejar o próximo. As respostas são opcionais e serão recebidas pela coordenação.</p>
    <p style="margin:24px 0 8px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#116bb0;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:bold">Abrir questionário</a></p>
    <p style="font-size:14px;color:#405875">Este link é pessoal. Não o encaminhe.</p>
  </td></tr></table></td></tr></table></body></html>`;
}
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, {headers});
  if (req.method !== "POST") return reply({},405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const opts = {auth:{persistSession:false,autoRefreshToken:false}};
    const client = createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,opts);
    const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return reply({},401);
    const {data:{user}} = await client.auth.getUser(token);
    if (!user) return reply({},401);
    const db = createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,opts);
    const {data:perfil} = await db.from("perfis").select("papel,ativo").eq("id",user.id).single();
    if (!perfil?.ativo || perfil.papel!=="coordenador") return reply({},403);
    const {acao,semestre,docente,email:novoEmail} = await req.json();
    if (acao==="trocar-email") {
      const email=typeof novoEmail==="string"?novoEmail.trim().toLowerCase():"";
      if (!email || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          typeof docente!=="string" || !/^[a-f\d-]{36}$/i.test(docente) || docente===user.id) {
        return reply({erro:"Informe um endereço de e-mail válido."},400);
      }
      const {data:alvo,error:falhaPerfil}=await db.from("perfis").select("id,email,papel").eq("id",docente).maybeSingle();
      if (falhaPerfil) return reply({erro:"Não foi possível consultar o cadastro docente."},500);
      if (alvo?.papel!=="professor") return reply({erro:"Docente não encontrado."},404);
      const {data:conta,error:falhaConta}=await db.auth.admin.getUserById(docente);
      const anterior=conta?.user?.email;
      if (falhaConta || !anterior) return reply({erro:"A conta de acesso do docente não foi encontrada."},409);
      const {data:duplicado,error:falhaDuplicidade}=await db.from("perfis").select("id").ilike("email",email.replace(/[\\%_]/g,"\\$&")).neq("id",docente).limit(1);
      if (falhaDuplicidade) return reply({erro:"Não foi possível conferir o endereço no cadastro."},500);
      if (duplicado.length) return reply({erro:"Esse endereço já está cadastrado para outra conta."},409);
      const alterouAcesso=anterior!==email;
      if (alterouAcesso) {
        const {error}=await db.auth.admin.updateUserById(docente,{email,email_confirm:true});
        if (error) return reply({erro:"Não foi possível alterar a conta de acesso. Confira se o endereço já está em uso."},409);
      }
      const {data:salvo,error}=await db.from("perfis").update({email}).eq("id",docente).eq("papel","professor").select("id").maybeSingle();
      if (error || !salvo) {
        if (alterouAcesso) {
          const volta=await db.auth.admin.updateUserById(docente,{email:anterior,email_confirm:Boolean(conta.user.email_confirmed_at)});
          if (volta.error) return reply({erro:"O acesso foi alterado, mas o cadastro não sincronizou. Tente salvar o mesmo endereço novamente."},500);
        }
        return reply({erro:"Não foi possível salvar o cadastro. A alteração não foi concluída."},500);
      }
      return reply({alterado:true});
    }
    if (typeof semestre!=="string" || !/^\d{4}-[12]$/.test(semestre)) return reply({},400);
    if (acao==="testar-email") {
      const key = Deno.env.get("RESEND_API_KEY");
      if (!key) return reply({erro:"Envio de e-mail não configurado."},503);
      const link="https://tadsedc.site/avaliacao-docente.html";
      const sent=await fetch("https://api.resend.com/emails",{
        method:"POST",signal:AbortSignal.timeout(10000),
        headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
        body:JSON.stringify({
          from:"Coordenação <tcc@avisos.tadsedc.site>",
          to:["tads@aems.edu.br"],
          subject:"[TESTE] Questionário docente — "+semestre,
          html:conviteHtml("Docente",semestre,link,true),
          text:"E-mail de teste da avaliação docente. Nenhum convite válido foi criado."
        })
      });
      return sent.ok ? reply({enviado:true}) : reply({erro:"O serviço de e-mail não aceitou o teste."},502);
    }
    const docentes = await db.from("perfis").select("id,nome,email").eq("papel","professor").eq("ativo",true).order("nome");
    if (docentes.error) return reply({},500);
    if (acao==="listar") {
      const {data,error} = await db.from("avaliacao_docente").select("docente,enviado_em,respostas,perfis(nome)").eq("semestre",semestre);
      return error ? reply({},500) : reply({docentes:docentes.data,convites:data});
    }
    const pessoa = docentes.data.find(p=>p.id===docente);
    if (!["enviar","reenviar"].includes(acao) || !pessoa?.email) return reply({},400);
    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) return reply({},503);
    const tabela = db.from("avaliacao_docente");
    const {error:insertError} = await tabela.upsert({docente,semestre},{onConflict:"docente,semestre",ignoreDuplicates:true});
    if (insertError) return reply({},500);
    let {data:r,error} = await tabela.select("id,chave,enviado_em,expira").eq("docente",docente).eq("semestre",semestre).single();
    if (error) return reply({},500);
    if (acao==="reenviar" && r.enviado_em) {
      const renovado = await tabela.update({
        chave:crypto.randomUUID(), enviado_em:null, expira:new Date(Date.now()+30*86400000).toISOString()
      }).eq("id",r.id).eq("chave",r.chave).select("id,chave,enviado_em,expira").maybeSingle();
      if (renovado.error || !renovado.data) return reply({},409);
      r=renovado.data;
    }
    if (r.enviado_em) return reply({enviado:true});
    if (new Date(r.expira).getTime()<=Date.now()) return reply({},409);
    const link = "https://tadsedc.site/avaliacao-docente.html#"+r.chave;
    const sent = await fetch("https://api.resend.com/emails",{
      method:"POST",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"avaliacao/"+r.chave},
      body:JSON.stringify({from:"Coordenação <tcc@avisos.tadsedc.site>",to:[pessoa.email],
        subject:"Questionário docente de final de semestre — "+semestre,
        html:conviteHtml(pessoa.nome,semestre,link),
        text:"Olá, "+pessoa.nome+".\n\nSeu questionário de final de semestre está disponível. As respostas são opcionais e serão recebidas pela coordenação. O link é pessoal e não deve ser encaminhado.\n\n"+link})
    });
    if (!sent.ok) return reply({},502);
    const saved = await tabela.update({enviado_em:new Date().toISOString()}).eq("id",r.id).eq("chave",r.chave);
    return saved.error ? reply({},500) : reply({enviado:true});
  } catch { return reply({},500); }
});
