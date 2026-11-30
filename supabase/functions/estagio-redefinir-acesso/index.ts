import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://tadsedc.site",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Cache-Control": "no-store",
};
const json = (body: object, status = 200) => Response.json(body, { status, headers });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ erro: "Use POST." }, 405);
  try {
    const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json({ erro: "Sessão necessária." }, 401);
    const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await client.auth.getUser(token);
    if (authError || !user) return json({ erro: "Sessão inválida." }, 401);
    const { data: profile, error: profileError } = await client.from("perfis")
      .select("papel,ativo").eq("id", user.id).maybeSingle();
    if (profileError || !profile?.ativo || profile.papel !== "coordenador") {
      return json({ erro: "Acesso exclusivo da coordenação." }, 403);
    }
    const { acao, id, email, senha: fornecida, expira_em, ativo, nome, curso } = await request.json();
    const criar = acao === "criar";
    if (acao !== undefined && !criar) return json({ erro: "Ação inválida." }, 400);
    const senha = criar && fornecida === "" ? crypto.randomUUID().replaceAll("-", "").slice(0, 16) : fornecida;
    const key = Deno.env.get("RESEND_API_KEY")?.trim();
    if (!key) return json({ erro: "Serviço de e-mail não configurado. A senha não foi alterada." }, 503);
    if ((!criar && (typeof id !== "string" || !/^(?:\d{1,20}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(id))) ||
        (criar && (typeof nome !== "string" || !nome.trim() || nome.length > 200 || !["ADS","EDC"].includes(curso) || ativo !== true)) ||
        typeof email !== "string" || email.length > 254 || !/^[^\s,@;<>]+@[^\s,@;<>]+\.[^\s,@;<>]+$/.test(email) ||
        typeof senha !== "string" || senha.length < 6 || senha.length > 128 || senha !== senha.trim() || /[\r\n]/.test(senha) ||
        typeof expira_em !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(expira_em) || typeof ativo !== "boolean") {
      return json({ erro: "Confira os dados do acesso. Nenhuma alteração foi feita." }, 400);
    }
    // RLS continua valendo; só altera a linha se o e-mail ainda é o confirmado na tela.
    const table = client.from("estudante_acessos");
    const query = criar
      ? table.insert({nome:nome.trim(),email,curso,senha,expira_em,ativo,criado_por:user.id,
          codigo:"EST-"+crypto.randomUUID().replaceAll("-", "").slice(0,5).toUpperCase()})
      : table.update({ senha, expira_em, ativo }).eq("id", id).eq("email", email);
    const { data: access, error } = await query.select("email,codigo,expira_em,ativo").maybeSingle();
    if (error || !access) return json({ erro: criar ? "Não foi possível criar o acesso. Confira os dados e as permissões." : "Não foi possível salvar. Confira a validade e se o e-mail cadastrado continua o mesmo." }, 409);

    let accepted = false;
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Estágio | Coordenação <estagio@avisos.tadsedc.site>",
          to: [access.email],
          subject: criar ? "Seu acesso temporário ao portal de estágio foi criado" : "Seu acesso temporário ao portal de estágio foi atualizado",
          text: `A Coordenação ${criar ? "criou" : "redefiniu"} seu acesso temporário de estágio.\n\nCódigo de acesso: ${access.codigo}\nSenha temporária: ${senha}\nValidade: ${access.expira_em.split("-").reverse().join("/")}\nStatus: ${access.ativo ? "Ativo" : "Desativado"}\n\nPortal: https://tadsedc.site/estagio/\n\nNão compartilhe suas credenciais. Se não esperava esta mensagem, procure a Coordenação de TADS e EDC – AEMS.`,
        }),
        signal: AbortSignal.timeout(10000),
      });
      accepted = response.ok;
    } catch { /* Não registrar a senha, a mensagem ou a resposta do provedor. */ }
    return json({ atualizado: true, email_aceito: accepted });
  } catch {
    return json({ erro: "Não foi possível confirmar a operação." }, 503);
  }
});
