import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ChartConfiguration } from 'chart.js';
import { firstValueFrom } from 'rxjs';
import { AuthService, mensagemErro } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { PARAMS, Param, TIPO_ROTULO, fmt } from '../core/models';
import { ChartCmp } from '../shared/chart';
import { Icon } from '../shared/icon';

interface Kpi {
  total: number; conformes: number; alertas: number; conformidade: number | null; pontosCobertos: number; cobertura: number | null;
  verificadas: number; verificacaoPct: number | null; media_ph: number | null; media_temperatura: number | null; media_cloro: number | null; media_turbidez: number | null;
}
interface Dia { total: number; conformes: number; media: number | null }
interface PorPonto {
  pontoId: string; codigo: string; nome: string; tipo: string; total: number; foraDaFaixa: number; conformidade: number | null; conformidadeAnterior: number | null;
  diasSemColeta: number | null; reincidente: boolean; risco: number;
}
interface Painel {
  periodo: { de: string; ate: string; dias: number; anterior: { de: string; ate: string } };
  kpis: { atual: Kpi; anterior: Kpi };
  serieDiaria: { dia: string; diaAnterior: string; atual: Dia; anterior: Dia }[];
  porTipo: { tipo: string; rotulo: string; total: number; conformidade: number | null; conformidadeAnterior: number | null }[];
  porPonto: PorPonto[];
  porTecnico: { tecnicoId: string; nome: string; total: number; totalAnterior: number; conformidade: number | null; conformidadeAnterior: number | null; pontosDistintos: number }[];
  horas: number[];
  mapaCalor: { semanas: string[]; linhas: { pontoId: string; nome: string; valores: ({ pct: number; n: number } | null)[] }[] };
  parametro: { key: Param; rotulo: string; unidade: string; limites: { min?: number; max?: number } | null };
  insights: { nivel: 'critico' | 'alerta' | 'ok' | 'info'; titulo: string; texto: string }[];
}
interface Comparacao {
  dias: string[];
  parametro: { rotulo: string; unidade: string };
  series: { pontoId: string; nome: string; tipo: string; valores: (number | null)[]; resumo: Record<string, number | null> }[];
}

const AZUL = '#0a6cb8'; const TEAL = '#13a0a0'; const ROXO = '#7b5cd6'; const CINZA = '#9fb3c3'; const VERMELHO = '#d9534f'; const AMBAR = '#e0a526';
const PALETA = [AZUL, TEAL, ROXO, AMBAR];
const dm = (ymd: string): string => `${ymd.slice(8)}/${ymd.slice(5, 7)}`;

@Component({
  selector: 'app-painel',
  imports: [FormsModule, Icon, ChartCmp],
  template: `
    <div class="page-head">
      <div><h1>Painel de qualidade</h1>
        <p>Escolha os filtros e gere o relatório: indicadores, gráficos comparativos e exportação em Excel.</p></div>
      <div class="no-print" style="display:flex;gap:10px;flex-wrap:wrap">
        @if (gerado()) {
          <button class="btn" type="button" (click)="imprimir()"><cs-icon name="printer" [size]="16" /> Imprimir / PDF</button>
          <button class="btn primary" type="button" (click)="baixarExcel()" [disabled]="baixando() || !dados()"><cs-icon name="sheet" [size]="16" /> {{ baixando() ? 'Gerando…' : 'Baixar Excel' }}</button>
          <button class="btn" type="button" (click)="atualizar()" [disabled]="carregando()"><cs-icon name="chart" [size]="16" /> Atualizar relatório</button>
        } @else {
          <button class="btn primary" type="button" (click)="gerar()"><cs-icon name="chart" [size]="16" /> Gerar relatório</button>
        }
      </div>
    </div>

    <div class="card dash-filters no-print">
      <div class="field"><label for="f-per">Período</label>
        <select id="f-per" [ngModel]="periodo()" (ngModelChange)="periodo.set($event)">
          <option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="custom">Personalizado…</option>
        </select></div>
      @if (periodo() === 'custom') {
        <div class="field"><label for="f-de">De</label><input id="f-de" type="date" [ngModel]="de()" (ngModelChange)="de.set($event)" /></div>
        <div class="field"><label for="f-ate">Até</label><input id="f-ate" type="date" [ngModel]="ate()" (ngModelChange)="ate.set($event)" /></div>
      }
      <div class="field"><label for="f-tipo">Tipo de água</label>
        <select id="f-tipo" [ngModel]="tipo()" (ngModelChange)="tipo.set($event)">
          <option value="">Todos</option><option value="tratada">Tratada</option><option value="bruta">Bruta</option><option value="efluente">Efluente</option>
        </select></div>
      <div class="field"><label for="f-ponto">Ponto</label>
        <select id="f-ponto" [ngModel]="pontoId()" (ngModelChange)="pontoId.set($event)">
          <option value="">Todos os pontos</option>
          @for (p of data.pontos; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }
        </select></div>
      @if (auth.gestor()) {
        <div class="field"><label for="f-tec">Técnico</label>
          <select id="f-tec" [ngModel]="tecnicoId()" (ngModelChange)="tecnicoId.set($event)">
            <option value="">Toda a equipe</option>
            @for (t of tecnicos(); track t.id) { <option [value]="t.id">{{ t.nome }}</option> }
          </select></div>
      }
      <div class="field"><label for="f-par">Parâmetro nos gráficos</label>
        <select id="f-par" [ngModel]="param()" (ngModelChange)="param.set($event)">
          @for (p of params; track p.key) { <option [value]="p.key">{{ p.rotulo }}</option> }
        </select></div>
    </div>

    @if (erro()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erro() }}</div> }

    @if (dados(); as d) {
      <p class="hint" style="margin-top:-6px">Período: <b>{{ br(d.periodo.de) }}</b> a <b>{{ br(d.periodo.ate) }}</b> ({{ d.periodo.dias }} dias) · comparado com {{ br(d.periodo.anterior.de) }} a {{ br(d.periodo.anterior.ate) }}</p>

      <section class="kpis" [class.carregando]="carregando()" aria-label="Indicadores">
        @for (k of kpis(); track k.rotulo) {
          <div class="kpi">
            <span class="k">{{ k.rotulo }}</span>
            <span class="v">{{ k.valor }}</span>
            <span class="delta" [class]="'delta ' + k.delta.cls">{{ k.delta.txt }} <small>vs. anterior</small></span>
          </div>
        }
      </section>

      @if (d.insights.length) {
        <section class="card" aria-label="Principais achados">
          <h3>Principais achados</h3>
          <ul class="insights">
            @for (i of d.insights; track $index) {
              <li [class]="'ins ' + i.nivel"><b>{{ i.titulo }}</b><span>{{ i.texto }}</span></li>
            }
          </ul>
        </section>
      }

      <section class="charts" [class.carregando]="carregando()">
        <div class="card chart-card wide"><h3>Coletas por dia</h3><p class="sub">Período atual x período anterior</p>
          <cs-chart [config]="serieCfg()" [altura]="260" rotulo="Coletas por dia, período atual e anterior" /></div>
        <div class="card chart-card wide"><h3>{{ d.parametro.rotulo }} ao longo do tempo</h3>
          <p class="sub">Média diária ({{ d.parametro.unidade }}){{ d.parametro.limites ? ' · linhas vermelhas = faixa de referência' : ' · escolha um tipo de água para ver a faixa de referência' }}</p>
          <cs-chart [config]="paramCfg()" [altura]="260" rotulo="Média diária do parâmetro" /></div>
        <div class="card chart-card"><h3>Conformidade por tipo</h3><p class="sub">% dentro da faixa</p>
          <cs-chart [config]="tipoCfg()" [altura]="240" rotulo="Conformidade por tipo de água" /></div>
        <div class="card chart-card"><h3>Coletas por horário</h3><p class="sub">Quando a equipe coleta</p>
          <cs-chart [config]="horasCfg()" [altura]="240" rotulo="Coletas por hora do dia" /></div>
        <div class="card chart-card wide"><h3>Índice de risco por ponto</h3>
          <p class="sub">0 a 100: peso de leituras fora da faixa (60%), tempo sem coleta (25%) e reincidência (15%)</p>
          <cs-chart [config]="rankingCfg()" [altura]="alturaRanking()" rotulo="Índice de risco por ponto" /></div>
        @if (auth.gestor() && d.porTecnico.length > 1) {
          <div class="card chart-card wide"><h3>Comparativo entre técnicos</h3><p class="sub">Coletas no período atual x anterior</p>
            <cs-chart [config]="tecnicoCfg()" [altura]="240" rotulo="Coletas por técnico" />
            <div class="table-wrap" style="margin-top:14px"><table class="table">
              <thead><tr><th>Técnico</th><th>Coletas</th><th>Pontos distintos</th><th>Conformidade</th><th>Anterior</th></tr></thead>
              <tbody>@for (t of d.porTecnico; track t.tecnicoId) {
                <tr><td><span class="nm">{{ t.nome }}</span></td><td>{{ t.total }}</td><td>{{ t.pontosDistintos }}</td><td>{{ pct(t.conformidade) }}</td><td>{{ pct(t.conformidadeAnterior) }}</td></tr>
              }</tbody></table></div></div>
        }
      </section>

      <section class="card" aria-label="Mapa de calor">
        <h3>Mapa de calor semanal</h3><p class="sub">% de conformidade por ponto, em blocos de 7 dias (início da semana no topo)</p>
        <div class="table-wrap" style="margin-top:12px;border:0">
          <table class="heat"><thead><tr><th></th>@for (s of d.mapaCalor.semanas; track $index) { <th>{{ s }}</th> }</tr></thead>
            <tbody>@for (l of d.mapaCalor.linhas; track l.pontoId) {
              <tr><th scope="row">{{ l.nome }}</th>
                @for (v of l.valores; track $index) {
                  <td [style.background]="v ? cor(v.pct) : '#f3f7fa'" [title]="v ? v.pct + '% · ' + v.n + ' coleta(s)' : 'Sem coletas'">{{ v ? v.pct.toFixed(0) : '' }}</td>
                }</tr>
            }</tbody></table>
        </div>
        <div class="legend" style="margin-top:10px"><span><i style="background:#bfe8cf"></i> ≥ 95%</span><span><i style="background:#fff0b8"></i> 85–94%</span><span><i style="background:#fbd2a8"></i> 70–84%</span><span><i style="background:#f4a6a6"></i> &lt; 70%</span><span><i style="background:#f3f7fa;border:1px solid var(--line)"></i> sem coleta</span></div>
      </section>

      <section class="card" aria-label="Comparar pontos">
        <h3>Comparar pontos</h3><p class="sub">Escolha de 2 a 4 pontos para ver o parâmetro selecionado lado a lado</p>
        <div class="chips no-print" style="margin-top:12px">
          @for (p of data.pontos; track p.id) {
            <button type="button" [class.on]="cmpPontos().includes(p.id)" (click)="alternarPonto(p.id)">{{ p.nome }}</button>
          }
        </div>
        @if (cmpErro()) { <div class="alert amber" style="margin-top:12px"><cs-icon name="info" />{{ cmpErro() }}</div> }
        @if (cmp(); as c) {
          <div style="margin-top:14px"><cs-chart [config]="cmpCfg()" [altura]="280" rotulo="Comparação entre pontos" /></div>
          <div class="table-wrap" style="margin-top:14px"><table class="table">
            <thead><tr><th>Ponto</th><th>Tipo</th><th>Coletas</th><th>Conformidade</th><th>pH</th><th>Temp. °C</th><th>Cloro mg/L</th><th>Turbidez uT</th></tr></thead>
            <tbody>@for (s of c.series; track s.pontoId) {
              <tr><td><span class="nm">{{ s.nome }}</span></td><td>{{ tipoRotulo[s.tipo] }}</td><td>{{ s.resumo['total'] }}</td><td>{{ pct(s.resumo['conformidade']) }}</td>
                <td>{{ fmt(s.resumo['media_ph'], 1) }}</td><td>{{ fmt(s.resumo['media_temperatura'], 1) }}</td><td>{{ fmt(s.resumo['media_cloro'], 2) }}</td><td>{{ fmt(s.resumo['media_turbidez'], 2) }}</td></tr>
            }</tbody></table></div>
        }
      </section>

      <section class="card" aria-label="Pontos em detalhe">
        <h3>Pontos em detalhe</h3>
        <div class="table-wrap" style="margin-top:12px"><table class="table">
          <thead><tr><th>Ponto</th><th>Coletas</th><th>Fora da faixa</th><th>Conformidade</th><th>Anterior</th><th>Última coleta</th><th>Risco</th></tr></thead>
          <tbody>@for (p of porRisco(); track p.pontoId) {
            <tr><td><span class="nm">{{ p.nome }}</span><span class="cd">{{ p.codigo }} · {{ tipoRotulo[p.tipo] }}</span></td>
              <td>{{ p.total }}</td><td>{{ p.foraDaFaixa }}</td><td>{{ pct(p.conformidade) }}</td><td>{{ pct(p.conformidadeAnterior) }}</td>
              <td>{{ p.diasSemColeta === null ? '—' : p.diasSemColeta === 0 ? 'hoje' : 'há ' + p.diasSemColeta + ' d' }}</td>
              <td><span class="pill" [class]="'pill ' + (p.risco >= 50 ? 'pill-red' : p.risco >= 25 ? 'pill-amber' : 'pill-green')">{{ p.risco }}{{ p.reincidente ? ' · reincidente' : '' }}</span></td></tr>
          }</tbody></table></div>
      </section>
    } @else if (gerado() && !erro()) {
      <div class="card" style="text-align:center;color:var(--muted)">Carregando relatório…</div>
    } @else if (!gerado()) {
      <div class="card" style="text-align:center;color:var(--muted)">
        Ajuste os filtros acima e clique em <b>Gerar relatório</b> para ver os indicadores, gráficos e a opção de exportar em Excel.
      </div>
    }
  `,
})
export class PainelPage implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly auth = inject(AuthService);
  protected readonly data = inject(DataService);
  protected readonly params = PARAMS;
  protected readonly tipoRotulo: Record<string, string> = TIPO_ROTULO;
  protected readonly fmt = fmt;

  protected readonly periodo = signal('30');
  protected readonly de = signal('');
  protected readonly ate = signal('');
  protected readonly tipo = signal('');
  protected readonly pontoId = signal('');
  protected readonly tecnicoId = signal('');
  protected readonly param = signal<Param>('ph');
  protected readonly tecnicos = signal<{ id: string; nome: string }[]>([]);

  protected readonly gerado = signal(false);
  protected readonly dados = signal<Painel | null>(null);
  protected readonly carregando = signal(false);
  protected readonly erro = signal('');
  protected readonly baixando = signal(false);
  protected readonly cmpPontos = signal<string[]>([]);
  protected readonly cmp = signal<Comparacao | null>(null);
  protected readonly cmpErro = signal('');
  private seq = 0;
  private seqCmp = 0;

  /** Filtros comuns às chamadas de painel, comparação e Excel. */
  private filtros(): HttpParams {
    let p = new HttpParams().set('param', this.param());
    if (this.periodo() === 'custom' && this.de() && this.ate()) p = p.set('de', this.de()).set('ate', this.ate());
    else p = p.set('periodo', this.periodo() === 'custom' ? '30' : this.periodo());
    if (this.tipo()) p = p.set('tipo', this.tipo());
    if (this.pontoId()) p = p.set('pontoId', this.pontoId());
    if (this.tecnicoId()) p = p.set('tecnicoId', this.tecnicoId());
    return p;
  }
  private readonly consulta = computed(() => { this.periodo(); this.de(); this.ate(); this.tipo(); this.pontoId(); this.tecnicoId(); this.param(); return this.filtros().toString(); });
  private readonly consultaCmp = computed(() => {
    const ids = this.cmpPontos();
    if (ids.length < 2) return '';
    let p = new HttpParams().set('param', this.param()).set('pontos', ids.join(','));
    if (this.periodo() === 'custom' && this.de() && this.ate()) p = p.set('de', this.de()).set('ate', this.ate());
    else p = p.set('periodo', this.periodo() === 'custom' ? '30' : this.periodo());
    if (this.tecnicoId()) p = p.set('tecnicoId', this.tecnicoId());
    return p.toString();
  });

  constructor() {
    effect(() => { const q = this.consulta(); if (!this.gerado()) return; untracked(() => void this.buscar(q)); });
    effect(() => { const q = this.consultaCmp(); if (!this.gerado()) return; untracked(() => void this.buscarCmp(q)); });
  }

  protected gerar(): void { this.gerado.set(true); }
  protected atualizar(): void { void this.buscar(this.consulta()); void this.buscarCmp(this.consultaCmp()); }

  async ngOnInit(): Promise<void> {
    if (this.auth.gestor()) {
      try { this.tecnicos.set((await firstValueFrom(this.http.get<{ id: string; nome: string; papel: string }[]>('/api/equipe'))).filter((u) => u.papel === 'tecnico')); } catch { /* filtro opcional */ }
    }
  }

  private async buscar(q: string): Promise<void> {
    const mine = ++this.seq;
    this.carregando.set(true); this.erro.set('');
    try {
      const d = await firstValueFrom(this.http.get<Painel>('/api/dashboard?' + q));
      if (mine !== this.seq) return;
      this.dados.set(d);
      if (!this.cmpPontos().length) this.cmpPontos.set([...d.porPonto].sort((a, b) => b.risco - a.risco).slice(0, 2).map((p) => p.pontoId));
    } catch (e) { if (mine === this.seq) this.erro.set(mensagemErro(e, 'Não foi possível carregar o painel.')); }
    if (mine === this.seq) this.carregando.set(false);
  }

  private async buscarCmp(q: string): Promise<void> {
    const mine = ++this.seqCmp;
    this.cmpErro.set('');
    if (!q) { this.cmp.set(null); if (this.cmpPontos().length) this.cmpErro.set('Escolha pelo menos 2 pontos.'); return; }
    try {
      const c = await firstValueFrom(this.http.get<Comparacao>('/api/dashboard/comparar?' + q));
      if (mine === this.seqCmp) this.cmp.set(c);
    } catch (e) { if (mine === this.seqCmp) { this.cmp.set(null); this.cmpErro.set(mensagemErro(e)); } }
  }

  protected alternarPonto(id: string): void {
    this.cmpPontos.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length >= 4 ? l : [...l, id]));
  }

  protected br(ymd: string): string { return `${ymd.slice(8)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`; }
  protected pct(v: number | null | undefined): string { return v === null || v === undefined ? '—' : fmt(v, 1) + '%'; }
  protected cor(p: number): string { return p >= 95 ? '#bfe8cf' : p >= 85 ? '#fff0b8' : p >= 70 ? '#fbd2a8' : '#f4a6a6'; }
  protected imprimir(): void { window.print(); }

  protected readonly porRisco = computed(() => [...(this.dados()?.porPonto ?? [])].sort((a, b) => b.risco - a.risco));
  protected readonly alturaRanking = computed(() => Math.max(200, (this.dados()?.porPonto.length ?? 0) * 30 + 50));

  private delta(a: number | null, b: number | null, modo: 'rel' | 'pp', inverso = false): { txt: string; cls: string } {
    if (a === null || b === null || (modo === 'rel' && b === 0)) return { txt: '—', cls: 'flat' };
    const v = modo === 'rel' ? ((a - b) / b) * 100 : a - b;
    if (Math.abs(v) < 0.05) return { txt: 'estável', cls: 'flat' };
    const bom = inverso ? v < 0 : v > 0;
    return { txt: `${v > 0 ? '▲' : '▼'} ${fmt(Math.abs(v), 1)}${modo === 'rel' ? '%' : ' p.p.'}`, cls: bom ? 'good' : 'bad' };
  }

  private mediaKpi(k: Kpi, p: Param): number | null { return (k as unknown as Record<string, number | null>)['media_' + p]; }

  protected readonly kpis = computed(() => {
    const d = this.dados();
    if (!d) return [];
    const A = d.kpis.atual; const B = d.kpis.anterior;
    const par = d.parametro;
    const casas = par.key === 'cloro' || par.key === 'turbidez' ? 2 : 1;
    const ma = this.mediaKpi(A, par.key); const mb = this.mediaKpi(B, par.key);
    return [
      { rotulo: 'Coletas', valor: String(A.total), delta: this.delta(A.total, B.total, 'rel') },
      { rotulo: 'Conformidade', valor: this.pct(A.conformidade), delta: this.delta(A.conformidade, B.conformidade, 'pp') },
      { rotulo: 'Fora da faixa', valor: String(A.alertas), delta: this.delta(A.alertas, B.alertas, 'rel', true) },
      { rotulo: 'Cobertura da rede', valor: this.pct(A.cobertura), delta: this.delta(A.cobertura, B.cobertura, 'pp') },
      { rotulo: `${par.rotulo} médio`, valor: ma === null ? '—' : `${fmt(ma, casas)} ${par.unidade === 'pH' ? '' : par.unidade}`.trim(), delta: this.delta(ma, mb, 'rel') },
      { rotulo: 'Rosto verificado', valor: this.pct(A.verificacaoPct), delta: this.delta(A.verificacaoPct, B.verificacaoPct, 'pp') },
    ];
  });

  // ---------------- Configurações dos gráficos ----------------
  protected readonly serieCfg = computed<ChartConfiguration>(() => {
    const s = this.dados()?.serieDiaria ?? [];
    return {
      type: 'line',
      data: { labels: s.map((x) => dm(x.dia)), datasets: [
        { label: 'Período atual', data: s.map((x) => x.atual.total), borderColor: AZUL, backgroundColor: 'rgba(10,108,184,.12)', fill: true, tension: 0.3, pointRadius: 0, borderWidth: 2 },
        { label: 'Período anterior', data: s.map((x) => x.anterior.total), borderColor: CINZA, borderDash: [5, 4], tension: 0.3, pointRadius: 0, borderWidth: 2 },
      ] },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { maxTicksLimit: 10 } } } },
    };
  });

  protected readonly paramCfg = computed<ChartConfiguration>(() => {
    const d = this.dados();
    const s = d?.serieDiaria ?? [];
    const lim = d?.parametro.limites;
    const linha = (rotulo: string, v: number | undefined) => ({ label: rotulo, data: s.map(() => v ?? null), borderColor: VERMELHO, borderDash: [3, 3], pointRadius: 0, borderWidth: 1.5, fill: false });
    const datasets: ChartConfiguration['data']['datasets'] = [
      { label: 'Período atual', data: s.map((x) => x.atual.media), borderColor: AZUL, backgroundColor: AZUL, tension: 0.3, pointRadius: 2, borderWidth: 2, spanGaps: true },
      { label: 'Período anterior', data: s.map((x) => x.anterior.media), borderColor: CINZA, borderDash: [5, 4], tension: 0.3, pointRadius: 0, borderWidth: 2, spanGaps: true },
    ];
    if (lim?.min !== undefined) datasets.push(linha('Mínimo de referência', lim.min));
    if (lim?.max !== undefined) datasets.push(linha('Máximo de referência', lim.max));
    return { type: 'line', data: { labels: s.map((x) => dm(x.dia)), datasets }, options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { x: { ticks: { maxTicksLimit: 10 } } } } };
  });

  protected readonly tipoCfg = computed<ChartConfiguration>(() => {
    const t = this.dados()?.porTipo ?? [];
    return {
      type: 'bar',
      data: { labels: t.map((x) => x.rotulo), datasets: [
        { label: 'Atual', data: t.map((x) => x.conformidade), backgroundColor: TEAL, borderRadius: 6 },
        { label: 'Anterior', data: t.map((x) => x.conformidadeAnterior), backgroundColor: CINZA, borderRadius: 6 },
      ] },
      options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { min: 0, max: 100, ticks: { callback: (v) => v + '%' } } } },
    };
  });

  protected readonly horasCfg = computed<ChartConfiguration>(() => {
    const h = this.dados()?.horas ?? [];
    return {
      type: 'bar',
      data: { labels: h.map((_, i) => i + 'h'), datasets: [{ label: 'Coletas', data: h, backgroundColor: ROXO, borderRadius: 4 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { maxTicksLimit: 12 } } } },
    };
  });

  protected readonly rankingCfg = computed<ChartConfiguration>(() => {
    const p = this.porRisco();
    return {
      type: 'bar',
      data: { labels: p.map((x) => x.nome), datasets: [{ label: 'Risco', data: p.map((x) => x.risco), backgroundColor: p.map((x) => (x.risco >= 50 ? VERMELHO : x.risco >= 25 ? AMBAR : TEAL)), borderRadius: 4 }] },
      options: {
        indexAxis: 'y',
        plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: (c) => { const x = p[c.dataIndex]; return `${x.foraDaFaixa} fora da faixa em ${x.total} coleta(s)`; } } } },
        scales: { x: { min: 0, max: 100 } },
      },
    };
  });

  protected readonly tecnicoCfg = computed<ChartConfiguration>(() => {
    const t = this.dados()?.porTecnico ?? [];
    return {
      type: 'bar',
      data: { labels: t.map((x) => x.nome), datasets: [
        { label: 'Atual', data: t.map((x) => x.total), backgroundColor: AZUL, borderRadius: 6 },
        { label: 'Anterior', data: t.map((x) => x.totalAnterior), backgroundColor: CINZA, borderRadius: 6 },
      ] },
      options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    };
  });

  protected readonly cmpCfg = computed<ChartConfiguration>(() => {
    const c = this.cmp();
    return {
      type: 'line',
      data: { labels: (c?.dias ?? []).map(dm), datasets: (c?.series ?? []).map((s, i) => ({ label: s.nome, data: s.valores, borderColor: PALETA[i % 4], backgroundColor: PALETA[i % 4], tension: 0.3, pointRadius: 2, borderWidth: 2, spanGaps: true })) },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { x: { ticks: { maxTicksLimit: 10 } }, y: { title: { display: true, text: `${c?.parametro.rotulo ?? ''} (${c?.parametro.unidade ?? ''})` } } } },
    };
  });

  protected async baixarExcel(): Promise<void> {
    this.baixando.set(true); this.erro.set('');
    try {
      const r = await firstValueFrom(this.http.get('/api/exportar/excel', { params: this.filtros(), responseType: 'blob', observe: 'response' }));
      const nome = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'coletasegura.xlsx';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.body!);
      a.download = nome;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) { this.erro.set(mensagemErro(e, 'Não foi possível gerar o Excel.')); }
    this.baixando.set(false);
  }
}
