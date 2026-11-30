import { Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, mensagemErro } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { CapturaFacial, FaceCapture } from '../shared/face-capture';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-perfil',
  imports: [FormsModule, Icon, FaceCapture],
  template: `
    <div class="page-head"><div><h1>Meu perfil</h1><p>Seus dados cadastrais e as configurações do trabalho em campo.</p></div></div>

    <div class="card" style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
      <span style="width:64px;height:64px;border-radius:16px;background:var(--blue-bg);color:var(--blue);display:grid;place-items:center"><cs-icon name="user" [size]="30" /></span>
      <div style="flex:1;min-width:200px"><h3 style="font-size:20px">{{ t.nome }}</h3><p class="sub">{{ auth.gestor() ? 'Gestor de monitoramento' : 'Técnico de campo' }} · Matrícula {{ t.matricula }}</p>
        <span class="pill pill-green" style="margin-top:8px">Conta ativa</span></div>
      <div><span class="eyebrow">Unidade</span><div style="font-weight:600">{{ t.unidade }}</div></div>
    </div>

    <div class="grid2" style="align-items:start">
      <div class="card"><h3>Dados de trabalho</h3>
        <dl class="kv" style="margin-top:14px">
          <div><dt>E-mail corporativo</dt><dd>{{ t.email }}</dd></div>
          <div><dt>Setor</dt><dd>{{ t.setor }}</dd></div>
          <div><dt>Função</dt><dd>{{ t.funcao }}</dd></div>
        </dl></div>
      <div class="card"><h3>Pronto para o campo</h3>
        <div style="display:grid;gap:14px;margin-top:14px">
          <div style="display:flex;gap:12px"><cs-icon name="shield" /><div><b>Conexão</b><div class="sub">{{ data.online() ? 'Conectado ao servidor.' : 'Sem conexão no momento.' }}</div></div></div>
          <div style="display:flex;gap:12px"><cs-icon name="pin" /><div><b>Localização</b><div class="sub">{{ gps() }}</div></div>
            <button class="btn" type="button" style="margin-left:auto;min-height:36px" (click)="testarGps()">Testar</button></div>
          <div style="display:flex;gap:12px"><cs-icon name="camera" /><div><b>Câmera</b><div class="sub">Usada para ler QR Codes, anexar a foto do local e na verificação facial contínua.</div></div></div>
        </div></div>
    </div>

    <div class="grid2" style="align-items:start">
      <div class="card"><h3>Biometria facial</h3>
        <p class="sub">Confirma que é você no login e durante o uso, e dá validade às coletas registradas.</p>
        <div style="display:grid;gap:10px;margin-top:14px">
          <div style="display:flex;gap:10px;align-items:center"><cs-icon name="face" /><span class="pill pill-green">Rosto cadastrado</span></div>
          @if (auth.verificadoEm(); as v) { <p class="hint"><cs-icon name="check" [size]="14" /> Rosto confirmado nesta sessão às {{ hora(v) }}.</p> }
          <p class="hint">O cadastro guarda só um código numérico do rosto (128 números), não a foto. Durante o uso do app o rosto é verificado continuamente e a câmera é gravada.</p>
          @if (msgFace()) { <div class="alert green" role="status"><cs-icon name="check" />{{ msgFace() }}</div> }
          <button class="btn" type="button" (click)="atualizandoFace.set(true)"><cs-icon name="camera" [size]="16" /> Atualizar biometria</button>
        </div></div>
      <form class="card" (ngSubmit)="trocarSenha()"><h3>Alterar senha</h3>
        <div style="display:grid;gap:12px;margin-top:14px">
          <div class="field"><label for="sa">Senha atual</label><input id="sa" name="sa" type="password" autocomplete="current-password" [(ngModel)]="senhaAtual" /></div>
          <div class="field"><label for="sn">Nova senha (mín. 8 caracteres)</label><input id="sn" name="sn" type="password" autocomplete="new-password" [(ngModel)]="senhaNova" /></div>
          @if (erroSenha()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erroSenha() }}</div> }
          @if (okSenha()) { <div class="alert green" role="status"><cs-icon name="check" />Senha alterada.</div> }
          <button class="btn" type="submit" [disabled]="senhaNova.length < 8 || !senhaAtual">Salvar nova senha</button>
        </div></form>
    </div>

    @if (atualizandoFace()) {
      <div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="mf">
        <div class="modal" style="max-width:520px">
          <h3 id="mf" style="font-size:18px">Atualizar biometria facial</h3>
          <p class="sub" style="color:var(--muted)">Siga as instruções. O novo cadastro precisa ser do mesmo rosto. Para trocar de pessoa, peça ao gestor para resetar.</p>
          <cs-face-capture modo="cadastrar" [obterDesafio]="pedirDesafio" (capturado)="atualizarFace($event)" />
          @if (erroFace()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erroFace() }}</div> }
          <div class="a"><button class="btn" type="button" (click)="atualizandoFace.set(false)">Fechar</button></div>
        </div>
      </div>
    }

    <div class="alert blue"><cs-icon name="shield" /><div><b>Sua identificação garante a rastreabilidade</b>Cada coleta fica vinculada à sua matrícula, ao ponto, à data, à hora e à localização.</div></div>
    <div><button class="btn danger" type="button" (click)="sair()"><cs-icon name="logout" [size]="16" /> Sair da conta</button></div>
  `,
})
export class PerfilPage {
  protected readonly data = inject(DataService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly face = viewChild(FaceCapture);
  protected readonly atualizandoFace = signal(false);
  protected readonly erroFace = signal('');
  protected readonly msgFace = signal('');
  protected senhaAtual = '';
  protected senhaNova = '';
  protected readonly erroSenha = signal('');
  protected readonly okSenha = signal(false);
  protected readonly pedirDesafio = () => this.auth.desafio();
  protected readonly hora = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  protected readonly t = this.data.tecnico;
  protected readonly gps = signal('Toque em Testar para verificar o GPS do aparelho.');

  protected testarGps(): void {
    this.gps.set('Verificando…');
    if (!navigator.geolocation) { this.gps.set('Este aparelho não oferece geolocalização.'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => this.gps.set(`GPS ativo · precisão de ${Math.round(p.coords.accuracy)} m.`),
      () => this.gps.set('Permissão de localização negada ou indisponível.'),
      { timeout: 8000 },
    );
  }

  protected async atualizarFace(c: CapturaFacial): Promise<void> {
    this.erroFace.set('');
    try {
      await this.auth.cadastrarFace(this.auth.token()!, c.descritores, c.desafio);
      this.atualizandoFace.set(false);
      this.msgFace.set('Biometria atualizada.');
    } catch (e) {
      this.erroFace.set(mensagemErro(e, 'Não foi possível atualizar a biometria.'));
      this.face()?.reiniciar();
    }
  }

  protected async trocarSenha(): Promise<void> {
    this.erroSenha.set(''); this.okSenha.set(false);
    try {
      await this.auth.alterarSenha(this.senhaAtual, this.senhaNova);
      this.senhaAtual = ''; this.senhaNova = ''; this.okSenha.set(true);
    } catch (e) { this.erroSenha.set(mensagemErro(e)); }
  }

  protected async sair(): Promise<void> { await this.data.sair(); this.router.navigateByUrl('/login'); }
}
