import { Component, ElementRef, OnDestroy, inject, signal, viewChild, AfterViewInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DataService } from '../core/data.service';
import { Icon } from '../shared/icon';

interface Detector { detect(img: CanvasImageSource): Promise<{ rawValue: string }[]> }

@Component({
  selector: 'app-qr',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    <div class="page-head">
      <div><h1>Escanear QR Code</h1><p>Identifique o ponto apontando a câmera para o código da placa.</p></div>
      <a class="back" routerLink="/inicio"><cs-icon name="back" [size]="16" /> Voltar ao início</a>
    </div>

    <div class="cols">
      <div class="stack">
        <div class="cam">
          <video #video playsinline muted></video>
          <div class="frame"></div>
          <p class="msg" role="status">{{ mensagem() }}</p>
        </div>
        @if (erro()) { <div class="alert red" role="alert"><cs-icon name="alert" />{{ erro() }}</div> }
      </div>

      <div class="stack">
        <div class="card"><h3>Identificação rápida</h3>
          <ol style="padding-left:18px;margin:12px 0 0;display:grid;gap:8px;color:var(--muted)">
            <li>Vá até a placa do ponto.</li><li>Enquadre o QR Code na moldura.</li><li>Confira o ponto e registre as leituras.</li>
          </ol></div>
        <form class="card" (ngSubmit)="manual()">
          <h3>Sem câmera disponível?</h3>
          <p class="sub">Digite o código impresso na placa.</p>
          <div class="field" style="margin-top:12px"><label for="cod">Código do ponto</label>
            <input id="cod" name="cod" placeholder="Ex.: SSA-TR-042" autocomplete="off" [(ngModel)]="codigo" /></div>
          <button class="btn primary block" style="margin-top:12px" type="submit" [disabled]="!codigo.trim()">Confirmar código</button>
        </form>
      </div>
    </div>
  `,
})
export class QrPage implements AfterViewInit, OnDestroy {
  private readonly data = inject(DataService);
  private readonly router = inject(Router);
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setInterval>;

  protected codigo = '';
  protected readonly mensagem = signal('Abrindo a câmera…');
  protected readonly erro = signal('');

  async ngAfterViewInit(): Promise<void> {
    const Detetor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const v = this.video().nativeElement;
      v.srcObject = this.stream;
      await v.play();
    } catch {
      this.mensagem.set('Câmera indisponível.');
      this.erro.set('Não foi possível acessar a câmera. Permita o acesso no navegador ou digite o código do ponto.');
      return;
    }
    if (!Detetor) {
      this.mensagem.set('Este navegador não lê QR Code automaticamente. Digite o código ao lado.');
      return;
    }
    const detector = new Detetor({ formats: ['qr_code'] });
    this.mensagem.set('Mantenha o QR Code dentro da moldura.');
    this.timer = setInterval(async () => {
      try {
        const [achado] = await detector.detect(this.video().nativeElement);
        if (achado) this.resolver(achado.rawValue);
      } catch { /* frame ainda sem imagem */ }
    }, 400);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  protected manual(): void { this.resolver(this.codigo); }

  private resolver(texto: string): void {
    const ponto = this.data.pontoPorCodigo(texto);
    if (!ponto) {
      this.erro.set('Código não encontrado no roteiro. Confira a placa e tente de novo.');
      return;
    }
    this.erro.set('');
    clearInterval(this.timer);
    this.router.navigate(['/coleta', ponto.id]);
  }
}
