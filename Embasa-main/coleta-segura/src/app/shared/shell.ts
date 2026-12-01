import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { FaceMonitor } from './face-monitor';
import { Icon } from './icon';
import { Logo } from './logo';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, Icon, Logo, FaceMonitor],
  template: `
    <div class="app">
      <aside class="side">
        <a class="brand" routerLink="/inicio">
          <span class="brand-txt"><cs-logo [size]="32" /><small>ColetaSegura · Qualidade da água</small></span>
        </a>
        <p class="eyebrow">{{ auth.gestor() ? 'Áreas do gestor' : 'Áreas do técnico' }}</p>
        <nav class="nav">
          @for (i of itens(); track i.chave) {
            <a [routerLink]="i.rota" [class.on]="secao() === i.chave">
              <cs-icon [name]="i.icone" /><span>{{ i.rotulo }}</span>
            </a>
          }
        </nav>
        <div class="side-foot">
          <div class="note">
            <cs-icon name="face" />
            <b>Identidade verificada</b>
            <span>Cada registro leva ponto, técnico, rosto confirmado, data e GPS.</span>
          </div>
          <div class="embasa"><b>embasa</b><small>Água é questão. Cuidar é nossa vez.</small></div>
        </div>
      </aside>

      <div class="main">
        <header class="top">
          <span class="eyebrow">Operação de campo</span>
          <div class="top-right">
            <span class="loc"><cs-icon name="pin" [size]="15" /> {{ data.tecnico.base }}</span>
            @if (data.online()) {
              <span class="pill pill-green">Online</span>
            } @else {
              <span class="pill pill-amber">Offline</span>
            }
            <span class="sep"></span>
            <div class="who"><b>{{ data.tecnico.nome }}</b><small>{{ auth.gestor() ? 'Gestor' : 'Técnico' }} · Matrícula {{ data.tecnico.matricula }}</small></div>
          </div>
        </header>
        @if (auth.usuario()?.senhaTemporaria) {
          <div class="alert amber" role="status" style="margin:16px 24px 0"><cs-icon name="alert" /><div><b>Você está usando uma senha temporária</b>Troque agora em <a routerLink="/perfil" style="font-weight:600;text-decoration:underline">Perfil → Alterar senha</a>.</div></div>
        }
        <main class="page"><router-outlet /></main>
      </div>
    </div>
    <cs-face-monitor [pausado]="emQr()" />
  `,
})
export class Shell {
  protected readonly data = inject(DataService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly url = signal(this.router.url);

  protected readonly itens = computed(() => {
    const base = [
      { chave: 'inicio', rota: '/inicio', rotulo: 'Início', icone: 'home' },
      { chave: 'mapa', rota: '/mapa', rotulo: 'Mapa', icone: 'map' },
      { chave: 'painel', rota: '/painel', rotulo: 'Painel', icone: 'chart' },
      { chave: 'historico', rota: '/historico', rotulo: 'Histórico', icone: 'history' },
    ];
    if (this.auth.gestor()) base.push({ chave: 'equipe', rota: '/equipe', rotulo: 'Equipe', icone: 'users' });
    base.push({ chave: 'perfil', rota: '/perfil', rotulo: 'Perfil', icone: 'user' });
    return base;
  });

  /** A leitura de QR Code usa a câmera: a verificação facial é pausada enquanto ela está aberta. */
  protected readonly emQr = computed(() => this.url().startsWith('/qr'));

  protected readonly secao = computed(() => {
    const u = this.url();
    if (u.startsWith('/mapa') || u.startsWith('/ponto')) return 'mapa';
    if (u.startsWith('/painel')) return 'painel';
    if (u.startsWith('/equipe')) return 'equipe';
    if (u.startsWith('/historico')) return 'historico';
    if (u.startsWith('/perfil')) return 'perfil';
    return 'inicio';
  });

  constructor() {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((e) => this.url.set(e.urlAfterRedirects));
  }
}
