// =====================================================================
// PRUEBA DE HUMO: recorre el flujo principal UNA sola vez.
// Sirve para comprobar rapido (unos segundos) que el sistema funciona.
//
//   k6 run k6/01-humo.js
//   k6 run -e URL_BASE=https://sistema-tickets-api-kzwj.onrender.com/api/v1 k6/01-humo.js
// =====================================================================
import http from 'k6/http';
import { check, group, fail } from 'k6';
import { URL_BASE, CORREO_ADMIN, CONTRASENA, despertarServidor, encabezados, cuerpoTicket, resumenFinal } from './comun.js';

export const options = {
  vus: 1,          // un solo usuario virtual
  iterations: 8,   // que recorra el flujo una vez
  thresholds: {
    checks: ['rate==1'],               // TODAS las verificaciones deben pasar
    http_req_failed: ['rate==0'],      // ninguna peticion con error inesperado
    http_req_duration: ['p(95)<3000'], // el 95% responde en menos de 3 segundos
  },
};

export function setup() {
  despertarServidor();
}

export default function () {
  let token = null;
  let categoriaId = null;

  group('1. El servicio esta vivo', () => {
    const respuesta = http.get(`${URL_BASE}/salud`);
    check(respuesta, {
      'GET /salud responde 200': (r) => r.status === 200,
    });
  });

  group('2. Inicio de sesion', () => {
    const respuesta = http.post(
      `${URL_BASE}/auth/iniciar-sesion`,
      JSON.stringify({ correo: CORREO_ADMIN, contrasena: CONTRASENA }),
      { headers: { 'Content-Type': 'application/json' } }
    );

    check(respuesta, {
      'el login responde 200': (r) => r.status === 200,
      'devuelve un token de acceso': (r) => r.status === 200 && Boolean(r.json('datos.tokenAcceso')),
    });

    if (respuesta.status === 200) token = respuesta.json('datos.tokenAcceso');
  });

  if (!token) fail('Sin token no se puede continuar. Revise las credenciales o ejecute "npm run db:seed".');

  group('3. Categorias', () => {
    const respuesta = http.get(`${URL_BASE}/categorias?soloActivas=true`, { headers: encabezados(token) });
    check(respuesta, {
      'GET /categorias responde 200': (r) => r.status === 200,
      'hay al menos una categoria': (r) => r.status === 200 && r.json('datos').length > 0,
    });

    if (respuesta.status === 200 && respuesta.json('datos').length > 0) {
      categoriaId = respuesta.json('datos')[0].id;
    }
  });

  group('4. Crear un ticket', () => {
    const respuesta = http.post(`${URL_BASE}/tickets`, cuerpoTicket(categoriaId, 'humo'), {
      headers: encabezados(token),
    });

    check(respuesta, {
      'el ticket se crea (201)': (r) => r.status === 201,
      'el folio tiene formato TK-AAAA-NNNNNN': (r) => r.status === 201 && /^TK-\d{4}-\d{6}$/.test(r.json('datos.codigo')),
      'el estado inicial es NUEVO': (r) => r.status === 201 && r.json('datos.estado') === 'NUEVO',
    });
  });

  group('5. Listar tickets', () => {
    const respuesta = http.get(`${URL_BASE}/tickets?limite=5`, { headers: encabezados(token) });
    check(respuesta, {
      'GET /tickets responde 200': (r) => r.status === 200,
      'la lista trae al menos un ticket': (r) => r.status === 200 && r.json('datos').length > 0,
    });
  });

  group('6. Reporte PDF', () => {
    const respuesta = http.get(`${URL_BASE}/reportes/tickets?formato=pdf`, { headers: encabezados(token) });
    check(respuesta, {
      'el reporte responde 200': (r) => r.status === 200,
      'el archivo es un PDF': (r) => String(r.headers['Content-Type']).includes('application/pdf'),
    });
  });

  group('7. Proteccion: sin token no se entra', () => {
    // Aqui se ESPERA un 401, asi que se le avisa a k6 para que no lo cuente como error.
    const respuesta = http.get(`${URL_BASE}/tickets`, {
      responseCallback: http.expectedStatuses(401),
    });
    check(respuesta, {
      'GET /tickets sin token responde 401': (r) => r.status === 401,
    });
  });
}

// Al terminar, k6 llama a esta funcion para escribir el reporte HTML.
export function handleSummary(datos) {
  return resumenFinal(datos, 'humo');
}
