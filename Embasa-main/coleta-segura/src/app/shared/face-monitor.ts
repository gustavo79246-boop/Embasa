import { Component, ElementRef, OnDestroy, computed, effect, inject, input, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { EstadoPresenca, PresencaService } from '../core/presenca.service';
import { Logo } from './logo';

const ROTULOS: Record<EstadoPresenca, string> = {
  iniciando: 'Iniciando…',
  verificando: 'Verificando…',
  verificado: 'Verificado',
  'varios-rostos': 'Mais de um rosto',
  'rosto-ausente': 'Rosto não encontrado',
  'rosto-diferente': 'Rosto não reconhecido',
  'camera-negada': 'Câmera indisponível',
  'sem-conexao': 'Sem conexão',
  pausado: 'Câmera pausada',
};

/** Câmera pequena sempre visível (com selo de gravação) + tela de bloqueio quando o rosto não confere. */
@Component({
  selector: 'cs-face-monitor',
  imports: [Logo],
  template: `
    @if (ativo()) {
      <div class="bolha" [attr.data-t]="tom()" role="status" aria-live="polite">
        <video #video autoplay muted playsinline aria-label="Câmera de verificação facial"></video>
        <span class="rec" [class.off]="!p.gravando()"><i></i>{{ p.gravando() ? 'REC' : 'OFF' }}</span>
        <span class="st">{{ rotulo() }}</span>
        @if (p.estado() === 'camera-negada') {
          <button class="btn retry" type="button" (click)="p.iniciar()">Tentar de novo</button>
        }
      </div>
      @if (!p.olhando() && !p.bloqueado()) {
        <div class="branco" role="img" aria-label="Tela protegida. Olhe para a tela para continuar."><cs-logo [size]="56" /></div>
      }
      @if (p.bloqueado()) {
        <div class="veu" role="alertdialog" aria-modal="true" aria-labelledby="fm-b">
          <section class="painel">
            <h2 id="fm-b">Verificação facial necessária</h2>
            <p>{{ motivo() }}</p>
            <button class="btn" type="button" (click)="sair()">Sair da conta</button>
          </section>
        </div>
      }
    }
  `,
  styles: `
    .bolha{position:fixed;right:1rem;bottom:1rem;z-index:3500;width:8.25rem;border-radius:.75rem;overflow:hidden;background:#0b1620;border:3px solid #2dc8a4;box-shadow:0 .375rem 1.25rem rgba(0,0,0,.28)}
    .bolha[data-t=aviso]{border-color:#e0a100}
    .bolha[data-t=erro]{border-color:#d64545}
    .bolha video{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;transform:scaleX(-1)}
    .rec{position:absolute;top:.3rem;left:.3rem;display:flex;gap:.25rem;align-items:center;font:700 .625rem/1 Inter,sans-serif;color:#fff;background:rgba(0,0,0,.55);padding:.2rem .4rem;border-radius:999px}
    .rec i{width:.45rem;height:.45rem;border-radius:50%;background:#ff3b30;animation:fm-p 1.2s infinite}
    .rec.off i{background:#999;animation:none}
    .st{display:block;padding:.25rem .375rem;font:600 .6875rem/1.2 Inter,sans-serif;color:#fff;background:rgba(0,0,0,.62);text-align:center}
    .retry{position:absolute;inset:auto .375rem 1.75rem;min-height:1.75rem;font-size:.6875rem;padding:0 .5rem}
    .branco{position:fixed;inset:0;z-index:2500;background:#fff;display:grid;place-items:center;padding:1.5rem}
    .veu{position:fixed;inset:0;z-index:3000;display:grid;place-items:center;padding:1rem;background:rgba(8,58,102,.82)}
    .painel{background:#fff;border-radius:1rem;padding:1.5rem;max-width:26rem;width:100%;display:grid;gap:.875rem}
    .painel h2{font-size:1.25rem;margin:0}
    .painel p{margin:0}
    @keyframes fm-p{50%{opacity:.25}}
    @media (max-width:900px){.bolha{bottom:5rem;width:6.5rem}}
    @media (prefers-reduced-motion:reduce){.rec i{animation:none}}
  `,
})
export class FaceMonitor implements OnDestroy {
  /** true enquanto outra tela precisa da câmera (ex.: leitura de QR Code). */
  readonly pausado = input(false);

  protected readonly p = inject(PresencaService);
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly router = inject(Router);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  /** Só monitora sessões com rosto verificado (a entrada por chave mestra ou sem rosto não tem biometria na sessão). */
  protected readonly ativo = computed(() => this.auth.logado() && this.auth.verificadoEm() !== null);

  protected readonly rotulo = computed(() => {
    if (this.p.estado() === 'verificado' && this.p.precisaPiscar()) return 'Pisque para confirmar';
    if (this.p.estado() === 'verificando' && this.p.dicaLuz()) return this.p.dicaLuz() as string;
    return ROTULOS[this.p.estado()];
  });

  protected readonly tom = computed<'ok' | 'aviso' | 'erro'>(() => {
    const e = this.p.estado();
    if (e === 'rosto-diferente' || e === 'camera-negada') return 'erro';
    if (e === 'verificado' && !this.p.precisaPiscar()) return 'ok';
    return 'aviso';
  });

  protected readonly motivo = computed(() =>
    this.p.motivoBloqueio() === 'sem-verificacao'
      ? 'Não conseguimos confirmar o seu rosto há mais de 2 minutos. Volte para a frente da câmera, com boa luz, para continuar.'
      : 'Não reconhecemos o rosto na câmera. Apenas o titular da conta pode usar o aplicativo.',
  );

  constructor() {
    effect(() => {
      const ativo = this.ativo();
      const pausa = this.pausado() || this.p.camExterna();
      untracked(() => {
        if (!ativo) this.p.parar();
        else if (pausa) this.p.pausar();
        else void this.p.iniciar();
      });
    });
    effect(() => {
      const s = this.p.stream();
      const el = this.video()?.nativeElement;
      if (el && el.srcObject !== s) {
        el.srcObject = s;
        if (s) void el.play().catch(() => undefined);
      }
    });
  }

  protected async sair(): Promise<void> {
    this.p.parar();
    await this.data.sair();
    void this.router.navigateByUrl('/login');
  }

  ngOnDestroy(): void {
    this.p.parar();
  }
}
