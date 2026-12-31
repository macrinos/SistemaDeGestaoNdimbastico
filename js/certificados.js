// SGE v12 — módulo de Certificados e Disciplinas VIP
// Todas as funções são expostas via window.xxx para acesso do IIFE principal

(function initSGEv12() {

// ══ Expor loadCertificados via getter dinâmico — garante que sempre aponta para a função correcta ══
// (Não usar atribuição directa antes da função estar definida no IIFE)
// A re-exposição final (linha ~755) sobrepõe correctamente após o IIFE completar.

// ── helpers lazy (acesso após login, quando window.S já existe) ─
function S()       { return window.S || {}; }
function isAdminUser() { const u=window.currentUser; return !!u && [u.role,u.profileRole].some(role=>String(role||'').toLowerCase()==='admin'); }
function isTeacherUser() { const u=window.currentUser||{}; const roles=[u.role,u.profileRole].map(role=>String(role||'').toLowerCase()); return !roles.includes('admin')&&roles.includes('teacher'); }
function canAccessCertificates() { return isAdminUser() || (isTeacherUser() && typeof window._sgeTeacherCanAccessDirectorTab==='function' && window._sgeTeacherCanAccessDirectorTab('certificados')); }
function teacherOwnsStudent(student) { return !isTeacherUser() || !!(student && typeof window._sgeTeacherIsDirectorOfClass==='function' && window._sgeTeacherIsDirectorOfClass(student.classe,student.turma)); }
function dbAll(s)  { return window.dbAll ? window.dbAll(s) : Promise.resolve([]); }
function dbGet(s,k){ return window.dbGet ? window.dbGet(s,k) : Promise.resolve(null); }
function toast(m,t){ if(window.toast) window.toast(m,t); }
function discs(a)  { return window.discs ? window.discs(a) : []; }
function getN(n,i,d,y){ return window.getN ? window.getN(n,i,d,y) : {mt1:null,mt2:null,mt3:null}; }
function calcMFD(a,b,c){ return window.calcMFD ? window.calcMFD(a,b,c) : null; }
function gerarCab(c, d, info){ return window.gerarCab ? window.gerarCab(c, d, info) : ''; }
function fmtDate(d) { return window.fmtDate ? window.fmtDate(d) : d||''; }
function saveCfg()  { return window.saveCfg ? window.saveCfg() : Promise.resolve(); }
function getAllAlunosAno()  { return window.getAllAlunosAno  ? window.getAllAlunosAno()  : Promise.resolve([]); }
function getAllNotasAno()   { return window.getAllNotasAno   ? window.getAllNotasAno()   : Promise.resolve([]); }
function CMAP() {
  const base = window.CLASSES_MAP || {'7':'7ª Classe','8':'8ª Classe','9':'9ª Classe','EJA1':'1º Ano EJA','EJA2':'2º Ano EJA'};
  const custom = (S && S().classeNomes) ? S().classeNomes : {};
  return Object.assign({}, base, custom);
}
function CLIST()    { return window.CLASSES_LIST || ['7','8','9','EJA1','EJA2']; }

// ════════════════════════════════════════════════════════════════
// MÓDULO: CERTIFICADOS
// ════════════════════════════════════════════════════════════════

function numPorExtenso(n) {
  if (n === null || n === undefined || isNaN(n)) return '---';
  n = Math.round(n);
  const u = ['zero','um','dois','três','quatro','cinco','seis','sete','oito','nove',
    'dez','onze','doze','treze','catorze','quinze','dezasseis','dezassete','dezoito','dezanove'];
  const d = ['','','vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa'];
  if (n < 20) return u[n];
  if (n < 100) return d[Math.floor(n/10)] + (n%10 ? ' e '+u[n%10] : '');
  if (n === 100) return 'cem';
  if (n < 200) return 'cento e ' + numPorExtenso(n-100);
  const c = ['','cem','duzentos','trezentos','quatrocentos','quinhentos','seiscentos','setecentos','oitocentos','novecentos'];
  return (n%100===0) ? c[Math.floor(n/100)] : c[Math.floor(n/100)] + ' e ' + numPorExtenso(n%100);
}
function numExt(n) {
  if (n===null||n===undefined||isNaN(n)) return '---';
  const r = Math.round(n);
  return r + ' (' + numPorExtenso(r) + ' valores)';
}

function cicloClasses(cls) { return (cls==='EJA1'||cls==='EJA2') ? ['EJA1','EJA2'] : ['7','8','9']; }
function cicloTitulo(cls) {
  const ct = S().certTextos || {};
  if (cls==='EJA1'||cls==='EJA2')
    return ct.cicloEJA   || 'I CICLO DO ENSINO SECUNDÁRIO DE ADULTOS';
  return ct.cicloBasico  || 'I CICLO DO ENSINO BÁSICO';
}
function colTitulo(cls) {
  // Use custom names if set
  const Sv = S();
  if (Sv.classeNomes && Sv.classeNomes[cls]) return Sv.classeNomes[cls];
  return ({'7':'7ª Classe','8':'8ª Classe','9':'9ª Classe','EJA1':'1º Ano EJA','EJA2':'2º Ano EJA'})[cls] || cls;
}

function encontrarHistorico(todos, aAtual, classeAlvo) {
  if (aAtual.masterId) {
    const matches = todos.filter(x => x.masterId===aAtual.masterId && x.classe===classeAlvo && x.id!==aAtual.id);
    if (matches.length===1) return matches[0];
  }
  // Compatibilidade com dados legados: processo E nome exactos, únicos.
  // Nunca associar apenas por processo ou apenas por nome.
  if (aAtual.processo) {
    const normalizar = value => String(value||'').normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
    const matches = todos.filter(x => x.processo===aAtual.processo &&
      normalizar(x.nome)===normalizar(aAtual.nome) &&
      x.classe===classeAlvo && x.id!==aAtual.id);
    if (matches.length===1) return matches[0];
  }
  return null;
}

function _sgeCanonicalCertSlot(disc, isEJA) {
  const name = String(disc || '');
  if (name === 'Língua Inglesa' || name === 'Língua Francesa') return 'Língua Estrangeira';
  if (/^(?:ed\.?\s*f[ií]sica|educa[cç][aã]o\s*f[ií]sica)$/i.test(name)) return 'Ed. Física';
  if (/moral|e\.?m\.?c/i.test(name)) return 'E.M.C';
  if (/visual|e\.?v\.?p/i.test(name)) return 'E.V.P';
  if (/laboral/i.test(name) || (isEJA && /empreendedorismo/i.test(name))) return 'Ed. Laboral';
  return name;
}

async function calcNotasCiclo(aAtual, dadosPartilhados) {
  // No cálculo em lote, reutilizar as leituras completas de alunos/notas.
  // Evita repetir duas consultas IndexedDB por cada aluno.
  const todos = dadosPartilhados?.todos || await getAllAlunosAno();
  const notas = dadosPartilhados?.notas || await getAllNotasAno();
  const ciclo = cicloClasses(aAtual.classe);
  const idxAtual = ciclo.indexOf(aAtual.classe);
  const npClasse = {};
  const disciplinasPorClasse = {};
  const ordem = ['Língua Portuguesa','Língua Inglesa','Língua Francesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral','Educação Laboral e Empreendedorismo','Empreendedorismo'];
  const isEJA = aAtual.classe === 'EJA1' || aAtual.classe === 'EJA2';
  const isEF = d => /^(ed\.?\s*f[ií]sica|educa[cç][aã]o\s*f[ií]sica)$/i.test(String(d||'').trim());

  for (let ci=0; ci<=idxAtual; ci++) {
    const cl = ciclo[ci];
    npClasse[cl] = {};
    const aH = ci===idxAtual ? aAtual : encontrarHistorico(todos, aAtual, cl);
    if (!aH) { disciplinasPorClasse[cl] = []; continue; }

    // Cada ano usa a língua realmente registada nessa matrícula/turma.
    // Não transportar a opção de língua do último ano para o histórico inteiro.
    const listaAno = discs(aH).filter(d => !(isEJA && isEF(d)) && !(aAtual.classe === '9' && /empreendedorismo/i.test(String(d||''))));
    disciplinasPorClasse[cl] = listaAno;
    const ano = aH.anoLectivo || S().ano || '';
    const isExameCl = cl==='9' || cl==='EJA2';
    // A consulta ao Conselho actualiza as notas oficiais quando o servidor está disponível,
    // mas uma falha de rede/RPC não pode impedir a visualização administrativa do certificado.
    // _sgeCarregarDecisoesConselho usa a cache local como fallback quando existe.
    if (typeof window._sgeCarregarDecisoesConselho === 'function') {
      try {
        await window._sgeCarregarDecisoesConselho(ano, true);
      } catch (error) {
        console.warn('[Certificados] Não foi possível actualizar as decisões do Conselho; a emissão prossegue com os dados locais disponíveis:', error);
      }
    } else if (typeof window._sgeExigirDecisoesConselhoActualizadas === 'function') {
      try {
        await window._sgeExigirDecisoesConselhoActualizadas(ano);
      } catch (error) {
        console.warn('[Certificados] Falha na confirmação remota das decisões do Conselho; a emissão prossegue com as classificações disponíveis:', error);
      }
    }
    listaAno.forEach(disc => {
      const n = getN(notas, aH.id, disc, ano);
      const mfd = calcMFD(n.mt1, n.mt2, n.mt3);
      const _calcFinalEJA = (typeof window.calcNotaFinalEJA === 'function')
        ? window.calcNotaFinalEJA
        : (typeof calcNotaFinalEJA === 'function' ? calcNotaFinalEJA : (nota, media) => media);
      const notaBase = isExameCl ? _calcFinalEJA(n, mfd) : mfd;
      npClasse[cl][disc] = typeof window._sgeNotaFinalOficial === 'function'
        ? window._sgeNotaFinalOficial(aH, disc, n, ano, mfd, isExameCl)
        : notaBase;
    });
  }

  const ddSet = new Set();
  Object.values(disciplinasPorClasse).forEach(lista => lista.forEach(d => ddSet.add(d)));
  const dd = [...ddSet].sort((a,b) => {
    const ia = ordem.indexOf(a), ib = ordem.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });

  const mFinais = {};
  dd.forEach(disc => {
    const vals = ciclo.slice(0, idxAtual+1)
      .filter(cl => (disciplinasPorClasse[cl]||[]).includes(disc))
      .map(cl => npClasse[cl][disc])
      .filter(v => v!==null && v!==undefined && !isNaN(v));
    mFinais[disc] = vals.length ? Math.round(vals.reduce((a,b)=>a+b,0)/vals.length) : null;
  });

  // A média geral conta uma única disciplina de Língua Estrangeira,
  // mesmo que a opção linguística tenha mudado entre anos do histórico.
  const slots = {};
  const canonicalSlot = disc => _sgeCanonicalCertSlot(disc, isEJA);
  ciclo.slice(0, idxAtual+1).forEach(cl => {
    (disciplinasPorClasse[cl]||[]).forEach(disc => {
      const slot = canonicalSlot(disc);
      const v = npClasse[cl][disc];
      if (v===null || v===undefined || isNaN(v)) return;
      (slots[slot] ||= []).push(Number(v));
    });
  });
  const slotsOficiais = isEJA
    ? ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral']
    : ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
  const mediasSlots = slotsOficiais.map(slot => {
    const vals = slots[slot] || [];
    return vals.length ? Math.round(vals.reduce((a,b)=>a+b,0)/vals.length) : 0;
  });
  const temAlgumaNota = Object.values(slots).some(vals => vals.length > 0);
  const mGeral = temAlgumaNota ? Math.round(mediasSlots.reduce((a,b)=>a+b,0)/slotsOficiais.length) : null;

  return { ciclo, idxAtual, dd, npClasse, mFinais, mGeral, disciplinasPorClasse };
}

function buildTabela(ciclo, idxAtual, dd, npClasse, mFinais, mGeral) {
  // Obter tipografia do certificado
  const tf = (typeof getDocTypo === 'function') ? getDocTypo('certificado') : { fontSizeTable: '10px' };
  const fst = tf.fontSizeTable || '10px';
  // Calcular tamanho da célula ligeiramente menor que o texto base
  const fsc = (parseFloat(fst) > 0 ? (parseFloat(fst) - 0.5) + fst.replace(/[0-9.]/g,'') : fst);

  let t = '<table style="width:100%;border-collapse:collapse;font-size:'+fst+';margin-bottom:2px">';
  t += '<thead><tr style="background:#f0f4f8">';
  t += '<th style="text-align:left;padding:4px 6px;border:1px solid #888;font-size:'+fst+'">Disciplinas</th>';
  for (let ci=0; ci<ciclo.length; ci++) {
    const f = ci>idxAtual;
    t += '<th style="text-align:center;padding:4px 6px;border:1px solid #888;font-size:'+fst+(f?';color:#ccc':'')+'">'+ colTitulo(ciclo[ci]) +'</th>';
  }
  t += '<th style="text-align:center;padding:4px 6px;border:1px solid #888;font-size:'+fst+'">Média Final (Extenso)</th>';
  t += '</tr></thead><tbody>';

  dd.forEach(disc => {
    const mf = mFinais[disc];
    t += '<tr>';
    t += '<td style="padding:3px 6px;border:1px solid #888;font-size:'+fsc+'">'+disc+'</td>';
    for (let ci=0; ci<ciclo.length; ci++) {
      const v = npClasse[ciclo[ci]]?.[disc];
      const f = ci>idxAtual;
      const disp = (!f && v!==null && v!==undefined) ? Math.round(v) : '';
      const neg  = !f && v!==null && v!==undefined && Math.round(v)<10;
      const estiloCelula = 'text-align:center;padding:3px 6px;border:1px solid #888;font-size:'+fsc+(neg?';color:#c00;font-weight:bold':'')+(f?';color:#ddd':'');
      t += (!f && v!==null && v!==undefined && typeof window._sgeHtmlCelulaNotaOficial === 'function')
        ? window._sgeHtmlCelulaNotaOficial(v, 0, estiloCelula)
        : '<td style="'+estiloCelula+'">'+disp+'</td>';
    }
    t += '<td style="text-align:center;padding:3px 6px;border:1px solid #888;font-size:'+fsc+';font-weight:bold'+(mf!==null&&mf<10?';color:#c00':'')+'">'+(mf!==null?numExt(mf):'')+'</td>';
    t += '</tr>';
  });

  t += '<tr style="background:#f0f4f8;font-weight:bold">';
  t += '<td style="padding:3px 6px;border:1px solid #888;font-size:'+fsc+';font-weight:bold">MÉDIA GERAL</td>';
  for (let ci=0; ci<ciclo.length; ci++) t += '<td style="border:1px solid #888"></td>';
  t += '<td style="text-align:center;padding:3px 6px;border:1px solid #888;font-size:'+fsc+';font-weight:bold">'+(mGeral!==null?(window.numExt||function(n){return n.toString();})(mGeral):'')+'</td>';
  t += '</tr></tbody></table>';
  return t;
}


const CERT_SLOTS_9 = ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const CERT_SLOTS_EJA = ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral'];
function normalizarSlotMediaCertificado(disciplina) {
  const nome = String(disciplina || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.]/g,'').replace(/\s+/g,' ').trim();
  if (nome === 'lingua inglesa' || nome === 'lingua francesa' || nome === 'lingua estrangeira') return 'Língua Estrangeira';
  if (nome === 'ed fisica' || nome.includes('educacao fisica')) return 'Ed. Física';
  if (nome === 'fisica') return 'Física';
  if (nome.includes('moral') || nome === 'emc') return 'E.M.C';
  if (nome.includes('visual') || nome === 'evp') return 'E.V.P';
  if (nome.includes('laboral') || nome.includes('empreendedorismo')) return 'Ed. Laboral';
  return String(disciplina || '').trim();
}
function calcularMediaFinalCertificado(data, aluno) {
  const isEJA = String(aluno?.classe) === 'EJA2';
  const classes = isEJA ? ['EJA1','EJA2'] : ['7','8','9'];
  const slots = isEJA ? CERT_SLOTS_EJA : CERT_SLOTS_9;
  const medias = {}, mFinais = {}, faltas = [];
  let somaMedias = 0;
  slots.forEach(slot => {
    const valores = [], disciplinasOriginais = new Set();
    classes.forEach(classe => {
      const disciplinas = (data.disciplinasPorClasse && data.disciplinasPorClasse[classe]) || [];
      let candidatas = disciplinas.filter(d => normalizarSlotMediaCertificado(d) === slot);
      if (slot === 'Ed. Laboral' && candidatas.length > 1) {
        const laborais = candidatas.filter(d => !/empreendedorismo/i.test(d));
        if (laborais.length) candidatas = laborais;
      }
      const validas = candidatas.map(d => ({disciplina:d,valor:data.npClasse?.[classe]?.[d]}))
        .filter(x => x.valor !== null && x.valor !== undefined && x.valor !== '' && Number.isFinite(Number(x.valor)));
      if (!validas.length) {
        valores.push(0);
        faltas.push((colTitulo(classe)||classe)+' — '+slot);
        return;
      }
      validas.sort((a,b) => {
        const rank = d => /empreendedorismo/i.test(d) ? 1 : 0;
        return rank(a.disciplina)-rank(b.disciplina) || a.disciplina.localeCompare(b.disciplina,'pt-PT');
      });
      valores.push(Number(validas[0].valor));
      disciplinasOriginais.add(validas[0].disciplina);
    });
    const media = valores.reduce((a,b)=>a+b,0)/classes.length;
    const mediaFinalDisciplina = Math.round(media);
    medias[slot] = media;
    mFinais[slot] = mediaFinalDisciplina;
    somaMedias += mediaFinalDisciplina;
    if (slot === 'Língua Estrangeira') {
      const ultimaClasse = classes[classes.length-1];
      const linguaFinal = ((data.disciplinasPorClasse && data.disciplinasPorClasse[ultimaClasse]) || [])
        .find(nome => normalizarSlotMediaCertificado(nome) === slot);
      if (linguaFinal) mFinais[linguaFinal] = mediaFinalDisciplina;
    } else {
      disciplinasOriginais.forEach(nome=>{mFinais[nome]=mediaFinalDisciplina;});
    }
  });
  return {medias,mFinais,mGeral:Math.round(somaMedias/slots.length),faltas,numeroClasses:classes.length,numeroDisciplinas:slots.length,classes};
}
let _certMediasBusy=false;
function renderResultadosMediasCertificados(resultados) {
  const host=document.getElementById('cert-medias-resultados'); if(!host)return;
  const grupos=[{classe:'9',titulo:'9.ª Classe',slots:CERT_SLOTS_9},{classe:'EJA2',titulo:'2.º Ano EJA',slots:CERT_SLOTS_EJA}];
  const fmt=v=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('pt-PT',{minimumFractionDigits:0,maximumFractionDigits:2});
  host.innerHTML=grupos.map(grupo=>{
    const linhas=resultados.filter(x=>x.aluno.classe===grupo.classe); if(!linhas.length)return '';
    const head='<tr><th>Aluno</th><th>Turma</th>'+grupo.slots.map(s=>'<th>'+escHTML(s)+'</th>').join('')+'<th>Média Geral</th><th>Estado</th></tr>';
    const body=linhas.map(item=>{
      const c=item.calculo;
      const valores=grupo.slots.map(slot=>'<td class="tc">'+(c?fmt(c.mFinais[slot]):'—')+'</td>').join('');
      const media=c&&c.mGeral!==null?'<strong>'+numExt(c.mGeral)+'</strong>':'—';
      const estado=item.erro?'Erro: '+item.erro:c.faltas.length?'Calculado com '+c.faltas.length+' zero(s)':'Completo';
      const faltas=c&&c.faltas.length?'<div class="muted" style="font-size:10px;max-width:260px">Zero aplicado em: '+escHTML(c.faltas.join('; '))+'</div>':'';
      return '<tr><td>'+escHTML(item.aluno.nome||'Aluno')+'</td><td class="tc">'+escHTML(item.aluno.turma||'—')+'</td>'+valores+'<td class="tc">'+media+'</td><td>'+escHTML(estado)+faltas+'</td></tr>';
    }).join('');
    return '<div class="card mb"><div class="card-title">'+grupo.titulo+' · '+linhas.length+' aluno(s)</div><div class="tbl-wrap"><table><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div></div>';
  }).join('')||'<div class="card">Não existem alunos elegíveis no ano lectivo activo.</div>';
}
let _certMediasResultadosMemoria = [];
let _certMediasAnoCalculado = '';
async function calcularMediasTodosCertificados() {
  if(!isAdminUser())return;
  if(_certMediasBusy)return;
  const btn=document.getElementById('btn-calcular-medias-cert'),saveBtn=document.getElementById('btn-salvar-medias-cert'),progress=document.getElementById('cert-medias-progress'),host=document.getElementById('cert-medias-resultados');
  _certMediasBusy=true;
  if(btn){btn.disabled=true;btn.textContent='⏳ A calcular em paralelo…';}
  if(saveBtn){saveBtn.disabled=true;saveBtn.style.display='none';}
  if(host)host.innerHTML='';
  try {
    const [todosAlunos,todasNotas]=await Promise.all([getAllAlunosAno(),getAllNotasAno()]);
    const dadosPartilhados={todos:todosAlunos,notas:todasNotas};
    const alunosBase=todosAlunos.filter(a=>['9','EJA2'].includes(String(a.classe)));
    const alunos=typeof window.sgeOrdenarAlunosPorLista==='function'?window.sgeOrdenarAlunosPorLista(alunosBase):alunosBase.sort((a,b)=>String(a.nome||'').localeCompare(String(b.nome||''),'pt-PT'));
    if(!alunos.length){
      if(progress)progress.textContent='Não existem alunos da 9.ª Classe ou do 2.º Ano EJA no ano lectivo activo.';
      renderResultadosMediasCertificados([]);return;
    }
    if(progress)progress.textContent='A calcular em paralelo as médias de '+alunos.length+' alunos…';
    const resultados=await Promise.all(alunos.map(async aluno=>{
      try{
        const dados=await (window.calcNotasCiclo||calcNotasCiclo)(aluno,dadosPartilhados);
        return {aluno,calculo:calcularMediaFinalCertificado(dados,aluno),erro:''};
      }catch(error){return {aluno,calculo:null,erro:error.message||'Falha no cálculo'};}
    }));
    _certMediasResultadosMemoria=resultados;
    _certMediasAnoCalculado=(typeof S==='object'&&S&&S.ano)?S.ano:(window.S&&window.S.ano)||'';
    try{
      localStorage.setItem(window._sgeProjectStorageKey('sge_cert_medias_ciclo_local'),JSON.stringify({
        ano:_certMediasAnoCalculado,calculadoEm:new Date().toISOString(),
        resultados:_certMediasResultadosMemoria.filter(x=>x.calculo).map(x=>({aluno:{id:x.aluno.id,nome:x.aluno.nome,classe:x.aluno.classe,turma:x.aluno.turma,anoLectivo:x.aluno.anoLectivo},calculo:x.calculo}))
      }));
    }catch(e){console.warn('[Certificados] Cache local das médias indisponível:',e);}
    renderResultadosMediasCertificados(resultados);
    const erros=resultados.filter(x=>x.erro).length;
    const comZeros=resultados.filter(x=>x.calculo&&x.calculo.faltas.length).length;
    if(progress)progress.textContent='Concluído em paralelo: '+resultados.length+' aluno(s); '+comZeros+' com classificações em falta (contadas como zero); '+erros+' erro(s). As médias estão disponíveis localmente para os certificados.';
    if(saveBtn){
      const admin=!!(window.currentUser&&(window.currentUser.profileRole==='admin'||window.currentUser.role==='admin'));
      saveBtn.disabled=erros>0||!admin;
      saveBtn.style.display=admin?'':'none';
    }
  }catch(error){
    console.error('[Certificados] Cálculo das médias:',error);
    if(progress)progress.textContent='Falha ao calcular: '+(error.message||error);
    if(host)host.innerHTML='<div class="alert a-w">'+escHTML(error.message||'Falha ao calcular as médias.')+'</div>';
  }finally{
    _certMediasBusy=false;
    if(btn){btn.disabled=false;btn.textContent='🧮 Calcular médias de todos os alunos';}
  }
}
async function salvarMediasCertificadosSupabase(){
  if(!isAdminUser())return;
  const btn=document.getElementById('btn-salvar-medias-cert'),progress=document.getElementById('cert-medias-progress');
  if(!_certMediasResultadosMemoria.length){if(progress)progress.textContent='Calcule primeiro as médias.';return;}
  const falhas=_certMediasResultadosMemoria.filter(x=>!x.calculo);
  if(falhas.length){if(progress)progress.textContent='Gravação bloqueada: '+falhas.length+' aluno(s) tiveram erro de cálculo. Execute novamente o cálculo para garantir que todas as médias ficam gravadas.';return;}
  const client=window._SB&&(window._SB._clientWrite||window._SB._client);
  if(!client||typeof client.from!=='function'){if(progress)progress.textContent='Supabase indisponível; as médias continuam disponíveis localmente.';return;}
  if(!window.currentUser||!(window.currentUser.profileRole==='admin'||window.currentUser.role==='admin')){if(progress)progress.textContent='Apenas o Administrador pode guardar as médias.';return;}
  if(btn){btn.disabled=true;btn.textContent='⏳ A guardar no Supabase…';}
  try{
    const rows=_certMediasResultadosMemoria.map(({aluno:a,calculo:c})=>({
      aluno_id:String(a.id),classe:String(a.classe),ano_lectivo:String(a.anoLectivo||_certMediasAnoCalculado||''),
      aluno_nome:String(a.nome||''),turma:String(a.turma||''),medias_disciplina:c.medias,
      medias_finais:c.mFinais,media_geral:c.mGeral,classificacoes_zero:c.faltas,
      numero_classes:c.numeroClasses,numero_disciplinas:c.numeroDisciplinas,
      calculado_em:new Date().toISOString(),salvo_em:new Date().toISOString()
    }));
    const {data,error}=await client.from('certificado_medias_ciclo')
      .upsert(rows,{onConflict:'aluno_id,classe,ano_lectivo'}).select('aluno_id');
    if(error)throw error;
    if(progress)progress.textContent='Guardadas no Supabase: '+(Array.isArray(data)?data.length:rows.length)+' média(s).';
    if(btn)btn.textContent='✓ Médias guardadas';
  }catch(error){
    console.error('[Certificados] Falha ao guardar médias:',error);
    if(progress)progress.textContent='Falha ao guardar no Supabase: '+(error.message||error)+'. As médias permanecem locais.';
    if(btn)btn.textContent='☁️ Salvar Médias na base de dados';
  }finally{if(btn)btn.disabled=false;}
}
function bindCertificateSubtabs() {
  const tabs=document.querySelectorAll('[data-cert-subtab]');if(!tabs.length)return;
  tabs.forEach(button=>{
    if(button.dataset.sgeBound==='1')return;button.dataset.sgeBound='1';
    button.addEventListener('click',()=>{
      const selected=button.dataset.certSubtab;tabs.forEach(tab=>tab.classList.toggle('active',tab===button));
      const emissao=document.getElementById('cert-emissao-pane'),medias=document.getElementById('cert-medias-pane'),actions=document.getElementById('cert-top-actions');
      if(emissao)emissao.style.display=selected==='emissao'?'':'none';
      if(medias)medias.style.display=selected==='medias'?'':'none';
      if(actions)actions.style.display=selected==='emissao'?'':'none';
    });
  });
  const calculate=document.getElementById('btn-calcular-medias-cert');
  if(calculate&&calculate.dataset.sgeBound!=='1'){calculate.dataset.sgeBound='1';calculate.addEventListener('click',calcularMediasTodosCertificados);}
  const save=document.getElementById('btn-salvar-medias-cert');
  if(save){
    const admin=!!(window.currentUser&&(window.currentUser.profileRole==='admin'||window.currentUser.role==='admin'));
    if(!admin)save.style.display='none';
    if(save.dataset.sgeBound!=='1'){save.dataset.sgeBound='1';save.addEventListener('click',salvarMediasCertificadosSupabase);}
  }
}

async function loadCertificados() {
  bindCertificateSubtabs();
  const lista = document.getElementById('cert-lista');
  const pv    = document.getElementById('cert-preview');
  if (!lista) return;

  if (!canAccessCertificates()) {
    lista.innerHTML = '<div class="empty"><div class="empty-ico">🔒</div><h3>Acesso reservado aos Directores das respectivas turmas.</h3></div>';
    if (pv) pv.innerHTML = '';
    return;
  }
  if (isTeacherUser()) {
    const mediaTab=document.querySelector('[data-cert-subtab="medias"]');
    if(mediaTab)mediaTab.style.display='none';
    const mediaPane=document.getElementById('cert-medias-pane');
    if(mediaPane)mediaPane.style.display='none';
    const emissionTab=document.querySelector('[data-cert-subtab="emissao"]');
    if(emissionTab)emissionTab.classList.add('active');
    const emissionPane=document.getElementById('cert-emissao-pane');
    if(emissionPane)emissionPane.style.display='';
  }

  // Mostrar loading enquanto carrega
  lista.innerHTML = '<div class="empty"><div class="empty-ico">⏳</div><h3>A carregar alunos...</h3></div>';

  let Sv = S();
  let alunos = [];

  try {
    // Tentar obter via helper optimizado (usa cache em memória + IDB)
    alunos = await getAllAlunosAno();

    // Se o helper retornou vazio E há FB disponível, tentar directamente do Supabase
    // (pode acontecer se S.ano ainda não foi carregado ou IDB está vazio após primeiro acesso)
    if ((!alunos || alunos.length === 0) && window._FB && window.isOnline !== false) {
      try {
        const { db, collection: _col, getDocs, getDocsFromServer, query: _q, where: _w } = window._FB;
        const anoAtual = Sv.ano || '';
        let snap;
        if (anoAtual) {
          snap = await (getDocsFromServer || getDocs)(_q(_col(db, 'alunos'), _w('anoLectivo', '==', anoAtual)));
        } else {
          snap = await (getDocsFromServer || getDocs)(_col(db, 'alunos'));
        }
        alunos = snap.docs.map(d => d.data ? d.data() : d).filter(Boolean);
        // Guardar no IDB para uso futuro
        for (const a of alunos) {
          if (a.id) await (window.dbPut || dbGet)(a.id ? 'alunos' : null, a).catch(() => {});
        }
        if (window._invalidarCache) window._invalidarCache('alunos');
      } catch(eFB) {
        console.warn('[cert] Erro ao carregar do Supabase:', eFB);
      }
    }

    // Fallback final: tentar dbAll directamente (sem filtro por ano)
    if (!alunos || alunos.length === 0) {
      try {
        const todosDB = await dbAll('alunos');
        if (todosDB && todosDB.length > 0) {
          alunos = Sv.ano ? todosDB.filter(a => a.anoLectivo === Sv.ano) : todosDB;
          // Se filtro por ano retornou vazio mas há alunos, mostrar todos
          if (alunos.length === 0 && todosDB.length > 0) alunos = todosDB;
        }
      } catch(eDB) {
        console.warn('[cert] Erro dbAll:', eDB);
      }
    }
  } catch(eMain) {
    console.error('[cert] Erro ao carregar alunos:', eMain);
    lista.innerHTML = '<div class="empty"><div class="empty-ico">⚠️</div><h3>Erro ao carregar dados</h3><p style="color:var(--tx3);font-size:12px">Verifique a ligação à base de dados e recarregue a página.</p></div>';
    if (pv) pv.innerHTML = '';
    return;
  }

  // Actualizar Sv após eventuais actualizações
  Sv = S();

  // A emissão oficial está limitada às classes com modelos DOCX aprovados.
  const classesComCertificado = new Set(['9', 'EJA2']);
  const filtroClasse = document.getElementById('cert-cls');
  const filtroTurma = document.getElementById('cert-trm');
  const assignments = isTeacherUser() && typeof window._sgeGetTeacherDirectorAssignments==='function'
    ? window._sgeGetTeacherDirectorAssignments() : [];
  const classesPermitidas = isTeacherUser()
    ? [...new Set(assignments.map(x=>String(x.classe)))].filter(cl=>classesComCertificado.has(cl))
    : ['9','EJA2'];
  if (filtroClasse) {
    const valorAnterior = filtroClasse.value;
    filtroClasse.innerHTML = '<option value="">Todas as classes elegíveis</option>' +
      classesPermitidas.map(cl=>'<option value="'+cl+'">'+(cl==='9'?'9.ª Classe':'2.º Ano EJA')+'</option>').join('');
    filtroClasse.value = classesPermitidas.includes(valorAnterior) ? valorAnterior : '';
  }
  if (filtroTurma && isTeacherUser()) {
    const classeEscolhida = filtroClasse?.value || '';
    const turmasPermitidas = [...new Set(assignments.filter(x=>!classeEscolhida||String(x.classe)===classeEscolhida).map(x=>String(x.turma)))].sort();
    const turmaAnterior = filtroTurma.value;
    filtroTurma.innerHTML = '<option value="">Todas as turmas atribuídas</option>' + turmasPermitidas.map(t=>'<option value="'+t+'">Turma '+t+'</option>').join('');
    filtroTurma.value = turmasPermitidas.includes(turmaAnterior) ? turmaAnterior : '';
  }
  alunos = (alunos || []).filter(a => classesComCertificado.has(String(a.classe)) && teacherOwnsStudent(a));

  const srch = (document.getElementById('cert-search')?.value||'').toLowerCase().trim();
  const cls  = document.getElementById('cert-cls')?.value  || '';
  const trm  = document.getElementById('cert-trm')?.value  || '';

  if (srch) alunos = alunos.filter(a => (a.nome||'').toLowerCase().includes(srch) || (a.processo||'').toLowerCase().includes(srch));
  if (cls)  alunos = alunos.filter(a => a.classe === cls);
  if (trm)  alunos = alunos.filter(a => a.turma  === trm);

  if(typeof window.sgeOrdenarAlunosPorLista==='function')alunos=window.sgeOrdenarAlunosPorLista(alunos);
  else alunos.sort((a,b) => (a.nome||'').localeCompare(b.nome||''));

  if (!alunos.length) {
    lista.innerHTML = '<div class="empty"><div class="empty-ico">🎓</div><h3>Nenhum aluno encontrado</h3><p style="color:var(--tx3);font-size:12px">Seleccione classe e turma, ou verifique se há alunos matriculados no ano lectivo <strong>'+(Sv.ano||'?')+'</strong>.</p></div>';
    if (pv) pv.innerHTML = '';
    return;
  }

  let h = '<div class="card"><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap"><label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer"><input type="checkbox" id="cert-select-all"> Seleccionar todos os alunos apresentados</label><span id="cert-selected-count" style="font-size:11px;color:var(--tx3)">0 seleccionados</span></div><div style="display:flex;flex-wrap:wrap;gap:8px">';
  alunos.forEach(a => {
    const nm = (a.nome||'Aluno').split(' ').slice(0,2).join(' ');
    const tl = a.turma ? ' · T'+a.turma : '';
    h += '<div style="display:inline-flex;align-items:center;gap:5px;border:1px solid var(--br);border-radius:8px;padding:4px 7px"><input type="checkbox" class="cert-aluno-check" data-id="'+a.id+'" aria-label="Seleccionar '+nm+'"><button type="button" class="btn btn-s btn-sm btn-cert" data-id="'+a.id+'" style="font-size:11px;padding:5px 8px">🎓 '+nm+tl+'</button></div>';
  });
  h += '</div></div>';
  lista.innerHTML = h;

  const actualizarContagem = () => {
    const checks = Array.from(lista.querySelectorAll('.cert-aluno-check'));
    const marcados = checks.filter(x => x.checked).length;
    const contador = document.getElementById('cert-selected-count');
    if (contador) contador.textContent = marcados + ' seleccionados';
    const todos = document.getElementById('cert-select-all');
    if (todos) { todos.checked = checks.length > 0 && marcados === checks.length; todos.indeterminate = marcados > 0 && marcados < checks.length; }
  };
  lista.querySelectorAll('.cert-aluno-check').forEach(ch => ch.addEventListener('change', actualizarContagem));
  const selectAll = document.getElementById('cert-select-all');
  if (selectAll) selectAll.addEventListener('change', () => {
    lista.querySelectorAll('.cert-aluno-check').forEach(ch => { ch.checked = selectAll.checked; });
    actualizarContagem();
  });
  lista.querySelectorAll('.btn-cert').forEach(b => b.addEventListener('click', () => {
    lista.querySelectorAll('.btn-cert').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    previewCertificado(b.dataset.id);
  }));

  const primeiro = lista.querySelector('.btn-cert');
  if (primeiro) { primeiro.classList.add('active'); previewCertificado(alunos[0].id); }
}

async function _sgeVerificarElegibilidadeCertificado(aluno,dadosCiclo,notas){
  const ano=String(aluno&&aluno.anoLectivo||S().ano||'');
  if(!ano)throw new Error('Certificado bloqueado: não foi possível identificar o ano lectivo do aluno.');
  if(dadosCiclo&&dadosCiclo._academicHistoryCurrentStatusPresent){
    const status=String(dadosCiclo._academicHistoryCurrentStatus||'por_apurar');
    return {eligible:status==='aprovado',status,ano,source:'academic_history'};
  }
  if(typeof window._sgeExigirDecisoesConselhoActualizadas==='function'){
    await window._sgeExigirDecisoesConselhoActualizadas(ano);
  }else if(typeof window._sgeCarregarDecisoesConselho==='function'){
    await window._sgeCarregarDecisoesConselho(ano,true);
    if(window._sgeConselhoDecisoesErro===ano)throw new Error('Certificado bloqueado: as decisões do Conselho não foram validadas no servidor.');
  }else{
    throw new Error('Certificado bloqueado: o validador oficial das decisões do Conselho não está disponível.');
  }
  const sourceNotes=notas||await getAllNotasAno();
  const calc=typeof window.calcSit==='function'?window.calcSit:(typeof calcSit==='function'?calcSit:null);
  if(!calc)throw new Error('Certificado bloqueado: não foi possível determinar a situação final do aluno.');
  const status=await calc(aluno,sourceNotes,ano);
  return {eligible:status==='Apto/a',status,ano,source:'official_calculation'};
}
window._sgeVerificarElegibilidadeCertificado=_sgeVerificarElegibilidadeCertificado;

async function previewCertificado(aid) {
  if (!canAccessCertificates()) {
    const target=document.getElementById('cert-preview');
    if(target)target.innerHTML='<div class="empty"><h3>Acesso reservado aos Directores das respectivas turmas.</h3></div>';
    return;
  }
  const pv = document.getElementById('cert-preview');
  if (pv) pv.innerHTML = '<div style="text-align:center;padding:30px;color:var(--tx3)">⏳ A gerar certificado...</div>';

  const a = await dbGet('alunos', aid);
  if (!a) { if(pv) pv.innerHTML='<div class="empty"><h3>Aluno não encontrado</h3></div>'; return; }
  if (!teacherOwnsStudent(a)) { if(pv) pv.innerHTML='<div class="empty"><h3>Turma não autorizada</h3></div>'; return; }

  // A pré-visualização é administrativa e não depende da situação de aprovação.
  const dadosCiclo = await (window.calcNotasCiclo||calcNotasCiclo)(a);
  const calculadorMedia = window.calcularMediaFinalCertificado || calcularMediaFinalCertificado;
  const calculoMedia = calculadorMedia(dadosCiclo,a);
  const { ciclo, idxAtual, dd, npClasse } = dadosCiclo;
  const { mFinais, mGeral } = calculoMedia;
  const tabela = buildTabela(ciclo, idxAtual, dd, npClasse, mFinais, mGeral);

  const Sv = S();
  const certNum   = Sv.certNum         || '____/____';
  const decreto   = Sv.certDecretoNum  || '____';
  const processo  = Sv.certProcessoNum || '____';
  const livro     = Sv.certLivroNum    || '____';
  const conferido = Sv.certConferido   || '____________________';
  const colegio   = Sv.escola || '____________________';
  const munEsc    = Sv.certMunicipioEscola || Sv.pautaLocal || '____________________';
  const dirNome   = Sv.dir             || '____________________';
  const anoLect   = Sv.ano             || a.anoLectivo || '____/____';
  const dia       = Sv.pautaDia        || '__';
  const mes       = Sv.pautaMes        || '__________';
  const anoD      = Sv.pautaAno        || '____';
  const certBBranco = Sv.certBBranco   || false;

  let dnascNum = '___/___/______';
  if (a.dnasc) {
    const p = a.dnasc.split('-');
    dnascNum = (p.length===3) ? p[2]+'/'+p[1]+'/'+p[0] : a.dnasc;
  }
  const biDatFmt = a.biDat ? fmtDate(a.biDat) : '___/___/______';
  const cab = gerarCab(false,'certificado', null); // sem info de classe/turma no certificado
  const ctit = (window.cicloTitulo||function(c){return c+"ª Class";})(a.classe);
  const mgExt = mGeral!==null ? numExt(mGeral) : '__';

  const Sv2 = S();
  const tf2 = (Sv2.docTipografias && Sv2.docTipografias['certificado']) || {};
  const docFF  = tf2.fontFamily || "'Times New Roman', Times, serif";
  const docFS  = tf2.fontSize   || '11.5px';
  const ct = Sv2.certTextos || {};
  const lblConf = ct.labelConferido || 'Conferido por';
  const lblDir  = ct.labelDir       || 'O/A Director(a)';
  const rodapeA = ct.rodapeA        || 'Nome do(a) Director(a).';
  const rodapeB = ct.rodapeB        || 'Indicar a Instituição Privada onde concluiu o Ciclo.';

  // Build the main paragraph from the editable full-text template
  const DEFAULT_CERT_TEXT = 'a) {DIRECTOR}, Director(a) do Colégio/Complexo Escolar {COLEGIO}, criado sob o Decreto Executivo nº {DECRETO}, certifica que {ALUNO}, filho(a) de {PAI} e de {MAE}, nascido(a) aos {DNASC}, natural {NATURAL}, Município {MUN}, Província {PROV}, passado pelo portador(a) do B.I./Passaporte nº {BI} aos {BIDAT}, arquivo de Identificação {BILOC}, concluiu no ano lectivo {ANO} o {CICLO}, conforme o disposto na alínea d) do artigo 109.º da LBSEE n.º 17/16, de 7 de Outubro, com a Média Final de {MEDIA} valores, obtida nas seguintes classificações por ciclos de aprendizagem:\n\n[TABELA DE NOTAS]\n\nPara efeitos legais lhe é passado o presente CERTIFICADO, conforme consta do processo individual n.º {PROCESSO} e do livro de registo n.º {LIVRO}, assinado por mim e autenticado com carimbo a óleo/selo branco em uso neste estabelecimento de ensino.';
  const rawTpl = (ct.textoCompleto && ct.textoCompleto.trim()) ? ct.textoCompleto : DEFAULT_CERT_TEXT;

  // Replace all tokens
  const replaced = rawTpl
    .replace(/{DIRECTOR}/g, '<u>'+dirNome+'</u>')
    .replace(/{COLEGIO}/g,  '<u>'+colegio+'</u>')
    .replace(/{DECRETO}/g,  '<u>'+decreto+'</u>')
    .replace(/{ALUNO}/g,    '<u style="color:#dc2626;font-weight:bold">'+(a.nome||'')+'</u>')
    .replace(/{PAI}/g,      '<u>'+(a.pai||'____________________')+'</u>')
    .replace(/{MAE}/g,      '<u>'+(a.mae||'____________________')+'</u>')
    .replace(/{DNASC}/g,    '<u>'+dnascNum+'</u>')
    .replace(/{BIDAT}/g,    '<u>'+biDatFmt+'</u>')
    .replace(/{NATURAL}/g,  '<u>'+(a.natural||a.mun||'____________________')+'</u>')
    .replace(/{MUN}/g,      '<u>'+(a.mun||'____________________')+'</u>')
    .replace(/{PROV}/g,     '<u>'+(a.prov||'____________________')+'</u>')
    .replace(/{BI}/g,       '<u>'+(a.bi||'____________________')+'</u>')
    .replace(/{BILOC}/g,    '<u>'+(a.biLoc||'____________________')+'</u>')
    .replace(/{ANO}/g,      '<u>'+anoLect+'</u>')
    .replace(/{CICLO}/g,    '<strong>'+ctit+'</strong>')
    .replace(/{MEDIA}/g,    '<strong>'+mgExt+'</strong>')
    .replace(/{PROCESSO}/g, '<u>'+processo+'</u>')
    .replace(/{LIVRO}/g,    '<u>'+livro+'</u>');

  // Split on [TABELA DE NOTAS] to inject the real table
  const parts = replaced.split('[TABELA DE NOTAS]');
  const paraA   = parts[0] ? '<div style="font-size:'+docFS+';line-height:2.2;color:#111;margin-bottom:10px;text-align:justify">'+parts[0].replace(/\n/g,'<br>')+'</div>' : '';
  const paraRest= parts[1] ? '<div style="font-size:'+docFS+';line-height:2.2;color:#111;margin:2px 0 10px;text-align:justify">'+parts[1].trimStart().replace(/\n/g,'<br>')+'</div>' : '';

  const html = '<div id="cert-print-area" data-sge-classe="'+String(a.classe||'')+'" data-sge-turma="'+String(a.turma||'')+'" class="print-zone" style="background:white;color:#111;padding:24px 28px;border-radius:8px;border:1px solid var(--br);font-family:'+docFF+';max-width:820px;margin:0 auto">'
    + cab
    + '<div style="text-align:center;margin:16px 0 6px"><div style="font-size:17px;font-weight:bold;letter-spacing:3px;color:#111;font-family:Arial,sans-serif">CERTIFICADO</div></div>'
    + '<div style="display:flex;justify-content:flex-end;margin-bottom:10px"><div style="border:1.5px solid #333;padding:4px 14px;font-size:11px;font-weight:bold;font-family:Arial,sans-serif">Nº &nbsp;<span style="color:#c00;font-style:italic">'+certNum+'</span></div></div>'
    + paraA
    + tabela
    + paraRest
    + '<div style="font-size:'+docFS+';line-height:2.0;color:#111;margin-bottom:4px">'
    + (certBBranco
        ? 'b)&nbsp;<span style="display:inline-block;width:420px;border-bottom:1px solid #111;">&nbsp;</span>'
        : 'b)&nbsp;<em>'+colegio+'</em>')
    + '</div>'
    + '<div style="font-size:'+docFS+';line-height:2.0;color:#111;margin-bottom:2px">&nbsp;</div>'
    + '<div style="font-size:'+docFS+';line-height:2.0;color:#111;text-align:center;margin-bottom:24px">'
    + '<u>'+munEsc+'</u>, aos&nbsp;<u>'+dia+'</u>&nbsp;de&nbsp;<u>'+mes+'</u>&nbsp;de&nbsp;<u>'+anoD+'</u>'
    + '</div>'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:36px">'
    + '<div style="text-align:center;min-width:210px">'
    + '<div style="font-size:10px;margin-bottom:40px;color:#555;font-style:italic">'+lblConf+'</div>'
    + '<div style="border-top:1px solid #333;padding-top:5px"><div style="font-size:10.5px;font-weight:600">'+conferido+'</div></div>'
    + '</div>'
    + '<div style="width:60px"></div>'
    + '<div style="text-align:center;min-width:210px">'
    + '<div style="font-size:10px;margin-bottom:40px;color:#555;font-style:italic">'+lblDir+'</div>'
    + '<div style="border-top:1px solid #333;padding-top:5px"><div style="font-size:10.5px;font-weight:600">'+dirNome+'</div></div>'
    + '</div>'
    + '</div>'
    + '<div style="margin-top:20px;font-size:9px;color:#666;border-top:1px dashed #bbb;padding-top:6px;font-family:Arial,sans-serif">a)&nbsp;'+rodapeA+'&nbsp;&nbsp;&nbsp;&nbsp;b)&nbsp;'+rodapeB+'</div>'
    + '<div class="no-print" style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;padding-top:14px;border-top:1px solid var(--br)">'
    + '<button type="button" class="btn btn-g btn-sm" id="btn-exp-excel-cert">📊 Exportar Excel</button>'
    + '<button type="button" class="btn btn-g btn-sm" id="btn-exportar-certificado-docx">📄 Exportar DOCX oficial</button>'
    + '<button class="btn btn-p btn-sm" onclick="window.printArea&&window.printArea(&quot;cert-print-area&quot;)">🖨️ Imprimir</button>'
    + '</div>'
    + '</div>';

  if (pv) {
    pv.innerHTML = html;
    // Associar o evento depois de inserir o HTML no DOM. Não usar onclick inline:
    // políticas CSP podem bloquear handlers inline em conteúdo criado dinamicamente.
    const docxButton = pv.querySelector('#btn-exportar-certificado-docx');
    if (docxButton) {
      docxButton.addEventListener('click', function (event) {
        event.preventDefault();
        const exportar = window.sgeExportarCertificadoDOCX || window.exportarCertificadoDOCX;
        if (typeof exportar !== 'function') {
          console.error('[SGE DOCX] O módulo de exportação não está disponível.');
          if (window.toast) window.toast('O módulo DOCX não carregou. Actualize a página e tente novamente.','error');
          return;
        }
        exportar(event);
      });
    }
  }
}

async function exportarCertExcel() {
  if (!canAccessCertificates()) { (window.toast||function(){})('A emissão de certificados está reservada aos Directores das respectivas turmas.','warning'); return; }
  if (typeof XLSX === 'undefined') { (window.toast||function(){})('Biblioteca XLSX não disponível.','error'); return; }

  const Sv = S();
  let alunos = await getAllAlunosAno(); // OPT-1
  const todosAlunosCertificados = alunos || [];
  // A exportação em lote respeita os mesmos dois modelos oficiais disponíveis.
  alunos = todosAlunosCertificados.filter(a => ['9','EJA2'].includes(String(a.classe)) && teacherOwnsStudent(a));
  // getAllAlunosAno já filtra por ano activo
  const clsF = document.getElementById('cert-cls')?.value || '';
  const trmF = document.getElementById('cert-trm')?.value || '';
  if (clsF) alunos = alunos.filter(a => a.classe===clsF);
  if (trmF) alunos = alunos.filter(a => a.turma===trmF);
  if (typeof window.sgeOrdenarAlunosPorLista==='function') alunos = window.sgeOrdenarAlunosPorLista(alunos);
  if (!alunos.length) { (window.toast||function(){})('Nenhum aluno para exportar.','error'); return; }

  (window.toast||function(){})('A preparar os certificados para exportação...','info');
  const todasNotas=await getAllNotasAno();
  const dadosPorAluno=new Map();
  for(const aluno of alunos){
    const dados=await (window.calcNotasCiclo||calcNotasCiclo)(aluno,{todos:todosAlunosCertificados,notas:todasNotas});
    dadosPorAluno.set(String(aluno.id),dados);
  }

  const wb = XLSX.utils.book_new();

  // ── Uma folha por aluno, com o layout do certificado ──────────
  for (const a of alunos) {
    const dadosCiclo = dadosPorAluno.get(String(a.id));
  const calculoMedia = calcularMediaFinalCertificado(dadosCiclo,a);
  const { ciclo, idxAtual, dd, npClasse } = dadosCiclo;
  const { mFinais, mGeral } = calculoMedia;

    const certNum   = Sv.certNum         || '';
    const decreto   = Sv.certDecretoNum  || '';
    const processo  = Sv.certProcessoNum || a.processo || '';
    const livro     = Sv.certLivroNum    || '';
    const conferido = Sv.certConferido   || '';
    const colegio   = Sv.escola || '';
    const munEsc    = Sv.certMunicipioEscola || Sv.pautaLocal || '';
    const dirNome   = Sv.dir             || '';
    const anoLect   = Sv.ano             || a.anoLectivo || '';
    const dia       = Sv.pautaDia        || '';
    const mes       = Sv.pautaMes        || '';
    const anoD      = Sv.pautaAno        || '';
    const ctit      = (window.cicloTitulo||function(c){return c+"ª Class";})(a.classe);
    const mgExt     = mGeral !== null ? numExt(mGeral) : '';
    const dnascFmt  = a.dnasc ? (function(d){const p=d.split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:d;})(a.dnasc) : '';
    const biDatFmt  = a.biDat ? fmtDate(a.biDat) : '';

    const cab1 = Sv.cab1||'REPÚBLICA DE ANGOLA';
    const cab2 = Sv.cab2||'';
    const cab3 = Sv.cab3||'';
    const cab4 = Sv.cab4||'';
    const cab5 = Sv.escola||'';

    // Calcular colunas do ciclo (cabeçalho da tabela)
    const colHeaders = ['Disciplinas'];
    for (let ci=0; ci<ciclo.length; ci++) colHeaders.push(colTitulo ? colTitulo(ciclo[ci]) : ciclo[ci]);
    colHeaders.push('Média Final (Extenso)');

    // Montar linhas da folha Excel
    const sheetData = [];

    // Cabeçalho da escola
    if (cab1) sheetData.push([cab1]);
    if (cab2) sheetData.push([cab2]);
    if (cab3) sheetData.push([cab3]);
    if (cab4) sheetData.push([cab4]);
    if (cab5 && cab5 !== cab1) sheetData.push([cab5]);
    sheetData.push(['']);  // espaço

    // Título
    sheetData.push(['CERTIFICADO', '', 'Nº ' + certNum]);
    sheetData.push(['']);

    // Dados do aluno — texto corrido
    sheetData.push(['a) ' + dirNome + ', Director(a) de ' + colegio + ', Decreto Executivo nº ' + decreto]);
    sheetData.push(['']);
    sheetData.push(['ALUNO: ' + (a.nome||''), '', 'Processo nº ' + processo]);
    sheetData.push(['Pai: ' + (a.pai||''), '', 'Mãe: ' + (a.mae||'')]);
    sheetData.push(['Data de Nascimento: ' + dnascFmt, '', 'Natural de: ' + (a.natural||a.mun||'')]);
    sheetData.push(['Município: ' + (a.mun||''), '', 'Província: ' + (a.prov||'')]);
    sheetData.push(['BI/Passaporte nº: ' + (a.bi||''), 'Emitido em: ' + biDatFmt, 'Local: ' + (a.biLoc||'')]);
    sheetData.push(['']);
    sheetData.push(['Concluiu no ano lectivo ' + anoLect + ' o ' + ctit + ' com Média Final de ' + (mGeral!==null?mGeral:'—') + ' valores (' + mgExt + ')']);
    sheetData.push(['']);

    // Tabela de notas — cabeçalho
    sheetData.push(colHeaders);
    // Linhas de disciplinas
    dd.forEach(disc => {
      const row = [disc];
      for (let ci=0; ci<ciclo.length; ci++) {
        const v = npClasse[ciclo[ci]]?.[disc];
        row.push(ci > idxAtual ? '' : (v!==null && v!==undefined ? Math.round(v) : ''));
      }
      const mf = mFinais[disc];
      row.push(mf !== null ? numExt(mf) : '');
      sheetData.push(row);
    });
    // Linha MÉDIA GERAL
    const mgRow = ['MÉDIA GERAL'];
    for (let ci=0; ci<ciclo.length; ci++) mgRow.push('');
    mgRow.push(mGeral !== null ? numExt(mGeral) : '');
    sheetData.push(mgRow);

    sheetData.push(['']);
    sheetData.push(['Livro de registo nº ' + livro]);
    sheetData.push(['']);
    sheetData.push([munEsc + ', aos ' + dia + ' de ' + mes + ' de ' + anoD]);
    sheetData.push(['']);
    sheetData.push(['Conferido por: ' + conferido, '', 'O/A Director(a): ' + dirNome]);

    // Nome da folha = primeiros 28 chars do nome do aluno (Excel limita a 31)
    const sheetName = (a.nome||'Aluno').replace(/[\/\\*?\[\]:]/g,'').substring(0,28);
    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    // Largura das colunas
    ws['!cols'] = [{ wch: 38 }, { wch: 22 }, { wch: 24 }];

    // Estilo: negrito na linha do nome do aluno e cabeçalho da tabela
    const titleRowIdx = sheetData.findIndex(r => r[0] && String(r[0]).startsWith('CERTIFICADO'));
    const nomeRowIdx  = sheetData.findIndex(r => r[0] && String(r[0]).startsWith('ALUNO:'));
    const tblRowIdx   = sheetData.indexOf(colHeaders);
    const mgRowIdx    = sheetData.length - sheetData.slice().reverse().findIndex(r => r[0]==='MÉDIA GERAL') - 1;

    [titleRowIdx, nomeRowIdx, tblRowIdx, mgRowIdx].forEach(ri => {
      if (ri < 0) return;
      const cellRef = XLSX.utils.encode_cell({ r: ri, c: 0 });
      if (ws[cellRef]) {
        if (!ws[cellRef].s) ws[cellRef].s = {};
        ws[cellRef].s.font = { bold: true };
      }
    });

    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  // Folha resumo — lista de todos os alunos
  const resumoHeader = ['#','Processo','Nome','Classe','Turma','Período','Pai','Mãe','Data Nasc.','Natural','Município','Província','Média Geral'];
  const resumoRows = [resumoHeader];
  let idx = 1;
  for (const a of alunos) {
    const { mGeral } = dadosPorAluno.get(String(a.id));
    resumoRows.push([
      idx++, a.processo||'', a.nome||'', CMAP()[a.classe]||a.classe, a.turma||'', a.periodo||'',
      a.pai||'', a.mae||'', fmtDate(a.dnasc), a.natural||'', a.mun||'', a.prov||'',
      mGeral !== null ? mGeral : ''
    ]);
  }
  const wsResumo = XLSX.utils.aoa_to_sheet(resumoRows);
  wsResumo['!cols'] = [
    {wch:4},{wch:12},{wch:34},{wch:14},{wch:8},{wch:10},
    {wch:22},{wch:22},{wch:12},{wch:14},{wch:14},{wch:12},{wch:14}
  ];
  XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo Geral');

  XLSX.writeFile(wb, 'Certificados_'+(Sv.ano||'').replace('/','_')+'.xlsx');
  (window.toast||function(){})('Excel exportado com ' + alunos.length + ' certificado(s)!','success',8000);
}

// Os botões da aba são ligados uma única vez pelo bindEvents() do app.js.

// ════════════════════════════════════════════════════════════════
// MÓDULO: DISCIPLINAS VIP — com modal de edição
// ════════════════════════════════════════════════════════════════

// CSS do modal
try { (function injectModalCSS() {
  if (document.getElementById('dpc-modal-style')) return;
  const s = document.createElement('style');
  s.id = 'dpc-modal-style';
  s.textContent = `
    #dpc-modal-overlay { display:none;position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9000;align-items:center;justify-content:center; }
    #dpc-modal-overlay.open { display:flex; }
    #dpc-modal { background:var(--bg2,#fff);border-radius:14px;padding:0;width:min(95vw,680px);max-height:88vh;display:flex;flex-direction:column;box-shadow:0 8px 40px rgba(0,0,0,.3);overflow:hidden; }
    #dpc-modal-header { display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid var(--br,#e2e8f0);background:var(--bg2,#f8f9fa); }
    #dpc-modal-header h3 { margin:0;font-size:15px;color:var(--ac2,#7c3aed); }
    #dpc-modal-close { background:none;border:none;font-size:20px;cursor:pointer;color:var(--tx3,#888);padding:4px 8px;border-radius:6px; }
    #dpc-modal-close:hover { background:var(--bg3,#eee); }
    #dpc-modal-tabs { display:flex;gap:4px;padding:10px 16px 0;background:var(--bg2);border-bottom:1px solid var(--br,#e2e8f0); }
    .dpc-tab-btn { padding:6px 14px;font-size:12px;border:none;background:none;border-radius:8px 8px 0 0;cursor:pointer;color:var(--tx2,#555);border-bottom:2px solid transparent; }
    .dpc-tab-btn.active { color:var(--ac2,#7c3aed);border-bottom-color:var(--ac2,#7c3aed);font-weight:700; }
    #dpc-modal-body { overflow-y:auto;padding:16px 20px;flex:1; }
    .dpc-disc-row { display:flex;align-items:center;gap:6px;padding:5px 8px;background:var(--bg0,#f9f9f9);border-radius:6px;margin-bottom:4px;border:1px solid var(--br,#e2e8f0); }
    .dpc-disc-row .disc-name { flex:1;font-size:12px;color:var(--tx); }
    .dpc-disc-row button { padding:2px 7px;font-size:11px; }
    #dpc-modal-footer { padding:12px 20px;border-top:1px solid var(--br,#e2e8f0);display:flex;justify-content:flex-end;gap:10px;background:var(--bg2); }
  `;
  document.head.appendChild(s);

  // Criar overlay+modal no DOM
  const overlay = document.createElement('div');
  overlay.id = 'dpc-modal-overlay';
  overlay.innerHTML = '<div id="dpc-modal">'
    + '<div id="dpc-modal-header"><h3>✏️ Editar Disciplinas e Classes</h3><button id="dpc-modal-close" title="Fechar">✕</button></div>'
    + '<div id="dpc-modal-tabs"></div>'
    + '<div id="dpc-modal-body"></div>'
    + '<div id="dpc-modal-footer">'
    + '<button class="btn btn-s btn-sm" id="dpc-btn-cancel">Cancelar</button>'
    + '<button class="btn btn-p btn-sm" id="dpc-btn-save">💾 Guardar</button>'
    + '</div>'
    + '</div>';
  document.body.appendChild(overlay);

  overlay.addEventListener('click', e => { if(e.target===overlay) closeModal(); });
  document.getElementById('dpc-modal-close').addEventListener('click', closeModal);
  document.getElementById('dpc-btn-cancel').addEventListener('click', closeModal);
  document.getElementById('dpc-btn-save').addEventListener('click', saveModalChanges);
})(); } catch(_eModal) { console.error('[SGE-cert] Erro ao criar modal de disciplinas:', _eModal); }

function openDpcModal() {
  const overlay = document.getElementById('dpc-modal-overlay');
  if (!overlay) return;
  overlay.classList.add('open');
  renderModalTabs();
}
function closeModal() {
  const overlay = document.getElementById('dpc-modal-overlay');
  if (overlay) overlay.classList.remove('open');
}

let _dpcCurrentCls = null;

function renderModalTabs() {
  const clsList = CLIST();
  if (!_dpcCurrentCls || !clsList.includes(_dpcCurrentCls)) _dpcCurrentCls = clsList[0];
  const tabsEl = document.getElementById('dpc-modal-tabs');
  if (!tabsEl) return;
  tabsEl.innerHTML = clsList.map(cls => {
    const nome = getNomeClasse(cls);
    return '<button class="dpc-tab-btn'+(cls===_dpcCurrentCls?' active':'')+'" data-cls="'+cls+'">'+nome+'</button>';
  }).join('');
  tabsEl.querySelectorAll('.dpc-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => { _dpcCurrentCls = btn.dataset.cls; renderModalTabs(); renderModalBody(); });
  });
  renderModalBody();
}

function renderModalBody() {
  const body = document.getElementById('dpc-modal-body');
  if (!body) return;
  const cls  = _dpcCurrentCls;
  const Sv   = S();
  const nome = getNomeClasse(cls);
  const div  = getDivisorClasse(cls);
  const list = dpcGetList(cls);

  let h = '<div style="margin-bottom:14px;padding:12px;background:var(--bg3,#f3f4f6);border-radius:8px;border:1px solid var(--br)">';
  h += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">';
  h += '<label style="font-size:12px;font-weight:600;color:var(--tx2)">Nome da Classe:</label>';
  h += '<input id="dpc-cls-nome" type="text" class="fc" value="'+escHTML(nome)+'" style="flex:1;min-width:160px;font-size:13px;font-weight:700;color:var(--ac2)">';
  h += '</div>';
  h += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">';
  h += '<label style="font-size:12px;font-weight:600;color:var(--tx2)">Divisor para cálculo da média:</label>';
  h += '<input id="dpc-divisor-inp" type="number" class="fc" value="'+div+'" min="1" max="30" style="width:60px;font-size:13px">';
  h += '<span style="font-size:11px;color:var(--tx3)">( Total de disciplinas que conta para a média )</span>';
  h += '</div></div>';

  h += '<div style="font-size:12px;font-weight:600;color:var(--tx2);margin-bottom:6px">📚 Disciplinas ('+list.length+')</div>';
  h += '<div id="dpc-disc-list">';
  list.forEach((d, i) => {
    const isLng = d==='Língua Inglesa'||d==='Língua Francesa';
    h += '<div class="dpc-disc-row" data-idx="'+i+'">'
      + '<span style="cursor:grab;color:var(--tx3);user-select:none">⣿</span>'
      + '<span class="disc-name" style="flex:1;color:var(--tx)'+(isLng?';color:var(--ac2);font-style:italic':'')+'">'+(isLng?'🌐 ':'')+escHTML(d)+'</span>'
      + '<button class="btn btn-xs btn-s dpc-mv-up" data-i="'+i+'" title="Subir">▲</button>'
      + '<button class="btn btn-xs btn-s dpc-mv-dn" data-i="'+i+'" title="Descer">▼</button>'
      + '<button class="btn btn-xs btn-s dpc-edit-disc" data-i="'+i+'" data-nome="'+escHTML(d)+'" title="Renomear">✏️</button>'
      + '<button class="btn btn-xs btn-d dpc-rm-disc" data-i="'+i+'" title="Remover">🗑️</button>'
      + '</div>';
  });
  h += '</div>';

  h += '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">';
  h += '<button class="btn btn-p btn-xs" id="dpc-add-disc">➕ Adicionar Disciplina</button>';
  h += '<button class="btn btn-s btn-xs" id="dpc-add-lng-ing">🌐 + Língua Inglesa</button>';
  h += '<button class="btn btn-s btn-xs" id="dpc-add-lng-fra">🇫🇷 + Língua Francesa</button>';
  h += '</div>';

  body.innerHTML = h;
  bindModalBodyEvents(cls, list);
}

function bindModalBodyEvents(cls, list) {
  const body = document.getElementById('dpc-modal-body');
  if (!body) return;

  body.querySelectorAll('.dpc-mv-up').forEach(btn => btn.addEventListener('click', () => {
    const i = parseInt(btn.dataset.i); if(i===0) return;
    const l = dpcGetList(cls); [l[i-1],l[i]]=[l[i],l[i-1]]; dpcSetList(cls,l); renderModalBody();
  }));
  body.querySelectorAll('.dpc-mv-dn').forEach(btn => btn.addEventListener('click', () => {
    const i = parseInt(btn.dataset.i); const l = dpcGetList(cls);
    if(i>=l.length-1) return; [l[i],l[i+1]]=[l[i+1],l[i]]; dpcSetList(cls,l); renderModalBody();
  }));
  body.querySelectorAll('.dpc-edit-disc').forEach(btn => btn.addEventListener('click', () => {
    const i = parseInt(btn.dataset.i); const l = dpcGetList(cls);
    const novo = prompt('Novo nome da disciplina:', l[i]);
    if(novo&&novo.trim()) { l[i]=novo.trim(); dpcSetList(cls,l); renderModalBody(); }
  }));
  body.querySelectorAll('.dpc-rm-disc').forEach(btn => btn.addEventListener('click', () => {
    const i = parseInt(btn.dataset.i); const l = dpcGetList(cls);
    if(!confirm('Remover "'+l[i]+'" de '+getNomeClasse(cls)+'?')) return;
    l.splice(i,1); dpcSetList(cls,l); renderModalBody();
  }));

  const addBtn = document.getElementById('dpc-add-disc');
  if(addBtn) addBtn.addEventListener('click', () => {
    const novo = prompt('Nome da nova disciplina:');
    if(!novo||!novo.trim()) return;
    const l = dpcGetList(cls); l.push(novo.trim()); dpcSetList(cls,l); renderModalBody();
  });
  const addIng = document.getElementById('dpc-add-lng-ing');
  if(addIng) addIng.addEventListener('click', () => {
    const l = dpcGetList(cls);
    if(!l.includes('Língua Inglesa')) { l.push('Língua Inglesa'); dpcSetList(cls,l); renderModalBody(); }
    else (window.toast||function(){})('Língua Inglesa já existe.','info');
  });
  const addFra = document.getElementById('dpc-add-lng-fra');
  if(addFra) addFra.addEventListener('click', () => {
    const l = dpcGetList(cls);
    if(!l.includes('Língua Francesa')) { l.push('Língua Francesa'); dpcSetList(cls,l); renderModalBody(); }
    else (window.toast||function(){})('Língua Francesa já existe.','info');
  });
}

async function saveModalChanges() {
  const cls = _dpcCurrentCls;
  const Sv  = S();

  // Guardar nome da classe (vazio = repor nome padrão)
  const nomeInp = document.getElementById('dpc-cls-nome');
  if (nomeInp) {
    if (!Sv.classeNomes) Sv.classeNomes = {};
    const nomeVal = nomeInp.value.trim();
    if (nomeVal) {
      Sv.classeNomes[cls] = nomeVal;
    } else {
      delete Sv.classeNomes[cls]; // repor nome padrão
    }
    if (window.S) window.S.classeNomes = Sv.classeNomes;
  }
  // Guardar divisor
  const divInp = document.getElementById('dpc-divisor-inp');
  if (divInp) {
    if (!Sv.disciplinasDivisor) Sv.disciplinasDivisor = {};
    Sv.disciplinasDivisor[cls] = parseInt(divInp.value)||getDivisorClasse(cls);
    if (window.S) window.S.disciplinasDivisor = Sv.disciplinasDivisor;
  }

  await saveCfg();
  // Propagar nomes personalizados para o CLASSES_MAP global
  if (window.CLASSES_MAP && Sv.classeNomes) {
    Object.assign(window.CLASSES_MAP, Sv.classeNomes);
  }
  (window.toast||function(){})('Guardado com sucesso! Os nomes das classes foram actualizados em todo o sistema.','success');

  // Actualizar a visualização na aba definições
  renderDiscsPorClasse();
  // Recarregar tabs abertas que usam nomes de classes
  if (typeof window.loadAlunos === 'function')        window.loadAlunos();
  if (typeof window.loadCertificados === 'function')  window.loadCertificados();
  if (typeof window.loadPautas === 'function')        window.loadPautas();
  if (typeof window.loadDashboard === 'function')     window.loadDashboard();
  closeModal();
}

function escHTML(s) { return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function dpcGetList(clsKey) {
  const Sv = S();
  const cfg = (Sv.discsPorClasse && Sv.discsPorClasse[clsKey]) || [];
  if (cfg.length > 0) return [...cfg];
  return ['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
}
function dpcSetList(clsKey, list) {
  const Sv = S();
  if (!Sv.discsPorClasse) Sv.discsPorClasse = {};
  Sv.discsPorClasse[clsKey] = [...list];
  if (window.S) window.S.discsPorClasse = Sv.discsPorClasse;
}

function getDivisorClasse(clsKey) {
  const Sv = S();
  if (Sv.disciplinasDivisor && Sv.disciplinasDivisor[clsKey]!==undefined)
    return parseInt(Sv.disciplinasDivisor[clsKey]) || 12;
  return (clsKey==='EJA1'||clsKey==='EJA2') ? 11 : 12;
}
function getNomeClasse(clsKey) {
  const Sv = S();
  if (Sv.classeNomes && Sv.classeNomes[clsKey]) return Sv.classeNomes[clsKey];
  return CMAP()[clsKey] || clsKey;
}

// Render da secção na aba Definições (versão de visualização — o botão "Editar" abre o modal)
function renderDiscsPorClasse() {
  const el = document.getElementById('def-discs-classe-list');
  if (!el) return;
  const clsList = CLIST();
  let h = '';
  clsList.forEach(clsKey => {
    const nome  = getNomeClasse(clsKey);
    const div   = getDivisorClasse(clsKey);
    const list  = dpcGetList(clsKey);
    h += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;background:var(--bg3,#f3f4f6);border-radius:8px;margin-bottom:8px;border:1px solid var(--br)">';
    h += '<div>';
    h += '<div style="font-weight:700;font-size:13px;color:var(--ac2)">'+escHTML(nome)+'</div>';
    h += '<div style="font-size:11px;color:var(--tx3);margin-top:2px">'+list.length+' disciplinas &nbsp;|&nbsp; divisor: '+div+'</div>';
    h += '<div style="font-size:10.5px;color:var(--tx2);margin-top:4px;max-width:380px">'+list.map(escHTML).join(' · ')+'</div>';
    h += '</div>';
    h += '<button class="btn btn-p btn-xs dpc-open-edit" data-cls="'+clsKey+'" style="white-space:nowrap">✏️ Editar</button>';
    h += '</div>';
  });
  el.innerHTML = h;
  el.querySelectorAll('.dpc-open-edit').forEach(btn => {
    btn.addEventListener('click', () => { _dpcCurrentCls = btn.dataset.cls; openDpcModal(); });
  });
}

async function saveDiscsPorClasse() {
  await saveCfg();
  (window.toast||function(){})('Disciplinas guardadas!','success');
  renderDiscsPorClasse();
}

function calcMediaGeralVIP(aluno, notas, ano) {
  const dd = discs(aluno);
  let tot = 0;
  dd.forEach(d => {
    const n = getN(notas, aluno.id, d, ano);
    const mfd = calcMFD(n.mt1, n.mt2, n.mt3);
    tot += (mfd!==null ? mfd : 0);
  });
  return Math.round(tot / (getDivisorClasse(aluno.classe)||12) * 100) / 100;
}

// ── Exposição global ─────────────────────────────────────────
window.loadCertificados    = loadCertificados;
window.calcNotasCiclo      = calcNotasCiclo;
window.calcularMediaFinalCertificado = calcularMediaFinalCertificado;
window.buildTabela         = buildTabela;
window.cicloTitulo         = cicloTitulo;
window.numExt              = numExt;
window.numExtenso          = numExt;
// ── Per-document typography helpers ─────────────────────────────────
const TYPO_DOC_IDS = ['certificado','pautageral','pautatrim','minipauta','boletim','termo','cartao','lista'];
const TYPO_DEFAULTS = {
  certificado: { fontFamily:"'Times New Roman', Times, serif", fontSize:'11.5px', fontSizeTable:'10px', fontSizeTitle:'14px', fontSizeNotas:'12px' },
  pautageral:  { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px',  fontSizeTitle:'12px', fontSizeNotas:'10px' },
  pautatrim:   { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px',  fontSizeTitle:'12px', fontSizeNotas:'10px' },
  minipauta:   { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px',  fontSizeTitle:'11px', fontSizeNotas:'10px' },
  boletim:     { fontFamily:'Arial, sans-serif', fontSize:'11px', fontSizeTable:'10px', fontSizeTitle:'13px', fontSizeNotas:'12px' },
  termo:       { fontFamily:'Arial, sans-serif', fontSize:'11px', fontSizeTable:'10px', fontSizeTitle:'13px', fontSizeNotas:'11px' },
  cartao:      { fontFamily:'Arial, sans-serif', fontSize:'9px',  fontSizeTable:'8px',  fontSizeTitle:'11px', fontSizeNotas:'9px'  },
  lista:       { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px',  fontSizeTitle:'12px', fontSizeNotas:'10px' },
};

function getDocTypo(docId) {
  // Delegar para documents-models.js se disponível (fonte canónica)
  if (typeof window.getDocTypo === 'function' && window.getDocTypo !== getDocTypo) {
    return window.getDocTypo(docId);
  }
  const saved = (S().docTipografias||{})[docId] || {};
  const def   = TYPO_DEFAULTS[docId] || TYPO_DEFAULTS.pautageral;
  return { fontFamily: saved.fontFamily||def.fontFamily, fontSize: saved.fontSize||def.fontSize,
           fontSizeTable: saved.fontSizeTable||def.fontSizeTable, fontSizeTitle: saved.fontSizeTitle||def.fontSizeTitle,
           fontSizeNotas: saved.fontSizeNotas||def.fontSizeNotas };
}
// Só registar window.getDocTypo se documents-models.js ainda não o fez
if (typeof window.getDocTypo !== 'function') window.getDocTypo = getDocTypo;

let _currentTypoDoc = 'certificado';

function _loadDocTypoUI() { _selectTypoDoc(_currentTypoDoc); }
window._loadDocTypoUI = _loadDocTypoUI;
window._saveDocTypoFromUI = _saveDocTypoFromUI;
// _applyDocFont é definida no scope global (linha ~6898) — aceder via window
if (typeof _applyDocFont === 'function') window._applyDocFont = _applyDocFont;

function _selectTypoDoc(docId) {
  _currentTypoDoc = docId;
  document.querySelectorAll('.typo-doc-btn').forEach(b => {
    b.classList.toggle('btn-p', b.dataset.doc === docId);
    b.classList.toggle('btn-s', b.dataset.doc !== docId);
  });
  document.querySelectorAll('.typo-doc-panel').forEach(p => {
    p.style.display = p.id === 'typo-panel-' + docId ? '' : 'none';
  });
  const tf = getDocTypo(docId);
  const panel = document.getElementById('typo-panel-' + docId);
  if (!panel) return;
  const ffEl = panel.querySelector('.typo-ff'); if (ffEl) ffEl.value = tf.fontFamily;
  const fsEl = panel.querySelector('.typo-fs'); if (fsEl) fsEl.value = tf.fontSize;
  const ftEl = panel.querySelector('.typo-ft'); if (ftEl) ftEl.value = tf.fontSizeTable;
  const fhEl = panel.querySelector('.typo-fh'); if (fhEl) fhEl.value = tf.fontSizeTitle;
  const _defTypo = (typeof window.TYPO_DEFAULTS === 'object') ? window.TYPO_DEFAULTS : TYPO_DEFAULTS;
  const fnEl = panel.querySelector('.typo-fn'); if (fnEl) fnEl.value = tf.fontSizeNotas || _defTypo[docId]?.fontSizeNotas || '10px';
  _updateTypoPreview(docId);
}
window._selectTypoDoc = _selectTypoDoc;

function _updateTypoPreview(docId) {
  const panel = document.getElementById('typo-panel-' + docId);
  if (!panel) return;
  const ff   = panel.querySelector('.typo-ff')?.value || 'Arial';
  const fs   = panel.querySelector('.typo-fs')?.value || '11px';
  const prev = panel.querySelector('.typo-preview');
  if (prev) { prev.style.fontFamily = ff; prev.style.fontSize = fs; }
}
window._updateTypoPreview = _updateTypoPreview;

function _saveDocTypoFromUI() {
  // Sempre escrever directamente em window.S (a fonte da verdade)
  if (typeof window.S !== 'object' || window.S === null) return;
  if (!window.S.docTipografias) window.S.docTipografias = {};
  // Usar TYPO_DEFAULTS global (de documents-models.js) se disponível
  const _TDEFS = (typeof window.TYPO_DEFAULTS === 'object') ? window.TYPO_DEFAULTS : TYPO_DEFAULTS;
  const _TIDS  = (typeof window.DOC_TIPOS === 'object' && Array.isArray(window.DOC_TIPOS))
    ? window.DOC_TIPOS.map(d => d.id)
    : TYPO_DOC_IDS;
  _TIDS.forEach(docId => {
    const panel = document.getElementById('typo-panel-' + docId); if (!panel) return;
    const ff = panel.querySelector('.typo-ff')?.value;
    const fs = panel.querySelector('.typo-fs')?.value;
    const ft = panel.querySelector('.typo-ft')?.value;
    const fh = panel.querySelector('.typo-fh')?.value;
    const fn = panel.querySelector('.typo-fn')?.value;
    window.S.docTipografias[docId] = {
      fontFamily:    ff || _TDEFS[docId]?.fontFamily,
      fontSize:      fs || _TDEFS[docId]?.fontSize,
      fontSizeTable: ft || _TDEFS[docId]?.fontSizeTable,
      fontSizeTitle: fh || _TDEFS[docId]?.fontSizeTitle,
      fontSizeNotas: fn || _TDEFS[docId]?.fontSizeNotas,
    };
  });
  // Aplicar CSS vars imediatamente
  if (typeof window._applyDocFont === 'function') window._applyDocFont();
  // Recarregar o documento activo para reflectir nova tipografia
  _recarregarDocActivo();
  // Persistir no Supabase automaticamente via saveCfg
  if (typeof saveCfg === 'function') saveCfg().catch(() => {});
}
window._saveDocTypoFromUI = _saveDocTypoFromUI;

// Recarrega o documento activo na área principal quando tipografia muda
function _recarregarDocActivo() {
  try {
    const activePane = document.querySelector('.tab-pane.active');
    if (!activePane) return;
    const tabId = activePane.id.replace('tab-','');
    const reloaders = {
      minipautas:  () => typeof loadMP  === 'function' && loadMP(),
      pautastrim:  () => typeof loadPT  === 'function' && loadPT(),
      pautageral:  () => typeof loadPG  === 'function' && loadPG(),
      boletim:     () => typeof loadBol === 'function' && loadBol(),
      termos:      () => typeof loadTer === 'function' && loadTer(),
      certificados:() => typeof loadCertificados === 'function' && loadCertificados(),
    };
    const fn = reloaders[tabId];
    if (fn) fn();
  } catch(e) {}
}
window._recarregarDocActivo = _recarregarDocActivo;

document.addEventListener('click', e => {
  if (e.target.classList.contains('typo-doc-btn')) _selectTypoDoc(e.target.dataset.doc);
});
document.addEventListener('change', e => {
  const isTypo = ['typo-ff','typo-fs','typo-ft','typo-fh','typo-fn'].some(c => e.target.classList.contains(c));
  if (!isTypo) return;
  const docId = e.target.dataset.doc;
  _updateTypoPreview(docId);
  // Aplicar, guardar e persistir no Supabase (tudo em _saveDocTypoFromUI)
  _saveDocTypoFromUI();
});

window.calcNotasCiclo     = calcNotasCiclo;
window.previewCertificado  = previewCertificado;
window.exportarCertExcel   = exportarCertExcel;
window.numPorExtenso       = numPorExtenso;
window.numExtensoCompleto  = numExt;
window.getDivisorClasse    = getDivisorClasse;
window.getNomeClasse       = getNomeClasse;
window.renderDiscsPorClasse= renderDiscsPorClasse;
window.saveDiscsPorClasse  = saveDiscsPorClasse;
window.calcMediaGeral      = calcMediaGeralVIP;
window.openDpcModal        = openDpcModal;

// Rebind btn-salvar-discs-classe e adicionar btn "Editar Disciplinas"
function _sgeInitCertificadosSettings() {setTimeout(function() {
    // Rebind save button
    const btnSave = document.getElementById('btn-salvar-discs-classe');
    if (btnSave) {
      const nb = btnSave.cloneNode(true);
      btnSave.parentNode.replaceChild(nb, btnSave);
      nb.addEventListener('click', saveDiscsPorClasse);
    }
    // Inject "Editar Disciplinas e Classes" button before the list
    const listEl = document.getElementById('def-discs-classe-list');
    if (listEl && listEl.parentNode) {
      const existing = document.getElementById('btn-open-dpc-modal');
      if (!existing) {
        const btnEdit = document.createElement('button');
        btnEdit.id = 'btn-open-dpc-modal';
        btnEdit.className = 'btn btn-p btn-sm';
        btnEdit.style.marginBottom = '10px';
        btnEdit.textContent = '✏️ Editar Disciplinas e Classes';
        btnEdit.addEventListener('click', openDpcModal);
        listEl.parentNode.insertBefore(btnEdit, listEl);
      }
    }
    // Initial render
    renderDiscsPorClasse();
  }, 400);
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _sgeInitCertificadosSettings, { once: true });
} else {
  _sgeInitCertificadosSettings();
}

// Notificar que o módulo está pronto — app.js pode escutar este evento
window.dispatchEvent(new CustomEvent('sge-certificados-ready'));

})();
