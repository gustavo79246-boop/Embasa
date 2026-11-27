import { FAIXAS, PARAMS, PARAM_KEYS, TIPOS, TIPO_ROTULO } from './referencias.js';
import { DIA_MS, diaLocal, horaLocal, inicioDiaMs, somarDias } from './tempo.js';

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (a, b) => (b ? (a / b) * 100 : null);
const r1 = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);
const r2 = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);
const conforme = (c) => !c.foraDaFaixa?.length;

/**
 * Período analisado em dias locais inteiros.
 * Com `de` e `ate` (AAAA-MM-DD) usa o intervalo; senão, os últimos `periodo` dias até hoje.
 * O período anterior tem o mesmo tamanho e termina no dia anterior ao início.
 */
export function resolverPeriodo({ periodo, de, ate } = {}, agora = new Date()) {
  const hoje = diaLocal(agora.getTime());
  let fim = ate ?? hoje;
  let ini;
  if (de) ini = de;
  else ini = somarDias(fim, -((Number(periodo) || 30) - 1));
  if (ini > fim) [ini, fim] = [fim, ini];
  const dias = Math.round((inicioDiaMs(fim) - inicioDiaMs(ini)) / DIA_MS) + 1;
  const antFim = somarDias(ini, -1);
  const antIni = somarDias(antFim, -(dias - 1));
  return {
    de: ini, ate: fim, dias, anterior: { de: antIni, ate: antFim },
    ini_ms: inicioDiaMs(ini), fim_ms: inicioDiaMs(fim) + DIA_MS,
    antIni_ms: inicioDiaMs(antIni), antFim_ms: inicioDiaMs(antFim) + DIA_MS,
  };
}

function kpi(lista, totalPontos) {
  const total = lista.length;
  const conformes = lista.filter(conforme).length;
  const cobertos = new Set(lista.map((c) => c.pontoId)).size;
  const out = {
    total, conformes, alertas: total - conformes,
    conformidade: r1(pct(conformes, total)),
    pontosCobertos: cobertos, cobertura: r1(pct(cobertos, totalPontos)),
    verificadas: lista.filter((c) => c.verificacaoFacial).length,
  };
  out.verificacaoPct = r1(pct(out.verificadas, total));
  for (const k of PARAM_KEYS) out['media_' + k] = r2(media(lista.map((c) => c.leituras?.[k]).filter((v) => v !== null && v !== undefined)));
  return out;
}

/** Agrega os dados dos dois períodos num único objeto pronto para o painel e para o Excel. */
export function calcularPainel({ coletas, pontos, periodo, param = 'ph', agora = new Date() }) {
  const P = resolverPeriodo(periodo, agora);
  const pontoPor = new Map(pontos.map((p) => [p._id, p]));
  const lista = coletas
    .map((c) => ({ ...c, _t: Date.parse(c.dataHora) }))
    .filter((c) => pontoPor.has(c.pontoId));
  const atual = lista.filter((c) => c._t >= P.ini_ms && c._t < P.fim_ms);
  const anterior = lista.filter((c) => c._t >= P.antIni_ms && c._t < P.antFim_ms);
  const info = PARAMS.find((p) => p.key === param) ?? PARAMS[0];

  // --- Série diária (atual x anterior, alinhadas pelo índice do dia) ---
  const serieDiaria = [];
  const idxAtual = new Map();
  const idxAnt = new Map();
  for (let i = 0; i < P.dias; i++) {
    const dia = somarDias(P.de, i);
    const diaAnt = somarDias(P.anterior.de, i);
    idxAtual.set(dia, i);
    idxAnt.set(diaAnt, i);
    serieDiaria.push({ dia, diaAnterior: diaAnt, atual: { total: 0, conformes: 0, soma: 0, n: 0 }, anterior: { total: 0, conformes: 0, soma: 0, n: 0 } });
  }
  const acumula = (alvo, c) => {
    alvo.total++;
    if (conforme(c)) alvo.conformes++;
    const v = c.leituras?.[info.key];
    if (v !== null && v !== undefined) { alvo.soma += v; alvo.n++; }
  };
  for (const c of atual) acumula(serieDiaria[idxAtual.get(diaLocal(c._t))].atual, c);
  for (const c of anterior) acumula(serieDiaria[idxAnt.get(diaLocal(c._t))].anterior, c);
  const fechar = (o) => ({ total: o.total, conformes: o.conformes, media: o.n ? r2(o.soma / o.n) : null });
  const serie = serieDiaria.map((d) => ({ dia: d.dia, diaAnterior: d.diaAnterior, atual: fechar(d.atual), anterior: fechar(d.anterior) }));

  // --- Por tipo ---
  const porTipo = TIPOS.map((tipo) => {
    const a = atual.filter((c) => pontoPor.get(c.pontoId).tipo === tipo);
    const b = anterior.filter((c) => pontoPor.get(c.pontoId).tipo === tipo);
    const ca = a.filter(conforme).length;
    const cb = b.filter(conforme).length;
    return { tipo, rotulo: TIPO_ROTULO[tipo], total: a.length, conformes: ca, conformidade: r1(pct(ca, a.length)), totalAnterior: b.length, conformidadeAnterior: r1(pct(cb, b.length)) };
  });

  // --- Por ponto (risco 0-100: 60% taxa fora da faixa + 25% tempo sem coleta + 15% reincidência) ---
  const agoraMs = agora.getTime();
  const porPonto = pontos.map((p) => {
    const a = atual.filter((c) => c.pontoId === p._id);
    const b = anterior.filter((c) => c.pontoId === p._id);
    const todas = lista.filter((c) => c.pontoId === p._id).sort((x, y) => y._t - x._t);
    const ultima = todas[0] ?? null;
    const diasSem = ultima ? Math.floor((agoraMs - ultima._t) / DIA_MS) : null;
    const fora = a.length - a.filter(conforme).length;
    const reinc = todas.length >= 2 && !conforme(todas[0]) && !conforme(todas[1]);
    const taxaFora = a.length ? fora / a.length : 0;
    const recencia = diasSem === null ? 1 : Math.min(diasSem / 14, 1);
    const linha = {
      pontoId: p._id, codigo: p.codigo, nome: p.nome, tipo: p.tipo, bairro: p.bairro,
      total: a.length, foraDaFaixa: fora, conformidade: r1(pct(a.length - fora, a.length)),
      totalAnterior: b.length, conformidadeAnterior: r1(pct(b.length - b.filter((c) => !conforme(c)).length, b.length)),
      ultimaColeta: ultima?.dataHora ?? null, diasSemColeta: diasSem, reincidente: reinc,
      risco: Math.round(60 * taxaFora + 25 * recencia + 15 * (reinc ? 1 : 0)),
    };
    for (const k of PARAM_KEYS) {
      linha['media_' + k] = r2(media(a.map((c) => c.leituras?.[k]).filter((v) => v !== null && v !== undefined)));
      linha['mediaAnterior_' + k] = r2(media(b.map((c) => c.leituras?.[k]).filter((v) => v !== null && v !== undefined)));
    }
    return linha;
  });

  // --- Por técnico ---
  const nomes = new Map();
  for (const c of lista) nomes.set(c.tecnicoId ?? c.matricula, { nome: c.tecnico, matricula: c.matricula });
  const porTecnico = [...nomes].map(([id, t]) => {
    const a = atual.filter((c) => (c.tecnicoId ?? c.matricula) === id);
    const b = anterior.filter((c) => (c.tecnicoId ?? c.matricula) === id);
    const ca = a.filter(conforme).length;
    return {
      tecnicoId: id, nome: t.nome, matricula: t.matricula, total: a.length, totalAnterior: b.length,
      conformidade: r1(pct(ca, a.length)), conformidadeAnterior: r1(pct(b.filter(conforme).length, b.length)),
      pontosDistintos: new Set(a.map((c) => c.pontoId)).size,
      comFoto: r1(pct(a.filter((c) => c.temFoto).length, a.length)),
      verificadas: r1(pct(a.filter((c) => c.verificacaoFacial).length, a.length)),
    };
  }).sort((x, y) => y.total - x.total);

  // --- Distribuição por hora ---
  const horas = Array(24).fill(0);
  for (const c of atual) horas[horaLocal(c._t)]++;

  // --- Parâmetro ao longo do tempo + faixa de referência (só quando há um único tipo) ---
  const tipos = [...new Set(pontos.map((p) => p.tipo))];
  const limites = tipos.length === 1 ? FAIXAS[tipos[0]]?.[info.key] ?? null : null;

  // --- Mapa de calor: conformidade por ponto x semana (blocos de 7 dias terminando no último dia) ---
  const nSem = Math.min(Math.max(Math.ceil(P.dias / 7), 1), 13);
  const semanas = [];
  for (let s = nSem - 1; s >= 0; s--) {
    const fimDia = somarDias(P.ate, -7 * s);
    const iniDia = somarDias(fimDia, -6);
    semanas.push({ rotulo: iniDia.slice(8) + '/' + iniDia.slice(5, 7), ini: inicioDiaMs(iniDia), fim: inicioDiaMs(fimDia) + DIA_MS });
  }
  const mapaCalor = {
    semanas: semanas.map((s) => s.rotulo),
    linhas: pontos.map((p) => ({
      pontoId: p._id, nome: p.nome,
      valores: semanas.map((s) => {
        const xs = lista.filter((c) => c.pontoId === p._id && c._t >= s.ini && c._t < s.fim);
        return xs.length ? { pct: r1(pct(xs.filter(conforme).length, xs.length)), n: xs.length } : null;
      }),
    })),
  };

  const kA = kpi(atual, pontos.length);
  const kB = kpi(anterior, pontos.length);
  return {
    periodo: { de: P.de, ate: P.ate, dias: P.dias, anterior: P.anterior },
    kpis: { atual: kA, anterior: kB },
    serieDiaria: serie, porTipo, porPonto, porTecnico, horas, mapaCalor,
    parametro: { key: info.key, rotulo: info.rotulo, unidade: info.unidade, limites },
    insights: gerarInsights({ kA, kB, porPonto, porTecnico, porTipo, pontos, P }),
    _atual: atual, _anterior: anterior,
  };
}

function gerarInsights({ kA, kB, porPonto, porTecnico, pontos, P }) {
  const out = [];
  const n = (x) => String(x).replace('.', ',');
  if (kA.total === 0) return [{ nivel: 'alerta', titulo: 'Sem coletas no período', texto: 'Nenhum registro foi encontrado com os filtros escolhidos.' }];

  // 1. Conformidade geral
  if (kA.conformidade !== null && kB.conformidade !== null) {
    const d = r1((kA.conformes / kA.total - kB.conformes / kB.total) * 100);
    if (d <= -3) out.push({ nivel: d <= -10 ? 'critico' : 'alerta', titulo: 'Conformidade em queda', texto: `A conformidade caiu ${n(Math.abs(d))} p.p. (de ${n(kB.conformidade)}% para ${n(kA.conformidade)}%) em relação aos ${P.dias} dias anteriores.` });
    else if (d >= 3) out.push({ nivel: 'ok', titulo: 'Conformidade em alta', texto: `A conformidade subiu ${n(d)} p.p. (de ${n(kB.conformidade)}% para ${n(kA.conformidade)}%) em relação ao período anterior.` });
    else out.push({ nivel: 'info', titulo: 'Conformidade estável', texto: `${n(kA.conformidade)}% das coletas ficaram dentro da faixa (variação de ${d > 0 ? '+' : ''}${n(d)} p.p. vs. período anterior).` });
  } else if (kA.conformidade !== null) {
    out.push({ nivel: 'info', titulo: 'Conformidade do período', texto: `${n(kA.conformidade)}% das ${kA.total} coletas ficaram dentro da faixa.` });
  }

  // 2. Pontos reincidentes (duas últimas coletas fora da faixa)
  for (const p of porPonto.filter((x) => x.reincidente).slice(0, 3)) {
    out.push({ nivel: 'critico', titulo: `Reincidência em ${p.nome}`, texto: `As duas últimas coletas de ${p.codigo} ficaram fora da faixa. Vale acionar o laboratório e revisar o ponto.` });
  }

  // 3. Tendências de parâmetros (variação relevante entre os períodos)
  // [parâmetro, rótulo, variação mínima em %, variação absoluta mínima]
  const regras = [['cloro', 'Cloro residual', 15, 0.15], ['turbidez', 'Turbidez', 25, 0.5], ['ph', 'pH', 4, 0.3]];
  const tendencias = [];
  for (const p of porPonto) {
    for (const [k, rotulo, limiar, minAbs] of regras) {
      const a = p['media_' + k]; const b = p['mediaAnterior_' + k];
      if (a === null || b === null || b === 0 || p.total < 3 || p.totalAnterior < 3) continue;
      const v = ((a - b) / b) * 100;
      if (Math.abs(v) >= limiar && Math.abs(a - b) >= minAbs) tendencias.push({ p, k, rotulo, v, a, b });
    }
  }
  tendencias.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
  for (const t of tendencias.slice(0, 3)) {
    const piora = (t.k === 'cloro' && t.v < 0) || (t.k === 'turbidez' && t.v > 0) || t.k === 'ph';
    out.push({ nivel: piora ? 'alerta' : 'info', titulo: `${t.rotulo} ${t.v < 0 ? 'em queda' : 'em alta'} · ${t.p.nome}`, texto: `A média passou de ${n(t.b)} para ${n(t.a)} (${t.v > 0 ? '+' : ''}${n(Math.round(t.v))}%) em relação ao período anterior.` });
  }

  // 4. Cobertura: pontos sem coleta há mais de 7 dias
  const sem = porPonto.filter((p) => p.diasSemColeta === null || p.diasSemColeta > 7);
  if (sem.length) {
    const lista = sem.slice(0, 3).map((p) => p.nome).join(', ');
    out.push({ nivel: sem.length >= 3 ? 'alerta' : 'info', titulo: `${sem.length} ponto${sem.length > 1 ? 's' : ''} sem coleta há mais de 7 dias`, texto: `${lista}${sem.length > 3 ? ' e outros' : ''}.` });
  }

  // 5. Destaque entre técnicos
  const comVolume = porTecnico.filter((t) => t.total >= 5 && t.conformidade !== null);
  if (comVolume.length >= 2) {
    const melhor = [...comVolume].sort((x, y) => y.total - x.total)[0];
    out.push({ nivel: 'info', titulo: 'Maior volume de coletas', texto: `${melhor.nome} registrou ${melhor.total} coletas em ${melhor.pontosDistintos} pontos distintos.` });
  }

  // 6. Cobertura geral
  if (kA.cobertura !== null && kA.cobertura < 100 && pontos.length > 1) {
    out.push({ nivel: 'info', titulo: 'Cobertura da rede', texto: `${kA.pontosCobertos} de ${pontos.length} pontos tiveram ao menos uma coleta no período (${n(kA.cobertura)}%).` });
  }
  return out.slice(0, 8);
}

/** Resposta enxuta para o front (sem os registros brutos). */
export const paraResposta = ({ _atual, _anterior, ...resto }) => resto;

/** Comparação lado a lado de pontos (série do parâmetro + médias). */
export function compararPontos({ coletas, pontos, periodo, param = 'ph', agora = new Date() }) {
  const P = resolverPeriodo(periodo, agora);
  const info = PARAMS.find((p) => p.key === param) ?? PARAMS[0];
  const dias = Array.from({ length: P.dias }, (_, i) => somarDias(P.de, i));
  const series = pontos.map((p) => {
    const dele = coletas.filter((c) => c.pontoId === p._id).map((c) => ({ ...c, _t: Date.parse(c.dataHora) })).filter((c) => c._t >= P.ini_ms && c._t < P.fim_ms);
    const porDia = new Map();
    for (const c of dele) {
      const v = c.leituras?.[info.key];
      if (v === null || v === undefined) continue;
      const d = diaLocal(c._t);
      porDia.set(d, [...(porDia.get(d) ?? []), v]);
    }
    const resumo = { total: dele.length, conformidade: r1(pct(dele.filter(conforme).length, dele.length)) };
    for (const k of PARAM_KEYS) resumo['media_' + k] = r2(media(dele.map((c) => c.leituras?.[k]).filter((v) => v !== null && v !== undefined)));
    return { pontoId: p._id, nome: p.nome, tipo: p.tipo, faixa: FAIXAS[p.tipo]?.[info.key] ?? null, valores: dias.map((d) => (porDia.has(d) ? r2(media(porDia.get(d))) : null)), resumo };
  });
  return { periodo: { de: P.de, ate: P.ate, dias: P.dias }, parametro: { key: info.key, rotulo: info.rotulo, unidade: info.unidade }, dias, series };
}
