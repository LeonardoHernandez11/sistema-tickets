// =====================================================================
// PRUEBA DE CARGA: varios usuarios al mismo tiempo durante un minuto.
// Mide si el sistema responde rapido y sin errores cuando hay trabajo.
//
//   IMPORTANTE: el backend limita las peticiones por IP. Para medir carga hay
//   que desactivar los limites en backend/.env y reiniciar el backend:
//       RATE_LIMIT_MAX=0
//       RATE_LIMIT_COSTOSAS_MAX=0
//   (volver a poner los valores originales al terminar)
//   Ejecutela SOLO contra su computadora, no contra Render.
//
//   k6 run k6/02-carga.js
// =====================================================================
import http from 'k6/http';
import { check, sleep } from 'k6';
import { URL_BASE, despertarServidor, iniciarSesion, encabezados, primeraCategoria, cuerpoTicket, resumenFinal } from './comun.js';

export const options = {
  // Los usuarios virtuales suben a 10, se mantienen y vuelven a 0.
  stages: [
    { duration: '20s', target: 10 },
    { duration: '40s', target: 10 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],     // menos del 1% de errores
    http_req_duration: ['p(95)<1000'],  // el 95% responde en menos de 1 segundo
    checks: ['rate>0.99'],              // mas del 99% de verificaciones correctas
  },
};

// Se ejecuta UNA vez antes de la prueba: inicia sesion y busca una categoria.
export function setup() {
  despertarServidor();
  const token = iniciarSesion();
  return { token, categoriaId: primeraCategoria(token) };
}

// Lo que hace cada usuario virtual, una y otra vez.
export default function (datos) {
  const cabeceras = encabezados(datos.token);

  const lista = http.get(`${URL_BASE}/tickets?limite=10`, { headers: cabeceras });
  check(lista, {
    'listar tickets responde 200': (r) => r.status === 200,
    'no fue bloqueado por el limitador (429)': (r) => r.status !== 429,
  });
  sleep(1);

  const categorias = http.get(`${URL_BASE}/categorias?soloActivas=true`, { headers: cabeceras });
  check(categorias, {
    'listar categorias responde 200': (r) => r.status === 200,
  });
  sleep(1);

  const creado = http.post(`${URL_BASE}/tickets`, cuerpoTicket(datos.categoriaId, 'carga'), {
    headers: cabeceras,
  });
  check(creado, {
    'crear ticket responde 201': (r) => r.status === 201,
  });
  sleep(1);
}

// Al terminar, k6 llama a esta funcion para escribir el reporte HTML.
export function handleSummary(datos) {
  return resumenFinal(datos, 'carga');
}
