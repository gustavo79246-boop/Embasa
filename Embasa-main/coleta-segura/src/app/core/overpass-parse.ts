import { AguaEncontrada, GeometriaAgua, TipoAgua } from './models';

/** Elemento como a Overpass API devolve quando a consulta termina em "out geom;" (geometria já embutida). */
export interface ElementoOverpass {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  lat?: number; lon?: number;
  geometry?: { lat: number; lon: number }[];
  members?: { type: string; geometry?: { lat: number; lon: number }[] }[];
}

export function tipoDoElemento(tags: Record<string, string>): TipoAgua {
  const w = tags['waterway'];
  if (w === 'river') return 'rio';
  if (w === 'stream' || w === 'canal' || w === 'ditch' || w === 'drain') return 'riacho';
  if (tags['landuse'] === 'reservoir' || tags['water'] === 'reservoir') return 'reservatorio';
  if (tags['natural'] === 'water' || tags['water']) return 'lago';
  return 'outro';
}

function centro(linhas: { lat: number; lon: number }[][]): { lat: number; lng: number } | null {
  let sLat = 0; let sLng = 0; let n = 0;
  for (const l of linhas) for (const p of l) { sLat += p.lat; sLng += p.lon; n++; }
  return n ? { lat: sLat / n, lng: sLng / n } : null;
}

/** Converte um elemento da Overpass API (com geometria embutida) no formato usado pelo mapa. Sem nome, descarta. */
export function elementoParaAgua(e: ElementoOverpass): AguaEncontrada | null {
  const tags = e.tags ?? {};
  const nome = tags['name']?.trim();
  if (!nome) return null;
  const tipo = tipoDoElemento(tags);
  let geometria: GeometriaAgua | null = null;
  let linhas: { lat: number; lon: number }[][] = [];
  if (e.type === 'way' && e.geometry?.length) linhas = [e.geometry];
  else if (e.type === 'relation' && e.members?.length) linhas = e.members.filter((m) => m.geometry?.length).map((m) => m.geometry!);
  if (linhas.length) {
    const coordsPorLinha = linhas.map((l) => l.map((p) => [p.lon, p.lat] as [number, number]));
    const fechado = linhas.length === 1 && linhas[0].length > 3 &&
      linhas[0][0].lat === linhas[0][linhas[0].length - 1].lat && linhas[0][0].lon === linhas[0][linhas[0].length - 1].lon;
    const ehArea = !!(tags['natural'] === 'water' || tags['landuse'] === 'reservoir' || tags['water'] || fechado);
    geometria = ehArea && linhas.length === 1 ? { type: 'Polygon', coordinates: [coordsPorLinha[0]] }
      : linhas.length > 1 ? { type: 'MultiLineString', coordinates: coordsPorLinha }
      : { type: 'LineString', coordinates: coordsPorLinha[0] };
  }
  const c = linhas.length ? centro(linhas) : e.lat !== undefined && e.lon !== undefined ? { lat: e.lat, lng: e.lon } : null;
  if (!c) return null;
  const bairro = tags['addr:suburb'] ?? tags['addr:neighbourhood'] ?? tags['addr:city'];
  return { osmId: `${e.type}/${e.id}`, nome, tipo, lat: c.lat, lng: c.lng, geometria, ...(bairro ? { bairro } : {}) };
}

/** Remove o que poderia quebrar a Overpass QL; a busca por nome vira um regex dentro da query. */
export function sanitizarBusca(texto: string): string {
  return texto.replace(/["\\[\]{}();]/g, '').trim().slice(0, 80);
}

export function dedupAguas(lista: AguaEncontrada[]): AguaEncontrada[] {
  const vistos = new Set<string>();
  return lista.filter((a) => (vistos.has(a.osmId) ? false : (vistos.add(a.osmId), true)));
}
