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

const REQUEST_CONTEXT = Symbol("sge-provisioner-request-context");
function requestContext(owner: Json) {
  const holder = owner as any;
  if (!holder[REQUEST_CONTEXT]) {
    Object.defineProperty(holder, REQUEST_CONTEXT, {
      value: { config: null as Json | null, secrets: new Map<string, Promise<string>>(), accessToken: null as Promise<string> | null },
      configurable: false
    });
  }
  return holder[REQUEST_CONTEXT] as {
    config: Json | null;
    secrets: Map<string, Promise<string>>;
    accessToken: Promise<string> | null;
  };
}
function bindRequestConfig(owner: Json, config: Json) {
  requestContext(owner).config = config;
}

const BASE_MIGRATION_SOURCE_COMMIT = "e68a307125fe4cb182e4f771e50687c61fad2a72";
const MIGRATION_SOURCE_COMMIT = "958f9480f1311331859bf5429dfee102b94821a2";
const REALTIME_ACCESS_MIGRATION_SOURCE_COMMIT = "429f817214157821aecb3b2fbf82999b29e19696";
const EDGE_FUNCTION_SOURCE_COMMIT = "c68adb54ef8b7ff355dc98a08a13fa44abd22e20";
const LEGACY_ONLY_MIGRATION_PATHS = new Set([
  "supabase/migrations/20261221094229_validate_current_student_identity.sql",
  "supabase/migrations/20261222203221_sge_flexible_note_permissions_and_audit.sql"
]);
const MIGRATION_PATHS = [
  "supabase/migrations/20261220000841_mcn_rebuild_01_academic_history_tables.sql",
  "supabase/migrations/20261220000848_mcn_rebuild_02_academic_year_and_core_tables.sql",
  "supabase/migrations/20261220000857_mcn_rebuild_03_operational_and_application_tables.sql",
  "supabase/migrations/20261220000915_mcn_rebuild_04_primary_and_unique_constraints.sql",
  "supabase/migrations/20261220000931_mcn_rebuild_05_check_constraints.sql",
  "supabase/migrations/20261220000943_mcn_rebuild_06_foreign_key_constraints.sql",
  "supabase/migrations/20261220001006_mcn_rebuild_07_extensions_and_secondary_indexes.sql",
  "supabase/migrations/20261220001030_mcn_functions_private_01.sql",
  "supabase/migrations/20261220001045_mcn_functions_private_02_security_helpers.sql",
  "supabase/migrations/20261220001052_mcn_functions_private_03.sql",
  "supabase/migrations/20261220001054_mcn_functions_private_04.sql",
  "supabase/migrations/20261220001056_mcn_functions_private_05.sql",
  "supabase/migrations/20261220001059_mcn_functions_private_06.sql",
  "supabase/migrations/20261220001102_mcn_functions_private_07.sql",
  "supabase/migrations/20261220001114_mcn_functions_public_01.sql",
  "supabase/migrations/20261220001117_mcn_functions_public_02.sql",
  "supabase/migrations/20261220001119_mcn_functions_public_03.sql",
  "supabase/migrations/20261220001121_mcn_functions_public_04.sql",
  "supabase/migrations/20261220001123_mcn_functions_public_05.sql",
  "supabase/migrations/20261220001126_mcn_functions_public_06.sql",
  "supabase/migrations/20261220001128_mcn_functions_public_07.sql",
  "supabase/migrations/20261220001130_mcn_functions_public_08.sql",
  "supabase/migrations/20261220001133_mcn_functions_public_09.sql",
  "supabase/migrations/20261220001136_mcn_functions_public_10.sql",
  "supabase/migrations/20261220001143_mcn_functions_public_11.sql",
  "supabase/migrations/20261220001145_mcn_functions_public_12.sql",
  "supabase/migrations/20261220001147_mcn_functions_public_13.sql",
  "supabase/migrations/20261220001149_mcn_functions_public_14.sql",
  "supabase/migrations/20261220001151_mcn_functions_public_15.sql",
  "supabase/migrations/20261220001153_mcn_functions_public_16.sql",
  "supabase/migrations/20261220001155_mcn_functions_public_17.sql",
  "supabase/migrations/20261220001158_mcn_functions_public_18.sql",
  "supabase/migrations/20261220001200_mcn_functions_public_19.sql",
  "supabase/migrations/20261220001202_mcn_functions_public_20.sql",
  "supabase/migrations/20261220001217_mcn_rebuild_08_private_council_decisions_schema.sql",
  "supabase/migrations/20261220001223_mcn_functions_public_21.sql",
  "supabase/migrations/20261220001224_mcn_functions_public_22.sql",
  "supabase/migrations/20261220001227_mcn_functions_public_23.sql",
  "supabase/migrations/20261220001229_mcn_functions_public_24.sql",
  "supabase/migrations/20261220001231_mcn_functions_public_25.sql",
  "supabase/migrations/20261220001233_mcn_functions_public_26.sql",
  "supabase/migrations/20261220001236_mcn_functions_public_27.sql",
  "supabase/migrations/20261220001238_mcn_functions_public_28.sql",
  "supabase/migrations/20261220001256_mcn_rebuild_09_triggers_public_and_auth.sql",
  "supabase/migrations/20261220001318_mcn_rebuild_10_rls_policies_public_and_private.sql",
  "supabase/migrations/20261220001349_mcn_rebuild_11_function_execute_privileges.sql",
  "supabase/migrations/20261220001405_mcn_rebuild_12_exact_function_acl_reconciliation.sql",
  "supabase/migrations/20261220001443_mcn_rebuild_13_restrict_private_trigger_function_execution.sql",
  "supabase/migrations/20261220001458_mcn_rebuild_14_exact_table_privilege_reconciliation.sql",
  "supabase/migrations/20261220001519_mcn_rebuild_15_exact_identity_sequence_privileges.sql",
  "supabase/migrations/20261220001557_mcn_rebuild_16_restore_anon_audit_sequence_update.sql",
  "supabase/migrations/20261220103052_enable_sge_realtime_publication.sql",
  "supabase/migrations/20261221094229_validate_current_student_identity.sql",
  "supabase/migrations/20261221210157_bloqueio_notas_professores.sql",
  "supabase/migrations/20261222120000_academic_history_validate_current_student_name.sql",
  "supabase/migrations/20261222175442_sge_minipauta_scoped_note_sync.sql",
  "supabase/migrations/20261222181606_sge_note_field_level_sync_and_least_privilege.sql",
  "supabase/migrations/20261222181755_sge_note_sync_input_validation.sql",
  "supabase/migrations/20261222183303_sge_minipauta_partial_field_sync.sql",
  "supabase/migrations/20261222183705_sge_minipauta_server_timestamp_partial_updates.sql",
  "supabase/migrations/20261222203221_sge_flexible_note_permissions_and_audit.sql",
  "supabase/migrations/20261222235900_sge_incremental_sync_change_log.sql",
  "supabase/migrations/20261223010000_academic_year_archive_storage.sql",
  "supabase/migrations/20261223020000_academic_year_restore_transaction.sql",
  "supabase/migrations/20261223030000_academic_year_preventive_recovery.sql",
  "supabase/migrations/20261223050000_school_insignia_storage_policies.sql",
  "supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql",
  "supabase/migrations/20261223130000_sge_minipautas_global_edit_lock.sql",
  "supabase/migrations/20261223130745_sge_supabase_read_optimization.sql",
  "supabase/migrations/20261223131022_remove_unused_academic_history_enrollments_student_idx.sql",
  "supabase/migrations/20261223131125_optimize_sge_sync_change_watermark.sql",
  "supabase/migrations/20261223131914_remove_unselective_notas_year_index.sql",
  "supabase/migrations/20261223131951_academic_year_local_zip_only.sql",
  "supabase/migrations/20261223132039_restore_notes_year_id_index_after_rls_plan_check.sql",
  "supabase/migrations/20261223132058_notes_year_expression_stats_without_index.sql",
  "supabase/migrations/20261224120000_sge_public_rls_and_client_privilege_hardening.sql",
  "supabase/migrations/20261224140000_sge_vip_database_authorization_hardening.sql",
  "supabase/migrations/20261224141000_sge_vip_profile_scope_guard.sql",
  "supabase/migrations/20261224180000_sge_vip_log_consumption_control.sql",
  "supabase/migrations/20261224201136_sge_database_manager_control_plane.sql",
  "supabase/migrations/20261224201146_sge_database_manager_sequence_privileges.sql",
  "supabase/migrations/20261224201247_sge_database_manager_schema_status.sql",
  "supabase/migrations/20261224202955_sge_selective_database_transfer_rpc.sql",
  "supabase/migrations/20261224211820_sge_database_manager_delete_secret.sql",
  "supabase/migrations/20261224214028_sge_seed_reset_generation_state.sql",
  "supabase/migrations/20261225090000_sge_reset_generation_rpc.sql",
  "supabase/migrations/20261225120000_sge_integral_backup_restore.sql",
  "supabase/migrations/20261225205614_sge_restore_auth_reference_sanitization.sql",
  "supabase/migrations/20261225205738_sge_restore_profile_reference_sanitization.sql",
  "supabase/migrations/20261225213032_sge_backup_restore_resume_progress.sql",
  "supabase/migrations/20261225213154_sge_backup_restore_stage_idempotency.sql",
  "supabase/migrations/20261226010000_sge_restore_allow_missing_profiles.sql",
  "supabase/migrations/20261226100000_reduce_redundant_log_control_requests.sql",
  "supabase/migrations/20261226110000_academic_history_director_name.sql",
  "supabase/migrations/20261227232000_enable_realtime_access_control_tables.sql",
  "supabase/migrations/20261228223000_restore_auth_vip_profile_trigger.sql"
];

function migrationSourceCommitForPath(path: string) {
  if (path === "supabase/migrations/20261227232000_enable_realtime_access_control_tables.sql") {
    return REALTIME_ACCESS_MIGRATION_SOURCE_COMMIT;
  }
  const filename = path.split("/").pop() || path;
  const timestamp = Number(filename.slice(0, 14));
  return (Number.isFinite(timestamp) && timestamp < 20261220100000) ||
    LEGACY_ONLY_MIGRATION_PATHS.has(path)
    ? BASE_MIGRATION_SOURCE_COMMIT
    : MIGRATION_SOURCE_COMMIT;
}

type Json = Record<string, any>;

function corsHeaders(req: Request) {
  const origin = req.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "600",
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

function safeErrorDiagnostic(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error || "unknown error");
  return raw
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]")
    .replace(/Basic\s+[A-Za-z0-9+/=._-]+/gi, "Basic [redacted]")
    .replace(/(["']?(?:access_token|refresh_token|client_secret|secret_key|secret|password|authorization|code_verifier|authorization_code|oauth_code|api_key|apikey|private_key)["']?\s*[:=]\s*["']?)[^"'&,\s}]+/gi, "$1[redacted]")
    .slice(0, 400);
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
  return SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/" + FUNCTION_NAME;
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
  // Vault enforces unique secret names; every stored value needs its own identifier.
  const uniqueName = clean(name, 180) + "-" + crypto.randomUUID();
  const { data, error } = await admin.rpc("sge_db_manager_store_secret", {
    p_secret: value,
    p_name: uniqueName
  });
  if (error || !data) throw error || new Error("Não foi possível guardar um segredo no Vault.");
  return String(data);
}

async function readSecret(id: string, owner?: Json) {
  const context = owner ? requestContext(owner) : null;
  const cached = context?.secrets.get(id);
  if (cached) return await cached;
  const pending = (async () => {
    const { data, error } = await admin.rpc("sge_db_manager_read_secret", { p_secret_id: id });
    if (error || typeof data !== "string" || !data) throw error || new Error("Segredo não encontrado.");
    return data;
  })();
  if (context) context.secrets.set(id, pending);
  try {
    return await pending;
  } catch (error) {
    if (context) context.secrets.delete(id);
    throw error;
  }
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

async function startOAuth(req: Request, userId: string, configOverride?: Json) {
  const config = configOverride || await requireConfigured();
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
  try {
    if (url.searchParams.get("error")) return redirectResult(returnOrigin, "cancelled");

    const code = clean(url.searchParams.get("code"), 2000);
    if (!code) return redirectResult(returnOrigin, "failed");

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

  await admin.from("sge_database_audit_log").insert({
    owner_user_id: pending.owner_user_id,
    action: "oauth_connected",
    resource_type: "connection",
    resource_id: connection.id,
    metadata: { scopes: tokenData.scope || "", project_refs_limited: Array.isArray(tokenData.project_refs) }
  });

    return redirectResult(returnOrigin, "connected", connection.id);
  } finally {
    try { await deleteSecret(pending.code_verifier_secret_id); } catch (_) {}
  }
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
  const context = requestContext(connection);
  if (context.accessToken) return await context.accessToken;
  const pendingAccessToken = (async () => {
    const expires = Date.parse(String(connection.token_expires_at || ""));
    if (Number.isFinite(expires) && expires > Date.now() + 90_000) {
      return await readSecret(connection.access_token_secret_id, connection);
    }
    if (!connection.refresh_token_secret_id) fail("A ligação Supabase expirou. Volta a autorizar a aplicação.", 401);

    const config = context.config || await requireConfigured();
    context.config = config;
    const [clientSecret, refreshToken] = await Promise.all([
      readSecret(config.oauth_client_secret_id, connection),
      readSecret(connection.refresh_token_secret_id, connection)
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
    context.secrets.set(connection.refresh_token_secret_id, Promise.resolve(String(data.refresh_token)));
    await updateSecret(connection.access_token_secret_id, data.access_token);
    context.secrets.set(connection.access_token_secret_id, Promise.resolve(String(data.access_token)));
    await admin.from("sge_database_connections").update({
      token_expires_at: new Date(Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000).toISOString(),
      granted_scopes: data.scope ? String(data.scope).split(/\s+/).filter(Boolean) : connection.granted_scopes,
      project_refs: Object.prototype.hasOwnProperty.call(data, "project_refs")
        ? data.project_refs
        : connection.project_refs,
      updated_at: new Date().toISOString()
    }).eq("id", connection.id);
    return String(data.access_token);
  })();
  context.accessToken = pendingAccessToken;
  try {
    return await pendingAccessToken;
  } catch (error) {
    context.accessToken = null;
    throw error;
  }
}

function assertProjectGrant(connection: Json, path: string, method = "GET") {
  const grantedRefs = connection.project_refs;
  if (grantedRefs === null || grantedRefs === undefined) return;
  if (!Array.isArray(grantedRefs) || grantedRefs.some((ref: unknown) => typeof ref !== "string")) {
    fail("A autorização Supabase tem uma lista de projectos inválida. Volta a ligar a conta.", 403);
  }

  const normalizedPath = path.split("?")[0];
  if (normalizedPath === "/projects" && method.toUpperCase() === "POST") {
    fail("Esta autorização está limitada a projectos específicos e não permite criar projectos novos. Volta a autorizar e escolhe \"All current and future projects\".", 403);
  }

  const match = normalizedPath.match(/^\/projects\/([^/]+)(?:\/|$)/);
  if (!match) return;
  let projectRef = "";
  try { projectRef = decodeURIComponent(match[1]); } catch (_) {
    fail("A referência do projecto no pedido é inválida.", 400);
  }
  if (!grantedRefs.includes(projectRef)) {
    fail("A autorização Supabase não inclui o projecto " + projectRef + ". Volta a autorizar e inclui este projecto.", 403);
  }
}

async function managementRequest(connection: Json, path: string, init: RequestInit = {}) {
  assertProjectGrant(connection, path, init.method || "GET");
  const token = await accessToken(connection);
  const response = await fetch(API_BASE + path, {
    ...init,
    headers: {
      "Authorization": "Bearer " + token,
      "Accept": "application/json",
      ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = clean(payload.message || payload.error_description || "A Management API rejeitou o pedido.", 500);
    const mappedStatus = response.status === 429 ? 429 : response.status >= 500 ? 502 : response.status;
    fail("Supabase Management API (" + response.status + "): " + message, mappedStatus);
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

async function listExistingProjects(connection: Json) {
  requireScopes(connection, ["projects:read", "organizations:read"]);
  const [data, organizations] = await Promise.all([
    managementRequest(connection, "/projects"),
    listOrganizations(connection)
  ]);
  const rows = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
  const organizationById = new Map(organizations.map((org: Json) => [org.id, org]));
  return rows.map((project: Json) => {
    const organization = organizationById.get(clean(project.organization_id || project.organization?.id, 100));
    const organizationSlug = clean(
      project.organization_slug || project.organization?.slug || organization?.slug,
      100
    );
    return {
      id: clean(project.id || project.ref, 100),
      ref: clean(project.ref || project.id, 100),
      name: clean(project.name || project.ref || project.id, 160),
      organization_slug: organizationSlug,
      region: clean(project.region, 80),
      status: clean(project.status, 80)
    };
  }).filter((project: Json) => /^[a-z0-9]{20}$/i.test(project.ref));
}

async function registerExistingProject(connection: Json, userId: string, projectRef: string) {
  requireScopes(connection, ["projects:read", "organizations:read", "secrets:read"]);
  if (!/^[a-z0-9]{20}$/i.test(projectRef)) fail("Referência do projecto Supabase inválida.");
  const available = await listExistingProjects(connection);
  const projectInfo = available.find((item: Json) => item.ref === projectRef);
  if (!projectInfo) fail("O projecto não aparece entre os projectos autorizados nesta ligação. Confirma o acesso OAuth e volta a autorizar se necessário.", 403);
  if (!projectInfo.organization_slug) fail("A Supabase não devolveu a organização do projecto; não é seguro registá-lo automaticamente.", 502);

  const { data: existing, error: existingError } = await admin.from("sge_managed_projects")
    .select("id,owner_user_id,connection_id,project_ref")
    .eq("project_ref", projectRef).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    if (existing.owner_user_id !== userId || existing.connection_id !== connection.id) {
      fail("Este projecto já está associado a outra ligação do gestor. Não vou substituir essa associação automaticamente.", 409);
    }
    return await refreshProject(connection, userId, existing.id);
  }

  const organization = await getOrganizationDetails(connection, projectInfo.organization_slug);
  const status = projectInfo.status === "ACTIVE_HEALTHY" ? "active" :
    ["INIT_FAILED", "RESTORE_FAILED"].includes(projectInfo.status) ? "failed" : "provisioning";
  const { data: record, error } = await admin.from("sge_managed_projects").insert({
    owner_user_id: userId,
    connection_id: connection.id,
    project_ref: projectRef,
    organization_slug: projectInfo.organization_slug,
    organization_name: clean(organization.name || projectInfo.organization_slug, 160),
    organization_plan: clean(organization.plan || organization.subscription_plan || "", 80) || null,
    project_name: projectInfo.name,
    region: projectInfo.region || "unknown",
    status,
    health: {
      platform_status: projectInfo.status || "UNKNOWN",
      schema_status: "not_installed",
      provisioning_status: "pending",
      imported_existing_project: true
    }
  }).select("id").single();
  if (error || !record) {
    if (error?.code === "23505") fail("O projecto já foi registado entretanto. Actualiza a lista de projectos geridos.", 409);
    throw error || new Error("Não foi possível registar o projecto existente no gestor.");
  }

  await admin.from("sge_database_audit_log").insert({
    owner_user_id: userId,
    action: "existing_project_registered",
    resource_type: "project",
    resource_id: projectRef,
    metadata: { organization_slug: projectInfo.organization_slug, source: "supabase_management_api" }
  });

  if (status === "active") return await refreshProject(connection, userId, record.id);
  const { data: saved, error: savedError } = await admin.from("sge_managed_projects")
    .select("id,project_ref,project_name,organization_slug,organization_name,organization_plan,region,status,health")
    .eq("id", record.id).single();
  if (savedError) throw savedError;
  return { project: { ...saved, supabase_url: "https://" + projectRef + ".supabase.co", publishable_key: null } };
}

async function getOrganizationDetails(connection: Json, organizationSlug: string) {
  requireScopes(connection, ["organizations:read"]);
  if (!/^[a-z0-9_-]{3,100}$/i.test(organizationSlug)) fail("Organização inválida.");
  return await managementRequest(connection, "/organizations/" + encodeURIComponent(organizationSlug));
}

async function listRegions(connection: Json, organizationSlug: string) {
  requireScopes(connection, ["projects:read", "organizations:read"]);
  if (!/^[a-z0-9_-]{3,100}$/i.test(organizationSlug)) fail("Organização inválida.");
  const [data, organization] = await Promise.all([
    managementRequest(connection, "/projects/available-regions?organization_slug=" + encodeURIComponent(organizationSlug)),
    getOrganizationDetails(connection, organizationSlug)
  ]);
  const all = data?.all || {};
  const specific = Array.isArray(all.specific) ? all.specific : [];
  const smart = Array.isArray(all.smartGroup) ? all.smartGroup : [];
  return {
    organization: {
      name: clean(organization.name || organizationSlug, 160),
      plan: clean(organization.plan, 80)
    },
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
  if (body.confirm_create !== true) fail("A criação do projecto exige confirmação explícita no SGE.", 409);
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
  const organizationDetails = await getOrganizationDetails(connection, organizationSlug);
  const organizationPlan = clean(organizationDetails.plan, 80).toLowerCase();
  if (!["free", "pro", "team", "enterprise", "platform"].includes(organizationPlan)) {
    fail("Não foi possível confirmar o plano da organização seleccionada.");
  }
  if (organizationPlan === "free" && size) {
    fail("No plano Free, deixa a Supabase escolher a computação predefinida; não envies desired_instance_size.");
  }

  const regions = await listRegions(connection, organizationSlug);
  if (!regions.specific.some((item: Json) => item.code === region)) fail("A região seleccionada não está disponível para esta organização.");

  const dbPassword = makeDatabasePassword();
  const dbPasswordSecretId = await storeSecret(dbPassword, "sge-managed-db-password-" + crypto.randomUUID());
  const payload: Json = {
    name,
    organization_slug: organizationSlug,
    db_pass: dbPassword,
    region_selection: { code: region, type: "specific" }
  };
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
    organization_name: organizationDetails.name || organization.name,
    organization_plan: organizationPlan,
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
    ...(record.health && typeof record.health === "object" ? record.health : {}),
    platform_status: projectInfo.status || "UNKNOWN",
    services: healthValues.map((service: Json) => ({
      name: clean(service.name || service.service, 80),
      status: clean(service.status, 80)
    })),
    schema_status: record.health?.schema_status || "not_installed",
    provisioning_status: record.health?.provisioning_status || "pending"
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
      healthSummary.key_status = "publishable_key_not_returned";
    } else {
      healthSummary.key_status = "available";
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

function stripOuterTransaction(sql: string) {
  const lines = sql.replace(/^\uFEFF/, "").split(/\r?\n/);
  const firstSql = lines.findIndex(line => {
    const value = line.trim();
    return value && !value.startsWith("--");
  });
  if (firstSql >= 0 && /^begin\s*;$/i.test(lines[firstSql].trim())) lines.splice(firstSql, 1);
  let lastSql = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const value = lines[i].trim();
    if (value && !value.startsWith("--")) { lastSql = i; break; }
  }
  if (lastSql >= 0 && /^commit\s*;$/i.test(lines[lastSql].trim())) lines.splice(lastSql, 1);
  return lines.join("\n").trim();
}

async function persistSchemaInstall(projectId: string, health: Json) {
  const { error } = await admin.from("sge_managed_projects")
    .update({ health, updated_at: new Date().toISOString() })
    .eq("id", projectId);
  if (error) throw error;
}

async function installSchema(connection: Json, userId: string, projectId: string) {
  requireScopes(connection, ["projects:read", "database:write"]);
  const { data: record, error } = await admin.from("sge_managed_projects")
    .select("*").eq("id", projectId).eq("owner_user_id", userId)
    .eq("connection_id", connection.id).maybeSingle();
  if (error) throw error;
  if (!record) fail("Projecto gerido não encontrado.", 404);
  if (record.status !== "active") fail("O projecto ainda não está ACTIVE_HEALTHY. Verifica primeiro o estado da plataforma.", 409);

  const health: Json = record.health && typeof record.health === "object" ? { ...record.health } : {};
  const previous: Json = health.schema_install && typeof health.schema_install === "object" ? health.schema_install : {};
  const applied: string[] = Array.isArray(previous.applied) ? previous.applied.filter((value: unknown) => typeof value === "string") : [];
  if (Array.isArray(previous.applied) && previous.applied.length && (previous.commit !== MIGRATION_SOURCE_COMMIT || previous.base_commit !== BASE_MIGRATION_SOURCE_COMMIT)) {
    fail("A versão do manifesto mudou depois do início da instalação. É necessária revisão antes de continuar.", 409);
  }
  if (health.schema_status === "installed" && MIGRATION_PATHS.every(path => applied.includes(path))) {
    return { progress: { applied: MIGRATION_PATHS.length, total: MIGRATION_PATHS.length, done: true, status: "completed" } };
  }
  if (health.schema_status === "installed" && applied.length === 0) {
    fail("O estado indica esquema instalado, mas não contém o manifesto aplicado. É necessária revisão antes de continuar.", 409);
  }
  if (applied.some(path => !MIGRATION_PATHS.includes(path))) fail("O progresso de migração contém referências inválidas.", 409);
  if (applied.length > 0 && MIGRATION_PATHS.slice(0, applied.length).some((path, index) => applied[index] !== path)) {
    fail("A sequência de migrações não coincide com o manifesto fixado.", 409);
  }

  if (previous.status === "ambiguous") {
    fail("A última chamada à Management API teve resultado incerto. Não vou repetir esta migração automaticamente; verifica o histórico de migrações do projecto antes de retomar.", 409);
  }
  const startedAt = Date.parse(String(previous.batch_started_at || ""));
  if (previous.status === "running" && Number.isFinite(startedAt)) {
    if (Date.now() - startedAt < 4 * 60 * 1000) {
      fail("Já existe um lote de instalação em execução. Aguarda alguns minutos antes de repetir.", 409);
    }
    previous.status = "ambiguous";
    previous.last_error = "A execução anterior terminou sem confirmar o último lote. Verifica o histórico de migrações no Dashboard antes de retomar.";
    previous.batch_started_at = null;
    health.schema_install = { ...previous };
    await persistSchemaInstall(record.id, health);
    fail(previous.last_error, 409);
  }

  const install: Json = {
    commit: MIGRATION_SOURCE_COMMIT,
    base_commit: BASE_MIGRATION_SOURCE_COMMIT,
    total: MIGRATION_PATHS.length,
    applied,
    status: "running",
    batch_started_at: new Date().toISOString(),
    last_error: null
  };
  health.schema_install = install;
  await persistSchemaInstall(record.id, health);

  const batch = MIGRATION_PATHS.slice(applied.length, applied.length + 3);
  for (const migrationPath of batch) {
    const filename = migrationPath.split("/").pop() || migrationPath;
    let migrationRequestStarted = false;
    try {
      const migrationSourceCommit = migrationSourceCommitForPath(migrationPath);
      const rawUrl = "https://raw.githubusercontent.com/macrinos/SistemaDeGestaoNdimbastico/" +
        migrationSourceCommit + "/" + migrationPath;
      const response = await fetch(rawUrl, { headers: { "Accept": "text/plain" } });
      if (!response.ok) throw new Error("Não foi possível obter " + filename + " do repositório fixado (HTTP " + response.status + ").");
      const originalSql = await response.text();
      if (!originalSql.trim()) throw new Error("A migração " + filename + " está vazia.");
      const query = stripOuterTransaction(originalSql);
      if (!query) throw new Error("A migração " + filename + " não contém SQL executável.");

      const idempotencyKey = await sha256Base64Url(record.project_ref + ":" + filename);
      migrationRequestStarted = true;
      await managementRequest(connection, "/projects/" + encodeURIComponent(record.project_ref) + "/database/migrations", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ name: filename.replace(/\.sql$/i, ""), query })
      });
      migrationRequestStarted = false;

      applied.push(migrationPath);
      install.applied = applied;
      install.status = "running";
      install.batch_started_at = new Date().toISOString();
      health.schema_install = { ...install };
      await persistSchemaInstall(record.id, health);
    } catch (migrationError) {
      const errorStatus = Number((migrationError as any)?.status) || 0;
      const ambiguous = migrationRequestStarted && (errorStatus === 0 || errorStatus === 408 || errorStatus >= 500);
      install.applied = applied;
      install.status = ambiguous ? "ambiguous" : "failed";
      install.last_error = filename + ": " + clean(migrationError instanceof Error ? migrationError.message : "Falha desconhecida.", 500);
      install.batch_started_at = null;
      health.schema_install = { ...install };
      await persistSchemaInstall(record.id, health);
      return {
        progress: { applied: applied.length, total: MIGRATION_PATHS.length, done: false, status: install.status, last_error: install.last_error }
      };
    }
  }

  const done = applied.length === MIGRATION_PATHS.length;
  install.status = done ? "completed" : "pending";
  install.batch_started_at = null;
  install.last_error = null;
  health.schema_install = { ...install };
  health.schema_status = done ? "installed" : "installing";
  health.provisioning_status = done ? "database_ready" : "installing_database";
  await persistSchemaInstall(record.id, health);

  return {
    progress: {
      applied: applied.length,
      total: MIGRATION_PATHS.length,
      done,
      status: install.status,
      next_batch_size: Math.min(3, MIGRATION_PATHS.length - applied.length)
    }
  };
}

async function fetchPinnedEdgeFunctionFile(path: string) {
  const url = "https://raw.githubusercontent.com/macrinos/SistemaDeGestaoNdimbastico/" +
    EDGE_FUNCTION_SOURCE_COMMIT + "/" + path;
  const response = await fetch(url, { headers: { "Accept": "text/plain" } });
  if (!response.ok) throw new Error("Não foi possível obter a Edge Function " + path + " (HTTP " + response.status + ").");
  return await response.text();
}

async function fetchPinnedMigrationFile(path: string) {
  const sourceCommit = migrationSourceCommitForPath(path);
  const url = "https://raw.githubusercontent.com/macrinos/SistemaDeGestaoNdimbastico/" +
    sourceCommit + "/" + path;
  const response = await fetch(url, { headers: { "Accept": "text/plain" } });
  if (!response.ok) throw new Error("Não foi possível obter a migração " + path + " (HTTP " + response.status + ").");
  return await response.text();
}

async function buildManualSqlExport() {
  const migrations = new Array<string>(MIGRATION_PATHS.length);
  let nextIndex = 0;
  const workers = Array.from({ length: 6 }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= MIGRATION_PATHS.length) return;
      const migrationPath = MIGRATION_PATHS[index];
      const filename = migrationPath.split("/").pop() || migrationPath;
      const originalSql = await fetchPinnedMigrationFile(migrationPath);
      if (!originalSql.trim()) fail("A migração " + filename + " está vazia.", 502);
      if (/^\\(?:i|ir|include|connect|copy|quit)\b/im.test(originalSql)) {
        fail("A migração " + filename + " contém comandos psql incompatíveis com o SQL Editor.", 409);
      }
      const query = stripOuterTransaction(originalSql);
      if (!query) fail("A migração " + filename + " não contém SQL executável.", 502);
      // Always terminate the final SQL statement in each migration before concatenating the next one.
      const terminatedQuery = query.trimEnd().replace(/;+$/, "") + ";";
      migrations[index] = "-- ============================================================\n-- " + filename + "\n-- ============================================================\n" + terminatedQuery + "\n";
    }
  });
  await Promise.all(workers);

  const preflight = `-- PREPARAÇÃO MANUAL DA BASE DE DADOS SGE
-- Fonte das migrações base/reconstrução: ${BASE_MIGRATION_SOURCE_COMMIT}
-- Fonte das migrações incrementais e Edge Functions: ${MIGRATION_SOURCE_COMMIT}
-- Migrações: ${MIGRATION_PATHS.length}
-- ATENÇÃO: executar APENAS num projecto Supabase NOVO e vazio.
-- Não executar na MCN, na base activa, nem numa base com dados.
-- As migrações também criam/configuram os buckets Storage e as respectivas políticas.
-- As Edge Functions e a conta VIP são instaladas/validadas separadamente pelo gestor SGE.
-- Esta via usa um marcador SGE próprio; não escreve no histórico interno de migrações Supabase.
-- Não executar "supabase db push" nesta base sem reconciliar primeiro esse histórico.

DO $sge_manual_preflight$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  ) THEN
    RAISE EXCEPTION 'O schema public não está vazio. A instalação manual só pode ser executada num projecto Supabase novo e sem tabelas de aplicação.';
  END IF;

END;
$sge_manual_preflight$;

`;
  const verification = `
-- Verificação final: só grava o marcador se os componentes essenciais existirem.
DO $sge_manual_verify$
DECLARE
  v_table text;
  v_required text[] := ARRAY[
    'cfg', 'config', 'school_settings', 'alunos',
    'academic_history_students', 'academic_history_curricula',
    'academic_history_imports', 'academic_history_curriculum_disciplines',
    'academic_history_import_rows', 'academic_history_import_row_archive',
    'academic_history_student_links', 'academic_history_enrollments',
    'academic_history_grades', 'notas', 'historico',
    'certificado_medias_ciclo', 'estatisticas_escolares',
    'operational_academic_years', 'operational_year_import_batches',
    'operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches',
    'operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews',
    'users', 'profiles', 'teachers', 'teacher_permissions',
    'sge_system_reset_state', 'sge_sync_changes',
    'sge_database_manager_config', 'sge_database_oauth_states',
    'sge_database_connections', 'sge_managed_projects',
    'sge_database_transfer_jobs', 'sge_database_audit_log',
    'sge_data_transfer_audit'
  ];
  v_transfer_tables text[] := ARRAY[
    'cfg', 'config', 'school_settings', 'alunos',
    'academic_history_students', 'academic_history_curricula',
    'academic_history_imports', 'academic_history_curriculum_disciplines',
    'academic_history_import_rows', 'academic_history_import_row_archive',
    'academic_history_student_links', 'academic_history_enrollments',
    'academic_history_grades', 'notas', 'historico',
    'certificado_medias_ciclo', 'estatisticas_escolares',
    'operational_academic_years', 'operational_year_import_batches',
    'operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches',
    'operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_required LOOP
    IF to_regclass(format('public.%I', v_table)) IS NULL THEN
      RAISE EXCEPTION 'Falta a tabela obrigatória public.%', v_table;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid = to_regclass(format('public.%I', v_table))
        AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'A tabela public.% não tem RLS activo.', v_table;
    END IF;
    IF v_table = ANY (v_transfer_tables) AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_index i
      WHERE i.indrelid = to_regclass(format('public.%I', v_table))
        AND i.indisprimary
    ) THEN
      RAISE EXCEPTION 'A tabela de transferência public.% não tem chave primária.', v_table;
    END IF;
  END LOOP;

  IF to_regprocedure('private.is_admin_vip()') IS NULL THEN
    RAISE EXCEPTION 'A função private.is_admin_vip() não foi instalada.';
  END IF;
  IF to_regprocedure('public.sge_get_reset_generation()') IS NULL THEN
    RAISE EXCEPTION 'A RPC sge_get_reset_generation() não foi instalada.';
  END IF;
  IF to_regprocedure('public.sge_transfer_rows(text,jsonb,text)') IS NULL THEN
    RAISE EXCEPTION 'A RPC sge_transfer_rows(text,jsonb,text) não foi instalada.';
  END IF;
  FOREACH v_table IN ARRAY ARRAY['notas', 'profiles', 'teacher_permissions'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      RAISE EXCEPTION 'A tabela public.% não está na publicação supabase_realtime.', v_table;
    END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'school-assets' AND public = true
  ) THEN
    RAISE EXCEPTION 'O bucket público school-assets não foi configurado correctamente.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'academic-year-archives' AND public = false
  ) THEN
    RAISE EXCEPTION 'O bucket privado academic-year-archives não foi configurado correctamente.';
  END IF;
END;
$sge_manual_verify$;

CREATE TABLE public.sge_manual_installation_marker (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  source_commit text NOT NULL,
  migration_count integer NOT NULL CHECK (migration_count = ${MIGRATION_PATHS.length}),
  installed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sge_manual_installation_marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sge_manual_installation_marker FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sge_manual_installation_marker TO service_role;
INSERT INTO public.sge_manual_installation_marker (id, source_commit, migration_count)
VALUES (true, '${BASE_MIGRATION_SOURCE_COMMIT}:${MIGRATION_SOURCE_COMMIT}', ${MIGRATION_PATHS.length});

-- A instalação SQL terminou. No gestor SGE, utiliza "Verificar SQL manual"
-- para registar o estado no Control Plane e continuar com Edge Functions/Auth.
`;
  return {
    filename: "PREPARAR_NOVA_BASE_SGE.sql",
    source_commit: MIGRATION_SOURCE_COMMIT,
    migration_count: MIGRATION_PATHS.length,
    sql: "BEGIN;\n" + preflight + migrations.join("\n") + verification + "\nCOMMIT;\n"
  };
}

async function deployPinnedFunction(connection: Json, projectRef: string, slug: string, name: string, files: string[], hasImportMap: boolean) {
  const form = new FormData();
  for (const file of files) {
    const source = await fetchPinnedEdgeFunctionFile(file);
    if (!source.trim()) throw new Error("O ficheiro " + file + " está vazio.");
    const localName = file.split("/").pop() || file;
    form.append("file", new Blob([source], { type: "application/typescript" }), localName);
  }

  form.append("metadata", new Blob([JSON.stringify({
    name,
    entrypoint_path: "index.ts",
    ...(hasImportMap ? { import_map_path: "deno.json" } : {}),
    verify_jwt: true
  })], { type: "application/json" }));

  return await managementRequest(connection,
    "/projects/" + encodeURIComponent(projectRef) + "/functions/deploy?slug=" + encodeURIComponent(slug),
    { method: "POST", body: form });
}

async function installFunctions(connection: Json, userId: string, projectId: string) {
  requireScopes(connection, ["projects:read", "edge_functions:write"]);
  const { data: record, error } = await admin.from("sge_managed_projects")
    .select("*").eq("id", projectId).eq("owner_user_id", userId)
    .eq("connection_id", connection.id).maybeSingle();
  if (error) throw error;
  if (!record) fail("Projecto gerido não encontrado.", 404);
  if (record.status !== "active" || record.health?.schema_status !== "installed") {
    fail("Instala primeiro as migrações SGE e confirma que a plataforma está ACTIVE_HEALTHY.", 409);
  }

  const health: Json = record.health && typeof record.health === "object" ? { ...record.health } : {};
  const previous: Json = health.functions_install && typeof health.functions_install === "object" ? health.functions_install : {};
  const deployed: string[] = previous.commit === EDGE_FUNCTION_SOURCE_COMMIT && Array.isArray(previous.deployed)
    ? previous.deployed.filter((value: unknown) => typeof value === "string")
    : [];
  const functions = [
    {
      slug: "manage-users",
      name: "manage-users",
      files: [
        "supabase/functions/manage-users/index.ts",
        "supabase/functions/manage-users/deno.json"
      ],
      importMap: true
    },
    {
      slug: "reset-system",
      name: "reset-system",
      files: ["supabase/functions/reset-system/index.ts"],
      importMap: false
    }
  ];

  const install: Json = {
    commit: EDGE_FUNCTION_SOURCE_COMMIT,
    total: functions.length,
    deployed,
    status: "running",
    last_error: null
  };
  health.functions_install = install;
  await persistSchemaInstall(record.id, health);

  for (const fn of functions) {
    if (deployed.includes(fn.slug)) continue;
    try {
      const result = await deployPinnedFunction(connection, record.project_ref, fn.slug, fn.name, fn.files, fn.importMap);
      if (result.status !== "ACTIVE" || result.verify_jwt !== true) {
        throw new Error("A Edge Function " + fn.slug + " não ficou ACTIVE com verify_jwt=true.");
      }
      deployed.push(fn.slug);
      install.deployed = deployed;
      install.status = "running";
      install.last_error = null;
      health.functions_install = { ...install };
      await persistSchemaInstall(record.id, health);
      await admin.from("sge_database_audit_log").insert({
        owner_user_id: userId,
        action: "edge_function_deployed",
        resource_type: "project",
        resource_id: record.project_ref,
        metadata: { function: fn.slug, version: result.version || null }
      });
    } catch (deployError) {
      install.status = "failed";
      install.last_error = fn.slug + ": " + clean(deployError instanceof Error ? deployError.message : "Falha desconhecida.", 500);
      health.functions_install = { ...install };
      await persistSchemaInstall(record.id, health);
      return { progress: { deployed: deployed.length, total: functions.length, done: false, status: "failed", last_error: install.last_error } };
    }
  }

  install.status = "completed";
  health.functions_install = { ...install };
  health.functions_status = "installed";
  health.provisioning_status = "functions_ready";
  await persistSchemaInstall(record.id, health);
  return { progress: { deployed: deployed.length, total: functions.length, done: true, status: "completed" } };
}

async function projectAuthRequest(projectRef: string, secretKey: string, path: string, method = "GET", body?: Json) {
  const response = await fetch("https://" + projectRef + ".supabase.co/auth/v1" + path, {
    method,
    headers: {
      "apikey": secretKey,
      "Authorization": "Bearer " + secretKey,
      "Accept": "application/json",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = clean(payload.msg || payload.message || payload.error_description || "A API Auth rejeitou a operação.", 400);
    fail("Auth do projecto (" + response.status + "): " + message, response.status >= 500 ? 502 : response.status);
  }
  return payload;
}

async function projectRestRequest(projectRef: string, apiKey: string, path: string, accessToken?: string, method = "GET", body?: Json) {
  const response = await fetch("https://" + projectRef + ".supabase.co/rest/v1" + path, {
    method,
    headers: {
      "apikey": apiKey,
      "Authorization": "Bearer " + (accessToken || apiKey),
      "Accept": "application/json",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = clean(payload.message || payload.details || payload.hint || "A Data API rejeitou a verificação.", 400);
    fail("Data API do projecto (" + response.status + "): " + message, response.status >= 500 ? 502 : response.status);
  }
  return payload;
}

async function installAuthAndVip(connection: Json, userId: string, projectId: string, password: string) {
  requireScopes(connection, ["projects:read", "auth:write", "storage:read"]);
  if (!password || password.length < 6 || password.length > 128) fail("Introduz uma palavra-passe com pelo menos 6 e no máximo 128 caracteres.");
  const { data: record, error } = await admin.from("sge_managed_projects")
    .select("*").eq("id", projectId).eq("owner_user_id", userId)
    .eq("connection_id", connection.id).maybeSingle();
  if (error) throw error;
  if (!record) fail("Projecto gerido não encontrado.", 404);
  if (record.status !== "active" || record.health?.schema_status !== "installed" || record.health?.functions_status !== "installed") {
    fail("Conclui primeiro a instalação do esquema e das Edge Functions SGE.", 409);
  }
  const serviceStates = Array.isArray(record.health?.services) ? record.health.services : [];
  const unhealthyServices = serviceStates.filter((service: Json) => {
    const name = clean(service.name || service.service, 80).toLowerCase();
    return ["db", "database", "auth", "rest"].includes(name) && service.status !== "ACTIVE_HEALTHY";
  });
  if (unhealthyServices.length) {
    fail("Os serviços do projecto ainda não estão ACTIVE_HEALTHY: " +
      unhealthyServices.map((service: Json) => clean(service.name || service.service, 80)).join(", ") + ".", 409);
  }
  if (!record.secret_key_secret_id || !record.publishable_key) {
    fail("As chaves do projecto ainda não estão disponíveis. Actualiza o estado do projecto e confirma o âmbito secrets:read.", 409);
  }

  const secretKey = await readSecret(record.secret_key_secret_id, connection);
  const publishableKey = String(record.publishable_key);
  const appConfig = requestContext(connection).config || await requireConfigured();
  const returnOrigin = safeReturnOrigin(appConfig.return_url);

  await managementRequest(connection, "/projects/" + encodeURIComponent(record.project_ref) + "/config/auth", {
    method: "PATCH",
    body: JSON.stringify({
      site_url: returnOrigin,
      uri_allow_list: returnOrigin + "/**",
      disable_signup: true,
      external_email_enabled: true,
      refresh_token_rotation_enabled: true
    })
  });

  let userList = await projectAuthRequest(record.project_ref, secretKey, "/admin/users?page=1&per_page=100");
  let users = Array.isArray(userList.users) ? userList.users : [];
  let vipUser = users.find((item: Json) => clean(item.email, 254).toLowerCase() === VIP_EMAIL);

  if (!vipUser) {
    fail("A conta Administrador VIP não existe nesta base de dados. Por segurança, não será criada uma conta nova por esta janela.", 404);
  }

  const vipId = clean(vipUser.id, 80);
  if (!vipId) fail("A Auth API não devolveu o identificador do Administrador VIP.", 502);

  const profileParams = new URLSearchParams({
    select: "id,email,role,status",
    id: "eq." + vipId
  });
  const profiles = await projectRestRequest(
    record.project_ref,
    secretKey,
    "/profiles?" + profileParams.toString()
  );
  const profile = Array.isArray(profiles) ? profiles[0] : null;
  if (!profile || profile.role !== "admin" || profile.status !== "active" ||
      clean(profile.email, 254).toLowerCase() !== VIP_EMAIL) {
    fail("A conta Auth existe, mas o trigger não criou um perfil Administrador VIP activo. Não vou elevar privilégios automaticamente.", 409);
  }

  const loginWithPassword = async () => {
    const response = await fetch("https://" + record.project_ref + ".supabase.co/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "apikey": publishableKey, "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ email: VIP_EMAIL, password })
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  };

  // Primeiro verifica se a palavra-passe submetida já está activa. Isto torna
  // a operação repetível: se uma tentativa anterior actualizou a senha mas
  // falhou numa verificação posterior, a repetição não tenta gravar a mesma
  // senha novamente (o Auth pode rejeitá-la como same_password).
  let loginAttempt = await loginWithPassword();
  if (!loginAttempt.response.ok || !loginAttempt.data.access_token) {
    // As versões da Auth API não devolvem sempre o mesmo código para
    // credenciais inválidas. Qualquer rejeição 400/401 do login permite
    // tentar a actualização administrativa; erros de serviço (429/5xx)
    // continuam a abortar sem tocar na palavra-passe.
    if (loginAttempt.response.status !== 400 && loginAttempt.response.status !== 401) {
      fail("O Supabase não permitiu validar a palavra-passe submetida (HTTP " +
        loginAttempt.response.status + "). A palavra-passe não foi alterada.", 401);
    }

    const passwordUpdate = await projectAuthRequest(
      record.project_ref,
      secretKey,
      "/admin/users/" + encodeURIComponent(vipId),
      "PUT",
      { password }
    );
    const updatedVip = passwordUpdate?.user || passwordUpdate;
    if (!updatedVip || clean(updatedVip.id, 80) !== vipId) {
      fail("A API Auth não confirmou a actualização da palavra-passe da conta VIP.", 502);
    }

    loginAttempt = await loginWithPassword();
    if (!loginAttempt.response.ok || !loginAttempt.data.access_token) {
      fail("A palavra-passe foi actualizada, mas o Supabase não confirmou o início de sessão. A conta VIP foi preservada; verifica a política de autenticação do projecto.", 401);
    }
  }
  const loginData = loginAttempt.data;

  const generation = await projectRestRequest(
    record.project_ref,
    publishableKey,
    "/rpc/sge_get_reset_generation",
    loginData.access_token,
    "POST",
    {}
  );
  const cfgRows = await projectRestRequest(
    record.project_ref,
    publishableKey,
    "/cfg?select=*&limit=1",
    loginData.access_token
  );
  if (!Array.isArray(cfgRows)) fail("A leitura autenticada de cfg devolveu um formato inesperado.", 502);

  const transferProbeResponse = await fetch("https://" + record.project_ref + ".supabase.co/rest/v1/rpc/sge_transfer_rows", {
    method: "POST",
    headers: {
      "apikey": publishableKey,
      "Authorization": "Bearer " + loginData.access_token,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify({
      p_table_name: "__sge_capability_probe__",
      p_rows: [],
      p_conflict_mode: "skip"
    })
  });
  const transferProbePayload = await transferProbeResponse.json().catch(() => ({}));
  const transferProbeMessage = clean(transferProbePayload.message || transferProbePayload.details || "", 400);
  if (transferProbeResponse.status !== 400 || !transferProbeMessage.includes("Tabela não autorizada")) {
    fail("A RPC VIP de transferência selectiva não passou no teste de capacidade/autorização.", 409);
  }

  const manageUsersResponse = await fetch("https://" + record.project_ref + ".supabase.co/functions/v1/manage-users", {
    method: "POST",
    headers: {
      "apikey": publishableKey,
      "Authorization": "Bearer " + loginData.access_token,
      "Content-Type": "application/json",
      "x-client-info": "sge-auth-validation/1 sge-generation=" + String(generation),
      "x-sge-generation": String(generation)
    },
    body: JSON.stringify({ action: "list" })
  });
  const manageUsersPayload = await manageUsersResponse.json().catch(() => ({}));
  if (!manageUsersResponse.ok) {
    fail("A Edge Function manage-users não passou no teste autenticado VIP (HTTP " + manageUsersResponse.status + ").", 409);
  }

  const buckets = await managementRequest(connection, "/projects/" + encodeURIComponent(record.project_ref) + "/storage/buckets");
  const bucketRows = Array.isArray(buckets) ? buckets : Array.isArray(buckets?.data) ? buckets.data : [];
  const bucketNames = bucketRows.map((bucket: Json) => clean(bucket.name, 120));
  const requiredBuckets = ["academic-year-archives", "school-assets"];
  const missingBuckets = requiredBuckets.filter(name => !bucketNames.includes(name));
  if (missingBuckets.length) fail("A Storage não contém os buckets esperados: " + missingBuckets.join(", ") + ".", 409);

  const health: Json = record.health && typeof record.health === "object" ? { ...record.health } : {};
  health.auth_status = "verified";
  health.vip_profile_status = "verified";
  health.vip_login_status = "verified";
  health.vip_generation = generation;
  health.cfg_read_status = "verified";
  health.manage_users_vip_status = "verified";
  health.transfer_rpc_status = "verified";
  health.storage_status = "verified";
  health.storage_buckets = bucketNames;
  health.realtime_status = Array.isArray(health.schema_install?.applied) &&
    health.schema_install.applied.some((path: string) => path.endsWith("_enable_sge_realtime_publication.sql")) &&
    health.schema_install.applied.some((path: string) => path.endsWith("_enable_realtime_access_control_tables.sql"))
    ? "configured_by_migration"
    : "not_verified";
  if (health.realtime_status !== "configured_by_migration") {
    fail("As migrações da publicação Realtime e do controlo de acesso não constam do manifesto aplicado.", 409);
  }
  health.provisioning_status = "ready";
  health.provisioned_at = new Date().toISOString();
  await persistSchemaInstall(record.id, health);

  await admin.from("sge_database_audit_log").insert({
    owner_user_id: userId,
    action: "project_provisioning_verified",
    resource_type: "project",
    resource_id: record.project_ref,
    metadata: {
      vip_user_id: vipId,
      generation,
      cfg_read: true,
      manage_users: manageUsersResponse.status,
      storage_buckets: bucketNames,
      realtime: health.realtime_status
    }
  });

  return {
    ready: true,
    project: record.project_ref,
    vip_email: VIP_EMAIL,
    vip_profile: "admin/active",
    generation,
    cfg_read: "verified",
    manage_users: "verified",
    transfer_rpc: "verified",
    storage_buckets: bucketNames,
    realtime: health.realtime_status
  };
}


async function verifyManualSchema(connection: Json, userId: string, projectId: string) {
  requireScopes(connection, ["projects:read", "secrets:read"]);
  const { data: record, error } = await admin.from("sge_managed_projects")
    .select("*").eq("id", projectId).eq("owner_user_id", userId)
    .eq("connection_id", connection.id).maybeSingle();
  if (error) throw error;
  if (!record) fail("Projecto gerido não encontrado.", 404);
  if (record.status !== "active") fail("O projecto ainda não está ACTIVE_HEALTHY.", 409);
  if (!record.secret_key_secret_id) fail("A chave secreta do projecto ainda não está disponível.", 409);

  const secretKey = await readSecret(record.secret_key_secret_id, connection);
  const markerRows = await projectRestRequest(
    record.project_ref,
    secretKey,
    "/sge_manual_installation_marker?select=source_commit,migration_count&id=eq.true&limit=1"
  );
  const marker = Array.isArray(markerRows) ? markerRows[0] : null;
  if (!marker || marker.source_commit !== (BASE_MIGRATION_SOURCE_COMMIT + ":" + MIGRATION_SOURCE_COMMIT) ||
      Number(marker.migration_count) !== MIGRATION_PATHS.length) {
    fail("Não encontrei um marcador válido da instalação SQL manual. Confirma que executaste o ficheiro completo e da versão oficial.", 409);
  }

  const health: Json = record.health && typeof record.health === "object" ? { ...record.health } : {};
  health.schema_install = {
    commit: MIGRATION_SOURCE_COMMIT,
    base_commit: BASE_MIGRATION_SOURCE_COMMIT,
    total: MIGRATION_PATHS.length,
    applied: [...MIGRATION_PATHS],
    status: "completed",
    manual: true,
    verified_at: new Date().toISOString(),
    last_error: null
  };
  health.schema_status = "installed";
  health.provisioning_status = "database_ready";
  await persistSchemaInstall(record.id, health);
  await admin.from("sge_database_audit_log").insert({
    owner_user_id: userId,
    action: "manual_schema_verified",
    resource_type: "project",
    resource_id: record.project_ref,
    metadata: { source_commit: MIGRATION_SOURCE_COMMIT, base_source_commit: BASE_MIGRATION_SOURCE_COMMIT, migration_count: MIGRATION_PATHS.length }
  });
  return { verified: true, migration_count: MIGRATION_PATHS.length, source_commit: MIGRATION_SOURCE_COMMIT };
}

async function getStatus(userId: string, config: Json | null) {
  const [connections, projects] = await Promise.all([
    admin.from("sge_database_connections").select("id,label,granted_scopes,project_refs,token_expires_at,revoked_at,created_at")
      .eq("owner_user_id", userId).is("revoked_at", null).order("created_at", { ascending: false }),
    admin.from("sge_managed_projects") .select("id,connection_id,project_ref,organization_slug,organization_name,organization_plan,project_name,region,compute_instance_size,status,health,last_checked_at,created_at,publishable_key")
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

function isPublicSupabaseKey(value: string): boolean {
  const key = String(value || "").trim();
  if (!key || /^sb_secret_/i.test(key)) return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/i.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const encoded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(encoded + "=".repeat((4 - encoded.length % 4) % 4)));
    return String(payload.role || "").toLowerCase() === "anon";
  } catch {
    return false;
  }
}

async function setActiveDatabase(userId: string, projectRef: string) {
  const ref = clean(projectRef, 100);
  if (!/^[a-z0-9-]{8,}$/i.test(ref)) fail("Identificador da base de dados inválido.");

  if (ref !== new URL(SUPABASE_URL).hostname.split(".")[0]) {
    const { data: project, error } = await admin.from("sge_managed_projects")
      .select("project_ref,project_name,supabase_url,status,publishable_key,health")
      .eq("owner_user_id", userId).eq("project_ref", ref).maybeSingle();
    if (error) throw error;
    const health = project?.health && typeof project.health === "object" ? project.health : {};
    if (!project || project.status !== "active" || !project.publishable_key ||
        !isPublicSupabaseKey(String(project.publishable_key || "")) ||
        health.provisioning_status !== "ready" || health.schema_status !== "installed" ||
        health.functions_status !== "installed") {
      fail("A base de destino não tem o esquema, as funções e o Administrador VIP totalmente validados.", 409);
    }
    let targetUrl: URL;
    try { targetUrl = new URL(String(project.supabase_url || ("https://" + ref + ".supabase.co"))); }
    catch { fail("O URL público da base de destino é inválido.", 409); }
    if (targetUrl.protocol !== "https:" || targetUrl.hostname !== ref + ".supabase.co" ||
        targetUrl.pathname !== "/" || targetUrl.search || targetUrl.hash) {
      fail("O URL público da base de destino não corresponde ao identificador do projecto.", 409);
    }
  }

  const { data: updated, error: updateError } = await admin.rpc("sge_set_active_database", {
    p_project_ref: ref,
    p_updated_by: userId
  });
  if (updateError) throw updateError;
  if (!updated || updated.active_project_ref !== ref || !Number.isSafeInteger(Number(updated.revision))) {
    fail("O servidor central não confirmou a alteração da base activa.", 500);
  }

  const { error: auditError } = await admin.from("sge_database_audit_log").insert({
    owner_user_id: userId,
    action: "global_active_database_changed",
    resource_type: "project",
    resource_id: ref,
    metadata: { revision: updated.revision }
  });
  if (auditError) console.warn("[sge-database-provisioner] Não foi possível registar a auditoria da alternância global:", safeErrorDiagnostic(auditError));
  return { active: true, project_ref: ref, revision: updated.revision, updated_at: updated.updated_at };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });

  const url = new URL(req.url);
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) {
    try { return await handleOAuthCallback(req); }
    catch (error) {
      console.error("[sge-database-provisioner] OAuth callback failed", {
        name: error instanceof Error ? error.name : "UnknownError",
        message: safeErrorDiagnostic(error)
      });
      return new Response("Não foi possível concluir a ligação OAuth. Volta ao SGE e tenta novamente.", { status: 500 });
    }
  }

  if (req.method !== "POST") return json(req, 405, { error: "Método não permitido." });

  let actionName = "unknown";
  try {
    const body = await req.json().catch(() => ({}));
    actionName = clean(body.action, 60) || "unknown";
    const action = actionName;
    const { user } = await requireVip(req);

    if (action === "configure") {
      return json(req, 200, await configureOAuth(req, body, user.id));
    }
    if (action === "set_active_database") {
      return json(req, 200, await setActiveDatabase(user.id, clean(body.project_ref, 100)));
    }

    if (action === "status") {
      const config = await getConfig();
      return json(req, 200, await getStatus(user.id, config));
    }

    const config = await requireConfigured();
    sameOrigin(req, String(config.return_url));

    if (action === "connect") return json(req, 200, await startOAuth(req, user.id, config));
    const connectionId = clean(body.connection_id, 80);
    const connection = await getOwnedConnection(connectionId, user.id);
    bindRequestConfig(connection, config);

    if (action === "export_manual_sql") {
      requireScopes(connection, ["projects:read"]);
      return json(req, 200, await buildManualSqlExport());
    }
    if (action === "verify_manual_schema") {
      return json(req, 200, await verifyManualSchema(connection, user.id, clean(body.project_id, 80)));
    }
    if (action === "list_existing_projects") {
      return json(req, 200, { projects: await listExistingProjects(connection) });
    }
    if (action === "register_existing_project") {
      return json(req, 200, await registerExistingProject(connection, user.id, clean(body.project_ref, 100)));
    }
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
    if (action === "install_schema") {
      return json(req, 200, await installSchema(connection, user.id, clean(body.project_id, 80)));
    }
    if (action === "install_functions") {
      return json(req, 200, await installFunctions(connection, user.id, clean(body.project_id, 80)));
    }
    if (action === "install_auth_vip") {
      return json(req, 200, await installAuthAndVip(connection, user.id, clean(body.project_id, 80), String(body.vip_password || "")));
    }

    return json(req, 400, { error: "Acção desconhecida." });
  } catch (error) {
    const status = Number((error as any)?.status) || 500;
    const message = error instanceof Error ? error.message : "Erro interno do provisionador.";
    if (status >= 500) {
      console.error("[sge-database-provisioner] request failed", {
        action: actionName,
        status,
        name: error instanceof Error ? error.name : "UnknownError",
        message: safeErrorDiagnostic(error)
      });
    }
    return json(req, status, { error: status >= 500 ? "O provisionador encontrou um erro. Consulta o estado e tenta novamente." : message });
  }
});
