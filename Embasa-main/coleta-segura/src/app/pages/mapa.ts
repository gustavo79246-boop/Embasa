import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import * as L from 'leaflet';
import { AguaService } from '../core/agua.service';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { AguaEncontrada, AguaMarcada, GeometriaAgua, Ponto, TIPO_AGUA_ROTULO, TIPO_ROTULO, Tipo, TipoAgua } from '../core/models';
import { mensagemErro } from '../core/auth.service';
import { OverpassService } from '../core/overpass.service';
import { Icon } from '../shared/icon';

type Filtro = 'todos' | Tipo | 'pendentes';
const COR_AGUA: Record<TipoAgua, string> = { rio: '#0a6cb8', riacho: '#2e9bd6', lago: '#13a0a0', reservatorio: '#7b5cd6', outro: '#66798a' };

/** Converte a geometria guardada (GeoJSON simplificado, [lng,lat]) para o formato do Leaflet ([lat,lng]). */
function paraLeaflet(g: GeometriaAgua): { area: boolean; latlngs: L.LatLngExpression[] | L.LatLngExpression[][] } {
  if (g.type === 'Polygon') {
    const aneis = g.coordinates as [number, number][][];
    return { area: true, latlngs: aneis.map((anel) => anel.map(([lng, lat]) => [lat, lng] as L.LatLngExpression)) };
  }
  if (g.type === 'MultiLineString') {
    const linhas = g.coordinates as [number, number][][];
    return { area: false, latlngs: linhas.map((l) => l.map(([lng, lat]) => [lat, lng] as L.LatLngExpression)) };
  }
  const linha = g.coordinates as [number, number][];
  return { area: false, latlngs: linha.map(([lng, lat]) => [lat, lng] as L.LatLngExpression) };
}

@Component({
  selector: 'app-mapa',
  imports: [RouterLink, FormsModule, Icon],
  template: `
    <div class="page-head">
      <div><h1>Mapa</h1><p>Pontos de coleta e águas do OpenStreetMap (rios, riachos, lagos e reservatórios).</p></div>
      <a class="back" routerLink="/inicio"><cs-icon name="back" [size]="16" /> Voltar ao roteiro</a>
    </div>

    <div class="chips" role="group" aria-label="Filtros do mapa">
      @for (f of filtros; track f.id) {
        <button type="button" [class.on]="filtro() === f.id" (click)="filtro.set(f.id)">{{ f.rotulo }}</button>
      }
      <span class="hint" style="margin-left:auto">{{ visiveis().length }} pontos · filtro: {{ filtroRotulo() }}</span>
    </div>

    <div class="map-grid">
      <div class="map-box">
        <div #mapa class="map" aria-label="Mapa com os pontos de coleta e águas"></div>
        @if (selecionado(); as p) {
          <div class="map-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span class="eyebrow">Ponto selecionado</span>
              @if (concluido(p.id)) { <span class="pill pill-green">Concluído</span> } @else { <span class="pill pill-amber">Pendente</span> }
            </div>
            <div><b style="font-size:16px">{{ p.nome }}</b>
              <div class="cd" style="color:var(--muted);font-size:12.5px">{{ p.codigo }} · {{ p.bairro }} · {{ tipoRotulo[p.tipo] }}</div></div>
            <div style="display:flex;gap:10px">
              <a class="btn" style="flex:1" [href]="rota(p)" target="_blank" rel="noopener"><cs-icon name="route" [size]="16" /> Traçar rota</a>
              <a class="btn primary" style="flex:1" [routerLink]="['/ponto', p.id]"><cs-icon name="info" [size]="16" /> Ver detalhes</a>
            </div>
          </div>
        }
      </div>

      <aside class="water-panel">
        <h3><cs-icon name="wave" [size]="17" /> Águas (OpenStreetMap)</h3>
        <p class="sub">Busque rios, riachos, lagos e reservatórios próximos. Ao marcar, um ponto de coleta é criado na hora, pronto para o roteiro da equipe.</p>

        <form class="water-search" (ngSubmit)="buscarPorNome()">
          <input name="q" placeholder="Nome do rio, riacho ou lago…" [(ngModel)]="termoBusca" />
          <button class="btn" type="submit" [disabled]="buscando() || !termoBusca.trim()"><cs-icon name="search" [size]="15" /></button>
        </form>
        <button class="btn block" type="button" (click)="buscarNaArea()" [disabled]="buscando()">
          <cs-icon name="map" [size]="15" /> {{ buscando() ? 'Buscando…' : 'Buscar águas na área visível' }}
        </button>
        @if (erroBusca()) { <div class="alert red" style="margin-top:10px" role="alert"><cs-icon name="alert" />{{ erroBusca() }}</div> }
        @if (msgMarcado()) { <div class="alert green" style="margin-top:10px" role="status"><cs-icon name="check" />{{ msgMarcado() }}</div> }

        @if (resultados().length) {
          <div class="water-list">
            <p class="eyebrow" style="margin-top:14px">{{ resultados().length }} encontrada(s)</p>
            @for (a of resultados(); track a.osmId) {
              <div class="water-item" [class.on]="destaque() === a.osmId" (mouseenter)="destaque.set(a.osmId)" (mouseleave)="destaque.set(null)">
                <span class="dot" [style.background]="cor(a.tipo)"></span>
                <div class="t"><b>{{ a.nome }}</b><small>{{ tipoAguaRotulo[a.tipo] }}</small></div>
                <button class="btn" type="button" style="min-height:30px;padding:0 10px;font-size:12px" (click)="verNoMapa(a)">Ver</button>
                @if (agua.jaMarcada(a.osmId)) {
                  <span class="pill pill-green" style="white-space:nowrap">Marcada</span>
                } @else {
                  <button class="btn primary" type="button" style="min-height:30px;padding:0 10px;font-size:12px" [disabled]="marcando() === a.osmId" (click)="marcar(a)">{{ marcando() === a.osmId ? '…' : 'Marcar' }}</button>
                }
              </div>
            }
          </div>
        }

        @if (agua.lista().length) {
          <p class="eyebrow" style="margin-top:18px">{{ agua.lista().length }} marcada(s) pela equipe</p>
          <div class="water-list">
            @for (a of agua.lista(); track a.id) {
              <div class="water-item" [class.on]="destaqueMarcada() === a.id" (mouseenter)="destaqueMarcada.set(a.id)" (mouseleave)="destaqueMarcada.set(null)">
                <span class="dot" [style.background]="cor(a.tipo)"></span>
                <div class="t"><b>{{ a.nome }}</b><small>{{ tipoAguaRotulo[a.tipo] }} · {{ a.marcadoPor }}</small></div>
                <button class="btn" type="button" style="min-height:30px;padding:0 10px;font-size:12px" (click)="verMarcadaNoMapa(a)">Ver</button>
                @if (a.marcadoPorId === auth.usuario()?.id || auth.gestor()) {
                  <button class="btn" type="button" style="min-height:30px;padding:0 10px;font-size:12px;color:var(--red)" (click)="remover(a)"><cs-icon name="trash" [size]="14" /></button>
                }
              </div>
            }
          </div>
        }
        @if (erroAgua()) { <div class="alert red" style="margin-top:10px" role="alert"><cs-icon name="alert" />{{ erroAgua() }}</div> }
      </aside>
    </div>

    <div class="legend">
      <span><i style="background:var(--blue)"></i> Bruta</span>
      <span><i style="background:var(--teal)"></i> Tratada</span>
      <span><i style="background:var(--purple)"></i> Efluente</span>
      <span><i style="background:#9fb3c3"></i> Concluído (esmaecido)</span>
      <span><i style="background:#0a6cb8;opacity:.55"></i> Água encontrada (OSM)</span>
      <span><i style="background:#0a6cb8"></i> Água marcada pela equipe</span>
    </div>
  `,
  styles: [`
    .map-grid { display: grid; grid-template-columns: 1fr 300px; gap: 16px; align-items: start; }
    .water-panel { background: #fff; border: 1px solid var(--line); border-radius: var(--r); padding: 16px; max-height: 640px; overflow: auto; }
    .water-panel h3 { display: flex; align-items: center; gap: 8px; font-size: 15px; }
    .water-search { display: flex; gap: 8px; margin: 12px 0 10px; }
    .water-search input { flex: 1; }
    .water-list { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
    .water-item { display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 10px; border: 1px solid transparent; }
    .water-item.on { background: var(--blue-bg); border-color: var(--blue); }
    .water-item .dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
    .water-item .t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .water-item .t b { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .water-item .t small { color: var(--muted); font-size: 11px; }
    @media (max-width: 900px) { .map-grid { grid-template-columns: 1fr; } .water-panel { max-height: none; } }
  `],
})
export class MapaPage implements AfterViewInit, OnInit, OnDestroy {
  protected readonly data = inject(DataService);
  protected readonly agua = inject(AguaService);
  protected readonly auth = inject(AuthService);
  private readonly overpass = inject(OverpassService);
  protected readonly tipoRotulo = TIPO_ROTULO;
  protected readonly tipoAguaRotulo = TIPO_AGUA_ROTULO;
  private readonly router = inject(Router);
  private readonly el = viewChild.required<ElementRef<HTMLDivElement>>('mapa');
  private map?: L.Map;
  private camadaPontos = L.layerGroup();
  private camadaAguasEncontradas = L.layerGroup();
  private camadaAguasMarcadas = L.layerGroup();

  protected readonly filtros: { id: Filtro; rotulo: string }[] = [
    { id: 'todos', rotulo: 'Todos' }, { id: 'bruta', rotulo: 'Bruta' }, { id: 'tratada', rotulo: 'Tratada' },
    { id: 'efluente', rotulo: 'Efluente' }, { id: 'pendentes', rotulo: 'Pendentes' },
  ];
  protected readonly filtro = signal<Filtro>('todos');
  protected readonly selecionado = signal<Ponto | null>(null);
  protected readonly filtroRotulo = computed(() => this.filtros.find((f) => f.id === this.filtro())!.rotulo);
  protected readonly visiveis = computed(() => {
    const f = this.filtro();
    return this.data.roteiro().filter((r) => (f === 'todos' ? true : f === 'pendentes' ? !r.concluido : r.ponto.tipo === f)).map((r) => r.ponto);
  });

  protected termoBusca = '';
  protected readonly resultados = signal<AguaEncontrada[]>([]);
  protected readonly buscando = signal(false);
  protected readonly erroBusca = signal('');
  protected readonly erroAgua = signal('');
  protected readonly marcando = signal<string | null>(null);
  protected readonly destaque = signal<string | null>(null);
  protected readonly destaqueMarcada = signal<string | null>(null);

  constructor() {
    effect(() => { this.visiveis(); this.selecionado(); this.desenharPontos(); });
    effect(() => { this.resultados(); this.destaque(); this.desenharEncontradas(); });
    effect(() => { this.agua.lista(); this.destaqueMarcada(); this.desenharMarcadas(); });
  }

  async ngOnInit(): Promise<void> {
    try { await this.agua.carregar(); } catch (e) { this.erroAgua.set(mensagemErro(e, 'Não foi possível carregar as águas marcadas.')); }
  }

  ngAfterViewInit(): void {
    this.map = L.map(this.el().nativeElement, { zoomControl: true }).setView([-12.97, -38.47], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(this.map);
    this.camadaAguasEncontradas.addTo(this.map);
    this.camadaAguasMarcadas.addTo(this.map);
    this.camadaPontos.addTo(this.map);
    this.desenharPontos(); this.desenharMarcadas();
    const alvo = this.data.pontos.map((p) => [p.lat, p.lng] as L.LatLngTuple);
    this.map.fitBounds(L.latLngBounds(alvo), { padding: [40, 40] });
  }

  ngOnDestroy(): void { this.map?.remove(); }

  protected concluido(id: string): boolean { return this.data.roteiro().find((r) => r.ponto.id === id)?.concluido ?? false; }
  protected rota(p: Ponto): string { return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`; }
  protected cor(t: TipoAgua): string { return COR_AGUA[t]; }

  private boundsAtuais(): { s: number; w: number; n: number; e: number } {
    const b = this.map!.getBounds();
    return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() };
  }

  protected async buscarNaArea(): Promise<void> {
    if (!this.map) return;
    this.buscando.set(true); this.erroBusca.set('');
    try {
      const r = await this.overpass.buscarNaArea(this.boundsAtuais());
      this.resultados.set(r);
      if (!r.length) this.erroBusca.set('Nenhuma água com nome encontrada nesta área. Tente afastar o mapa ou buscar por nome.');
    } catch (e) { this.erroBusca.set(mensagemErro(e, 'Não consegui consultar o OpenStreetMap agora. Tente de novo em instantes.')); }
    this.buscando.set(false);
  }

  protected async buscarPorNome(): Promise<void> {
    if (!this.map || !this.termoBusca.trim()) return;
    this.buscando.set(true); this.erroBusca.set('');
    try {
      // Busca numa área ampliada ao redor do que está visível, para achar o rio mesmo fora da tela.
      const b = this.map.getBounds().pad(2);
      const r = await this.overpass.buscarPorNome(this.termoBusca, { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() });
      this.resultados.set(r);
      if (!r.length) this.erroBusca.set(`Nada encontrado para "${this.termoBusca}" na região de Salvador.`);
    } catch (e) { this.erroBusca.set(mensagemErro(e, 'Não consegui consultar o OpenStreetMap agora. Tente de novo em instantes.')); }
    this.buscando.set(false);
  }

  protected verNoMapa(a: AguaEncontrada): void {
    this.destaque.set(a.osmId);
    this.map?.setView([a.lat, a.lng], Math.max(this.map.getZoom(), 14));
  }
  protected verMarcadaNoMapa(a: AguaMarcada): void {
    this.destaqueMarcada.set(a.id);
    this.map?.setView([a.lat, a.lng], Math.max(this.map.getZoom(), 14));
  }

  protected readonly msgMarcado = signal('');

  protected async marcar(a: AguaEncontrada): Promise<void> {
    this.marcando.set(a.osmId); this.erroAgua.set(''); this.msgMarcado.set('');
    try {
      const r = await this.agua.marcar(a);
      this.msgMarcado.set(r.ponto ? `"${a.nome}" marcada — ponto de coleta ${r.ponto.codigo} criado.` : `"${a.nome}" marcada.`);
      setTimeout(() => this.msgMarcado.set(''), 6000);
    } catch (e) { this.erroAgua.set(mensagemErro(e, 'Não foi possível marcar esta água.')); }
    this.marcando.set(null);
  }

  protected async remover(a: AguaMarcada): Promise<void> {
    if (!confirm(`Remover a marcação de "${a.nome}"? Some para toda a equipe.`)) return;
    this.erroAgua.set('');
    try { await this.agua.remover(a.id); } catch (e) { this.erroAgua.set(mensagemErro(e, 'Não foi possível remover.')); }
  }

  private desenharPontos(): void {
    if (!this.map) return;
    this.camadaPontos.clearLayers();
    const sel = this.selecionado();
    for (const p of this.visiveis()) {
      const feito = this.concluido(p.id);
      const icone = L.divIcon({
        className: '', iconSize: [30, 30], iconAnchor: [15, 30],
        html: `<span class="pin ${p.tipo}${feito ? ' feito' : ''}${sel?.id === p.id ? ' sel' : ''}"></span>`,
      });
      L.marker([p.lat, p.lng], { icon: icone, title: p.nome, keyboard: true }).on('click', () => this.selecionado.set(p)).addTo(this.camadaPontos);
    }
  }

  /** Resultados de busca ainda não marcados: contorno tracejado e semitransparente. */
  private desenharEncontradas(): void {
    if (!this.map) return;
    this.camadaAguasEncontradas.clearLayers();
    const destaque = this.destaque();
    for (const a of this.resultados()) {
      if (this.agua.jaMarcada(a.osmId)) continue;
      const emFoco = destaque === a.osmId;
      const corBase = this.cor(a.tipo);
      const estilo: L.PathOptions = { color: corBase, weight: emFoco ? 5 : 3, opacity: emFoco ? 0.95 : 0.55, dashArray: '6 5', fillOpacity: emFoco ? 0.25 : 0.12 };
      if (a.geometria) {
        const g = paraLeaflet(a.geometria);
        const camada = g.area ? L.polygon(g.latlngs as L.LatLngExpression[][], estilo) : L.polyline(g.latlngs, estilo);
        camada.bindTooltip(a.nome, { sticky: true }).addTo(this.camadaAguasEncontradas);
      } else {
        L.circleMarker([a.lat, a.lng], { radius: emFoco ? 9 : 6, color: corBase, weight: 2, fillOpacity: 0.5 }).bindTooltip(a.nome).addTo(this.camadaAguasEncontradas);
      }
    }
  }

  /** Águas marcadas (persistidas): contorno sólido, com popup. */
  private desenharMarcadas(): void {
    if (!this.map) return;
    this.camadaAguasMarcadas.clearLayers();
    const destaque = this.destaqueMarcada();
    for (const a of this.agua.lista()) {
      const emFoco = destaque === a.id;
      const corBase = this.cor(a.tipo);
      const estilo: L.PathOptions = { color: corBase, weight: emFoco ? 5 : 3, opacity: 0.95, fillOpacity: 0.25 };
      const popup = `<b>${esc(a.nome)}</b><br>${this.tipoAguaRotulo[a.tipo]} · marcado por ${esc(a.marcadoPor)}`;
      if (a.geometria) {
        const g = paraLeaflet(a.geometria);
        const camada = g.area ? L.polygon(g.latlngs as L.LatLngExpression[][], estilo) : L.polyline(g.latlngs, estilo);
        camada.bindPopup(popup).addTo(this.camadaAguasMarcadas);
      } else {
        L.circleMarker([a.lat, a.lng], { radius: emFoco ? 9 : 7, color: corBase, weight: 2, fillOpacity: 0.6 }).bindPopup(popup).addTo(this.camadaAguasMarcadas);
      }
    }
  }
}

function esc(s: string): string { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
