'use strict';

/**
 * Prepara la base de datos para ejecutar el sistema SIN Docker.
 *
 * Reemplaza a `docker-entrypoint-initdb.d`, que era lo que creaba el esquema
 * la primera vez que se levantaba el contenedor de PostgreSQL.
 *
 * Uso:
 *   npm run db:init          (desde la carpeta backend)
 *
 * Que hace, en orden:
 *   1. Espera a que PostgreSQL acepte conexiones (con reintentos).
 *   2. Si la base esta VACIA (no existe la tabla `usuarios`), ejecuta
 *      database/init/01-schema.sql y 02-seed.sql, cada uno dentro de una
 *      transaccion: si falla a mitad, no queda un esquema a medias.
 *   3. Si SEMBRAR_DATOS_DEMO=true y todavia no hay ningun usuario, carga los
 *      datos de demostracion (scripts/seed.js).
 *
 * Es IDEMPOTENTE: puede ejecutarse en cada arranque. Si el esquema ya existe
 * no toca nada y nunca borra datos. Por eso en Render se ejecuta justo antes
 * de iniciar el servidor (`npm run start:render`): el plan gratuito no ofrece
 * consola ni comandos previos al despliegue.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const config = require('../src/config/env');
const db = require('../src/config/database');
const logger = require('../src/utils/logger');

const CARPETA_SQL = path.resolve(__dirname, '..', '..', 'database', 'init');
const ARCHIVOS_SQL = ['01-schema.sql', '02-seed.sql'];

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/** Espera a que la base responda. En la nube puede tardar en despertar. */
async function esperarBaseDeDatos(maximoIntentos = 12) {
  for (let intento = 1; intento <= maximoIntentos; intento += 1) {
    try {
      const info = await db.verificarConexion();
      logger.info('Conexion a PostgreSQL establecida', {
        baseDeDatos: info.bd,
        host: config.baseDatos.host,
        tls: config.baseDatos.ssl,
      });
      return;
    } catch (error) {
      logger.advertencia(`Intento ${intento}/${maximoIntentos} de conexion fallido`, {
        error: error.message,
        host: config.baseDatos.host,
      });
      if (intento === maximoIntentos) throw error;
      await esperar(intento * 1000);
    }
  }
}

async function esquemaExiste() {
  const { rows } = await db.consultar("SELECT to_regclass('public.usuarios') IS NOT NULL AS existe");
  return rows[0].existe;
}

/** Ejecuta un archivo SQL completo dentro de una transaccion. */
async function ejecutarArchivoSql(nombre) {
  const ruta = path.join(CARPETA_SQL, nombre);
  if (!fs.existsSync(ruta)) {
    throw new Error(`No se encontro ${ruta}. Ejecute el comando desde el repositorio completo.`);
  }

  const sql = fs.readFileSync(ruta, 'utf8');
  const cliente = await db.pool.connect();

  try {
    await cliente.query('BEGIN');
    await cliente.query(sql);
    await cliente.query('COMMIT');
    logger.info('Archivo SQL aplicado', { archivo: nombre });
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    logger.error('Fallo al aplicar el archivo SQL; se revirtieron sus cambios', {
      archivo: nombre,
      error: error.message,
    });
    throw error;
  } finally {
    cliente.release();
  }
}

async function contarUsuarios() {
  const { rows } = await db.consultar('SELECT COUNT(*)::INTEGER AS total FROM usuarios');
  return rows[0].total;
}

/** El semillero es un script independiente; se ejecuta como proceso aparte. */
function cargarDatosDemo() {
  logger.info('Cargando datos de demostracion (SEMBRAR_DATOS_DEMO=true)');
  const resultado = spawnSync(process.execPath, [path.join(__dirname, 'seed.js')], {
    stdio: 'inherit',
    env: process.env,
    cwd: path.resolve(__dirname, '..'),
  });

  if (resultado.status !== 0) {
    // No se aborta el arranque: el sistema funciona sin datos de ejemplo.
    logger.advertencia('El semillero termino con error; el sistema arrancara sin datos de demostracion.');
  }
}

async function inicializar() {
  await esperarBaseDeDatos();

  if (await esquemaExiste()) {
    logger.info('El esquema ya existe; no se modifica nada.');
  } else {
    logger.info('Base de datos vacia: creando el esquema...');
    for (const archivo of ARCHIVOS_SQL) {
      // eslint-disable-next-line no-await-in-loop
      await ejecutarArchivoSql(archivo);
    }
    logger.info('Esquema creado correctamente.');
  }

  const quiereDemo = String(process.env.SEMBRAR_DATOS_DEMO || '').toLowerCase() === 'true';
  if (quiereDemo) {
    if ((await contarUsuarios()) === 0) {
      cargarDatosDemo();
    } else {
      logger.info('Ya hay usuarios registrados; no se cargan datos de demostracion.');
    }
  }
}

inicializar()
  .then(async () => {
    await db.cerrar();
    process.exit(0);
  })
  .catch(async (error) => {
    logger.error('No fue posible preparar la base de datos', { mensaje: error.message });
    await db.cerrar().catch(() => undefined);
    process.exit(1);
  });
