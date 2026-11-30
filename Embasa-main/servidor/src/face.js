import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

export const DIM = 128;
export const ACOES = ['piscar', 'virar-esquerda', 'virar-direita'];

/** Descritor facial válido: 128 números finitos e de magnitude plausível. */
export function descritorValido(d) {
  return Array.isArray(d) && d.length === DIM && d.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 5);
}

export function distancia(a, b) {
  let s = 0;
  for (let i = 0; i < DIM; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

/** Menor distância entre o descritor recebido e os cadastrados (usada onde só há 1 amostra de referência). */
export function melhorDistancia(descritor, cadastrados) {
  return Math.min(...cadastrados.map((c) => distancia(descritor, c)));
}

/**
 * Distância robusta: com 3+ amostras cadastradas usa a média das 2 menores (uma amostra ruim sozinha não aprova um
 * estranho); com menos, a menor. É a medida usada na verificação do login e na verificação contínua.
 */
export function distanciaRobusta(descritor, cadastrados) {
  const ds = cadastrados.map((c) => distancia(descritor, c)).sort((a, b) => a - b);
  return ds.length >= 3 ? (ds[0] + ds[1]) / 2 : ds[0];
}

/** Vários quadros do mesmo login: exige maioria dentro do limiar. `dist` é a mediana das distâncias. */
export function veredictoVarios(descritores, cadastrados, limiar) {
  const ds = descritores.map((d) => distanciaRobusta(d, cadastrados)).sort((a, b) => a - b);
  const aprovados = ds.filter((d) => d <= limiar).length;
  return { ok: aprovados > ds.length / 2, dist: ds[Math.floor((ds.length - 1) / 2)] };
}

/** No cadastro, todas as amostras precisam ser da mesma pessoa (evita lixo/rostos misturados). */
export function amostrasConsistentes(lista, maxDist = 0.45) {
  for (let i = 0; i < lista.length; i++) for (let j = i + 1; j < lista.length; j++) if (distancia(lista[i], lista[j]) > maxDist) return false;
  return true;
}

export function novoDesafio(usuarioId) {
  const acao = ACOES[Math.floor(Math.random() * ACOES.length)];
  const token = jwt.sign({ esc: 'desafio', sub: usuarioId, acao, jti: randomUUID() }, config.jwtSecret, { expiresIn: '2m' });
  return { acao, token };
}

/** Confere o desafio e o consome (uso único, gravado no Mongo). Retorna a ação ou lança erro. */
export async function consumirDesafio(db, token, usuarioId) {
  let p;
  try { p = jwt.verify(token, config.jwtSecret); } catch { throw new Error('Desafio expirado. Tente de novo.'); }
  if (p.esc !== 'desafio' || p.sub !== usuarioId) throw new Error('Desafio inválido.');
  try {
    await db.collection('desafios').insertOne({ _id: p.jti, em: new Date() });
  } catch {
    throw new Error('Desafio já utilizado. Tente de novo.');
  }
  return p.acao;
}
