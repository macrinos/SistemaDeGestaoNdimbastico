import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, sb-api-key-compatibility, x-sge-generation","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"600","Content-Type":"application/json"};
const response=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers:cors});
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const adminDb=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
async function requireAdmin(req:Request){
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)throw new Error("Sessão não autenticada.");
 const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await caller.auth.getUser(token);if(error||!data.user)throw new Error("Sessão inválida ou expirada.");
 if(String(data.user.email||"").trim().toLowerCase()!=="macrinondimba@gmail.com")throw new Error("Operação reservada exclusivamente ao Administrador VIP.");
 const {data:p,error:e}=await adminDb.from("profiles").select("id,role,status").eq("id",data.user.id).maybeSingle();
 if(e||!p||p.role!=="admin"||p.status!=="active")throw new Error("Apenas o Administrador activo pode resetar o sistema.");
 return data.user;
}
async function removeBucketObjects(bucket:string){
 let removed=0;const storage=adminDb.storage.from(bucket);
 async function walk(prefix:string):Promise<void>{
  while(true){
   const {data,error}=await storage.list(prefix,{limit:1000,offset:0,sortBy:{column:"name",order:"asc"}});
   if(error)throw new Error("Storage "+bucket+"/"+prefix+": "+error.message);
   if(!data||!data.length)break;
   const folders:string[]=[],files:string[]=[];
   for(const item of data){const path=prefix?prefix+"/"+item.name:item.name;if(item.id===null)folders.push(path);else files.push(path);}
   for(const folder of folders)await walk(folder);
   if(files.length){const {error:re}=await storage.remove(files);if(re)throw new Error("Falha ao remover arquivos de "+bucket+": "+re.message);removed+=files.length;}
   if(!files.length&&!folders.length)break;
   if(data.length<1000&&files.length===0)break;
  }
 }
 await walk("");return removed;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return response(405,{error:"Método não permitido."});
 try{
  const actor=await requireAdmin(req),body=await req.json().catch(()=>({}));
  if(body.confirmation!=="RESETAR")return response(400,{error:"Confirmação de segurança inválida."});
  const {data:database,error:sqlError}=await adminDb.rpc("sge_execute_system_reset",{p_admin_id:actor.id});
  if(sqlError)throw new Error("Falha na limpeza transaccional da base de dados: "+sqlError.message);
  const errors:string[]=[];let authDeleted=0;
  // Recolher todos os IDs antes de apagar: eliminar durante a paginação desloca
  // os offsets e pode fazer saltar contas quando existem mais de 1000 utilizadores.
  const authUserIds:string[]=[];
  for(let page=1;page<=100;page++){
   const {data,error}=await adminDb.auth.admin.listUsers({page,perPage:1000});
   if(error){errors.push("Leitura de contas: "+error.message);break;}
   const users=data.users||[];
   for(const user of users){if(user.id!==actor.id)authUserIds.push(user.id);}
   if(users.length<1000)break;
  }
  if(!errors.some(e=>e.startsWith("Leitura de contas:"))){
   for(const userId of authUserIds){
    const {error:de}=await adminDb.auth.admin.deleteUser(userId);
    if(de)errors.push(userId+": "+de.message);else authDeleted++;
   }
  }
  let archiveObjects=0;
  try{archiveObjects=await removeBucketObjects("academic-year-archives");}catch(e){errors.push(e instanceof Error?e.message:String(e));}

  // Confirmar que as estatísticas foram realmente eliminadas, não apenas
  // assumir que a função SQL as incluiu no relatório.
  const {count:remainingStatistics,error:statisticsError}=await adminDb
   .from("estatisticas_escolares").select("*",{count:"exact",head:true});
  if(statisticsError)errors.push("Verificação das estatísticas: "+statisticsError.message);
  else if((remainingStatistics??0)>0)errors.push("Reset incompleto: permanecem "+remainingStatistics+" registos em estatisticas_escolares.");

  // Confirmar que a conta e o perfil do administrador continuam activos.
  const {data:adminAuth,error:adminAuthError}=await adminDb.auth.admin.getUserById(actor.id);
  if(adminAuthError||!adminAuth.user)errors.push("Verificação da conta do Administrador: "+(adminAuthError?.message||"conta não encontrada."));
  const {data:adminProfile,error:adminProfileError}=await adminDb.from("profiles")
   .select("id,role,status").eq("id",actor.id).maybeSingle();
  if(adminProfileError||!adminProfile||adminProfile.role!=="admin"||adminProfile.status!=="active")
   errors.push("Verificação do perfil do Administrador: "+(adminProfileError?.message||"perfil ausente ou inactivo."));

  const {data:state,error:stateError}=await adminDb.from("sge_system_reset_state")
   .select("generation,reset_at,report").eq("id",true).single();
  if(stateError)errors.push("Verificação da geração do reset: "+stateError.message);
  const statisticsDeleted=Number(state?.report?.estatisticas_escolares||0);
  const databaseResult={...(database||{}),counts:{...((database as Record<string,unknown>|null)?.counts as Record<string,unknown>||{}),estatisticas_escolares:statisticsDeleted}};
  return response(200,{
   success:errors.length===0,partial:errors.length>0,database:databaseResult,
   auth_accounts_deleted:authDeleted,storage_objects_deleted:archiveObjects,
   verification:{
    statistics_remaining:remainingStatistics??null,
    administrator_auth_preserved:!!adminAuth?.user,
    administrator_profile_active:!!adminProfile&&adminProfile.role==="admin"&&adminProfile.status==="active",
    reset_state_read:!stateError
   },
   errors,generation:state?.generation??database?.generation??null,
   preserved:["conta e sessão do Administrador","definições e permissões administrativas","dados institucionais","insígnia e bucket school-assets","currículos e disciplinas-base"]
  });
 }catch(error){return response(400,{error:error instanceof Error?error.message:"Falha inesperada no reset."});}
});
