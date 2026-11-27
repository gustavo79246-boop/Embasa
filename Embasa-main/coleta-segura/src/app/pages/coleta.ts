import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService, mensagemErro } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { FAIXAS, Leituras, OBRIGATORIOS, PARAMS, Param, fmtCoord, fmtDataHora, parametrosForaDaFaixa, parseNumero, textoFaixa } from '../core/models';
import { Icon } from '../shared/icon';

type Estado = 'vazio' | 'invalido' | 'ok' | 'fora' | 'neutro';

@Component({
  selector: 'app-coleta',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    @if (ponto(); as p) {
      <div class="page-head">
        <div><h1>Leituras de campo</h1><p>{{ p.nome }} · {{ p.codigo }} · Água {{ p.tipo }}</p></div>
        <a class="back" [routerLink]="['/ponto', p.id]"><cs-icon name="back" [size]="16" /> Voltar ao ponto</a>
      </div>

      <div class="steps" aria-label="Etapas">
        <span class="s on"><i><cs-icon name="check" [size]="14" /></i> Ponto identificado</span>
        <span class="s on"><i>2</i> Leituras de campo</span>
        <span class="s"><i>3</i> Confirmação</span>
      </div>

      <div class="cols">
        <div class="stack">
          <div class="card">
            <h3>Parâmetros da água</h3>
            <p class="sub">Confira as leituras do equipamento antes de registrar.</p>
            <div class="grid2" style="margin-top:16px">
              @for (pr of params; track pr.key) {
                <div class="field" [class.bad]="estado(pr.key) === 'invalido' || (tentou() && estado(pr.key) === 'vazio')" [class.warn]="estado(pr.key) === 'fora'" [class.good]="estado(pr.key) === 'ok'">
                  <label [for]="pr.key">{{ pr.rotulo }}{{ obrigatorio(pr.key) ? '' : ' (opcional)' }}</label>
                  <div class="input-un">
                    <input [id]="pr.key" [name]="pr.key" inputmode="decimal" autocomplete="off" [value]="vals()[pr.key]" (input)="definir(pr.key, $any($event.target).value)" />
                    <span>{{ pr.unidade }}</span>
                  </div>
                  @switch (estado(pr.key)) {
                    @case ('invalido') { <span class="hint bad"><cs-icon name="alert" [size]="14" /> Valor inválido (aceito de {{ pr.limites[0] }} a {{ pr.limites[1] }})</span> }
                    @case ('fora') { <span class="hint warn"><cs-icon name="alert" [size]="14" /> Fora da faixa · {{ faixa(pr.key, pr.unidade) }}</span> }
                    @case ('ok') { <span class="hint ok"><cs-icon name="check" [size]="14" /> Dentro da faixa · {{ faixa(pr.key, pr.unidade) }}</span> }
                    @default {
                      @if (tentou() && estado(pr.key) === 'vazio') { <span class="hint bad"><cs-icon name="alert" [size]="14" /> Campo obrigatório</span> }
                      @else { <span class="hint">{{ faixa(pr.key, pr.unidade) }}</span> }
                    }
                  }
                </div>
              }
            </div>
          </div>
          <div class="card">
            <div class="field"><label for="obs">Observações</label>
              <textarea id="obs" name="obs" placeholder="Descreva situações incomuns, como odor, cor, vazamentos ou dificuldade de acesso." [(ngModel)]="observacoes"></textarea></div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <h3>Rastreabilidade</h3>
            <dl class="kv" style="margin-top:14px">
              <div><dt>Código da amostra</dt><dd style="font-size:15px">Gerado ao registrar</dd></div>
              <div><dt>Data e hora</dt><dd>{{ agora }}</dd></div>
              <div><dt>Técnico</dt><dd>{{ data.tecnico.nome }} · {{ data.tecnico.matricula }}</dd></div>
              <div><dt>Identidade</dt><dd>@if (verificadoEm()) { <span class="pill pill-green"><cs-icon name="face" [size]="13" /> Rosto verificado às {{ verificadoEm() }}</span> } @else { <span class="pill pill-amber">Sem verificação facial</span> }</dd></div>
              <div><dt>Coordenadas {{ pos().origem === 'gps' ? '(GPS)' : '(do ponto)' }}</dt><dd>{{ coord() }}</dd></div>
            </dl>
          </div>
          <div class="card" style="display:flex;gap:12px;align-items:center">
            <div class="photo" style="width:72px;height:72px;flex:none">
              @if (fotoUrl()) { <img [src]="fotoUrl()" alt="Foto do local" /> } @else { <cs-icon name="camera" [size]="22" /> }
            </div>
            <div style="display:grid;gap:6px;min-width:0">
              <b>Foto do local</b>
              @if (fotoUrl()) { <span class="pill pill-green" style="justify-self:start">1 foto vinculada</span> }
              <label class="btn" style="min-height:36px;padding:0 12px;font-size:13px">
                {{ fotoUrl() ? 'Trocar foto' : 'Tirar foto' }}
                <input type="file" accept="image/*" capture="environment" hidden (change)="foto($event)" />
              </label>
            </div>
          </div>
          @if (!data.online()) {
            <div class="alert amber" role="status"><cs-icon name="wifioff" /><div><b>Você está offline</b>O registro será salvo neste aparelho, mas o envio depende de conexão.</div></div>
          }
        </div>
      </div>

      <div class="bottom-bar">
        <span class="t"><cs-icon name="shield" /> Registro vinculado ao ponto, técnico, data e GPS.</span>
        <button class="btn primary" type="button" (click)="registrar()" [disabled]="salvando()"><cs-icon name="check" [size]="16" /> {{ salvando() ? 'Registrando…' : 'Registrar coleta' }}</button>
      </div>

      @if (erroEnvio()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erroEnvio() }}</div> }

      @if (confirmando()) {
        <div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="mt">
          <div class="modal">
            <h3 id="mt" style="font-size:18px">Leituras fora da faixa</h3>
            <div class="alert amber"><cs-icon name="alert" /><ul>
              @for (k of fora(); track k) { <li>{{ rotulo(k) }}: {{ vals()[k] }} · {{ faixa(k, unidade(k)) }}</li> }
            </ul></div>
            <p class="sub" style="color:var(--muted)">Se os valores estão corretos, registre e descreva o contexto em Observações. Caso contrário, revise as leituras.</p>
            <div class="a">
              <button class="btn" type="button" (click)="confirmando.set(false)">Revisar valores</button>
              <button class="btn primary" type="button" (click)="salvar()">Confirmar e registrar</button>
            </div>
          </div>
        </div>
      }
    } @else {
      <div class="card"><h3>Ponto não encontrado</h3><a class="btn primary" style="margin-top:14px" routerLink="/inicio">Ir para o início</a></div>
    }
  `,
})
export class ColetaPage implements OnInit {
  protected readonly data = inject(DataService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();

  protected readonly params = PARAMS;
  protected readonly ponto = computed(() => this.data.ponto(this.id()));
  protected readonly vals = signal<Record<Param, string>>({ ph: '', temperatura: '', cloro: '', turbidez: '' });
  protected observacoes = '';
  protected readonly tentou = signal(false);
  protected readonly confirmando = signal(false);
  protected readonly fotoUrl = signal<string | null>(null);
  protected readonly pos = signal<{ lat: number; lng: number; origem: 'gps' | 'ponto' }>({ lat: 0, lng: 0, origem: 'ponto' });
  protected readonly coord = computed(() => fmtCoord(this.pos().lat, this.pos().lng));
  protected readonly salvando = signal(false);
  protected readonly erroEnvio = signal('');
  protected readonly verificadoEm = computed(() => this.auth.verificadoEm()?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) ?? '');
  protected readonly agora = fmtDataHora(new Date().toISOString());

  protected readonly leituras = computed<Leituras>(() => {
    const v = this.vals();
    return { ph: parseNumero(v.ph), temperatura: parseNumero(v.temperatura), cloro: parseNumero(v.cloro), turbidez: parseNumero(v.turbidez) };
  });
  protected readonly fora = computed(() => { const p = this.ponto(); return p ? parametrosForaDaFaixa(p.tipo, this.leituras()) : []; });

  ngOnInit(): void {
    const p = this.ponto();
    if (!p) return;
    this.pos.set({ lat: p.lat, lng: p.lng, origem: 'ponto' });
    navigator.geolocation?.getCurrentPosition(
      (g) => this.pos.set({ lat: g.coords.latitude, lng: g.coords.longitude, origem: 'gps' }),
      () => { /* mantém as coordenadas do ponto */ },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  protected definir(k: Param, valor: string): void { this.vals.update((v) => ({ ...v, [k]: valor })); }
  protected rotulo(k: Param): string { return PARAMS.find((x) => x.key === k)!.rotulo; }
  protected unidade(k: Param): string { return PARAMS.find((x) => x.key === k)!.unidade; }
  protected obrigatorio(k: Param): boolean { const p = this.ponto(); return !!p && OBRIGATORIOS[p.tipo].includes(k); }
  protected faixa(k: Param, un: string): string { const p = this.ponto(); return textoFaixa(p ? FAIXAS[p.tipo][k] : undefined, un); }

  protected estado(k: Param): Estado {
    const bruto = this.vals()[k].trim();
    if (!bruto) return 'vazio';
    const n = this.leituras()[k];
    const [min, max] = PARAMS.find((x) => x.key === k)!.limites;
    if (n === null || n < min || n > max) return 'invalido';
    const p = this.ponto();
    if (!p || !FAIXAS[p.tipo][k]) return 'neutro';
    return this.fora().includes(k) ? 'fora' : 'ok';
  }

  protected foto(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const anterior = this.fotoUrl();
    if (anterior) URL.revokeObjectURL(anterior);
    this.fotoUrl.set(URL.createObjectURL(f));
  }

  protected registrar(): void {
    this.tentou.set(true);
    const todos = PARAMS.map((x) => x.key);
    const erro = todos.some((k) => {
      const e = this.estado(k);
      return e === 'invalido' || (e === 'vazio' && this.obrigatorio(k));
    });
    if (erro) return;
    if (this.fora().length) { this.confirmando.set(true); return; }
    this.salvar();
  }

  protected async salvar(): Promise<void> {
    const p = this.ponto();
    if (!p || this.salvando()) return;
    this.confirmando.set(false); this.erroEnvio.set(''); this.salvando.set(true);
    try {
      const c = await this.data.registrar({ ponto: p, leituras: this.leituras(), observacoes: this.observacoes, lat: this.pos().lat, lng: this.pos().lng, temFoto: !!this.fotoUrl() });
      this.router.navigate(['/confirmacao', c.id]);
    } catch (e) {
      this.erroEnvio.set(mensagemErro(e, 'Não foi possível registrar a coleta. Seus dados continuam na tela; tente de novo.'));
    }
    this.salvando.set(false);
  }
}
