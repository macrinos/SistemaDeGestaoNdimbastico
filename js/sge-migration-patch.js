/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — PATCH DE MIGRAÇÃO EXCEL → SUPABASE v1.0
 * ══════════════════════════════════════════════════════════════════
 *
 * Problema corrigido:
 *   Ao migrar dois sistemas Excel em sequência, o 2º sistema ficava
 *   apenas no localStorage/IndexedDB e NÃO era enviado para o Supabase.
 *
 * Causa raiz:
 *   O fbWrite() usa uma fila com máximo de 4 writes simultâneos.
 *   Após o 1º Excel, a fila fica saturada. O 2º Excel ultrapassa o
 *   limite, os dados caem para _syncQueue (local) e nunca chegam ao
 *   servidor enquanto a sessão estiver activa.
 *
 * Solução:
 *   1. Escritas de migração passam a usar await setDoc() directo
 *      em batches de até 20 documentos em paralelo.
 *   2. Flush forçado antes de cada nova migração.
 *   3. Barra de progresso real (quantos documentos foram confirmados
 *      pelo servidor Supabase vs quantos ficaram pendentes).
 *   4. Nota de conclusão com número real de itens guardados.
 *
 * COMO CARREGAR (no index.html, DEPOIS de app.js):
 *   <script src="js/sge-migration-patch.js"></script>
 *
 * ══════════════════════════════════════════════════════════════════
 */

(function _sgeMigPatch() {
  'use strict';

  // ── Constantes ──────────────────────────────────────────────────
  const BATCH_SIZE     = 20;   // writes Supabase em paralelo por batch
  const FLUSH_TIMEOUT  = 8000; // ms para esperar cada batch antes de abortar
  const MAX_RETRIES    = 3;    // tentativas por documento se falhar

  // ── Helpers ─────────────────────────────────────────────────────
  function _SB()  { return window._SB; }
  function _toast(m, t, d) { if (typeof window.toast === 'function') window.toast(m, t, d); }
  function _isOnline() { return window.isOnline !== false && navigator.onLine !== false; }

  // ── Log de migração (reutiliza o elemento existente) ─────────────
  function _migLog(msg, type) {
    if (typeof window._migLog === 'function') { window._migLog(msg, type); return; }
    const el = document.getElementById('mig-log');
    if (!el) return;
    const div = document.createElement('div');
    div.className = 'mig-' + (type || 'info');
    div.textContent = msg;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }

  // ════════════════════════════════════════════════════════════════
  // 1. ESCRITA DIRECTA AO SUPABASE COM BATCH E RETRY
  //    Substitui a escrita em fila não aguardada por operações Supabase confirmadas.
  // ════════════════════════════════════════════════════════════════

  /**
   * Escreve um array de documentos numa colecção do Supabase
   * em batches paralelos, aguardando confirmação do servidor.
   *
   * @param {string} col    – nome da colecção/tabela
   * @param {Array}  docs   – array de objectos com campo 'id'
   * @param {Function} [onProgress] – callback(done, total)
   * @returns {Promise<{ok: number, fail: number}>}
   */
  async function sbBatchWrite(col, docs, onProgress) {
    const sb = _SB();
    if (!sb || !docs || docs.length === 0) return { ok: 0, fail: 0 };

    const { db, doc: _doc, collection: _col, setDoc } = sb;
    if (!setDoc || !_col || !_doc || !db) {
      console.warn('[MIG-PATCH] API Supabase não disponível para batch write');
      return { ok: 0, fail: docs.length };
    }

    const clean = typeof window.cleanSupabaseData === 'function'
      ? window.cleanSupabaseData
      : (x => x);

    let ok = 0, fail = 0, done = 0;
    const total = docs.length;

    // Processar em batches de BATCH_SIZE
    for (let i = 0; i < total; i += BATCH_SIZE) {
      const batch = docs.slice(i, i + BATCH_SIZE);

      const promises = batch.map(async docData => {
        if (!docData || !docData.id) { fail++; done++; return; }
        const ref = _doc(_col(db, col), docData.id);
        const cleanData = clean({ ...docData });

        for (let retry = 0; retry < MAX_RETRIES; retry++) {
          try {
            await Promise.race([
              setDoc(ref, cleanData),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), FLUSH_TIMEOUT))
            ]);
            // Também guardar no IDB local
            if (typeof window.dbPut === 'function') {
              window.dbPut(col, { ...cleanData }).catch(() => {});
            }
            ok++;
            done++;
            if (onProgress) onProgress(done, total);
            return;
          } catch (e) {
            if (retry === MAX_RETRIES - 1) {
              console.warn(`[MIG-PATCH] Falha ao escrever ${col}/${docData.id}:`, e.message);
              // Fallback: salvar pelo menos no IDB + queue de sync
              if (typeof window.dbPut === 'function') {
                window.dbPut(col, { ...cleanData }).catch(() => {});
              }
              if (typeof window.fbWrite === 'function') {
                window.fbWrite(col, docData.id, cleanData);
              }
              fail++;
              done++;
              if (onProgress) onProgress(done, total);
            } else {
              await new Promise(r => setTimeout(r, 500 * (retry + 1)));
            }
          }
        }
      });

      await Promise.all(promises);
    }

    return { ok, fail };
  }

  // ════════════════════════════════════════════════════════════════
  // 2. PATCH DE _migSaveNota
  //    Substitui a função de guardar notas durante a migração
  //    por uma versão que acumula e usa sbBatchWrite no final.
  // ════════════════════════════════════════════════════════════════

  // Buffer de notas pendentes. Cada nota começa por uma leitura da cache e
  // do Supabase para nunca substituir classificações que não fazem parte da
  // importação por valores null.
  const _notaBuffer = new Map(); // key → nota object
  const _notaBufferLoads = new Map(); // key → Promise de leitura inicial
  const _notaBufferFields = new Map(); // key → Set de campos efectivamente importados

  async function _bufferNota(aid, disc, ano, campo, val) {
    if (!aid || !disc || !ano || !campo) return null;
    const notaKey = typeof window.notaKey === 'function'
      ? window.notaKey(aid, disc, ano)
      : `${aid}__${disc}__${ano.replace(/\//g, '_')}`;

    let n = _notaBuffer.get(notaKey);
    if (!n) {
      let loading = _notaBufferLoads.get(notaKey);
      if (!loading) {
        loading = (async () => {
          const local = typeof window.dbGet === 'function'
            ? await window.dbGet('notas', notaKey).catch(() => null)
            : null;

          const sb = _SB();
          if (!sb || typeof sb.getDoc !== 'function' || typeof sb.doc !== 'function' || typeof sb.collection !== 'function') {
            throw new Error('Não foi possível consultar a nota existente no Supabase antes da migração.');
          }
          const ref = sb.doc(sb.collection(sb.db, 'notas'), notaKey);
          const snapshot = await sb.getDoc(ref);
          const remoto = snapshot && snapshot.exists() ? snapshot.data() : null;

          const validarIdentidade = (registo, origem) => {
            if (!registo) return;
            const esperado = { alunoId: String(aid), disciplina: String(disc), anoLectivo: String(ano) };
            for (const [campoId, valor] of Object.entries(esperado)) {
              if (registo[campoId] !== undefined && registo[campoId] !== null &&
                  String(registo[campoId]) !== valor) {
                throw new Error(`Identidade incompatível na nota ${notaKey} (${origem}: ${campoId}). A migração foi interrompida para evitar sobrescrita.`);
              }
            }
          };
          validarIdentidade(local, 'cache local');
          validarIdentidade(remoto, 'Supabase');

          // A versão remota prevalece em conflitos. Valores locais não nulos
          // são recuperados apenas quando o remoto ainda não tem classificação.
          // Se ambos têm valores diferentes e a cache está pendente, interromper
          // em vez de descartar silenciosamente uma edição local concorrente.
          const localPendente = !!(local && local._syncPending === true);
          const base = { ...(local || {}), ...(remoto || {}) };
          const camposNota = ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'];
          const valorComparavel = valor => {
            if (valor === undefined || valor === null || valor === '') return null;
            const numero = Number(valor);
            return Number.isFinite(numero) ? numero : String(valor);
          };
          for (const campoNota of camposNota) {
            const localTemCampo = !!local && Object.prototype.hasOwnProperty.call(local, campoNota);
            const remotoTemCampo = !!remoto && Object.prototype.hasOwnProperty.call(remoto, campoNota);
            const valorLocal = localTemCampo ? local[campoNota] : undefined;
            const valorRemoto = remotoTemCampo ? remoto[campoNota] : undefined;
            if (localPendente && localTemCampo && remotoTemCampo &&
                valorComparavel(valorLocal) !== valorComparavel(valorRemoto)) {
              throw new Error(`Conflito entre a cache local pendente e o Supabase na nota ${notaKey}, campo ${campoNota}. A migração foi interrompida para evitar perda de dados.`);
            }
            const localTemValor = valorLocal !== null && valorLocal !== undefined && valorLocal !== '';
            const remotoTemValor = valorRemoto !== null && valorRemoto !== undefined && valorRemoto !== '';
            if (localTemValor && !remotoTemValor) base[campoNota] = valorLocal;
            else if (localPendente && localTemCampo && !remotoTemCampo) base[campoNota] = valorLocal;
          }

          return {
            mac1: null, npt1: null, mt1: null,
            mac2: null, npt2: null, mt2: null,
            mac3: null, npt3: null, mt3: null,
            ne: null, rec: null,
            ...base,
            id: notaKey, alunoId: aid, disciplina: disc, anoLectivo: ano,
            _updatedAt: Date.now(), _syncPending: true
          };
        })();
        _notaBufferLoads.set(notaKey, loading);
      }
      try {
        n = await loading;
        _notaBuffer.set(notaKey, n);
      } finally {
        _notaBufferLoads.delete(notaKey);
      }
    }

    n[campo] = val;
    // Recalcular MT usando os valores preservados dos restantes campos.
    const camposImportados = _notaBufferFields.get(notaKey) || new Set();
    camposImportados.add(campo);
    if (campo !== 'ne' && campo !== 'rec') {
      const t = campo.slice(-1);
      const calcMT = typeof window.calcMT === 'function' ? window.calcMT : (a, b) => {
        if (a === null && b === null) return null;
        return Math.round(((a || 0) + (b || 0)) / 2 * 100) / 100;
      };
      n['mt' + t] = calcMT(n['mac' + t], n['npt' + t]);
      camposImportados.add('mt' + t);
    }
    _notaBufferFields.set(notaKey, camposImportados);
    n._updatedAt = Date.now();
    n._syncPending = true;
    _notaBuffer.set(notaKey, n);
    return n;
  }

  /**
   * Flush do buffer de notas para o Supabase.
   * Chamar no final de cada migração.
   */
  async function _flushNotaBuffer(onProgress) {
    if (_notaBuffer.size === 0) return { ok: 0, fail: 0 };
    const notas = [..._notaBuffer.values()];
    _notaBuffer.clear();

    const sb = _SB();
    const client = sb && (sb._client || (sb.db && sb.db._supabaseClient));
    if (!client || typeof client.rpc !== 'function') {
      console.error('[MIG-PATCH] RPC segura para importação XLSM indisponível.');
      return { ok: 0, fail: notas.length };
    }

    const clean = typeof window.cleanSupabaseData === 'function'
      ? window.cleanSupabaseData
      : (x => x);
    let ok = 0;
    let fail = 0;
    let cacheFail = 0;
    let done = 0;

    // A RPC valida o administrador no servidor e activa o bypass apenas
    // dentro da transacção da importação. Não existe fallback para upsert
    // directo, pois isso voltaria a sujeitar a migração ao bloqueio normal.
    for (let i = 0; i < notas.length; i += BATCH_SIZE) {
      const batch = notas.slice(i, i + BATCH_SIZE).map(n => {
        const fields = _notaBufferFields.get(n.id);
        return clean({ ...n, _sgeImportFields: fields ? [...fields] : [] });
      });
      let confirmed = 0;
      try {
        const { data, error } = await client.rpc('sge_import_xlsm_notes', { p_notes: batch });
        if (error) throw error;
        confirmed = Number(data);
        if (!Number.isInteger(confirmed) || confirmed !== batch.length) {
          throw new Error('A RPC não confirmou a gravação integral do lote XLSM.');
        }
        ok += confirmed;
      } catch (e) {
        console.error('[MIG-PATCH] Falha na importação XLSM segura:', e && e.message ? e.message : e);
        fail += batch.length;
      }

      // A gravação remota já está confirmada. Uma falha posterior no IndexedDB
      // não deve ser contabilizada como falha do Supabase nem provocar reenvio.
      if (confirmed === batch.length && typeof window.dbPut === 'function') {
        const previous = window.__SGE_SUPPRESS_AUTO_SYNC;
        window.__SGE_SUPPRESS_AUTO_SYNC = true;
        try {
          for (const note of batch) {
            const { _sgeImportFields, ...cacheNote } = note;
            try {
              await window.dbPut('notas', { ...cacheNote, _syncPending: false });
            } catch (cacheError) {
              cacheFail++;
              console.warn('[MIG-PATCH] Supabase confirmou a nota, mas a cache local não foi actualizada:', note.id, cacheError);
            }
          }
        } finally {
          window.__SGE_SUPPRESS_AUTO_SYNC = previous;
        }
      }

      done += batch.length;
      if (onProgress) onProgress(done, notas.length);
    }
    return { ok, fail, cacheFail };
  }

  // ════════════════════════════════════════════════════════════════
  // 3. PATCH PRINCIPAL — processarMigracaoXlsm
  //    Aguarda que app.js defina a função original e depois
  //    substitui-a por uma versão com escrita garantida ao Supabase.
  // ════════════════════════════════════════════════════════════════

  function _patchMigracaoXlsm() {
    if (typeof window.processarMigracaoXlsm !== 'function') {
      setTimeout(_patchMigracaoXlsm, 400);
      return;
    }
    if (window._migracaoXlsmPatched) return;
    window._migracaoXlsmPatched = true;

    const _origProcessar = window.processarMigracaoXlsm;

    window.processarMigracaoXlsm = async function (file) {
      const fb = _SB();
      const online = _isOnline();
      const optNotas = document.getElementById('mig-opt-notas');
      const wantsNotes = !optNotas || optNotas.checked !== false;

      // Notas XLSM exigem a RPC administrativa. Nunca usar fbWrite antigo
      // offline/sem Supabase, pois a sincronização normal não tem o bypass.
      if (!fb && wantsNotes) {
        _toast('Importação de notas XLSM indisponível: inicialize o Supabase e estabeleça ligação à Internet. Nenhuma nota foi importada.', 'error', 7000);
        return;
      }
      if (!online && wantsNotes) {
        _toast('Importação de notas XLSM requer ligação à Internet para usar a validação segura do Supabase. Nenhuma nota foi importada.', 'error', 7000);
        return;
      }
      if (!fb || !online) {
        _toast('A importação de notas está desactivada; os restantes dados serão processados apenas localmente.', 'warning', 5000);
        return _origProcessar.call(this, file);
      }

      // ── Flush de escritas pendentes ANTES de começar nova migração ──
      _migLog('🔄 A aguardar escritas pendentes anteriores...', 'info');
      await _aguardarFilaFbWrite();

      // ── Limpar buffer de notas de migrações anteriores ──
      _notaBuffer.clear();
      _notaBufferLoads.clear();
      _notaBufferFields.clear();

      // ── Interceptar _migSaveNota para usar buffer ──────────────────
      const _origMigSaveNota = window._migSaveNota;
      window._migSaveNota = async function (aid, disc, ano, campo, val) {
        // Manter a consolidação apenas em memória até a RPC confirmar a gravação.
        // Uma falha não deixa notas artificiais em cache nem permite que a
        // sincronização normal contorne o bypass específico da importação.
        await _bufferNota(aid, disc, ano, campo, val);
      };

      // ── Interceptar fbWrite para alunos criados na migração ────────
      const _alunosParaEscrever = [];
      const _origFbWrite = window.fbWrite;
      window.fbWrite = function (col, id, data) {
        if (col === 'alunos' && data && data._updatedAt) {
          // Acumular alunos em vez de fire-and-forget
          _alunosParaEscrever.push({ ...data, id });
          // Guardar no IDB imediatamente
          if (typeof window.dbPut === 'function') window.dbPut('alunos', { ...data, id }).catch(() => {});
          return;
        }
        // Outros tipos: comportamento original
        if (_origFbWrite) _origFbWrite.call(this, col, id, data);
      };

      try {
        // Executar a migração original (que agora usa os interceptores)
        await _origProcessar.call(this, file);

        // ── FASE FINAL: Escrever tudo no Supabase ────────────────────
        const total = _alunosParaEscrever.length + _notaBuffer.size;

        if (total > 0) {
          _migLog('', 'info');
          _migLog(`☁️ A enviar ${total} registos para o Supabase...`, 'info');

          let confirmados = 0;
          const onProg = (done, t) => {
            confirmados = done;
            _actualizarProgressoMig(done, t, 'Supabase');
          };

          // Escrever alunos
          let resAlunos = { ok: 0, fail: 0 };
          if (_alunosParaEscrever.length > 0) {
            resAlunos = await sbBatchWrite('alunos', _alunosParaEscrever,
              (d, t) => onProg(d, _alunosParaEscrever.length + _notaBuffer.size));
            _migLog(`  👥 Alunos: ${resAlunos.ok} enviados ao Supabase${resAlunos.fail > 0 ? ', ' + resAlunos.fail + ' falhou' : ''}.`, resAlunos.fail > 0 ? 'wa' : 'ok');
          }

          // Escrever notas (flush do buffer)
          let resNotas = { ok: 0, fail: 0 };
          if (_notaBuffer.size > 0) {
            const notasOffset = _alunosParaEscrever.length;
            resNotas = await _flushNotaBuffer((d, t) => onProg(notasOffset + d, total));
            _migLog(`  📊 Notas: ${resNotas.ok} enviadas ao Supabase${resNotas.fail > 0 ? ', ' + resNotas.fail + ' falhou' : ''}.`, resNotas.fail > 0 ? 'wa' : 'ok');
            if (resNotas.cacheFail > 0) {
              _migLog(`  ⚠️ ${resNotas.cacheFail} notas confirmadas no Supabase não puderam actualizar a cache local; os dados remotos permanecem gravados.`, 'wa');
            }
          }

          const totalOk   = resAlunos.ok   + resNotas.ok;
          const totalFail = resAlunos.fail  + resNotas.fail;

          if (totalFail === 0 && (resNotas.cacheFail || 0) === 0) {
            _migLog(`✅ Migração completa! ${totalOk} registos guardados no Supabase.`, 'ok');
            _toast(`✅ ${totalOk} registos migrados e guardados no Supabase!`, 'success', 5000);
          } else if (totalFail === 0) {
            _migLog(`⚠️ Todas as notas foram confirmadas no Supabase, mas ${resNotas.cacheFail} registo(s) não actualizaram a cache local.`, 'wa');
            _toast('⚠️ Os dados estão no Supabase, mas a cache local precisa de ser actualizada. Recarregue o sistema com ligação à Internet.', 'warning', 7000);
          } else {
            _migLog(`⚠️ ${totalOk} guardados no Supabase; ${totalFail} não foram confirmados. Reexecute a importação para repetir os registos falhados.`, 'wa');
            _toast(`⚠️ ${totalOk} guardados. ${totalFail} não foram confirmados; reexecute a importação para repetir os registos falhados.`, 'warning', 7000);
            // Só agendar sync para documentos de alunos que ficaram pendentes.
            if (resAlunos.fail > 0 && typeof window.scheduleAutoSync === 'function') window.scheduleAutoSync();
          }

          // Invalidar cache e recarregar UI
          if (typeof window._invalidarCache === 'function') window._invalidarCache();
          if (typeof window.loadAlunos === 'function') window.loadAlunos();
          if (typeof window.loadDash   === 'function') window.loadDash();

        } else {
          _migLog('ℹ️ Nenhum dado novo para enviar ao Supabase.', 'info');
        }

      } finally {
        // ── Restaurar funções originais sempre ──────────────────────
        window.fbWrite = _origFbWrite;
        if (_origMigSaveNota) window._migSaveNota = _origMigSaveNota;
        _alunosParaEscrever.length = 0;
        _notaBuffer.clear();
        _notaBufferLoads.clear();
        _notaBufferFields.clear();
      }
    };

    console.log('[MIG-PATCH] ✅ processarMigracaoXlsm patched — escrita directa ao Supabase activa.');
  }

  // ════════════════════════════════════════════════════════════════
  // 4. AGUARDAR FILA fbWrite (drena antes de começar nova migração)
  // ════════════════════════════════════════════════════════════════

  async function _aguardarFilaFbWrite() {
    // Verificar se a fila ainda tem itens (variável interna do app.js)
    const TIMEOUT_MS = 10000;
    const START = Date.now();

    return new Promise(resolve => {
      function check() {
        // Tentar aceder ao contador de concorrência (exposto via window se disponível)
        const queueDrained = (typeof window._fbConcurrentCount === 'undefined' || window._fbConcurrentCount === 0)
          && (typeof window._fbWriteQueue === 'undefined' || (window._fbWriteQueue && window._fbWriteQueue.length === 0));

        if (queueDrained || Date.now() - START > TIMEOUT_MS) {
          resolve();
        } else {
          setTimeout(check, 300);
        }
      }
      check();
    });
  }

  // ════════════════════════════════════════════════════════════════
  // 5. BARRA DE PROGRESSO NA UI DE MIGRAÇÃO
  // ════════════════════════════════════════════════════════════════

  function _actualizarProgressoMig(done, total, destino) {
    const logEl = document.getElementById('mig-log');
    if (!logEl) return;

    let barEl = document.getElementById('mig-supabase-progress');
    if (!barEl) {
      barEl = document.createElement('div');
      barEl.id = 'mig-supabase-progress';
      barEl.style.cssText = 'margin:6px 0;padding:6px 8px;background:var(--bg3,#f3f4f6);border-radius:6px;border:1px solid var(--br,#e2e8f0);font-size:11px;';
      logEl.appendChild(barEl);
    }

    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    barEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
        <span style="font-weight:600;color:var(--ac,#2563eb)">☁️ ${destino}</span>
        <span style="color:var(--tx2,#555)">${done} / ${total} (${pct}%)</span>
      </div>
      <div style="background:var(--bg2,#e5e7eb);border-radius:4px;height:6px;overflow:hidden">
        <div style="background:var(--ac,#2563eb);height:100%;width:${pct}%;transition:width 0.2s;border-radius:4px"></div>
      </div>
    `;
    logEl.scrollTop = logEl.scrollHeight;
  }

  // ════════════════════════════════════════════════════════════════
  // 6. PATCH DE importarNotasExcel (importação de notas avulsas)
  // ════════════════════════════════════════════════════════════════

  function _patchImportarNotasExcel() {
    if (typeof window.importarNotasExcel !== 'function') {
      setTimeout(_patchImportarNotasExcel, 400);
      return;
    }
    if (window._importarNotasExcelPatched) return;
    window._importarNotasExcelPatched = true;

    const _origImport = window.importarNotasExcel;

    window.importarNotasExcel = async function (file) {
      const fb = _SB();
      if (!fb || !_isOnline()) {
        return _origImport.call(this, file);
      }

      // Interceptar fbWrite durante a importação
      const _notasImport = [];
      const _origFbWrite2 = window.fbWrite;
      window.fbWrite = function (col, id, data) {
        if (col === 'notas' && data && data.id) {
          _notasImport.push({ ...data, id });
          if (typeof window.dbPut === 'function') window.dbPut('notas', { ...data, id }).catch(() => {});
          return;
        }
        if (_origFbWrite2) _origFbWrite2.call(this, col, id, data);
      };

      try {
        await _origImport.call(this, file);

        if (_notasImport.length > 0) {
          _toast(`☁️ A enviar ${_notasImport.length} notas ao Supabase...`, 'info', 2000);
          const res = await sbBatchWrite('notas', _notasImport);
          if (res.fail === 0) {
            _toast(`✅ ${res.ok} notas sincronizadas com o Supabase!`, 'success', 4000);
          } else {
            _toast(`⚠️ ${res.ok} notas enviadas, ${res.fail} pendentes.`, 'warning', 5000);
          }
          if (typeof window._invalidarCache === 'function') window._invalidarCache();
        }
      } finally {
        window.fbWrite = _origFbWrite2;
      }
    };

    console.log('[MIG-PATCH] ✅ importarNotasExcel patched.');
  }

  // ════════════════════════════════════════════════════════════════
  // 7. PATCH DE importarPasteLista (importação por paste de texto)
  // ════════════════════════════════════════════════════════════════

  function _patchImportarPasteLista() {
    ['importarPasteLista', 'importarPasteSTLista', 'importarPasteNotas'].forEach(fnName => {
      if (window['_' + fnName + 'Patched']) return;

      const tryPatch = () => {
        if (typeof window[fnName] !== 'function') { setTimeout(tryPatch, 600); return; }
        window['_' + fnName + 'Patched'] = true;

        const _orig = window[fnName];
        window[fnName] = async function (...args) {
          const fb = _SB();
          if (!fb || !_isOnline()) return _orig.apply(this, args);

          const _buf = [];
          const _origFbW = window.fbWrite;
          window.fbWrite = function (col, id, data) {
            if ((col === 'alunos' || col === 'notas') && data && data.id) {
              _buf.push({ col, data: { ...data, id } });
              if (typeof window.dbPut === 'function') window.dbPut(col, { ...data, id }).catch(() => {});
              return;
            }
            if (_origFbW) _origFbW.call(this, col, id, data);
          };

          try {
            await _orig.apply(this, args);

            if (_buf.length > 0) {
              const byCol = {};
              _buf.forEach(({ col, data }) => {
                if (!byCol[col]) byCol[col] = [];
                byCol[col].push(data);
              });

              let totalOk = 0, totalFail = 0;
              for (const [col, docs] of Object.entries(byCol)) {
                const r = await sbBatchWrite(col, docs);
                totalOk   += r.ok;
                totalFail += r.fail;
              }

              if (totalFail === 0) {
                _toast(`✅ ${totalOk} registos sincronizados com o Supabase!`, 'success', 4000);
              } else {
                _toast(`⚠️ ${totalOk} guardados, ${totalFail} pendentes.`, 'warning', 5000);
              }
              if (typeof window._invalidarCache === 'function') window._invalidarCache();
            }
          } finally {
            window.fbWrite = _origFbW;
          }
        };
        console.log(`[MIG-PATCH] ✅ ${fnName} patched.`);
      };
      tryPatch();
    });
  }

  // ════════════════════════════════════════════════════════════════
  // 8. EXPOSIÇÃO PÚBLICA
  // ════════════════════════════════════════════════════════════════

  window.SGEMigPatch = {
    sbBatchWrite,
    flushNotaBuffer: _flushNotaBuffer,
    aguardarFilaFbWrite: _aguardarFilaFbWrite,
  };

  // ════════════════════════════════════════════════════════════════
  // 9. INICIALIZAÇÃO — aguardar app.js definir as funções originais
  // ════════════════════════════════════════════════════════════════

  function _init() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _arrancarPatches);
    } else {
      _arrancarPatches();
    }
  }

  function _arrancarPatches() {
    // Aguardar que app.js termine de configurar as funções
    setTimeout(() => {
      _patchMigracaoXlsm();
      _patchImportarNotasExcel();
      _patchImportarPasteLista();
    }, 600);
  }

  _init();

  console.log('[MIG-PATCH] ✅ Módulo de patch de migração carregado.');

})();
