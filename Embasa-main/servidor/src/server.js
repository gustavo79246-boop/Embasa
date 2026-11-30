import { config } from './config.js';
import { conectarMongo } from './db.js';
import { criarApp } from './app.js';
import { semear } from './seed.js';
import { limparAntigas } from './gravacoes.js';

let conexao;
try {
  conexao = await conectarMongo(config.mongoUri, config.mongoDb);
} catch (e) {
  console.error(`\nNão consegui conectar ao MongoDB em ${config.mongoUri}.\n` +
    'Confirme que o MongoDB está rodando (serviço "MongoDB" no Windows, "brew services start mongodb-community" no macOS\n' +
    'ou "sudo systemctl start mongod" no Linux) ou ajuste MONGO_URI.\nDetalhe:', e.message, '\n');
  process.exit(1);
}
const { db } = conexao;
const populado = await semear(db);
if (populado) console.log('Banco vazio: dados de demonstração criados.', populado);

if (config.gravacaoAtiva) {
  const limpar = () => limparAntigas(config.gravacaoDir, config.gravacaoDias)
    .then((n) => { if (n) console.log(`Gravações antigas apagadas: ${n}`); })
    .catch((e) => console.error('Falha ao limpar gravações:', e.message));
  limpar();
  setInterval(limpar, 6 * 3600_000).unref();
}

const app = criarApp(db, config);
const servidor = app.listen(config.porta, () => console.log(`ColetaSegura API em http://localhost:${config.porta}  (MongoDB: ${config.mongoUri}/${config.mongoDb})`));
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => servidor.close(async () => { await conexao.fechar(); process.exit(0); }));
