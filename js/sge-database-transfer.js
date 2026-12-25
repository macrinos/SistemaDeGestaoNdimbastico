/* Transferência selectiva SGE — cliente autenticado, RLS activa, sem service_role.
 * Apenas copia tabelas explicitamente permitidas. Nunca copia Auth, perfis,
 * utilizadores, permissões, professores ou registos internos de sincronização.
 */
(function () {
  'use strict';

  const VIP_EMAIL = 'macrinondimba@gmail.com';
  const CHUNK_SIZE = 250;

  const TABLES = [
    { table: 'cfg', category: 'school', pk: 'id', order: 10 },
    { table: 'config', category: 'school', pk: 'id', order: 11 },
    { table: 'school_settings', category: 'school', pk: 'id', order: 12 },

    { table: 'alunos', category: 'students', pk: 'id', order: 20 },
    { table: 'academic_history_students', category: 'history', pk: 'id', order: 30, auth: ['created_by'] },
    { table: 'academic_history_curricula', category: 'history', pk: 'id', order: 31, auth: ['created_by'] },
    { table: 'academic_history_imports', category: 'history', pk: 'id', order: 32, auth: ['created_by', 'committed_by'] },
    { table: 'academic_history_curriculum_disciplines', category: 'history', pk: 'id', order: 33 },
    { table: 'academic_history_import_rows', category: 'history', pk: 'id', order: 34, auth: ['reviewed_by'] },
    { table: 'academic_history_import_row_archive', category: 'history', pk: 'id', order: 35 },
    { table: 'academic_history_student_links', category: 'history', pk: 'id', order: 36, auth: ['linked_by'] },
    { table: 'academic_history_enrollments', category: 'history', pk: 'id', order: 37, auth: ['created_by'] },
    { table: 'academic_history_grades', category: 'history', pk: 'id', order: 38, auth: ['created_by'] },

    { table: 'notas', category: 'grades', pk: 'id', order: 40 },
    { table: 'historico', category: 'grades', pk: 'id', order: 41 },
    { table: 'certificado_medias_ciclo', category: 'grades', pk: 'aluno_id,classe,ano_lectivo', order: 42, requiredAuth: ['salvo_por'] },
    { table: 'estatisticas_escolares', category: 'grades', pk: 'id', order: 43, auth: ['gerado_por'] },

    { table: 'operational_academic_years', category: 'operational', pk: 'school_year', order: 50, auth: ['imported_by'] },
    { table: 'operational_year_import_batches', category: 'operational', pk: 'batch_id', order: 51, auth: ['created_by', 'rolled_back_by'] },
    { table: 'operational_year_import_pending_reviews', category: 'operational', pk: 'batch_id,review_id', order: 52, auth: ['resolved_by'] },
    { table: 'operational_year_roster_reconcile_batches', category: 'operational', pk: 'batch_id', order: 53, auth: ['created_by', 'rolled_back_by'] },
    { table: 'operational_year_roster_reconcile_items', category: 'operational', pk: 'id', order: 54 },
    { table: 'operational_year_roster_reconcile_pending_reviews', category: 'operational', pk: 'review_id', order: 55, auth: ['resolved_by'] }
  ].sort((a, b) => a.order - b.order);

  const CATEGORIES = [
    { id: 'school', label: 'Configuração institucional', description: 'cfg, config e school_settings' },
    { id: 'students', label: 'Alunos', description: 'Registos de alunos' },
    { id: 'grades', label: 'Notas e resultados', description: 'Notas, histórico, certificados e estatísticas' },
    { id: 'history', label: 'Histórico Escolar', description: 'Alunos, currículos, importações, matrículas e classificações' },
    { id: 'operational', label: 'Ano lectivo operacional', description: 'Lotes, reconciliações e revisões pendentes' }
  ];

  function projectConfig(id) {
    const cfg = window.SGEProjectRegistry && window.SGEProjectRegistry.getConfig(id);
    if (!cfg || cfg.status !== 'ready') throw new Error('O projecto ' + id + ' não está validado ou não está registado.');
    return cfg;
  }

  function makeClient(cfg, generation) {
    return window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'sb-' + cfg.projectId + '-auth-token'
      },
      global: {
        headers: {
          'x-client-info': 'sge-selective-database-transfer/1',
          'x-sge-generation': String(generation == null ? 0 : generation)
        }
      }
    });
  }

  async function openProjectContext(projectId) {
    const cfg = projectConfig(projectId);
    const probe = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'sb-' + cfg.projectId + '-auth-token'
      },
      global: { headers: { 'x-client-info': 'sge-selective-database-transfer/1' } }
    });
    try {
      const sessionResult = await probe.auth.getSession();
      const session = sessionResult.data && sessionResult.data.session;
      if (sessionResult.error || !session) {
        throw new Error('Não existe sessão neste projecto. Entra no SGE com a conta VIP neste projecto e volta a tentar.');
      }
      const userResult = await probe.auth.getUser(session.access_token);
      const user = userResult.data && userResult.data.user;
      if (userResult.error || !user) throw new Error('A sessão do projecto ' + cfg.label + ' expirou. Volta a iniciar sessão.');
      const profileResult = await probe.from('profiles')
        .select('id,email,role,status').eq('id', user.id).maybeSingle();
      const profile = profileResult.data;
      if (profileResult.error || !profile || profile.role !== 'admin' || profile.status !== 'active' ||
          String(user.email || '').trim().toLowerCase() !== VIP_EMAIL ||
          String(profile.email || '').trim().toLowerCase() !== VIP_EMAIL) {
        throw new Error('A conta deste projecto não é o Administrador VIP activo.');
      }
      const generationResult = await probe.rpc('sge_get_reset_generation');
      if (generationResult.error || !Number.isSafeInteger(Number(generationResult.data)) || Number(generationResult.data) < 0) {
        throw new Error('Não foi possível validar a geração de segurança do projecto ' + cfg.label + '.');
      }
      const generation = Number(generationResult.data);
      try { probe.auth.stopAutoRefresh(); } catch (_) {}
      try { probe.removeAllChannels(); } catch (_) {}
      const client = makeClient(cfg, generation);
      const verifySession = await client.auth.getSession();
      if (!verifySession.data || !verifySession.data.session) {
        try { client.auth.stopAutoRefresh(); } catch (_) {}
        throw new Error('A sessão do projecto ' + cfg.label + ' não ficou disponível para a transferência.');
      }
      return { cfg, client, userId: user.id, generation };
    } catch (error) {
      try { probe.auth.stopAutoRefresh(); } catch (_) {}
      try { probe.removeAllChannels(); } catch (_) {}
      throw error;
    }
  }

  function transformRow(table, row, sourceUserId, targetUserId) {
    const copy = { ...row };
    (table.auth || []).forEach(field => {
      if (!Object.prototype.hasOwnProperty.call(copy, field) || copy[field] == null) return;
      copy[field] = String(copy[field]) === String(sourceUserId) ? targetUserId : null;
    });
    (table.requiredAuth || []).forEach(field => {
      if (Object.prototype.hasOwnProperty.call(copy, field)) copy[field] = targetUserId;
    });
    return copy;
  }

  function storageValueIsPending(value) {
    if (value == null || value === '') return false;
    const normalized = String(value).trim().toLowerCase();
    return !['0','false','null','undefined','[]','{}'].includes(normalized);
  }

  async function readStoreRows(db, storeName) {
    if (!db.objectStoreNames.contains(storeName)) return [];
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readonly');
      const request = transaction.objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Não foi possível ler a fila local ' + storeName + '.'));
      transaction.onabort = () => reject(transaction.error || new Error('A leitura da fila local foi interrompida.'));
    });
  }

  async function hasPendingLocalChanges(projectId) {
    const active = window._SGE_ACTIVE_CFG && window._SGE_ACTIVE_CFG.projectId;
    if (active === projectId && window.SGESync && typeof window.SGESync.temAlteracoesPendentes === 'function') {
      if (await window.SGESync.temAlteracoesPendentes()) return true;
    }

    const pendingPrefixes = [
      window._sgeProjectStorageKeyForProject('sge_sync_pending', projectId) + '_',
      window._sgeProjectStorageKeyForProject('sge_pending_profile_emoji', projectId) + '_'
    ];
    const pendingExact = [
      window._sgeProjectStorageKeyForProject('rh_prof_v2_pending', projectId),
      window._sgeProjectStorageKeyForProject('rh_prof_v2_local_dirty', projectId)
    ];
    try {
      for (const key of pendingExact) if (storageValueIsPending(localStorage.getItem(key))) return true;
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key && pendingPrefixes.some(prefix => key.startsWith(prefix)) && storageValueIsPending(localStorage.getItem(key))) return true;
      }
    } catch (_) {
      throw new Error('Não foi possível verificar as alterações locais pendentes do projecto ' + projectId + '.');
    }

    if (!window.indexedDB && typeof indexedDB === 'undefined') {
      throw new Error('Este navegador não permite verificar a fila offline; a transferência foi bloqueada por segurança.');
    }
    const dbName = window._sgeIndexedDbNameForProject(projectId);
    const db = await new Promise((resolve, reject) => {
      let created = false;
      const request = indexedDB.open(dbName);
      request.onupgradeneeded = () => {
        created = true;
        try { request.transaction.abort(); } catch (_) {}
      };
      request.onsuccess = () => {
        if (created) {
          try { request.result.close(); } catch (_) {}
          resolve(null);
        } else resolve(request.result);
      };
      request.onerror = () => {
        if (created || (request.error && request.error.name === 'AbortError')) resolve(null);
        else reject(request.error || new Error('Não foi possível abrir a IndexedDB do projecto ' + projectId + '.'));
      };
    });
    if (!db) return false;
    try {
      const queue = await readStoreRows(db, 'sync_queue');
      if (queue.length) return true;
      const deletions = await readStoreRows(db, 'sync_deletions');
      return deletions.length > 0;
    } finally {
      try { db.close(); } catch (_) {}
    }
  }

  async function assertNoPendingChanges(sourceId, targetId) {
    const pending = [];
    if (await hasPendingLocalChanges(sourceId)) pending.push(sourceId);
    if (await hasPendingLocalChanges(targetId)) pending.push(targetId);
    if (pending.length) {
      throw new Error('Existem alterações ou eliminações locais por sincronizar em: ' + pending.join(', ') +
        '. Executa a sincronização manual em cada projecto e volta a pré-visualizar. O gestor não envia nem descarta filas automaticamente.');
    }
  }

  async function ensureTransferRpc(client) {
    const probe = await client.rpc('sge_transfer_rows', {
      p_table_name: '__sge_capability_probe__',
      p_rows: [],
      p_conflict_mode: 'skip'
    });
    const message = probe.error && String(probe.error.message || '');
    if (!probe.error || !message.includes('Tabela não autorizada')) {
      throw new Error('O destino não tem a RPC VIP de transferência selectiva instalada, ou a sessão não tem autorização. Aplica a migração sge_selective_database_transfer_rpc e volta a validar. ' + (message || 'Resposta inesperada.'));
    }
  }

  async function countRows(client, table) {
    const result = await client.from(table).select('*', { count: 'exact', head: true });
    if (result.error) throw new Error(table + ': ' + result.error.message);
    return Number(result.count || 0);
  }

  async function preview(sourceId, targetId, categories) {
    if (!sourceId || !targetId || sourceId === targetId) throw new Error('Escolhe duas bases de dados diferentes.');
    if (!categories.length) throw new Error('Selecciona pelo menos uma categoria de dados.');
    await assertNoPendingChanges(sourceId, targetId);
    const source = await openProjectContext(sourceId);
    let target;
    try {
      target = await openProjectContext(targetId);
      await ensureTransferRpc(target.client);
      const selected = TABLES.filter(item => categories.includes(item.category));
      const counts = [];
      for (const item of selected) {
        const pair = await Promise.all([
          countRows(source.client, item.table),
          countRows(target.client, item.table)
        ]);
        counts.push({ table: item.table, source: pair[0], target: pair[1], category: item.category });
      }
      return {
        source: source.cfg.label,
        target: target.cfg.label,
        sourceUserId: source.userId,
        targetUserId: target.userId,
        counts,
        totalSource: counts.reduce((sum, item) => sum + item.source, 0),
        totalTarget: counts.reduce((sum, item) => sum + item.target, 0)
      };
    } finally {
      closeContext(source);
      if (target) closeContext(target);
    }
  }

  function closeContext(context) {
    if (!context || !context.client) return;
    try { context.client.auth.stopAutoRefresh(); } catch (_) {}
    try { context.client.removeAllChannels(); } catch (_) {}
  }

  async function transfer(sourceId, targetId, categories, conflictMode, onProgress) {
    if (!['skip', 'overwrite'].includes(conflictMode)) throw new Error('Modo de conflito inválido.');
    if (sourceId === targetId) throw new Error('A origem e o destino têm de ser projectos diferentes.');
    if (!categories.length) throw new Error('Selecciona pelo menos uma categoria.');
    await assertNoPendingChanges(sourceId, targetId);
    const source = await openProjectContext(sourceId);
    let target;
    const report = [];
    try {
      target = await openProjectContext(targetId);
      await ensureTransferRpc(target.client);
      const selected = TABLES.filter(item => categories.includes(item.category));
      for (let index = 0; index < selected.length; index++) {
        const item = selected[index];
        let offset = 0;
        let processed = 0;
        let affectedTotal = 0;
        const orderColumns = item.pk.split(',').map(value => value.trim());
        while (true) {
          let query = source.client.from(item.table).select('*');
          for (const column of orderColumns) query = query.order(column, { ascending: true });
          const page = await query.range(offset, offset + CHUNK_SIZE - 1);
          if (page.error) throw new Error(item.table + ': leitura falhou: ' + page.error.message);
          const rows = page.data || [];
          if (!rows.length) break;
          const prepared = rows.map(row => transformRow(item, row, source.userId, target.userId));
          const written = await target.client.rpc('sge_transfer_rows', {
            p_table_name: item.table,
            p_rows: prepared,
            p_conflict_mode: conflictMode
          });
          if (written.error) throw new Error(item.table + ': escrita falhou depois de ' + processed + ' registos: ' + written.error.message);
          processed += rows.length;
          affectedTotal += Number(written.data && written.data.affected_rows) || 0;
          offset += rows.length;
          if (typeof onProgress === 'function') onProgress({
            table: item.table,
            tableIndex: index + 1,
            tableCount: selected.length,
            processed,
            total: rows.length < CHUNK_SIZE ? processed : null
          });
          if (rows.length < CHUNK_SIZE) break;
        }
        report.push({ table: item.table, processed, affected: affectedTotal });
      }
      return {
        source: source.cfg.label,
        target: target.cfg.label,
        conflictMode,
        report,
        processed: report.reduce((sum, item) => sum + item.processed, 0),
        affected: report.reduce((sum, item) => sum + item.affected, 0),
        actorMapping: 'Referências ao VIP foram mapeadas para o VIP do destino; referências a outros utilizadores foram anuladas quando a coluna permite.'
      };
    } catch (error) {
      const wrapped = new Error(error && error.message ? error.message : String(error));
      wrapped.completedTables = report.slice();
      throw wrapped;
    } finally {
      closeContext(source);
      if (target) closeContext(target);
    }
  }

  function rootNode() { return document.getElementById('sge-db-transfer-root'); }
  function addOption(select, value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }

  function render() {
    const root = rootNode();
    if (!root) return;
    root.replaceChildren();
    root.appendChild(document.createElement('hr'));
    const heading = document.createElement('h4');
    heading.textContent = 'Transferência selectiva de dados';
    root.appendChild(heading);
    const intro = document.createElement('p');
    intro.textContent = 'Copia apenas as categorias seleccionadas. A origem nunca é alterada. A transferência usa sessões VIP dos dois projectos e uma RPC dedicada, limitada a VIP e a uma lista explícita de tabelas; não utiliza service_role no navegador. Inicia sessão como VIP em ambos os projectos e sincroniza as filas locais pendentes antes de pré-visualizar.';
    root.appendChild(intro);

    const projects = (window.SGEProjectRegistry && window.SGEProjectRegistry.list() || []).filter(p => p.status === 'ready');
    if (projects.length < 2) {
      const notice = document.createElement('div');
      notice.className = 'alert a-in';
      notice.textContent = 'Regista e valida pelo menos dois projectos com o esquema SGE para activar a transferência.';
      root.appendChild(notice);
      return;
    }

    const sourceLabel = document.createElement('label');
    sourceLabel.className = 'fl';
    sourceLabel.textContent = 'Base de dados de origem';
    const source = document.createElement('select');
    source.className = 'fc';
    source.id = 'sge-db-transfer-source';
    const targetLabel = document.createElement('label');
    targetLabel.className = 'fl';
    targetLabel.textContent = 'Base de dados de destino';
    const target = document.createElement('select');
    target.className = 'fc';
    target.id = 'sge-db-transfer-target';
    projects.forEach(project => {
      addOption(source, project.projectId, project.label + ' (' + project.projectId + ')');
      addOption(target, project.projectId, project.label + ' (' + project.projectId + ')');
    });
    const active = window.SGEProjectRegistry.getActive();
    if (active) {
      source.value = active.projectId;
      const other = projects.find(p => p.projectId !== active.projectId);
      if (other) target.value = other.projectId;
    }
    root.append(sourceLabel, source, targetLabel, target);

    const categoryTitle = document.createElement('p');
    categoryTitle.className = 'fl mt';
    categoryTitle.textContent = 'Dados a transferir';
    root.appendChild(categoryTitle);
    const categoryInputs = [];
    CATEGORIES.forEach(category => {
      const label = document.createElement('label');
      label.className = 'flex aic gap mt';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = category.id;
      input.checked = false;
      const text = document.createElement('span');
      text.textContent = category.label + ' — ' + category.description;
      label.append(input, text);
      root.appendChild(label);
      categoryInputs.push(input);
    });

    const modeLabel = document.createElement('label');
    modeLabel.className = 'fl mt';
    modeLabel.textContent = 'Quando já existir um registo com o mesmo identificador';
    const mode = document.createElement('select');
    mode.className = 'fc';
    mode.id = 'sge-db-transfer-conflict';
    addOption(mode, 'skip', 'Não substituir — preservar o destino');
    addOption(mode, 'overwrite', 'Substituir — actualizar registos coincidentes');
    root.append(modeLabel, mode);

    const notice = document.createElement('div');
    notice.className = 'alert a-wa mt';
    notice.textContent = 'A transferência é executada por lotes e não é uma transacção única. Evita editar os dados nos dois projectos durante a execução. Se ocorrer um erro, os lotes já concluídos permanecem no destino. Não são apagados registos do destino. Em caso de substituição, faz primeiro uma cópia de segurança. Referências a contas que não sejam o VIP são anuladas quando permitido; salvo_por nos certificados passa a identificar o VIP do destino. Não transfere contas Auth, perfis, utilizadores, professores, permissões, comunicações, arquivos/ficheiros Storage, logs internos nem filas de sincronização.';
    root.appendChild(notice);

    const actions = document.createElement('div');
    actions.className = 'flex wrap gap mt';
    const previewButton = document.createElement('button');
    previewButton.type = 'button';
    previewButton.className = 'btn btn-s';
    previewButton.textContent = 'Pré-visualizar quantidades';
    const transferButton = document.createElement('button');
    transferButton.type = 'button';
    transferButton.className = 'btn btn-p';
    transferButton.textContent = 'Iniciar transferência';
    transferButton.disabled = true;
    actions.append(previewButton, transferButton);
    root.appendChild(actions);

    const result = document.createElement('div');
    result.className = 'mt';
    result.id = 'sge-db-transfer-result';
    root.appendChild(result);

    function selectedCategories() { return categoryInputs.filter(input => input.checked).map(input => input.value); }
    let previewSignature = '';
    function currentSignature() {
      return source.value + '|' + target.value + '|' + selectedCategories().slice().sort().join(',');
    }
    function invalidatePreview() {
      previewSignature = '';
      transferButton.disabled = true;
    }
    source.addEventListener('change', invalidatePreview);
    target.addEventListener('change', invalidatePreview);
    categoryInputs.forEach(input => input.addEventListener('change', invalidatePreview));
    function setMessage(message, error) {
      result.textContent = message;
      result.style.whiteSpace = 'pre-wrap';
      result.className = 'alert mt ' + (error ? 'a-er' : 'a-in');
    }

    previewButton.addEventListener('click', async () => {
      previewButton.disabled = true;
      transferButton.disabled = true;
      setMessage('A validar as duas sessões VIP e a contar os registos…');
      try {
        const summary = await preview(source.value, target.value, selectedCategories());
        const lines = summary.counts.map(item => item.table + ': origem ' + item.source + ' · destino ' + item.target);
        setMessage('Pré-visualização: ' + summary.totalSource + ' registos na origem e ' + summary.totalTarget + ' no destino.\n' + lines.join('\n'));
        previewSignature = currentSignature();
        transferButton.disabled = false;
      } catch (error) {
        setMessage(error.message || String(error), true);
      } finally {
        previewButton.disabled = false;
      }
    });

    transferButton.addEventListener('click', async () => {
      const cats = selectedCategories();
      const modeValue = mode.value;
      if (!previewSignature || previewSignature !== currentSignature()) {
        transferButton.disabled = true;
        setMessage('As escolhas mudaram desde a pré-visualização. Faz uma nova pré-visualização antes de transferir.', true);
        return;
      }
      const warning = 'A transferência irá copiar ' + cats.join(', ') + ' de ' + source.value + ' para ' + target.value + '.\n\n' +
        (modeValue === 'overwrite' ? 'Registos coincidentes serão substituídos. Faz backup do destino antes de continuar.\n\n' : 'Registos já existentes no destino serão preservados.\n\n') +
        'A origem não será alterada. A operação pode ficar parcialmente concluída se houver uma falha. Continuar?';
      if (!confirm(warning)) return;
      transferButton.disabled = true;
      previewButton.disabled = true;
      setMessage('A transferência começou. Mantém esta janela aberta…');
      try {
        const report = await transfer(source.value, target.value, cats, modeValue, progress => {
          setMessage('A transferir ' + progress.table + ' (' + progress.tableIndex + '/' + progress.tableCount + ') — ' + progress.processed + ' registos processados…');
        });
        setMessage('Transferência concluída: ' + report.processed + ' registos submetidos; ' + report.affected + ' aplicados.\n' +
          report.report.map(item => item.table + ': ' + item.processed + ' submetidos / ' + item.affected + ' aplicados').join('\n') + '\n' + report.actorMapping + '\nDepois da transferência, sincroniza manualmente o projecto de destino para actualizar a cache local.');
        previewSignature = '';
      } catch (error) {
        const completed = Array.isArray(error.completedTables) && error.completedTables.length
          ? '\nTabelas concluídas: ' + error.completedTables.map(item => item.table + ' (' + item.processed + ')').join(', ')
          : '';
        setMessage('Transferência interrompida: ' + (error.message || String(error)) + completed + '\nOs lotes concluídos permanecem no destino; podes repetir a operação em modo "Não substituir".', true);
        previewSignature = '';
      } finally {
        transferButton.disabled = !previewSignature;
        previewButton.disabled = false;
      }
    });
  }

  window.SGEDatabaseTransfer = {
    manifest: TABLES.map(item => ({ table: item.table, category: item.category, pk: item.pk, order: item.order })),
    categories: CATEGORIES,
    transformRow,
    hasPendingLocalChanges,
    preview,
    transfer,
    refresh: render
  };

  window.addEventListener('sge-db-manager-rendered', render);
  if (document.readyState !== 'loading') render();
})();
