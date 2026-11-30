import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

export const ID_RE = /^[\w-]{1,64}$/;
export const ARQUIVO_RE = /^(\d{13})-[0-9a-f]{8}\.(webm|mp4)$/;

/** Confere os primeiros bytes: WebM/Matroska (1A 45 DF A3) ou MP4 ('ftyp' a partir do byte 4). */
export function detectarTipo(buf) {
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  return null;
}

async function lerDir(dir) {
  try { return await readdir(dir, { withFileTypes: true }); } catch { return []; }
}

export async function subpastas(raiz) {
  return (await lerDir(raiz)).filter((e) => e.isDirectory() && ID_RE.test(e.name)).map((e) => e.name);
}

/** Gravações de uma pessoa, da mais recente para a mais antiga. */
export async function listarGravacoes(raiz, usuarioId, limite = 200) {
  const out = [];
  for (const e of await lerDir(path.join(raiz, usuarioId))) {
    const m = e.isFile() ? ARQUIVO_RE.exec(e.name) : null;
    if (!m) continue;
    const { size } = await stat(path.join(raiz, usuarioId, e.name));
    out.push({ usuarioId, arquivo: e.name, em: new Date(Number(m[1])).toISOString(), bytes: size });
  }
  return out.sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, limite);
}

/** Apaga gravações mais antigas que `dias` (pelo carimbo de data no nome do arquivo) e pastas vazias. Retorna quantas apagou. */
export async function limparAntigas(raiz, dias, agora = Date.now()) {
  const limite = agora - dias * 86_400_000;
  let apagadas = 0;
  for (const id of await subpastas(raiz)) {
    const dir = path.join(raiz, id);
    for (const e of await lerDir(dir)) {
      const m = e.isFile() ? ARQUIVO_RE.exec(e.name) : null;
      if (m && Number(m[1]) < limite) { await rm(path.join(dir, e.name), { force: true }); apagadas++; }
    }
    if ((await lerDir(dir)).length === 0) await rm(dir, { recursive: true, force: true });
  }
  return apagadas;
}
