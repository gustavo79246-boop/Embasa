import { Router } from 'express';
import { exigir } from '../auth.js';
import { auditar, proximoSequencial } from '../db.js';
import { parametrosForaDaFaixa, validarLeituras } from '../referencias.js';
import { diaLocal, ymdCompacto } from '../tempo.js';

export const paraCliente = ({ _id, ...resto }) => ({ id: _id, ...resto });

export function rotasDados(db) {
  const r = Router();
  r.use(exigir(db));

  r.get('/pontos', async (_req, res) => {
    const pontos = await db.collection('pontos').find({}).toArray();
    res.json(pontos.sort((a, b) => a.distanciaKm - b.distanciaKm).map(paraCliente));
  });

  r.get('/coletas', async (req, res) => {
    const filtro = {};
    if (req.usuario.papel === 'tecnico') filtro.tecnicoId = req.usuario._id;
    else if (req.query.tecnicoId) filtro.tecnicoId = String(req.query.tecnicoId);
    const lista = await db.collection('coletas').find(filtro).sort({ dataHora: -1 }).toArray();
    res.json(lista.map(paraCliente));
  });

  r.post('/coletas', async (req, res) => {
    const b = req.body ?? {};
    const ponto = await db.collection('pontos').findOne({ _id: String(b.pontoId ?? '') });
    if (!ponto) return res.status(404).json({ erro: 'Ponto de coleta não encontrado.' });
    const v = validarLeituras(ponto.tipo, b.leituras);
    if (v.erro) return res.status(400).json({ erro: v.erro });
    const u = req.usuario;
    const agora = new Date();
    const ymd = ymdCompacto(agora.getTime());
    const seq = await proximoSequencial(db, 'amostra-' + ymd);
    const lat = Number.isFinite(Number(b.lat)) && Math.abs(b.lat) <= 90 ? Number(b.lat) : ponto.lat;
    const lng = Number.isFinite(Number(b.lng)) && Math.abs(b.lng) <= 180 ? Number(b.lng) : ponto.lng;
    const coleta = {
      _id: 'c' + agora.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
      codigoAmostra: `CS-${ymd}-${String(seq).padStart(3, '0')}`,
      pontoId: ponto._id,
      dataHora: agora.toISOString(),
      tecnico: u.nome, matricula: u.matricula, tecnicoId: u._id,
      lat, lng, leituras: v.leituras,
      observacoes: String(b.observacoes ?? '').trim().slice(0, 1000),
      foraDaFaixa: parametrosForaDaFaixa(ponto.tipo, v.leituras),
      temFoto: !!b.temFoto,
      sincronizada: true,
      // Identidade confirmada por rosto na sessão (somente a distância e o horário; nenhuma imagem é guardada).
      verificacaoFacial: req.token.face ? { distancia: req.token.face.d, em: req.token.face.em, metodo: 'login' } : null,
    };
    await db.collection('coletas').insertOne(coleta);
    await auditar(db, 'coleta-registrada', { matricula: u.matricula, coleta: coleta.codigoAmostra, ip: req.ip });
    res.status(201).json(paraCliente(coleta));
  });

  r.get('/coletas/:id', async (req, res) => {
    const c = await db.collection('coletas').findOne({ _id: req.params.id });
    if (!c || (req.usuario.papel === 'tecnico' && c.tecnicoId !== req.usuario._id)) return res.status(404).json({ erro: 'Registro não encontrado.' });
    res.json(paraCliente(c));
  });

  return r;
}
