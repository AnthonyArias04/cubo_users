const express = require('express');
const { GoogleGenAI } = require('@google/genai');
const { verificarToken, autorizarRoles } = require('../middlewares/auth');
const {
    obtenerDatosMes,
    registrarEnReporteMensual,
    enviarPDFMensual
} = require('../services/reporteMensualService');


const router = express.Router();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const MODELOS_RESPALDO = [
    'gemini-3.8-flash','gemini-3.5-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-3.1-pro'
]

// 1. Escanear hoja manuscrita (la imagen vive solo en memoria y se descarta al responder)
router.post('/escanear', verificarToken, async (req, res) => {
    const { imagenBase64 } = req.body;
    if (!imagenBase64) {
        return res.status(400).json({ error: 'No se recibió ninguna imagen.' });
    }

    const base64Data = imagenBase64.replace(/^data:image\/\w+;base64,/, '');

    const prompt = `
    Eres un asistente especializado en digitalizar listas de asistencia física de hojas de cálculo escritas a mano.
Analiza la tabla de la imagen adjunta. 
Extrae cada fila válida que contenga un usuario/persona registrado con:
- Nombre completo (ignora filas que sean solo títulos como 'Turno noche', 'Turno tarde'), (Si encuentras una ',' eliminala del string solo se permiten letras).
- Edad (número en formato texto, si no tiene coloca '18').
- Sexo: Verifica si la marca/cotejo (check) está en la columna F (Femenino) o M (Masculino). 
  Devuelve exactamente 'Femenino' o 'Masculino'. Si no está marcado, dedúcelo según el nombre.

Devuelve ÚNICAMENTE un arreglo JSON con objetos con las claves: "nombre", "edad", "sexo" (Retorna las claves sin ',' o cualquier otro caracter que encuentres lo omites.).
No incluyas explicaciones ni bloques de Markdown fuera del JSON puro.`;

    let ultimoError = null;

    for (const modelo of MODELOS_RESPALDO) {
        try {
            const response = await ai.models.generateContent({
                model: modelo,
                contents: [
                    { inlineData: { data: base64Data, mimeType: 'image/jpeg' } },
                    prompt
                ],
                config: { responseMimeType: 'application/json' }
            });

            const usuarios = JSON.parse(response.text);
            return res.json({ usuarios: Array.isArray(usuarios) ? usuarios : [] });
        } catch (err) {
            ultimoError = err;
        }
    }

    console.error('Error en /escanear:', ultimoError);
    res.status(500).json({ error: 'No se pudo analizar la imagen con IA. Intenta nuevamente.' });
});

// 2. Enviar un usuario individual al Google Form
router.post('/enviar-usuario', verificarToken, async (req, res) => {
    const { nombre, edad, sexo } = req.body;
    const nombreLimpio = String(nombre || '').replace(/,/g, '').trim();
    const edadLimpia = /^\d+$/.test(String(edad).trim()) ? String(edad).trim() : '18';
    const sexoLimpio = String(sexo || 'Masculino').trim();

    const params = new URLSearchParams({
        [process.env.ENTRY_NOMBRE]: nombreLimpio,
        [process.env.ENTRY_SEXO]: sexoLimpio,
        [process.env.ENTRY_EDAD]: edadLimpia,
        [process.env.ENTRY_CAMPO_4]: '-',
        [process.env.ENTRY_CAMPO_5]: '-',
        [process.env.ENTRY_PAIS]: 'El Salvador',
        [process.env.ENTRY_MUNICIPIO]: 'San Luis Talpa',
        [process.env.ENTRY_DEPARTAMENTO]: 'La Paz',
        [process.env.ENTRY_DISTRITO]: 'San Luis Talpa',
        [process.env.ENTRY_OPCION]: 'Todas'
    });

    try {
        const resp = await fetch(process.env.FORM_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString()
        });
        res.json({ nombre: nombreLimpio, edad: edadLimpia, sexo: sexoLimpio, exito: resp.ok });
    } catch (err) {
        res.json({ nombre: nombreLimpio, edad: edadLimpia, sexo: sexoLimpio, exito: false, detalle: err.message });
    }
});

// 3. Actualizar el reporte mensual PDF tras finalizar un lote
router.post('/guardar-resumen-lote', verificarToken, async (req, res) => {
    const { masculinos, femeninos } = req.body;
    if ((Number(masculinos) + Number(femeninos)) <= 0) {
        return res.json({ mensaje: 'No hubo registros exitosos para sumar al reporte.' });
    }

    try {
        const { datos } = await registrarEnReporteMensual({
            empleadoNombre: req.users.nombre || req.users.nombres || 'Empleado',
            turno: req.users.turno || req.users.turnos || 'Sin turno',
            masculinos,
            femeninos
        });
        res.json({ mensaje: 'Reporte mensual PDF actualizado.', resumen: datos });
    } catch (err) {
        console.error('Error al actualizar PDF:', err);
        res.status(500).json({ error: 'Error al actualizar el reporte mensual.' });
    }
});

// 4. Ver resumen mensual en pantalla (Solo ADMIN_MAYOR)
router.get('/reporte-mensual', verificarToken, autorizarRoles('ADMIN_MAYOR'), async (req, res) => {
    try {
        const datos = await obtenerDatosMes();
        res.json(datos);
    } catch (error) {
        console.error('Error al consultar reporte mensual:', error);
        res.status(500).json({ error: 'Error al consultar el reporte mensual' });
    }
});

// 5. Descargar reporte mensual en PDF (Solo ADMIN_MAYOR)
router.get('/descargar-reporte-mensual', verificarToken, autorizarRoles('ADMIN_MAYOR'), async (req, res) => {
    try {
        await enviarPDFMensual(res);
    } catch (error) {
        console.error('Error al generar PDF mensual:', error);
        res.status(500).json({ error: 'Error al generar el PDF mensual' });
    }
});

module.exports = router;