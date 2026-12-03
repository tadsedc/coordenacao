import { createClient } from "npm:@supabase/supabase-js@2";
import { SignJWT, importPKCS8 } from "npm:jose@5";

const headers = {
  "Access-Control-Allow-Origin": "https://tadsedc.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: object, status = 200) => Response.json(body, {status, headers});
const titles: Record<string,string> = {
  convenio:"Convênio", tce:"Termo de compromisso", plano:"Plano de atividades",
  relatorio:"Relatório", outros:"Outros documentos",
};
const database = () => createClient(Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {auth:{persistSession:false}});

async function googleToken() {
  const credentials = JSON.parse(Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") || "{}");
  const key = await importPKCS8(credentials.private_key, "RS256");
  const assertion = await new SignJWT({scope:"https://www.googleapis.com/auth/drive"})
    .setProtectedHeader({alg:"RS256"}).setIssuer(credentials.client_email)
    .setAudience("https://oauth2.googleapis.com/token").setIssuedAt().setExpirationTime("5m").sign(key);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method:"POST", body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion}),
    signal:AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Falha na autenticação do Google Drive.");
  return (await response.json()).access_token as string;
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null,{headers});
  if (request.method !== "POST") return reply({erro:"Use POST."},405);
  try {
    if (request.headers.get("content-type")?.includes("application/json")) {
      const authorization = request.headers.get("authorization");
      if (!authorization) return reply({erro:"Sessão necessária."},401);
      const client = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,
        {global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
      const {data:{user},error} = await client.auth.getUser();
      if (error || !user) return reply({erro:"Sessão inválida."},401);
      const {data:profile} = await client.from("perfis").select("papel,ativo").eq("id",user.id).maybeSingle();
      if (!profile?.ativo || profile.papel!=="coordenador") return reply({erro:"Acesso exclusivo da coordenação."},403);
      const {acao,id} = await request.json();
      if (acao!=="excluir" || !/^\d+$/.test(String(id))) return reply({erro:"Ação inválida."},400);
      const db = database();
      const {data:record,error:readError} = await db.from("estagio_uploads").select("drive_file_id").eq("id",id).single();
      if (readError || !record?.drive_file_id) return reply({erro:"Arquivo não encontrado."},404);
      const token = await googleToken();
      const response = await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(record.drive_file_id)+"?supportsAllDrives=true",{
        method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify({trashed:true}),signal:AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error("Não foi possível mover o arquivo para a lixeira do Drive.");
      const {error:deleteError} = await db.from("estagio_uploads").delete().eq("id",id);
      if (deleteError) throw Error("Não foi possível remover o protocolo. Tente novamente.");
      return reply({excluido:true});
    }
    if (Number(request.headers.get("content-length")) > 11*1024*1024) return reply({erro:"Arquivo excede 10 MB."},413);
    const form = await request.formData();
    const code = String(form.get("codigo")||"");
    const password = String(form.get("senha")||"");
    const type = String(form.get("tipo")||"");
    const requestId = String(form.get("envio_id")||"");
    const file = form.get("arquivo");
    if (!titles[type] || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId) ||
        !(file instanceof File) || file.size < 5 || file.size > 10*1024*1024 ||
        !file.name.toLowerCase().endsWith(".pdf")) return reply({erro:"Envie um PDF de até 10 MB."},400);
    const publicClient = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,
      {auth:{persistSession:false}});
    const {data:accesses,error:accessError} = await publicClient.rpc("validar_acesso_estudante",
      {codigo_input:code,senha_input:password});
    const student = accesses?.[0];
    if (accessError || !student || !["ADS","EDC"].includes(student.curso)) return reply({erro:"Acesso expirado ou inválido. Entre novamente no estágio."},401);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0,5)) !== "%PDF-") return reply({erro:"O conteúdo enviado não é um PDF válido."},400);
    const db = database();
    const {data:config} = await db.from("estagio_drive_config").select("ativo").eq("id",true).maybeSingle();
    if (!config?.ativo) return reply({erro:"Envio ao Drive ainda não ativado."},503);
    const root = Deno.env.get("GOOGLE_DRIVE_ESTAGIO_FOLDER_ID");
    if (!root) throw Error("Pasta de destino não configurada.");
    const token = await googleToken();
    const auth = {Authorization:"Bearer "+token};
    async function generateId() {
      const response = await fetch("https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive",
        {headers:auth,signal:AbortSignal.timeout(15000)});
      if (!response.ok) throw Error("Não foi possível reservar o arquivo no Drive.");
      return (await response.json()).ids[0] as string;
    }
    async function folder(key:string,name:string,parent:string) {
      const {data:existing,error:readError} = await db.from("estagio_drive_pastas").select("drive_id").eq("chave",key).maybeSingle();
      if (readError) throw Error("A configuração de pastas do estágio precisa ser atualizada.");
      let id = existing?.drive_id;
      if (!id) {
        const candidate = await generateId();
        const {error} = await db.from("estagio_drive_pastas").upsert({chave:key,drive_id:candidate},
          {onConflict:"chave",ignoreDuplicates:true});
        if (error) throw Error("Não foi possível registrar a pasta.");
        const {data,error:reloadError} = await db.from("estagio_drive_pastas").select("drive_id").eq("chave",key).single();
        if (reloadError) throw Error("Não foi possível consultar a pasta.");
        id = data.drive_id;
      }
      const response = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true",{
        method:"POST",headers:{...auth,"Content-Type":"application/json"},
        body:JSON.stringify({id,name,mimeType:"application/vnd.google-apps.folder",parents:[parent]}),
        signal:AbortSignal.timeout(15000),
      });
      if (!response.ok && response.status !== 409) throw Error("Não foi possível criar a pasta no Drive. Confira as permissões.");
      return id as string;
    }
    const stage = await folder(root+"/estagio","Estágio",root);
    const course = await folder(root+"/estagio/"+student.curso,student.curso,stage);
    const destination = await folder(root+"/estagio/"+student.curso+"/"+student.id,student.nome,course);
    let {data:record,error:recordError} = await db.from("estagio_uploads").select("*").eq("envio_id",requestId).maybeSingle();
    if (recordError) throw Error("A estrutura de uploads precisa ser atualizada.");
    if (record && (record.acesso_id!==student.id || record.tipo_documento!==type)) return reply({erro:"Identificador de envio inválido."},409);
    if (!record) {
      const id = await generateId();
      const {error} = await db.from("estagio_uploads").upsert({
        acesso_id:student.id,nome_estudante:student.nome,email:student.email,curso:student.curso,
        tipo_documento:type,titulo:titles[type],nome_arquivo:file.name,caminho:"drive:"+id,
        drive_file_id:id,envio_id:requestId,tamanho:file.size,status:"processando",
      },{onConflict:"envio_id",ignoreDuplicates:true});
      if (error) throw Error("Não foi possível registrar o envio.");
      const result = await db.from("estagio_uploads").select("*").eq("envio_id",requestId).single();
      if (result.error) throw Error("Não foi possível consultar o envio.");
      record = result.data;
      if (record.acesso_id!==student.id || record.tipo_documento!==type) return reply({erro:"Identificador de envio inválido."},409);
    }
    if (record.status === "enviado") return reply({enviado:true,protocolo:record.id});
    const boundary = "stage-"+crypto.randomUUID();
    const metadata = {id:record.drive_file_id,parents:[destination],
      name:titles[type]+"_"+record.criado_em.slice(0,10)+"_"+requestId+".pdf"};
    const body = new Blob([
      "--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(metadata)+
      "\r\n--"+boundary+"\r\nContent-Type: application/pdf\r\n\r\n",
      bytes,"\r\n--"+boundary+"--",
    ]);
    const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true",{
      method:"POST",headers:{...auth,"Content-Type":"multipart/related; boundary="+boundary},
      body,signal:AbortSignal.timeout(60000),
    });
    if (!upload.ok && upload.status!==409) throw Error("O Drive não confirmou o recebimento. Tente enviar novamente.");
    const {error:saveError} = await db.from("estagio_uploads").update({status:"enviado"}).eq("id",record.id);
    if (saveError) throw Error("Arquivo recebido. Tente novamente para concluir o protocolo.");
    return reply({enviado:true,protocolo:record.id});
  } catch (error) {
    // Nunca enviar chaves, senhas ou respostas brutas do Google ao navegador.
    const message = error instanceof Error ? error.message : "";
    const safe = /^(Falha na autenticação|Não foi possível|A configuração|A estrutura|Pasta de destino|O Drive|Arquivo recebido)/.test(message);
    return reply({erro:safe?message:"Falha ao enviar. Tente novamente."},500);
  }
});
