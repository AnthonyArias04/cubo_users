//Aca se inicia el servidor para la app
const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const pool = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const scannerRoutes = require('./routes/scannerRoutes');

const app = express();

// Middlewares globales
app.use(cors());
app.use(express.json({ limit: '15mb' })); // Permite recibir capturas de cámara en Base64 en memoria
app.use(express.static(path.join(__dirname, 'public')));

// Rutas de la API
app.use('/api/auth', authRoutes);
app.use('/api/scanner', scannerRoutes);

// Ruta de verificación rápida de salud del servidor
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, timestamp: Date.now() });
});

// Manejo global de errores inesperados
app.use((err, req, res, next) => {
    console.error('Error no controlado:', err);
    res.status(500).json({ error: 'Ocurrió un error interno en el servidor.' });
});

const PORT = process.env.PORT || 3000;

async function iniciarServidor() {
    try {
        await pool.query('SELECT 1');
        console.log('✅ Conexión a PostgreSQL verificada.');

        app.listen(PORT, () => {
            console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error('❌ Error al conectar con PostgreSQL:', err.message);
        process.exit(1);
    }
}

iniciarServidor();