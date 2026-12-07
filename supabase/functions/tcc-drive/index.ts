import {createClient} from "npm:@supabase/supabase-js@2";
import {SignJWT,importPKCS8} from "npm:jose@5";
const headers={"Access-Control-Allow-Origin":"https://tadsedc.site","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
const reply=(data:unknown,status=200)=>Response.json(data,{headers,status});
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

const limite=5*1024*1024;
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({erro:"Operação inválida."},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!;
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,opts);
  const form=await req.formData();
  const acao=String(form.get("acao")||"");
  const id=String(form.get("id")||"");
  if(!["inicial","final","ata","baixar"].includes(acao))return reply({erro:"Operação inválida."},400);
  let usuario=null;
  if(acao==="ata"||acao==="baixar"){
   if(!uuid.test(id))return reply({erro:"Trabalho inválido."},400);
   const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
   if(!token)return reply({erro:"Entre no painel."},401);
   const client=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,opts);
   const {data:{user}}=await client.auth.getUser(token);
   if(!user)return reply({erro:"Entre no painel."},401);
   usuario=user.id;
  }
  if(acao==="baixar"){
   const etapa=String(form.get("etapa")||"");
   if(!["inicial","final","ata"].includes(etapa))return reply({erro:"Etapa inválida."},400);
   const {data,error}=await db.rpc("tcc_drive_localizar",{p_id:id,p_etapa:etapa,p_usuario:usuario});
   if(error)return reply({erro:"Não foi possível localizar o documento."},500);
   if(!data)return reply({legado:true});
   const res=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(data)+"?alt=media&supportsAllDrives=true",{
    headers:{Authorization:"Bearer "+await googleToken()},signal:AbortSignal.timeout(20000)});
   if(!res.ok)return reply({erro:"Arquivo indisponível no Drive."},502);
   return new Response(res.body,{headers:{...headers,"Content-Type":"application/octet-stream","X-Content-Type-Options":"nosniff"}});
  }
  const folder=Deno.env.get("GOOGLE_DRIVE_TCC_FOLDER_ID");
  const ativo=await db.rpc("tcc_drive_ativo");
  if(ativo.error||!ativo.data||!folder)return reply({erro:"Armazenamento do TCC no Drive não está ativo."},503);
  const file=form.get("pdf");
  if(!(file instanceof File)||file.size<5||file.size>limite||await file.slice(0,5).text()!=="%PDF-")return reply({erro:"Envie um PDF de até 5 MB."},400);
  const dados=JSON.parse(String(form.get("dados")||"{}"));
  if(acao==="ata")dados.id=id;
  const args={p_acao:acao,p_dados:dados,p_usuario:usuario};
  const validacao=await db.rpc("tcc_drive_registrar",{...args,p_drive:null});
  if(validacao.error)return reply({erro:validacao.error.code==="P0001"?validacao.error.message:"Confira os dados da entrega."},400);
  const auth={Authorization:"Bearer "+await googleToken()};
  const boundary="tcc-"+crypto.randomUUID();
  const meta={name:"TCC-"+acao+"-"+crypto.randomUUID()+".pdf",parents:[folder],mimeType:"application/pdf"};
  const body=new Blob(["--"+boundary+"\r\nContent-Type: application/json\r\n\r\n"+JSON.stringify(meta)+"\r\n--"+boundary+"\r\nContent-Type: application/pdf\r\n\r\n",file,"\r\n--"+boundary+"--\r\n"]);
  const res=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id",{
   method:"POST",headers:{...auth,"Content-Type":"multipart/related; boundary="+boundary},body,signal:AbortSignal.timeout(30000)});
  if(!res.ok)return reply({erro:"O Drive não confirmou o recebimento."},502);
  const {id:driveId}=await res.json();
  const saved=await db.rpc("tcc_drive_registrar",{...args,p_drive:driveId});
  async function lixeira(id:string){
   await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id)+"?supportsAllDrives=true",{
    method:"PATCH",headers:{...auth,"Content-Type":"application/json"},body:JSON.stringify({trashed:true}),signal:AbortSignal.timeout(8000)});
  }
  if(saved.error){
   // Somente rejeições explícitas do banco: falhas de rede podem ocultar uma gravação bem-sucedida.
   if(saved.error.code==="P0001")await lixeira(driveId).catch(()=>{});
   return reply({erro:saved.error.code==="P0001"?saved.error.message:"Não foi possível confirmar o protocolo."},409);
  }
  if(saved.data?.anterior)await lixeira(saved.data.anterior).catch(()=>{});
  return reply({registro:saved.data});
 }catch{return reply({erro:"Não foi possível concluir a operação no Drive."},503);}
});
