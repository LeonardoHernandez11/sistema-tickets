'use strict';

/**
 * Servicio de reportes.
 *
 * Reglas que viven aqui (y no en el controlador, para poder probarlas sin
 * levantar HTTP ni base de datos):
 *
 *  - Validacion de formato, tipo y rango de fechas (400 con mensaje claro).
 *  - Ausencia de datos NO es un error: un periodo sin tickets produce un
 *    archivo valido con las tablas vacias y la marca `sinDatos`.
 *  - Los porcentajes y promedios se protegen contra division por cero.
 *  - Los archivos se escriben en una carpeta temporal y se purgan con
 *    `limpiarReportesAntiguos`.
 *
 * El servicio arma un MODELO DE DOCUMENTO neutral y lo entrega a un
 * generador (Strategy). No conoce pdfkit ni exceljs.
 */

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const AppError = require('../../core/errors/AppError');
const config = require('../../config/env');
const logger = require('../../utils/logger');
const { ESTADOS_TICKET, PRIORIDADES } = require('../../config/constants');
const {
  PdfReportGenerator,
  ExcelReportGenerator,
  asegurarCarpeta,
} = require('./report.generators');

// ---------------------------------------------------------------------
// Constantes de dominio del modulo
// ---------------------------------------------------------------------

const TIPOS_REPORTE = Object.freeze({
  gestion: 'Reporte de gestión general',
  agentes: 'Desempeño por agente',
  detalle: 'Detalle de tickets',
});

const DIAS_POR_DEFECTO = 30;
const DIAS_MAXIMOS = 365;

/** Tope de filas del reporte de detalle: protege la memoria con rangos enormes. */
const LIMITE_DETALLE = 5000;
const LIMITE_TOP_SOLICITANTES = 5;

const HORAS_PURGA_POR_DEFECTO = 24;
const EXTENSIONES_PURGABLES = Object.freeze(['.pdf', '.xlsx']);

const AVISO_SIN_DATOS =
  'No existen tickets en el periodo seleccionado. El archivo se descargo con las tablas vacias.';

const ETIQUETAS_ESTADO = Object.freeze({
  NUEVO: 'Nuevo',
  ABIERTO: 'Abierto',
  EN_PROGRESO: 'En progreso',
  EN_ESPERA: 'En espera',
  RESUELTO: 'Resuelto',
  CERRADO: 'Cerrado',
  CANCELADO: 'Cancelado',
});

const ETIQUETAS_PRIORIDAD = Object.freeze({
  CRITICA: 'Crítica',
  ALTA: 'Alta',
  MEDIA: 'Media',
  BAJA: 'Baja',
});

/** Orden de presentacion: de la mas urgente a la menos urgente. */
const ORDEN_PRIORIDADES = Object.freeze(['CRITICA', 'ALTA', 'MEDIA', 'BAJA']);

// ---------------------------------------------------------------------
// Utilidades de fecha (funciones puras)
// ---------------------------------------------------------------------

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** ¿El texto es una fecha de calendario real AAAA-MM-DD? (rechaza 2026-02-30) */
function esFechaValida(texto) {
  if (typeof texto !== 'string' || !PATRON_FECHA.test(texto)) return false;
  const [anio, mes, dia] = texto.split('-').map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia
  );
}

/** Fecha local del servidor como AAAA-MM-DD. */
function aFechaISO(fecha) {
  const dos = (numero) => String(numero).padStart(2, '0');
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;
}

/** Suma (o resta) dias a una fecha AAAA-MM-DD sin errores por horario de verano. */
function sumarDias(fechaISO, dias) {
  const [anio, mes, dia] = fechaISO.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

/** AAAA-MM-DD HH:mm en la hora local del servidor; null si no hay valor. */
function formatearFechaHora(valor) {
  if (valor === null || valor === undefined) return null;
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return String(valor);
  const dos = (numero) => String(numero).padStart(2, '0');
  return (
    `${dos(fecha.getDate())}/${dos(fecha.getMonth() + 1)}/${fecha.getFullYear()} ` +
    `${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`
  );
}

// ---------------------------------------------------------------------
// Utilidades de calculo (funciones puras)
// ---------------------------------------------------------------------

/** Porcentaje con un decimal; null (no 0, ni NaN) si el total es cero. */
function porcentaje(parte, total) {
  const denominador = Number(total);
  if (!Number.isFinite(denominador) || denominador <= 0) return null;
  return Number(((Number(parte) / denominador) * 100).toFixed(1));
}

/** Garantiza la forma de los indicadores aunque la consulta no devuelva fila. */
function normalizarIndicadores(fila) {
  return {
    total_tickets: 0,
    resueltos: 0,
    pendientes: 0,
    vencidos: 0,
    promedio_horas_resolucion: null,
    porcentaje_cumplimiento_sla: null,
    ...(fila || {}),
  };
}

/** Suma por prioridad a partir de las filas categoria/prioridad. */
function agruparPorPrioridad(filasCategoria) {
  const acumulado = new Map();
  filasCategoria.forEach((fila) => {
    acumulado.set(fila.prioridad, (acumulado.get(fila.prioridad) || 0) + Number(fila.total));
  });

  return ORDEN_PRIORIDADES.filter((prioridad) => acumulado.has(prioridad)).map((prioridad) => ({
    prioridad,
    total: acumulado.get(prioridad),
  }));
}

/** Matriz categoria x prioridad con totales, de mayor a menor volumen. */
function matrizCategorias(filasCategoria) {
  const mapa = new Map();

  filasCategoria.forEach((fila) => {
    const actual = mapa.get(fila.categoria) || {
      categoria: fila.categoria,
      CRITICA: 0,
      ALTA: 0,
      MEDIA: 0,
      BAJA: 0,
      total: 0,
    };
    const cantidad = Number(fila.total);
    actual[fila.prioridad] = (actual[fila.prioridad] || 0) + cantidad;
    actual.total += cantidad;
    mapa.set(fila.categoria, actual);
  });

  return Array.from(mapa.values()).sort(
    (a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, 'es')
  );
}

/** Estado del cumplimiento del SLA de un ticket para el reporte de detalle. */
function estadoSla(fila, ahora) {
  if (!fila.fecha_limite_sla) return 'Sin SLA';

  const limite = new Date(fila.fecha_limite_sla).getTime();

  if (fila.fecha_resolucion) {
    return new Date(fila.fecha_resolucion).getTime() <= limite ? 'Cumplido' : 'Incumplido';
  }
  return limite < ahora.getTime() ? 'Vencido' : 'En plazo';
}

// ---------------------------------------------------------------------
// Servicio
// ---------------------------------------------------------------------

class ReportService {
  /**
   * @param {object} dependencias
   * @param {import('./report.repository')} dependencias.repositorioReportes
   * @param {Record<string, object>} [dependencias.generadores] Estrategias por
   *   formato. Por defecto PDF y Excel; las pruebas inyectan dobles.
   * @param {string} [dependencias.directorioReportes] Carpeta temporal.
   * @param {() => Date} [dependencias.ahora] Reloj (inyectable en pruebas).
   */
  constructor({
    repositorioReportes,
    generadores = null,
    directorioReportes = config.archivos.directorioReportes,
    ahora = () => new Date(),
  }) {
    this.repositorio = repositorioReportes;
    this.directorioReportes = directorioReportes;
    this.ahora = ahora;
    this.generadores = generadores || {
      pdf: new PdfReportGenerator(),
      xlsx: new ExcelReportGenerator(),
    };
  }

  // -------------------------------------------------------------------
  // Datos del panel (JSON)
  // -------------------------------------------------------------------

  /**
   * Datos para las graficas y tablas de la pantalla de reportes.
   * @param {object} consulta Query string: desde, hasta, dias.
   */
  async obtenerDatosPanel(consulta = {}) {
    const dias = this.#resolverDias(consulta.dias);
    const periodo = this.#resolverPeriodo(consulta, dias);

    // La tendencia cubre `dias` dias terminando en la fecha final elegida.
    const ventanaTendencia = { desde: sumarDias(periodo.hasta, -(dias - 1)), hasta: periodo.hasta };

    const [indicadores, porEstado, porCategoria, porAgente, serieTemporal, topSolicitantes] =
      await Promise.all([
        this.repositorio.indicadores(periodo),
        this.repositorio.porEstado(periodo),
        this.repositorio.porCategoria(periodo),
        this.repositorio.desempenoAgentes(periodo),
        this.repositorio.serieTemporal(ventanaTendencia),
        this.repositorio.topSolicitantes({ ...periodo, limite: LIMITE_TOP_SOLICITANTES }),
      ]);

    return {
      periodo: { ...periodo, dias },
      indicadores: normalizarIndicadores(indicadores),
      porEstado,
      porPrioridad: agruparPorPrioridad(porCategoria),
      porCategoria,
      porAgente,
      serieTemporal,
      topSolicitantes,
      generadoEn: this.ahora().toISOString(),
    };
  }

  // -------------------------------------------------------------------
  // Archivo descargable (PDF / Excel)
  // -------------------------------------------------------------------

  /**
   * Genera el reporte en disco y devuelve lo necesario para enviarlo.
   *
   * @param {object} consulta Query string: formato, tipo, desde, hasta.
   * @param {{ nombreCompleto?: string }|null} usuario Quien lo solicita.
   * @returns {Promise<{
   *   rutaArchivo: string, directorio: string, nombreFisico: string,
   *   nombreArchivo: string, tipoContenido: string,
   *   sinDatos: boolean, aviso: string|null
   * }>}
   */
  async generarReporteTickets(consulta = {}, usuario = null) {
    // Se valida TODO antes de tocar la base de datos o el disco.
    const generador = this.#resolverGenerador(consulta.formato);
    const tipo = this.#resolverTipo(consulta.tipo);
    const periodo = this.#resolverPeriodo(consulta, DIAS_POR_DEFECTO);

    const datos = await this.#reunirDatos(tipo, periodo);
    const sinDatos = Number(datos.indicadores.total_tickets) === 0;

    const modelo = this.#construirModelo({ tipo, periodo, datos, sinDatos, usuario });

    await asegurarCarpeta(this.directorioReportes);
    const nombreFisico = `${randomUUID()}.${generador.extension}`;
    const rutaArchivo = path.join(this.directorioReportes, nombreFisico);

    await generador.generar(modelo, rutaArchivo);

    return {
      rutaArchivo,
      directorio: this.directorioReportes,
      nombreFisico,
      nombreArchivo: `reporte-${tipo}-${periodo.desde}_${periodo.hasta}.${generador.extension}`,
      tipoContenido: generador.tipoContenido,
      sinDatos,
      aviso: sinDatos ? AVISO_SIN_DATOS : null,
    };
  }

  // -------------------------------------------------------------------
  // Mantenimiento
  // -------------------------------------------------------------------

  /**
   * Elimina los reportes temporales con mas de `horas` horas de antiguedad.
   * Solo toca archivos .pdf/.xlsx: nunca borra algo que no haya generado este
   * modulo (por ejemplo un .gitkeep).
   *
   * @param {number|string} [horas=24]
   * @returns {Promise<{ eliminados: number, conservados: number, horas: number }>}
   */
  async limpiarReportesAntiguos(horas = HORAS_PURGA_POR_DEFECTO) {
    const horasValidas = this.#resolverHoras(horas);

    let nombres;
    try {
      nombres = await fs.promises.readdir(this.directorioReportes);
    } catch (error) {
      // Carpeta inexistente = no hay nada que limpiar.
      if (error.code === 'ENOENT') return { eliminados: 0, conservados: 0, horas: horasValidas };
      throw error;
    }

    const corte = this.ahora().getTime() - horasValidas * 3600 * 1000;
    let eliminados = 0;
    let conservados = 0;

    for (const nombre of nombres) {
      if (!EXTENSIONES_PURGABLES.includes(path.extname(nombre).toLowerCase())) continue;

      const ruta = path.join(this.directorioReportes, nombre);
      try {
        const estado = await fs.promises.stat(ruta);
        if (!estado.isFile()) continue;

        if (estado.mtimeMs <= corte) {
          await fs.promises.unlink(ruta);
          eliminados += 1;
        } else {
          conservados += 1;
        }
      } catch (error) {
        // Otro proceso pudo borrarlo entre el listado y el stat: no es un fallo.
        if (error.code !== 'ENOENT') {
          logger.advertencia('No se pudo evaluar un reporte temporal', {
            archivo: nombre,
            error: error.message,
          });
        }
      }
    }

    if (eliminados > 0) {
      logger.info('Reportes temporales eliminados', { eliminados, conservados, horas: horasValidas });
    }
    return { eliminados, conservados, horas: horasValidas };
  }

  // -------------------------------------------------------------------
  // Validacion de parametros
  // -------------------------------------------------------------------

  #resolverGenerador(valor) {
    const disponibles = Object.keys(this.generadores);
    const formato = valor === undefined || valor === '' ? 'pdf' : valor;

    const generador =
      typeof formato === 'string' ? this.generadores[formato.toLowerCase()] : undefined;

    if (!generador) {
      throw AppError.solicitudInvalida(
        `El formato '${String(formato).slice(0, 20)}' no esta disponible. ` +
          `Formatos disponibles: ${disponibles.join(', ')}.`
      );
    }
    return generador;
  }

  #resolverTipo(valor) {
    const tipo = valor === undefined || valor === '' ? 'gestion' : valor;

    if (typeof tipo !== 'string' || !Object.prototype.hasOwnProperty.call(TIPOS_REPORTE, tipo)) {
      throw AppError.solicitudInvalida(
        `El tipo de reporte '${String(tipo).slice(0, 20)}' no esta disponible. ` +
          `Tipos disponibles: ${Object.keys(TIPOS_REPORTE).join(', ')}.`
      );
    }
    return tipo;
  }

  #resolverDias(valor) {
    if (valor === undefined || valor === '') return DIAS_POR_DEFECTO;

    const texto = String(valor);
    const dias = /^\d{1,3}$/.test(texto) ? parseInt(texto, 10) : NaN;

    if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAXIMOS) {
      throw AppError.solicitudInvalida(
        `La ventana de tendencia (dias) debe ser un numero entero entre 1 y ${DIAS_MAXIMOS}.`
      );
    }
    return dias;
  }

  #resolverHoras(valor) {
    if (valor === undefined || valor === '') return HORAS_PURGA_POR_DEFECTO;

    const texto = String(valor);
    const horas = /^\d{1,5}$/.test(texto) ? parseInt(texto, 10) : NaN;

    if (!Number.isInteger(horas)) {
      throw AppError.solicitudInvalida('Las horas de antiguedad deben ser un numero entero positivo.');
    }
    return horas;
  }

  /**
   * Normaliza el periodo. Sin fechas, usa los ultimos `diasPorDefecto` dias
   * terminando hoy. `desde` y `hasta` son inclusivas.
   */
  #resolverPeriodo(consulta, diasPorDefecto) {
    const leer = (valor, nombre) => {
      if (valor === undefined || valor === '') return null;
      if (!esFechaValida(valor)) {
        throw AppError.solicitudInvalida(
          `La fecha ${nombre} no es valida. Use el formato AAAA-MM-DD con una fecha real.`
        );
      }
      return valor;
    };

    const hasta = leer(consulta.hasta, 'final') || aFechaISO(this.ahora());
    const desde = leer(consulta.desde, 'inicial') || sumarDias(hasta, -(diasPorDefecto - 1));

    // Comparacion de texto valida porque el formato AAAA-MM-DD ordena igual
    // que el calendario.
    if (desde > hasta) {
      throw AppError.solicitudInvalida('La fecha inicial no puede ser posterior a la fecha final.');
    }
    return { desde, hasta };
  }

  // -------------------------------------------------------------------
  // Armado del documento
  // -------------------------------------------------------------------

  /** Consulta solo lo que el tipo de reporte necesita. */
  async #reunirDatos(tipo, periodo) {
    const indicadores = normalizarIndicadores(await this.repositorio.indicadores(periodo));

    if (tipo === 'agentes') {
      return { indicadores, porAgente: await this.repositorio.desempenoAgentes(periodo) };
    }

    if (tipo === 'detalle') {
      // Se pide una fila de mas para saber si el listado quedo truncado.
      const filas = await this.repositorio.detalleTickets({ ...periodo, limite: LIMITE_DETALLE + 1 });
      return {
        indicadores,
        detalle: filas.slice(0, LIMITE_DETALLE),
        detalleTruncado: filas.length > LIMITE_DETALLE,
      };
    }

    const [porEstado, porCategoria] = await Promise.all([
      this.repositorio.porEstado(periodo),
      this.repositorio.porCategoria(periodo),
    ]);
    return { indicadores, porEstado, porCategoria };
  }

  #construirModelo({ tipo, periodo, datos, sinDatos, usuario }) {
    const ahora = this.ahora();

    const secciones = [this.#seccionIndicadores(datos.indicadores)];

    if (tipo === 'gestion') {
      secciones.push(
        this.#seccionEstados(datos.porEstado),
        this.#seccionCategorias(datos.porCategoria)
      );
    } else if (tipo === 'agentes') {
      secciones.push(this.#seccionAgentes(datos.porAgente));
    } else {
      secciones.push(this.#seccionDetalle(datos.detalle, datos.detalleTruncado, ahora));
    }

    return {
      titulo: TIPOS_REPORTE[tipo],
      subtitulo: `Periodo: ${periodo.desde} a ${periodo.hasta}`,
      generadoEn: formatearFechaHora(ahora),
      generadoPor: usuario?.nombreCompleto || 'Sistema',
      aviso: sinDatos ? AVISO_SIN_DATOS : null,
      orientacion: tipo === 'detalle' ? 'horizontal' : 'vertical',
      secciones,
    };
  }

  #seccionIndicadores(indicadores) {
    const sinDatos = 'Sin datos';
    const total = Number(indicadores.total_tickets);

    return {
      titulo: 'Indicadores clave',
      columnas: [
        { clave: 'indicador', titulo: 'Indicador', ancho: 44 },
        { clave: 'valor', titulo: 'Valor', ancho: 18, alinear: 'right' },
      ],
      filas: [
        { indicador: 'Total de tickets', valor: total },
        { indicador: 'Resueltos / cerrados', valor: Number(indicadores.resueltos) },
        { indicador: 'Pendientes', valor: Number(indicadores.pendientes) },
        { indicador: 'SLA vencido', valor: Number(indicadores.vencidos) },
        {
          indicador: 'Tiempo promedio de resolución (horas)',
          valor: indicadores.promedio_horas_resolucion ?? sinDatos,
        },
        {
          indicador: 'Cumplimiento de SLA (%)',
          valor: indicadores.porcentaje_cumplimiento_sla ?? sinDatos,
        },
        {
          indicador: 'Tasa de resolución (%)',
          valor: porcentaje(indicadores.resueltos, total) ?? sinDatos,
        },
      ],
    };
  }

  #seccionEstados(porEstado) {
    const total = porEstado.reduce((suma, fila) => suma + Number(fila.total), 0);
    const orden = Object.values(ESTADOS_TICKET);

    const filas = [...porEstado]
      .sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado))
      .map((fila) => ({
        estado: ETIQUETAS_ESTADO[fila.estado] || fila.estado,
        total: Number(fila.total),
        porcentaje: porcentaje(fila.total, total),
      }));

    return {
      titulo: 'Distribución por estado',
      columnas: [
        { clave: 'estado', titulo: 'Estado', ancho: 30 },
        { clave: 'total', titulo: 'Tickets', ancho: 12, alinear: 'right' },
        { clave: 'porcentaje', titulo: '% del total', ancho: 14, alinear: 'right' },
      ],
      filas,
    };
  }

  #seccionCategorias(porCategoria) {
    return {
      titulo: 'Volumen por categoría y prioridad',
      columnas: [
        { clave: 'categoria', titulo: 'Categoría', ancho: 28 },
        ...PRIORIDADES_EN_ORDEN().map((prioridad) => ({
          clave: prioridad,
          titulo: ETIQUETAS_PRIORIDAD[prioridad],
          ancho: 10,
          alinear: 'right',
        })),
        { clave: 'total', titulo: 'Total', ancho: 10, alinear: 'right' },
      ],
      filas: matrizCategorias(porCategoria),
    };
  }

  #seccionAgentes(porAgente) {
    return {
      titulo: 'Desempeño por agente',
      columnas: [
        { clave: 'agente', titulo: 'Agente', ancho: 22 },
        { clave: 'correo', titulo: 'Correo', ancho: 28 },
        { clave: 'asignados', titulo: 'Asignados', ancho: 10, alinear: 'right' },
        { clave: 'resueltos', titulo: 'Resueltos', ancho: 10, alinear: 'right' },
        { clave: 'cerrados', titulo: 'Cerrados', ancho: 10, alinear: 'right' },
        { clave: 'pendientes', titulo: 'Pendientes', ancho: 11, alinear: 'right' },
        { clave: 'horas', titulo: 'Hrs. promedio', ancho: 11, alinear: 'right' },
        { clave: 'sla', titulo: 'SLA (%)', ancho: 10, alinear: 'right' },
      ],
      filas: porAgente.map((fila) => ({
        agente: fila.agente,
        correo: fila.correo_agente,
        asignados: Number(fila.total_asignados),
        resueltos: Number(fila.total_resueltos),
        cerrados: Number(fila.total_cerrados),
        pendientes: Number(fila.total_pendientes),
        horas: fila.promedio_horas_resolucion ?? null,
        sla: fila.porcentaje_cumplimiento_sla ?? null,
      })),
    };
  }

  #seccionDetalle(detalle, truncado, ahora) {
    return {
      titulo: 'Detalle de tickets',
      nota: truncado
        ? `Se muestran los ${LIMITE_DETALLE} tickets más recientes del periodo. Acote el rango de fechas para ver el resto.`
        : null,
      columnas: [
        { clave: 'codigo', titulo: 'Folio', ancho: 19 },
        { clave: 'titulo', titulo: 'Título', ancho: 30 },
        { clave: 'categoria', titulo: 'Categoría', ancho: 16 },
        { clave: 'prioridad', titulo: 'Prioridad', ancho: 10 },
        { clave: 'estado', titulo: 'Estado', ancho: 13 },
        { clave: 'solicitante', titulo: 'Solicitante', ancho: 19 },
        { clave: 'agente', titulo: 'Agente', ancho: 19 },
        { clave: 'creado', titulo: 'Creado', ancho: 20 },
        { clave: 'resuelto', titulo: 'Resuelto', ancho: 20 },
        { clave: 'sla', titulo: 'SLA', ancho: 11 },
      ],
      filas: detalle.map((fila) => ({
        codigo: fila.codigo,
        titulo: fila.titulo,
        categoria: fila.categoria,
        prioridad: ETIQUETAS_PRIORIDAD[fila.prioridad] || fila.prioridad,
        estado: ETIQUETAS_ESTADO[fila.estado] || fila.estado,
        solicitante: fila.solicitante,
        agente: fila.agente || 'Sin asignar',
        creado: formatearFechaHora(fila.creado_en),
        resuelto: formatearFechaHora(fila.fecha_resolucion),
        sla: estadoSla(fila, ahora),
      })),
    };
  }
}

/** Prioridades del dominio en el orden de presentacion del reporte. */
function PRIORIDADES_EN_ORDEN() {
  const conocidas = Object.values(PRIORIDADES);
  return ORDEN_PRIORIDADES.filter((prioridad) => conocidas.includes(prioridad));
}

module.exports = ReportService;
module.exports.utilidades = {
  esFechaValida,
  sumarDias,
  porcentaje,
  matrizCategorias,
  agruparPorPrioridad,
  estadoSla,
  TIPOS_REPORTE,
  LIMITE_DETALLE,
  AVISO_SIN_DATOS,
};
