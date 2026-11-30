import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { rotasAguas } from './rotas/aguas.js';
import { rotasAuth } from './rotas/auth.js';
import { rotasDados } from './rotas/dados.js';
import { rotasEquipe } from './rotas/equipe.js';
import { rotasFace } from './rotas/face.js';
import { rotasPainel } from './rotas/painel.js';

export function criarApp(db, config) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // 'wasm-unsafe-eval': o TensorFlow.js (reconhecimento facial) pode usar WebAssembly.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.org'],
        // Overpass API: busca de rios/lagos/riachos do OpenStreetMap, feita no navegador.
        connectSrc: ["'self'", 'https://overpass-api.de', 'https://overpass.kumi.systems'],
        workerSrc: ["'self'", 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        upgradeInsecureRequests: null, // o app também roda em http://localhost / rede interna
      },
    },
  }));
  // Câmera e geolocalização só para este site.
  app.use((_req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()'); next(); });
  app.use(express.json({ limit: '200kb' }));

  app.get('/api/saude', (_req, res) => res.json({ ok: true, hora: new Date().toISOString() }));
  app.use('/api/auth', rateLimit({ windowMs: 60_000, limit: config.limiteAuth ?? 40, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas requisições. Aguarde um instante.' } }), rotasAuth(db, config));
  // Verificação facial contínua e gravações: limite próprio (a verificação roda a cada poucos segundos).
  app.use('/api/face', rateLimit({ windowMs: 60_000, limit: config.limiteFace ?? 300, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas requisições. Aguarde um instante.' } }), rotasFace(db, config));
  app.use('/api/equipe', rotasEquipe(db));
  app.use('/api/aguas', rotasAguas(db));
  app.use('/api', rotasPainel(db));
  app.use('/api', rotasDados(db));
  app.use('/api', (_req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

  // Em produção o próprio servidor entrega o app Angular compilado.
  if (existsSync(path.join(config.frontDist, 'index.html'))) {
    app.use(express.static(config.frontDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(config.frontDist, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ erro: 'Conteúdo grande demais.' });
    console.error(err);
    res.status(500).json({ erro: 'Erro interno do servidor.' });
  });
  return app;
}
