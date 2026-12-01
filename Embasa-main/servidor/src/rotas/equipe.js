import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { exigir, exigirPapel } from '../auth.js';
import { auditar } from '../db.js';
import { amostrasConsistentes, consumirDesafio, descritorValido } from '../face.js';
import { erroDeSenha, gerarSenhaTemporaria, validarNovoUsuario } from '../usuarios.js';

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
      ultimoLogin: u.ultimoLogin ?? null, totalColetas: total.get(u._id) ?? 0, senhaTemporaria: !!u.senhaTemporaria,
    })));
  });

  /** Cadastra um técnico ou gestor. O gestor pode definir a senha; sem ela, o servidor gera uma. Só o hash fica guardado. */
  r.post('/', async (req, res) => {
    const v = validarNovoUsuario(req.body);
    if (v.erro) return res.status(400).json({ erro: v.erro });
    const d = v.dados;
    if (await U.findOne({ matricula: d.matricula })) return res.status(409).json({ erro: 'Já existe uma pessoa com esta matrícula.' });
    if (await U.findOne({ email: d.email })) return res.status(409).json({ erro: 'Já existe uma pessoa com este e-mail.' });
    const senha = v.senha ?? gerarSenhaTemporaria();
    try {
      await U.insertOne({
        _id: `u${d.matricula}`, ...d, senhaHash: await bcrypt.hash(senha, 10), senhaTemporaria: true, ativo: true, face: null,
        falhas: 0, bloqueadoAte: null, criadoEm: new Date(), criadoPor: req.usuario.matricula,
      });
    } catch (e) {
      if (e?.code === 11000) return res.status(409).json({ erro: 'Já existe uma pessoa com esta matrícula.' });
      throw e;
    }
    await auditar(db, 'usuario-criado', { matricula: d.matricula, papel: d.papel, porMatricula: req.usuario.matricula, ip: req.ip });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ id: `u${d.matricula}`, matricula: d.matricula, nome: d.nome, papel: d.papel, senhaTemporaria: senha });
  });

  /** Define uma nova senha para alguém (esqueceu, bloqueou...). A pessoa precisa trocá-la no próximo acesso. */
  r.post('/:id/senha', async (req, res) => {
    if (req.params.id === req.usuario._id) return res.status(400).json({ erro: 'Para trocar a sua própria senha, use Perfil → Alterar senha.' });
    const alvo = await U.findOne({ _id: req.params.id });
    if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const informada = typeof req.body?.senha === 'string' && req.body.senha !== '' ? req.body.senha : null;
    if (informada !== null) {
      const e = erroDeSenha(informada);
      if (e) return res.status(400).json({ erro: e });
    }
    const senha = informada ?? gerarSenhaTemporaria();
    await U.updateOne({ _id: alvo._id }, { $set: { senhaHash: await bcrypt.hash(senha, 10), senhaTemporaria: true, falhas: 0, bloqueadoAte: null } });
    await auditar(db, 'senha-redefinida-por-gestor', { matricula: alvo.matricula, porMatricula: req.usuario.matricula, ip: req.ip });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ id: alvo._id, matricula: alvo.matricula, nome: alvo.nome, senhaTemporaria: senha });
  });

  /**
   * Cadastra o rosto de OUTRA pessoa (que está diante da câmera do gestor). A prova de vida é o desafio do próprio gestor.
   * Só vale para quem ainda não tem rosto; para trocar, o gestor reseta antes. Fica na auditoria com quem cadastrou.
   */
  r.post('/:id/cadastrar-face', async (req, res) => {
    const alvo = await U.findOne({ _id: req.params.id });
    if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    if (alvo.face?.descritores?.length) return res.status(409).json({ erro: 'Esta pessoa já tem rosto cadastrado. Resete a biometria antes de cadastrar de novo.' });
    const { descritores, desafio } = req.body ?? {};
    if (!Array.isArray(descritores) || descritores.length < 3 || descritores.length > 10 || !descritores.every(descritorValido)) {
      return res.status(400).json({ erro: 'Envie de 3 a 10 amostras válidas do rosto.' });
    }
    if (!amostrasConsistentes(descritores)) return res.status(422).json({ erro: 'As amostras não parecem ser da mesma pessoa. Refaça com boa iluminação.' });
    try { await consumirDesafio(db, desafio, req.usuario._id); } catch (e) { return res.status(400).json({ erro: e.message }); }
    const agora = new Date();
    await U.updateOne({ _id: alvo._id }, { $set: { face: { descritores, cadastradoEm: agora, atualizadoEm: agora, versao: 1, cadastradoPor: req.usuario.matricula }, faceFalhas: 0 } });
    await auditar(db, 'face-cadastrada-por-gestor', { matricula: alvo.matricula, porMatricula: req.usuario.matricula, ip: req.ip });
    res.json({ ok: true });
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
