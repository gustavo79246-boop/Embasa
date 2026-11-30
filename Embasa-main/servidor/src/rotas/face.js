import express, { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exigir, exigirPapel } from '../auth.js';
import { auditar } from '../db.js';
import { descritorValido, distanciaRobusta } from '../face.js';
import { ARQUIVO_RE, ID_RE, detectarTipo, listarGravacoes, subpastas } from '../gravacoes.js';

const SEM_ROSTO = ['ausente', 'camera-negada', 'pausado'];

/** Verificação facial contínua (durante a sessão) e gravação de vídeo da câmera. */
export function rotasFace(db, config) {
  const r = Router();
  const U = db.collection('usuarios');
  const completo = exigir(db, 'full');
  const soGestor = [completo, exigirPapel('gestor')];

  /**
   * O navegador manda os descritores dos rostos que vê (ou o estado da câmera). Quem decide é o servidor:
   * compara com a biometria cadastrada, conta falhas seguidas e grava na auditoria cada mudança de estado.
   */
  r.post('/presenca', completo, async (req, res) => {
    const u = req.usuario;
    if (!u.face?.descritores?.length) return res.status(409).json({ erro: 'Biometria facial ainda não cadastrada.' });
    const { descritores, estado: informado, rostos } = req.body ?? {};
    let estado; let dist = null;
    if (Array.isArray(descritores) && descritores.length) {
      if (descritores.length > 5 || !descritores.every(descritorValido)) return res.status(400).json({ erro: 'Dados do rosto inválidos.' });
      dist = Math.min(...descritores.map((d) => distanciaRobusta(d, u.face.descritores)));
      estado = dist <= config.faceContinuaLimiar ? 'verificado' : 'diferente';
      if (estado === 'verificado' && Number(rostos) > 1) estado = 'varios-rostos';
    } else if (SEM_ROSTO.includes(informado)) {
      estado = informado;
    } else {
      return res.status(400).json({ erro: 'Informe os dados do rosto ou o estado da câmera.' });
    }

    const ant = u.faceContinua ?? {};
    const ok = estado === 'verificado' || estado === 'varios-rostos';
    const falhas = estado === 'diferente' ? (ant.falhasSeguidas ?? 0) + 1 : ok ? 0 : (ant.falhasSeguidas ?? 0);
    const bloquear = falhas >= config.faceContinuaMaxFalhas;
    const distancia = dist === null ? null : Number(dist.toFixed(4));
    await U.updateOne({ _id: u._id }, { $set: { faceContinua: { estado, ultimaEm: new Date(), distancia, falhasSeguidas: falhas } } });
    if (ant.estado !== estado || (estado === 'diferente' && falhas === config.faceContinuaMaxFalhas)) {
      await auditar(db, `face-presenca-${estado}`, { matricula: u.matricula, ip: req.ip, distancia, bloqueou: bloquear });
    }
    res.json({ ok, estado, distancia, falhasSeguidas: falhas, bloquear });
  });

  /** Trecho de vídeo (WebM/MP4) da câmera. Salvo em disco por pessoa; apagado após `gravacaoDias`. */
  r.post('/gravacao', completo, express.raw({ type: () => true, limit: '8mb' }), async (req, res) => {
    if (!config.gravacaoAtiva) return res.status(403).json({ erro: 'Gravação desativada neste servidor.' });
    const corpo = req.body;
    if (!Buffer.isBuffer(corpo) || corpo.length < 1024) return res.status(400).json({ erro: 'Gravação vazia ou curta demais.' });
    const ext = detectarTipo(corpo);
    if (!ext) return res.status(415).json({ erro: 'Formato de vídeo não aceito (use WebM ou MP4).' });
    const id = String(req.usuario._id);
    if (!ID_RE.test(id)) return res.status(400).json({ erro: 'Usuário inválido.' });
    const dir = path.join(config.gravacaoDir, id);
    await mkdir(dir, { recursive: true });
    const arquivo = `${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
    await writeFile(path.join(dir, arquivo), corpo, { mode: 0o600 });
    res.status(201).json({ ok: true, arquivo });
  });

  // Consulta restrita ao gestor. Cada download fica na auditoria.
  r.get('/gravacoes', ...soGestor, async (req, res) => {
    const filtro = typeof req.query.usuario === 'string' ? req.query.usuario : null;
    if (filtro && !ID_RE.test(filtro)) return res.status(400).json({ erro: 'Usuário inválido.' });
    const porId = new Map((await U.find({}).toArray()).map((u) => [u._id, u]));
    const ids = filtro ? [filtro] : await subpastas(config.gravacaoDir);
    const itens = [];
    for (const id of ids) {
      for (const g of await listarGravacoes(config.gravacaoDir, id)) itens.push({ ...g, matricula: porId.get(id)?.matricula ?? null, nome: porId.get(id)?.nome ?? null });
    }
    res.json(itens.sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 200));
  });

  r.get('/gravacoes/:usuarioId/:arquivo', ...soGestor, async (req, res) => {
    const { usuarioId, arquivo } = req.params;
    if (!ID_RE.test(usuarioId) || !ARQUIVO_RE.test(arquivo)) return res.status(400).json({ erro: 'Gravação inválida.' });
    const caminho = path.resolve(config.gravacaoDir, usuarioId, arquivo);
    try { await stat(caminho); } catch { return res.status(404).json({ erro: 'Gravação não encontrada.' }); }
    await auditar(db, 'face-gravacao-acessada', { alvoId: usuarioId, arquivo, porMatricula: req.usuario.matricula, ip: req.ip });
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(caminho);
  });

  return r;
}
