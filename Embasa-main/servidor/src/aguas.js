// Validação e normalização das "águas marcadas" (rios, lagos, riachos e reservatórios do OpenStreetMap
// que o técnico encontrou via Overpass API e decidiu marcar no mapa do ColetaSegura).
export const TIPOS_AGUA = ['rio', 'riacho', 'lago', 'reservatorio', 'outro'];
const MAX_PONTOS_GEOMETRIA = 3000;
const MAX_ANEIS = 40;

function coordValida(c) {
  return Array.isArray(c) && c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180;
}

/** Aceita apenas LineString, Polygon ou MultiLineString com coordenadas [lng,lat] válidas, dentro de um limite de tamanho. */
function geometriaValida(g) {
  if (g === null || g === undefined) return true;
  if (typeof g !== 'object' || !g.type || !Array.isArray(g.coordinates)) return false;
  let aneis;
  if (g.type === 'LineString') aneis = [g.coordinates];
  else if (g.type === 'MultiLineString') aneis = g.coordinates;
  else if (g.type === 'Polygon') aneis = g.coordinates;
  else return false;
  if (!Array.isArray(aneis) || aneis.length === 0 || aneis.length > MAX_ANEIS) return false;
  let total = 0;
  for (const anel of aneis) {
    if (!Array.isArray(anel)) return false;
    total += anel.length;
    if (total > MAX_PONTOS_GEOMETRIA) return false;
    for (const c of anel) if (!coordValida(c)) return false;
  }
  return true;
}

/** Valida o corpo de uma marcação de água. Retorna { dado } ou { erro }. */
export function validarAgua(b) {
  const nome = String(b?.nome ?? '').trim().slice(0, 150);
  if (!nome) return { erro: 'Informe o nome da água.' };
  const tipo = TIPOS_AGUA.includes(b?.tipo) ? b.tipo : 'outro';
  const lat = Number(b?.lat); const lng = Number(b?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { erro: 'Coordenadas inválidas.' };
  if (!geometriaValida(b?.geometria)) return { erro: 'Geometria inválida ou grande demais para marcar.' };
  const osmId = b?.osmId === undefined || b?.osmId === null ? null : String(b.osmId).slice(0, 40);
  const fonte = b?.fonte === 'manual' ? 'manual' : 'overpass';
  return { dado: { nome, tipo, lat, lng, geometria: b?.geometria ?? null, osmId, fonte, observacao: String(b?.observacao ?? '').trim().slice(0, 300) } };
}
