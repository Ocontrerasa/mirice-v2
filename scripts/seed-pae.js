/**
 * MIRICE PAE JUNAEB 2027 — CARGA INICIAL IDEMPOTENTE (seed-pae)
 * Importa exclusivamente en las tablas pae_* de Supabase sin tocar ninguna
 * otra tabla de MiRice.
 *
 * Uso:
 *   node scripts/seed-pae.js
 * Requiere SUPABASE_URL y SUPABASE_SERVICE_KEY (en env o en .env / .env.local).
 */

const fs = require('fs');
const path = require('path');
const {
  deterministicUuid,
  normalizeText,
  mapOriginCourseTo2027,
  computeAllCourseRankings,
} = require('../api/_pae/calc');

function loadEnvFiles() {
  for (const name of ['.env.local', '.env']) {
    const p = path.join(__dirname, '..', name);
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[m[1]]) process.env[m[1]] = val;
    }
  }
}

async function supabaseUpsert(baseUrl, serviceKey, table, rows, onConflict) {
  if (!rows.length) return;
  const allKeys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const normalizedRows = rows.map((r) => {
    const obj = {};
    for (const k of allKeys) {
      obj[k] = r[k] !== undefined ? r[k] : null;
    }
    return obj;
  });
  const chunkSize = 150;
  for (let i = 0; i < normalizedRows.length; i += chunkSize) {
    const chunk = normalizedRows.slice(i, i + chunkSize);
    const url = `${baseUrl.replace(/\/+$/, '')}/rest/v1/${table}${onConflict ? '?on_conflict=' + encodeURIComponent(onConflict) : ''}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Error upsert en ${table} (${res.status}): ${txt}`);
    }
  }
}

async function main() {
  loadEnvFiles();
  const baseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (!baseUrl || !serviceKey) {
    console.error('Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY en variables de entorno o .env');
    process.exit(1);
  }

  const seedDir = path.join(__dirname, '..', 'pae-seed-data');
  const configJson = JSON.parse(fs.readFileSync(path.join(seedDir, 'configuracion_cupos_2027.json'), 'utf8'));
  const rankingJson = JSON.parse(fs.readFileSync(path.join(seedDir, 'ranking_meritocracia_2026.json'), 'utf8'));
  const lirmiJson = JSON.parse(fs.readFileSync(path.join(seedDir, 'lirmi_resumen_1b_4b_2026.json'), 'utf8'));
  const calJson = JSON.parse(fs.readFileSync(path.join(seedDir, 'calendario_dias_habiles_2026.json'), 'utf8'));

  const now = new Date().toISOString();

  // 1. pae_budget_config
  const p = configJson.presupuesto_2027;
  const c = configJson.parametros_corte_default;
  const budgetRow = {
    id: deterministicUuid('budget:2027'),
    year: 2027,
    total_quotas: p.cupos_totales_establecimiento,
    nt_reserve: p.reserva_nt1_nt2,
    first_grade_quotas: p.cupos_1b_2027_inicial,
    released_4m_2026: p.cupos_liberados_4m_2026,
    max_unjustified_2b_5b: c.tope_inasistencias_injustificadas_2b_5b,
    min_merit_index_6b_4m: c.indice_minimo_meritocracia_6b_4m,
    cutoff_rule: c.regla_corte,
    publish_mode: 'BORRADOR',
    updated_at: now,
    version: 1,
    source_env: 'REMOTE',
    sync_state: 'SYNCED',
  };
  await supabaseUpsert(baseUrl, serviceKey, 'pae_budget_config', [budgetRow], 'year');
  console.log('[seed-pae] pae_budget_config OK');

  // 2. pae_course_quotas
  const quotaRows = configJson.cursos_2027.map((q, idx) => ({
    id: deterministicUuid('quota:' + q.codigo),
    code: q.codigo,
    course_2027: q.curso_2027,
    origin_2026: q.origen_2026,
    criteria: q.criterio,
    initial_demand: q.demanda_inicial_ref,
    assigned_quota: q.cupo_asignado_inicial,
    applicants_in_base: q.postulantes_en_base,
    sort_order: idx + 1,
    updated_at: now,
    version: 1,
    source_env: 'REMOTE',
    sync_state: 'SYNCED',
  }));
  await supabaseUpsert(baseUrl, serviceKey, 'pae_course_quotas', quotaRows, 'code');
  console.log(`[seed-pae] pae_course_quotas OK (${quotaRows.length} cursos)`);

  // 3. Caso E resueltos indexados por RUN
  const casoEByRun = new Map();
  for (const ce of rankingJson.caso_e_resueltos || []) {
    const runKey = String(ce.run || '').trim().toUpperCase();
    if (!casoEByRun.has(runKey)) casoEByRun.set(runKey, []);
    casoEByRun.get(runKey).push({
      date: ce.date,
      lirmi_status: ce.lirmi_status,
      assigned: ce.assigned,
    });
  }

  // 4. Estudiantes (Meritocracia + Lirmi + Históricos)
  const studentRows = [];

  for (const st of rankingJson.activos_5b_3m || []) {
    const run = String(st.run || '').trim().toUpperCase();
    const mapped = mapOriginCourseTo2027(st.course);
    const key = `RUN:${run}`;
    studentRows.push({
      id: deterministicUuid(key),
      student_key: key,
      run,
      name: st.name,
      name_norm: normalizeText(st.name),
      origin_course_2026: st.course,
      target_course_2027: mapped.label,
      target_course_code: mapped.code,
      section_division: null,
      tramo: 'MERITOCRACIA_6B_4M',
      status: 'Activo',
      manual_entry: false,
      zero_absences_priority: false,
      habiles: st.habiles,
      almuerzos: st.almuerzos,
      caso_d: st.D,
      caso_a: st.A,
      caso_b: st.B,
      caso_c: st.C,
      caso_e_orig: st.E_orig,
      aprov: st.aprov,
      indice: st.indice,
      prioridad: st.prioridad,
      per_month: st.per_month || {},
      caso_e_resueltos: casoEByRun.get(run) || [],
      notes: st.notes || '',
      updated_at: now,
      version: 1,
      source_env: 'REMOTE',
      sync_state: 'SYNCED',
    });
  }

  for (const st of rankingJson.egresados_4m_2026 || []) {
    const run = String(st.run || '').trim().toUpperCase();
    const key = `EGR:${run}`;
    studentRows.push({
      id: deterministicUuid(key),
      student_key: key,
      run,
      name: st.name,
      name_norm: normalizeText(st.name),
      origin_course_2026: st.course,
      target_course_2027: 'Egresado 4º Medio 2026',
      target_course_code: 'EGRESADO_4M',
      tramo: 'EGRESADO_2026',
      status: 'Egresado',
      habiles: st.habiles,
      almuerzos: st.almuerzos,
      caso_d: st.D,
      caso_a: st.A,
      caso_b: st.B,
      caso_c: st.C,
      caso_e_orig: st.E_orig,
      aprov: st.aprov,
      indice: st.indice,
      prioridad: st.prioridad,
      per_month: st.per_month || {},
      caso_e_resueltos: casoEByRun.get(run) || [],
      notes: st.notes || '',
      updated_at: now,
      version: 1,
      source_env: 'REMOTE',
      sync_state: 'SYNCED',
    });
  }

  for (const st of rankingJson.retirados_excluidos || []) {
    const run = String(st.run || '').trim().toUpperCase();
    const key = `RET:${run}`;
    studentRows.push({
      id: deterministicUuid(key),
      student_key: key,
      run,
      name: st.name,
      name_norm: normalizeText(st.name),
      origin_course_2026: st.course,
      target_course_2027: 'Retirado 2026',
      target_course_code: 'RETIRADO',
      tramo: 'RETIRADO_2026',
      status: 'Retirado',
      habiles: st.habiles_en_nomina || 77,
      almuerzos: st.almuerzos_registrados || 0,
      notes: st.notes || '',
      updated_at: now,
      version: 1,
      source_env: 'REMOTE',
      sync_state: 'SYNCED',
    });
  }

  for (const st of rankingJson.no_beneficiarios || []) {
    const run = String(st.run || '').trim().toUpperCase();
    const key = `NOBEN:${run}`;
    studentRows.push({
      id: deterministicUuid(key),
      student_key: key,
      run,
      name: st.name,
      name_norm: normalizeText(st.name),
      origin_course_2026: st.course,
      target_course_2027: mapOriginCourseTo2027(st.course).label,
      target_course_code: mapOriginCourseTo2027(st.course).code,
      tramo: 'NO_BENEFICIARIO_2026',
      status: 'No Beneficiario',
      updated_at: now,
      version: 1,
      source_env: 'REMOTE',
      sync_state: 'SYNCED',
    });
  }

  for (const st of lirmiJson.estudiantes || []) {
    const mapped = mapOriginCourseTo2027(st.curso_origen_2026);
    const nameNorm = normalizeText(st.estudiante);
    const key = `LIRMI:${mapped.code}|${nameNorm}`;
    studentRows.push({
      id: deterministicUuid(key),
      student_key: key,
      run: null,
      name: st.estudiante,
      name_norm: nameNorm,
      origin_course_2026: st.curso_origen_2026,
      target_course_2027: st.curso_2027 || mapped.label,
      target_course_code: mapped.code,
      tramo: 'LIRMI_2B_5B',
      status: 'Activo',
      manual_entry: false,
      zero_absences_priority: false,
      inj_ano: st.inj_ano || 0,
      just_ano: st.just_ano || 0,
      tot_ano: st.tot_ano || 0,
      inj_s2: st.inj_s2 || 0,
      just_s2: st.just_s2 || 0,
      tot_s2: st.tot_s2 || 0,
      alerta_continuidad: !!st.alerta_continuidad,
      notes: st.observacion || '',
      updated_at: now,
      version: 1,
      source_env: 'REMOTE',
      sync_state: 'SYNCED',
    });
  }

  // 5. Calendario 77 días hábiles base
  const calRows = (calJson.dias_habiles_pae_2026 || []).map((iso) => ({
    id: deterministicUuid('cal:base:' + iso),
    event_kind: 'DIA_HABIL_BASE',
    event_type: 'HABIL',
    date_from: iso,
    date_to: iso,
    scope: 'GLOBAL',
    target_courses: [],
    rule: 'SOLO_REGISTRO',
    description: 'Día hábil base 2º Semestre 2026',
    updated_at: now,
    version: 1,
    source_env: 'REMOTE',
    sync_state: 'SYNCED',
  }));

  // Calcular selección inicial y rank_position antes de insertar
  const { evaluated, nonEligible } = computeAllCourseRankings({
    students: studentRows,
    quotas: quotaRows,
    config: budgetRow,
    anomalies: calRows,
    exceptions: [],
  });

  const finalStudents = [...evaluated, ...nonEligible].map((s) => {
    const clean = {
      id: s.id,
      student_key: s.student_key,
      run: s.run ?? null,
      name: s.name,
      name_norm: s.name_norm,
      origin_course_2026: s.origin_course_2026 ?? null,
      target_course_2027: s.target_course_2027 ?? null,
      target_course_code: s.target_course_code ?? null,
      section_division: s.section_division ?? null,
      tramo: s.tramo,
      status: s.status || 'Activo',
      manual_entry: !!s.manual_entry,
      zero_absences_priority: !!s.zero_absences_priority,
      inj_ano: s.inj_ano ?? 0,
      just_ano: s.just_ano ?? 0,
      tot_ano: s.tot_ano ?? 0,
      inj_s2: s.inj_s2 ?? 0,
      just_s2: s.just_s2 ?? 0,
      tot_s2: s.tot_s2 ?? 0,
      alerta_continuidad: !!s.alerta_continuidad,
      habiles: s.habiles ?? 77,
      almuerzos: s.almuerzos ?? 0,
      caso_d: s.caso_d ?? 0,
      caso_a: s.caso_a ?? 0,
      caso_b: s.caso_b ?? 0,
      caso_c: s.caso_c ?? 0,
      caso_e_orig: s.caso_e_orig ?? 0,
      aprov: s.aprov ?? 0,
      indice: s.indice ?? 0,
      prioridad: s.prioridad ?? null,
      per_month: s.per_month || {},
      caso_e_resueltos: s.caso_e_resueltos || [],
      notes: s.notes ?? '',
      selection_state: s.computed_selection,
      rank_position: s.computed_rank ?? null,
      updated_at: s.updated_at,
      version: s.version ?? 1,
      source_env: s.source_env || 'REMOTE',
      sync_state: s.sync_state || 'SYNCED',
    };
    return clean;
  });

  await supabaseUpsert(baseUrl, serviceKey, 'pae_students', finalStudents, 'student_key');
  console.log(`[seed-pae] pae_students OK (${finalStudents.length} registros)`);

  await supabaseUpsert(baseUrl, serviceKey, 'pae_calendar_anomalies', calRows, 'id');
  console.log(`[seed-pae] pae_calendar_anomalies OK (${calRows.length} días hábiles base)`);

  // Registrar en bitácora inicial
  await supabaseUpsert(
    baseUrl,
    serviceKey,
    'pae_audit_logs',
    [
      {
        id: deterministicUuid('audit:seed:initial'),
        actor_rut_hash: 'SYSTEM_SEED',
        actor_name: 'Script Seed Inicial PAE 2027',
        action: 'SEED_INICIAL_PAE',
        entity_type: 'pae_system',
        entity_id: '2027',
        details: {
          students_imported: finalStudents.length,
          quotas_imported: quotaRows.length,
          working_days_imported: calRows.length,
        },
        created_at: now,
        updated_at: now,
        version: 1,
        source_env: 'REMOTE',
        sync_state: 'SYNCED',
      },
    ],
    'id'
  );

  console.log('[seed-pae] Carga inicial completada sin errores.');
}

main().catch((err) => {
  console.error('[seed-pae] Error:', err);
  process.exit(1);
});
