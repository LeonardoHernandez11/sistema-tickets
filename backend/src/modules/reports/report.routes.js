'use strict';

/**
 * Rutas del modulo de reportes.
 *
 * Todas exigen autenticacion y rol AGENTE o ADMINISTRADOR (un solicitante
 * recibe 403). La purga de temporales es solo para ADMINISTRADOR.
 */

const { Router } = require('express');
const { limitadorOperacionesCostosas } = require('../../middlewares/rateLimit.middleware');
const { ROLES } = require('../../config/constants');

/**
 * @param {object} dependencias
 * @param {import('./report.controller')} dependencias.controlador
 * @param {{ autenticar: Function, autorizar: Function }} dependencias.autenticacion
 * @param {string[]} dependencias.rolesGestores
 * @param {string[]} [dependencias.rolesAdmin]
 */
function crearRutasReportes({
  controlador,
  autenticacion,
  rolesGestores,
  rolesAdmin = [ROLES.ADMINISTRADOR],
}) {
  const router = Router();

  router.use(autenticacion.autenticar);
  router.use(autenticacion.autorizar(...rolesGestores));

  /** Datos JSON para las graficas. */
  router.get('/dashboard', controlador.panel);

  /** Descarga PDF/Excel. Es una operacion costosa: lleva limite de tasa. */
  router.get('/tickets', limitadorOperacionesCostosas, controlador.descargar);

  /** Purga de reportes temporales (solo administrador). */
  router.post('/limpiar', autenticacion.autorizar(...rolesAdmin), controlador.limpiar);

  return router;
}

module.exports = crearRutasReportes;
