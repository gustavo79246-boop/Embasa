import { Router } from 'express';
import { exigir } from '../auth.js';
import { validarAgua } from '../aguas.js';
import { auditar, proximoSequencial } from '../db.js';
import { SEDE, distanciaKm } from '../geo.js';
import { paraCliente } from './dados.js';

// Água encontrada no OpenStreetMap → tipo de ponto de coleta correspondente (sempre água bruta/natural;
// a Embasa decide depois se algum desses pontos vira rede tratada ou monitoramento de efluente).
const TIPO_PONTO_POR_AGUA = { rio: 'bruta', riacho: 'bruta', lago: 'bruta', reservatorio: 'bruta', outro: 'bruta' };
const ROTULO_AGUA = { rio: 'rio', riacho: 'riacho', lago: 'lago', reservatorio: 'reservatório', outro: 'ponto de água' };

/**
 * Águas marcadas (rios, lagos, riachos e reservatórios que a equipe encontrou no OpenStreetMap, via
 * Overpass API, e marcou no mapa). É uma camada COMPARTILHADA — todos veem as mesmas marcações — mas só
 * quem marcou (ou o gestor) remove. Nenhuma chamada à Overpass API acontece aqui: a busca roda no
 * navegador da pessoa; o servidor só guarda o que ela decide marcar.
 *
 * Marcar uma água REAL já cria, na hora, um ponto de coleta correspondente (coleção `pontos`), para que
 * a equipe possa ir a campo coletar ali sem precisar cadastrar o ponto manualmente depois.
 */
export function rotasAguas(db) {
  const r = Router();
  r.use(exigir(db));
  const A = db.collection('aguas');
  const P = db.collection('pontos');

  r.get('/', async (_req, res) => {
    const lista = await A.find({}).sort({ criadoEm: -1 }).toArray();
    res.json(lista.map(paraCliente));
  });

  r.post('/', async (req, res) => {
    const v = validarAgua(req.body);
    if (v.erro) return res.status(400).json({ erro: v.erro });
    const agora = new Date();
    const aguaDoc = { _id: 'ag' + agora.getTime().toString(36) + Math.random().toString(36).slice(2, 7), ...v.dado, marcadoPor: req.usuario.nome, marcadoPorId: req.usuario._id, criadoEm: agora };
    await A.insertOne(aguaDoc);
    await auditar(db, 'agua-marcada', { matricula: req.usuario.matricula, nome: aguaDoc.nome, ip: req.ip });

    let ponto = null;
    const jaTemPonto = aguaDoc.osmId && (await P.findOne({ origemOsmId: aguaDoc.osmId }));
    if (!jaTemPonto && req.body?.criarPonto !== false) {
      const seq = await proximoSequencial(db, 'ponto-osm');
      const bairro = String(req.body?.bairro ?? '').trim().slice(0, 80) || 'A confirmar';
      ponto = {
        _id: 'pt' + agora.getTime().toString(36) + Math.random().toString(36).slice(2, 7),
        codigo: `SSA-OSM-${String(seq).padStart(3, '0')}`,
        nome: aguaDoc.nome,
        tipo: TIPO_PONTO_POR_AGUA[aguaDoc.tipo] ?? 'bruta',
        bairro, endereco: '',
        acesso: `Ponto gerado a partir de um ${ROTULO_AGUA[aguaDoc.tipo]} do OpenStreetMap. Confirme o acesso e a segurança do local antes da coleta.`,
        lat: aguaDoc.lat, lng: aguaDoc.lng,
        distanciaKm: Math.round(distanciaKm(SEDE.lat, SEDE.lng, aguaDoc.lat, aguaDoc.lng) * 10) / 10,
        origemOsmId: aguaDoc.osmId ?? null,
      };
      await P.insertOne(ponto);
      await auditar(db, 'ponto-criado-via-agua', { matricula: req.usuario.matricula, codigo: ponto.codigo, agua: aguaDoc.nome, ip: req.ip });
    }
    res.status(201).json({ agua: paraCliente(aguaDoc), ponto: ponto ? paraCliente(ponto) : null });
  });

  r.delete('/:id', async (req, res) => {
    const doc = await A.findOne({ _id: req.params.id });
    if (!doc) return res.status(404).json({ erro: 'Marcação não encontrada.' });
    if (doc.marcadoPorId !== req.usuario._id && req.usuario.papel !== 'gestor') return res.status(403).json({ erro: 'Só quem marcou (ou o gestor) pode remover.' });
    await A.deleteMany({ _id: req.params.id });
    await auditar(db, 'agua-removida', { matricula: req.usuario.matricula, nome: doc.nome, ip: req.ip });
    res.json({ ok: true });
  });

  return r;
}
