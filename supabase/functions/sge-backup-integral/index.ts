import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const response=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers:cors});
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const TABLES: Array<[string,string[]]>=[["academic_history_audit_log",["id"]],["academic_history_curricula",["id"]],["academic_history_curriculum_disciplines",["id"]],["academic_history_enrollments",["id"]],["academic_history_grades",["id"]],["academic_history_import_row_archive",["id"]],["academic_history_import_rows",["id"]],["academic_history_imports",["id"]],["academic_history_student_links",["id"]],["academic_history_students",["id"]],["academic_year_archives",["id"]],["academic_year_audit_log",["id"]],["academic_year_closures",["id"]],["academic_year_identity_reviews",["id"]],["academic_year_results",["id"]],["academic_year_test_snapshots",["closure_id"]],["academic_year_transitions",["id"]],["alunos",["id"]],["certificado_medias_ciclo",["aluno_id","classe","ano_lectivo"]],["cfg",["id"]],["chat_comunicados",["id"]],["comunicados_store",["id"]],["config",["id"]],["conversas_privadas",["id"]],["estatisticas_escolares",["id"]],["historico",["id"]],["msgs_conversas",["id"]],["notas",["id"]],["operational_academic_years",["school_year"]],["operational_year_import_batches",["batch_id"]],["operational_year_import_pending_reviews",["batch_id","review_id"]],["operational_year_roster_reconcile_batches",["batch_id"]],["operational_year_roster_reconcile_items",["id"]],["operational_year_roster_reconcile_pending_reviews",["review_id"]],["profiles",["id"]],["school_settings",["id"]],["sge_system_reset_state",["id"]],["teacher_permissions",["id"]],["teachers",["id"]],["typing_indicators",["id"]],["users",["id"]],];
const EXCLUDED=new Set(["sge_system_reset_state","sge_backup_notas_mac4_20261223"]);
const SECRET=/(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)/i;
function scrub(v:unknown):unknown{
 if(Array.isArray(v))return v.map(scrub);
 if(!v||typeof v!=="object")return v;
 const out:Record<string,unknown>={};
 for(const [k,value] of Object.entries(v as Record<string,unknown>))if(!SECRET.test(k))out[k]=scrub(value);
 return out;
}
async function requireVip(req:Request){
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)throw new Error("Sessão não autenticada.");
 const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await caller.auth.getUser(token);
 if(error||!data.user)throw new Error("Sessão inválida ou expirada.");
 if(String(data.user.email||"").trim().toLowerCase()!=="macrinondimba@gmail.com")throw new Error("Operação reservada ao Administrador VIP.");
 const {data:profile,error:profileError}=await admin.from("profiles").select("id,role,status").eq("id",data.user.id).maybeSingle();
 if(profileError||!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("Apenas o Administrador VIP activo pode executar o backup integral.");
 return data.user;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return response(405,{error:"Método não permitido."});
 try{
  await requireVip(req);
  const body=await req.json().catch(()=>({}));
  if(body.action==="schema_snapshot"){
   const {data,error}=await admin.rpc("sge_backup_schema_snapshot");
   if(error||!data)throw new Error("Não foi possível obter a assinatura real do esquema: "+(error?.message||"resposta vazia"));
   return response(200,{schema_snapshot:data});
  }
  if(body.action!=="export_page")return response(400,{error:"Acção inválida."});
  const table=String(body.table||"");
  const entry=TABLES.find(([name])=>name===table);
  if(!entry||EXCLUDED.has(table))return response(400,{error:"Tabela não autorizada para exportação."});
  const offset=Number(body.offset),limit=Number(body.limit||500);
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>500)return response(400,{error:"Intervalo de paginação inválido."});
  let query=admin.from(table).select("*",{count:offset===0?"exact":undefined});
  for(const key of entry[1])query=query.order(key,{ascending:true});
  const {data,error,count}=await query.range(offset,offset+limit-1);
  if(error)throw new Error("Falha ao exportar "+table+": "+error.message);
  return response(200,{table,offset,limit,rows:scrub(data||[]),total:count??null,returned:(data||[]).length,complete:(data||[]).length<limit});
 }catch(error){
  const message=error instanceof Error?error.message:"Erro interno.";
  return response(/Sessão|VIP|Administrador/i.test(message)?403:400,{error:message});
 }
});
