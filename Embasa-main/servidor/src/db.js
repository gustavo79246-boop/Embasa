import { MongoClient } from 'mongodb';

export async function conectarMongo(uri, nome) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db(nome);
  await garantirIndices(db);
  return { db, fechar: () => client.close() };
}

export async function garantirIndices(db) {
  await db.collection('usuarios').createIndex({ matricula: 1 }, { unique: true });
  await db.collection('coletas').createIndex({ dataHora: -1 });
  await db.collection('coletas').createIndex({ tecnicoId: 1, dataHora: -1 });
  await db.collection('coletas').createIndex({ pontoId: 1, dataHora: -1 });
  await db.collection('coletas').createIndex({ codigoAmostra: 1 }, { unique: true });
  await db.collection('aguas').createIndex({ criadoEm: -1 });
  await db.collection('pontos').createIndex({ origemOsmId: 1 }, { sparse: true });
  await db.collection('auditoria').createIndex({ em: -1 });
  // Desafios de presença (anti-replay): expiram sozinhos depois de 10 min.
  await db.collection('desafios').createIndex({ em: 1 }, { expireAfterSeconds: 600 });
}

/** Contador atômico por dia → código da amostra CS-AAAAMMDD-001, sem colisão entre técnicos. */
export async function proximoSequencial(db, chave) {
  const r = await db.collection('contadores').findOneAndUpdate(
    { _id: chave },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return (r?.value ?? r).seq;
}

export async function auditar(db, tipo, dados = {}) {
  try {
    await db.collection('auditoria').insertOne({ tipo, ...dados, em: new Date() });
  } catch (e) {
    console.error('Falha ao gravar auditoria:', e.message);
  }
}
