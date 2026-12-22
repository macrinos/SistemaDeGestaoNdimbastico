/* Regras determinísticas de correspondência do Histórico Escolar.
 * Não cria nem associa identidades com base apenas em semelhança de nomes.
 * Compatível com browser (window) e Node.js (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.AcademicHistoryMatching = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function normalizeStudentName(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleUpperCase('pt-PT')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  // Mantém /, -, . e outros separadores: não fundir números de processo
  // que apenas parecem iguais depois de remover pontuação.
  // A tabela public.alunos guarda os campos do aluno dentro de data (JSONB).
  // O adaptador local devolve o objecto achatado; esta função suporta ambos.
  function unwrapCurrentStudentRecord(record) {
    if (!record || typeof record !== 'object') return null;
    const payload = record.data && typeof record.data === 'object' && !Array.isArray(record.data)
      ? record.data : record;
    const id = record.id ?? payload.id;
    if (id === null || id === undefined || String(id).trim() === '') return null;
    return { ...payload, id: String(id) };
  }

  function normalizeProcessNumber(value) {
    return String(value ?? '')
      .normalize('NFKC')
      .trim()
      .toLocaleUpperCase('pt-PT')
      .replace(/\s+/g, '');
  }


  function compareNameTokens(a, b) {
    const left = [...new Set(normalizeStudentName(a).split(' ').filter(Boolean))];
    const right = [...new Set(normalizeStudentName(b).split(' ').filter(Boolean))];
    const rightUnused = new Set(right);
    const matched = [];
    const abbreviations = [];
    for (const token of left) {
      if (rightUnused.has(token)) {
        matched.push(token);
        rightUnused.delete(token);
      }
    }
    // Só se aceita uma inicial quando identifica um único nome ainda livre.
    for (const token of left.filter(value => value.length === 1)) {
      const options = [...rightUnused].filter(value => value.startsWith(token));
      if (options.length === 1) {
        abbreviations.push({ initial: token, full: options[0] });
        rightUnused.delete(options[0]);
      }
    }
    const leftUnused = new Set(left.filter(token => !matched.includes(token) && !abbreviations.some(x => x.initial === token)));
    for (const token of right.filter(value => value.length === 1)) {
      const options = [...leftUnused].filter(value => value.startsWith(token));
      if (options.length === 1) {
        abbreviations.push({ initial: token, full: options[0] });
        leftUnused.delete(options[0]);
      }
    }
    const matchedTokens = matched.length + abbreviations.length;
    const sameName = left.length >= 2 && left.length === right.length && left.every(token => right.includes(token));
    return { sameName, matchedTokens, exactTokens: matched.length,
      abbreviatedTokens: abbreviations, coverage: matchedTokens / Math.max(left.length, right.length, 1) };
  }

  // ---------------------------------------------------------------------
  // Comparação de nomes orientada pelo PRIMEIRO NOME.
  //  - O primeiro nome tem de ser EXACTAMENTE igual (após normalização) para
  //    existir qualquer candidato: "Macrino ..." nunca é candidato de
  //    "Fabião ...", "Estevão ..." de "Lara ...", nem "Marta ..." de "Maria ...".
  //  - Partículas (de, da, do, dos, das, di, e) são ignoradas.
  //  - Um único erro de escrita num nome com 5+ letras, ou uma única
  //    abreviatura por inicial compatível, continua a ser a mesma pessoa.
  //  - Dois ou mais erros/abreviaturas, nomes a mais ou a menos, ou erro no
  //    primeiro nome → revisão manual.
  // ---------------------------------------------------------------------
  const PARTICLES = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'DI', 'DU', 'E']);

  function significantTokens(value) {
    return normalizeStudentName(value).split(' ').filter(token => token && !PARTICLES.has(token));
  }

  // Distância de edição (Levenshtein com transposição adjacente = 1).
  function editDistance(a, b) {
    const rows = a.length + 1, cols = b.length + 1;
    const d = Array.from({ length: rows }, () => new Array(cols).fill(0));
    for (let i = 0; i < rows; i += 1) d[i][0] = i;
    for (let j = 0; j < cols; j += 1) d[0][j] = j;
    for (let i = 1; i < rows; i += 1) {
      for (let j = 1; j < cols; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[a.length][b.length];
  }

  // 'exact' | 'initial' | 'typo' (erro de escrita seguro) | 'weak' (parecido,
  // mas só serve para revisão) | null (nomes diferentes).
  const relationCache = new Map();
  function tokenRelation(a, b) {
    if (!a || !b) return null;
    if (a === b) return 'exact';
    if ((a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b))) return 'initial';
    if (a.length === 1 || b.length === 1) return null;
    // Distância máxima admitida é 2: diferenças maiores de comprimento nunca servem.
    if (Math.abs(a.length - b.length) > 2) return null;
    const key = a < b ? a + '|' + b : b + '|' + a;
    if (relationCache.has(key)) return relationCache.get(key);
    const shortest = Math.min(a.length, b.length);
    const distance = editDistance(a, b);
    let relation = null;
    if (shortest >= 5 && distance <= 1) relation = 'typo';
    else if ((shortest >= 3 && distance === 1) || (shortest >= 8 && distance <= 2)) relation = 'weak';
    if (relationCache.size > 200000) relationCache.clear();
    relationCache.set(key, relation);
    return relation;
  }

  function alignTokens(left, right) {
    const usedRight = new Set();
    const pairs = [];
    const pass = kind => {
      left.forEach((a, i) => {
        if (pairs.some(pair => pair.i === i)) return;
        const options = right.map((b, j) => ({ b, j }))
          .filter(option => !usedRight.has(option.j) && tokenRelation(a, option.b) === kind);
        // Só se aceita aproximação/inicial quando identifica um único nome livre.
        if (kind === 'exact' ? options.length >= 1 : options.length === 1) {
          usedRight.add(options[0].j);
          pairs.push({ i, j: options[0].j, kind, left: a, right: options[0].b });
        }
      });
    };
    ['exact', 'initial', 'typo', 'weak'].forEach(pass);
    return pairs;
  }

  // kind: 'exact' (mesmos nomes, qualquer ordem), 'equivalent' (mesma pessoa
  // com uma única abreviatura/erro de escrita), 'review' (caso complexo) ou
  // 'different'.
  function compareNames(a, b) {
    return compareTokenLists(significantTokens(a), significantTokens(b));
  }

  function compareTokenLists(left, right) {
    const result = { kind: 'different', matchedTokens: 0, irregularities: [], coverage: 0 };
    if (left.length < 2 || right.length < 2) return result;
    const sortedLeft = [...left].sort().join(' '), sortedRight = [...right].sort().join(' ');
    if (sortedLeft === sortedRight) return { ...result, kind: 'exact', matchedTokens: left.length, coverage: 1 };

    if (left[0] !== right[0]) return result;
    const pairs = alignTokens(left.slice(1), right.slice(1));
    const matched = 1 + pairs.length;
    if (matched < 2) return result;

    const irregularities = pairs.filter(pair => pair.kind !== 'exact').map(pair => ({ kind: pair.kind, left: pair.left, right: pair.right }));
    const complete = left.length === right.length && pairs.length === left.length - 1;
    const safe = complete && irregularities.length <= 1
      && irregularities.every(item => item.kind === 'typo' || item.kind === 'initial');
    return {
      kind: safe ? 'equivalent' : 'review',
      matchedTokens: matched,
      irregularities,
      coverage: matched / Math.max(left.length, right.length)
    };
  }

  function evaluateAgainstPool(normalizedName, items) {
    const sourceTokens = significantTokens(normalizedName);
    const compared = (Array.isArray(items) ? items : []).map(item => ({ ...item,
      comparison: compareTokenLists(sourceTokens, item.tokens || significantTokens(item.name)) }));
    const withKind = kind => compared.filter(item => item.comparison.kind === kind);
    const toCandidate = (item, reason) => ({ student: item.student, score: item.comparison.kind === 'review' ? item.comparison.coverage : 1, reason, comparison: item.comparison });
    const exact = withKind('exact');
    if (exact.length === 1) return { decision: 'auto_link', reason: 'exact_unique_name', student: exact[0].student, candidates: [toCandidate(exact[0], 'exact_unique_name')] };
    if (exact.length > 1) return { decision: 'manual_review', reason: 'duplicate_exact_names', candidates: exact.map(item => toCandidate(item, 'duplicate_exact_names')) };
    const equivalent = withKind('equivalent');
    if (equivalent.length === 1) return { decision: 'auto_link', reason: 'equivalent_unique_name', student: equivalent[0].student, candidates: [toCandidate(equivalent[0], 'equivalent_unique_name')] };
    if (equivalent.length > 1) return { decision: 'manual_review', reason: 'ambiguous_equivalent_names', candidates: equivalent.map(item => toCandidate(item, 'ambiguous_equivalent_names')) };
    const review = withKind('review').map(item => toCandidate(item, 'at_least_two_name_tokens_match')).sort((x, y) => y.score - x.score);
    if (review.length) return { decision: 'manual_review', reason: 'at_least_two_name_tokens_match', candidates: review };
    return { decision: 'no_candidate', reason: 'fewer_than_two_name_tokens_match', candidates: [] };
  }

  function resolveIdentityDecision(historyMatch, currentMatch) {
    // Uma correspondência exacta, única e integral na lista actual tem
    // prioridade sobre candidatos históricos apenas parciais.
    if (currentMatch?.decision === 'auto_link') {
      return { action: 'auto_link_current', student: currentMatch.student };
    }
    // A lista actual é a fonte de verdade. Se o nome do Excel não existe
    // na escola actual, ignora-se a linha mesmo que exista uma identidade
    // histórica antiga; não se deve criar revisão para ex-alunos ausentes.
    if (currentMatch?.decision === 'no_candidate') {
      return { action: 'ignore', reason: 'no_match_in_current_roster' };
    }
    // Uma identidade exclusivamente histórica nunca basta para associar:
    // só se associa a um aluno actual existente.
    if (historyMatch?.decision === 'auto_link') {
      return { action: 'review', reason: 'historical_identity_only_not_allowed' };
    }

    if (currentMatch?.decision === 'unavailable') {
      return { action: 'review', reason: 'current_roster_unavailable' };
    }
    if (currentMatch?.decision === 'manual_review') {
      return { action: 'review', reason: 'ambiguous_current_roster_match' };
    }
    if (historyMatch?.decision === 'manual_review') {
      return { action: 'review' };
    }
    if (historyMatch?.decision === 'no_candidate' && !currentMatch) {
      return { action: 'ignore', reason: 'no_match_in_current_roster' };
    }
    return { action: 'continue' };
  }

  function mapImportReviewContext(parsedRows, storedRows, contextRows) {
    const sourceKey = row => String(row?.source_sheet ?? '') + '|' + String(row?.source_row ?? '');
    const storedBySource = new Map((Array.isArray(storedRows) ? storedRows : []).map(row => [sourceKey(row), row]));
    const contextById = new Map((Array.isArray(contextRows) ? contextRows : [])
      .filter(row => row?.row_id != null).map(row => [String(row.row_id), row]));
    return (Array.isArray(parsedRows) ? parsedRows : []).map(source => {
      const stored = storedBySource.get(sourceKey(source)) || null;
      const context = stored ? (contextById.get(String(stored.id)) || null) : null;
      return { source, stored, context };
    });
  }

  function similarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    let current;
    for (let i = 1; i <= a.length; i += 1) {
      current = [i];
      for (let j = 1; j <= b.length; j += 1) {
        current[j] = Math.min(current[j - 1] + 1, previous[j] + 1,
          previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
    }
    return 1 - current[b.length] / Math.max(a.length, b.length);
  }

  function evaluateMatch(source, existingStudents, options) {
    const name = normalizeStudentName(source?.name ?? source?.full_name);
    if (!name) return { decision: 'manual_review', reason: 'missing_source_name', candidates: [] };
    const normalized = (Array.isArray(existingStudents) ? existingStudents : [])
      .filter(Boolean)
      .map(student => ({ student, name: normalizeStudentName(student.name ?? student.full_name) }))
      .filter(item => item.name);
    return evaluateAgainstPool(name, normalized);
  }
  return Object.freeze({
    normalizeStudentName,
    significantTokens,
    tokenRelation,
    compareNames,
    evaluateAgainstPool,
    unwrapCurrentStudentRecord,
    normalizeProcessNumber,
    similarity,
    compareNameTokens,
    evaluateMatch,
    mapImportReviewContext,
    resolveIdentityDecision
  });
});
