import { Router } from 'express';
import { exigir, exigirPapel } from '../auth.js';
import { auditar } from '../db.js';

export function rotasEquipe(db) {
  const r = Router();
  r.use(exigir(db), exigirPapel('gestor'));
  const U = db.collection('usuarios');

  r.get('/', async (_req, res) => {
    const lista = await U.find({}).toArray();
    const coletas = await db.collection('coletas').find({}).toArray();
    const total = new Map();
    for (const c of coletas) total.set(c.tecnicoId, (total.get(c.tecnicoId) ?? 0) + 1);
    res.json(lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((u) => ({
      id: u._id, matricula: u.matricula, nome: u.nome, email: u.email, funcao: u.funcao, unidade: u.unidade, papel: u.papel,
      ativo: u.ativo, faceCadastrada: !!u.face?.descritores?.length, faceAtualizadaEm: u.face?.atualizadoEm ?? null,
      ultimoLogin: u.ultimoLogin ?? null, totalColetas: total.get(u._id) ?? 0,
    })));
  });

  r.post('/:id/resetar-face', async (req, res) => {
    const alvo = await U.findOne({ _id: req.params.id });
    if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    await U.updateOne({ _id: alvo._id }, { $set: { face: null, faceFalhas: 0, bloqueadoAte: null } });
    await auditar(db, 'face-resetada', { matricula: alvo.matricula, porMatricula: req.usuario.matricula, ip: req.ip });
    res.json({ ok: true });
  });

  r.post('/:id/ativo', async (req, res) => {
    if (req.params.id === req.usuario._id) return res.status(400).json({ erro: 'Você não pode desativar a própria conta.' });
    const alvo = await U.findOne({ _id: req.params.id });
    if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const ativo = !!req.body?.ativo;
    await U.updateOne({ _id: alvo._id }, { $set: { ativo } });
    await auditar(db, ativo ? 'usuario-ativado' : 'usuario-desativado', { matricula: alvo.matricula, porMatricula: req.usuario.matricula, ip: req.ip });
    res.json({ ok: true });
  });

  return r;
}
