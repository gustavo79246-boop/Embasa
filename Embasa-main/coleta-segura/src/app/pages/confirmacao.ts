import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../core/data.service';
import { PARAMS, fmt, fmtCoord, fmtDataHora } from '../core/models';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-confirmacao',
  imports: [RouterLink, Icon],
  template: `
    @if (coleta(); as c) {
      <div class="steps" aria-label="Etapas">
        <span class="s on"><i><cs-icon name="check" [size]="14" /></i> Ponto identificado</span>
        <span class="s on"><i><cs-icon name="check" [size]="14" /></i> Leituras de campo</span>
        <span class="s on"><i>3</i> Confirmação</span>
      </div>

      <div class="card" style="max-width:760px;margin:0 auto;width:100%;display:flex;flex-direction:column;gap:18px;padding:32px">
        <div style="text-align:center;display:grid;gap:8px;justify-items:center">
          <span style="width:56px;height:56px;border-radius:50%;background:var(--green-bg);color:var(--green);display:grid;place-items:center"><cs-icon name="check" [size]="28" /></span>
          <h1 style="font-size:24px">Coleta registrada com segurança</h1>
          <p style="color:var(--muted)">O registro ficou salvo com ponto, técnico, data e GPS.</p>
          @if (c.sincronizada) { <span class="pill pill-green">Enviada ao servidor</span> } @else { <span class="pill pill-amber">Aguardando sincronização</span> }
        </div>

        <div class="grid2" style="border-top:1px solid var(--line);padding-top:18px">
          <div style="grid-column:1/-1"><b style="font-size:16px">{{ nome() }}</b>
            @if (c.foraDaFaixa.length) { <span class="pill pill-red" style="margin-left:8px">Fora da faixa</span> } @else { <span class="pill pill-green" style="margin-left:8px">Dentro da faixa</span> }</div>
          <dl class="kv"><div><dt>Código da amostra</dt><dd>{{ c.codigoAmostra }}</dd></div><div><dt>Técnico</dt><dd>{{ c.tecnico }} · {{ c.matricula }}</dd></div></dl>
          <dl class="kv"><div><dt>Data e hora</dt><dd>{{ quando() }}</dd></div><div><dt>Coordenadas</dt><dd>{{ coord() }}</dd></div></dl>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:12px;background:var(--bg);border-radius:12px;padding:16px">
          @for (p of params; track p.key) {
            <div><span class="eyebrow">{{ p.rotulo }}</span>
              <div style="font-size:18px;font-weight:700" [style.color]="c.foraDaFaixa.includes(p.key) ? 'var(--red)' : 'inherit'">{{ fmt(c.leituras[p.key], p.key === 'ph' || p.key === 'temperatura' ? 1 : 2) }} <small style="font-weight:500;color:var(--muted)">{{ p.unidade }}</small></div></div>
          }
        </div>
        @if (c.observacoes) { <div class="alert blue"><cs-icon name="pencil" /><div><b>Observações</b>{{ c.observacoes }}</div></div> }

        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a class="btn primary" style="flex:1" routerLink="/inicio">Voltar ao roteiro</a>
          <a class="btn" routerLink="/historico">Ver histórico</a>
        </div>
      </div>
    } @else {
      <div class="card"><h3>Registro não encontrado</h3><a class="btn primary" style="margin-top:14px" routerLink="/historico">Ir ao histórico</a></div>
    }
  `,
})
export class ConfirmacaoPage {
  private readonly data = inject(DataService);
  readonly coletaId = input.required<string>();
  protected readonly fmt = fmt;
  protected readonly params = PARAMS;
  protected readonly coleta = computed(() => this.data.coleta(this.coletaId()));
  protected readonly nome = computed(() => this.data.ponto(this.coleta()?.pontoId ?? '')?.nome ?? '');
  protected readonly quando = computed(() => fmtDataHora(this.coleta()?.dataHora ?? new Date().toISOString()));
  protected readonly coord = computed(() => { const c = this.coleta(); return c ? fmtCoord(c.lat, c.lng) : ''; });
}
