/**
 * MIRICE PAE JUNAEB 2027 — MÓDULO DE POSTULACIÓN PÚBLICA Y GESTIÓN RSH
 * Liceo de Huara • SLEP Tamarugal
 *
 * Vive dentro de api/_pae/ para NO consumir una Serverless Function adicional
 * en Vercel Hobby (límite 12/12). Invocado desde api/_pae/router.js.
 *
 * Seguridad (Ley 19.628):
 *  - RLS cerrado en Supabase (0 políticas públicas); todo pasa por service_role.
 *  - Lookup por RUT con rate limiting estricto; solo retorna nombre y curso.
 *  - Subida de cartola RSH (hasta 10 MB) vía Signed Upload URL directa a bucket
 *    privado `pae-rsh-2027` (evita límite 4,5 MB de Vercel).
 *  - Descarga de cartola RSH solo para DIRECCION_UTP / ADMIN_PAE vía Signed
 *    Download URL temporal (60 segundos) + registro en pae_audit_logs.
 */

const crypto = require('crypto');
const {
  normalizarRut,
  rutValido,
  hashRut,
  db,
  excedeLimite,
  ipDe,
  cuerpoDe,
} = require('../_comun');
const { normalizeText, mapOriginCourseTo2027 } = require('./calc');
const { requirePaeRole, logPaeAudit } = require('./auth');

const BUCKET_RSH = 'pae-rsh-2027';
const MAX_RSH_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIMES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const VALID_RSH_TRAMOS = new Set([
  '0-40',
  '41-50',
  '51-60',
  '61-70',
  '71-80',
  '81-90',
  '91-100',
  'NO_SABE',
]);

const VALID_INGRESO_TRAMOS = new Set([
  'SIN_INGRESOS',
  'MENOS_600K',
  '600K_1M',
  '1M_2M',
  'MAS_2M',
]);

const VALID_CRITERIOS = new Set([
  'ENFERMEDAD_BASE',
  'EMBARAZO_MAPATERNIDAD',
  'CESANTIA_INGRESOS',
  'MONOPARENTAL_ABUELOS',
  'ALERGIA_CELIAQUIA',
  'NINGUNA',
  'OTRO',
]);

function cleanStr(val, maxLen = 200) {
  return String(val == null ? '' : val).trim().slice(0, maxLen);
}

function hashIp(ip) {
  const pepper = process.env.MIRICE_PEPPER || 'mirice-pae-ip';
  return crypto.createHash('sha256').update(pepper + '|ip|' + String(ip || '')).digest('hex').slice(0, 32);
}

function formatRunConGuion(rutNorm) {
  if (!rutNorm || rutNorm.length < 2) return rutNorm;
  return rutNorm.slice(0, -1) + '-' + rutNorm.slice(-1);
}

/**
 * Busca un estudiante en la nómina maestra `personas` (Lirmi) y en `pae_students`
 * sin modificar ninguno de los dos registros.
 */
async function resolveStudentByRut(rutBruto) {
  const rutNorm = normalizarRut(rutBruto);
  const rutHash = hashRut(rutNorm);

  // 1. Buscar en tabla maestra `personas` (cubre NT1 a 4° Medio, incluyendo 1°–5° Básico)
  const personasRows = await db(
    'personas?rut_hash=eq.' +
      encodeURIComponent(rutHash) +
      '&rol=eq.estudiante&select=id,nombre,curso,estado,activo&limit=1'
  );
  const persona = Array.isArray(personasRows) && personasRows[0] ? personasRows[0] : null;

  // 2. Buscar en `pae_students` por `run` (normalizado o con guion)
  const runConGuion = formatRunConGuion(rutNorm);
  let paeStudent = null;
  const paeByRun = await db(
    'pae_students?deleted_at=is.null&or=(run.eq.' +
      encodeURIComponent(rutNorm) +
      ',run.eq.' +
      encodeURIComponent(runConGuion) +
      ')&select=id,run,name,name_norm,origin_course_2026,target_course_2027,target_course_code,tramo,status&limit=1'
  );
  if (Array.isArray(paeByRun) && paeByRun[0]) {
    paeStudent = paeByRun[0];
  } else if (persona && persona.nombre) {
    // Fallback para LIRMI_2B_5B (donde pae_students.run es null): cruzar por nombre normalizado
    const nameNorm = normalizeText(persona.nombre);
    const paeByName = await db(
      'pae_students?deleted_at=is.null&name_norm=eq.' +
        encodeURIComponent(nameNorm) +
        '&select=id,run,name,name_norm,origin_course_2026,target_course_2027,target_course_code,tramo,status&limit=2'
    );
    if (Array.isArray(paeByName) && paeByName.length === 1) {
      paeStudent = paeByName[0];
    } else if (Array.isArray(paeByName) && paeByName.length > 1 && persona.curso) {
      const mapped = mapOriginCourseTo2027(persona.curso);
      paeStudent = paeByName.find((r) => r.target_course_code === mapped.code) || paeByName[0];
    }
  }

  const found = !!(persona || paeStudent);
  const nombre = (persona && persona.nombre) || (paeStudent && paeStudent.name) || '';
  const cursoActual = (persona && persona.curso) || (paeStudent && paeStudent.origin_course_2026) || '';
  let curso2027 = (paeStudent && paeStudent.target_course_2027) || '';
  if (!curso2027 && cursoActual) {
    const mapped = mapOriginCourseTo2027(cursoActual);
    curso2027 = mapped && mapped.label ? mapped.label : cursoActual;
  }

  return {
    rutNorm,
    rutHash,
    found,
    persona,
    paeStudent,
    nombre,
    cursoActual,
    curso2027,
  };
}

async function storageRequest(pathSuffix, options = {}) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!base || !key) throw new Error('base_no_configurada');

  const url = base.replace(/\/+$/, '') + '/storage/v1/' + pathSuffix.replace(/^\/+/, '');
  const resp = await fetch(url, {
    method: options.method || 'POST',
    headers: Object.assign(
      {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      options.headers || {}
    ),
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = { raw: text };
  }
  if (!resp.ok) {
    const err = new Error('storage_error_' + resp.status);
    err.status = resp.status;
    err.detalle = data;
    throw err;
  }
  return { base: base.replace(/\/+$/, ''), data };
}

/* -------------------------------------------------------------------------- */
/* 1. POST /api/pae/public/lookup — Validación segura por RUT                 */
/* -------------------------------------------------------------------------- */
async function handlePublicLookup(req, res) {
  if (excedeLimite('pae-lookup:' + ipDe(req), 20, 10 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: 'Demasiadas consultas. Espera unos minutos e intenta nuevamente.' });
  }

  const body = cuerpoDe(req);
  if (!body) return res.status(400).json({ ok: false, error: 'Solicitud inválida.' });

  const rutRaw = cleanStr(body.rut, 30);
  if (!rutValido(rutRaw)) {
    return res.status(400).json({ ok: false, error: 'El RUT o documento ingresado no tiene un formato válido.' });
  }

  const info = await resolveStudentByRut(rutRaw);
  if (!info.found) {
    return res.status(200).json({
      ok: true,
      encontrado: false,
      rut_norm: info.rutNorm,
    });
  }

  // Solo devuelve lo mínimo necesario para evitar errores de tipeo (sin datos de contacto ni historial)
  return res.status(200).json({
    ok: true,
    encontrado: true,
    rut_norm: info.rutNorm,
    nombre: info.nombre,
    curso_actual: info.cursoActual,
    curso_2027: info.curso2027,
  });
}

/* -------------------------------------------------------------------------- */
/* 2. POST /api/pae/public/upload-url — Signed Upload URL privada (máx 10 MB) */
/* -------------------------------------------------------------------------- */
async function handlePublicUploadUrl(req, res) {
  if (excedeLimite('pae-upload:' + ipDe(req), 12, 10 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: 'Demasiados intentos de carga. Espera unos minutos.' });
  }

  const body = cuerpoDe(req);
  if (!body) return res.status(400).json({ ok: false, error: 'Solicitud inválida.' });

  const rutRaw = cleanStr(body.rut, 30);
  if (!rutValido(rutRaw)) {
    return res.status(400).json({ ok: false, error: 'Ingresa primero un RUT o documento válido del estudiante.' });
  }

  const mime = cleanStr(body.mime, 80).toLowerCase();
  const ext = ALLOWED_MIMES[mime];
  if (!ext) {
    return res.status(400).json({ ok: false, error: 'Formato no permitido. Adjunta la cartola RSH en PDF, JPG, PNG o WebP.' });
  }

  const size = Number(body.size || 0);
  if (!Number.isFinite(size) || size <= 0 || size > MAX_RSH_BYTES) {
    return res.status(400).json({ ok: false, error: 'El archivo excede el tamaño máximo permitido de 10 MB.' });
  }

  const rutHash = hashRut(normalizarRut(rutRaw));
  const objectPath = `2027/${rutHash}/${crypto.randomUUID()}.${ext}`;

  const { base, data } = await storageRequest(
    `object/upload/sign/${BUCKET_RSH}/${objectPath}`,
    { method: 'POST', body: {} }
  );

  const relativeUrl = data && data.url ? String(data.url) : '';
  if (!relativeUrl) {
    return res.status(502).json({ ok: false, error: 'No se pudo generar el enlace seguro de subida.' });
  }

  const signedUploadUrl = relativeUrl.startsWith('http')
    ? relativeUrl
    : `${base}/storage/v1${relativeUrl.startsWith('/') ? '' : '/'}${relativeUrl}`;

  return res.status(200).json({
    ok: true,
    uploadUrl: signedUploadUrl,
    token: data.token || null,
    path: objectPath,
  });
}

/* -------------------------------------------------------------------------- */
/* 3. POST /api/pae/public/submit — Registro transaccional de postulación     */
/* -------------------------------------------------------------------------- */
async function handlePublicSubmit(req, res) {
  if (excedeLimite('pae-submit:' + ipDe(req), 8, 10 * 60 * 1000)) {
    return res.status(429).json({ ok: false, error: 'Demasiados envíos desde esta conexión. Intenta en unos minutos.' });
  }

  const body = cuerpoDe(req);
  if (!body) return res.status(400).json({ ok: false, error: 'Datos de formulario inválidos.' });

  const rutRaw = cleanStr(body.rut, 30);
  if (!rutValido(rutRaw)) {
    return res.status(400).json({ ok: false, error: 'El RUT o documento del estudiante no es válido.' });
  }

  if (body.acepta_veracidad !== true) {
    return res.status(400).json({ ok: false, error: 'Debes aceptar la declaración de veracidad y consentimiento.' });
  }

  const info = await resolveStudentByRut(rutRaw);
  const nuevoSae = !info.found;

  const nombreDeclarado = info.found
    ? info.nombre
    : cleanStr(body.nombre_declarado, 160);
  const cursoActual = info.found
    ? info.cursoActual
    : cleanStr(body.curso_actual, 80);
  const curso2027 = cleanStr(body.curso_2027 || info.curso2027, 80);

  const apoderadoNombre = cleanStr(body.apoderado_nombre, 160);
  const apoderadoEmail = cleanStr(body.apoderado_email, 160).toLowerCase();
  const apoderadoTelefono = cleanStr(body.apoderado_telefono, 40);
  const comunaLocalidad = cleanStr(body.comuna_localidad, 120);
  const sector = cleanStr(body.sector, 20).toUpperCase();
  const rshTramo = cleanStr(body.rsh_tramo, 20).toUpperCase();
  const ingresoHogar = cleanStr(body.ingreso_hogar_tramo, 20).toUpperCase();

  if (!nombreDeclarado || !curso2027 || !apoderadoNombre || !apoderadoTelefono || !comunaLocalidad) {
    return res.status(400).json({ ok: false, error: 'Completa todos los campos obligatorios del formulario.' });
  }
  if (sector !== 'URBANO' && sector !== 'RURAL') {
    return res.status(400).json({ ok: false, error: 'Selecciona el sector de residencia (Urbano o Rural).' });
  }
  if (!VALID_RSH_TRAMOS.has(rshTramo)) {
    return res.status(400).json({ ok: false, error: 'Selecciona un tramo válido del Registro Social de Hogares.' });
  }
  if (!VALID_INGRESO_TRAMOS.has(ingresoHogar)) {
    return res.status(400).json({ ok: false, error: 'Selecciona un rango válido de ingreso promedio del hogar.' });
  }
  if (apoderadoEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(apoderadoEmail)) {
    return res.status(400).json({ ok: false, error: 'El correo electrónico del apoderado no tiene un formato válido.' });
  }

  // Sanitizar hermanos
  const tieneHermanos = body.tiene_hermanos_liceo === true;
  const hermanosDetalle = [];
  if (tieneHermanos && Array.isArray(body.hermanos_detalle)) {
    for (const h of body.hermanos_detalle.slice(0, 8)) {
      const hNombre = cleanStr(h && h.nombre, 140);
      const hCurso = cleanStr(h && h.curso_2027, 60);
      const hRut = cleanStr(h && h.rut, 30);
      if (hNombre) {
        hermanosDetalle.push({ nombre: hNombre, rut: hRut, curso_2027: hCurso });
      }
    }
  }

  // Sanitizar criterios de vulnerabilidad
  const criterios = [];
  if (Array.isArray(body.criterios_vulnerabilidad)) {
    for (const c of body.criterios_vulnerabilidad) {
      const code = cleanStr(c, 40).toUpperCase();
      if (VALID_CRITERIOS.has(code) && !criterios.includes(code)) {
        criterios.push(code);
      }
    }
  }
  const criterioOtroDetalle = criterios.includes('OTRO') ? cleanStr(body.criterio_otro_detalle, 300) : '';

  // Validar ruta de cartola RSH (debe pertenecer al mismo rutHash, previene manipulación)
  let rshPath = cleanStr(body.rsh_storage_path, 300) || null;
  let rshMime = cleanStr(body.rsh_mime, 80).toLowerCase() || null;
  let rshSize = Number(body.rsh_size_bytes || 0) || null;
  if (rshPath) {
    const expectedPrefix = `2027/${info.rutHash}/`;
    if (!rshPath.startsWith(expectedPrefix) || rshPath.includes('..')) {
      return res.status(400).json({ ok: false, error: 'Referencia de cartola RSH inválida.' });
    }
    if (!ALLOWED_MIMES[rshMime] || !rshSize || rshSize > MAX_RSH_BYTES) {
      return res.status(400).json({ ok: false, error: 'Metadatos de cartola RSH inválidos.' });
    }
  } else {
    rshMime = null;
    rshSize = null;
  }

  const rpcRows = await db('rpc/pae_registrar_postulacion_2027', {
    method: 'POST',
    body: {
      p_rut_norm: info.rutNorm,
      p_rut_hash: info.rutHash,
      p_persona_id: info.persona ? info.persona.id : null,
      p_pae_student_id: info.paeStudent ? info.paeStudent.id : null,
      p_nuevo_sae: nuevoSae,
      p_nombre_declarado: nombreDeclarado,
      p_curso_actual: cursoActual || null,
      p_curso_2027: curso2027,
      p_apoderado_nombre: apoderadoNombre,
      p_apoderado_email: apoderadoEmail || null,
      p_apoderado_telefono: apoderadoTelefono,
      p_comuna_localidad: comunaLocalidad,
      p_sector: sector,
      p_usa_transporte_escolar: body.usa_transporte_escolar === true,
      p_vive_alejado: body.vive_alejado === true,
      p_tiene_hermanos_liceo: tieneHermanos,
      p_hermanos_detalle: hermanosDetalle,
      p_rsh_tramo: rshTramo,
      p_rsh_storage_path: rshPath,
      p_rsh_mime: rshMime,
      p_rsh_size_bytes: rshSize,
      p_criterios_vulnerabilidad: criterios,
      p_criterio_otro_detalle: criterioOtroDetalle || null,
      p_acepta_veracidad: true,
      p_ip_hash: hashIp(ipDe(req)),
    },
  });

  const saved = Array.isArray(rpcRows) && rpcRows[0] ? rpcRows[0] : null;
  if (!saved || !saved.folio) {
    return res.status(500).json({ ok: false, error: 'No se pudo confirmar el registro de la postulación.' });
  }

  // Guardar ingreso_hogar_tramo en columna dedicada (compatible incluso antes de correr el ALTER TABLE)
  if (saved.id && ingresoHogar) {
    try {
      await db('pae_postulaciones_2027?id=eq.' + encodeURIComponent(saved.id), {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: { ingreso_hogar_tramo: ingresoHogar },
      });
    } catch (e) {
      // Si aún no se ejecuta la migración de columna en Supabase, no bloquea el envío
    }
  }

  return res.status(200).json({
    ok: true,
    folio: saved.folio,
    creado_en: saved.creado_en,
    fue_reemplazo: !!saved.fue_reemplazo,
    estudiante: nombreDeclarado,
    curso_2027: curso2027,
    nuevo_sae: nuevoSae,
  });
}

/* -------------------------------------------------------------------------- */
/* 4. GET /api/pae/postulaciones — Panel Dirección/Admin (vista priorización) */
/* -------------------------------------------------------------------------- */
async function handleListPostulaciones(req, res) {
  const auth = await requirePaeRole(req, 'DIRECCION_UTP');
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const soloPostulantes = req.query && req.query.solo_postulantes === '1';
  const query = soloPostulantes
    ? 'pae_priorizacion_2027?postulo_pae_2027=eq.true&order=fecha_postulacion.desc&limit=2000'
    : 'pae_priorizacion_2027?order=postulo_pae_2027.desc,rsh_orden_prioridad.asc,curso_2027.asc&limit=2000';

  const rows = (await db(query)) || [];
  const postulantes = rows.filter((r) => r.postulo_pae_2027);
  const resumen = {
    total_postulaciones: postulantes.length,
    con_cartola_rsh: postulantes.filter((r) => r.tiene_cartola_rsh).length,
    rsh_validados: postulantes.filter((r) => r.rsh_validado).length,
    nuevos_sae: postulantes.filter((r) => r.nuevo_sae).length,
    tramo_0_40: postulantes.filter((r) => r.rsh_tramo === '0-40').length,
    alertas_alimentarias: postulantes.filter((r) => r.alerta_alimentaria).length,
  };

  return res.status(200).json({ estado: 'ok', resumen, rows });
}

/* -------------------------------------------------------------------------- */
/* 5. POST /api/pae/postulaciones/rsh-url — Descarga privada (60 seg)         */
/* -------------------------------------------------------------------------- */
async function handleGetRshSignedUrl(req, res) {
  const auth = await requirePaeRole(req, 'DIRECCION_UTP');
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const body = cuerpoDe(req);
  const postulacionId = cleanStr(body && body.postulacion_id, 60);
  if (!postulacionId) return res.status(400).json({ error: 'falta_postulacion_id' });

  const rows = await db(
    'pae_postulaciones_2027?id=eq.' +
      encodeURIComponent(postulacionId) +
      '&select=id,folio,rsh_storage_path&limit=1'
  );
  const post = Array.isArray(rows) && rows[0] ? rows[0] : null;
  if (!post || !post.rsh_storage_path) {
    return res.status(404).json({ error: 'cartola_no_encontrada' });
  }

  const { base, data } = await storageRequest(
    `object/sign/${BUCKET_RSH}/${post.rsh_storage_path}`,
    { method: 'POST', body: { expiresIn: 60 } }
  );

  const signedPart = data && data.signedURL ? String(data.signedURL) : '';
  if (!signedPart) return res.status(502).json({ error: 'error_firma_cartola' });

  const signedUrl = signedPart.startsWith('http')
    ? signedPart
    : `${base}/storage/v1${signedPart.startsWith('/') ? '' : '/'}${signedPart}`;

  await logPaeAudit({
    actorRutHash: auth.persona.rut_hash,
    actorName: auth.persona.nombre,
    action: 'DESCARGA_CARTOLA_RSH',
    entityType: 'pae_postulaciones_2027',
    entityId: post.folio,
    details: { postulacion_id: post.id },
  });

  return res.status(200).json({ estado: 'ok', signedUrl, expiresIn: 60 });
}

/* -------------------------------------------------------------------------- */
/* 6. PATCH /api/pae/postulaciones/validar — Validación RSH / Estado          */
/* -------------------------------------------------------------------------- */
async function handleValidatePostulacion(req, res) {
  const auth = await requirePaeRole(req, 'DIRECCION_UTP');
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const body = cuerpoDe(req);
  const postulacionId = cleanStr(body && body.postulacion_id, 60);
  if (!postulacionId) return res.status(400).json({ error: 'falta_postulacion_id' });

  const patch = { actualizado_en: new Date().toISOString() };
  if (typeof body.rsh_validado === 'boolean') {
    patch.rsh_validado = body.rsh_validado;
    patch.rsh_validado_por = body.rsh_validado ? auth.persona.nombre : null;
    patch.rsh_validado_en = body.rsh_validado ? new Date().toISOString() : null;
  }
  if (body.estado_revision) {
    const est = cleanStr(body.estado_revision, 20).toUpperCase();
    if (['RECIBIDA', 'VALIDADA', 'OBSERVADA', 'RECHAZADA'].includes(est)) {
      patch.estado_revision = est;
    }
  }
  if (body.observacion_interna !== undefined) {
    patch.observacion_interna = cleanStr(body.observacion_interna, 500) || null;
  }

  const updated = await db(
    'pae_postulaciones_2027?id=eq.' + encodeURIComponent(postulacionId),
    { method: 'PATCH', body: patch }
  );

  await logPaeAudit({
    actorRutHash: auth.persona.rut_hash,
    actorName: auth.persona.nombre,
    action: 'VALIDACION_POSTULACION_PAE',
    entityType: 'pae_postulaciones_2027',
    entityId: postulacionId,
    details: patch,
  });

  return res.status(200).json({ estado: 'ok', postulacion: Array.isArray(updated) ? updated[0] : null });
}

async function handlePostulacionRoute(route, req, res) {
  if (route === 'public/lookup' && req.method === 'POST') return handlePublicLookup(req, res);
  if (route === 'public/upload-url' && req.method === 'POST') return handlePublicUploadUrl(req, res);
  if (route === 'public/submit' && req.method === 'POST') return handlePublicSubmit(req, res);
  if (route === 'postulaciones' && req.method === 'GET') return handleListPostulaciones(req, res);
  if (route === 'postulaciones/rsh-url' && req.method === 'POST') return handleGetRshSignedUrl(req, res);
  if (route === 'postulaciones/validar' && req.method === 'PATCH') return handleValidatePostulacion(req, res);
  return null;
}

module.exports = { handlePostulacionRoute };
