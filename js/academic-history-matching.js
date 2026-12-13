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
    const process = normalizeProcessNumber(source?.process ?? source?.process_number);
    const name = normalizeStudentName(source?.name ?? source?.full_name);
    if (!name) {
      return { decision: 'manual_review', reason: 'missing_source_name', candidates: [] };
    }

    const normalized = (Array.isArray(existingStudents) ? existingStudents : [])
      .filter(Boolean)
      .map(student => ({
        student,
        process: normalizeProcessNumber(student.process ?? student.process_number),
        name: normalizeStudentName(student.name ?? student.full_name)
      }))
      .filter(item => item.name);

    const exactPair = normalized.filter(item =>
      process && item.process === process && item.name === name
    );
    if (exactPair.length === 1) {
      return {
        decision: 'auto_link',
        reason: 'exact_process_and_name',
        student: exactPair[0].student,
        candidates: [{ student: exactPair[0].student, score: 1, reason: 'exact_process_and_name' }]
      };
    }
    if (exactPair.length > 1) {
      return {
        decision: 'manual_review',
        reason: 'duplicate_exact_identities',
        candidates: exactPair.map(item => ({
          student: item.student, score: 1, reason: 'duplicate_exact_identity'
        }))
      };
    }

    const candidates = [];
    for (const item of normalized) {
      const sameProcess = Boolean(process && item.process && item.process === process);
      const sameName = item.name === name;
      const score = similarity(name, item.name);
      if (sameProcess) {
        candidates.push({
          student: item.student,
          score,
          reason: sameName ? 'same_process_and_name_duplicate' : 'same_process_name_mismatch'
        });
      } else if (sameName) {
        candidates.push({
          student: item.student,
          score: 1,
          reason: 'same_name_process_mismatch'
        });
      } else if (score >= threshold) {
        candidates.push({
          student: item.student,
          score,
          reason: 'similar_name_requires_review'
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length) {
      return {
        decision: 'manual_review',
        reason: 'candidate_requires_human_confirmation',
        candidates
      };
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
