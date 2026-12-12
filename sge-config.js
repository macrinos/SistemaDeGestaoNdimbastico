/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — CONFIGURAÇÃO CENTRAL (Supabase Edition)
 * Ficheiro único onde se define TODOS os URLs do sistema.
 * Basta alterar aqui para manter os 3 componentes sincronizados.
 * ══════════════════════════════════════════════════════════════════
 *
 * COMO USAR:
 *   Carregue este ficheiro ANTES de qualquer outro script nos três ficheiros:
 *   <script src="sge-config.js"></script>
 *
 * Os outros scripts lêem window.SGE_CONFIG em vez de ter os URLs hardcoded.
 */

window.SGE_CONFIG = {

  // ── URL DA JANELA DE LICENÇA ────────────────────────────────────
  JANELA_URL: 'https://sge152515unificado.netlify.app/SGE_Janela_Licenca_v4.html',

  // ── URL DO SISTEMA SGE (PC/Desktop) ─────────────────────────────
  SGE_URL: 'https://sge152515unificado.netlify.app/',

  // ── URL DO SISTEMA SGE MOBILE ────────────────────────────────────
  SGE_MOBILE_URL: 'https://sgephone152515.netlify.app/',

  // ── SUPABASE MASTER (Painel Master usa estas credenciais) ────────
  // URL e chaves do projecto Master Supabase (kjhqsdtxeskfmwtjvppi)
  MASTER_SUPABASE_URL: 'https://kjhqsdtxeskfmwtjvppi.supabase.co',
  MASTER_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtqaHFzZHR4ZXNrZm13dGp2cHBpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1MjU0OTcsImV4cCI6MjA5MDEwMTQ5N30.ovFgzNFR9BKcXebuocZ-WBCDDpmdxvZfBU6kRyexD-o',
  MASTER_SUPABASE_SERVICE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtqaHFzZHR4ZXNrZm13dGp2cHBpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3NDUyNTQ5NywiZXhwIjoyMDkwMTAxNDk3fQ.y10-QpSiaP1WzrlG9Hoi9FnUBei7tn0nbuTlUYBWKss',

};
