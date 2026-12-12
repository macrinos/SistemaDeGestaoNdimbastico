/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — PATCH DE LOGIN v6
 * Ficheiro: js/sge-login-patch.js
 *
 * Carregar DEPOIS de app.js.
 *
 * Este patch:
 *   1. Garante que o botão "Entrar" usa SEMPRE a BD da escola activa
 *   2. Exibe nome da escola no ecrã de login (para confirmação visual)
 *   3. Corrige o fluxo de inicialização quando ?c= é processado
 *   4. Diagnóstico de ligação visível ao utilizador
 * ══════════════════════════════════════════════════════════════════
 */

(function _sgeLoginPatch() {
  'use strict';

  // ── Aguardar DOM e inicialização ─────────────────────────────────
  function _onReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  // ── Mostrar escola no ecrã de login ──────────────────────────────
  function _mostrarEscolaNoLogin() {
    const cfg = window._SGE_ACTIVE_CFG || (window._readStoredCfg && window._readStoredCfg());
    if (!cfg) return;

    const nome  = cfg.label || cfg.projectId || 'Escola';
    const badge = document.getElementById('login-version-badge');

    if (badge) {
      badge.textContent = '🏫 ' + nome;
      badge.style.background   = '#10b981';
      badge.style.borderRadius = '20px';
      badge.title = 'BD: ' + cfg.supabaseUrl;
    }

    // Adicionar indicador discreto de escola
    const loginBox = document.querySelector('.login-box');
    if (loginBox && !document.getElementById('sge-escola-indicator')) {
      const ind = document.createElement('div');
      ind.id = 'sge-escola-indicator';
      ind.style.cssText = [
        'font-size:11px', 'color:var(--tx3,#64748b)', 'text-align:center',
        'margin-top:4px', 'padding:3px 10px', 'border-radius:6px',
        'background:rgba(16,185,129,.08)', 'border:1px solid rgba(16,185,129,.2)'
      ].join(';');
      ind.innerHTML = '🔒 Ligado à base de dados: <strong>' + nome + '</strong>';

      // Inserir depois do badge
      if (badge && badge.parentNode) {
        badge.parentNode.insertBefore(ind, badge.nextSibling);
      }
    }
  }

  // ── Diagnóstico de ligação ────────────────────────────────────────
  async function _diagnosticarLigacao() {
    if (!window._FB || !window._FB._client) return;

    const client  = window._FB._client;
    const escola  = window._FB._schoolId || '?';
    const url     = window._FB._schoolUrl || '?';

    console.groupCollapsed('[SGE-v6] 🔍 Diagnóstico de ligação');
    console.log('Escola activa:', escola);
    console.log('URL Supabase:', url);

    try {
      const { data, error } = await client.from('users').select('id').limit(1);
      if (error) {
        if (error.code === '42P01') {
          console.warn('⚠️ Tabela "users" não existe — crie as tabelas no Supabase');
        } else {
          console.warn('⚠️ Erro ao aceder tabela users:', error.message, '(código:', error.code + ')');
        }
      } else {
        console.log('✅ Tabela "users" acessível | registos visíveis:', (data || []).length);
      }
    } catch(e) {
      console.warn('⚠️ Excepção ao testar tabela users:', e.message);
    }

    console.groupEnd();
  }

  // ── Intercepção do login para garantir BD correcta ───────────────
  // O login no app.js já usa window._FB — garantimos que _FB aponta
  // para a escola certa antes de qualquer tentativa de login.

  function _verificarFBAnteLogin() {
    const fb = window._FB;
    if (!fb) {
      console.error('[SGE-Login] ❌ window._FB não inicializado — login vai falhar!');
      const err = document.getElementById('login-error');
      if (err) err.textContent = '⚠️ Sistema não ligado à base de dados. Recarregue a página.';
      return false;
    }

    const cfg = window._SGE_ACTIVE_CFG || (window._readStoredCfg && window._readStoredCfg());
    if (!cfg) {
      console.error('[SGE-Login] ❌ Configuração da escola não encontrada!');
      const err = document.getElementById('login-error');
      if (err) err.textContent = '⚠️ Base de dados da escola não configurada. Aceda pelo link da escola.';
      return false;
    }

    // Verificar se _FB aponta para a escola correcta
    if (fb._schoolUrl && cfg.supabaseUrl && fb._schoolUrl !== cfg.supabaseUrl) {
      console.warn('[SGE-Login] ⚠️ Inconsistência: _FB aponta para', fb._schoolUrl,
                   'mas config activa é', cfg.supabaseUrl);
      // Recarregar para forçar reinicialização com config correcta
      location.reload();
      return false;
    }

    return true;
  }

  // ── Intercepção do botão de login ────────────────────────────────
  function _patchBtnLogin() {
    const btn = document.getElementById('btn-login');
    if (!btn) return;

    // Adicionar verificação antes do handler existente
    btn.addEventListener('click', function(e) {
      if (!_verificarFBAnteLogin()) {
        e.stopImmediatePropagation();
      }
    }, true); // capture=true → executa antes do handler do app.js
  }

  // ── Mensagem quando sistema não está activado ────────────────────
  function _mostrarAvisoBDEmFalta() {
    if (!window._SGE_NOT_ACTIVATED && !window._FB_CONFIG_MISSING) return;

    const loginScreen = document.getElementById('login-screen');
    if (!loginScreen) return;

    // Verificar se já existe overlay de activação
    if (document.getElementById('config-bd-overlay')) return;

    // Mostrar mensagem clara no ecrã de login
    const loginError = document.getElementById('login-error');
    if (loginError) {
      loginError.style.display = 'block';
      loginError.innerHTML = [
        '<div style="background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);',
        'border-radius:8px;padding:12px;font-size:13px;line-height:1.6">',
        '<strong>🔒 Sistema não activado</strong><br>',
        'Aceda ao sistema através do link enviado pela sua escola.<br>',
        '<small style="color:var(--tx3)">Formato: https://...?lic=SGE-XXXX&c=...</small>',
        '</div>'
      ].join('');
    }
  }

  // ── Patch de restauração de sessão ───────────────────────────────
  // Garante que ao restaurar sessão, o utilizador é buscado na BD correcta

  const _origRestoreSession = window._sgeRestoreSession;

  window._sgeRestoreSession = async function() {
    // Verificar se a BD activa corresponde à escola do utilizador guardado
    const savedId = localStorage.getItem('sge_adm_session_id');
    if (!savedId) return false;

    if (!window._FB || !window._FB._client) {
      console.warn('[SGE-Login] Sessão não pode ser restaurada — FB não inicializado');
      localStorage.removeItem('sge_adm_session_id');
      return false;
    }

    if (_origRestoreSession) return _origRestoreSession();
    return false;
  };

  // ── Exibir indicador de BD no painel principal ───────────────────
  function _mostrarBDNoPainel() {
    const fb  = window._FB;
    const cfg = window._SGE_ACTIVE_CFG || (window._readStoredCfg && window._readStoredCfg());
    if (!fb || !cfg) return;

    // Adicionar ao rodapé ou barra de status
    const statusEl = document.getElementById('sync-status');
    if (statusEl && !statusEl.dataset.escolaAdded) {
      statusEl.dataset.escolaAdded = '1';
      const escEl = document.createElement('span');
      escEl.style.cssText = 'font-size:10px;color:var(--tx3);margin-left:8px';
      escEl.textContent   = '🏫 ' + (cfg.label || cfg.projectId);
      escEl.title         = cfg.supabaseUrl;
      statusEl.appendChild(escEl);
    }
  }

  // ── Inicialização do patch ────────────────────────────────────────
  _onReady(function() {

    // 1. Patch do botão de login
    _patchBtnLogin();

    // 2. Mostrar escola no login (quando firebase-ready disparar)
    function _afterFirebaseReady() {
      _mostrarEscolaNoLogin();
      _diagnosticarLigacao();
      _mostrarAvisoBDEmFalta();
    }

    if (window._FB) {
      _afterFirebaseReady();
    } else {
      window.addEventListener('firebase-ready', _afterFirebaseReady, { once: true });
    }

    // 3. Mostrar BD no painel quando sessão iniciar
    window.addEventListener('sge-login-ok', function() {
      setTimeout(_mostrarBDNoPainel, 500);
    });

    // 4. Verificar se URL tem ?c= mas o sistema ainda não o processou
    //    (pode acontecer se supabase-init.js carregou antes do SDK)
    const params = new URLSearchParams(window.location.search);
    const cParam  = params.get('c');
    if (cParam && window._SGE_NOT_ACTIVATED) {
      console.warn('[SGE-Login] ?c= presente mas sistema marcado como não activado — a tentar reinicializar...');
      // Aguardar um ciclo e verificar novamente
      setTimeout(function() {
        if (window._SGE_NOT_ACTIVATED && window._readStoredCfg) {
          const cfg = window._readStoredCfg();
          if (cfg && cfg.supabaseUrl) {
            console.log('[SGE-Login] Config recuperada após delay — a recarregar...');
            location.reload();
          }
        }
      }, 2000);
    }
  });

  // 5. Log de confirmação
  console.log('[SGE-Login] ✅ Patch de login v6 carregado');

})();
