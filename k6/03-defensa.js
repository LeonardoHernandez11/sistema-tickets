// =====================================================================
// PRUEBA DE DEFENSAS: intenta "romper" la API y comprueba que se defiende.
// Cada verificacion espera un error CONTROLADO (400, 401, 403, 404), nunca un 500.
//
//   k6 run k6/03-defensa.js
//
// Opcional: probar el bloqueo por demasiados intentos de login (429).
// CUIDADO: bloquea el inicio de sesion de su IP durante 15 minutos.
//   k6 run -e PROBAR_LIMITE=true k6/03-defensa.js
// =====================================================================
import http from 'k6/http';
import { check, group } from 'k6';
import { URL_BASE, despertarServidor, iniciarSesion, encabezados, resumenFinal } from './comun.js';

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: {
    checks: ['rate==1'],
  },
};

const JSON_CABECERA = { 'Content-Type': 'application/json' };

export function setup() {
  despertarServidor();
  return {
    tokenAdmin: iniciarSesion(),
    tokenSolicitante: iniciarSesion('usuario1@sistema-tickets.local'),
  };
}

export default function (datos) {
  group('Sin autenticacion', () => {
    const sinToken = http.get(`${URL_BASE}/tickets`);
    check(sinToken, { 'sin token responde 401': (r) => r.status === 401 });

    const tokenFalso = http.get(`${URL_BASE}/tickets`, {
      headers: { Authorization: 'Bearer esto-no-es-un-token' },
    });
    check(tokenFalso, { 'token falso responde 401': (r) => r.status === 401 });
  });

  group('Permisos por rol', () => {
    // Un solicitante NO puede ver los reportes: solo agentes y administradores.
    const reporte = http.get(`${URL_BASE}/reportes/dashboard`, {
      headers: encabezados(datos.tokenSolicitante),
    });
    check(reporte, { 'solicitante en /reportes responde 403': (r) => r.status === 403 });
  });

  group('Datos invalidos', () => {
    const tituloCorto = http.post(
      `${URL_BASE}/tickets`,
      JSON.stringify({ titulo: 'abc', descripcion: 'corta', prioridad: 'MEDIA' }),
      { headers: encabezados(datos.tokenAdmin) }
    );
    check(tituloCorto, { 'ticket con datos invalidos responde 400': (r) => r.status === 400 });

    const idInvalido = http.get(`${URL_BASE}/tickets/no-es-un-uuid`, { headers: encabezados(datos.tokenAdmin) });
    check(idInvalido, { 'id con formato invalido responde 400': (r) => r.status === 400 });

    const formatoInvalido = http.get(`${URL_BASE}/reportes/tickets?formato=word`, {
      headers: encabezados(datos.tokenAdmin),
    });
    check(formatoInvalido, { 'reporte con formato no soportado responde 400': (r) => r.status === 400 });
  });

  group('Recursos inexistentes', () => {
    const ticket = http.get(`${URL_BASE}/tickets/00000000-0000-0000-0000-000000000000`, {
      headers: encabezados(datos.tokenAdmin),
    });
    check(ticket, { 'ticket inexistente responde 404': (r) => r.status === 404 });

    const ruta = http.get(`${URL_BASE}/ruta/que/no/existe`);
    check(ruta, { 'ruta inexistente responde 404': (r) => r.status === 404 });
  });

  group('Intento de inyeccion SQL en el login', () => {
    const respuesta = http.post(
      `${URL_BASE}/auth/iniciar-sesion`,
      JSON.stringify({ correo: "' OR '1'='1", contrasena: "' OR '1'='1" }),
      { headers: JSON_CABECERA }
    );
    // Se rechaza (400 por formato o 401 por credenciales), nunca entra ni da 500.
    check(respuesta, { 'la inyeccion SQL es rechazada (400 o 401)': (r) => r.status === 400 || r.status === 401 });
  });

  if (__ENV.PROBAR_LIMITE === 'true') {
    group('Bloqueo por demasiados intentos (429)', () => {
      let bloqueado = false;

      for (let i = 0; i < 15; i += 1) {
        const intento = http.post(
          `${URL_BASE}/auth/iniciar-sesion`,
          JSON.stringify({ correo: 'admin@sistema-tickets.local', contrasena: 'incorrecta' }),
          { headers: JSON_CABECERA }
        );
        if (intento.status === 429) bloqueado = true;
      }

      check(bloqueado, { 'tras varios intentos fallidos se bloquea (429)': (b) => b === true });
    });
  }
}

// Al terminar, k6 llama a esta funcion para escribir el reporte HTML.
export function handleSummary(datos) {
  return resumenFinal(datos, 'defensa');
}
