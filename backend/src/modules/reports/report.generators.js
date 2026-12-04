'use strict';

/**
 * Generadores de reportes (patron Strategy).
 *
 * El servicio no sabe como se escribe un PDF o un Excel: construye un MODELO
 * DE DOCUMENTO neutral y se lo entrega al generador elegido. Anadir un formato
 * nuevo (por ejemplo CSV) es escribir una clase mas con esta interfaz y
 * registrarla en el servicio; no se toca ninguna rama condicional existente
 * (principio abierto/cerrado).
 *
 * Interfaz de un generador:
 *   - formato        {string}  identificador que llega en `?formato=`
 *   - extension      {string}  extension del archivo, sin punto
 *   - tipoContenido  {string}  MIME de la respuesta HTTP
 *   - generar(modelo, rutaArchivo) -> Promise<void>   escribe el archivo
 *
 * Modelo de documento:
 *   {
 *     titulo, subtitulo, generadoEn, generadoPor,
 *     aviso,                       // texto destacado (p. ej. "sin datos") o null
 *     orientacion,                 // 'vertical' | 'horizontal'
 *     secciones: [{
 *       titulo,
 *       nota,                      // texto opcional bajo el titulo
 *       columnas: [{ clave, titulo, ancho, alinear }],   // alinear: left|right|center
 *       filas:    [{ [clave]: valor }]
 *     }]
 *   }
 *
 * Tolerancia a cero filas: una seccion sin filas escribe sus encabezados y la
 * linea "Sin registros en el periodo." No existe ninguna ruta de codigo que
 * suponga que hay al menos una fila, asi que un reporte vacio es un documento
 * valido y descargable.
 *
 * Carga diferida: `pdfkit` y `exceljs` se importan dentro de `generar`. En un
 * servidor pequeno (plan gratuito) no se paga su memoria hasta que alguien pide
 * un reporte, y el servicio puede probarse sin tenerlos instalados.
 */

const fs = require('fs');
const path = require('path');

const TEXTO_SIN_REGISTROS = 'Sin registros en el periodo.';

const COLORES = Object.freeze({
  marca: '#1d4ed8',
  marcaOscura: '#1e3a8a',
  texto: '#0f172a',
  secundario: '#64748b',
  filaAlterna: '#f1f5f9',
  borde: '#cbd5e1',
  avisoTexto: '#92400e',
  avisoFondo: '#fef3c7',
  avisoBorde: '#f59e0b',
});

/** Texto legible para una celda, sin "undefined" ni "null" en pantalla. */
function textoCelda(valor) {
  if (valor === null || valor === undefined || valor === '') return '-';
  if (typeof valor === 'number' && Number.isInteger(valor)) return valor.toLocaleString('es-MX');
  return String(valor);
}

// =====================================================================
// PDF
// =====================================================================
class PdfReportGenerator {
  get formato() {
    return 'pdf';
  }

  get extension() {
    return 'pdf';
  }

  get tipoContenido() {
    return 'application/pdf';
  }

  /**
   * @param {object} modelo Modelo de documento (ver cabecera del archivo).
   * @param {string} rutaArchivo Ruta absoluta donde se escribe el PDF.
   */
  async generar(modelo, rutaArchivo) {
    const PDFDocument = require('pdfkit');

    const horizontal = modelo.orientacion === 'horizontal';
    const doc = new PDFDocument({
      size: 'LETTER',
      layout: horizontal ? 'landscape' : 'portrait',
      margin: 50,
      bufferPages: true,
      info: {
        Title: modelo.titulo,
        Author: 'Sistema de Tickets',
        Subject: modelo.subtitulo || modelo.titulo,
      },
    });

    // La promesa se crea ANTES de escribir: si el flujo falla, el rechazo ya
    // tiene quien lo escuche y no se convierte en "unhandled rejection".
    const terminado = new Promise((resolver, rechazar) => {
      const salida = fs.createWriteStream(rutaArchivo);
      salida.on('finish', resolver);
      salida.on('error', rechazar);
      doc.on('error', rechazar);
      doc.pipe(salida);
    });

    try {
      this.#encabezado(doc, modelo);
      if (modelo.aviso) this.#aviso(doc, modelo.aviso);
      modelo.secciones.forEach((seccion) => this.#seccion(doc, seccion));
      this.#pieDePagina(doc, modelo);
      doc.end();
    } catch (error) {
      doc.end();
      await terminado.catch(() => undefined);
      await fs.promises.unlink(rutaArchivo).catch(() => undefined);
      throw error;
    }

    await terminado;
  }

  #encabezado(doc, modelo) {
    const margen = doc.page.margins.left;
    const ancho = doc.page.width;

    doc.rect(0, 0, ancho, 78).fill(COLORES.marca);

    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(modelo.titulo, margen, 24, { width: ancho - margen * 2, lineBreak: false });

    doc
      .font('Helvetica')
      .fontSize(10)
      .text(modelo.subtitulo || '', margen, 50, { width: ancho - margen * 2, lineBreak: false });

    doc
      .fillColor(COLORES.secundario)
      .font('Helvetica')
      .fontSize(8.5)
      .text(`Generado el ${modelo.generadoEn} por ${modelo.generadoPor}`, margen, 90, {
        width: ancho - margen * 2,
        lineBreak: false,
      });

    doc.y = 112;
  }

  #aviso(doc, texto) {
    const margen = doc.page.margins.left;
    const anchoUtil = doc.page.width - margen * 2;

    doc.font('Helvetica-Bold').fontSize(9.5);
    const alto = doc.heightOfString(texto, { width: anchoUtil - 24 }) + 16;
    const y = doc.y;

    doc.rect(margen, y, anchoUtil, alto).fillAndStroke(COLORES.avisoFondo, COLORES.avisoBorde);
    doc
      .fillColor(COLORES.avisoTexto)
      .text(texto, margen + 12, y + 8, { width: anchoUtil - 24 });

    doc.y = y + alto + 6;
  }

  #seccion(doc, seccion) {
    const margen = doc.page.margins.left;
    const anchoUtil = doc.page.width - margen * 2;

    // Titulo + encabezado de tabla + al menos una fila deben caber juntos.
    this.#asegurarEspacio(doc, 90);

    doc
      .fillColor(COLORES.marcaOscura)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(seccion.titulo, margen, doc.y + 10, { width: anchoUtil });

    if (seccion.nota) {
      doc
        .fillColor(COLORES.secundario)
        .font('Helvetica')
        .fontSize(8.5)
        .text(seccion.nota, margen, doc.y + 2, { width: anchoUtil });
    }

    doc.y += 6;
    this.#tabla(doc, seccion.columnas, seccion.filas);
  }

  #tabla(doc, columnas, filas) {
    const margen = doc.page.margins.left;
    const anchoUtil = doc.page.width - margen * 2;
    const relleno = 4;
    const tamano = 8.5;
    const maximoLineas = 3;

    const sumaAnchos = columnas.reduce((total, columna) => total + columna.ancho, 0);
    const anchos = columnas.map((columna) => (columna.ancho / sumaAnchos) * anchoUtil);
    const alinear = (columna) => columna.alinear || 'left';

    const dibujarEncabezado = () => {
      doc.font('Helvetica-Bold').fontSize(tamano);
      const alto =
        Math.max(
          ...columnas.map((columna, i) =>
            doc.heightOfString(columna.titulo, { width: anchos[i] - relleno * 2 })
          )
        ) +
        relleno * 2;

      const y = doc.y;
      doc.rect(margen, y, anchoUtil, alto).fill(COLORES.marca);

      let x = margen;
      columnas.forEach((columna, i) => {
        doc
          .fillColor('#ffffff')
          .text(columna.titulo, x + relleno, y + relleno, {
            width: anchos[i] - relleno * 2,
            align: alinear(columna),
          });
        x += anchos[i];
      });
      doc.y = y + alto;
    };

    dibujarEncabezado();

    if (filas.length === 0) {
      doc
        .fillColor(COLORES.secundario)
        .font('Helvetica-Oblique')
        .fontSize(tamano)
        .text(TEXTO_SIN_REGISTROS, margen + relleno, doc.y + relleno + 2, {
          width: anchoUtil - relleno * 2,
        });
      doc.y += relleno + 6;
      return;
    }

    filas.forEach((fila, indice) => {
      const textos = columnas.map((columna) => textoCelda(fila[columna.clave]));

      doc.font('Helvetica').fontSize(tamano);
      const alturaLinea = doc.currentLineHeight(true);
      const alturaTexto = Math.min(
        Math.max(...textos.map((texto, i) => doc.heightOfString(texto, { width: anchos[i] - relleno * 2 }))),
        alturaLinea * maximoLineas
      );
      const alto = alturaTexto + relleno * 2;

      const limiteInferior = doc.page.height - doc.page.margins.bottom - 24;
      if (doc.y + alto > limiteInferior) {
        doc.addPage();
        dibujarEncabezado();
        doc.font('Helvetica').fontSize(tamano);
      }

      const y = doc.y;
      if (indice % 2 === 1) {
        doc.rect(margen, y, anchoUtil, alto).fill(COLORES.filaAlterna);
      }

      let x = margen;
      columnas.forEach((columna, i) => {
        doc
          .fillColor(COLORES.texto)
          .font('Helvetica')
          .fontSize(tamano)
          .text(textos[i], x + relleno, y + relleno, {
            width: anchos[i] - relleno * 2,
            height: alturaTexto,
            ellipsis: true,
            align: alinear(columna),
          });
        x += anchos[i];
      });

      doc
        .moveTo(margen, y + alto)
        .lineTo(margen + anchoUtil, y + alto)
        .lineWidth(0.5)
        .strokeColor(COLORES.borde)
        .stroke();

      doc.y = y + alto;
    });
  }

  /** Salta de pagina si no queda al menos `alto` puntos libres. */
  #asegurarEspacio(doc, alto) {
    if (doc.y + alto > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
    }
  }

  /** Numeracion "Pagina X de N" en todas las hojas (requiere bufferPages). */
  #pieDePagina(doc, modelo) {
    const rango = doc.bufferedPageRange();
    const margen = doc.page.margins.left;

    for (let i = rango.start; i < rango.start + rango.count; i += 1) {
      doc.switchToPage(i);

      // Escribir dentro del margen inferior provocaria una pagina nueva,
      // asi que se anula temporalmente.
      const margenInferior = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;

      doc
        .fillColor(COLORES.secundario)
        .font('Helvetica')
        .fontSize(8)
        .text(
          `${modelo.titulo}  |  Pagina ${i + 1} de ${rango.count}`,
          margen,
          doc.page.height - 32,
          { width: doc.page.width - margen * 2, align: 'center', lineBreak: false }
        );

      doc.page.margins.bottom = margenInferior;
    }
  }
}

// =====================================================================
// EXCEL
// =====================================================================
class ExcelReportGenerator {
  get formato() {
    return 'xlsx';
  }

  get extension() {
    return 'xlsx';
  }

  get tipoContenido() {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }

  /**
   * Un libro con una hoja por seccion del modelo.
   * @param {object} modelo Modelo de documento (ver cabecera del archivo).
   * @param {string} rutaArchivo Ruta absoluta donde se escribe el XLSX.
   */
  async generar(modelo, rutaArchivo) {
    const ExcelJS = require('exceljs');

    const libro = new ExcelJS.Workbook();
    libro.creator = 'Sistema de Tickets';
    libro.created = new Date();
    libro.title = modelo.titulo;

    const nombresUsados = new Set();

    modelo.secciones.forEach((seccion, indice) => {
      const hoja = libro.addWorksheet(this.#nombreDeHoja(seccion.titulo, indice, nombresUsados));
      this.#escribirSeccion(hoja, modelo, seccion, indice === 0);
    });

    // Un modelo sin secciones seguiria siendo un libro valido, pero Excel
    // rechaza abrir un libro sin hojas: se garantiza al menos una.
    if (modelo.secciones.length === 0) {
      const hoja = libro.addWorksheet('Reporte');
      hoja.getCell(1, 1).value = modelo.titulo;
      hoja.getCell(2, 1).value = TEXTO_SIN_REGISTROS;
    }

    await libro.xlsx.writeFile(rutaArchivo);
  }

  /** Excel exige nombres unicos de hasta 31 caracteres, sin : \ / ? * [ ]. */
  #nombreDeHoja(titulo, indice, usados) {
    const base =
      String(titulo || `Hoja ${indice + 1}`)
        .replace(/[:\\/?*[\]]/g, ' ')
        .trim()
        .slice(0, 31) || `Hoja ${indice + 1}`;

    let nombre = base;
    let sufijo = 2;
    while (usados.has(nombre.toLowerCase())) {
      const marca = ` ${sufijo}`;
      nombre = `${base.slice(0, 31 - marca.length)}${marca}`;
      sufijo += 1;
    }
    usados.add(nombre.toLowerCase());
    return nombre;
  }

  /** Fusiona una fila completa; fusionar una sola celda deja un libro que Excel marca como danado. */
  #fusionarFila(hoja, fila, totalColumnas) {
    if (totalColumnas > 1) hoja.mergeCells(fila, 1, fila, totalColumnas);
  }

  #escribirSeccion(hoja, modelo, seccion, esPrimera) {
    const columnas = seccion.columnas;
    const totalColumnas = Math.max(columnas.length, 1);

    // --- Cabecera informativa (filas 1 a 3) ---
    this.#fusionarFila(hoja, 1, totalColumnas);
    const celdaTitulo = hoja.getCell(1, 1);
    celdaTitulo.value = `${modelo.titulo} - ${seccion.titulo}`;
    celdaTitulo.font = { bold: true, size: 14, color: { argb: 'FF1E3A8A' } };

    this.#fusionarFila(hoja, 2, totalColumnas);
    const celdaSubtitulo = hoja.getCell(2, 1);
    celdaSubtitulo.value = `${modelo.subtitulo || ''}  |  Generado el ${modelo.generadoEn} por ${modelo.generadoPor}`;
    celdaSubtitulo.font = { size: 9, color: { argb: 'FF64748B' } };

    if (esPrimera && modelo.aviso) {
      this.#fusionarFila(hoja, 3, totalColumnas);
      const celdaAviso = hoja.getCell(3, 1);
      celdaAviso.value = modelo.aviso;
      celdaAviso.font = { bold: true, color: { argb: 'FF92400E' } };
      celdaAviso.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    }

    // --- Encabezados de tabla (fila 4) ---
    const filaEncabezado = 4;
    columnas.forEach((columna, i) => {
      const celda = hoja.getCell(filaEncabezado, i + 1);
      celda.value = columna.titulo;
      celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
      celda.alignment = { vertical: 'middle', horizontal: columna.alinear || 'left', wrapText: true };
      hoja.getColumn(i + 1).width = Math.max(columna.ancho, 8);
    });

    // --- Filas de datos ---
    if (seccion.filas.length === 0) {
      this.#fusionarFila(hoja, filaEncabezado + 1, totalColumnas);
      const celdaVacia = hoja.getCell(filaEncabezado + 1, 1);
      celdaVacia.value = TEXTO_SIN_REGISTROS;
      celdaVacia.font = { italic: true, color: { argb: 'FF64748B' } };
    } else {
      seccion.filas.forEach((fila, f) => {
        columnas.forEach((columna, i) => {
          const valor = fila[columna.clave];
          const celda = hoja.getCell(filaEncabezado + 1 + f, i + 1);
          celda.value = valor === undefined ? null : valor;
          celda.alignment = {
            vertical: 'top',
            horizontal: columna.alinear || 'left',
            wrapText: true,
          };
        });
      });

      // Filtros y panel fijo solo cuando hay una tabla que explorar.
      hoja.autoFilter = {
        from: { row: filaEncabezado, column: 1 },
        to: { row: filaEncabezado, column: totalColumnas },
      };
    }

    hoja.views = [{ state: 'frozen', ySplit: filaEncabezado }];
  }
}

/** Carpeta donde se escriben los archivos temporales (se crea si falta). */
async function asegurarCarpeta(directorio) {
  await fs.promises.mkdir(path.resolve(directorio), { recursive: true });
}

module.exports = {
  PdfReportGenerator,
  ExcelReportGenerator,
  TEXTO_SIN_REGISTROS,
  asegurarCarpeta,
};
