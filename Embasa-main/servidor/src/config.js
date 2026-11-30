import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Segredo do JWT: variável de ambiente ou arquivo local gerado na primeira execução.
function segredoJwt() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const arq = path.join(raiz, '.jwt-secret');
  if (existsSync(arq)) return readFileSync(arq, 'utf8').trim();
  const novo = randomBytes(48).toString('hex');
  writeFileSync(arq, novo, { mode: 0o600 });
  return novo;
}

export const config = {
  porta: Number(process.env.PORT ?? 3000),
  mongoUri: process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017',
  mongoDb: process.env.MONGO_DB ?? 'coletasegura',
  jwtSecret: segredoJwt(),
  tokenHoras: Number(process.env.TOKEN_HORAS ?? 8),
  // Distância euclidiana máxima entre descritores faciais (face-api sugere 0,6; 0,5 é mais rígido).
  faceLimiar: Number(process.env.FACE_LIMIAR ?? 0.5),
  // FACE_OBRIGATORIA=false pula a verificação facial para TODOS (só para desenvolvimento/demonstração sem câmera).
  faceObrigatoria: process.env.FACE_OBRIGATORIA !== 'false',
  // FACE_CHAVE_MESTRA: código secreto que, informado junto da senha, pula o rosto só naquele login
  // (mantém a verificação facial normal ligada para quem não conhece a chave). Vazio = recurso desligado.
  faceChaveMestra: process.env.FACE_CHAVE_MESTRA || null,
  // Verificação contínua durante a sessão: um pouco mais tolerante que o login (a pessoa se mexe, a luz muda).
  faceContinuaLimiar: Number(process.env.FACE_LIMIAR_CONTINUA ?? 0.55),
  faceContinuaMaxFalhas: 3, // verificações seguidas com outro rosto => o app bloqueia a tela
  // Gravação de vídeo da câmera durante o uso (FACE_GRAVACAO=false desliga). Fica em disco, por pessoa, e é apagada após GRAVACAO_DIAS.
  gravacaoAtiva: process.env.FACE_GRAVACAO !== 'false',
  gravacaoDias: Number(process.env.GRAVACAO_DIAS ?? 3),
  gravacaoDir: process.env.GRAVACAO_DIR ?? path.join(raiz, 'gravacoes'),
  faceMaxFalhas: 5,
  senhaMaxFalhas: 5,
  bloqueioMin: 5,
  frontDist: process.env.FRONT_DIST ?? path.resolve(raiz, '../coleta-segura/dist/coleta-segura/browser'),
};
