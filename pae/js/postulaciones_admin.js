(function () {
  'use strict';

  const TOKEN_KEY = 'mirice_pae_token';
  const INGRESO_LABELS = {
    SIN_INGRESOS: 'Sin ingresos',
    MENOS_600K: 'Menos de $600.000',
    '600K_1M': 'Entre $600.000 y $1.000.000',
    '1M_2M': 'Entre $1.000.000 y $2.000.000',
    MAS_2M: 'Más de $2.000.000',
  };
  let allRows = [];
  let summary = null;

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getToken() {
    try {
      const direct = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
      if (direct) return direct;
      for (const k of ['mirice_admin_session', 'mirice_active_session']) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.token) return parsed.token;
        }
      }
      return sessionStorage.getItem('mirice_token') || '';
    } catch (e) {
      return '';
    }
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

  function renderSummary() {
    const box = $('post-kpi-cards');
    if (!box || !summary) return;
    box.innerHTML = `
      <div class="pae-kpi"><div class="lbl">Postulaciones Recibidas</div><div class="val">${summary.total_postulaciones}</div></div>
      <div class="pae-kpi"><div class="lbl">Con Cartola RSH</div><div class="val">${summary.con_cartola_rsh}</div></div>
      <div class="pae-kpi"><div class="lbl">Tramo RSH 0–40%</div><div class="val">${summary.tramo_0_40}</div></div>
      <div class="pae-kpi"><div class="lbl">RSH Validados</div><div class="val">${summary.rsh_validados}</div></div>
      <div class="pae-kpi"><div class="lbl">Nuevos SAE 2027</div><div class="val">${summary.nuevos_sae}</div></div>
      <div class="pae-kpi"><div class="lbl">Alertas Alimentarias</div><div class="val">${summary.alertas_alimentarias}</div></div>
    `;
  }

  function getFilteredRows() {
    const q = ($('post-search')?.value || '').trim().toLowerCase();
    const rsh = $('post-filter-rsh')?.value || '';
    const scope = $('post-filter-scope')?.value || 'POSTULANTES';

    return allRows.filter((r) => {
      if (scope === 'POSTULANTES' && !r.postulo_pae_2027) return false;
      if (scope === 'NUEVOS_SAE' && !r.nuevo_sae) return false;
      if (scope === 'SIN_POSTULAR' && r.postulo_pae_2027) return false;
      if (rsh && r.rsh_tramo !== rsh) return false;
      if (q) {
        const hay = `${r.nombre_efectivo || ''} ${r.rut_norm || ''} ${r.curso_2027 || ''} ${r.folio_postulacion || ''} ${r.apoderado_nombre_pae || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTable() {
    const tbody = $('post-tbody');
    if (!tbody) return;
    const rows = getFilteredRows();

    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#64748b;padding:18px;">No hay registros para el filtro seleccionado.</td></tr>';
      return;
    }

    tbody.innerHTML = rows.map((r) => {
      const crits = Array.isArray(r.criterios_vulnerabilidad) ? r.criterios_vulnerabilidad.join(', ') : '';
      const metrica = r.tramo_pae === 'MERITOCRACIA_6B_4M'
        ? `Índ: ${r.indice ?? '—'} | Alm: ${r.almuerzos ?? 0}`
        : (r.tramo_pae === 'LIRMI_2B_5B' ? `Injust: ${r.inj_ano ?? 0} | S2: ${r.inj_s2 ?? 0}` : (r.nuevo_sae ? 'Nuevo SAE' : '—'));

      const btnCartola = r.tiene_cartola_rsh
        ? `<button type="button" class="pae-btn outline btn-open-rsh" data-id="${esc(r.postulacion_id)}" style="padding:4px 8px;font-size:0.76rem;">📄 Ver RSH</button>`
        : '<span style="color:#94a3b8;font-size:0.78rem;">Sin adjunto</span>';

      const btnVal = r.postulacion_id
        ? `<button type="button" class="pae-btn ${r.rsh_validado ? 'sec' : ''} btn-toggle-val" data-id="${esc(r.postulacion_id)}" data-val="${r.rsh_validado ? '1' : '0'}" style="padding:4px 8px;font-size:0.76rem;">${r.rsh_validado ? '✅ Validado' : 'Validar'}</button>`
        : '';

      return `
        <tr>
          <td style="font-family:Consolas,monospace;font-size:0.78rem;">${esc(r.folio_postulacion || '—')}</td>
          <td><b>${esc(r.curso_2027 || '—')}</b>${r.nuevo_sae ? '<br><span style="color:#d97706;font-size:0.72rem;font-weight:700;">NUEVO SAE</span>' : ''}</td>
          <td style="font-family:Consolas,monospace;font-size:0.8rem;">${esc(r.rut_norm || '—')}</td>
          <td><b>${esc(r.nombre_efectivo || r.nombre_lirmi || '—')}</b>${r.alerta_alimentaria ? ' <span title="Alergia / Celiaquía" style="color:#dc2626;font-weight:700;">⚠️ Alergia</span>' : ''}</td>
          <td style="font-size:0.8rem;">${esc(r.apoderado_nombre_pae || '—')}<br><span style="color:#475569;">${esc(r.telefono_efectivo || '—')}</span></td>
          <td><b>${esc(r.rsh_tramo ? (r.rsh_tramo === 'NO_SABE' ? 'No sabe' : r.rsh_tramo + '%') : '—')}</b>${r.ingreso_hogar_tramo ? '<br><span style="font-size:0.74rem;color:#0f2c67;">' + esc(INGRESO_LABELS[r.ingreso_hogar_tramo] || r.ingreso_hogar_tramo) + '</span>' : ''}<br><span style="font-size:0.75rem;color:#64748b;">${esc(r.sector || '')} ${r.comuna_localidad ? '• ' + esc(r.comuna_localidad) : ''}</span></td>
          <td style="font-size:0.76rem;max-width:190px;">${esc(crits || '—')}</td>
          <td style="font-size:0.78rem;">${esc(metrica)}</td>
          <td style="white-space:nowrap;display:flex;gap:4px;align-items:center;">${btnCartola} ${btnVal}</td>
        </tr>
      `;
    }).join('');
  }

  async function loadPostulaciones() {
    const tbody = $('post-tbody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:18px;">Cargando postulaciones PAE 2027...</td></tr>';
    const res = await api('postulaciones');
    if (!res.ok) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#b91c1c;padding:18px;">Error al cargar postulaciones (${esc(res.data?.error || res.status)}).</td></tr>`;
      return;
    }
    allRows = res.data.rows || [];
    summary = res.data.resumen || null;
    renderSummary();
    renderTable();
  }

  function exportCsv() {
    const rows = getFilteredRows();
    const headers = [
      'Folio', 'Postuló 2027', 'Nuevo SAE', 'RUT', 'Nombre', 'Curso 2026', 'Curso 2027', 'Tramo PAE',
      'Apoderado', 'Teléfono Efectivo', 'Email Efectivo', 'Teléfono Lirmi', 'Email Lirmi',
      'Comuna/Localidad', 'Sector', 'Transporte Escolar', 'Vive Alejado', 'Cant. Hermanos Liceo',
      'Tramo RSH', 'Orden RSH', 'Ingreso Promedio Hogar', 'Tiene Cartola', 'RSH Validado', 'Criterios Vulnerabilidad', 'Alerta Alimentaria',
      'Inasist. Injust. Año', 'Inasist. Injust. S2', 'Días Hábiles', 'Almuerzos', 'Índice Meritocracia', 'Ranking', 'Estado PAE'
    ];
    const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const lines = [headers.map(csvCell).join(';')];
    rows.forEach((r) => {
      lines.push([
        r.folio_postulacion, r.postulo_pae_2027 ? 'Sí' : 'No', r.nuevo_sae ? 'Sí' : 'No',
        r.rut_norm, r.nombre_efectivo, r.curso_2026, r.curso_2027, r.tramo_pae,
        r.apoderado_nombre_pae, r.telefono_efectivo, r.email_efectivo, r.telefono_lirmi, r.email_lirmi,
        r.comuna_localidad, r.sector, r.usa_transporte_escolar ? 'Sí' : 'No', r.vive_alejado ? 'Sí' : 'No', r.cantidad_hermanos_liceo,
        r.rsh_tramo, r.rsh_orden_prioridad, INGRESO_LABELS[r.ingreso_hogar_tramo] || r.ingreso_hogar_tramo || '', r.tiene_cartola_rsh ? 'Sí' : 'No', r.rsh_validado ? 'Sí' : 'No',
        Array.isArray(r.criterios_vulnerabilidad) ? r.criterios_vulnerabilidad.join(' | ') : '',
        r.alerta_alimentaria ? 'Sí' : 'No',
        r.inj_ano, r.inj_s2, r.habiles, r.almuerzos, r.indice, r.rank_position, r.selection_state
      ].map(csvCell).join(';'));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Matriz_Priorizacion_PAE_2027_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const nav = $('pae-nav-tabs');
    if (nav) {
      nav.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tab="postulaciones"]');
        if (btn) loadPostulaciones();
      });
    }

    $('post-search')?.addEventListener('input', renderTable);
    $('post-filter-rsh')?.addEventListener('change', renderTable);
    $('post-filter-scope')?.addEventListener('change', renderTable);
    $('btn-post-refresh')?.addEventListener('click', loadPostulaciones);
    $('btn-post-export')?.addEventListener('click', exportCsv);
    $('btn-post-copy-link')?.addEventListener('click', async () => {
      const url = `${window.location.origin}/pae-2027`;
      try {
        await navigator.clipboard.writeText(url);
        alert('Enlace copiado para compartir por WhatsApp / Lirmi:\n' + url);
      } catch (e) {
        prompt('Copia este enlace para apoderados:', url);
      }
    });

    $('post-tbody')?.addEventListener('click', async (e) => {
      const rshBtn = e.target.closest('.btn-open-rsh');
      if (rshBtn) {
        const id = rshBtn.getAttribute('data-id');
        rshBtn.disabled = true;
        const res = await api('postulaciones/rsh-url', { method: 'POST', body: { postulacion_id: id } });
        rshBtn.disabled = false;
        if (!res.ok || !res.data.signedUrl) return alert('No se pudo abrir la cartola RSH.');
        window.open(res.data.signedUrl, '_blank', 'noopener,noreferrer');
        return;
      }

      const valBtn = e.target.closest('.btn-toggle-val');
      if (valBtn) {
        const id = valBtn.getAttribute('data-id');
        const nextVal = valBtn.getAttribute('data-val') !== '1';
        valBtn.disabled = true;
        const res = await api('postulaciones/validar', {
          method: 'PATCH',
          body: { postulacion_id: id, rsh_validado: nextVal, estado_revision: nextVal ? 'VALIDADA' : 'RECIBIDA' },
        });
        valBtn.disabled = false;
        if (res.ok) await loadPostulaciones();
        else alert('No se pudo actualizar la validación.');
      }
    });
  });
})();
