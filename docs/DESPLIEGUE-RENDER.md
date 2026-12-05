# Despliegue en Render — paso a paso (sin Docker)

Guía para publicar el Sistema de Tickets en Render usando el archivo
[`render.yaml`](../render.yaml) de la raíz del repositorio. Al terminar quedan tres
recursos funcionando en internet:

| Recurso | Qué es | URL de ejemplo |
|---|---|---|
| `sistema-tickets-api` | Backend Node + Express (runtime nativo de Node) | `https://sistema-tickets-api.onrender.com` |
| `sistema-tickets-web` | Frontend React (sitio estático) | `https://sistema-tickets-web.onrender.com` |
| `sistema-tickets-db` | PostgreSQL gestionado | solo accesible por la red interna |

Render se conecta a GitHub: **cada `git push` a la rama principal vuelve a desplegar**
el sistema sin que nadie toque el panel.

---

## Antes de empezar

1. Una cuenta de **GitHub** y otra de **Render** (se puede entrar con GitHub).
2. *(Opcional pero recomendado)* Una cuenta gratuita de **Cloudinary** para guardar las
   evidencias. Sin ella, las fotos y archivos subidos se guardan en el disco del servidor,
   que en el plan gratuito **se borra en cada despliegue**.

---

## Paso 0 — Subir el proyecto a GitHub

Desde la raíz del proyecto:

```bash
git init
git add .
git status          # comprueba que NO aparezca ningún archivo .env
git commit -m "Sistema de Tickets listo para Render"
git branch -M main
git remote add origin https://github.com/<usuario>/<repositorio>.git
git push -u origin main
```

El `.gitignore` ya excluye `.env`, `node_modules`, `uploads` y `reports`. Si `git status`
muestra un `.env`, no hagas el commit y revisa el `.gitignore`.

---

## Paso 1 — Crear los recursos con el Blueprint

1. En el panel de Render: **New + → Blueprint**.
2. Conecta tu cuenta de GitHub y elige el repositorio.
3. Render lee `render.yaml` y muestra los tres recursos. Pulsa **Apply**.
4. Espera a que los tres terminen (la primera vez, unos 5 a 10 minutos).

Qué hace el backend en cada arranque (`npm run start:render`):

1. Espera a que la base responda.
2. Si la base está **vacía**, crea el esquema (`database/init/*.sql`).
3. Si `SEMBRAR_DATOS_DEMO=true` y no hay usuarios, carga cuentas y tickets de ejemplo.
4. Inicia el servidor.

Es seguro repetirlo: si el esquema ya existe, no toca nada.

---

## Paso 2 — Comprobar las dos URLs (importante)

El frontend y la API se encuentran por URL, y esas URLs salen del **nombre** de cada
servicio. Si alguno de los nombres ya estaba ocupado en Render, la plataforma le agrega un
sufijo aleatorio (por ejemplo `sistema-tickets-api-x7k2.onrender.com`).

1. Abre cada servicio en el panel y copia su URL real (arriba a la izquierda).
2. En **sistema-tickets-api → Environment**, `CORS_ORIGENES` debe ser **exactamente** la URL
   del frontend (sin `/` al final).
3. En **sistema-tickets-web → Environment**, `VITE_API_URL` debe ser la URL de la API más
   `/api/v1`.
4. Si cambiaste alguna: guarda y, en el frontend, usa **Manual Deploy → Clear build cache &
   deploy** (la variable se incrusta durante la compilación). Para que el cambio sea
   permanente, edita también `render.yaml` y haz `git push`.

---

## Paso 3 — Probar

1. Abre `https://<tu-api>.onrender.com/api/v1/vivo` → debe responder `{"vivo":true}`.
2. Abre `https://<tu-api>.onrender.com/api/v1/salud` → debe indicar la base conectada.
3. Abre la URL del frontend e inicia sesión con una cuenta de la
   [sección 9 del README](../README.md#9-credenciales-de-demostración).

> La primera petición después de un rato sin uso tarda cerca de un minuto: el plan gratuito
> **duerme** el backend a los 15 minutos sin visitas. No es un error.

---

## Paso 4 — Evidencias en Cloudinary (opcional)

1. Crea una cuenta gratuita en Cloudinary y copia **Cloud name**, **API Key** y **API Secret**.
2. En **sistema-tickets-api → Environment**, agrega `CLOUDINARY_CLOUD_NAME`,
   `CLOUDINARY_API_KEY` y `CLOUDINARY_API_SECRET`.
3. Render reinicia el servicio. Con las tres variables presentes, `STORAGE_DRIVER=auto`
   usa Cloudinary automáticamente.

---

## Paso 5 — Correos reales con Brevo (opcional)

El plan gratuito de Render **bloquea el SMTP** (puertos 25, 465 y 587), así que el backend
envía los correos por la **API HTTP de Brevo** (puerto 443). El plan gratuito de Brevo
permite 300 correos al día. Sin configurar esto, los correos solo se escriben en los logs.

1. Crea una cuenta en <https://www.brevo.com>. Las cuentas nuevas pasan por una validación
   que suele ser automática, pero puede tardar.
2. **Verifica un remitente:** en Brevo, sección de remitentes (*Senders*), agrega el correo
   desde el que saldrán los mensajes y confírmalo con el código que Brevo te envía.
3. **Crea una clave de API:** en *SMTP & API* → pestaña *API Keys* → generar clave. Debe ser
   una clave de **API** (no una clave SMTP). Cópiala y guárdala: no se vuelve a mostrar.
4. **Prueba en local:** en `backend/.env` escribe
   ```
   BREVO_API_KEY=la-clave-que-copiaste
   EMAIL_FROM=Soporte Tickets <tu-correo-verificado@ejemplo.com>
   ```
   reinicia el backend y, en la app, registra un usuario con un correo real tuyo y crea un
   ticket. Debe llegar un correo (revisa también la carpeta de spam). En el log del backend
   debe aparecer `Proveedor de correo inicializado` con `"modo":"brevo"`.
5. **En Render:** servicio `sistema-tickets-api` → *Environment* → agrega `BREVO_API_KEY` y
   `EMAIL_FROM` con los mismos valores. Render reinicia el servicio al guardar.

Nunca escribas la clave de API en el código ni la subas a GitHub: solo en el `.env` local
(ignorado por Git) y en el panel de Render.

Si algo falla, el motivo queda en la tabla `notificaciones` (columna del error, estado
`FALLIDA`) y en los logs:

| Mensaje | Causa |
|---|---|
| `Brevo rechazo el envio (HTTP 401)` | La clave de API es incorrecta o no es una clave de API. |
| `Brevo rechazo el envio (HTTP 400): Sender not valid` | `EMAIL_FROM` no es un remitente verificado en Brevo. |
| `No se pudo contactar a Brevo` | Sin salida a internet o servicio caído; se puede reintentar. |
| El correo no llega pero no hay error | Revisa spam. Sin dominio propio autenticado es común. |

---

## Trabajo en equipo con GitHub

- **GitHub:** el dueño del repositorio invita a los integrantes en *Settings → Collaborators*.
- **Flujo recomendado:** cada quien trabaja en una rama (`git checkout -b mi-cambio`),
  prueba **en su equipo** (README, sección 4) y abre un *pull request*. Al fusionarlo en
  `main`, Render despliega solo.
- **Qué significa "en tiempo real":** el desarrollo se hace en cada computadora; lo que se
  publique en `main` aparece en la nube pocos minutos después del `git push`. Render no
  edita código en vivo.
- **Panel de Render:** en el plan gratuito normalmente lo administra una sola persona; el
  resto no necesita acceso para trabajar. Si quieren compartirlo, revisen en *Account
  Settings* qué plan exige invitar miembros.
- **Secretos:** nunca subas un `.env` al repositorio. Las variables sensibles van en el panel
  de Render.

---

## Límites del plan gratuito

| Recurso | Límite |
|---|---|
| Backend | Se duerme tras 15 min sin tráfico; despertar tarda cerca de 1 min. |
| Base de datos | 1 GB y **expira a los 30 días de su creación**; luego hay 14 días de gracia para pasarla a un plan de pago antes de que se borre. Solo se permite una base gratuita activa por cuenta. |
| Disco del backend | Efímero: se pierde en cada despliegue o reinicio. |

Cuando la base gratuita expire, se puede crear una nueva: el siguiente arranque del backend
recrea el esquema solo. Para conservar los datos, haz un respaldo antes con `pg_dump` usando
la **URL externa** de la base (panel de la base → *Connections*).

---

## Solución de problemas

| Síntoma | Causa probable y solución |
|---|---|
| El despliegue del backend falla con `Falta la variable de entorno obligatoria: ...` | Falta una variable en producción. Revisa *Environment* y compárala con el `render.yaml`. |
| Falla con `The server does not support SSL connections` o `SSL/TLS required` | `DB_SSL` debe ser `auto` (por defecto). Si lo cambiaste, vuelve a `auto`. |
| Falla con `ECONNREFUSED` o `ENOTFOUND` hacia la base | La API y la base deben estar en la **misma región** (`oregon` en el Blueprint). |
| El frontend carga pero **nada responde** o queda en blanco; la consola del navegador dice *blocked by CORS* | `CORS_ORIGENES` no coincide exactamente con la URL del frontend (Paso 2). |
| La consola dice *Refused to connect … Content Security Policy* | `VITE_API_URL` apunta a un dominio que no es `*.onrender.com`. Agrégalo en `connect-src` de `render.yaml`. |
| Al recargar `/tickets/123` aparece 404 | Falta la regla `rewrite` del servicio estático (ya viene en `render.yaml`). |
| No hay usuarios para iniciar sesión | `SEMBRAR_DATOS_DEMO` estaba en `false` en el primer arranque, o ya existían usuarios. Pon `true` mientras no haya usuarios, o regístrate desde la pantalla de registro. |
| Las imágenes subidas desaparecen | Falta Cloudinary (Paso 4). |
| Los correos no se envían en Render | Render gratuito bloquea el SMTP; usa Brevo (Paso 5). |
| Respuestas `429` | Es el limitador de tasa; espera unos minutos. |
| El primer acceso tarda mucho | El plan gratuito durmió el backend. Espera cerca de un minuto. |

Los registros del backend están en **sistema-tickets-api → Logs**.

---

## Antes de entregar o exponer el sitio

Las cuentas de demostración usan una contraseña **pública** (está en el README). Si el sitio
va a estar abierto a otras personas, pon `SEMBRAR_DATOS_DEMO=false` en la API y cambia las
contraseñas de las cuentas desde la aplicación.
