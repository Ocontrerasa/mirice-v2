/**
 * MIRICE — Respaldo Espejo en la Nube (Supabase) para Matrícula 2027
 * Liceo de Huara • SLEP Tamarugal
 *
 * Recibe copias en tiempo real y en lote desde Google Apps Script y las
 * almacena en Postgres (public.matriculas_2027_respaldo + historial),
 * totalmente independiente de Google Drive.
 */

const crypto = require('crypto');
const { db, normalizarRut } = require('./_comun');

const DEFAULT_SECRET = 'huara-respaldo-2027-mirice-9f8e7d6c';

function claveValida(req) {
  const expected = String(process.env.MATRICULA_BACKUP_SECRET || DEFAULT_SECRET);
  const received = String((req.headers && (req.headers['x-backup-key'] || req.headers['X-Backup-Key'])) || '');
  if (!received || received.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(received, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch (e) {
    return false;
  }
}

function mapRecord(rec, origen) {
  if (!rec || typeof rec !== 'object') return null;
  const runRaw = rec['RUN'] || rec['RUN / IPE'] || rec.run || '';
  const runNorm = normalizarRut(runRaw);
  if (!runNorm) return null;
  return {
    run_norm: runNorm,
    folio: String(rec['Folio Provisorio'] || rec.folio || '').trim(),
    nombre_completo: String(rec['Nombre completo'] || '').trim(),
    curso: String(rec['Curso'] || rec['Curso 2027'] || '').trim(),
    funcionario: String(rec['Funcionario que registra'] || '').trim(),
    estado: String(rec['Estado'] || 'Matriculado').trim(),
    datos_json: rec,
    origen: String(origen || 'apps_script').slice(0, 40),
    actualizado_en: new Date().toISOString()
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (!claveValida(req)) {
    return res.status(401).json({ ok: false, error: 'no_autorizado' });
  }

  try {
    if (req.method === 'GET') {
      const filas = await db('matriculas_2027_respaldo?select=run_norm,folio,nombre_completo,curso,funcionario,estado,datos_json,actualizado_en&order=actualizado_en.desc&limit=2000', {
        method: 'GET'
      });
      return res.status(200).json({ ok: true, total: Array.isArray(filas) ? filas.length : 0, rows: filas || [] });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'metodo_no_permitido' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const origen = body.origen || 'apps_script';
    const rawList = Array.isArray(body.records) ? body.records : (body.record ? [body.record] : []);
    const byRun = new Map();
    for (const r of rawList) {
      const mapped = mapRecord(r, origen);
      if (mapped) byRun.set(mapped.run_norm, mapped);
    }
    const rows = Array.from(byRun.values());
    if (!rows.length) {
      return res.status(400).json({ ok: false, error: 'sin_registros_validos' });
    }

    // Upsert por run_norm (en lotes de 100)
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      await db('matriculas_2027_respaldo?on_conflict=run_norm', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: chunk
      });
    }

    // Guardar historial solo en operaciones puntuales (save / admin_update)
    if (rows.length <= 5 && body.skipHistory !== true) {
      const hist = rows.map(r => ({
        run_norm: r.run_norm,
        folio: r.folio,
        evento: origen,
        datos_json: r.datos_json
      }));
      await db('matriculas_2027_historial', {
        method: 'POST',
        prefer: 'return=minimal',
        body: hist
      }).catch(() => {});
    }

    return res.status(200).json({ ok: true, backedUp: rows.length });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err && err.message ? err.message : 'error_interno' });
  }
};
