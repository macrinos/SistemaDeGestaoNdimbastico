/* SGE — Backup integral local-first. Não inclui credenciais nem dados de Auth. */
(function () {
  'use strict';
  const TABLES = [
    ['academic_history_audit_log',['id']],['academic_history_curricula',['id']],
    ['academic_history_curriculum_disciplines',['id']],['academic_history_enrollments',['id']],
    ['academic_history_grades',['id']],['academic_history_import_row_archive',['id']],
    ['academic_history_import_rows',['id']],['academic_history_imports',['id']],
    ['academic_history_student_links',['id']],['academic_history_students',['id']],
    ['academic_year_archives',['id']],['academic_year_audit_log',['id']],
    ['academic_year_closures',['id']],['academic_year_identity_reviews',['id']],
    ['academic_year_results',['id']],['academic_year_restore_runs',['id']],['academic_year_test_snapshots',['closure_id']],
    ['academic_year_transitions',['id']],['alunos',['id']],
    ['certificado_medias_ciclo',['aluno_id','classe','ano_lectivo']],['cfg',['id']],
    ['chat_comunicados',['id']],['comunicados_store',['id']],['config',['id']],
    ['conversas_privadas',['id']],['estatisticas_escolares',['id']],['historico',['id']],
    ['msgs_conversas',['id']],['notas',['id']],
    ['operational_academic_years',['school_year']],['operational_year_import_batches',['batch_id']],
    ['operational_year_import_pending_reviews',['batch_id','review_id']],
    ['operational_year_roster_reconcile_batches',['batch_id']],
    ['operational_year_roster_reconcile_items',['id']],
    ['operational_year_roster_reconcile_pending_reviews',['review_id']],
    ['profiles',['id']],['school_settings',['id']],['sge_data_transfer_audit',['id']],['sge_database_audit_log',['id']],['sge_log_automation_control',['singleton']],['sge_log_control_audit',['id']],['sge_log_control_rules',['profile_key','operation_key']],['sge_sync_changes',['seq']],['sge_system_reset_state',['id']],
    ['teacher_permissions',['id']],['teachers',['id']],['typing_indicators',['id']],
    ['users',['id']],
    
    
    /* snapshot técnico legado sem chave primária estável: excluído */
  ];
  const SECRET_KEY = /(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)/i;
  const OMIT_TABLES = new Set(['sge_system_reset_state']);
  const EXCLUDED_TABLES = ['sge_system_reset_state','sge_backup_notas_mac4_20261223','academic_year_restore_staging','sge_backup_restore_jobs','sge_backup_restore_chunks','sge_active_database_config','sge_database_connections','sge_database_manager_config','sge_database_oauth_states','sge_database_transfer_jobs','sge_managed_projects','sge_manual_installation_marker'];
  const CHUNK = 500;
  const now = () => new Date().toISOString();
  const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
  async function sha(text) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))); }
  function scrub(value) {
    if (Array.isArray(value)) return value.map(scrub);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [key, val] of Object.entries(value)) if (!SECRET_KEY.test(key)) out[key] = scrub(val);
    return out;
  }
  function containsSecretKeys(value) {
    if (Array.isArray(value)) return value.some(containsSecretKeys);
    if (!value || typeof value !== 'object') return false;
    return Object.entries(value).some(([key,val])=>SECRET_KEY.test(key)||containsSecretKeys(val));
  }
  function keyOf(row, keys) { return JSON.stringify(keys.map(k => row && row[k])); }
  const LOCAL_PENDING_TABLES = {alunos:'alunos',notas:'notas',users:'users',cfg:'cfg',historico:'historico'};
  const NOTE_GRADE_FIELDS = ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'];
  function cleanLocalPendingRecord(value) {
    const out = value && typeof value === 'object' ? {...value} : {};
    delete out.id;
    delete out._sb_created_at;
    delete out._sb_updated_at;
    delete out._sgeImportedNote;
    for (const key of Object.keys(out)) if (key.startsWith('_sync')) delete out[key];
    return scrub(out);
  }
  function buildLocalRestoreRows(table, remoteRows, local, store) {
    const byId=new Map();
    for(const raw of (remoteRows||[])) {
      if(!raw||!raw.id) continue;
      const data=raw.data&&typeof raw.data==='object'&&!Array.isArray(raw.data)?{...raw.data,id:raw.id}:raw;
      byId.set(String(data.id),scrub(data));
    }
    const timestamp=value=>typeof value==='number'?value:(Date.parse(value||'')||Number(value)||0);
    const localById=new Map((local[store]||[]).filter(row=>row&&row.id).map(row=>[String(row.id),row]));
    const queueById=new Map();
    for(const item of (local.sync_queue||[])) {
      if(!item||item.table!==table||!item.data) continue;
      const id=String(item.recordId||item.data.id||String(item.id||'').split('/').pop());
      if(!id) continue;
      const previous=queueById.get(id);
      if(!previous||timestamp(item.data._updatedAt)>=timestamp(previous.data._updatedAt)) queueById.set(id,item);
    }
    const ids=new Set([...localById.keys(),...queueById.keys()]);
    for(const id of ids) {
      const localRow=localById.get(id),queueItem=queueById.get(id);
      const localTs=timestamp(localRow&& (localRow._updatedAt||localRow.updatedAt||localRow.updated_at||localRow._sb_updated_at));
      const queueTs=timestamp(queueItem&&queueItem.data&&queueItem.data._updatedAt);
      const source=queueItem&&(!localRow||queueTs>localTs)?queueItem.data:localRow||queueItem.data;
      if(!source) continue;
      const current=byId.get(id);
      const pending=!!(source._syncPending||(localRow&&localRow._syncPending)||queueItem);
      if(!current) {
        byId.set(id,scrub(source));
      } else if(table==='historico') {
        if(pending) byId.set(id,scrub(source));
      } else if(pending&&table==='notas') {
        const clean=scrub(source),merged={...current};
        const fields=source._syncCreatePending
          ? NOTE_GRADE_FIELDS.filter(key=>Object.prototype.hasOwnProperty.call(source,key))
          : (Array.isArray(source._syncChangedFields)?source._syncChangedFields.filter(key=>NOTE_GRADE_FIELDS.includes(key)):[]);
        if(source._syncLegacyNeedsReconcile||source._syncLegacyUnresolved||!fields.length) Object.assign(merged,clean);
        else for(const field of fields) merged[field]=clean[field];
        for(const key of Object.keys(source)) if(key.startsWith('_sync')) merged[key]=source[key];
        for(const key of Object.keys(clean)) if(!Object.prototype.hasOwnProperty.call(merged,key)) merged[key]=clean[key];
        byId.set(id,merged);
      } else if(pending) {
        const merged={...current,...scrub(source)};
        byId.set(id,merged);
      } else {
        const remoteTs=timestamp(current._updatedAt||current.updatedAt||current.updated_at||current._sb_updated_at);
        if(localTs>remoteTs) byId.set(id,scrub(localRow));
      }
    }
    const deletedIds=new Set((local.sync_deletions||[]).filter(item=>
      item&&item.store===store&&item.recordId&&item.deletedByRole&&
      (store!=='alunos'||item.deletedByRole==='admin')
    ).map(item=>String(item.recordId)));
    for(const id of deletedIds) byId.delete(id);
    return [...byId.values()];
  }
  function inspectLocalPendingRows(table, remoteRows, local, conflicts, counts) {
    const remoteById=new Map((remoteRows||[]).filter(row=>row&&row.id).map(row=>[String(row.id),row]));
    const pending=new Map();
    for(const item of (local.sync_queue||[])) {
      if(!item||item.table!==table||!item.data) continue;
      const id=String(item.recordId||item.data.id||String(item.id||'').split('/').pop());
      if(id) pending.set(id,{id,data:item.data});
    }
    for(const item of (local.custom_config_pending||[])) {
      if(item&&item.table===table&&item.id&&item.data) pending.set(String(item.id),{id:String(item.id),data:item.data});
    }
    const store=Object.keys(LOCAL_PENDING_TABLES).find(name=>LOCAL_PENDING_TABLES[name]===table);
    if(store) for(const row of (local[store]||[])) {
      if(!row||!row.id||!row._syncPending) continue;
      const id=String(row.id),queued=pending.get(id);
      const queuedTs=queued&&queued.data?Number(queued.data._updatedAt)||Date.parse(queued.data._updatedAt||'')||0:0;
      const localTs=Number(row._updatedAt)||Date.parse(row._updatedAt||'')||0;
      if(!queued||localTs>=queuedTs) pending.set(id,{id,data:row});
    }
    counts[table]=pending.size;
    for(const item of pending.values()) {
      const id=String(item.id),source=item.data||{},existing=remoteById.get(id);
      if(table==='notas') {
        if(source._syncLegacyNeedsReconcile||source._syncLegacyUnresolved||
          (source._syncRemoteConflicts&&Object.keys(source._syncRemoteConflicts).length)) {
          conflicts.push({table,id,reason:'nota_com_conflito_local_remoto_nao_resolvido'});
          continue;
        }
        if(existing&&source._syncCreatePending) {
          conflicts.push({table,id,reason:'nota_marcada_para_criacao_ja_existe_no_backup_remoto'});
          continue;
        }
        if(existing&&existing.data&&(
          String(existing.data.alunoId||'')!==String(source.alunoId||'')||
          String(existing.data.disciplina||'')!==String(source.disciplina||'')||
          String(existing.data.anoLectivo||'')!==String(source.anoLectivo||'')
        )) {
          conflicts.push({table,id,reason:'identidade_da_nota_diferente_no_servidor'});
          continue;
        }
        if(!existing&&!source._syncCreatePending) {
          conflicts.push({table,id,reason:'nota_pendente_sem_registo_remoto_e_sem_criacao_confirmada'});
          continue;
        }
        const fields=source._syncCreatePending
          ? NOTE_GRADE_FIELDS.filter(key=>Object.prototype.hasOwnProperty.call(source,key))
          : (Array.isArray(source._syncChangedFields)?source._syncChangedFields.filter(key=>NOTE_GRADE_FIELDS.includes(key)):[]);
        if(!fields.length) conflicts.push({table,id,reason:'nota_pendente_sem_campos_de_classificacao_identificados'});
        else if(existing&&source._syncExpectedFields&&typeof source._syncExpectedFields==='object'&&
          fields.some(field=>Object.prototype.hasOwnProperty.call(source._syncExpectedFields,field)&&
            !Object.is(source._syncExpectedFields[field]===undefined?null:source._syncExpectedFields[field],
              existing.data&&existing.data[field]===undefined?null:existing.data&&existing.data[field]))) {
          conflicts.push({table,id,reason:'nota_alterada_no_servidor_depois_da_edicao_local'});
        }
      } else if(table==='historico'&&existing) {
        const clean=cleanLocalPendingRecord(source),existingData=existing.data||{};
        if(Object.keys(clean).some(key=>JSON.stringify(existingData[key])!==JSON.stringify(clean[key]))) {
          conflicts.push({table,id,reason:'historico_append_only_id_ja_existe_com_conteudo_diferente'});
        }
      }
    }
    return pending.size;
  }
  function preserveSecrets(existing, incoming) {
    if (Array.isArray(existing)) {
      const out = Array.isArray(incoming) ? incoming.slice() : [];
      for (let index=0;index<existing.length;index++) out[index]=preserveSecrets(existing[index],out[index]);
      return out;
    }
    if (!existing || typeof existing !== 'object') return incoming;
    const out = incoming && typeof incoming === 'object' && !Array.isArray(incoming) ? {...incoming} : {};
    for (const [key,value] of Object.entries(existing)) {
      if (SECRET_KEY.test(key)) out[key] = value;
      else if (value && typeof value === 'object') out[key] = preserveSecrets(value,out[key]);
    }
    return out;
  }
  function userEmailIndexKey(value) {
    // IndexedDB index keys are case-sensitive and an empty string is still a
    // valid key. Keep the same key semantics as the existing unique index.
    if (typeof value === 'string') return 'string:' + value;
    if (typeof value === 'number' && Number.isFinite(value)) return 'number:' + String(value);
    if (value instanceof Date && Number.isFinite(value.getTime())) return 'date:' + value.getTime();
    return null;
  }
  function maskedUserEmail(value) {
    if (typeof value !== 'string' || !value) return '[sem email]';
    const at = value.lastIndexOf('@');
    return at > 0 ? value.slice(0,1) + '***' + value.slice(at) : value.slice(0,1) + '***';
  }
  function resolveUniqueUserRows(rows, existingRows) {
    const existingById = new Map((existingRows || [])
      .filter(row => row && row.id != null)
      .map(row => [String(row.id), row]));
    const emailOwners = new Map();
    for (const row of existingById.values()) {
      const key = userEmailIndexKey(row.email);
      if (key !== null && !emailOwners.has(key)) emailOwners.set(key, String(row.id));
    }
    // Prefer the record already present on this device. This protects its
    // existing account identity and locally-held credentials on email clashes.
    const candidates = (rows || []).filter(row => row && row.id != null).slice()
      .sort((a,b) => Number(existingById.has(String(b.id))) - Number(existingById.has(String(a.id))));
    const accepted = [], conflicts = [];
    for (const row of candidates) {
      const id = String(row.id);
      const key = userEmailIndexKey(row.email);
      const owner = key === null ? null : emailOwners.get(key);
      if (owner && owner !== id) {
        conflicts.push({
          recordId:id, keptRecordId:owner, email:maskedUserEmail(row.email),
          reason:'email_unico_ja_associado_a_outro_utilizador'
        });
        continue;
      }
      const previous = existingById.get(id);
      const previousKey = previous ? userEmailIndexKey(previous.email) : null;
      if (previousKey !== null && previousKey !== key && emailOwners.get(previousKey) === id) {
        emailOwners.delete(previousKey);
      }
      if (key !== null) emailOwners.set(key,id);
      accepted.push(row);
    }
    return {rows:accepted,conflicts};
  }
  function toast(message, type) { if (typeof window.toast === 'function') window.toast(message,type||'info',7000); }
  // Painel não modal; pointer-events:none garante que nunca bloqueia cliques.
  let _progressPanel=null, _progressHideTimer=null;
  function progressPanel() {
    if (_progressPanel && document.body.contains(_progressPanel)) return _progressPanel;
    const panel=document.createElement('div');
    panel.id='sge-backup-progress'; panel.setAttribute('role','status'); panel.setAttribute('aria-live','polite');
    panel.style.cssText=['position:fixed','right:16px','bottom:16px','z-index:10001','width:min(248px,calc(100vw - 32px))','box-sizing:border-box','padding:10px 12px','border:1px solid rgba(100,116,139,.32)','border-radius:11px','background:var(--bg, #fff)','color:var(--tx, #1e293b)','box-shadow:0 5px 20px rgba(0,0,0,.16)','font:12px/1.4 Outfit,system-ui,sans-serif','pointer-events:none','display:none','opacity:.97'].join(';');
    panel.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px"><strong data-role="title" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Operação</strong><span data-role="percent" style="font-variant-numeric:tabular-nums;font-weight:700">0%</span></div><div style="height:5px;border-radius:9px;background:rgba(148,163,184,.24);overflow:hidden"><div data-role="bar" style="height:100%;width:0%;border-radius:9px;background:var(--ac,#3b82f6);transition:width .18s ease"></div></div><div data-role="detail" style="margin-top:5px;color:var(--tx3,#64748b);font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">A iniciar…</div>';
    document.body.appendChild(panel); _progressPanel=panel; return panel;
  }
  function updateProgress(title, detail, percent) {
    try {
      if(_progressHideTimer) clearTimeout(_progressHideTimer);
      const panel=progressPanel(), value=Math.max(0,Math.min(100,Number(percent)||0));
      panel.style.display='block';
      panel.querySelector('[data-role="title"]').textContent=title||'Operação';
      panel.querySelector('[data-role="detail"]').textContent=detail||'A processar…';
      panel.querySelector('[data-role="percent"]').textContent=Math.round(value)+'%';
      panel.querySelector('[data-role="bar"]').style.width=value+'%';
    } catch(error) { console.debug('[SGE] Painel de progresso indisponível:',error); }
  }
  function finishProgress(title, detail, outcome, complete) {
    const currentPercent=_progressPanel?parseFloat(_progressPanel.querySelector('[data-role="percent"]').textContent)||0:0;
    const warning=outcome==='warning', failed=outcome===true;
    updateProgress(title,detail,outcome&&!complete?currentPercent:100);
    if(_progressPanel) {
      const bar=_progressPanel.querySelector('[data-role="bar"]');
      if(bar) bar.style.background=warning?'#d69e2e':failed?'#dc6b6b':'#16a36a';
    }
    _progressHideTimer=setTimeout(()=>{if(_progressPanel)_progressPanel.style.display='none';_progressHideTimer=null;},outcome?9000:4500);
  }
  function finishRestoreProgress(operation, result) {
    const status=result&&result.status;
    if(status==='committed') finishProgress(operation+' concluída','Restauro remoto confirmado',false);
    else if(status==='committed_with_asset_errors') finishProgress(operation+' concluída com avisos','Dados confirmados; alguns ficheiros falharam','warning',true);
    else if(status==='not_performed') finishProgress(operation+' concluída (local)','Este ZIP não inclui restauro remoto','warning',true);
    else if(status) {
      const details={
        blocked:'Diagnóstico bloqueou o restauro remoto',
        blocked_local_conflicts:'Conflitos locais impediram o restauro remoto',
        cancelled:'Restauro remoto cancelado antes do início',
        cancelled_after_diagnosis:'Preparação guardada; confirmação ainda pendente'
      };
      finishProgress(operation+' requer atenção',details[status]||result.reason||('Estado remoto: '+status),'warning');
    } else finishProgress(operation+' concluída','Recuperação local concluída',false);
  }
  async function client() {
    const sb = window._SB && window._SB.db && window._SB.db._supabaseClient;
    if (!sb || typeof sb.from !== 'function') throw new Error('Cliente Supabase autenticado indisponível. O backup remoto não pode ser confirmado.');
    const { data, error } = await sb.auth.getSession();
    if (error || !data || !data.session) throw new Error('É necessário iniciar sessão para recolher os dados remotos.');
    return sb;
  }
  async function localStores() {
    if (typeof window.ensureDB === 'function') await window.ensureDB();
    const dbName = typeof window._sgeIndexedDbName === 'function'
      ? window._sgeIndexedDbName()
      : 'SGEv4_MCN_rqmkhnzuovpcgrsbbcdm';
    const db = await new Promise((resolve,reject) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('A IndexedDB está bloqueada por outro separador.'));
    });
    try {
      const names = Array.from(db.objectStoreNames);
      const result = {};
      for (const name of names) {
        if(SECRET_KEY.test(name)||/(auth|oauth|state|reset|generation)/i.test(name)) continue;
        result[name] = await new Promise((resolve,reject) => {
          const req = db.transaction(name,'readonly').objectStore(name).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
      }
      try {
        const pendingKey=typeof window._sgeProjectStorageKey==='function'
          ? window._sgeProjectStorageKey('sge_sync_pending')+'_config_permissoes_professores'
          : 'sge_sync_pending_rqmkhnzuovpcgrsbbcdm_config_permissoes_professores';
        const pendingRaw=localStorage.getItem(pendingKey);
        if(pendingRaw) result.custom_config_pending=[{table:'config',id:'permissoes_professores',data:JSON.parse(pendingRaw)}];
        const localStorageData={};
        for(let index=0;index<localStorage.length;index++) {
          const key=localStorage.key(index);
          if(!key||!/^sge_/i.test(key)||SECRET_KEY.test(key)||/(auth|oauth|state|reset|generation)/i.test(key)) continue;
          const raw=localStorage.getItem(key);
          if(raw===null) continue;
          try { localStorageData[key]=JSON.stringify(scrub(JSON.parse(raw))); }
          catch(_) { localStorageData[key]=raw; }
        }
        result.local_storage=localStorageData;
      } catch (error) { throw new Error('Não foi possível recolher a configuração local pendente: '+(error&&error.message||String(error))); }
      return result;
    } finally { db.close(); }
  }
  async function currentLocalStoreNames() {
    const dbName = typeof window._sgeIndexedDbName === 'function' ? window._sgeIndexedDbName() : 'SGEv4_MCN_rqmkhnzuovpcgrsbbcdm';
    const db = await new Promise((resolve,reject) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('A IndexedDB está bloqueada por outro separador.'));
    });
    try { return new Set(Array.from(db.objectStoreNames)); }
    finally { db.close(); }
  }
  let _backupExportActive = false;
  async function exportBackup(auto) {
    if (_backupExportActive) throw new Error('Já existe uma exportação integral neste separador.');
    _backupExportActive = true;
    updateProgress('A exportar backup','A preparar ligação e assinatura do esquema',1);
    try {
      if (!navigator.locks || typeof navigator.locks.request !== 'function') {
        throw new Error('Este navegador não disponibiliza bloqueio seguro entre separadores. Actualiza o navegador antes de iniciar o backup.');
      }
      let acquired = false;
      const result = await navigator.locks.request('sge-backup-integral-export', { mode:'exclusive', ifAvailable:true }, async lock => {
        if (!lock) throw new Error('Já existe uma exportação integral em curso noutro separador. Aguarda que termine.');
        acquired = true;
        return await _exportBackupUnlocked(auto);
      });
      if (!acquired) throw new Error('Não foi possível obter o bloqueio exclusivo da exportação.');
      finishProgress('Exportação concluída','Ficheiro ZIP criado e validado',false);
      return result;
    } catch(error) {
      finishProgress('Exportação interrompida',error&&error.message||String(error),true);
      throw error;
    } finally { _backupExportActive = false; }
  }
  async function _exportBackupUnlocked(auto) {
    const JSZip = window.JSZip || (window.SGELazy && await window.SGELazy.loadFeature('backup-zip',['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']), window.JSZip);
    if (!JSZip) throw new Error('A biblioteca ZIP não está disponível.');
    const sb = await client();
    const local = await localStores();
    const schemaResponse = await sb.functions.invoke('sge-backup-integral', {body:{action:'schema_snapshot'}});
    if (schemaResponse.error || !schemaResponse.data || !schemaResponse.data.schema_snapshot) {
      throw new Error('Não foi possível obter a assinatura real do esquema Supabase: '+
        (schemaResponse.data && schemaResponse.data.error || schemaResponse.error && schemaResponse.error.message || 'resposta inválida'));
    }
    const schemaSnapshot = schemaResponse.data.schema_snapshot;
    const storageAssets=[];
    let storageCursor={asset_index:0,byte_offset:0};
    let currentAsset=null;
    let storageComplete=false;
    let storageTotalAssets=null,storageTotalBytes=null;
    let storageChunks=0;
    while(!storageComplete){
      const storageResponse=await sb.functions.invoke('sge-backup-integral',{
        body:{action:'export_storage_assets',cursor:storageCursor}
      });
      if(storageResponse.error||!storageResponse.data||!storageResponse.data.chunk&&storageResponse.data.complete!==true){
        throw new Error('Não foi possível exportar os recursos Storage: '+
          (storageResponse.data&&storageResponse.data.error||storageResponse.error&&storageResponse.error.message||'resposta inválida'));
      }
      const data=storageResponse.data;
      if(!Number.isSafeInteger(Number(data.total_assets))||Number(data.total_assets)<0||
         !Number.isSafeInteger(Number(data.total_bytes))||Number(data.total_bytes)<0||Number(data.total_bytes)>50*1024*1024){
        throw new Error('O inventário de recursos Storage devolveu limites inválidos.');
      }
      if(storageTotalAssets===null){storageTotalAssets=Number(data.total_assets);storageTotalBytes=Number(data.total_bytes);}
      else if(storageTotalAssets!==Number(data.total_assets)||storageTotalBytes!==Number(data.total_bytes)){
        throw new Error('O inventário Storage mudou durante a exportação. Backup interrompido.');
      }
      const chunk=data.chunk;
      if(chunk){
        if(!['school-assets','academic-year-archives'].includes(chunk.bucket)||
           typeof chunk.path!=='string'||!chunk.path||!Number.isSafeInteger(Number(chunk.size))||
           Number(chunk.size)<0||Number(chunk.size)>(chunk.bucket==='school-assets'?5*1024*1024:50*1024*1024)||
           !Number.isSafeInteger(Number(chunk.offset))||Number(chunk.offset)<0||
           typeof chunk.base64!=='string'||!Number.isSafeInteger(storageCursor.asset_index)||
           Number(chunk.offset)!==Number(storageCursor.byte_offset)){
          throw new Error('Foi recebido um bloco Storage inválido.');
        }
        if(!currentAsset){
          if(Number(chunk.offset)!==0)throw new Error('O primeiro bloco de um ficheiro Storage está incompleto.');
          currentAsset={bucket:chunk.bucket,path:chunk.path,content_type:String(chunk.content_type||'application/octet-stream'),
            size:Number(chunk.size),base64:'',nextOffset:0};
        }
        if(currentAsset.bucket!==chunk.bucket||currentAsset.path!==chunk.path||
           currentAsset.size!==Number(chunk.size)||currentAsset.nextOffset!==Number(chunk.offset)){
          throw new Error('A sequência de blocos Storage não corresponde ao ficheiro actual.');
        }
        currentAsset.base64+=chunk.base64;
        const decodedBytes=atob(chunk.base64).length;
        currentAsset.nextOffset+=decodedBytes;
        if(currentAsset.nextOffset>currentAsset.size)throw new Error('Os blocos Storage excedem o tamanho declarado.');
        if(chunk.complete){
          if(currentAsset.nextOffset!==currentAsset.size)throw new Error('O ficheiro Storage terminou antes do tamanho declarado.');
          storageAssets.push({bucket:currentAsset.bucket,path:currentAsset.path,content_type:currentAsset.content_type,
            size:currentAsset.size,base64:currentAsset.base64});
          currentAsset=null;
        }
      }
      storageComplete=data.complete===true;
      if(!storageComplete){
        const next=data.next_cursor;
        if(!next||!Number.isSafeInteger(Number(next.asset_index))||!Number.isSafeInteger(Number(next.byte_offset))||
           (Number(next.asset_index)===Number(storageCursor.asset_index)&&Number(next.byte_offset)<=Number(storageCursor.byte_offset))){
          throw new Error('O cursor de continuação Storage é inválido ou não avançou.');
        }
        storageCursor={asset_index:Number(next.asset_index),byte_offset:Number(next.byte_offset)};
      }else if(currentAsset){
        throw new Error('A exportação terminou com um ficheiro Storage incompleto.');
      }
      storageChunks++;
      updateProgress('A exportar ficheiros Storage',
        storageAssets.length.toLocaleString('pt-PT')+'/'+storageTotalAssets.toLocaleString('pt-PT')+' ficheiros · bloco '+storageChunks.toLocaleString('pt-PT'),
        3+2*(storageTotalAssets?storageAssets.length/storageTotalAssets:1));
      if(storageChunks>1000)throw new Error('A exportação Storage excedeu o limite de blocos de segurança.');
    }
    if(storageAssets.length!==storageTotalAssets||
       storageAssets.reduce((sum,item)=>sum+Number(item.size||0),0)!==storageTotalBytes){
      throw new Error('A contagem final dos recursos Storage não corresponde ao inventário confirmado.');
    }
    const files = {}, counts = {}, errors = [], localPendingCounts = {}, localPendingConflicts = [];
    const tableList = TABLES.filter(([name]) => !OMIT_TABLES.has(name));
    files['dados/storage-assets.json'] = JSON.stringify(storageAssets);
    counts.storage_assets = storageAssets.length;
    const schemaNames = (schemaSnapshot.tables || []).map(item => item.name).sort();
    const exportNames = tableList.map(([name]) => name).sort();
    if (JSON.stringify(schemaNames) !== JSON.stringify(exportNames)) {
      throw new Error('A lista de tabelas da assinatura do esquema não corresponde à lista de exportação. Backup cancelado.');
    }
    for (let tableIndex=0;tableIndex<tableList.length;tableIndex++) {
      const [table,pk]=tableList[tableIndex];
      let rows = [], cursor = null, expectedCount = null, offset = 0;
      updateProgress('A exportar backup',table+' · a obter registos',5+90*tableIndex/tableList.length);
      const seenKeys = new Set();
      while (true) {
        const {data,error} = await sb.functions.invoke('sge-backup-integral', {
          body: { action:'export_batch', table, cursor, max_pages:12, max_bytes:5*1024*1024, max_ms:8500 }
        });
        if (error || !data || data.error) {
          errors.push(table + ': ' + (data && data.error || error && error.message || 'resposta inválida do serviço de backup'));
          break;
        }
        if (data.table !== table || Number(data.offset) !== offset || !Array.isArray(data.rows) ||
            !Number.isSafeInteger(Number(data.total)) || Number(data.total) < 0 ||
            Number(data.returned) !== data.rows.length || typeof data.complete !== 'boolean') {
          errors.push(table + ': resposta de paginação inválida.');
          break;
        }
        if (expectedCount === null) expectedCount = Number(data.total);
        else if (Number(data.total) !== expectedCount) {
          errors.push(table + ': a contagem total mudou durante a exportação ('+expectedCount+'/'+data.total+').');
          break;
        }
        if (data.rows.length === 0 && offset < expectedCount) {
          errors.push(table + ': o servidor não devolveu linhas antes da contagem total ('+offset+'/'+expectedCount+').');
          break;
        }
        for (const row of data.rows) {
          if (!row || typeof row !== 'object' || Array.isArray(row) ||
              !pk.length || pk.some(field => row[field] === null || row[field] === undefined)) {
            errors.push(table + ': foi recebido um registo sem chave primária válida.');
            break;
          }
          const key = keyOf(row, pk);
          if (seenKeys.has(key)) {
            errors.push(table + ': foi detectada uma chave primária repetida durante a paginação.');
            break;
          }
          seenKeys.add(key);
        }
        if (errors.some(e => e.startsWith(table+':'))) break;
        rows.push(...data.rows.map(scrub));
        offset += data.rows.length;
        const tableFraction=expectedCount>0?Math.min(1,offset/expectedCount):1;
        updateProgress('A exportar backup',table+' · '+offset.toLocaleString('pt-PT')+'/'+expectedCount.toLocaleString('pt-PT')+' registos',
          5+90*(tableIndex+tableFraction)/tableList.length);
        if (rows.length > expectedCount || offset > 5000000) {
          errors.push(table + ': limite de segurança ou contagem excedida.');
          break;
        }
        if (data.complete) {
          if (data.next_cursor !== null || rows.length !== expectedCount || offset !== expectedCount) {
            errors.push(table + ': a exportação foi declarada completa sem corresponder à contagem total ('+rows.length+'/'+expectedCount+').');
          }
          break;
        }
        if (!data.next_cursor || data.next_cursor.table !== table ||
            Number(data.next_cursor.offset) !== offset || Number(data.next_cursor.total) !== expectedCount ||
            !Number.isSafeInteger(Number(data.next_cursor.page_size)) ||
            Number(data.next_cursor.page_size) < 1 || Number(data.next_cursor.page_size) > 1000) {
          errors.push(table + ': cursor de continuação inválido ou sem progresso.');
          break;
        }
        cursor = data.next_cursor;
      }
      if (errors.some(e => e.startsWith(table+':'))) break;
      if (rows.length !== expectedCount) {
        errors.push(table + ': exportação parcial ('+rows.length+'/'+expectedCount+').');
        break;
      }
      inspectLocalPendingRows(table,rows,local,localPendingConflicts,localPendingCounts);
      const path = 'dados/'+table+'.json';
      files[path] = JSON.stringify(rows);
      counts[table] = rows.length;
      updateProgress('A exportar backup',table+' · concluída',5+90*(tableIndex+1)/tableList.length);
    }
    if (errors.length) throw new Error('Backup interrompido: não foi possível garantir a recolha integral. '+errors.join(' | '));
    files['dados/indexeddb-local.json'] = JSON.stringify(scrub(local));
    counts.indexeddb_local = Object.entries(local).filter(([name])=>name!=='custom_config_pending').reduce((n,[name,rows])=>n+(Array.isArray(rows)?rows.length:(name==='local_storage'&&rows&&typeof rows==='object'?Object.keys(rows).length:0)),0);
    const manifest = {
      format:'SGE_BACKUP_INTEGRAL', schema_version:'3.0.0', created_at:now(),
      project_ref: window._SB && window._SB._schoolId || null,
      school_year: (window.S && window.S.ano) || null,
      completeness:'all-allowlisted-system-data-tables-and-approved-storage-buckets-exported-with-explicit-security-and-runtime-exclusions',
      visibility_scope:'Tabelas públicas autorizadas e ficheiros dos buckets school-assets e academic-year-archives exportados no servidor após verificação VIP; exclusões de segurança, Auth e staging declaradas no manifesto.',
      business_data_verified:true,
      full_database_verified:false,
      snapshot_consistency:'paginated_per_table_across_independent_requests',
      consistent_snapshot_verified:false,
      consistency_notice:'As páginas são lidas em pedidos separados, não numa única transacção MVCC global. Evitar sincronizações e alterações concorrentes durante a exportação.',
      credential_policy:'passwords_hashes_verifiers_tokens_and_auth_records_excluded',
      auth_policy:'auth_users_never_created_updated_or_deleted; existing_profile_role_status_email_preserved',
      restore_strategy:'remote_snapshot_schema_diagnosis_then_chunked_staging_and_single_transactional_upsert_without_remote_deletes; pending_local_writes_remain_in_local_queue_for_manual_sync; notes_via_field_level_audited_rpc; storage_assets_after_database_commit',
      delete_policy:'remote_delete_tombstones_are_never_applied_by_restore_and_remain_in_local_recovery',
      local_recovery:'complete_archive_vault_plus_compatible_operational_indexeddb_stores',
      schema_snapshot:schemaSnapshot,
      remote_tables:tableList.map(([name,primary_key])=>({name,primary_key,records:counts[name]||0})),
      storage_buckets_included:['school-assets','academic-year-archives'],
      storage_buckets_excluded:[],
      storage_assets:storageAssets.map(({bucket,path,content_type,size})=>({bucket,path,content_type,size})),
      local_pending_counts:localPendingCounts,
      local_pending_deletions:(local.sync_deletions||[]).length,
      local_pending_conflicts:localPendingConflicts,
      local_remote_merge_policy:'Remote snapshot remains authoritative in remote restore; pending local writes are separately preserved in IndexedDB and sync_queue for normal manual sync after restore; note changes use field markers; history remains append-only; delete tombstones are retained locally and never applied by restore.',
      local_stores:Object.fromEntries(Object.entries(local).filter(([name,rows])=>name!=='custom_config_pending'&&Array.isArray(rows)).map(([name,rows])=>[name,rows.length])),
      local_storage_keys:Object.keys(local.local_storage||{}).length,
      local_custom_pending_config_count:(local.custom_config_pending||[]).length,
      files:{}
    };
    for (const [path,content] of Object.entries(files)) {
      const value = JSON.parse(content);
      const records = Array.isArray(value) ? value.length : Object.entries(value || {}).reduce((n,[name,rows])=>n+(Array.isArray(rows)?rows.length:(name==='local_storage'&&rows&&typeof rows==='object'?Object.keys(rows).length:0)),0);
      manifest.files[path]={records,sha256:await sha(content)};
    }
    manifest.excluded_tables = EXCLUDED_TABLES;
    manifest.excluded_table_reasons = {
      sge_active_database_config:'Selecção da ligação activa, específica do dispositivo/projecto.',
      sge_database_connections:'Contém referências obrigatórias a segredos OAuth guardados no Vault.',
      sge_database_manager_config:'Configuração OAuth com referência obrigatória a segredo no Vault.',
      sge_database_oauth_states:'Estados transitórios OAuth e hashes de validação.',
      sge_database_transfer_jobs:'Processos de transferência ligados a projectos/conexões que não são exportados por dependerem de segredos do Vault.',
      sge_managed_projects:'Registos ligados a conexões e segredos do Vault; requerem nova autorização.',
      sge_manual_installation_marker:'Marcador técnico de instalação específico do projecto.',
      sge_system_reset_state:'Estado e geração de segurança do reset; nunca restaurar sobre o destino.',
      academic_year_restore_staging:'Blocos temporários de restauro anual.',
      sge_backup_restore_jobs:'Controlo técnico dos processos de restauro integral.',
      sge_backup_restore_chunks:'Staging temporário do restauro integral.',
      sge_backup_notas_mac4_20261223:'Tabela técnica legada sem chave primária estável.'
    };
    manifest.excluded_record_filters = {
      academic_year_restore_runs:'Registos com restore_status=staging são transitórios e não são exportados; os estados completed/failed e o histórico permanecem incluídos.'
    };
    manifest.excluded_storage_bucket_reasons = {};
    manifest.full_database_verification_reason = 'Registos Supabase Auth, credenciais e tabelas transitórias ou ligadas a segredos do gestor de bases de dados não são exportados. A consistência MVCC global não é garantida.';
    manifest.remote_restore = 'not_performed';
    const zip = new JSZip();
    for (const [path,content] of Object.entries(files)) zip.file(path,content);
    zip.file('manifest.json',JSON.stringify(manifest,null,2));
    zip.file('LEIA-ME.txt','Arquivo SGE com todas as tabelas de negócio, auditoria e sincronização autorizadas, assinatura do esquema (colunas, chaves, restrições, RLS e triggers), ficheiros dos buckets school-assets e academic-year-archives, todas as stores IndexedDB e chaves SGE não sensíveis do localStorage. Credenciais, segredos, registos Supabase Auth, estados OAuth, configurações ligadas a segredos do Vault, estado de reset, blocos temporários de restauro e execuções anuais ainda em staging nunca são exportados. A exportação é paginada por tabela e não representa uma única transacção MVCC global; evitar sincronizações e alterações concorrentes enquanto o ZIP é criado. Os objectos Storage têm limite de 5 MB por ficheiro em school-assets, até 50 MB por ficheiro em academic-year-archives e 50 MB no total; se algum limite for excedido, o backup é interrompido sem declarar sucesso. A restauração remota exige diagnóstico, preparação por blocos e confirmação transaccional. Não elimina registos remotos ausentes no ZIP. Alterações locais e tombstones de eliminação permanecem na fila local para sincronização manual posterior. As notas passam pela RPC auditada de campos; ficheiros Storage são repostos depois da transacção de dados. Conteúdo sem correspondência com o esquema ou stores da versão de destino fica preservado na área de recuperação e é reportado, não é aplicado silenciosamente.');
    const blob = await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download='sge_backup_integral_'+new Date().toISOString().slice(0,10)+'.zip';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000);
    if (!auto) { if(typeof window.logAction==='function') window.logAction('backup','sistema','Backup integral ZIP local realizado'); toast('ZIP criado. As tabelas autorizadas e os recursos escolares foram exportados. '+(localPendingConflicts.length?localPendingConflicts.length+' conflito(s) local(is) ficaram preservados para revisão. ':'')+'Consulte o manifesto para exclusões e cobertura.','warning',10000); }
    return true;
  }
  async function openRecoveryDB() {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('SGEBackupRecovery_v1',1);
      req.onupgradeneeded=()=>{
        const db=req.result;
        if(!db.objectStoreNames.contains('imports')) db.createObjectStore('imports',{keyPath:'id'});
        if(!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks',{keyPath:'id'});
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error||new Error('Não foi possível abrir a área local de recuperação.'));
      req.onblocked=()=>reject(new Error('A área local de recuperação está bloqueada por outro separador.'));
    });
  }
  function recoveryPut(db,storeName,value) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(storeName,'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error||new Error('Falha ao guardar bloco de recuperação.'));
      tx.onabort=()=>reject(tx.error||new Error('Gravação do bloco de recuperação cancelada.'));
    });
  }
  function recoveryCount(db,storeName,archiveId) {
    return new Promise((resolve,reject)=>{
      const req=db.transaction(storeName,'readonly').objectStore(storeName).getAll();
      req.onsuccess=()=>resolve((req.result||[]).filter(row=>row.archiveId===archiveId).length);
      req.onerror=()=>reject(req.error);
    });
  }
  async function recoveryDeleteChunks(db,archiveId) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('chunks','readwrite'),store=tx.objectStore('chunks');
      const req=store.getAll();
      req.onsuccess=()=>{for(const row of req.result||[]) if(row.archiveId===archiveId) store.delete(row.id);};
      req.onerror=()=>reject(req.error||new Error('Falha ao limpar blocos incompletos.'));
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error||new Error('Falha ao limpar blocos incompletos.'));
      tx.onabort=()=>reject(tx.error||new Error('Limpeza dos blocos incompletos cancelada.'));
    });
  }
  async function listRecoveryArchives() {
    const db = await openRecoveryDB();
    try {
      return await new Promise((resolve,reject) => {
        const req=db.transaction('imports','readonly').objectStore('imports').getAll();
        req.onsuccess=()=>resolve((req.result||[]).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))));
        req.onerror=()=>reject(req.error||new Error('Não foi possível consultar os arquivos de recuperação.'));
      });
    } finally { db.close(); }
  }
  async function readRecoveryArchive(archiveId) {
    if (!archiveId) throw new Error('Identificador do arquivo de recuperação em falta.');
    const db = await openRecoveryDB();
    try {
      const record = await new Promise((resolve,reject) => {
        const req=db.transaction('imports','readonly').objectStore('imports').get(archiveId);
        req.onsuccess=()=>resolve(req.result||null);
        req.onerror=()=>reject(req.error);
      });
      if (!record) throw new Error('Arquivo de recuperação não encontrado.');
      const chunks = await new Promise((resolve,reject) => {
        const req=db.transaction('chunks','readonly').objectStore('chunks').getAll();
        req.onsuccess=()=>resolve((req.result||[]).filter(row=>row.archiveId===archiveId));
        req.onerror=()=>reject(req.error);
      });
      chunks.sort((a,b)=>String(a.path).localeCompare(String(b.path))||Number(a.offset)-Number(b.offset));
      const files = {};
      for (const chunk of chunks) {
        if (chunk.path.startsWith('dados/indexeddb-local/')) {
          const store=chunk.path.slice('dados/indexeddb-local/'.length).replace(/\.json$/,'');
          if (!files['dados/indexeddb-local.json']) files['dados/indexeddb-local.json']={};
          if (!files['dados/indexeddb-local.json'][store]) files['dados/indexeddb-local.json'][store]=[];
          files['dados/indexeddb-local.json'][store].push(...chunk.rows);
        } else {
          if (!files[chunk.path]) files[chunk.path]=[];
          files[chunk.path].push(...chunk.rows);
        }
      }
      return {archiveId,manifest:record.manifest,files,report:record};
    } finally { db.close(); }
  }
  async function saveRestoreCheckpoint(archiveId, patch) {
    if (!archiveId) return;
    const db = await openRecoveryDB();
    try {
      const record = await new Promise((resolve,reject) => {
        const req=db.transaction('imports','readonly').objectStore('imports').get(archiveId);
        req.onsuccess=()=>resolve(req.result||null);
        req.onerror=()=>reject(req.error||new Error('Não foi possível ler o arquivo de recuperação.'));
      });
      if (!record) throw new Error('Arquivo de recuperação não encontrado para guardar o progresso remoto.');
      await recoveryPut(db,'imports',{...record,...patch,updatedAt:now()});
    } finally { db.close(); }
  }
  function isTransientRestoreError(error) {
    const status=Number(error&&(error.status||error.statusCode||error.context&&error.context.status)||0);
    const code=String(error&&error.code||'');
    const message=String(error&&error.message||error||'');
    return [408,425,429].includes(status)||status>=500||/^08/.test(code)||
      /network|fetch failed|failed to fetch|connection reset|timed? out|temporar|gateway/i.test(message);
  }
  const RESTORE_STAGE_MAX_ROWS = 500;
  // A RPC de staging valida segredos e chaves por registo; limitar o JSON
  // evita statement_timeout nas tabelas de arquivo/importação com linhas grandes.
  const RESTORE_STAGE_MAX_BYTES = 512 * 1024;

  function buildRestoreStageBatches(rows) {
    const encoder = new TextEncoder();
    const batches = [];
    let block = [], bytes = 2; // '[' e ']'
    for (const row of rows || []) {
      const serialized = JSON.stringify(row);
      if (typeof serialized !== 'string') throw new Error('Um registo do ZIP não pode ser serializado para o restauro.');
      const rowBytes = encoder.encode(serialized).length;
      if (rowBytes + 2 > RESTORE_STAGE_MAX_BYTES) {
        throw new Error('Um registo excede o limite seguro de tamanho de um bloco de restauro.');
      }
      if (block.length && (block.length >= RESTORE_STAGE_MAX_ROWS || bytes + 1 + rowBytes > RESTORE_STAGE_MAX_BYTES)) {
        batches.push(block);
        block = [];
        bytes = 2;
      }
      const separatorBytes = block.length ? 1 : 0;
      if (bytes + separatorBytes + rowBytes > RESTORE_STAGE_MAX_BYTES) {
        throw new Error('Não foi possível dividir um registo num bloco de restauro seguro.');
      }
      block.push(row);
      bytes += separatorBytes + rowBytes;
    }
    if (block.length) batches.push(block);
    if (!batches.length) batches.push([]);
    return batches;
  }

  function buildLegacyRestoreStageBatches(rows) {
    const batches = [];
    for (let offset = 0; offset < rows.length; offset += RESTORE_STAGE_MAX_ROWS) {
      batches.push(rows.slice(offset, offset + RESTORE_STAGE_MAX_ROWS));
    }
    if (!batches.length) batches.push([]);
    return batches;
  }

  function selectRestoreStageBatches(rows, stagedMap, table) {
    const adaptive = buildRestoreStageBatches(rows);
    const existing = [...stagedMap.entries()].filter(([key]) => key.startsWith(table + ':'));
    if (!existing.length) return adaptive;

    const legacy = buildLegacyRestoreStageBatches(rows);
    const matches = batches => existing.every(([key, rowCount]) => {
      const index = Number(key.slice(table.length + 1));
      return Number.isInteger(index) && index >= 0 && batches[index] && batches[index].length === rowCount;
    });
    const adaptiveMatches = matches(adaptive);
    const legacyMatches = matches(legacy);

    if (adaptiveMatches && legacyMatches) {
      const sameLayout = adaptive.length === legacy.length &&
        adaptive.every((block, index) => block.length === legacy[index].length);
      if (sameLayout) return adaptive;
      const indices = existing.map(([key]) => Number(key.slice(table.length + 1))).sort((a, b) => a - b);
      const contiguousPrefix = indices.length > 0 && indices[0] === 0 && indices.every((value, index) => value === index);
      if (!contiguousPrefix) {
        throw new Error('O restauro tem blocos antigos fora de sequência e não é possível determinar com segurança a divisão original de ' + table + '.');
      }
      return adaptive;
    }
    if (adaptiveMatches) return adaptive;
    if (legacyMatches) return legacy;
    throw new Error('Os blocos já preparados de ' + table + ' não correspondem à divisão actual do ZIP. O processo foi preservado sem sobrescrever dados.');
  }

  async function commitRemoteRestoreInBatches(sb,restoreId,progress) {
    let commitResult=null;
    for(let attempt=0;attempt<100;attempt++) {
      const committed=await sb.rpc('sge_backup_restore_commit',{p_restore_id:restoreId});
      if(committed.error||!committed.data) {
        const statusCheck=await sb.rpc('sge_backup_restore_status',{p_restore_id:restoreId});
        if(!statusCheck.error&&statusCheck.data&&statusCheck.data.status==='committed') {
          return {
            result:{...(statusCheck.data.result||{}),status:'committed',restore_id:restoreId},
            diagnostic:statusCheck.data.diagnostic||null
          };
        }
        throw new Error('A transacção remota não foi confirmada: '+
          (committed.error&&committed.error.message||statusCheck.error&&statusCheck.error.message||'estado não confirmado'));
      }
      commitResult=committed.data;
      if(commitResult.status==='committed') return {result:commitResult,diagnostic:null};
      if(commitResult.status!=='in_progress') {
        throw new Error('Estado inesperado durante o commit remoto: '+String(commitResult.status||'sem estado'));
      }
      const applied=Number(commitResult.applied_chunks||0);
      const total=Number(commitResult.total_chunks||0);
      const ratio=total>0?Math.min(1,applied/total):0;
      progress('A confirmar restauro remoto',
        applied.toLocaleString('pt-PT')+'/'+total.toLocaleString('pt-PT')+
        ' blocos · '+Number(commitResult.applied_rows||0).toLocaleString('pt-PT')+
        '/'+Number(commitResult.total_rows||0).toLocaleString('pt-PT')+' registos',
        92+2*ratio);
    }
    const statusCheck=await sb.rpc('sge_backup_restore_status',{p_restore_id:restoreId});
    if(!statusCheck.error&&statusCheck.data&&statusCheck.data.status==='committed') {
      return {
        result:{...(statusCheck.data.result||{}),status:'committed',restore_id:restoreId},
        diagnostic:statusCheck.data.diagnostic||null
      };
    }
    throw new Error('O restauro continua pendente após 100 lotes. A preparação e os blocos aplicados foram preservados para retoma.');
  }

  async function restoreRemote(manifest, parsed, options) {
    options=options||{};
    const archiveId=options.archiveId||null;
    let restoreId=options.restoreId||null;
    if (!manifest || manifest.schema_version !== '3.0.0' || !manifest.schema_snapshot) {
      throw new Error('Este ZIP não contém a assinatura de esquema necessária para o restauro remoto.');
    }
    const assets = parsed['dados/storage-assets.json'] || [];
    if (!Array.isArray(assets) || assets.some(asset => !asset || !['school-assets','academic-year-archives'].includes(asset.bucket) ||
        typeof asset.path !== 'string' || !asset.path || asset.path.startsWith('/') || asset.path.split('/').some(part=>part==='.'||part==='..') || asset.path.includes('\\') || asset.path.split('').some(ch=>ch.charCodeAt(0)<32) || typeof asset.base64 !== 'string' || (asset.base64.length===0 && Number(asset.size)!==0) ||
        asset.base64.length > 70*1024*1024 || !Number.isSafeInteger(Number(asset.size)) ||
        Number(asset.size) < 0 || Number(asset.size) > (asset.bucket==='school-assets'?5*1024*1024:50*1024*1024)) ||
        assets.reduce((total,asset)=>total+Number(asset&&asset.size||0),0)>50*1024*1024) {
      throw new Error('O ZIP contém recursos escolares inválidos ou excede os limites de tamanho autorizados.');
    }
    const sb = await client();
    const pendingConflicts = Array.isArray(manifest.local_pending_conflicts) ? manifest.local_pending_conflicts : [];
    const pendingLocalCount = Object.values(manifest.local_pending_counts||{}).reduce((total,value)=>total+(Number(value)||0),0)+(Number(manifest.local_pending_deletions)||0);
    if (pendingConflicts.length) {
      return {status:'blocked_local_conflicts',pendingConflicts,pendingLocalCount,
        reason:'Existem alterações locais pendentes com conflitos de identidade ou de conteúdo. O restauro remoto foi bloqueado para evitar perda de dados.'};
    }

    let currentStatus=null;
    let commitResult=null;
    let diagnosticData=null;
    let businessCommitCompleted=false;
    if (restoreId) {
      const statusCheck=await sb.rpc('sge_backup_restore_status',{p_restore_id:restoreId});
      if (statusCheck.error || !statusCheck.data) {
        throw new Error('Não foi possível recuperar o estado do restauro ' + restoreId + ': ' +
          (statusCheck.error&&statusCheck.error.message||'resposta inválida'));
      }
      currentStatus=statusCheck.data;
      if (currentStatus.status==='aborted') {
        throw new Error('O processo remoto ' + restoreId + ' já foi cancelado e não pode ser retomado.');
      }
      if (currentStatus.status==='committed') {
        businessCommitCompleted=true;
        commitResult={...(currentStatus.result||{}),status:'committed',restore_id:restoreId};
        diagnosticData=currentStatus.diagnostic||null;
      } else if (currentStatus.status!=='staging') {
        throw new Error('O processo remoto ' + restoreId + ' está num estado não retomável: ' + currentStatus.status);
      } else if (!Array.isArray(currentStatus.staged_chunks)) {
        throw new Error('A base de dados ainda não disponibiliza o progresso dos blocos. Aplique a migração de retoma antes de continuar.');
      }
    } else {
      const pendingNotice = pendingLocalCount
        ? ' Existem ' + pendingLocalCount + ' alterações locais pendentes e eliminações registadas que serão preservadas na fila local e NÃO serão aplicadas nesta transacção remota; poderão ser sincronizadas manualmente depois.'
        : '';
      if (!confirm('Iniciar o restauro remoto? Os registos correspondentes serão actualizados por chave primária. Os registos que não constam do ZIP NÃO serão apagados. Credenciais e Supabase Auth ficam protegidos.' + pendingNotice)) {
        return {status:'cancelled',pendingConflicts,pendingLocalCount};
      }
      const begun = await sb.rpc('sge_backup_restore_begin', {p_manifest:manifest});
      if (begun.error || !begun.data || !begun.data.restore_id) {
        throw new Error('Não foi possível iniciar a preparação remota: ' + (begun.error && begun.error.message || 'resposta inválida'));
      }
      restoreId=begun.data.restore_id;
      try {
        await saveRestoreCheckpoint(archiveId,{restoreId,remoteRestore:'staging',remoteRestoreError:null});
      } catch(checkpointError) {
        throw new Error('O processo remoto foi iniciado com o ID '+restoreId+
          ', mas não foi possível guardar esse ID na recuperação local: '+
          (checkpointError&&checkpointError.message||String(checkpointError)));
      }
      const statusCheck=await sb.rpc('sge_backup_restore_status',{p_restore_id:restoreId});
      if (statusCheck.error || !statusCheck.data || !Array.isArray(statusCheck.data.staged_chunks)) {
        throw new Error('O processo foi iniciado (' + restoreId + '), mas não foi possível consultar os blocos preparados. O estado remoto foi preservado.');
      }
      currentStatus=statusCheck.data;
    }

    try {
      if (!businessCommitCompleted) {
        updateProgress('A preparar restauro remoto','A verificar blocos já preparados',68);
        const stagedMap=new Map();
        for (const item of currentStatus.staged_chunks) {
          const key=String(item.table_name||'')+':'+Number(item.chunk_index);
          stagedMap.set(key,Number(item.row_count));
        }
        const tasks=[];
        for (const item of manifest.remote_tables || []) {
          const table=String(item.name||'');
          const rows=parsed['dados/'+table+'.json'];
          if (!Array.isArray(rows)) throw new Error('O ZIP não contém uma lista válida para a tabela '+table+'.');
          const batches=selectRestoreStageBatches(rows,stagedMap,table);
          for(let index=0;index<batches.length;index++) {
            const block=batches[index];
            const key=table+':'+index;
            if(stagedMap.has(key)) {
              if(stagedMap.get(key)!==block.length) {
                throw new Error('O bloco já preparado '+key+' tem uma contagem diferente da cópia local. Não foi sobrescrito.');
              }
              continue;
            }
            tasks.push({table,index,block});
          }
        }

        let cursor=0;
        let completed=0;
        let workerFailure=null;
        const stageTotal=stagedMap.size+tasks.length;
        updateProgress('A preparar restauro remoto',tasks.length.toLocaleString('pt-PT')+' blocos por enviar · '+stagedMap.size.toLocaleString('pt-PT')+' já preparados',
          70+17*stagedMap.size/Math.max(1,stageTotal));
        let checkpointChain=Promise.resolve();
        async function stageWorker() {
          while(cursor<tasks.length&&!workerFailure) {
            const task=tasks[cursor++];
            let lastError=null;
            for(let attempt=0;attempt<=3;attempt++) {
              try {
                const staged=await sb.rpc('sge_backup_restore_stage',{
                  p_restore_id:restoreId,p_table:task.table,p_chunk_index:task.index,p_rows:task.block
                });
                if(staged.error) throw staged.error;
                lastError=null;
                break;
              } catch(error) {
                lastError=error;
                if(attempt===3||!isTransientRestoreError(error)) break;
                await new Promise(resolve=>setTimeout(resolve,600*Math.pow(2,attempt)));
              }
            }
            if(lastError) {
              workerFailure=new Error('Falha ao preparar '+task.table+' bloco '+task.index+': '+
                (lastError.message||String(lastError)));
              break;
            }
            completed++;
            updateProgress('A preparar restauro remoto',task.table+' · bloco '+(task.index+1)+' · '+(stagedMap.size+completed).toLocaleString('pt-PT')+'/'+stageTotal.toLocaleString('pt-PT'),
              70+17*(stagedMap.size+completed)/Math.max(1,stageTotal));
            if(completed%5===0||completed===tasks.length) {
              checkpointChain=checkpointChain.then(()=>saveRestoreCheckpoint(archiveId,{
                restoreId,remoteRestore:'staging',remoteChunksCompleted:stagedMap.size+completed,
                remoteChunksRemaining:tasks.length-completed,remoteRestoreError:null
              }));
            }
          }
        }
        await Promise.all(Array.from({length:Math.min(3,Math.max(1,tasks.length))},()=>stageWorker()));
        await checkpointChain;
        if(workerFailure) throw workerFailure;

        updateProgress('A validar restauro remoto','A executar diagnóstico de esquema e integridade',88);
        const diagnosed=await sb.rpc('sge_backup_restore_diagnose',{p_restore_id:restoreId});
        if(diagnosed.error||!diagnosed.data) {
          throw new Error('Não foi possível concluir o diagnóstico remoto: '+
            (diagnosed.error&&diagnosed.error.message||'resposta inválida'));
        }
        diagnosticData=diagnosed.data;
        if(diagnosticData.compatible!==true) {
          await saveRestoreCheckpoint(archiveId,{restoreId,remoteRestore:'blocked',remoteDiagnostic:diagnosticData});
          return {status:'blocked',restoreId,diagnostic:diagnosticData,pendingLocalCount};
        }
        if(!confirm('Diagnóstico aprovado. Foram verificadas as tabelas, colunas, tipos, chaves, restrições, políticas RLS, contagens, blocos e referências Auth. Confirmar agora a aplicação transaccional dos dados e a reposição posterior dos ficheiros escolares?')) {
          await saveRestoreCheckpoint(archiveId,{restoreId,remoteRestore:'ready_to_commit',remoteDiagnostic:diagnosticData});
          return {status:'cancelled_after_diagnosis',restoreId,diagnostic:diagnosticData,pendingLocalCount};
        }
        updateProgress('A confirmar restauro remoto','A aplicar transacção de dados',92);
        const commitOutcome=await commitRemoteRestoreInBatches(sb,restoreId,updateProgress);
        commitResult=commitOutcome.result;
        if(commitOutcome.diagnostic) diagnosticData=commitOutcome.diagnostic;
        businessCommitCompleted=true;
      }

      const finalStatus=await sb.rpc('sge_backup_restore_status',{p_restore_id:restoreId});
      if(!finalStatus.error&&finalStatus.data&&finalStatus.data.status==='committed') {
        if(finalStatus.data.diagnostic) diagnosticData=finalStatus.data.diagnostic;
        const authAdjustments=diagnosticData&&diagnosticData.auth_adjustments;
        if(authAdjustments) commitResult={...commitResult,auth_adjustments:authAdjustments};
      }
      await saveRestoreCheckpoint(archiveId,{restoreId,remoteRestore:'committed',remoteRestoreError:null,
        remoteDiagnostic:diagnosticData,remoteResult:commitResult});
      const assetErrors=[];
      let restoredAssets=0;
      updateProgress('A repor ficheiros escolares','A transferir recursos do Storage',95);
      for(const asset of assets) {
        try {
          const bytes=base64ToBytes(asset.base64);
          if(bytes.length!==Number(asset.size))throw new Error('O conteúdo do ficheiro não corresponde ao tamanho declarado.');
          const signed=await sb.functions.invoke('sge-backup-integral',{
            body:{action:'create_storage_upload_url',bucket:asset.bucket,path:asset.path,size:bytes.length}
          });
          if(signed.error||!signed.data||!signed.data.token) {
            throw new Error(signed.data&&signed.data.error||signed.error&&signed.error.message||'Não foi recebido o token de envio.');
          }
          const blob=new Blob([bytes],{type:asset.content_type||'application/octet-stream'});
          const uploaded=await sb.storage.from(asset.bucket).uploadToSignedUrl(
            asset.path,signed.data.token,blob,{contentType:asset.content_type||'application/octet-stream',upsert:true}
          );
          if(uploaded.error)throw uploaded.error;
        } catch(assetError) {
          assetErrors.push({bucket:asset.bucket,path:asset.path,error:assetError&&assetError.message||String(assetError)});
        }
        restoredAssets++;
        updateProgress('A repor ficheiros escolares',restoredAssets.toLocaleString('pt-PT')+'/'+assets.length.toLocaleString('pt-PT')+' ficheiros',
          95+4*restoredAssets/Math.max(1,assets.length));
      }
      const result={status:assetErrors.length?'committed_with_asset_errors':'committed',restoreId,
        result:commitResult,diagnostic:diagnosticData,assetErrors,pendingLocalCount};
      await saveRestoreCheckpoint(archiveId,{remoteRestore:result.status,remoteRestoreDetails:result});
      return result;
    } catch(error) {
      if(!businessCommitCompleted) {
        await saveRestoreCheckpoint(archiveId,{restoreId,remoteRestore:'staging_preserved',
          remoteRestoreError:error&&error.message||String(error)}).catch(()=>{});
        throw new Error((error&&error.message||String(error))+
          ' A preparação remota foi preservada para retoma. ID do restauro: '+restoreId+'.');
      }
      throw error;
    }
  }
  async function resumeRemoteRestore(archiveId, restoreIdOverride) {
    updateProgress('A retomar restauro','A recuperar o arquivo e o estado remoto',1);
    try {
      const archive=await readRecoveryArchive(archiveId);
      const restoreId=restoreIdOverride||archive.report&&archive.report.restoreId;
      if(!restoreId) throw new Error('Este arquivo local ainda não tem o ID remoto associado. Indique o ID do processo staging para retomar.');
      const result=await restoreRemote(archive.manifest,archive.files,{archiveId,restoreId,resume:true});
      await saveRestoreCheckpoint(archiveId,{restoreId,remoteRestore:result.status,remoteRestoreDetails:result});
      finishRestoreProgress('Retoma',result); return result;
    } catch(error) {
      finishProgress('Retoma interrompida',error&&error.message||String(error),true); throw error;
    }
  }

  async function importBackup(file) {
    updateProgress('A importar ZIP','A validar o ficheiro seleccionado',1);
    try {
      const result=await _importBackupUnlocked(file);
      if(result===false) finishProgress('Importação cancelada','Nenhuma alteração foi aplicada','warning');
      else finishRestoreProgress('Importação',result&&result.remoteRestore?{status:result.remoteRestore,reason:result.remoteRestoreReason}:null);
      return result;
    } catch(error) {
      finishProgress('Importação interrompida',error&&error.message||String(error),true); throw error;
    }
  }

  async function _importBackupUnlocked(file) {
    if (!file || !/\.zip$/i.test(file.name||'')) throw new Error('Seleccione um ficheiro ZIP válido.');
    const JSZip = window.JSZip || (window.SGELazy && await window.SGELazy.loadFeature('backup-zip',['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']), window.JSZip);
    if (!JSZip) throw new Error('A biblioteca ZIP não está disponível.');
    updateProgress('A importar ZIP','A abrir e verificar a estrutura do arquivo',3);
    const zip=await JSZip.loadAsync(file,{checkCRC32:true});
    const mf=zip.file('manifest.json');
    if(!mf) throw new Error('Manifesto em falta.');
    const manifest=JSON.parse(await mf.async('string'));
    if(manifest.format!=='SGE_BACKUP_INTEGRAL'||!['2.0.0','3.0.0'].includes(manifest.schema_version)||!manifest.files||typeof manifest.files!=='object'||!Object.keys(manifest.files).length) throw new Error('Formato de backup integral incompatível.');
    if(!manifest.files['dados/indexeddb-local.json']) throw new Error('O ZIP não contém a cópia dos dados locais do SGE.');
    const parsed={};
    const manifestEntries=Object.entries(manifest.files);
    const declaredZipPaths=new Set([...manifestEntries.map(([path])=>path),'manifest.json','LEIA-ME.txt']);
    const unmanifestedZipFiles=[];
    for(const [path,entry] of Object.entries(zip.files)) {
      if(entry.dir||declaredZipPaths.has(path)) continue;
      const content=await entry.async('base64');
      unmanifestedZipFiles.push({originalPath:path,encoding:'base64',content,sha256:await sha(content)});
    }
    let validatedFiles=0;
    const manifestRecordCountWarnings=[];
    for(const [path,meta] of manifestEntries) {
      if(!/^dados\/[a-zA-Z0-9_./-]+\.json$/.test(path)||path.includes('..')) throw new Error('Caminho inválido no manifesto: '+path);
      if(!meta||!/^[0-9a-f]{64}$/.test(String(meta.sha256||''))) throw new Error('Hash inválido no manifesto: '+path);
      const entry=zip.file(path); if(!entry) throw new Error('Ficheiro em falta no ZIP: '+path);
      const content=await entry.async('string');
      if(await sha(content)!==meta.sha256) throw new Error('Falha SHA-256: '+path);
      const value=JSON.parse(content);
      if(path==='dados/indexeddb-local.json') {
        if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('Estrutura inválida dos dados locais no ZIP.');
        for(const [store,rows] of Object.entries(value)) {
          if(store==='local_storage') {
            if(!rows||typeof rows!=='object'||Array.isArray(rows)) throw new Error('Estrutura inválida do localStorage no ZIP.');
          } else if(!Array.isArray(rows)) {
            throw new Error('Estrutura inválida da store local '+store+' no ZIP.');
          }
        }
      }
      const actualRecords=Array.isArray(value)?value.length:Object.entries(value||{}).reduce((n,[name,rows])=>n+(Array.isArray(rows)?rows.length:(name==='local_storage'&&rows&&typeof rows==='object'?Object.keys(rows).length:0)),0);
      if(Number.isFinite(Number(meta.records))&&actualRecords!==Number(meta.records)) {
        if(path==='dados/indexeddb-local.json') manifestRecordCountWarnings.push({path,expected:Number(meta.records),actual:actualRecords,reason:'A contagem declarada no manifesto diverge do conteúdo cuja assinatura SHA-256 foi validada.'});
        else throw new Error('Contagem divergente no manifesto: '+path+' ('+actualRecords+'/'+meta.records+').');
      }
      if(containsSecretKeys(value)) throw new Error('O ZIP contém campos de credenciais ou segredos em '+path+'. Importação cancelada para proteger as contas.');
      parsed[path]=value;
      validatedFiles++;
      updateProgress('A validar ZIP',path.split('/').pop()+' · '+validatedFiles+'/'+manifestEntries.length+' ficheiros',
        3+17*validatedFiles/Math.max(1,manifestEntries.length));
    }
    updateProgress('ZIP validado','A aguardar confirmação para importar',20);
    if(!confirm('O ZIP foi validado. A importação vai guardar todos os dados na área local de recuperação e repor os registos operacionais compatíveis. Continuar?')) return false;
    if(typeof window.ensureDB==='function') await window.ensureDB();
    const local=parsed['dados/indexeddb-local.json']||{};
    const archiveId='restore_'+(crypto.randomUUID ? crypto.randomUUID() : Date.now()+'_'+Math.random().toString(16).slice(2));
    const recovery=await openRecoveryDB();
    try {
      const chunks=[];
      let report;
      for(const [path,data] of Object.entries(parsed)) {
        if(path==='dados/indexeddb-local.json') {
          for(const [store,rows] of Object.entries(data||{})) {
            if(Array.isArray(rows)) {
              for(let i=0;i<rows.length;i+=200) chunks.push({path:'dados/indexeddb-local/'+store+'.json',offset:i,rows:rows.slice(i,i+200)});
            } else if(store==='local_storage'&&rows&&typeof rows==='object') {
              chunks.push({path:'dados/indexeddb-local/local_storage.json',offset:0,rows:[rows]});
            }
          }
        } else {
          const rows=Array.isArray(data)?data:[data];
          for(let i=0;i<rows.length;i+=200) chunks.push({path,offset:i,rows:rows.slice(i,i+200)});
        }
      }
      for(let i=0;i<unmanifestedZipFiles.length;i++) {
        const item=unmanifestedZipFiles[i];
        chunks.push({path:'dados/ficheiros-nao-mapeados/'+i+'.json',offset:0,rows:[item]});
      }
      try {
        updateProgress('A guardar recuperação','A preparar '+chunks.length.toLocaleString('pt-PT')+' blocos locais',20);
        for(let i=0;i<chunks.length;i++) {
          const item=chunks[i];
          await recoveryPut(recovery,'chunks',{id:archiveId+':'+item.path+':'+item.offset,archiveId,path:item.path,offset:item.offset,rows:item.rows});
          if((i+1)%3===0||i+1===chunks.length) updateProgress('A guardar recuperação',(i+1).toLocaleString('pt-PT')+'/'+chunks.length.toLocaleString('pt-PT')+' blocos',20+25*(i+1)/Math.max(1,chunks.length));
        }
        const saved=await recoveryCount(recovery,'chunks',archiveId);
        if(saved!==chunks.length) throw new Error('A validação da área local de recuperação falhou ('+saved+'/'+chunks.length+' blocos).');
        const supportedRemoteTables=new Set(TABLES.filter(([name])=>!OMIT_TABLES.has(name)).map(([name])=>name));
        const declaredRemoteTables=new Set((Array.isArray(manifest.remote_tables)?manifest.remote_tables:[]).map(item=>item&&item.name).filter(name=>typeof name==='string'));
        const unknownRemoteTables=Array.from(declaredRemoteTables).filter(name=>!supportedRemoteTables.has(name));
        const missingRemoteTables=manifest.schema_version==='3.0.0'
          ? Array.from(supportedRemoteTables).filter(name=>!declaredRemoteTables.has(name)) : [];
        const knownArchivePaths=new Set(['dados/indexeddb-local.json','dados/storage-assets.json',
          ...Array.from(supportedRemoteTables,name=>'dados/'+name+'.json')]);
        const unmappedArchiveFiles=Object.keys(parsed).filter(path=>!knownArchivePaths.has(path)).concat(unmanifestedZipFiles.map(item=>item.originalPath));
        report={
          archiveId,createdAt:now(),manifest,unknownRemoteTables,missingRemoteTables,unmappedArchiveFiles,manifestRecordCountWarnings,
          localImport:'complete_recovery_archive',operationalRestore:'in_progress',
          remoteRestore:'not_performed',
          remoteRestoreReason:'O restauro remoto requer diagnóstico de esquema, permissões RLS, dependências e confirmação transaccional; não foi executada qualquer escrita remota.',
          chunks:chunks.length,files:Object.keys(parsed).length+unmanifestedZipFiles.length,unmanifestedZipFiles:unmanifestedZipFiles.map(item=>({path:item.originalPath,sha256:item.sha256}))
        };
        await recoveryPut(recovery,'imports',{id:archiveId,...report});
      } catch(error) {
        await recoveryDeleteChunks(recovery,archiveId).catch(()=>{});
        throw error;
      }
      const coreStores=['alunos','notas','users','historico'];
      const fixedLocalStores=new Set(['alunos','notas','users','historico','cfg','sync_queue','sync_deletions']);
      const remoteToStore={alunos:'alunos',notas:'notas',users:'users',historico:'historico'};
      const dbPut=window.dbPutRemote||window.dbPut;
      if(typeof dbPut!=='function') throw new Error('A escrita local do SGE não está disponível.');
      const userEmailConflicts=[];
      const restoredNotesForSync=[];
      const operationalTables=Object.entries(remoteToStore);
      let operationalTableIndex=0;
      for(const [table,store] of operationalTables) {
        const remoteRows=parsed['dados/'+table+'.json']||[];
        updateProgress('A repor dados locais',table+' · a preparar registos',45+18*operationalTableIndex/operationalTables.length);
        let restoredRows=buildLocalRestoreRows(table,remoteRows,local,store);
        if(store==='users') {
          // A store users tem um índice IndexedDB UNIQUE em email. Não remover
          // esse índice: preservar a conta já existente e reportar as contas
          // do ZIP cujo email colide com outro identificador.
          const existingUsers=typeof window.dbAllStrict==='function'
            ? await window.dbAllStrict('users')
            : await window.dbAll('users');
          const resolved=resolveUniqueUserRows(restoredRows,existingUsers);
          restoredRows=resolved.rows;
          userEmailConflicts.push(...resolved.conflicts);
        }
        const restoredTotal=restoredRows.length;
        for(let rowIndex=0;rowIndex<restoredTotal;rowIndex++) {
          const row=restoredRows[rowIndex];
          if(rowIndex%25===0||rowIndex+1===restoredTotal) {
            const tableFraction=restoredTotal?(rowIndex+1)/restoredTotal:1;
            updateProgress('A repor dados locais',table+' · '+(rowIndex+1).toLocaleString('pt-PT')+'/'+restoredTotal.toLocaleString('pt-PT')+' registos',
              45+18*(operationalTableIndex+tableFraction)/operationalTables.length);
          }
          let restored=row;
          // Credenciais nunca vêm do ZIP. Se já existirem neste dispositivo,
          // preservá-las exactamente como estão, sem as exportar nem alterar.
          if(store==='users'&&typeof window.dbGet==='function') {
            const existing=await window.dbGet('users',row.id);
            if(existing&&typeof existing==='object') restored=preserveSecrets(existing,row);
          }
          try {
            await dbPut(store,restored);
            if(store==='notas') restoredNotesForSync.push(restored);
          } catch(error) {
            if(store==='users'&&error&&error.name==='ConstraintError') {
              userEmailConflicts.push({
                recordId:String(row.id),keptRecordId:null,email:maskedUserEmail(row.email),
                reason:'conflito_de_indice_unico_email_detectado_na_gravacao'
              });
              continue;
            }
            throw error;
          }
        }
        operationalTableIndex++;
        updateProgress('A repor dados locais',table+' · '+restoredTotal.toLocaleString('pt-PT')+'/'+restoredTotal.toLocaleString('pt-PT')+' registos',
          45+18*operationalTableIndex/operationalTables.length);
      }
      report.localUserEmailConflicts={
        count:userEmailConflicts.length,
        skippedRecords:userEmailConflicts.length,
        entries:userEmailConflicts
      };
      const cfgRows=parsed['dados/cfg.json']||[];
      const localCfg=Array.isArray(local.cfg)?local.cfg:[];
      const cfgByKey=new Map();
      for(const raw of cfgRows) if(raw&&raw.id) {
        const data=raw.data&&typeof raw.data==='object'?raw.data:{};
        cfgByKey.set(String(raw.id),{...data,k:String(raw.id),id:String(raw.id)});
      }
      const remoteConfig=parsed['dados/config.json']||[];
      for(const raw of remoteConfig) if(raw&&raw.id) {
        const data=raw.data&&typeof raw.data==='object'?raw.data:{};
        const key='config_'+String(raw.id);
        cfgByKey.set(key,{...data,k:key,id:key});
      }
      const cfgDeletedIds=new Set((local.sync_deletions||[]).filter(item=>
        item&&item.store==='cfg'&&item.recordId&&item.deletedByRole
      ).map(item=>String(item.recordId)));
      for(const id of cfgDeletedIds) cfgByKey.delete(id);
      const cfgTimestamp=value=>typeof value==='number'?value:(Date.parse(value||'')||Number(value)||0);
      const pendingCfgIds=new Set(),pendingCfgItems=new Map();
      for(const item of (local.sync_queue||[])) if(item&&(item.table==='cfg'||item.table==='config')) {
        const id=String(item.recordId||item.data&&item.data.id||String(item.id||'').split('/').pop());
        if(id){
          const key=item.table==='config'?'config_'+id:id;
          pendingCfgIds.add(key);
          const previous=pendingCfgItems.get(key);
          if(!previous||cfgTimestamp(item.data&&item.data._updatedAt)>=cfgTimestamp(previous.data&&previous.data._updatedAt)) pendingCfgItems.set(key,item);
        }
      }
      // A fotografia remota do ZIP é a referência para a configuração.
      // A cópia IndexedDB incluída no ZIP pode estar desactualizada, mesmo com
      // timestamp posterior; só alterações locais explicitamente pendentes prevalecem.
      for(const row of localCfg) if(row&&(row.k||row.id)) {
        const key=String(row.k||row.id);
        if(cfgDeletedIds.has(key)) continue;
        const current=cfgByKey.get(key);
        const pending=!!row._syncPending||pendingCfgIds.has(key);
        const localTs=cfgTimestamp(row._updatedAt||row.updatedAt||row.updated_at||row._sb_updated_at);
        if(!current) cfgByKey.set(key,row);
        else if(pending) {
          const queued=pendingCfgItems.get(key);
          const queuedTs=cfgTimestamp(queued&&queued.data&&queued.data._updatedAt);
          const source=queued&&queuedTs>localTs?queued.data:row;
          // Uma configuração local pendente é conteúdo de negócio, não apenas
          // metadados: mantê-la integralmente até à sincronização manual.
          cfgByKey.set(key,{...current,...scrub(source),k:key,id:key});
        }
      }
      let cfgDone=0;
      for(const row of cfgByKey.values()) {
        await dbPut('cfg',row); cfgDone++;
        if(cfgDone%25===0||cfgDone===cfgByKey.size) updateProgress('A repor configuração',cfgDone.toLocaleString('pt-PT')+'/'+cfgByKey.size.toLocaleString('pt-PT')+' opções',63+2*cfgDone/Math.max(1,cfgByKey.size));
      }
      const mainSettings=cfgByKey.get('main');
      if(mainSettings&&mainSettings.v&&typeof window._sgeApplyRemoteSettings==='function') {
        window._sgeApplyRemoteSettings(mainSettings.v);
      }
      for(const store of ['sync_queue','sync_deletions']) {
        for(const row of (local[store]||[])) if(row&&row.id) await dbPut(store,row);
      }
      const currentStoreNames=await currentLocalStoreNames();
      report.localAdditionalStoresRestored={};
      report.localAdditionalStoresUnavailable=[];
      report.localSecurityStoresExcluded=[];
      for(const [store,rows] of Object.entries(local)) {
        if(SECRET_KEY.test(store)||/(auth|oauth|state|reset|generation)/i.test(store)) {
          report.localSecurityStoresExcluded.push(store);
          continue;
        }
        if(fixedLocalStores.has(store)||store==='custom_config_pending'||!Array.isArray(rows)) continue;
        if(!currentStoreNames.has(store)) {
          report.localAdditionalStoresUnavailable.push({store,records:rows.length,reason:'A store não existe na versão actual da IndexedDB; os registos continuam preservados no arquivo de recuperação.'});
          continue;
        }
        let restoredCount=0;
        for(const row of rows) {
          if(!row||typeof row!=='object'||Array.isArray(row)) throw new Error('Registo inválido na store local '+store+'.');
          await dbPut(store,scrub(row));
          restoredCount++;
        }
        report.localAdditionalStoresRestored[store]=restoredCount;
      }
      report.localPendingCustomConfigRestored=0;
      for(const item of (local.custom_config_pending||[])) {
        if(!item||item.table!=='config'||item.id!=='permissoes_professores'||!item.data) continue;
        try {
          const pendingKey=typeof window._sgeProjectStorageKey==='function'
            ? window._sgeProjectStorageKey('sge_sync_pending')+'_config_permissoes_professores'
            : 'sge_sync_pending_rqmkhnzuovpcgrsbbcdm_config_permissoes_professores';
          localStorage.setItem(pendingKey,JSON.stringify(item.data));
          report.localPendingCustomConfigRestored++;
        } catch(error) {
          report.localPendingCustomConfigError=error&&error.message||String(error);
        }
      }
      report.localStorageRestored=0;
      for(const [key,value] of Object.entries(local.local_storage||{})) {
        if(!/^sge_[a-z0-9_:-]+$/i.test(key)||SECRET_KEY.test(key)||/(auth|oauth|state|reset|generation)/i.test(key)) continue;
        const serialized=typeof value==='string'?value:JSON.stringify(value);
        if(typeof serialized!=='string') continue;
        localStorage.setItem(key,serialized);
        report.localStorageRestored++;
      }
      report.operationalStoresRestored={};
      for(const store of coreStores.concat(['cfg','sync_queue','sync_deletions'])) {
        try { report.operationalStoresRestored[store]=(await window.dbAllStrict(store)).length; } catch(_) { report.operationalStoresRestored[store]=null; }
      }
      report.operationalRestore=(report.localAdditionalStoresUnavailable.length||report.localSecurityStoresExcluded.length||report.localPendingCustomConfigError||report.unknownRemoteTables.length||report.missingRemoteTables.length||report.unmappedArchiveFiles.length)?'completed_with_unrestored_archive_content':'completed';
      await recoveryPut(recovery,'imports',{id:archiveId,...report});
      toast('ZIP validado e guardado integralmente na área local de recuperação. A reposição operacional local foi aplicada.'+(report.manifestRecordCountWarnings.length?' A contagem declarada no manifesto divergiu em '+report.manifestRecordCountWarnings.length+' ficheiro(s) local(is); o conteúdo passou a validação SHA-256 e foi preservado integralmente. Consulte o relatório.':'')+((report.localAdditionalStoresUnavailable.length||report.localSecurityStoresExcluded.length||report.localPendingCustomConfigError||report.unknownRemoteTables.length||report.missingRemoteTables.length||report.unmappedArchiveFiles.length)?' Há conteúdo sem reposição operacional completa (stores indisponíveis: '+report.localAdditionalStoresUnavailable.length+', stores de segurança excluídas: '+report.localSecurityStoresExcluded.length+', configuração pendente com erro: '+(report.localPendingCustomConfigError?1:0)+', tabelas desconhecidas: '+report.unknownRemoteTables.length+', tabelas em falta: '+report.missingRemoteTables.length+', ficheiros: '+report.unmappedArchiveFiles.length+'); permanece preservado no arquivo de recuperação.':'')+(userEmailConflicts.length?' Foram ignorados '+userEmailConflicts.length+' registo(s) de utilizador com emails duplicados; as contas existentes foram preservadas. Consulte o relatório.':''),report.manifestRecordCountWarnings.length?'warning':'success');
      if (manifest.schema_version === '3.0.0' && manifest.schema_snapshot && !report.missingRemoteTables.length && !report.unknownRemoteTables.length) {
        try {
          updateProgress('A preparar restauro remoto','A verificar estado, permissões e tabelas',66);
          const remote = await restoreRemote(manifest,parsed,{archiveId});
          report.remoteRestore = remote.status;
          report.restoreId = remote.restoreId || report.restoreId || null;
          report.remoteRestoreDetails = remote;
          report.remoteRestoreReason = remote.status==='committed'||remote.status==='committed_with_asset_errors'
            ? 'A transacção de dados foi confirmada; os recursos Storage foram processados após o commit.'
            : remote.status==='blocked'
              ? 'O diagnóstico bloqueou o restauro antes de qualquer alteração de dados.'
              : remote.status==='blocked_local_conflicts'
                ? 'Existem conflitos locais pendentes; nenhum dado remoto foi aplicado até à sua resolução.'
                : remote.status==='cancelled'
                ? 'O início do restauro foi cancelado; não foi criado nenhum processo remoto.'
                : remote.status==='cancelled_after_diagnosis'
                ? 'A confirmação foi adiada; os blocos preparados permanecem guardados para retoma.'
                : 'Consulte os detalhes do processo de restauro.';
          await recoveryPut(recovery,'imports',{id:archiveId,...report});
          if (remote.status === 'committed') {
            const adjustments=remote.result&&remote.result.auth_adjustments||{};
            const totals=Object.values(adjustments).reduce((sum,item)=>({
              skipped:sum.skipped+(Number(item&&item.skipped_rows)||0),
              detached:sum.detached+(Number(item&&item.detached_references)||0)
            }),{skipped:0,detached:0});
            const authNotice=(totals.skipped||totals.detached)
              ? ' Foram ignorados '+totals.skipped+' registo(s) dependentes de perfis/contas de origem inexistentes e desligadas '+totals.detached+' referência(s) de autoria; nenhuma conta Auth foi criada ou alterada.'
              : '';
            toast('Restauro remoto concluído: dados confirmados transaccionalmente e recursos escolares repostos.'+authNotice+(remote.pendingLocalCount?' '+remote.pendingLocalCount+' alteração(ões) local(is) continuam na fila para sincronização manual.':''),totals.skipped||totals.detached?'warning':'success');
          }
          else if (remote.status === 'committed_with_asset_errors') toast('Os dados foram restaurados, mas alguns ficheiros do Storage falharam. Consulte o relatório de recursos.'+(remote.pendingLocalCount?' As alterações locais pendentes continuam na fila de sincronização.':''),'warning');
          else if (remote.status === 'blocked') toast('Restauro remoto bloqueado pelo diagnóstico. Nenhum dado remoto foi aplicado. Consulte o relatório.','warning');
          else if (remote.status === 'blocked_local_conflicts') toast('Restauro remoto bloqueado: existem conflitos locais pendentes que precisam de resolução. Os dados permanecem preservados na recuperação local e na fila de sincronização.','warning');
          else if (remote.status === 'cancelled') toast('Início do restauro cancelado. Nenhum processo remoto foi criado.','warning');
          else if (remote.status === 'cancelled_after_diagnosis') toast('Confirmação adiada. Os blocos preparados permanecem guardados para retoma; nenhum dado de negócio foi aplicado.','warning');
        } catch (remoteError) {
          report.remoteRestore = 'failed_or_needs_status_check';
          report.remoteRestoreReason = remoteError && remoteError.message || String(remoteError);
          // Não substituir o estado persistido: o commit pode já ter sido concluído
          // antes de uma falha posterior ao confirmar o estado ou repor os recursos.
          await saveRestoreCheckpoint(archiveId,{
            remoteRestoreReason:report.remoteRestoreReason
          }).catch(()=>{});
          toast('A recuperação local foi concluída, mas ocorreu uma falha durante o restauro remoto. Consulte o estado do processo antes de repetir: ' + report.remoteRestoreReason,'warning');
        }
      }
      if (manifest.schema_version === '3.0.0' && manifest.schema_snapshot && (report.missingRemoteTables.length || report.unknownRemoteTables.length)) {
        report.remoteRestore='blocked_incomplete_table_set';
        report.remoteRestoreReason='O ZIP não contém exactamente o conjunto de tabelas compatível com esta versão. Nenhuma escrita remota foi iniciada; todo o conteúdo continua preservado na área de recuperação.';
        await recoveryPut(recovery,'imports',{id:archiveId,...report});
        toast('Restauro remoto bloqueado: o ZIP tem tabelas em falta ou desconhecidas. Os dados permanecem preservados na área de recuperação.','warning');
      }
      const remoteCommitted=report.remoteRestore==='committed'||report.remoteRestore==='committed_with_asset_errors';
      if(!remoteCommitted&&restoredNotesForSync.length) {
        const syncApi=window.SGESync;
        if(!syncApi||typeof syncApi.registarNotaImportada!=='function') {
          report.notesQueueError='O serviço de fila de notas importadas não está disponível; as notas permanecem apenas na recuperação local.';
        } else {
          const queueErrors=[];
          let queued=0;
          for(const note of restoredNotesForSync) {
            try {
              await syncApi.registarNotaImportada(note,{createOnly:true});
              queued++;
            } catch(error) {
              queueErrors.push({id:String(note&&note.id||''),reason:error&&error.message||String(error)});
            }
          }
          report.notesQueuedForSync=queued;
          report.notesQueueErrors=queueErrors;
          if(report.operationalStoresRestored) {
            try { report.operationalStoresRestored.sync_queue=(await window.dbAllStrict('sync_queue')).length; }
            catch(_) { report.operationalStoresRestored.sync_queue=null; }
          }
          if(queueErrors.length) {
            toast(queued+' nota(s) colocada(s) na fila de Sync; '+queueErrors.length+' nota(s) não puderam ser enfileiradas. Consulte o relatório.','warning');
          } else {
            toast(queued+' nota(s) colocada(s) na fila de Sync. Pressione ☁️ Sync para as gravar na base de dados activa.','success');
          }
        }
        await recoveryPut(recovery,'imports',{id:archiveId,...report});
      }
      if(typeof window.loadDash==='function') window.loadDash();
      return report;
    } finally { recovery.close(); }
  }
  async function abortRemoteRestore(restoreId) {
    if (typeof restoreId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restoreId)) {
      throw new Error('Identificador do restauro inválido.');
    }
    const sb = await client();
    const response = await sb.rpc('sge_backup_restore_abort', {p_restore_id:restoreId});
    if (response.error || !response.data || response.data.status !== 'aborted') {
      throw new Error('Não foi possível cancelar a preparação remota: ' +
        (response.error && response.error.message || 'resposta inválida'));
    }
    return response.data;
  }
  window.SGEIntegralBackup={exportBackup,importBackup,restoreRemote,resumeRemoteRestore,abortRemoteRestore,listRecoveryArchives,readRecoveryArchive};
})();