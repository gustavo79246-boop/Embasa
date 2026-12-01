import { describe, expect, it } from 'vitest';
import { DetectorDeDesafio, FRONTAL, GIRO_MIN, LUZ_MAX, LUZ_MIN, P2, dicaDeLuz, ear, earOlho, enquadramento, giro, giroBase, luminosidade, olhandoParaTela } from './face-math';

/** Olho sintético com 6 pontos; "abertura" controla a altura em relação à largura. */
const olho = (x0: number, abertura: number): P2[] => [
  { x: x0, y: 0 }, { x: x0 + 3, y: -abertura }, { x: x0 + 7, y: -abertura }, { x: x0 + 10, y: 0 }, { x: x0 + 7, y: abertura }, { x: x0 + 3, y: abertura },
];
/** 68 pontos com olhos nas posições certas e o nariz deslocado de `desvio` (em larguras de olho a olho). */
function rosto(abertura: number, desvio = 0): P2[] {
  const m: P2[] = Array.from({ length: 68 }, () => ({ x: 50, y: 50 }));
  olho(20, abertura).forEach((p, i) => (m[36 + i] = p));
  olho(70, abertura).forEach((p, i) => (m[42 + i] = p));
  m[36] = { x: 20, y: 0 }; m[45] = { x: 80, y: 0 };
  m[30] = { x: 50 + desvio * 60, y: 20 };
  return m;
}

describe('face-math', () => {
  it('EAR cai quando o olho fecha', () => {
    expect(earOlho(olho(0, 3))).toBeGreaterThan(0.5);
    expect(earOlho(olho(0, 0.5))).toBeLessThan(0.15);
    expect(ear(rosto(3))).toBeGreaterThan(ear(rosto(0.5)));
  });

  it('giro é ~0 de frente e muda de sinal conforme o lado', () => {
    expect(Math.abs(giro(rosto(2, 0)))).toBeLessThan(0.01);
    expect(giro(rosto(2, 0.4))).toBeGreaterThan(GIRO_MIN);
    expect(giro(rosto(2, -0.4))).toBeLessThan(-GIRO_MIN);
    expect(FRONTAL).toBeLessThan(GIRO_MIN);
  });

  it('detecta uma piscada (abre → fecha → abre) mas não olho sempre aberto', () => {
    const d = new DetectorDeDesafio('piscar');
    for (let i = 0; i < 10; i++) expect(d.atualizar({ ear: 0.3, giro: 0 })).toBe(false);
    expect(d.atualizar({ ear: 0.08, giro: 0 })).toBe(false);
    expect(d.atualizar({ ear: 0.3, giro: 0 })).toBe(true);
  });

  it('não aceita piscada sem linha de base (primeiros quadros)', () => {
    const d = new DetectorDeDesafio('piscar');
    d.atualizar({ ear: 0.3, giro: 0 });
    d.atualizar({ ear: 0.05, giro: 0 });
    expect(d.atualizar({ ear: 0.3, giro: 0 })).toBe(false);
  });

  it('virar-esquerda exige 2 quadros girados do lado certo', () => {
    const d = new DetectorDeDesafio('virar-esquerda');
    expect(d.atualizar({ ear: 0.3, giro: -0.5 })).toBe(false);
    expect(d.atualizar({ ear: 0.3, giro: 0.4 })).toBe(false);
    expect(d.atualizar({ ear: 0.3, giro: 0.4 })).toBe(true);
    const e = new DetectorDeDesafio('virar-direita');
    e.atualizar({ ear: 0.3, giro: -0.4 });
    expect(e.atualizar({ ear: 0.3, giro: -0.4 })).toBe(true);
  });

  it('enquadramento orienta aproximar, afastar e centralizar', () => {
    expect(enquadramento({ x: 270, y: 190, width: 100, height: 100 }, 640, 480)).toMatch(/Aproxime/);
    expect(enquadramento({ x: 100, y: 50, width: 480, height: 380 }, 640, 480)).toMatch(/Afaste/);
    expect(enquadramento({ x: 20, y: 150, width: 200, height: 200 }, 640, 480)).toMatch(/Centralize/);
    expect(enquadramento({ x: 220, y: 140, width: 200, height: 200 }, 640, 480)).toBeNull();
  });
});

describe('luz do rosto', () => {
  const pixels = (r: number, g: number, b: number, n = 4) => Array.from({ length: n }, () => [r, g, b, 255]).flat();

  it('calcula a luminosidade média dos pixels', () => {
    expect(luminosidade(pixels(0, 0, 0))).toBe(0);
    expect(luminosidade(pixels(255, 255, 255))).toBeCloseTo(255, 3);
    expect(luminosidade([])).toBe(0);
  });

  it('avisa quando a luz é pouca ou forte demais e aceita a faixa boa', () => {
    expect(dicaDeLuz(LUZ_MIN - 1)).toMatch(/Pouca luz/);
    expect(dicaDeLuz(LUZ_MAX + 1)).toMatch(/forte demais/);
    expect(dicaDeLuz(130)).toBeNull();
  });
});

describe('olhar para a tela', () => {
  it('rosto de frente está olhando; cabeça virada para qualquer lado não está', () => {
    expect(olhandoParaTela(0, 0, true)).toBe(true);
    expect(olhandoParaTela(0.19, 0, true)).toBe(true);
    expect(olhandoParaTela(0.25, 0, true)).toBe(false);
    expect(olhandoParaTela(-0.25, 0, true)).toBe(false);
  });

  it('tem histerese: depois de desviar, só volta a olhar com o giro bem mais perto do centro', () => {
    expect(olhandoParaTela(0.18, 0, false)).toBe(false);
    expect(olhandoParaTela(0.14, 0, false)).toBe(true);
  });

  it('respeita a base da pessoa (câmera fora do eixo) e limita essa base', () => {
    expect(giroBase([0.1, 0.12, 0.08])).toBeCloseTo(0.1, 5);
    expect(giroBase([0.9, 0.8, 0.7])).toBe(0.15);
    expect(giroBase([-0.9])).toBe(-0.15);
    expect(giroBase([])).toBe(0);
    expect(olhandoParaTela(0.3, 0.12, true)).toBe(true);
    expect(olhandoParaTela(0.3, 0, true)).toBe(false);
  });
});
