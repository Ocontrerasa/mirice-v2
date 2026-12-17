/**
 * MIRICE PAE JUNAEB 2027 — ROUTER API CONSOLIDADO (/api/pae/*)
 * Consolidado en un único entrypoint Serverless para respetar la cuota de
 * funciones de Vercel y mantener 100% aislado el módulo PAE.
 */

const { db, cuerpoDe, normalizarRut, rutValido } = require('./_comun');
const { deterministicUuid, normalizeText, computeAllCourseRankings } = require('./_pae/calc');
const { requirePaeRole, requireMiRiceAdmin, logPaeAudit } = require('./_pae/auth');
const { handleSync } = require('./_pae/sync');

const VALID_PAE_ROLES = ['SIN_ACCESO', 'CONSULTA_INSPECTORIA', 'DIRECCION_UTP', 'ADMIN_PAE'];

function getRoute(req) {
  if (req.query && req.query.ruta) {
    return String(req.query.ruta).replace(/^\/+|\/+$/g, '');
  }
  const urlPath = String(req.url || '').split('?')[0];
  return urlPath.replace(/^\/api\/pae\/?/, '').replace(/^\/+|\/+$/g, '');
}

async function fetchCoreState() {
  const [configs, quotas, students, anomalies, exceptions] = await Promise.all([
    db('pae_budget_config?deleted_at=is.null&order=year.desc&limit=1'),
    db('pae_course_quotas?deleted_at=is.null&order=sort_order.asc'),
    db('pae_students?deleted_at=is.null&limit=2000'),
    db('pae_calendar_anomalies?deleted_at=is.null&order=date_from.asc&limit=1000'),
    db('pae_manual_exceptions?deleted_at=is.null&active=eq.true'),
  ]);
  const config = configs?.[0] || {
    year: 2027,
    total_quotas: 284,
    nt_reserve: 40,
    first_grade_quotas: 34,
    released_4m_2026: 11,
    max_unjustified_2b_5b: 999,
    min_merit_index_6b_4m: 0,
    publish_mode: 'BORRADOR',
  };
  return {
    config,
    quotas: quotas || [],
    students: students || [],
    anomalies: anomalies || [],
    exceptions: exceptions || [],
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const route = getRoute(req);

  try {
    // 1. Verificación de identidad y permiso PAE
    if (route === 'me' && req.method === 'GET') {
      const auth = await requirePaeRole(req, 'CONSULTA_INSPECTORIA');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error, pae_role: auth.pae_role || 'SIN_ACCESO' });
      return res.status(200).json({
        estado: 'ok',
        nombre: auth.persona.nombre,
        cargo: auth.persona.cargo || '',
        pae_role: auth.pae_role,
      });
    }

    // 2. Gestión de permisos PAE desde Ventana Admin de MiRice
    if (route === 'permisos') {
      const adminAuth = await requireMiRiceAdmin(req);
      if (!adminAuth.ok) return res.status(adminAuth.status).json({ error: adminAuth.error });

      if (req.method === 'GET') {
        const [funcionarios, perms] = await Promise.all([
          db('personas?rol=eq.funcionario&order=nombre.asc&select=id,rut_hash,nombre,cargo,departamento,activo,panel_admin'),
          db('pae_user_permissions?deleted_at=is.null&select=persona_id,rut_hash,pae_role,updated_at'),
        ]);
        const permByRutHash = new Map((perms || []).map((p) => [p.rut_hash, p]));
        const list = (funcionarios || []).map((f) => {
          const p = permByRutHash.get(f.rut_hash);
          return {
            persona_id: f.id,
            nombre: f.nombre,
            cargo: f.cargo || '',
            departamento: f.departamento || '',
            activo: f.activo,
            panel_admin: f.panel_admin,
            pae_role: p ? p.pae_role : 'SIN_ACCESO',
            updated_at: p ? p.updated_at : null,
          };
        });
        return res.status(200).json({ estado: 'ok', funcionarios: list });
      }

      if (req.method === 'POST') {
        const body = cuerpoDe(req);
        if (!body) return res.status(400).json({ error: 'json_invalido' });
        const personaId = String(body.persona_id || '').trim();
        const newRole = String(body.pae_role || '').trim();
        if (!personaId || !VALID_PAE_ROLES.includes(newRole)) {
          return res.status(400).json({ error: 'datos_invalidos' });
        }

        const targetRows = await db(
          'personas?id=eq.' + encodeURIComponent(personaId) + '&rol=eq.funcionario&select=id,rut_hash,nombre&limit=1'
        );
        const target = Array.isArray(targetRows) && targetRows[0] ? targetRows[0] : null;
        if (!target) return res.status(404).json({ error: 'funcionario_no_encontrado' });

        const prevRows = await db(
          'pae_user_permissions?rut_hash=eq.' + encodeURIComponent(target.rut_hash) + '&select=id,pae_role,version&limit=1'
        );
        const prev = Array.isArray(prevRows) && prevRows[0] ? prevRows[0] : null;
        const oldRole = prev ? prev.pae_role : 'SIN_ACCESO';
        const now = new Date().toISOString();

        await db('pae_user_permissions?on_conflict=rut_hash', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: {
            id: prev ? prev.id : deterministicUuid('perm:' + target.rut_hash),
            persona_id: target.id,
            rut_hash: target.rut_hash,
            pae_role: newRole,
            granted_by_rut_hash: adminAuth.persona.rut_hash,
            updated_at: now,
            version: prev ? Number(prev.version || 1) + 1 : 1,
            source_env: 'REMOTE',
            deleted_at: null,
            sync_state: 'SYNCED',
          },
        });

        await logPaeAudit({
          actorRutHash: adminAuth.persona.rut_hash,
          actorName: adminAuth.persona.nombre,
          action: 'CAMBIO_PERMISO_PAE',
          entityType: 'pae_user_permissions',
          entityId: target.id,
          details: {
            usuario_afectado: target.nombre,
            rol_anterior: oldRole,
            rol_nuevo: newRole,
          },
        });

        return res.status(200).json({ estado: 'ok', persona_id: target.id, rol_anterior: oldRole, rol_nuevo: newRole });
      }
    }

    // 3. Sincronización Local <-> Remoto (exclusivo ADMIN_PAE)
    if (route.startsWith('sync/')) {
      const auth = await requirePaeRole(req, 'ADMIN_PAE');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
      return await handleSync(req, res, route.slice('sync/'.length), auth);
    }

    // 4. Dashboard completo (CONSULTA_INSPECTORIA+)
    if (route === 'dashboard' && req.method === 'GET') {
      const auth = await requirePaeRole(req, 'CONSULTA_INSPECTORIA');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const state = await fetchCoreState();
      const { evaluated, nonEligible } = computeAllCourseRankings(state);

      const bolsa = Number(state.config.total_quotas) - Number(state.config.nt_reserve);
      const totalAssigned = state.quotas.reduce((acc, q) => acc + Number(q.assigned_quota || 0), 0);
      const statusColor = totalAssigned === bolsa ? 'VERDE' : totalAssigned < bolsa ? 'AMBAR' : 'ROJO';

      return res.status(200).json({
        estado: 'ok',
        pae_role: auth.pae_role,
        usuario: { nombre: auth.persona.nombre, cargo: auth.persona.cargo || '' },
        config: state.config,
        balance: {
          total_establecimiento: Number(state.config.total_quotas),
          reserva_nt: Number(state.config.nt_reserve),
          bolsa_distribuible: bolsa,
          asignado_actual: totalAssigned,
          diferencia: bolsa - totalAssigned,
          semaforo: statusColor,
        },
        quotas: state.quotas,
        students: evaluated,
        historical: nonEligible,
        anomalies: state.anomalies,
        exceptions: state.exceptions,
      });
    }

    // 5. Actualizar configuración presupuestaria / parámetros / publicación (ADMIN_PAE)
    if (route === 'config' && req.method === 'PATCH') {
      const auth = await requirePaeRole(req, 'ADMIN_PAE');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const body = cuerpoDe(req);
      if (!body) return res.status(400).json({ error: 'json_invalido' });

      const state = await fetchCoreState();
      const nextTotal = body.total_quotas != null ? Math.max(0, Number(body.total_quotas)) : Number(state.config.total_quotas);
      const nextNt = body.nt_reserve != null ? Math.max(0, Number(body.nt_reserve)) : Number(state.config.nt_reserve);
      const nextFirst = body.first_grade_quotas != null ? Math.max(0, Number(body.first_grade_quotas)) : Number(state.config.first_grade_quotas);
      const nextMode = body.publish_mode || state.config.publish_mode;

      const bolsa = nextTotal - nextNt;
      const sumQuotas = state.quotas.reduce(
        (acc, q) => acc + (q.code === '1B' && body.first_grade_quotas != null ? nextFirst : Number(q.assigned_quota || 0)),
        0
      );

      if (nextMode === 'OFICIAL' && sumQuotas > bolsa) {
        return res.status(422).json({
          error: 'excede_techo_oficial',
          texto: `No se puede publicar Nómina Oficial: asignados (${sumQuotas}) supera el techo distribuible (${bolsa}).`,
        });
      }

      const now = new Date().toISOString();
      const patch = {
        total_quotas: nextTotal,
        nt_reserve: nextNt,
        first_grade_quotas: nextFirst,
        max_unjustified_2b_5b:
          body.max_unjustified_2b_5b != null ? Number(body.max_unjustified_2b_5b) : Number(state.config.max_unjustified_2b_5b),
        min_merit_index_6b_4m:
          body.min_merit_index_6b_4m != null ? Number(body.min_merit_index_6b_4m) : Number(state.config.min_merit_index_6b_4m),
        publish_mode: nextMode,
        published_at: nextMode === 'OFICIAL' ? now : state.config.published_at,
        updated_at: now,
        version: Number(state.config.version || 1) + 1,
      };

      await db('pae_budget_config?year=eq.2027', {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: patch,
      });

      if (body.first_grade_quotas != null) {
        await db('pae_course_quotas?code=eq.1B', {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: { assigned_quota: nextFirst, updated_at: now },
        });
      }

      await logPaeAudit({
        actorRutHash: auth.persona.rut_hash,
        actorName: auth.persona.nombre,
        action: nextMode === 'OFICIAL' && state.config.publish_mode !== 'OFICIAL' ? 'PUBLICACION_OFICIAL_PAE' : 'ACTUALIZACION_CONFIG_PAE',
        entityType: 'pae_budget_config',
        entityId: '2027',
        details: patch,
      });

      return res.status(200).json({ estado: 'ok', config: patch });
    }

    // 6. Actualizar cupos por curso y asistente de rebalanceo automático (ADMIN_PAE)
    if (route === 'quotas' && req.method === 'PATCH') {
      const auth = await requirePaeRole(req, 'ADMIN_PAE');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const body = cuerpoDe(req);
      if (!body) return res.status(400).json({ error: 'json_invalido' });

      const state = await fetchCoreState();
      const now = new Date().toISOString();

      if (body.rebalance_strategy) {
        const bolsa = Number(state.config.total_quotas) - Number(state.config.nt_reserve);
        const firstQuota = Number(
          body.first_grade_quotas != null
            ? body.first_grade_quotas
            : state.quotas.find((q) => q.code === '1B')?.assigned_quota || state.config.first_grade_quotas
        );
        const target2b4m = Math.max(0, bolsa - firstQuota);
        const otherQuotas = state.quotas.filter((q) => q.code !== '1B');
        const { evaluated } = computeAllCourseRankings(state);

        // Calcular propuesta según estrategia
        const proposal = new Map();
        proposal.set('1B', firstQuota);

        if (body.rebalance_strategy === 'MERITOCRACIA') {
          // Peso por cantidad de alumnos con buen desempeño / sin exceso de faltas
          let totalWeight = 0;
          const weights = new Map();
          for (const q of otherQuotas) {
            const cStudents = evaluated.filter((s) => s.target_course_code === q.code);
            const highCount = cStudents.filter((s) =>
              s.tramo === 'LIRMI_2B_5B' ? s.inj_ano <= 5 : Number(s.effective_indice || 0) >= 50
            ).length;
            const w = Math.max(1, highCount || Number(q.applicants_in_base || q.assigned_quota || 1));
            weights.set(q.code, w);
            totalWeight += w;
          }
          let assigned = 0;
          otherQuotas.forEach((q, idx) => {
            const val =
              idx === otherQuotas.length - 1
                ? Math.max(0, target2b4m - assigned)
                : Math.round((weights.get(q.code) / totalWeight) * target2b4m);
            proposal.set(q.code, val);
            assigned += val;
          });
        } else {
          // PROPORCIONAL por matrícula / demanda base
          const totalBase = otherQuotas.reduce((acc, q) => acc + Math.max(1, Number(q.applicants_in_base || q.initial_demand || 1)), 0);
          let assigned = 0;
          otherQuotas.forEach((q, idx) => {
            const w = Math.max(1, Number(q.applicants_in_base || q.initial_demand || 1));
            const val =
              idx === otherQuotas.length - 1
                ? Math.max(0, target2b4m - assigned)
                : Math.round((w / totalBase) * target2b4m);
            proposal.set(q.code, val);
            assigned += val;
          });
        }

        const previewRows = state.quotas.map((q) => ({
          code: q.code,
          course_2027: q.course_2027,
          before: q.assigned_quota,
          after: proposal.get(q.code) ?? q.assigned_quota,
          delta: (proposal.get(q.code) ?? q.assigned_quota) - q.assigned_quota,
        }));

        if (body.preview) {
          return res.status(200).json({ estado: 'ok', preview: true, proposal: previewRows });
        }

        for (const row of previewRows) {
          await db(`pae_course_quotas?code=eq.${encodeURIComponent(row.code)}`, {
            method: 'PATCH',
            prefer: 'return=minimal',
            body: { assigned_quota: row.after, updated_at: now },
          });
        }

        await logPaeAudit({
          actorRutHash: auth.persona.rut_hash,
          actorName: auth.persona.nombre,
          action: 'REBALANCEO_CUPOS',
          entityType: 'pae_course_quotas',
          entityId: body.rebalance_strategy,
          details: { strategy: body.rebalance_strategy, changes: previewRows },
        });

        return res.status(200).json({ estado: 'ok', preview: false, proposal: previewRows });
      }

      const updates = Array.isArray(body.quotas) ? body.quotas : [];
      for (const u of updates) {
        await db(`pae_course_quotas?code=eq.${encodeURIComponent(u.code)}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: { assigned_quota: Math.max(0, Number(u.assigned_quota || 0)), updated_at: now },
        });
      }

      await logPaeAudit({
        actorRutHash: auth.persona.rut_hash,
        actorName: auth.persona.nombre,
        action: 'EDICION_CUPOS_MANUAL',
        entityType: 'pae_course_quotas',
        entityId: 'BATCH',
        details: { updates },
      });

      return res.status(200).json({ estado: 'ok' });
    }

    // 7. Gestión manual de estudiantes + Modal de Conflicto de Cupo (ADMIN_PAE)
    if (route === 'students') {
      const auth = await requirePaeRole(req, 'ADMIN_PAE');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const body = cuerpoDe(req);
      if (!body) return res.status(400).json({ error: 'json_invalido' });
      const now = new Date().toISOString();

      if (req.method === 'POST') {
        const name = String(body.name || '').trim();
        const courseCode = String(body.target_course_code || '').trim();
        if (!name || !courseCode) return res.status(400).json({ error: 'nombre_y_curso_requeridos' });

        let runClean = null;
        if (body.run) {
          runClean = normalizarRut(body.run);
          if (!rutValido(runClean)) return res.status(400).json({ error: 'rut_invalido', texto: 'El RUN ingresado no es válido.' });
          runClean = runClean.slice(0, -1) + '-' + runClean.slice(-1);
        }

        const state = await fetchCoreState();
        const { evaluated } = computeAllCourseRankings(state);
        const quotaObj = state.quotas.find((q) => q.code === courseCode);
        const courseStudents = evaluated.filter((s) => s.target_course_code === courseCode);
        const selectedInCourse = courseStudents.filter((s) => s.computed_selection === 'SELECCIONADO');
        const cutoffStudent = selectedInCourse.length > 0 ? selectedInCourse[selectedInCourse.length - 1] : null;
        const courseFull = quotaObj && selectedInCourse.length >= Number(quotaObj.assigned_quota || 0);

        const tramo =
          courseCode === '1B'
            ? '1B_PROVISORIO'
            : ['2B', '3B', '4B', '5B'].includes(courseCode)
            ? 'LIRMI_2B_5B'
            : 'MERITOCRACIA_6B_4M';

        const injAno = Number(body.inj_ano || 0);
        const zeroAbsences = tramo === 'LIRMI_2B_5B' && injAno === 0 && Number(body.tot_ano || 0) === 0;
        const incomingIndice = Number(body.indice || 0);

        // Verificar si hay conflicto de cupo o desplazamiento de prioridad
        const lowerPriorityThanCutoff =
          cutoffStudent &&
          ((tramo === 'LIRMI_2B_5B' && !zeroAbsences && injAno > cutoffStudent.inj_ano) ||
            (tramo === 'MERITOCRACIA_6B_4M' && incomingIndice < cutoffStudent.effective_indice));

        if ((courseFull || lowerPriorityThanCutoff) && !body.resolution) {
          return res.status(409).json({
            conflict: true,
            course_full: !!courseFull,
            lower_priority: !!lowerPriorityThanCutoff,
            quota: quotaObj ? quotaObj.assigned_quota : 0,
            selected_count: selectedInCourse.length,
            incoming: {
              name,
              run: runClean,
              target_course_code: courseCode,
              tramo,
              inj_ano: injAno,
              indice: incomingIndice,
              zero_absences_priority: zeroAbsences,
            },
            cutoff_student: cutoffStudent
              ? {
                  id: cutoffStudent.id,
                  name: cutoffStudent.name,
                  rank_position: cutoffStudent.computed_rank,
                  inj_ano: cutoffStudent.inj_ano,
                  indice: cutoffStudent.effective_indice,
                  prioridad: cutoffStudent.effective_prioridad,
                }
              : null,
          });
        }

        const key = runClean ? `RUN:${runClean}` : `MANUAL:${courseCode}|${normalizeText(name)}|${Date.now()}`;
        const studentId = deterministicUuid(key);

        const newStudent = {
          id: studentId,
          student_key: key,
          run: runClean,
          name: name.toUpperCase(),
          name_norm: normalizeText(name),
          origin_course_2026: body.origin_course_2026 || 'Ingreso Manual 2027',
          target_course_2027: quotaObj ? quotaObj.course_2027 : courseCode,
          target_course_code: courseCode,
          section_division: body.section_division || null,
          tramo,
          status: 'Activo',
          manual_entry: true,
          zero_absences_priority: zeroAbsences,
          inj_ano: injAno,
          tot_ano: Number(body.tot_ano || injAno),
          inj_s2: Number(body.inj_s2 || 0),
          indice: incomingIndice,
          prioridad: zeroAbsences ? 'Prioridad #1 (0 Faltas)' : body.prioridad || 'Manual',
          notes: body.notes || '',
          updated_at: now,
          version: 1,
          source_env: 'REMOTE',
          sync_state: 'SYNCED',
        };

        await db('pae_students?on_conflict=student_key', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: newStudent,
        });

        // Aplicar resolución de conflicto si corresponde
        if (body.resolution) {
          const resType = body.resolution.type;
          if (resType === 'AMPLIAR_CUPO' && quotaObj) {
            const bolsa = Number(state.config.total_quotas) - Number(state.config.nt_reserve);
            const totalAssigned = state.quotas.reduce((acc, q) => acc + Number(q.assigned_quota || 0), 0);
            if (totalAssigned + 1 > bolsa) {
              return res.status(422).json({
                error: 'excede_techo_244',
                texto: `No es posible ampliar cupo (+1): excede el techo distribuible de ${bolsa}.`,
              });
            }
            await db(`pae_course_quotas?code=eq.${encodeURIComponent(courseCode)}`, {
              method: 'PATCH',
              prefer: 'return=minimal',
              body: { assigned_quota: Number(quotaObj.assigned_quota) + 1, updated_at: now },
            });
          } else if (resType === 'REEMPLAZAR_CORTE' && cutoffStudent) {
            await db('pae_manual_exceptions', {
              method: 'POST',
              prefer: 'return=minimal',
              body: [
                {
                  id: deterministicUuid(`ex:${cutoffStudent.id}:${now}`),
                  student_id: cutoffStudent.id,
                  course_code: courseCode,
                  resolution_type: 'LISTA_ESPERA',
                  causal: 'REEMPLAZO_POR_CORTE',
                  reason: body.resolution.reason || 'Desplazado por resolución manual de corte',
                  created_by_rut_hash: auth.persona.rut_hash,
                  created_by_name: auth.persona.nombre,
                  active: true,
                  updated_at: now,
                },
                {
                  id: deterministicUuid(`ex:${studentId}:${now}`),
                  student_id: studentId,
                  course_code: courseCode,
                  resolution_type: 'REEMPLAZAR_CORTE',
                  causal: body.resolution.causal || 'REEMPLAZO_CORTE',
                  reason: body.resolution.reason || 'Ingreso manual reemplazando estudiante de corte',
                  displaced_student_id: cutoffStudent.id,
                  created_by_rut_hash: auth.persona.rut_hash,
                  created_by_name: auth.persona.nombre,
                  active: true,
                  updated_at: now,
                },
              ],
            });
          } else if (resType === 'EXCEPCION_DIRECTIVA' || resType === 'LISTA_ESPERA') {
            await db('pae_manual_exceptions', {
              method: 'POST',
              prefer: 'return=minimal',
              body: {
                id: deterministicUuid(`ex:${studentId}:${now}`),
                student_id: studentId,
                course_code: courseCode,
                resolution_type: resType,
                causal: body.resolution.causal || null,
                reason: body.resolution.reason || null,
                created_by_rut_hash: auth.persona.rut_hash,
                created_by_name: auth.persona.nombre,
                active: true,
                updated_at: now,
              },
            });
          }
        }

        await logPaeAudit({
          actorRutHash: auth.persona.rut_hash,
          actorName: auth.persona.nombre,
          action: 'ALTA_ESTUDIANTE_PAE',
          entityType: 'pae_students',
          entityId: studentId,
          details: { name: newStudent.name, courseCode, resolution: body.resolution || null },
        });

        return res.status(201).json({ estado: 'ok', id: studentId });
      }

      if (req.method === 'PATCH') {
        const studentId = String(body.id || '').trim();
        if (!studentId) return res.status(400).json({ error: 'id_requerido' });

        const patch = { updated_at: now };
        if (body.name) {
          patch.name = String(body.name).trim().toUpperCase();
          patch.name_norm = normalizeText(body.name);
        }
        if (body.status) patch.status = body.status;
        if (body.section_division !== undefined) patch.section_division = body.section_division;
        if (body.notes !== undefined) patch.notes = body.notes;
        if (body.target_course_code) patch.target_course_code = body.target_course_code;

        await db(`pae_students?id=eq.${encodeURIComponent(studentId)}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: patch,
        });

        await logPaeAudit({
          actorRutHash: auth.persona.rut_hash,
          actorName: auth.persona.nombre,
          action: body.status === 'Retirado' ? 'RETIRO_ESTUDIANTE_LIBERA_CUPO' : 'EDICION_ESTUDIANTE_PAE',
          entityType: 'pae_students',
          entityId: studentId,
          details: patch,
        });

        return res.status(200).json({ estado: 'ok' });
      }
    }

    // 8. Calendario escolar y anomalías operativas (ADMIN_PAE)
    if (route === 'calendar') {
      const auth = await requirePaeRole(req, 'ADMIN_PAE');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      if (req.method === 'POST') {
        const body = cuerpoDe(req);
        if (!body || !body.event_type || !body.date_from) {
          return res.status(400).json({ error: 'datos_calendario_invalidos' });
        }
        const now = new Date().toISOString();
        const id = deterministicUuid(`anomaly:${body.event_type}:${body.date_from}:${Date.now()}`);
        const row = {
          id,
          event_kind: body.event_kind || 'ANOMALIA_OPERATIVA',
          event_type: body.event_type,
          date_from: body.date_from,
          date_to: body.date_to || body.date_from,
          scope: body.scope || 'GLOBAL',
          target_courses: Array.isArray(body.target_courses) ? body.target_courses : [],
          rule: body.rule || 'SOLO_REGISTRO',
          description: String(body.description || '').slice(0, 400),
          created_by_rut_hash: auth.persona.rut_hash,
          updated_at: now,
          version: 1,
          source_env: 'REMOTE',
          sync_state: 'SYNCED',
        };

        await db('pae_calendar_anomalies', {
          method: 'POST',
          prefer: 'return=minimal',
          body: row,
        });

        await logPaeAudit({
          actorRutHash: auth.persona.rut_hash,
          actorName: auth.persona.nombre,
          action: 'REGISTRO_ANOMALIA_CALENDARIO',
          entityType: 'pae_calendar_anomalies',
          entityId: id,
          details: row,
        });

        return res.status(201).json({ estado: 'ok', id });
      }

      if (req.method === 'DELETE') {
        const id = String((req.query && req.query.id) || '').trim();
        if (!id) return res.status(400).json({ error: 'id_requerido' });
        await db(`pae_calendar_anomalies?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: { deleted_at: new Date().toISOString() },
        });
        await logPaeAudit({
          actorRutHash: auth.persona.rut_hash,
          actorName: auth.persona.nombre,
          action: 'ELIMINACION_ANOMALIA_CALENDARIO',
          entityType: 'pae_calendar_anomalies',
          entityId: id,
          details: {},
        });
        return res.status(200).json({ estado: 'ok' });
      }
    }

    // 9. Importador de planillas Lirmi/JUNAEB (ADMIN_PAE)
    if (route === 'import' && req.method === 'POST') {
      const auth = await requirePaeRole(req, 'ADMIN_PAE');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const body = cuerpoDe(req);
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      if (!rows.length) return res.status(400).json({ error: 'sin_filas' });

      const now = new Date().toISOString();
      const mappedRows = rows.slice(0, 600).map((r) => {
        const name = String(r.name || '').trim().toUpperCase();
        const run = r.run ? String(r.run).trim().toUpperCase() : null;
        const code = String(r.target_course_code || '1B').trim();
        const key = run ? `RUN:${run}` : `IMP:${code}|${normalizeText(name)}`;
        return {
          id: deterministicUuid(key),
          student_key: key,
          run,
          name,
          name_norm: normalizeText(name),
          origin_course_2026: r.origin_course_2026 || 'Importación Planilla',
          target_course_2027: r.target_course_2027 || code,
          target_course_code: code,
          tramo: r.tramo || (code === '1B' ? '1B_PROVISORIO' : ['2B', '3B', '4B', '5B'].includes(code) ? 'LIRMI_2B_5B' : 'MERITOCRACIA_6B_4M'),
          status: r.status || 'Activo',
          inj_ano: Number(r.inj_ano || 0),
          tot_ano: Number(r.tot_ano || 0),
          inj_s2: Number(r.inj_s2 || 0),
          caso_d: Number(r.caso_d || 0),
          caso_a: Number(r.caso_a || 0),
          caso_b: Number(r.caso_b || 0),
          caso_c: Number(r.caso_c || 0),
          indice: Number(r.indice || 0),
          updated_at: now,
          version: 1,
          source_env: 'REMOTE',
          sync_state: 'SYNCED',
        };
      });

      await db('pae_students?on_conflict=student_key', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: mappedRows,
      });

      await logPaeAudit({
        actorRutHash: auth.persona.rut_hash,
        actorName: auth.persona.nombre,
        action: 'IMPORTACION_PLANILLA_PAE',
        entityType: 'pae_students',
        entityId: 'IMPORT',
        details: { count: mappedRows.length },
      });

      return res.status(200).json({ estado: 'ok', imported: mappedRows.length });
    }

    // 10. Bitácora de auditoría (DIRECCION_UTP+)
    if (route === 'audit' && req.method === 'GET') {
      const auth = await requirePaeRole(req, 'DIRECCION_UTP');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const logs = await db('pae_audit_logs?deleted_at=is.null&order=created_at.desc&limit=200');
      return res.status(200).json({ estado: 'ok', logs: logs || [] });
    }

    return res.status(404).json({ error: 'ruta_pae_no_encontrada' });
  } catch (err) {
    console.error('[api/pae]', route, err.codigo || err.message);
    return res.status(500).json({ error: 'error_interno_pae', detalle: err.codigo || err.message });
  }
};
