import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { assinarPre, assinarSessao, exigir, usuarioPublico } from '../auth.js';
import { auditar } from '../db.js';
import { amostrasConsistentes, consumirDesafio, descritorValido, melhorDistancia, novoDesafio, veredictoVarios } from '../face.js';

const HASH_FALSO = bcrypt.hashSync('nao-existe', 10); // iguala o tempo de resposta quando a matrícula não existe

export function rotasAuth(db, config) {
  const r = Router();
  const U = db.collection('usuarios');
  const ip = (req) => req.ip;
  const bloqueado = (u) => u.bloqueadoAte && new Date(u.bloqueadoAte) > new Date();
  const minutosRestantes = (u) => Math.max(1, Math.ceil((new Date(u.bloqueadoAte) - new Date()) / 60000));

  async function registrarFalha(u, campo, tipo, req) {
    const n = (u[campo] ?? 0) + 1;
    const lock = n >= (campo === 'falhas' ? config.senhaMaxFalhas : config.faceMaxFalhas);
    await U.updateOne({ _id: u._id }, { $set: lock ? { [campo]: 0, bloqueadoAte: new Date(Date.now() + config.bloqueioMin * 60000) } : { [campo]: n } });
    await auditar(db, tipo, { matricula: u.matricula, ip: ip(req), bloqueou: lock });
    return { lock, restantes: Math.max(0, (campo === 'falhas' ? config.senhaMaxFalhas : config.faceMaxFalhas) - n) };
  }

  r.post('/login', async (req, res) => {
    const matricula = String(req.body?.matricula ?? '').trim();
    const senha = String(req.body?.senha ?? '');
    const chave = String(req.body?.chaveMestra ?? '');
    if (!matricula || !senha) return res.status(400).json({ erro: 'Informe matrícula e senha.' });
    const u = await U.findOne({ matricula });
    if (u && bloqueado(u)) return res.status(429).json({ erro: `Muitas tentativas. Tente de novo em ${minutosRestantes(u)} min.` });
    const ok = await bcrypt.compare(senha, u?.senhaHash ?? HASH_FALSO);
    if (!u || !u.ativo || !ok) {
      if (u) await registrarFalha(u, 'falhas', 'login-senha-falhou', req);
      else await auditar(db, 'login-senha-falhou', { matricula, ip: ip(req) });
      return res.status(401).json({ erro: 'Matrícula ou senha incorretas. Confira os dados e tente de novo.' });
    }
    await U.updateOne({ _id: u._id }, { $set: { falhas: 0 } });
    await auditar(db, 'login-senha-ok', { matricula, ip: ip(req) });
    // Chave mestra: pula o rosto SÓ neste login (não desliga a verificação facial para os demais).
    if (config.faceChaveMestra && chave) {
      if (chave !== config.faceChaveMestra) {
        await registrarFalha(u, 'falhas', 'chave-mestra-errada', req);
        return res.status(401).json({ erro: 'Chave mestra incorreta.' });
      }
      await U.updateOne({ _id: u._id }, { $set: { ultimoLogin: new Date() } });
      await auditar(db, 'login-chave-mestra', { matricula, ip: ip(req) });
      return res.json({ etapa: 'ok', token: assinarSessao(u, null), usuario: usuarioPublico(u), nome: u.nome });
    }
    if (!config.faceObrigatoria) {
      // Modo sem rosto: a sessão sai direto, marcada como NÃO verificada por biometria.
      await U.updateOne({ _id: u._id }, { $set: { ultimoLogin: new Date() } });
      await auditar(db, 'login-sem-face', { matricula, ip: ip(req) });
      return res.json({ etapa: 'ok', token: assinarSessao(u, null), usuario: usuarioPublico(u), nome: u.nome });
    }
    res.json({ etapa: u.face?.descritores?.length ? 'face-verificar' : 'face-cadastrar', preToken: assinarPre(u), nome: u.nome });
  });

  // Desafio de presença aleatório (piscar / virar o rosto), de uso único.
  r.get('/face/desafio', exigir(db, ['pre', 'full']), (req, res) => res.json(novoDesafio(req.usuario._id)));

  r.post('/face/verificar', exigir(db, 'pre'), async (req, res) => {
    const u = req.usuario;
    if (bloqueado(u)) return res.status(429).json({ erro: `Muitas tentativas. Tente de novo em ${minutosRestantes(u)} min.` });
    if (!u.face?.descritores?.length) return res.status(409).json({ erro: 'Biometria facial ainda não cadastrada.' });
    // Aceita um quadro (`descritor`) ou vários (`descritores`, até 5): com vários, vale a maioria.
    const { descritor, descritores, desafio } = req.body ?? {};
    const lista = Array.isArray(descritores) ? descritores : [descritor];
    if (lista.length < 1 || lista.length > 5 || !lista.every(descritorValido)) return res.status(400).json({ erro: 'Dados do rosto inválidos.' });
    try { await consumirDesafio(db, desafio, u._id); } catch (e) { return res.status(400).json({ erro: e.message }); }
    const { ok, dist } = veredictoVarios(lista, u.face.descritores, config.faceLimiar);
    if (!ok) {
      const { lock, restantes } = await registrarFalha(u, 'faceFalhas', 'face-recusada', req);
      return res.status(401).json({ erro: lock ? `Rosto não reconhecido. Acesso bloqueado por ${config.bloqueioMin} min.` : `Rosto não reconhecido. Restam ${restantes} tentativa(s).` });
    }
    await U.updateOne({ _id: u._id }, { $set: { faceFalhas: 0, ultimoLogin: new Date() } });
    await auditar(db, 'face-ok', { matricula: u.matricula, ip: ip(req) });
    res.json({ token: assinarSessao(u, dist), usuario: usuarioPublico(u) });
  });

  r.post('/face/cadastrar', exigir(db, ['pre', 'full']), async (req, res) => {
    const u = req.usuario;
    const { descritores, desafio } = req.body ?? {};
    if (!Array.isArray(descritores) || descritores.length < 3 || descritores.length > 10 || !descritores.every(descritorValido)) {
      return res.status(400).json({ erro: 'Envie de 3 a 10 amostras válidas do rosto.' });
    }
    if (!amostrasConsistentes(descritores)) return res.status(422).json({ erro: 'As amostras não parecem ser da mesma pessoa. Refaça o cadastro com boa iluminação.' });
    const jaTem = !!u.face?.descritores?.length;
    // Só com a senha (etapa 'pre') não se troca um rosto já cadastrado; com sessão completa só se for a mesma pessoa.
    if (jaTem && req.token.esc === 'pre') return res.status(409).json({ erro: 'Já existe biometria cadastrada. Use a verificação facial.' });
    if (jaTem && melhorDistancia(descritores[0], u.face.descritores) > config.faceLimiar) {
      return res.status(403).json({ erro: 'Este rosto não confere com o cadastrado. Para trocar de pessoa, peça ao gestor para resetar a biometria.' });
    }
    try { await consumirDesafio(db, desafio, u._id); } catch (e) { return res.status(400).json({ erro: e.message }); }
    const agora = new Date();
    await U.updateOne({ _id: u._id }, { $set: { face: { descritores, cadastradoEm: u.face?.cadastradoEm ?? agora, atualizadoEm: agora, versao: 1 }, faceFalhas: 0, ultimoLogin: agora } });
    await auditar(db, jaTem ? 'face-atualizada' : 'face-cadastrada', { matricula: u.matricula, ip: ip(req) });
    const atualizado = await U.findOne({ _id: u._id });
    res.json({ token: assinarSessao(atualizado, 0), usuario: usuarioPublico(atualizado) });
  });

  r.get('/eu', exigir(db), (req, res) => res.json({ usuario: usuarioPublico(req.usuario) }));

  r.post('/sair', exigir(db), async (req, res) => {
    await auditar(db, 'logout', { matricula: req.usuario.matricula, ip: ip(req) });
    res.json({ ok: true });
  });

  r.post('/senha', exigir(db), async (req, res) => {
    const { atual, nova } = req.body ?? {};
    if (typeof nova !== 'string' || nova.length < 8) return res.status(400).json({ erro: 'A nova senha precisa ter ao menos 8 caracteres.' });
    if (!(await bcrypt.compare(String(atual ?? ''), req.usuario.senhaHash))) return res.status(403).json({ erro: 'Senha atual incorreta.' });
    if (nova === atual) return res.status(400).json({ erro: 'A nova senha deve ser diferente da atual.' });
    await U.updateOne({ _id: req.usuario._id }, { $set: { senhaHash: await bcrypt.hash(nova, 10), senhaTemporaria: false } });
    await auditar(db, 'senha-alterada', { matricula: req.usuario.matricula, ip: ip(req) });
    res.json({ ok: true });
  });

  // Não há serviço de e-mail integrado: o pedido fica registrado para a equipe de TI tratar.
  r.post('/recuperar', async (req, res) => {
    await auditar(db, 'recuperacao-solicitada', { matricula: String(req.body?.matricula ?? '').slice(0, 20), ip: ip(req) });
    res.json({ ok: true });
  });

  return r;
}
