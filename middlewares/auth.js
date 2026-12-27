const jwt = require('jsonwebtoken');

function verificarToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : authHeader;

    if (!token) {
        return res.status(401).json({ error: 'Acceso denegado. Token requerido.' });
    }

    try {
        req.users = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch {
        return res.status(403).json({ error: 'Sesión expirada o token inválido.' });
    }
}

function autorizarRoles(...rolesPermitidos) {
    return (req, res, next) => {
        if (!req.users || !rolesPermitidos.includes(req.users.rol)) {
            return res.status(403).json({ error: 'No tienes permisos suficientes para esta acción.' });
        }
        next();
    };
}

module.exports = { verificarToken, autorizarRoles };