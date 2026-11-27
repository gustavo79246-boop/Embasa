import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DataService } from './data.service';
import { AguaEncontrada, AguaMarcada, Ponto } from './models';

interface RespostaMarcar { agua: AguaMarcada; ponto: Ponto | null }

/**
 * Águas marcadas no mapa (persistidas no MongoDB, compartilhadas com toda a equipe). Marcar uma água
 * REAL (vinda da busca no OpenStreetMap) já cria, na hora, o ponto de coleta correspondente.
 */
@Injectable({ providedIn: 'root' })
export class AguaService {
  private readonly http = inject(HttpClient);
  private readonly data = inject(DataService);
  readonly lista = signal<AguaMarcada[]>([]);
  readonly carregado = signal(false);

  async carregar(): Promise<void> {
    this.lista.set(await firstValueFrom(this.http.get<AguaMarcada[]>('/api/aguas')));
    this.carregado.set(true);
  }

  /** Marca a água e devolve também o ponto de coleta criado (se for a primeira vez que esse local é marcado). */
  async marcar(a: AguaEncontrada, observacao = ''): Promise<RespostaMarcar> {
    const r = await firstValueFrom(this.http.post<RespostaMarcar>('/api/aguas', { ...a, observacao }));
    this.lista.update((l) => [r.agua, ...l]);
    if (r.ponto) this.data.adicionarPontoLocal(r.ponto);
    return r;
  }

  async remover(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/aguas/${id}`));
    this.lista.update((l) => l.filter((a) => a.id !== id));
  }

  jaMarcada(osmId: string): boolean {
    return this.lista().some((a) => a.osmId === osmId);
  }
}
