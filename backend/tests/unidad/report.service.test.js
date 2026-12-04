'use strict';

/**
 * Pruebas unitarias del servicio de reportes.
 *
 * No requieren PostgreSQL, pdfkit ni exceljs: el repositorio y los
 * generadores son dobles. Cubren las defensas documentadas: formato invalido,
 * rango invertido, reporte sin datos y purga de temporales.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const ReportService = require('../../src/modules/reports/report.service');

const AHORA = new Date(2026, 11, 3, 10, 30, 0);

function crearRepositorio(sobrescribir = {}) {
  return {
    indicadores: async () => ({
      total_tickets: 4,
      resueltos: 2,
      pendientes: 2,
      vencidos: 1,
      promedio_horas_resolucion: '10.50',
      porcentaje_cumplimiento_sla: '50.00',
    }),
    porEstado: async () => [
      { estado: 'RESUELTO', total: 2 },
      { estado: 'NUEVO', total: 2 },
    ],
    porCategoria: async () => [
      { categoria: 'Hardware', prioridad: 'ALTA', total: 3 },
      { categoria: 'Software', prioridad: 'BAJA', total: 1 },
    ],
    desempenoAgentes: async () => [],
    serieTemporal: async () => [{ fecha: '2026-12-03', creados: 1, resueltos: 0 }],
    topSolicitantes: async () => [],
    detalleTickets: async () => [],
    ...sobrescribir,
  };
}

function crearGeneradorFalso(extension = 'pdf') {
  const llamadas = [];
  return {
    llamadas,
    extension,
    tipoContenido: 'application/test',
    generar: async (modelo, ruta) => {
      llamadas.push({ modelo, ruta });
      await fs.promises.writeFile(ruta, 'contenido');
    },
  };
}

let directorio;
let pdf;
let servicio;

function construir(repositorio = crearRepositorio()) {
  pdf = crearGeneradorFalso('pdf');
  servicio = new ReportService({
    repositorioReportes: repositorio,
    generadores: { pdf, xlsx: crearGeneradorFalso('xlsx') },
    directorioReportes: directorio,
    ahora: () => AHORA,
  });
}

beforeEach(() => {
  directorio = fs.mkdtempSync(path.join(os.tmpdir(), 'reportes-'));
  construir();
});

afterEach(() => {
  fs.rmSync(directorio, { recursive: true, force: true });
});

describe('Validacion de parametros', () => {
  test('un formato no soportado devuelve 400 y lista los disponibles', async () => {
    await expect(servicio.generarReporteTickets({ formato: 'word' })).rejects.toMatchObject({
      estadoHttp: 400,
      codigo: 'SOLICITUD_INVALIDA',
    });
    await expect(servicio.generarReporteTickets({ formato: 'word' })).rejects.toThrow(/pdf, xlsx/);
  });

  test('un rango invertido devuelve 400 explicando que la inicial es posterior', async () => {
    await expect(
      servicio.generarReporteTickets({ formato: 'pdf', desde: '2026-12-31', hasta: '2026-01-01' })
    ).rejects.toThrow(/posterior/);
  });

  test('una fecha inexistente (30 de febrero) se rechaza', async () => {
    await expect(
      servicio.generarReporteTickets({ formato: 'pdf', desde: '2026-02-30' })
    ).rejects.toMatchObject({ estadoHttp: 400 });
  });

  test('parametros repetidos (arreglos) no provocan 500', async () => {
    await expect(
      servicio.generarReporteTickets({ formato: ['pdf', 'xlsx'] })
    ).rejects.toMatchObject({ estadoHttp: 400 });
    await expect(
      servicio.generarReporteTickets({ formato: 'pdf', desde: ['2026-01-01', '2026-01-02'] })
    ).rejects.toMatchObject({ estadoHttp: 400 });
  });

  test('un tipo de reporte desconocido devuelve 400', async () => {
    await expect(
      servicio.generarReporteTickets({ formato: 'pdf', tipo: 'inventado' })
    ).rejects.toMatchObject({ estadoHttp: 400 });
  });

  test('la ventana de tendencia fuera de rango devuelve 400', async () => {
    await expect(servicio.obtenerDatosPanel({ dias: '0' })).rejects.toMatchObject({ estadoHttp: 400 });
    await expect(servicio.obtenerDatosPanel({ dias: '9999' })).rejects.toMatchObject({ estadoHttp: 400 });
    await expect(servicio.obtenerDatosPanel({ dias: 'abc' })).rejects.toMatchObject({ estadoHttp: 400 });
  });
});

describe('Generacion del archivo', () => {
  test('con datos: entrega ruta, nombre y tipo de contenido, sin marca de vacio', async () => {
    const reporte = await servicio.generarReporteTickets(
      { formato: 'pdf', tipo: 'gestion', desde: '2026-11-01', hasta: '2026-11-30' },
      { nombreCompleto: 'Ana Torres' }
    );

    expect(reporte.sinDatos).toBe(false);
    expect(reporte.aviso).toBe(null);
    expect(reporte.nombreArchivo).toBe('reporte-gestion-2026-11-01_2026-11-30.pdf');
    expect(reporte.tipoContenido).toBe('application/test');
    expect(fs.existsSync(reporte.rutaArchivo)).toBe(true);
    expect(pdf.llamadas[0].modelo.generadoPor).toBe('Ana Torres');
  });

  test('SIN DATOS no es un error: genera el archivo y lo marca', async () => {
    construir(
      crearRepositorio({
        indicadores: async () => ({ total_tickets: 0 }),
        porEstado: async () => [],
        porCategoria: async () => [],
      })
    );

    const reporte = await servicio.generarReporteTickets({
      formato: 'pdf',
      desde: '2000-01-01',
      hasta: '2000-01-02',
    });

    expect(reporte.sinDatos).toBe(true);
    expect(reporte.aviso).toMatch(/No existen tickets/);
    expect(fs.existsSync(reporte.rutaArchivo)).toBe(true);

    const modelo = pdf.llamadas[0].modelo;
    expect(modelo.aviso).toMatch(/No existen tickets/);
    // La tasa de resolucion NO se calcula con division por cero.
    const tasa = modelo.secciones[0].filas.find((f) => f.indicador.startsWith('Tasa'));
    expect(tasa.valor).toBe('Sin datos');
  });

  test('sin fechas usa los ultimos 30 dias terminando hoy', async () => {
    const reporte = await servicio.generarReporteTickets({ formato: 'pdf' });
    expect(reporte.nombreArchivo).toBe('reporte-gestion-2026-11-04_2026-12-03.pdf');
  });

  test('el detalle indica cuando el listado quedo truncado', async () => {
    const limite = ReportService.utilidades.LIMITE_DETALLE;
    const filas = Array.from({ length: limite + 1 }, (_, i) => ({
      codigo: `TK-${i}`,
      titulo: 'x',
      categoria: 'Hardware',
      prioridad: 'ALTA',
      estado: 'NUEVO',
      solicitante: 'Ana',
      agente: null,
      creado_en: AHORA,
      fecha_limite_sla: AHORA,
      fecha_resolucion: null,
    }));
    construir(crearRepositorio({ detalleTickets: async () => filas }));

    await servicio.generarReporteTickets({ formato: 'pdf', tipo: 'detalle' });

    const seccion = pdf.llamadas[0].modelo.secciones[1];
    expect(seccion.filas).toHaveLength(limite);
    expect(seccion.nota).toMatch(/mas recientes|más recientes/);
  });
});

describe('Datos del panel', () => {
  test('devuelve todas las series que consume el frontend', async () => {
    const datos = await servicio.obtenerDatosPanel({ dias: '30' });

    expect(datos.indicadores.total_tickets).toBe(4);
    expect(datos.porEstado).toHaveLength(2);
    expect(datos.porPrioridad).toEqual([
      { prioridad: 'ALTA', total: 3 },
      { prioridad: 'BAJA', total: 1 },
    ]);
    expect(Array.isArray(datos.porAgente)).toBe(true);
    expect(datos.serieTemporal).toHaveLength(1);
    expect(datos.periodo).toEqual({ desde: '2026-11-04', hasta: '2026-12-03', dias: 30 });
  });

  test('la tendencia cubre exactamente `dias` dias terminando en la fecha final', async () => {
    let ventana;
    construir(
      crearRepositorio({
        serieTemporal: async (v) => {
          ventana = v;
          return [];
        },
      })
    );
    await servicio.obtenerDatosPanel({ dias: '7', hasta: '2026-12-03' });
    expect(ventana).toEqual({ desde: '2026-11-27', hasta: '2026-12-03' });
  });

  test('si la consulta no devuelve fila de indicadores, no revienta', async () => {
    construir(crearRepositorio({ indicadores: async () => undefined }));
    const datos = await servicio.obtenerDatosPanel({});
    expect(datos.indicadores.total_tickets).toBe(0);
    expect(datos.indicadores.porcentaje_cumplimiento_sla).toBe(null);
  });
});

describe('Purga de reportes temporales', () => {
  test('elimina solo los pdf/xlsx antiguos y respeta lo demas', async () => {
    const vieja = path.join(directorio, 'vieja.pdf');
    const nueva = path.join(directorio, 'nueva.xlsx');
    const ajena = path.join(directorio, '.gitkeep');
    [vieja, nueva, ajena].forEach((ruta) => fs.writeFileSync(ruta, 'x'));

    const haceDosDias = new Date(AHORA.getTime() - 48 * 3600 * 1000);
    fs.utimesSync(vieja, haceDosDias, haceDosDias);
    fs.utimesSync(ajena, haceDosDias, haceDosDias);
    fs.utimesSync(nueva, AHORA, AHORA);

    const resultado = await servicio.limpiarReportesAntiguos(24);

    expect(resultado).toEqual({ eliminados: 1, conservados: 1, horas: 24 });
    expect(fs.existsSync(vieja)).toBe(false);
    expect(fs.existsSync(nueva)).toBe(true);
    expect(fs.existsSync(ajena)).toBe(true);
  });

  test('si la carpeta no existe devuelve ceros en lugar de fallar', async () => {
    fs.rmSync(directorio, { recursive: true, force: true });
    const resultado = await servicio.limpiarReportesAntiguos();
    expect(resultado.eliminados).toBe(0);
  });

  test('horas invalidas devuelven 400', async () => {
    await expect(servicio.limpiarReportesAntiguos('abc')).rejects.toMatchObject({ estadoHttp: 400 });
  });
});

describe('Utilidades puras', () => {
  const { esFechaValida, porcentaje, sumarDias, estadoSla } = ReportService.utilidades;

  test('esFechaValida', () => {
    expect(esFechaValida('2026-02-28')).toBe(true);
    expect(esFechaValida('2026-02-30')).toBe(false);
    expect(esFechaValida('26-02-28')).toBe(false);
    expect(esFechaValida(20260228)).toBe(false);
  });

  test('porcentaje protege contra division por cero', () => {
    expect(porcentaje(1, 0)).toBe(null);
    expect(porcentaje(1, 4)).toBe(25);
  });

  test('sumarDias cruza meses y anios', () => {
    expect(sumarDias('2026-01-01', -1)).toBe('2025-12-31');
    expect(sumarDias('2026-02-27', 3)).toBe('2026-03-02');
  });

  test('estadoSla distingue cumplido, incumplido, vencido y en plazo', () => {
    const ayer = new Date(AHORA.getTime() - 86400000);
    const manana = new Date(AHORA.getTime() + 86400000);
    expect(estadoSla({ fecha_limite_sla: manana, fecha_resolucion: ayer }, AHORA)).toBe('Cumplido');
    expect(estadoSla({ fecha_limite_sla: ayer, fecha_resolucion: AHORA }, AHORA)).toBe('Incumplido');
    expect(estadoSla({ fecha_limite_sla: ayer, fecha_resolucion: null }, AHORA)).toBe('Vencido');
    expect(estadoSla({ fecha_limite_sla: manana, fecha_resolucion: null }, AHORA)).toBe('En plazo');
    expect(estadoSla({ fecha_limite_sla: null }, AHORA)).toBe('Sin SLA');
  });
});
