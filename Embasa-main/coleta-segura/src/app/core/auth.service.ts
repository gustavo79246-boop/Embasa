import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type Papel = 'tecnico' | 'gestor';
export interface Usuario {
  id: string; matricula: string; nome: string; email: string; setor: string; funcao: string;
  base: string; unidade: string; papel: Papel; faceCadastrada: boolean;
  /** true enquanto a pessoa ainda usa a senha temporária dada pelo gestor. */
  senhaTemporaria?: boolean;
}
export interface Desafio { acao: 'piscar' | 'virar-esquerda' | 'virar-direita'; token: string }
export interface RespostaLogin { etapa: 'face-verificar' | 'face-cadastrar' | 'ok'; preToken: string; nome: string; token?: string; usuario?: Usuario }
interface RespostaSessao { token: string; usuario: Usuario }

const KEY = 'cs.sessao.v2';

function payload(token: string): { exp?: number; face?: { d: number; em: string } } {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; }
}

/** Mensagem amigável a partir de um erro HTTP da API. */
export function mensagemErro(e: unknown, padrao = 'Não foi possível concluir. Tente de novo.'): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return 'Sem conexão com o servidor. Verifique a rede e tente de novo.';
    const msg = (e.error as { erro?: string } | null)?.erro;
    if (msg) return msg;
  }
  return padrao;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  readonly token = signal<string | null>(null);
  readonly usuario = signal<Usuario | null>(null);
  readonly logado = computed(() => !!this.token() && !!this.usuario());
  readonly gestor = computed(() => this.usuario()?.papel === 'gestor');
  /** Instante em que o rosto foi confirmado nesta sessão. */
  readonly verificadoEm = computed(() => {
    const t = this.token();
    const em = t ? payload(t).face?.em : undefined;
    return em ? new Date(em) : null;
  });

  constructor() {
    try {
      const bruto = localStorage.getItem(KEY);
      if (!bruto) return;
      const { token, usuario } = JSON.parse(bruto) as { token: string; usuario: Usuario };
      const exp = payload(token).exp;
      if (exp && exp * 1000 > Date.now()) { this.token.set(token); this.usuario.set(usuario); }
      else localStorage.removeItem(KEY);
    } catch { localStorage.removeItem(KEY); }
  }

  private definirSessao(r: RespostaSessao): void {
    this.token.set(r.token);
    this.usuario.set(r.usuario);
    localStorage.setItem(KEY, JSON.stringify(r));
  }

  limpar(): void {
    this.token.set(null);
    this.usuario.set(null);
    localStorage.removeItem(KEY);
  }

  private com(token: string): { headers: HttpHeaders } { return { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) }; }

  async loginSenha(matricula: string, senha: string, chaveMestra?: string): Promise<RespostaLogin> {
    const r = await firstValueFrom(this.http.post<RespostaLogin>('/api/auth/login', { matricula, senha, chaveMestra }));
    // Servidor com FACE_OBRIGATORIA=false: a sessão já vem pronta, sem passo do rosto.
    if (r.etapa === 'ok' && r.token && r.usuario) this.definirSessao({ token: r.token, usuario: r.usuario });
    return r;
  }

  /** Desafio de presença aleatório. Aceita o token parcial (login) ou o da sessão (recadastro). */
  desafio(token?: string): Promise<Desafio> {
    return firstValueFrom(this.http.get<Desafio>('/api/auth/face/desafio', token ? this.com(token) : undefined));
  }

  /** Envia alguns quadros do rosto; o servidor aprova pela maioria (mais robusto que um quadro só). */
  async verificarFace(preToken: string, descritores: number[][], desafio: string): Promise<void> {
    this.definirSessao(await firstValueFrom(this.http.post<RespostaSessao>('/api/auth/face/verificar', { descritores, desafio }, this.com(preToken))));
  }

  async cadastrarFace(token: string, descritores: number[][], desafio: string): Promise<void> {
    this.definirSessao(await firstValueFrom(this.http.post<RespostaSessao>('/api/auth/face/cadastrar', { descritores, desafio }, this.com(token))));
  }

  async alterarSenha(atual: string, nova: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/senha', { atual, nova }));
    const u = this.usuario();
    if (u?.senhaTemporaria) { // a senha temporária deixou de valer: tira o aviso e guarda a sessão atualizada
      this.usuario.set({ ...u, senhaTemporaria: false });
      const t = this.token();
      if (t) localStorage.setItem(KEY, JSON.stringify({ token: t, usuario: this.usuario() }));
    }
  }

  recuperar(matricula: string): Promise<unknown> {
    return firstValueFrom(this.http.post('/api/auth/recuperar', { matricula }));
  }

  async sair(): Promise<void> {
    try { if (this.token()) await firstValueFrom(this.http.post('/api/auth/sair', {})); } catch { /* sai mesmo sem rede */ }
    this.limpar();
  }
}
