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

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "apikey, content-type, x-client-info",
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "application/json"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return json(200, { ok: true });
  if (req.method !== "GET") return json(405, { error: "Método não permitido." });

  try {
    const { data: active, error: activeError } = await admin
      .from("sge_active_database_config")
      .select("active_project_ref,revision,updated_at")
      .eq("id", true)
      .maybeSingle();
    if (activeError) throw activeError;
    if (!active || !/^[a-z0-9-]{8,}$/i.test(String(active.active_project_ref || ""))) {
      return json(503, { error: "A base de dados activa ainda não está configurada." });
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
        return json(503, { error: "A base de dados seleccionada não está totalmente preparada." });
      }
      projectName = String(project.project_name || projectRef);
      supabaseUrl = String(project.supabase_url || ("https://" + projectRef + ".supabase.co"));
      publishableKey = String(project.publishable_key);
    }

    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== "https:" || parsed.hostname !== projectRef + ".supabase.co" ||
        !isPublicSupabaseKey(publishableKey)) {
      return json(503, { error: "A configuração pública da base activa é inválida." });
    }

    return json(200, {
      projectId: projectRef,
      supabaseUrl: parsed.origin,
      supabaseAnonKey: publishableKey,
      label: projectName,
      revision: Number(active.revision),
      updatedAt: active.updated_at
    });
  } catch (error) {
    console.error("[sge-active-database] Falha ao obter a base activa:", error instanceof Error ? error.message : "unknown");
    return json(503, { error: "Não foi possível confirmar a base de dados activa." });
  }
});
