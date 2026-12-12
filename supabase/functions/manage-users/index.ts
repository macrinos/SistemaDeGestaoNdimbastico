import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const response=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers:cors});
const roles=new Set(["admin","director","subdirector_pedagogico","subdirector_administrativo","chefe_secretaria","secretario_administrativo","secretario_pedagogico","teacher"]);
const labels:Record<string,string>={admin:"Administrador",director:"Director",subdirector_pedagogico:"Subdirector Pedagógico",subdirector_administrativo:"Subdirector Administrativo",chefe_secretaria:"Chefe de Secretaria",secretario_administrativo:"Secretário Administrativo",secretario_pedagogico:"Secretário Pedagógico",teacher:"Professor"};
const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const str=(v:unknown,n=160)=>String(v??"").trim().slice(0,n);
const arr=(v:unknown)=>Array.isArray(v)?[...new Set(v.map(x=>str(x,100)).filter(Boolean))].slice(0,100):[];
function mirror(p:any,x:any={}){return {id:p.id,nome:p.full_name||p.email,email:p.email,cargo:labels[p.role]||"Utilizador",role:p.role,status:p.status==="active"?"approved":p.status,disciplinas:p.disciplinas||[],classes:x.classes||[],turmas:x.turmas||[],permissions:p.permissions||{},createdAt:p.created_at,updatedAt:p.updated_at};}
async function requireAdmin(req:Request){
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)throw new Error("Sessão não autenticada.");
 const caller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await caller.auth.getUser(token);if(error||!data.user)throw new Error("Sessão inválida ou expirada.");
 const {data:p,error:e}=await db.from("profiles").select("id,role,status").eq("id",data.user.id).maybeSingle();
 if(e||!p||p.role!=="admin"||p.status!=="active")throw new Error("Apenas o Administrador activo pode gerir utilizadores.");
 return data.user;
}
async function protectLastAdmin(id:string,role?:string,status?:string){
 const {data:p,error}=await db.from("profiles").select("id,role,status").eq("id",id).maybeSingle();if(error)throw error;if(!p)throw new Error("Utilizador não encontrado.");
 const removes=p.role==="admin"&&p.status==="active"&&((role!==undefined&&role!=="admin")||(status!==undefined&&status!=="active"));
 if(removes){const {count,error:e}=await db.from("profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("status","active");if(e)throw e;if((count||0)<=1)throw new Error("Não é possível remover, bloquear ou rebaixar o último Administrador activo.");}
}
async function saveMirror(p:any,x:any={}){const {error}=await db.from("users").upsert({id:p.id,data:mirror(p,x)},{onConflict:"id"});if(error)throw error;}

function normalizedNamePart(v:string){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z]/g,"");}
function teacherIdentity(name:string){
 const parts=str(name,160).split(/\s+/).filter(Boolean);
 if(parts.length<2)throw new Error("O professor precisa de pelo menos nome e apelido para gerar as credenciais: "+name);
 const first=normalizedNamePart(parts[0]),last=normalizedNamePart(parts[parts.length-1]);
 if(!first||!last)throw new Error("Não foi possível normalizar o nome: "+name);
 return {first,email:first+last+"@gmail.com",password:first+"12345"};
}
function teacherAssignments(t:any){
 const man=t&&t.man&&typeof t.man==="object"?t.man:{};
 const canonicalDisc=(value:any)=>{const raw=str(value,100),n=normalizedNamePart(raw);if(n.includes("port"))return "Língua Portuguesa";if(n.includes("ingl"))return "Língua Inglesa";if(n.includes("franc"))return "Língua Francesa";if(n.includes("mat"))return "Matemática";if(n.includes("biolog"))return "Biologia";if(n.includes("quim"))return "Química";if(n.startsWith("edf")||n==="educacaofisica")return "Ed. Física";if(n.startsWith("edf")||n==="educacaofisica")return "Ed. Física";if(n.includes("fis"))return "Física";if(n.includes("geo"))return "Geografia";if(n.includes("hist"))return "História";if(n.includes("laboral"))return "Ed. Laboral";if(n.includes("evp")||n.includes("visual"))return "E.V.P";if(n.includes("emc")||n.includes("moral")||n.includes("cidadania"))return "E.M.C";if(n.includes("educacaofisica")||n==="edf")return "Ed. Física";return raw;};
 const cls=str(man.classe,40).toLowerCase(),classes:string[]=[];
 if(/7/.test(cls))classes.push("7");
 if(/8/.test(cls))classes.push("8");
 if(/9/.test(cls))classes.push("9");
 if(/1º|1o|1\s*ano/.test(cls)&&/eja/.test(cls))classes.push("EJA1");
 if(/2º|2o|2\s*ano/.test(cls)&&/eja/.test(cls))classes.push("EJA2");
 const turmas=str(man.turma,300).split(/[,;\s]+/).map((x:string)=>x.trim().toUpperCase()).filter((x:string)=>/^[A-R]$/.test(x));
 return {disciplinas:arr((Array.isArray(t.ds)?t.ds:[]).map(canonicalDisc)),classes:arr(classes),turmas:arr(turmas)};
}
async function upsertTeacherProfile(t:any,id:string,email:string,preserveStatus=false){
 const a=teacherAssignments(t),name=str(t.nome,160);
 let accountStatus="active";
 if(preserveStatus){const {data:current,error:ce}=await db.from("profiles").select("status").eq("id",id).maybeSingle();if(ce)throw ce;accountStatus=current?.status||"active";}
 const {data:p,error:pe}=await db.from("profiles").upsert({
  id,teacher_id:String(t.id),full_name:name,email,role:"teacher",status:accountStatus,disciplinas:a.disciplinas,updated_at:new Date().toISOString()
 },{onConflict:"id"}).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();
 if(pe)throw pe;
 const extra={disciplinas:a.disciplinas,classes:a.classes,turmas:a.turmas};
 const {error:te}=await db.from("teacher_permissions").upsert({user_id:id,data:extra},{onConflict:"user_id"});if(te)throw te;
 await saveMirror(p,extra);
 return {profile:p,extra};
}


Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return response(405,{error:"Método não permitido."});
 try{
  const actor=await requireAdmin(req), b=await req.json(), action=str(b.action,30);

  if(action==="sync_teachers"){
   const {data:row,error:re}=await db.from("teachers").select("data").eq("id","main").maybeSingle();if(re)throw re;
   if(!row?.data||!Array.isArray(row.data.profs))return response(200,{synced:0,message:"Ainda não existe uma lista partilhada de professores."});
   let synced=0,removed=0,failed:any[]=[];
   const liveTeacherIds=new Set(row.data.profs.filter((t:any)=>t&&(!t.func||t.func==="Professor")).map((t:any)=>String(t.id)));
   const {data:linkedProfiles,error:linkedError}=await db.from("profiles").select("id,teacher_id,status,role").eq("role","teacher").not("teacher_id","is",null);if(linkedError)throw linkedError;
   for(const oldProfile of linkedProfiles||[]){
    if(!oldProfile.teacher_id||liveTeacherIds.has(String(oldProfile.teacher_id)))continue;
    try{
     const {data:blocked,error:be}=await db.from("profiles").update({status:"blocked",updated_at:new Date().toISOString()}).eq("id",oldProfile.id).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();if(be)throw be;
     const {error:banError}=await db.auth.admin.updateUserById(oldProfile.id,{ban_duration:"876000h"});if(banError)throw banError;
     const {data:perm,error:permError}=await db.from("teacher_permissions").select("data").eq("user_id",oldProfile.id).maybeSingle();if(permError)throw permError;
     await saveMirror(blocked,perm?.data||{});removed++;
    }catch(e){failed.push({teacherId:String(oldProfile.teacher_id),error:e instanceof Error?e.message:"Falha ao bloquear conta removida da lista"});}
   }
   for(const t of row.data.profs){
    if(!t||!t.authUserId)continue;
    try{
     const {data:existing,error:xe}=await db.from("profiles").select("id,role,email").eq("id",String(t.authUserId)).maybeSingle();if(xe)throw xe;
     if(!existing||existing.role!=="teacher")continue;
     const email=str(t.email||existing.email,254).toLowerCase();
     await upsertTeacherProfile(t,String(t.authUserId),email,true);synced++;
    }catch(e){failed.push({teacher:str(t.nome),error:e instanceof Error?e.message:"Falha ao sincronizar"});}
   }
   return response(200,{synced,removed,failed});
  }
  if(action==="generate_teacher_accounts"){
   const {data:row,error:re}=await db.from("teachers").select("data").eq("id","main").maybeSingle();if(re)throw re;
   if(!row?.data||!Array.isArray(row.data.profs))return response(400,{error:"A lista de professores ainda não foi sincronizada. Abra primeiro «Gerir Professores»."});
   const roster=row.data,teachers=roster.profs.filter((t:any)=>t&&(!t.func||t.func==="Professor"));
   const {data:authData,error:authError}=await db.auth.admin.listUsers({page:1,perPage:1000});if(authError)throw authError;
   const authByEmail=new Map((authData.users||[]).map((u:any)=>[String(u.email||"").toLowerCase(),u]));
   const credentials:any[]=[],skipped:any[]=[],conflicts:any[]=[];
   for(const t of teachers){
    const name=str(t.nome,160),teacherId=String(t.id);
    try{
     const identity=teacherIdentity(name),email=str(t.email||identity.email,254).toLowerCase();
     let authUserId=str(t.authUserId,80);
     let authUser:any=authUserId?(authData.users||[]).find((u:any)=>u.id===authUserId):null;
     if(!authUser)authUser=authByEmail.get(email)||null;
     if(authUser){
      const {data:profile,error:pe}=await db.from("profiles").select("id,role,teacher_id,email").eq("id",authUser.id).maybeSingle();if(pe)throw pe;
      if(profile&&profile.role!=="teacher"){conflicts.push({name,email,reason:"Este e-mail já pertence a uma conta que não é de professor."});continue;}
      if(profile?.teacher_id&&String(profile.teacher_id)!==teacherId){conflicts.push({name,email,reason:"A conta já está associada a outro professor."});continue;}
      authUserId=authUser.id;
      await upsertTeacherProfile(t,authUserId,email,true);
      t.authUserId=authUserId;t.email=email;
      skipped.push({name,email,reason:"A conta já existia; a palavra-passe não foi alterada."});
      continue;
     }
     const {data:created,error:ce}=await db.auth.admin.createUser({
      email,password:identity.password,email_confirm:true,
      user_metadata:{full_name:name,sge_teacher_id:teacherId,sge_password_setup_required:true}
     });
     if(ce||!created.user)throw ce||new Error("O Supabase Auth não devolveu o utilizador criado.");
     authUserId=created.user.id;
     try{
      await upsertTeacherProfile(t,authUserId,email);
     }catch(e){await db.auth.admin.deleteUser(authUserId);throw e;}
     t.authUserId=authUserId;t.email=email;t.accountCreatedAt=new Date().toISOString();
     credentials.push({name,email,password:identity.password,teacherId});
     authByEmail.set(email,created.user);
    }catch(e){conflicts.push({name,error:e instanceof Error?e.message:"Falha ao criar conta"});}
   }
   const {error:saveError}=await db.from("teachers").upsert({id:"main",data:roster,updated_at:new Date().toISOString()},{onConflict:"id"});if(saveError)throw saveError;
   return response(200,{created:credentials.length,alreadyExisted:skipped.length,failed:conflicts.length,credentials,skipped,conflicts});
  }

  if(action==="list"){
   const {data:profiles,error}=await db.from("profiles").select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").order("created_at",{ascending:true});if(error)throw error;
   const ids=(profiles||[]).map((p:any)=>p.id);
   const {data:permissions,error:pe}=ids.length?await db.from("teacher_permissions").select("user_id,data").in("user_id",ids):{data:[],error:null};if(pe)throw pe;
   const pmap=new Map((permissions||[]).map((x:any)=>[x.user_id,x.data||{}]));
   const {data:auth,error:ae}=await db.auth.admin.listUsers({page:1,perPage:1000});if(ae)throw ae;
   const amap=new Map((auth.users||[]).map((x:any)=>[x.id,x]));
   const users=(profiles||[]).map((p:any)=>{const x:any=pmap.get(p.id)||{},a:any=amap.get(p.id)||{};return {...mirror(p,x),profileRole:p.role,status:p.status,permissions:p.permissions||{},lastSignInAt:a.last_sign_in_at||null,invitedAt:a.invited_at||null,emailConfirmedAt:a.email_confirmed_at||null};});
   return response(200,{users,actorId:actor.id});
  }
  if(action==="invite"){
   const name=str(b.full_name),email=str(b.email,254).toLowerCase(),role=str(b.role,60),disc=arr(b.disciplinas),classes=arr(b.classes),turmas=arr(b.turmas);
   if(name.length<3||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return response(400,{error:"Indique nome completo e e-mail válido."});
   if(!roles.has(role))return response(400,{error:"Cargo inválido."});
   const {data:inv,error:ie}=await db.auth.admin.inviteUserByEmail(email,{data:{full_name:name,sge_password_setup_required:true},redirectTo:"https://sge152515unificado.netlify.app/"});if(ie||!inv.user)throw ie||new Error("Não foi possível enviar o convite.");
   try{
    const {data:p,error:pe}=await db.from("profiles").upsert({id:inv.user.id,full_name:name,email,role,status:"pending",disciplinas:disc,permissions:{}},{onConflict:"id"}).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();if(pe)throw pe;
    const extra={disciplinas:disc,classes,turmas};const {error:te}=await db.from("teacher_permissions").upsert({user_id:p.id,data:extra},{onConflict:"user_id"});if(te)throw te;
    await saveMirror(p,extra);return response(200,{user:{...mirror(p,extra),profileRole:role,status:"pending",classes,turmas},message:"Convite enviado; o utilizador define a própria palavra-passe."});
   }catch(e){await db.auth.admin.deleteUser(inv.user.id);throw e;}
  }
  if(action==="update"){
   const id=str(b.id,80);if(!id)return response(400,{error:"ID em falta."});await protectLastAdmin(id,b.role,b.status);
   if(id===actor.id&&((b.role&&b.role!=="admin")||b.status==="blocked"))return response(400,{error:"Não pode rebaixar ou bloquear a sua própria conta."});
   const patch:any={updated_at:new Date().toISOString()};
   if(b.full_name!==undefined)patch.full_name=str(b.full_name);
   if(b.role!==undefined){if(!roles.has(str(b.role,60)))return response(400,{error:"Cargo inválido."});patch.role=str(b.role,60);}
   if(b.status!==undefined){if(!["pending","active","blocked"].includes(str(b.status,30)))return response(400,{error:"Estado inválido."});patch.status=str(b.status,30);}
   if(b.disciplinas!==undefined)patch.disciplinas=arr(b.disciplinas);
   if(b.permissions!==undefined)patch.permissions=b.permissions&&typeof b.permissions==="object"?b.permissions:{};
   const {data:p,error:pe}=await db.from("profiles").update(patch).eq("id",id).select("id,full_name,email,role,status,disciplinas,permissions,avatar_url,created_at,updated_at").single();if(pe)throw pe;
   const {data:old,error:oe}=await db.from("teacher_permissions").select("data").eq("user_id",id).maybeSingle();if(oe)throw oe;
   const extra:any=old?.data||{};if(b.classes!==undefined)extra.classes=arr(b.classes);if(b.turmas!==undefined)extra.turmas=arr(b.turmas);if(b.disciplinas!==undefined)extra.disciplinas=arr(b.disciplinas);
   const {error:te}=await db.from("teacher_permissions").upsert({user_id:id,data:extra},{onConflict:"user_id"});if(te)throw te;await saveMirror(p,extra);
   if(patch.status==="blocked"){const {error:banError}=await db.auth.admin.updateUserById(id,{ban_duration:"876000h"});if(banError)throw banError;}
   if(patch.status==="active"){const {error:unbanError}=await db.auth.admin.updateUserById(id,{ban_duration:"none"});if(unbanError)throw unbanError;}
   return response(200,{user:{...mirror(p,extra),profileRole:p.role,status:p.status,classes:extra.classes||[],turmas:extra.turmas||[]}});
  }
  if(action==="delete"){
   const id=str(b.id,80);if(!id)return response(400,{error:"ID em falta."});if(id===actor.id)return response(400,{error:"Não pode eliminar a sua própria conta."});
   await protectLastAdmin(id,"deleted","deleted");
   const {error:de}=await db.auth.admin.deleteUser(id);if(de)throw de;
   const {error:le}=await db.from("users").delete().eq("id",id);if(le)throw le;
   return response(200,{deleted:id,message:"Conta removida do Supabase Auth."});
  }
  return response(400,{error:"Acção desconhecida."});
 }catch(e){const message=e instanceof Error?e.message:"Erro interno.";console.error("[manage-users]",message);return response(/Sessão|Administrador|autenticada|expirada/i.test(message)?403:400,{error:message});}
});