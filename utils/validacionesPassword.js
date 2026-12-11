function tieneLongitudMinima(password, min = 8) {
    return typeof password === 'string' && password.length >= min;
}

function tieneMayuscula(password) {
    return /[A-Z]/.test(password);
}

function tieneMinuscula(password) {
    return /[a-z]/.test(password);
}

function tieneNumero(password) {
    return /[0-9]/.test(password);
}

function tieneCaracterEspecial(password) {
    return /[!@#$%^&*(),.?":{}|<>_\-\\[\]\/+=~`';]/.test(password);
}

function sinEspacios(password) {
    return !/\s/.test(password);
}

function evaluarPasswordSegura(password) {
    const errores = [];

    if (!tieneLongitudMinima(password, 8)) {
        errores.push('Debe tener al menos 8 caracteres.');
    }
    if (!tieneMayuscula(password)) {
        errores.push('Debe incluir al menos una letra mayúscula.');
    }
    if (!tieneMinuscula(password)) {
        errores.push('Debe incluir al menos una letra minúscula.');
    }
    if (!tieneNumero(password)) {
        errores.push('Debe incluir al menos un número.');
    }
    if (!tieneCaracterEspecial(password)) {
        errores.push('Debe incluir al menos un carácter especial (ej. @, #, $, !, *).');
    }
    if (!sinEspacios(password)) {
        errores.push('No debe contener espacios en blanco.');
    }

    return {
        esValida: errores.length === 0,
        errores
    };
}

module.exports = {
    tieneLongitudMinima,
    tieneMayuscula,
    tieneMinuscula,
    tieneNumero,
    tieneCaracterEspecial,
    sinEspacios,
    evaluarPasswordSegura
};