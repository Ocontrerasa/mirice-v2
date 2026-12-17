# Reglas de Negocio y Fórmulas — PAE JUNAEB 2027

## 1. Presupuesto de Cupos 2027
- **Cupos Totales Establecimiento:** `284` (editable).
- **Reserva NT1 + NT2:** `40` (editable, fuera del ranking).
- **Bolsa Distribuible (1º Básico a 4º Medio):** `284 - 40 = 244`.
- **Traspaso 4º Medio 2026 → 1º Básico 2027:** 4º Medio 2026 libera `11` cupos al egresar, pero 1º Básico 2027 requiere `33–35` cupos (brecha de `22–24` cupos que se absorben dentro de los `244`, dejando `209–211` cupos para 2º Básico a 4º Medio).

## 2. Fórmulas de Ranking de Meritocracia (6º Básico a 4º Medio 2027)
- `Denominador Efectivo = max(1, Días Hábiles Efectivos - Caso A)`
- `% Aprovechamiento Real = min(1.0, Caso D / Denominador Efectivo)`
- `Índice de Meritocracia = max(0.0, (% Aprovechamiento Real * 100) - (Caso C * 2.0) - (Caso B * 0.5))`
- **Categorías:**
  - `>= 80.0`: Prioridad Alta
  - `50.0 – 79.9`: Prioridad Media
  - `< 50.0`: Revisar Cupo
- **Regla "Manda Lirmi" (Caso E):** Si un alumno figura ausente en Lirmi y presente en JUNAEB el mismo día, manda Lirmi (`JUSTIFICADA` → Caso A; `INJUSTIFICADA` → Caso B).

## 3. Regla de Selección 2º a 5º Básico 2027 (Lirmi)
- Prioridad automática `#1` para estudiantes matriculados con `0` faltas en el año (no aparecen en el archivo de inasistencias de Lirmi).
- Luego se ordena ascendentemente por: `inj_ano` → `tot_ano` → `inj_s2` → orden alfabético.

## 4. Conflictos de Cupo y Cuadre de Anomalías Operativas
- Cualquier inserción o modificación manual que supere el cupo de un curso o desplace a un estudiante mejor ubicado en el ranking debe abrir el **Modal de Conflicto de Cupo** comparando al estudiante entrante contra el estudiante de corte.
- Los bloqueos de calendario (`FERIADO`, `SIN_CLASES`, `SUSPENSION_CLASES`) y anomalías (`CORTE_LUZ`, `CORTE_AGUA`, `REDUCCION_JORNADA`, `SALIDA_ANTICIPADA`) ajustan automáticamente `Días Hábiles Efectivos` o anulan penalizaciones de `Caso C` según la regla elegida, recalculando el ranking y dejando registro en la bitácora de auditoría.
