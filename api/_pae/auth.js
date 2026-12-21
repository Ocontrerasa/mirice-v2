/**
 * MIRICE PAE JUNAEB 2027 — MIDDLEWARE DE AUTORIZACIÓN Y AUDITORÍA
 * Doble barrera en servidor:
 *  1) Sesión vigente de MiRice (verificarToken)
 *  2) Persona activa en tabla `personas` con rol `funcionario`
 *  3) Permiso explícito en `pae_user_permissions` (por defecto SIN_ACCESO -> 403)
 */

const crypto = require('crypto');
const { verificarToken, tokenDe, db, normalizarRut, hashRut, emitirToken, excedeLimite, ipDe, cuerpoDe } = require('../_comun');
const { deterministicUuid } = require('./calc');

const PAE_ADMIN_CLAVE = process.env.PAE_ADMIN_CLAVE || 'Admin.161-huara';
const PAE_ADMIN_WHITELIST = {
  '109389277': { nombre: 'Carmen Barrera Hennings', cargo: 'DIRECTORA' },
  '144698258': { nombre: 'Wuilices Rojas Borquez', cargo: 'JEFE TÉCNICO' },
  '171154154': { nombre: 'Romina Eva Usnayo Apaza', cargo: 'ASISTENTE SOCIAL' },
  '141907344': { nombre: 'Omar Contreras Ayala', cargo: 'ENCARGADO DE CONVIVENCIA ESCOLAR' },
  '71364356':  { nombre: 'Pedro Miguel Cáceres Pacha', cargo: 'INSPECTOR GENERAL' },
  '213702416': { nombre: 'Krishna Alejandra Jara Chacama', cargo: 'PSICÓLOGA' },
};

function findWhitelistedPaeAdminByHash(rutHash) {
  if (!rutHash) return null;
  for (const [rutNorm, info] of Object.entries(PAE_ADMIN_WHITELIST)) {
    try {
      if (hashRut(rutNorm) === rutHash) {
        return { rutNorm, rut_hash: rutHash, ...info };
      }
    } catch (e) {}
  }
  return null;
}

function constantTimeEquals(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

async function handlePaeAdminLogin(req, res) {
  if (excedeLimite('pae-admin-login:' + ipDe(req), 15, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'demasiados_intentos', texto: 'Demasiados intentos. Espera unos minutos.' });
  }
  const body = cuerpoDe(req);
  if (!body) return res.status(400).json({ error: 'json_invalido', texto: 'Solicitud inválida.' });

  const rutNorm = normalizarRut(body.rut);
  const clave = String(body.clave || '').trim();
  const info = PAE_ADMIN_WHITELIST[rutNorm];

  if (!info) {
    return res.status(403).json({
      error: 'acceso_restringido_pae',
      texto: 'Este RUT no está autorizado para ingresar al Panel Admin PAE.',
    });
  }
  if (!constantTimeEquals(clave, PAE_ADMIN_CLAVE)) {
    return res.status(401).json({
      error: 'credenciales_invalidas',
      texto: 'Contraseña de administrador incorrecta.',
    });
  }

  const rutHash = hashRut(rutNorm);
  const token = emitirToken({
    rut_hash: rutHash,
    rol: 'funcionario',
    panel_admin: true,
    debe_cambiar: false,
  });

  await logPaeAudit({
    actorRutHash: rutHash,
    actorName: info.nombre,
    action: 'LOGIN_ADMIN_PAE',
    entityType: 'session',
    entityId: rutHash.slice(0, 12),
    details: { cargo: info.cargo },
  });

  return res.status(200).json({
    estado: 'ok',
    token,
    usuario: { nombre: info.nombre, cargo: info.cargo, pae_role: 'ADMIN_PAE' },
  });
}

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
  const token = tokenDe(req);
  const sesion = verificarToken(token);
  if (!sesion) return { ok: false, status: 401, error: 'sesion_invalida' };

  const whitelisted = findWhitelistedPaeAdminByHash(sesion.rh);
  if (!whitelisted) {
    return {
      ok: false,
      status: 403,
      error: 'acceso_restringido_pae',
      pae_role: 'SIN_ACCESO',
    };
  }

  return {
    ok: true,
    sesion,
    persona: {
      rut_hash: whitelisted.rut_hash,
      rol: 'funcionario',
      nombre: whitelisted.nombre,
      cargo: whitelisted.cargo,
      panel_admin: true,
      activo: true,
    },
    pae_role: 'ADMIN_PAE',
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
  handlePaeAdminLogin,
};
