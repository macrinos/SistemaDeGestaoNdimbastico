import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const CONTROL_PROJECT_REF = (() => {
  try { return new URL(SUPABASE_URL).hostname.split(".")[0]; } catch { return ""; }
})();

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !CONTROL_PROJECT_REF) {
  throw new Error("As variáveis standard do Supabase não estão disponíveis.");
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

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

function json(status: number, body: Record<string, unknown>, req: Request) {
  // Os navegadores móveis podem acrescentar cabeçalhos próprios do cliente Supabase
  // durante a negociação CORS. Autorizar apenas os cabeçalhos pedidos pelo browser,
  // validados como nomes HTTP, evita que o preflight seja aceite mas o GET seja bloqueado.
  const requestedHeaders = String(req.headers.get("Access-Control-Request-Headers") || "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(value => /^[a-z0-9-]+$/.test(value));
  const allowedHeaders = new Set([
    "apikey", "authorization", "content-type", "x-client-info",
    "x-supabase-api-version", "x-supabase-client-platform",
    "x-supabase-client-platform-version", "x-supabase-client-runtime",
    "x-supabase-client-runtime-version", "x-sb-public-api-version",
    "x-sb-client-version", ...requestedHeaders
  ]);
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": Array.from(allowedHeaders).join(", "),
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin, Access-Control-Request-Headers",
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "application/json"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return json(200, { ok: true }, req);
  if (req.method !== "GET") return json(405, { error: "Método não permitido." }, req);

  try {
    const { data: active, error: activeError } = await admin
      .from("sge_active_database_config")
      .select("active_project_ref,revision,updated_at")
      .eq("id", true)
      .maybeSingle();
    if (activeError) throw activeError;
    if (!active || !/^[a-z0-9-]{8,}$/i.test(String(active.active_project_ref || ""))) {
      return json(503, { error: "A base de dados activa ainda não está configurada." }, req);
    }

    const projectRef = String(active.active_project_ref);
    let projectName = "SGE Escolar";
    let supabaseUrl = "";
    let publishableKey = "";

    if (projectRef === CONTROL_PROJECT_REF) {
      supabaseUrl = SUPABASE_URL.replace(/\/+$/, "");
      publishableKey = SUPABASE_ANON_KEY;
    } else {
      const { data: project, error: projectError } = await admin
        .from("sge_managed_projects")
        .select("project_ref,project_name,supabase_url,publishable_key,status,health")
        .eq("project_ref", projectRef)
        .maybeSingle();
      if (projectError) throw projectError;
      const health = project?.health && typeof project.health === "object" ? project.health : {};
      if (!project || project.status !== "active" || health.provisioning_status !== "ready" ||
          health.schema_status !== "installed" || health.functions_status !== "installed" ||
          !project.publishable_key) {
        return json(503, { error: "A base de dados seleccionada não está totalmente preparada." }, req);
      }
      projectName = String(project.project_name || projectRef);
      supabaseUrl = String(project.supabase_url || ("https://" + projectRef + ".supabase.co"));
      publishableKey = String(project.publishable_key);
    }

    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== "https:" || parsed.hostname !== projectRef + ".supabase.co" ||
        !isPublicSupabaseKey(publishableKey)) {
      return json(503, { error: "A configuração pública da base activa é inválida." }, req);
    }

    return json(200, {
      projectId: projectRef,
      supabaseUrl: parsed.origin,
      supabaseAnonKey: publishableKey,
      label: projectName,
      revision: Number(active.revision),
      updatedAt: active.updated_at
    }, req);
  } catch (error) {
    console.error("[sge-active-database] Falha ao obter a base activa:", error instanceof Error ? error.message : "unknown");
    return json(503, { error: "Não foi possível confirmar a base de dados activa." }, req);
  }
});
