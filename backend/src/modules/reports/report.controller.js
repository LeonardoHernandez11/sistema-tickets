'use strict';

/**
 * Controlador de reportes. Capa delgada HTTP: traduce la peticion a una
 * llamada de servicio y la respuesta del servicio a cabeceras/archivo.
 */

const asyncHandler = require('../../core/http/asyncHandler');
const ApiResponse = require('../../core/http/ApiResponse');

class ReportController {
  /**
   * @param {import('./report.service')} servicioReportes
   */
  constructor(servicioReportes) {
    this.servicio = servicioReportes;
  }

  /** GET /reportes/dashboard -> JSON con los datos de las graficas. */
  panel = asyncHandler(async (peticion, respuesta) => {
    const datos = await this.servicio.obtenerDatosPanel(peticion.query);
    return ApiResponse.ok(respuesta, datos);
  });

  /**
   * GET /reportes/tickets -> descarga del archivo.
   *
   * Un reporte sin datos NO es un error: responde 200 con un archivo valido y
   * las cabeceras X-Reporte-Sin-Datos / X-Reporte-Aviso, que el frontend lee
   * para avisar sin bloquear la descarga.
   */
  descargar = asyncHandler(async (peticion, respuesta) => {
    const reporte = await this.servicio.generarReporteTickets(peticion.query, peticion.usuario);

    respuesta.setHeader('Content-Type', reporte.tipoContenido);
    respuesta.setHeader('Content-Disposition', `attachment; filename="${reporte.nombreArchivo}"`);
    respuesta.setHeader('X-Reporte-Sin-Datos', String(reporte.sinDatos));
    if (reporte.aviso) {
      respuesta.setHeader('X-Reporte-Aviso', encodeURIComponent(reporte.aviso));
    }
    // Contiene datos internos: nada de caches intermedias.
    respuesta.setHeader('Cache-Control', 'no-store');
    respuesta.setHeader('X-Content-Type-Options', 'nosniff');

    return new Promise((resolver, rechazar) => {
      respuesta.sendFile(reporte.nombreFisico, { root: reporte.directorio }, (error) => {
        // Si el cliente cerro la conexion a medias, ya no hay nada que responder.
        if (error && !respuesta.headersSent) return rechazar(error);
        return resolver();
      });
    });
  });

  /** POST /reportes/limpiar?horas=24 -> purga reportes temporales antiguos. */
  limpiar = asyncHandler(async (peticion, respuesta) => {
    const resultado = await this.servicio.limpiarReportesAntiguos(peticion.query.horas);
    return ApiResponse.ok(
      respuesta,
      resultado,
      `Se eliminaron ${resultado.eliminados} reporte(s) con mas de ${resultado.horas} hora(s).`
    );
  });
}

module.exports = ReportController;
