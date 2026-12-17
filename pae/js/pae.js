(function () {
  const TOKEN_KEY = 'mirice_pae_token';
  const ROLE_LEVEL = {
    SIN_ACCESO: 0,
    CONSULTA_INSPECTORIA: 1,
    DIRECCION_UTP: 2,
    ADMIN_PAE: 3,
  };

  let state = {
    pae_role: 'SIN_ACCESO',
    usuario: null,
    config: null,
    balance: null,
    quotas: [],
    students: [],
    historical: [],
    anomalies: [],
    pendingStudentPayload: null,
    pendingSyncPayload: null,
    pendingDiff: null,
  };

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function norm(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .trim();
  }

  function getToken() {
    try {
      const direct = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
      if (direct) return direct;
      const adminSes = localStorage.getItem('mirice_admin_session');
      if (adminSes) {
        const parsed = JSON.parse(adminSes);
        if (parsed && parsed.token) return parsed.token;
      }
      const activeSes = localStorage.getItem('mirice_active_session');
      if (activeSes) {
        const parsed = JSON.parse(activeSes);
        if (parsed && parsed.token) return parsed.token;
      }
      const sesTok = sessionStorage.getItem('mirice_token');
      if (sesTok) return sesTok;
    } catch (e) {}
    return '';
  }

  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  async function api(path, opts = {}) {
    const token = getToken();
    const headers = Object.assign(
      { 'Content-Type': 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {},
      opts.headers || {}
    );
    const resp = await fetch('/api/pae/' + path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  }

  function showView(viewId) {
    ['pae-login-view', 'pae-403-view', 'pae-app-view'].forEach((id) => {
      const el = $(id);
      if (el) el.style.display = id === viewId ? (id === 'pae-app-view' ? 'block' : 'flex') : 'none';
    });
  }

  function applyRoleVisibility() {
    const lvl = ROLE_LEVEL[state.pae_role] || 0;
    document.querySelectorAll('[data-min-role]').forEach((el) => {
      const min = ROLE_LEVEL[el.getAttribute('data-min-role')] || 1;
      el.style.display = lvl >= min ? '' : 'none';
    });
  }

  async function initSession() {
    const token = getToken();
    if (!token) {
      showView('pae-login-view');
      return;
    }
    const me = await api('me');
    if (me.status === 401) {
      setToken('');
      showView('pae-login-view');
      return;
    }
    if (me.status === 403 || !me.ok) {
      showView('pae-403-view');
      return;
    }
    state.pae_role = me.data.pae_role;
    state.usuario = me.data;
    showView('pae-app-view');
    applyRoleVisibility();
    $('pae-user-badge').textContent = `${me.data.nombre} • ${me.data.cargo || 'Funcionario'} • Rol: ${me.data.pae_role}`;
    await loadDashboard();
  }

  async function loadDashboard() {
    const res = await api('dashboard');
    if (!res.ok) {
      if (res.status === 403) showView('pae-403-view');
      return;
    }
    state.config = res.data.config;
    state.balance = res.data.balance;
    state.quotas = res.data.quotas || [];
    state.students = res.data.students || [];
    state.historical = res.data.historical || [];
    state.anomalies = res.data.anomalies || [];

    renderSemaphore();
    renderCourseSelectors();
    renderCourseCards();
    renderStudentsTable();
    renderDashboardTab();
    renderAnomalies();
  }

  function renderSemaphore(overrideAssigned) {
    const b = state.balance;
    if (!b) return;
    const asignado = overrideAssigned != null ? overrideAssigned : b.asignado_actual;
    const diff = b.bolsa_distribuible - asignado;
    const cls = diff === 0 ? 'verde' : diff > 0 ? 'ambar' : 'rojo';
    const el = $('pae-semaphore');
    el.className = 'pae-semaphore ' + cls;
    const modo = state.config?.publish_mode === 'OFICIAL' ? 'OFICIAL' : 'BORRADOR';
    const estadoTexto = diff === 0 ? 'CUADRADO' : diff > 0 ? `Faltan ${diff}` : `Exceso +${Math.abs(diff)}`;
    el.textContent = `Asignados: ${asignado} / ${b.bolsa_distribuible} (${estadoTexto}) + NT (${b.reserva_nt}) = ${asignado + b.reserva_nt} / ${b.total_establecimiento} • ${modo}`;
  }

  function renderCourseSelectors() {
    const selFilter = $('pae-filter-course');
    const selAdd = $('add-course');
    const opts = state.quotas.map((q) => `<option value="${esc(q.code)}">${esc(q.course_2027)}</option>`).join('');
    selFilter.innerHTML = '<option value="">Todos los cursos 2027</option>' + opts;
    selAdd.innerHTML = opts;
  }

  async function updateSingleCourseQuota(code, newVal) {
    const val = Math.max(0, Number(newVal) || 0);
    const res = await api('quotas', { method: 'PATCH', body: { quotas: [{ code, assigned_quota: val }] } });
    if (res.ok) {
      await loadDashboard();
    } else {
      alert(res.data?.texto || res.data?.error || 'No se pudo actualizar el cupo del curso.');
    }
  }

  function renderCourseCards() {
    const container = $('pae-course-cards');
    const isAdmin = state.pae_role === 'ADMIN_PAE';
    const activeCode = $('pae-filter-course').value;
    container.innerHTML = state.quotas
      .map((q) => {
        const sel = state.students.filter((s) => s.target_course_code === q.code && s.computed_selection === 'SELECCIONADO').length;
        const wait = state.students.filter((s) => s.target_course_code === q.code && s.computed_selection === 'LISTA_ESPERA').length;
        const isActive = activeCode === q.code;
        const note1b = q.code === '1B' ? ' • Provisorio (nuevos)' : '';
        return `
          <div class="pae-course-card ${isActive ? 'active' : ''}" data-course-card="${esc(q.code)}" title="Haz clic para filtrar la nómina de ${esc(q.course_2027)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <span class="pae-kpi-label" style="color:#0f3d3e;">${esc(q.course_2027)}</span>
              <span class="pae-badge ${sel === q.assigned_quota ? 'alta' : 'info'}">${sel}/${q.assigned_quota}</span>
            </div>
            <div style="font-size:0.78rem; color:#475569; margin-top:4px;">
              Seleccionados: <b>${sel}</b> • Espera: <b>${wait}</b> • Base: ${q.applicants_in_base}${note1b}
            </div>
            ${
              isAdmin
                ? `<div class="pae-quota-stepper" data-stepper="1">
                    <span style="font-size:0.75rem; color:#475569; margin-right:4px;">Cupo:</span>
                    <button type="button" data-step-dec="${esc(q.code)}" aria-label="Disminuir cupo">-</button>
                    <input type="number" min="0" value="${q.assigned_quota}" data-card-quota="${esc(q.code)}">
                    <button type="button" data-step-inc="${esc(q.code)}" aria-label="Aumentar cupo">+</button>
                  </div>`
                : `<div style="font-size:0.82rem; font-weight:700; color:#0f3d3e; margin-top:6px;">Cupo asignado: ${q.assigned_quota}</div>`
            }
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-course-card]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-stepper]')) return;
        const code = card.getAttribute('data-course-card');
        const selEl = $('pae-filter-course');
        selEl.value = selEl.value === code ? '' : code;
        renderCourseCards();
        renderStudentsTable();
      });
    });

    container.querySelectorAll('[data-step-dec]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const code = btn.getAttribute('data-step-dec');
        const inp = container.querySelector(`input[data-card-quota="${code}"]`);
        if (inp) updateSingleCourseQuota(code, Math.max(0, Number(inp.value) - 1));
      });
    });

    container.querySelectorAll('[data-step-inc]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const code = btn.getAttribute('data-step-inc');
        const inp = container.querySelector(`input[data-card-quota="${code}"]`);
        if (inp) updateSingleCourseQuota(code, Number(inp.value) + 1);
      });
    });

    container.querySelectorAll('[data-card-quota]').forEach((inp) => {
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', () => {
        const code = inp.getAttribute('data-card-quota');
        updateSingleCourseQuota(code, inp.value);
      });
    });
  }

  function renderStudentsTable() {
    const tbody = $('pae-students-tbody');
    const q = norm($('pae-search').value);
    const courseFilter = $('pae-filter-course').value;
    const subtab = $('pae-subtab').value;
    const isAdmin = state.pae_role === 'ADMIN_PAE';

    let list = [];
    if (subtab === 'SELECCIONADO' || subtab === 'LISTA_ESPERA') {
      list = state.students.filter((s) => s.computed_selection === subtab);
    } else if (subtab === 'HISTORICO') {
      list = state.historical.filter((s) => s.tramo !== 'NO_BENEFICIARIO_2026');
    } else {
      list = state.historical.filter((s) => s.tramo === 'NO_BENEFICIARIO_2026');
    }

    list = list.filter((s) => {
      if (courseFilter && s.target_course_code !== courseFilter) return false;
      if (q && !norm(s.name).includes(q) && !norm(s.run || '').includes(q)) return false;
      return true;
    });

    tbody.innerHTML = list.slice(0, 300).map((s, idx) => {
      const metrica =
        s.tramo === 'LIRMI_2B_5B'
          ? `Injust: <b>${s.inj_ano}</b> | Tot: ${s.tot_ano} | S2: ${s.inj_s2}${s.alerta_continuidad ? ' <span class="pae-badge media">Alerta Cont.</span>' : ''}`
          : s.tramo === 'MERITOCRACIA_6B_4M' || s.tramo === 'EGRESADO_2026'
          ? `Índice: <b>${Number(s.effective_indice ?? s.indice ?? 0).toFixed(1)}</b> | Aprov: ${Math.round(Number(s.effective_aprov ?? s.aprov ?? 0) * 100)}% (D:${s.caso_d} A:${s.caso_a} B:${s.caso_b} C:${s.caso_c})`
          : s.status;

      const badgeCls =
        s.effective_prioridad === 'Prioridad Alta' || s.zero_absences_priority
          ? 'alta'
          : s.effective_prioridad === 'Prioridad Media'
          ? 'media'
          : s.computed_selection === 'SELECCIONADO'
          ? 'info'
          : 'baja';

      return `
        <tr>
          <td>${s.computed_rank || idx + 1}</td>
          <td>${esc(s.target_course_2027 || s.origin_course_2026)}${s.section_division ? ' (' + esc(s.section_division) + ')' : ''}</td>
          <td>${esc(s.run || '—')}</td>
          <td><strong>${esc(s.name)}</strong></td>
          <td>${esc(s.tramo)}</td>
          <td>${metrica}</td>
          <td><span class="pae-badge ${badgeCls}">${esc(s.effective_prioridad || s.prioridad || s.computed_selection)}</span></td>
          <td class="no-print">
            <button type="button" class="pae-btn outline" style="padding:4px 8px; font-size:0.75rem;" data-ficha="${esc(s.id)}">Ficha</button>
            ${isAdmin && s.status === 'Activo' ? `<button type="button" class="pae-btn danger" style="padding:4px 8px; font-size:0.75rem;" data-retirar="${esc(s.id)}">Retirar</button>` : ''}
            ${isAdmin && s.target_course_code === '1M' ? `<button type="button" class="pae-btn sec" style="padding:4px 8px; font-size:0.75rem;" data-div1m="${esc(s.id)}">A/B</button>` : ''}
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-ficha]').forEach((b) =>
      b.addEventListener('click', () => openFicha(b.getAttribute('data-ficha')))
    );
    tbody.querySelectorAll('[data-retirar]').forEach((b) =>
      b.addEventListener('click', () => retirarEstudiante(b.getAttribute('data-retirar')))
    );
    tbody.querySelectorAll('[data-div1m]').forEach((b) =>
      b.addEventListener('click', () => toggleDivision1M(b.getAttribute('data-div1m')))
    );
  }

  function openFicha(id) {
    const s = [...state.students, ...state.historical].find((x) => x.id === id);
    if (!s) return;
    $('ficha-title').textContent = s.name;
    const months = Object.entries(s.per_month || {})
      .map(([m, v]) => `<tr><td>${esc(m)}</td><td>${v.habiles}</td><td>${v.D}</td><td>${v.A}</td><td>${v.B}</td><td>${v.C}</td></tr>`)
      .join('');
    const casoE = (s.caso_e_resueltos || [])
      .map((e) => `<li>${esc(e.date)}: Lirmi ${esc(e.lirmi_status)} → <b>${esc(e.assigned)}</b></li>`)
      .join('');
    $('ficha-body').innerHTML = `
      <p><b>Curso 2027:</b> ${esc(s.target_course_2027)} | <b>RUN:</b> ${esc(s.run || 'Sin RUN')} | <b>Estado:</b> ${esc(s.status)}</p>
      ${months ? `<table class="pae-table"><thead><tr><th>Mes</th><th>Hábiles</th><th>D</th><th>A</th><th>B</th><th>C</th></tr></thead><tbody>${months}</tbody></table>` : ''}
      ${casoE ? `<h4>Casos E Resueltos (Manda Lirmi)</h4><ul>${casoE}</ul>` : ''}
      ${s.notes ? `<p><b>Notas:</b> ${esc(s.notes)}</p>` : ''}
    `;
    $('modal-ficha').classList.add('open');
  }

  async function retirarEstudiante(id) {
    if (!confirm('¿Marcar estudiante como Retirado? Esto liberará automáticamente su cupo.')) return;
    const res = await api('students', { method: 'PATCH', body: { id, status: 'Retirado' } });
    if (res.ok) await loadDashboard();
  }

  async function toggleDivision1M(id) {
    const s = state.students.find((x) => x.id === id);
    const next = s?.section_division === 'A' ? 'B' : 'A';
    const res = await api('students', { method: 'PATCH', body: { id, section_division: next } });
    if (res.ok) await loadDashboard();
  }

  function renderDashboardTab() {
    const b = state.balance;
    const c = state.config;
    if (!b || !c) return;
    $('pae-kpi-cards').innerHTML = `
      <div class="pae-kpi"><div class="pae-kpi-label">Cupos Totales 2027</div><div class="pae-kpi-val">${b.total_establecimiento}</div></div>
      <div class="pae-kpi"><div class="pae-kpi-label">Reserva NT1 + NT2</div><div class="pae-kpi-val">${b.reserva_nt}</div></div>
      <div class="pae-kpi"><div class="pae-kpi-label">Bolsa Distribuible (1ºB–4ºM)</div><div class="pae-kpi-val">${b.bolsa_distribuible}</div></div>
      <div class="pae-kpi"><div class="pae-kpi-label">Asignado Actual</div><div class="pae-kpi-val">${b.asignado_actual}</div></div>
    `;
    $('cfg-total').value = c.total_quotas;
    $('cfg-nt').value = c.nt_reserve;
    $('cfg-1b').value = c.first_grade_quotas;
    $('cfg-max-inj').value = c.max_unjustified_2b_5b;
    $('cfg-min-idx').value = c.min_merit_index_6b_4m;
    $('cfg-mode').value = c.publish_mode;

    const isAdmin = state.pae_role === 'ADMIN_PAE';
    $('pae-quotas-tbody').innerHTML = state.quotas
      .map((q) => {
        const sel = state.students.filter((s) => s.target_course_code === q.code && s.computed_selection === 'SELECCIONADO').length;
        const wait = state.students.filter((s) => s.target_course_code === q.code && s.computed_selection === 'LISTA_ESPERA').length;
        return `
          <tr>
            <td><b>${esc(q.code)}</b></td>
            <td>${esc(q.course_2027)}</td>
            <td>${esc(q.origin_2026)}</td>
            <td>${esc(q.criteria)}</td>
            <td>${q.applicants_in_base}</td>
            <td><input type="number" min="0" class="pae-input quota-edit-input" data-code="${esc(q.code)}" value="${q.assigned_quota}" style="width:80px;" ${isAdmin ? '' : 'disabled'}></td>
            <td><b>${sel}</b></td>
            <td>${wait}</td>
          </tr>
        `;
      })
      .join('');

    document.querySelectorAll('.quota-edit-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const sum = Array.from(document.querySelectorAll('.quota-edit-input')).reduce(
          (acc, el) => acc + Math.max(0, Number(el.value) || 0),
          0
        );
        renderSemaphore(sum);
      });
    });
  }

  function renderAnomalies() {
    const isAdmin = state.pae_role === 'ADMIN_PAE';
    const events = state.anomalies.filter((a) => a.event_kind !== 'DIA_HABIL_BASE');
    const baseCount = state.anomalies.filter((a) => a.event_kind === 'DIA_HABIL_BASE').length;
    const listEl = $('pae-anomalies-list');
    if (!events.length) {
      listEl.innerHTML = `<p style="color:#475569; font-size:0.85rem;">Calendario base cargado: <b>${baseCount} días hábiles</b> (2º Semestre 2026). Sin anomalías ni bloqueos registrados aún.</p>`;
      return;
    }
    listEl.innerHTML =
      `<p style="font-size:0.82rem; color:#475569;">Días hábiles base: <b>${baseCount}</b></p>` +
      events
        .map(
          (a) => `
        <div style="border:1px solid #cbd5e1; border-radius:8px; padding:10px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div>
            <b>${esc(a.event_type)}</b> (${esc(a.date_from)} → ${esc(a.date_to)})
            <div style="font-size:0.78rem; color:#475569;">Alcance: ${esc(a.scope)} | Regla: ${esc(a.rule)} | ${esc(a.description)}</div>
          </div>
          ${isAdmin ? `<button type="button" class="pae-btn danger" style="padding:4px 8px; font-size:0.75rem;" data-del-anom="${esc(a.id)}">Quitar</button>` : ''}
        </div>
      `
        )
        .join('');

    listEl.querySelectorAll('[data-del-anom]').forEach((b) =>
      b.addEventListener('click', async () => {
        const res = await api('calendar?id=' + encodeURIComponent(b.getAttribute('data-del-anom')), { method: 'DELETE' });
        if (res.ok) await loadDashboard();
      })
    );
  }

  async function loadAudit() {
    const res = await api('audit');
    if (!res.ok) return;
    $('pae-audit-tbody').innerHTML = (res.data.logs || [])
      .map(
        (l) => `
      <tr>
        <td>${new Date(l.created_at).toLocaleString('es-CL')}</td>
        <td>${esc(l.actor_name)}</td>
        <td><b>${esc(l.action)}</b></td>
        <td>${esc(l.entity_type)}</td>
        <td style="font-size:0.76rem;"><code>${esc(JSON.stringify(l.details))}</code></td>
      </tr>
    `
      )
      .join('');
  }

  async function loadSyncStatus() {
    const res = await api('sync/status');
    if (!res.ok) return;
    const d = res.data;
    $('sync-status-box').innerHTML = `
      <b>Estado Remoto:</b> ${esc(d.publish_mode)} |
      Asignados: <b>${d.total_asignado} / ${d.bolsa_distribuible}</b> |
      Push Oficial Permitido: <b>${d.official_push_allowed ? 'SÍ' : 'BLOQUEADO (>244)'}</b>
    `;
    $('sync-runs-list').innerHTML = (d.runs || [])
      .map(
        (r) => `
      <div style="border:1px solid #cbd5e1; border-radius:8px; padding:8px 12px; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
        <div><b>${esc(r.direction)}</b> (${esc(r.status)}) — ${new Date(r.created_at).toLocaleString('es-CL')} — ${esc(JSON.stringify(r.summary))}</div>
        ${r.status === 'COMPLETED' ? `<button type="button" class="pae-btn warn" style="padding:4px 10px; font-size:0.76rem;" data-rollback="${esc(r.id)}">Rollback</button>` : ''}
      </div>
    `
      )
      .join('');
    $('sync-runs-list').querySelectorAll('[data-rollback]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('¿Restaurar snapshot previo a esta sincronización?')) return;
        const r = await api('sync/rollback', { method: 'POST', body: { run_id: b.getAttribute('data-rollback') } });
        if (r.ok) {
          alert('Rollback ejecutado correctamente.');
          await loadDashboard();
          await loadSyncStatus();
        }
      })
    );
  }

  // Event listeners
  document.addEventListener('DOMContentLoaded', () => {
    $('pae-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const rut = $('pae-rut').value.trim();
      const clave = $('pae-clave').value;
      const errEl = $('pae-login-err');
      errEl.style.display = 'none';

      const resp = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rut, clave, rol: 'funcionario' }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.token) {
        errEl.textContent = data.texto || 'Credenciales inválidas.';
        errEl.style.display = 'block';
        return;
      }
      setToken(data.token);
      await initSession();
    });

    const doLogout = () => {
      setToken('');
      showView('pae-login-view');
    };
    $('pae-btn-logout').addEventListener('click', doLogout);
    $('pae-403-logout').addEventListener('click', doLogout);
    $('pae-btn-refresh').addEventListener('click', loadDashboard);

    $('pae-nav-tabs').querySelectorAll('.pae-tab-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        $('pae-nav-tabs').querySelectorAll('.pae-tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.getAttribute('data-tab');
        document.querySelectorAll('.pae-tab-panel').forEach((p) => (p.style.display = 'none'));
        $('tab-' + tab).style.display = 'block';
        if (tab === 'auditoria') await loadAudit();
        if (tab === 'sync') await loadSyncStatus();
      });
    });

    ['pae-search', 'pae-filter-course', 'pae-subtab'].forEach((id) => {
      $(id).addEventListener('input', () => {
        if (id === 'pae-filter-course') renderCourseCards();
        renderStudentsTable();
      });
      $(id).addEventListener('change', () => {
        if (id === 'pae-filter-course') renderCourseCards();
        renderStudentsTable();
      });
    });

    // Save Config
    $('btn-save-config').addEventListener('click', async () => {
      const res = await api('config', {
        method: 'PATCH',
        body: {
          total_quotas: Number($('cfg-total').value),
          nt_reserve: Number($('cfg-nt').value),
          first_grade_quotas: Number($('cfg-1b').value),
          max_unjustified_2b_5b: Number($('cfg-max-inj').value),
          min_merit_index_6b_4m: Number($('cfg-min-idx').value),
          publish_mode: $('cfg-mode').value,
        },
      });
      if (!res.ok) {
        alert(res.data?.texto || res.data?.error || 'Error al guardar configuración');
        return;
      }
      await loadDashboard();
    });

    // Save Quotas
    $('btn-save-quotas').addEventListener('click', async () => {
      const quotas = Array.from(document.querySelectorAll('.quota-edit-input')).map((inp) => ({
        code: inp.getAttribute('data-code'),
        assigned_quota: Number(inp.value),
      }));
      const res = await api('quotas', { method: 'PATCH', body: { quotas } });
      if (res.ok) await loadDashboard();
    });

    // Rebalance preview & apply
    $('btn-rebalance-preview').addEventListener('click', async () => {
      const strategy = $('rebalance-strategy').value;
      const res = await api('quotas', { method: 'PATCH', body: { rebalance_strategy: strategy, preview: true } });
      if (res.ok) {
        $('rebalance-preview-box').innerHTML = (res.data.proposal || [])
          .map((r) => `<div>${esc(r.course_2027)}: ${r.before} → <b>${r.after}</b> (${r.delta >= 0 ? '+' + r.delta : r.delta})</div>`)
          .join('');
        $('btn-rebalance-apply').style.display = 'inline-block';
      }
    });
    $('btn-rebalance-apply').addEventListener('click', async () => {
      const strategy = $('rebalance-strategy').value;
      const res = await api('quotas', { method: 'PATCH', body: { rebalance_strategy: strategy, preview: false } });
      if (res.ok) {
        $('btn-rebalance-apply').style.display = 'none';
        $('rebalance-preview-box').innerHTML = '';
        await loadDashboard();
      }
    });

    // Add student + Conflict modal
    $('pae-btn-add-student').addEventListener('click', () => $('modal-add-student').classList.add('open'));
    $('btn-cancel-add').addEventListener('click', () => $('modal-add-student').classList.remove('open'));
    $('btn-close-ficha').addEventListener('click', () => $('modal-ficha').classList.remove('open'));
    $('btn-cancel-conflict').addEventListener('click', () => $('modal-conflict').classList.remove('open'));

    $('btn-submit-add').addEventListener('click', async () => {
      const payload = {
        name: $('add-name').value.trim(),
        run: $('add-run').value.trim(),
        target_course_code: $('add-course').value,
        inj_ano: Number($('add-inj').value || 0),
        indice: Number($('add-idx').value || 0),
      };
      $('add-error').style.display = 'none';
      const res = await api('students', { method: 'POST', body: payload });
      if (res.status === 409 && res.data.conflict) {
        state.pendingStudentPayload = payload;
        $('modal-add-student').classList.remove('open');
        const c = res.data.cutoff_student;
        $('conflict-banner').innerHTML = `<b>Alerta de Prioridad por Ranking:</b> ${res.data.course_full ? `El curso alcanzó su cupo (${res.data.selected_count}/${res.data.quota}).` : ''} ${res.data.lower_priority ? 'El estudiante entrante tiene menor prioridad que el corte actual.' : ''}`;
        $('conflict-compare').innerHTML = `
          <div class="pae-compare-box">
            <b>Estudiante Entrante</b>
            <div>${esc(payload.name)}</div>
            <div>Faltas Injust: ${payload.inj_ano} | Índice: ${payload.indice}</div>
          </div>
          <div class="pae-compare-box">
            <b>Estudiante en Corte Actual (#${c ? c.rank_position : '—'})</b>
            <div>${c ? esc(c.name) : 'Sin estudiante de corte'}</div>
            <div>${c ? `Faltas: ${c.inj_ano} | Índice: ${c.indice} (${esc(c.prioridad)})` : ''}</div>
          </div>
        `;
        $('modal-conflict').classList.add('open');
        return;
      }
      if (!res.ok) {
        $('add-error').textContent = res.data?.texto || res.data?.error || 'Error al agregar estudiante.';
        $('add-error').style.display = 'block';
        return;
      }
      $('modal-add-student').classList.remove('open');
      await loadDashboard();
    });

    document.querySelectorAll('[data-resolve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.pendingStudentPayload) return;
        const type = btn.getAttribute('data-resolve');
        const causal = $('conflict-causal').value.trim();
        const reason = $('conflict-reason').value.trim();
        if (type === 'EXCEPCION_DIRECTIVA' && (!causal || !reason)) {
          alert('Para forzar Excepción Directiva debes indicar Causal y Motivo obligatorios.');
          return;
        }
        const res = await api('students', {
          method: 'POST',
          body: { ...state.pendingStudentPayload, resolution: { type, causal, reason } },
        });
        if (!res.ok) {
          alert(res.data?.texto || res.data?.error || 'No se pudo aplicar la resolución.');
          return;
        }
        $('modal-conflict').classList.remove('open');
        state.pendingStudentPayload = null;
        await loadDashboard();
      });
    });

    // Calendar anomaly
    $('btn-add-anomaly').addEventListener('click', async () => {
      const targetsRaw = $('cal-targets').value.trim();
      const target_courses = targetsRaw ? targetsRaw.split(',').map((s) => s.trim().toUpperCase()) : [];
      const res = await api('calendar', {
        method: 'POST',
        body: {
          event_kind: $('cal-kind').value,
          event_type: $('cal-type').value,
          date_from: $('cal-from').value,
          date_to: $('cal-to').value || $('cal-from').value,
          scope: $('cal-scope').value,
          target_courses,
          rule: $('cal-rule').value,
          description: $('cal-desc').value,
        },
      });
      if (res.ok) await loadDashboard();
      else alert(res.data?.error || 'Error al registrar anomalía');
    });

    // Export CSV & Print
    $('btn-export-csv').addEventListener('click', () => {
      const rows = [['Curso 2027', 'RUN', 'Estudiante', 'Tramo', 'Estado', 'Injustificadas', 'Indice']];
      state.students.forEach((s) => {
        rows.push([
          s.target_course_2027 || '',
          s.run || '',
          s.name || '',
          s.tramo || '',
          s.computed_selection || '',
          s.inj_ano ?? '',
          s.effective_indice ?? s.indice ?? '',
        ]);
      });
      const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Nomina_PAE_JUNAEB_2027_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
    });
    $('btn-print-acta').addEventListener('click', () => window.print());

    // Import CSV
    $('btn-import-csv').addEventListener('click', async () => {
      const file = $('pae-import-file').files[0];
      if (!file) return alert('Selecciona un archivo CSV.');
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter(Boolean);
      const sep = lines[0].includes(';') ? ';' : ',';
      const headers = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
        const obj = {};
        headers.forEach((h, i) => (obj[h] = cols[i]));
        return obj;
      });
      const res = await api('import', { method: 'POST', body: { rows } });
      $('import-status').textContent = res.ok ? `✅ Importados ${res.data.imported} registros.` : 'Error al importar.';
      if (res.ok) await loadDashboard();
    });

    // Sync Local <-> Remoto
    $('btn-sync-export').addEventListener('click', async () => {
      const res = await api('sync/offline-export');
      if (!res.ok) return alert('Error al exportar snapshot.');
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pae-backup-${new Date().toISOString().slice(0, 10)}.pae-sync.json`;
      a.click();
    });

    $('btn-sync-diff').addEventListener('click', async () => {
      const file = $('sync-file-input').files[0];
      if (!file) return alert('Selecciona un archivo .pae-sync.json para comparar.');
      const parsed = JSON.parse(await file.text());
      state.pendingSyncPayload = parsed;
      const res = await api('sync/diff', { method: 'POST', body: { data: parsed.data || parsed } });
      if (!res.ok) return alert(res.data?.error || 'Error en Dry-Run');
      const d = res.data.diff;
      state.pendingDiff = d;
      $('sync-status-box').innerHTML = `Dry-Run: Crear <b>${d.to_create.length}</b> | Actualizar <b>${d.to_update.length}</b> | Conflictos: <b>${d.conflicts.length}</b> | Sin cambios: ${d.unchanged}`;
      $('btn-sync-push').style.display = 'inline-block';
    });

    $('btn-sync-push').addEventListener('click', async () => {
      if (!state.pendingSyncPayload) return;
      const resolutions = {};
      (state.pendingDiff?.conflicts || []).forEach((c) => {
        resolutions[`${c.table}:${c.id}`] = confirm(`Conflicto en ${c.table} (${c.id}). ¿Aceptar versión LOCAL sobre REMOTA?`)
          ? 'USE_LOCAL'
          : 'KEEP_REMOTE';
      });
      const res = await api('sync/offline-import', {
        method: 'POST',
        body: { ...state.pendingSyncPayload, resolutions },
      });
      if (!res.ok) return alert(res.data?.texto || res.data?.error || 'Error al aplicar sync.');
      alert('Sincronización aplicada correctamente.');
      $('btn-sync-push').style.display = 'none';
      await loadDashboard();
      await loadSyncStatus();
    });

    initSession();
  });
})();
