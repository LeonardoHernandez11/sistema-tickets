# Sistema de Tickets

**Mesa de ayuda (help desk) web para registrar, atender y dar seguimiento a solicitudes e incidencias de TI.**

React · Node.js · Express · PostgreSQL · Render

---

## Aplicación en línea

| | Dirección |
|---|---|
| **Aplicación web** | https://sistema-tickets-web-41lx.onrender.com |
| **API** | https://sistema-tickets-api-kzwj.onrender.com/api/v1 |
| **Estado del servicio** | https://sistema-tickets-api-kzwj.onrender.com/api/v1/salud |

> El servidor está en el plan gratuito de Render y **se duerme tras 15 minutos sin visitas**. La primera carga después de un rato puede tardar cerca de un minuto; es normal.

### Cuentas de demostración

Todas usan la contraseña **`Demo2026#Tickets`**.

| Rol | Correo | Nombre |
|---|---|---|
| Administrador | `admin@sistema-tickets.local` | Ana Torres Rivera |
| Agente | `agente1@sistema-tickets.local` | Carlos Méndez López |
| Agente | `agente2@sistema-tickets.local` | Lucía Fernández Soto |
| Solicitante | `usuario1@sistema-tickets.local` | Miguel Ángel Rojas |
| Solicitante | `usuario2@sistema-tickets.local` | Sofía Ramírez Díaz |
| Solicitante | `usuario3@sistema-tickets.local` | Jorge Villalobos Cruz |

Estos correos son ficticios: no reciben mensajes. Para probar las notificaciones por correo, **regístrate en la aplicación con un correo real tuyo**.

---

## Contenido

1. [¿De qué trata?](#1-de-qué-trata)
2. [¿Qué hace?](#2-qué-hace)
3. [Tecnologías](#3-tecnologías)
4. [Diagramas](#4-diagramas)
5. [Cómo ejecutarlo en tu computadora](#5-cómo-ejecutarlo-en-tu-computadora)
6. [Despliegue en Render](#6-despliegue-en-render)
7. [Pruebas](#7-pruebas)
8. [Seguridad](#8-seguridad)
9. [Referencia de la API](#9-referencia-de-la-api)
10. [Estructura del repositorio](#10-estructura-del-repositorio)
11. [Solución de problemas](#11-solución-de-problemas)

---

## 1. ¿De qué trata?

En una organización, los problemas de tecnología (una impresora que no imprime, un acceso bloqueado, una VPN que falla, un equipo nuevo por solicitar) suelen reportarse por chat o por correo, sin seguimiento: nadie sabe quién lo atiende, en qué va ni cuánto debería tardar.

**Sistema de Tickets** convierte cada solicitud en un *ticket* con folio único (por ejemplo `TK-2026-000042`), un estado, un responsable, un historial de cambios y una **fecha límite de atención (SLA)**. Quien reporta puede ver cómo avanza su solicitud y recibe avisos por correo; el equipo de soporte trabaja con orden y puede medir su desempeño.

### Quién usa el sistema

| Rol | Qué hace |
|---|---|
| **Solicitante** | Se registra, crea tickets, adjunta evidencias, comenta y sigue el avance de **sus propios** tickets. Puede cancelarlos o cerrarlos cuando están resueltos. |
| **Agente de soporte** | Ve **todos** los tickets, se asigna los que va a atender, cambia su estado, deja notas internas, consulta el panel de indicadores y genera reportes. |
| **Administrador** | Todo lo que hace un agente, más: asignar cualquier agente, gestionar usuarios y roles, administrar categorías y sus tiempos de SLA, y reintentar notificaciones fallidas. |

### Tiempos de atención (SLA)

Cada categoría define las horas comprometidas para resolver un ticket. Al crearlo, el sistema calcula su fecha límite sumando esas horas a la fecha de creación (48 horas si el ticket no tiene categoría). Un ticket sin resolver que pasa su fecha límite se marca como **vencido**.

| Categoría | Horas de SLA |
|---|---|
| Red e Internet | 8 |
| Base de Datos | 12 |
| Correo Electrónico | 12 |
| Accesos y Cuentas | 16 |
| Hardware | 24 |
| Software | 48 |
| Solicitud de Servicio | 120 |

### Ciclo de vida de un ticket

Un ticket solo puede pasar de un estado a otro siguiendo las transiciones del diagrama de la [sección 4.4](#44-estados-de-un-ticket); cualquier otra devuelve un error `409`. Además:

- Para marcar un ticket como **RESUELTO** es obligatorio registrar la solución aplicada (mínimo 10 caracteres). El solicitante la recibe por correo.
- El solicitante no puede marcar un ticket como RESUELTO, EN_PROGRESO ni EN_ESPERA: eso corresponde al personal de soporte. Sí puede **cancelar** o **cerrar** su propio ticket.
- Los tickets **CERRADO** y **CANCELADO** son finales: no admiten más cambios de estado ni comentarios, y la interfaz ya no permite editarlos ni adjuntarles evidencias.

---

## 2. ¿Qué hace?

| Función | Detalle |
|---|---|
| **Cuentas y sesión** | Registro, inicio y cierre de sesión (también en todos los dispositivos), cambio de contraseña. Sesión con token de acceso de 15 minutos que se renueva solo durante 7 días. |
| **Tickets** | Crear, listar con filtros y paginación, ver detalle, editar, cambiar estado, asignar agente y eliminar (borrado lógico: no se pierde el registro). Cada cambio queda en el **historial**. |
| **Comentarios** | Comentarios públicos, visibles para el solicitante, y **notas internas** que solo ve el personal de soporte. |
| **Evidencias** | Se adjuntan imágenes (PNG, JPG, GIF), PDF y documentos (TXT, CSV, ZIP, DOCX, XLSX). Hasta 5 archivos por envío, 10 MB cada uno y 50 MB por ticket. Se guardan en **Cloudinary**. El sistema verifica el contenido real del archivo (no solo su extensión) e ignora duplicados. |
| **Notificaciones por correo** | Se envían con **Brevo** cuando alguien se registra, se crea un ticket, se asigna un agente, se publica un comentario y se resuelve un ticket. Si el usuario tiene teléfono, la resolución también puede enviarse por SMS (Twilio, opcional). Cada envío queda registrado, y los fallidos pueden reintentarse. |
| **Panel de indicadores** | Total de tickets, resueltos, pendientes, vencidos, tiempo promedio de resolución y porcentaje de cumplimiento de SLA, con gráficas por estado, prioridad, categoría, tendencia en el tiempo y desempeño por agente. |
| **Reportes PDF y Excel** | Tres tipos (gestión general, desempeño por agente y detalle de tickets) para el periodo elegido. Si no hay datos, el archivo se genera igual, con las tablas vacías y un aviso. |
| **Administración** | Alta, edición y baja de usuarios y roles; categorías con su SLA. |

---

## 3. Tecnologías

| Capa | Tecnología |
|---|---|
| Interfaz | React 18, React Router 6, Tailwind CSS, Vite |
| API | Node.js 20 o superior, Express 4 |
| Base de datos | PostgreSQL (con extensiones `pgcrypto` y `unaccent`) |
| Seguridad | JWT, bcrypt, Helmet, CORS, validación con Zod |
| Archivos | Cloudinary (o disco local si no está configurado) |
| Correo y SMS | Brevo (API HTTPS), Twilio (opcional) |
| Reportes | pdfkit y exceljs |
| Pruebas | Jest, Postman + Newman, k6 |
| Despliegue | Render (GitHub → despliegue automático) |

---

## 4. Diagramas

### 4.1 Casos de uso

Qué puede hacer cada rol. El administrador incluye todo lo del agente y suma las funciones de administración.

```mermaid
flowchart LR
    subgraph Actores
        SOL(["👤 Solicitante"])
        AGE(["🧑‍💻 Agente de soporte"])
        ADM(["🛡️ Administrador"])
    end

    subgraph Sistema["Sistema de Tickets"]
        CU1["Registrarse"]
        CU5["Consultar sus propios tickets"]
        CU7["Cancelar o cerrar su ticket"]

        CU2["Iniciar y cerrar sesión"]
        CU3["Crear ticket"]
        CU4["Adjuntar evidencias<br/>(imágenes, PDF, documentos)"]
        CU6["Comentar en el ticket"]
        CU9["Consultar el historial del ticket"]
        CU8["Recibir notificaciones por correo"]

        CU10["Consultar todos los tickets"]
        CU11["Cambiar el estado del ticket"]
        CU12["Autoasignarse un ticket"]
        CU13["Dejar notas internas<br/>(invisibles al solicitante)"]
        CU14["Consultar el panel de indicadores"]
        CU15["Generar reportes PDF / Excel"]

        CU16["Asignar cualquier agente<br/>a un ticket"]
        CU17["Gestionar usuarios y roles"]
        CU18["Gestionar categorías y SLA"]
        CU19["Reintentar notificaciones fallidas"]
    end

    SOL --> CU1
    SOL --> CU5
    SOL --> CU7
    SOL --> CU2
    SOL --> CU3
    SOL --> CU4
    SOL --> CU6
    SOL --> CU9
    SOL --> CU8

    AGE --> CU2
    AGE --> CU3
    AGE --> CU4
    AGE --> CU6
    AGE --> CU9
    AGE --> CU8
    AGE --> CU10
    AGE --> CU11
    AGE --> CU12
    AGE --> CU13
    AGE --> CU14
    AGE --> CU15

    ADM -.->|"incluye todo lo del agente"| AGE
    ADM --> CU16
    ADM --> CU17
    ADM --> CU18
    ADM --> CU19
```

### 4.2 Arquitectura

El navegador descarga la interfaz del sitio estático y se comunica con la API por HTTPS. La API se organiza en capas (rutas, middlewares, controladores, servicios y repositorios) y solo los repositorios escriben SQL. Las evidencias, los correos y los SMS salen hacia servicios externos.

```mermaid
flowchart TB
    subgraph Navegador["Navegador del usuario"]
        UI["React 18 + Vite + Tailwind CSS<br/>Context API: sesión y avisos"]
        APICLI["Cliente HTTP<br/>(renueva el token al recibir 401)"]
        UI --> APICLI
    end

    subgraph Render["Render"]
        WEB["Sitio estático<br/>(frontend compilado)"]

        subgraph API["Servicio web: Node.js + Express"]
                ROUTES["Rutas<br/>(declaración de endpoints)"]
            MW["Middlewares<br/>JWT · validación Zod · límite de peticiones · errores"]
            CTRL["Controladores<br/>(traducen HTTP a dominio)"]
            SVC["Servicios<br/>(reglas de negocio)"]
            REPO["Repositorios<br/>(único punto que escribe SQL)"]
            GEN["Generadores de reporte<br/>pdfkit · exceljs"]
            NOTI["Notificaciones<br/>correo · SMS"]
            ALM["Almacenamiento de evidencias"]
            CONT["Contenedor de dependencias<br/>(Composition Root)"]

            ROUTES --> MW --> CTRL --> SVC --> REPO
            SVC --> GEN
            SVC --> NOTI
            SVC --> ALM
        end

        DB[("PostgreSQL gestionado<br/>8 tablas · 5 ENUM · 5 triggers · 2 vistas")]
    end

    subgraph Externos["Servicios externos"]
        CLD["Cloudinary<br/>archivos de evidencia"]
        BREVO["Brevo<br/>correo por API HTTPS"]
        TWILIO["Twilio<br/>SMS (opcional)"]
    end

    UI -.->|"descarga la aplicación"| WEB
    APICLI -->|"HTTPS · JSON + JWT · CORS"| ROUTES
    REPO -->|"SQL parametrizado"| DB
    ALM -->|"sube y descarga"| CLD
    NOTI -->|"envía correos"| BREVO
    NOTI -->|"envía SMS"| TWILIO
    CONT -.->|"instancia y conecta las capas"| CTRL
```

### 4.3 Modelo de datos

Ocho tablas. Las vistas `vista_resumen_tickets` y `vista_desempeno_agentes` resumen la información para reportes, y los triggers mantienen las fechas y el historial.

```mermaid
erDiagram
    USUARIOS {
        uuid id PK
        varchar nombre_completo
        varchar correo UK
        varchar contrasena_hash "bcrypt 12 rondas"
        varchar telefono
        rol_usuario rol "SOLICITANTE|AGENTE|ADMINISTRADOR"
        varchar departamento
        boolean activo
        timestamptz ultimo_acceso
        timestamptz creado_en
        timestamptz actualizado_en
    }

    CATEGORIAS {
        uuid id PK
        varchar nombre UK
        varchar descripcion
        integer sla_horas "horas comprometidas"
        boolean activo
        timestamptz creado_en
        timestamptz actualizado_en
    }

    TICKETS {
        uuid id PK
        varchar codigo UK "TK-AAAA-000000 (trigger)"
        varchar titulo
        text descripcion
        estado_ticket estado "NUEVO..CANCELADO"
        prioridad_ticket prioridad "BAJA|MEDIA|ALTA|CRITICA"
        uuid categoria_id FK
        uuid solicitante_id FK
        uuid agente_id FK
        text solucion
        timestamptz fecha_limite_sla "calculada por trigger"
        timestamptz fecha_resolucion
        timestamptz fecha_cierre
        timestamptz eliminado_en "borrado logico"
        timestamptz creado_en
        timestamptz actualizado_en
    }

    COMENTARIOS {
        uuid id PK
        uuid ticket_id FK
        uuid autor_id FK
        text contenido
        boolean es_interno "nota privada de agentes"
        timestamptz creado_en
    }

    ADJUNTOS {
        uuid id PK
        uuid ticket_id FK
        uuid comentario_id FK
        varchar nombre_original
        varchar nombre_almacenado UK
        varchar ruta_relativa "ruta en disco o URL de Cloudinary"
        varchar mime_type
        bigint tamano_bytes
        varchar hash_sha256 "deduplicacion e integridad"
        uuid subido_por FK
        timestamptz creado_en
    }

    HISTORIAL_TICKETS {
        bigserial id PK
        uuid ticket_id FK
        uuid usuario_id FK
        estado_ticket estado_anterior
        estado_ticket estado_nuevo
        uuid agente_anterior FK
        uuid agente_nuevo FK
        text observacion
        timestamptz creado_en
    }

    NOTIFICACIONES {
        uuid id PK
        uuid ticket_id FK
        uuid usuario_id FK
        canal_notificacion canal "EMAIL|SMS"
        varchar destinatario
        varchar asunto
        text mensaje
        estado_notificacion estado "PENDIENTE|ENVIADO|FALLIDO"
        smallint intentos
        text error_detalle
        timestamptz enviado_en
        timestamptz creado_en
    }

    TOKENS_REFRESCO {
        uuid id PK
        uuid usuario_id FK
        varchar token_hash UK "solo el hash, nunca el token"
        timestamptz expira_en
        boolean revocado
        timestamptz creado_en
    }

    USUARIOS ||--o{ TICKETS : "solicita"
    USUARIOS ||--o{ TICKETS : "atiende (agente)"
    USUARIOS ||--o{ COMENTARIOS : "escribe"
    USUARIOS ||--o{ ADJUNTOS : "sube"
    USUARIOS ||--o{ NOTIFICACIONES : "recibe"
    USUARIOS ||--o{ TOKENS_REFRESCO : "posee"
    USUARIOS ||--o{ HISTORIAL_TICKETS : "provoca"
    CATEGORIAS ||--o{ TICKETS : "clasifica"
    TICKETS ||--o{ COMENTARIOS : "contiene"
    TICKETS ||--o{ ADJUNTOS : "adjunta"
    TICKETS ||--o{ HISTORIAL_TICKETS : "audita"
    TICKETS ||--o{ NOTIFICACIONES : "genera"
    COMENTARIOS ||--o{ ADJUNTOS : "ilustra (opcional)"
```

### 4.4 Estados de un ticket

Transiciones permitidas. `CERRADO` y `CANCELADO` son estados finales.

```mermaid
stateDiagram-v2
    [*] --> NUEVO
    NUEVO --> ABIERTO
    NUEVO --> EN_PROGRESO
    NUEVO --> CANCELADO
    ABIERTO --> EN_PROGRESO
    ABIERTO --> EN_ESPERA
    ABIERTO --> RESUELTO
    ABIERTO --> CANCELADO
    EN_PROGRESO --> ABIERTO
    EN_PROGRESO --> EN_ESPERA
    EN_PROGRESO --> RESUELTO
    EN_PROGRESO --> CANCELADO
    EN_ESPERA --> EN_PROGRESO
    EN_ESPERA --> RESUELTO
    EN_ESPERA --> CANCELADO
    RESUELTO --> CERRADO
    RESUELTO --> EN_PROGRESO
    CERRADO --> [*]
    CANCELADO --> [*]
```

---

## 5. Cómo ejecutarlo en tu computadora

### Requisitos

| Herramienta | Versión | Cómo comprobarla |
|---|---|---|
| Node.js | 20 o superior | `node -v` |
| PostgreSQL | 14 o superior | `psql --version` |
| Git | cualquiera | `git --version` |

PostgreSQL se instala como cualquier programa (en Windows, el instalador de https://www.postgresql.org/download/windows/ incluye pgAdmin). Si `psql --version` no se reconoce, puedes crear la base desde pgAdmin, como se indica en el paso 2.

### Paso a paso

**1. Clonar el repositorio**

```bash
git clone <url-del-repositorio> sistema-tickets
cd sistema-tickets
```

Si la ruta tiene espacios, escríbela entre comillas: `cd "C:\Mis Documentos\sistema-tickets"`.

**2. Crear la base de datos** (una sola vez). En `psql` como administrador, o en la *Query Tool* de pgAdmin, ejecuta **cada línea por separado**:

```sql
CREATE USER tickets_user WITH PASSWORD 'tickets_pass';
CREATE DATABASE tickets_db OWNER tickets_user;
```

**3. Crear el archivo de variables de entorno del backend**

```bash
# Windows (PowerShell o CMD)
copy backend\.env.example backend\.env

# macOS / Linux
cp backend/.env.example backend/.env
```

Los valores por defecto ya coinciden con el paso 2. El archivo `.env` está en `.gitignore`: nunca se sube a GitHub.

**4. Instalar las dependencias** (desde la raíz del repositorio)

```bash
npm run instalar
```

**5. Crear las tablas y cargar los datos de demostración**

```bash
npm run db:init     # crea el esquema si la base está vacía (seguro de repetir)
npm run db:seed     # usuarios, categorías y tickets de ejemplo (seguro de repetir)
```

**6. Arrancar la aplicación** (dos terminales abiertas en la raíz del repositorio)

```bash
# Terminal 1: API en http://localhost:4000
npm run dev:backend

# Terminal 2: interfaz en http://localhost:5173
npm run dev:frontend
```

Abre http://localhost:5173 e inicia sesión con una de las [cuentas de demostración](#cuentas-de-demostración). Para detener cada proceso, presiona **Ctrl + C** en su terminal.

| Servicio | Dirección |
|---|---|
| Aplicación web | http://localhost:5173 |
| API | http://localhost:4000/api/v1 |
| Estado del servicio (incluye la base de datos) | http://localhost:4000/api/v1/salud |

En desarrollo, Vite reenvía las llamadas `/api` al backend, por lo que no hay problemas de CORS.

### Variables de entorno del backend

Se definen en `backend/.env` (plantilla en `backend/.env.example`).

| Variable | Para qué sirve |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión a PostgreSQL. |
| `DB_SSL` | `auto` por defecto: sin TLS en `localhost` y en la red interna de Render, con TLS en bases remotas. |
| `JWT_SECRETO` | Clave para firmar los tokens. En producción es obligatoria. |
| `CORS_ORIGENES` | Direcciones desde las que se acepta la interfaz (por ejemplo `http://localhost:5173`). |
| `SEMBRAR_DATOS_DEMO` | `true`: al crear una base vacía, carga también las cuentas y tickets de ejemplo. |
| `BREVO_API_KEY`, `EMAIL_FROM` | Correo real con Brevo. `EMAIL_FROM` debe ser un remitente verificado en Brevo. Sin ellas, los correos solo se escriben en el log. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Almacenamiento de evidencias. Sin ellas se usa el disco local. |
| `RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_MAX`, `RATE_LIMIT_COSTOSAS_MAX` | Límites de peticiones (`0` los desactiva; solo para pruebas de carga). |

La interfaz usa `VITE_API_URL` solo cuando el frontend y la API están en dominios distintos (en Render). En local se deja vacía.

---

## 6. Despliegue en Render

El archivo [`render.yaml`](render.yaml) describe todo lo que Render debe crear. Render se conecta a GitHub: **cada `git push` a la rama `main` vuelve a desplegar el sistema automáticamente**.

| Recurso | Qué es |
|---|---|
| `sistema-tickets-db` | Base de datos PostgreSQL gestionada. |
| `sistema-tickets-api` | Servicio web de Node.js (el backend). |
| `sistema-tickets-web` | Sitio estático (la interfaz compilada). |

### Pasos

1. **Subir el proyecto a GitHub** (repositorio con el contenido de esta carpeta).
2. En https://dashboard.render.com: **New + → Blueprint**, conecta GitHub, elige el repositorio y pulsa **Apply**. Los tres recursos tardan entre 5 y 10 minutos la primera vez.
3. **Revisar las dos direcciones.** Render arma cada dirección con el nombre del servicio y, si ya está ocupado, le agrega un sufijo (por ejemplo `sistema-tickets-api-kzwj`). Copia las direcciones reales de los dos servicios y confirma que en `render.yaml` coincidan:
   - `CORS_ORIGENES` (servicio de la API): la dirección exacta del sitio web, sin `/` al final.
   - `VITE_API_URL` (sitio web): la dirección de la API más `/api/v1`.

   Si las cambias, haz `git push`; el sitio web se vuelve a construir porque `VITE_API_URL` se incrusta al compilar.
4. **Probar:** abre `<dirección-de-la-api>/api/v1/vivo` (debe responder `{"vivo":true}`) y después la dirección del sitio web.

### Cómo se crean las tablas en la nube

El plan gratuito de Render no ofrece consola. Por eso el backend arranca con `npm run start:render`, que primero ejecuta `backend/scripts/inicializar-bd.js` (crea el esquema **solo si la base está vacía** y, si `SEMBRAR_DATOS_DEMO=true`, carga los datos de ejemplo) y luego inicia el servidor. Nunca borra datos.

### Correo y evidencias (se configuran en el panel de Render)

Estas variables **no están en `render.yaml`** porque son personales o secretas. Se agregan en el servicio `sistema-tickets-api` → **Environment**:

| Variable | Valor |
|---|---|
| `BREVO_API_KEY` | Clave de API de Brevo (con permiso de *Emails transaccionales*). |
| `EMAIL_FROM` | Remitente verificado en Brevo, por ejemplo `Sistema de Tickets <tu-correo@dominio.com>`. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Credenciales de Cloudinary (*Settings → API Keys*). |

**Por qué Brevo y no SMTP:** el plan gratuito de Render bloquea los puertos de correo SMTP (25, 465 y 587), así que el sistema envía por la API HTTPS de Brevo.

**Por qué Cloudinary:** el disco del servidor en el plan gratuito se borra en cada despliegue. Sin Cloudinary, las evidencias se perderían.

### Trabajo en equipo

1. Cada integrante clona el repositorio y trabaja en su computadora (sección 5).
2. Los cambios se suben con `git add`, `git commit` y `git push`.
3. Render detecta el push y despliega solo; en unos minutos el cambio está en línea.

Las variables del servicio que están escritas en `render.yaml` se restablecen a ese valor en cada despliegue; para cambiarlas, edita el archivo. Nunca subas un `.env` al repositorio.

### Límites del plan gratuito

- El backend se **duerme tras 15 minutos** sin visitas (despertar tarda cerca de un minuto).
- La base de datos gratuita tiene 1 GB y **expira a los 30 días** de su creación; después hay un periodo de gracia antes de que se borre. Conviene hacer un respaldo antes.
- El disco del backend es efímero.

---

## 7. Pruebas

### 7.1 Pruebas automatizadas del backend (Jest)

```bash
npm test
```

Se ejecutan desde la raíz del repositorio. Cubren el servicio de tickets, el de reportes, el proveedor de correo, el manejo de errores y las rutas.

### 7.2 Postman

En `postman/` hay una colección con **30 peticiones y 46 pruebas**, organizadas en siete carpetas que se ejecutan en orden: salud, autenticación, tickets, comentarios y evidencias, cierre del ticket, reportes y seguridad. Las primeras peticiones guardan el token y el id del ticket que usan las siguientes.

| Archivo | Para qué sirve |
|---|---|
| `Sistema-Tickets.postman_collection.json` | La colección. |
| `Sistema-Tickets-Local.postman_environment.json` | Variables para probar en tu computadora. |
| `Sistema-Tickets-Nube.postman_environment.json` | Variables para probar contra Render. |
| `fixtures/` | Archivos de ejemplo para las pruebas de subida (una imagen y un `.exe`). |

**Desde la aplicación de Postman:** *Import* → arrastra los tres `.json` → elige el entorno arriba a la derecha → clic derecho en la colección → *Run collection*. Si falla la subida de archivos, en *Settings → General → Working directory* elige la carpeta `postman`.

**Desde la consola, con reporte HTML** (con el backend corriendo):

```bash
cd postman
npm install
npm run probar          # contra tu computadora
npm run probar:nube     # contra Render
```

El reporte se guarda en `postman/reportes/reporte-local.html` (o `reporte-nube.html`) y se abre con doble clic. Lo genera [newman-reporter-htmlextra](https://www.npmjs.com/package/newman-reporter-htmlextra).

Para ver o cambiar una prueba, abre una petición y entra a la pestaña **Scripts** (o *Tests*).

### 7.3 k6

Tres scripts cortos en `k6/`. Requieren [instalar k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (en Windows: `winget install k6 --source winget`) y tener el backend en marcha.

| Script | Qué hace |
|---|---|
| `01-humo.js` | Recorre el flujo principal: salud, login, categorías, crear ticket, listar, reporte PDF y comprobar que sin token no se entra. |
| `02-carga.js` | 10 usuarios simultáneos listando y creando tickets durante 80 segundos. |
| `03-defensa.js` | Intenta romper la API (sin token, token falso, datos inválidos, inyección SQL, permisos por rol) y comprueba que responde con errores controlados. |

```bash
k6 run k6/01-humo.js
k6 run k6/03-defensa.js
k6 run k6/02-carga.js
```

Contra Render (solo `01-humo.js` y `03-defensa.js`):

```bash
k6 run -e URL_BASE=https://sistema-tickets-api-kzwj.onrender.com/api/v1 k6/01-humo.js
```

Cada ejecución genera un reporte HTML en `k6/reportes/` (`humo.html`, `carga.html` o `defensa.html`). Necesita internet, porque k6 descarga la librería del reporte.

**Prueba de carga:** el backend limita las peticiones por IP y una carga real las alcanza, lo que produce errores `429` que no son fallos del sistema. Para medirla, agrega `RATE_LIMIT_MAX=0` y `RATE_LIMIT_COSTOSAS_MAX=0` en `backend/.env`, reinicia el backend, ejecuta la prueba y **vuelve a poner los valores originales** (`300` y `20`). No la ejecutes contra Render.

**Datos de prueba:** los scripts crean tickets cuyo título empieza con `[k6]`. Para borrarlos de tu base local: `cd backend` y `npm run db:limpiar-pruebas`.

---

## 8. Seguridad

| Medida | Qué protege |
|---|---|
| Contraseñas con **bcrypt** (12 rondas) | Nunca se guardan en texto plano. |
| **JWT** de acceso (15 min) y de renovación (7 días); de este último solo se guarda el hash | Un token robado caduca pronto y las sesiones se pueden revocar. |
| Control de acceso por **rol** y por **propietario** | Un solicitante solo ve sus tickets; los reportes y la administración exigen rol de soporte o administrador (`401` sin sesión, `403` sin permiso). |
| Validación de entradas con **Zod** | Rechaza datos mal formados con `400` antes de llegar a la lógica. |
| Consultas SQL **parametrizadas** | Evita la inyección SQL. |
| **Límites de peticiones** | 300 por 15 minutos por IP; 10 intentos fallidos de login por 15 minutos; 20 operaciones costosas (crear tickets, subir archivos, reportes) por minuto. Superarlos devuelve `429`. |
| Validación de archivos por **contenido** | Un `.exe` renombrado como `.png` se rechaza; además hay límites de tamaño y cantidad. |
| **Helmet** y **CORS** con lista de orígenes permitidos | Cabeceras de seguridad y solo la interfaz autorizada puede llamar a la API. |
| **Borrado lógico** de tickets | Se conserva el registro y su historial. |
| Secretos fuera del código | Las claves van en variables de entorno; `.env` no se sube a GitHub. |

---

## 9. Referencia de la API

Base: `/api/v1`. Salvo las rutas públicas, todas requieren el encabezado `Authorization: Bearer <token>`. Las respuestas son JSON con el contenido en `datos`.

| Grupo | Método y ruta | Descripción | Quién |
|---|---|---|---|
| Estado | `GET /vivo` · `GET /salud` | El proceso responde · además comprueba la base de datos | Público |
| Autenticación | `POST /auth/registro` | Crear cuenta de solicitante | Público |
| | `POST /auth/iniciar-sesion` | Iniciar sesión (devuelve `tokenAcceso`) | Público |
| | `POST /auth/refrescar` · `POST /auth/cerrar-sesion` | Renovar y cerrar sesión | Público |
| | `GET /auth/perfil` · `POST /auth/cerrar-todas-las-sesiones` | Perfil y cierre en todos los dispositivos | Con sesión |
| | `POST /auth/usuarios` | Crear usuario con cualquier rol | Administrador |
| Usuarios | `PATCH /usuarios/contrasena` | Cambiar la propia contraseña | Con sesión |
| | `GET /usuarios/agentes` · `GET /usuarios` · `GET /usuarios/:id` · `PATCH /usuarios/:id` · `DELETE /usuarios/:id` | Listar agentes y administrar usuarios | Administrador |
| Categorías | `GET /categorias` | Listar | Con sesión |
| | `POST /categorias` · `PATCH /categorias/:id` · `DELETE /categorias/:id` | Administrar | Administrador |
| Tickets | `POST /tickets` · `GET /tickets` · `GET /tickets/:id` | Crear, listar (con filtros) y ver | Con sesión |
| | `PATCH /tickets/:id` · `DELETE /tickets/:id` | Editar y eliminar | Según el rol y el propietario |
| | `PATCH /tickets/:id/estado` | Cambiar estado | Según el rol y la transición |
| | `PATCH /tickets/:id/agente` | Asignar agente | Agente (a sí mismo) o administrador |
| | `GET /tickets/:id/historial` | Historial de cambios | Con acceso al ticket |
| | `GET /tickets/estadisticas` | Conteo de tickets por estado y vencidos (solo los que el usuario puede ver) | Con sesión |
| Comentarios | `GET` · `POST /tickets/:id/comentarios` · `DELETE /tickets/:id/comentarios/:comentarioId` | Comentarios y notas internas | Con acceso al ticket |
| Evidencias | `GET` · `POST /tickets/:id/adjuntos` | Listar y subir (`multipart/form-data`, campo `archivos`) | Con acceso al ticket |
| | `GET /tickets/:id/adjuntos/:adjuntoId/descargar` · `DELETE /tickets/:id/adjuntos/:adjuntoId` | Descargar y eliminar | Con acceso al ticket |
| Reportes | `GET /reportes/dashboard` | Datos del panel de indicadores | Agente o administrador |
| | `GET /reportes/tickets?formato=pdf\|xlsx&tipo=gestion\|agentes\|detalle&desde=&hasta=` | Descargar reporte | Agente o administrador |
| | `POST /reportes/limpiar` | Borrar reportes temporales antiguos | Administrador |
| Notificaciones | `GET /notificaciones/ticket/:ticketId` · `GET /notificaciones/resumen` | Consultar envíos | Agente o administrador |
| | `POST /notificaciones/reintentar` | Reintentar envíos fallidos | Administrador |

**Códigos de respuesta:** `200` correcto, `201` creado, `400` datos inválidos, `401` sin sesión o token inválido, `403` sin permiso, `404` no existe, `409` transición de estado no permitida, `429` demasiadas peticiones.

---

## 10. Estructura del repositorio

```text
sistema-tickets/
├── render.yaml                 Receta de despliegue en Render (base de datos + API + sitio web)
├── package.json                Atajos: instalar, db:init, db:seed, dev:backend, dev:frontend, test
├── .gitignore · .gitattributes
│
├── backend/                    API REST (Node.js + Express)
│   ├── .env.example            Plantilla de variables de entorno
│   ├── src/
│   │   ├── server.js · app.js  Arranque y configuración de Express
│   │   ├── config/             Variables de entorno, base de datos, constantes, Cloudinary
│   │   ├── core/               Contenedor de dependencias, errores y respuestas HTTP
│   │   ├── middlewares/        Autenticación, validación, límites de peticiones, errores
│   │   ├── routes/             Mapa completo de la API
│   │   ├── modules/            auth · users · categories · tickets · comments ·
│   │   │                       attachments · notifications · reports
│   │   └── utils/
│   ├── scripts/                inicializar-bd.js · seed.js · crear-admin.js ·
│   │                           limpiar-pruebas.js · verificar-api.js
│   └── tests/                  Pruebas unitarias y de integración (Jest)
│
├── frontend/                   Interfaz (React + Vite + Tailwind)
│   └── src/
│       ├── api/                Cliente HTTP y servicios
│       ├── componentes/        Piezas reutilizables (modales, gráficas, cargador de archivos...)
│       ├── context/            Sesión y avisos
│       └── paginas/            Panel, tickets, detalle, reportes, usuarios, categorías...
│
├── database/
│   ├── init/                   01-schema.sql (tablas, triggers, vistas) · 02-seed.sql (categorías)
│   └── migrations/             Cambios sobre bases ya existentes
│
├── postman/                    Colección, entornos, archivos de prueba y reportes HTML
└── k6/                         Pruebas de humo, carga y defensa, y reportes HTML
```

Los módulos del backend siguen siempre las mismas capas: `*.routes.js` → `*.controller.js` → `*.service.js` → `*.repository.js`, con `*.schema.js` para la validación.

---

## 11. Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL no está en ejecución. Inicia su servicio (en Windows: *Servicios* → `postgresql-x64-...` → Iniciar). |
| `password authentication failed for user "tickets_user"` | `DB_PASSWORD` de `backend/.env` no coincide con la contraseña que usaste al crear el usuario. |
| `permission denied to create extension` | Una sola vez, como administrador: conéctate a `tickets_db` y ejecuta `CREATE EXTENSION pgcrypto;` y `CREATE EXTENSION unaccent;`. Repite `npm run db:init`. |
| La interfaz abre pero todo falla o queda en blanco | El backend no está corriendo. Revisa la terminal 1 y http://localhost:4000/api/v1/vivo. |
| `EADDRINUSE` (puerto 4000 o 5173 ocupado) | Otro programa usa ese puerto. Ciérralo o cambia `PORT` en `backend/.env`. |
| Respuestas `429` al probar mucho | Es el límite de peticiones. Detén el backend (Ctrl + C) y vuelve a iniciarlo: los contadores viven en memoria. |
| En Render, la interfaz carga pero nada responde (error de CORS en la consola del navegador) | `CORS_ORIGENES` no coincide con la dirección real del sitio web (sección 6, paso 3). |
| En Render, el primer acceso tarda mucho | El plan gratuito durmió el servidor. Espera cerca de un minuto. |
| En Render, los correos no se envían | Faltan `BREVO_API_KEY` y `EMAIL_FROM` en *Environment*, o el remitente no está verificado en Brevo. El motivo queda en los logs y en la tabla `notificaciones`. |
| En Render, las imágenes subidas desaparecen | Faltan las variables `CLOUDINARY_*`. |
