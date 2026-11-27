import { Router } from 'express';
import { exigir } from '../auth.js';
import { calcularPainel, compararPontos, paraResposta, resolverPeriodo } from '../analytics.js';
import { auditar } from '../db.js';
import { gerarExcel } from '../excel.js';
import { PARAM_KEYS, TIPOS, TIPO_ROTULO } from '../referencias.js';
import { ehYmd } from '../tempo.js';

export function rotasPainel(db) {
  const r = Router();
  r.use(exigir(db));

  /** Lê e valida os filtros; técnicos só enxergam as próprias coletas. */
  async function escopo(req, { maxPontos } = {}) {
    const q = req.query;
    const de = ehYmd(q.de) ? q.de : undefined;
    const ate = ehYmd(q.ate) ? q.ate : undefined;
    const periodo = { periodo: Math.min(Math.max(Number(q.periodo) || 30, 1), 366), de, ate };
    const P = resolverPeriodo(periodo);
    if (P.dias > 366) throw Object.assign(new Error('Escolha um período de até 366 dias.'), { status: 400 });
    const param = PARAM_KEYS.includes(q.param) ? q.param : 'ph';
    const tipo = TIPOS.includes(q.tipo) ? q.tipo : null;
    let pontos = await db.collection('pontos').find({}).toArray();
    pontos.sort((a, b) => a.distanciaKm - b.distanciaKm);
    const escolhidos = String(q.pontos ?? q.pontoId ?? '').split(',').filter(Boolean);
    if (escolhidos.length) pontos = pontos.filter((p) => escolhidos.includes(p._id));
    if (tipo) pontos = pontos.filter((p) => p.tipo === tipo);
    if (maxPontos) pontos = pontos.slice(0, maxPontos);
    const filtro = {
      dataHora: { $gte: new Date(P.antIni_ms).toISOString(), $lt: new Date(P.fim_ms).toISOString() },
      pontoId: { $in: pontos.map((p) => p._id) },
    };
    let tecnicoNome = 'Todos';
    if (req.usuario.papel === 'tecnico') { filtro.tecnicoId = req.usuario._id; tecnicoNome = req.usuario.nome; }
    else if (q.tecnicoId) {
      filtro.tecnicoId = String(q.tecnicoId);
      tecnicoNome = (await db.collection('usuarios').findOne({ _id: filtro.tecnicoId }))?.nome ?? 'Desconhecido';
    }
    const coletas = await db.collection('coletas').find(filtro).toArray();
    const filtros = `Tipo: ${tipo ? TIPO_ROTULO[tipo] : 'Todos'} · Ponto: ${escolhidos.length === 1 && pontos[0] ? pontos[0].nome : escolhidos.length ? `${pontos.length} selecionados` : 'Todos'} · Técnico: ${tecnicoNome}`;
    return { coletas, pontos, periodo, param, filtros };
  }

  const tratar = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) { res.status(e.status ?? 500).json({ erro: e.status ? e.message : 'Erro ao processar o painel.' }); if (!e.status) console.error(e); }
  };

  r.get('/dashboard', tratar(async (req, res) => {
    const { coletas, pontos, periodo, param } = await escopo(req);
    res.json(paraResposta(calcularPainel({ coletas, pontos, periodo, param })));
  }));

  r.get('/dashboard/comparar', tratar(async (req, res) => {
    const { coletas, pontos, periodo, param } = await escopo(req, { maxPontos: 4 });
    if (pontos.length < 2) return res.status(400).json({ erro: 'Escolha de 2 a 4 pontos para comparar.' });
    res.json(compararPontos({ coletas, pontos, periodo, param }));
  }));

  r.get('/exportar/excel', tratar(async (req, res) => {
    const { coletas, pontos, periodo, param, filtros } = await escopo(req);
    const painel = calcularPainel({ coletas, pontos, periodo, param });
    const buf = await gerarExcel({ painel, pontos, filtros, usuario: req.usuario });
    await auditar(db, 'exportacao-excel', { matricula: req.usuario.matricula, ip: req.ip, de: painel.periodo.de, ate: painel.periodo.ate });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="coletasegura_${painel.periodo.de}_a_${painel.periodo.ate}.xlsx"`);
    res.send(buf);
  }));

  return r;
}
