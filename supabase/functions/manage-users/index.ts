import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-sge-generation","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"600","Content-Type":"application/json"};
const response=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers:cors});
const roles=new Set(["admin","director","subdirector_pedagogico","subdirector_administrativo","chefe_secretaria","secretario_administrativo","secretario_pedagogico","teacher"]);
const labels:Record<string,string>={admin:"Administrador",director:"Director",subdirector_pedagogico:"Subdirector Pedagógico",subdirector_administrativo:"Subdirector Administrativo",chefe_secretaria:"Chefe de Secretaria",secretario_administrativo:"Secretário Administrativo",secretario_pedagogico:"Secretário Pedagógico",teacher:"Professor"};
const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const dbRead=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const str=(v:unknown,n=160)=>String(v??"").trim().slice(0,n);
function sameTimestamp(a:unknown,b:unknown){const left=Date.parse(String(a??"")),right=Date.parse(String(b??""));return Number.isFinite(left)&&Number.isFinite(right)&&left===right;}
const arr=(v:unknown)=>Array.isArray(v)?[...new Set(v.map(x=>str(x,100)).filter(Boolean))].slice(0,100):[];
// A conta VIP é uma identidade fixa do sistema; nunca depende de ser o perfil
// mais antigo, pois datas de criação podem mudar durante recuperações/migrações.
const ADMIN_VIP_EMAIL="macrinondimba@gmail.com";
function mirror(p:any,x:any={}){return {id:p.id,nome:p.full_name||p.email,email:p.email,cargo:labels[p.role]||"Utilizador",role:p.role,status:p.status==="active"?"approved":p.status,disciplinas:p.disciplinas||[],classes:x.classes||[],turmas:x.turmas||[],permissions:p.permissions||{},createdAt:p.created_at,updatedAt:p.updated_at};}
function isActiveVipProfile(profile:any, callerId:string, callerEmail:unknown){
 return !!profile&&profile.role==="admin"&&profile.status==="active"&&
  String(profile.id)===String(callerId)&&
  str(callerEmail,254).toLowerCase()===ADMIN_VIP_EMAIL&&
  str(profile.email,254).toLowerCase()===ADMIN_VIP_EMAIL;
}
function assertAdminActionAccess(profile:any,isVip:boolean,action:string){
 if(!profile||profile.role!=="admin"||profile.status!=="active")throw new Error("Apenas um Administrador activo pode executar esta operação.");
 const vipOnlyActions=new Set(["invite","create_user","reconcile_generated_accounts","update","delete","delete_teacher","clear_teacher_schedules","reconcile_deleted_teacher","restore_first_access","generate_teacher_accounts","delete_generated_accounts"]);
 if(vipOnlyActions.has(action)&&!isVip)throw new Error("Apenas o Administrador VIP pode aceder à Gestão de Utilizadores e às operações administrativas.");
 return true;
}
function assertNonVipRosterIntegrity(previousRows:any[],incomingRows:any[]){
 const previous=new Set(previousRows.map((t:any)=>String(t.id)));
 const incoming=new Set(incomingRows.map((t:any)=>String(t.id)));
 const removed=[...previous].filter(id=>!incoming.has(id));
 if(removed.length)throw new Error("Apenas o Administrador VIP pode remover professores ou contas da lista operacional.");
 const incomingById=new Map<string,any>(incomingRows.map((t:any):[string,any]=>[String(t.id),t]));
 const previousById=new Map<string,any>(previousRows.map((t:any):[string,any]=>[String(t.id),t]));
 for(const previousRow of previousRows){
  if(!previousRow.authUserId)continue;
  const next=incomingById.get(String(previousRow.id));
  if(!next||String(next.authUserId||"")!==String(previousRow.authUserId))throw new Error("Apenas o Administrador VIP pode alterar ou desligar vínculos entre professores e contas existentes.");
 }
 for(const next of incomingRows){
  if(!next.authUserId)continue;
  const previousRow=previousById.get(String(next.id));
  if(!previousRow||String(previousRow.authUserId||"")!==String(next.authUserId))throw new Error("Apenas o Administrador VIP pode associar contas existentes a professores.");
 }
}
function assertRosterAccountEmailsStable(previousRows:any[],incomingRows:any[]){
 const previousById=new Map<string,any>(previousRows.map((t:any):[string,any]=>[String(t.id),t]));
 for(const next of incomingRows){
  const previous=previousById.get(String(next.id));
  if(previous?.authUserId&&str(next.email,254).toLowerCase()&&str(next.email,254).toLowerCase()!==str(previous.email,254).toLowerCase())
   throw new Error("O e-mail de uma conta ligada não pode ser alterado através da Força de Trabalho. Use a operação própria de gestão de conta.");
 }
}
async function requireAdmin(req:Request, action:string){
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)throw new Error("Sessão não autenticada.");
 const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await caller.auth.getUser(token);if(error||!data.user)throw new Error("Sessão inválida ou expirada.");
 const {data:p,error:e}=await dbRead.from("profiles").select("id,email,role,status").eq("id",data.user.id).maybeSingle();
 if(e)throw e;
 const isVip=isActiveVipProfile(p,data.user.id,data.user.email);
 assertAdminActionAccess(p,isVip,action);
 const {data:resetState,error:resetError}=await dbRead.from("sge_system_reset_state").select("generation").eq("id",true).maybeSingle();
 if(resetError||!resetState)throw new Error("Não foi possível validar a geração de segurança do sistema.");
 const generation=Number(resetState.generation);
 // Consultas sem efeitos laterais não dependem da geração enviada pelo browser.
 // Todas as acções que alteram dados continuam estritamente protegidas.
 const readOnlyActions=new Set(["get_teacher_roster","list","check_admin_vip"]);
 if(!Number.isSafeInteger(generation)||generation<0)
  throw new Error("Geração de segurança inválida no servidor.");
 if(!readOnlyActions.has(action)){
  const clientInfo=req.headers.get("x-client-info")||"";
  const match=clientInfo.match(/sge-generation=(\d+)/);
  if(!match||Number(match[1])!==generation)
   throw new Error("A sessão está desactualizada após uma alteração de segurança. Recarregue a aplicação antes de efectuar alterações.");
 }
 const requestDb=createClient(url,service,{
  global:{headers:{"x-client-info":"sge-manage-users/1 sge-generation="+generation}},
  auth:{persistSession:false,autoRefreshToken:false}
 });
 return {actor:data.user,db:requestDb,isVip};
}
async function protectLastAdmin(db:any,id:string,role?:string,status?:string){
 const {data:p,error}=await db.from("profiles").select("id,email,role,status").eq("id",id).maybeSingle();if(error)throw error;if(!p)throw new Error("Utilizador não encontrado.");
 const isVip=isActiveVipProfile(p,id,p.email);
 const removes=p.role==="admin"&&p.status==="active"&&((role!==undefined&&role!=="admin")||(status!==undefined&&status!=="active"));
 if(isVip&&removes)throw new Error("O Administrador VIP não pode ser bloqueado, desactivado ou rebaixado.");
 if(removes){const {count,error:e}=await db.from("profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("status","active");if(e)throw e;if((count||0)<=1)throw new Error("Não é possível remover, bloquear ou rebaixar o último Administrador activo.");}
}
async function saveMirror(db:any,p:any,x:any={}){const {error}=await db.from("users").upsert({id:p.id,data:mirror(p,x)},{onConflict:"id"});if(error)throw error;}
async function readAccountSnapshots(db:any,id:string){
 const tables=[["profiles","id"],["teacher_permissions","user_id"],["users","id"]] as const;
 const snapshots:any[]=[];
 for(const [table,key] of tables){
  const {data,error}=await db.from(table).select("*").eq(key,id).maybeSingle();
  if(error)throw error;
  snapshots.push({table,key,row:data||null});
 }
 return snapshots;
}
async function restoreAccountSnapshots(db:any,snapshots:any[],id:string){
 const failures:string[]=[];
 for(const item of snapshots){
  const result=item.row
   ?await db.from(item.table).upsert(item.row,{onConflict:item.key})
   :await db.from(item.table).delete().eq(item.key,id);
  if(result.error)failures.push(item.table+": "+result.error.message);
 }
 return failures;
}
async function rollbackGeneratedAccountChanges(db:any,changes:any[],authAdmin:any){
 const failures:string[]=[];
 for(const change of [...changes].reverse()){
  try{
   const restored=await restoreAccountSnapshots(db,change.snapshots,change.id);
   failures.push(...restored.map((failure:string)=>change.id+": "+failure));
  }catch(error){failures.push(change.id+": reposição: "+(error instanceof Error?error.message:String(error)));}
  if(change.createdAuth){
   try{
    const {error}=await authAdmin.deleteUser(change.id);
    if(error)failures.push("Auth "+change.id+": "+error.message);
   }catch(error){failures.push("Auth "+change.id+": "+(error instanceof Error?error.message:String(error)));}
  }
 }
 return failures;
}
function authUserIsBanned(user:any){
 const until=Date.parse(String(user?.banned_until||""));
 return Number.isFinite(until)&&until>Date.now();
}
function authBanRestoreDuration(user:any){
 const until=Date.parse(String(user?.banned_until||""));
 if(!Number.isFinite(until)||until<=Date.now())return "none";
 return Math.max(1,Math.ceil((until-Date.now())/1000))+"s";
}
function makeTemporaryPassword(){
 const pools=["ABCDEFGHJKLMNPQRSTUVWXYZ","abcdefghijkmnopqrstuvwxyz","23456789","!@#$%*-_"];
 const all=pools.join("");
 const pick=(pool:string)=>{const n=new Uint32Array(1);crypto.getRandomValues(n);return pool[n[0]%pool.length];};
 const chars=pools.map(pick);
 for(let i=0;i<20;i++)chars.push(pick(all));
 const random=new Uint32Array(chars.length);crypto.getRandomValues(random);
 for(let i=chars.length-1;i>0;i--){const j=random[i]%(i+1);[chars[i],chars[j]]=[chars[j],chars[i]];}
 return chars.join("");
}
async function listAllAuthUsers(authAdmin:any,perPage=1000){
 const users=[];
 for(let page=1;page<=10000;page++){
  const {data,error}=await authAdmin.listUsers({page,perPage});
  if(error)throw error;
  const batch=Array.isArray(data?.users)?data.users:[];
  users.push(...batch);
  if(batch.length<perPage)return users;
 }
 throw new Error("A paginação Auth excedeu o limite de segurança de 10000 páginas.");
}
async function listAllRows(db:any,table:string,columns:string,orderBy="id",pageSize=500){
 const rows=[];
 for(let from=0;from<5000000;from+=pageSize){
  let query=db.from(table).select(columns).order(orderBy,{ascending:true});
  if(orderBy!=="id")query=query.order("id",{ascending:true});
  const {data,error}=await query.range(from,from+pageSize-1);
  if(error)throw error;
  const batch=Array.isArray(data)?data:[];
  rows.push(...batch);
  if(batch.length<pageSize)return rows;
 }
 throw new Error("A paginação da tabela "+table+" excedeu o limite de segurança.");
}

function resolveGeneratedAccountRoster(roster:any){
 if(!roster||!Array.isArray(roster.profs))return null;
 const force=Array.isArray(roster.forcaTrabalho)?roster.forcaTrabalho.filter((t:any)=>t&&t.ativo!==false):[];
 const front=force.filter((t:any)=>t.grupo==="Professores frente ao aluno");
 const direction=force.filter((t:any)=>t.grupo==="Direcção do Colégio");
 const administrative=force.filter((t:any)=>t.grupo==="Pessoal administrativo");
 if(front.length===0)return null;
 const teachers:any[]=[],unscheduledTeachers:any[]=[],linkedIds=new Set<string>();
 for(const item of front){
  const id=str(item.operacionalProfessorId,80);
  if(!id||linkedIds.has(id)||!str(item.nome,160))return null;
  const matches=roster.profs.filter((t:any)=>t&&String(t.id)===id&&(!t.func||t.func==="Professor"));
  if(matches.length!==1)return null;
  const teacher=matches[0];
  if(normalizedPersonName(item.nome)!==normalizedPersonName(teacher.nome))return null;
  linkedIds.add(id);
  if(teacherAssignments(teacher).assignments.length)teachers.push(teacher);
  else unscheduledTeachers.push({...item,grupo:"Pessoal administrativo",categoria:"Professor sem horário",operacionalProfessorId:id,authUserId:teacher.authUserId||"",email:teacher.email||""});
 }
 const staff=[...direction,...administrative,...unscheduledTeachers];
 if(staff.some((t:any)=>!str(t.nome,160)))return null;
 return {teachers,unscheduledTeachers,direction,administrative,staff};
}

function normalizedNamePart(v:string){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z]/g,"");}
function normalizedPersonName(v:string){return str(v,160).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();}
function teacherIdentity(name:string){
 const parts=str(name,160).split(/\s+/).filter(Boolean);
 if(parts.length<2)throw new Error("O professor precisa de pelo menos nome e apelido para gerar as credenciais: "+name);
 const first=normalizedNamePart(parts[0]),last=normalizedNamePart(parts[parts.length-1]);
 if(!first||!last)throw new Error("Não foi possível normalizar o nome: "+name);
 return {first,email:first+last+"@gmail.com",password:first+"12345"};
}
function normalizeTeacherClass(value:any){
 const n=str(value,80).toLowerCase().replace(/[^a-z0-9]/g,"");
 if(n.includes("eja")&&/^1/.test(n))return "EJA1";
 if(n.includes("eja")&&/^2/.test(n))return "EJA2";
 const m=n.match(/[789]/);
 return m?m[0]:"";
}
function canonicalTeacherDisc(value:any){
 const raw=str(value,100),n=normalizedNamePart(raw);
 if(n.includes("port"))return "Língua Portuguesa";
 if(n.includes("ingl"))return "Língua Inglesa";
 if(n.includes("franc"))return "Língua Francesa";
 if(n.includes("mat"))return "Matemática";
 if(n.includes("biolog"))return "Biologia";
 if(n.includes("quim"))return "Química";
 if(n.startsWith("edf")||n==="educacaofisica"||n.includes("fismot"))return "Ed. Física";
 if(n.includes("fis"))return "Física";
 if(n.includes("geo"))return "Geografia";
 if(n.includes("hist"))return "História";
 if(n.includes("laboral"))return "Ed. Laboral";
 if(n.includes("evp")||n.includes("visual"))return "E.V.P";
 if(n.includes("emc")||n.includes("moral")||n.includes("cidadania"))return "E.M.C";
 return raw;
}
function teacherAssignments(t:any){
 const assignments:any[]=[];
 const grid=Array.isArray(t?.hor)?t.hor:[];
 const planned=new Set(arr(t?.ds).map(canonicalTeacherDisc));
 let hasScheduleCell=false;
 for(const line of grid){
  if(!Array.isArray(line))continue;
  for(const cell of line){
   if(typeof cell!=="string"||!cell.trim())continue;
   const parts=cell.split(/\r?\n/),match=str(parts[0],100).match(/^(.+?)\s*-\s*([A-R])\s*$/i);
   if(!match)continue;
   hasScheduleCell=true;
   const fallbackDisc=planned.size===1?[...planned][0]:"";
   const classe=normalizeTeacherClass(match[1]),turma=match[2].toUpperCase(),disciplina=canonicalTeacherDisc(parts[1]||fallbackDisc);
   if(!classe||!disciplina||(planned.size&&!planned.has(disciplina)))continue;
   if(!assignments.some((x:any)=>x.classe===classe&&x.turma===turma&&x.disciplina===disciplina))
    assignments.push({classe,turma,disciplina});
  }
 }
 if(!assignments.length&&!hasScheduleCell){
  const man=t?.man&&typeof t.man==="object"?t.man:{};
  const classe=normalizeTeacherClass(man.classe);
  const turmas=str(man.turma,300).split(/[,;\s]+/).map((x:string)=>x.trim().toUpperCase()).filter((x:string)=>/^[A-R]$/.test(x));
  for(const turma of turmas)for(const d of arr(t.ds).map(canonicalTeacherDisc)){
   if(classe&&d)assignments.push({classe,turma,disciplina:d});
  }
 }
 const classes=arr(assignments.map((x:any)=>x.classe));
 const turmas=arr(assignments.map((x:any)=>x.turma));
 const disciplinas=arr(assignments.map((x:any)=>x.disciplina));
 return {assignments,classes,turmas,disciplinas};
}
async function upsertTeacherProfile(db:any,t:any,id:string,email:string,preserveStatus=false){
 const a=teacherAssignments(t),name=str(t.nome,160);
 const {data:oldProfile,error:oe}=await db.from("profiles").select("*").eq("id",id).maybeSingle();if(oe)throw oe;
 const {data:oldPermission,error:pe0}=await db.from("teacher_permissions").select("*").eq("user_id",id).maybeSingle();if(pe0)throw pe0;
 const {data:oldMirror,error:me0}=await db.from("users").select("*").eq("id",id).maybeSingle();if(me0)throw me0;
 let accountStatus=preserveStatus?(oldProfile?.status||"active"):"active";
 try{
  const {data:p,error:pe}=await db.from("profiles").upsert({id,teacher_id:String(t.id),full_name:name,email,role:"teacher",status:accountStatus,disciplinas:a.disciplinas,updated_at:new Date().toISOString()},{onConflict:"id"}).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();
  if(pe)throw pe;
  const extra={teacherName:name,disciplinas:a.disciplinas,classes:a.classes,turmas:a.turmas,assignments:a.assignments};
  const {error:te}=await db.from("teacher_permissions").upsert({user_id:id,data:extra},{onConflict:"user_id"});if(te)throw te;
  await saveMirror(db,p,extra);
  return {profile:p,extra};
 }catch(error){
  const rollback:any[]=[];
  const restore=async(table:string,key:string,previous:any)=>{
   const result=previous?await db.from(table).upsert(previous,{onConflict:key}):await db.from(table).delete().eq(key,id);
   if(result.error)rollback.push(table+": "+result.error.message);
  };
  await restore("users","id",oldMirror);
  await restore("teacher_permissions","user_id",oldPermission);
  await restore("profiles","id",oldProfile);
  if(rollback.length)throw new Error("Falha na sincronização e na reposição dos dados anteriores: "+rollback.join("; "));
  throw error;
 }
}
async function upsertStaffProfile(db:any,t:any,id:string,email:string,role:string,preserveStatus=false){
 const name=str(t.nome,160);
 const {data:oldProfile,error:oe}=await db.from("profiles").select("*").eq("id",id).maybeSingle();if(oe)throw oe;
 const {data:oldPermission,error:pe0}=await db.from("teacher_permissions").select("*").eq("user_id",id).maybeSingle();if(pe0)throw pe0;
 const {data:oldMirror,error:me}=await db.from("users").select("*").eq("id",id).maybeSingle();if(me)throw me;
 const accountStatus=preserveStatus?(oldProfile?.status||"active"):"active";
 try{
  const {data:p,error:pe}=await db.from("profiles").upsert({id,teacher_id:null,full_name:name,email,role,status:accountStatus,disciplinas:[],updated_at:new Date().toISOString()},{onConflict:"id"}).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();
  if(pe)throw pe;
  const {error:permissionDeleteError}=await db.from("teacher_permissions").delete().eq("user_id",id);if(permissionDeleteError)throw permissionDeleteError;
  await saveMirror(db,p,{staffGroup:str(t.grupo,80),staffCategory:str(t.categoria,120)});
  return p;
 }catch(error){
  const rollback:any[]=[];
  const mirrorResult=oldMirror?await db.from("users").upsert(oldMirror,{onConflict:"id"}):await db.from("users").delete().eq("id",id);
  if(mirrorResult.error)rollback.push("users: "+mirrorResult.error.message);
  const permissionResult=oldPermission?await db.from("teacher_permissions").upsert(oldPermission,{onConflict:"user_id"}):await db.from("teacher_permissions").delete().eq("user_id",id);
  if(permissionResult.error)rollback.push("teacher_permissions: "+permissionResult.error.message);
  const profileResult=oldProfile?await db.from("profiles").upsert(oldProfile,{onConflict:"id"}):await db.from("profiles").delete().eq("id",id);
  if(profileResult.error)rollback.push("profiles: "+profileResult.error.message);
  if(rollback.length)throw new Error("Falha na sincronização e na reposição dos dados anteriores: "+rollback.join("; "));
  throw error;
 }
}
function validatedTeacherEmail(profileEmailValue:any,authEmailValue:any,rosterEmailValue:any){
 const profileEmail=str(profileEmailValue,254).toLowerCase();
 const authEmail=str(authEmailValue,254).toLowerCase();
 const rosterEmail=str(rosterEmailValue,254).toLowerCase();
 if(!profileEmail||!authEmail||authEmail!==profileEmail)
  throw new Error("O e-mail do perfil diverge do e-mail Auth. Sincronização suspensa para evitar inconsistência.");
 if(rosterEmail&&rosterEmail!==profileEmail)
  throw new Error("O e-mail da conta não pode ser alterado pela sincronização da Força de Trabalho. Actualize Auth e perfil pela operação própria de gestão de conta.");
 return profileEmail;
}
async function syncTeacherRoster(db:any,roster:any,allowRemovals=true){
 const liveTeachers=(Array.isArray(roster?.profs)?roster.profs:[]).filter((t:any)=>t&&(!t.func||t.func==="Professor"));
 const liveIds=new Set(liveTeachers.map((t:any)=>String(t.id)));
 // Registos arquivados deixam de ser operacionais, mas não autorizam apagar contas antigas.
 const preservedIds=new Set<string>((Array.isArray(roster?.profs)?roster.profs:[])
  .filter((t:any)=>t&&t.func==="Registo legado (não operacional)").map((t:any)=>String(t.id)));
 for(const row of (Array.isArray(roster?.forcaTrabalho)?roster.forcaTrabalho:[])){
  const legacyId=row?.registoOperacionalAnterior?.id;
  if(legacyId!==undefined&&legacyId!==null)preservedIds.add(String(legacyId));
 }
 let synced=0,removed=0,failed:any[]=[];
 const allProfiles=await listAllRows(db,"profiles","id,teacher_id,role","id",500);
 const linkedProfiles=allProfiles.filter((p:any)=>p.role==="teacher"&&p.teacher_id!==null&&p.teacher_id!==undefined);
 const allAuthUsers=await listAllAuthUsers(db.auth.admin,1000);
 const authById=new Map<string,any>(allAuthUsers.map((user:any):[string,any]=>[String(user.id),user]));
 // A sincronização nunca elimina contas Auth nem perfis automaticamente.
 // Uma ausência no roster pode significar arquivo, licença, mudança de categoria ou legado.
 const candidatesForReview=(linkedProfiles||[]).filter((p:any)=>p.teacher_id&&!liveIds.has(String(p.teacher_id))&&!preservedIds.has(String(p.teacher_id)))
  .map((p:any)=>({teacherId:String(p.teacher_id),userId:String(p.id)}));

 for(const t of liveTeachers){
  if(!t.authUserId)continue;
  try{
   const {data:existing,error:xe}=await db.from("profiles").select("id,role,email,teacher_id,full_name").eq("id",String(t.authUserId)).maybeSingle();if(xe)throw xe;
   const linkedAsTeacher=!!existing&&existing.role==="teacher"&&String(existing.teacher_id||"")===String(t.id);
   const linkedAsUnscheduledAdmin=!!existing&&existing.role==="admin"&&(existing.teacher_id===null||existing.teacher_id===undefined)&&normalizedPersonName(existing.full_name)===normalizedPersonName(t.nome)&&(!str(t.email,254)||String(existing.email||"").trim().toLowerCase()===str(t.email,254).toLowerCase());
   if(!linkedAsTeacher&&!linkedAsUnscheduledAdmin){failed.push({teacher:str(t.nome),error:"O vínculo da conta não corresponde ao identificador operacional. A conta não foi alterada."});continue;}
   const authRecord=authById.get(String(t.authUserId));
   let profileEmail;
   try{profileEmail=validatedTeacherEmail(existing.email,authRecord?.email,t.email);}
   catch(e){failed.push({teacher:str(t.nome),error:e instanceof Error?e.message:"E-mail de conta inconsistente."});continue;}
   if(!teacherAssignments(t).assignments.length){
    await upsertStaffProfile(db,{nome:t.nome,grupo:"Pessoal administrativo",categoria:"Professor sem horário"},String(t.authUserId),profileEmail,"admin",true);
   }else{
    await upsertTeacherProfile(db,t,String(t.authUserId),profileEmail,true);
   }
   synced++;
  }catch(e){failed.push({teacher:str(t.nome),error:e instanceof Error?e.message:"Falha ao sincronizar"});}
 }
 return {synced,removed:0,preservedUnmatched:candidatesForReview.length,candidatesForReview,failed};
}


Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return response(405,{error:"Método não permitido."});
 try{
  const b=await req.json().catch(()=>({})), action=str(b.action,30);
  const {actor,db,isVip}=await requireAdmin(req,action);

  // Enforcement central: não confiar apenas nos botões da interface.
  const controlledOperation = action==="get_teacher_roster" ? "teacher_roster_read"
    : action==="save_teacher_roster" || action==="save_teacher_settings" || action==="restore_milca_teacher_roster" ? "teacher_roster_write"
    : action==="sync_teachers" ? "teacher_sync" : null;
  if(controlledOperation && !isVip){
   const {data:rules,error:rulesError}=await db.from("sge_log_control_rules")
    .select("operation_key,enabled,blocked_until")
    .eq("profile_key","admin_non_vip")
    .in("operation_key",["*",controlledOperation]);
   if(rulesError)throw rulesError;
   const selected=(Array.isArray(rules)?rules:[]).find((r:any)=>r.operation_key===controlledOperation)
    ||(Array.isArray(rules)?rules:[]).find((r:any)=>r.operation_key==="*");
   if(selected&&selected.enabled===false&&(!selected.blocked_until||Date.parse(selected.blocked_until)>Date.now()))
    return response(403,{error:"Esta operação foi temporariamente bloqueada pelo Administrador VIP."});
  }

  if(action==="check_admin_vip")return response(200,{isVip});
  if(action==="get_teacher_roster"){
   const {data:row,error}=await db.from("teachers").select("data,updated_at").eq("id","main").maybeSingle();if(error)throw error;
   return response(200,{roster:row?.data||null,updated_at:row?.updated_at||null});
  }
  if(action==="save_teacher_settings"){
   const incoming=b.settings;
   if(!incoming||typeof incoming!=="object"||Array.isArray(incoming))return response(400,{error:"Definições inválidas."});
   if(!incoming.cfg||typeof incoming.cfg!=="object"||Array.isArray(incoming.cfg))return response(400,{error:"A configuração das definições é inválida."});
   const ano=str(incoming.ano,30);
   if(!ano)return response(400,{error:"O ano lectivo não pode ficar vazio."});
   const cfg=JSON.parse(JSON.stringify(incoming.cfg));
   const {data:old,error:oldError}=await db.from("teachers").select("data,updated_at").eq("id","main").maybeSingle();
   if(oldError)throw oldError;
   let next:any;
   if(old?.data!==null&&old?.data!==undefined){
    if(typeof old.data!=="object"||Array.isArray(old.data))return response(409,{error:"Os dados centrais dos professores têm um formato inválido. As definições não foram alteradas."});
    next=JSON.parse(JSON.stringify(old.data));
   }else next={profs:[]};
   const currentCfg=old?.data?.cfg&&typeof old.data.cfg==="object"&&!Array.isArray(old.data.cfg)?old.data.cfg:{};
   const nextCfg=Object.assign({},currentCfg,cfg);
   if(cfg.col==="Colégio Nº 4016 BLA Raúl David - Catumbela"&&currentCfg.col)nextCfg.col=currentCfg.col;
   const currentYear=str(old?.data?.ano,30);
   const nextYear=ano==="2026/2027"&&currentYear?currentYear:ano;
   next.ano=nextYear;
   next.cfg=nextCfg;
   const updatedAt=new Date().toISOString();
   if(old){
    let updateQuery=db.from("teachers").update({data:next,updated_at:updatedAt}).eq("id","main");
    updateQuery=old.updated_at===null?updateQuery.is("updated_at",null):updateQuery.eq("updated_at",old.updated_at);
    const {data:saved,error:saveError}=await updateQuery.select("updated_at").maybeSingle();
    if(saveError)throw saveError;
    if(!saved)return response(409,{error:"A lista central foi alterada noutro dispositivo enquanto guardava as definições. Actualize a lista e tente novamente. Nenhum dado foi substituído."});
    return response(200,{saved:true,settings_only:true,settings:{ano:next.ano,cfg:next.cfg},updated_at:saved.updated_at||updatedAt});
   }
   const {data:saved,error:saveError}=await db.from("teachers").insert({id:"main",data:next,updated_at:updatedAt}).select("updated_at").maybeSingle();
   if(saveError){if(saveError.code==="23505")return response(409,{error:"Outro dispositivo criou a lista central enquanto guardava as definições. Tente novamente."});throw saveError;}
   if(!saved)throw new Error("O servidor não confirmou a gravação das definições.");
   return response(200,{saved:true,settings_only:true,updated_at:saved.updated_at||updatedAt});
  }
  if(action==="reconcile_deleted_teacher"){
   if(!isVip)return response(403,{error:"Apenas o Administrador VIP pode regularizar referências de professores eliminados."});
   const teacherId=str(b.teacherId,100),expectedUpdatedAt=str(b.expectedUpdatedAt,80);
   if(!teacherId||!expectedUpdatedAt)return response(400,{error:"Identificador do professor ou versão do roster em falta."});
   const {data:old,error:oldError}=await db.from("teachers").select("data,updated_at").eq("id","main").maybeSingle();if(oldError)throw oldError;
   if(!old?.data||!Array.isArray(old.data.profs))throw new Error("A lista central de professores não está disponível.");
   if(!sameTimestamp(old.updated_at,expectedUpdatedAt))return response(409,{error:"A lista central foi alterada noutro dispositivo. Actualize a lista antes de regularizar a referência."});
   if(old.data.profs.some((t:any)=>t&&String(t.id)===teacherId))return response(409,{error:"O identificador ainda pertence a um professor activo. Nada foi alterado."});
   const {data:linked,error:linkedError}=await db.from("profiles").select("id,role,teacher_id").eq("teacher_id",teacherId).maybeSingle();
   if(linkedError)throw linkedError;
   if(linked)return response(409,{error:"Ainda existe uma conta/perfil associado a este identificador. Nada foi alterado."});
   const next=JSON.parse(JSON.stringify(old.data));
   let planificationReferences=0;
   if(Array.isArray(next.planificacaoDocente)){
    next.planificacaoDocente=next.planificacaoDocente.map((item:any)=>{
     if(!item||String(item.professorId)!==teacherId)return item;
     planificationReferences++;
     return {...item,professorId:null,professorNome:"Sem professor",nomeExcel:"Sem professor"};
    });
   }
   if(planificationReferences===0)return response(404,{error:"Não foi encontrada qualquer referência histórica deste professor. Nada foi alterado."});
   const removed=Array.isArray(next.removedTeacherIds)?next.removedTeacherIds:[];
   next.removedTeacherIds=[...new Set([...removed.map((id:any)=>str(id,100)).filter(Boolean),teacherId])];
   if(Array.isArray(next.forcaTrabalho))next.forcaTrabalho=next.forcaTrabalho.filter((r:any)=>!r||String(r.operacionalProfessorId||"")!==teacherId);
   if(next.dtm&&typeof next.dtm==="object"&&!Array.isArray(next.dtm))for(const key of Object.keys(next.dtm))if(String(next.dtm[key])===teacherId)next.dtm[key]=null;
   const updatedAt=new Date().toISOString();
   const {data:saved,error:saveError}=await db.from("teachers").update({data:next,updated_at:updatedAt}).eq("id","main").eq("updated_at",old.updated_at).select("updated_at").maybeSingle();
   if(saveError)throw saveError;
   if(!saved)return response(409,{error:"A lista central foi alterada durante a regularização. Actualize a lista e tente novamente. Nada foi alterado."});
   return response(200,{roster:next,updated_at:saved.updated_at||updatedAt,reconciledTeacherId:teacherId,planificationReferences});
  }
  if(action==="delete_teacher"){
   if(!isVip)return response(403,{error:"Apenas o Administrador VIP pode eliminar professores."});
   const teacherId=str(b.teacherId,100),expectedUpdatedAt=str(b.expectedUpdatedAt,80);
   if(!teacherId||!expectedUpdatedAt)return response(400,{error:"Identificador do professor ou versão do roster em falta."});
   const {data:old,error:oldError}=await db.from("teachers").select("data,updated_at").eq("id","main").maybeSingle();if(oldError)throw oldError;
   if(!old?.data||!Array.isArray(old.data.profs))throw new Error("A lista central de professores não está disponível.");
   if(!sameTimestamp(old.updated_at,expectedUpdatedAt))return response(409,{error:"A lista central foi alterada noutro dispositivo. Actualize a lista antes de eliminar o professor."});
   const matches=old.data.profs.filter((t:any)=>t&&String(t.id)===teacherId&&(!t.func||t.func==="Professor"));
   if(matches.length!==1)return response(404,{error:matches.length?"O identificador do professor não é único.":"Professor não encontrado na lista central."});
   const teacher=matches[0];
   let authUserId=str(teacher.authUserId,80);
   let snapshots:any[]=[];
   if(!authUserId){
    // Recupera o vínculo apenas pelo identificador operacional exacto e único.
    // Não usa nome/e-mail como aproximação e não altera o roster antes de validar Auth.
    const {data:linked,error:linkedError}=await db.from("profiles").select("id,role,teacher_id").eq("teacher_id",teacherId).maybeSingle();
    if(linkedError)throw linkedError;
    if(linked){
     const linkedId=str(linked.id,80);
     if(!linkedId||String(linked.id)!==linkedId||linked.role!=="teacher"||String(linked.teacher_id||"")!==teacherId)
      throw new Error("O perfil encontrado não confirma um vínculo inequívoco com este professor. Nada foi eliminado.");
     authUserId=linkedId;
    }
   }
   if(authUserId){
    const {data:profile,error:profileError}=await db.from("profiles").select("id,role,teacher_id").eq("id",authUserId).maybeSingle();if(profileError)throw profileError;
    if(!profile||String(profile.id)!==authUserId||profile.role!=="teacher"||String(profile.teacher_id||"")!==teacherId)
     throw new Error("O vínculo entre o professor e a conta de acesso não é inequívoco. Nada foi eliminado.");
    const {data:authData,error:authReadError}=await db.auth.admin.getUserById(authUserId);
    if(authReadError||!authData?.user)throw authReadError||new Error("A conta Auth ligada ao professor não foi encontrada. Nada foi eliminado.");
    snapshots=await readAccountSnapshots(db,authUserId);
    if(!snapshots[0]?.row||String(snapshots[0].row.id)!==authUserId||snapshots[0].row.role!=="teacher"||String(snapshots[0].row.teacher_id||"")!==teacherId)
     throw new Error("O perfil de acesso não confirma o vínculo com este professor. Nada foi eliminado.");
   }
   const next=JSON.parse(JSON.stringify(old.data));
   if(authUserId){
    const removed=Array.isArray(next.removedTeacherAccountIds)?next.removedTeacherAccountIds:[];
    next.removedTeacherAccountIds=[...new Set([...removed.map((id:any)=>str(id,80)).filter(Boolean),authUserId])];
   }
   const removedTeachers=Array.isArray(next.removedTeacherIds)?next.removedTeacherIds:[];
   next.removedTeacherIds=[...new Set([...removedTeachers.map((id:any)=>str(id,100)).filter(Boolean),teacherId])];
   const nextTeacher=next.profs.find((t:any)=>t&&String(t.id)===teacherId);
   const schedule=Array.isArray(nextTeacher.hor)?nextTeacher.hor:[];
   const hasSchedule=schedule.some((row:any)=>Array.isArray(row)&&row.some((cell:any)=>String(cell||"").trim()));
   if(hasSchedule){
    if(!Array.isArray(next.hs))next.hs=[];
    next.hs.push({nome:"Sem professor",removedTeacherId:teacherId,disc:Array.isArray(nextTeacher.ds)?nextTeacher.ds.filter(Boolean).join(", "):"",ds:Array.isArray(nextTeacher.ds)?nextTeacher.ds.filter(Boolean):[],hor:schedule,hrs:Array.isArray(nextTeacher.hrs)?nextTeacher.hrs:[]});
   }
   next.profs=next.profs.filter((t:any)=>!t||String(t.id)!==teacherId);
   next.forcaTrabalho=(Array.isArray(next.forcaTrabalho)?next.forcaTrabalho:[]).filter((r:any)=>!r||String(r.operacionalProfessorId||"")!==teacherId);
   if(next.dtm&&typeof next.dtm==="object")for(const key of Object.keys(next.dtm))if(String(next.dtm[key])===teacherId)next.dtm[key]=null;
   const updatedAt=new Date().toISOString();
   const {error:rosterError}=await db.from("teachers").upsert({id:"main",data:next,updated_at:updatedAt},{onConflict:"id"});if(rosterError)throw rosterError;
   if(authUserId){
    try{
     for(const item of [snapshots[1],snapshots[0],snapshots[2]]){
      const result=await db.from(item.table).delete().eq(item.key,authUserId);
      if(result.error)throw result.error;
     }
    }catch(error){
     const rollback=await restoreAccountSnapshots(db,snapshots,authUserId);
     const rosterRollback=await db.from("teachers").upsert({id:"main",data:old.data,updated_at:old.updated_at},{onConflict:"id"});
     if(rollback.length||rosterRollback.error)throw new Error("A eliminação falhou e a reposição ficou incompleta: "+[...rollback,rosterRollback.error?.message||""].filter(Boolean).join("; "));
     throw error;
    }
    const {error:deleteError}=await db.auth.admin.deleteUser(authUserId);
    if(deleteError){
     const {data:verifyData,error:verifyError}=await db.auth.admin.getUserById(authUserId);
     if(verifyData?.user){
      const rollback=await restoreAccountSnapshots(db,snapshots,authUserId);
      const rosterRollback=await db.from("teachers").upsert({id:"main",data:old.data,updated_at:old.updated_at},{onConflict:"id"});
      if(rollback.length||rosterRollback.error)throw new Error("A eliminação Auth falhou e a reposição ficou incompleta: "+[...rollback,rosterRollback.error?.message||""].filter(Boolean).join("; "));
      throw deleteError;
     }
     if(verifyError&&(verifyError.status!==404&&verifyError.code!=="user_not_found")){
      const rollback=await restoreAccountSnapshots(db,snapshots,authUserId);
      const rosterRollback=await db.from("teachers").upsert({id:"main",data:old.data,updated_at:old.updated_at},{onConflict:"id"});
      if(rollback.length||rosterRollback.error)throw new Error("Resultado Auth indeterminado e reposição incompleta: "+[...rollback,rosterRollback.error?.message||""].filter(Boolean).join("; "));
      throw new Error("Não foi possível confirmar a eliminação da conta Auth. O roster e os perfis foram repostos; confirme a conta antes de repetir.");
     }
    }
   }
   return response(200,{deleted:teacherId,accountDeleted:!!authUserId,roster:next,updated_at:updatedAt});
  }
  if(action==="clear_teacher_schedules"){
   if(!isVip)return response(403,{error:"Apenas o Administrador VIP pode limpar todos os horários."});
   const expectedUpdatedAt=str(b.expectedUpdatedAt,80);
   if(!expectedUpdatedAt)return response(400,{error:"Versão do roster em falta."});
   const {data:old,error:oldError}=await db.from("teachers").select("data,updated_at").eq("id","main").maybeSingle();if(oldError)throw oldError;
   if(!old?.data||!Array.isArray(old.data.profs))throw new Error("A lista central de professores não está disponível.");
   if(!sameTimestamp(old.updated_at,expectedUpdatedAt))return response(409,{error:"A lista central foi alterada noutro dispositivo. Actualize a lista antes de limpar os horários."});
   const next=JSON.parse(JSON.stringify(old.data));
   let cleared=0;
   for(const teacher of next.profs){
    if(!teacher||typeof teacher!=="object")continue;
    const had=Array.isArray(teacher.hor)&&teacher.hor.some((row:any)=>Array.isArray(row)&&row.some((cell:any)=>String(cell||"").trim()));
    if(had)cleared++;
    teacher.hor=Array.from({length:6},()=>Array(5).fill(""));
   }
   const orphanCount=Array.isArray(next.hs)?next.hs.length:0;
   next.hs=[];
   const updatedAt=new Date().toISOString();
   const {error:saveError}=await db.from("teachers").upsert({id:"main",data:next,updated_at:updatedAt},{onConflict:"id"});if(saveError)throw saveError;
   return response(200,{roster:next,updated_at:updatedAt,teachersCleared:cleared,orphanSchedulesCleared:orphanCount});
  }
  if(action==="restore_milca_teacher_roster"||action==="save_teacher_roster"){
   const roster=b.roster;
   if(!roster||typeof roster!=="object"||!Array.isArray(roster.profs))return response(400,{error:"Lista de professores inválida."});
   if(roster.profs.length>1000)return response(400,{error:"A lista excede o limite de 1000 registos."});
   const ids=new Set<string>();
   for(const t of roster.profs){
    if(!t||!str(t.id,100)||!str(t.nome,160))return response(400,{error:"Existe um registo de professor sem identificador ou nome."});
    if(ids.has(String(t.id)))return response(400,{error:"Existem identificadores duplicados na lista de professores."});
    ids.add(String(t.id));
   }
   const {data:old,error:oldError}=await db.from("teachers").select("data,updated_at").eq("id","main").maybeSingle();if(oldError)throw oldError;
   if(action==="restore_milca_teacher_roster"){
    if(!isVip)return response(403,{error:"A recuperação inicial da MILCA só pode ser executada pelo Administrador VIP."});
    if(!roster.profs.length)return response(400,{error:"A recuperação da MILCA exige pelo menos um professor."});
    const sourceRows=[...roster.profs,...(Array.isArray(roster.forcaTrabalho)?roster.forcaTrabalho:[])];
    if(sourceRows.some((t:any)=>t&&typeof t==="object"&&!!t.authUserId))return response(400,{error:"A recuperação entre bases não pode transportar identificadores de contas Auth da MILCA."});
    const existing=old?.data&&typeof old.data==="object"&&!Array.isArray(old.data)?old.data:null;
    if(old?.data!==null&&old?.data!==undefined&&!existing)return response(409,{error:"O roster de destino tem um formato inesperado. Nada foi substituído."});
    const hasContent=(value:any)=>Array.isArray(value)?value.length>0:value&&typeof value==="object"?Object.keys(value).length>0:value!==null&&value!==undefined&&String(value).trim()!=="";
    const defaultHours=["7:30/8:15","8:20/9:05","9:10/9:55","10:05/10:50","10:55/11:40","11:45/12:30"];
    const metadata=["forcaTrabalhoMeta","forcaModeloVersion","formacaoAcademicaVersion","planificacaoDocenteAno","planificacaoDocenteMeta","mapasComplementaresMeta"];
    const knownFields=new Set(["ano","ver","lastBackup","cfg","profs","forcaTrabalho","hs","planificacaoDocente","extra","dtm","hr","removedTeacherIds","removedTeacherAccountIds","_cloudUpdatedAt","_localUpdatedAt",...metadata]);
    const unknownData=!!existing&&Object.keys(existing).some(key=>!knownFields.has(key)&&hasContent(existing[key]));
    const destinationHasTeacherData=!!existing&&(
     hasContent(existing.profs)||hasContent(existing.forcaTrabalho)||hasContent(existing.hs)||
     hasContent(existing.planificacaoDocente)||hasContent(existing.extra)||hasContent(existing.dtm)||
     hasContent(existing.removedTeacherIds)||hasContent(existing.removedTeacherAccountIds)||
     (Array.isArray(existing.hr)?JSON.stringify(existing.hr)!==JSON.stringify(defaultHours):hasContent(existing.hr))||
     metadata.some(key=>hasContent(existing[key]))||unknownData
    );
    if(destinationHasTeacherData)return response(409,{error:"A base de destino já contém professores, horários ou atribuições. A recuperação automática foi bloqueada para preservar esses dados."});
    roster.removedTeacherAccountIds=Array.isArray(existing?.removedTeacherAccountIds)?existing.removedTeacherAccountIds:[];
    roster.removedTeacherIds=Array.isArray(existing?.removedTeacherIds)?existing.removedTeacherIds:[];
    const destinationCfg=existing?.cfg&&typeof existing.cfg==="object"&&!Array.isArray(existing.cfg)?JSON.parse(JSON.stringify(existing.cfg)):null;
    const destinationYear=str(existing?.ano,30);
    if(destinationCfg)roster.cfg=Object.assign({},roster.cfg&&typeof roster.cfg==="object"&&!Array.isArray(roster.cfg)?roster.cfg:{},destinationCfg);
    if(destinationYear)roster.ano=destinationYear;
    const updatedAt=new Date().toISOString();
    if(old){
     let updateQuery=db.from("teachers").update({data:roster,updated_at:updatedAt}).eq("id","main");
     updateQuery=old.updated_at===null?updateQuery.is("updated_at",null):updateQuery.eq("updated_at",old.updated_at);
     const {data:saved,error:saveError}=await updateQuery.select("updated_at").maybeSingle();
     if(saveError)throw saveError;
     if(!saved)return response(409,{error:"O roster de destino foi alterado durante a recuperação. Nenhum dado foi substituído."});
    }else{
     const {data:saved,error:saveError}=await db.from("teachers").insert({id:"main",data:roster,updated_at:updatedAt}).select("updated_at").single();
     if(saveError){if(saveError.code==="23505")return response(409,{error:"Outro dispositivo criou o roster de destino durante a recuperação. Nenhum dado foi substituído."});throw saveError;}
     if(!saved)throw new Error("O servidor não confirmou a criação do roster recuperado.");
    }
    return response(200,{saved:true,restoredFromMilca:true,updated_at:updatedAt,teachers:roster.profs.length,synced:0,removed:0,preservedUnmatched:0,failed:[]});
   }
   if(old?.data?.profs?.length&&!roster.profs.length&&!b.confirm_empty)return response(409,{error:"A lista recebida está vazia e a lista central contém professores. Confirme explicitamente a sincronização vazia para evitar apagar toda a equipa."});
   // Os tombstones são exclusivamente geridos pelo servidor; nunca confiar nos enviados pelo browser.
   const removedAccountIds=new Set((Array.isArray(old?.data?.removedTeacherAccountIds)?old.data.removedTeacherAccountIds:[]).map((id:any)=>str(id,80)).filter(Boolean));
   const removedTeacherIds=new Set((Array.isArray(old?.data?.removedTeacherIds)?old.data.removedTeacherIds:[]).map((id:any)=>str(id,100)).filter(Boolean));
   roster.removedTeacherAccountIds=[...removedAccountIds];
   roster.removedTeacherIds=[...removedTeacherIds];
   if(removedTeacherIds.size||removedAccountIds.size){
    roster.profs=roster.profs.filter((t:any)=>!removedTeacherIds.has(String(t.id))&&!removedAccountIds.has(String(t.authUserId||"")));
    if(Array.isArray(roster.forcaTrabalho))roster.forcaTrabalho=roster.forcaTrabalho.filter((r:any)=>!removedTeacherIds.has(String(r.operacionalProfessorId||"")));
    if(roster.dtm&&typeof roster.dtm==="object"&&!Array.isArray(roster.dtm))for(const key of Object.keys(roster.dtm))if(removedTeacherIds.has(String(roster.dtm[key])))roster.dtm[key]=null;
    const preserved=(Array.isArray(old?.data?.hs)?old.data.hs:[]).filter((h:any)=>h&&removedTeacherIds.has(String(h.removedTeacherId||"")));
    if(preserved.length){
     const incoming=Array.isArray(roster.hs)?roster.hs:[];
     const keys=new Set(incoming.map((h:any)=>JSON.stringify([h?.removedTeacherId||"",h?.disc||"",h?.ds||[],h?.hor||[],h?.hrs||[]])));
     preserved.forEach((h:any)=>{const key=JSON.stringify([h.removedTeacherId||"",h.disc||"",h.ds||[],h.hor||[],h.hrs||[]]);if(!keys.has(key)){keys.add(key);incoming.push(h);}});
     roster.hs=incoming;
    }
   }
   const previousRows=Array.isArray(old?.data?.profs)?old.data.profs.filter((t:any)=>t&&(!t.func||t.func==="Professor")):[];
   const incomingRows=roster.profs.filter((t:any)=>t&&(!t.func||t.func==="Professor"));
   assertRosterAccountEmailsStable(previousRows,incomingRows);
   if(!isVip)assertNonVipRosterIntegrity(previousRows,incomingRows);
   const updatedAt=new Date().toISOString();
   const {error:saveError}=await db.from("teachers").upsert({id:"main",data:roster,updated_at:updatedAt},{onConflict:"id"});if(saveError)throw saveError;
   try{
    const result=await syncTeacherRoster(db,roster,false);
    return response(result.failed.length?207:200,{saved:true,updated_at:updatedAt,teachers:roster.profs.length,...result});
   }catch(syncError){
    const rollback=old
     ?await db.from("teachers").upsert({id:"main",data:old.data,updated_at:old.updated_at},{onConflict:"id"})
     :await db.from("teachers").delete().eq("id","main");
    if(rollback.error)throw new Error("A sincronização falhou e não foi possível repor o roster anterior: "+rollback.error.message);
    throw syncError;
   }
  }
  if(action==="sync_teachers"){
   const {data:row,error}=await db.from("teachers").select("data").eq("id","main").maybeSingle();if(error)throw error;
   if(!row?.data||!Array.isArray(row.data.profs))return response(404,{error:"Ainda não existe uma lista partilhada de professores."});
   const result=await syncTeacherRoster(db,row.data,false);
   return response(result.failed.length?207:200,result);
  }
  if(action==="reconcile_generated_accounts"){
   const {data:rosterRow,error:rosterError}=await db.from("teachers").select("data").eq("id","main").maybeSingle();if(rosterError)throw rosterError;
   const roster=rosterRow?.data;if(!roster||!Array.isArray(roster.profs))throw new Error("A lista da Força de Trabalho não está disponível.");
   const allTeacherRows=roster.profs.filter((t:any)=>t&&(!t.func||t.func==="Professor"));
   const teacherRows=allTeacherRows.filter((t:any)=>teacherAssignments(t).assignments.length>0);
   const unscheduledTeacherRows=allTeacherRows.filter((t:any)=>teacherAssignments(t).assignments.length===0);
   const staffRows=[...(Array.isArray(roster.forcaTrabalho)?roster.forcaTrabalho:[]),...unscheduledTeacherRows.map((t:any)=>({nome:t.nome,grupo:"Pessoal administrativo",categoria:"Professor sem horário",operacionalProfessorId:String(t.id),authUserId:t.authUserId||"",email:t.email||""}))];
   const profiles=await listAllRows(db,"profiles","id,role,status","created_at",500);
   const profileById=new Map<string,any>(profiles.map((p:any):[string,any]=>[String(p.id),p]));
   const authUsers=await listAllAuthUsers(db.auth.admin,1000);
   let reconciledTeachers=0,reconciledStaff=0,skipped=0;
   const failed:any[]=[];
   const accountChanges:any[]=[];
   for(const authUser of authUsers){
    const meta=authUser.user_metadata||{};
    if(String(meta.sge_password_setup_required)!=="true")continue;
    const profile=profileById.get(String(authUser.id));
    if(!profile||profile.role!=="pending"||profile.status!=="pending"){skipped++;continue;}
    const name=str(meta.full_name||"",160),email=str(authUser.email,254).toLowerCase();
    try{
     if(meta.sge_teacher_id!==undefined&&meta.sge_teacher_id!==null&&String(meta.sge_teacher_id)!==""){
      const scheduledMatches=teacherRows.filter((t:any)=>String(t.id)===String(meta.sge_teacher_id));
      const unscheduledMatches=unscheduledTeacherRows.filter((t:any)=>String(t.id)===String(meta.sge_teacher_id));
      if(scheduledMatches.length+unscheduledMatches.length!==1)throw new Error("Não existe correspondência única na lista operacional para o identificador "+String(meta.sge_teacher_id)+".");
      const accountId=String(authUser.id),snapshots=await readAccountSnapshots(db,accountId);
      if(scheduledMatches.length){
       const teacher=scheduledMatches[0],expected=str(teacher.email||teacherIdentity(str(teacher.nome,160)).email,254).toLowerCase();
       if(normalizedPersonName(teacher.nome)!==normalizedPersonName(name)||email!==expected)throw new Error("Nome ou e-mail não corresponde inequivocamente ao registo do professor.");
       await upsertTeacherProfile(db,teacher,accountId,email,false);
       teacher.authUserId=accountId;teacher.email=email;reconciledTeachers++;
      }else{
       const teacher=unscheduledMatches[0],expected=str(teacher.email||teacherIdentity(str(teacher.nome,160)).email,254).toLowerCase();
       if(normalizedPersonName(teacher.nome)!==normalizedPersonName(name)||email!==expected)throw new Error("Nome ou e-mail não corresponde inequivocamente ao registo do funcionário sem horário.");
       await upsertStaffProfile(db,{nome:teacher.nome,grupo:"Pessoal administrativo",categoria:"Professor sem horário"},accountId,email,"admin",false);
       teacher.authUserId=accountId;teacher.email=email;reconciledStaff++;
      }
      accountChanges.push({id:accountId,snapshots,createdAuth:false});
     }else if(meta.sge_staff_group){
      const matches=staffRows.filter((t:any)=>String(t.grupo||"")===String(meta.sge_staff_group)&&String(t.categoria||"")===String(meta.sge_staff_category||"")&&normalizedPersonName(t.nome)===normalizedPersonName(name));
      if(matches.length!==1)throw new Error("Não existe correspondência única na lista da Direcção/pessoal administrativo.");
      const staff=matches[0],expected=str(staff.email||teacherIdentity(str(staff.nome,160)).email,254).toLowerCase();
      if(email!==expected)throw new Error("O e-mail Auth não corresponde ao registo do funcionário.");
      const role=staff.grupo==="Direcção do Colégio"?"director":"admin";
      const accountId=String(authUser.id),snapshots=await readAccountSnapshots(db,accountId);
      await upsertStaffProfile(db,staff,accountId,email,role,false);
      accountChanges.push({id:accountId,snapshots,createdAuth:false});
      staff.authUserId=accountId;staff.email=email;reconciledStaff++;
     }else{skipped++;}
    }catch(error){failed.push({name:name||email,email,reason:error instanceof Error?error.message:"Falha na reconciliação."});}
   }
   if(reconciledTeachers||reconciledStaff){
    let saveError:any=null;
    try{
     const result=await db.from("teachers").upsert({id:"main",data:roster,updated_at:new Date().toISOString()},{onConflict:"id"});
     saveError=result.error;
    }catch(error){saveError=error;}
    if(saveError){
     const rollbackFailures=await rollbackGeneratedAccountChanges(db,accountChanges,db.auth.admin);
     if(rollbackFailures.length)return response(500,{error:"Não foi possível guardar os vínculos no roster e a reposição dos perfis ficou incompleta.",rollbackFailures});
     return response(500,{error:"Não foi possível guardar os vínculos no roster. Os perfis foram repostos: "+(saveError instanceof Error?saveError.message:String(saveError))});
    }
   }
   return response(failed.length?207:200,{reconciledTeachers,reconciledStaff,reconciled:reconciledTeachers+reconciledStaff,skipped,failed,firstAccessRequired:true,passwordsChanged:false});
  }
  function resolveGeneratedAccountRosterForDeletion(roster:any){
 if(!roster||!Array.isArray(roster.profs))return null;
 const force=Array.isArray(roster.forcaTrabalho)?roster.forcaTrabalho.filter((t:any)=>t&&t.ativo!==false):[];
 const front=force.filter((t:any)=>t.grupo==="Professores frente ao aluno");
 const direction=force.filter((t:any)=>t.grupo==="Direcção do Colégio");
 const administrative=force.filter((t:any)=>t.grupo==="Pessoal administrativo");
 if(front.length===0)return null;
 const failures:any[]=[],teachers:any[]=[],unscheduledTeachers:any[]=[];
 const idCounts=new Map<string,number>();
 for(const item of front){
  const id=str(item.operacionalProfessorId,80);
  if(id)idCounts.set(id,(idCounts.get(id)||0)+1);
 }
 const reportedDuplicateIds=new Set<string>();
 for(const item of front){
  const id=str(item.operacionalProfessorId,80),name=str(item.nome,160);
  if(!id||!name){
   failures.push({name:name||"Professor sem identificação",reason:"Registo da Força de Trabalho sem identificador ou nome válido. Nenhuma conta foi alterada."});
   continue;
  }
  if((idCounts.get(id)||0)>1){
   if(!reportedDuplicateIds.has(id)){
    failures.push({name,reason:"Existem vários registos da Força de Trabalho para o mesmo identificador de professor. As contas correspondentes foram preservadas por segurança."});
    reportedDuplicateIds.add(id);
   }
   continue;
  }
  const matches=roster.profs.filter((t:any)=>t&&String(t.id)===id&&(!t.func||t.func==="Professor"));
  if(matches.length!==1){
   failures.push({name,reason:matches.length?"Existem vários registos de professor com o mesmo identificador. A conta foi preservada por segurança.":"O professor não foi encontrado na lista de professores. A conta foi preservada por segurança."});
   continue;
  }
  const teacher=matches[0];
  if(normalizedPersonName(item.nome)!==normalizedPersonName(teacher.nome)){
   failures.push({name,reason:"O nome da Força de Trabalho não corresponde ao registo do professor. A conta foi preservada por segurança."});
   continue;
  }
  if(teacherAssignments(teacher).assignments.length)teachers.push(teacher);
  else unscheduledTeachers.push({...item,grupo:"Pessoal administrativo",categoria:"Professor sem horário",operacionalProfessorId:id,authUserId:teacher.authUserId||"",email:teacher.email||""});
 }
 const staff=[...direction,...administrative,...unscheduledTeachers];
 const validStaff:any[]=[];
 for(const item of staff){
  if(!str(item.nome,160)){
   failures.push({name:"Funcionário sem nome",reason:"Registo da Força de Trabalho sem nome válido. Nenhuma conta foi alterada."});
   continue;
  }
  validStaff.push(item);
 }
 return {teachers,unscheduledTeachers,direction,administrative,staff:validStaff,failures};
}

if(action==="delete_generated_accounts"){
   if(!isVip)return response(403,{error:"Apenas o Administrador VIP pode eliminar contas de professores e funcionários."});
   const {data:row,error:rosterError}=await db.from("teachers").select("data").eq("id","main").maybeSingle();
   if(rosterError)throw rosterError;
   const roster=row?.data;
   const resolved=resolveGeneratedAccountRosterForDeletion(roster);
   if(!resolved)return response(400,{error:"A Força de Trabalho não contém uma lista válida de professores. Actualize os vínculos antes de eliminar contas. Nenhuma conta foi eliminada."});
   const candidates:any[]=[],failed:any[]=[...(resolved.failures||[])];
   for(const teacher of resolved.teachers){
    const teacherId=str(teacher.id,80),name=str(teacher.nome,160);
    if(!teacherId||!name){
     failed.push({name:name||"Professor sem identificação",reason:"Registo da Força de Trabalho sem identificador ou nome válido. Nenhuma conta foi alterada."});
     continue;
    }
    candidates.push({kind:"teacher",name,expectedRole:"teacher",teacherId});
   }
   const staffKeyCounts=new Map<string,number>();
   for(const staff of resolved.staff){
    const name=str(staff.nome,160);
    const expectedRole=staff.grupo==="Direcção do Colégio"?"director":"admin";
    const key=expectedRole+"|"+normalizedPersonName(name);
    staffKeyCounts.set(key,(staffKeyCounts.get(key)||0)+1);
   }
   const reportedDuplicateStaff=new Set<string>();
   for(const staff of resolved.staff){
    const name=str(staff.nome,160);
    const expectedRole=staff.grupo==="Direcção do Colégio"?"director":"admin";
    const key=expectedRole+"|"+normalizedPersonName(name);
    if(!name){
     failed.push({name:"Funcionário sem nome",reason:"Registo da Força de Trabalho sem nome válido. Nenhuma conta foi alterada."});
     continue;
    }
    if((staffKeyCounts.get(key)||0)>1){
     if(!reportedDuplicateStaff.has(key)){
      failed.push({name,reason:"Existem registos operacionais duplicados para este funcionário. As contas correspondentes foram preservadas por segurança."});
      reportedDuplicateStaff.add(key);
     }
     continue;
    }
    candidates.push({kind:"staff",name,expectedRole,teacherId:str(staff.operacionalProfessorId,80)});
   }
   const {data:profiles,error:profilesError}=await db.from("profiles").select("id,email,role,teacher_id,full_name,status").in("role",["teacher","director","admin"]);
   if(profilesError)throw profilesError;
   const matched:any[]=[],claimedIds=new Set<string>();
   let skipped=0;
   for(const candidate of candidates){
    const matches=(Array.isArray(profiles)?profiles:[]).filter((profile:any)=>candidate.kind==="teacher"
     ?profile.role==="teacher"&&String(profile.teacher_id||"")===candidate.teacherId
     :normalizedPersonName(profile.full_name)===normalizedPersonName(candidate.name)&&(
      profile.role===candidate.expectedRole&&(profile.teacher_id===null||profile.teacher_id===undefined)||
      candidate.expectedRole==="admin"&&!!candidate.teacherId&&profile.role==="teacher"&&String(profile.teacher_id||"")===candidate.teacherId));
    if(matches.length>1){
     failed.push({name:candidate.name,reason:"Foi encontrada mais de uma conta para este registo da Força de Trabalho. Nenhuma destas contas foi alterada."});
     continue;
    }
    if(!matches.length){skipped++;continue;}
    const profile=matches[0],id=String(profile.id||"");
    if(!id||claimedIds.has(id)){
     failed.push({id:id||undefined,name:candidate.name,reason:"Esta conta está associada a mais de um registo operacional. Nenhuma conta ambígua foi alterada."});
     continue;
    }
    claimedIds.add(id);
    matched.push({candidate,profile});
   }
   const authUsers=await listAllAuthUsers(db.auth.admin,1000);
   const authById=new Map<string,any>(authUsers.map((user:any):[string,any]=>[String(user.id),user]));
   let deletedTeachers=0,deletedStaff=0;
   for(const item of matched){
    const candidate=item.candidate,profile=item.profile,id=String(profile.id);
    try{
     const authUser=authById.get(id);
     if(!authUser){skipped++;continue;}
     if(id===String(actor.id)||isActiveVipProfile(profile,id,authUser.email)){skipped++;continue;}
     const roleMatches=profile.role===candidate.expectedRole||
      candidate.kind==="staff"&&candidate.expectedRole==="admin"&&!!candidate.teacherId&&profile.role==="teacher";
     const teacherMatches=candidate.kind==="teacher"||candidate.teacherId
      ?String(profile.teacher_id||"")===candidate.teacherId
      :profile.teacher_id===null||profile.teacher_id===undefined;
     const staffNameMatches=candidate.kind!=="staff"||normalizedPersonName(profile.full_name)===normalizedPersonName(candidate.name);
     const emailMatches=str(profile.email,254).toLowerCase()===str(authUser.email,254).toLowerCase();
     if(!roleMatches||!teacherMatches||!staffNameMatches||!emailMatches){skipped++;continue;}
     const snapshots=await readAccountSnapshots(db,id);
     try{
      for(const snapshot of [snapshots[1],snapshots[0],snapshots[2]]){
       const result=await db.from(snapshot.table).delete().eq(snapshot.key,id);
       if(result.error)throw result.error;
      }
     }catch(error){
      const rollback=await restoreAccountSnapshots(db,snapshots,id);
      if(rollback.length)throw new Error("Falha ao remover os registos e reposição incompleta: "+rollback.join("; "));
      throw error;
     }
     const {error:deleteError}=await db.auth.admin.deleteUser(id);
     if(deleteError){
      const {data:verifyData,error:verifyError}=await db.auth.admin.getUserById(id);
      if(verifyData?.user){
       const rollback=await restoreAccountSnapshots(db,snapshots,id);
       if(rollback.length)throw new Error("A eliminação Auth falhou e a reposição dos registos também falhou: "+rollback.join("; "));
       throw deleteError;
      }
      if(verifyError&&(verifyError.status!==404&&verifyError.code!=="user_not_found")){
       throw new Error("Resultado da eliminação Auth indeterminado; os registos foram removidos. Verifique esta conta antes de repetir: "+verifyError.message);
      }
     }
     if(candidate.kind==="teacher")deletedTeachers++;else deletedStaff++;
    }catch(error){
     failed.push({id,name:candidate.name,reason:error instanceof Error?error.message:"Falha ao eliminar a conta."});
    }
   }
   return response(200,{deleted:deletedTeachers+deletedStaff,deletedTeachers,deletedStaff,skipped,failed});
  }
  if(action==="generate_teacher_accounts"){
   const {data:row,error:re}=await db.from("teachers").select("data").eq("id","main").maybeSingle();if(re)throw re;
   if(!row?.data||!Array.isArray(row.data.profs))return response(400,{error:"A lista da Força de Trabalho ainda não foi sincronizada. Abra primeiro «Gerir Professores»."});
   const roster=row.data,accountRoster=resolveGeneratedAccountRoster(roster);
   if(!accountRoster)return response(400,{error:"Mapa incompleto ou inconsistente. Verifique os registos activos da Força de Trabalho, as ligações dos professores frente ao aluno aos perfis operacionais e os nomes dos funcionários. Não foram criadas contas."});
   const {teachers,staff}=accountRoster;
   const allAuthUsers=await listAllAuthUsers(db.auth.admin,1000);
   const authByEmail=new Map(allAuthUsers.map((u:any)=>[String(u.email||"").toLowerCase(),u]));
   const credentials:any[]=[],skipped:any[]=[],conflicts:any[]=[],accountChanges:any[]=[];
   for(const t of teachers){
    const name=str(t.nome,160),teacherId=String(t.id);
    try{
     const identity=teacherIdentity(name),email=str(t.email||identity.email,254).toLowerCase();
     let authUserId=str(t.authUserId,80),authUser:any=authUserId?allAuthUsers.find((u:any)=>u.id===authUserId):null;if(!authUser)authUser=authByEmail.get(email)||null;
     if(authUser){
      const {data:profile,error:pe}=await db.from("profiles").select("id,role,teacher_id,email,full_name").eq("id",authUser.id).maybeSingle();if(pe)throw pe;
      const profileMatches=!!profile&&profile.id===authUser.id&&profile.role==="teacher"&&String(profile.teacher_id||"")===teacherId&&normalizedPersonName(profile.full_name)===normalizedPersonName(name)&&String(profile.email||"").trim().toLowerCase()===email&&String(authUser.email||"").trim().toLowerCase()===email;
      if(!profileMatches){conflicts.push({name,email,reason:"A conta existente não tem perfil, nome, e-mail ou vínculo de professor inequivocamente correspondente. Não foi reutilizada nem alterada."});continue;}
      authUserId=authUser.id;
      const snapshots=await readAccountSnapshots(db,authUserId);
      await upsertTeacherProfile(db,t,authUserId,email,true);
      accountChanges.push({id:authUserId,snapshots,createdAuth:false});
      t.authUserId=authUserId;t.email=email;skipped.push({name,email,role:"teacher",reason:"A conta já existia; a palavra-passe não foi alterada."});continue;
     }
     const {data:created,error:ce}=await db.auth.admin.createUser({email,password:identity.password,email_confirm:true,user_metadata:{full_name:name,sge_teacher_id:teacherId,sge_password_setup_required:true}});
     if(ce||!created.user)throw ce||new Error("O Supabase Auth não devolveu o utilizador criado.");authUserId=created.user.id;
     let snapshots:any[]=[];
     try{snapshots=await readAccountSnapshots(db,authUserId);await upsertTeacherProfile(db,t,authUserId,email);}
     catch(e){const cleanup=await db.auth.admin.deleteUser(authUserId);if(cleanup.error)throw new Error("Falha ao criar o perfil e não foi possível reverter a conta Auth criada: "+cleanup.error.message);throw e;}
     accountChanges.push({id:authUserId,snapshots,createdAuth:true});
     t.authUserId=authUserId;t.email=email;t.accountCreatedAt=new Date().toISOString();credentials.push({name,email,password:identity.password,teacherId,role:"teacher",cargo:"Professor"});authByEmail.set(email,created.user);
    }catch(e){conflicts.push({name,error:e instanceof Error?e.message:"Falha ao criar conta"});}
   }
   for(const t of staff){
    const name=str(t.nome,160),role=t.grupo==="Direcção do Colégio"?"director":"admin",cargo=labels[role];
    try{
     const identity=teacherIdentity(name),email=str(t.email||identity.email,254).toLowerCase();
     let authUserId=str(t.authUserId,80),authUser:any=authUserId?allAuthUsers.find((u:any)=>u.id===authUserId):null;if(!authUser)authUser=authByEmail.get(email)||null;
     if(authUser){
      const {data:profile,error:pe}=await db.from("profiles").select("id,role,teacher_id,full_name,email").eq("id",authUser.id).maybeSingle();if(pe)throw pe;
      const linkedUnscheduledTeacher=!!t.operacionalProfessorId&&profile?.role==="teacher"&&String(profile.teacher_id||"")===String(t.operacionalProfessorId);
      const profileMatches=!!profile&&profile.id===authUser.id&&(profile.role===role&&profile.teacher_id==null||role==="admin"&&linkedUnscheduledTeacher)&&normalizedPersonName(profile.full_name)===normalizedPersonName(name)&&String(profile.email||"").trim().toLowerCase()===email&&String(authUser.email||"").trim().toLowerCase()===email;
      if(!profileMatches){conflicts.push({name,email,reason:"A conta existente não tem perfil, nome, e-mail ou vínculo de funcionário inequivocamente correspondente. Não foi reutilizada nem alterada."});continue;}
      authUserId=authUser.id;
      const snapshots=await readAccountSnapshots(db,authUserId);
      await upsertStaffProfile(db,t,authUserId,email,role,true);
      accountChanges.push({id:authUserId,snapshots,createdAuth:false});
      t.authUserId=authUserId;t.email=email;
      if(t.operacionalProfessorId){
       const sourceTeacher=roster.profs.find((teacher:any)=>teacher&&String(teacher.id)===String(t.operacionalProfessorId));
       if(!sourceTeacher)throw new Error("O registo original do professor sem horário deixou de existir.");
       sourceTeacher.authUserId=authUserId;sourceTeacher.email=email;
      }
      skipped.push({name,email,role,cargo,reason:"A conta já existia; a palavra-passe não foi alterada."});continue;
     }
     const {data:created,error:ce}=await db.auth.admin.createUser({email,password:identity.password,email_confirm:true,user_metadata:{full_name:name,sge_staff_group:t.grupo,sge_staff_category:t.categoria,sge_password_setup_required:true}});
     if(ce||!created.user)throw ce||new Error("O Supabase Auth não devolveu o utilizador criado.");authUserId=created.user.id;
     let snapshots:any[]=[];
     try{snapshots=await readAccountSnapshots(db,authUserId);await upsertStaffProfile(db,t,authUserId,email,role);}
     catch(e){const cleanup=await db.auth.admin.deleteUser(authUserId);if(cleanup.error)throw new Error("Falha ao criar o perfil e não foi possível reverter a conta Auth criada: "+cleanup.error.message);throw e;}
     accountChanges.push({id:authUserId,snapshots,createdAuth:true});
     t.authUserId=authUserId;t.email=email;t.accountCreatedAt=new Date().toISOString();
     if(t.operacionalProfessorId){
      const sourceTeacher=roster.profs.find((teacher:any)=>teacher&&String(teacher.id)===String(t.operacionalProfessorId));
      if(!sourceTeacher)throw new Error("O registo original do professor sem horário deixou de existir.");
      sourceTeacher.authUserId=authUserId;sourceTeacher.email=email;
     }
     credentials.push({name,email,password:identity.password,teacherId:"",role,cargo,grupo:t.grupo});authByEmail.set(email,created.user);
    }catch(e){conflicts.push({name,error:e instanceof Error?e.message:"Falha ao criar conta de funcionário"});}
   }
   let saveError:any=null;
   try{
    const result=await db.from("teachers").upsert({id:"main",data:roster,updated_at:new Date().toISOString()},{onConflict:"id"});
    saveError=result.error;
   }catch(error){saveError=error;}
   if(saveError){
    const rollbackFailures=await rollbackGeneratedAccountChanges(db,accountChanges,db.auth.admin);
    if(rollbackFailures.length)return response(500,{error:"Não foi possível guardar o roster e a reposição das contas/perfis ficou incompleta.",rollbackFailures});
    return response(500,{created:0,createdTeachers:0,createdStaff:0,alreadyExisted:0,failed:conflicts.length,credentials:[],skipped:[],conflicts,rosterSaved:false,rosterSaveError:saveError instanceof Error?saveError.message:String(saveError),message:"As alterações aos perfis foram repostas e as contas Auth novas foram removidas. Actualize a lista e execute novamente."});
   }
   return response(200,{created:credentials.length,createdTeachers:credentials.filter((x:any)=>x.role==="teacher").length,createdStaff:credentials.filter((x:any)=>x.role!=="teacher").length,alreadyExisted:skipped.length,failed:conflicts.length,credentials,skipped,conflicts,rosterSaved:true});
  }
  if(action==="list"){
   const profiles=await listAllRows(db,"profiles","id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at","created_at",500);
   const ids=profiles.map((p:any)=>p.id);
   const permissions:any[]=[];
   for(let i=0;i<ids.length;i+=500){
    const {data:batch,error:pe}=await db.from("teacher_permissions").select("user_id,data").in("user_id",ids.slice(i,i+500));if(pe)throw pe;
    permissions.push(...(batch||[]));
   }
   const pmap=new Map(permissions.map((x:any)=>[x.user_id,x.data||{}]));
   const allAuthUsers=await listAllAuthUsers(db.auth.admin,1000);
   const amap=new Map(allAuthUsers.map((x:any)=>[x.id,x]));
   const profileIds=new Set(profiles.map((p:any)=>String(p.id)));
   const orphanAuthAccounts=allAuthUsers.filter((a:any)=>!profileIds.has(String(a.id))).map((a:any)=>({id:a.id,email:a.email||"",createdAt:a.created_at||null,lastSignInAt:a.last_sign_in_at||null,invitedAt:a.invited_at||null}));
   const users=profiles.map((p:any)=>{const x:any=pmap.get(p.id)||{},a:any=amap.get(p.id)||{};return {...mirror(p,x),profileRole:p.role,status:p.status,permissions:p.permissions||{},authAccountMissing:!a.id,lastSignInAt:(a.user_metadata&&a.user_metadata.sge_password_setup_required)?null:(a.last_sign_in_at||null),firstAccessPending:!!(a.user_metadata&&a.user_metadata.sge_password_setup_required),invitedAt:a.invited_at||null,emailConfirmedAt:a.email_confirmed_at||null};});
   return response(200,{users,actorId:actor.id,orphanAuthAccounts});
  }
  if(action==="create_user"){
   const name=str(b.full_name),email=str(b.email,254).toLowerCase(),role=str(b.role,60),status=str(b.status||"active",30);
   const disc=arr(b.disciplinas),classes=arr(b.classes),turmas=arr(b.turmas);
   if(name.length<3||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return response(400,{error:"Indique nome completo e e-mail válido."});
   if(!roles.has(role))return response(400,{error:"Cargo inválido."});
   if(!["pending","active","blocked"].includes(status))return response(400,{error:"Estado inválido."});
   const temporaryPassword=makeTemporaryPassword();
   const {data:created,error:createError}=await db.auth.admin.createUser({
    email,password:temporaryPassword,email_confirm:true,
    user_metadata:{full_name:name,sge_password_setup_required:true,sge_created_by_admin:true}
   });
   if(createError||!created?.user)throw createError||new Error("O Supabase Auth não devolveu a conta criada.");
   const id=String(created.user.id);
   try{
    const {data:p,error:profileError}=await db.from("profiles").upsert({
     id,teacher_id:null,full_name:name,email,role,status,
     disciplinas:role==="teacher"?disc:[],permissions:{},updated_at:new Date().toISOString()
    },{onConflict:"id"}).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();
    if(profileError)throw profileError;
    const extra:any=role==="teacher"?{disciplinas:disc,classes,turmas,assignments:[]}:{};
    if(role==="teacher"){
     const {error:permissionError}=await db.from("teacher_permissions").upsert({user_id:id,data:extra},{onConflict:"user_id"});
     if(permissionError)throw permissionError;
    }
    await saveMirror(db,p,extra);
    if(status==="blocked"){
     const {error:banError}=await db.auth.admin.updateUserById(id,{ban_duration:"876000h"});
     if(banError)throw banError;
    }
    return response(200,{created:true,user:{...mirror(p,extra),profileRole:role,status,classes:extra.classes||[],turmas:extra.turmas||[]},temporaryPassword,emailConfirmed:true,emailSent:false});
   }catch(error){
    const cleanupErrors:string[]=[];
    for(const [table,key] of [["users","id"],["teacher_permissions","user_id"],["profiles","id"]] as string[][]){
     const cleanup=await db.from(table).delete().eq(key,id);if(cleanup.error)cleanupErrors.push(table+": "+cleanup.error.message);
    }
    const authCleanup=await db.auth.admin.deleteUser(id);if(authCleanup.error)cleanupErrors.push("auth: "+authCleanup.error.message);
    if(cleanupErrors.length)throw new Error("A criação do perfil falhou e a limpeza ficou incompleta: "+cleanupErrors.join("; "));
    throw error;
   }
  }
  if(action==="invite"){
   const name=str(b.full_name),email=str(b.email,254).toLowerCase(),role=str(b.role,60),disc=arr(b.disciplinas),classes=arr(b.classes),turmas=arr(b.turmas);
   if(name.length<3||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return response(400,{error:"Indique nome completo e e-mail válido."});
   if(!roles.has(role))return response(400,{error:"Cargo inválido."});
   const {data:inv,error:ie}=await db.auth.admin.inviteUserByEmail(email,{data:{full_name:name,sge_password_setup_required:true},redirectTo:"https://sge152515unificado.netlify.app/"});if(ie||!inv.user)throw ie||new Error("Não foi possível enviar o convite.");
   try{
    const {data:p,error:pe}=await db.from("profiles").upsert({id:inv.user.id,teacher_id:null,full_name:name,email,role,status:"pending",disciplinas:role==="teacher"?disc:[],permissions:{}},{onConflict:"id"}).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();if(pe)throw pe;
    const extra:any=role==="teacher"?{disciplinas:disc,classes,turmas}:{};
    if(role==="teacher"){const {error:te}=await db.from("teacher_permissions").upsert({user_id:p.id,data:extra},{onConflict:"user_id"});if(te)throw te;}
    await saveMirror(db,p,extra);return response(200,{user:{...mirror(p,extra),profileRole:role,status:"pending",classes:extra.classes||[],turmas:extra.turmas||[]},message:"Convite enviado; o utilizador define a própria palavra-passe."});
   }catch(e){
    const cleanupErrors:any[]=[];
    for(const [table,key] of [["users","id"],["teacher_permissions","user_id"],["profiles","id"]] as string[][]){
     const cleanup=await db.from(table).delete().eq(key,inv.user.id);
     if(cleanup.error)cleanupErrors.push(table+": "+cleanup.error.message);
    }
    const authCleanup=await db.auth.admin.deleteUser(inv.user.id);
    if(authCleanup.error)cleanupErrors.push("auth: "+authCleanup.error.message);
    if(cleanupErrors.length)throw new Error("Falha ao concluir o convite e limpeza incompleta dos registos: "+cleanupErrors.join("; "));
    throw e;
   }
  }
  if(action==="restore_first_access"){
   const id=str(b.id,80);if(!id)return response(400,{error:"ID em falta."});
   const {data:p,error:pe}=await db.from("profiles").select("id,full_name,email,role,status").eq("id",id).maybeSingle();if(pe)throw pe;
   if(!p)throw new Error("Utilizador não encontrado.");
   if(p.role!=="teacher")return response(400,{error:"A restauração do primeiro acesso só está disponível para professores."});
   if(p.status!=="active")return response(400,{error:"Só é possível restaurar o acesso de um professor activo. Active ou desbloqueie a conta primeiro."});
   const identity=teacherIdentity(p.full_name||p.email);
   const {data:authData,error:authError}=await db.auth.admin.getUserById(id);if(authError||!authData?.user)throw authError||new Error("Conta Auth não encontrada.");
   const metadata={...(authData.user.user_metadata||{}),full_name:p.full_name||authData.user.user_metadata?.full_name||"",sge_password_setup_required:true,sge_password_restored_at:new Date().toISOString()};
   const {error:updateError}=await db.auth.admin.updateUserById(id,{password:identity.password,user_metadata:metadata});if(updateError)throw updateError;
   return response(200,{restored:true,userId:id,temporaryPassword:identity.password,message:"Primeiro acesso restaurado. O professor terá de definir uma nova palavra-passe."});
  }
  if(action==="update"){
    const id=str(b.id,80);if(!id)return response(400,{error:"ID em falta."});await protectLastAdmin(db,id,b.role,b.status);
    if(id===actor.id&&((b.role&&b.role!=="admin")||b.status==="blocked"))return response(400,{error:"Não pode rebaixar ou bloquear a sua própria conta."});
    const patch:any={updated_at:new Date().toISOString()};
    if(b.full_name!==undefined)patch.full_name=str(b.full_name);
    if(b.role!==undefined){if(!roles.has(str(b.role,60)))return response(400,{error:"Cargo inválido."});patch.role=str(b.role,60);}
    if(b.status!==undefined){if(!["pending","active","blocked"].includes(str(b.status,30)))return response(400,{error:"Estado inválido."});patch.status=str(b.status,30);}
    if(b.disciplinas!==undefined)patch.disciplinas=arr(b.disciplinas);
    if(b.permissions!==undefined)patch.permissions=b.permissions&&typeof b.permissions==="object"?b.permissions:{};
    const snapshots=await readAccountSnapshots(db,id);
    if(!snapshots[0].row)throw new Error("Perfil não encontrado.");
    const nextRole=patch.role||snapshots[0].row.role;
    if(nextRole!=="teacher"||snapshots[0].row.role!=="teacher"){
     patch.teacher_id=null;
     patch.disciplinas=[];
    }
    const {data:authData,error:authReadError}=await db.auth.admin.getUserById(id);
    if(authReadError||!authData?.user)throw authReadError||new Error("Conta Auth não encontrada; edição cancelada.");
    const shouldChangeBan=patch.status==="blocked"||patch.status==="active";
    const authWasBanned=authUserIsBanned(authData.user);
    const authBanRestoreUntil=Date.parse(String(authData.user.banned_until||""));
    const authBanRestore=authBanRestoreDuration(authData.user);
    let authBanChangeAttempted=false;
    try{
     const {data:p,error:pe}=await db.from("profiles").update(patch).eq("id",id).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();if(pe)throw pe;
     const oldPermission=snapshots[1].row;
     let extra:any={...(oldPermission?.data||{})};
     if(nextRole!=="teacher"){
      extra={};
      const {error:te}=await db.from("teacher_permissions").delete().eq("user_id",id);if(te)throw te;
     }else{
      if(snapshots[0].row.role!=="teacher")extra={};
      else{
       if(b.classes!==undefined)extra.classes=arr(b.classes);
       if(b.turmas!==undefined)extra.turmas=arr(b.turmas);
       if(b.disciplinas!==undefined)extra.disciplinas=arr(b.disciplinas);
      }
      const {error:te}=await db.from("teacher_permissions").upsert({user_id:id,data:extra},{onConflict:"user_id"});if(te)throw te;
     }
     await saveMirror(db,p,extra);
     if(shouldChangeBan){
      authBanChangeAttempted=true;
      const {error:banError}=await db.auth.admin.updateUserById(id,{ban_duration:patch.status==="blocked"?"876000h":"none"});
      if(banError){
       const {data:verifyData,error:verifyError}=await db.auth.admin.getUserById(id);
       if(verifyError||!verifyData?.user||authUserIsBanned(verifyData.user)!==(patch.status==="blocked"))
        throw new Error("Falha ao actualizar o estado Auth"+(verifyError?"; não foi possível confirmar o estado final: "+verifyError.message:"; estado Auth não corresponde ao perfil: "+banError.message));
      }
     }
     return response(200,{user:{...mirror(p,extra),profileRole:p.role,status:p.status,classes:extra.classes||[],turmas:extra.turmas||[]}});
    }catch(e){
     const authRollback:any[]=[];
     if(authBanChangeAttempted){
      const {error:authRestoreError}=await db.auth.admin.updateUserById(id,{ban_duration:authBanRestore});
      const {data:authRestoreData,error:authVerifyError}=await db.auth.admin.getUserById(id);
      const restoredUntil=Date.parse(String(authRestoreData?.user?.banned_until||""));
      const banStateRestored=authWasBanned&&authBanRestoreUntil>Date.now()
       ?Number.isFinite(restoredUntil)&&Math.abs(restoredUntil-authBanRestoreUntil)<=30000
       :!authUserIsBanned(authRestoreData?.user);
      if(authVerifyError||!authRestoreData?.user||!banStateRestored)
       authRollback.push("Auth: não foi possível confirmar a reposição do estado e da duração do bloqueio anterior"+(authVerifyError?": "+authVerifyError.message:authRestoreError?": "+authRestoreError.message:""));
     }
     const rollback=await restoreAccountSnapshots(db,snapshots,id);
     if(rollback.length||authRollback.length)throw new Error("Falha ao actualizar a conta e reposição incompleta dos dados: "+[...authRollback,...rollback].join("; "));
     throw e;
    }
   }
   if(action==="delete"){
    const id=str(b.id,80);if(!id)return response(400,{error:"ID em falta."});if(id===actor.id)return response(400,{error:"Não pode eliminar a sua própria conta."});
    await protectLastAdmin(db,id,"deleted","deleted");
    const snapshots=await readAccountSnapshots(db,id);
    if(!snapshots[0].row)throw new Error("Perfil não encontrado.");
    const {data:authData,error:authReadError}=await db.auth.admin.getUserById(id);
    if(authReadError||!authData?.user)throw authReadError||new Error("Conta Auth não encontrada; eliminação cancelada.");
    try{
     for(const item of [snapshots[1],snapshots[0],snapshots[2]]){
      const dynamicDb:any=db;
      const result=await dynamicDb.from(item.table).delete().eq(item.key,id);
      if(result.error)throw result.error;
     }
    }catch(e){
     const rollback=await restoreAccountSnapshots(db,snapshots,id);
     if(rollback.length)throw new Error("Falha ao remover os registos e reposição incompleta: "+rollback.join("; "));
     throw e;
    }
    const {error:deleteError}=await db.auth.admin.deleteUser(id);
    if(deleteError){
     const {data:verifyData,error:verifyError}=await db.auth.admin.getUserById(id);
     if(verifyData?.user){
      const rollback=await restoreAccountSnapshots(db,snapshots,id);
      if(rollback.length)throw new Error("A eliminação Auth falhou e a reposição dos registos também falhou: "+rollback.join("; "));
      throw deleteError;
     }
     if(verifyError&&(verifyError.status!==404&&verifyError.code!=="user_not_found"))
      throw new Error("Resultado da eliminação Auth indeterminado; os registos da base de dados já foram removidos. Verifique a conta Auth antes de repetir: "+verifyError.message);
    }
    return response(200,{deleted:id,message:"Conta e perfil removidos do Supabase Auth e da base de dados."});
   }
   return response(400,{error:"Acção desconhecida."});
 }catch(e){const message=e instanceof Error?e.message:"Erro interno.";console.error("[manage-users]",message);return response(/Sessão|Administrador|autenticada|expirada/i.test(message)?403:400,{error:message});}
});