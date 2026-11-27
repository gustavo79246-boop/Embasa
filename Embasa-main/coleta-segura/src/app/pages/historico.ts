import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DataService } from '../core/data.service';
import { PARAMS, fmtDataHora } from '../core/models';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-historico',
  imports: [FormsModule, Icon],
  template: `
    <div class="page-head">
      <div><h1>Histórico de coletas</h1><p>Consulte os registros e acompanhe a atualização de cada amostra.</p></div>
      <button class="btn" type="button" (click)="exportar()" [disabled]="!lista().length"><cs-icon name="download" [size]="16" /> Exportar CSV</button>
    </div>

    <section class="stats" style="grid-template-columns:repeat(3,1fr)" aria-label="Resumo do período">
      <div class="stat"><span class="k">Registros no período</span><span class="v">{{ lista().length }}</span></div>
      <div class="stat"><span class="k">Dentro da faixa</span><span class="v" style="color:var(--green)">{{ dentro() }}</span></div>
      <div class="stat"><span class="k">Fora da faixa</span><span class="v" style="color:var(--red)">{{ lista().length - dentro() }}</span></div>
    </section>

    <div class="card grid2" style="grid-template-columns:repeat(3,1fr)">
      <div class="field"><label for="per">Período</label>
        <select id="per" [ngModel]="periodo()" (ngModelChange)="periodo.set($event)"><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="0">Todo o histórico</option></select></div>
      <div class="field"><label for="res">Resultado</label>
        <select id="res" [ngModel]="resultado()" (ngModelChange)="resultado.set($event)"><option value="todos">Todos</option><option value="dentro">Dentro da faixa</option><option value="fora">Fora da faixa</option></select></div>
      <div class="field"><label for="tp">Tipo</label>
        <select id="tp" [ngModel]="tipo()" (ngModelChange)="tipo.set($event)"><option value="todos">Todos os tipos</option><option value="tratada">Tratada</option><option value="bruta">Bruta</option><option value="efluente">Efluente</option></select></div>
    </div>

    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Código</th><th>Ponto</th><th>Data e hora</th><th>Resultado</th><th>Envio</th></tr></thead>
        <tbody>
          @for (l of lista(); track l.c.id) {
            <tr class="click" tabindex="0" (click)="abrir(l.c.id)" (keydown.enter)="abrir(l.c.id)">
              <td><span class="nm">{{ l.c.codigoAmostra }}</span></td>
              <td><span class="nm">{{ l.nome }}</span><span class="cd">{{ l.c.tecnico }}</span></td>
              <td>{{ quando(l.c.dataHora) }}</td>
              <td>@if (l.c.foraDaFaixa.length) { <span class="pill pill-red">Fora da faixa · {{ nomesFora(l.c.foraDaFaixa) }}</span> } @else { <span class="pill pill-green">Dentro da faixa</span> }</td>
              <td>@if (l.c.sincronizada) { <span class="pill pill-blue">Enviada</span> } @else { <span class="pill pill-amber">Pendente</span> }</td>
            </tr>
          } @empty { <tr><td colspan="5" style="text-align:center;color:var(--muted);padding:32px">Nenhuma coleta encontrada com esses filtros.</td></tr> }
        </tbody>
      </table>
    </div>
  `,
})
export class HistoricoPage {
  private readonly data = inject(DataService);
  private readonly router = inject(Router);
  protected readonly periodo = signal('30');
  protected readonly resultado = signal('todos');
  protected readonly tipo = signal('todos');

  protected readonly lista = computed(() => {
    const dias = Number(this.periodo());
    const corte = dias ? Date.now() - dias * 86400000 : 0;
    return this.data.coletas()
      .map((c) => ({ c, nome: this.data.ponto(c.pontoId)?.nome ?? c.pontoId, tipo: this.data.ponto(c.pontoId)?.tipo }))
      .filter((l) => new Date(l.c.dataHora).getTime() >= corte)
      .filter((l) => this.resultado() === 'todos' || (this.resultado() === 'fora') === l.c.foraDaFaixa.length > 0)
      .filter((l) => this.tipo() === 'todos' || l.tipo === this.tipo());
  });
  protected readonly dentro = computed(() => this.lista().filter((l) => !l.c.foraDaFaixa.length).length);

  protected quando(iso: string): string { return fmtDataHora(iso); }
  protected nomesFora(ks: string[]): string { return ks.map((k) => PARAMS.find((p) => p.key === k)?.rotulo ?? k).join(', '); }
  protected abrir(id: string): void { this.router.navigate(['/confirmacao', id]); }

  protected exportar(): void {
    const cab = ['codigo', 'ponto', 'data_hora', 'tecnico', 'ph', 'temperatura_c', 'cloro_mg_l', 'turbidez_uT', 'fora_da_faixa', 'observacoes'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const linhas = this.lista().map(({ c, nome }) => [c.codigoAmostra, nome, c.dataHora, c.tecnico, c.leituras.ph, c.leituras.temperatura, c.leituras.cloro, c.leituras.turbidez, c.foraDaFaixa.join('|'), c.observacoes].map(esc).join(';'));
    const blob = new Blob(['\ufeff' + [cab.join(';'), ...linhas].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'coletas.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
