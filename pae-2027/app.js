(() => {
  'use strict';

  const API_BASE = '/api/pae/public';
  const MAX_BYTES = 10 * 1024 * 1024;
  const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

  const form = document.getElementById('pae-form');
  const rutInput = document.getElementById('f_rut');
  const btnBuscarRut = document.getElementById('btn-buscar-rut');
  const lookupStatus = document.getElementById('lookup-status');
  const studentFields = document.getElementById('student-fields');
  const nombreInput = document.getElementById('f_nombre');
  const curso2027Select = document.getElementById('f_curso_2027');
  const cursoActualWrap = document.getElementById('wrap-curso-actual');
  const cursoActualInput = document.getElementById('f_curso_actual');

  const tieneHermanosChk = document.getElementById('f_tiene_hermanos');
  const hermanosContainer = document.getElementById('hermanos-container');
  const hermanosList = document.getElementById('hermanos-list');
  const btnAddHermano = document.getElementById('btn-add-hermano');

  const fileInput = document.getElementById('f_rsh_file');
  const uploadStatus = document.getElementById('upload-status');

  const critNinguna = document.getElementById('crit-ninguna');
  const critOtro = document.getElementById('crit-otro');
  const wrapCriterioOtro = document.getElementById('wrap-criterio-otro');

  const formError = document.getElementById('form-error');
  const btnSubmit = document.getElementById('btn-submit');
  const receiptSection = document.getElementById('receipt-section');
  const recFolio = document.getElementById('rec-folio');
  const recMeta = document.getElementById('rec-meta');
  const recReemplazoNote = document.getElementById('rec-reemplazo-note');

  const state = {
    rutValidated: false,
    rutNorm: '',
    encontrado: false,
    uploadedRsh: null, // { path, mime, size, name }
  };

  function showAlert(el, type, msg) {
    el.className = 'alert alert-' + type;
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function hideAlert(el) {
    el.classList.add('hidden');
  }

  function normalizeCourseMatch(label) {
    const clean = String(label || '').toLowerCase().replace(/[º°]/g, '°').trim();
    for (const opt of curso2027Select.options) {
      if (!opt.value) continue;
      if (clean.startsWith(opt.value.toLowerCase())) return opt.value;
    }
    return '';
  }

  function addSiblingRow() {
    const idx = hermanosList.children.length + 1;
    const row = document.createElement('div');
    row.className = 'sibling-row';
    row.innerHTML = `
      <div class="field">
        <label>Nombre Hermano/a ${idx}</label>
        <input type="text" class="sib-nombre" placeholder="Nombre completo" />
      </div>
      <div class="field">
        <label>RUT (opcional)</label>
        <input type="text" class="sib-rut" placeholder="Ej: 23.456.789-0" />
      </div>
      <div class="field">
        <label>Curso 2027</label>
        <input type="text" class="sib-curso" placeholder="Ej: 3° Básico" />
      </div>
      <button type="button" class="btn btn-outline btn-sm sib-del" title="Quitar">✕</button>
    `;
    row.querySelector('.sib-del').addEventListener('click', () => {
      row.remove();
      if (hermanosList.children.length === 0) addSiblingRow();
    });
    hermanosList.appendChild(row);
  }

  tieneHermanosChk.addEventListener('change', () => {
    if (tieneHermanosChk.checked) {
      hermanosContainer.classList.remove('hidden');
      if (hermanosList.children.length === 0) addSiblingRow();
    } else {
      hermanosContainer.classList.add('hidden');
    }
  });

  btnAddHermano.addEventListener('click', () => {
    if (hermanosList.children.length < 8) addSiblingRow();
  });

  // Exclusión mutua para "Ninguna de las anteriores"
  document.querySelectorAll('input[name="criterio"]').forEach((chk) => {
    chk.addEventListener('change', () => {
      if (chk === critNinguna && critNinguna.checked) {
        document.querySelectorAll('input[name="criterio"]').forEach((o) => {
          if (o !== critNinguna) o.checked = false;
        });
      } else if (chk !== critNinguna && chk.checked) {
        critNinguna.checked = false;
      }
      wrapCriterioOtro.classList.toggle('hidden', !critOtro.checked);
    });
  });

  // Si cambia el RUT después de validar, reiniciar estado
  rutInput.addEventListener('input', () => {
    state.rutValidated = false;
    state.uploadedRsh = null;
    hideAlert(uploadStatus);
  });

  async function lookupRut() {
    hideAlert(formError);
    const rut = rutInput.value.trim();
    if (!rut) {
      showAlert(lookupStatus, 'err', 'Ingresa el RUT o IPE/DNI del estudiante antes de validar.');
      return;
    }

    btnBuscarRut.disabled = true;
    btnBuscarRut.textContent = 'Buscando...';
    hideAlert(lookupStatus);

    try {
      const resp = await fetch(`${API_BASE}/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rut }),
      });
      const data = await resp.json();

      if (!resp.ok || !data.ok) {
        showAlert(lookupStatus, 'err', data.error || 'No se pudo validar el RUT.');
        studentFields.classList.add('hidden');
        return;
      }

      state.rutValidated = true;
      state.rutNorm = data.rut_norm || rut;
      state.encontrado = !!data.encontrado;
      studentFields.classList.remove('hidden');

      if (data.encontrado) {
        nombreInput.value = data.nombre || '';
        nombreInput.readOnly = true;
        cursoActualInput.value = data.curso_actual || '';
        cursoActualWrap.classList.add('hidden');
        const matched = normalizeCourseMatch(data.curso_2027);
        if (matched) curso2027Select.value = matched;
        showAlert(
          lookupStatus,
          'ok',
          `Estudiante encontrado en nómina del Liceo: ${data.nombre}${data.curso_actual ? ' (' + data.curso_actual + ')' : ''}. Confirma el curso 2027 y continúa.`
        );
      } else {
        nombreInput.value = '';
        nombreInput.readOnly = false;
        cursoActualInput.value = '';
        cursoActualWrap.classList.remove('hidden');
        curso2027Select.value = '';
        showAlert(
          lookupStatus,
          'warn',
          'RUT no encontrado en la nómina 2026 (estudiante nuevo SAE 2027). Ingresa nombre completo y curso 2027 manualmente; quedará marcado para revisión.'
        );
      }
    } catch (err) {
      showAlert(lookupStatus, 'err', 'Error de conexión al validar el RUT. Verifica tu internet e intenta nuevamente.');
    } finally {
      btnBuscarRut.disabled = false;
      btnBuscarRut.textContent = 'Validar RUT';
    }
  }

  btnBuscarRut.addEventListener('click', lookupRut);

  // Subida directa a Supabase Storage vía Signed Upload URL (soporta hasta 10 MB)
  fileInput.addEventListener('change', async () => {
    state.uploadedRsh = null;
    hideAlert(uploadStatus);

    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    if (!rutInput.value.trim()) {
      showAlert(uploadStatus, 'err', 'Ingresa y valida primero el RUT del estudiante antes de adjuntar la cartola.');
      fileInput.value = '';
      return;
    }

    if (!ALLOWED_MIMES.has(file.type)) {
      showAlert(uploadStatus, 'err', 'Formato no permitido. Sube un archivo PDF, JPG, PNG o WebP.');
      fileInput.value = '';
      return;
    }

    if (file.size > MAX_BYTES) {
      showAlert(uploadStatus, 'err', 'El archivo supera el máximo permitido de 10 MB.');
      fileInput.value = '';
      return;
    }

    showAlert(uploadStatus, 'warn', 'Subiendo cartola RSH a bóveda privada...');
    btnSubmit.disabled = true;

    try {
      const signResp = await fetch(`${API_BASE}/upload-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rut: rutInput.value.trim(),
          filename: file.name,
          mime: file.type,
          size: file.size,
        }),
      });
      const signData = await signResp.json();
      if (!signResp.ok || !signData.ok || !signData.uploadUrl) {
        throw new Error(signData.error || 'No se pudo autorizar la carga del archivo.');
      }

      const putResp = await fetch(signData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putResp.ok) {
        throw new Error('No se pudo subir el archivo al almacenamiento seguro.');
      }

      state.uploadedRsh = {
        path: signData.path,
        mime: file.type,
        size: file.size,
        name: file.name,
      };
      const kb = Math.round(file.size / 1024);
      showAlert(uploadStatus, 'ok', `Cartola cargada correctamente (${file.name}, ${kb} KB).`);
    } catch (err) {
      fileInput.value = '';
      showAlert(uploadStatus, 'err', err.message || 'Error al subir la cartola RSH.');
    } finally {
      btnSubmit.disabled = false;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(formError);

    if (!state.rutValidated) {
      showAlert(formError, 'err', 'Primero debes presionar el botón "Validar RUT" en el Paso 1.');
      rutInput.focus();
      return;
    }

    const sectorEl = document.querySelector('input[name="sector"]:checked');
    if (!sectorEl) {
      showAlert(formError, 'err', 'Selecciona el sector de residencia (Urbano o Rural).');
      return;
    }

    if (!document.getElementById('f_veracidad').checked) {
      showAlert(formError, 'err', 'Debes aceptar la declaración obligatoria de veracidad y consentimiento.');
      return;
    }

    const hermanosDetalle = [];
    if (tieneHermanosChk.checked) {
      hermanosList.querySelectorAll('.sibling-row').forEach((row) => {
        const nombre = row.querySelector('.sib-nombre').value.trim();
        const rut = row.querySelector('.sib-rut').value.trim();
        const curso_2027 = row.querySelector('.sib-curso').value.trim();
        if (nombre) hermanosDetalle.push({ nombre, rut, curso_2027 });
      });
    }

    const criterios = Array.from(document.querySelectorAll('input[name="criterio"]:checked')).map((c) => c.value);

    const payload = {
      rut: rutInput.value.trim(),
      nombre_declarado: nombreInput.value.trim(),
      curso_actual: cursoActualInput.value.trim(),
      curso_2027: curso2027Select.value,
      apoderado_nombre: document.getElementById('f_apoderado_nombre').value.trim(),
      apoderado_telefono: document.getElementById('f_apoderado_telefono').value.trim(),
      apoderado_email: document.getElementById('f_apoderado_email').value.trim(),
      comuna_localidad: document.getElementById('f_comuna').value.trim(),
      sector: sectorEl.value,
      usa_transporte_escolar: document.getElementById('f_transporte').checked,
      vive_alejado: document.getElementById('f_alejado').checked,
      tiene_hermanos_liceo: tieneHermanosChk.checked,
      hermanos_detalle: hermanosDetalle,
      rsh_tramo: document.getElementById('f_rsh_tramo').value,
      ingreso_hogar_tramo: document.getElementById('f_ingreso_hogar').value,
      rsh_storage_path: state.uploadedRsh ? state.uploadedRsh.path : null,
      rsh_mime: state.uploadedRsh ? state.uploadedRsh.mime : null,
      rsh_size_bytes: state.uploadedRsh ? state.uploadedRsh.size : null,
      criterios_vulnerabilidad: criterios,
      criterio_otro_detalle: document.getElementById('f_criterio_otro').value.trim(),
      acepta_veracidad: true,
    };

    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Enviando postulación...';

    try {
      const resp = await fetch(`${API_BASE}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();

      if (!resp.ok || !data.ok) {
        showAlert(formError, 'err', data.error || 'No se pudo registrar la postulación. Revisa los campos.');
        return;
      }

      const fecha = new Date(data.creado_en || Date.now()).toLocaleString('es-CL', {
        timeZone: 'America/Santiago',
        dateStyle: 'long',
        timeStyle: 'short',
      });

      recFolio.textContent = data.folio;
      recMeta.innerHTML = '';
      const ingresoLabels = {
        SIN_INGRESOS: 'Sin ingresos',
        MENOS_600K: 'Menos de $600.000',
        '600K_1M': 'Entre $600.000 y $1.000.000',
        '1M_2M': 'Entre $1.000.000 y $2.000.000',
        MAS_2M: 'Más de $2.000.000',
      };
      const items = [
        ['Estudiante', data.estudiante],
        ['Curso 2027', data.curso_2027 + (data.nuevo_sae ? ' (Nuevo SAE — pendiente de revisión)' : '')],
        ['Fecha y hora', fecha],
        ['Tramo RSH declarado', payload.rsh_tramo === 'NO_SABE' ? 'No lo sé / Sin RSH' : payload.rsh_tramo + '%'],
        ['Ingreso promedio del hogar', ingresoLabels[payload.ingreso_hogar_tramo] || '—'],
        ['Cartola RSH adjunta', state.uploadedRsh ? 'Sí (' + state.uploadedRsh.name + ')' : 'No adjuntada'],
      ];
      for (const [k, v] of items) {
        const div = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = k + ': ';
        div.appendChild(strong);
        div.appendChild(document.createTextNode(v));
        recMeta.appendChild(div);
      }

      recReemplazoNote.classList.toggle('hidden', !data.fue_reemplazo);
      form.classList.add('hidden');
      receiptSection.classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showAlert(formError, 'err', 'Error de conexión al enviar el formulario. Intenta nuevamente.');
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'Enviar Postulación PAE 2027';
    }
  });

  document.getElementById('btn-print-receipt').addEventListener('click', () => window.print());
  document.getElementById('btn-new-postulacion').addEventListener('click', () => {
    window.location.reload();
  });
})();
