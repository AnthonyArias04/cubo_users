const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { evaluarPasswordSegura } = require('../utils/validacionesPassword');
const { verificarToken } = require('../middlewares/auth')

const router = express.Router();

// Caché temporal en memoria para códigos OTP
const loginOtpCache = new Map();
const resetOtpCache = new Map();

function generarCodigoOTP() {
    return crypto.randomInt(100000, 1000000).toString();
}

// Envío de correos por HTTPS vía Google Apps Script (evita el bloqueo SMTP de Render)
async function enviarCorreo({ para, asunto, html }) {
    const res = await fetch(process.env.APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            secret: process.env.EMAIL_SECRET,
            para,
            asunto,
            html
        })
    });

    const texto = await res.text();
    console.log('Respuesta de Apps Script:', texto);

    let data;
    try {
        data = JSON.parse(texto);
    } catch {
        throw new Error('Apps Script no devolvió JSON (revisa permisos de "Cualquier persona").');
    }

    if (!data.ok) {
        throw new Error(`Apps Script rechazó el envío: ${data.error || texto}`);
    }
}
// 1. LOGIN PASO 1: Validar credenciales y enviar código OTP
router.post('/login', async (req, res) => {
    const { correo, password } = req.body;
    if (!correo || !password) {
        return res.status(400).json({ error: 'Ingresa tu correo y contraseña.' });
    }

    try {
        const emailLimpio = correo.trim().toLowerCase();
        const result = await pool.query(
            `SELECT u.id, e.nombres AS nombre, u.correo, u.password_hash, u.rol, t.nombre AS turno
            FROM usuarios u
            INNER JOIN empleados e ON u.empleado_id = e.id
            LEFT JOIN turnos t ON e.turno_id = t.id
            WHERE LOWER(u.correo) = $1`,
            [emailLimpio]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
        }

        const emp = result.rows[0];
        const passValida = await bcrypt.compare(password, emp.password_hash);
        if (!passValida) {
            return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
        }

        const codigo = generarCodigoOTP();
        loginOtpCache.set(emailLimpio, {
            codigo,
            expira: Date.now() + 5 * 60 * 1000, // 5 minutos
            usuario: {
                id: emp.id,
                nombre: emp.nombre,
                correo: emp.correo,
                rol: emp.rol,
                turno: emp.turno || 'Sin turno'
            }
        });

        await enviarCorreo({
            para: emp.correo,
            asunto: 'Código de verificación de acceso - CUBO',
            html: `
                <h3>Hola ${emp.nombre},</h3>
                <p>Tu código de verificación para ingresar al sistema es:</p>
                <h1 style="letter-spacing: 6px; color: #0D47A1;">${codigo}</h1>
                <p>Este código expira en 5 minutos.</p>
            `
        });

        res.json({ mensaje: 'Código enviado a tu correo.' });
    } catch (err) {
        console.error('Error en /login:', err);
        res.status(500).json({ error: 'Error interno al procesar el inicio de sesión.' });
    }
});

// 2. LOGIN PASO 2: Verificar código OTP y entregar JWT
router.post('/verificar-login', (req, res) => {
    const { correo, codigo } = req.body;
    if (!correo || !codigo) {
        return res.status(400).json({ error: 'Correo y código son obligatorios.' });
    }

    const emailLimpio = correo.trim().toLowerCase();
    const registro = loginOtpCache.get(emailLimpio);

    if (!registro) {
        return res.status(400).json({ error: 'No hay un código activo. Inicia sesión nuevamente.' });
    }
    if (Date.now() > registro.expira) {
        loginOtpCache.delete(emailLimpio);
        return res.status(400).json({ error: 'El código ha expirado. Solicita uno nuevo.' });
    }
    if (registro.codigo !== codigo.trim()) {
        return res.status(400).json({ error: 'Código incorrecto.' });
    }

    loginOtpCache.delete(emailLimpio);
    const token = jwt.sign(registro.usuario, process.env.JWT_SECRET, { expiresIn: '2h' });

    res.json({ token, usuario: registro.usuario });
});

// 3. OLVIDÉ CONTRASEÑA PASO 1: Enviar código de recuperación
router.post('/solicitar-recuperacion', async (req, res) => {
    const { correo } = req.body;
    if (!correo) {
        return res.status(400).json({ error: 'Ingresa tu correo electrónico.' });
    }

    try {
        const emailLimpio = correo.trim().toLowerCase();
        const result = await pool.query(
            `SELECT u.id, e.nombres AS nombre, u.correo, u.password_hash
            FROM usuarios u
            INNER JOIN empleados e ON u.empleado_id = e.id
            WHERE LOWER(u.correo) = $1`,
            [emailLimpio]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'No existe ninguna cuenta con ese correo.' });
        }

        const emp = result.rows[0];
        const codigo = generarCodigoOTP();

        resetOtpCache.set(emailLimpio, {
            codigo,
            expira: Date.now() + 10 * 60 * 1000 // 10 minutos
        });

        await enviarCorreo({
            para: emp.correo,
            asunto: 'Recuperación de contraseña - CUBO',
            html: `
                <h3>Hola ${emp.nombre},</h3>
                <p>Usa este código para restablecer tu contraseña:</p>
                <h1 style="letter-spacing: 6px; color: #EF6C00;">${codigo}</h1>
                <p>Este código expira en 10 minutos.</p>
            `
        });

        res.json({ mensaje: 'Código de recuperación enviado a tu correo.' });
    } catch (err) {
        console.error('Error en /solicitar-recuperacion:', err);
        res.status(500).json({ error: 'Error al enviar el correo de recuperación.' });
    }
});

// 4. OLVIDÉ CONTRASEÑA PASO 2: Validar código, evaluar seguridad y actualizar contraseña en BD
router.post('/restablecer-password', async (req, res) => {
    const { correo, codigo, nuevaPassword } = req.body;
    if (!correo || !codigo || !nuevaPassword) {
        return res.status(400).json({ error: 'Completa todos los campos.' });
    }

    // Evaluar requisitos de contraseña segura
    const evaluacion = evaluarPasswordSegura(nuevaPassword);
    if (!evaluacion.esValida) {
        return res.status(400).json({
            error: 'La contraseña no cumple con los requisitos de seguridad.',
            detalles: evaluacion.errores
        });
    }

    const emailLimpio = correo.trim().toLowerCase();
    const registro = resetOtpCache.get(emailLimpio);

    if (!registro) {
        return res.status(400).json({ error: 'No hay solicitud de recuperación activa.' });
    }
    if (Date.now() > registro.expira) {
        resetOtpCache.delete(emailLimpio);
        return res.status(400).json({ error: 'El código ha expirado. Solicita otro.' });
    }
    if (registro.codigo !== codigo.trim()) {
        return res.status(400).json({ error: 'Código incorrecto.' });
    }

    try {
        const hash = await bcrypt.hash(nuevaPassword, 10);
        await pool.query(
            'UPDATE usuarios SET password_hash = $1 WHERE LOWER(correo) = $2',
            [hash, emailLimpio]
        );
        resetOtpCache.delete(emailLimpio);

        res.json({ mensaje: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión.' });
    } catch (err) {
        console.error('Error en /restablecer-password:', err);
        res.status(500).json({ error: 'Error al actualizar la contraseña.' });
    }
});

// 5. VERIFICAR SESIÓN ACTIVA (para tokens propios y los que llegan desde CUBO Home)
router.get('/verificar-sesion', verificarToken, (req, res) => {
    res.json({
        usuario: {
            id: req.users.id,
            nombre: req.users.nombre,
            correo: req.users.correo,
            rol: req.users.rol,
            turno: req.users.turno || 'Sin turno'
        }
    });
});

module.exports = router;