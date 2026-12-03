# RESUMEN HISTORIAL, ARQUITECTURA Y BASE DE AGENTES — MIRICE 2026

## 1. Equipo Oficial de Agentes Especializados (16 Agentes)

La plataforma **MiRice** (Liceo de Huara • SLEP Tamarugal) cuenta con una base de **16 agentes especializados** definidos en Antigravity para auditoría, mantenimiento y mejora continua:

### A. Los 13 Agentes Originales de Producto, Normativa y Pedagogía
1. **`agente-vanguardia` (Director de Arte & UI Creativo):** Paleta institucional, jerarquía visual, tarjetas, micro-animaciones y consistencia estética (`src/css/styles.css`, HTML).
2. **`agente-empatia` (Arquitecto UX & Psicología):** Flujos por perfil (Estudiante, Apoderado, Funcionario, Directivo), reducción de fricción y claridad de navegación.
3. **`agente-codigo` (Desarrollador Frontend ES6+):** Calidad de JavaScript, manejo de errores, estado de sesión, listeners y sincronización DOM (`src/js/`).
4. **`agente-motor` (Performance & PWA):** Service Worker (`sw.js`), `manifest.json`, caché offline, `vercel.json` (`cleanUrls`, headers) y tiempos de carga.
5. **`agente-palabras` (UX Writer):** Redacción clara, empática y preventiva; mensajes de error comprensibles y uso estricto del término *Convivencia Educativa*.
6. **`agente-guardian` (QA & Calidad):** Pruebas de flujos críticos de punta a punta (login, cambio de clave, denuncia, bitácora, encuesta, panel admin) y cero errores de consola.
7. **`agente-leyes` (Legislación Educacional Chilena):** Coherencia normativa con Circular 781, Circular 482, Ley N° 21.430, Ley N° 20.536 y Ley TEA (`rice_db.js`, protocolos).
8. **`agente-academia` (Doctor en Educación):** Prácticas restaurativas, clima escolar, enfoque formativo y pertinencia pedagógica.
9. **`agente-innovacion` (SEL & Bienestar Digital):** Aprendizaje socioemocional, autorregulación digital (`digital_wellness.js`), notificaciones diarias (`daily_notifications.js`) y `frases_db.js`.
10. **`agente-editorial` (Maquetación y Documentos Oficiales):** Actas imprimibles (`admin.js`), certificados (`certificate_generator.js`) y estructura documental del liceo.
11. **`agente-datos` (Analítica y Encuestas):** Encuesta anónima de clima (`climate_survey.js`, `api/encuesta.js`, `api/encuesta-admin.js`), exportación e indicadores directivos.
12. **`agente-parvularia` (Educación Parvularia):** Orientaciones para primera infancia y sus familias (`parvularia_module.js`, interés superior del niño/a).
13. **`agente-crianza` (Parentalidad Positiva):** Flujos, orientaciones y comunicación escuela–familia para el perfil Apoderado.

### B. Los 3 Nuevos Agentes Técnicos y de Auditoría (Arquitectura Vercel + Supabase)
14. **`agente-seguridad` (Seguridad Aplicada):** Auditoría de tokens HMAC (`api/_comun.js`), CSP y headers en `vercel.json`, prevención XSS, rate limiting y resguardo de RUT/denuncias.
15. **`agente-backend` (Backend Serverless & Datos):** Endpoints `api/*.js`, integración REST con Supabase (`esquema.sql`), crons/rewrites de Vercel, Push Web (`api/push-suscribir.js`) y manejo de errores HTTP.
16. **`agente-accesibilidad` (Accesibilidad & Responsive):** Estándares WCAG, atributos ARIA, navegación por teclado, contraste y experiencia en móviles pequeños (`src/css/mirice-responsive.css`).

---

## 2. Resumen del Historial de Desarrollo e Hitos
* **Fase 1 (Arquitectura Inicial):** Portal principal `index.html` con filtrado dinámico por perfiles de usuario.
* **Fase 2 (Base de Datos RICE):** Estructuración de `src/js/rice_db.js` con el Reglamento Interno del Liceo de Huara (derechos, deberes, faltas y protocolos).
* **Fase 3 (Módulos de Valor Agregado):** Encuestas de clima (`climate_survey.js`), bienestar digital (`digital_wellness.js`), módulo parvulario (`parvularia_module.js`) y asistente RICE (`bot.js` + `search_engine.js`).
* **Fase 4 (Canal de Reportes, Backend & Admin):** Implementación de `denuncia.html`, consola directiva `admin.html` / `admin.js`, y capa serverless en `api/` conectada a Supabase (`esquema.sql`) con autenticación por RUT y tokens HMAC.
* **Fase 5 (PWA & Instalación Móvil):** `manifest.json` y `sw.js` para instalación en Android e iOS y notificaciones push.

---

## 3. Estructura Actual del Proyecto (Despliegue en Vercel)
* **Frontend:** `index.html`, `admin.html`, `denuncia.html`, `terminos.html`, `politicas.html`
* **Estilos y PWA:** `src/css/styles.css`, `src/css/mirice-responsive.css`, `manifest.json`, `sw.js`, `vercel.json`
* **Lógica Cliente:** `src/js/*.js` y `src/data/*.js`
* **Backend Serverless (`/api`):** `_comun.js`, `login.js`, `clave.js`, `chat.js`, `casos.js`, `incidentes.js`, `reporte.js`, `encuesta.js`, `encuesta-admin.js`, `enviar-encuesta-semanal.js`, `buscar-personas.js`, `personas-crear.js`, `push-suscribir.js`
* **Base de Datos:** `esquema.sql` (Supabase)
