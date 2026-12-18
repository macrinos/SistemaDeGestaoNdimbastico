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
    if (historyMatch?.decision === 'auto_link') {
      return { action: 'auto_link_history', student: historyMatch.student };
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

  function normalizeIdentityDate(value) {
    const raw = String(value ?? '').trim();
    let match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return match[1] + '-' + match[2] + '-' + match[3];
    match = raw.match(/^(\d{1,2})[\/. -](\d{1,2})[\/. -](\d{4})$/);
    return match ? match[3] + '-' + match[2].padStart(2, '0') + '-' + match[1].padStart(2, '0') : '';
  }

  function identityConflict(source, candidate) {
    const sourceProcess = normalizeProcessNumber(source?.process_number ?? source?.processNumber ?? source?.processo);
    const candidateProcess = normalizeProcessNumber(candidate?.process_number ?? candidate?.processNumber ?? candidate?.processo);
    if (sourceProcess && candidateProcess && sourceProcess !== candidateProcess) return 'process_number_conflict';
    const sourceEnrollment = normalizeProcessNumber(source?.enrollment_number ?? source?.enrollmentNumber ?? source?.matricula);
    const candidateEnrollment = normalizeProcessNumber(candidate?.enrollment_number ?? candidate?.enrollmentNumber ?? candidate?.matricula);
    if (sourceEnrollment && candidateEnrollment && sourceEnrollment !== candidateEnrollment) return 'enrollment_number_conflict';
    const sourceBirth = normalizeIdentityDate(source?.birth_date ?? source?.birthDate ?? source?.dnasc);
    const candidateBirth = normalizeIdentityDate(candidate?.birth_date ?? candidate?.birthDate ?? candidate?.dnasc);
    if (sourceBirth && candidateBirth && sourceBirth !== candidateBirth) return 'birth_date_conflict';
    const normalizeSex = value => {
      const sex = String(value ?? '').trim().toLocaleLowerCase('pt-PT');
      if (/^(f|fem|feminino)$/.test(sex)) return 'F';
      if (/^(m|masc|masculino)$/.test(sex)) return 'M';
      return '';
    };
    const sourceSex = normalizeSex(source?.sex ?? source?.sexo);
    const candidateSex = normalizeSex(candidate?.sex ?? candidate?.sexo);
    if (sourceSex && candidateSex && sourceSex !== candidateSex) return 'sex_conflict';
    return '';
  }

  function evaluateMatch(source, existingStudents, options) {
    const name = normalizeStudentName(source?.name ?? source?.full_name);
    if (!name) return { decision: 'manual_review', reason: 'missing_source_name', candidates: [] };
    const normalized = (Array.isArray(existingStudents) ? existingStudents : [])
      .filter(Boolean)
      .map(student => ({ student, name: normalizeStudentName(student.name ?? student.full_name) }))
      .filter(item => item.name);
    const sourceEnrollment=normalizeProcessNumber(source?.enrollment_number??source?.enrollmentNumber??source?.matricula);
    if(sourceEnrollment){
      const exactEnrollments=normalized.filter(item=>
        normalizeProcessNumber(item.student.enrollment_number??item.student.enrollmentNumber??item.student.matricula)===sourceEnrollment);
      if(exactEnrollments.length===1){
        const conflict=identityConflict(source,exactEnrollments[0].student);
        if(conflict)return {decision:'manual_review',reason:conflict,
          candidates:[{student:exactEnrollments[0].student,score:1,reason:conflict}]};
        return {decision:'auto_link',reason:'exact_enrollment_number',
          student:exactEnrollments[0].student,candidates:[{student:exactEnrollments[0].student,score:1,reason:'exact_enrollment_number'}]};
      }
      if(exactEnrollments.length>1)return {decision:'manual_review',reason:'duplicate_enrollment_numbers',
        candidates:exactEnrollments.map(item=>({student:item.student,score:1,reason:'duplicate_enrollment_numbers'}))};
    }
    const exactNames = normalized.filter(item => compareNameTokens(name, item.name).sameName);
    if (exactNames.length === 1) {
      const conflict = identityConflict(source, exactNames[0].student);
      if (conflict) return { decision: 'manual_review', reason: conflict,
        candidates: [{ student: exactNames[0].student, score: 1, reason: conflict }] };
      return { decision: 'auto_link', reason: 'exact_unique_name',
        student: exactNames[0].student, candidates: [{ student: exactNames[0].student, score: 1, reason: 'exact_unique_name' }] };
    }
    if (exactNames.length > 1) return { decision: 'manual_review', reason: 'duplicate_exact_names',
      candidates: exactNames.map(item => ({ student: item.student, score: 1, reason: 'duplicate_exact_names' })) };
    const candidates = normalized.map(item => ({ ...item, comparison: compareNameTokens(name, item.name) }))
      .filter(item => item.comparison.matchedTokens >= 2)
      .map(item => ({ student: item.student, score: item.comparison.coverage,
        reason: identityConflict(source, item.student) || 'at_least_two_name_tokens_match', comparison: item.comparison }))
      .sort((a, b) => b.score - a.score);
    if (candidates.length) return { decision: 'manual_review', reason: 'at_least_two_name_tokens_match', candidates };
    return { decision: 'no_candidate', reason: 'fewer_than_two_name_tokens_match', candidates: [] };
  }
  return Object.freeze({
    normalizeStudentName,
    unwrapCurrentStudentRecord,
    normalizeProcessNumber,
    similarity,
    compareNameTokens,
    evaluateMatch,
    mapImportReviewContext,
    resolveIdentityDecision
  });
});
