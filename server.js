const express = require('express');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_COMENTARIO = 1000;

app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: [] }));

app.get('/health', (req, res) => res.status(200).json({ ok: true }));

function validar(body) {
  if (!body || typeof body !== 'object') return { error: 'Datos inválidos.' };
  let { valor, comentario } = body;
  if (typeof valor === 'string' && /^\s*\d{1,2}\s*$/.test(valor)) valor = Number(valor.trim());
  if (!Number.isInteger(valor) || valor < 1 || valor > 10) {
    return { error: 'Elige un número del 1 al 10.' };
  }
  if (comentario === undefined || comentario === null) comentario = '';
  if (typeof comentario !== 'string') return { error: 'El comentario no es válido.' };
  comentario = comentario.trim();
  if (comentario.length > MAX_COMENTARIO) {
    return { error: `El comentario puede tener máximo ${MAX_COMENTARIO} caracteres.` };
  }
  return { valor, comentario };
}

function firmar(rawBody, secret, t) {
  const v1 = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

app.post('/api/responder', async (req, res) => {
  const v = validar(req.body);
  if (v.error) return res.status(400).json({ ok: false, mensaje: v.error });

  const url = process.env.WEBHOOK_URL;
  const secret = process.env.WEBHOOK_SECRET;
  const ERR = { ok: false, mensaje: 'No pudimos enviar tu respuesta en este momento. Por favor, inténtalo de nuevo en unos segundos.' };
  if (!url || !secret) return res.status(502).json(ERR);

  const rawBody = JSON.stringify({ valor: v.valor, comentario: v.comentario, fecha_iso: new Date().toISOString() });
  const t = Math.floor(Date.now() / 1000);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': firmar(rawBody, secret, t) },
      body: rawBody,
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (r.status >= 200 && r.status < 300) return res.status(200).json({ ok: true });
    console.error('Envío falló con estado', r.status);
    return res.status(502).json(ERR);
  } catch (e) {
    console.error('Envío falló:', e && e.name);
    return res.status(502).json(ERR);
  }
});

app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    return res.status(400).json({ ok: false, mensaje: 'Datos inválidos.' });
  }
  next(err);
});

if (require.main === module) {
  app.listen(PORT, () => console.log('Escuchando en el puerto ' + PORT));
}

module.exports = { app, validar, firmar };
