# Instructivo de Uso — Módulo SIGE-PAE JUNAEB 2027 (`MiRice`)

**Establecimiento:** Liceo de Huara • SLEP Tamarugal  
**Acceso oficial:** https://liceohuara.mirice.cl/pae  
**Consola de permisos:** https://liceohuara.mirice.cl/admin

---

## 1. Acceso y Permisos de Funcionarios

El módulo PAE es **privado y de acceso restringido** debido a la sensibilidad de los RUN y nóminas JUNAEB. Por defecto, ningún funcionario tiene acceso (`SIN_ACCESO`).

### Cómo otorgar o revocar acceso (Solo Superadministrador)
1. Ingresa a **https://liceohuara.mirice.cl/admin** con tu RUT y clave de Superadministrador.
2. Baja hasta la tarjeta **"🍽️ Acceso Módulo PAE JUNAEB 2027"**.
3. Busca al funcionario por nombre o cargo y selecciona su rol:
   - **`SIN_ACCESO`**: Bloqueado (valor por defecto; al intentar entrar a `/pae` muestra pantalla `403 Acceso Restringido`).
   - **`CONSULTA_INSPECTORIA`**: Solo búsqueda rápida de beneficiarios por curso, lista de espera y consulta de fichas. No edita cupos ni excepciones.
   - **`DIRECCION_UTP`**: Lectura completa, revisión de cupos, exportación CSV/Excel, actas PDF y bitácora de auditoría.
   - **`ADMIN_PAE`**: Control total (edición de cupos, rebalanceo, agregar/retirar estudiantes, excepciones directivas, calendario/anomalías, importación, publicación oficial y sincronización Local ↔ Remoto).
4. Haz clic en **Guardar**. Cada cambio queda registrado en `pae_audit_logs`.

### Cómo ingresar al módulo
- **Desde MiRice (solo administradores `panel_admin`):** Al iniciar sesión en https://liceohuara.mirice.cl/, aparece la pestaña **🍽️ PAE** junto a **Orientador RICE**, ingresando directo sin volver a digitar credenciales.
- **Acceso directo (cualquier funcionario autorizado):** Entrando a https://liceohuara.mirice.cl/pae con su RUT y clave de funcionario MiRice.

---

## 2. Semáforo de Balance Presupuestario (`284 / 40 / 244`)

En la barra superior fija se muestra el balance en tiempo real:
- **Cupos Totales Establecimiento 2027:** `284` (editable por `ADMIN_PAE`).
- **Reserva Fija NT1 + NT2:** `40` (editable, fuera del ranking).
- **Bolsa Distribuible (`1º Básico` a `4º Medio`):** `244` (`Totales - Reserva NT`).

Estados del semáforo:
- **Verde (`CUADRADO`):** La suma de cupos entre `1ºB` y `4ºM` es exactamente `244`.
- **Ámbar (`Faltan X`):** Quedan cupos por asignar (`< 244`).
- **Rojo (`Exceso +X`):** Se supera el techo de `244`. Permite simular en **Borrador**, pero **bloquea** publicar como **Nómina Oficial** y realizar Push oficial.

---

## 3. Pestañas y Funciones del Módulo

### A. 📋 Nóminas y Búsqueda
- **Tarjetas de curso cliqueables:** Haz clic en cualquier tarjeta de curso para filtrar la tabla de estudiantes a ese curso. Vuelve a hacer clic para ver todos los cursos.
- **Edición rápida de cupos (`ADMIN_PAE`):** Usa **`-`**, **`+`** o el campo numérico dentro de cada tarjeta para ajustar los cupos del curso; el sistema recalcula al instante **Seleccionados**, **Lista de Espera** y el **Semáforo**.
- **Filtros:** Búsqueda instantánea por nombre o RUN (sin sensibilidad a tildes) y selector de vista:
  - *Seleccionados 2027*
  - *Lista de Espera 2027*
  - *Base Histórica / Egresados / Retirados 2026*
  - *No Beneficiarios 2026*
- **Botón `Ficha`:** Muestra el detalle disponible del estudiante (desglose mensual `Julio` a `Nov-Dic` y Casos E resueltos por regla *"Manda Lirmi"*).
- **Botón `Retirar` (`ADMIN_PAE`):** Marca al estudiante como retirado y libera su cupo automáticamente.
- **Botón `A/B` (`ADMIN_PAE`):** En `1º Medio A y B 2027` permite asignar la sección `A` o `B`.
- **Botón `+ Agregar Estudiante` (`ADMIN_PAE`):** Valida el RUN chileno. Si el curso está lleno o el estudiante entrante tiene menor prioridad que el último seleccionado, abre el **Modal de Conflicto de Cupo** con comparación lado a lado y 4 resoluciones:
  1. *Reemplazar al de corte* (baja al estudiante desplazado a Lista de Espera #1).
  2. *Ampliar cupo del curso (+1)* (validando no exceder la bolsa de `244`).
  3. *Forzar Excepción Directiva/Social* (exige **Causal** y **Motivo** obligatorios).
  4. *Ingresar a Lista de Espera*.

### B. 📊 Cupos y Presupuesto (`DIRECCION_UTP` / `ADMIN_PAE`)
- Permite editar parámetros globales (cupos totales, reserva NT, cupos `1º Básico`, tope de inasistencias `2º–5ºB`, índice mínimo `6ºB–4ºM`) y alternar entre **Modo Simulación (Borrador)** y **Nómina Oficial Publicada**.
- **Asistente de Rebalanceo Automático:** Calcula mediante **Vista Previa** cómo absorber la brecha de `1º Básico` (`33–35` cupos frente a `11` egresados de `4º Medio 2026`) recortando en `2ºB–4ºM` según criterio *Por Piso de Meritocracia / Faltas* o *Proporcional por Matrícula Base*.

### C. 📅 Calendario y Cuadre (`ADMIN_PAE`)
- Precargado con los **77 días hábiles** del 2º semestre 2026.
- Permite registrar bloqueos (`FERIADO`, `SIN_CLASES`, `SUSPENSION_CLASES`) y anomalías operativas (`CORTE_LUZ`, `CORTE_AGUA`, `REDUCCION_JORNADA`, `SALIDA_ANTICIPADA`, `RACION_CONTINGENCIA`) por fecha o rango, alcance (`GLOBAL`, `NIVEL`, `CURSOS`) y regla (`EXCLUIR_DENOMINADOR`, `ANULAR_PENALIZACION_CASO_C`, `SOLO_REGISTRO`), recalculando el ranking en vivo.

### D. 📥 Importar / Exportar / Actas (`DIRECCION_UTP` / `ADMIN_PAE`)
- **Descargar Nómina CSV / Excel:** Exporta la nómina en formato UTF-8 compatible con Excel.
- **Imprimir Acta Oficial (PDF):** Genera vista de impresión limpia para guardar en PDF.
- **Importar CSV:** Permite cargar nóminas actualizadas de Lirmi/JUNAEB.

### E. 🛡️ Auditoría y 🔄 Sync Local ↔ Remoto
- **Auditoría (`DIRECCION_UTP+`):** Bitácora inmutable de cambios de cupos, excepciones, anomalías y accesos.
- **Sync (`ADMIN_PAE`):** Exportación de respaldo firmado (`.pae-sync.json`), verificación de diferencias (*Dry-Run*) y **Rollback** atómico.

---

## 4. Aclaración Importante: ¿Por qué algunos estudiantes salen sin RUN o sin tabla mensual en su Ficha?

1. **Estudiantes de `2º a 5º Básico 2027` (`1º a 4º Básico A 2026` — Criterio Lirmi):**
   - Sus datos provienen de la exportación de asistencia de **Lirmi** (`lirmi_resumen_1b_4b_2026.json`), no de las planillas JUNAEB de almuerzos.
   - El archivo exportado desde Lirmi incluye nombre completo, curso e inasistencias (`inj_ano`, `just_ano`, `tot_ano`, `inj_s2`), pero **no trae columna de RUN** ni registros diarios de almuerzo (`D`, `A`, `B`, `C`), por lo que en su ficha solo se muestra su estado y métricas de inasistencias (y en la tabla aparece `—` en RUN hasta que se complete o importe con RUN).
2. **Estudiantes de `1º Básico 2027`:**
   - Es un curso provisorio de **ingreso nuevo**: tiene sus `34` cupos reservados, pero inicia con `0` alumnos hasta que se cargue la nómina de nuevos matriculados 2027.
3. **Estudiantes `Retirados 2026` y `No Beneficiarios 2026`:**
   - En la base histórica 2026 (`ranking_meritocracia_2026.json`) no poseen desglose mensual de almuerzos porque fueron excluidos o no eran beneficiarios PAE durante el periodo evaluado.
