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
    ['academic_year_results',['id']],['academic_year_test_snapshots',['closure_id']],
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
    ['profiles',['id']],['school_settings',['id']],['sge_system_reset_state',['id']],
    ['teacher_permissions',['id']],['teachers',['id']],['typing_indicators',['id']],
    ['users',['id']],['sge_sync_changes',['seq']],
    ['academic_year_restore_runs',['id']],
    ['academic_year_restore_staging',['restore_id','file_path','chunk_index']],
    ['sge_backup_notas_mac4_20261223',['id']]
  ];
  const SECRET_KEY = /(^|_)(password|passwd|pwd|hash|verifier|credential|secret|access_token|refresh_token|token)(_|$)/i;
  const OMIT_TABLES = new Set(['sge_system_reset_state']);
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
  function keyOf(row, keys) { return JSON.stringify(keys.map(k => row && row[k])); }
  function toast(message, type) { if (typeof window.toast === 'function') window.toast(message,type||'info',7000); }
  async function client() {
    const sb = window._SB && window._SB.db && window._SB.db._supabaseClient;
    if (!sb || typeof sb.from !== 'function') throw new Error('Cliente Supabase autenticado indisponível. O backup remoto não pode ser confirmado.');
    const { data, error } = await sb.auth.getSession();
    if (error || !data || !data.session) throw new Error('É necessário iniciar sessão para recolher os dados remotos.');
    return sb;
  }
  async function localStores() {
    if (typeof window.ensureDB === 'function') await window.ensureDB();
    const db = await new Promise((resolve,reject) => {
      const req = indexedDB.open('SGEv4_MCN_rqmkhnzuovpcgrsbbcdm');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('A IndexedDB está bloqueada por outro separador.'));
    });
    try {
      const names = Array.from(db.objectStoreNames);
      const result = {};
      for (const name of names) {
        if (['alunos','notas','users','historico','cfg','sync_queue','sync_deletions'].includes(name)) {
          result[name] = await new Promise((resolve,reject) => {
            const req = db.transaction(name,'readonly').objectStore(name).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
          });
        }
      }
      return result;
    } finally { db.close(); }
  }
  async function exportBackup(auto) {
    const JSZip = window.JSZip || (window.SGELazy && await window.SGELazy.loadFeature('backup-zip',['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']), window.JSZip);
    if (!JSZip) throw new Error('A biblioteca ZIP não está disponível.');
    const sb = await client();
    const local = await localStores();
    const files = {}, counts = {}, errors = [];
    const tableList = TABLES.filter(([name]) => !OMIT_TABLES.has(name));
    for (const [table, pk] of tableList) {
      let rows = [], offset = 0;
      while (true) {
        let q = sb.from(table).select('*', { count: offset === 0 ? 'exact' : undefined });
        q = q.order(pk[0], { ascending: true }).range(offset, offset + CHUNK - 1);
        const {data,error,count} = await q;
        if (error) { errors.push(table + ': ' + error.message); break; }
        const page = data || [];
        rows.push(...page.map(scrub));
        if (page.length < CHUNK) {
          if (count != null && rows.length !== count) errors.push(table + ': paginação incompleta ('+rows.length+'/'+count+').');
          break;
        }
        offset += page.length;
      }
      if (errors.some(e => e.startsWith(table+':'))) continue;
      const localName = ({alunos:'alunos',notas:'notas',users:'users',historico:'historico'})[table];
      if (localName && Array.isArray(local[localName])) {
        const byKey = new Map(rows.map(row => [keyOf(row,pk),row]));
        for (const raw of local[localName]) {
          const row = scrub(raw && raw.data && !raw.id ? raw.data : raw);
          if (row && pk.every(k => row[k] !== undefined)) byKey.set(keyOf(row,pk),row);
        }
        rows = Array.from(byKey.values());
      }
      const path = 'dados/'+table+'.json';
      files[path] = JSON.stringify(rows);
      counts[table] = rows.length;
    }
    if (errors.length) throw new Error('Backup interrompido: não foi possível garantir a recolha integral. '+errors.join(' | '));
    files['dados/indexeddb-local.json'] = JSON.stringify(scrub(local));
    counts.indexeddb_local = Object.values(local).reduce((n,rows)=>n+rows.length,0);
    const manifest = {
      format:'SGE_BACKUP_INTEGRAL', schema_version:'2.0.0', created_at:now(),
      project_ref: window._SB && window._SB._schoolId || null,
      school_year: (window.S && window.S.ano) || null,
      completeness:'authenticated-visible-snapshot-not-full-database-verified',
      visibility_scope:'Supabase RLS applies; rows hidden by policies cannot be detected by a browser export.',
      full_database_verified:false,
      credential_policy:'passwords_hashes_verifiers_tokens_and_auth_records_excluded',
      remote_tables:tableList.map(([name,primary_key])=>({name,primary_key,records:counts[name]||0})),
      local_stores:Object.fromEntries(Object.entries(local).map(([name,rows])=>[name,rows.length])),
      files:{}
    };
    for (const [path,content] of Object.entries(files)) manifest.files[path]={records:JSON.parse(content).length || 0,sha256:await sha(content)};
    const zip = new JSZip();
    for (const [path,content] of Object.entries(files)) zip.file(path,content);
    zip.file('manifest.json',JSON.stringify(manifest,null,2));
    zip.file('LEIA-ME.txt','Arquivo SGE com dados remotos visíveis à sessão autenticada e dados locais pendentes. A cobertura total da base não é garantida porque as políticas RLS podem ocultar registos. A restauração remota não é executada automaticamente. Credenciais e dados de autenticação excluídos.');
    const blob = await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download='sge_backup_integral_'+new Date().toISOString().slice(0,10)+'.zip';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000);
    if (!auto) { if(typeof window.logAction==='function') window.logAction('backup','sistema','Backup integral ZIP local realizado'); toast('ZIP criado. Consulte o manifesto: a cobertura total da BD não foi confirmada devido às políticas RLS.','warning',9000); }
    return true;
  }
  async function importBackup(file) {
    if (!file || !/\.zip$/i.test(file.name||'')) throw new Error('Seleccione um ficheiro ZIP válido.');
    const JSZip = window.JSZip || (window.SGELazy && await window.SGELazy.loadFeature('backup-zip',['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']), window.JSZip);
    if (!JSZip) throw new Error('A biblioteca ZIP não está disponível.');
    const zip=await JSZip.loadAsync(file,{checkCRC32:true});
    const mf=zip.file('manifest.json');
    if(!mf) throw new Error('Manifesto em falta.');
    const manifest=JSON.parse(await mf.async('string'));
    if(manifest.format!=='SGE_BACKUP_INTEGRAL'||manifest.schema_version!=='2.0.0'||!manifest.files) throw new Error('Formato de backup integral incompatível.');
    const parsed={};
    for(const [path,meta] of Object.entries(manifest.files)) {
      const entry=zip.file(path); if(!entry) throw new Error('Ficheiro em falta no ZIP: '+path);
      const content=await entry.async('string');
      if(await sha(content)!==meta.sha256) throw new Error('Falha SHA-256: '+path);
      parsed[path]=JSON.parse(content);
    }
    if(!confirm('O ZIP foi validado. A importação vai guardar todos os dados na área local de recuperação e repor os registos operacionais compatíveis. Continuar?')) return false;
    if(typeof window.ensureDB==='function') await window.ensureDB();
    const local=parsed['dados/indexeddb-local.json']||{};
    const direct={alunos:'alunos',notas:'notas',users:'users',historico:'historico'};
    const dbPut=window.dbPutRemote||window.dbPut;
    for(const [table,store] of Object.entries(direct)) {
      const rows=parsed['dados/'+table+'.json'];
      if(Array.isArray(rows)) for(const row of rows) if(row && row.id) await dbPut(store,row);
    }
    if(Array.isArray(local.cfg)) for(const row of local.cfg) if(row && row.k) await dbPut('cfg',row);
    const archiveId='restore_'+Date.now();
    const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('SGEv4_MCN_rqmkhnzuovpcgrsbbcdm');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    try {
      if(!db.objectStoreNames.contains('cfg')) throw new Error('Store cfg indisponível para a área local de recuperação.');
      const tx=db.transaction('cfg','readwrite'), store=tx.objectStore('cfg');
      for(const [path,data] of Object.entries(parsed)) {
        if(path==='dados/indexeddb-local.json') continue;
        const rows=Array.isArray(data)?data:[data];
        for(let i=0;i<rows.length;i+=200) store.put({k:archiveId+':'+path+':'+i/200,data:rows.slice(i,i+200),archiveId,path,offset:i,createdAt:now()});
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Importação local cancelada.'));});
    } finally {db.close();}
    const status={archiveId,manifest,remoteRestore:'not-run',localImport:'stored-and-operational-subset-applied',note:'Restauro remoto pendente de diagnóstico de esquema, permissões, dependências e mecanismo transaccional seguro.'};
    const d=await new Promise((resolve,reject)=>{const req=indexedDB.open('SGEv4_MCN_rqmkhnzuovpcgrsbbcdm');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    try {const tx=d.transaction('cfg','readwrite');tx.objectStore('cfg').put({k:archiveId+':report',data:status});await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});} finally {d.close();}
    toast('Dados importados localmente. A recuperação remota ficou pendente de diagnóstico.','warning');
    if(typeof window.loadDash==='function') window.loadDash();
    return status;
  }
  window.SGEIntegralBackup={exportBackup,importBackup};
})();