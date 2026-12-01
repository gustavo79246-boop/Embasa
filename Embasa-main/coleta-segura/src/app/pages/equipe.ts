import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService, mensagemErro } from '../core/auth.service';
import { PresencaService } from '../core/presenca.service';
import { CapturaFacial, FaceCapture } from '../shared/face-capture';
import { Icon } from '../shared/icon';

interface Membro {
  id: string; matricula: string; nome: string; email: string; funcao: string; unidade: string; papel: string; ativo: boolean;
  faceCadastrada: boolean; faceAtualizadaEm: string | null; ultimoLogin: string | null; totalColetas: number; senhaTemporaria: boolean;
}

interface Criada { id: string; matricula: string; nome: string; papel: string; senhaTemporaria: string }
/** Dados mostrados uma única vez depois de criar a conta ou definir a senha. */
interface Credencial { titulo: string; id: string; nome: string; matricula: string; senha: string; semRosto: boolean }

const PADRAO = {
  tecnico: { funcao: 'Coletador · Regionalização', unidade: 'Salvador · Setor 01', setor: 'Monitoramento da qualidade' },
  gestor: { funcao: 'Gestor de monitoramento', unidade: 'Salvador · Coordenação', setor: 'Coordenação de qualidade' },
};

// Sem 0/O e 1/l/I: a senha é lida e digitada por uma pessoa.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function senhaAleatoria(tamanho = 10): string {
  const v = new Uint32Array(tamanho);
  crypto.getRandomValues(v);
  return Array.from(v, (n) => ALFABETO[n % ALFABETO.length]).join('');
}

@Component({
  selector: 'app-equipe',
  imports: [FormsModule, Icon, FaceCapture],
  template: `
    <div class="page-head">
      <div><h1>Equipe</h1><p>Cadastre técnicos e gestores, defina senhas, cadastre o rosto e gerencie as contas.</p></div>
      <button class="btn primary" type="button" (click)="abrir()"><cs-icon name="users" [size]="16" /> Adicionar pessoa</button>
    </div>
    @if (erro()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erro() }}</div> }
    @if (msg()) { <div class="alert green" role="status"><cs-icon name="check" />{{ msg() }}</div> }
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Pessoa</th><th>Função</th><th>Biometria</th><th>Último acesso</th><th>Coletas</th><th>Conta</th><th></th></tr></thead>
        <tbody>
          @for (m of membros(); track m.id) {
            <tr>
              <td><span class="nm">{{ m.nome }}</span><span class="cd">{{ m.matricula }} · {{ m.email }}</span></td>
              <td>{{ m.papel === 'gestor' ? 'Gestor' : 'Técnico' }}<span class="cd" style="display:block">{{ m.unidade }}</span></td>
              <td>@if (m.faceCadastrada) { <span class="pill pill-green">Cadastrada</span> } @else { <span class="pill pill-amber">Pendente</span> }</td>
              <td>{{ m.ultimoLogin ? quando(m.ultimoLogin) : '—' }}</td>
              <td>{{ m.totalColetas }}</td>
              <td>@if (m.ativo) { <span class="pill pill-blue">Ativa</span> } @else { <span class="pill pill-red">Desativada</span> }@if (m.senhaTemporaria) { <span class="cd" style="display:block">Senha temporária</span> }</td>
              <td style="text-align:right">
                <div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap">
                  @if (m.faceCadastrada) {
                    <button class="btn" type="button" style="min-height:36px;padding:0 12px;font-size:13px" (click)="resetar(m)">Resetar rosto</button>
                  } @else if (m.ativo) {
                    <button class="btn" type="button" style="min-height:36px;padding:0 12px;font-size:13px" (click)="abrirRosto(m)">Cadastrar rosto</button>
                  }
                  @if (m.id !== auth.usuario()?.id) {
                    <button class="btn" type="button" style="min-height:36px;padding:0 12px;font-size:13px" (click)="abrirSenha(m)">Definir senha</button>
                    <button class="btn" type="button" style="min-height:36px;padding:0 12px;font-size:13px" (click)="alternar(m)">{{ m.ativo ? 'Desativar' : 'Ativar' }}</button>
                  }
                </div>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    @if (formPessoa()) {
      <div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="eq-t">
        <form class="modal" style="max-width:560px;max-height:92vh;overflow:auto" (ngSubmit)="criar()">
          <h3 id="eq-t" style="font-size:18px">Adicionar pessoa</h3>
          <div class="field"><span class="lbl">Tipo de acesso</span>
            <div class="chips">
              <button type="button" [class.on]="tipo() === 'tecnico'" (click)="tipo.set('tecnico')">Técnico</button>
              <button type="button" [class.on]="tipo() === 'gestor'" (click)="tipo.set('gestor')">Gestor</button>
            </div>
          </div>
          <div class="field"><label for="eq-n">Nome completo</label><input id="eq-n" name="nome" autocomplete="off" [(ngModel)]="nome" /></div>
          <div class="field"><label for="eq-m">Matrícula (só números)</label>
            <div style="display:flex;gap:8px"><input id="eq-m" name="matricula" inputmode="numeric" autocomplete="off" [(ngModel)]="matricula" /><button class="btn" type="button" (click)="sugerirMatricula()">Sugerir</button></div>
          </div>
          <div class="field"><label for="eq-e">E-mail</label><input id="eq-e" name="email" type="email" autocomplete="off" [(ngModel)]="email" /></div>
          <div class="field"><label for="eq-s">Senha (mín. 8 caracteres)</label>
            <div style="display:flex;gap:8px"><input id="eq-s" name="senha" autocomplete="off" [(ngModel)]="senha" /><button class="btn" type="button" (click)="senha = gerar()">Gerar</button></div>
            <span class="hint">Deixe em branco para o sistema gerar uma. A pessoa troca a senha no primeiro acesso.</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
            <div class="field"><label for="eq-f">Função (opcional)</label><input id="eq-f" name="funcao" autocomplete="off" [placeholder]="padrao().funcao" [(ngModel)]="funcao" /></div>
            <div class="field"><label for="eq-u">Unidade (opcional)</label><input id="eq-u" name="unidade" autocomplete="off" [placeholder]="padrao().unidade" [(ngModel)]="unidade" /></div>
            <div class="field"><label for="eq-o">Setor (opcional)</label><input id="eq-o" name="setor" autocomplete="off" [placeholder]="padrao().setor" [(ngModel)]="setor" /></div>
            <div class="field"><label for="eq-b">Base (opcional)</label><input id="eq-b" name="base" autocomplete="off" placeholder="Salvador · BA" [(ngModel)]="base" /></div>
          </div>
          @if (erroForm()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erroForm() }}</div> }
          <div class="a">
            <button class="btn" type="button" (click)="formPessoa.set(false)">Cancelar</button>
            <button class="btn primary" type="submit" [disabled]="salvando() || !nome.trim() || !matricula.trim() || !email.trim()">{{ salvando() ? 'Criando…' : 'Criar conta' }}</button>
          </div>
        </form>
      </div>
    }

    @if (alvoSenha(); as a) {
      <div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="eq-ts">
        <form class="modal" (ngSubmit)="definirSenha()">
          <h3 id="eq-ts" style="font-size:18px">Definir senha de {{ a.nome }}</h3>
          <p>A senha atual deixa de valer e a pessoa precisa trocá-la no próximo acesso.</p>
          <div class="field"><label for="eq-sn">Nova senha (mín. 8 caracteres)</label>
            <div style="display:flex;gap:8px"><input id="eq-sn" name="senhaNova" autocomplete="off" [(ngModel)]="senhaNova" /><button class="btn" type="button" (click)="senhaNova = gerar()">Gerar</button></div>
            <span class="hint">Deixe em branco para o sistema gerar uma.</span>
          </div>
          @if (erroForm()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erroForm() }}</div> }
          <div class="a">
            <button class="btn" type="button" (click)="alvoSenha.set(null)">Cancelar</button>
            <button class="btn primary" type="submit" [disabled]="salvando()">{{ salvando() ? 'Salvando…' : 'Definir senha' }}</button>
          </div>
        </form>
      </div>
    }

    @if (cred(); as c) {
      <div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="eq-c">
        <div class="modal">
          <h3 id="eq-c" style="font-size:18px">{{ c.titulo }}</h3>
          <p>Passe os dados abaixo a {{ c.nome }}: <b>a senha aparece só agora</b> e não fica guardada em lugar nenhum.</p>
          <dl class="kv" style="margin:0">
            <div><dt>Matrícula</dt><dd>{{ c.matricula }}</dd></div>
            <div><dt>Senha temporária</dt><dd style="font-family:ui-monospace,Consolas,monospace;font-size:16px;letter-spacing:.04em">{{ c.senha }}</dd></div>
          </dl>
          <p class="hint">No primeiro acesso a pessoa deve trocar a senha em Perfil.</p>
          @if (copiado()) { <div class="alert green" role="status"><cs-icon name="check" />Dados copiados.</div> }
          @if (c.semRosto) { <div class="alert amber"><cs-icon name="face" /><div><b>Rosto ainda não cadastrado</b>Você pode cadastrar agora, com a pessoa na frente da câmera, ou ela mesma faz no primeiro acesso.</div></div> }
          <div class="a">
            <button class="btn" type="button" (click)="copiar(c)">Copiar dados</button>
            @if (c.semRosto) { <button class="btn" type="button" (click)="abrirRosto({ id: c.id, nome: c.nome })"><cs-icon name="camera" [size]="16" /> Cadastrar rosto agora</button> }
            <button class="btn primary" type="button" (click)="cred.set(null)">Concluir</button>
          </div>
        </div>
      </div>
    }

    @if (alvoRosto(); as r) {
      <div class="modal-bg" role="dialog" aria-modal="true" aria-labelledby="eq-r">
        <div class="modal" style="max-width:520px">
          <h3 id="eq-r" style="font-size:18px">Cadastrar rosto de {{ r.nome }}</h3>
          <p class="sub" style="color:var(--muted)">A pessoa precisa estar na frente da câmera deste aparelho e seguir as instruções. A sua verificação facial fica em pausa enquanto isso. O cadastro fica registrado na auditoria com o seu nome.</p>
          <cs-face-capture modo="cadastrar" [obterDesafio]="pedirDesafio" (capturado)="enviarRosto($event)" />
          @if (erroRosto()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erroRosto() }}</div> }
          <div class="a"><button class="btn" type="button" (click)="fecharRosto()">Cancelar</button></div>
        </div>
      </div>
    }

    <div class="alert blue"><cs-icon name="shield" /><div><b>Sobre os dados biométricos</b>Resetar o rosto apaga o código numérico guardado; depois a pessoa (ou você) faz um novo cadastro. Cadastrar rosto, definir senha e criar contas ficam registrados na auditoria.</div></div>
  `,
})
export class EquipePage implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly presenca = inject(PresencaService);
  protected readonly auth = inject(AuthService);
  private readonly face = viewChild(FaceCapture);
  protected readonly membros = signal<Membro[]>([]);
  protected readonly erro = signal('');
  protected readonly msg = signal('');

  // Cadastro de pessoa nova
  protected readonly formPessoa = signal(false);
  protected readonly salvando = signal(false);
  protected readonly erroForm = signal('');
  protected readonly cred = signal<Credencial | null>(null);
  protected readonly copiado = signal(false);
  protected readonly tipo = signal<'tecnico' | 'gestor'>('tecnico');
  protected readonly padrao = computed(() => PADRAO[this.tipo()]);
  protected nome = ''; protected matricula = ''; protected email = ''; protected senha = '';
  protected funcao = ''; protected unidade = ''; protected setor = ''; protected base = '';

  // Definir senha de alguém
  protected readonly alvoSenha = signal<Membro | null>(null);
  protected senhaNova = '';

  // Cadastrar o rosto de outra pessoa
  protected readonly alvoRosto = signal<{ id: string; nome: string } | null>(null);
  protected readonly erroRosto = signal('');
  protected readonly pedirDesafio = () => this.auth.desafio();

  ngOnInit(): void { void this.carregar(); }

  ngOnDestroy(): void { this.presenca.camExterna.set(false); }

  protected quando(iso: string): string { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }

  protected gerar(): string { return senhaAleatoria(); }

  private async carregar(): Promise<void> {
    try { this.membros.set(await firstValueFrom(this.http.get<Membro[]>('/api/equipe'))); } catch (e) { this.erro.set(mensagemErro(e)); }
  }

  protected async resetar(m: Membro): Promise<void> {
    if (!confirm(`Apagar a biometria de ${m.nome}? Será preciso cadastrar o rosto de novo.`)) return;
    await this.acao(`/api/equipe/${m.id}/resetar-face`, {}, `Biometria de ${m.nome} apagada.`);
  }

  protected async alternar(m: Membro): Promise<void> {
    await this.acao(`/api/equipe/${m.id}/ativo`, { ativo: !m.ativo }, `Conta de ${m.nome} ${m.ativo ? 'desativada' : 'ativada'}.`);
  }

  // ---- adicionar pessoa ----------------------------------------------------------------------------------------

  protected abrir(): void {
    this.nome = ''; this.matricula = ''; this.email = ''; this.senha = ''; this.funcao = ''; this.unidade = ''; this.setor = ''; this.base = '';
    this.tipo.set('tecnico'); this.erroForm.set(''); this.copiado.set(false); this.msg.set(''); this.erro.set('');
    this.formPessoa.set(true);
  }

  /** Próxima matrícula livre: a maior já cadastrada + 1. */
  protected sugerirMatricula(): void {
    const nums = this.membros().map((m) => Number(m.matricula)).filter((n) => Number.isFinite(n));
    this.matricula = String((nums.length ? Math.max(...nums) : 100000) + 1);
  }

  protected async criar(): Promise<void> {
    this.erroForm.set(''); this.salvando.set(true);
    try {
      const c = await firstValueFrom(this.http.post<Criada>('/api/equipe', {
        nome: this.nome, matricula: this.matricula, email: this.email, papel: this.tipo(), senha: this.senha,
        funcao: this.funcao, unidade: this.unidade, setor: this.setor, base: this.base,
      }));
      this.formPessoa.set(false);
      this.copiado.set(false);
      this.cred.set({ titulo: 'Conta criada', id: c.id, nome: c.nome, matricula: c.matricula, senha: c.senhaTemporaria, semRosto: true });
      await this.carregar();
    } catch (e) { this.erroForm.set(mensagemErro(e)); } finally { this.salvando.set(false); }
  }

  // ---- definir senha -------------------------------------------------------------------------------------------

  protected abrirSenha(m: Membro): void {
    this.senhaNova = ''; this.erroForm.set(''); this.msg.set(''); this.erro.set('');
    this.alvoSenha.set(m);
  }

  protected async definirSenha(): Promise<void> {
    const m = this.alvoSenha();
    if (!m) return;
    this.erroForm.set(''); this.salvando.set(true);
    try {
      const r = await firstValueFrom(this.http.post<Criada>(`/api/equipe/${m.id}/senha`, { senha: this.senhaNova }));
      this.alvoSenha.set(null);
      this.copiado.set(false);
      this.cred.set({ titulo: 'Senha definida', id: m.id, nome: m.nome, matricula: r.matricula, senha: r.senhaTemporaria, semRosto: !m.faceCadastrada });
      await this.carregar();
    } catch (e) { this.erroForm.set(mensagemErro(e)); } finally { this.salvando.set(false); }
  }

  protected async copiar(c: Credencial): Promise<void> {
    try { await navigator.clipboard.writeText(`Matrícula: ${c.matricula}\nSenha temporária: ${c.senha}`); this.copiado.set(true); } catch { this.erro.set('Não foi possível copiar. Anote os dados manualmente.'); }
  }

  // ---- cadastrar o rosto de outra pessoa -----------------------------------------------------------------------

  protected abrirRosto(alvo: { id: string; nome: string }): void {
    this.erroRosto.set(''); this.msg.set(''); this.erro.set('');
    this.presenca.camExterna.set(true); // a câmera do monitor sai de cena enquanto a pessoa é cadastrada
    this.alvoRosto.set({ id: alvo.id, nome: alvo.nome });
  }

  protected fecharRosto(): void {
    this.alvoRosto.set(null);
    this.presenca.camExterna.set(false);
  }

  protected async enviarRosto(c: CapturaFacial): Promise<void> {
    const alvo = this.alvoRosto();
    if (!alvo) return;
    this.erroRosto.set('');
    try {
      await firstValueFrom(this.http.post(`/api/equipe/${alvo.id}/cadastrar-face`, { descritores: c.descritores, desafio: c.desafio }));
      this.fecharRosto();
      this.cred.update((x) => (x && x.id === alvo.id ? { ...x, semRosto: false } : x));
      this.msg.set(`Rosto de ${alvo.nome} cadastrado.`);
      await this.carregar();
    } catch (e) {
      this.erroRosto.set(mensagemErro(e, 'Não foi possível cadastrar o rosto.'));
      this.face()?.reiniciar();
    }
  }

  private async acao(url: string, corpo: object, ok: string): Promise<void> {
    this.erro.set(''); this.msg.set('');
    try { await firstValueFrom(this.http.post(url, corpo)); this.msg.set(ok); await this.carregar(); } catch (e) { this.erro.set(mensagemErro(e)); }
  }
}
