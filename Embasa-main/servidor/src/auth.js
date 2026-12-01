import jwt from 'jsonwebtoken';
import { config } from './config.js';

export function assinarPre(usuario) {
  return jwt.sign({ esc: 'pre', sub: usuario._id }, config.jwtSecret, { expiresIn: '5m' });
}

export function assinarSessao(usuario, faceDistancia) {
  return jwt.sign(
    { esc: 'full', sub: usuario._id, papel: usuario.papel, face: faceDistancia === null ? null : { d: Number(faceDistancia.toFixed(4)), em: new Date().toISOString() } },
    config.jwtSecret,
    { expiresIn: `${config.tokenHoras}h` },
  );
}

/** Middleware: exige token com o escopo pedido ('pre' = senha ok, aguardando rosto; 'full' = sessão completa). */
export function exigir(db, escopo = 'full') {
  const aceitos = Array.isArray(escopo) ? escopo : [escopo];
  return async (req, res, next) => {
    const cab = req.headers.authorization ?? '';
    const token = cab.startsWith('Bearer ') ? cab.slice(7) : null;
    if (!token) return res.status(401).json({ erro: 'Não autenticado.' });
    try {
      const p = jwt.verify(token, config.jwtSecret);
      if (!aceitos.includes(p.esc)) return res.status(401).json({ erro: 'Etapa de autenticação inválida.' });
      const usuario = await db.collection('usuarios').findOne({ _id: p.sub });
      if (!usuario || !usuario.ativo) return res.status(401).json({ erro: 'Usuário inativo.' });
      req.usuario = usuario;
      req.token = p;
      next();
    } catch {
      res.status(401).json({ erro: 'Sessão expirada. Entre novamente.' });
    }
  };
}

export const exigirPapel = (...papeis) => (req, res, next) =>
  papeis.includes(req.usuario.papel) ? next() : res.status(403).json({ erro: 'Acesso restrito ao gestor.' });

/** Dados do usuário que podem ir para o navegador (nunca hash nem descritores). */
export function usuarioPublico(u) {
  return {
    id: u._id, matricula: u.matricula, nome: u.nome, email: u.email, setor: u.setor, funcao: u.funcao,
    base: u.base, unidade: u.unidade, papel: u.papel, faceCadastrada: !!u.face?.descritores?.length, senhaTemporaria: !!u.senhaTemporaria,
  };
}
