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
  function normalizeProcessNumber(value) {
    return String(value ?? '')
      .normalize('NFKC')
      .trim()
      .toLocaleUpperCase('pt-PT')
      .replace(/\s+/g, '');
  }

  function similarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    let current;
    for (let i = 1; i <= a.length; i += 1) {
      current = [i];
      for (let j = 1; j <= b.length; j += 1) {
        current[j] = Math.min(
          current[j - 1] + 1,
          previous[j] + 1,
          previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
    }
    return 1 - current[b.length] / Math.max(a.length, b.length);
  }

  function evaluateMatch(source, existingStudents, options) {
    const threshold = Number.isFinite(options?.similarityThreshold)
      ? Math.min(1, Math.max(0, options.similarityThreshold))
      : 0.82;
    const name = normalizeStudentName(source?.name ?? source?.full_name);
    if (!name) {
      return { decision: 'manual_review', reason: 'missing_source_name', candidates: [] };
    }

    const sourceProcess = normalizeProcessNumber(source?.process_number ?? source?.source_process_number);
    const normalized = (Array.isArray(existingStudents) ? existingStudents : [])
      .filter(Boolean)
      .map(student => ({
        student,
        name: normalizeStudentName(student.name ?? student.full_name),
        process: normalizeProcessNumber(student.process_number ?? student.process ?? student.processo)
      }))
      .filter(item => item.name);

    const exactNames = normalized.filter(item => item.name === name);
    if (sourceProcess) {
      const exactPairs = normalized.filter(item => item.name === name && item.process === sourceProcess);
      if (exactPairs.length === 1) {
        return {
          decision: 'auto_link',
          reason: 'exact_name_and_process',
          student: exactPairs[0].student,
          candidates: [{ student: exactPairs[0].student, score: 1, reason: 'exact_name_and_process' }]
        };
      }
      if (exactPairs.length > 1) {
        return {
          decision: 'manual_review',
          reason: 'duplicate_exact_name_and_process',
          candidates: exactPairs.map(item => ({ student: item.student, score: 1, reason: 'duplicate_exact_name_and_process' }))
        };
      }
      const processMatches = normalized.filter(item => item.process === sourceProcess);
      if (processMatches.length) {
        return {
          decision: 'manual_review',
          reason: 'process_match_name_mismatch',
          candidates: processMatches.map(item => ({ student: item.student, score: similarity(name, item.name), reason: 'process_match_name_mismatch' }))
        };
      }
      if (exactNames.length) {
        return {
          decision: 'manual_review',
          reason: 'name_match_process_mismatch_or_missing',
          candidates: exactNames.map(item => ({ student: item.student, score: 1, reason: item.process ? 'name_match_process_mismatch' : 'candidate_process_missing' }))
        };
      }
    } else {
      if (exactNames.length === 1) {
        return {
          decision: 'auto_link',
          reason: 'exact_unique_name',
          student: exactNames[0].student,
          candidates: [{ student: exactNames[0].student, score: 1, reason: 'exact_unique_name' }]
        };
      }
      if (exactNames.length > 1) {
        return {
          decision: 'manual_review',
          reason: 'duplicate_exact_names',
          candidates: exactNames.map(item => ({ student: item.student, score: 1, reason: 'duplicate_exact_name' }))
        };
      }
    }

    const candidates = normalized
      .map(item => ({ ...item, score: similarity(name, item.name) }))
      .filter(item => item.score >= threshold)
      .map(item => ({
        student: item.student,
        score: item.score,
        reason: 'similar_name_requires_review'
      }))
      .sort((a, b) => b.score - a.score);

    if (candidates.length) {
      return { decision: 'manual_review', reason: 'candidate_requires_human_confirmation', candidates };
    }
    return {
      decision: 'no_candidate',
      reason: 'no_safe_match_found_new_identity_requires_review',
      candidates: []
    };
  }

  return Object.freeze({
    normalizeStudentName,
    normalizeProcessNumber,
    similarity,
    evaluateMatch
  });
});
