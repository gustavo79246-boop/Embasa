import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService, mensagemErro } from '../core/auth.service';
import { CapturaFacial, FaceCapture } from '../shared/face-capture';
import { Icon } from '../shared/icon';
import { Logo } from '../shared/logo';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, Icon, FaceCapture, Logo],
  template: `
    <div class="auth">
      <section class="auth-l">
        <div><cs-logo [size]="44" cor="branco" [animar]="true" /></div>
        <p class="eyebrow" style="color:#9dbbd3;margin-top:10px">ColetaSegura · Qualidade da água</p>
        <h1>Mais segurança<br />em cada coleta.</h1>
        <p class="lead">Do ponto de coleta ao registro digital. Informação confiável para cuidar da água.</p>
        <ul>
          <li><span><cs-icon name="pin" /></span> Localize os pontos do seu roteiro</li>
          <li><span><cs-icon name="shield" /></span> Registre as leituras com rastreabilidade</li>
          <li><span><cs-icon name="face" /></span> Identidade confirmada por verificação facial</li>
          <li><span><cs-icon name="chart" /></span> Painéis e relatórios em Excel para a gestão</li>
        </ul>
        <div class="embasa"><b>embasa</b><small>Água é questão. Cuidar é nossa vez.</small></div>
      </section>

      <section class="auth-r">
        @if (etapa() === 'senha') {
        <form class="auth-card" (ngSubmit)="entrar()">
          <span class="pill pill-blue" style="align-self:flex-start">ACESSO RESTRITO · PASSO 1 DE 2</span>
          <div><h2>Bem-vindo de volta</h2><p class="sub" style="color:var(--muted)">Use suas credenciais corporativas para entrar.</p></div>
          <div class="field"><label for="mat">Matrícula</label>
            <input id="mat" name="mat" inputmode="numeric" autocomplete="username" [(ngModel)]="matricula" /></div>
          <div class="field"><label for="senha">Senha</label>
            <div class="pw">
              <input id="senha" name="senha" [type]="ver() ? 'text' : 'password'" autocomplete="current-password" [(ngModel)]="senha" />
              <button type="button" (click)="ver.set(!ver())" [attr.aria-label]="ver() ? 'Ocultar senha' : 'Mostrar senha'"><cs-icon name="eye" /></button>
            </div></div>
          @if (mostrarChave()) {
            <div class="field"><label for="cm">Chave mestra (pula a verificação facial)</label>
              <input id="cm" name="cm" type="password" autocomplete="off" [(ngModel)]="chaveMestra" /></div>
          }
          @if (erro()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erro() }}</div> }
          <button class="btn primary block" type="submit" [disabled]="enviando() || !matricula.trim() || !senha">{{ enviando() ? 'Verificando…' : 'Continuar' }}</button>
          <a routerLink="/recuperar" style="text-align:center;color:var(--blue);font-weight:600">Esqueci minha senha</a>
          <button type="button" (click)="mostrarChave.set(!mostrarChave())" style="background:none;border:0;color:var(--muted);font-size:12px;text-align:center;cursor:pointer">{{ mostrarChave() ? 'Ocultar' : 'Tenho uma chave mestra' }}</button>
          <p class="hint" style="gap:8px"><cs-icon name="lock" [size]="15" /> No próximo passo confirmamos que é você pelo rosto.</p>
          <p class="hint" style="justify-content:center">Demonstração: gestor 100200 · técnico 204871 · senha embasa123</p>
        </form>
        } @else {
        <div class="auth-card" style="width:min(520px,100%)">
          <span class="pill pill-blue" style="align-self:flex-start">PASSO 2 DE 2 · {{ etapa() === 'face-cadastrar' ? 'CADASTRO DO ROSTO' : 'VERIFICAÇÃO FACIAL' }}</span>
          <div>
            <h2>{{ etapa() === 'face-cadastrar' ? 'Olá, ' + nome() + '! Vamos cadastrar seu rosto' : 'Confirme que é você, ' + nome() }}</h2>
            <p class="sub" style="color:var(--muted)">{{ etapa() === 'face-cadastrar' ? 'É só na primeira vez. Siga as instruções na tela; leva poucos segundos.' : 'Olhe para a câmera e siga a instrução que aparecer.' }}</p>
          </div>
          <cs-face-capture [modo]="etapa() === 'face-cadastrar' ? 'cadastrar' : 'verificar'" [obterDesafio]="pedirDesafio" (capturado)="capturado($event)" />
          @if (erro()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erro() }}</div> }
          <p class="hint" style="gap:8px;align-items:flex-start"><cs-icon name="shield" [size]="15" /> Privacidade: o cadastro guarda apenas um código numérico do rosto, não a foto. Depois do login, enquanto o app estiver aberto, a câmera fica ligada (com um vídeo pequeno sempre visível na tela), confirmando que é você e gravando em vídeo; as gravações são guardadas no servidor por poucos dias e só o gestor acessa. Você pode pedir a exclusão ao gestor (LGPD).</p>
          <button class="btn block" type="button" (click)="voltar()"><cs-icon name="back" [size]="16" /> Voltar</button>
        </div>
        }
      </section>
    </div>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected matricula = '';
  protected senha = '';
  protected chaveMestra = '';
  protected readonly ver = signal(false);
  protected readonly mostrarChave = signal(false);
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);
  protected readonly etapa = signal<'senha' | 'face-verificar' | 'face-cadastrar'>('senha');
  protected readonly nome = signal('');
  private preToken = '';
  private readonly face = viewChild(FaceCapture);
  protected readonly pedirDesafio = () => this.auth.desafio(this.preToken);

  protected async entrar(): Promise<void> {
    if (this.enviando()) return;
    this.erro.set(''); this.enviando.set(true);
    try {
      const r = await this.auth.loginSenha(this.matricula, this.senha, this.chaveMestra.trim() || undefined);
      if (r.etapa === 'ok') { this.router.navigateByUrl(this.auth.gestor() ? '/painel' : '/inicio'); return; }
      this.preToken = r.preToken; this.nome.set(r.nome.split(' ')[0]); this.senha = '';
      this.etapa.set(r.etapa === 'face-cadastrar' ? 'face-cadastrar' : 'face-verificar');
    } catch (e) { this.erro.set(mensagemErro(e)); }
    this.enviando.set(false);
  }

  protected voltar(): void { this.preToken = ''; this.etapa.set('senha'); this.erro.set(''); }

  protected async capturado(c: CapturaFacial): Promise<void> {
    this.erro.set('');
    try {
      if (this.etapa() === 'face-cadastrar') await this.auth.cadastrarFace(this.preToken, c.descritores, c.desafio);
      else await this.auth.verificarFace(this.preToken, c.descritores, c.desafio);
      this.router.navigateByUrl(this.auth.gestor() ? '/painel' : '/inicio');
    } catch (e) {
      this.erro.set(mensagemErro(e, 'Não foi possível verificar o rosto.'));
      if (e instanceof HttpErrorResponse && (e.status === 429 || e.status === 401 && !String(e.error?.erro ?? '').includes('Rosto'))) { this.voltar(); return; }
      this.face()?.reiniciar();
    }
  }
}
