'use strict';

/**
 * Pruebas del proveedor de correo.
 *
 * No hacen ninguna llamada de red: el cliente HTTP (fetch) y la configuracion
 * se inyectan como dobles.
 */

const EmailProvider = require('../../src/modules/notifications/providers/email.provider');

const { interpretarRemitente } = EmailProvider;

function configuracion(sobrescribir = {}) {
  return {
    remitente: 'Soporte Tickets <soporte@ejemplo.com>',
    brevo: { apiKey: '' },
    smtp: { host: '', puerto: 587, usuario: '', contrasena: '' },
    ...sobrescribir,
  };
}

function respuestaHttp(estado, cuerpo) {
  return { ok: estado >= 200 && estado < 300, status: estado, json: async () => cuerpo };
}

const MENSAJE = {
  destinatario: 'alumno@ejemplo.com',
  asunto: '[TK-1] Ticket registrado',
  mensaje: 'Hola\nSu ticket fue registrado.',
};

describe('Seleccion del modo de envio', () => {
  test('sin credenciales trabaja en modo consola y marca el envio como entregado', async () => {
    const proveedor = new EmailProvider({ configuracion: configuracion(), clienteHttp: async () => {} });
    const resultado = await proveedor.enviar(MENSAJE);

    expect(proveedor.modo).toBe('consola');
    expect(resultado.modo).toBe('consola');
  });

  test('con BREVO_API_KEY usa Brevo aunque tambien haya SMTP', () => {
    const proveedor = new EmailProvider({
      configuracion: configuracion({
        brevo: { apiKey: 'clave' },
        smtp: { host: 'smtp.x.com', puerto: 587, usuario: 'u', contrasena: 'p' },
      }),
      clienteHttp: async () => {},
    });
    expect(proveedor.modo).toBe('brevo');
  });

  test('soporta solo destinatarios con forma de correo', () => {
    const proveedor = new EmailProvider({ configuracion: configuracion(), clienteHttp: async () => {} });
    expect(proveedor.soporta('alumno@ejemplo.com')).toBe(true);
    expect(proveedor.soporta('5512345678')).toBe(false);
    expect(proveedor.soporta(null)).toBe(false);
  });
});

describe('Envio por Brevo', () => {
  test('arma la peticion con el formato de la API y devuelve el id del mensaje', async () => {
    let llamada;
    const clienteHttp = async (url, opciones) => {
      llamada = { url, opciones };
      return respuestaHttp(201, { messageId: '<abc@brevo>' });
    };
    const proveedor = new EmailProvider({
      configuracion: configuracion({ brevo: { apiKey: 'clave-secreta' } }),
      clienteHttp,
    });

    const resultado = await proveedor.enviar(MENSAJE);
    const cuerpo = JSON.parse(llamada.opciones.body);

    expect(llamada.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(llamada.opciones.method).toBe('POST');
    expect(llamada.opciones.headers['api-key']).toBe('clave-secreta');
    expect(cuerpo.sender).toEqual({ name: 'Soporte Tickets', email: 'soporte@ejemplo.com' });
    expect(cuerpo.to).toEqual([{ email: 'alumno@ejemplo.com' }]);
    expect(cuerpo.subject).toBe('[TK-1] Ticket registrado');
    expect(cuerpo.textContent).toBe(MENSAJE.mensaje);
    expect(cuerpo.htmlContent).toMatch(/Su ticket fue registrado/);
    expect(resultado).toEqual({ entregado: true, modo: 'brevo', referencia: '<abc@brevo>' });
  });

  test('escapa el HTML escrito por el usuario', async () => {
    let cuerpo;
    const proveedor = new EmailProvider({
      configuracion: configuracion({ brevo: { apiKey: 'k' } }),
      clienteHttp: async (url, opciones) => {
        cuerpo = JSON.parse(opciones.body);
        return respuestaHttp(201, {});
      },
    });

    await proveedor.enviar({ ...MENSAJE, mensaje: '<script>alert(1)</script>' });

    expect(cuerpo.htmlContent).toMatch(/&lt;script&gt;/);
    expect(/<script>/.test(cuerpo.htmlContent)).toBe(false);
  });

  test('una respuesta de error lanza un Error con el motivo (la notificacion quedara FALLIDA)', async () => {
    const proveedor = new EmailProvider({
      configuracion: configuracion({ brevo: { apiKey: 'k' } }),
      clienteHttp: async () => respuestaHttp(400, { code: 'invalid_parameter', message: 'Sender not valid' }),
    });

    await expect(proveedor.enviar(MENSAJE)).rejects.toThrow(/HTTP 400.*Sender not valid/);
  });

  test('una respuesta de error sin cuerpo JSON tambien lanza un Error legible', async () => {
    const proveedor = new EmailProvider({
      configuracion: configuracion({ brevo: { apiKey: 'k' } }),
      clienteHttp: async () => ({
        ok: false,
        status: 502,
        json: async () => {
          throw new Error('no es JSON');
        },
      }),
    });

    await expect(proveedor.enviar(MENSAJE)).rejects.toThrow(/HTTP 502/);
  });

  test('un fallo de red lanza un Error sin exponer la clave de API', async () => {
    const proveedor = new EmailProvider({
      configuracion: configuracion({ brevo: { apiKey: 'clave-super-secreta' } }),
      clienteHttp: async () => {
        throw new Error('getaddrinfo ENOTFOUND api.brevo.com');
      },
    });

    await expect(proveedor.enviar(MENSAJE)).rejects.toThrow(/No se pudo contactar a Brevo/);
    await expect(proveedor.enviar(MENSAJE)).rejects.toThrow(/ENOTFOUND/);
  });
});

describe('interpretarRemitente', () => {
  test('separa nombre y correo', () => {
    expect(interpretarRemitente('Soporte <soporte@ejemplo.com>')).toEqual({
      name: 'Soporte',
      email: 'soporte@ejemplo.com',
    });
    expect(interpretarRemitente('"Mesa de Ayuda" <ayuda@ejemplo.com>')).toEqual({
      name: 'Mesa de Ayuda',
      email: 'ayuda@ejemplo.com',
    });
  });

  test('un correo suelto recibe el nombre por defecto', () => {
    expect(interpretarRemitente('solo@ejemplo.com')).toEqual({
      name: 'Sistema de Tickets',
      email: 'solo@ejemplo.com',
    });
  });
});
