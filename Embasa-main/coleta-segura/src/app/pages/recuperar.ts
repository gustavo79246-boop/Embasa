import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-recuperar',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    <div style="min-height:100vh;border-top:4px solid var(--blue)">
      <div style="padding:22px 32px;display:flex;align-items:center;gap:10px;color:var(--blue)"><cs-icon name="drop" [size]="22" /><b>ColetaSegura</b></div>
      <div style="display:grid;place-items:center;padding:24px">
        <form class="card" style="width:min(460px,100%);display:flex;flex-direction:column;gap:16px;padding:28px" (ngSubmit)="enviar()">
          <cs-icon name="lock" [size]="22" />
          <div><h3 style="font-size:20px">Recupere seu acesso</h3>
            <p class="sub">Informe sua matrícula. Vamos enviar as instruções para o e-mail corporativo cadastrado.</p></div>
          <div class="field"><label for="mat">Sua matrícula</label><input id="mat" name="mat" inputmode="numeric" [(ngModel)]="matricula" /></div>
          @if (enviado()) {
            <div class="alert green" role="status"><cs-icon name="check" /><div><b>Pedido registrado</b>Se a matrícula existir, você receberá as instruções no e-mail cadastrado.</div></div>
          } @else {
            <div class="alert blue"><cs-icon name="info" /><div>Por segurança, não informamos se a matrícula existe ou não.</div></div>
          }
          @if (!enviado()) { <button class="btn primary block" type="submit" [disabled]="!matricula.trim()">Enviar instruções</button> }
          <a class="btn block" routerLink="/login"><cs-icon name="back" [size]="16" /> Voltar ao login</a>
        </form>
      </div>
    </div>
  `,
})
export class RecuperarPage {
  private readonly auth = inject(AuthService);
  protected matricula = '';
  protected readonly enviado = signal(false);
  // O pedido fica registrado na auditoria; falta integrar o envio de e-mail da Embasa.
  protected async enviar(): Promise<void> {
    if (!this.matricula.trim()) return;
    try { await this.auth.recuperar(this.matricula.trim()); } catch { /* resposta genérica de qualquer forma */ }
    this.enviado.set(true);
  }
}
