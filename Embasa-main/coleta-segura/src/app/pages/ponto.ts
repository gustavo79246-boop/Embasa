import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DataService } from '../core/data.service';
import { TIPO_ROTULO, fmt, fmtCoord, fmtDataHora } from '../core/models';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-ponto',
  imports: [RouterLink, Icon],
  template: `
    @if (ponto(); as p) {
      <div><a class="back" routerLink="/mapa"><cs-icon name="back" [size]="16" /> Voltar ao mapa</a></div>
      <div class="page-head">
        <div><h1>{{ p.nome }}</h1><p>{{ p.codigo }} · {{ p.bairro }}, Salvador</p></div>
        @if (concluido()) { <span class="pill pill-green">Coletado hoje</span> } @else { <span class="pill pill-amber">Pendente</span> }
      </div>

      <div class="cols">
        <div class="stack">
          <div class="photo" style="height:260px"><div><cs-icon name="camera" [size]="30" /><br />Foto do local (cadastre uma foto de referência)</div></div>
          <div class="card">
            <h3>Como chegar</h3>
            <p style="margin-top:10px">{{ p.acesso }}</p>
            <div class="alert blue" style="margin-top:14px"><cs-icon name="scan" /><div>Confirme o código do ponto <b style="display:inline">{{ p.codigo }}</b> na placa ou no QR Code ao chegar.</div></div>
          </div>
        </div>
        <div class="stack">
          <div class="card">
            <h3>Sobre este ponto</h3>
            <dl class="kv" style="margin-top:14px">
              <div><dt>Tipo</dt><dd><span class="tipo" [class]="'tipo ' + p.tipo">{{ tipoRotulo[p.tipo] }}</span></dd></div>
              <div><dt>Endereço</dt><dd>{{ p.endereco }}</dd></div>
              <div><dt>Coordenadas</dt><dd>{{ coord() }}</dd></div>
              <div><dt>Distância</dt><dd>{{ fmt(p.distanciaKm) }} km</dd></div>
            </dl>
          </div>
          <div class="card">
            <h3>Últimas 3 coletas</h3>
            <div style="display:grid;gap:10px;margin-top:12px">
              @for (c of ultimas(); track c.id) {
                <a [routerLink]="['/confirmacao', c.id]" style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px">
                  <span>{{ dataCurta(c.dataHora) }}</span>
                  @if (c.foraDaFaixa.length) { <span class="pill pill-red">Fora da faixa</span> } @else { <span class="pill pill-green">Dentro da faixa</span> }
                </a>
              } @empty { <p class="hint">Ainda não há coletas neste ponto.</p> }
            </div>
          </div>
        </div>
      </div>

      <div class="bottom-bar">
        <div class="t"><cs-icon name="pin" /><div><b style="color:var(--ink)">Pronto para coletar?</b><br />Confirme o ponto e registre as leituras.</div></div>
        <div class="a">
          <a class="btn" [href]="rota()" target="_blank" rel="noopener"><cs-icon name="route" [size]="16" /> Traçar rota</a>
          <a class="btn primary" [routerLink]="['/coleta', p.id]"><cs-icon name="check" [size]="16" /> Iniciar coleta</a>
        </div>
      </div>
    } @else {
      <div class="card"><h3>Ponto não encontrado</h3><p class="sub">Volte ao roteiro e escolha outro ponto.</p><a class="btn primary" style="margin-top:14px" routerLink="/inicio">Ir para o início</a></div>
    }
  `,
})
export class PontoPage {
  private readonly data = inject(DataService);
  readonly id = input.required<string>();
  protected readonly fmt = fmt;
  protected readonly tipoRotulo = TIPO_ROTULO;
  protected readonly ponto = computed(() => this.data.ponto(this.id()));
  protected readonly ultimas = computed(() => this.data.ultimasDoPonto(this.id()));
  protected readonly concluido = computed(() => this.data.roteiro().find((r) => r.ponto.id === this.id())?.concluido ?? false);
  protected readonly coord = computed(() => { const p = this.ponto(); return p ? fmtCoord(p.lat, p.lng) : ''; });
  protected readonly rota = computed(() => { const p = this.ponto(); return p ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : '#'; });
  protected dataCurta(iso: string): string { return fmtDataHora(iso); }
}
