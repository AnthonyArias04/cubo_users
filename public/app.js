let token = sessionStorage.getItem('cubo_token') || '';
let usuario = JSON.parse(sessionStorage.getItem('cubo_usuario') || 'null');
let correoActual = '';
let stream = null;
let usuariosEscaneados = [];
let temporizadorSesion = null;

// Referencias del DOM
const viewAuth = document.getElementById('view-auth');
const viewApp = document.getElementById('view-app');

const formLogin = document.getElementById('form-login');
const formOtp = document.getElementById('form-otp');
const formForgot1 = document.getElementById('form-forgot-1');
const formForgot2 = document.getElementById('form-forgot-2');

// --- UTILIDADES DE UI ---

(function capturarTokenDesdePortal() {
  const params = new URLSearchParams(window.location.search);
  const tokenURL = params.get('token');

  if (tokenURL) {
    // 1. Guardarlo con la clave que use ese sistema (ej. 'token' o 'cubo_token')
    sessionStorage.setItem('token', tokenURL);

    // 2. Borrar ?token=... de la barra de direcciones por seguridad
    const urlLimpia = window.location.origin + window.location.pathname;
    window.history.replaceState({}, document.title, urlLimpia);
  }
})();

// Luego continúa tu validación normal:
token = sessionStorage.getItem('token');
if (!token) {
  // Redirigir al Portal Central si no hay sesión
  window.location.href = 'https://tu-portal-central.onrender.com/index.html';
}
function mostrarError(idElemento, mensaje, detalles = []) {
    const el = document.getElementById(idElemento);
    let html = `<strong>${mensaje}</strong>`;
    if (detalles.length > 0) {
        html += '<ul>' + detalles.map(d => `<li>${d}</li>`).join('') + '</ul>';
    }
    el.innerHTML = html;
    el.classList.remove('hidden');
}

function limpiarErrores() {
    document.querySelectorAll('.error-box').forEach(el => {
        el.innerHTML = '';
        el.classList.add('hidden');
    });
}

function mostrarFormularioAuth(formularioActivo) {
    limpiarErrores();
    [formLogin, formOtp, formForgot1, formForgot2].forEach(f => f.classList.add('hidden'));
    formularioActivo.classList.remove('hidden');
}

// --- CONTROL DE SESIÓN Y EXPIRACIÓN ---
function cerrarSesionForzada(mensaje = '') {
    if (temporizadorSesion) {
        clearTimeout(temporizadorSesion);
        temporizadorSesion = null;
    }
    detenerCamara();
    token = '';
    usuario = null;
    usuariosEscaneados = [];
    sessionStorage.removeItem('cubo_token');
    sessionStorage.removeItem('cubo_usuario');

    viewApp.classList.add('hidden');
    viewAuth.classList.remove('hidden');
    mostrarFormularioAuth(formLogin);

    if (mensaje) {
        mostrarError('auth-error-login', mensaje);
    }
}

function obtenerExpiracionToken(jwtToken) {
    try {
        const payload = JSON.parse(atob(jwtToken.split('.')[1]));
        return payload.exp ? payload.exp * 1000 : 0;
    } catch {
        return 0;
    }
}

function programarCierreAutomatico(jwtToken) {
    if (temporizadorSesion) clearTimeout(temporizadorSesion);
    const restante = obtenerExpiracionToken(jwtToken) - Date.now();

    if (restante <= 0) {
        cerrarSesionForzada('Tu sesión de 2 horas ha expirado. Inicia sesión nuevamente.');
        return;
    }

    temporizadorSesion = setTimeout(() => {
        cerrarSesionForzada('Tu sesión de 2 horas ha finalizado. Inicia sesión nuevamente.');
    }, restante);
}

async function fetchConAuth(url, options = {}) {
    const headers = {
        ...(options.headers || {}),
        'Authorization': `Bearer ${token}`
    };

    const res = await fetch(url, { ...options, headers });

    if (res.status === 401) {
        cerrarSesionForzada('Tu sesión ha expirado. Inicia sesión nuevamente.');
        throw new Error('SESION_EXPIRADA');
    }

    return res;
}

// Inicialización: soporta token desde CUBO Home (?token=...) o sessionStorage
async function inicializarSesion() {
    const params = new URLSearchParams(window.location.search);
    const tokenUrl = params.get('token');
    if (tokenUrl) {
        token = tokenUrl;
        sessionStorage.setItem('cubo_token', token);
        window.history.replaceState({}, document.title, window.location.pathname);
    }

    if (!token) return;

    if (Date.now() >= obtenerExpiracionToken(token)) {
        cerrarSesionForzada('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
    }

    try {
        const res = await fetch('/api/auth/verificar-sesion', {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!res.ok) {
            cerrarSesionForzada('Tu sesión expiró o no es válida. Inicia sesión nuevamente.');
            return;
        }

        const data = await res.json();
        usuario = data.usuario;
        sessionStorage.setItem('cubo_usuario', JSON.stringify(usuario));

        cargarInterfazUsuario();
        programarCierreAutomatico(token);
    } catch {
        cerrarSesionForzada('No se pudo validar tu sesión. Inicia sesión nuevamente.');
    }
}

inicializarSesion();

// --- NAVEGACIÓN DE AUTENTICACIÓN ---
document.getElementById('btn-ir-recuperar').addEventListener('click', () => {
    mostrarFormularioAuth(formForgot1);
});

document.querySelectorAll('.btn-volver-login').forEach(btn => {
    btn.addEventListener('click', () => mostrarFormularioAuth(formLogin));
});

// --- LOGIN PASO 1 ---
formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores();

    const btn = document.getElementById('btn-login');
    btn.disabled = true;
    btn.textContent = 'Validando...';

    correoActual = document.getElementById('login-correo').value.trim();
    const password = document.getElementById('login-pass').value;

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo: correoActual, password })
        });
        const data = await res.json();

        if (res.ok) {
            mostrarFormularioAuth(formOtp);
        } else {
            mostrarError('auth-error-login', data.error || 'Error al iniciar sesión.');
        }
    } catch {
        mostrarError('auth-error-login', 'No se pudo conectar con el servidor.');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Ingresar';
    }
});

// --- LOGIN PASO 2 (OTP) ---
formOtp.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores();

    const btn = document.getElementById('btn-verificar-otp');
    btn.disabled = true;
    btn.textContent = 'Verificando...';

    const codigo = document.getElementById('otp-codigo').value.trim();

    try {
        const res = await fetch('/api/auth/verificar-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo: correoActual, codigo })
        });
        const data = await res.json();

        if (res.ok) {
            token = data.token;
            usuario = data.usuario;
            sessionStorage.setItem('cubo_token', token);
            sessionStorage.setItem('cubo_usuario', JSON.stringify(usuario));
            cargarInterfazUsuario();
            programarCierreAutomatico(token);
        } else {
            mostrarError('auth-error-otp', data.error || 'Código incorrecto.');
        }
    } catch {
        mostrarError('auth-error-otp', 'Error de conexión.');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Confirmar Código';
    }
});

// --- OLVIDÉ CONTRASEÑA PASO 1 ---
formForgot1.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores();

    const btn = document.getElementById('btn-forgot-enviar');
    btn.disabled = true;
    btn.textContent = 'Enviando...';

    correoActual = document.getElementById('forgot-correo').value.trim();

    try {
        const res = await fetch('/api/auth/solicitar-recuperacion', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo: correoActual })
        });
        const data = await res.json();

        if (res.ok) {
            mostrarFormularioAuth(formForgot2);
        } else {
            mostrarError('auth-error-forgot1', data.error || 'No se pudo enviar el código.');
        }
    } catch {
        mostrarError('auth-error-forgot1', 'Error de conexión.');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Enviar Código';
    }
});

// --- OLVIDÉ CONTRASEÑA PASO 2 ---
formForgot2.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarErrores();

    const btn = document.getElementById('btn-forgot-guardar');
    btn.disabled = true;
    btn.textContent = 'Actualizando...';

    const codigo = document.getElementById('forgot-codigo').value.trim();
    const nuevaPassword = document.getElementById('forgot-nueva-pass').value;

    try {
        const res = await fetch('/api/auth/restablecer-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo: correoActual, codigo, nuevaPassword })
        });
        const data = await res.json();

        if (res.ok) {
            alert(data.mensaje);
            formForgot2.reset();
            mostrarFormularioAuth(formLogin);
        } else {
            mostrarError('auth-error-forgot2', data.error, data.detalles || []);
        }
    } catch {
        mostrarError('auth-error-forgot2', 'Error de conexión.');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Actualizar Contraseña';
    }
});

// --- INTERFAZ PRINCIPAL ---
function cargarInterfazUsuario() {
    viewAuth.classList.add('hidden');
    viewApp.classList.remove('hidden');

    document.getElementById('saludo-empleado').textContent = `Hola ${usuario.nombre}, ¿cuántos usuarios registraremos hoy?`;
    document.getElementById('lbl-rol').textContent = usuario.rol;

    if (usuario.rol === 'ADMIN_MAYOR') {
        document.getElementById('panel-admin-mayor').classList.remove('hidden');
    } else {
        document.getElementById('panel-admin-mayor').classList.add('hidden');
    }
}

document.getElementById('btn-cerrar-sesion').addEventListener('click', () => {
    cerrarSesionForzada();
});

// --- CÁMARA Y ESCÁNER ---
function detenerCamara() {
    if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
    }
    document.getElementById('area-camara').classList.add('hidden');
}

document.getElementById('btn-abrir-camara').addEventListener('click', async () => {
    document.getElementById('area-resultado-final').classList.add('hidden');
    document.getElementById('area-preview').classList.add('hidden');
    document.getElementById('caja-estado').classList.add('hidden');

    try {
        const video = document.getElementById('video');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream;
        document.getElementById('area-camara').classList.remove('hidden');
    } catch {
        alert('No se pudo acceder a la cámara. Verifica los permisos del navegador.');
    }
});

document.getElementById('btn-cancelar-camara').addEventListener('click', detenerCamara);

document.getElementById('btn-capturar').addEventListener('click', async () => {
    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');
    const estado = document.getElementById('caja-estado');

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);

    // Captura en memoria (se descartará al terminar la petición)
    const imagenBase64 = canvas.toDataURL('image/jpeg', 0.85);
    detenerCamara();

    estado.className = 'status-box status-wait';
    estado.textContent = '⏳ Espere por favor, se está escaneando la hoja...';
    estado.classList.remove('hidden');

    try {
        const res = await fetchConAuth('/api/scanner/escanear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imagenBase64 })
        });
        const data = await res.json();

        if (!res.ok) {
            estado.textContent = '❌ ' + (data.error || 'Error al escanear.');
            return;
        }

        usuariosEscaneados = data.usuarios || [];
        if (usuariosEscaneados.length === 0) {
            estado.textContent = '⚠️ No se detectaron usuarios en la imagen. Intenta tomar otra foto.';
            return;
        }

        estado.classList.add('hidden');
        document.getElementById('titulo-cantidad').textContent = `Usuarios detectados (${usuariosEscaneados.length}):`;
        document.getElementById('tabla-preview').innerHTML = usuariosEscaneados.map(u => `
            <tr>
                <td>${u.nombre}</td>
                <td>${u.edad}</td>
                <td>${u.sexo}</td>
            </tr>
        `).join('');

        document.getElementById('area-preview').classList.remove('hidden');
    } catch (err) {
        if (err.message !== 'SESION_EXPIRADA') {
            estado.textContent = '❌ Error de conexión al procesar la imagen.';
        }
    }
});

// --- ENVÍO DE USUARIOS CADA 20 SEGUNDOS ---
document.getElementById('btn-enviar-usuarios').addEventListener('click', async () => {
    const total = usuariosEscaneados.length;
    if (total === 0) return;

    const btnEnviar = document.getElementById('btn-enviar-usuarios');
    const btnCamara = document.getElementById('btn-abrir-camara');
    const estado = document.getElementById('caja-estado');

    btnEnviar.disabled = true;
    btnCamara.disabled = true;
    estado.className = 'status-box status-wait';
    estado.classList.remove('hidden');

    let exitosos = 0;
    let fallidos = 0;
    let mascExitosos = 0;
    let femExitosos = 0;
    const detalleResultados = [];

    try {
        for (let i = 0; i < total; i++) {
            const u = usuariosEscaneados[i];
            const restantes = total - i;
            estado.textContent = `⏳ Enviando usuario ${i + 1} de ${total}... Quedan ${restantes} usuario(s).`;

            try {
                const res = await fetchConAuth('/api/scanner/enviar-usuario', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(u)
                });
                const reg = await res.json();

                if (reg.exito) {
                    exitosos++;
                    if (String(reg.sexo).toLowerCase().startsWith('m')) mascExitosos++;
                    else femExitosos++;
                } else {
                    fallidos++;
                }
                detalleResultados.push(reg);
            } catch (err) {
                if (err.message === 'SESION_EXPIRADA') throw err;
                fallidos++;
                detalleResultados.push({ ...u, exito: false });
            }

            // Espera de 20 segundos antes del siguiente usuario
            if (i < total - 1) {
                const faltan = total - (i + 1);
                for (let seg = 20; seg > 0; seg--) {
                    estado.textContent = `⏳ Próximo envío en ${seg}s | Quedan ${faltan} usuario(s) por enviar...`;
                    await new Promise(r => setTimeout(r, 1000));
                }
            }
        }

        // Actualizar reporte mensual PDF en el servidor
        await fetchConAuth('/api/scanner/guardar-resumen-lote', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ masculinos: mascExitosos, femeninos: femExitosos })
        });

        // Mostrar resultado final
        estado.classList.add('hidden');
        document.getElementById('area-preview').classList.add('hidden');

        const resumenBox = document.getElementById('resumen-final-texto');
        if (fallidos === 0) {
            resumenBox.className = 'status-box status-ok';
            resumenBox.textContent = `✅ Se enviaron ${exitosos} usuarios. Todos fueron exitosos.`;
        } else {
            resumenBox.className = 'status-box status-wait';
            resumenBox.textContent = `⚠️ Se enviaron ${exitosos} de ${total} usuarios (${fallidos} dieron error).`;
        }

        document.getElementById('tabla-resultado-final').innerHTML = detalleResultados.map(r => `
            <tr>
                <td>${r.nombre}</td>
                <td>${r.edad}</td>
                <td>${r.sexo}</td>
                <td><strong>${r.exito ? '✅ Exitoso' : '❌ Error'}</strong></td>
            </tr>
        `).join('');

        document.getElementById('area-resultado-final').classList.remove('hidden');
    } catch (err) {
        if (err.message !== 'SESION_EXPIRADA') {
            estado.textContent = '❌ Error de conexión durante el envío.';
        }
    } finally {
        btnEnviar.disabled = false;
        btnCamara.disabled = false;
    }
});

// --- FUNCIONES EXCLUSIVAS ADMIN_MAYOR ---
document.getElementById('btn-ver-reporte').addEventListener('click', async () => {
    try {
        const res = await fetchConAuth('/api/scanner/reporte-mensual');
        if (!res.ok) return alert('No se pudo cargar el reporte mensual.');

        const data = await res.json();
        const visor = document.getElementById('visor-reporte');
        const lista = document.getElementById('reporte-lista-ingresos');
        const totales = document.getElementById('reporte-totales-mes');

        document.getElementById('reporte-titulo-mes').textContent = `Reporte Acumulado (${data.mes})`;

        if (data.registros.length === 0) {
            lista.innerHTML = '<p>Aún no se han registrado usuarios en este mes.</p>';
        } else {
            lista.innerHTML = data.registros.map((r, i) =>
                `<div>${i + 1}. [${r.fechaHora}] <strong>${r.empleado}</strong> (${r.turno || 'Sin turno'}) | M: ${r.masculinos} | F: ${r.femeninos} | Total: ${r.total}</div>`
            ).join('');
        }

        totales.innerHTML = `
            <div>• Total Masculinos: <strong>${data.totalMasculinos}</strong></div>
            <div>• Total Femeninos: <strong>${data.totalFemeninos}</strong></div>
            <div>• GRAN TOTAL DEL MES: <strong>${data.granTotal}</strong></div>
        `;

        visor.classList.remove('hidden');
    } catch (err) {
        if (err.message !== 'SESION_EXPIRADA') {
            alert('Error de conexión al cargar el reporte mensual.');
        }
    }
});

document.getElementById('btn-descargar-pdf').addEventListener('click', async () => {
    try {
        const res = await fetchConAuth('/api/scanner/descargar-reporte');

        if (!res.ok) {
            let mensajeError = 'No hay reporte disponible para descargar.';
            try {
                const err = await res.json();
                if (err.error) mensajeError = err.error;
            } catch {}
            return alert(mensajeError);
        }

        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `reporte_usuarios_mes.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
    } catch (err) {
        if (err.message !== 'SESION_EXPIRADA') {
            alert('Error de conexión al descargar el reporte.');
        }
    }
});