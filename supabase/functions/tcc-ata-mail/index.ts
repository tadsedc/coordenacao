import {createClient} from "npm:@supabase/supabase-js@2";

const headers={"Access-Control-Allow-Origin":"https://tadsedc.site","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
const reply=(sent:boolean,status=200)=>Response.json({sent},{headers,status});
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply(false,405);
  try{
    const url=Deno.env.get("SUPABASE_URL")!;
    const opts={auth:{persistSession:false,autoRefreshToken:false}};
    const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,opts);
    const cronSecret=Deno.env.get("TCC_ATA_CRON_SECRET");
    const automatico=Boolean(cronSecret && req.headers.get("x-tcc-ata-secret")===cronSecret);
    const body=await req.json();
    if(!automatico){
      const client=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,opts);
      const token=req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if(!token)return reply(false,401);
      const {data:{user}}=await client.auth.getUser(token);
      if(!user)return reply(false,401);
      const {data:p}=await db.from("perfis").select("papel,ativo").eq("id",user.id).single();
      if(!p?.ativo||p.papel!=="coordenador")return reply(false,403);
      if(typeof body.trabalho!=="string"||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.trabalho))return reply(false,400);
    } else if(typeof body.desde!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(body.desde))return reply(false,400);
    const key=Deno.env.get("RESEND_API_KEY");
    if(!key)return reply(false,503);
    const {data,error}=await db.rpc("tcc_ata_destinos",{p_id:automatico?null:body.trabalho,p_desde:automatico?body.desde:null});
    if(error)return reply(false,500);
    if(!automatico&&!data.length)return reply(false,409);
    let ok=true;
    for(const lote of Array.from({length:Math.ceil(data.length/4)},(_,i)=>data.slice(i*4,i*4+4))){
      const enviados=await Promise.allSettled(lote.map(async (r:{id:string;titulo:string;email:string;data:string})=>{
        const link="https://tadsedc.site/tcc/?acesso=equipe";
        const msg=automatico?"Após a banca, envie a ata assinada e escaneada em PDF.":"A coordenação solicitou o envio da ata assinada e escaneada em PDF.";
        const sent=await fetch("https://api.resend.com/emails",{
          method:"POST",signal:AbortSignal.timeout(8000),
          headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"tcc-ata/"+r.id+"/"+(automatico?"auto-"+r.data:"manual-"+Math.floor(Date.now()/60000))},
          body:JSON.stringify({from:"TCC | Coordenação <tcc@avisos.tadsedc.site>",to:[r.email],subject:"TCC — Envio da ata assinada",text:msg+"\n\nTrabalho: "+r.titulo+"\n\nAcesse o módulo TCC com sua conta: "+link})
        });
        if(!sent.ok)return false;
        const {error}=await db.from("tcc_ata_avisos").upsert({trabalho:r.id,[automatico?"automatico_em":"solicitado_em"]:new Date().toISOString()},{onConflict:"trabalho"});
        return !error;
      }));
      if(enviados.some(r=>r.status!=="fulfilled"||!r.value))ok=false;
    }
    return reply(ok,ok?200:502);
  }catch{return reply(false,503);}
});
