# Esquema de Archivos en `/data/`

1. **`configuracion_cupos_2027.json`**: Contiene `presupuesto_2027` (`284` totales, `40` NT1/NT2, `244` bolsa distribuible, `34` inicial en 1ºB), `parametros_corte_default` y el arreglo `cursos_2027` (cuya suma inicial cuadra exactamente en `244`).
2. **`ranking_meritocracia_2026.json` / `.csv`**: Contiene `activos_5b_3m` (177 estudiantes con `course`, `run`, `name`, `habiles`, `almuerzos`, `D`, `A`, `B`, `C`, `E_orig`, `aprov`, `indice`, `prioridad`, `per_month`), `egresados_4m_2026` (11), `retirados_excluidos` (11), `no_beneficiarios` (59) y `caso_e_resueltos` (104).
3. **`lirmi_resumen_1b_4b_2026.json` / `.csv`**: 138 estudiantes de `1º Básico A` a `4º Básico A` 2026 con `curso_2027`, `posicion_lirmi`, `estudiante`, `inj_ano`, `just_ano`, `tot_ano`, `inj_s2`, `just_s2`, `tot_s2`, `alerta_continuidad`.
4. **`lirmi_inasistencias_2026.csv`**: 8.213 filas detalladas por fecha con `Curso`, `curso_norm`, `Apellido paterno`, `Apellido materno`, `Nombres`, `estudiante_norm`, `fecha`, `estado_justificacion`, `Motivo justificación`, `Justificado por`.
5. **`calendario_dias_habiles_2026.json`**: Los 77 días hábiles del 2º semestre 2026 (`2026-06-30` a `2026-12-04`) y el catálogo de tipos de bloqueos y anomalías operativas con sus reglas de cuadre.
