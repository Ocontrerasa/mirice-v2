/**
 * MIRICE PAE JUNAEB 2027 — MIDDLEWARE DE AUTORIZACIÓN Y AUDITORÍA
 * Doble barrera en servidor:
 *  1) Sesión vigente de MiRice (verificarToken)
 *  2) Persona activa en tabla `personas` con rol `funcionario`
 *  3) Permiso explícito en `pae_user_permissions` (por defecto SIN_ACCESO -> 403)
 */

const { verificarToken, tokenDe, db } = require('../_comun');
const { deterministicUuid } = require('./calc');

const ROLE_LEVEL = {
  SIN_ACCESO: 0,
  CONSULTA_INSPECTORIA: 1,
  DIRECCION_UTP: 2,
  ADMIN_PAE: 3,
};

async function authenticateMiRiceUser(req) {
  const token = tokenDe(req);
  const sesion = verificarToken(token);
  if (!sesion) return { ok: false, status: 401, error: 'sesion_invalida' };
  if (sesion.cam) {
    return {
      ok: false,
      status: 403,
      error: 'cambio_requerido',
      texto: 'Debe cambiar su contraseña inicial en MiRice antes de continuar.',
    };
  }

  let filas;
  try {
    filas = await db(
      'personas?rut_hash=eq.' +
        encodeURIComponent(sesion.rh) +
        '&select=id,rut_hash,rol,nombre,cargo,panel_admin,activo&limit=1'
    );
  } catch (e) {
    return { ok: false, status: 503, error: 'servicio_no_disponible' };
  }

  const persona = Array.isArray(filas) && filas[0] ? filas[0] : null;
  if (!persona || !persona.activo) {
    return { ok: false, status: 403, error: 'cuenta_inactiva' };
  }

  return { ok: true, sesion, persona };
}

/**
 * Exige acceso al módulo PAE con al menos `minRole`.
 * Si el usuario no tiene registro en pae_user_permissions o tiene SIN_ACCESO -> 403.
 */
async function requirePaeRole(req, minRole = 'CONSULTA_INSPECTORIA') {
  const auth = await authenticateMiRiceUser(req);
  if (!auth.ok) return auth;

  if (auth.persona.rol !== 'funcionario') {
    return { ok: false, status: 403, error: 'acceso_restringido_pae' };
  }

  let permRows;
  try {
    permRows = await db(
      'pae_user_permissions?rut_hash=eq.' +
        encodeURIComponent(auth.persona.rut_hash) +
        '&deleted_at=is.null&select=id,pae_role&limit=1'
    );
  } catch (e) {
    return { ok: false, status: 503, error: 'servicio_no_disponible' };
  }

  const perm = Array.isArray(permRows) && permRows[0] ? permRows[0] : null;
  const currentRole = perm ? perm.pae_role : 'SIN_ACCESO';
  const currentLevel = ROLE_LEVEL[currentRole] ?? 0;
  const requiredLevel = ROLE_LEVEL[minRole] ?? 1;

  if (currentLevel === 0 || currentLevel < requiredLevel) {
    return {
      ok: false,
      status: 403,
      error: 'acceso_restringido_pae',
      pae_role: currentRole,
    };
  }

  return {
    ok: true,
    sesion: auth.sesion,
    persona: auth.persona,
    pae_role: currentRole,
  };
}

/**
 * Exige ser Superadministrador de MiRice (`panel_admin = true`) para gestionar
 * permisos PAE desde la ventana de administración de MiRice.
 */
async function requireMiRiceAdmin(req) {
  const auth = await authenticateMiRiceUser(req);
  if (!auth.ok) return auth;
  if (!auth.sesion.adm || !auth.persona.panel_admin) {
    return { ok: false, status: 403, error: 'sin_permiso_admin' };
  }
  return auth;
}

/**
 * Registra un evento inmutable en `pae_audit_logs`.
 */
async function logPaeAudit({ actorRutHash, actorName, action, entityType, entityId, details }) {
  const now = new Date().toISOString();
  const row = {
    id: deterministicUuid(`audit:${now}:${action}:${entityId || ''}:${Math.random()}`),
    actor_rut_hash: actorRutHash || 'SYSTEM',
    actor_name: actorName || 'Sistema',
    action,
    entity_type: entityType,
    entity_id: entityId ? String(entityId) : null,
    details: details || {},
    created_at: now,
    updated_at: now,
    version: 1,
    source_env: 'REMOTE',
    sync_state: 'SYNCED',
  };
  await db('pae_audit_logs', {
    method: 'POST',
    prefer: 'return=minimal',
    body: row,
  });
}

module.exports = {
  ROLE_LEVEL,
  authenticateMiRiceUser,
  requirePaeRole,
  requireMiRiceAdmin,
  logPaeAudit,
};
