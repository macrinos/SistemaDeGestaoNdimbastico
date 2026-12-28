(function () {
  'use strict';
  const OPERATIONS = [
    { key: '*', label: 'Todas as operações', detail: 'Regra geral do perfil' },
    { key: 'manual_notes_sync', label: 'Sincronização manual de notas', detail: 'RPC sge_sync_note_fields' },
    { key: 'minipauta_sync', label: 'Sincronização Mini-Pautas', detail: 'RPC sge_sync_minipauta_notes' },
    { key: 'notes_write', label: 'Outras gravações directas de notas', detail: 'Protecção de segurança para escritas fora das RPCs habituais' },
    { key: 'data_sync_write', label: 'Enviar alterações locais (dados gerais)', detail: 'Alunos, utilizadores e configurações; a fila local é preservada' },
    { key: 'audit_log_write', label: 'Enviar histórico de acções (auditoria)', detail: 'Registos de logAction ficam na IndexedDB até a operação ser reactivada' },
    { key: 'academic_history_write', label: 'Importar / gerir Histórico Escolar', detail: 'Preparação, revisão, gravação e arquivo de históricos' },
    { key: 'teacher_roster_read', label: 'Consultar Força de Trabalho', detail: 'Leitura do roster central' },
    { key: 'teacher_roster_write', label: 'Guardar Força de Trabalho', detail: 'Guardar alterações no roster' },
    { key: 'teacher_sync', label: 'Sincronizar professores', detail: 'Sincronização de contas e perfis' },
    { key: 'sync_incremental', label: 'Sincronização incremental', detail: 'Leitura do registo incremental de alterações' }
  ];
  const PROFILES = [
    { key: 'teacher', label: 'Professores' },
    { key: 'admin_non_vip', label: 'Administradores não VIP' }
  ];
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  let loading = false;

  function client() { return window._SB && window._SB._client; }
  function isAdmin() {
    const user = window.currentUser || {};
    return [user.role,user.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
  }
  function isVip() {
    const user = window.currentUser || {};
    return isAdmin() && user.isVip === true;
  }
  function effectiveRule(rules, profile, operation) {
    const exact = rules.find(r => r.profile_key === profile && r.operation_key === operation);
    const wildcard = rules.find(r => r.profile_key === profile && r.operation_key === '*');
    const rule = operation === '*' ? wildcard : (exact || wildcard);
    if (!rule) return { enabled: true, blocked_until: null, reason: '' };
    if (rule.enabled === false && rule.blocked_until && Date.parse(rule.blocked_until) <= Date.now()) {
      return { enabled: true, blocked_until: null, reason: '' };
    }
    return rule;
  }
  function status(rule) {
    if (rule.enabled !== false) return '<span class="badge" style="background:#dcfce7;color:#166534">Permitida</span>';
    if (rule.blocked_until) return '<span class="badge" style="background:#fef3c7;color:#92400e">Bloqueada até ' + esc(new Date(rule.blocked_until).toLocaleString('pt-PT')) + '</span>';
    return '<span class="badge" style="background:#fee2e2;color:#991b1b">Bloqueada</span>';
  }
  function render(data) {
    const root = $('sge-log-control-content');
    if (!root) return;
    const rules = Array.isArray(data.rules) ? data.rules : [];
    const audit = Array.isArray(data.audit) ? data.audit : [];
    const automaticEnabled = data.automaticEnabled !== false;
    root.innerHTML =
      '<section class="card mt" style="border:1px solid rgba(34,197,94,.4)">' +
      '<div class="card-title mb">⚙️ Automações de sincronização do SGE</div>' +
      '<div style="font-size:12px;color:var(--tx3);margin-bottom:10px">Suspende a sincronização automática e a recepção Realtime controladas pelo SGE para todos os perfis abrangidos. A sincronização manual, a autenticação, a geração de segurança e as permissões mantêm-se. Este controlo não desliga os registos de infraestrutura gerados pelo próprio Supabase (API, Auth, PostgreSQL e Edge Functions).</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<div><strong>' + (automaticEnabled ? 'Automação activa' : 'Automação suspensa') + '</strong><div style="font-size:11px;color:var(--tx3)">Estado global guardado no servidor; os outros dispositivos actualizam ao regressarem ao primeiro plano. Operações já iniciadas podem terminar.</div></div>' +
      '<button type="button" class="btn btn-sm ' + (automaticEnabled ? 'btn-s' : 'btn-p') + '" data-log-automation="' + (automaticEnabled ? 'false' : 'true') + '"' + (!isVip() ? ' disabled title="Apenas o Administrador VIP pode alterar este controlo."' : '') + '>' +
      (automaticEnabled ? '⏸️ Suspender automação' : '▶️ Retomar automação') + '</button></div></section>' +
      PROFILES.map(profile => {
      const profileOperations = profile.key === 'teacher'
        ? OPERATIONS.filter(op => !['teacher_roster_read','teacher_roster_write','teacher_sync','academic_history_write'].includes(op.key))
        : OPERATIONS;
      const rows = profileOperations.map(op => {
        const rule = effectiveRule(rules, profile.key, op.key);
        const isBlocked = rule.enabled === false;
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--br)">' +
          '<div style="min-width:0"><div style="font-weight:600">' + esc(op.label) + '</div><div style="font-size:11px;color:var(--tx3)">' + esc(op.detail) + '</div><div style="margin-top:5px">' + status(rule) + '</div></div>' +
          '<div style="display:flex;gap:5px;flex-shrink:0"><button type="button" class="btn btn-sm btn-s" data-log-profile="' + profile.key + '" data-log-op="' + op.key + '" data-log-enabled="true"' + (!isVip() || !isBlocked ? ' disabled' : '') + '>Permitir</button>' +
          '<button type="button" class="btn btn-sm ' + (isBlocked ? 'btn-p' : 'btn-s') + '" data-log-profile="' + profile.key + '" data-log-op="' + op.key + '" data-log-enabled="false"' + (!isVip() || isBlocked ? ' disabled' : '') + '>Bloquear</button></div></div>';
      }).join('');
      return '<section class="card mt"><div class="card-title mb">' + esc(profile.label) + '</div>' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><label style="font-size:12px">Duração do bloqueio individual:</label><input class="fc" type="number" min="1" max="720" value="2" style="width:80px" id="sge-log-hours-' + profile.key + '"><span style="font-size:11px;color:var(--tx3)">horas (vazio = permanente)</span></div>' +
        rows + '</section>';
    }).join('') +
    '<section class="card mt"><div class="card-title mb">Histórico de alterações (últimas 100)</div>' +
    (audit.length ? '<div style="overflow:auto"><table class="tbl" style="width:100%"><thead><tr><th>Data</th><th>Perfil</th><th>Operação</th><th>Estado</th><th>Motivo</th></tr></thead><tbody>' +
      audit.map(a => '<tr><td>' + esc(new Date(a.created_at).toLocaleString('pt-PT')) + '</td><td>' + esc(a.profile_key) + '</td><td>' + esc(a.operation_key) + '</td><td>' + (a.new_enabled ? 'Permitida' : 'Bloqueada') + '</td><td>' + esc(a.reason) + '</td></tr>').join('') +
      '</tbody></table></div>' : '<div style="color:var(--tx3);font-size:12px">Ainda não existem alterações registadas.</div>') + '</section>';
  }
  async function load() {
    if (loading) return;
    const root = $('sge-log-control-content');
    if (!root) return;
    if (!isAdmin()) { root.textContent = 'Acesso reservado aos administradores.'; return; }
    const sb = client();
    if (!sb || typeof sb.rpc !== 'function') { root.textContent = 'Supabase indisponível. Os controlos não foram carregados.'; return; }
    loading = true;
    root.textContent = 'A carregar configurações…';
    try {
      const controlsResult = await sb.rpc('sge_get_log_controls');
      if (controlsResult.error) throw controlsResult.error;
      // A mesma RPC devolve regras, auditoria e estado global da automação.
      // Evita uma segunda chamada remota apenas para ler a mesma configuração.
      const automaticEnabled = !!(controlsResult.data && controlsResult.data.automaticEnabled === true);
      const previousAutomaticEnabled = window.__SGE_AUTO_LOGS_ENABLED;
      window.__SGE_AUTO_LOGS_ENABLED = automaticEnabled;
      if (previousAutomaticEnabled !== automaticEnabled) {
        window.dispatchEvent(new CustomEvent('sge-automatic-logs-changed', { detail: { enabled: automaticEnabled } }));
      }
      render({ ...(controlsResult.data || {}), automaticEnabled });
    } catch (error) {
      // Se não for possível confirmar o estado global, não manter automação activa por omissão.
      const previousAutomaticEnabled = window.__SGE_AUTO_LOGS_ENABLED;
      window.__SGE_AUTO_LOGS_ENABLED = false;
      if (previousAutomaticEnabled !== false) {
        window.dispatchEvent(new CustomEvent('sge-automatic-logs-changed', { detail: { enabled: false } }));
      }
      root.textContent = 'Não foi possível carregar o controlo: ' + (error.message || String(error));
    } finally { loading = false; }
  }
  async function save(profile, operation, enabled) {
    const sb = client();
    if (!isVip() || !sb) return;
    const hoursInput = $('sge-log-hours-' + profile);
    const rawHours = hoursInput ? String(hoursInput.value || '').trim() : '';
    const hours = rawHours === '' ? 0 : Number(rawHours);
    if (!enabled && rawHours !== '' &&
        (!Number.isInteger(hours) || hours < 1 || hours > 720)) {
      window.alert('A duração deve ser um número inteiro entre 1 e 720 horas. Deixe vazia para bloqueio permanente.');
      return;
    }
    const blockedUntil = !enabled && rawHours !== '' ? new Date(Date.now() + hours * 3600000).toISOString() : null;
    const reason = window.prompt('Motivo da alteração (opcional):', '') || '';
    try {
      const { error } = await sb.rpc('sge_set_log_control', {
        p_profile: profile, p_operation: operation, p_enabled: enabled,
        p_blocked_until: blockedUntil, p_reason: reason
      });
      if (error) throw error;
      await load();
    } catch (error) {
      window.alert('Não foi possível guardar a regra: ' + (error.message || String(error)));
    }
  }
  async function saveAutomation(enabled) {
    const sb = client();
    if (!isVip() || !sb) return;
    const reason = window.prompt('Motivo da alteração da automação (opcional):', '') || '';
    try {
      const { error } = await sb.rpc('sge_set_automatic_log_control', { p_enabled: enabled, p_reason: reason });
      if (error) throw error;
      window.__SGE_AUTO_LOGS_ENABLED = enabled;
      window.dispatchEvent(new CustomEvent('sge-automatic-logs-changed', { detail: { enabled } }));
      await load();
    } catch (error) {
      window.alert('Não foi possível alterar a automação: ' + (error.message || String(error)));
    }
  }

  document.addEventListener('click', event => {
    const automationButton = event.target.closest('[data-log-automation]');
    if (automationButton) {
      saveAutomation(automationButton.dataset.logAutomation === 'true');
      return;
    }
    const button = event.target.closest('[data-log-profile][data-log-op]');
    if (!button) return;
    save(button.dataset.logProfile, button.dataset.logOp, button.dataset.logEnabled === 'true');
  });
  window.SGELogControls = { load };
})();