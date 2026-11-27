import { describe, expect, it } from 'vitest';
import { dedupAguas, elementoParaAgua, sanitizarBusca, tipoDoElemento } from './overpass-parse';

describe('overpass-parse', () => {
  it('classifica o tipo de água pelas tags do OSM', () => {
    expect(tipoDoElemento({ waterway: 'river' })).toBe('rio');
    expect(tipoDoElemento({ waterway: 'stream' })).toBe('riacho');
    expect(tipoDoElemento({ landuse: 'reservoir' })).toBe('reservatorio');
    expect(tipoDoElemento({ natural: 'water' })).toBe('lago');
    expect(tipoDoElemento({})).toBe('outro');
  });

  it('descarta elementos sem nome', () => {
    expect(elementoParaAgua({ type: 'way', id: 1, tags: { waterway: 'river' }, geometry: [{ lat: -13, lon: -38 }, { lat: -13.01, lon: -38.01 }] })).toBeNull();
  });

  it('converte um rio (way) em LineString com o centro correto', () => {
    const a = elementoParaAgua({ type: 'way', id: 42, tags: { waterway: 'river', name: 'Rio Joanes' }, geometry: [{ lat: -12.8, lon: -38.3 }, { lat: -12.9, lon: -38.4 }] });
    expect(a?.nome).toBe('Rio Joanes');
    expect(a?.tipo).toBe('rio');
    expect(a?.geometria?.type).toBe('LineString');
    expect(a?.lat).toBeCloseTo(-12.85);
    expect(a?.lng).toBeCloseTo(-38.35);
  });

  it('converte um lago fechado (way natural=water) em Polygon', () => {
    const anel = [{ lat: -13, lon: -38.5 }, { lat: -13, lon: -38.51 }, { lat: -13.01, lon: -38.51 }, { lat: -13, lon: -38.5 }];
    const a = elementoParaAgua({ type: 'way', id: 7, tags: { natural: 'water', name: 'Lagoa X' }, geometry: anel });
    expect(a?.geometria?.type).toBe('Polygon');
  });

  it('junta os segmentos de uma relation (rio dividido em vários membros) em MultiLineString', () => {
    const a = elementoParaAgua({
      type: 'relation', id: 9, tags: { waterway: 'river', name: 'Rio Grande' },
      members: [{ type: 'way', geometry: [{ lat: -13, lon: -38 }, { lat: -13.1, lon: -38.1 }] }, { type: 'way', geometry: [{ lat: -13.1, lon: -38.1 }, { lat: -13.2, lon: -38.2 }] }],
    });
    expect(a?.geometria?.type).toBe('MultiLineString');
  });

  it('sanitiza a busca removendo caracteres que quebrariam a Overpass QL', () => {
    expect(sanitizarBusca('Rio "Joanes"; DROP')).toBe('Rio Joanes DROP');
    expect(sanitizarBusca('a'.repeat(200)).length).toBe(80);
  });

  it('remove osmId duplicado mantendo a primeira ocorrência', () => {
    const base = { tipo: 'rio' as const, lat: 0, lng: 0, geometria: null };
    const r = dedupAguas([{ ...base, osmId: 'way/1', nome: 'A' }, { ...base, osmId: 'way/1', nome: 'A de novo' }, { ...base, osmId: 'way/2', nome: 'B' }]);
    expect(r.map((x) => x.nome)).toEqual(['A', 'B']);
  });
});
