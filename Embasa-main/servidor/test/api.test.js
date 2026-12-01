import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { criarApp } from '../src/app.js';
import { config as base } from '../src/config.js';
import { distancia } from '../src/face.js';
import { resolverPeriodo } from '../src/analytics.js';
import { semear } from '../src/seed.js';
import { bancoFalso } from './fake-mongo.js';

const config = { ...base, limiteAuth: 10000, frontDist: '/nao-existe', gravacaoDir: mkdtempSync(path.join(os.tmpdir(), 'cs-grav-')) };
let servidor; let url; let db;

const rand = (n) => Array.from({ length: n }, () => Math.random() * 2 - 1);
const norm = (v) => { const m = Math.hypot(...v); return v.map((x) => x / m); };
const rostoA = norm(rand(128));
const rostoB = norm(rand(128));
const amostra = (rosto, ruido = 0.01) => rosto.map((x) => x + (Math.random() - 0.5) * ruido);

async function req(metodo, caminho, { token, corpo } = {}) {
  const r = await fetch(url + caminho, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const tipo = r.headers.get('content-type') ?? '';
  return { status: r.status, h: r.headers, corpo: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}

/** Faz o fluxo completo (senha + cadastro/verificação facial) e devolve o token da sessão. */
async function entrar(matricula, rosto, senha = 'embasa123') {
  const l = await req('POST', '/api/auth/login', { corpo: { matricula, senha } });
  assert.equal(l.status, 200, JSON.stringify(l.corpo));
  const d = await req('GET', '/api/auth/face/desafio', { token: l.corpo.preToken });
  if (l.corpo.etapa === 'face-cadastrar') {
    const c = await req('POST', '/api/auth/face/cadastrar', { token: l.corpo.preToken, corpo: { descritores: [amostra(rosto), amostra(rosto), amostra(rosto), amostra(rosto)], desafio: d.corpo.token } });
    assert.equal(c.status, 200, JSON.stringify(c.corpo));
    return c.corpo.token;
  }
  const v = await req('POST', '/api/auth/face/verificar', { token: l.corpo.preToken, corpo: { descritor: amostra(rosto), desafio: d.corpo.token } });
  assert.equal(v.status, 200, JSON.stringify(v.corpo));
  return v.corpo.token;
}

before(async () => {
  db = bancoFalso();
  await semear(db, { agora: new Date() });
  servidor = criarApp(db, config).listen(0);
  url = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

describe('autenticação e verificação facial', () => {
  it('rejeita senha errada e bloqueia após 5 falhas', async () => {
    for (let i = 0; i < 4; i++) assert.equal((await req('POST', '/api/auth/login', { corpo: { matricula: '205610', senha: 'errada' } })).status, 401);
    assert.equal((await req('POST', '/api/auth/login', { corpo: { matricula: '205610', senha: 'errada' } })).status, 401);
    const b = await req('POST', '/api/auth/login', { corpo: { matricula: '205610', senha: 'embasa123' } });
    assert.equal(b.status, 429);
  });

  it('exige cadastro facial na primeira entrada e verificação depois', async () => {
    const l1 = await req('POST', '/api/auth/login', { corpo: { matricula: '204871', senha: 'embasa123' } });
    assert.equal(l1.corpo.etapa, 'face-cadastrar');
    const sem = await req('GET', '/api/pontos', { token: l1.corpo.preToken });
    assert.equal(sem.status, 401, 'token parcial não pode acessar dados');
    const token = await entrar('204871', rostoA);
    assert.equal((await req('GET', '/api/auth/eu', { token })).corpo.usuario.faceCadastrada, true);
    const l2 = await req('POST', '/api/auth/login', { corpo: { matricula: '204871', senha: 'embasa123' } });
    assert.equal(l2.corpo.etapa, 'face-verificar');
  });

  it('recusa outro rosto, aceita o dono e não aceita desafio repetido', async () => {
    const l = await req('POST', '/api/auth/login', { corpo: { matricula: '204871', senha: 'embasa123' } });
    const d = await req('GET', '/api/auth/face/desafio', { token: l.corpo.preToken });
    const errado = await req('POST', '/api/auth/face/verificar', { token: l.corpo.preToken, corpo: { descritor: amostra(rostoB), desafio: d.corpo.token } });
    assert.equal(errado.status, 401);
    const replay = await req('POST', '/api/auth/face/verificar', { token: l.corpo.preToken, corpo: { descritor: amostra(rostoA), desafio: d.corpo.token } });
    assert.equal(replay.status, 400, 'desafio já consumido');
    const d2 = await req('GET', '/api/auth/face/desafio', { token: l.corpo.preToken });
    const ok = await req('POST', '/api/auth/face/verificar', { token: l.corpo.preToken, corpo: { descritor: amostra(rostoA), desafio: d2.corpo.token } });
    assert.equal(ok.status, 200);
    assert.ok(ok.corpo.token);
  });

  it('valida o formato do descritor e a consistência das amostras no cadastro', async () => {
    const l = await req('POST', '/api/auth/login', { corpo: { matricula: '204915', senha: 'embasa123' } });
    const d = await req('GET', '/api/auth/face/desafio', { token: l.corpo.preToken });
    assert.equal((await req('POST', '/api/auth/face/cadastrar', { token: l.corpo.preToken, corpo: { descritores: [[1, 2], [1], [2]], desafio: d.corpo.token } })).status, 400);
    const misto = await req('POST', '/api/auth/face/cadastrar', { token: l.corpo.preToken, corpo: { descritores: [amostra(rostoA), amostra(rostoB), amostra(rostoA)], desafio: d.corpo.token } });
    assert.equal(misto.status, 422);
  });

  it('não deixa trocar o rosto cadastrado só com a senha', async () => {
    const l = await req('POST', '/api/auth/login', { corpo: { matricula: '204871', senha: 'embasa123' } });
    const d = await req('GET', '/api/auth/face/desafio', { token: l.corpo.preToken });
    const r = await req('POST', '/api/auth/face/cadastrar', { token: l.corpo.preToken, corpo: { descritores: [amostra(rostoB), amostra(rostoB), amostra(rostoB)], desafio: d.corpo.token } });
    assert.equal(r.status, 409);
  });
});

describe('coletas e escopo por papel', () => {
  let tecnico; let gestor;
  before(async () => { tecnico = await entrar('204871', rostoA); gestor = await entrar('100200', rostoB); });

  it('registra coleta com código, fora da faixa e verificação facial', async () => {
    const r = await req('POST', '/api/coletas', { token: tecnico, corpo: { pontoId: 'p08', leituras: { ph: 7.1, temperatura: 25, cloro: 0.1, turbidez: 0.9 }, observacoes: 'teste', lat: -12.95, lng: -38.36, temFoto: true } });
    assert.equal(r.status, 201);
    assert.match(r.corpo.codigoAmostra, /^CS-\d{8}-\d{3}$/);
    assert.deepEqual(r.corpo.foraDaFaixa, ['cloro']);
    assert.equal(r.corpo.verificacaoFacial.metodo, 'login');
    assert.equal(r.corpo.tecnico, 'João Santos');
    const r2 = await req('POST', '/api/coletas', { token: tecnico, corpo: { pontoId: 'p01', leituras: { ph: 7, temperatura: 25, cloro: 1, turbidez: 1 } } });
    const n1 = Number(r.corpo.codigoAmostra.slice(-3)); const n2 = Number(r2.corpo.codigoAmostra.slice(-3));
    assert.equal(n2, n1 + 1, 'sequência do dia contínua');
  });

  it('rejeita leituras inválidas ou obrigatórias ausentes', async () => {
    assert.equal((await req('POST', '/api/coletas', { token: tecnico, corpo: { pontoId: 'p01', leituras: { ph: 99, temperatura: 25, cloro: 1, turbidez: 1 } } })).status, 400);
    assert.equal((await req('POST', '/api/coletas', { token: tecnico, corpo: { pontoId: 'p01', leituras: { ph: 7, temperatura: 25 } } })).status, 400);
    assert.equal((await req('POST', '/api/coletas', { token: tecnico, corpo: { pontoId: 'nao', leituras: {} } })).status, 404);
  });

  it('técnico vê só as próprias coletas; gestor vê todas', async () => {
    const t = (await req('GET', '/api/coletas', { token: tecnico })).corpo;
    const g = (await req('GET', '/api/coletas', { token: gestor })).corpo;
    assert.ok(t.length > 0 && t.every((c) => c.matricula === '204871'));
    assert.ok(g.length > t.length);
  });

  it('equipe é restrita ao gestor e permite resetar a biometria', async () => {
    assert.equal((await req('GET', '/api/equipe', { token: tecnico })).status, 403);
    const lista = await req('GET', '/api/equipe', { token: gestor });
    assert.equal(lista.status, 200);
    assert.ok(lista.corpo.find((u) => u.matricula === '204871').faceCadastrada);
    assert.equal((await req('POST', '/api/equipe/u204871/resetar-face', { token: gestor })).status, 200);
    const l = await req('POST', '/api/auth/login', { corpo: { matricula: '204871', senha: 'embasa123' } });
    assert.equal(l.corpo.etapa, 'face-cadastrar');
    await entrar('204871', rostoA); // recadastra para os próximos testes
  });
});

describe('painel, comparativos e Excel', () => {
  let tecnico; let gestor;
  before(async () => { tecnico = await entrar('204871', rostoA); gestor = await entrar('100200', rostoB); });

  it('dashboard traz KPIs, séries, comparativo e insights', async () => {
    const r = await req('GET', '/api/dashboard?periodo=30&param=cloro', { token: gestor });
    assert.equal(r.status, 200);
    const d = r.corpo;
    assert.equal(d.periodo.dias, 30);
    assert.equal(d.serieDiaria.length, 30);
    assert.ok(d.kpis.atual.total > 50 && d.kpis.anterior.total > 50);
    assert.equal(d.porPonto.length, 12);
    assert.equal(d.porTipo.reduce((s, t) => s + t.total, 0), d.kpis.atual.total);
    assert.equal(d.serieDiaria.reduce((s, x) => s + x.atual.total, 0), d.kpis.atual.total);
    assert.ok(d.insights.length > 0);
    assert.equal(d.parametro.key, 'cloro');
    assert.equal(d._atual, undefined, 'registros brutos não vão para o navegador');
    const p08 = d.porPonto.find((p) => p.pontoId === 'p08');
    assert.ok(p08.media_cloro < p08.mediaAnterior_cloro, 'queda de cloro em Itapuã aparece nos dados');
  });

  it('filtra por tipo e por ponto; técnico fica restrito ao próprio escopo', async () => {
    const t = (await req('GET', '/api/dashboard?periodo=30&tipo=efluente', { token: gestor })).corpo;
    assert.ok(t.porPonto.every((p) => p.tipo === 'efluente') && t.porPonto.length === 3);
    const meu = (await req('GET', '/api/dashboard?periodo=90', { token: tecnico })).corpo;
    const todos = (await req('GET', '/api/dashboard?periodo=90', { token: gestor })).corpo;
    assert.ok(meu.kpis.atual.total < todos.kpis.atual.total);
    assert.ok(meu.porTecnico.every((x) => x.matricula === '204871'));
    const forcado = (await req('GET', '/api/dashboard?periodo=90&tecnicoId=u205233', { token: tecnico })).corpo;
    assert.equal(forcado.kpis.atual.total, meu.kpis.atual.total, 'técnico não consegue olhar dados de outro');
  });

  it('compara pontos e valida parâmetros', async () => {
    const r = await req('GET', '/api/dashboard/comparar?pontos=p01,p08&param=cloro&periodo=30', { token: gestor });
    assert.equal(r.status, 200);
    assert.equal(r.corpo.series.length, 2);
    assert.equal(r.corpo.series[0].valores.length, r.corpo.dias.length);
    assert.equal((await req('GET', '/api/dashboard/comparar?pontos=p01', { token: gestor })).status, 400);
    assert.equal((await req('GET', '/api/dashboard?de=2020-01-01&ate=2026-11-01', { token: gestor })).status, 400);
  });

  it('exporta Excel válido com abas e gráficos', async () => {
    const r = await req('GET', '/api/exportar/excel?periodo=30&param=cloro', { token: gestor });
    assert.equal(r.status, 200);
    assert.match(r.h.get('content-disposition'), /\.xlsx"/);
    assert.equal(r.corpo.subarray(0, 2).toString(), 'PK');
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(r.corpo);
    const nomes = Object.keys(zip.files);
    assert.ok(nomes.filter((n) => n.startsWith('xl/charts/chart')).length >= 7);
    const wb = await zip.file('xl/workbook.xml').async('string');
    for (const aba of ['Resumo', 'Série diária', 'Por ponto', 'Por técnico', 'Mapa de calor', 'Coletas']) assert.ok(wb.includes(aba), aba);
    assert.equal((await req('GET', '/api/exportar/excel', {})).status, 401);
  });
});

describe('chave mestra (pula o rosto só naquele login)', () => {
  it('login com chave certa pula o rosto; chave errada é recusada; sem chave segue o fluxo normal', async () => {
    const db2 = bancoFalso();
    await semear(db2, { agora: new Date() });
    const srv = criarApp(db2, { ...config, faceChaveMestra: 'segredo-123' }).listen(0);
    const u2 = `http://127.0.0.1:${srv.address().port}`;
    const h = { 'Content-Type': 'application/json' };
    const post = (corpo) => fetch(u2 + '/api/auth/login', { method: 'POST', headers: h, body: JSON.stringify(corpo) }).then((r) => r.json());

    const semChave = await post({ matricula: '204871', senha: 'embasa123' });
    assert.equal(semChave.etapa, 'face-cadastrar', 'sem chave, continua exigindo o rosto');

    const errada = await post({ matricula: '204871', senha: 'embasa123', chaveMestra: 'errada' });
    assert.match(errada.erro ?? '', /Chave mestra incorreta/);

    const certa = await post({ matricula: '204871', senha: 'embasa123', chaveMestra: 'segredo-123' });
    assert.equal(certa.etapa, 'ok');
    assert.ok(certa.token);
    const auth = { ...h, Authorization: 'Bearer ' + certa.token };
    const c = await (await fetch(u2 + '/api/coletas', { method: 'POST', headers: auth, body: JSON.stringify({ pontoId: 'p01', leituras: { ph: 7, temperatura: 25, cloro: 1, turbidez: 1 } }) })).json();
    assert.equal(c.verificacaoFacial, null, 'coleta feita com a chave mestra não tem verificação facial');

    // Gestor também consegue entrar em qualquer conta com a chave, sem cadastrar rosto algum.
    const gestor = await post({ matricula: '100200', senha: 'embasa123', chaveMestra: 'segredo-123' });
    assert.equal(gestor.etapa, 'ok');
    srv.close();
  });
});

describe('modo sem verificação facial (FACE_OBRIGATORIA=false)', () => {
  it('entra só com a senha, sem marcar a coleta como verificada', async () => {
    const db2 = bancoFalso();
    await semear(db2, { agora: new Date() });
    const srv = criarApp(db2, { ...config, faceObrigatoria: false }).listen(0);
    const u2 = `http://127.0.0.1:${srv.address().port}`;
    const h = { 'Content-Type': 'application/json' };
    const l = await (await fetch(u2 + '/api/auth/login', { method: 'POST', headers: h, body: JSON.stringify({ matricula: '204871', senha: 'embasa123' }) })).json();
    assert.equal(l.etapa, 'ok');
    const auth = { ...h, Authorization: 'Bearer ' + l.token };
    const c = await (await fetch(u2 + '/api/coletas', { method: 'POST', headers: auth, body: JSON.stringify({ pontoId: 'p01', leituras: { ph: 7, temperatura: 25, cloro: 1, turbidez: 1 } }) })).json();
    assert.equal(c.verificacaoFacial, null);
    srv.close();
  });
});

describe('águas marcadas (camada compartilhada do OpenStreetMap/Overpass)', () => {
  let tecnico; let outroTecnico; let gestor;
  before(async () => { tecnico = await entrar('204871', rostoA); outroTecnico = tecnico; gestor = await entrar('100200', rostoB); });

  it('marca, lista para todos, cria o ponto de coleta correspondente e só o autor ou o gestor remove', async () => {
    const r = await req('POST', '/api/aguas', { token: tecnico, corpo: { nome: 'Rio Joanes', tipo: 'rio', lat: -12.87, lng: -38.33, osmId: 'way/123', bairro: 'Joanes', geometria: { type: 'LineString', coordinates: [[-38.33, -12.87], [-38.34, -12.88]] } } });
    assert.equal(r.status, 201);
    assert.equal(r.corpo.agua.marcadoPor, 'João Santos');
    assert.ok(r.corpo.ponto, 'já cria o ponto de coleta junto');
    assert.equal(r.corpo.ponto.tipo, 'bruta');
    assert.match(r.corpo.ponto.codigo, /^SSA-OSM-\d{3}$/);
    assert.equal(r.corpo.ponto.nome, 'Rio Joanes');
    assert.equal(r.corpo.ponto.bairro, 'Joanes');

    const pontos = await req('GET', '/api/pontos', { token: tecnico });
    assert.ok(pontos.corpo.some((p) => p.id === r.corpo.ponto.id), 'o novo ponto já aparece na lista de pontos');

    const listaGestor = await req('GET', '/api/aguas', { token: gestor });
    assert.ok(listaGestor.corpo.some((a) => a.id === r.corpo.agua.id), 'gestor vê a marcação de outro usuário');

    assert.equal((await req('DELETE', '/api/aguas/' + r.corpo.agua.id, { token: gestor })).status, 200, 'gestor pode remover marcação de qualquer pessoa');
  });

  it('marcar o mesmo rio (mesmo osmId) de novo não duplica o ponto de coleta', async () => {
    const a = await req('POST', '/api/aguas', { token: tecnico, corpo: { nome: 'Rio Una', tipo: 'rio', lat: -13, lng: -38.2, osmId: 'way/555' } });
    const b = await req('POST', '/api/aguas', { token: gestor, corpo: { nome: 'Rio Una', tipo: 'rio', lat: -13, lng: -38.2, osmId: 'way/555' } });
    assert.ok(a.corpo.ponto, 'primeira marcação cria o ponto');
    assert.equal(b.corpo.ponto, null, 'segunda marcação do mesmo rio não cria outro ponto');
  });

  it('rejeita nome vazio, coordenadas inválidas e geometria grande demais', async () => {
    assert.equal((await req('POST', '/api/aguas', { token: tecnico, corpo: { nome: '  ', lat: 0, lng: 0 } })).status, 400);
    assert.equal((await req('POST', '/api/aguas', { token: tecnico, corpo: { nome: 'X', lat: 999, lng: 0 } })).status, 400);
    const enorme = { type: 'LineString', coordinates: Array.from({ length: 4000 }, (_, i) => [i * 0.0001, i * 0.0001]) };
    assert.equal((await req('POST', '/api/aguas', { token: tecnico, corpo: { nome: 'Rio Grande', lat: -12.9, lng: -38.4, geometria: enorme } })).status, 400);
  });

  it('o próprio autor remove; outro técnico não pode remover a marcação alheia', async () => {
    const r = await req('POST', '/api/aguas', { token: tecnico, corpo: { nome: 'Lagoa do Abaeté', tipo: 'lago', lat: -12.97, lng: -38.38 } });
    assert.equal(r.status, 201);
    const terceiro = await entrar('204915', rostoA);
    assert.equal((await req('DELETE', '/api/aguas/' + r.corpo.agua.id, { token: terceiro })).status, 403);
    assert.equal((await req('DELETE', '/api/aguas/' + r.corpo.agua.id, { token: tecnico })).status, 200);
    assert.equal((await req('GET', '/api/aguas', { token: gestor })).corpo.some((a) => a.id === r.corpo.agua.id), false);
  });
});

describe('utilitários', () => {
  it('período anterior tem o mesmo tamanho e termina na véspera', () => {
    const p = resolverPeriodo({ de: '2026-11-01', ate: '2026-11-10' });
    assert.equal(p.dias, 10);
    assert.deepEqual(p.anterior, { de: '2026-10-22', ate: '2026-10-31' });
  });
  it('distância facial é simétrica e zero para vetores iguais', () => {
    assert.equal(distancia(rostoA, rostoA), 0);
    assert.ok(Math.abs(distancia(rostoA, rostoB) - distancia(rostoB, rostoA)) < 1e-12);
  });
});

describe('verificação facial contínua e gravações', () => {
  let tecnico; let gestor;
  before(async () => { tecnico = await entrar('204871', rostoA); gestor = await entrar('100200', rostoB); });
  const presenca = (token, corpo) => req('POST', '/api/face/presenca', { token, corpo });
  const enviarVideo = async (token, corpo) => {
    const r = await fetch(url + '/api/face/gravacao', { method: 'POST', headers: { 'Content-Type': 'video/webm', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: corpo });
    return { status: r.status, corpo: await r.json() };
  };
  const webm = (n = 2048) => { const b = Buffer.alloc(n, 7); b.set([0x1a, 0x45, 0xdf, 0xa3]); return b; };
  const auditorias = async (tipo) => (await db.collection('auditoria').find({ tipo, matricula: '204871' }).toArray()).length;

  it('exige sessão completa', async () => {
    assert.equal((await presenca(undefined, { estado: 'ausente' })).status, 401);
  });

  it('confirma o dono, recusa outro rosto e pede bloqueio após 3 falhas seguidas', async () => {
    const ok = await presenca(tecnico, { descritores: [amostra(rostoA)], rostos: 1 });
    assert.equal(ok.status, 200);
    assert.equal(ok.corpo.ok, true);
    assert.equal(ok.corpo.estado, 'verificado');
    assert.equal(ok.corpo.bloquear, false);
    const f1 = await presenca(tecnico, { descritores: [amostra(rostoB)], rostos: 1 });
    assert.equal(f1.corpo.estado, 'diferente');
    assert.equal(f1.corpo.bloquear, false);
    await presenca(tecnico, { descritores: [amostra(rostoB)] });
    const f3 = await presenca(tecnico, { descritores: [amostra(rostoB)] });
    assert.equal(f3.corpo.falhasSeguidas, 3);
    assert.equal(f3.corpo.bloquear, true);
    const volta = await presenca(tecnico, { descritores: [amostra(rostoA)] });
    assert.equal(volta.corpo.ok, true);
    assert.equal(volta.corpo.bloquear, false);
    assert.equal(volta.corpo.falhasSeguidas, 0);
  });

  it('aceita estados sem rosto, avisa vários rostos e rejeita dados inválidos', async () => {
    assert.equal((await presenca(tecnico, { estado: 'ausente' })).corpo.estado, 'ausente');
    assert.equal((await presenca(tecnico, { estado: 'camera-negada' })).corpo.ok, false);
    const varios = await presenca(tecnico, { descritores: [amostra(rostoA)], rostos: 2 });
    assert.equal(varios.corpo.estado, 'varios-rostos');
    assert.equal(varios.corpo.ok, true);
    assert.equal((await presenca(tecnico, { estado: 'inventado' })).status, 400);
    assert.equal((await presenca(tecnico, { descritores: [[1, 2, 3]] })).status, 400);
  });

  it('audita só as mudanças de estado, não cada verificação', async () => {
    const antes = await auditorias('face-presenca-verificado');
    await presenca(tecnico, { descritores: [amostra(rostoA)], rostos: 1 }); // varios-rostos -> verificado
    await presenca(tecnico, { descritores: [amostra(rostoA)], rostos: 1 }); // igual: não audita de novo
    assert.equal(await auditorias('face-presenca-verificado'), antes + 1);
  });

  it('aceita vídeo válido e recusa formato desconhecido, vazio e sem login', async () => {
    assert.equal((await enviarVideo(tecnico, webm())).status, 201);
    assert.equal((await enviarVideo(tecnico, Buffer.alloc(4096, 1))).status, 415);
    assert.equal((await enviarVideo(tecnico, Buffer.alloc(10))).status, 400);
    assert.equal((await enviarVideo(undefined, webm())).status, 401);
  });

  it('só o gestor lista e baixa gravações, e cada acesso fica na auditoria', async () => {
    assert.equal((await req('GET', '/api/face/gravacoes', { token: tecnico })).status, 403);
    const lista = await req('GET', '/api/face/gravacoes', { token: gestor });
    assert.equal(lista.status, 200);
    const g = lista.corpo.find((x) => x.matricula === '204871');
    assert.ok(g && g.bytes >= 2048);
    const baixa = await req('GET', `/api/face/gravacoes/${g.usuarioId}/${g.arquivo}`, { token: gestor });
    assert.equal(baixa.status, 200);
    assert.equal(baixa.corpo.length, g.bytes);
    assert.equal((await req('GET', `/api/face/gravacoes/${g.usuarioId}/..%2F..%2Fsegredo`, { token: gestor })).status, 400);
    assert.equal((await req('GET', `/api/face/gravacoes/${g.usuarioId}/${g.arquivo}`, { token: tecnico })).status, 403);
    assert.equal((await db.collection('auditoria').find({ tipo: 'face-gravacao-acessada' }).toArray()).length, 1);
  });

  it('login com vários quadros vale pela maioria', async () => {
    const tentar = async (descritores) => {
      const l = await req('POST', '/api/auth/login', { corpo: { matricula: '204871', senha: 'embasa123' } });
      const d = await req('GET', '/api/auth/face/desafio', { token: l.corpo.preToken });
      return req('POST', '/api/auth/face/verificar', { token: l.corpo.preToken, corpo: { descritores, desafio: d.corpo.token } });
    };
    assert.equal((await tentar([amostra(rostoA), amostra(rostoB), amostra(rostoB)])).status, 401, 'minoria do dono não basta');
    assert.equal((await tentar([amostra(rostoA), amostra(rostoA), amostra(rostoB)])).status, 200);
  });
});

describe('cadastro de técnicos e gestores', () => {
  let gestor; let tecnico;
  const novo = (extra = {}) => ({ matricula: '300100', nome: '  Paulo   Ribeiro ', email: 'Paulo.Ribeiro@embasa.ba.gov.br', papel: 'tecnico', ...extra });
  before(async () => { gestor = await entrar('100200', rostoB); tecnico = await entrar('204871', rostoA); });

  it('só o gestor cadastra pessoas', async () => {
    assert.equal((await req('POST', '/api/equipe', { token: tecnico, corpo: novo() })).status, 403);
    assert.equal((await req('POST', '/api/equipe', { corpo: novo() })).status, 401);
  });

  it('cadastra um técnico com senha temporária, que entra e precisa cadastrar o rosto', async () => {
    const c = await req('POST', '/api/equipe', { token: gestor, corpo: novo() });
    assert.equal(c.status, 201, JSON.stringify(c.corpo));
    assert.equal(c.h.get('cache-control'), 'no-store');
    assert.equal(c.corpo.nome, 'Paulo Ribeiro');
    assert.ok(c.corpo.senhaTemporaria.length >= 8);
    const l = await req('POST', '/api/auth/login', { corpo: { matricula: '300100', senha: c.corpo.senhaTemporaria } });
    assert.equal(l.corpo.etapa, 'face-cadastrar');
    const lista = await req('GET', '/api/equipe', { token: gestor });
    const m = lista.corpo.find((x) => x.matricula === '300100');
    assert.equal(m.papel, 'tecnico');
    assert.equal(m.senhaTemporaria, true);
    assert.equal(JSON.stringify(lista.corpo).includes(c.corpo.senhaTemporaria), false, 'a senha não volta em nenhuma listagem');
    assert.equal(JSON.stringify(await db.collection('usuarios').findOne({ matricula: '300100' })).includes(c.corpo.senhaTemporaria), false, 'só o hash é guardado');
  });

  it('marca a senha como temporária até a pessoa trocá-la', async () => {
    const c = await req('POST', '/api/equipe', { token: gestor, corpo: novo({ matricula: '300101', email: 'ana.lima@embasa.ba.gov.br', nome: 'Ana Lima', papel: 'gestor' }) });
    assert.equal(c.status, 201);
    const rostoC = norm(rand(128));
    const token = await entrar('300101', rostoC, c.corpo.senhaTemporaria);
    const eu = await req('GET', '/api/auth/eu', { token });
    assert.equal(eu.corpo.usuario.papel, 'gestor');
    assert.equal(eu.corpo.usuario.senhaTemporaria, true);
    assert.equal((await req('GET', '/api/equipe', { token })).status, 200, 'o novo gestor já acessa a equipe');
    assert.equal((await req('POST', '/api/auth/senha', { token, corpo: { atual: c.corpo.senhaTemporaria, nova: 'NovaSenha123' } })).status, 200);
    assert.equal((await req('GET', '/api/auth/eu', { token })).corpo.usuario.senhaTemporaria, false);
  });

  it('recusa matrícula ou e-mail repetidos e dados inválidos', async () => {
    assert.equal((await req('POST', '/api/equipe', { token: gestor, corpo: novo() })).status, 409);
    assert.equal((await req('POST', '/api/equipe', { token: gestor, corpo: novo({ matricula: '300102' }) })).status, 409, 'e-mail repetido');
    assert.equal((await req('POST', '/api/equipe', { token: gestor, corpo: novo({ matricula: '204871', email: 'outro@embasa.ba.gov.br' }) })).status, 409);
    for (const ruim of [{ matricula: 'abc' }, { matricula: '12' }, { nome: 'A' }, { email: 'sem-arroba' }, { papel: 'admin' }, { funcao: 'x'.repeat(81) }]) {
      assert.equal((await req('POST', '/api/equipe', { token: gestor, corpo: novo({ matricula: '300103', email: 'novo@embasa.ba.gov.br', ...ruim }) })).status, 400, JSON.stringify(ruim));
    }
  });

  it('registra o cadastro na auditoria sem a senha', async () => {
    const a = await db.collection('auditoria').find({ tipo: 'usuario-criado' }).toArray();
    assert.ok(a.length >= 2);
    assert.equal(a.some((x) => JSON.stringify(x).toLowerCase().includes('senha')), false);
    assert.equal(a[0].porMatricula, '100200');
  });

  it('o gestor pode definir a senha na criação e recusa senha fraca', async () => {
    const c = await req('POST', '/api/equipe', { token: gestor, corpo: novo({ matricula: '300110', email: 'rita.alves@embasa.ba.gov.br', nome: 'Rita Alves', senha: 'MinhaSenha1', setor: 'Laboratório', base: 'Camaçari · BA' }) });
    assert.equal(c.status, 201, JSON.stringify(c.corpo));
    assert.equal(c.corpo.senhaTemporaria, 'MinhaSenha1');
    assert.equal((await req('POST', '/api/auth/login', { corpo: { matricula: '300110', senha: 'MinhaSenha1' } })).corpo.etapa, 'face-cadastrar');
    const salvo = await db.collection('usuarios').findOne({ matricula: '300110' });
    assert.equal(salvo.setor, 'Laboratório');
    assert.equal(salvo.base, 'Camaçari · BA');
    assert.equal(JSON.stringify(salvo).includes('MinhaSenha1'), false, 'só o hash é guardado');
    for (const fraca of ['curta', ' espaco-no-inicio', 'x'.repeat(73)]) {
      assert.equal((await req('POST', '/api/equipe', { token: gestor, corpo: novo({ matricula: '300111', email: 'fraca@embasa.ba.gov.br', senha: fraca }) })).status, 400, fraca);
    }
  });

  it('o gestor redefine a senha de outra pessoa, mas não a própria por aqui', async () => {
    assert.equal((await req('POST', '/api/equipe/u300110/senha', { token: tecnico, corpo: { senha: 'Qualquer123' } })).status, 403);
    assert.equal((await req('POST', '/api/equipe/u100200/senha', { token: gestor, corpo: { senha: 'Qualquer123' } })).status, 400);
    assert.equal((await req('POST', '/api/equipe/uNAO/senha', { token: gestor, corpo: {} })).status, 404);
    assert.equal((await req('POST', '/api/equipe/u300110/senha', { token: gestor, corpo: { senha: 'curta' } })).status, 400);
    const r1 = await req('POST', '/api/equipe/u300110/senha', { token: gestor, corpo: { senha: 'Outra1234' } });
    assert.equal(r1.status, 200);
    assert.equal(r1.corpo.senhaTemporaria, 'Outra1234');
    assert.equal((await req('POST', '/api/auth/login', { corpo: { matricula: '300110', senha: 'MinhaSenha1' } })).status, 401, 'a senha antiga deixa de valer');
    assert.equal((await req('POST', '/api/auth/login', { corpo: { matricula: '300110', senha: 'Outra1234' } })).status, 200);
    const r2 = await req('POST', '/api/equipe/u300110/senha', { token: gestor, corpo: {} });
    assert.ok(r2.corpo.senhaTemporaria.length >= 8, 'sem senha informada, o servidor gera uma');
  });

  it('o gestor cadastra o rosto de outra pessoa, uma única vez, com desafio e auditoria', async () => {
    const rostoD = norm(rand(128));
    const desafio = async () => (await req('GET', '/api/auth/face/desafio', { token: gestor })).corpo.token;
    const enviar = async (token, descritores, d) => req('POST', '/api/equipe/u300110/cadastrar-face', { token, corpo: { descritores, desafio: d ?? await desafio() } });
    const boas = () => [amostra(rostoD), amostra(rostoD), amostra(rostoD), amostra(rostoD)];

    assert.equal((await enviar(tecnico, boas())).status, 403);
    assert.equal((await enviar(gestor, [amostra(rostoD)])).status, 400, 'poucas amostras');
    assert.equal((await enviar(gestor, [amostra(rostoD), amostra(rostoD), amostra(rostoB), amostra(rostoB)])).status, 422, 'amostras de pessoas diferentes');
    assert.equal((await enviar(gestor, boas(), 'desafio-falso')).status, 400);
    const d = await desafio();
    assert.equal((await enviar(gestor, boas(), d)).status, 200);
    assert.equal((await enviar(gestor, boas(), d)).status, 409, 'já tem rosto (e o desafio é de uso único)');
    const m = (await req('GET', '/api/equipe', { token: gestor })).corpo.find((x) => x.matricula === '300110');
    assert.equal(m.faceCadastrada, true);
    assert.equal((await db.collection('usuarios').findOne({ matricula: '300110' })).face.cadastradoPor, '100200');
    // No primeiro acesso a pessoa já passa pela verificação (não pelo cadastro) e entra com o próprio rosto.
    const l = await req('POST', '/api/auth/login', { corpo: { matricula: '300110', senha: 'Outra1234' } });
    assert.equal(l.status, 200);
    assert.ok((await req('POST', '/api/equipe/u300110/senha', { token: gestor, corpo: { senha: 'Final12345' } })).status === 200);
    assert.ok(await entrar('300110', rostoD, 'Final12345'));
    const a = await db.collection('auditoria').find({ tipo: 'face-cadastrada-por-gestor' }).toArray();
    assert.equal(a.length, 1);
    assert.equal(a[0].porMatricula, '100200');
    assert.equal((await req('POST', '/api/equipe/uNAO/cadastrar-face', { token: gestor, corpo: { descritores: boas(), desafio: await desafio() } })).status, 404);
  });
});

