const PDFDocument = require('pdfkit');
const pool = require('../config/db'); // Ajusta esta ruta según tu proyecto

function obtenerMesActualSV() {
    const partes = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/El_Salvador',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(new Date());

    const year = partes.find(p => p.type === 'year').value;
    const month = partes.find(p => p.type === 'month').value;
    return `${year}-${month}`;
}

function formatearFechaHoraSV(fecha) {
    return new Date(fecha).toLocaleString('es-SV', {
        timeZone: 'America/El_Salvador',
        dateStyle: 'short',
        timeStyle: 'medium'
    });
}

// Consulta todos los lotes del mes desde PostgreSQL
async function obtenerDatosMes(mes = obtenerMesActualSV()) {
    const result = await pool.query(
        `SELECT empleado_nombre, turno, masculinos, femeninos, total, creado_en
         FROM reportes_lotes
         WHERE mes = $1
         ORDER BY creado_en ASC`,
        [mes]
    );

    let totalMasculinos = 0;
    let totalFemeninos = 0;

    const registros = result.rows.map(row => {
        totalMasculinos += row.masculinos;
        totalFemeninos += row.femeninos;

        return {
            fechaHora: formatearFechaHoraSV(row.creado_en),
            empleado: row.empleado_nombre,
            turno: row.turno || 'Sin turno',
            masculinos: row.masculinos,
            femeninos: row.femeninos,
            total: row.total
        };
    });

    return {
        mes,
        registros,
        totalMasculinos,
        totalFemeninos,
        granTotal: totalMasculinos + totalFemeninos
    };
}

// Inserta un nuevo lote en PostgreSQL y devuelve el acumulado actualizado
async function registrarEnReporteMensual({ empleadoNombre, turno, masculinos, femeninos }) {
    const mes = obtenerMesActualSV();
    const cantM = Number(masculinos) || 0;
    const cantF = Number(femeninos) || 0;
    const totalLote = cantM + cantF;

    await pool.query(
        `INSERT INTO reportes_lotes (mes, empleado_nombre, turno, masculinos, femeninos, total)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [mes, empleadoNombre || 'Empleado', turno || 'Sin turno', cantM, cantF, totalLote]
    );

    const datos = await obtenerDatosMes(mes);
    return { datos };
}

// Genera el PDF en memoria y lo envía directo a la respuesta HTTP (sin guardar en disco)
async function enviarPDFMensual(res, mes = obtenerMesActualSV()) {
    const datos = await obtenerDatosMes(mes);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reporte_${datos.mes}.pdf"`);

    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);

    doc.fontSize(18).font('Helvetica-Bold').text('CUBO San Luis Talpa', { align: 'center' });
    doc.fontSize(13).font('Helvetica').text(`Reporte Mensual de Usuarios Registrados (${datos.mes})`, { align: 'center' });
    doc.moveDown(1.5);

    if (datos.registros.length === 0) {
        doc.fontSize(11).text('No existen registros acumulados para este mes.');
    } else {
        doc.fontSize(11).font('Helvetica-Bold').text('Detalle de ingresos:');
        doc.moveDown(0.5);
        doc.font('Helvetica').fontSize(10);

        datos.registros.forEach((reg, idx) => {
            const linea = `${idx + 1}. [${reg.fechaHora}] Empleado: ${reg.empleado} (${reg.turno}) | Masculinos: ${reg.masculinos} | Femeninos: ${reg.femeninos} | Total ingreso: ${reg.total}`;
            doc.text(linea, { paragraphGap: 4 });
        });
    }

    doc.moveDown(1);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
    doc.moveDown(1);

    doc.fontSize(12).font('Helvetica-Bold').text('Totales del Mes:');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(11);
    doc.text(`• Total Masculinos: ${datos.totalMasculinos}`);
    doc.text(`• Total Femeninos: ${datos.totalFemeninos}`);
    doc.font('Helvetica-Bold').text(`• GRAN TOTAL DEL MES: ${datos.granTotal}`);

    doc.end();
}

module.exports = {
    obtenerMesActualSV,
    obtenerDatosMes,
    registrarEnReporteMensual,
    enviarPDFMensual
};