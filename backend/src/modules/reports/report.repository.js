'use strict';

/**
 * Repositorio de reportes.
 *
 * Responsabilidad unica: leer de la base de datos los agregados que alimentan
 * el panel de indicadores y los archivos PDF/Excel. Aqui vive TODO el SQL del
 * dominio "reportes"; el servicio nunca escribe una consulta.
 *
 * Seguridad: todas las consultas usan placeholders ($1, $2...). No hay ninguna
 * interpolacion de cadenas con datos del cliente.
 *
 * Division por cero: los promedios y porcentajes usan NULLIF en el
 * denominador. Un periodo sin tickets resueltos devuelve NULL (se presenta
 * como "sin datos"), nunca un error.
 *
 * Periodo: todas las consultas reciben `desde` y `hasta` como fechas
 * AAAA-MM-DD, ambas INCLUSIVAS. Por eso el limite superior es
 * `hasta + 1 dia` con "menor que".
 */

/** Condicion comun del periodo sobre la fecha de creacion del ticket. */
const PERIODO = (alias = 't') =>
  `${alias}.eliminado_en IS NULL
      AND ${alias}.creado_en >= $1::date
      AND ${alias}.creado_en <  ($2::date + 1)`;

const ESTADOS_PENDIENTES = "('NUEVO', 'ABIERTO', 'EN_PROGRESO', 'EN_ESPERA')";
const ESTADOS_RESUELTOS = "('RESUELTO', 'CERRADO')";

class ReportRepository {
  /**
   * @param {{ consultar: Function }} db
   */
  constructor(db) {
    this.db = db;
  }

  /**
   * Indicadores globales del periodo.
   *
   * Las definiciones de "pendientes", "resueltos" y "vencidos" son las mismas
   * que usa el dashboard de tickets (ticket.service / ticket.repository), para
   * que una cifra no cambie segun la pantalla donde se mire.
   */
  async indicadores({ desde, hasta }) {
    const { rows } = await this.db.consultar(
      `SELECT COUNT(*)::INTEGER AS total_tickets,
              COUNT(*) FILTER (WHERE t.estado IN ${ESTADOS_RESUELTOS})::INTEGER  AS resueltos,
              COUNT(*) FILTER (WHERE t.estado IN ${ESTADOS_PENDIENTES})::INTEGER AS pendientes,
              COUNT(*) FILTER (WHERE t.fecha_limite_sla IS NOT NULL
                                 AND t.fecha_resolucion IS NULL
                                 AND t.fecha_limite_sla < NOW())::INTEGER        AS vencidos,
              ROUND(
                (AVG(EXTRACT(EPOCH FROM (t.fecha_resolucion - t.creado_en)) / 3600.0))::NUMERIC,
                2
              )                                                                  AS promedio_horas_resolucion,
              ROUND(
                100.0 * COUNT(*) FILTER (WHERE t.fecha_resolucion IS NOT NULL
                                           AND t.fecha_resolucion <= t.fecha_limite_sla)
                / NULLIF(COUNT(*) FILTER (WHERE t.fecha_resolucion IS NOT NULL), 0),
                2
              )                                                                  AS porcentaje_cumplimiento_sla
         FROM tickets t
        WHERE ${PERIODO()}`,
      [desde, hasta]
    );
    return rows[0];
  }

  /** Cantidad de tickets por estado (solo estados con al menos un ticket). */
  async porEstado({ desde, hasta }) {
    const { rows } = await this.db.consultar(
      `SELECT t.estado, COUNT(*)::INTEGER AS total
         FROM tickets t
        WHERE ${PERIODO()}
        GROUP BY t.estado
        ORDER BY t.estado`,
      [desde, hasta]
    );
    return rows;
  }

  /** Cantidad de tickets por categoria y prioridad. */
  async porCategoria({ desde, hasta }) {
    const { rows } = await this.db.consultar(
      `SELECT COALESCE(c.nombre, 'Sin categoria') AS categoria,
              t.prioridad,
              COUNT(*)::INTEGER                   AS total
         FROM tickets t
         LEFT JOIN categorias c ON c.id = t.categoria_id
        WHERE ${PERIODO()}
        GROUP BY COALESCE(c.nombre, 'Sin categoria'), t.prioridad
        ORDER BY categoria, t.prioridad`,
      [desde, hasta]
    );
    return rows;
  }

  /**
   * Desempeno por agente dentro del periodo.
   *
   * Equivale a la vista `vista_desempeno_agentes`, pero acotada al periodo
   * (la vista no recibe parametros). El filtro del periodo va en el ON del
   * LEFT JOIN, no en el WHERE: asi un agente sin tickets en el periodo sigue
   * apareciendo con ceros en lugar de desaparecer del reporte.
   *
   * Los agentes desactivados solo aparecen si tuvieron tickets en el periodo.
   */
  async desempenoAgentes({ desde, hasta }) {
    const { rows } = await this.db.consultar(
      `SELECT u.id                                                       AS agente_id,
              u.nombre_completo                                          AS agente,
              u.correo                                                   AS correo_agente,
              COUNT(t.id)::INTEGER                                       AS total_asignados,
              COUNT(t.id) FILTER (WHERE t.estado = 'RESUELTO')::INTEGER  AS total_resueltos,
              COUNT(t.id) FILTER (WHERE t.estado = 'CERRADO')::INTEGER   AS total_cerrados,
              COUNT(t.id) FILTER (WHERE t.estado IN ${ESTADOS_PENDIENTES})::INTEGER
                                                                         AS total_pendientes,
              ROUND(
                (AVG(EXTRACT(EPOCH FROM (t.fecha_resolucion - t.creado_en)) / 3600.0))::NUMERIC,
                2
              )                                                          AS promedio_horas_resolucion,
              ROUND(
                100.0 * COUNT(t.id) FILTER (WHERE t.fecha_resolucion IS NOT NULL
                                              AND t.fecha_resolucion <= t.fecha_limite_sla)
                / NULLIF(COUNT(t.id) FILTER (WHERE t.fecha_resolucion IS NOT NULL), 0),
                2
              )                                                          AS porcentaje_cumplimiento_sla
         FROM usuarios u
         LEFT JOIN tickets t
                ON t.agente_id = u.id
               AND ${PERIODO()}
        WHERE u.rol IN ('AGENTE', 'ADMINISTRADOR')
        GROUP BY u.id, u.nombre_completo, u.correo
       HAVING u.activo = TRUE OR COUNT(t.id) > 0
        ORDER BY total_asignados DESC, u.nombre_completo`,
      [desde, hasta]
    );
    return rows;
  }

  /**
   * Serie diaria de tickets creados y resueltos. Devuelve UN punto por cada
   * dia del rango, incluidos los dias sin actividad (con ceros), para que la
   * grafica no "salte" de fecha.
   */
  async serieTemporal({ desde, hasta }) {
    const { rows } = await this.db.consultar(
      `WITH dias AS (
         SELECT ($1::date + n)::date AS fecha
           FROM generate_series(0, ($2::date - $1::date)) AS n
       ),
       creados AS (
         SELECT t.creado_en::date AS fecha, COUNT(*)::INTEGER AS total
           FROM tickets t
          WHERE ${PERIODO()}
          GROUP BY t.creado_en::date
       ),
       resueltos AS (
         SELECT t.fecha_resolucion::date AS fecha, COUNT(*)::INTEGER AS total
           FROM tickets t
          WHERE t.eliminado_en IS NULL
            AND t.fecha_resolucion >= $1::date
            AND t.fecha_resolucion <  ($2::date + 1)
          GROUP BY t.fecha_resolucion::date
       )
       SELECT TO_CHAR(d.fecha, 'YYYY-MM-DD')  AS fecha,
              COALESCE(c.total, 0)            AS creados,
              COALESCE(r.total, 0)            AS resueltos
         FROM dias d
         LEFT JOIN creados   c ON c.fecha = d.fecha
         LEFT JOIN resueltos r ON r.fecha = d.fecha
        ORDER BY d.fecha`,
      [desde, hasta]
    );
    return rows;
  }

  /** Solicitantes con mas tickets en el periodo. */
  async topSolicitantes({ desde, hasta, limite = 5 }) {
    const { rows } = await this.db.consultar(
      `SELECT s.nombre_completo AS solicitante,
              s.correo,
              s.departamento,
              COUNT(*)::INTEGER AS total_tickets
         FROM tickets t
        INNER JOIN usuarios s ON s.id = t.solicitante_id
        WHERE ${PERIODO()}
        GROUP BY s.id, s.nombre_completo, s.correo, s.departamento
        ORDER BY total_tickets DESC, s.nombre_completo
        LIMIT $3`,
      [desde, hasta, limite]
    );
    return rows;
  }

  /**
   * Detalle de tickets del periodo, del mas reciente al mas antiguo.
   * `limite` protege la memoria del servidor ante rangos enormes.
   */
  async detalleTickets({ desde, hasta, limite }) {
    const { rows } = await this.db.consultar(
      `SELECT t.codigo,
              t.titulo,
              COALESCE(c.nombre, 'Sin categoria') AS categoria,
              t.prioridad,
              t.estado,
              s.nombre_completo                   AS solicitante,
              a.nombre_completo                   AS agente,
              t.creado_en,
              t.fecha_limite_sla,
              t.fecha_resolucion
         FROM tickets t
         LEFT JOIN categorias c ON c.id = t.categoria_id
        INNER JOIN usuarios   s ON s.id = t.solicitante_id
         LEFT JOIN usuarios   a ON a.id = t.agente_id
        WHERE ${PERIODO()}
        ORDER BY t.creado_en DESC, t.codigo DESC
        LIMIT $3`,
      [desde, hasta, limite]
    );
    return rows;
  }
}

module.exports = ReportRepository;
