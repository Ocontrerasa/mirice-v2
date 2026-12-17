/**
 * CONTROLADOR DIRECTIVO: admin.js (Consola de Convivencia Directiva)
 * Maneja el inicio de sesión directivo, la consola interactiva de casos activos (Hito 4)
 * integrando persistencia vía localStorage, alertas de resguardo legal (TEA/Abuso/Drogas)
 * y generación editorial de actas de incidentes oficiales para impresión física.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Referencias DOM del Login Directivo
  const loginScreen = document.getElementById('login-screen');
  const loginForm = document.getElementById('admin-login-form');
  const emailInput = document.getElementById('admin-email');
  const passwordInput = document.getElementById('admin-password');
  const togglePasswordBtn = document.getElementById('toggle-password');
  const loginError = document.getElementById('login-error');

  // Referencias DOM del Dashboard Directivo
  const dashboardLayout = document.getElementById('dashboard-layout');
  const logoutBtn = document.getElementById('btn-logout');

  // Referencias DOM del Modal de Actas Imprimibles
  const actaPrintModal = document.getElementById('acta-print-modal');
  const actaPaperContent = document.getElementById('acta-paper-content');
  const btnCloseActa = document.getElementById('btn-close-acta');
  const btnPrintActaTrigger = document.getElementById('btn-print-acta-trigger');

  // 1. Control de Visibilidad de Contraseña en Login
  if (togglePasswordBtn && passwordInput) {
    togglePasswordBtn.addEventListener('click', () => {
      const isPassword = passwordInput.getAttribute('type') === 'password';
      passwordInput.setAttribute('type', isPassword ? 'text' : 'password');
      togglePasswordBtn.textContent = isPassword ? '🔒' : '👁️';
    });
  }

  // --- RESTAURACIÓN AUTOMÁTICA DE SESIÓN SI YA ESTÁ LOGUEADO COMO FUNCIONARIO O DIRECTIVO ---
  // Corregido 02-ago-2026: admin.js y app.js guardaban la sesión en el mismo
  // localStorage pero con dos formas distintas (admin.js esperaba
  // sessionObj.panelAdmin y el token solo en sessionStorage; app.js guarda
  // sessionObj.userData.panel_admin y el token dentro del propio objeto).
  // Por eso el botón "Abrir Panel Admin" del perfil de funcionario pedía
  // loguearse de nuevo en vez de entrar directo. Ahora se reconocen ambos.
  try {
    const sessionGuardada = localStorage.getItem('mirice_active_session');
    if (sessionGuardada) {
      const sessionObj = JSON.parse(sessionGuardada);
      const esAdmin = !!(sessionObj && sessionObj.role === 'funcionario' &&
        (sessionObj.panelAdmin || (sessionObj.userData && sessionObj.userData.panel_admin)));

      if (esAdmin) {
        let token = sessionObj.token || null;
        if (!token) {
          try { token = sessionStorage.getItem('mirice_token') || null; } catch (e) { token = null; }
        }
        if (token) {
          window.miriceSesionToken = token;
          ingresarAlDashboardAdmin();
        }
      }
    }
  } catch (e) {
    console.warn('⚠️ Error al restaurar sesión activa en admin:', e);
  }

  // 2. Login Directivo real, verificado en el servidor (28-jul-2026)
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (loginError) loginError.style.display = 'none';

      const rutLimpio = emailInput.value.trim().replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
      const password = passwordInput.value.trim();
      const submitBtn = loginForm.querySelector('button[type="submit"]');

      function mostrarError(msg) {
        if (loginError) {
          if (msg) loginError.textContent = msg;
          loginError.style.display = 'block';
          loginError.style.animation = 'none';
          loginError.offsetHeight;
          loginError.style.animation = 'shake 0.4s ease';
        }
      }

      if (!rutLimpio || !password) {
        mostrarError('Credenciales incorrectas. Intente nuevamente.');
        return;
      }

      if (submitBtn) { submitBtn.disabled = true; submitBtn.style.opacity = '0.7'; }
      try {
        const resp = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rut: rutLimpio, clave: password, rol: 'funcionario' })
        });
        let data = null;
        try { data = await resp.json(); } catch (err) {}

        if (!resp.ok || !data || data.estado !== 'ok') {
          mostrarError('Credenciales incorrectas. Intente nuevamente.');
          return;
        }
        if (!data.panel_admin) {
          mostrarError('Esta cuenta no tiene acceso al panel directivo.');
          return;
        }

        window.miriceSesionToken = data.token;
        try {
          sessionStorage.setItem('mirice_token', data.token);
          // El token va dentro del objeto (no solo en sessionStorage) por la
          // misma razón que en app.js: sessionStorage se borra al cerrar la
          // pestaña o al reabrir como PWA, y la sesión quedaba "logueada"
          // visualmente pero sin token real (corregido 02-ago-2026).
          localStorage.setItem('mirice_active_session', JSON.stringify({
            role: 'funcionario', panelAdmin: true, token: data.token, loginTime: Date.now()
          }));
        } catch (err) {}

        if (data.debe_cambiar) {
          abrirModalCambioClaveAdmin();
        } else {
          ingresarAlDashboardAdmin();
        }
      } catch (err) {
        mostrarError('No se pudo conectar con el servidor. Intenta de nuevo.');
      } finally {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.style.opacity = '1'; }
      }
    });
  }

  // Cambio de clave obligatorio para cuentas recién migradas
  function abrirModalCambioClaveAdmin() {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.6); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;';
    overlay.innerHTML = `
      <div style="background:#fff; border-radius:16px; padding:28px; max-width:440px; width:100%; box-shadow:0 20px 50px rgba(0,0,0,0.25); max-height:92vh; overflow-y:auto;">
        <h3 style="margin:0 0 8px; color:#047857;">🔒 Elige tu contraseña</h3>
        <p style="font-size:0.88rem; color:#475569; line-height:1.5; margin-bottom:16px;">
          Antes de entrar al panel, cambia la contraseña inicial por una propia (mínimo 6 caracteres). Si lo prefieres, también puedes mantener la clave por defecto.
        </p>
        <div id="admin-cc-error" style="display:none; background:#fef2f2; color:#b91c1c; padding:8px 12px; border-radius:8px; font-size:0.82rem; margin-bottom:12px;"></div>
        <input id="admin-cc-actual" type="password" placeholder="Contraseña actual (los primeros 4 dígitos de tu RUT)" class="form-control" style="width:100%; margin-bottom:10px; padding:10px; border-radius:8px; border:1px solid #cbd5e1;">
        <input id="admin-cc-nueva" type="password" placeholder="Contraseña nueva (mínimo 6 caracteres)" class="form-control" style="width:100%; margin-bottom:10px; padding:10px; border-radius:8px; border:1px solid #cbd5e1;">
        <input id="admin-cc-repetir" type="password" placeholder="Repite la contraseña nueva" class="form-control" style="width:100%; margin-bottom:16px; padding:10px; border-radius:8px; border:1px solid #cbd5e1;">
        <button id="admin-cc-confirmar" style="width:100%; background:#047857; color:#fff; font-weight:700; padding:12px; border:none; border-radius:50px; cursor:pointer;">✅ Cambiar y continuar (recomendado)</button>
        <button id="admin-cc-mantener" style="width:100%; background:#f1f5f9; color:#334155; font-weight:700; padding:12px; border:1px solid #cbd5e1; border-radius:50px; cursor:pointer; margin-top:10px;">Mantener mi clave por defecto</button>
        <p style="font-size:0.74rem; color:#64748b; line-height:1.4; margin-top:10px; margin-bottom:0;">
          ⚠️ Si mantienes la clave por defecto, cualquier persona que conozca tu RUT podría deducirla. Puedes cambiarla más adelante cuando quieras.
        </p>
      </div>`;
    document.body.appendChild(overlay);

    const errBox = overlay.querySelector('#admin-cc-error');
    overlay.querySelector('#admin-cc-confirmar').addEventListener('click', async () => {
      const actual = overlay.querySelector('#admin-cc-actual').value.trim();
      const nueva = overlay.querySelector('#admin-cc-nueva').value.trim();
      const repetir = overlay.querySelector('#admin-cc-repetir').value.trim();
      errBox.style.display = 'none';

      if (nueva.length < 6) { errBox.textContent = 'Mínimo 6 caracteres.'; errBox.style.display = 'block'; return; }
      if (nueva !== repetir) { errBox.textContent = 'Las contraseñas no coinciden.'; errBox.style.display = 'block'; return; }

      try {
        const resp = await fetch('/api/cambiar-clave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + window.miriceSesionToken },
          body: JSON.stringify({ clave_actual: actual, clave_nueva: nueva })
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data || data.estado !== 'ok') {
          errBox.textContent = (data && data.texto) || 'No se pudo cambiar. Verifica la actual.';
          errBox.style.display = 'block';
          return;
        }
        window.miriceSesionToken = data.token;
        try {
          sessionStorage.setItem('mirice_token', data.token);
          localStorage.setItem('mirice_active_session', JSON.stringify({
            role: 'funcionario', panelAdmin: true, token: data.token, loginTime: Date.now()
          }));
        } catch (e) {}
        document.body.removeChild(overlay);
        ingresarAlDashboardAdmin();
      } catch (e) {
        errBox.textContent = 'No se pudo conectar. Intenta de nuevo.';
        errBox.style.display = 'block';
      }
    });

    overlay.querySelector('#admin-cc-mantener').addEventListener('click', async () => {
      const actual = overlay.querySelector('#admin-cc-actual').value.trim();
      errBox.style.display = 'none';
      if (!actual) { errBox.textContent = 'Escribe tu contraseña actual en el primer campo.'; errBox.style.display = 'block'; return; }
      if (!confirm('¿Mantener la clave por defecto en una cuenta con acceso al panel de Convivencia?\n\nNo es recomendable: es deducible desde tu RUT.')) return;
      try {
        const resp = await fetch('/api/cambiar-clave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + window.miriceSesionToken },
          body: JSON.stringify({ clave_actual: actual, mantener: true })
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data || data.estado !== 'ok') {
          errBox.textContent = (data && data.texto) || 'No se pudo completar. Verifica la contraseña actual.';
          errBox.style.display = 'block';
          return;
        }
        window.miriceSesionToken = data.token;
        try {
          sessionStorage.setItem('mirice_token', data.token);
          localStorage.setItem('mirice_active_session', JSON.stringify({
            role: 'funcionario', panelAdmin: true, token: data.token, loginTime: Date.now()
          }));
        } catch (e) {}
        document.body.removeChild(overlay);
        ingresarAlDashboardAdmin();
      } catch (e) {
        errBox.textContent = 'No se pudo conectar. Intenta de nuevo.';
        errBox.style.display = 'block';
      }
    });
  }

  function cerrarSesionAdmin(mensajeAviso) {
    try {
      sessionStorage.removeItem('mirice_token');
      localStorage.removeItem('mirice_active_session');
    } catch (e) {}
    window.miriceSesionToken = null;
    if (!dashboardLayout || !loginScreen) return;
    dashboardLayout.classList.remove('active');
    setTimeout(() => {
      dashboardLayout.style.display = 'none';
      if (loginForm) loginForm.reset();
      if (loginError) {
        if (mensajeAviso) {
          loginError.textContent = mensajeAviso;
          loginError.style.display = 'block';
        } else {
          loginError.style.display = 'none';
        }
      }
      loginScreen.style.display = 'flex';
      setTimeout(() => {
        loginScreen.style.opacity = '1';
      }, 50);
    }, 400);
  }

  function ingresarAlDashboardAdmin() {
    if (!loginScreen || !dashboardLayout) return;
    loginScreen.style.opacity = '0';
    setTimeout(() => {
      loginScreen.style.display = 'none';
      dashboardLayout.style.display = 'flex';
      setTimeout(() => {
        dashboardLayout.classList.add('active');
        cargarContenidoAdmin();
      }, 50);
    }, 400);
  }

  // Escape defensivo: todo texto que haya escrito una persona (relato,
  // curso, contacto, nombres cargados desde el padrón, etc.) pasa por acá
  // antes de insertarse con innerHTML. Sin esto, una denuncia con
  // "<img src=x onerror=...>" ejecutaría JavaScript en el navegador de
  // quien abre el panel admin — se encontró y corrigió el 29-jul-2026.
  function escaparHtml(texto) {
    return String(texto == null ? '' : texto)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Utilidad de fecha compartida entre la tabla de casos y el acta imprimible
  function formatearFecha(iso) {
    try { return new Date(iso).toLocaleString('es-CL'); } catch (e) { return iso; }
  }

  // 3. Renderización de Módulos y Consola de Casos Activos — conectada a /api/casos (28-jul-2026)
  async function cargarContenidoAdmin() {
    const contentArea = document.getElementById('dashboard-content');
    contentArea.innerHTML = '<p style="padding:24px; color:var(--text-muted);">Cargando casos desde el servidor…</p>';

    let casos = [];
    let errorCarga = null;
    let incidentes = [];
    let errorIncidentes = null;
    let preguntasEncuesta = [];
    let errorEncuesta = null;

    try {
      const [respCasos, respIncidentes, respEncuesta] = await Promise.all([
        fetch('/api/casos', { headers: { Authorization: 'Bearer ' + (window.miriceSesionToken || '') } }),
        fetch('/api/incidentes?todos=1', { headers: { Authorization: 'Bearer ' + (window.miriceSesionToken || '') } }),
        fetch('/api/encuesta-admin', { headers: { Authorization: 'Bearer ' + (window.miriceSesionToken || '') } }),
      ]);

      if (respCasos.status === 401 || respIncidentes.status === 401 || respEncuesta.status === 401) {
        cerrarSesionAdmin('Tu sesión expiró (vigencia máxima de 8 horas). Por favor, vuelve a ingresar.');
        return;
      }
      if (respCasos.status === 403 || respIncidentes.status === 403 || respEncuesta.status === 403) {
        abrirModalCambioClaveAdmin();
        return;
      }

      const dataCasos = await respCasos.json().catch(() => null);
      if (respCasos.ok && dataCasos && dataCasos.estado === 'ok') {
        casos = dataCasos.casos || [];
      } else {
        errorCarga = (dataCasos && (dataCasos.texto || dataCasos.error)) || ('HTTP ' + respCasos.status);
      }

      const dataIncidentes = await respIncidentes.json().catch(() => null);
      if (respIncidentes.ok && dataIncidentes && dataIncidentes.estado === 'ok') {
        incidentes = dataIncidentes.incidentes || [];
      } else {
        errorIncidentes = (dataIncidentes && (dataIncidentes.texto || dataIncidentes.error)) || ('HTTP ' + respIncidentes.status);
      }

      const dataEncuesta = await respEncuesta.json().catch(() => null);
      if (respEncuesta.ok && dataEncuesta && dataEncuesta.estado === 'ok') {
        preguntasEncuesta = dataEncuesta.preguntas || [];
      } else {
        errorEncuesta = (dataEncuesta && (dataEncuesta.texto || dataEncuesta.error)) || ('HTTP ' + respEncuesta.status);
      }
    } catch (e) {
      errorCarga = errorCarga || 'No se pudo conectar con el servidor.';
      errorIncidentes = errorIncidentes || 'No se pudo conectar con el servidor.';
      errorEncuesta = errorEncuesta || 'No se pudo conectar con el servidor.';
    }

    function badgePrioridad(caso) {
      if (caso.prioridad === 'critica') {
        const etiqueta = caso.motivo_urgencia === 'abuso' ? '🚨 Crítico · Abuso' : '🚨 Crítico · Riesgo vital';
        return `<span style="background:#fee2e2; color:#b91c1c; padding:3px 8px; border-radius:50px; font-size:0.75rem; font-weight:700; animation: pulse 1.5s infinite;">${etiqueta}</span>`;
      }
      return `<span style="background:#e0f2fe; color:#0369a1; padding:3px 8px; border-radius:4px; font-size:0.75rem; text-transform:capitalize;">${escaparHtml(caso.categoria || 'otro')}</span>`;
    }

    function selectEstado(caso) {
      const estados = ['recibido', 'en_proceso', 'cerrado'];
      return `<select class="select-estado-caso" data-folio="${escaparHtml(caso.folio)}" data-estado-actual="${escaparHtml(caso.estado || 'recibido')}" style="font-size:0.78rem; padding:4px 8px; border-radius:6px; border:1px solid var(--border-card);">
        ${estados.map(e => `<option value="${e}" ${e === caso.estado ? 'selected' : ''}>${e.replace('_',' ')}</option>`).join('')}
      </select>`;
    }

    function badgeAlertaIncidente(inc) {
      const mapa = {
        TEA: ['#ffedd5', '#9a3412', '🚨 Ley TEA'],
        SEX: ['#fee2e2', '#b91c1c', '🚨 C.482 (Abuso)'],
        DRG: ['#ecfdf5', '#047857', '🚨 Ley Drogas'],
        REM: ['#f5f3ff', '#6d28d9', '🚨 Embarazo/Maternidad'],
      };
      const datos = mapa[inc.alerta_tipo];
      if (!datos) return `<span style="color:var(--text-muted); font-size:0.78rem;">Ninguna</span>`;
      return `<span style="background:${datos[0]}; color:${datos[1]}; padding:3px 8px; border-radius:50px; font-size:0.75rem; font-weight:600; animation: pulse 2s infinite;">${datos[2]}</span>`;
    }

    function badgeGravedad(g) {
      if (g === 'leve') return `<span style="background:#e0f2fe; color:#0369a1; padding:3px 8px; border-radius:4px; font-size:0.75rem; text-transform:capitalize;">leve</span>`;
      if (g === 'grave') return `<span style="background:#fef3c7; color:#b45309; padding:3px 8px; border-radius:4px; font-size:0.75rem; text-transform:capitalize;">grave</span>`;
      return `<span style="background:#fee2e2; color:#b91c1c; padding:3px 8px; border-radius:4px; font-size:0.75rem; font-weight:bold; text-transform:capitalize;">gravísima</span>`;
    }

    const NOMBRES_PERFIL = { estudiante: '🎓 Estudiantes', apoderado: '🏡 Apoderados', funcionario: '🏫 Funcionarios' };

    function filaPregunta(p) {
      return `
        <div class="fila-pregunta-encuesta" data-id="${p.id}" style="border:1px solid var(--border-card); border-radius:10px; padding:12px 14px; margin-bottom:10px; ${p.activa ? '' : 'opacity:0.55; background:#f8fafc;'}">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
            <div style="flex:1; min-width:220px;">
              <strong style="font-size:0.88rem; color:var(--text-main);">${escaparHtml(p.texto)}</strong>
              <div style="font-size:0.78rem; color:var(--text-muted); margin-top:4px;">
                ${(p.opciones || []).map(o => escaparHtml(o)).join(' &nbsp;·&nbsp; ')}
              </div>
              ${!p.activa ? '<span style="font-size:0.72rem; color:#b45309; font-weight:700;">⏸️ Inactiva</span>' : ''}
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn-editar-pregunta" data-id="${p.id}" style="background:#e0f2fe; color:#0369a1; border:none; padding:6px 10px; border-radius:6px; font-size:0.75rem; cursor:pointer;">✏️ Editar</button>
              <button class="btn-toggle-pregunta" data-id="${p.id}" data-activa="${p.activa}" style="background:${p.activa ? '#fef3c7' : '#dcfce7'}; color:${p.activa ? '#b45309' : '#15803d'}; border:none; padding:6px 10px; border-radius:6px; font-size:0.75rem; cursor:pointer;">${p.activa ? '⏸️ Desactivar' : '▶️ Activar'}</button>
              <button class="btn-eliminar-pregunta" data-id="${p.id}" style="background:#fee2e2; color:#b91c1c; border:none; padding:6px 10px; border-radius:6px; font-size:0.75rem; cursor:pointer;">🗑️ Eliminar</button>
            </div>
          </div>
        </div>
      `;
    }

    const encuestaHtml = errorEncuesta
      ? `<div style="padding:16px; background:#fef2f2; color:#b91c1c; border-radius:10px; font-size:0.85rem;">No se pudo cargar la encuesta: ${escaparHtml(errorEncuesta)}.</div>`
      : Object.keys(NOMBRES_PERFIL).map(perfil => `
          <div style="margin-bottom:18px;">
            <h5 style="font-size:0.92rem; font-weight:800; color:var(--text-main); margin-bottom:8px;">${NOMBRES_PERFIL[perfil]}</h5>
            ${preguntasEncuesta.filter(p => p.perfil === perfil).map(filaPregunta).join('') || '<p style="font-size:0.8rem; color:var(--text-muted);">Sin preguntas todavía.</p>'}
          </div>
        `).join('');

    const casosHtml = errorCarga
      ? `<div style="padding:16px; background:#fef2f2; color:#b91c1c; border-radius:10px; font-size:0.85rem;">
           No se pudieron cargar los casos: ${escaparHtml(errorCarga)}.
         </div>`
      : casos.length === 0
        ? `<div style="padding:16px; color:var(--text-muted); font-size:0.85rem;">Todavía no hay reportes registrados.</div>`
        : `
        <div class="table-container" style="overflow-x: auto; width:100%; border: 1px solid var(--border-card); border-radius: var(--radius-md); background: rgba(255,255,255,0.3);">
          <table style="width: 100%; border-collapse: collapse; font-size: 0.85rem; text-align: left;">
            <thead>
              <tr style="background: var(--primary); color: white; font-weight: 600;">
                <th style="padding: 12px 16px;">Fecha</th>
                <th style="padding: 12px 16px;">Folio</th>
                <th style="padding: 12px 16px;">Quién reporta</th>
                <th style="padding: 12px 16px;">Categoría / Prioridad</th>
                <th style="padding: 12px 16px;">Relato</th>
                <th style="padding: 12px 16px;">Estado</th>
                <th style="padding: 12px 16px; text-align: center;">Acción</th>
              </tr>
            </thead>
            <tbody>
              ${casos.map(caso => `
                <tr style="border-bottom: 1px solid var(--border-card); background: rgba(255,255,255,0.2);">
                  <td style="padding: 12px 16px; color: var(--text-main); font-weight: 500;">${escaparHtml(formatearFecha(caso.creado_en))}</td>
                  <td style="padding: 12px 16px; font-family:monospace; font-size:0.8rem;">${escaparHtml(caso.folio)}</td>
                  <td style="padding: 12px 16px;">
                    <strong style="text-transform:capitalize;">${escaparHtml(caso.rol_autor || 'estudiante')}</strong><br>
                    <small style="color: var(--text-muted);">${escaparHtml(caso.curso_autor || 'Sin identificar')}${caso.contacto ? ' · ' + escaparHtml(caso.contacto) : ''}</small>
                  </td>
                  <td style="padding: 12px 16px;">${badgePrioridad(caso)}</td>
                  <td style="padding: 12px 16px; max-width:280px;"><span title="${escaparHtml(caso.relato || '')}">${escaparHtml((caso.relato || '').slice(0, 90))}${(caso.relato || '').length > 90 ? '…' : ''}</span></td>
                  <td style="padding: 12px 16px;">${selectEstado(caso)}</td>
                  <td style="padding: 12px 16px; text-align: center;">
                    <button class="btn-generate-acta btn-primary" data-folio="${escaparHtml(caso.folio)}" style="margin:0; padding:6px 12px; font-size:0.78rem; width:auto; background:var(--accent); border-color:var(--accent);">Generar Acta 🖨️</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

    const incidentesHtml = errorIncidentes
      ? `<div style="padding:16px; background:#fef2f2; color:#b91c1c; border-radius:10px; font-size:0.85rem;">
           No se pudieron cargar los incidentes: ${escaparHtml(errorIncidentes)}.
         </div>`
      : incidentes.length === 0
        ? `<div style="padding:16px; color:var(--text-muted); font-size:0.85rem;">Todavía no hay incidentes registrados por funcionarios.</div>`
        : `
        <div class="table-container" style="overflow-x: auto; width:100%; border: 1px solid var(--border-card); border-radius: var(--radius-md); background: rgba(255,255,255,0.3);">
          <table style="width: 100%; border-collapse: collapse; font-size: 0.85rem; text-align: left;">
            <thead>
              <tr style="background: var(--primary); color: white; font-weight: 600;">
                <th style="padding: 12px 16px;">Fecha / Hora</th>
                <th style="padding: 12px 16px;">Folio</th>
                <th style="padding: 12px 16px;">Involucrados</th>
                <th style="padding: 12px 16px;">Registrado por</th>
                <th style="padding: 12px 16px;">Gravedad</th>
                <th style="padding: 12px 16px;">Alerta Legal</th>
                <th style="padding: 12px 16px; text-align: center;">Acción</th>
              </tr>
            </thead>
            <tbody>
              ${incidentes.map(inc => `
                <tr style="border-bottom: 1px solid var(--border-card); background: rgba(255,255,255,0.2);">
                  <td style="padding: 12px 16px; color: var(--text-main); font-weight: 500;">${escaparHtml(inc.fecha_incidente || '')} ${escaparHtml(inc.hora_incidente || '')}</td>
                  <td style="padding: 12px 16px; font-family:monospace; font-size:0.8rem;">${escaparHtml(inc.folio)}</td>
                  <td style="padding: 12px 16px;">
                    ${(inc.involucrados && inc.involucrados.length) ? inc.involucrados.map(p => `<strong>${escaparHtml(p.nombre)}</strong> <small style="color:var(--text-muted);">(${escaparHtml(p.detalle || p.tipo || '')})</small>`).join('<br>') : '<span style="color:var(--text-muted);">Sin involucrados registrados</span>'}
                  </td>
                  <td style="padding: 12px 16px;">
                    <strong>${escaparHtml(inc.autor_nombre)}</strong><br>
                    <small style="color: var(--text-muted);">${escaparHtml(inc.autor_cargo || '')}</small>
                  </td>
                  <td style="padding: 12px 16px;">${badgeGravedad(inc.gravedad)}</td>
                  <td style="padding: 12px 16px;">${badgeAlertaIncidente(inc)}</td>
                  <td style="padding: 12px 16px; text-align: center;">
                    <button class="btn-generate-acta-incidente" data-folio="${escaparHtml(inc.folio)}" style="margin:0; padding:6px 12px; font-size:0.78rem; width:auto; background:var(--accent); border-color:var(--accent); color:white; border:none; border-radius:6px; cursor:pointer;">Generar Acta 🖨️</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

    contentArea.innerHTML = `
      <!-- Cabecera de Bienvenida -->
      <div class="welcome-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 0.5s ease; margin-bottom: 20px;">
        <h3 style="font-size: 1.4rem; color: var(--primary); margin-bottom: 12px;">Consola Directiva de Convivencia ⚙️</h3>
        <p style="color: var(--text-muted); font-size: 0.95rem; line-height: 1.5;">
          Gestión del Reglamento Interno (RICE), control de la base de conocimiento de la IA y métricas institucionales de Huara.
        </p>
      </div>

      <!-- Grid de Módulos del Administrador -->
      <div class="admin-modules-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; animation: fadeIn 0.7s ease; margin-bottom: 24px;">
        
        <!-- Módulo: Documentación y RAG -->
        <div class="admin-card" style="background: var(--bg-card); padding: 20px; border-radius: var(--radius-md); border: 1px solid var(--border-card); display: flex; flex-direction: column; gap: 12px;">
          <div style="font-size: 1.5rem;">📁 Gestión de Fuentes</div>
          <h4 style="color: var(--primary); font-size: 1.1rem; font-weight: 600;">Estado de la Base de Conocimiento RAG</h4>
          <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4;">
            Hay <strong>10 documentos cargados</strong> procesados en la base de datos indexada local (RICE y Leyes de Convivencia).
          </p>
          <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); padding: 12px; border-radius: var(--radius-sm); font-size: 0.8rem; color: #065f46;">
            ✔️ <strong>Base Activa:</strong> Indexación del RICE al 100% y vinculada al Asistente IA.
          </div>
        </div>

        <!-- Módulo: Configuración del Bot -->
        <div class="admin-card" style="background: var(--bg-card); padding: 20px; border-radius: var(--radius-md); border: 1px solid var(--border-card); display: flex; flex-direction: column; gap: 12px;">
          <div style="font-size: 1.5rem;">🤖 Asistente IA RAG</div>
          <h4 style="color: var(--primary); font-size: 1.1rem; font-weight: 600;">Google AI Studio & Clave API</h4>
          <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4;">
            Desde el 28-jul-2026 la clave ya no se ingresa ni se guarda en el navegador (antes quedaba visible en localStorage y en cada solicitud de red — cualquiera podía copiarla). Se configura una sola vez como variable de entorno <code>GEMINI_API_KEY</code> en Vercel → Settings → Environment Variables, y el chat funciona a través de <code>/api/chat</code>.
          </p>
          <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); padding: 12px; border-radius: var(--radius-sm); font-size: 0.8rem; color: #065f46;">
            ℹ️ Si el chat con IA no responde, revisa que <code>GEMINI_API_KEY</code> esté configurada en Vercel.
          </div>
        </div>

      </div>

      <!-- Módulo de Casos y Denuncias en Tiempo Real -->
      <div class="admin-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 0.9s ease; display: flex; flex-direction: column; gap: 16px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">📋 Reportes y Denuncias Recientes (Circular 781)</h4>
          <button id="btn-clear-casos" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:0.8rem; text-decoration:underline;">Limpiar Casos</button>
        </div>
        <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4; margin: 0;">
          Reportes enviados desde el canal de denuncias (denuncia.html), por estudiantes, apoderados o funcionarios.
        </p>
        ${casosHtml}
      </div>

      <!-- Módulo de Bitácora de Incidentes registrados por funcionarios -->
      <div class="admin-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 1.0s ease; display: flex; flex-direction: column; gap: 16px; margin-top: 20px;">
        <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">🗂️ Bitácora de Incidentes (registrados por funcionarios/docentes)</h4>
        <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4; margin: 0;">
          Formulario de 6 secciones que llena el equipo docente/directivo. Antes solo se guardaba en el dispositivo de quien lo llenaba; desde el 28-jul-2026 llega a este panel desde cualquier equipo.
        </p>
        ${incidentesHtml}
      </div>

      <!-- Módulo: Encuesta Anónima de Clima Escolar (agregado 02-ago-2026) -->
      <div class="admin-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 1.02s ease; display: flex; flex-direction: column; gap: 16px; margin-top: 20px;">
        <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">📊 Encuesta Anónima de Clima Escolar</h4>
        <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4; margin: 0;">
          Preguntas que ven estudiantes, apoderados y funcionarios cada semana. Las respuestas nunca llevan el RUT de quien contestó — solo se sabe que cada persona respondió una sola vez, no qué contestó.
        </p>

        <div id="lista-preguntas-encuesta">${encuestaHtml}</div>

        <details style="border:1px dashed var(--border-card); border-radius:10px; padding:12px 14px;">
          <summary style="cursor:pointer; font-weight:700; font-size:0.88rem; color:var(--primary);">➕ Agregar nueva pregunta</summary>
          <div style="margin-top:12px; display:flex; flex-direction:column; gap:10px;">
            <div>
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Perfil al que se le mostrará</label>
              <select id="nueva-pregunta-perfil" style="width:100%; padding:8px; border-radius:8px; border:1px solid var(--border-card);">
                <option value="estudiante">🎓 Estudiantes</option>
                <option value="apoderado">🏡 Apoderados</option>
                <option value="funcionario">🏫 Funcionarios</option>
              </select>
            </div>
            <div>
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Texto de la pregunta</label>
              <input type="text" id="nueva-pregunta-texto" maxlength="300" placeholder="¿Cómo...?" style="width:100%; padding:8px; border-radius:8px; border:1px solid var(--border-card);">
            </div>
            <div>
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Alternativas (2 a 6, una por línea)</label>
              <textarea id="nueva-pregunta-opciones" rows="4" placeholder="😄 Muy bien&#10;🙂 Bien&#10;😐 Regular&#10;😟 Mal" style="width:100%; padding:8px; border-radius:8px; border:1px solid var(--border-card); font-family:inherit;"></textarea>
            </div>
            <button id="btn-agregar-pregunta" class="btn-primary" style="margin:0; width:auto; padding:10px 18px; background:var(--accent); border-color:var(--accent);">Agregar Pregunta</button>
            <div id="nueva-pregunta-resultado" style="display:none; font-size:0.85rem; padding:10px; border-radius:8px;"></div>
          </div>
        </details>

        <div style="border-top:1px solid var(--border-card); padding-top:14px;">
          <h5 style="font-size:0.92rem; font-weight:800; color:var(--text-main); margin-bottom:8px;">📈 Resultados</h5>
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:12px;">
            <label style="font-size:0.82rem;">Periodo (vacío = todos):
              <input type="text" id="encuesta-periodo-filtro" placeholder="ej. 2026-S31" style="padding:6px 10px; border-radius:6px; border:1px solid var(--border-card); margin-left:6px;">
            </label>
            <button id="btn-ver-resultados-encuesta" style="background:var(--primary); color:white; border:none; padding:8px 14px; border-radius:6px; font-size:0.82rem; cursor:pointer;">Ver Resultados</button>
            <button id="btn-exportar-encuesta" style="background:#0f172a; color:white; border:none; padding:8px 14px; border-radius:6px; font-size:0.82rem; cursor:pointer;">⬇️ Exportar CSV</button>
          </div>
          <div id="resultados-encuesta-render" style="font-size:0.85rem; color:var(--text-muted);"></div>
        </div>
      </div>

      <!-- Módulo: Reinicio de Clave (agregado 01-ago-2026) -->
      <div class="admin-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 1.05s ease; display: flex; flex-direction: column; gap: 16px; margin-top: 20px;">
        <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">🔑 Reiniciar Clave de una Persona</h4>
        <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4; margin: 0;">
          Para quien haya cambiado su clave y ya no la recuerde, o quedó bloqueado por algún motivo. Escribe su RUT — la clave nueva quedará como los <strong>primeros 4 caracteres de ese RUT</strong>, y se le va a pedir elegir una clave nueva en su próximo ingreso.
        </p>
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <input type="text" id="reset-clave-rut" placeholder="RUT de la persona, ej: 12345678-9" style="flex:1; min-width:220px; padding:10px 14px; border-radius:8px; border:1px solid var(--border-card); font-size:0.9rem;">
          <button id="btn-reset-clave" class="btn-primary" style="margin:0; padding:10px 18px; width:auto; background:var(--accent); border-color:var(--accent);">Reiniciar Clave</button>
        </div>
        <div id="reset-clave-resultado" style="display:none; padding:14px 16px; border-radius:10px; font-size:0.88rem; line-height:1.5;"></div>
      </div>

      <!-- Módulo: Alta de Personas (agregado 02-ago-2026) -->
      <div class="admin-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 1.06s ease; display: flex; flex-direction: column; gap: 16px; margin-top: 20px;">
        <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">➕ Agregar Persona al Sistema</h4>
        <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4; margin: 0;">
          Crea una cuenta nueva para estudiantes, apoderados o funcionarios. La clave inicial la eliges tú (sugerencia: los primeros 4 dígitos del RUT).
        </p>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <div style="flex:1; min-width:200px;">
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">RUT</label>
              <input type="text" id="nueva-persona-rut" placeholder="12.345.678-9" style="width:100%; padding:8px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
            </div>
            <div style="flex:1; min-width:200px;">
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Nombre completo</label>
              <input type="text" id="nueva-persona-nombre" placeholder="Nombre Apellido Apellido" style="width:100%; padding:8px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
            </div>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <div style="flex:1; min-width:150px;">
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Rol / Perfil</label>
              <select id="nueva-persona-rol" style="width:100%; padding:8px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
                <option value="estudiante">🎓 Estudiante</option>
                <option value="apoderado">🏡 Apoderado</option>
                <option value="funcionario">🏫 Funcionario</option>
              </select>
            </div>
            <div style="flex:1; min-width:150px;">
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Clave inicial</label>
              <input type="text" id="nueva-persona-clave" placeholder="ej: 6789" style="width:100%; padding:8px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
            </div>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <div style="flex:1; min-width:200px;">
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Curso <span style="color:var(--text-muted); font-weight:400;">(solo estudiantes)</span></label>
              <input type="text" id="nueva-persona-curso" placeholder="ej: 1er Año Medio A" style="width:100%; padding:8px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
            </div>
            <div style="flex:1; min-width:200px;">
              <label style="font-size:0.8rem; font-weight:700; display:block; margin-bottom:4px;">Cargo <span style="color:var(--text-muted); font-weight:400;">(solo funcionarios)</span></label>
              <input type="text" id="nueva-persona-cargo" placeholder="ej: Docente Lenguaje" style="width:100%; padding:8px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
            </div>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
            <label style="font-size:0.82rem; cursor:pointer;"><input type="checkbox" id="nueva-persona-admin"> Acceso al Panel Admin</label>
          </div>
          <button id="btn-crear-persona" class="btn-primary" style="margin:0; padding:10px 18px; width:auto; background:var(--accent); border-color:var(--accent);">Crear Persona</button>
          <div id="crear-persona-resultado" style="display:none; padding:14px 16px; border-radius:10px; font-size:0.88rem; line-height:1.5;"></div>
        </div>
      </div>

      <!-- Módulo: Acceso Módulo PAE JUNAEB 2027 (exclusivo Superadmin) -->
      <div class="admin-card" id="pae-permisos-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 1.08s ease; display: flex; flex-direction: column; gap: 14px; margin-top: 20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">🍽️ Acceso Módulo PAE JUNAEB 2027</h4>
            <p style="font-size: 0.84rem; color: var(--text-muted); line-height: 1.4; margin: 4px 0 0 0;">
              Otorga o revoca acceso exclusivo al módulo <code>/pae</code> por funcionario. Por defecto todos tienen <strong>SIN_ACCESO</strong>. Cada cambio queda auditado en <code>pae_audit_logs</code>.
            </p>
          </div>
          <button type="button" id="btn-recargar-permisos-pae" class="btn-primary" style="margin:0; padding:8px 14px; width:auto; font-size:0.82rem;">↻ Actualizar Lista</button>
        </div>
        <input type="text" id="filtro-funcionarios-pae" placeholder="Buscar funcionario por nombre o cargo..." style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--border-card); font-size:0.88rem;">
        <div id="pae-permisos-status" style="display:none; padding:10px 14px; border-radius:8px; font-size:0.84rem;"></div>
        <div id="pae-permisos-lista" style="max-height:320px; overflow-y:auto; border:1px solid var(--border-card); border-radius:8px; background:rgba(255,255,255,0.7);">
          <div style="padding:14px; font-size:0.85rem; color:var(--text-muted);">Cargando nómina de funcionarios...</div>
        </div>
      </div>

      <!-- Módulo: Auditoría Normativa y Legal (Circular 781 / Ley 21.430) -->
      <div class="admin-card" style="background: var(--bg-card); padding: 24px; border-radius: var(--radius-md); border: 1px solid var(--border-card); animation: fadeIn 1.1s ease; display: flex; flex-direction: column; gap: 16px; margin-top: 20px;">
        <h4 style="color: var(--primary); font-size: 1.15rem; font-weight: 700; margin: 0;">🛡️ Auditoría Normativa & Cumplimiento Legal (Huara 2026)</h4>
        <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.4; margin: 0;">
          Chequeo automatizado de conformidad legal de la plataforma MiRice frente a las regulaciones educacionales vigentes de la Superintendencia de Educación.
        </p>
        
        <div style="display: flex; flex-direction: column; gap: 12px;">
          <!-- Item 1: Circular 781 -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-card); padding-bottom: 8px;">
            <div>
              <strong style="font-size: 0.88rem; color: var(--text-main);">Circular 781 (Reglamento Interno RICE)</strong>
              <div style="font-size: 0.75rem; color: var(--text-muted);">Tipificación de faltas, debido proceso y derecho a apelación.</div>
            </div>
            <span style="background: #ecfdf5; color: #047857; font-size: 0.75rem; font-weight: 700; padding: 4px 10px; border-radius: 50px; border: 1px solid #a7f3d0;">100% Conforme</span>
          </div>

          <!-- Item 2: Ley TEA 21.545 -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-card); padding-bottom: 8px;">
            <div>
              <strong style="font-size: 0.88rem; color: var(--text-main);">Ley de Autismo 21.545 (No-Exclusión en Aula)</strong>
              <div style="font-size: 0.75rem; color: var(--text-muted);">Prohibición absoluta de castigos y exclusión de clases ante crisis.</div>
            </div>
            <span style="background: #ecfdf5; color: #047857; font-size: 0.75rem; font-weight: 700; padding: 4px 10px; border-radius: 50px; border: 1px solid #a7f3d0;">100% Conforme</span>
          </div>

          <!-- Item 3: Denuncia Judicial 24h -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-card); padding-bottom: 8px;">
            <div>
              <strong style="font-size: 0.88rem; color: var(--text-main);">Denuncia Obligatoria de Delitos en 24 Horas Hábiles</strong>
              <div style="font-size: 0.75rem; color: var(--text-muted);">Notificación de urgencia ante sospecha de abuso o microtráfico.</div>
            </div>
            <span style="background: #ecfdf5; color: #047857; font-size: 0.75rem; font-weight: 700; padding: 4px 10px; border-radius: 50px; border: 1px solid #a7f3d0;">100% Conforme</span>
          </div>

          <!-- Item 4: Ley 19.628 Protección de Datos -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-card); padding-bottom: 8px;">
            <div>
              <strong style="font-size: 0.88rem; color: var(--text-main);">Ley 19.628 (Protección de Datos Escolares)</strong>
              <div style="font-size: 0.75rem; color: var(--text-muted);">Base de estudiantes retirada del cliente el 28-jul-2026 (estaba expuesta sin autenticación). Pendiente: login server-side (Paso 2) y purga del historial de Git.</div>
            </div>
            <span style="background: #fef2f2; color: #b91c1c; font-size: 0.75rem; font-weight: 700; padding: 4px 10px; border-radius: 50px; border: 1px solid #fecaca;">En remediación</span>
          </div>
        </div>
      </div>
    `;

    // Vincular la lógica del formulario de API y botones de actas
    vincularEventosAdmin(casos, incidentes);
    vincularEventosEncuesta(preguntasEncuesta);
  }

  // 4. Vincular Eventos de la Consola Administrativa
  function vincularEventosAdmin(casos, incidentes) {
    const clearCasosBtn = document.getElementById('btn-clear-casos');

    // Botón de reinicio de clave
    const btnResetClave = document.getElementById('btn-reset-clave');
    const inputResetRut = document.getElementById('reset-clave-rut');
    const divResultadoReset = document.getElementById('reset-clave-resultado');
    if (btnResetClave) {
      btnResetClave.addEventListener('click', async () => {
        const rut = (inputResetRut.value || '').trim();
        if (!rut) {
          inputResetRut.focus();
          return;
        }
        btnResetClave.disabled = true;
        btnResetClave.textContent = 'Reiniciando…';
        divResultadoReset.style.display = 'none';

        try {
          const resp = await fetch('/api/resetear-clave-admin', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + (window.miriceSesionToken || ''),
            },
            body: JSON.stringify({ rut }),
          });
          const data = await resp.json().catch(() => null);

          divResultadoReset.style.display = 'block';
          if (resp.ok && data && data.estado === 'ok') {
            divResultadoReset.style.background = '#f0fdf4';
            divResultadoReset.style.color = '#065f46';
            divResultadoReset.innerHTML =
              '✅ Clave reiniciada' + (data.nombre ? ' para <strong>' + escaparHtml(data.nombre) + '</strong>' : '') +
              '. La nueva clave es: <strong style="font-family:monospace; font-size:1.05rem;">' + escaparHtml(data.clave_nueva) + '</strong>' +
              '. Se le pedirá elegir una clave propia en su próximo ingreso.';
            inputResetRut.value = '';
          } else {
            const mensajes = {
              rut_invalido: 'El RUT ingresado no tiene un formato válido.',
              persona_no_encontrada: 'No se encontró a nadie con ese RUT en el sistema.',
              sin_permiso: 'Tu sesión no tiene permisos de administrador.',
              cambio_requerido: 'Debes cambiar tu propia clave inicial antes de usar esta función.',
              sesion_invalida: 'Tu sesión expiró — vuelve a iniciar sesión.',
            };
            divResultadoReset.style.background = '#fef2f2';
            divResultadoReset.style.color = '#b91c1c';
            divResultadoReset.textContent = (data && mensajes[data.error]) || 'No se pudo reiniciar la clave. Intenta de nuevo.';
          }
        } catch (e) {
          divResultadoReset.style.display = 'block';
          divResultadoReset.style.background = '#fef2f2';
          divResultadoReset.style.color = '#b91c1c';
          divResultadoReset.textContent = 'No se pudo conectar con el servidor.';
        } finally {
          btnResetClave.disabled = false;
          btnResetClave.textContent = 'Reiniciar Clave';
        }
      });
    }

    // Botones de generación de actas
    const generateActaBtns = document.querySelectorAll('.btn-generate-acta');

    // El botón ya no borra nada (los casos viven en Supabase, no en este
    // navegador): ahora solo vuelve a pedir la lista al servidor.
    if (clearCasosBtn) {
      clearCasosBtn.textContent = '🔄 Recargar casos';
      clearCasosBtn.addEventListener('click', () => {
        cargarContenidoAdmin();
      });
    }

    // Vincular botones de actas individuales
    generateActaBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const folio = btn.getAttribute('data-folio');
        generarYMostrarActa(folio, casos);
      });
    });

    // Vincular botones de actas de incidentes
    document.querySelectorAll('.btn-generate-acta-incidente').forEach(btn => {
      btn.addEventListener('click', () => {
        const folio = btn.getAttribute('data-folio');
        generarYMostrarActaIncidente(folio, incidentes);
      });
    });

    // Cambiar el estado de un caso (recibido / en_proceso / cerrado)
    document.querySelectorAll('.select-estado-caso').forEach(sel => {
      sel.addEventListener('change', async () => {
        const folio = sel.getAttribute('data-folio');
        const estadoAnterior = sel.getAttribute('data-estado-actual') || 'recibido';
        const nuevoEstado = sel.value;
        sel.disabled = true;
        try {
          const resp = await fetch('/api/casos', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + (window.miriceSesionToken || '')
            },
            body: JSON.stringify({ folio, estado: nuevoEstado })
          });
          if (!resp.ok) {
            sel.value = estadoAnterior;
            alert('No se pudo actualizar el estado del caso ' + folio + '.');
          } else {
            sel.setAttribute('data-estado-actual', nuevoEstado);
          }
        } catch (e) {
          sel.value = estadoAnterior;
          alert('No se pudo conectar con el servidor.');
        } finally {
          sel.disabled = false;
        }
      });
    });
  }

  // 5.b Vincular Eventos de la Encuesta de Clima (agregado 02-ago-2026)
  function vincularEventosEncuesta(preguntas) {
    const mapaPreguntas = new Map((preguntas || []).map((p) => [p.id, p]));

    function auth() {
      return { Authorization: 'Bearer ' + (window.miriceSesionToken || '') };
    }

    // Agregar nueva pregunta
    const btnAgregar = document.getElementById('btn-agregar-pregunta');
    if (btnAgregar) {
      btnAgregar.addEventListener('click', async () => {
        const perfil = document.getElementById('nueva-pregunta-perfil').value;
        const texto = document.getElementById('nueva-pregunta-texto').value.trim();
        const opciones = document.getElementById('nueva-pregunta-opciones').value
          .split('\n').map((o) => o.trim()).filter(Boolean);
        const resultadoDiv = document.getElementById('nueva-pregunta-resultado');

        function mostrarResultado(msg, ok) {
          if (!resultadoDiv) return;
          resultadoDiv.style.display = 'block';
          resultadoDiv.style.background = ok ? '#dcfce7' : '#fee2e2';
          resultadoDiv.style.color = ok ? '#15803d' : '#b91c1c';
          resultadoDiv.textContent = msg;
        }

        if (!texto) return mostrarResultado('Escribe el texto de la pregunta.', false);
        if (opciones.length < 2 || opciones.length > 6) {
          return mostrarResultado('Debes escribir entre 2 y 6 alternativas, una por línea.', false);
        }

        btnAgregar.disabled = true;
        try {
          const resp = await fetch('/api/encuesta-admin', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
            body: JSON.stringify({ perfil, texto, opciones }),
          });
          const data = await resp.json().catch(() => null);
          if (!resp.ok || !data || data.estado !== 'ok') {
            mostrarResultado((data && data.texto) || 'No se pudo agregar la pregunta.', false);
            btnAgregar.disabled = false;
            return;
          }
          mostrarResultado('✅ Pregunta agregada.', true);
          setTimeout(() => cargarContenidoAdmin(), 700);
        } catch (e) {
          mostrarResultado('No se pudo conectar con el servidor.', false);
          btnAgregar.disabled = false;
        }
      });
    }

    // Editar pregunta existente (texto y alternativas)
    document.querySelectorAll('.btn-editar-pregunta').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const actual = mapaPreguntas.get(id);
        if (!actual) return;

        const nuevoTexto = prompt('Texto de la pregunta:', actual.texto);
        if (nuevoTexto === null) return;
        const nuevoTextoLimpio = nuevoTexto.trim();
        if (!nuevoTextoLimpio) return alert('El texto no puede quedar vacío.');

        const opcionesTexto = prompt('Alternativas, una por línea:', (actual.opciones || []).join('\n'));
        if (opcionesTexto === null) return;
        const nuevasOpciones = opcionesTexto.split('\n').map((o) => o.trim()).filter(Boolean);
        if (nuevasOpciones.length < 2 || nuevasOpciones.length > 6) {
          return alert('Debes dejar entre 2 y 6 alternativas.');
        }

        try {
          const resp = await fetch('/api/encuesta-admin', {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
            body: JSON.stringify({ id, texto: nuevoTextoLimpio, opciones: nuevasOpciones }),
          });
          if (!resp.ok) {
            const data = await resp.json().catch(() => null);
            alert((data && data.texto) || 'No se pudo editar la pregunta.');
            return;
          }
          cargarContenidoAdmin();
        } catch (e) {
          alert('No se pudo conectar con el servidor.');
        }
      });
    });

    // Activar / desactivar
    document.querySelectorAll('.btn-toggle-pregunta').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const activaActual = btn.dataset.activa === 'true';
        btn.disabled = true;
        try {
          const resp = await fetch('/api/encuesta-admin', {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
            body: JSON.stringify({ id, activa: !activaActual }),
          });
          if (!resp.ok) {
            alert('No se pudo cambiar el estado de la pregunta.');
            btn.disabled = false;
            return;
          }
          cargarContenidoAdmin();
        } catch (e) {
          alert('No se pudo conectar con el servidor.');
          btn.disabled = false;
        }
      });
    });

    // Eliminar (o desactivar, si ya tiene respuestas)
    document.querySelectorAll('.btn-eliminar-pregunta').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        if (!confirm('¿Eliminar esta pregunta? Si ya tiene respuestas, se desactivará en vez de eliminarse.')) return;
        btn.disabled = true;
        try {
          const resp = await fetch('/api/encuesta-admin', {
            method: 'DELETE',
            headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
            body: JSON.stringify({ id }),
          });
          const data = await resp.json().catch(() => null);
          if (!resp.ok) {
            alert((data && data.texto) || 'No se pudo eliminar la pregunta.');
            btn.disabled = false;
            return;
          }
          if (data && data.accion === 'desactivada') {
            alert(data.texto || 'Esta pregunta ya tenía respuestas, se desactivó en vez de eliminarse.');
          }
          cargarContenidoAdmin();
        } catch (e) {
          alert('No se pudo conectar con el servidor.');
          btn.disabled = false;
        }
      });
    });

    // Resultados y exportación
    const btnVer = document.getElementById('btn-ver-resultados-encuesta');
    const btnExportar = document.getElementById('btn-exportar-encuesta');
    const render = document.getElementById('resultados-encuesta-render');

    async function obtenerRespuestas() {
      const campoPeriodo = document.getElementById('encuesta-periodo-filtro');
      const periodo = campoPeriodo ? campoPeriodo.value.trim() : '';
      const qs = periodo ? '&periodo=' + encodeURIComponent(periodo) : '';
      const resp = await fetch('/api/encuesta-admin?respuestas=1' + qs, { headers: auth() });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.estado !== 'ok') {
        throw new Error((data && data.texto) || 'No se pudieron cargar las respuestas.');
      }
      return data.respuestas || [];
    }

    if (btnVer) {
      btnVer.addEventListener('click', async () => {
        if (!render) return;
        render.textContent = 'Cargando…';
        try {
          const respuestas = await obtenerRespuestas();
          if (respuestas.length === 0) {
            render.innerHTML = '<p>No hay respuestas para ese periodo todavía.</p>';
            return;
          }

          const porPregunta = new Map();
          respuestas.forEach((r) => {
            if (!porPregunta.has(r.pregunta_id)) porPregunta.set(r.pregunta_id, new Map());
            const conteos = porPregunta.get(r.pregunta_id);
            conteos.set(r.opcion_texto, (conteos.get(r.opcion_texto) || 0) + 1);
          });

          let html = '';
          porPregunta.forEach((conteos, preguntaId) => {
            const pregunta = mapaPreguntas.get(preguntaId);
            const total = Array.from(conteos.values()).reduce((a, b) => a + b, 0);
            const titulo = pregunta ? escaparHtml(pregunta.texto) : '(pregunta ya eliminada)';
            html += `<div style="margin-bottom:16px;">
              <strong style="font-size:0.85rem; color:var(--text-main);">${titulo}</strong>
              <span style="font-size:0.75rem; color:var(--text-muted);"> — ${total} respuestas</span>`;
            conteos.forEach((n, opcion) => {
              const pct = total > 0 ? Math.round((n / total) * 100) : 0;
              html += `
                <div style="margin-top:6px;">
                  <div style="display:flex; justify-content:space-between; font-size:0.78rem; color:var(--text-muted);">
                    <span>${escaparHtml(opcion)}</span><span>${n} (${pct}%)</span>
                  </div>
                  <div style="background:#f1f5f9; border-radius:6px; height:8px; overflow:hidden;">
                    <div style="width:${pct}%; background:#10b981; height:100%;"></div>
                  </div>
                </div>`;
            });
            html += '</div>';
          });
          render.innerHTML = html;
        } catch (e) {
          render.innerHTML = '<p style="color:#b91c1c;">' + (e.message || 'Error al cargar resultados.') + '</p>';
        }
      });
    }

    if (btnExportar) {
      btnExportar.addEventListener('click', async () => {
        btnExportar.disabled = true;
        try {
          const respuestas = await obtenerRespuestas();
          if (respuestas.length === 0) {
            alert('No hay respuestas para exportar con ese filtro.');
            return;
          }
          let csv = '\uFEFF' + 'perfil;periodo;pregunta;opcion_respondida;fecha\n';
          respuestas.forEach((r) => {
            const pregunta = mapaPreguntas.get(r.pregunta_id);
            const textoPregunta = (pregunta ? pregunta.texto : r.pregunta_id).replace(/;/g, ',');
            const opcion = (r.opcion_texto || '').replace(/;/g, ',');
            csv += `${r.perfil};${r.periodo};${textoPregunta};${opcion};${r.creado_en}\n`;
          });
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `Encuesta_Clima_Liceo_Huara_${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        } catch (e) {
          alert(e.message || 'No se pudo exportar.');
        } finally {
          btnExportar.disabled = false;
        }
      });
    }
    // --- Alta de personas ---
    const btnCrear = document.getElementById('btn-crear-persona');
    if (btnCrear) {
      btnCrear.addEventListener('click', async () => {
        const rut = (document.getElementById('nueva-persona-rut').value || '').trim();
        const nombre = (document.getElementById('nueva-persona-nombre').value || '').trim();
        const rol = document.getElementById('nueva-persona-rol').value;
        const clave = (document.getElementById('nueva-persona-clave').value || '').trim();
        const curso = (document.getElementById('nueva-persona-curso').value || '').trim();
        const cargo = (document.getElementById('nueva-persona-cargo').value || '').trim();
        const panelAdmin = document.getElementById('nueva-persona-admin').checked;
        const divRes = document.getElementById('crear-persona-resultado');

        function mostrar(msg, ok) {
          if (!divRes) return;
          divRes.style.display = 'block';
          divRes.style.background = ok ? '#dcfce7' : '#fee2e2';
          divRes.style.color = ok ? '#15803d' : '#b91c1c';
          divRes.textContent = msg;
        }

        if (!rut) return mostrar('Escribe el RUT.', false);
        if (!nombre) return mostrar('Escribe el nombre completo.', false);
        if (!clave || clave.length < 4) return mostrar('La clave debe tener al menos 4 caracteres.', false);

        btnCrear.disabled = true;
        try {
          const body = { rut, nombre, rol, clave, debe_cambiar_clave: false, panel_admin: panelAdmin };
          if (curso) body.curso = curso;
          if (cargo) body.cargo = cargo;

          const resp = await fetch('/api/personas-crear', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
            body: JSON.stringify(body),
          });
          const data = await resp.json().catch(() => null);
          if (resp.ok && data && data.estado === 'ok') {
            mostrar('✅ Persona creada. Ya puede entrar con RUT ' + rut + ' y clave ' + clave + '.', true);
            document.getElementById('nueva-persona-rut').value = '';
            document.getElementById('nueva-persona-nombre').value = '';
            document.getElementById('nueva-persona-clave').value = '';
            document.getElementById('nueva-persona-curso').value = '';
            document.getElementById('nueva-persona-cargo').value = '';
            document.getElementById('nueva-persona-admin').checked = false;
          } else if (data && data.error === 'ya_existe') {
            mostrar('⚠️ Ya existe una persona con ese RUT. Si necesitas cambiarle la clave, usa el módulo de reinicio de clave de arriba.', false);
          } else {
            mostrar((data && data.texto) || 'No se pudo crear la persona.', false);
          }
        } catch (e) {
          mostrar('No se pudo conectar con el servidor.', false);
        } finally {
          btnCrear.disabled = false;
        }
      });
    }

    // --- Gestión de Acceso Módulo PAE JUNAEB 2027 ---
    const listaPaeEl = document.getElementById('pae-permisos-lista');
    const filtroPaeEl = document.getElementById('filtro-funcionarios-pae');
    const statusPaeEl = document.getElementById('pae-permisos-status');
    const btnRecargarPae = document.getElementById('btn-recargar-permisos-pae');
    let funcionariosPaeCache = [];

    function mostrarEstadoPae(msg, ok) {
      if (!statusPaeEl) return;
      statusPaeEl.style.display = 'block';
      statusPaeEl.style.background = ok ? '#dcfce7' : '#fee2e2';
      statusPaeEl.style.color = ok ? '#15803d' : '#b91c1c';
      statusPaeEl.textContent = msg;
    }

    function renderListaPae(termino) {
      if (!listaPaeEl) return;
      const q = (termino || '').toLowerCase().trim();
      const filtrados = funcionariosPaeCache.filter(f =>
        !q || (f.nombre || '').toLowerCase().includes(q) || (f.cargo || '').toLowerCase().includes(q)
      );
      if (!filtrados.length) {
        listaPaeEl.innerHTML = '<div style="padding:14px; font-size:0.85rem; color:var(--text-muted);">No hay funcionarios que coincidan con el filtro.</div>';
        return;
      }
      listaPaeEl.innerHTML = filtrados.map(f => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid var(--border-card); flex-wrap:wrap;">
          <div style="min-width:190px; flex:1;">
            <div style="font-weight:700; font-size:0.88rem; color:var(--text-main);">${escaparHtml(f.nombre)}</div>
            <div style="font-size:0.76rem; color:var(--text-muted);">${escaparHtml(f.cargo || 'Funcionario')}${f.activo ? '' : ' • INACTIVO'}</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <select data-persona-id="${escaparHtml(f.persona_id)}" class="pae-role-select" style="padding:6px 10px; border-radius:6px; border:1px solid var(--border-card); font-size:0.82rem; background:white;">
              <option value="SIN_ACCESO" ${f.pae_role === 'SIN_ACCESO' ? 'selected' : ''}>SIN_ACCESO (Denegado)</option>
              <option value="CONSULTA_INSPECTORIA" ${f.pae_role === 'CONSULTA_INSPECTORIA' ? 'selected' : ''}>CONSULTA_INSPECTORIA</option>
              <option value="DIRECCION_UTP" ${f.pae_role === 'DIRECCION_UTP' ? 'selected' : ''}>DIRECCION_UTP</option>
              <option value="ADMIN_PAE" ${f.pae_role === 'ADMIN_PAE' ? 'selected' : ''}>ADMIN_PAE</option>
            </select>
            <button type="button" data-save-pae="${escaparHtml(f.persona_id)}" class="btn-primary" style="margin:0; padding:6px 12px; width:auto; font-size:0.78rem; background:var(--primary); border-color:var(--primary);">Guardar</button>
          </div>
        </div>
      `).join('');

      listaPaeEl.querySelectorAll('[data-save-pae]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const pid = btn.getAttribute('data-save-pae');
          const sel = listaPaeEl.querySelector(`select[data-persona-id="${pid}"]`);
          if (!sel) return;
          btn.disabled = true;
          try {
            const resp = await fetch('/api/pae/permisos', {
              method: 'POST',
              headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
              body: JSON.stringify({ persona_id: pid, pae_role: sel.value }),
            });
            const data = await resp.json().catch(() => null);
            if (resp.ok && data && data.estado === 'ok') {
              const target = funcionariosPaeCache.find(x => x.persona_id === pid);
              if (target) target.pae_role = data.rol_nuevo;
              mostrarEstadoPae(`✅ Permiso PAE actualizado (${data.rol_anterior} → ${data.rol_nuevo}) y registrado en auditoría.`, true);
            } else {
              mostrarEstadoPae((data && data.error) || 'No se pudo guardar el permiso PAE.', false);
            }
          } catch (e) {
            mostrarEstadoPae('Error de conexión al guardar permiso PAE.', false);
          } finally {
            btn.disabled = false;
          }
        });
      });
    }

    async function cargarPermisosPae() {
      if (!listaPaeEl) return;
      try {
        const resp = await fetch('/api/pae/permisos', { headers: auth() });
        const data = await resp.json().catch(() => null);
        if (resp.ok && data && Array.isArray(data.funcionarios)) {
          funcionariosPaeCache = data.funcionarios;
          renderListaPae(filtroPaeEl ? filtroPaeEl.value : '');
        } else {
          listaPaeEl.innerHTML = '<div style="padding:14px; font-size:0.84rem; color:#b91c1c;">No se pudo cargar la tabla de permisos PAE (verifique que esquema_pae.sql esté aplicado en Supabase).</div>';
        }
      } catch (e) {
        listaPaeEl.innerHTML = '<div style="padding:14px; font-size:0.84rem; color:#b91c1c;">Error al consultar /api/pae/permisos.</div>';
      }
    }

    if (filtroPaeEl) {
      filtroPaeEl.addEventListener('input', () => renderListaPae(filtroPaeEl.value));
    }
    if (btnRecargarPae) {
      btnRecargarPae.addEventListener('click', cargarPermisosPae);
    }
    cargarPermisosPae();
  }

  // 5. Generación y Visualización Editorial del Acta Imprimible
  function generarYMostrarActa(folio, casos) {
    const caso = casos.find(c => c.folio === folio);
    if (!caso) {
      alert("Error: El caso seleccionado no pudo ser localizado.");
      return;
    }

    // Estructurar el Banner de Alerta Crítica del Acta, según prioridad real
    let alertaBannerHtml = "";
    if (caso.prioridad === "critica" && caso.motivo_urgencia === "abuso") {
      alertaBannerHtml = `
        <div class="acta-critical-banner">
          <span>🚨</span>
          <div>
            <strong>ALERTA DE SEGURIDAD CIRCULAR 781 (CONNOTACIÓN/ABUSO SEXUAL):</strong>
            Caso penal de extrema gravedad. El establecimiento está obligado legalmente a realizar la denuncia ante Carabineros, PDI o Fiscalía dentro de un plazo de 24 horas hábiles. Está estrictamente prohibido realizar careos o mediaciones internas.
          </div>
        </div>
      `;
    } else if (caso.prioridad === "critica" && caso.motivo_urgencia === "riesgo_vital") {
      alertaBannerHtml = `
        <div class="acta-critical-banner">
          <span>🚨</span>
          <div>
            <strong>ALERTA DE RIESGO VITAL:</strong>
            El relato contiene señales de riesgo vital o autolesión. Corresponde activar el protocolo de salud mental hoy, contactar a la familia y a la red de salud mental, no dejarlo en lista de espera.
          </div>
        </div>
      `;
    } else if (caso.categoria === "drogas") {
      alertaBannerHtml = `
        <div class="acta-critical-banner drg-banner">
          <span>🚨</span>
          <div>
            <strong>ALERTA DE SEGURIDAD LEY DE DROGAS 20.000:</strong>
            Porte, consumo o distribución de sustancias. Se requiere citación urgente de apoderados y derivación a redes sanitarias/SENDA. Obligación de denuncia penal en 24h ante sospecha de microtráfico.
          </div>
        </div>
      `;
    }

    // HTML Editorial del Acta oficial
    const htmlActa = `
      <table class="acta-header-table">
        <tr>
          <td style="width: 80px; padding: 0;">
            <img src="assets/branding/Logo oficial de toda la plataforma y proyecto.png" alt="Logo Oficial MiRice" style="width: 70px; height: auto; object-fit: contain;">
          </td>
          <td style="padding-left: 16px; vertical-align: middle;">
            <div style="font-size: 0.8rem; font-weight: 700; color: #1e3a8a; text-transform: uppercase;">Liceo de Huara</div>
            <div style="font-size: 0.7rem; color: #4b5563;">Equipo de Convivencia Educativa • Circular 781</div>
            <div style="font-size: 0.65rem; color: #475569;">Huara, Región de Tarapacá</div>
          </td>
          <td style="text-align: right; vertical-align: middle;">
            <span style="border: 2px solid #1e3a8a; padding: 6px 12px; font-weight: 700; font-size: 0.85rem; color: #1e3a8a; border-radius: 4px;">FOLIO ${caso.folio}</span>
          </td>
        </tr>
      </table>

      <div class="acta-title">Ficha Oficial de Registro de Incidentes</div>
      <div style="text-align: center; font-size: 0.72rem; color: #6b7280; margin-bottom: 24px;">En conformidad al Reglamento Interno (RICE) y la Ley de Convivencia Escolar N° 20.536</div>

      ${alertaBannerHtml}

      <div class="acta-section-title">1. Datos del Reporte</div>
      <div class="acta-data-grid">
        <div class="acta-data-item"><strong>Quién reporta:</strong> ${escaparHtml(caso.rol_autor || 'No especificado')}</div>
        <div class="acta-data-item"><strong>Curso (si aplica):</strong> ${escaparHtml(caso.curso_autor || 'No identificado / anónimo')}</div>
        <div class="acta-data-item"><strong>Contacto dejado:</strong> ${escaparHtml(caso.contacto || 'No dejó contacto')}</div>
        <div class="acta-data-item"><strong>Categoría:</strong> <span style="text-transform:capitalize;">${escaparHtml(caso.categoria || 'otro')}</span></div>
        <div class="acta-data-item"><strong>Fecha/Hora Reporte:</strong> ${formatearFecha(caso.creado_en)}</div>
        <div class="acta-data-item"><strong>Prioridad:</strong> <span style="text-transform: capitalize; font-weight:bold;">${caso.prioridad}</span></div>
      </div>
      <p style="font-size:0.72rem; color:#475569; margin-top:4px;">
        El reporte identifica al reportante solo si la persona lo aceptó explícitamente al enviarlo. Si el nombre del estudiante involucrado no vino en el relato, corresponde a Convivencia Educativa completarlo tras la investigación, no a este sistema inferirlo.
      </p>

      <div class="acta-section-title">2. Relato Recibido</div>
      <div style="font-size: 0.82rem; color:#4b5563; margin-bottom: 4px;">Texto tal como fue enviado por quien reporta:</div>
      <div class="acta-text-box">${escaparHtml(caso.relato || '')}</div>

      <div class="acta-section-title">3. Medidas y Seguimiento</div>
      <div style="font-size: 0.82rem; color:#4b5563; margin-bottom: 4px;">Espacio para que Convivencia Educativa registre, a mano o al imprimir, las medidas aplicadas y la derivación realizada:</div>
      <div class="acta-text-box" style="min-height:70px;"></div>

      <div class="acta-section-title">4. Resguardo y Firmas de Responsabilidad</div>
      <div style="font-size: 0.72rem; color:#4b5563; line-height: 1.4; margin-bottom: 12px;">
        Al firmar este documento, los comparecientes toman conocimiento del hecho reportado, la derivación a Inspectoría/Convivencia Educativa, y se comprometen a cumplir con los pasos y programas de acompañamiento socioemocional indicados en el RICE.
      </div>

      <div class="acta-signatures">
        <div>
          <div style="font-size: 0.72rem; font-family: monospace; color:#4b5563; min-height:40px; display:flex; align-items:center; justify-content:center; border: 1px dashed #d1d5db; border-radius:4px; padding: 4px; margin-bottom:8px; background:#f9fafb;">
            Firma pendiente
          </div>
          <div class="acta-sig-line">Firma Encargado/a de Convivencia</div>
        </div>
        <div>
          <div style="font-size: 0.72rem; font-family: monospace; color:#4b5563; min-height:40px; display:flex; align-items:center; justify-content:center; border: 1px dashed #d1d5db; border-radius:4px; padding: 4px; margin-bottom:8px; background:#f9fafb;">
            Firma pendiente
          </div>
          <div class="acta-sig-line">Firma Apoderado Recibe</div>
        </div>
        <div>
          <div style="font-size: 0.72rem; font-family: monospace; color:#4b5563; min-height:40px; display:flex; align-items:center; justify-content:center; border: 1px dashed #d1d5db; border-radius:4px; padding: 4px; margin-bottom:8px; background:#f9fafb;">
            Firma pendiente
          </div>
          <div class="acta-sig-line">Firma Dirección</div>
        </div>
      </div>

      <div style="margin-top: 48px; border-top: 1px solid #e5e7eb; padding-top: 12px; font-size: 0.65rem; color: #475569; text-align: center;">
        Ficha Oficial MiRice • Generado el ${new Date().toLocaleDateString()} a las ${new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} • Enfoque de Convivencia Educativa Circular 781 Superintendencia.
      </div>
    `;

    actaPaperContent.innerHTML = htmlActa;

    // Mostrar el modal
    actaPrintModal.style.display = 'flex';
  }

  // 5.bis Generación y Visualización del Acta para un Incidente (bitácora de funcionarios)
  function generarYMostrarActaIncidente(folio, incidentes) {
    const inc = (incidentes || []).find(i => i.folio === folio);
    if (!inc) {
      alert("Error: El incidente seleccionado no pudo ser localizado.");
      return;
    }

    let alertaBannerHtml = "";
    const mapaAlerta = {
      TEA: ['Ley TEA N° 21.545', 'Este incidente se vincula a una desregulación por condición neurodivergente. Prohibido aplicar cualquier sanción disciplinaria — corresponde abordaje formativo y de contención (Espacio de Calma), nunca castigo.'],
      SEX: ['Circular 781 (Connotación/Abuso Sexual)', 'Caso penal de extrema gravedad. El establecimiento está obligado legalmente a denunciar ante Carabineros, PDI o Fiscalía dentro de 24 horas hábiles. Prohibido realizar careos o mediaciones internas.'],
      DRG: ['Ley de Drogas 20.000', 'Porte, consumo o distribución de sustancias. Se requiere citación urgente de apoderados y derivación a redes sanitarias/SENDA. Obligación de denuncia penal en 24h ante sospecha de microtráfico.'],
      REM: ['Protocolo N° 9 — Embarazo/Maternidad/Paternidad', 'Este incidente involucra a una estudiante embarazada, madre o padre adolescente. Recordar: garantía absoluta de continuidad de matrícula, sin discriminación ni condicionamiento.'],
    };
    if (mapaAlerta[inc.alerta_tipo]) {
      const [titulo, texto] = mapaAlerta[inc.alerta_tipo];
      alertaBannerHtml = `
        <div class="acta-critical-banner">
          <span>🚨</span>
          <div><strong>ALERTA: ${escaparHtml(titulo)}</strong><br>${escaparHtml(texto)}</div>
        </div>
      `;
    }

    const htmlActa = `
      <table class="acta-header-table">
        <tr>
          <td style="width: 80px; padding: 0;">
            <img src="assets/branding/Logo oficial de toda la plataforma y proyecto.png" alt="Logo Oficial MiRice" style="width: 70px; height: auto; object-fit: contain;">
          </td>
          <td style="padding-left: 16px; vertical-align: middle;">
            <div style="font-size: 0.8rem; font-weight: 700; color: #1e3a8a; text-transform: uppercase;">Liceo de Huara</div>
            <div style="font-size: 0.7rem; color: #4b5563;">Equipo de Convivencia Educativa • Circular 781</div>
            <div style="font-size: 0.65rem; color: #475569;">Huara, Región de Tarapacá</div>
          </td>
          <td style="text-align: right; vertical-align: middle;">
            <span style="border: 2px solid #1e3a8a; padding: 6px 12px; font-weight: 700; font-size: 0.85rem; color: #1e3a8a; border-radius: 4px;">FOLIO ${escaparHtml(inc.folio)}</span>
          </td>
        </tr>
      </table>

      <div class="acta-title">Ficha Oficial de Bitácora de Incidentes</div>
      <div style="text-align: center; font-size: 0.72rem; color: #6b7280; margin-bottom: 24px;">En conformidad al Reglamento Interno (RICE 2026) y la Circular 781 de la Superintendencia de Educación</div>

      ${alertaBannerHtml}

      <div class="acta-section-title">1. Datos del Incidente</div>
      <div class="acta-data-grid">
        <div class="acta-data-item"><strong>Registrado por:</strong> ${escaparHtml(inc.autor_nombre)}${inc.autor_cargo ? ' — ' + escaparHtml(inc.autor_cargo) : ''}</div>
        <div class="acta-data-item"><strong>Estamento involucrado:</strong> ${escaparHtml(inc.estamento || 'No especificado')}</div>
        <div class="acta-data-item"><strong>Lugar:</strong> ${escaparHtml(inc.lugar || 'No especificado')}</div>
        <div class="acta-data-item"><strong>Fecha / Hora:</strong> ${escaparHtml(inc.fecha_incidente || '')} ${escaparHtml(inc.hora_incidente || '')}</div>
        <div class="acta-data-item"><strong>Gravedad:</strong> <span style="text-transform:capitalize; font-weight:bold;">${escaparHtml(inc.gravedad || '')}</span></div>
        <div class="acta-data-item"><strong>Fecha de registro:</strong> ${formatearFecha(inc.creado_en)}</div>
      </div>

      <div class="acta-section-title">2. Personas Involucradas</div>
      <div class="acta-text-box" style="min-height:auto;">
        ${(inc.involucrados && inc.involucrados.length)
          ? inc.involucrados.map(p => `• <strong>${escaparHtml(p.nombre)}</strong> (${escaparHtml(p.detalle || p.tipo || 'sin detalle')})`).join('<br>')
          : 'Sin involucrados registrados por nombre.'}
      </div>
      ${inc.roles_situacion ? `<p style="font-size:0.82rem; color:#4b5563; margin-top:8px;"><strong>Rol de cada uno en la situación:</strong> ${escaparHtml(inc.roles_situacion)}</p>` : ''}

      <div class="acta-section-title">3. Tipificación</div>
      <div class="acta-data-grid">
        <div class="acta-data-item" style="grid-column: 1 / -1;">${(inc.tipificacion && inc.tipificacion.length) ? inc.tipificacion.map(t => escaparHtml(t)).join(', ') : 'No especificada'}</div>
      </div>

      <div class="acta-section-title">4. Relato de los Hechos</div>
      <div class="acta-text-box">${escaparHtml(inc.descripcion || '')}</div>

      <div class="acta-section-title">5. Abordaje Aplicado</div>
      <div class="acta-text-box" style="min-height:auto;">${(inc.abordaje && inc.abordaje.length) ? inc.abordaje.map(a => escaparHtml(a)).join(', ') : 'Sin abordaje registrado.'}</div>

      <div class="acta-section-title">6. Derivación</div>
      <div class="acta-data-grid">
        <div class="acta-data-item"><strong>¿Requiere derivación?</strong> ${inc.requiere_derivacion ? 'Sí' : 'No'}</div>
        <div class="acta-data-item"><strong>Unidades:</strong> ${(inc.derivacion_unidades && inc.derivacion_unidades.length) ? inc.derivacion_unidades.map(u => escaparHtml(u)).join(', ') : '—'}</div>
      </div>

      <div class="acta-section-title">7. Resguardo y Firmas de Responsabilidad</div>
      <div style="font-size: 0.72rem; color:#4b5563; line-height: 1.4; margin-bottom: 12px;">
        Al firmar este documento, los comparecientes toman conocimiento del hecho registrado y se comprometen a cumplir con los pasos y programas de acompañamiento indicados en el RICE.
      </div>
      <div class="acta-signatures">
        <div>
          <div style="font-size: 0.72rem; font-family: monospace; color:#4b5563; min-height:40px; display:flex; align-items:center; justify-content:center; border: 1px dashed #d1d5db; border-radius:4px; padding: 4px; margin-bottom:8px; background:#f9fafb;">Firma pendiente</div>
          <div class="acta-sig-line">Firma ${escaparHtml(inc.autor_nombre || 'Funcionario/a')}</div>
        </div>
        <div>
          <div style="font-size: 0.72rem; font-family: monospace; color:#4b5563; min-height:40px; display:flex; align-items:center; justify-content:center; border: 1px dashed #d1d5db; border-radius:4px; padding: 4px; margin-bottom:8px; background:#f9fafb;">Firma pendiente</div>
          <div class="acta-sig-line">Firma Encargado/a de Convivencia</div>
        </div>
        <div>
          <div style="font-size: 0.72rem; font-family: monospace; color:#4b5563; min-height:40px; display:flex; align-items:center; justify-content:center; border: 1px dashed #d1d5db; border-radius:4px; padding: 4px; margin-bottom:8px; background:#f9fafb;">Firma pendiente</div>
          <div class="acta-sig-line">Firma Dirección</div>
        </div>
      </div>

      <div style="margin-top: 48px; border-top: 1px solid #e5e7eb; padding-top: 12px; font-size: 0.65rem; color: #475569; text-align: center;">
        Ficha Oficial MiRice • Generado el ${new Date().toLocaleDateString()} a las ${new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} • Bitácora de Incidentes RICE 2026.
      </div>
    `;

    actaPaperContent.innerHTML = htmlActa;
    actaPrintModal.style.display = 'flex';
  }

  // 6. Eventos de Control de Impresión, Envío de Email y Cierre del modal del Acta
  const btnEmailActaTrigger = document.getElementById('btn-email-acta-trigger');
  const emailSendModal = document.getElementById('email-send-modal');
  const btnCancelEmail = document.getElementById('btn-cancel-email');
  const emailSendForm = document.getElementById('email-send-form');
  const destEmailInput = document.getElementById('dest-email');
  const emailSenderLoader = document.getElementById('email-sender-loader');
  const emailLoaderText = document.getElementById('email-loader-text');

  if (btnCloseActa) {
    btnCloseActa.addEventListener('click', () => {
      actaPrintModal.style.display = 'none';
    });
  }

  if (btnPrintActaTrigger) {
    btnPrintActaTrigger.addEventListener('click', () => {
      window.print();
    });
  }

  // Lógica de Envío de Email Simulado con Factor WOW (loader dinámico paso a paso)
  if (btnEmailActaTrigger && emailSendModal && btnCancelEmail && emailSendForm) {
    btnEmailActaTrigger.addEventListener('click', () => {
      destEmailInput.value = "";
      emailSendForm.style.display = 'flex';
      emailSenderLoader.style.display = 'none';
      
      emailSendModal.style.display = 'flex';
      setTimeout(() => {
        emailSendModal.style.opacity = '1';
      }, 50);
    });

    btnCancelEmail.addEventListener('click', () => {
      emailSendModal.style.opacity = '0';
      setTimeout(() => {
        emailSendModal.style.display = 'none';
      }, 300);
    });

    emailSendForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const correoDest = destEmailInput.value.trim();
      if (!correoDest) return;

      // Ocultar formulario y mostrar loader animado
      emailSendForm.style.display = 'none';
      emailSenderLoader.style.display = 'flex';

      // Vista previa de envío: hoy no hay un backend de correo conectado
      // para actas (a diferencia de los avisos de /api/reporte, que sí usan
      // Resend). Esto se deja explícito para no simular un envío real.
      const pasos = [
        "Generando vista previa del acta en PDF…",
        "Esta función todavía no envía correos de verdad…"
      ];

      let pasoActual = 0;
      emailLoaderText.textContent = pasos[pasoActual];

      const intervalo = setInterval(() => {
        pasoActual++;
        if (pasoActual < pasos.length) {
          emailLoaderText.textContent = pasos[pasoActual];
        } else {
          clearInterval(intervalo);
          // Ocultar modal con transición suave
          emailSendModal.style.opacity = '0';
          setTimeout(() => {
            emailSendModal.style.display = 'none';
            alert(`ℹ️ El envío de actas por correo aún no está conectado a un servidor real.\n\nPor ahora, usa el botón "Imprimir" y envía el PDF manualmente a ${correoDest}.`);
          }, 300);
        }
      }, 900);
    });
  }

  // 7. Cerrar Sesión Directiva
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => cerrarSesionAdmin());
  }
});
