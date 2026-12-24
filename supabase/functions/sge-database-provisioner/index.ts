import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const FUNCTION_NAME = "sge-database-provisioner";
const VIP_EMAIL = "macrinondimba@gmail.com";
const API_BASE = "https://api.supabase.com/v1";
const ALLOWED_SIZES = new Set([
  "nano", "micro", "small", "medium", "large", "xlarge", "2xlarge",
  "4xlarge", "8xlarge", "12xlarge", "16xlarge", "24xlarge",
  "24xlarge_optimized_memory", "24xlarge_optimized_cpu",
  "24xlarge_high_memory", "48xlarge", "48xlarge_optimized_memory",
  "48xlarge_optimized_cpu", "48xlarge_high_memory"
]);

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("As variáveis standard do Supabase não estão disponíveis.");
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

type Json = Record<string, any>;

function corsHeaders(req: Request) {
  const origin = req.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin"
  };
}

function json(req: Request, status: number, body: Json) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

function fail(message: string, status = 400): never {
  const error = new Error(message);
  (error as any).status = status;
  throw error;
}

function clean(value: unknown, max = 160) {
  return String(value ?? "").trim().slice(0, max);
}

function base64url(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomToken(size = 32) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

async function sha256Base64Url(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64url(new Uint8Array(digest));
}

function functionCallbackUrl() {
  return SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/" + FUNCTION_NAME + "?action=callback";
}

function safeReturnOrigin(value: unknown) {
  let url: URL;
  try { url = new URL(String(value || "")); } catch { return fail("URL de retorno inválido."); }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    return fail("A URL de retorno tem de usar HTTPS.");
  }
  if (url.username || url.password) return fail("A URL de retorno não pode conter credenciais.");
  return url.origin;
}

function sameOrigin(req: Request, expected: string) {
  const origin = req.headers.get("Origin");
  if (!origin) return;
  let actual: string;
  try { actual = new URL(origin).origin; } catch { fail("Origem do pedido inválida.", 403); }
  if (actual !== expected) fail("Este pedido veio de uma origem não autorizada.", 403);
}

async function requireVip(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) fail("Sessão SGE não autenticada.", 401);

  const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data, error } = await caller.auth.getUser(token);
  if (error || !data.user) fail("Sessão SGE inválida ou expirada.", 401);

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id,email,role,status")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;

  if (!profile || profile.role !== "admin" || profile.status !== "active" ||
      clean(profile.email, 254).toLowerCase() !== VIP_EMAIL ||
      clean(data.user.email, 254).toLowerCase() !== VIP_EMAIL ||
      String(profile.id) !== String(data.user.id)) {
    fail("Apenas o Administrador VIP activo pode gerir projectos Supabase.", 403);
  }
  return { user: data.user, profile };
}

async function getConfig() {
  const { data, error } = await admin
    .from("sge_database_manager_config")
    .select("*")
    .eq("id", true)
    .maybeSingle();
  if (error) throw error;
  return data as Json | null;
}

async function storeSecret(value: string, name: string) {
  const { data, error } = await admin.rpc("sge_db_manager_store_secret", {
    p_secret: value,
    p_name: name
  });
  if (error || !data) throw error || new Error("Não foi possível guardar um segredo no Vault.");
  return String(data);
}

async function readSecret(id: string) {
  const { data, error } = await admin.rpc("sge_db_manager_read_secret", { p_secret_id: id });
  if (error || typeof data !== "string" || !data) throw error || new Error("Segredo não encontrado.");
  return data;
}

async function updateSecret(id: string, value: string) {
  const { error } = await admin.rpc("sge_db_manager_update_secret", {
    p_secret_id: id,
    p_secret: value
  });
  if (error) throw error;
}

async function deleteSecret(id: string) {
  const { error } = await admin.rpc("sge_db_manager_delete_secret", { p_secret_id: id });
  if (error) throw error;
}

async function requireConfigured() {
  const config = await getConfig();
  if (!config?.oauth_client_id || !config?.oauth_client_secret_id || !config?.oauth_redirect_uri || !config?.return_url) {
    fail("A integração OAuth Supabase ainda não está configurada.", 409);
  }
  return config;
}

async function configureOAuth(req: Request, body: Json, userId: string) {
  const clientId = clean(body.client_id, 200);
  const clientSecret = String(body.client_secret || "");
  if (!/^[0-9a-f-]{20,80}$/i.test(clientId)) fail("Client ID OAuth inválido.");
  if (clientSecret.length < 20 || clientSecret.length > 1000) fail("Client Secret OAuth inválido.");

  const origin = req.headers.get("Origin") || body.return_url;
  const returnUrl = safeReturnOrigin(origin);
  const redirectUri = functionCallbackUrl();
  const current = await getConfig();
  const secretId = await storeSecret(clientSecret, "sge-supabase-oauth-client-secret");

  const { error } = await admin.from("sge_database_manager_config").upsert({
    id: true,
    oauth_client_id: clientId,
    oauth_client_secret_id: secretId,
    oauth_redirect_uri: redirectUri,
    return_url: returnUrl,
    updated_at: new Date().toISOString()
  }, { onConflict: "id" });
  if (error) {
    try { await deleteSecret(secretId); } catch (_) {}
    throw error;
  }
  if (current?.oauth_client_secret_id) {
    try { await deleteSecret(String(current.oauth_client_secret_id)); } catch (_) {}
  }

  await admin.from("sge_database_audit_log").insert({
    owner_user_id: userId,
    action: "oauth_configured",
    resource_type: "oauth",
    metadata: { redirect_uri: redirectUri, return_origin: returnUrl }
  });

  return { configured: true, redirect_uri: redirectUri, return_origin: returnUrl };
}

async function startOAuth(req: Request, userId: string) {
  const config = await requireConfigured();
  sameOrigin(req, String(config.return_url));
  const state = randomToken(32);
  const verifier = randomToken(48);
  const challenge = await sha256Base64Url(verifier);
  const verifierSecretId = await storeSecret(verifier, "sge-supabase-oauth-pkce");

  const { error } = await admin.from("sge_database_oauth_states").insert({
    state_hash: await sha256Base64Url(state),
    owner_user_id: userId,
    code_verifier_secret_id: verifierSecretId,
    redirect_uri: config.oauth_redirect_uri,
    return_url: config.return_url,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
  });
  if (error) {
    try { await deleteSecret(verifierSecretId); } catch (_) {}
    throw error;
  }

  const authorize = new URL("https://api.supabase.com/v1/oauth/authorize");
  authorize.searchParams.set("client_id", config.oauth_client_id);
  authorize.searchParams.set("redirect_uri", config.oauth_redirect_uri);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");

  return { authorization_url: authorize.toString(), expires_in: 600 };
}

function redirectResult(returnOrigin: string, status: string, connectionId?: string) {
  const url = new URL(returnOrigin);
  url.searchParams.set("sge_supabase_oauth", status);
  if (connectionId) url.searchParams.set("sge_supabase_connection", connectionId);
  return Response.redirect(url.toString(), 303);
}

async function handleOAuthCallback(req: Request) {
  const url = new URL(req.url);
  const state = clean(url.searchParams.get("state"), 256);
  if (!state) return new Response("Pedido OAuth inválido.", { status: 400 });
  const stateHash = await sha256Base64Url(state);

  const { data: pending, error: readError } = await admin
    .from("sge_database_oauth_states")
    .select("*")
    .eq("state_hash", stateHash)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (readError || !pending) return new Response("O pedido OAuth expirou ou já foi utilizado. Volta ao SGE e tenta novamente.", { status: 400 });

  const { data: claimed, error: claimError } = await admin
    .from("sge_database_oauth_states")
    .update({ used_at: new Date().toISOString() })
    .eq("state_hash", stateHash)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("*")
    .maybeSingle();
  if (claimError || !claimed) return new Response("O pedido OAuth já foi utilizado.", { status: 409 });

  const returnOrigin = safeReturnOrigin(pending.return_url);
  if (url.searchParams.get("error")) {
    try { await deleteSecret(pending.code_verifier_secret_id); } catch (_) {}
    return redirectResult(returnOrigin, "cancelled");
  }

  const code = clean(url.searchParams.get("code"), 2000);
  if (!code) {
    try { await deleteSecret(pending.code_verifier_secret_id); } catch (_) {}
    return redirectResult(returnOrigin, "failed");
  }

  const config = await requireConfigured();
  const clientSecret = await readSecret(config.oauth_client_secret_id);
  const verifier = await readSecret(pending.code_verifier_secret_id);
  const tokenResponse = await fetch("https://api.supabase.com/v1/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
      "Authorization": "Basic " + btoa(config.oauth_client_id + ":" + clientSecret)
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: pending.redirect_uri,
      code_verifier: verifier
    })
  });

  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenData.access_token || !tokenData.refresh_token) {
    try { await deleteSecret(pending.code_verifier_secret_id); } catch (_) {}
    return redirectResult(returnOrigin, "failed");
  }

  const accessId = await storeSecret(tokenData.access_token, "sge-supabase-access-token");
  let refreshId: string;
  try {
    refreshId = await storeSecret(tokenData.refresh_token, "sge-supabase-refresh-token");
  } catch (error) {
    try { await deleteSecret(accessId); } catch (_) {}
    throw error;
  }

  const { data: connection, error: connectionError } = await admin
    .from("sge_database_connections")
    .insert({
      owner_user_id: pending.owner_user_id,
      label: "Conta Supabase",
      access_token_secret_id: accessId,
      refresh_token_secret_id: refreshId,
      token_expires_at: new Date(Date.now() + Math.max(60, Number(tokenData.expires_in) || 3600) * 1000).toISOString(),
      granted_scopes: String(tokenData.scope || "").split(/\s+/).filter(Boolean),
      project_refs: tokenData.project_refs ?? null
    })
    .select("id")
    .single();

  if (connectionError || !connection) {
    try { await deleteSecret(accessId); } catch (_) {}
    try { await deleteSecret(refreshId); } catch (_) {}
    throw connectionError || new Error("Não foi possível guardar a ligação OAuth.");
  }

  try { await deleteSecret(pending.code_verifier_secret_id); } catch (_) {}
  await admin.from("sge_database_audit_log").insert({
    owner_user_id: pending.owner_user_id,
    action: "oauth_connected",
    resource_type: "connection",
    resource_id: connection.id,
    metadata: { scopes: tokenData.scope || "", project_refs_limited: Array.isArray(tokenData.project_refs) }
  });

  return redirectResult(returnOrigin, "connected", connection.id);
}

function scopesOf(connection: Json) {
  const value = connection.granted_scopes;
  if (Array.isArray(value)) return new Set(value.map(String));
  if (typeof value === "string") return new Set(value.split(/\s+/).filter(Boolean));
  return new Set<string>();
}

function requireScopes(connection: Json, required: string[]) {
  const granted = scopesOf(connection);
  const missing = required.filter(scope => !granted.has(scope));
  if (missing.length) fail("A autorização Supabase não inclui estas permissões: " + missing.join(", ") + ". Actualiza os âmbitos da OAuth App e volta a ligar a conta.", 403);
}

async function getOwnedConnection(connectionId: string, userId: string) {
  const { data, error } = await admin.from("sge_database_connections")
    .select("*")
    .eq("id", connectionId)
    .eq("owner_user_id", userId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!data) fail("Ligação Supabase não encontrada ou revogada.", 404);
  return data as Json;
}

async function accessToken(connection: Json) {
  const expires = Date.parse(String(connection.token_expires_at || ""));
  if (Number.isFinite(expires) && expires > Date.now() + 90_000) {
    return await readSecret(connection.access_token_secret_id);
  }
  if (!connection.refresh_token_secret_id) fail("A ligação Supabase expirou. Volta a autorizar a aplicação.", 401);

  const config = await requireConfigured();
  const [clientSecret, refreshToken] = await Promise.all([
    readSecret(config.oauth_client_secret_id),
    readSecret(connection.refresh_token_secret_id)
  ]);
  const response = await fetch("https://api.supabase.com/v1/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
      "Authorization": "Basic " + btoa(config.oauth_client_id + ":" + clientSecret)
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token || !data.refresh_token) {
    await admin.from("sge_database_connections").update({ revoked_at: new Date().toISOString() }).eq("id", connection.id);
    fail("A autorização Supabase expirou ou foi revogada. Volta a ligar a conta.", 401);
  }

  // Guardar primeiro o refresh token rotativo: se a escrita do access token
  // falhar, a próxima chamada ainda consegue renovar a sessão.
  await updateSecret(connection.refresh_token_secret_id, data.refresh_token);
  await updateSecret(connection.access_token_secret_id, data.access_token);
  await admin.from("sge_database_connections").update({
    token_expires_at: new Date(Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000).toISOString(),
    granted_scopes: String(data.scope || "").split(/\s+/).filter(Boolean),
    project_refs: data.project_refs ?? connection.project_refs,
    updated_at: new Date().toISOString()
  }).eq("id", connection.id);
  return String(data.access_token);
}

async function managementRequest(connection: Json, path: string, init: RequestInit = {}) {
  const token = await accessToken(connection);
  const response = await fetch(API_BASE + path, {
    ...init,
    headers: {
      "Authorization": "Bearer " + token,
      "Accept": "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = clean(payload.message || payload.error_description || "A Management API rejeitou o pedido.", 500);
    fail("Supabase Management API (" + response.status + "): " + message, response.status === 401 ? 401 : response.status === 403 ? 403 : 502);
  }
  return payload;
}

async function listOrganizations(connection: Json) {
  requireScopes(connection, ["organizations:read"]);
  const data = await managementRequest(connection, "/organizations");
  const rows = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
  return rows.map((org: Json) => ({
    id: clean(org.id, 100),
    slug: clean(org.slug || org.organization_slug, 100),
    name: clean(org.name || org.slug, 160),
    plan: clean(org.plan || org.subscription_plan || "Não indicado pela API", 80)
  })).filter((org: Json) => org.slug);
}

async function listRegions(connection: Json, organizationSlug: string) {
  requireScopes(connection, ["projects:read"]);
  if (!/^[a-z0-9_-]{3,100}$/i.test(organizationSlug)) fail("Organização inválida.");
  const data = await managementRequest(connection, "/projects/available-regions?organization_slug=" + encodeURIComponent(organizationSlug));
  const all = data?.all || {};
  const specific = Array.isArray(all.specific) ? all.specific : [];
  const smart = Array.isArray(all.smartGroup) ? all.smartGroup : [];
  return {
    recommendations: data?.recommendations || {},
    specific: specific.map((item: any) => typeof item === "string" ? { code: item, name: item } : {
      code: clean(item.code || item.region || item.id, 80),
      name: clean(item.name || item.label || item.code || item.region, 120)
    }).filter((item: Json) => item.code),
    smart_groups: smart.map((item: any) => typeof item === "string" ? { code: item, name: item } : {
      code: clean(item.code || item.id, 80),
      name: clean(item.name || item.label || item.code, 120)
    }).filter((item: Json) => item.code)
  };
}

function makeDatabasePassword() {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return base64url(bytes) + "aA7!";
}

async function createProject(connection: Json, userId: string, body: Json) {
  requireScopes(connection, ["organizations:read", "projects:read", "projects:write"]);
  const name = clean(body.name, 80);
  const organizationSlug = clean(body.organization_slug, 100);
  const region = clean(body.region, 80);
  const size = clean(body.desired_instance_size, 80);
  if (name.length < 3 || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,78}$/u.test(name)) fail("Nome do projecto inválido.");
  if (!/^[a-z0-9_-]{3,100}$/i.test(organizationSlug)) fail("Organização inválida.");
  if (!/^[a-z0-9-]{3,80}$/i.test(region)) fail("Região inválida.");
  if (size && !ALLOWED_SIZES.has(size)) fail("Tamanho de instância inválido.");

  const organizations = await listOrganizations(connection);
  const organization = organizations.find((org: Json) => org.slug === organizationSlug);
  if (!organization) fail("A organização seleccionada não está acessível nesta autorização.", 403);

  const regions = await listRegions(connection, organizationSlug);
  if (!regions.specific.some((item: Json) => item.code === region)) fail("A região seleccionada não está disponível para esta organização.");

  const dbPassword = makeDatabasePassword();
  const dbPasswordSecretId = await storeSecret(dbPassword, "sge-managed-db-password-" + crypto.randomUUID());
  const payload: Json = { name, organization_slug: organizationSlug, db_pass: dbPassword, region };
  if (size) payload.desired_instance_size = size;

  let created: Json;
  try {
    created = await managementRequest(connection, "/projects", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  } catch (error) {
    try { await deleteSecret(dbPasswordSecretId); } catch (_) {}
    throw error;
  }

  const projectRef = clean(created.ref, 100);
  if (!projectRef) {
    try { await deleteSecret(dbPasswordSecretId); } catch (_) {}
    fail("A Supabase não devolveu a referência do projecto criado.", 502);
  }

  const { data: project, error } = await admin.from("sge_managed_projects").insert({
    owner_user_id: userId,
    connection_id: connection.id,
    project_ref: projectRef,
    organization_slug: organizationSlug,
    organization_name: organization.name,
    organization_plan: organization.plan,
    project_name: name,
    region,
    compute_instance_size: size || null,
    db_password_secret_id: dbPasswordSecretId,
    status: "provisioning",
    health: { platform_status: created.status || "CREATING", schema_status: "not_installed" }
  }).select("id,project_ref,project_name,organization_slug,organization_name,organization_plan,region,compute_instance_size,status,health").single();

  if (error || !project) {
    try {
      await managementRequest(connection, "/projects/" + encodeURIComponent(projectRef), { method: "DELETE" });
      await deleteSecret(dbPasswordSecretId);
    } catch (_) {}
    throw error || new Error("Projecto criado, mas não foi possível registar o provisionamento no SGE.");
  }

  await admin.from("sge_database_audit_log").insert({
    owner_user_id: userId,
    action: "project_created",
    resource_type: "project",
    resource_id: projectRef,
    metadata: { organization_slug: organizationSlug, region, instance_size: size || null }
  });

  return { project: { ...project, supabase_url: "https://" + projectRef + ".supabase.co", publishable_key: null } };
}

async function refreshProject(connection: Json, userId: string, projectId: string) {
  requireScopes(connection, ["projects:read", "secrets:read"]);
  const { data: record, error } = await admin.from("sge_managed_projects")
    .select("*").eq("id", projectId).eq("owner_user_id", userId)
    .eq("connection_id", connection.id).maybeSingle();
  if (error) throw error;
  if (!record) fail("Projecto gerido não encontrado.", 404);

  const [projectInfo, health] = await Promise.all([
    managementRequest(connection, "/projects/" + encodeURIComponent(record.project_ref)),
    managementRequest(connection, "/projects/" + encodeURIComponent(record.project_ref) + "/health?services=db&services=auth&services=rest")
  ]);

  const healthValues = Array.isArray(health) ? health : Array.isArray(health?.services) ? health.services : [];
  const healthSummary: Json = {
    platform_status: projectInfo.status || "UNKNOWN",
    services: healthValues.map((service: Json) => ({
      name: clean(service.name || service.service, 80),
      status: clean(service.status, 80)
    })),
    schema_status: record.health?.schema_status || "not_installed"
  };

  let publishableKey = record.publishable_key || null;
  let secretKeyId = record.secret_key_secret_id || null;
  let status = projectInfo.status === "ACTIVE_HEALTHY" ? "active" : ["INIT_FAILED", "RESTORE_FAILED"].includes(projectInfo.status) ? "failed" : "provisioning";

  if (status === "active" && !publishableKey) {
    const keys = await managementRequest(connection, "/projects/" + encodeURIComponent(record.project_ref) + "/api-keys?reveal=true");
    const keyRows = Array.isArray(keys) ? keys : Array.isArray(keys?.data) ? keys.data : [];
    const publishable = keyRows.find((key: Json) => key.type === "publishable" || /^sb_publishable_/.test(String(key.api_key || ""))) ||
      keyRows.find((key: Json) => key.name === "anon" || key.name === "publishable");
    const secret = keyRows.find((key: Json) => key.type === "secret" || /^sb_secret_/.test(String(key.api_key || ""))) ||
      keyRows.find((key: Json) => key.name === "service_role");
    if (publishable?.api_key) publishableKey = String(publishable.api_key);
    if (secret?.api_key) {
      if (secretKeyId) await updateSecret(secretKeyId, String(secret.api_key));
      else secretKeyId = await storeSecret(String(secret.api_key), "sge-managed-project-secret-" + record.project_ref);
    }
    if (!publishableKey) {
      status = "unknown";
      healthSummary.key_status = "publishable_key_not_returned";
    }
  }

  const { data: updated, error: updateError } = await admin.from("sge_managed_projects").update({
    status,
    supabase_url: "https://" + record.project_ref + ".supabase.co",
    publishable_key: publishableKey,
    secret_key_secret_id: secretKeyId,
    health: healthSummary,
    last_checked_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }).eq("id", record.id).select("id,project_ref,project_name,organization_slug,organization_name,organization_plan,region,compute_instance_size,status,health,last_checked_at").single();
  if (updateError) throw updateError;

  return {
    project: {
      ...updated,
      supabase_url: "https://" + record.project_ref + ".supabase.co",
      publishable_key: publishableKey
    }
  };
}

async function getStatus(userId: string) {
  const config = await getConfig();
  const [connections, projects] = await Promise.all([
    admin.from("sge_database_connections").select("id,label,granted_scopes,project_refs,token_expires_at,revoked_at,created_at")
      .eq("owner_user_id", userId).is("revoked_at", null).order("created_at", { ascending: false }),
    admin.from("sge_managed_projects").select("id,connection_id,project_ref,organization_slug,organization_name,organization_plan,project_name,region,compute_instance_size,status,health,last_checked_at,created_at")
      .eq("owner_user_id", userId).order("created_at", { ascending: false })
  ]);
  if (connections.error) throw connections.error;
  if (projects.error) throw projects.error;
  return {
    configured: !!config,
    redirect_uri: config?.oauth_redirect_uri || functionCallbackUrl(),
    return_origin: config?.return_url || null,
    connections: connections.data || [],
    projects: projects.data || []
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });

  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("action") === "callback") {
    try { return await handleOAuthCallback(req); }
    catch (_) { return new Response("Não foi possível concluir a ligação OAuth. Volta ao SGE e tenta novamente.", { status: 500 }); }
  }

  if (req.method !== "POST") return json(req, 405, { error: "Método não permitido." });

  try {
    const body = await req.json().catch(() => ({}));
    const action = clean(body.action, 60);
    const { user } = await requireVip(req);

    if (action === "configure") {
      return json(req, 200, await configureOAuth(req, body, user.id));
    }

    const config = await requireConfigured();
    sameOrigin(req, String(config.return_url));

    if (action === "status") return json(req, 200, await getStatus(user.id));
    if (action === "connect") return json(req, 200, await startOAuth(req, user.id));

    const connectionId = clean(body.connection_id, 80);
    const connection = await getOwnedConnection(connectionId, user.id);

    if (action === "organizations") {
      return json(req, 200, { organizations: await listOrganizations(connection) });
    }
    if (action === "regions") {
      return json(req, 200, { regions: await listRegions(connection, clean(body.organization_slug, 100)) });
    }
    if (action === "create_project") {
      return json(req, 201, await createProject(connection, user.id, body));
    }
    if (action === "refresh_project") {
      return json(req, 200, await refreshProject(connection, user.id, clean(body.project_id, 80)));
    }

    return json(req, 400, { error: "Acção desconhecida." });
  } catch (error) {
    const status = Number((error as any)?.status) || 500;
    const message = error instanceof Error ? error.message : "Erro interno do provisionador.";
    return json(req, status, { error: status >= 500 ? "O provisionador encontrou um erro. Consulta o estado e tenta novamente." : message });
  }
});
