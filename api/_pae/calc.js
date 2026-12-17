/**
 * MIRICE PAE JUNAEB 2027 — MOTOR DE CÁLCULO, FÓRMULAS Y RANKING
 * Módulo interno compartido entre /api/pae y scripts/seed-pae.js.
 * Sin dependencias externas.
 */

const crypto = require('crypto');

/**
 * Genera un UUID v4-formato determinístico a partir de una clave única.
 * Garantiza idempotencia en seeds y sincronización Local <-> Remoto.
 */
function deterministicUuid(key) {
  const hash = crypto.createHash('sha256').update('MIRICE_PAE_2027|' + String(key)).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Mapeo exacto de promoción 2026 -> 2027 según reglas JUNAEB 2027.
 */
function mapOriginCourseTo2027(originCourse) {
  const n = normalizeText(originCourse);
  if (n.includes('1') && n.includes('BASICO')) return { code: '2B', label: '2º Básico 2027' };
  if (n.includes('2') && n.includes('BASICO')) return { code: '3B', label: '3º Básico 2027' };
  if (n.includes('3') && n.includes('BASICO')) return { code: '4B', label: '4º Básico 2027' };
  if (n.includes('4') && n.includes('BASICO')) return { code: '5B', label: '5º Básico 2027' };
  if (n.includes('5') && n.includes('BASICO')) return { code: '6B', label: '6º Básico 2027' };
  if (n.includes('6') && n.includes('BASICO')) return { code: '7B', label: '7º Básico 2027' };
  if (n.includes('7') && n.includes('BASICO')) return { code: '8B', label: '8º Básico 2027' };
  if (n.includes('8') && n.includes('BASICO')) return { code: '1M', label: '1º Medio A y B 2027' };
  if (n.includes('1') && n.includes('MEDIO') && n.includes('A')) return { code: '2MA', label: '2º Medio A 2027' };
  if (n.includes('1') && n.includes('MEDIO') && n.includes('B')) return { code: '2MB', label: '2º Medio B 2027' };
  if (n.includes('2') && n.includes('MEDIO')) return { code: '3MA', label: '3º Medio A 2027' };
  if (n.includes('3') && n.includes('MEDIO')) return { code: '4MA', label: '4º Medio 2027' };
  if (n.includes('4') && n.includes('MEDIO')) return { code: 'EGRESADO_4M', label: 'Egresado 4º Medio 2026' };
  return { code: 'OTRO', label: originCourse || 'Sin curso' };
}

/**
 * Fórmulas exactas verificadas para 6º Básico a 4º Medio 2027:
 *   Denominador Efectivo = max(1, Días Hábiles Efectivos - Caso A)
 *   % Aprovechamiento Real = min(1.0, Caso D / Denominador Efectivo)
 *   Índice de Meritocracia = max(0.0, (% Aprovechamiento Real * 100) - (Caso C * 2.0) - (Caso B * 0.5))
 */
function calculateMeritMetrics(student, effectiveHabilesOverride, effectiveCasoCOverride) {
  const habiles = Math.max(1, Number(effectiveHabilesOverride != null ? effectiveHabilesOverride : student.habiles) || 77);
  const casoD = Math.max(0, Number(student.caso_d) || 0);
  const casoA = Math.max(0, Number(student.caso_a) || 0);
  const casoB = Math.max(0, Number(student.caso_b) || 0);
  const casoC = Math.max(0, Number(effectiveCasoCOverride != null ? effectiveCasoCOverride : student.caso_c) || 0);

  const denomEfectivo = Math.max(1, habiles - casoA);
  const aprov = Math.min(1.0, casoD / denomEfectivo);
  const indice = Math.max(0.0, aprov * 100 - casoC * 2.0 - casoB * 0.5);

  let prioridad = 'Revisar Cupo';
  if (indice >= 80.0) prioridad = 'Prioridad Alta';
  else if (indice >= 50.0) prioridad = 'Prioridad Media';

  return {
    habiles_efectivos: habiles,
    denom_efectivo: denomEfectivo,
    aprov: Number(aprov.toFixed(6)),
    indice: Number(indice.toFixed(2)),
    prioridad,
    caso_c_efectivo: casoC,
  };
}

/**
 * Evalúa si una anomalía / bloqueo de calendario aplica a un curso dado.
 */
function anomalyAppliesToCourse(anomaly, courseCode) {
  if (!anomaly || anomaly.deleted_at || anomaly.event_kind === 'DIA_HABIL_BASE') return false;
  if (anomaly.scope === 'GLOBAL') return true;
  const targets = Array.isArray(anomaly.target_courses) ? anomaly.target_courses : [];
  if (anomaly.scope === 'NIVEL') {
    if (targets.includes('BASICA') && ['1B', '2B', '3B', '4B', '5B', '6B', '7B', '8B'].includes(courseCode)) return true;
    if (targets.includes('MEDIA') && ['1M', '2MA', '2MB', '3MA', '4MA'].includes(courseCode)) return true;
  }
  return targets.includes(courseCode);
}

/**
 * Cuenta cuántos días hábiles del periodo base cubre una anomalía (excluyendo duplicados).
 */
function countAffectedDays(anomalies, baseWorkingDates, courseCode, ruleFilter) {
  const baseSet = new Set(baseWorkingDates);
  const matchedDates = new Set();
  for (const a of anomalies) {
    if (a.rule !== ruleFilter) continue;
    if (!anomalyAppliesToCourse(a, courseCode)) continue;
    const from = new Date(a.date_from + 'T00:00:00Z');
    const to = new Date(a.date_to + 'T00:00:00Z');
    for (let d = new Date(from); d <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      if (baseSet.size === 0 || baseSet.has(iso)) {
        matchedDates.add(iso);
      }
    }
  }
  return matchedDates.size;
}

/**
 * Calcula el ranking y selección por curso aplicando:
 * - Cupos por curso (pae_course_quotas)
 * - Parámetros globales (tope_inasistencias_injustificadas_2b_5b, indice_minimo_meritocracia_6b_4m)
 * - Excepciones manuales activas (EXCEPCION_DIRECTIVA, LISTA_ESPERA)
 * - Cuadre automático por anomalías de calendario
 */
function computeAllCourseRankings({ students, quotas, config, anomalies, exceptions }) {
  const activeAnomalies = (anomalies || []).filter((a) => !a.deleted_at);
  const baseWorkingDates = activeAnomalies
    .filter((a) => a.event_kind === 'DIA_HABIL_BASE')
    .map((a) => String(a.date_from).slice(0, 10));

  const activeExceptionsByStudent = new Map();
  for (const ex of (exceptions || [])) {
    if (!ex.deleted_at && ex.active) {
      activeExceptionsByStudent.set(ex.student_id, ex);
    }
  }

  const maxUnjust = Number(config?.max_unjustified_2b_5b ?? 999);
  const minMerit = Number(config?.min_merit_index_6b_4m ?? 0);

  const quotaMap = new Map();
  for (const q of (quotas || [])) {
    if (!q.deleted_at) quotaMap.set(q.code, q);
  }

  const byCourse = new Map();
  const nonEligible = [];

  for (const s of (students || [])) {
    if (s.deleted_at) continue;
    if (s.status !== 'Activo' || ['EGRESADO_2026', 'RETIRADO_2026', 'NO_BENEFICIARIO_2026'].includes(s.tramo)) {
      nonEligible.push({
        ...s,
        computed_selection: s.tramo === 'NO_BENEFICIARIO_2026' ? 'NO_BENEFICIARIO' : 'HISTORICO',
        computed_rank: null,
      });
      continue;
    }

    const code = s.target_course_code || 'OTRO';
    if (!byCourse.has(code)) byCourse.set(code, []);

    if (s.tramo === 'MERITOCRACIA_6B_4M') {
      const excludedDays = countAffectedDays(activeAnomalies, baseWorkingDates, code, 'EXCLUIR_DENOMINADOR');
      const annulledCasoCDays = countAffectedDays(activeAnomalies, baseWorkingDates, code, 'ANULAR_PENALIZACION_CASO_C');
      const effectiveHabiles = Math.max(1, (Number(s.habiles) || 77) - excludedDays);
      // Descuento proporcional conservador de Caso C por días con anomalía ANULAR_PENALIZACION_CASO_C
      const effectiveCasoC = Math.max(0, (Number(s.caso_c) || 0) - annulledCasoCDays);
      const metrics = calculateMeritMetrics(s, effectiveHabiles, effectiveCasoC);

      byCourse.get(code).push({
        ...s,
        effective_habiles: metrics.habiles_efectivos,
        effective_aprov: metrics.aprov,
        effective_indice: metrics.indice,
        effective_prioridad: metrics.prioridad,
        effective_caso_c: metrics.caso_c_efectivo,
        excluded_days: excludedDays,
        annulled_caso_c_days: annulledCasoCDays,
      });
    } else {
      byCourse.get(code).push({
        ...s,
        effective_habiles: s.habiles,
        effective_aprov: Number(s.aprov || 0),
        effective_indice: Number(s.indice || 0),
        effective_prioridad: s.prioridad || (s.zero_absences_priority ? 'Prioridad #1 (0 Faltas)' : 'Lirmi'),
        effective_caso_c: s.caso_c,
      });
    }
  }

  const evaluated = [];
  for (const [code, list] of byCourse.entries()) {
    const quotaObj = quotaMap.get(code);
    const quota = quotaObj ? Number(quotaObj.assigned_quota || 0) : 0;

    list.sort((a, b) => {
      const exA = activeExceptionsByStudent.get(a.id);
      const exB = activeExceptionsByStudent.get(b.id);
      const forceWaitA = exA && exA.resolution_type === 'LISTA_ESPERA';
      const forceWaitB = exB && exB.resolution_type === 'LISTA_ESPERA';
      if (forceWaitA !== forceWaitB) return forceWaitA ? 1 : -1;

      const forceInA = exA && (exA.resolution_type === 'EXCEPCION_DIRECTIVA' || exA.resolution_type === 'REEMPLAZAR_CORTE');
      const forceInB = exB && (exB.resolution_type === 'EXCEPCION_DIRECTIVA' || exB.resolution_type === 'REEMPLAZAR_CORTE');
      if (forceInA !== forceInB) return forceInA ? -1 : 1;

      if (a.tramo === 'LIRMI_2B_5B') {
        if (!!a.zero_absences_priority !== !!b.zero_absences_priority) {
          return a.zero_absences_priority ? -1 : 1;
        }
        if (a.inj_ano !== b.inj_ano) return a.inj_ano - b.inj_ano;
        if (a.tot_ano !== b.tot_ano) return a.tot_ano - b.tot_ano;
        if (a.inj_s2 !== b.inj_s2) return a.inj_s2 - b.inj_s2;
        return String(a.name_norm).localeCompare(String(b.name_norm), 'es');
      }

      if (a.tramo === 'MERITOCRACIA_6B_4M') {
        if (b.effective_indice !== a.effective_indice) return b.effective_indice - a.effective_indice;
        if (b.effective_aprov !== a.effective_aprov) return b.effective_aprov - a.effective_aprov;
        return String(a.name_norm).localeCompare(String(b.name_norm), 'es');
      }

      return String(a.name_norm).localeCompare(String(b.name_norm), 'es');
    });

    let selectedCount = 0;
    let waitCount = 0;

    list.forEach((st, idx) => {
      const rank = idx + 1;
      const ex = activeExceptionsByStudent.get(st.id);
      const forcedWait = ex && ex.resolution_type === 'LISTA_ESPERA';
      const forcedIn = ex && (ex.resolution_type === 'EXCEPCION_DIRECTIVA' || ex.resolution_type === 'REEMPLAZAR_CORTE');

      let meetsGlobalThreshold = true;
      if (!forcedIn) {
        if (st.tramo === 'LIRMI_2B_5B' && st.inj_ano > maxUnjust) meetsGlobalThreshold = false;
        if (st.tramo === 'MERITOCRACIA_6B_4M' && st.effective_indice < minMerit) meetsGlobalThreshold = false;
      }

      let selectionState = 'LISTA_ESPERA';
      if (!forcedWait && (forcedIn || (selectedCount < quota && meetsGlobalThreshold))) {
        selectionState = 'SELECCIONADO';
        selectedCount++;
      } else {
        waitCount++;
      }

      evaluated.push({
        ...st,
        computed_rank: rank,
        computed_wait_rank: selectionState === 'LISTA_ESPERA' ? waitCount : null,
        computed_selection: selectionState,
        active_exception: ex || null,
      });
    });
  }

  return {
    evaluated,
    nonEligible,
  };
}

module.exports = {
  deterministicUuid,
  normalizeText,
  mapOriginCourseTo2027,
  calculateMeritMetrics,
  anomalyAppliesToCourse,
  countAffectedDays,
  computeAllCourseRankings,
};
