// Espelha core/models.ts do front. A API é a fonte da verdade para "fora da faixa".
// Faixas de EXEMPLO (Portaria GM/MS 888/2021 e CONAMA 430/2011): validar com o laboratório da Embasa.
export const PARAMS = [
  { key: 'ph', rotulo: 'pH', unidade: 'pH', limites: [0, 14], casas: 1 },
  { key: 'temperatura', rotulo: 'Temperatura', unidade: '°C', limites: [0, 100], casas: 1 },
  { key: 'cloro', rotulo: 'Cloro residual livre', unidade: 'mg/L', limites: [0, 20], casas: 2 },
  { key: 'turbidez', rotulo: 'Turbidez', unidade: 'uT', limites: [0, 1000], casas: 2 },
];
export const PARAM_KEYS = PARAMS.map((p) => p.key);
export const TIPOS = ['tratada', 'bruta', 'efluente'];
export const TIPO_ROTULO = { tratada: 'Tratada', bruta: 'Bruta', efluente: 'Efluente' };

export const FAIXAS = {
  tratada: { ph: { min: 6, max: 9.5 }, cloro: { min: 0.2, max: 5 }, turbidez: { max: 5 } },
  bruta: { ph: { min: 6, max: 9 } },
  efluente: { ph: { min: 5, max: 9 }, temperatura: { max: 40 } },
};
export const OBRIGATORIOS = {
  tratada: ['ph', 'temperatura', 'cloro', 'turbidez'],
  bruta: ['ph', 'temperatura'],
  efluente: ['ph', 'temperatura'],
};

export function parametrosForaDaFaixa(tipo, leituras) {
  const faixas = FAIXAS[tipo] ?? {};
  return Object.keys(faixas).filter((k) => {
    const v = leituras[k];
    const f = faixas[k];
    if (v === null || v === undefined || !f) return false;
    return (f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max);
  });
}

/** Normaliza e valida as leituras. Retorna { leituras } ou { erro }. */
export function validarLeituras(tipo, entrada) {
  const leituras = {};
  for (const p of PARAMS) {
    const bruto = entrada?.[p.key];
    if (bruto === null || bruto === undefined || bruto === '') {
      if (OBRIGATORIOS[tipo].includes(p.key)) return { erro: `${p.rotulo} é obrigatório para água ${tipo}.` };
      leituras[p.key] = null;
      continue;
    }
    const n = Number(bruto);
    if (!Number.isFinite(n) || n < p.limites[0] || n > p.limites[1]) {
      return { erro: `${p.rotulo} inválido (aceito de ${p.limites[0]} a ${p.limites[1]}).` };
    }
    leituras[p.key] = n;
  }
  return { leituras };
}
