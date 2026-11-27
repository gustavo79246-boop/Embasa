import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService, mensagemErro } from '../core/auth.service';
import { Icon } from '../shared/icon';

interface Membro {
  id: string; matricula: string; nome: string; email: string; funcao: string; unidade: string; papel: string; ativo: boolean;
  faceCadastrada: boolean; faceAtualizadaEm: string | null; ultimoLogin: string | null; totalColetas: number;
}

@Component({
  selector: 'app-equipe',
  imports: [Icon],
  template: `
    <div class="page-head">
      <div><h1>Equipe</h1><p>Acompanhe quem já cadastrou o rosto, o último acesso e gerencie as contas.</p></div>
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
              <td>@if (m.ativo) { <span class="pill pill-blue">Ativa</span> } @else { <span class="pill pill-red">Desativada</span> }</td>
              <td style="text-align:right;white-space:nowrap">
                <button class="btn" type="button" style="min-height:36px;padding:0 12px;font-size:13px" [disabled]="!m.faceCadastrada" (click)="resetar(m)">Resetar rosto</button>
                @if (m.id !== auth.usuario()?.id) {
                  <button class="btn" type="button" style="min-height:36px;padding:0 12px;font-size:13px;margin-left:6px" (click)="alternar(m)">{{ m.ativo ? 'Desativar' : 'Ativar' }}</button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <div class="alert blue"><cs-icon name="shield" /><div><b>Sobre os dados biométricos</b>Resetar o rosto apaga o código numérico guardado; na próxima entrada a pessoa faz um novo cadastro. Essas ações ficam registradas na auditoria.</div></div>
  `,
})
export class EquipePage implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly auth = inject(AuthService);
  protected readonly membros = signal<Membro[]>([]);
  protected readonly erro = signal('');
  protected readonly msg = signal('');

  ngOnInit(): void { void this.carregar(); }

  protected quando(iso: string): string { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }

  private async carregar(): Promise<void> {
    try { this.membros.set(await firstValueFrom(this.http.get<Membro[]>('/api/equipe'))); } catch (e) { this.erro.set(mensagemErro(e)); }
  }

  protected async resetar(m: Membro): Promise<void> {
    if (!confirm(`Apagar a biometria de ${m.nome}? Ela precisará cadastrar o rosto de novo.`)) return;
    await this.acao(`/api/equipe/${m.id}/resetar-face`, {}, `Biometria de ${m.nome} apagada.`);
  }

  protected async alternar(m: Membro): Promise<void> {
    await this.acao(`/api/equipe/${m.id}/ativo`, { ativo: !m.ativo }, `Conta de ${m.nome} ${m.ativo ? 'desativada' : 'ativada'}.`);
  }

  private async acao(url: string, corpo: object, ok: string): Promise<void> {
    this.erro.set(''); this.msg.set('');
    try { await firstValueFrom(this.http.post(url, corpo)); this.msg.set(ok); await this.carregar(); } catch (e) { this.erro.set(mensagemErro(e)); }
  }
}
