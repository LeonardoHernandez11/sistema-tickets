# Sistema de Tickets — Helpdesk Empresarial

> Aplicación web completa para la gestión de incidencias y solicitudes de soporte.
> Los usuarios levantan tickets con evidencia adjunta; los agentes y administradores
> los atienden, resuelven y explotan en reportes PDF/Excel, con notificación
> automática al solicitante cuando el ticket pasa a **RESUELTO**.

**Stack:** Node.js 22 · Express 4 · PostgreSQL 16 · React 18 · Vite 5 · Tailwind CSS 3 · Render

> ### ¿Primera vez en el proyecto?
>
> - **Para levantarlo y probarlo:** salta directo a la sección
>   [4. Puesta en marcha local](#4-puesta-en-marcha-local-sin-docker).
>   Necesitas Node.js, PostgreSQL y unos pocos comandos (sin Docker ni archivos `.bat`).
> - **Para publicarlo en internet:** sección [5. Despliegue en Render](#5-despliegue-en-render).
> - **Para entender qué es cada archivo:** lee
>   **[`docs/GUIA-DE-ARCHIVOS.md`](docs/GUIA-DE-ARCHIVOS.md)** — explica los 133
>   archivos uno por uno, traza el recorrido completo de una petición y lista lo
>   que queda pendiente.
> - **Para preparar la sustentación:** lee
>   **[`docs/GUIA-DE-PRUEBAS-Y-DEMO.md`](docs/GUIA-DE-PRUEBAS-Y-DEMO.md)** — el
>   guion de demo paso a paso, las cuatro pruebas que puedes ejecutar en vivo y
>   las diez preguntas más probables con su respuesta. Para el discurso
>   comercial, **[`docs/ESTRATEGIA-COMERCIAL-Y-DEFENSA.md`](docs/ESTRATEGIA-COMERCIAL-Y-DEFENSA.md)**.
> - **Si te preguntan «¿esto escala?»:** lee
>   **[`docs/RENDIMIENTO.md`](docs/RENDIMIENTO.md)** — la medición real con k6,
>   el cuello de botella encontrado y las recomendaciones de escalado.
> - **Para cerrar el alcance con el profesor:** usa
>   **[`docs/PREGUNTAS-PARA-EL-PROFESOR.md`](docs/PREGUNTAS-PARA-EL-PROFESOR.md)**
>   — 68 preguntas organizadas por tema, cada una con el motivo para hacerla y
>   con lo que el proyecto ya tiene para responderla.

---

## Tabla de contenidos

1. [Descripción del proyecto](#1-descripción-del-proyecto)
2. [Características principales](#2-características-principales)
3. [Diagramas](#3-diagramas)
   - [3.1 Diagrama de casos de uso](#31-diagrama-de-casos-de-uso-usuarios-vs-administradores)
   - [3.2 Diagrama de arquitectura de componentes](#32-diagrama-de-arquitectura-de-componentes)
   - [3.3 Diagrama entidad-relación (ERD)](#33-diagrama-entidad-relación-erd)
4. [Puesta en marcha local (sin Docker)](#4-puesta-en-marcha-local-sin-docker)
5. [Despliegue en la nube](#5-despliegue-en-la-nube)
6. [Estructura del repositorio](#6-estructura-del-repositorio)
7. [Referencia de la API](#7-referencia-de-la-api)
8. [Pruebas](#8-pruebas)
9. [Credenciales de demostración](#9-credenciales-de-demostración)
10. [Decisiones de arquitectura](#10-decisiones-de-arquitectura-solid-kiss-dry)
11. [Estrategia comercial y defensa ante cliente hostil](#11-estrategia-comercial-y-defensa-ante-cliente-hostil)
12. [Guía de archivos y pendientes](docs/GUIA-DE-ARCHIVOS.md) *(documento aparte)*
13. [Guía de pruebas y demo en vivo](docs/GUIA-DE-PRUEBAS-Y-DEMO.md) *(documento aparte)*
14. [Informe de rendimiento y escalado](docs/RENDIMIENTO.md) *(documento aparte)*
15. [Preguntas para el profesor](docs/PREGUNTAS-PARA-EL-PROFESOR.md) *(documento aparte)*

---

## 1. Descripción del proyecto

El **Sistema de Tickets** es una plataforma de *helpdesk* que digitaliza el ciclo de vida
completo de una incidencia técnica o solicitud de servicio, desde que un usuario la reporta
hasta que se cierra y se contabiliza en los indicadores del área de soporte.

El problema que resuelve es concreto: en muchas organizaciones las solicitudes llegan por
correo, mensajería instantánea o de viva voz. Eso produce tres fallas predecibles —
**se pierden casos**, **no hay trazabilidad** de quién atendió qué y **no existen métricas**
para saber si el equipo cumple sus acuerdos de nivel de servicio (SLA). El sistema ataca
las tres: cada solicitud se convierte en un ticket con folio único e inmutable, cada cambio
queda en una bitácora de auditoría que no puede desactivarse, y cada cierre alimenta vistas
analíticas listas para reportar.

### Tres perfiles de usuario

| Rol | Alcance |
|---|---|
| **SOLICITANTE** | Crea tickets, adjunta evidencia, conversa en el ticket y ve **solo los suyos**. |
| **AGENTE** | Ve el catálogo completo, se autoasigna tickets, cambia estados, deja notas internas y resuelve. |
| **ADMINISTRADOR** | Todo lo anterior más la gestión de usuarios, categorías y SLA, asignación de responsables, reportes y reintento de la cola de notificaciones. |

### Ciclo de vida de un ticket

```
NUEVO ──▶ ABIERTO ──▶ EN_PROGRESO ──▶ RESUELTO ──▶ CERRADO
   │          │            │  ▲           │
   │          │            ▼  │           │  (reabrir)
   │          └──▶ EN_ESPERA ─┘           └──▶ EN_PROGRESO
   └──────────────▶ CANCELADO
```

Las transiciones **no son libres**: están declaradas explícitamente en un mapa
(`TRANSICIONES_PERMITIDAS`) y cualquier intento fuera de él devuelve **HTTP 409**.
Esto es lo que impide que un cliente hostil deje el sistema en un estado inconsistente.

---

## 2. Características principales

- **Autenticación JWT con rotación de refresh tokens.** Los refresh tokens se guardan
  únicamente como *hash*; si la base de datos se filtra, los tokens robados no son utilizables.
- **Autorización por fila.** Un solicitante que adivina el UUID de un ticket ajeno recibe
  **404, no 403**: el sistema no revela ni siquiera que el recurso existe.
- **Máquina de estados explícita** con validación en el servicio y respaldo en la base de datos.
- **Bitácora de auditoría inmutable** alimentada por *trigger* de PostgreSQL, de modo que
  incluso una escritura directa por SQL queda registrada.
- **Folio legible autogenerado** (`TK-2026-000001`) mediante secuencia de base de datos,
  lo que elimina la condición de carrera que tendría una generación en JavaScript.
- **Cálculo automático de SLA** a partir de las horas comprometidas de la categoría.
- **Carga de evidencia** con validación de tipo MIME **y** de *magic numbers* binarios
  (un ejecutable renombrado a `.png` es rechazado), cuota por ticket y hash SHA-256.
- **Evidencias en Cloudinary** (opcional, activado por variables de entorno). Sin
  credenciales se guardan en disco; con credenciales, sobreviven a los
  redespliegues de la nube, donde el sistema de archivos es efímero.
- **Notificaciones por correo y SMS** con patrón *outbox*: el aviso se persiste antes de
  enviarse, de modo que una caída del proveedor no pierde la notificación.
- **Reportes en PDF y Excel** con patrón *Strategy* (generadores intercambiables).
- **Frontend sin dependencias de gráficas**: las visualizaciones son SVG escritos a mano.

---

## 3. Diagramas

### 3.1 Diagrama de casos de uso (usuarios vs. administradores)

```mermaid
flowchart LR
    subgraph Actores
        direction TB
        SOL(["👤 Solicitante"])
        AGE(["🧑‍💻 Agente de soporte"])
        ADM(["🛡️ Administrador"])
    end

    subgraph Sistema["Sistema de Tickets"]
        direction TB
        CU1["Registrarse / Iniciar sesión"]
        CU2["Crear ticket"]
        CU3["Adjuntar evidencia<br/>(capturas, PDF, logs)"]
        CU4["Consultar sus propios tickets"]
        CU5["Comentar en el ticket"]
        CU6["Recibir notificación<br/>al pasar a RESUELTO"]

        CU7["Ver el catálogo completo de tickets"]
        CU8["Autoasignarse un ticket"]
        CU9["Cambiar estado del ticket"]
        CU10["Dejar notas internas<br/>(invisibles al solicitante)"]
        CU11["Consultar tablero de KPIs"]

        CU12["Gestionar usuarios y roles"]
        CU13["Gestionar categorías y SLA"]
        CU14["Asignar agente a un ticket"]
        CU15["Generar reportes PDF / Excel"]
        CU16["Reintentar notificaciones fallidas"]
        CU17["Auditar historial de cambios"]
    end

    SOL --> CU1
    SOL --> CU2
    SOL --> CU3
    SOL --> CU4
    SOL --> CU5
    SOL --> CU6

    AGE --> CU1
    AGE --> CU2
    AGE --> CU3
    AGE --> CU5
    AGE --> CU7
    AGE --> CU8
    AGE --> CU9
    AGE --> CU10
    AGE --> CU11
    AGE --> CU17

    ADM --> CU7
    ADM --> CU9
    ADM --> CU11
    ADM --> CU12
    ADM --> CU13
    ADM --> CU14
    ADM --> CU15
    ADM --> CU16
    ADM --> CU17
```

> **Lectura del diagrama.** Los casos de uso se agrupan por actor en tres bloques: el
> solicitante solo alcanza los seis primeros; el agente añade la operación del catálogo
> completo (ver, asignarse, cambiar estado, notas internas); el administrador es el único
> que llega a la configuración del sistema, la reportería y la gestión de la cola de
> notificaciones. Esto refleja la herencia de permisos
> (`ADMINISTRADOR ⊃ AGENTE ⊃ SOLICITANTE`), que el backend hace cumplir con el
> middleware de autorización — el frontend solo oculta los botones que no aplican.

---

### 3.2 Diagrama de arquitectura de componentes

```mermaid
flowchart TB
    subgraph Cliente["Capa de presentación — navegador"]
        direction TB
        UI["React 18 + Vite<br/>Tailwind CSS"]
        CTX["Context API<br/>AuthContext · AvisosContext"]
        APICLI["Cliente HTTP<br/>(reintento automático en 401)"]
        UI --> CTX
        UI --> APICLI
    end

    subgraph Servidor["Servidor (Render o equipo local)"]
        direction TB
        NGINX["Sitio estático<br/>(CDN de Render o Vite en local)"]

        subgraph Backend["Backend Node.js / Express"]
            direction TB
            ROUTES["Rutas<br/>(declaración de endpoints)"]
            MW["Middlewares<br/>auth · validación Zod · rate limit · error"]
            CTRL["Controladores<br/>(traducen HTTP ⇄ dominio)"]
            SVC["Servicios<br/>(reglas de negocio)"]
            REPO["Repositorios<br/>(único punto que habla SQL)"]
            ROUTES --> MW --> CTRL --> SVC --> REPO
        end

        subgraph Core["Núcleo transversal"]
            direction TB
            CONT["Contenedor de inyección<br/>(Composition Root)"]
            CFG["Configuración<br/>env · constantes · pool"]
            ERR["AppError · ApiResponse<br/>asyncHandler · logger"]
        end

        subgraph Adaptadores["Adaptadores de salida"]
            direction TB
            GEN["Generadores de reporte<br/>PDF (pdfkit) · Excel (exceljs)"]
            NOTI["Proveedores de notificación<br/>correo (nodemailer) · SMS"]
        end

        DB[("PostgreSQL 16<br/>8 tablas · 5 ENUM<br/>5 triggers · 2 vistas")]
        FILES[["Volumen de evidencias<br/>/app/uploads"]]
    end

    APICLI -->|"HTTP/JSON + JWT"| NGINX
    NGINX -->|"/api/v1/*"| ROUTES
    NGINX -->|"/*"| UI
    REPO -->|"SQL parametrizado"| DB
    SVC --> GEN
    SVC --> NOTI
    REPO --> FILES
    CONT -.->|"instancia y conecta"| CTRL
    CONT -.-> SVC
    CONT -.-> REPO
    CONT -.-> GEN
    CONT -.-> NOTI
    CFG -.-> Core
```

> **Lectura del diagrama.** El flujo de una petición desciende siempre en el mismo orden:
> `Rutas → Middlewares → Controladores → Servicios → Repositorios → PostgreSQL`. Ninguna
> capa se salta a la siguiente. El **Contenedor de inyección** (línea punteada) es el único
> punto del sistema donde se instancian objetos concretos: es lo que permite que los
> servicios dependan de *interfaces* y no de implementaciones, y que las pruebas unitarias
> inyecten dobles sin tocar una base de datos real.

---

### 3.3 Diagrama entidad-relación (ERD)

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
        varchar ruta_relativa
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

**Notas de integridad del modelo**

- `USUARIOS` participa **dos veces** en `TICKETS` (`solicitante_id` y `agente_id`): son dos
  relaciones distintas con la misma tabla, lo que exige alias explícitos en cada `JOIN`.
- `TICKETS.eliminado_en` implementa **borrado lógico**: nada se destruye, para no romper
  la trazabilidad histórica ni las estadísticas de periodos cerrados.
- Las claves foráneas usan `ON DELETE RESTRICT` hacia `USUARIOS` (no se puede borrar a
  quien tiene historial) y `ON DELETE CASCADE` desde `TICKETS` hacia sus hijos.
- Los **5 tipos ENUM** (`rol_usuario`, `estado_ticket`, `prioridad_ticket`,
  `canal_notificacion`, `estado_notificacion`) delegan la validación al motor, lo que
  hace imposible insertar un estado inexistente incluso desde `psql`.

**Objetos programables de la base de datos**

| Objeto | Tipo | Responsabilidad |
|---|---|---|
| `fn_generar_codigo_ticket` | Trigger `BEFORE INSERT` | Asigna el folio `TK-AAAA-000000` sin condiciones de carrera. |
| `fn_calcular_sla_ticket` | Trigger `BEFORE INSERT` | Fija `fecha_limite_sla` según `categorias.sla_horas`. |
| `fn_registrar_historial_ticket` | Trigger `AFTER INSERT/UPDATE` | Alimenta la bitácora inmutable. |
| `fn_set_actualizado_en` | Trigger `BEFORE UPDATE` | Mantiene `actualizado_en` en categorías y tickets. |
| `vista_desempeno_agentes` | Vista | KPIs por agente: carga, resoluciones, tiempo medio y cumplimiento de SLA. |
| `vista_resumen_tickets` | Vista | Conteos agregados por estado y prioridad para el tablero. |

---

## 4. Puesta en marcha local (sin Docker)

### Requisitos previos

| Herramienta | Versión | Cómo comprobarla |
|---|---|---|
| **Node.js** | 20 o superior (recomendado 22) | `node -v` |
| **PostgreSQL** | 14 o superior | `psql --version` |
| **Git** | cualquiera | `git --version` |

No se necesita Docker. PostgreSQL se instala como cualquier programa (en Windows, el
instalador de <https://www.postgresql.org/download/> incluye pgAdmin y la consola `psql`).

### Paso a paso

**1. Clonar el repositorio y entrar a la carpeta**

```bash
git clone <url-del-repositorio> sistema-tickets
cd sistema-tickets
```

> Si `cd` dice que la ruta no existe, casi siempre es porque contiene **espacios**
> (por ejemplo `C:\Mis Documentos\sistema-tickets`). Escríbela entre comillas:
> `cd "C:\Mis Documentos\sistema-tickets"`.

**2. Crear la base de datos y su usuario** (una sola vez). Abre `psql` como administrador
(`psql -U postgres`) o la pestaña *Query Tool* de pgAdmin y ejecuta:

```sql
CREATE USER tickets_user WITH PASSWORD 'tickets_pass';
CREATE DATABASE tickets_db OWNER tickets_user;
```

**3. Crear el archivo de variables de entorno del backend**

```bash
# Windows (PowerShell)
Copy-Item backend/.env.example backend/.env

# macOS / Linux
cp backend/.env.example backend/.env
```

Los valores por defecto ya coinciden con el paso 2. El archivo `.env` está en
`.gitignore`: nunca se sube a GitHub.

**4. Instalar las dependencias** (desde la raíz del repositorio)

```bash
npm run instalar
```

**5. Crear las tablas y cargar los datos de demostración**

```bash
npm run db:init     # crea el esquema si la base está vacía (seguro de repetir)
npm run db:seed     # usuarios de ejemplo y 12 tickets (seguro de repetir)
```

**6. Arrancar la aplicación** (dos terminales abiertas en la raíz del repositorio)

```bash
# Terminal 1 - API en http://localhost:4000
npm run dev:backend

# Terminal 2 - Interfaz en http://localhost:5173
npm run dev:frontend
```

Abre <http://localhost:5173> e inicia sesión con una de las cuentas de la
[sección 9](#9-credenciales-de-demostración). Para detener cada proceso: **Ctrl + C**
en su terminal.

> Los atajos `npm run ...` de la raíz solo llaman a los scripts de `backend/` y
> `frontend/`. Si prefieres, entra a cada carpeta y ejecuta `npm install` y `npm run dev`.

### Servicios disponibles

| Servicio | URL | Descripción |
|---|---|---|
| **Aplicación web** | http://localhost:5173 | Interfaz React (servidor de desarrollo de Vite). |
| **API REST** | http://localhost:4000/api/v1 | Punto de entrada del backend. |
| **Estado del servicio** | http://localhost:4000/api/v1/salud | Comprueba backend **y** conexión a la base de datos. |

En desarrollo, Vite reenvía las llamadas `/api` al backend, por lo que no hay problemas de CORS.

### Comandos útiles

```bash
npm test                 # pruebas automatizadas del backend (desde la raíz)
npm run db:seed          # volver a cargar los datos de demostración
npm --prefix backend run db:admin   # crear/restablecer el administrador por defecto

# Empezar de cero con la base de datos (BORRA todo): en psql como administrador
#   DROP DATABASE tickets_db;
#   CREATE DATABASE tickets_db OWNER tickets_user;
# y después:  npm run db:init && npm run db:seed
```

### Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL no está en ejecución. Inicia el servicio (en Windows: *Servicios* → `postgresql-x64-...` → Iniciar). |
| `password authentication failed for user "tickets_user"` | `DB_PASSWORD` de `backend/.env` no coincide con la contraseña del paso 2. |
| `permission denied to create extension` | Una sola vez, como administrador: `\c tickets_db` y luego `CREATE EXTENSION pgcrypto; CREATE EXTENSION unaccent;` |
| La interfaz abre pero todo falla o queda en blanco | El backend no está corriendo: revisa la terminal 1 y <http://localhost:4000/api/v1/vivo>. |
| `EADDRINUSE` (puerto 4000 o 5173 ocupado) | Otro programa usa ese puerto. Ciérralo o cambia `PORT` en `backend/.env`. |
| Respuestas `429` al probar mucho | Es el limitador de tasa. Detén el backend (Ctrl + C) y vuelve a iniciarlo: los contadores viven en memoria. |

---

## 5. Despliegue en Render

El repositorio incluye un [`render.yaml`](render.yaml) (Blueprint) que crea **tres recursos**:
una base PostgreSQL, el backend (Node, sin Docker) y el frontend (sitio estático). Render
se conecta a GitHub: **cada `git push` a la rama principal despliega solo**.

1. Sube el proyecto a GitHub.
2. En Render: **New + → Blueprint →** elige el repositorio **→ Apply**.
3. Espera a que terminen los tres recursos y revisa las dos URLs marcadas con `AJUSTAR`
   en `render.yaml` (`CORS_ORIGENES` y `VITE_API_URL`).

El paso a paso completo, el trabajo en equipo con GitHub y la solución de problemas están
en **[`docs/DESPLIEGUE-RENDER.md`](docs/DESPLIEGUE-RENDER.md)**.

> **Cómo se crean las tablas en la nube.** El plan gratuito de Render no tiene consola.
> Por eso el comando de inicio del backend es `npm run start:render`, que ejecuta
> `scripts/inicializar-bd.js` (crea el esquema solo si la base está vacía) y luego arranca el
> servidor. Nunca borra datos.

### Variables de entorno principales

| Variable | Aplica a | Nota |
|---|---|---|
| `NODE_ENV` | Backend | `production`: activa las validaciones estrictas de configuración. |
| `JWT_SECRETO` | Backend | Lo genera Render. El arranque **falla** si falta o contiene la palabra "desarrollo". |
| `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` | Backend | Las rellena Render desde la base creada en el Blueprint. |
| `DB_SSL` | Backend | `auto` (por defecto): sin TLS en la dirección interna de Render y con TLS en la externa. |
| `CORS_ORIGENES` | Backend | URL exacta del frontend. Lista separada por comas; nunca `*` en producción. |
| `VITE_API_URL` | Frontend | URL pública de la API + `/api/v1`. Se **incrusta en el bundle durante el build**: si cambia, hay que volver a desplegar el frontend. |
| `SEMBRAR_DATOS_DEMO` | Backend | `true`: en el primer arranque (sin usuarios) carga cuentas y tickets de ejemplo. |
| `CLOUDINARY_*` | Backend | Opcionales. Sin ellas, las evidencias se guardan en disco **y se pierden en cada despliegue**. |
| `BREVO_API_KEY` / `EMAIL_FROM` | Backend | Correo real vía la API HTTP de Brevo (funciona en el plan gratuito de Render). `EMAIL_FROM` debe ser un remitente verificado en Brevo. Sin ellas, los correos solo se escriben en el log (modo consola). |
| `SMTP_*` | Backend | Alternativa por SMTP, útil en local. **Render bloquea el SMTP en el plan gratuito.** Se ignora si hay `BREVO_API_KEY`. |

### Límites del plan gratuito de Render (conviene saberlos)

- El backend **se duerme tras 15 minutos sin visitas**; la primera petición después tarda cerca de un minuto.
- La base de datos gratuita es de 1 GB y **expira a los 30 días** de su creación (hay 14 días de gracia antes de borrarla).
- El disco del backend es **efímero**: lo subido a disco se pierde al desplegar o reiniciar (por eso existe Cloudinary).

---

## 6. Estructura del repositorio

```
sistema-tickets/
├── render.yaml                   Blueprint de Render (base + API + sitio estático)
├── package.json                  Atajos: npm run instalar · dev:backend · dev:frontend · db:init
│
├── database/
│   └── init/
│       ├── 01-schema.sql         Esquema completo: tipos, tablas, triggers, vistas
│       └── 02-seed.sql           Categorías base con sus SLA
│
├── backend/                      API REST (Node.js + Express)
│   ├── .env.example              Plantilla de variables (se copia a .env)
│   ├── src/
│   │   ├── config/               env · constantes de dominio · pool de PostgreSQL
│   │   ├── core/
│   │   │   ├── container.js      ← Único punto de instanciación (Composition Root)
│   │   │   ├── errors/           Jerarquía de AppError
│   │   │   └── http/             ApiResponse · asyncHandler
│   │   ├── middlewares/          auth · validación · rate limit · subida · errores
│   │   ├── modules/              Un directorio por dominio funcional
│   │   │   ├── auth/             *.routes · *.controller · *.service · *.repository · *.schema
│   │   │   ├── users/
│   │   │   ├── categories/
│   │   │   ├── tickets/
│   │   │   ├── comments/
│   │   │   ├── attachments/
│   │   │   ├── reports/          report.service + report.generators (PDF/Excel) + repository/controller/routes
│   │   │   └── notifications/    providers/email · providers/sms
│   │   ├── routes/index.js       Mapa completo de la API v1
│   │   └── utils/                logger · paginación
│   ├── scripts/                  inicializar-bd.js · seed.js · crear-admin.js · verificar-api.js
│   └── tests/
│       ├── unidad/               13 de lógica de negocio + 23 de manejo de errores
│       └── integracion/          11 pruebas de extremo a extremo con supertest
│
├── frontend/                     Interfaz (React + Vite + Tailwind)
│   ├── .env.example              Plantilla (VITE_API_URL)
│   └── src/
│       ├── api/                  cliente.js (reintento en 401) · servicios.js
│       ├── componentes/          Etiquetas · Estados · Modal · Paginación · Gráficas…
│       ├── context/              AuthContext · AvisosContext
│       ├── paginas/              11 pantallas de la aplicación
│       └── utilidades/           formato.js (mapas visuales y formateo)
│
├── postman/                      Colección + 2 entornos (local y nube)
├── k6/                           load-test.js (5 escenarios) · smoke-test.js
│                                 resumen-{tasa,mixto}.json
└── docs/
    ├── GUIA-DE-ARCHIVOS.md       Qué es y cómo se usa cada archivo + pendientes
    ├── GUIA-DE-PRUEBAS-Y-DEMO.md Guion de demo, pruebas y preguntas del profesor
    ├── RENDIMIENTO.md            Medición con k6, cuello de botella y escalado
    ├── DESPLIEGUE-RENDER.md      Guía de despliegue en Render (la vigente)
    ├── DESPLIEGUE-NUBE.md        Comparativa genérica de proveedores (referencia)
    ├── PREGUNTAS-PARA-EL-PROFESOR.md  Banco de preguntas para cerrar el alcance
    └── ESTRATEGIA-COMERCIAL-Y-DEFENSA.md   Material de sustentación
```

---

## 7. Referencia de la API

Todas las rutas cuelgan de `/api/v1`. Las que exigen sesión esperan la cabecera
`Authorization: Bearer <token>`.

### Autenticación — `/auth`

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `POST` | `/registro` | público | Crea una cuenta. **Siempre** con rol `SOLICITANTE`. |
| `POST` | `/iniciar-sesion` | público | Devuelve el par `tokenAcceso` + `tokenRefresco`. |
| `POST` | `/refrescar` | público | Rota el refresh token y emite un acceso nuevo. |
| `POST` | `/cerrar-sesion` | autenticado | Revoca el refresh token presentado. |
| `GET` | `/perfil` | autenticado | Perfil del usuario de la sesión. |
| `POST` | `/usuarios` | `ADMINISTRADOR` | Alta de agentes y administradores. |

### Tickets — `/tickets`

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/` | autenticado | Listado paginado con filtros (`estado`, `prioridad`, `categoria`, `agente`, `busqueda`, `desde`, `hasta`). El alcance se restringe por fila. |
| `POST` | `/` | autenticado | Crea un ticket. |
| `GET` | `/estadisticas` | autenticado | KPIs del tablero. |
| `GET` | `/:id` | autenticado | Detalle. Ajeno ⇒ **404**. |
| `PATCH` | `/:id` | autenticado | Actualiza campos descriptivos. |
| `PATCH` | `/:id/estado` | `AGENTE`/`ADMIN` | Cambia el estado. Transición inválida ⇒ **409**. |
| `PATCH` | `/:id/agente` | `AGENTE`/`ADMIN` | Asigna responsable. |
| `GET` | `/:id/historial` | autenticado | Bitácora de cambios. |
| `DELETE` | `/:id` | `ADMINISTRADOR` | Borrado lógico. |
| `GET`/`POST` | `/:id/comentarios` | autenticado | Conversación; `es_interno` solo visible a agentes. |
| `POST` | `/:id/adjuntos` | autenticado | Subida `multipart/form-data`, campo **`archivos`**. |
| `GET` | `/:id/adjuntos/:adjuntoId/descargar` | autenticado | Descarga de evidencia. |

### Reportes — `/reportes`

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/tickets?formato=pdf\|xlsx&desde=&hasta=&tipo=` | `AGENTE`/`ADMIN` | Descarga el reporte. Si no hay datos **no es un error**: responde `200` con un archivo válido (tablas vacías) y la cabecera `X-Reporte-Sin-Datos: true`, que el frontend usa para avisar sin bloquear la descarga. |
| `GET` | `/dashboard` | `AGENTE`/`ADMIN` | Serie de datos para las gráficas. |
| `POST` | `/limpiar` | `ADMINISTRADOR` | Purga reportes temporales antiguos. |

### Notificaciones — `/notificaciones`

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/ticket/:ticketId` | autenticado | Historial de envíos de un ticket. |
| `GET` | `/resumen` | `ADMINISTRADOR` | Métricas de entrega. |
| `POST` | `/reintentar` | `ADMINISTRADOR` | Reprocesa la cola de fallidos. |

### Códigos de estado que conviene conocer

| Código | Cuándo se devuelve |
|---|---|
| `400` | Validación de entrada fallida (Zod); incluye `errores` por campo. |
| `401` | Token ausente, expirado o inválido. |
| `403` | Rol insuficiente para la operación. |
| `404` | Recurso inexistente **o ajeno** (no se revela la existencia). |
| `409` | Transición de estado no permitida por la máquina de estados. |
| `413` | Archivo mayor al límite (`UPLOAD_MAX_MB`). Código `ARCHIVO_DEMASIADO_GRANDE`. |
| `422` | El archivo no supera la validación de contenido: tipo MIME no permitido, o **firma binaria que no corresponde** a un ejecutable renombrado. Código `ARCHIVO_INVALIDO`. |
| `429` | Límite de peticiones superado. |
| `500` | Bug interno. El mensaje al cliente es genérico; el detalle queda en el registro del servidor. |
| `503` | Una dependencia externa (PostgreSQL) no responde. Código `SERVICIO_NO_DISPONIBLE`. |

> **Por qué `413` y `422` en lugar de un `400` genérico.** La petición está bien
> formada en ambos casos: lo que falla es el archivo. Distinguir «demasiado
> grande» de «contenido inválido» permite que el cliente reaccione distinto
> (comprimir la imagen frente a rechazarla), en lugar de mostrar un error
> genérico. Se probó que un `.exe` renombrado a `.png` devuelve **422**.

> **Por qué `503` y no `500` cuando la base de datos está caída.** Son cosas
> distintas: un `500` significa «hay un bug en mi código»; un `503` significa
> «mi código está bien, pero una dependencia no responde y el fallo es
> temporal». Un balanceador de carga **puede reintentar** un `503`, pero trata
> un `500` como un defecto de la aplicación. Además, el monitoreo no se llena
> de falsos errores cada vez que se reinicia la base de datos por
> mantenimiento. Verificado deteniendo PostgreSQL:
> con el servicio detenido → `503` con
> `{"codigo":"SERVICIO_NO_DISPONIBLE"}`; al reiniciarlo, la API se recupera
> sola sin reiniciar el proceso.

### Cabeceras de seguridad

Las respuestas llevan **5 cabeceras de seguridad**, repartidas así:

| Cabecera | Quién la envía | Qué evita |
|---|---|---|
| `Content-Security-Policy` | Render (sitio estático, `render.yaml`) y helmet (API) | XSS: el navegador no ejecuta scripts de otro origen |
| `X-Content-Type-Options: nosniff` | ambos | Que el navegador «adivine» el tipo y ejecute un archivo |
| `X-Frame-Options: SAMEORIGIN` | ambos | Clickjacking (incrustar la app en otra web) |
| `Referrer-Policy` | ambos | Filtrar la URL de origen a terceros |
| `X-Permitted-Cross-Domain-Policies: none` | Render (sitio estático) | Cargar políticas crossdomain.xml antiguas |

Las del frontend se declaran en la sección `headers:` del servicio estático de
[`render.yaml`](render.yaml) (Render **no** lee el archivo `_headers` de Netlify). En
desarrollo local, Vite no las envía.

Comprobar que llegan en la nube:

```bash
curl -s -D - -o /dev/null https://sistema-tickets-web.onrender.com/ | grep -i "content-security"
```

**Dos decisiones que conviene poder explicar:**

1. **La CSP usa `script-src 'self'` sin `'unsafe-inline'`.** Es la directiva que
   de verdad protege, y es segura porque todos los `<script>` del `index.html`
   llevan `src` y la compilación de producción no usa `eval()`. En cambio
   `style-src` **sí** incluye `'unsafe-inline'`: el `index.html` tiene un
   `<style>` en línea y React aplica estilos con atributos `style="..."`.
   Renunciar a él obligaría a usar *hashes* o *nonces* en cada estilo dinámico.
   Es un compromiso consciente: inyectar CSS es mucho menos grave que inyectar
   JavaScript.

2. **`connect-src` incluye `https://*.onrender.com`.** En la nube el frontend y la API
   están en **orígenes distintos**; con `connect-src 'self'` el navegador bloquearía
   todas las llamadas a la API y la pantalla quedaría en blanco. Si se usa un dominio
   propio, hay que añadirlo en `render.yaml`.

## 8. Pruebas

### Pruebas automatizadas del backend

```bash
cd backend
npm test              # 47 pruebas: 13 de servicio + 23 de errores + 11 de integración
npm run test:coverage # las mismas con informe de cobertura
```

- **Unitarias** (`tests/unidad/`): ejercitan las reglas de negocio de `ticket.service`
  con colaboradores falsos inyectados. No tocan base de datos ni red.
  - `ticket.service.test.js` (13 pruebas): máquina de estados, permisos por rol, SLA.
  - `error.middleware.test.js` (23 pruebas): traducción central de errores —
    duplicados (`409`), UUID malformado (`400`), validación de Zod, y
    **`503` cuando PostgreSQL no responde**, sin necesidad de detener la
    base de datos (la función de normalización es pura).
- **Integración** (`tests/integracion/`): levantan la aplicación Express completa con
  `supertest` y verifican rutas, códigos de estado y forma de las respuestas.

Además de Jest, el repositorio incluye `backend/scripts/verificar-api.js`: un
verificador de **48 comprobaciones de extremo a extremo** que sí corre contra el
backend en ejecución (autenticación, seguridad por filas, inyección SQL, subida de
evidencias con verificación de firma binaria, reportes y notificaciones). Ver
[`docs/GUIA-DE-PRUEBAS-Y-DEMO.md`](docs/GUIA-DE-PRUEBAS-Y-DEMO.md).

### Colección de Postman

En `postman/` hay una colección con **9 carpetas y 53 peticiones**, todas con scripts de
prueba y captura automática de tokens e identificadores.

```bash
# Importar en Postman:
#   postman/Sistema-Tickets.postman_collection.json
#   postman/Sistema-Tickets-Local.postman_environment.json   (o ...-Nube...)

# O ejecutarla por consola, carpeta por carpeta, deteniéndose en el primer fallo:
cd postman && npm install && npm run ejecutar
```

Los detalles —incluidas las 11 pruebas de seguridad incluidas— están en
[`postman/README.md`](postman/README.md).

### Pruebas de carga con k6

Requiere tener [k6 instalado](https://grafana.com/docs/k6/latest/set-up/install-k6/) y el
backend en marcha (`npm run dev:backend`).

```bash
k6 run k6/smoke-test.js     # 10 pasos de validación funcional
k6 run k6/load-test.js      # 5 escenarios concurrentes sobre la creación de tickets
```

El limitador de tasa distorsiona la medición de capacidad. Para medirla, inicia el backend
con los límites desactivados (en `backend/.env`: `RATE_LIMIT_MAX=0`,
`LOGIN_RATE_LIMIT_MAX=0` y `RATE_LIMIT_COSTOSAS_MAX=0`) y vuelve a ponerlos al terminar.

`load-test.js` mide métricas de negocio propias (duración y tasa de éxito de la creación
de tickets, errores 5xx, respuestas 429) y declara umbrales que hacen **fallar** la prueba
si la latencia p95 o el porcentaje de error se degradan. Los detalles, y por qué las
respuestas `429` no deben contarse como fallo, están en [`k6/README.md`](k6/README.md).

**Informe de resultados:** [`k6/REPORTE.md`](k6/REPORTE.md) (versión imprimible en
[`k6/REPORTE.html`](k6/REPORTE.html)). Resumen: 6.421 peticiones, 3.615 tickets
creados, 0 errores 5xx y los 15 umbrales cumplidos.

---

## 9. Credenciales de demostración

Tras ejecutar `npm run db:seed` (o al arrancar en Render con `SEMBRAR_DATOS_DEMO=true`), quedan disponibles estas cuentas
(contraseña común **`Demo2026#Tickets`**):

| Correo | Rol | Uso sugerido en la demo |
|---|---|---|
| `admin@sistema-tickets.local` | ADMINISTRADOR | Reportes, gestión de usuarios y categorías. |
| `agente1@sistema-tickets.local` | AGENTE | Tomar un ticket, cambiar de estado, nota interna. |
| `agente2@sistema-tickets.local` | AGENTE | Comparar carga de trabajo entre agentes. |
| `usuario1@sistema-tickets.local` | SOLICITANTE | Crear un ticket y adjuntar evidencia. |
| `usuario2@sistema-tickets.local` | SOLICITANTE | Verificar que **no** puede ver tickets ajenos (404). |
| `usuario3@sistema-tickets.local` | SOLICITANTE | Tercer solicitante para probar el filtrado por fila. |

> Estas cuentas son **exclusivamente para demostración**. Nunca deben cargarse en un
> entorno productivo: la contraseña es pública y conocida. En Render, si el sitio queda
> accesible públicamente, pon `SEMBRAR_DATOS_DEMO=false` o cambia las contraseñas desde la aplicación.

---

## 10. Decisiones de arquitectura (SOLID, KISS, DRY)

### SOLID

- **Responsabilidad única.** Cada módulo tiene una y solo una razón para cambiar:
  `*.repository.js` cambia si cambia el SQL, `*.service.js` si cambia una regla de negocio,
  `*.controller.js` si cambia el contrato HTTP. Ninguna capa conoce a la de arriba.
- **Inversión de dependencias.** Los servicios reciben sus colaboradores por constructor
  (`constructor({ ticketRepository, notificationService })`) en lugar de importarlos
  directamente. El **contenedor** (`src/core/container.js`) es el único archivo que conoce
  las implementaciones concretas. Consecuencia práctica: las 13 pruebas unitarias corren
  sin base de datos, porque inyectan dobles que cumplen el mismo contrato.
- **Abierto/cerrado.** Añadir un formato de reporte nuevo (por ejemplo CSV) consiste en
  escribir una clase más que cumpla la interfaz del generador y registrarla en el contenedor:
  no se modifica ninguna rama condicional existente.
- **Segregación de interfaces.** Los repositorios exponen solo los métodos que sus servicios
  necesitan; no hay un "repositorio universal" con decenas de métodos genéricos.

### KISS

- Se usa **inyección de dependencias manual** en lugar de un contenedor de framework: son
  unas decenas de líneas legibles frente a una dependencia más que aprender y depurar.
- Los ENUM del dominio viven en **PostgreSQL**, no en tablas catálogo: menos `JOIN`, y la
  validación ocurre en el motor.
- Las gráficas del frontend son **SVG escritos a mano**: cero dependencias, cero kilobytes
  de más, control total del aspecto.

### DRY

- `src/config/constants.js` es la **única** declaración de roles, estados, prioridades y
  transiciones válidas. Ni los servicios ni el frontend repiten esos valores a mano.
- `SELECT_BASE` en `ticket.repository.js` centraliza la proyección con sus `JOIN`, de modo
  que listar y obtener por identificador devuelven exactamente la misma forma.
- `frontend/src/utilidades/formato.js` concentra los mapas visuales (color y etiqueta de
  cada estado, prioridad y rol) para que no haya dos pantallas que pinten el mismo estado
  con colores distintos.

---

## 11. Estrategia comercial y defensa ante cliente hostil

El guion de sustentación —presentación de dos minutos, los tres escenarios límite que un
cliente hostil intentaría explotar y cómo responderlos, más las técnicas para reconducir
una falla en vivo hacia una "funcionalidad planificada"— está en
**[`docs/ESTRATEGIA-COMERCIAL-Y-DEFENSA.md`](docs/ESTRATEGIA-COMERCIAL-Y-DEFENSA.md)**.

---

## Licencia

Proyecto académico de fin de curso. Distribuido con licencia **MIT**.
