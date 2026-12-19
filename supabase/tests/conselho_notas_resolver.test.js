'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('js/app.js', 'utf8').replace(/\r\n/g, '\n');
const certificatesSource = fs.readFileSync('js/certificados.js', 'utf8').replace(/\r\n/g, '\n');
const start = source.indexOf('const _sgeConselhoDecisoesPorAno = new Map();');
const resolverStart = source.indexOf('function _sgeNotaFinalOficial', start);
const resolverEnd = source.indexOf('\n}', resolverStart);
assert.notEqual(start, -1, 'Mapa central das decisões do Conselho encontrado');
assert.notEqual(resolverStart, -1, 'Resolvedor oficial encontrado');
assert.ok(resolverEnd > resolverStart, 'Fim do resolvedor oficial encontrado');
// O renderer auxiliar pode existir entre o mapa e o resolvedor; extrair até ao fecho real da função.
const implementation = source.slice(start, resolverEnd + 2);

function resolverContext() {
  const context = {
    Map,
    window: {},
    _normDisc: value => String(value || '').trim().toLowerCase(),
    calcNotaFinalEJA: (nota, mfd) => {
      if (nota.rec !== null && nota.rec !== undefined && nota.rec !== '') return Math.round(Number(nota.rec));
      const temMFD = mfd !== null && mfd !== undefined && mfd !== '';
      const temNE = nota.ne !== null && nota.ne !== undefined && nota.ne !== '';
      if (!temMFD && !temNE) return null;
      return Math.round((temMFD ? Number(mfd) : 0) * 0.6 + (temNE ? Number(nota.ne) : 0) * 0.4);
    }
  };
  vm.createContext(context);
  vm.runInContext(implementation + '\nthis.api={_sgeConselhoDecisoesPorAno,_sgeChaveDecisaoConselho,_sgeNotaFinalOficial};', context);
  return context.api;
}

test('a aprovação altera apenas aluno, disciplina e ano lectivo exactos', () => {
  const api = resolverContext();
  const mapa = new Map();
  mapa.set(api._sgeChaveDecisaoConselho('2026/2027', 'A1', 'Matemática'), { notaOficial: 10 });
  api._sgeConselhoDecisoesPorAno.set('2026/2027', mapa);
  const notaOriginal = { mt1: 5, mt2: 6, mt3: 7 };
  assert.equal(api._sgeNotaFinalOficial({id:'A1'}, 'Matemática', notaOriginal, '2026/2027', 6, false), 10);
  assert.equal(api._sgeNotaFinalOficial({id:'A2'}, 'Matemática', notaOriginal, '2026/2027', 6, false), 6);
  assert.equal(api._sgeNotaFinalOficial({id:'A1'}, 'Língua Portuguesa', notaOriginal, '2026/2027', 6, false), 6);
  assert.equal(api._sgeNotaFinalOficial({id:'A1'}, 'Matemática', notaOriginal, '2025/2026', 6, false), 6);
  assert.deepEqual({...notaOriginal}, {mt1:5,mt2:6,mt3:7});
});

test('uma aprovação não altera as notas trimestrais nem a média de outra disciplina', () => {
  const api = resolverContext();
  api._sgeConselhoDecisoesPorAno.set('2026/2027', new Map([
    [api._sgeChaveDecisaoConselho('2026/2027','A1','Matemática'), {notaOficial:10}]
  ]));
  const nMat = {mt1:4,mt2:5,mt3:6};
  const nPort = {mt1:12,mt2:13,mt3:14};
  assert.equal(api._sgeNotaFinalOficial({id:'A1'},'Matemática',nMat,'2026/2027',5,false),10);
  assert.equal(api._sgeNotaFinalOficial({id:'A1'},'Língua Portuguesa',nPort,'2026/2027',13,false),13);
  assert.deepEqual({...nMat},{mt1:4,mt2:5,mt3:6});
  assert.deepEqual({...nPort},{mt1:12,mt2:13,mt3:14});
});

test('em 9.ª/EJA2, conserva a nota de exame original e só aplica 10 à disciplina aprovada', () => {
  const api = resolverContext();
  api._sgeConselhoDecisoesPorAno.set('2098/2099', new Map([
    [api._sgeChaveDecisaoConselho('2098/2099','E1','Matemática'), {notaOriginal:8,notaOficial:10}]
  ]));
  const exame = {mt1:5,mt2:6,mt3:7,ne:12,rec:null};
  assert.equal(api._sgeNotaFinalOficial({id:'E1',classe:'EJA2'},'Matemática',exame,'2098/2099',6,true),10);
  assert.equal(api._sgeNotaFinalOficial({id:'E1',classe:'EJA2'},'Língua Portuguesa',exame,'2098/2099',6,true),8);
  assert.equal(exame.ne,12);
  assert.equal(exame.rec,null);
});

test('a acta persistida é carregada antes de sair quando já não existem candidatos', () => {
  const start = source.indexOf('async function loadConselho');
  const end = source.indexOf('function _abrirModalVotado', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const load = source.slice(start, end);
  const stateRead = load.indexOf('const _estadoCN = await _sgeCarregarEstadoConselho');
  const noCandidates = load.indexOf('if(!lista.length)');
  assert.ok(stateRead >= 0 && noCandidates > stateRead,
    'O estado remoto deve ser lido antes do retorno por lista vazia.');
  assert.ok(load.includes('cn-acta-salva-sem-candidatos'),
    'A acta concluída deve continuar consultável quando as aprovações retiram os alunos da lista.');
});

test('uma acta concluída apresenta sempre o texto imutável gravado no servidor', () => {
  const start = source.indexOf('function _sgeTextoActaVisivel');
  const endMarker = '\n}\n\nfunction _gerarTextoActa';
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, 'Helper de apresentação da acta encontrado');
  assert.notEqual(end, -1, 'Fim do helper encontrado');
  const helper = source.slice(start, end + 2);
  const context = {
    _gerarTextoActa: () => 'texto recalculado'
  };
  vm.createContext(context);
  vm.runInContext(helper + '\nthis.run=_sgeTextoActaVisivel;', context);
  assert.equal(
    context.run({status:'concluido',texto:'ACTA ORIGINAL CONFIRMADA'}, [], '8', 'A', '2026/2027', false),
    'ACTA ORIGINAL CONFIRMADA'
  );
  assert.equal(
    context.run({estado:'rascunho',votos:{}}, [], '8', 'A', '2026/2027', false),
    'texto recalculado'
  );
});

test('os Certificados aplicam a nota oficial do Conselho ao calcular o ciclo', () => {
  const start = certificatesSource.indexOf('async function calcNotasCiclo');
  const end = certificatesSource.indexOf('function buildTabela', start);
  assert.notEqual(start, -1, 'Motor de cálculo do certificado encontrado');
  assert.notEqual(end, -1, 'Fim do motor do certificado encontrado');
  const calc = certificatesSource.slice(start, end);
  assert.ok(calc.includes('await window._sgeExigirDecisoesConselhoActualizadas(ano)'),
    'O cálculo do certificado exige validação remota actual das decisões do ano lectivo.');
  assert.ok(calc.includes('window._sgeNotaFinalOficial(aH, disc, n, ano, mfd, isExameCl)'),
    'Cada classificação final do certificado deve passar pelo resolvedor central.');
});


test('o pacote anual carrega decisões oficiais antes de gerar documentos', () => {
  const start = source.indexOf('async function _gerarPacoteInterno');
  const end = source.indexOf('\nasync function gerarPacoteAnoPDF', start);
  assert.notEqual(start, -1, 'Gerador do pacote anual encontrado');
  assert.notEqual(end, -1, 'Fim do gerador do pacote anual encontrado');
  const pkg = source.slice(start, end);
  const guardIndex = pkg.indexOf('_sgeExigirDecisoesConselhoActualizadas(anoSel)');
  const pgIndex = pkg.indexOf('if (chkPG)');
  assert.notEqual(guardIndex, -1, 'A validação remota do ano do pacote tem de existir.');
  assert.notEqual(pgIndex, -1, 'O gerador da Pauta Geral tem de existir.');
  assert.ok(guardIndex < pgIndex, 'As decisões oficiais devem ser validadas antes da Pauta Geral.');
  assert.ok(
    pkg.includes('_sgeNotaFinalOficial(a,d,n,anoSel,mfd,isExamePacote)'),
    'A Pauta Geral do pacote deve usar a nota oficial por aluno/disciplina'
  );
  assert.ok(
    pkg.includes('window.calcSit||async function()'),
    'O Termo de Frequência deve calcular a situação com o motor oficial'
  );
});

test('a geração do certificado usa o cálculo oficial em cada classe do ciclo', () => {
  const cert = fs.readFileSync('js/certificados.js', 'utf8');
  const start = cert.indexOf('async function calcNotasCiclo');
  const end = cert.indexOf('\nfunction buildTabela', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const calc = cert.slice(start, end);
  assert.ok(calc.includes('await window._sgeExigirDecisoesConselhoActualizadas(ano)'));
  assert.ok(calc.includes('window._sgeNotaFinalOficial(aH, disc, n, ano, mfd, isExameCl)'));
});

test('a acta usa a lista integral de candidatos e não o filtro visual', () => {
  const start = source.indexOf('async function loadConselho');
  const end = source.indexOf('function _abrirModalVotado', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const load = source.slice(start, end);
  const saveFull = load.indexOf('window._cnListaAtual[_vKey] = candidatos');
  const filter = load.indexOf('if (filtNeg)');
  assert.ok(saveFull >= 0 && filter > saveFull,
    'A lista completa deve ser guardada antes de aplicar filtros.');
  assert.ok(
    !load.includes("window._cnListaAtual[S.ano+'_'+c+'_'+t] = lista"),
    'A lista integral não pode ser substituída pela lista filtrada.'
  );
  const conclusionStart = source.indexOf('async function _concluirConselho');
  const conclusionEnd = source.indexOf('function _imprimirActaCN', conclusionStart);
  const conclusion = source.slice(conclusionStart, conclusionEnd);
  assert.ok(conclusion.includes('window._cnListaAtual&&window._cnListaAtual[vKey] || lista'),
    'A conclusão deve usar a lista integral, mesmo com filtros activos.');
});


test('falhas na cache local não anulam votos ou actas já confirmados no Supabase', () => {
  const voteStart = source.indexOf('async function _sgeGuardarVotoConselho');
  const voteEnd = source.indexOf('\n// ========== CONSELHO DE NOTAS', voteStart);
  assert.notEqual(voteStart, -1, 'Função de gravação de votos encontrada.');
  assert.ok(voteEnd > voteStart, 'Fim da função de gravação de votos encontrado.');
  const conclusionStart = source.indexOf('async function _concluirConselho');
  const conclusionEnd = source.indexOf('\nfunction _imprimirActaCN', conclusionStart);
  assert.notEqual(conclusionStart, -1, 'Função de conclusão da acta encontrada.');
  assert.ok(conclusionEnd > conclusionStart, 'Fim da função de conclusão encontrado.');
  const integrateStart = source.indexOf('async function _sgeIntegrarDecisoesActaLocal');
  const integrateEnd = source.indexOf('\n// Disponibilizar o resolvedor', integrateStart);
  assert.notEqual(integrateStart, -1, 'Função de integração local encontrada.');
  assert.ok(integrateEnd > integrateStart, 'Fim da integração local encontrado.');
  assert.ok(source.slice(voteStart, voteEnd).includes('catch (cacheError)'),
    'A falha do IndexedDB não deve mascarar um voto já gravado remotamente.');
  assert.ok(source.slice(conclusionStart, conclusionEnd).includes('let actaConfirmada = null'),
    'A conclusão deve distinguir a confirmação remota da actualização local.');
  assert.ok(source.slice(conclusionStart, conclusionEnd).includes('if (actaConfirmada)'),
    'Depois do commit remoto, a interface não pode afirmar que nenhuma decisão foi confirmada.');
  assert.ok(source.slice(integrateStart, integrateEnd).includes('catch(error)'),
    'A actualização da cache de decisões deve ser best-effort.');
});

test('as células efectivamente renderizadas em Pauta Geral, Termo e Certificado mantêm paridade', () => {
  const helperStart = source.indexOf('function _sgeHtmlCelulaNotaOficial');
  const helperEnd = source.indexOf('function _sgeNotaFinalOficial', helperStart);
  assert.notEqual(helperStart, -1, 'Renderer partilhado de célula documental encontrado.');
  assert.ok(helperEnd > helperStart, 'Fim do renderer documental encontrado.');
  const helperSource = source.slice(helperStart, helperEnd);
  const certStart = certificatesSource.indexOf('function buildTabela');
  const certEnd = certificatesSource.indexOf('\nasync function previewCertificado', certStart + 10);
  assert.notEqual(certStart, -1, 'Renderizador HTML do Certificado encontrado.');
  assert.ok(certEnd > certStart, 'Fim do renderizador HTML do Certificado encontrado.');

  const context = {
    Number, Math, String,
    window: { numExt: value => String(value), _sgeHtmlCelulaNotaOficial: null },
    getDocTypo: () => ({fontSizeTable:'10px'}),
    colTitulo: value => String(value),
    numExt: value => String(value)
  };
  vm.createContext(context);
  vm.runInContext(helperSource + '\nwindow._sgeHtmlCelulaNotaOficial=_sgeHtmlCelulaNotaOficial;\n' +
    certificatesSource.slice(certStart, certEnd) + '\nthis.renderCertificado=buildTabela;', context);

  const api = resolverContext();
  const mapa = new Map([[api._sgeChaveDecisaoConselho('2026/2027','ALUNO-1','Matemática'),{notaOriginal:7,notaOficial:10}]]);
  api._sgeConselhoDecisoesPorAno.set('2026/2027',mapa);
  const aluno={id:'ALUNO-1',classe:'8'};
  const nota={mt1:6,mt2:7,mt3:8};
  const original=7;
  const oficial=api._sgeNotaFinalOficial(aluno,'Matemática',nota,'2026/2027',original,false);

  const pgCell=context._sgeHtmlCelulaNotaOficial(oficial,0,'text-align:center');
  const termoCell=context._sgeHtmlCelulaNotaOficial(oficial,0,'font-weight:700');
  const certHtml=context.renderCertificado(['8'],0,['Matemática'],{'8':{'Matemática':oficial}},{'Matemática':oficial},oficial);
  const readValue=html=>{
    const match=String(html).match(/data-nota-oficial="([^"]*)"/);
    assert.ok(match, 'A célula documental deve expor o valor realmente renderizado.');
    return match[1];
  };
  assert.equal(readValue(pgCell),'10','Pauta Geral deve renderizar a nota oficial 10.');
  assert.equal(readValue(termoCell),'10','Termo deve renderizar a nota oficial 10.');
  assert.match(certHtml,/data-nota-oficial="10"/,'Certificado deve renderizar a nota oficial 10.');
  assert.match(pgCell,/>10<\/td>/);
  assert.match(termoCell,/>10<\/td>/);

  assert.ok(source.includes('_sgeHtmlCelulaNotaOficial(oficial,0,'), 'A Pauta Geral PDF deve usar a célula renderizada.');
  assert.ok(source.includes('_sgeHtmlCelulaNotaOficial(notaOficial,0,'), 'O Termo PDF deve usar a célula renderizada.');
  assert.ok(source.includes('_sgeHtmlCelulaNotaOficial(mt_calc,0,'), 'O Termo individual deve usar a célula renderizada.');
  assert.ok(certificatesSource.includes('window._sgeHtmlCelulaNotaOficial(v, 0, estiloCelula)'), 'A tabela real do Certificado deve usar a célula renderizada.');

  assert.equal(api._sgeNotaFinalOficial(aluno,'Português',nota,'2026/2027',original,false),original,
    'Uma disciplina não votada mantém a nota original.');
  assert.deepEqual({...nota},{mt1:6,mt2:7,mt3:8},'As notas trimestrais originais permanecem intactas.');

  const exame={mt1:5,mt2:6,mt3:7,ne:12,rec:null};
  const exameMapa=new Map([[api._sgeChaveDecisaoConselho('2098/2099','E1','Matemática'),{notaOriginal:8,notaOficial:10}]]);
  api._sgeConselhoDecisoesPorAno.set('2098/2099',exameMapa);
  const exameOficial=api._sgeNotaFinalOficial({id:'E1',classe:'9'},'Matemática',{...exame,rec:null},'2098/2099',6,true);
  assert.equal(readValue(context._sgeHtmlCelulaNotaOficial(exameOficial,0,'')),'10',
    'A nota final oficial de exame da 9.ª Classe também deve ser 10.');
});

test('todos os anos usados nos Termos individuais exigem validação remota', () => {
  const previewStart = source.indexOf('async function previewTermo');
  const previewEndOffset = source.slice(previewStart + 20).search(/\n(?:async )?function /);
  const previewEnd = previewEndOffset < 0 ? -1 : previewStart + 20 + previewEndOffset;
  assert.notEqual(previewStart, -1, 'Pré-visualização do Termo encontrada.');
  assert.ok(previewEnd > previewStart, 'Fim da pré-visualização do Termo encontrado.');
  const preview = source.slice(previewStart, previewEnd);
  assert.ok(preview.includes('await _sgeExigirDecisoesConselhoActualizadas(anoH)'),
    'Cada matrícula histórica usada no Termo deve validar o respectivo ano no servidor.');
  assert.ok(!preview.includes('_sgeCarregarDecisoesConselho(anoH)'),
    'A cache local não pode substituir a validação remota do ano histórico.');

  const individualStart = source.indexOf('async function imprimirTermoUnicoAnoAnt');
  const individualEndOffset = source.slice(individualStart + 20).search(/\n(?:async )?function /);
  const individualEnd = individualEndOffset < 0 ? -1 : individualStart + 20 + individualEndOffset;
  assert.notEqual(individualStart, -1, 'Emissão individual de Termo histórico encontrada.');
  assert.ok(individualEnd > individualStart, 'Fim da emissão individual histórica encontrado.');
  const individual = source.slice(individualStart, individualEnd);
  assert.ok(individual.includes('await _sgeExigirDecisoesConselhoActualizadas(anoH)'),
    'Cada coluna histórica do Termo individual deve validar remotamente o seu ano lectivo.');
  assert.ok(!individual.includes('_sgeCarregarDecisoesConselho(anoH)'),
    'A emissão individual não pode aceitar apenas a cache das decisões.');
});


test('uma falha de escrita da cache local não invalida uma RPC remota bem-sucedida', async () => {
  const start=source.indexOf('const _sgeConselhoDecisoesPorAno = new Map();');
  const end=source.indexOf('\n}\n\nasync function _sgeIntegrarDecisoesActaLocal',start);
  const implementation=source.slice(start,end+2);
  const context={Map,Date,console,window:{},_normDisc:v=>String(v||'').toLowerCase(),
    _sgeConselhoRawClient:()=>({rpc:async()=>({data:[{alunoId:'A1',disciplina:'Matemática',notaOficial:10}],error:null})}),
    dbPut:async()=>{throw new Error('IndexedDB indisponível');},dbGet:async()=>null};
  vm.createContext(context);
  vm.runInContext(implementation+'\nthis.load=_sgeCarregarDecisoesConselho;this.require=_sgeExigirDecisoesConselhoActualizadas;',context);
  const mapa=await context.load('2026/2027',true);
  assert.equal(mapa.size,1);
  assert.equal(context.window._sgeConselhoDecisoesErro,null,
    'A validação remota bem-sucedida não pode ser marcada como falhada pela cache.');
  const validated=await context.require('2026/2027');
  assert.equal(validated.size,1);
});

test('uma falha remota continua a bloquear emissão mesmo quando a cache antiga existe', async () => {
  const start=source.indexOf('const _sgeConselhoDecisoesPorAno = new Map();');
  const end=source.indexOf('\n}\n\nasync function _sgeIntegrarDecisoesActaLocal',start);
  const implementation=source.slice(start,end+2);
  const context={Map,Date,console,window:{},_normDisc:v=>String(v||'').toLowerCase(),
    _sgeConselhoRawClient:()=>({rpc:async()=>({data:null,error:new Error('offline')})}),
    dbPut:async()=>{},dbGet:async()=>({decisoes:[{alunoId:'A1',disciplina:'Matemática',notaOficial:10}]})};
  vm.createContext(context);
  vm.runInContext(implementation+'\nthis.require=_sgeExigirDecisoesConselhoActualizadas;',context);
  await assert.rejects(context.require('2026/2027'),/não foi possível confirmar no Supabase/i);
  assert.equal(context.window._sgeConselhoDecisoesErro,'2026/2027');
});

test('a emissão oficial falha em modo offline mesmo quando existe cache local', () => {
  const start = source.indexOf('async function _sgeCarregarDecisoesConselho');
  const end = source.indexOf('async function _sgeExigirDecisoesConselhoActualizadas', start);
  const loader = source.slice(start,end);
  assert.ok(loader.includes('window._sgeConselhoDecisoesErro=anoKey'));
  const guardStart = source.indexOf('async function _sgeExigirDecisoesConselhoActualizadas');
  const guardEnd = source.indexOf('function _sgeNotaFinalOficial',guardStart);
  const guard = source.slice(guardStart,guardEnd);
  assert.ok(guard.includes('_sgeCarregarDecisoesConselho(anoKey, true)'));
  assert.ok(guard.includes('window._sgeConselhoDecisoesErro===anoKey'));
  const pkgStart=source.indexOf('async function _gerarPacoteInterno');
  const pkgEnd=source.indexOf('async function gerarPacoteAnoPDF',pkgStart);
  assert.ok(source.slice(pkgStart,pkgEnd).includes('_sgeExigirDecisoesConselhoActualizadas(anoSel)'));
  for (const fn of ['previewTermo','exportarExcelTermo','exportarExcelPG','imprimirTermoUnicoAnoAnt','imprimirTermoAnoAnt']) {
    const startFn=source.indexOf('async function '+fn+'(');
    assert.notEqual(startFn,-1,'Função documental '+fn+' encontrada');
    const nextFn=source.indexOf('\nasync function ',startFn+10);
    const body=source.slice(startFn,nextFn<0?undefined:nextFn);
    assert.ok(body.includes('_sgeExigirDecisoesConselhoActualizadas('),
      fn+' deve recusar emissão sem validação remota actual');
  }
  assert.ok(certificatesSource.includes('window._sgeExigirDecisoesConselhoActualizadas(ano)'));
});
