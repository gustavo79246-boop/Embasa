import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { conectarMongo } from './db.js';
import { PARAMS, parametrosForaDaFaixa } from './referencias.js';
import { DIA_MS, diaLocal, inicioDiaMs, ymdCompacto } from './tempo.js';

// Coordenadas e códigos fictícios, apenas para demonstração.
export const PONTOS = [
  { id: 'p01', codigo: 'SSA-TR-042', nome: 'Reservatório da Federação', tipo: 'tratada', bairro: 'Federação', endereco: 'Rua Caetano Moura, Federação, Salvador - BA', acesso: 'Entrada pelo portão azul, ao lado da guarita. Falar com o vigia antes de acessar a área do reservatório. A caixa de coleta fica à direita, junto à torneira de inox.', lat: -13.0012, lng: -38.5058, distanciaKm: 0.8 },
  { id: 'p02', codigo: 'SSA-BR-017', nome: 'ETA Lauro', tipo: 'bruta', bairro: 'Cabula', endereco: 'Estrada do Cabula, s/n, Salvador - BA', acesso: 'Acesso pela portaria principal da ETA. Coleta na entrada da calha Parshall, com o operador de plantão.', lat: -12.9585, lng: -38.4528, distanciaKm: 1.8 },
  { id: 'p03', codigo: 'SSA-EF-027', nome: 'ETE Rio Vermelho', tipo: 'efluente', bairro: 'Rio Vermelho', endereco: 'Rua Borges dos Reis, Rio Vermelho, Salvador - BA', acesso: 'Entrada lateral pela rua de serviço. Coleta no tanque de saída, após a cloração.', lat: -13.0097, lng: -38.4907, distanciaKm: 2.4 },
  { id: 'p04', codigo: 'SSA-TR-038', nome: 'Rede — Brotas', tipo: 'tratada', bairro: 'Brotas', endereco: 'Av. Vasco da Gama, Brotas, Salvador - BA', acesso: 'Cavalete na calçada, em frente à padaria. Torneira de coleta identificada com etiqueta.', lat: -12.9858, lng: -38.4975, distanciaKm: 3.1 },
  { id: 'p05', codigo: 'SSA-TR-031', nome: 'Rede — Barra', tipo: 'tratada', bairro: 'Barra', endereco: 'Av. Oceânica, Barra, Salvador - BA', acesso: 'Ponto na praça da Barra, junto ao hidrante. Solicitar acesso ao zelador, se estiver trancado.', lat: -13.0098, lng: -38.5326, distanciaKm: 4.2 },
  { id: 'p06', codigo: 'SSA-TR-045', nome: 'Reservatório do Pau Miúdo', tipo: 'tratada', bairro: 'Pau Miúdo', endereco: 'Rua do Pau Miúdo, Salvador - BA', acesso: 'Acesso por escada ao lado da quadra. Chave com o operador local.', lat: -12.9378, lng: -38.4806, distanciaKm: 5.0 },
  { id: 'p07', codigo: 'SSA-EF-031', nome: 'ETE Jaguaribe', tipo: 'efluente', bairro: 'Jaguaribe', endereco: 'Rua do Jaguaribe, Salvador - BA', acesso: 'Entrada pelo portão de serviço. Coleta no canal de saída.', lat: -12.9482, lng: -38.4108, distanciaKm: 6.2 },
  { id: 'p08', codigo: 'SSA-TR-052', nome: 'Rede — Itapuã', tipo: 'tratada', bairro: 'Itapuã', endereco: 'Alameda das Algarobas, Itapuã, Salvador - BA', acesso: 'Cavalete no muro da escola municipal. Coleta fora do horário de aula.', lat: -12.9525, lng: -38.3589, distanciaKm: 7.5 },
  { id: 'p09', codigo: 'SSA-BR-022', nome: 'Captação Joanes', tipo: 'bruta', bairro: 'Joanes', endereco: 'Estrada do Joanes, Salvador - BA', acesso: 'Coleta na ponte de captação, com colete salva-vidas. Avisar o operador antes.', lat: -12.8764, lng: -38.3361, distanciaKm: 9.0 },
  { id: 'p10', codigo: 'SSA-TR-060', nome: 'Rede — Pituba', tipo: 'tratada', bairro: 'Pituba', endereco: 'Av. Manoel Dias da Silva, Pituba, Salvador - BA', acesso: 'Cavalete na calçada do condomínio, lado do mar.', lat: -13.0003, lng: -38.4601, distanciaKm: 4.8 },
  { id: 'p11', codigo: 'SSA-TR-071', nome: 'Reservatório de Cajazeiras', tipo: 'tratada', bairro: 'Cajazeiras', endereco: 'Estrada de Cajazeiras, Salvador - BA', acesso: 'Portaria principal. Coleta na saída do reservatório elevado.', lat: -12.8914, lng: -38.4382, distanciaKm: 11.3 },
  { id: 'p12', codigo: 'SSA-EF-035', nome: 'ETE Ondina', tipo: 'efluente', bairro: 'Ondina', endereco: 'Av. Adhemar de Barros, Ondina, Salvador - BA', acesso: 'Entrada lateral, junto ao campus. Coleta no poço de visita final.', lat: -13.0089, lng: -38.5112, distanciaKm: 3.6 },
].map(({ id, ...r }) => ({ _id: id, ...r }));

const USUARIOS = [
  { _id: 'u204871', matricula: '204871', nome: 'João Santos', email: 'joao.santos@embasa.ba.gov.br', setor: 'Monitoramento da qualidade', funcao: 'Coletador · Regionalização', base: 'Salvador · BA', unidade: 'Salvador · Setor 03', papel: 'tecnico' },
  { _id: 'u204915', matricula: '204915', nome: 'Carla Menezes', email: 'carla.menezes@embasa.ba.gov.br', setor: 'Monitoramento da qualidade', funcao: 'Coletadora · Regionalização', base: 'Salvador · BA', unidade: 'Salvador · Setor 01', papel: 'tecnico' },
  { _id: 'u205233', matricula: '205233', nome: 'Rafael Duarte', email: 'rafael.duarte@embasa.ba.gov.br', setor: 'Monitoramento da qualidade', funcao: 'Coletador · Regionalização', base: 'Salvador · BA', unidade: 'Salvador · Setor 02', papel: 'tecnico' },
  { _id: 'u205610', matricula: '205610', nome: 'Luciana Prates', email: 'luciana.prates@embasa.ba.gov.br', setor: 'Monitoramento da qualidade', funcao: 'Coletadora · Regionalização', base: 'Salvador · BA', unidade: 'Salvador · Setor 04', papel: 'tecnico' },
  { _id: 'u100200', matricula: '100200', nome: 'Marina Oliveira', email: 'marina.oliveira@embasa.ba.gov.br', setor: 'Coordenação de qualidade', funcao: 'Gestora de monitoramento', base: 'Salvador · BA', unidade: 'Salvador · Coordenação', papel: 'gestor' },
];

// Quem costuma coletar em cada ponto (na demonstração, isso explica diferenças entre técnicos).
const RESPONSAVEL = { p01: 'u204871', p02: 'u204915', p03: 'u204915', p04: 'u204871', p05: 'u204871', p06: 'u205233', p07: 'u205610', p08: 'u204871', p09: 'u204915', p10: 'u205233', p11: 'u205233', p12: 'u205610' };
const TECNICOS = USUARIOS.filter((u) => u.papel === 'tecnico');

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gera ~90 dias de coletas, com histórias plausíveis para os painéis (queda de cloro, turbidez subindo...). */
export function gerarColetas(agora = new Date(), dias = 90) {
  const r = prng(20261126);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const arred = (v, c) => Number(v.toFixed(c));
  const hojeYmd = diaLocal(agora.getTime());
  const itens = [];

  const leitura = (p, idade) => {
    let ph, temp, cloro = null, turb = null;
    if (p.tipo === 'tratada') { ph = 7.2 + gauss() * 0.25; temp = 25.5 + gauss() * 1.2; cloro = 1.0 + gauss() * 0.25; turb = 0.8 + gauss() * 0.35; }
    else if (p.tipo === 'bruta') { ph = 7.0 + gauss() * 0.3; temp = 26 + gauss() * 1.3; turb = 12 + gauss() * 5; }
    else { ph = 7.4 + gauss() * 0.4; temp = 28 + gauss() * 1.5; }
    if (p._id === 'p08' && idade <= 25) cloro = 1.0 - 0.85 * (1 - idade / 25) + gauss() * 0.1; // falha de dosagem em Itapuã
    if (p._id === 'p11' && idade <= 21) turb = 0.9 + ((21 - idade) / 21) * 5.4 + gauss() * 0.4; // turbidez subindo em Cajazeiras
    if (p._id === 'p07' && r() < 0.08) ph = 9.2 + r();
    if (p._id === 'p10' && r() < 0.04) cloro = 0.1;
    if (r() < 0.03) { if (p.tipo === 'tratada') turb = 5.5 + r() * 1.5; else if (p.tipo === 'efluente') temp = 41 + r(); else ph = 5.6 - r() * 0.3; }
    return {
      ph: arred(Math.min(Math.max(ph, 0), 14), 1),
      temperatura: arred(temp, 1),
      cloro: cloro === null ? null : arred(Math.max(cloro, 0), 2),
      turbidez: turb === null ? null : arred(Math.max(turb, 0.1), 2),
    };
  };

  const add = (p, tec, idade, hora, min, ajuste) => {
    const base = inicioDiaMs(diaLocal(agora.getTime() - idade * DIA_MS));
    const quando = base + (hora * 60 + min) * 60000;
    if (quando > agora.getTime()) return;
    const leituras = { ...leitura(p, idade), ...ajuste };
    const fora = parametrosForaDaFaixa(p.tipo, leituras);
    itens.push({
      quando, p, tec, leituras, fora,
      obs: fora.length && r() < 0.5 ? 'Leitura repetida no equipamento; valor confirmado.' : '',
    });
  };

  for (let idade = dias - 1; idade >= 0; idade--) {
    const dow = new Date(agora.getTime() - idade * DIA_MS - 3 * 3600000).getUTCDay();
    const taxa = dow === 0 ? 0.18 : dow === 6 ? 0.3 : 0.45;
    for (const p of PONTOS) {
      if (idade === 0 && ['p01', 'p04', 'p05', 'p06', 'p07', 'p08'].includes(p._id)) continue; // hoje: roteiro do João abaixo
      if (r() > taxa) continue;
      const resp = RESPONSAVEL[p._id];
      const tec = r() < 0.75 ? USUARIOS.find((u) => u._id === resp) : TECNICOS[Math.floor(r() * TECNICOS.length)];
      add(p, tec, idade, 6 + Math.floor(r() * 5), Math.floor(r() * 60));
    }
  }
  const joao = USUARIOS[0];
  const dia0 = [['p04', 6, 48], ['p05', 7, 20], ['p06', 7, 55], ['p07', 8, 30, { ph: 9.6 }], ['p08', 8, 52]];
  for (const [id, h, m, ajuste] of dia0) add(PONTOS.find((x) => x._id === id), joao, 0, h, m, ajuste);

  itens.sort((a, b) => a.quando - b.quando);
  const seqPorDia = new Map();
  const coletas = itens.map((it, i) => {
    const ymd = ymdCompacto(it.quando);
    const seq = (seqPorDia.get(ymd) ?? 0) + 1;
    seqPorDia.set(ymd, seq);
    return {
      _id: 'seed' + (i + 1),
      codigoAmostra: `CS-${ymd}-${String(seq).padStart(3, '0')}`,
      pontoId: it.p._id,
      dataHora: new Date(it.quando).toISOString(),
      tecnico: it.tec.nome, matricula: it.tec.matricula, tecnicoId: it.tec._id,
      lat: it.p.lat + (r() - 0.5) * 0.0006, lng: it.p.lng + (r() - 0.5) * 0.0006,
      leituras: it.leituras, observacoes: it.obs, foraDaFaixa: it.fora,
      temFoto: true, sincronizada: true,
      verificacaoFacial: { distancia: arred(0.2 + r() * 0.18, 3), em: new Date(it.quando).toISOString(), metodo: 'demonstracao' },
    };
  });
  return { coletas, contadores: [...seqPorDia].map(([ymd, seq]) => ({ _id: 'amostra-' + ymd, seq })) };
}

export async function semear(db, { reset = false, agora = new Date(), senha = 'embasa123' } = {}) {
  const jaTem = await db.collection('usuarios').countDocuments({});
  if (jaTem && !reset) return null;
  if (reset) for (const c of ['usuarios', 'pontos', 'coletas', 'contadores', 'auditoria', 'desafios']) await db.collection(c).deleteMany({});
  const hash = bcrypt.hashSync(senha, 10);
  await db.collection('usuarios').insertMany(USUARIOS.map((u) => ({ ...u, senhaHash: hash, ativo: true, face: null, falhas: 0, bloqueadoAte: null, criadoEm: agora })));
  await db.collection('pontos').insertMany(PONTOS);
  const { coletas, contadores } = gerarColetas(agora);
  await db.collection('coletas').insertMany(coletas);
  await db.collection('contadores').insertMany(contadores);
  return { usuarios: USUARIOS.length, pontos: PONTOS.length, coletas: coletas.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { db, fechar } = await conectarMongo(config.mongoUri, config.mongoDb);
  const r = await semear(db, { reset: process.argv.includes('--reset') });
  console.log(r ? `Banco "${config.mongoDb}" populado:` : 'Banco já tem dados (use --reset para recriar).', r ?? '');
  await fechar();
}
