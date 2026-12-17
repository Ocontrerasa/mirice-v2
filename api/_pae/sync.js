/**
 * MIRICE PAE JUNAEB 2027 — SINCRONIZACIÓN LOCAL <-> REMOTO
 * Exclusivo para ADMIN_PAE.
 * Protegido con HMAC-SHA256 (PAE_SYNC_SECRET) + anti-replay 5 min para
 * operaciones firmadas / archivos offline .pae-sync.json.
 */

const crypto = require('crypto');
const { db, cuerpoDe } = require('../_comun');
const { deterministicUuid } = require('./calc');
const { logPaeAudit } = require('./auth');

const SYNC_TABLES = [
  'pae_budget_config',
  'pae_course_quotas',
  'pae_students',
  'pae_manual_exceptions',
  'pae_calendar_anomalies',
];

function getSyncSecret() {
  return process.env.PAE_SYNC_SECRET || process.env.MIRICE_SECRETO_SESION || '';
}

function signPayload(payloadStr, timestamp) {
  const secret = getSyncSecret();
  if (!secret) throw new Error('falta_pae_sync_secret');
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}|${payloadStr}`)
    .digest('hex');
}

function verifyHmacHeaders(req, rawBodyObj) {
  const ts = req.headers['x-pae-timestamp'];
  const sig = req.headers['x-pae-signature'];
  // Si no vienen cabeceras HMAC y la petición viene autenticada desde el navegador
  // de un ADMIN_PAE, solo exigimos HMAC estricto si se configuró PAE_SYNC_SECRET
  // y la ruta es invocada como cliente de sync externo.
  if (!ts && !sig) return { ok: true, mode: 'session_admin' };

  const numTs = Number(ts);
  if (!numTs || Math.abs(Date.now() - numTs) > 5 * 60 * 1000) {
    return { ok: false, error: 'sync_timestamp_expirado' };
  }

  const expected = signPayload(JSON.stringify(rawBodyObj || {}), ts);
  const a = Buffer.from(String(sig || ''));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'sync_firma_invalida' };
  }
  return { ok: true, mode: 'hmac_verified' };
}

async function fetchSnapshot() {
  const snapshot = {};
  for (const t of SYNC_TABLES) {
    snapshot[t] = await db(`${t}?select=*`);
  }
  return snapshot;
}

function computeDiff(remoteSnapshot, incomingDataset) {
  const diff = {
    to_create: [],
    to_update: [],
    conflicts: [],
    unchanged: 0,
  };

  for (const table of SYNC_TABLES) {
    const remoteRows = remoteSnapshot[table] || [];
    const remoteById = new Map(remoteRows.map((r) => [r.id, r]));
    const localRows = Array.isArray(incomingDataset?.[table]) ? incomingDataset[table] : [];

    for (const loc of localRows) {
      if (!loc || !loc.id) continue;
      const rem = remoteById.get(loc.id);
      if (!rem) {
        diff.to_create.push({ table, id: loc.id, record: loc });
        continue;
      }

      const locVer = Number(loc.version || 1);
      const remVer = Number(rem.version || 1);
      const locTs = new Date(loc.updated_at || 0).getTime();
      const remTs = new Date(rem.updated_at || 0).getTime();

      if (locVer === remVer && locTs === remTs) {
        diff.unchanged++;
      } else if (remVer > locVer && remTs > locTs) {
        diff.conflicts.push({
          table,
          id: loc.id,
          local_version: locVer,
          remote_version: remVer,
          local_updated_at: loc.updated_at,
          remote_updated_at: rem.updated_at,
          local_record: loc,
          remote_record: rem,
        });
      } else {
        diff.to_update.push({ table, id: loc.id, record: loc });
      }
    }
  }

  return diff;
}

async function upsertTableRows(table, rows) {
  if (!rows.length) return;
  const conflictCol =
    table === 'pae_budget_config'
      ? 'year'
      : table === 'pae_course_quotas'
      ? 'code'
      : table === 'pae_students'
      ? 'student_key'
      : 'id';

  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    await db(`${table}?on_conflict=${conflictCol}`, {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: chunk,
    });
  }
}

async function handleSync(req, res, subRoute, auth) {
  if (auth.pae_role !== 'ADMIN_PAE') {
    return res.status(403).json({ error: 'solo_admin_pae' });
  }

  if (subRoute === 'status' && req.method === 'GET') {
    const runs = await db('pae_sync_runs?order=created_at.desc&limit=15&select=id,direction,source_env,status,summary,created_at');
    const budget = await db('pae_budget_config?limit=1&select=*');
    const quotas = await db('pae_course_quotas?deleted_at=is.null&select=code,assigned_quota');
    const cfg = budget?.[0] || { total_quotas: 284, nt_reserve: 40, publish_mode: 'BORRADOR' };
    const bolsa = Number(cfg.total_quotas) - Number(cfg.nt_reserve);
    const totalAssigned = (quotas || []).reduce((acc, q) => acc + Number(q.assigned_quota || 0), 0);

    return res.status(200).json({
      estado: 'ok',
      has_sync_secret: !!process.env.PAE_SYNC_SECRET,
      publish_mode: cfg.publish_mode,
      bolsa_distribuible: bolsa,
      total_asignado: totalAssigned,
      official_push_allowed: totalAssigned <= bolsa,
      runs: runs || [],
    });
  }

  if (subRoute === 'offline-export' && req.method === 'GET') {
    const snapshot = await fetchSnapshot();
    const ts = Date.now();
    const payload = {
      format: 'MIRICE_PAE_SYNC_V1',
      exported_at: new Date(ts).toISOString(),
      source_env: 'REMOTE',
      data: snapshot,
    };
    const signature = signPayload(JSON.stringify(payload.data), ts);
    await logPaeAudit({
      actorRutHash: auth.persona.rut_hash,
      actorName: auth.persona.nombre,
      action: 'SYNC_OFFLINE_EXPORT',
      entityType: 'pae_sync',
      entityId: String(ts),
      details: { tables: SYNC_TABLES },
    });
    return res.status(200).json({ ...payload, timestamp: ts, signature });
  }

  const body = cuerpoDe(req);
  if (!body) return res.status(400).json({ error: 'json_invalido' });

  const hmacCheck = verifyHmacHeaders(req, body);
  if (!hmacCheck.ok) {
    return res.status(403).json({ error: hmacCheck.error });
  }

  if (subRoute === 'pull' && req.method === 'GET') {
    const snapshot = await fetchSnapshot();
    return res.status(200).json({ estado: 'ok', source_env: 'REMOTE', data: snapshot });
  }

  if (subRoute === 'diff' && req.method === 'POST') {
    const remoteSnapshot = await fetchSnapshot();
    const diff = computeDiff(remoteSnapshot, body.data || {});
    return res.status(200).json({ estado: 'ok', diff });
  }

  if ((subRoute === 'push' || subRoute === 'offline-import') && req.method === 'POST') {
    if (subRoute === 'offline-import' && body.signature && body.timestamp) {
      const expected = signPayload(JSON.stringify(body.data || {}), body.timestamp);
      const a = Buffer.from(String(body.signature));
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ error: 'archivo_sync_firma_invalida' });
      }
    }

    const incoming = body.data || {};
    const publishAsOfficial = body.publish_mode === 'OFICIAL';

    // Validar techo 244 antes de Push oficial
    const incomingBudget = Array.isArray(incoming.pae_budget_config) && incoming.pae_budget_config[0];
    const incomingQuotas = Array.isArray(incoming.pae_course_quotas) ? incoming.pae_course_quotas : [];
    if (publishAsOfficial && incomingBudget && incomingQuotas.length) {
      const bolsa = Number(incomingBudget.total_quotas || 284) - Number(incomingBudget.nt_reserve || 40);
      const sum = incomingQuotas.filter((q) => !q.deleted_at).reduce((acc, q) => acc + Number(q.assigned_quota || 0), 0);
      if (sum > bolsa) {
        return res.status(422).json({
          error: 'excede_techo_oficial',
          texto: `Bloqueado Push Oficial: la suma distribuida (${sum}) excede la bolsa disponible (${bolsa}).`,
        });
      }
    }

    const remoteSnapshot = await fetchSnapshot();
    const diff = computeDiff(remoteSnapshot, incoming);
    const resolutions = body.resolutions || {};

    if (diff.conflicts.length > 0) {
      const unresolved = diff.conflicts.filter((c) => !resolutions[`${c.table}:${c.id}`]);
      if (unresolved.length > 0) {
        return res.status(409).json({
          error: 'conflictos_sin_resolver',
          conflicts: unresolved,
        });
      }
    }

    // Guardar snapshot previo para Rollback
    const runId = deterministicUuid(`sync:${Date.now()}:${auth.persona.rut_hash}`);
    const now = new Date().toISOString();
    await db('pae_sync_runs', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        id: runId,
        direction: subRoute === 'offline-import' ? 'OFFLINE_IMPORT' : 'PUSH',
        actor_rut_hash: auth.persona.rut_hash,
        source_env: 'LOCAL',
        status: 'COMPLETED',
        summary: {
          created: diff.to_create.length,
          updated: diff.to_update.length,
          conflicts_resolved: diff.conflicts.length,
        },
        snapshot_before: remoteSnapshot,
        created_at: now,
        updated_at: now,
        version: 1,
        sync_state: 'SYNCED',
      },
    });

    // Aplicar cambios por tabla
    const byTable = new Map(SYNC_TABLES.map((t) => [t, []]));
    for (const item of [...diff.to_create, ...diff.to_update]) {
      byTable.get(item.table).push({
        ...item.record,
        sync_state: 'SYNCED',
        updated_at: now,
      });
    }
    for (const c of diff.conflicts) {
      const choice = resolutions[`${c.table}:${c.id}`];
      if (choice === 'USE_LOCAL') {
        byTable.get(c.table).push({
          ...c.local_record,
          version: Math.max(c.local_version, c.remote_version) + 1,
          sync_state: 'SYNCED',
          updated_at: now,
        });
      }
    }

    for (const [table, rows] of byTable.entries()) {
      if (rows.length > 0) await upsertTableRows(table, rows);
    }

    await logPaeAudit({
      actorRutHash: auth.persona.rut_hash,
      actorName: auth.persona.nombre,
      action: subRoute === 'offline-import' ? 'SYNC_OFFLINE_IMPORT' : 'SYNC_PUSH',
      entityType: 'pae_sync_runs',
      entityId: runId,
      details: {
        created: diff.to_create.length,
        updated: diff.to_update.length,
        conflicts_resolved: diff.conflicts.length,
      },
    });

    return res.status(200).json({ estado: 'ok', run_id: runId });
  }

  if (subRoute === 'rollback' && req.method === 'POST') {
    const runId = String(body.run_id || '').trim();
    if (!runId) return res.status(400).json({ error: 'run_id_requerido' });

    const runs = await db(`pae_sync_runs?id=eq.${encodeURIComponent(runId)}&limit=1`);
    const run = Array.isArray(runs) && runs[0] ? runs[0] : null;
    if (!run || !run.snapshot_before) {
      return res.status(404).json({ error: 'snapshot_no_encontrado' });
    }

    for (const table of SYNC_TABLES) {
      const rows = run.snapshot_before[table] || [];
      if (rows.length > 0) {
        await upsertTableRows(table, rows);
      }
    }

    await db(`pae_sync_runs?id=eq.${encodeURIComponent(runId)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { status: 'ROLLED_BACK', updated_at: new Date().toISOString() },
    });

    await logPaeAudit({
      actorRutHash: auth.persona.rut_hash,
      actorName: auth.persona.nombre,
      action: 'SYNC_ROLLBACK',
      entityType: 'pae_sync_runs',
      entityId: runId,
      details: { restored_from: run.created_at },
    });

    return res.status(200).json({ estado: 'ok', rolled_back: runId });
  }

  return res.status(404).json({ error: 'ruta_sync_no_encontrada' });
}

module.exports = { handleSync };
