-- ============================================================================
-- MIRICE 2027 — ESQUEMA FASE 1: POSTULACIÓN PAE (JUNAEB) 2027 Y RSH
-- Liceo de Huara • SLEP Tamarugal
--
-- Instrucciones:
--   Ejecutar completo en Supabase → SQL Editor → Run.
--   100% aditivo (prefijo pae_*), idempotente (IF NOT EXISTS / OR REPLACE),
--   con RLS activado y CERO políticas públicas (acceso exclusivo vía
--   /api/pae/* con service_role). No modifica ni sobrescribe personas ni
--   pae_students (respaldo histórico de Lirmi 100% intacto).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tabla principal: pae_postulaciones_2027
-- ----------------------------------------------------------------------------
create table if not exists pae_postulaciones_2027 (
  id                       uuid primary key default gen_random_uuid(),
  folio                    text unique not null
                             default ('PAE27-' || to_char(now() at time zone 'America/Santiago', 'YYYYMMDD') || '-' ||
                                      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),

  -- Identificación del estudiante (vínculo sin sobrescribir tablas maestras)
  rut_norm                 text not null,           -- RUT/IPE normalizado sin puntos ni guion (ej: 22345678K)
  rut_hash                 text not null,           -- SHA-256(MIRICE_PEPPER | rut_norm) para cruce con personas
  persona_id               uuid references personas(id) on delete set null,
  pae_student_id           uuid references pae_students(id) on delete set null,
  nuevo_sae                boolean not null default false,
  nombre_declarado         text not null,
  curso_actual             text,
  curso_2027               text not null,

  -- Contacto actualizado del apoderado/tutor (no pisa personas.email/telefono)
  apoderado_nombre         text not null,
  apoderado_email          text,
  apoderado_telefono       text not null,

  -- Residencia, traslado y hermanos en el establecimiento
  comuna_localidad         text not null,
  sector                   text not null check (sector in ('URBANO', 'RURAL')),
  usa_transporte_escolar   boolean not null default false,
  vive_alejado             boolean not null default false,
  tiene_hermanos_liceo     boolean not null default false,
  hermanos_detalle         jsonb not null default '[]'::jsonb, -- [{nombre, rut, curso_2027}]

  -- Registro Social de Hogares (RSH), ingreso promedio y cartola privada
  rsh_tramo                text not null
                             check (rsh_tramo in ('0-40','41-50','51-60','61-70','71-80','81-90','91-100','NO_SABE')),
  ingreso_hogar_tramo      text
                             check (ingreso_hogar_tramo is null or ingreso_hogar_tramo in ('SIN_INGRESOS','MENOS_600K','600K_1M','1M_2M','MAS_2M')),
  rsh_storage_path         text,                    -- ruta interna en bucket privado pae-rsh-2027
  rsh_mime                 text,
  rsh_size_bytes           integer,
  rsh_validado             boolean not null default false,
  rsh_validado_por         text,
  rsh_validado_en          timestamptz,

  -- Criterios de vulnerabilidad (códigos normalizados)
  criterios_vulnerabilidad jsonb not null default '[]'::jsonb,
  criterio_otro_detalle    text,

  -- Declaración obligatoria y consentimiento (Ley 19.628)
  acepta_veracidad         boolean not null check (acepta_veracidad = true),

  -- Control de duplicados (versionamiento por RUT) y flujo de revisión
  es_vigente               boolean not null default true,
  reemplazada_por_folio    text,
  estado_revision          text not null default 'RECIBIDA'
                             check (estado_revision in ('RECIBIDA', 'VALIDADA', 'OBSERVADA', 'RECHAZADA')),
  observacion_interna      text,

  -- Metadatos técnicos (sin IP plana)
  ip_hash                  text,
  creado_en                timestamptz not null default now(),
  actualizado_en           timestamptz not null default now()
);

-- Migración idempotente de columna ingreso_hogar_tramo (por si la tabla ya existía)
alter table pae_postulaciones_2027
  add column if not exists ingreso_hogar_tramo text
  check (ingreso_hogar_tramo is null or ingreso_hogar_tramo in ('SIN_INGRESOS','MENOS_600K','600K_1M','1M_2M','MAS_2M'));

-- Exactamente 1 postulación vigente por RUT; envíos previos quedan en historial
create unique index if not exists pae_post_2027_rut_vigente_uidx
  on pae_postulaciones_2027 (rut_hash)
  where es_vigente = true;

create index if not exists pae_post_2027_rut_norm_idx on pae_postulaciones_2027 (rut_norm);
create index if not exists pae_post_2027_persona_idx on pae_postulaciones_2027 (persona_id);
create index if not exists pae_post_2027_student_idx on pae_postulaciones_2027 (pae_student_id);
create index if not exists pae_post_2027_curso_idx on pae_postulaciones_2027 (curso_2027);
create index if not exists pae_post_2027_estado_idx on pae_postulaciones_2027 (estado_revision);
create index if not exists pae_post_2027_creado_idx on pae_postulaciones_2027 (creado_en desc);

-- RLS estricto: CERO políticas públicas (ni anon ni authenticated leen/escriben directo)
alter table pae_postulaciones_2027 enable row level security;

-- ----------------------------------------------------------------------------
-- 2. Función transaccional para registrar postulación (manejo atómico de duplicados)
--    Solo invocable desde el servidor con service_role.
-- ----------------------------------------------------------------------------
create or replace function pae_registrar_postulacion_2027(
  p_rut_norm                 text,
  p_rut_hash                 text,
  p_persona_id               uuid,
  p_pae_student_id           uuid,
  p_nuevo_sae                boolean,
  p_nombre_declarado         text,
  p_curso_actual             text,
  p_curso_2027               text,
  p_apoderado_nombre         text,
  p_apoderado_email          text,
  p_apoderado_telefono       text,
  p_comuna_localidad         text,
  p_sector                   text,
  p_usa_transporte_escolar   boolean,
  p_vive_alejado             boolean,
  p_tiene_hermanos_liceo     boolean,
  p_hermanos_detalle         jsonb,
  p_rsh_tramo                text,
  p_rsh_storage_path         text,
  p_rsh_mime                 text,
  p_rsh_size_bytes           integer,
  p_criterios_vulnerabilidad jsonb,
  p_criterio_otro_detalle    text,
  p_acepta_veracidad         boolean,
  p_ip_hash                  text
)
returns table (
  id             uuid,
  folio          text,
  creado_en      timestamptz,
  fue_reemplazo  boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_folio         text;
  v_prev_count    integer := 0;
  v_new_id        uuid;
  v_new_created   timestamptz;
begin
  v_folio := 'PAE27-' || to_char(now() at time zone 'America/Santiago', 'YYYYMMDD') || '-' ||
             upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  -- Desactivar versión anterior vigente del mismo RUT (conservando historial)
  update pae_postulaciones_2027
     set es_vigente = false,
         reemplazada_por_folio = v_folio,
         actualizado_en = now()
   where rut_hash = p_rut_hash
     and es_vigente = true;

  get diagnostics v_prev_count = row_count;

  -- Insertar nueva postulación vigente
  insert into pae_postulaciones_2027 (
    folio, rut_norm, rut_hash, persona_id, pae_student_id, nuevo_sae,
    nombre_declarado, curso_actual, curso_2027,
    apoderado_nombre, apoderado_email, apoderado_telefono,
    comuna_localidad, sector, usa_transporte_escolar, vive_alejado,
    tiene_hermanos_liceo, hermanos_detalle,
    rsh_tramo, rsh_storage_path, rsh_mime, rsh_size_bytes,
    criterios_vulnerabilidad, criterio_otro_detalle,
    acepta_veracidad, es_vigente, ip_hash
  ) values (
    v_folio, p_rut_norm, p_rut_hash, p_persona_id, p_pae_student_id, coalesce(p_nuevo_sae, false),
    p_nombre_declarado, p_curso_actual, p_curso_2027,
    p_apoderado_nombre, nullif(trim(coalesce(p_apoderado_email, '')), ''), p_apoderado_telefono,
    p_comuna_localidad, p_sector, coalesce(p_usa_transporte_escolar, false), coalesce(p_vive_alejado, false),
    coalesce(p_tiene_hermanos_liceo, false), coalesce(p_hermanos_detalle, '[]'::jsonb),
    p_rsh_tramo, p_rsh_storage_path, p_rsh_mime, p_rsh_size_bytes,
    coalesce(p_criterios_vulnerabilidad, '[]'::jsonb), nullif(trim(coalesce(p_criterio_otro_detalle, '')), ''),
    p_acepta_veracidad, true, p_ip_hash
  )
  returning pae_postulaciones_2027.id, pae_postulaciones_2027.creado_en
       into v_new_id, v_new_created;

  -- Registrar en bitácora inmutable PAE
  insert into pae_audit_logs (
    id, actor_rut_hash, actor_name, action, entity_type, entity_id, details
  ) values (
    gen_random_uuid(),
    p_rut_hash,
    p_apoderado_nombre,
    case when v_prev_count > 0 then 'POSTULACION_REEMPLAZADA' else 'POSTULACION_CREADA' end,
    'pae_postulaciones_2027',
    v_folio,
    jsonb_build_object(
      'nuevo_sae', coalesce(p_nuevo_sae, false),
      'curso_2027', p_curso_2027,
      'rsh_tramo', p_rsh_tramo,
      'tiene_cartola', (p_rsh_storage_path is not null)
    )
  );

  return query select v_new_id, v_folio, v_new_created, (v_prev_count > 0);
end;
$$;

revoke all on function pae_registrar_postulacion_2027(
  text, text, uuid, uuid, boolean, text, text, text, text, text, text,
  text, text, boolean, boolean, boolean, jsonb, text, text, text, integer,
  jsonb, text, boolean, text
) from public, anon, authenticated;

grant execute on function pae_registrar_postulacion_2027(
  text, text, uuid, uuid, boolean, text, text, text, text, text, text,
  text, text, boolean, boolean, boolean, jsonb, text, text, text, integer,
  jsonb, text, boolean, text
) to service_role;

-- ----------------------------------------------------------------------------
-- 3. Bucket PRIVADO en Supabase Storage para Cartolas RSH (máx. 10 MB)
--    Sin políticas públicas: subida solo por Signed Upload URL y descarga solo
--    por Signed Download URL temporal (60s) para Dirección / Admin PAE.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pae-rsh-2027',
  'pae-rsh-2027',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 4. Vista unificada para priorización y cruce (Lirmi + Comedor JUNAEB + PAE 2027)
--    Respeta 100% el respaldo histórico de personas y pae_students.
-- ----------------------------------------------------------------------------
drop view if exists pae_priorizacion_2027;
create view pae_priorizacion_2027
with (security_invoker = true) as
with post_vigentes as (
  select *
    from pae_postulaciones_2027
   where es_vigente = true
)
-- A) Estudiantes presentes en la base PAE (2° Básico a 4° Medio / Lirmi + Meritocracia)
select
  ps.id                                                        as pae_student_id,
  coalesce(pv.persona_id, per.id)                              as persona_id,
  pv.id                                                        as postulacion_id,
  coalesce(pv.folio, null)                                     as folio_postulacion,
  (pv.id is not null)                                          as postulo_pae_2027,
  coalesce(pv.nuevo_sae, false)                                as nuevo_sae,
  coalesce(pv.rut_norm, ps.run)                                as rut_norm,
  ps.name                                                      as nombre_lirmi,
  coalesce(pv.nombre_declarado, ps.name)                       as nombre_efectivo,
  ps.origin_course_2026                                        as curso_2026,
  coalesce(ps.target_course_2027, pv.curso_2027)               as curso_2027,
  ps.target_course_code                                        as codigo_curso_2027,
  ps.tramo                                                     as tramo_pae,
  ps.status                                                    as estado_base,

  -- Contacto: original Lirmi intacto vs actualizado por apoderado
  per.email                                                    as email_lirmi,
  per.telefono                                                 as telefono_lirmi,
  pv.apoderado_nombre                                          as apoderado_nombre_pae,
  pv.apoderado_email                                           as email_actualizado_pae,
  pv.apoderado_telefono                                        as telefono_actualizado_pae,
  coalesce(pv.apoderado_email, per.email)                      as email_efectivo,
  coalesce(pv.apoderado_telefono, per.telefono)                as telefono_efectivo,

  -- Residencia y hermanos
  pv.comuna_localidad,
  pv.sector,
  pv.usa_transporte_escolar,
  pv.vive_alejado,
  pv.tiene_hermanos_liceo,
  jsonb_array_length(coalesce(pv.hermanos_detalle, '[]'::jsonb)) as cantidad_hermanos_liceo,
  pv.hermanos_detalle,

  -- RSH y vulnerabilidad
  pv.rsh_tramo,
  pv.ingreso_hogar_tramo,
  case pv.rsh_tramo
    when '0-40'    then 1
    when '41-50'   then 2
    when '51-60'   then 3
    when '61-70'   then 4
    when '71-80'   then 5
    when '81-90'   then 6
    when '91-100'  then 7
    when 'NO_SABE' then 8
    else 99
  end                                                          as rsh_orden_prioridad,
  (pv.rsh_storage_path is not null)                            as tiene_cartola_rsh,
  pv.rsh_storage_path,
  pv.rsh_validado,
  pv.criterios_vulnerabilidad,
  jsonb_array_length(coalesce(pv.criterios_vulnerabilidad, '[]'::jsonb)) as conteo_criterios,
  (coalesce(pv.criterios_vulnerabilidad, '[]'::jsonb) ? 'ALERGIA_CELIAQUIA') as alerta_alimentaria,
  pv.criterio_otro_detalle,
  pv.estado_revision,
  pv.creado_en                                                 as fecha_postulacion,

  -- Métricas asistencia Lirmi (2° a 5° Básico)
  ps.inj_ano,
  ps.just_ano,
  ps.tot_ano,
  ps.inj_s2,
  ps.alerta_continuidad,

  -- Métricas ranking comedor JUNAEB (6° Básico a 4° Medio)
  ps.habiles,
  ps.almuerzos,
  ps.aprov,
  ps.indice,
  ps.prioridad,
  ps.rank_position,
  ps.selection_state
from pae_students ps
left join post_vigentes pv
       on pv.pae_student_id = ps.id
left join personas per
       on per.id = pv.persona_id
where ps.deleted_at is null

union all

-- B) Postulantes nuevos SAE 2027 o estudiantes sin fila previa en pae_students (ej. 1° Básico)
select
  null::uuid                                                   as pae_student_id,
  pv.persona_id                                                as persona_id,
  pv.id                                                        as postulacion_id,
  pv.folio                                                     as folio_postulacion,
  true                                                         as postulo_pae_2027,
  pv.nuevo_sae                                                 as nuevo_sae,
  pv.rut_norm                                                  as rut_norm,
  per.nombre                                                   as nombre_lirmi,
  pv.nombre_declarado                                          as nombre_efectivo,
  coalesce(pv.curso_actual, per.curso)                         as curso_2026,
  pv.curso_2027                                                as curso_2027,
  null::text                                                   as codigo_curso_2027,
  case when pv.nuevo_sae then 'NUEVO_SAE_2027' else 'SIN_CRUCE_PAE' end as tramo_pae,
  case when pv.nuevo_sae then 'Nuevo SAE' else 'Pendiente cruce' end    as estado_base,

  per.email                                                    as email_lirmi,
  per.telefono                                                 as telefono_lirmi,
  pv.apoderado_nombre                                          as apoderado_nombre_pae,
  pv.apoderado_email                                           as email_actualizado_pae,
  pv.apoderado_telefono                                        as telefono_actualizado_pae,
  coalesce(pv.apoderado_email, per.email)                      as email_efectivo,
  coalesce(pv.apoderado_telefono, per.telefono)                as telefono_efectivo,

  pv.comuna_localidad,
  pv.sector,
  pv.usa_transporte_escolar,
  pv.vive_alejado,
  pv.tiene_hermanos_liceo,
  jsonb_array_length(coalesce(pv.hermanos_detalle, '[]'::jsonb)) as cantidad_hermanos_liceo,
  pv.hermanos_detalle,

  pv.rsh_tramo,
  pv.ingreso_hogar_tramo,
  case pv.rsh_tramo
    when '0-40'    then 1
    when '41-50'   then 2
    when '51-60'   then 3
    when '61-70'   then 4
    when '71-80'   then 5
    when '81-90'   then 6
    when '91-100'  then 7
    when 'NO_SABE' then 8
    else 99
  end                                                          as rsh_orden_prioridad,
  (pv.rsh_storage_path is not null)                            as tiene_cartola_rsh,
  pv.rsh_storage_path,
  pv.rsh_validado,
  pv.criterios_vulnerabilidad,
  jsonb_array_length(coalesce(pv.criterios_vulnerabilidad, '[]'::jsonb)) as conteo_criterios,
  (coalesce(pv.criterios_vulnerabilidad, '[]'::jsonb) ? 'ALERGIA_CELIAQUIA') as alerta_alimentaria,
  pv.criterio_otro_detalle,
  pv.estado_revision,
  pv.creado_en                                                 as fecha_postulacion,

  null::integer                                                as inj_ano,
  null::integer                                                as just_ano,
  null::integer                                                as tot_ano,
  null::integer                                                as inj_s2,
  null::boolean                                                as alerta_continuidad,

  null::integer                                                as habiles,
  null::integer                                                as almuerzos,
  null::numeric                                                as aprov,
  null::numeric                                                as indice,
  null::text                                                   as prioridad,
  null::integer                                                as rank_position,
  'PENDIENTE'::text                                            as selection_state
from post_vigentes pv
left join personas per
       on per.id = pv.persona_id
where pv.pae_student_id is null;
