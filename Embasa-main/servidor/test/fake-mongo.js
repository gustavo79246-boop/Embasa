// Mini MongoDB em memória, só com as operações usadas pela API (para testar sem instalar o mongod).
const clone = (x) => structuredClone(x);
function casa(doc, filtro) {
  return Object.entries(filtro).every(([k, cond]) => {
    const v = doc[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, x]) => {
        if (op === '$gte') return v >= x;
        if (op === '$lt') return v < x;
        if (op === '$in') return x.includes(v);
        throw new Error('operador não suportado: ' + op);
      });
    }
    return v === cond;
  });
}
function aplicar(doc, upd) {
  for (const [k, v] of Object.entries(upd.$set ?? {})) doc[k] = clone(v);
  for (const [k, v] of Object.entries(upd.$inc ?? {})) doc[k] = (doc[k] ?? 0) + v;
}
class Colecao {
  constructor() { this.docs = []; }
  async createIndex() {}
  async insertOne(d) {
    if (d._id !== undefined && this.docs.some((x) => x._id === d._id)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    this.docs.push(clone(d)); return { insertedId: d._id };
  }
  async insertMany(ds) { for (const d of ds) await this.insertOne(d); }
  async findOne(f = {}) { const d = this.docs.find((x) => casa(x, f)); return d ? clone(d) : null; }
  find(f = {}) {
    let r = this.docs.filter((x) => casa(x, f));
    const cur = {
      sort(o) { const [[k, dir]] = Object.entries(o); r = [...r].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir); return cur; },
      async toArray() { return r.map(clone); },
    };
    return cur;
  }
  async countDocuments(f = {}) { return this.docs.filter((x) => casa(x, f)).length; }
  async updateOne(f, upd) { const d = this.docs.find((x) => casa(x, f)); if (d) aplicar(d, upd); return { matchedCount: d ? 1 : 0 }; }
  async findOneAndUpdate(f, upd, op = {}) {
    let d = this.docs.find((x) => casa(x, f));
    if (!d && op.upsert) { d = { ...f }; this.docs.push(d); }
    if (d) aplicar(d, upd);
    return d ? clone(d) : null;
  }
  async deleteMany(f = {}) { this.docs = this.docs.filter((x) => !casa(x, f)); }
}
export function bancoFalso() {
  const cols = new Map();
  return { collection: (n) => { if (!cols.has(n)) cols.set(n, new Colecao()); return cols.get(n); } };
}
