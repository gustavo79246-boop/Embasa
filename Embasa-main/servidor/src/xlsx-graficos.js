import JSZip from 'jszip';

// Injeta gráficos NATIVOS do Excel (barras, linhas, rosca) em um .xlsx gerado pelo ExcelJS,
// que não suporta gráficos. Os gráficos apontam para células da planilha (ficam "vivos").
const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const REL_DRAWING = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing';
const REL_CHART = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONTE = '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="44566A"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr>';

const strCache = (vals) => `<c:strCache><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v ?? '')}</c:v></c:pt>`).join('')}</c:strCache>`;
const numCache = (vals) => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${vals.length}"/>${vals.map((v, i) => (v === null || v === undefined || v === '' ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}</c:numCache>`;

function titulo(texto) {
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"><a:solidFill><a:srgbClr val="14212E"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="pt-BR" sz="1200" b="1"><a:solidFill><a:srgbClr val="14212E"/></a:solidFill></a:rPr><a:t>${esc(texto)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
}

function serie(s, i, tipo) {
  const cor = s.cor ?? '0A6CB8';
  const cats = s.cats ? `<c:cat><c:strRef><c:f>${esc(s.cats.ref)}</c:f>${strCache(s.cats.valores)}</c:strRef></c:cat>` : '';
  const vals = `<c:val><c:numRef><c:f>${esc(s.vals.ref)}</c:f>${numCache(s.vals.valores)}</c:numRef></c:val>`;
  const nome = `<c:tx><c:strRef><c:f>${esc(s.nome.ref)}</c:f>${strCache([s.nome.valor])}</c:strRef></c:tx>`;
  let sp = '';
  let extra = '';
  if (tipo === 'linha') {
    sp = `<c:spPr><a:ln w="${s.tracejada ? 22225 : 28575}" cap="rnd"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill>${s.tracejada ? '<a:prstDash val="dash"/>' : ''}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>`;
    extra = '<c:smooth val="0"/>';
  } else if (tipo === 'rosca') {
    sp = '';
    extra = '';
  } else {
    sp = `<c:spPr><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>`;
  }
  let dpts = '';
  if (tipo === 'rosca') {
    const cores = s.cores ?? ['13A0A0', '0A6CB8', '7B5CD6'];
    dpts = s.vals.valores.map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${cores[k % cores.length]}"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join('');
  }
  const rotulos = s.rotulos
    ? `<c:dLbls><c:numFmt formatCode="${esc(s.formato ?? 'General')}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${FONTE}${tipo === 'rosca' ? '<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/>' : '<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/>'}<c:showBubbleSize val="0"/></c:dLbls>`
    : '';
  // Ordem exigida pelo esquema: idx, order, tx, spPr, (invertIfNegative|marker), dPt, dLbls, cat, val, smooth
  const ordemBarra = `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${nome}${sp}${rotulos}${cats}${vals}</c:ser>`;
  const ordemLinha = `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${nome}${sp}${rotulos}${cats}${vals}${extra}</c:ser>`;
  const ordemRosca = `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${nome}${dpts}${rotulos}${cats}${vals}</c:ser>`;
  return tipo === 'linha' ? ordemLinha : tipo === 'rosca' ? ordemRosca : ordemBarra;
}

const eixoCat = (id, cruza, pos, rotuloEixo) => `<c:catAx><c:axId val="${id}"/><c:scaling><c:orientation val="${pos === 'l' ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${pos === 'l' ? 'l' : 'b'}"/>${rotuloEixo ? titulo(rotuloEixo) : ''}<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="C9D6E0"/></a:solidFill></a:ln></c:spPr>${FONTE}<c:crossAx val="${cruza}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
const eixoVal = (id, cruza, pos, formato, rotuloEixo, min, max) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/>${max !== undefined ? `<c:max val="${max}"/>` : ''}${min !== undefined ? `<c:min val="${min}"/>` : ''}</c:scaling><c:delete val="0"/><c:axPos val="${pos === 'l' ? 't' : 'l'}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E3EBF1"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>${rotuloEixo ? titulo(rotuloEixo) : ''}<c:numFmt formatCode="${esc(formato ?? 'General')}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${FONTE}<c:crossAx val="${cruza}"/><c:crosses val="${pos === 'l' ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`;

/** Gera o XML de um gráfico. tipo: 'colunas' | 'barras' | 'linha' | 'rosca' | 'colunas+linha'. */
export function xmlGrafico(g) {
  const tipo = g.tipo;
  let plot;
  if (tipo === 'rosca') {
    plot = `<c:doughnutChart><c:varyColors val="1"/>${g.series.map((s, i) => serie(s, i, 'rosca')).join('')}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`;
  } else if (tipo === 'linha') {
    plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${g.series.map((s, i) => serie(s, i, 'linha')).join('')}<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>${eixoCat(111, 222, 'b', g.eixoX)}${eixoVal(222, 111, 'b', g.formato, g.eixoY, g.min, g.max)}`;
  } else {
    const horizontal = tipo === 'barras';
    const barras = g.series.filter((s) => !s.comoLinha);
    const linhas = g.series.filter((s) => s.comoLinha);
    const idx = (s) => g.series.indexOf(s);
    plot = `<c:barChart><c:barDir val="${horizontal ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${barras.map((s) => serie(s, idx(s), 'barra')).join('')}<c:gapWidth val="${g.gap ?? 60}"/><c:axId val="111"/><c:axId val="222"/></c:barChart>`;
    if (linhas.length) plot += `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${linhas.map((s) => serie(s, idx(s), 'linha')).join('')}<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>`;
    plot += eixoCat(111, 222, horizontal ? 'l' : 'b', g.eixoX) + eixoVal(222, 111, horizontal ? 'l' : 'b', g.formato, g.eixoY, g.min, g.max);
  }
  const legenda = g.legenda === false ? '' : `<c:legend><c:legendPos val="${tipo === 'rosca' ? 'r' : 'b'}"/><c:overlay val="0"/>${FONTE}</c:legend>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:roundedCorners val="0"/><c:chart>${titulo(g.titulo)}<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}<c:spPr><a:noFill/></c:spPr></c:plotArea>${legenda}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E3EBF1"/></a:solidFill></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr/></a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr></c:chartSpace>`;
}

function xmlDesenho(ancoras) {
  const itens = ancoras.map((a, i) => `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${a.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${a.col + a.largura}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.row + a.altura}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Gráfico ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" xmlns:r="${NS_R}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_A}">${itens}</xdr:wsDr>`;
}

/**
 * @param {Buffer} buffer  xlsx gerado pelo ExcelJS
 * @param {{ planilha: number, graficos: Array }[]} porPlanilha  planilha = índice 1-based da aba (worksheet.id)
 *   cada gráfico: { tipo, titulo, ancora: {col,row,largura,altura} (0-based), series:[...], ... }
 */
export async function adicionarGraficos(buffer, porPlanilha) {
  const zip = await JSZip.loadAsync(buffer);
  let tipos = await zip.file('[Content_Types].xml').async('string');
  let nChart = 0;
  let nDraw = 0;

  for (const { planilha, graficos } of porPlanilha) {
    if (!graficos.length) continue;
    nDraw++;
    const caminhoSheet = `xl/worksheets/sheet${planilha}.xml`;
    let sheet = await zip.file(caminhoSheet).async('string');

    const relsDraw = [];
    graficos.forEach((g, i) => {
      nChart++;
      zip.file(`xl/charts/chart${nChart}.xml`, xmlGrafico(g));
      tipos = tipos.replace('</Types>', `<Override PartName="/xl/charts/chart${nChart}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
      relsDraw.push(`<Relationship Id="rId${i + 1}" Type="${REL_CHART}" Target="../charts/chart${nChart}.xml"/>`);
    });
    zip.file(`xl/drawings/drawing${nDraw}.xml`, xmlDesenho(graficos.map((g) => g.ancora)));
    zip.file(`xl/drawings/_rels/drawing${nDraw}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsDraw.join('')}</Relationships>`);
    tipos = tipos.replace('</Types>', `<Override PartName="/xl/drawings/drawing${nDraw}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);

    // relação planilha -> desenho (mescla com as relações existentes, se houver)
    const caminhoRels = `xl/worksheets/_rels/sheet${planilha}.xml.rels`;
    const existente = zip.file(caminhoRels) ? await zip.file(caminhoRels).async('string') : null;
    const idRel = 'rIdGraf' + nDraw;
    const rel = `<Relationship Id="${idRel}" Type="${REL_DRAWING}" Target="../drawings/drawing${nDraw}.xml"/>`;
    zip.file(caminhoRels, existente
      ? existente.replace('</Relationships>', rel + '</Relationships>')
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel}</Relationships>`);

    // <drawing> precisa vir antes de legacyDrawing/tableParts/extLst
    const tag = `<drawing r:id="${idRel}"/>`;
    const m = sheet.match(/<(legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)[ />]/);
    sheet = m ? sheet.slice(0, m.index) + tag + sheet.slice(m.index) : sheet.replace('</worksheet>', tag + '</worksheet>');
    if (!/xmlns:r=/.test(sheet.slice(0, 600))) sheet = sheet.replace('<worksheet ', `<worksheet xmlns:r="${NS_R}" `);
    zip.file(caminhoSheet, sheet);
  }
  zip.file('[Content_Types].xml', tipos);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
