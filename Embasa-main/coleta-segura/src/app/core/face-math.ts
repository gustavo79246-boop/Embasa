// Matemática do reconhecimento facial no navegador, sem dependência de câmera (testável).
export interface P2 { x: number; y: number }
export type Acao = 'piscar' | 'virar-esquerda' | 'virar-direita';

const dist = (a: P2, b: P2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Eye Aspect Ratio de um olho com 6 pontos (p1..p6 na ordem do modelo de 68 pontos). */
export function earOlho(p: P2[]): number {
  return (dist(p[1], p[5]) + dist(p[2], p[4])) / (2 * dist(p[0], p[3]));
}

/** EAR médio dos dois olhos a partir dos 68 pontos. Cai bastante quando a pessoa pisca. */
export function ear(marcos: P2[]): number {
  return (earOlho(marcos.slice(36, 42)) + earOlho(marcos.slice(42, 48))) / 2;
}

/**
 * Giro horizontal do rosto: deslocamento do nariz em relação ao meio dos olhos, na escala da distância entre os
 * cantos externos dos olhos. ~0 de frente; positivo = nariz à direita da imagem (pessoa virou para a SUA esquerda).
 */
export function giro(marcos: P2[]): number {
  const e1 = marcos[36]; const e2 = marcos[45]; const nariz = marcos[30];
  const largura = Math.abs(e2.x - e1.x) || 1;
  return (nariz.x - (e1.x + e2.x) / 2) / largura;
}

export const FRONTAL = 0.12;
export const GIRO_MIN = 0.28;

export const TEXTO_ACAO: Record<Acao, string> = {
  piscar: 'Pisque os olhos uma vez',
  'virar-esquerda': 'Vire devagar o rosto para a sua esquerda',
  'virar-direita': 'Vire devagar o rosto para a sua direita',
};

/** Acompanha quadro a quadro se a pessoa executou o desafio de presença pedido pelo servidor. */
export class DetectorDeDesafio {
  private recentes: number[] = [];
  private fechado = 0;
  private girando = 0;
  concluido = false;

  constructor(readonly acao: Acao) {}

  atualizar(q: { ear: number; giro: number }): boolean {
    if (this.concluido) return true;
    if (this.acao === 'piscar') {
      const base = this.linhaDeBase();
      if (this.recentes.length >= 6 && base > 0.15) {
        if (q.ear < base * 0.74) this.fechado++;
        else {
          if (this.fechado >= 1 && q.ear > base * 0.85) this.concluido = true;
          this.fechado = 0;
        }
      }
      if (q.ear > 0) { this.recentes.push(q.ear); if (this.recentes.length > 20) this.recentes.shift(); }
    } else {
      const certo = this.acao === 'virar-esquerda' ? q.giro > GIRO_MIN : q.giro < -GIRO_MIN;
      this.girando = certo ? this.girando + 1 : 0;
      if (this.girando >= 2) this.concluido = true;
    }
    return this.concluido;
  }

  /** Olho aberto típico: percentil 80 dos últimos quadros (ignora os quadros de olho fechado). */
  private linhaDeBase(): number {
    if (!this.recentes.length) return 0;
    const o = [...this.recentes].sort((a, b) => a - b);
    return o[Math.floor(o.length * 0.8)];
  }
}

/** O rosto está bem enquadrado? Retorna a instrução ou null se estiver ótimo. */
export function enquadramento(caixa: { x: number; y: number; width: number; height: number }, larguraVideo: number, alturaVideo: number): string | null {
  const proporcao = caixa.width / larguraVideo;
  const cx = (caixa.x + caixa.width / 2) / larguraVideo;
  const cy = (caixa.y + caixa.height / 2) / alturaVideo;
  if (proporcao < 0.22) return 'Aproxime o rosto da câmera';
  if (proporcao > 0.7) return 'Afaste um pouco o rosto';
  if (Math.abs(cx - 0.5) > 0.2 || Math.abs(cy - 0.5) > 0.22) return 'Centralize o rosto na moldura';
  return null;
}

export const LUZ_MIN = 55;
export const LUZ_MAX = 225;

/** Luminosidade média (0–255) de pixels RGBA (ex.: o recorte do rosto no canvas). */
export function luminosidade(rgba: ArrayLike<number>): number {
  const n = Math.floor(rgba.length / 4);
  let soma = 0;
  for (let i = 0; i < n; i++) soma += 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return n ? soma / n : 0;
}

/** Luz ruim deixa o descritor instável (falsos "rosto diferente"). Retorna a instrução ou null se estiver boa. */
export function dicaDeLuz(media: number): string | null {
  if (media < LUZ_MIN) return 'Pouca luz. Procure um lugar mais iluminado';
  if (media > LUZ_MAX) return 'Luz forte demais. Evite ficar de frente para janela ou lâmpada';
  return null;
}

export const OLHAR_LIMITE = 0.2; // desvio de giro acima disso = cabeça virada para o lado
export const OLHAR_VOLTA = 0.15; // para voltar a "olhando" o desvio precisa cair abaixo disso (evita piscar)
export const OLHAR_BASE_MAX = 0.15;

/** Giro "normal" da pessoa diante da câmera (câmera fora do eixo): mediana das amostras, limitada a ±OLHAR_BASE_MAX. */
export function giroBase(amostras: number[]): number {
  if (amostras.length === 0) return 0;
  const o = [...amostras].sort((a, b) => a - b);
  const m = o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2;
  return Math.max(-OLHAR_BASE_MAX, Math.min(OLHAR_BASE_MAX, m));
}

/** A cabeça está voltada para a tela? Só vale o giro lateral (olhar para baixo, para o celular, é normal). */
export function olhandoParaTela(giroAtual: number, base: number, jaOlhando: boolean): boolean {
  return Math.abs(giroAtual - base) <= (jaOlhando ? OLHAR_LIMITE : OLHAR_VOLTA);
}
