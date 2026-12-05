'use strict';

/**
 * Proveedor de correo electronico.
 *
 * Patron Strategy: esta clase y `SmsProvider` implementan la misma interfaz
 * (`enviar({ destinatario, asunto, mensaje })`). El servicio de notificaciones
 * solo conoce esa interfaz, no si por detras hay una API HTTP, SMTP o SES.
 *
 * Modos de envio, en orden de prioridad (se elige UNO al iniciar):
 *
 *   1. brevo    Si existe BREVO_API_KEY. Usa la API HTTP de Brevo (https, puerto
 *               443), que SI funciona en el plan gratuito de Render: ese plan
 *               bloquea los puertos SMTP 25, 465 y 587.
 *   2. smtp     Si existen SMTP_HOST y SMTP_USER. Util en local (por ejemplo
 *               Gmail con contrasena de aplicacion) o en un plan de pago.
 *   3. consola  Sin credenciales: registra el mensaje en el log y lo marca como
 *               enviado. Intencional para desarrollo y demostraciones sin
 *               servidor de correo.
 */

const nodemailer = require('nodemailer');
const config = require('../../../config/env');
const logger = require('../../../utils/logger');

const URL_BREVO = 'https://api.brevo.com/v3/smtp/email';
const TIEMPO_MAXIMO_MS = 10_000;
const NOMBRE_REMITENTE_POR_DEFECTO = 'Sistema de Tickets';

/**
 * Separa "Nombre <correo@dominio.com>" en nombre y correo.
 * Acepta tambien un correo suelto.
 * @returns {{ name: string, email: string }}
 */
function interpretarRemitente(valor) {
  const texto = String(valor || '').trim();
  const coincidencia = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(texto);

  if (coincidencia) {
    return {
      name: coincidencia[1].trim() || NOMBRE_REMITENTE_POR_DEFECTO,
      email: coincidencia[2].trim(),
    };
  }
  return { name: NOMBRE_REMITENTE_POR_DEFECTO, email: texto };
}

class EmailProvider {
  /**
   * @param {object} [opciones] Solo para pruebas; en la app se usa sin argumentos.
   * @param {object} [opciones.configuracion] Sustituye a config.notificaciones.
   * @param {Function} [opciones.clienteHttp] Sustituye a fetch.
   */
  constructor({ configuracion = config.notificaciones, clienteHttp = globalThis.fetch } = {}) {
    this.nombre = 'EMAIL';
    this.configuracion = configuracion;
    this.clienteHttp = clienteHttp;
    this.transportador = null;
    this.modo = 'consola';

    if (configuracion.brevo?.apiKey) {
      this.modo = 'brevo';
      this.remitente = interpretarRemitente(configuracion.remitente);

      // Brevo solo envia desde remitentes verificados en la cuenta. El valor
      // por defecto (.local) nunca lo estara: se avisa al arrancar, no al
      // primer envio fallido.
      if (/\.local$/i.test(this.remitente.email)) {
        logger.advertencia(
          'El remitente de correo no es valido para Brevo: defina EMAIL_FROM con un correo verificado en su cuenta de Brevo',
          { remitente: this.remitente.email }
        );
      }
    } else if (configuracion.smtp.host && configuracion.smtp.usuario) {
      this.modo = 'smtp';
      this.transportador = nodemailer.createTransport({
        host: configuracion.smtp.host,
        port: configuracion.smtp.puerto,
        secure: configuracion.smtp.puerto === 465,
        auth: {
          user: configuracion.smtp.usuario,
          pass: configuracion.smtp.contrasena,
        },
        // Evita que una caida del servidor SMTP bloquee un worker.
        connectionTimeout: 10_000,
        greetingTimeout: 5_000,
      });
    }

    logger.info('Proveedor de correo inicializado', { modo: this.modo });
  }

  /** ¿Este proveedor puede entregar a este destinatario? */
  soporta(destinatario) {
    return typeof destinatario === 'string' && destinatario.includes('@');
  }

  /**
   * @param {{destinatario:string, asunto:string, mensaje:string}} mensaje
   */
  async enviar({ destinatario, asunto, mensaje }) {
    if (this.modo === 'consola') {
      logger.info('[CORREO SIMULADO] Envio de notificacion', {
        destinatario,
        asunto,
        vistaPrevia: mensaje.slice(0, 160),
      });
      return { entregado: true, modo: 'consola', referencia: `simulado-${Date.now()}` };
    }

    if (this.modo === 'brevo') {
      return this.#enviarPorBrevo({ destinatario, asunto, mensaje });
    }

    const informacion = await this.transportador.sendMail({
      from: this.configuracion.remitente,
      to: destinatario,
      subject: asunto,
      text: mensaje,
      html: this.#construirHtml(asunto, mensaje),
    });

    return { entregado: true, modo: 'smtp', referencia: informacion.messageId };
  }

  /**
   * Envio por la API HTTP de Brevo. Cualquier respuesta distinta de 2xx lanza
   * un Error: el servicio de notificaciones lo captura, marca la notificacion
   * como FALLIDA y conserva el motivo para el reintento.
   * La clave de API viaja solo en la cabecera y nunca se escribe en los logs.
   */
  async #enviarPorBrevo({ destinatario, asunto, mensaje }) {
    let respuesta;

    try {
      respuesta = await this.clienteHttp(URL_BREVO, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': this.configuracion.brevo.apiKey,
        },
        body: JSON.stringify({
          sender: this.remitente,
          to: [{ email: destinatario }],
          subject: asunto,
          textContent: mensaje,
          htmlContent: this.#construirHtml(asunto, mensaje),
        }),
        signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      });
    } catch (error) {
      const motivo = error.name === 'TimeoutError' ? 'tiempo de espera agotado' : error.message;
      throw new Error(`No se pudo contactar a Brevo: ${motivo}`);
    }

    const cuerpo = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      throw new Error(
        `Brevo rechazo el envio (HTTP ${respuesta.status}): ${cuerpo.message || 'sin detalle'}`
      );
    }

    return { entregado: true, modo: 'brevo', referencia: cuerpo.messageId || null };
  }

  /** Plantilla HTML sencilla y compatible con clientes de correo. */
  #construirHtml(asunto, mensaje) {
    const cuerpo = String(mensaje)
      .split('\n')
      .map((linea) => `<p style="margin:0 0 10px 0;">${escaparHtml(linea)}</p>`)
      .join('');

    return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb;">
      <tr>
        <td style="background:#1d4ed8;padding:20px 24px;color:#ffffff;">
          <h1 style="margin:0;font-size:18px;">Sistema de Tickets</h1>
          <p style="margin:4px 0 0 0;font-size:13px;opacity:.9;">${escaparHtml(asunto)}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;font-size:14px;line-height:1.6;">
          ${cuerpo}
        </td>
      </tr>
      <tr>
        <td style="padding:16px 24px;background:#f9fafb;color:#6b7280;font-size:12px;border-top:1px solid #e5e7eb;">
          Este es un mensaje automatico. Por favor no responda a este correo.
        </td>
      </tr>
    </table>
  </body>
</html>`;
  }
}

/** Escapa HTML: evita inyeccion de marcado con datos escritos por el usuario. */
function escaparHtml(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = EmailProvider;
module.exports.escaparHtml = escaparHtml;
module.exports.interpretarRemitente = interpretarRemitente;
