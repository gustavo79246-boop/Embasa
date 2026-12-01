import { randomInt } from 'node:crypto';

// Sem 0/O, 1/l/I: a senha temporária é lida e digitada por uma pessoa.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

export function gerarSenhaTemporaria(tamanho = 10) {
  return Array.from({ length: tamanho }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
}

const PADROES = {
  tecnico: { setor: 'Monitoramento da qualidade', funcao: 'Coletador · Regionalização', unidade: 'Salvador · Setor 01' },
  gestor: { setor: 'Coordenação de qualidade', funcao: 'Gestor de monitoramento', unidade: 'Salvador · Coordenação' },
};

const limpa = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Senha definida pelo gestor: 8+ caracteres e no máximo 72 bytes (limite do bcrypt). Retorna a mensagem de erro ou null. */
export function erroDeSenha(senha) {
  if (typeof senha !== 'string' || senha.length < 8) return 'A senha precisa ter ao menos 8 caracteres.';
  if (Buffer.byteLength(senha) > 72) return 'A senha pode ter no máximo 72 caracteres.';
  if (senha !== senha.trim()) return 'A senha não pode começar nem terminar com espaço.';
  return null;
}

/**
 * Valida o cadastro de uma pessoa nova. Retorna `{ erro }` ou `{ dados, senha }`: `dados` já normalizados (sem a senha)
 * e `senha` só se o gestor a definiu (senão o servidor gera uma temporária).
 */
export function validarNovoUsuario(c = {}) {
  const matricula = String(c.matricula ?? '').trim();
  if (!/^\d{4,10}$/.test(matricula)) return { erro: 'A matrícula deve ter de 4 a 10 números.' };
  const nome = limpa(c.nome);
  if (nome.length < 3 || nome.length > 80 || !/\p{L}/u.test(nome)) return { erro: 'Informe o nome completo (3 a 80 caracteres).' };
  const email = String(c.email ?? '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'Informe um e-mail válido.' };
  const papel = c.papel;
  if (papel !== 'tecnico' && papel !== 'gestor') return { erro: 'Escolha se a pessoa é técnico ou gestor.' };
  const funcao = limpa(c.funcao) || PADROES[papel].funcao;
  const unidade = limpa(c.unidade) || PADROES[papel].unidade;
  const setor = limpa(c.setor) || PADROES[papel].setor;
  const base = limpa(c.base) || 'Salvador · BA';
  if ([funcao, unidade, setor, base].some((t) => t.length > 80)) return { erro: 'Função, unidade, setor e base podem ter até 80 caracteres.' };
  const informada = typeof c.senha === 'string' && c.senha !== '' ? c.senha : null;
  if (informada !== null) {
    const e = erroDeSenha(informada);
    if (e) return { erro: e };
  }
  return { dados: { matricula, nome, email, papel, setor, funcao, unidade, base }, senha: informada };
}
