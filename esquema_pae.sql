-- ============================================================================
-- MIRICE 2026/2027 — ESQUEMA AISLADO MÓDULO PAE JUNAEB 2027
-- Liceo de Huara • SLEP Tamarugal
--
-- Instrucciones:
--   Ejecutar en Supabase → SQL Editor → Run.
--   100% aditivo (prefijo pae_*), idempotente (IF NOT EXISTS) y con RLS
--   activado sin políticas públicas (acceso exclusivo vía /api/pae/* con
--   service_role). No modifica ni altera ninguna tabla existente de MiRice.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. pae_user_permissions — Control de acceso exclusivo por funcionario
--    Por defecto ningún funcionario tiene acceso (SIN_ACCESO).
-- ----------------------------------------------------------------------------
create table if not exists pae_user_permissions (
  id                  uuid primary key,
  persona_id          uuid references personas(id) on delete cascade,
  rut_hash            text unique not null,
  pae_role            text not null default 'SIN_ACCESO'
                        check (pae_role in ('SIN_ACCESO','CONSULTA_INSPECTORIA','DIRECCION_UTP','ADMIN_PAE')),
  granted_by_rut_hash text,
  updated_at          timestamptz not null default now(),
  version             integer not null default 1,
  source_env          text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at          timestamptz,
  sync_state          text not null default 'SYNCED'
);

create index if not exists pae_user_permissions_rut_idx on pae_user_permissions (rut_hash);
alter table pae_user_permissions enable row level security;

-- ----------------------------------------------------------------------------
-- 2. pae_budget_config — Techo presupuestario 2027 (284 / 40 / 244)
-- ----------------------------------------------------------------------------
create table if not exists pae_budget_config (
  id                      uuid primary key,
  year                    integer unique not null default 2027,
  total_quotas            integer not null default 284,
  nt_reserve              integer not null default 40,
  first_grade_quotas      integer not null default 34,
  released_4m_2026        integer not null default 11,
  max_unjustified_2b_5b   integer not null default 999,
  min_merit_index_6b_4m   numeric not null default 0,
  cutoff_rule             text not null default 'RESPETAR_CUPO_DEFINITIVO',
  publish_mode            text not null default 'BORRADOR' check (publish_mode in ('BORRADOR','OFICIAL')),
  published_at            timestamptz,
  updated_at              timestamptz not null default now(),
  version                 integer not null default 1,
  source_env              text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at              timestamptz,
  sync_state              text not null default 'SYNCED'
);

alter table pae_budget_config enable row level security;

-- ----------------------------------------------------------------------------
-- 3. pae_course_quotas — Distribución de cupos por curso 2027
-- ----------------------------------------------------------------------------
create table if not exists pae_course_quotas (
  id                  uuid primary key,
  code                text unique not null,
  course_2027         text not null,
  origin_2026         text not null,
  criteria            text not null,
  initial_demand      integer not null default 0,
  assigned_quota      integer not null default 0,
  applicants_in_base  integer not null default 0,
  sort_order          integer not null default 0,
  updated_at          timestamptz not null default now(),
  version             integer not null default 1,
  source_env          text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at          timestamptz,
  sync_state          text not null default 'SYNCED'
);

create index if not exists pae_course_quotas_order_idx on pae_course_quotas (sort_order);
alter table pae_course_quotas enable row level security;

-- ----------------------------------------------------------------------------
-- 4. pae_students — Nómina unificada PAE 2026/2027 (Lirmi + Meritocracia + 1ºB)
-- ----------------------------------------------------------------------------
create table if not exists pae_students (
  id                      uuid primary key,
  student_key             text unique not null,
  run                     text,
  name                    text not null,
  name_norm               text not null,
  origin_course_2026      text,
  target_course_2027      text,
  target_course_code      text,
  section_division        text,
  tramo                   text not null,
  status                  text not null default 'Activo',
  manual_entry            boolean not null default false,
  zero_absences_priority  boolean not null default false,

  -- Criterio Lirmi 2º a 5º Básico
  inj_ano                 integer not null default 0,
  just_ano                integer not null default 0,
  tot_ano                 integer not null default 0,
  inj_s2                  integer not null default 0,
  just_s2                 integer not null default 0,
  tot_s2                  integer not null default 0,
  alerta_continuidad      boolean not null default false,

  -- Criterio Meritocracia 6º Básico a 4º Medio
  habiles                 integer not null default 77,
  almuerzos               integer not null default 0,
  caso_d                  integer not null default 0,
  caso_a                  integer not null default 0,
  caso_b                  integer not null default 0,
  caso_c                  integer not null default 0,
  caso_e_orig             integer not null default 0,
  aprov                   numeric not null default 0,
  indice                  numeric not null default 0,
  prioridad               text,
  per_month               jsonb not null default '{}'::jsonb,
  caso_e_resueltos        jsonb not null default '[]'::jsonb,
  notes                   text,

  selection_state         text not null default 'PENDIENTE',
  rank_position           integer,

  updated_at              timestamptz not null default now(),
  version                 integer not null default 1,
  source_env              text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at              timestamptz,
  sync_state              text not null default 'SYNCED'
);

create index if not exists pae_students_course_idx on pae_students (target_course_code);
create index if not exists pae_students_tramo_idx on pae_students (tramo);
create index if not exists pae_students_name_norm_idx on pae_students (name_norm);
alter table pae_students enable row level security;

-- ----------------------------------------------------------------------------
-- 5. pae_manual_exceptions — Excepciones directivas, reemplazos y cambios
-- ----------------------------------------------------------------------------
create table if not exists pae_manual_exceptions (
  id                    uuid primary key,
  student_id            uuid references pae_students(id) on delete cascade,
  course_code           text not null,
  resolution_type       text not null,
  causal                text,
  reason                text,
  displaced_student_id  uuid,
  created_by_rut_hash   text,
  created_by_name       text,
  active                boolean not null default true,
  updated_at            timestamptz not null default now(),
  version               integer not null default 1,
  source_env            text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at            timestamptz,
  sync_state            text not null default 'SYNCED'
);

create index if not exists pae_manual_exceptions_student_idx on pae_manual_exceptions (student_id);
alter table pae_manual_exceptions enable row level security;

-- ----------------------------------------------------------------------------
-- 6. pae_calendar_anomalies — Días hábiles, bloqueos y anomalías operativas
-- ----------------------------------------------------------------------------
create table if not exists pae_calendar_anomalies (
  id                      uuid primary key,
  event_kind              text not null,
  event_type              text not null,
  date_from               date not null,
  date_to                 date not null,
  scope                   text not null default 'GLOBAL',
  target_courses          jsonb not null default '[]'::jsonb,
  rule                    text not null default 'SOLO_REGISTRO',
  description             text,
  affected_caso_c_count   integer not null default 0,
  created_by_rut_hash     text,
  updated_at              timestamptz not null default now(),
  version                 integer not null default 1,
  source_env              text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at              timestamptz,
  sync_state              text not null default 'SYNCED'
);

create index if not exists pae_calendar_dates_idx on pae_calendar_anomalies (date_from, date_to);
alter table pae_calendar_anomalies enable row level security;

-- ----------------------------------------------------------------------------
-- 7. pae_audit_logs — Bitácora inmutable de cambios y permisos PAE
-- ----------------------------------------------------------------------------
create table if not exists pae_audit_logs (
  id              uuid primary key,
  actor_rut_hash  text,
  actor_name      text,
  action          text not null,
  entity_type     text not null,
  entity_id       text,
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1,
  source_env      text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  deleted_at      timestamptz,
  sync_state      text not null default 'SYNCED'
);

create index if not exists pae_audit_created_idx on pae_audit_logs (created_at desc);
alter table pae_audit_logs enable row level security;

-- ----------------------------------------------------------------------------
-- 8. pae_sync_runs — Historial de sincronizaciones Local <-> Remoto y Rollback
-- ----------------------------------------------------------------------------
create table if not exists pae_sync_runs (
  id              uuid primary key,
  direction       text not null,
  actor_rut_hash  text,
  source_env      text not null default 'REMOTE' check (source_env in ('LOCAL','REMOTE')),
  status          text not null default 'COMPLETED',
  summary         jsonb not null default '{}'::jsonb,
  snapshot_before jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1,
  deleted_at      timestamptz,
  sync_state      text not null default 'SYNCED'
);

create index if not exists pae_sync_created_idx on pae_sync_runs (created_at desc);
alter table pae_sync_runs enable row level security;
