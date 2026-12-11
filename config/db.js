const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

const conectDB = async()=>{
    try{
        pool.on('connect', () => {});
        console.log('Conexión a la base de datos establecida');
    }catch(error){
        console.error('Error al conectar a la base de datos:', error);
    }
}

module.exports = {
    query: (text, params) => pool.query(text, params),
    conectDB
}
