'use strict';

/**
 * Configuracion centralizada del sistema.
 *
 * Principio aplicado: UNICA FUENTE DE VERDAD.
 * Ningun modulo lee `process.env` directamente; todos importan este objeto.
 * Asi, cambiar una variable de entorno o su valor por defecto se hace en un
 * solo lugar y no hay "numeros magicos" dispersos por el codigo.
 */

const path = require('path');

require('dotenv').config();

const entorno = process.env.NODE_ENV || 'development';
const esProduccion = entorno === 'production';

/** Lee una variable obligatoria; falla rapido si falta en produccion. */
function obligatoria(nombre, valorPorDefecto) {
  const valor = process.env[nombre];

  if (valor === undefined || valor === '') {
    if (esProduccion && valorPorDefecto === undefined) {
      throw new Error(`[config] Falta la variable de entorno obligatoria: ${nombre}`);
    }
    return valorPorDefecto;
  }
  return valor;
}

/** Convierte a entero con respaldo seguro. */
function entero(nombre, valorPorDefecto) {
  const valor = parseInt(process.env[nombre] ?? '', 10);
  return Number.isFinite(valor) ? valor : valorPorDefecto;
}

/** Convierte una lista separada por comas en arreglo limpio. */
function lista(nombre, valorPorDefecto) {
  const valor = process.env[nombre];
  if (!valor) return valorPorDefecto;
  return valor
    .split(',')
    .map((elemento) => elemento.trim())
    .filter(Boolean);
}

/**
 * Decide si la conexion a PostgreSQL usa TLS.
 *
 *   DB_SSL=true  -> siempre TLS.
 *   DB_SSL=false -> nunca TLS.
 *   DB_SSL=auto  -> (por defecto) TLS solo si el host es un nombre de dominio
 *                   remoto.
 *
 * Por que existe "auto": en Render la base tiene DOS direcciones. La interna
 * (un nombre corto, sin puntos, p. ej. `dpg-abc123-a`) viaja por la red
 * privada y NO usa TLS; la externa (`...oregon-postgres.render.com`) EXIGE TLS.
 * El driver `pg` falla si pide TLS y el servidor no lo ofrece, asi que forzar
 * un valor fijo rompe una de las dos. Con "auto" funcionan ambas, y en local
 * (`localhost`) no se usa TLS.
 */
function resolverSsl(valor, host) {
  const modo = String(valor).trim().toLowerCase();
  if (modo === 'true') return true;
  if (modo === 'false') return false;

  const nombre = String(host || '').toLowerCase();
  const esLocal = ['localhost', '127.0.0.1', '::1'].includes(nombre);
  return nombre.includes('.') && !esLocal;
}

const config = {
  entorno,
  esProduccion,
  esPrueba: entorno === 'test',

  servidor: {
    puerto: entero('PORT', 4000),
    host: '0.0.0.0',
  },

  baseDatos: {
    host: obligatoria('DB_HOST', 'localhost'),
    puerto: entero('DB_PORT', 5432),
    nombre: obligatoria('DB_NAME', 'tickets_db'),
    usuario: obligatoria('DB_USER', 'tickets_user'),
    contrasena: obligatoria('DB_PASSWORD', 'tickets_pass'),
    maximoConexiones: entero('DB_POOL_MAX', 10),
    tiempoEsperaOciosoMs: 30_000,
    tiempoEsperaConexionMs: 10_000,
    /**
     * TLS hacia PostgreSQL: true | false | auto (por defecto).
     * Ver `resolverSsl` para el criterio de "auto".
     */
    ssl: resolverSsl(obligatoria('DB_SSL', 'auto'), process.env.DB_HOST || 'localhost'),
  },

  jwt: {
    secreto: obligatoria('JWT_SECRETO', esProduccion ? undefined : 'secreto-de-desarrollo'),
    expiraEn: obligatoria('JWT_EXPIRA_EN', '15m'),
    refreshExpiraEn: obligatoria('JWT_REFRESH_EXPIRA_EN', '7d'),
    emisor: 'sistema-tickets',
  },

  cors: {
    origenes: lista('CORS_ORIGENES', ['http://localhost:5173']),
  },

  archivos: {
    directorio: path.resolve(process.cwd(), obligatoria('UPLOAD_DIR', './uploads')),
    directorioReportes: path.resolve(process.cwd(), 'reports'),
    tamanoMaximoBytes: entero('UPLOAD_MAX_MB', 10) * 1024 * 1024,
    // Lista blanca estricta: nunca confiar en la extension que envia el cliente.
    tiposPermitidos: [
      'image/png',
      'image/jpeg',
      'image/gif',
      'image/webp',
      'application/pdf',
      'text/plain',
      'text/csv',
      'application/zip',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
  },

  /**
   * Almacenamiento de evidencias.
   *
   * `proveedor` acepta tres valores:
   *   - 'auto'       (por defecto) usa Cloudinary si hay credenciales y,
   *                  si no, guarda en disco. Es el modo recomendado: el
   *                  proyecto funciona igual con y sin cuenta.
   *   - 'cloudinary' obliga a usar Cloudinary; falla si faltan credenciales.
   *   - 'local'      obliga a usar disco aunque haya credenciales. Util para
   *                  comparar comportamientos o para pruebas sin red.
   */
  almacenamiento: {
    proveedor: obligatoria('STORAGE_DRIVER', 'auto').toLowerCase(),
    cloudinary: {
      cloudName: obligatoria('CLOUDINARY_CLOUD_NAME', ''),
      apiKey: obligatoria('CLOUDINARY_API_KEY', ''),
      apiSecret: obligatoria('CLOUDINARY_API_SECRET', ''),
      carpeta: obligatoria('CLOUDINARY_FOLDER', 'sistema-tickets'),
    },
  },

  notificaciones: {
    // Remitente de los correos. EMAIL_FROM manda; SMTP_FROM se conserva por
    // compatibilidad. Admite "correo@dominio.com" o "Nombre <correo@dominio.com>".
    // Con Brevo debe ser un remitente YA VERIFICADO en la cuenta de Brevo.
    remitente: obligatoria(
      'EMAIL_FROM',
      obligatoria('SMTP_FROM', 'no-responder@sistema-tickets.local')
    ),
    // API HTTP de Brevo (https, puerto 443). Es la via que funciona en el plan
    // gratuito de Render, que bloquea los puertos SMTP 25, 465 y 587.
    brevo: {
      apiKey: obligatoria('BREVO_API_KEY', ''),
    },
    smtp: {
      host: obligatoria('SMTP_HOST', ''),
      puerto: entero('SMTP_PORT', 587),
      usuario: obligatoria('SMTP_USER', ''),
      contrasena: obligatoria('SMTP_PASS', ''),
    },
    twilio: {
      sid: obligatoria('TWILIO_ACCOUNT_SID', ''),
      token: obligatoria('TWILIO_AUTH_TOKEN', ''),
      origen: obligatoria('TWILIO_FROM', ''),
    },
  },

  /**
   * Limites de tasa.
   *
   * Son configurables por entorno a proposito. En produccion conviene un
   * limite ajustado al trafico real; en desarrollo, un limite demasiado bajo
   * estorba: basta con ejecutar dos veces la verificacion automatica o las
   * pruebas de k6 para agotar la cuota y empezar a recibir 429.
   *
   * IMPORTANTE para la sustentacion: el limitador guarda los contadores en
   * memoria, asi que **reiniciar el backend los pone a cero** (detener el
   * proceso con Ctrl+C y volver a ejecutar `npm run dev`).
   */
  limites: {
    peticionesPorVentana: entero('RATE_LIMIT_MAX', 300),
    ventanaMs: entero('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    intentosLoginPorVentana: entero('LOGIN_RATE_LIMIT_MAX', 10),

    /**
     * Limite de operaciones costosas (crear ticket, subir evidencia,
     * generar reportes). Ventana corta y cuota baja: 20 por minuto.
     *
     * Este es el limite que de verdad frena una prueba de carga sobre la
     * creacion de tickets, porque se aplica DIRECTAMENTE a ese endpoint.
     * Si la prueba de carga devuelve un 95% de 429, es por aqui.
     * Ponerlo en 0 lo desactiva.
     */
    operacionesCostosasPorMinuto: entero('RATE_LIMIT_COSTOSAS_MAX', 20),
  },
};

// Guarda de seguridad: en produccion jamas aceptamos el secreto de desarrollo.
if (esProduccion && config.jwt.secreto.includes('desarrollo')) {
  throw new Error('[config] El JWT_SECRETO de produccion no puede ser el valor de desarrollo.');
}

module.exports = config;
module.exports.resolverSsl = resolverSsl;
