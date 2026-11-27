import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DataService } from '../core/data.service';
import { TIPO_ROTULO, fmt } from '../core/models';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-inicio',
  imports: [RouterLink, Icon],
  template: `
    <div class="page-head">
      <div><h1>{{ saudacao() }}, {{ primeiroNome }}.</h1><p>Seu roteiro de hoje: confira o que você precisa coletar em campo.</p></div>
      <span class="card" style="padding:10px 16px;font-size:13px;color:var(--muted)">{{ hoje }}</span>
    </div>

    @if (!data.online()) {
      <div class="alert amber" role="status"><cs-icon name="wifioff" /><div><b>Você está offline</b>Sem conexão, o envio dos registros fica indisponível até o sinal voltar.</div></div>
    } @else {
      <div class="alert blue" role="status"><cs-icon name="info" /><div><b>Roteiro carregado às {{ hora }}</b>Conectado. Seus registros são enviados assim que você os confirma.</div></div>
    }

    <section class="stats" aria-label="Resumo do dia">
      <div class="stat hero">
        <span class="k">Seu progresso de hoje</span>
        <div class="row"><span class="v">{{ data.concluidos() }} de {{ total }}</span><span class="d">coletas concluídas</span><span class="pct">{{ pct() }}%</span></div>
        <div class="bar"><i [style.width.%]="pct()"></i></div>
      </div>
      <div class="stat"><span class="k"><cs-icon name="pin" [size]="16" /> Próximo ponto</span>
        <span class="v">{{ proximo() ? fmt(proximo()!.ponto.distanciaKm) + ' km' : '—' }}</span>
        <span class="d">{{ proximo()?.ponto?.nome ?? 'Nenhum ponto pendente' }}</span></div>
      <div class="stat"><span class="k"><cs-icon name="history" [size]="16" /> A coletar</span>
        <span class="v">{{ pad(data.pendentes().length) }}</span><span class="d">pontos no roteiro de hoje</span></div>
    </section>

    <div class="page-head" style="align-items:center">
      <div><h3 style="font-size:18px">Pontos do dia</h3><p style="font-size:13px">Roteiro Salvador · Setor 03</p></div>
      <div style="display:flex;gap:10px">
        <a class="btn" routerLink="/mapa"><cs-icon name="map" [size]="16" /> Ver no mapa</a>
        <a class="btn primary" routerLink="/qr"><cs-icon name="scan" [size]="16" /> Escanear QR Code</a>
      </div>
    </div>

    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Ponto de coleta</th><th>Tipo</th><th>Distância</th><th>Status</th><th></th></tr></thead>
        <tbody>
          @for (r of data.roteiro(); track r.ponto.id) {
            <tr class="click" tabindex="0" (click)="abrir(r.ponto.id)" (keydown.enter)="abrir(r.ponto.id)">
              <td><span class="nm">{{ r.ponto.nome }}</span><span class="cd">{{ r.ponto.codigo }} · {{ r.ponto.bairro }}</span></td>
              <td><span class="tipo" [class]="'tipo ' + r.ponto.tipo">{{ tipoRotulo[r.ponto.tipo] }}</span></td>
              <td>{{ fmt(r.ponto.distanciaKm) }} km</td>
              <td>@if (r.concluido) { <span class="pill pill-green">Concluído</span> } @else { <span class="pill pill-amber">Pendente</span> }</td>
              <td style="text-align:right;color:var(--muted)"><cs-icon name="chevron" /></td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <p class="hint" style="justify-content:space-between"><span>Exibindo {{ total }} de {{ total }} pontos do roteiro.</span></p>
  `,
})
export class InicioPage {
  protected readonly data = inject(DataService);
  private readonly router = inject(Router);
  protected readonly fmt = fmt;
  protected readonly tipoRotulo = TIPO_ROTULO;
  protected readonly total = this.data.pontos.length;
  protected readonly primeiroNome = this.data.tecnico.nome.split(' ')[0];
  protected readonly pct = computed(() => Math.round((this.data.concluidos() / this.total) * 100));
  protected readonly proximo = computed(() => this.data.pendentes()[0] ?? null);
  protected readonly hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  protected readonly hora = this.data.carregadoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  protected saudacao(): string {
    const h = new Date().getHours();
    return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  }
  protected pad(n: number): string { return String(n).padStart(2, '0'); }
  protected abrir(id: string): void { this.router.navigate(['/ponto', id]); }
}
