import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService, Usuario } from './auth.service';
import { Coleta, Leituras, Ponto } from './models';

function ymd(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
function mesmoDia(a: Date, b: Date): boolean { return ymd(a) === ymd(b); }

/** Dados do app vindos da API (MongoDB). Cada usuário só recebe o que o seu papel permite. */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  readonly online = signal(navigator.onLine);
  readonly carregado = signal(false);
  readonly pontosSig = signal<Ponto[]>([]);
  readonly coletas = signal<Coleta[]>([]);
  carregadoEm = new Date();

  get tecnico(): Usuario { return this.auth.usuario()!; }
  get pontos(): Ponto[] { return this.pontosSig(); }

  /** Roteiro do dia: pendentes primeiro (por distância), concluídos depois. */
  readonly roteiro = computed(() => {
    const hoje = new Date();
    const feitas = new Map<string, Coleta>();
    for (const c of this.coletas()) if (mesmoDia(new Date(c.dataHora), hoje) && !feitas.has(c.pontoId)) feitas.set(c.pontoId, c);
    return this.pontosSig()
      .map((ponto) => ({ ponto, coleta: feitas.get(ponto.id) ?? null, concluido: feitas.has(ponto.id) }))
      .sort((a, b) => Number(a.concluido) - Number(b.concluido) || a.ponto.distanciaKm - b.ponto.distanciaKm);
  });
  readonly concluidos = computed(() => this.roteiro().filter((r) => r.concluido).length);
  readonly pendentes = computed(() => this.roteiro().filter((r) => !r.concluido));

  constructor() {
    addEventListener('online', () => this.online.set(true));
    addEventListener('offline', () => this.online.set(false));
  }

  async carregar(): Promise<void> {
    const [pontos, coletas] = await Promise.all([
      firstValueFrom(this.http.get<Ponto[]>('/api/pontos')),
      firstValueFrom(this.http.get<Coleta[]>('/api/coletas')),
    ]);
    this.pontosSig.set(pontos);
    this.coletas.set(coletas);
    this.carregadoEm = new Date();
    this.carregado.set(true);
  }

  async sair(): Promise<void> {
    await this.auth.sair();
    this.carregado.set(false);
    this.pontosSig.set([]);
    this.coletas.set([]);
  }

  ponto(id: string): Ponto | undefined { return this.pontosSig().find((p) => p.id === id); }

  /** Insere um ponto recém-criado (ex.: gerado ao marcar uma água real no mapa) sem precisar recarregar tudo. */
  adicionarPontoLocal(p: Ponto): void {
    this.pontosSig.update((l) => (l.some((x) => x.id === p.id) ? l : [...l, p].sort((a, b) => a.distanciaKm - b.distanciaKm)));
  }

  pontoPorCodigo(texto: string): Ponto | undefined {
    const t = texto.trim().toUpperCase();
    return this.pontosSig().find((p) => t === p.codigo || t.includes(p.codigo));
  }

  coleta(id: string): Coleta | undefined { return this.coletas().find((c) => c.id === id); }

  ultimasDoPonto(pontoId: string, n = 3): Coleta[] { return this.coletas().filter((c) => c.pontoId === pontoId).slice(0, n); }

  /** O servidor define o código definitivo (contador atômico por dia); o app só o recebe de volta. */
  async registrar(dados: { ponto: Ponto; leituras: Leituras; observacoes: string; lat: number; lng: number; temFoto: boolean }): Promise<Coleta> {
    const c = await firstValueFrom(this.http.post<Coleta>('/api/coletas', {
      pontoId: dados.ponto.id, leituras: dados.leituras, observacoes: dados.observacoes, lat: dados.lat, lng: dados.lng, temFoto: dados.temFoto,
    }));
    this.coletas.update((l) => [c, ...l]);
    return c;
  }
}
