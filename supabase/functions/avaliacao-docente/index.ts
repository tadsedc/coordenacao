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

function conviteHtml(nome: string, semestre: string, link: string) {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f3f6fb;color:#10213d;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6fb"><tr><td align="center" style="padding:20px 12px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px">
  <tr><td bgcolor="#084879" style="padding:20px 24px;color:#fff;border-radius:18px 18px 0 0">
    <img src="https://tadsedc.site/assets/logo-tads-edc-lado.png" width="160" alt="Coordenação de TADS e EDC" style="display:block;max-width:100%;height:auto;margin-bottom:12px">
    <strong style="font-size:21px">Coordenação</strong><br><span style="color:#d9eafa;font-size:13px">TADS e EDC · AEMS</span>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="padding:24px;border:1px solid #dfe6f1;border-radius:0 0 18px 18px;font-size:16px;line-height:1.55">
    <span style="color:#116bb0;font-size:12px;letter-spacing:1px;font-weight:bold">AVALIAÇÃO DOCENTE · ${escapeHtml(semestre)}</span>
    <h1 style="margin:8px 0 12px;font-size:26px;line-height:1.2">Questionário de final de semestre</h1>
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
    const {acao,semestre,docente} = await req.json();
    if (typeof semestre!=="string" || !/^\d{4}-[12]$/.test(semestre)) return reply({},400);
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
