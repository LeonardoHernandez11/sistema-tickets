// =====================================================================
// Codigo compartido por los tres scripts de k6.
// Aqui viven la URL de la API, el inicio de sesion y el cuerpo de un ticket.
// =====================================================================
import http from 'k6/http';
import { fail } from 'k6';
// Librerias para el reporte final. k6 las descarga de internet cada vez que se ejecuta.
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';

// Direccion de la API. Se cambia al ejecutar:  k6 run -e URL_BASE=https://... archivo.js
export const URL_BASE = (__ENV.URL_BASE || 'http://localhost:4000/api/v1').replace(/\/$/, '');

// Cuenta de demostracion con la que se prueba (se puede cambiar con -e CORREO=... -e CONTRASENA=...)
export const CORREO_ADMIN = __ENV.CORREO || 'admin@sistema-tickets.local';
export const CONTRASENA = __ENV.CONTRASENA || 'Demo2026#Tickets';

// En Render gratuito el servidor se duerme y la primera peticion tarda cerca de
// un minuto. Se "despierta" antes de medir para que ese tiempo no cuente.
export function despertarServidor() {
  const respuesta = http.get(`${URL_BASE}/vivo`, { timeout: '120s' });

  if (respuesta.status !== 200) {
    fail(`El servidor no responde en ${URL_BASE} (estado ${respuesta.status}). Esta encendido el backend?`);
  }
}

// Inicia sesion y devuelve el token de acceso. Si falla, detiene la prueba.
export function iniciarSesion(correo = CORREO_ADMIN, contrasena = CONTRASENA) {
  const respuesta = http.post(
    `${URL_BASE}/auth/iniciar-sesion`,
    JSON.stringify({ correo, contrasena }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (respuesta.status !== 200) {
    fail(`No se pudo iniciar sesion como ${correo} (estado ${respuesta.status}). Se ejecuto "npm run db:seed"?`);
  }

  return respuesta.json('datos.tokenAcceso');
}

// Cabeceras que necesitan las peticiones que requieren sesion.
export function encabezados(token) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

// Devuelve el id de la primera categoria activa (los tickets la necesitan).
export function primeraCategoria(token) {
  const respuesta = http.get(`${URL_BASE}/categorias?soloActivas=true`, { headers: encabezados(token) });
  const categorias = respuesta.status === 200 ? respuesta.json('datos') : [];
  return categorias.length > 0 ? categorias[0].id : null;
}

// Cuerpo de un ticket de prueba. El titulo empieza con "[k6]" para poder
// borrarlos despues con:  npm run db:limpiar-pruebas  (en la carpeta backend)
export function cuerpoTicket(categoriaId, etiqueta) {
  const cuerpo = {
    titulo: `[k6] ${etiqueta} ${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    descripcion: 'Ticket creado automaticamente por una prueba de k6. Se puede borrar sin problema.',
    prioridad: 'MEDIA',
  };

  if (categoriaId) cuerpo.categoriaId = categoriaId;
  return JSON.stringify(cuerpo);
}

// Se ejecuta al terminar cada prueba. Genera un reporte HTML en k6/reportes/
// (se abre con doble clic) y conserva el resumen normal en la consola.
// Cada script lo llama con su propio nombre: resumenFinal(datos, 'humo')
export function resumenFinal(datos, nombre) {
  return {
    [`k6/reportes/${nombre}.html`]: htmlReport(datos),
    stdout: textSummary(datos, { indent: ' ', enableColors: true }),
  };
}
