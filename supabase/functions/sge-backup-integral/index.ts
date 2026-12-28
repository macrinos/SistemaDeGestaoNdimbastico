import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-sge-generation","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"600","Content-Type":"application/json"};
const response=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers:cors});
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const TABLES: Array<[string,string[]]>=[["academic_history_audit_log",["id"]],["academic_history_curricula",["id"]],["academic_history_curriculum_disciplines",["id"]],["academic_history_enrollments",["id"]],["academic_history_grades",["id"]],["academic_history_import_row_archive",["id"]],["academic_history_import_rows",["id"]],["academic_history_imports",["id"]],["academic_history_student_links",["id"]],["academic_history_students",["id"]],["academic_year_archives",["id"]],["academic_year_audit_log",["id"]],["academic_year_closures",["id"]],["academic_year_identity_reviews",["id"]],["academic_year_results",["id"]],["academic_year_restore_runs",["id"]],["academic_year_test_snapshots",["closure_id"]],["academic_year_transitions",["id"]],["alunos",["id"]],["certificado_medias_ciclo",["aluno_id","classe","ano_lectivo"]],["cfg",["id"]],["chat_comunicados",["id"]],["comunicados_store",["id"]],["config",["id"]],["conversas_privadas",["id"]],["estatisticas_escolares",["id"]],["historico",["id"]],["msgs_conversas",["id"]],["notas",["id"]],["operational_academic_years",["school_year"]],["operational_year_import_batches",["batch_id"]],["operational_year_import_pending_reviews",["batch_id","review_id"]],["operational_year_roster_reconcile_batches",["batch_id"]],["operational_year_roster_reconcile_items",["id"]],["operational_year_roster_reconcile_pending_reviews",["review_id"]],["profiles",["id"]],["school_settings",["id"]],["sge_data_transfer_audit",["id"]],["sge_database_audit_log",["id"]],["sge_log_automation_control",["singleton"]],["sge_log_control_audit",["id"]],["sge_log_control_rules",["profile_key","operation_key"]],["sge_sync_changes",["seq"]],["sge_system_reset_state",["id"]],["teacher_permissions",["id"]],["teachers",["id"]],["typing_indicators",["id"]],["users",["id"]],];
const EXCLUDED=new Set(["sge_system_reset_state","sge_backup_notas_mac4_20261223"]);
const SECRET=/(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)/i;
function scrub(v:unknown):unknown{
 if(Array.isArray(v))return v.map(scrub);
 if(!v||typeof v!=="object")return v;
 const out:Record<string,unknown>={};
 for(const [k,value] of Object.entries(v as Record<string,unknown>))if(!SECRET.test(k))out[k]=scrub(value);
 return out;
}
function bytesToBase64(bytes:Uint8Array):string{
 let binary="";
 for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
 return btoa(binary);
}
function base64ToBytes(value:string):Uint8Array{
 const binary=atob(value);
 const bytes=new Uint8Array(binary.length);
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
 return bytes;
}
async function requireVip(req:Request){
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)throw Object.assign(new Error("Sessão não autenticada."),{status:401});
 const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await caller.auth.getUser(token);
 if(error||!data.user)throw Object.assign(new Error("Sessão inválida ou expirada."),{status:401});
 if(String(data.user.email||"").trim().toLowerCase()!=="macrinondimba@gmail.com")throw Object.assign(new Error("Operação reservada ao Administrador VIP."),{status:403});
 const {data:profile,error:profileError}=await admin.from("profiles").select("id,role,status").eq("id",data.user.id).maybeSingle();
 if(profileError)throw profileError;
 if(!profile||profile.role!=="admin"||profile.status!=="active")throw Object.assign(new Error("Apenas o Administrador VIP activo pode executar o backup integral."),{status:403});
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
  if(body.action==="export_storage_assets"){
   const buckets=["school-assets","academic-year-archives"];
   const objects:Array<{bucket:string,path:string,content_type:string,size:number}>=[];
   let totalBytes=0;
   for(const bucket of buckets){
    const walk=async(prefix:string):Promise<void>=>{
     let offset=0;
     while(true){
      const {data,error}=await admin.storage.from(bucket).list(prefix,{limit:1000,offset});
      if(error)throw new Error("Falha ao listar recursos do bucket "+bucket+": "+error.message);
      const entries=data||[];
      for(const item of entries){
       const path=prefix?prefix+"/"+item.name:item.name;
       if(!item.id){await walk(path);continue;}
       if(!path||path.startsWith("/")||path.split("/").some(part=>part==="."||part==="..")||path.includes(String.fromCharCode(92))||path.split('').some(ch=>ch.charCodeAt(0)<32))
        throw new Error("Caminho de recurso não autorizado em "+bucket+": "+path);
       const size=Number(item.metadata?.size||0);
       const maxAssetBytes=bucket==="school-assets"?5*1024*1024:50*1024*1024;
       if(!Number.isSafeInteger(size)||size<0||size>maxAssetBytes)
        throw new Error("Recurso do Storage excede o limite de 10 MB: "+bucket+"/"+path);
       totalBytes+=size;
       if(totalBytes>50*1024*1024)throw new Error("Os recursos Storage excedem o limite total de 50 MB.");
       objects.push({bucket,path,content_type:String(item.metadata?.mimetype||"application/octet-stream"),size});
      }
      if(entries.length<1000)break;
      offset+=entries.length;
     }
    };
    await walk("");
   }
   objects.sort((a,b)=>a.bucket.localeCompare(b.bucket)||a.path.localeCompare(b.path));
   const cursor=body.cursor&&typeof body.cursor==="object"?body.cursor:{};
   const assetIndex=Number(cursor.asset_index??0),byteOffset=Number(cursor.byte_offset??0);
   if(!Number.isSafeInteger(assetIndex)||assetIndex<0||assetIndex>objects.length||
      !Number.isSafeInteger(byteOffset)||byteOffset<0)
    return response(400,{error:"Cursor de ficheiros Storage inválido."});
   if(assetIndex===objects.length){
    if(byteOffset!==0)return response(400,{error:"Cursor Storage fora do intervalo."});
    return response(200,{chunk:null,next_cursor:null,complete:true,total_assets:objects.length,total_bytes:totalBytes,buckets});
   }
   const object=objects[assetIndex];
   if(byteOffset>object.size)return response(400,{error:"Offset de ficheiro Storage fora do intervalo."});
   const {data:file,error:downloadError}=await admin.storage.from(object.bucket).download(object.path);
   if(downloadError||!file)throw new Error("Falha ao descarregar "+object.bucket+"/"+object.path+": "+(downloadError?.message||"ficheiro vazio"));
   const bytes=new Uint8Array(await file.arrayBuffer());
   if(bytes.length!==object.size)throw new Error("O tamanho do ficheiro mudou durante o backup: "+object.bucket+"/"+object.path);
   const chunkSize=2097150;
   const end=Math.min(bytes.length,byteOffset+chunkSize);
   const part=bytes.subarray(byteOffset,end);
   const assetComplete=end>=bytes.length;
   const nextCursor=assetComplete
    ? (assetIndex+1<objects.length?{asset_index:assetIndex+1,byte_offset:0}:null)
    : {asset_index:assetIndex,byte_offset:end};
   return response(200,{
    chunk:{bucket:object.bucket,path:object.path,content_type:object.content_type,size:object.size,offset:byteOffset,base64:bytesToBase64(part),complete:assetComplete},
    next_cursor:nextCursor,complete:assetComplete&&assetIndex+1===objects.length,
    total_assets:objects.length,total_bytes:totalBytes,buckets
   });
  }
  if(body.action==="restore_storage_asset"){
   const bucket=String(body.bucket||""),path=String(body.path||""),contentType=String(body.content_type||"application/octet-stream"),encoded=String(body.base64||"");
   if(!["school-assets","academic-year-archives"].includes(bucket)||!path||path.startsWith("/")||path.split("/").some(part=>part==="."||part==="..")||path.includes(String.fromCharCode(92))||path.split('').some(ch=>ch.charCodeAt(0)<32)||!encoded||encoded.length>70*1024*1024)
    return response(400,{error:"Recurso ou destino de armazenamento não autorizado."});
   const bytes=base64ToBytes(encoded);
   const maxAssetBytes=bucket==="school-assets"?5*1024*1024:50*1024*1024;
   if(bytes.length>maxAssetBytes)return response(400,{error:"O recurso excede o limite configurado para o bucket."});
   const {error}=await admin.storage.from(bucket).upload(path,bytes,{contentType,upsert:true});
   if(error)throw new Error("Falha ao restaurar recurso "+path+": "+error.message);
   return response(200,{restored:true,bucket,path,bytes:bytes.length});
  }
  if(body.action==="export_batch"){
   const table=String(body.table||"");
   const entry=TABLES.find(([name])=>name===table);
   if(!entry||EXCLUDED.has(table))return response(400,{error:"Tabela não autorizada para exportação."});
   const cursor=body.cursor&&typeof body.cursor==="object"?body.cursor:null;
   if(cursor&&String(cursor.table||"")!==table)return response(400,{error:"Cursor não corresponde à tabela solicitada."});
   let offset=cursor?Number(cursor.offset):0;
   let total=cursor?Number(cursor.total):null;
   let pageSize=cursor?Number(cursor.page_size||1000):1000;
   if(!Number.isSafeInteger(offset)||offset<0||offset>5000000||
      !Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000||
      (cursor&&(!Number.isSafeInteger(total)||total<offset||total>50000000)))
    return response(400,{error:"Cursor de exportação inválido."});
   const maxPages=Math.max(1,Math.min(12,Number(body.max_pages)||8));
   const maxBytes=Math.max(65536,Math.min(8*1024*1024,Number(body.max_bytes)||5*1024*1024));
   const maxMs=Math.max(1000,Math.min(10000,Number(body.max_ms)||8500));
   const started=performance.now(),deadline=started+maxMs;
   const startOffset=offset,rows:unknown[]=[];
   let usedBytes=0,pages=0;
   const responseReserve=4096;
   while(pages<maxPages&&performance.now()<deadline){
    let pageLimit=pageSize;
    let pageRows:unknown[]=[];
    let pageTimedOut=false;
    let batchBudgetReached=false;
    while(true){
     let query=admin.from(table).select("*",{count:total===null&&offset===0?"exact":undefined});
     for(const key of entry[1])query=query.order(key,{ascending:true});
     if(table==="academic_year_restore_runs")query=query.neq("restore_status","staging");
     const remainingMs=Math.max(250,deadline-performance.now());
     const signal=AbortSignal.timeout(Math.max(250,Math.min(5000,remainingMs)));
     const result=await query.range(offset,offset+pageLimit-1).abortSignal(signal);
     const {data,error,count}=result;
     if(error){
      if(signal.aborted&&pages>0){pageTimedOut=true;break;}
      throw new Error("Falha ao exportar "+table+": "+error.message);
     }
     if(total===null){
      if(!Number.isSafeInteger(count)||Number(count)<0)throw new Error("A contagem total de "+table+" não foi confirmada.");
      total=Number(count);
     }
     pageRows=scrub(data||[]) as unknown[];
     const pageBytes=new TextEncoder().encode(JSON.stringify(pageRows)).length;
     if(pageBytes>maxBytes-responseReserve){
      if(pageLimit<=1)throw new Error("Uma linha de "+table+" excede o limite de bytes por invocação.");
      pageLimit=Math.max(1,Math.floor(pageLimit/2));
      continue;
     }
     if(pageBytes>maxBytes-responseReserve-usedBytes){batchBudgetReached=true;break;}
     usedBytes+=pageBytes;
     break;
    }
    if(pageTimedOut||batchBudgetReached)break;
    if(!pageRows.length&&offset<Number(total))throw new Error("A exportação de "+table+" terminou antes da contagem total ("+offset+"/"+total+").");
    rows.push(...pageRows);
    offset+=pageRows.length;
    if(pageRows.length<pageLimit&&offset<Number(total))pageSize=pageRows.length;
    else pageSize=Math.min(pageSize,pageLimit);
    pages++;
    if(offset>Number(total))throw new Error("A exportação de "+table+" excedeu a contagem total declarada.");
    if(offset>=Number(total))break;
    if(!pageRows.length)throw new Error("A exportação de "+table+" não avançou o cursor.");
   }
   const complete=offset===Number(total);
   return response(200,{table,offset:startOffset,rows,total,returned:rows.length,pages,bytes:usedBytes,
    complete,next_cursor:complete?null:{table,offset,total,page_size:pageSize}});
  }
  if(body.action!=="export_page")return response(400,{error:"Acção inválida."});
  const table=String(body.table||"");
  const entry=TABLES.find(([name])=>name===table);
  if(!entry||EXCLUDED.has(table))return response(400,{error:"Tabela não autorizada para exportação."});
  const offset=Number(body.offset),limit=Number(body.limit||500);
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>500)return response(400,{error:"Intervalo de paginação inválido."});
  let query=admin.from(table).select("*",{count:offset===0?"exact":undefined});
  for(const key of entry[1])query=query.order(key,{ascending:true});
  if(table==="academic_year_restore_runs")query=query.neq("restore_status","staging");
  const {data,error,count}=await query.range(offset,offset+limit-1);
  if(error)throw new Error("Falha ao exportar "+table+": "+error.message);
  return response(200,{table,offset,limit,rows:scrub(data||[]),total:count??null,returned:(data||[]).length,complete:(data||[]).length<limit});
 }catch(error){
  const message=error instanceof Error?error.message:"Erro interno.";
  const status=Number((error as any)?.status)||500;
  return response(status,{error:message});
 }
});
