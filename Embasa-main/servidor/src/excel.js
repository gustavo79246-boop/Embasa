import ExcelJS from 'exceljs';
import { adicionarGraficos } from './xlsx-graficos.js';
import { FAIXAS, PARAMS, TIPO_ROTULO, TIPOS } from './referencias.js';
import { FUSO_H, inicioDiaMs } from './tempo.js';

const AZUL = '0A6CB8'; const MARINHO = '083A66'; const TEAL = '13A0A0'; const ROXO = '7B5CD6'; const CINZA = '9FB3C3';
const COL_PARAM = { ph: 'I', temperatura: 'J', cloro: 'K', turbidez: 'L' };
const PCT = '0.0%';
const frac = (v) => (v === null || v === undefined ? '' : v / 100);
const vazio = (v) => (v === null || v === undefined ? '' : v);
const brData = (ymd) => `${ymd.slice(8)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
// O Excel não tem fuso: gravamos o horário de Salvador como se fosse UTC para exibir certo.
const dataLocal = (ms) => new Date(ms + FUSO_H * 3600000);

function cabecalho(ws, linha, titulos, cor = MARINHO) {
  const r = ws.getRow(linha);
  titulos.forEach((t, i) => {
    const c = r.getCell(i + 1);
    c.value = t;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + cor } };
    c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center', wrapText: true };
  });
  r.height = 30;
}

const borda = { style: 'thin', color: { argb: 'FFE3EBF1' } };
function zebra(ws, de, ate, colunas) {
  for (let l = de; l <= ate; l++) {
    for (let c = 1; c <= colunas; c++) {
      const cel = ws.getRow(l).getCell(c);
      cel.border = { top: borda, bottom: borda, left: borda, right: borda };
      if ((l - de) % 2 === 1) cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7FAFC' } };
    }
  }
}

export async function gerarExcel({ painel, pontos, filtros, usuario, geradoEm = new Date() }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ColetaSegura · Embasa';
  wb.created = geradoEm;
  const { periodo, kpis, parametro } = painel;
  const A = kpis.atual; const B = kpis.anterior;

  // Abas criadas na ordem em que serão numeradas no arquivo (planilha 1..8).
  const resumo = wb.addWorksheet('Resumo', { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FF' + AZUL } } });
  const serieWs = wb.addWorksheet('Série diária', { properties: { tabColor: { argb: 'FF' + TEAL } } });
  const pontoWs = wb.addWorksheet('Por ponto', { properties: { tabColor: { argb: 'FF' + TEAL } } });
  const tipoWs = wb.addWorksheet('Por tipo', { properties: { tabColor: { argb: 'FF' + TEAL } } });
  const tecWs = wb.addWorksheet('Por técnico', { properties: { tabColor: { argb: 'FF' + TEAL } } });
  const calorWs = wb.addWorksheet('Mapa de calor', { properties: { tabColor: { argb: 'FF' + ROXO } } });
  const colWs = wb.addWorksheet('Coletas', { properties: { tabColor: { argb: 'FF' + CINZA } } });
  const refWs = wb.addWorksheet('Referências', { properties: { tabColor: { argb: 'FF' + CINZA } } });

  // ---------------- Coletas (base de todas as fórmulas) ----------------
  const pontoPor = new Map(pontos.map((p) => [p._id, p]));
  const todas = [
    ...painel._atual.map((c) => ({ c, per: 'Atual' })),
    ...painel._anterior.map((c) => ({ c, per: 'Anterior' })),
  ].sort((x, y) => y.c._t - x.c._t);
  colWs.columns = [
    { key: 'a', width: 18 }, { key: 'b', width: 13 }, { key: 'c', width: 28 }, { key: 'd', width: 11 }, { key: 'e', width: 17 }, { key: 'f', width: 12 },
    { key: 'g', width: 18 }, { key: 'h', width: 11 }, { key: 'i', width: 8 }, { key: 'j', width: 11 }, { key: 'k', width: 11 }, { key: 'l', width: 11 },
    { key: 'm', width: 24 }, { key: 'n', width: 10 }, { key: 'o', width: 13 }, { key: 'p', width: 36 }, { key: 'q', width: 11 }, { key: 'r', width: 11 }, { key: 's', width: 11 },
  ];
  cabecalho(colWs, 1, ['Amostra', 'Cód. ponto', 'Ponto', 'Tipo', 'Data e hora', 'Dia', 'Técnico', 'Matrícula', 'pH', 'Temp. (°C)', 'Cloro (mg/L)', 'Turbidez (uT)', 'Fora da faixa', 'Conforme', 'Face (distância)', 'Observações', 'Período', 'Latitude', 'Longitude']);
  todas.forEach(({ c, per }, i) => {
    const p = pontoPor.get(c.pontoId);
    const ymd = new Date(c._t + FUSO_H * 3600000).toISOString().slice(0, 10);
    const fora = c.foraDaFaixa ?? [];
    const lin = colWs.getRow(i + 2);
    lin.values = [
      c.codigoAmostra, p.codigo, p.nome, TIPO_ROTULO[p.tipo], dataLocal(c._t), brData(ymd), c.tecnico, String(c.matricula),
      c.leituras.ph ?? null, c.leituras.temperatura ?? null, c.leituras.cloro ?? null, c.leituras.turbidez ?? null,
      fora.map((k) => PARAMS.find((x) => x.key === k)?.rotulo ?? k).join(', '), fora.length ? 'Não' : 'Sim',
      c.verificacaoFacial?.distancia ?? null, c.observacoes ?? '', per, c.lat, c.lng,
    ];
    lin.getCell(5).numFmt = 'dd/mm/yyyy hh:mm';
    lin.getCell(9).numFmt = '0.0'; lin.getCell(10).numFmt = '0.0'; lin.getCell(11).numFmt = '0.00'; lin.getCell(12).numFmt = '0.00';
    lin.getCell(15).numFmt = '0.000'; lin.getCell(18).numFmt = '0.0000'; lin.getCell(19).numFmt = '0.0000';
    for (const k of fora) {
      const cel = lin.getCell(COL_PARAM[k]);
      cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE8E8' } };
      cel.font = { bold: true, color: { argb: 'FFB83232' } };
    }
  });
  const nCol = todas.length + 1;
  colWs.views = [{ state: 'frozen', ySplit: 1, xSplit: 3 }];
  colWs.autoFilter = { from: 'A1', to: `S${Math.max(nCol, 2)}` };
  colWs.addConditionalFormatting({ ref: `N2:N${Math.max(nCol, 2)}`, rules: [{ type: 'cellIs', operator: 'equal', formulae: ['"Não"'], style: { font: { bold: true, color: { argb: 'FFB83232' } } } }] });

  // ---------------- Série diária ----------------
  const serie = painel.serieDiaria;
  const nS = serie.length;
  serieWs.columns = [{ width: 13 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 14 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 14 }, { width: 14 }];
  cabecalho(serieWs, 1, ['Dia', 'Coletas', 'Dentro da faixa', '% conformidade', 'Dia (anterior)', 'Coletas (anterior)', 'Dentro da faixa (anterior)', '% conformidade (anterior)', `Média ${parametro.rotulo}`, `Média ${parametro.rotulo} (anterior)`]);
  const cp = COL_PARAM[parametro.key];
  serie.forEach((d, i) => {
    const l = i + 2;
    const r = serieWs.getRow(l);
    const dia = brData(d.dia); const diaA = brData(d.diaAnterior);
    r.getCell(1).value = dia;
    r.getCell(2).value = { formula: `COUNTIFS(Coletas!$F:$F,$A${l},Coletas!$Q:$Q,"Atual")`, result: d.atual.total };
    r.getCell(3).value = { formula: `COUNTIFS(Coletas!$F:$F,$A${l},Coletas!$Q:$Q,"Atual",Coletas!$N:$N,"Sim")`, result: d.atual.conformes };
    r.getCell(4).value = { formula: `IFERROR(C${l}/B${l},"")`, result: d.atual.total ? d.atual.conformes / d.atual.total : '' };
    r.getCell(5).value = diaA;
    r.getCell(6).value = { formula: `COUNTIFS(Coletas!$F:$F,$E${l},Coletas!$Q:$Q,"Anterior")`, result: d.anterior.total };
    r.getCell(7).value = { formula: `COUNTIFS(Coletas!$F:$F,$E${l},Coletas!$Q:$Q,"Anterior",Coletas!$N:$N,"Sim")`, result: d.anterior.conformes };
    r.getCell(8).value = { formula: `IFERROR(G${l}/F${l},"")`, result: d.anterior.total ? d.anterior.conformes / d.anterior.total : '' };
    r.getCell(9).value = { formula: `IFERROR(AVERAGEIFS(Coletas!$${cp}:$${cp},Coletas!$F:$F,$A${l},Coletas!$Q:$Q,"Atual"),"")`, result: vazio(d.atual.media) };
    r.getCell(10).value = { formula: `IFERROR(AVERAGEIFS(Coletas!$${cp}:$${cp},Coletas!$F:$F,$E${l},Coletas!$Q:$Q,"Anterior"),"")`, result: vazio(d.anterior.media) };
    r.getCell(4).numFmt = PCT; r.getCell(8).numFmt = PCT; r.getCell(9).numFmt = '0.00'; r.getCell(10).numFmt = '0.00';
  });
  zebra(serieWs, 2, nS + 1, 10);
  serieWs.views = [{ state: 'frozen', ySplit: 1 }];

  // ---------------- Por ponto ----------------
  const pp = painel.porPonto;
  const nP = pp.length;
  pontoWs.columns = [{ width: 13 }, { width: 28 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 11 }, { width: 14 }, { width: 14 }, { width: 10 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 17 }, { width: 11 }, { width: 10 }];
  cabecalho(pontoWs, 1, ['Código', 'Ponto', 'Tipo', 'Coletas', 'Fora da faixa', '% conformidade', 'Coletas (anterior)', '% conformidade (anterior)', 'Variação (p.p.)', 'Média pH', 'Média temp. (°C)', 'Média cloro (mg/L)', 'Média turbidez (uT)', 'Última coleta', 'Dias sem coleta', 'Risco (0-100)']);
  pp.forEach((p, i) => {
    const l = i + 2;
    const r = pontoWs.getRow(l);
    const atualConf = p.total ? (p.total - p.foraDaFaixa) / p.total : '';
    const antFora = p.totalAnterior - (p.conformidadeAnterior === null ? 0 : Math.round((p.conformidadeAnterior / 100) * p.totalAnterior));
    r.getCell(1).value = p.codigo; r.getCell(2).value = p.nome; r.getCell(3).value = TIPO_ROTULO[p.tipo];
    r.getCell(4).value = { formula: `COUNTIFS(Coletas!$B:$B,$A${l},Coletas!$Q:$Q,"Atual")`, result: p.total };
    r.getCell(5).value = { formula: `COUNTIFS(Coletas!$B:$B,$A${l},Coletas!$Q:$Q,"Atual",Coletas!$N:$N,"Não")`, result: p.foraDaFaixa };
    r.getCell(6).value = { formula: `IFERROR(1-E${l}/D${l},"")`, result: atualConf };
    r.getCell(7).value = { formula: `COUNTIFS(Coletas!$B:$B,$A${l},Coletas!$Q:$Q,"Anterior")`, result: p.totalAnterior };
    r.getCell(8).value = { formula: `IFERROR(1-COUNTIFS(Coletas!$B:$B,$A${l},Coletas!$Q:$Q,"Anterior",Coletas!$N:$N,"Não")/G${l},"")`, result: p.totalAnterior ? 1 - antFora / p.totalAnterior : '' };
    r.getCell(9).value = { formula: `IFERROR((F${l}-H${l})*100,"")`, result: p.conformidade !== null && p.conformidadeAnterior !== null ? p.conformidade - p.conformidadeAnterior : '' };
    ['ph', 'temperatura', 'cloro', 'turbidez'].forEach((k, j) => {
      const col = COL_PARAM[k];
      r.getCell(10 + j).value = { formula: `IFERROR(AVERAGEIFS(Coletas!$${col}:$${col},Coletas!$B:$B,$A${l},Coletas!$Q:$Q,"Atual"),"")`, result: vazio(p['media_' + k]) };
      r.getCell(10 + j).numFmt = k === 'cloro' || k === 'turbidez' ? '0.00' : '0.0';
    });
    r.getCell(14).value = p.ultimaColeta ? dataLocal(Date.parse(p.ultimaColeta)) : '—'; r.getCell(14).numFmt = 'dd/mm/yyyy hh:mm';
    r.getCell(15).value = p.diasSemColeta ?? '—';
    r.getCell(16).value = p.risco;
    r.getCell(6).numFmt = PCT; r.getCell(8).numFmt = PCT; r.getCell(9).numFmt = '+0.0;-0.0;0.0';
  });
  zebra(pontoWs, 2, nP + 1, 16);
  pontoWs.views = [{ state: 'frozen', ySplit: 1, xSplit: 2 }];
  pontoWs.autoFilter = { from: 'A1', to: `P${nP + 1}` };
  pontoWs.addConditionalFormatting({ ref: `F2:F${nP + 1}`, rules: [{ type: 'colorScale', cfvo: [{ type: 'num', value: 0.7 }, { type: 'num', value: 0.9 }, { type: 'num', value: 1 }], color: [{ argb: 'FFF4A6A6' }, { argb: 'FFFFE9A8' }, { argb: 'FFA8DFBC' }] }] });
  pontoWs.addConditionalFormatting({ ref: `P2:P${nP + 1}`, rules: [{ type: 'colorScale', cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 35 }, { type: 'num', value: 70 }], color: [{ argb: 'FFA8DFBC' }, { argb: 'FFFFE9A8' }, { argb: 'FFF4A6A6' }] }] });
  pontoWs.addConditionalFormatting({ ref: `I2:I${nP + 1}`, rules: [{ type: 'cellIs', operator: 'lessThan', formulae: ['0'], style: { font: { bold: true, color: { argb: 'FFB83232' } } } }, { type: 'cellIs', operator: 'greaterThan', formulae: ['0'], style: { font: { bold: true, color: { argb: 'FF1B7F47' } } } }] });

  // ---------------- Por tipo ----------------
  tipoWs.columns = [{ width: 14 }, { width: 11 }, { width: 15 }, { width: 15 }, { width: 14 }, { width: 15 }, { width: 15 }];
  cabecalho(tipoWs, 1, ['Tipo de água', 'Coletas', 'Dentro da faixa', '% conformidade', 'Coletas (anterior)', 'Dentro da faixa (anterior)', '% conformidade (anterior)']);
  painel.porTipo.forEach((t, i) => {
    const l = i + 2;
    const r = tipoWs.getRow(l);
    const confAnt = t.conformidadeAnterior === null ? 0 : Math.round((t.conformidadeAnterior / 100) * t.totalAnterior);
    r.getCell(1).value = t.rotulo;
    r.getCell(2).value = { formula: `COUNTIFS(Coletas!$D:$D,$A${l},Coletas!$Q:$Q,"Atual")`, result: t.total };
    r.getCell(3).value = { formula: `COUNTIFS(Coletas!$D:$D,$A${l},Coletas!$Q:$Q,"Atual",Coletas!$N:$N,"Sim")`, result: t.conformes };
    r.getCell(4).value = { formula: `IFERROR(C${l}/B${l},"")`, result: t.total ? t.conformes / t.total : '' };
    r.getCell(5).value = { formula: `COUNTIFS(Coletas!$D:$D,$A${l},Coletas!$Q:$Q,"Anterior")`, result: t.totalAnterior };
    r.getCell(6).value = { formula: `COUNTIFS(Coletas!$D:$D,$A${l},Coletas!$Q:$Q,"Anterior",Coletas!$N:$N,"Sim")`, result: confAnt };
    r.getCell(7).value = { formula: `IFERROR(F${l}/E${l},"")`, result: t.totalAnterior ? confAnt / t.totalAnterior : '' };
    r.getCell(4).numFmt = PCT; r.getCell(7).numFmt = PCT;
  });
  zebra(tipoWs, 2, 4, 7);

  // ---------------- Por técnico ----------------
  const tt = painel.porTecnico;
  const nT = Math.max(tt.length, 1);
  tecWs.columns = [{ width: 22 }, { width: 11 }, { width: 11 }, { width: 15 }, { width: 14 }, { width: 14 }, { width: 15 }, { width: 14 }, { width: 16 }];
  cabecalho(tecWs, 1, ['Técnico', 'Matrícula', 'Coletas', 'Dentro da faixa', '% conformidade', 'Coletas (anterior)', '% conformidade (anterior)', 'Pontos distintos', '% com rosto verificado']);
  tt.forEach((t, i) => {
    const l = i + 2;
    const r = tecWs.getRow(l);
    const confAtual = t.total ? Math.round(((t.conformidade ?? 0) / 100) * t.total) : 0;
    r.getCell(1).value = t.nome; r.getCell(2).value = String(t.matricula);
    r.getCell(3).value = { formula: `COUNTIFS(Coletas!$H:$H,$B${l},Coletas!$Q:$Q,"Atual")`, result: t.total };
    r.getCell(4).value = { formula: `COUNTIFS(Coletas!$H:$H,$B${l},Coletas!$Q:$Q,"Atual",Coletas!$N:$N,"Sim")`, result: confAtual };
    r.getCell(5).value = { formula: `IFERROR(D${l}/C${l},"")`, result: t.total ? confAtual / t.total : '' };
    r.getCell(6).value = { formula: `COUNTIFS(Coletas!$H:$H,$B${l},Coletas!$Q:$Q,"Anterior")`, result: t.totalAnterior };
    r.getCell(7).value = t.conformidadeAnterior === null ? '' : t.conformidadeAnterior / 100;
    r.getCell(8).value = t.pontosDistintos;
    r.getCell(9).value = t.verificadas === null ? '' : t.verificadas / 100;
    r.getCell(5).numFmt = PCT; r.getCell(7).numFmt = PCT; r.getCell(9).numFmt = PCT;
  });
  zebra(tecWs, 2, nT + 1, 9);

  // ---------------- Mapa de calor ----------------
  const mc = painel.mapaCalor;
  calorWs.columns = [{ width: 28 }, ...mc.semanas.map(() => ({ width: 10 }))];
  cabecalho(calorWs, 1, ['% de conformidade por semana (início da semana)', ...mc.semanas]);
  mc.linhas.forEach((ln, i) => {
    const r = calorWs.getRow(i + 2);
    r.getCell(1).value = ln.nome;
    ln.valores.forEach((v, j) => {
      const cel = r.getCell(j + 2);
      cel.value = v ? v.pct / 100 : '';
      cel.numFmt = '0%';
      cel.alignment = { horizontal: 'center' };
    });
  });
  zebra(calorWs, 2, mc.linhas.length + 1, mc.semanas.length + 1);
  if (mc.semanas.length) {
    calorWs.addConditionalFormatting({ ref: `B2:${String.fromCharCode(65 + mc.semanas.length)}${mc.linhas.length + 1}`, rules: [{ type: 'colorScale', cfvo: [{ type: 'num', value: 0.6 }, { type: 'num', value: 0.9 }, { type: 'num', value: 1 }], color: [{ argb: 'FFF08080' }, { argb: 'FFFFE9A8' }, { argb: 'FF8FD6AB' }] }] });
  }
  calorWs.getCell(`A${mc.linhas.length + 3}`).value = 'Células vazias: nenhuma coleta naquela semana. Vermelho = mais coletas fora da faixa.';
  calorWs.getCell(`A${mc.linhas.length + 3}`).font = { italic: true, color: { argb: 'FF66798A' }, size: 9 };

  // ---------------- Referências ----------------
  refWs.columns = [{ width: 16 }, { width: 24 }, { width: 12 }, { width: 12 }];
  cabecalho(refWs, 1, ['Tipo de água', 'Parâmetro', 'Mínimo', 'Máximo']);
  let lr = 2;
  for (const tipo of TIPOS) {
    for (const p of PARAMS) {
      const f = FAIXAS[tipo][p.key];
      if (!f) continue;
      refWs.getRow(lr).values = [TIPO_ROTULO[tipo], `${p.rotulo} (${p.unidade})`, f.min ?? '—', f.max ?? '—'];
      lr++;
    }
  }
  zebra(refWs, 2, lr - 1, 4);
  refWs.getCell(`A${lr + 1}`).value = 'Faixas de EXEMPLO (Portaria GM/MS 888/2021 e CONAMA 430/2011). Validar com o laboratório da Embasa antes de uso oficial.';
  refWs.getCell(`A${lr + 1}`).font = { italic: true, color: { argb: 'FF8A5D00' }, size: 9 };

  // ---------------- Resumo ----------------
  resumo.columns = [{ width: 30 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 3 }, { width: 3 }];
  resumo.mergeCells('A1:E1');
  const t = resumo.getCell('A1');
  t.value = 'ColetaSegura · Relatório de qualidade da água';
  t.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + MARINHO } };
  t.alignment = { vertical: 'middle', indent: 1 };
  resumo.getRow(1).height = 36;
  resumo.mergeCells('A2:E2');
  resumo.getCell('A2').value = `Período: ${brData(periodo.de)} a ${brData(periodo.ate)} (${periodo.dias} dias) · comparado com ${brData(periodo.anterior.de)} a ${brData(periodo.anterior.ate)}`;
  resumo.mergeCells('A3:E3');
  resumo.getCell('A3').value = `${filtros} · Gerado em ${geradoEm.toLocaleString('pt-BR', { timeZone: 'America/Bahia' })} por ${usuario.nome} (${usuario.matricula})`;
  for (const a of ['A2', 'A3']) { resumo.getCell(a).font = { size: 10, color: { argb: 'FF44566A' } }; resumo.getCell(a).alignment = { indent: 1, wrapText: true, vertical: 'top' }; }
  resumo.getRow(2).height = 28; resumo.getRow(3).height = 28;

  cabecalho(resumo, 5, ['Indicador', 'Período atual', 'Período anterior', 'Variação'], AZUL);
  const fCount = (extra, per) => `COUNTIFS(Coletas!$Q:$Q,"${per}"${extra})`;
  const fMedia = (k, per) => `IFERROR(AVERAGEIFS(Coletas!$${COL_PARAM[k]}:$${COL_PARAM[k]},Coletas!$Q:$Q,"${per}"),"")`;
  const linhas = [
    ['Total de coletas', { f: fCount('', 'Atual'), r: A.total }, { f: fCount('', 'Anterior'), r: B.total }, 'rel', '#,##0'],
    ['Dentro da faixa', { f: fCount(',Coletas!$N:$N,"Sim"', 'Atual'), r: A.conformes }, { f: fCount(',Coletas!$N:$N,"Sim"', 'Anterior'), r: B.conformes }, 'rel', '#,##0'],
    ['Fora da faixa', { f: fCount(',Coletas!$N:$N,"Não"', 'Atual'), r: A.alertas }, { f: fCount(',Coletas!$N:$N,"Não"', 'Anterior'), r: B.alertas }, 'rel', '#,##0'],
    ['% de conformidade', { f: 'IFERROR(B7/B6,"")', r: A.total ? A.conformes / A.total : '' }, { f: 'IFERROR(C7/C6,"")', r: B.total ? B.conformes / B.total : '' }, 'pp', PCT],
    ['Pontos com coleta', { v: A.pontosCobertos }, { v: B.pontosCobertos }, 'rel', '0'],
    ['Cobertura da rede', { v: frac(A.cobertura) }, { v: frac(B.cobertura) }, 'pp', PCT],
    ['Média de pH', { f: fMedia('ph', 'Atual'), r: vazio(A.media_ph) }, { f: fMedia('ph', 'Anterior'), r: vazio(B.media_ph) }, 'rel', '0.00'],
    ['Média de temperatura (°C)', { f: fMedia('temperatura', 'Atual'), r: vazio(A.media_temperatura) }, { f: fMedia('temperatura', 'Anterior'), r: vazio(B.media_temperatura) }, 'rel', '0.0'],
    ['Média de cloro (mg/L)', { f: fMedia('cloro', 'Atual'), r: vazio(A.media_cloro) }, { f: fMedia('cloro', 'Anterior'), r: vazio(B.media_cloro) }, 'rel', '0.00'],
    ['Média de turbidez (uT)', { f: fMedia('turbidez', 'Atual'), r: vazio(A.media_turbidez) }, { f: fMedia('turbidez', 'Anterior'), r: vazio(B.media_turbidez) }, 'rel', '0.00'],
    ['Coletas com rosto verificado', { v: frac(A.verificacaoPct) }, { v: frac(B.verificacaoPct) }, 'pp', PCT],
  ];
  linhas.forEach(([nome, a, b, tipoVar, fmt], i) => {
    const l = 6 + i;
    const r = resumo.getRow(l);
    r.getCell(1).value = nome;
    r.getCell(2).value = a.f ? { formula: a.f, result: a.r } : a.v;
    r.getCell(3).value = b.f ? { formula: b.f, result: b.r } : b.v;
    const ra = a.f ? a.r : a.v; const rb = b.f ? b.r : b.v;
    if (tipoVar === 'pp') {
      r.getCell(4).value = { formula: `IFERROR((B${l}-C${l})*100,"")`, result: ra !== '' && rb !== '' && ra !== null && rb !== null ? (ra - rb) * 100 : '' };
      r.getCell(4).numFmt = '+0.0" p.p.";-0.0" p.p.";0.0" p.p."';
    } else {
      r.getCell(4).value = { formula: `IFERROR((B${l}-C${l})/C${l},"")`, result: ra !== '' && rb ? (ra - rb) / rb : '' };
      r.getCell(4).numFmt = '+0.0%;-0.0%;0.0%';
    }
    r.getCell(2).numFmt = fmt; r.getCell(3).numFmt = fmt;
    r.getCell(1).font = { bold: i === 3 };
    for (let c = 2; c <= 4; c++) r.getCell(c).alignment = { horizontal: 'center' };
  });
  zebra(resumo, 6, 5 + linhas.length, 4);
  resumo.addConditionalFormatting({ ref: 'D9', rules: [{ type: 'cellIs', operator: 'lessThan', formulae: ['0'], style: { font: { bold: true, color: { argb: 'FFB83232' } } } }, { type: 'cellIs', operator: 'greaterThan', formulae: ['0'], style: { font: { bold: true, color: { argb: 'FF1B7F47' } } } }] });

  let li = 6 + linhas.length + 1;
  cabecalho(resumo, li, ['Principais achados'], AZUL);
  resumo.mergeCells(`A${li}:E${li}`);
  const cores = { critico: 'FFFCE8E8', alerta: 'FFFFF3D3', ok: 'FFE5F5EB', info: 'FFE8F3FB' };
  const rotuloNivel = { critico: 'CRÍTICO', alerta: 'ATENÇÃO', ok: 'POSITIVO', info: 'INFO' };
  for (const ins of painel.insights) {
    li++;
    resumo.mergeCells(`A${li}:E${li}`);
    const c = resumo.getCell(`A${li}`);
    c.value = { richText: [{ text: `${rotuloNivel[ins.nivel]} · ${ins.titulo}\n`, font: { bold: true, size: 10 } }, { text: ins.texto, font: { size: 10 } }] };
    c.alignment = { wrapText: true, vertical: 'top', indent: 1 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cores[ins.nivel] } };
    resumo.getRow(li).height = 46;
  }

  // ---------------- Gráficos nativos ----------------
  const ref = (aba, col, de, ate) => `'${aba}'!$${col}$${de}:$${col}$${ate}`;
  const nomeSerie = (aba, col, valor) => ({ ref: `'${aba}'!$${col}$1`, valor });
  const diasTxt = serie.map((d) => brData(d.dia));
  const cats = (aba, col, valores, n) => ({ ref: ref(aba, col, 2, n + 1), valores });
  const serieNum = (aba, col, valores, nome, cor, extra = {}) => ({ nome: nomeSerie(aba, col, nome), vals: { ref: ref(aba, col, 2, valores.length + 1), valores }, cor, ...extra });

  const gCols = painel.porPonto.map((p) => p.nome);
  const sD = 'Série diária'; const sP = 'Por ponto'; const sT = 'Por tipo'; const sTe = 'Por técnico';
  const tituloParam = `${parametro.rotulo} médio por dia (${parametro.unidade})`;
  const graficos = [
    {
      planilha: 1,
      graficos: [
        { tipo: 'linha', titulo: 'Coletas por dia: atual x período anterior', ancora: { col: 6, row: 3, largura: 8, altura: 16 }, eixoY: 'Coletas',
          series: [
            { ...serieNum(sD, 'B', serie.map((d) => d.atual.total), 'Coletas', AZUL), cats: cats(sD, 'A', diasTxt, nS) },
            { ...serieNum(sD, 'F', serie.map((d) => d.anterior.total), 'Coletas (anterior)', CINZA, { tracejada: true }), cats: cats(sD, 'A', diasTxt, nS) },
          ] },
        { tipo: 'barras', titulo: '% de conformidade por ponto', ancora: { col: 14, row: 3, largura: 8, altura: 16 }, formato: '0%', min: 0, max: 1, legenda: true,
          series: [
            { ...serieNum(sP, 'F', pp.map((p) => (p.conformidade === null ? null : p.conformidade / 100)), '% conformidade', TEAL), cats: cats(sP, 'B', gCols, nP) },
            { ...serieNum(sP, 'H', pp.map((p) => (p.conformidadeAnterior === null ? null : p.conformidadeAnterior / 100)), '% conformidade (anterior)', CINZA), cats: cats(sP, 'B', gCols, nP) },
          ] },
        { tipo: 'rosca', titulo: 'Coletas por tipo de água', ancora: { col: 6, row: 20, largura: 8, altura: 15 },
          series: [{ ...serieNum(sT, 'B', painel.porTipo.map((x) => x.total), 'Coletas', TEAL, { rotulos: true, cores: [TEAL, AZUL, ROXO] }), cats: cats(sT, 'A', painel.porTipo.map((x) => x.rotulo), 3) }] },
        { tipo: 'colunas', titulo: 'Coletas por técnico', ancora: { col: 14, row: 20, largura: 8, altura: 15 },
          series: [
            { ...serieNum(sTe, 'C', tt.map((x) => x.total), 'Coletas', AZUL, { rotulos: true }), cats: cats(sTe, 'A', tt.map((x) => x.nome), nT) },
            { ...serieNum(sTe, 'F', tt.map((x) => x.totalAnterior), 'Coletas (anterior)', CINZA), cats: cats(sTe, 'A', tt.map((x) => x.nome), nT) },
          ] },
      ],
    },
    {
      planilha: 2,
      graficos: [
        { tipo: 'linha', titulo: tituloParam, ancora: { col: 11, row: 1, largura: 9, altura: 18 }, formato: '0.00',
          series: [
            { ...serieNum(sD, 'I', serie.map((d) => d.atual.media), `Média ${parametro.rotulo}`, AZUL), cats: cats(sD, 'A', diasTxt, nS) },
            { ...serieNum(sD, 'J', serie.map((d) => d.anterior.media), `Média ${parametro.rotulo} (anterior)`, CINZA, { tracejada: true }), cats: cats(sD, 'A', diasTxt, nS) },
          ] },
        { tipo: 'colunas', titulo: '% de conformidade por dia', ancora: { col: 11, row: 20, largura: 9, altura: 16 }, formato: '0%', min: 0, max: 1,
          series: [{ ...serieNum(sD, 'D', serie.map((d) => (d.atual.total ? d.atual.conformes / d.atual.total : null)), '% conformidade', TEAL), cats: cats(sD, 'A', diasTxt, nS) }] },
      ],
    },
    {
      planilha: 3,
      graficos: [
        { tipo: 'barras', titulo: 'Índice de risco por ponto (0 a 100)', ancora: { col: 0, row: nP + 3, largura: 8, altura: 18 }, min: 0, max: 100, legenda: false,
          series: [{ ...serieNum(sP, 'P', pp.map((p) => p.risco), 'Risco', 'E0584F', { rotulos: true }), cats: cats(sP, 'B', gCols, nP) }] },
      ],
    },
  ];
  const bruto = await wb.xlsx.writeBuffer();
  return adicionarGraficos(Buffer.from(bruto), graficos);
}
