import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://tadsedc.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => Response.json(body, { headers, status });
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
    if (acao!=="enviar" || !pessoa?.email) return reply({},400);
    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) return reply({},503);
    const tabela = db.from("avaliacao_docente");
    const {error:insertError} = await tabela.upsert({docente,semestre},{onConflict:"docente,semestre",ignoreDuplicates:true});
    if (insertError) return reply({},500);
    const {data:r,error} = await tabela.select("id,chave,enviado_em,expira").eq("docente",docente).eq("semestre",semestre).single();
    if (error) return reply({},500);
    if (r.enviado_em) return reply({enviado:true});
    if (new Date(r.expira).getTime()<=Date.now()) return reply({},409);
    const link = "https://tadsedc.site/avaliacao-docente.html#"+r.chave;
    const sent = await fetch("https://api.resend.com/emails",{
      method:"POST",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"avaliacao/"+r.id},
      body:JSON.stringify({from:"Coordenação <tcc@avisos.tadsedc.site>",to:[pessoa.email],
        subject:"Questionário docente de final de semestre — "+semestre,
        text:"Olá, "+pessoa.nome+".\n\nSeu questionário de final de semestre está disponível. As respostas são opcionais e serão recebidas pela coordenação. O link é pessoal e não deve ser encaminhado.\n\n"+link})
    });
    if (!sent.ok) return reply({},502);
    const saved = await tabela.update({enviado_em:new Date().toISOString()}).eq("id",r.id);
    return saved.error ? reply({},500) : reply({enviado:true});
  } catch { return reply({},500); }
});
