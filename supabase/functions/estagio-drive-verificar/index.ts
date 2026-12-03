import { createClient } from "npm:@supabase/supabase-js@2";
import { SignJWT, importPKCS8 } from "npm:jose@5";

const headers = {
  "Access-Control-Allow-Origin": "https://tadsedc.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: object, status = 200) => Response.json(body, { status, headers });

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return reply({ erro: "Use POST." }, 405);
  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization) return reply({ erro: "Sessão necessária." }, 401);
    const client = createClient(
      Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } },
    );
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return reply({ erro: "Sessão inválida." }, 401);
    const { data: profile } = await client.from("perfis")
      .select("papel,ativo").eq("id", user.id).maybeSingle();
    if (!profile?.ativo || profile.papel !== "coordenador") {
      return reply({ erro: "Acesso exclusivo da coordenação." }, 403);
    }
    const raw = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
    const folder = Deno.env.get("GOOGLE_DRIVE_ESTAGIO_FOLDER_ID");
    if (!raw || !folder) return reply({ erro: "Segredos do Drive ausentes." }, 503);
    const credentials = JSON.parse(raw);
    const key = await importPKCS8(credentials.private_key, "RS256");
    const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/drive" })
      .setProtectedHeader({ alg: "RS256" }).setIssuer(credentials.client_email)
      .setAudience("https://oauth2.googleapis.com/token").setIssuedAt()
      .setExpirationTime("5m").sign(key);
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      signal: AbortSignal.timeout(15000),
    });
    if (!tokenResponse.ok) return reply({ erro: "O Google recusou a credencial da conta de serviço." }, 502);
    const token = await tokenResponse.json();
    const response = await fetch(
      "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(folder) +
      "?supportsAllDrives=true&fields=id,name,mimeType,driveId,capabilities(canAddChildren)",
      { headers: { Authorization: "Bearer " + token.access_token }, signal: AbortSignal.timeout(15000) },
    );
    if (!response.ok) return reply({ erro: "A conta de serviço não conseguiu acessar a pasta configurada." }, 502);
    const destination = await response.json();
    if (destination.mimeType !== "application/vnd.google-apps.folder" ||
        !destination.driveId || !destination.capabilities?.canAddChildren) {
      return reply({ erro: "O destino precisa ser uma pasta de Drive compartilhado com permissão para adicionar arquivos." }, 403);
    }
    return reply({ conectado: true, pasta: destination.name });
  } catch {
    return reply({ erro: "Falha na verificação. Confira os segredos e tente novamente." }, 500);
  }
});
