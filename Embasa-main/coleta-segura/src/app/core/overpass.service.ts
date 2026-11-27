import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AguaEncontrada } from './models';
import { ElementoOverpass, dedupAguas, elementoParaAgua, sanitizarBusca } from './overpass-parse';

/** Overpass API (espelhos públicos): a primeira falha tenta o próximo, antes de desistir. */
const ESPELHOS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
interface RespostaOverpass { elements: ElementoOverpass[] }

@Injectable({ providedIn: 'root' })
export class OverpassService {
  private readonly http = inject(HttpClient);

  private async consultar(ql: string): Promise<ElementoOverpass[]> {
    let ultimoErro: unknown;
    for (const url of ESPELHOS) {
      try {
        const r = await firstValueFrom(this.http.post<RespostaOverpass>(url, 'data=' + encodeURIComponent(ql), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }));
        return r.elements ?? [];
      } catch (e) { ultimoErro = e; }
    }
    throw ultimoErro instanceof Error ? ultimoErro : new Error('Falha ao consultar o OpenStreetMap (Overpass API). Tente de novo em alguns segundos.');
  }

  private filtros(bbox: string, nome?: string): string {
    const filtro = nome ? `["name"~"${sanitizarBusca(nome)}",i]` : '["name"]';
    return `way["waterway"~"^(river|stream|canal|ditch|drain)$"]${filtro}(${bbox});
      way["natural"="water"]${filtro}(${bbox});
      way["landuse"="reservoir"]${filtro}(${bbox});
      relation["natural"="water"]${filtro}(${bbox});`;
  }

  /** Busca águas dentro dos limites visíveis do mapa (sem filtro de nome). */
  async buscarNaArea(b: { s: number; w: number; n: number; e: number }): Promise<AguaEncontrada[]> {
    const bbox = `${b.s},${b.w},${b.n},${b.e}`;
    const els = await this.consultar(`[out:json][timeout:20];(${this.filtros(bbox)});out geom 200;`);
    return dedupAguas(els.map(elementoParaAgua).filter((x): x is AguaEncontrada => !!x));
  }

  /** Busca por nome numa região ampla (grande Salvador), para quando o rio/lago não está na tela. */
  async buscarPorNome(nome: string, b: { s: number; w: number; n: number; e: number }): Promise<AguaEncontrada[]> {
    if (!sanitizarBusca(nome)) return [];
    const bbox = `${b.s},${b.w},${b.n},${b.e}`;
    const els = await this.consultar(`[out:json][timeout:20];(${this.filtros(bbox, nome)});out geom 60;`);
    return dedupAguas(els.map(elementoParaAgua).filter((x): x is AguaEncontrada => !!x));
  }
}
