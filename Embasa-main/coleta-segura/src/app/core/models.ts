export type Tipo = 'tratada' | 'bruta' | 'efluente';
export type Param = 'ph' | 'temperatura' | 'cloro' | 'turbidez';
export type Leituras = Record<Param, number | null>;

export interface Ponto {
  id: string;
  codigo: string;
  nome: string;
  tipo: Tipo;
  bairro: string;
  endereco: string;
  acesso: string;
  lat: number;
  lng: number;
  distanciaKm: number;
  /** Preenchido quando o ponto foi criado automaticamente a partir de uma água marcada no mapa (OSM). */
  origemOsmId?: string | null;
}

export interface Coleta {
  id: string;
  codigoAmostra: string;
  pontoId: string;
  dataHora: string; // ISO
  tecnico: string;
  matricula: string;
  lat: number;
  lng: number;
  leituras: Leituras;
  observacoes: string;
  foraDaFaixa: Param[];
  temFoto: boolean;
  sincronizada: boolean;
  tecnicoId?: string;
  /** Confirmação de identidade por rosto na sessão (só distância e horário; nenhuma imagem é guardada). */
  verificacaoFacial?: { distancia: number | null; em: string | null; metodo: 'login' | 'demonstracao' } | null;
}

export interface Faixa { min?: number; max?: number }

export const TIPO_ROTULO: Record<Tipo, string> = {
  tratada: 'Tratada',
  bruta: 'Bruta',
  efluente: 'Efluente',
};

export const PARAMS: { key: Param; rotulo: string; unidade: string; limites: [number, number] }[] = [
  { key: 'ph', rotulo: 'pH', unidade: 'pH', limites: [0, 14] },
  { key: 'temperatura', rotulo: 'Temperatura', unidade: '°C', limites: [0, 100] },
  { key: 'cloro', rotulo: 'Cloro residual livre', unidade: 'mg/L', limites: [0, 20] },
  { key: 'turbidez', rotulo: 'Turbidez', unidade: 'uT', limites: [0, 1000] },
];

// Faixas de referência de EXEMPLO (Portaria GM/MS 888/2021 e CONAMA 430/2011).
// Validar e ajustar com o laboratório da Embasa antes de usar em produção.
export const FAIXAS: Record<Tipo, Partial<Record<Param, Faixa>>> = {
  tratada: { ph: { min: 6, max: 9.5 }, cloro: { min: 0.2, max: 5 }, turbidez: { max: 5 } },
  bruta: { ph: { min: 6, max: 9 } },
  efluente: { ph: { min: 5, max: 9 }, temperatura: { max: 40 } },
};

export const OBRIGATORIOS: Record<Tipo, Param[]> = {
  tratada: ['ph', 'temperatura', 'cloro', 'turbidez'],
  bruta: ['ph', 'temperatura'],
  efluente: ['ph', 'temperatura'],
};

export function fmt(n: number | null | undefined, casas = 1): string {
  if (n === null || n === undefined) return '—';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

export function textoFaixa(f: Faixa | undefined, unidade: string): string {
  if (!f) return 'Sem faixa de referência';
  const un = unidade === 'pH' ? '' : ' ' + unidade;
  if (f.min !== undefined && f.max !== undefined) return `Referência ${fmt(f.min)} a ${fmt(f.max)}${un}`;
  if (f.max !== undefined) return `Referência até ${fmt(f.max)}${un}`;
  return `Referência a partir de ${fmt(f.min)}${un}`;
}

export function parametrosForaDaFaixa(tipo: Tipo, l: Leituras): Param[] {
  const faixas = FAIXAS[tipo];
  return (Object.keys(faixas) as Param[]).filter((k) => {
    const v = l[k];
    const f = faixas[k];
    if (v === null || !f) return false;
    return (f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max);
  });
}

export function parseNumero(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function fmtCoord(lat: number, lng: number): string {
  return `${lat.toFixed(4).replace('.', ',')}, ${lng.toFixed(4).replace('.', ',')}`;
}

export function fmtDataHora(iso: string): string {
  const d = new Date(iso);
  const data = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${data} · ${hora}`;
}

// --- Águas do OpenStreetMap (busca via Overpass API) e marcações salvas no servidor ---
export type TipoAgua = 'rio' | 'riacho' | 'lago' | 'reservatorio' | 'outro';
export const TIPO_AGUA_ROTULO: Record<TipoAgua, string> = { rio: 'Rio', riacho: 'Riacho', lago: 'Lago', reservatorio: 'Reservatório', outro: 'Água' };

export interface GeometriaAgua { type: 'LineString' | 'MultiLineString' | 'Polygon'; coordinates: unknown }

/** Resultado bruto de uma busca na Overpass API (ainda não marcado). */
export interface AguaEncontrada {
  osmId: string; nome: string; tipo: TipoAgua; lat: number; lng: number; geometria: GeometriaAgua | null; bairro?: string;
}

/** Água marcada (guardada no MongoDB, compartilhada com toda a equipe). */
export interface AguaMarcada {
  id: string; nome: string; tipo: TipoAgua; lat: number; lng: number; geometria: GeometriaAgua | null;
  osmId: string | null; fonte: 'overpass' | 'manual'; observacao: string; marcadoPor: string; marcadoPorId: string; criadoEm: string;
}
