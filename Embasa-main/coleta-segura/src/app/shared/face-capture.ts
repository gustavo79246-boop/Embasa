import { Component, ElementRef, OnDestroy, afterNextRender, computed, input, output, signal, viewChild } from '@angular/core';
import type * as FaceApi from '@vladmandic/face-api';
import { Desafio } from '../core/auth.service';
import { DetectorDeDesafio, FRONTAL, TEXTO_ACAO, dicaDeLuz, ear, enquadramento, giro, luminosidade } from '../core/face-math';
import { Icon } from './icon';

export interface CapturaFacial { descritores: number[][]; desafio: string }
type Estado = 'iniciando' | 'camera-negada' | 'falha' | 'posicionar' | 'desafio' | 'voltar' | 'capturando' | 'enviando' | 'expirou';

/**
 * Câmera + reconhecimento facial 100% no navegador (face-api.js / TensorFlow.js).
 * Fluxo: enquadrar → desafio de presença aleatório do servidor (piscar ou virar o rosto) → capturar o descritor.
 * Só o descritor numérico (128 números) sai do aparelho; nenhuma imagem é enviada ou guardada.
 */
@Component({
  selector: 'cs-face-capture',
  imports: [Icon],
  template: `
    <div class="face-wrap">
      <div class="face-cam" [class.ok]="estado() === 'capturando' || estado() === 'enviando'" [class.alvo]="estado() === 'desafio' || estado() === 'voltar'">
        <video #video playsinline muted></video>
        @if (ativoVisual()) {
          <div class="face-scan" aria-hidden="true"></div>
        }
        <div class="face-oval">
          @if (estado() === 'capturando') {
            <span class="face-ping" [class.b]="pingTick() % 2 === 1" aria-hidden="true"></span>
          }
        </div>
        @if (estado() === 'iniciando') { <div class="face-spin" aria-hidden="true"></div> }
        @if (estado() === 'enviando') { <div class="face-check" aria-hidden="true"><cs-icon name="check" [size]="26" /></div> }
        <p class="face-msg" [class.b]="msgTick() % 2 === 1" role="status" aria-live="polite">{{ mensagem() }}</p>
      </div>
      <div class="face-bar" aria-hidden="true"><i [style.width.%]="progresso() * 100"></i></div>
      @if (estado() === 'camera-negada') {
        <div class="alert red" role="alert"><cs-icon name="alert" /><div><b>Câmera bloqueada</b>Permita o acesso à câmera no navegador (ícone de cadeado ao lado do endereço) e tente de novo. A câmera exige HTTPS ou localhost.</div></div>
      }
      @if (estado() === 'falha' || estado() === 'expirou' || estado() === 'camera-negada') {
        <button class="btn block" type="button" (click)="reiniciar()"><cs-icon name="camera" [size]="16" /> Tentar de novo</button>
      }
    </div>
  `,
})
export class FaceCapture implements OnDestroy {
  readonly modo = input.required<'verificar' | 'cadastrar'>();
  readonly obterDesafio = input.required<() => Promise<Desafio>>();
  readonly capturado = output<CapturaFacial>();

  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  protected readonly estado = signal<Estado>('iniciando');
  protected readonly mensagem = signal('Carregando reconhecimento facial…');
  protected readonly progresso = signal(0);
  /** Alterna de paridade a cada novo texto/amostra só para reiniciar a animação CSS (truque de troca de classe). */
  protected readonly msgTick = signal(0);
  protected readonly pingTick = signal(0);
  protected readonly ativoVisual = computed(() => !['iniciando', 'camera-negada', 'falha', 'expirou'].includes(this.estado()));

  private setMensagem(texto: string): void {
    this.mensagem.set(texto);
    this.msgTick.update((n) => n + 1);
  }

  private api?: typeof FaceApi;
  private stream?: MediaStream;
  private ativo = false;
  private desafio?: Desafio;
  private detector?: DetectorDeDesafio;
  private estaveis = 0;
  private frontais = 0;
  private inicioDesafio = 0;
  private amostras: number[][] = [];
  private ultimaAmostra = 0;

  constructor() { afterNextRender(() => void this.iniciar()); }

  ngOnDestroy(): void { this.parar(); }

  /** Chamado pelo pai depois de uma recusa do servidor. */
  reiniciar(): void { this.parar(); void this.iniciar(); }

  /** O pai avisa que a resposta do servidor chegou (para tirar o aviso "enviando"). */
  finalizar(): void { this.parar(); }

  private parar(): void {
    this.ativo = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
  }

  private async iniciar(): Promise<void> {
    this.estado.set('iniciando'); this.progresso.set(0); this.amostras = []; this.estaveis = 0; this.frontais = 0; this.desafio = undefined; this.detector = undefined;
    this.setMensagem('Carregando reconhecimento facial…');
    try {
      if (!this.api) {
        const api = await import('@vladmandic/face-api');
        const tf = api.tf as unknown as { setBackend(n: string): Promise<boolean>; ready(): Promise<void> };
        try { if (!(await tf.setBackend('webgl'))) throw new Error('sem webgl'); } catch { await tf.setBackend('cpu'); }
        await tf.ready();
        await Promise.all([api.nets.tinyFaceDetector.loadFromUri('/models'), api.nets.faceLandmark68TinyNet.loadFromUri('/models'), api.nets.faceRecognitionNet.loadFromUri('/models')]);
        this.api = api;
      }
    } catch {
      this.estado.set('falha'); this.setMensagem('Não consegui carregar o reconhecimento facial.');
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      const v = this.video().nativeElement;
      v.srcObject = this.stream;
      await v.play();
    } catch {
      this.estado.set('camera-negada'); this.setMensagem('Câmera indisponível.');
      return;
    }
    this.ativo = true;
    this.estado.set('posicionar'); this.setMensagem('Posicione o rosto dentro da moldura');
    void this.laco();
  }

  private async laco(): Promise<void> {
    const api = this.api!;
    const opcoes = new api.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });
    while (this.ativo) {
      const v = this.video().nativeElement;
      if (v.readyState < 2) { await new Promise((r) => setTimeout(r, 50)); continue; }
      try {
        const det = await api.detectSingleFace(v, opcoes).withFaceLandmarks(true);
        if (!this.ativo) return;
        if (det) await this.quadro(det, v);
        else this.semRosto();
      } catch { /* quadro perdido; segue */ }
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  /** Luminosidade média do recorte do rosto (reduzido a 32×32 só para medir a luz). */
  private luzDoRosto(v: HTMLVideoElement, caixa: { x: number; y: number; width: number; height: number }): number {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) return 128;
    x.drawImage(v, caixa.x, caixa.y, caixa.width, caixa.height, 0, 0, 32, 32);
    return luminosidade(x.getImageData(0, 0, 32, 32).data);
  }

  private semRosto(): void {
    this.estaveis = 0; this.frontais = 0;
    if (this.estado() === 'posicionar') this.setMensagem('Não encontro seu rosto. Posicione-se na frente da câmera.');
  }

  private async quadro(det: FaceApi.WithFaceLandmarks<{ detection: FaceApi.FaceDetection }, FaceApi.FaceLandmarks68>, v: HTMLVideoElement): Promise<void> {
    const marcos = det.landmarks.positions;
    const g = giro(marcos);
    const est = this.estado();

    if (est === 'posicionar') {
      const dica = enquadramento(det.detection.box, v.videoWidth, v.videoHeight);
      if (dica) { this.estaveis = 0; this.setMensagem(dica); return; }
      const luz = dicaDeLuz(this.luzDoRosto(v, det.detection.box));
      if (luz) { this.estaveis = 0; this.setMensagem(luz); return; }
      if (++this.estaveis < 6) { this.setMensagem('Fique parado por um instante…'); return; }
      try { this.desafio = await this.obterDesafio()(); } catch { this.estado.set('falha'); this.setMensagem('Falha ao falar com o servidor.'); this.parar(); return; }
      this.detector = new DetectorDeDesafio(this.desafio.acao);
      this.inicioDesafio = performance.now();
      this.estado.set('desafio'); this.setMensagem(TEXTO_ACAO[this.desafio.acao]);
      return;
    }

    if (est === 'desafio') {
      if (performance.now() - this.inicioDesafio > 12000) { this.estado.set('expirou'); this.setMensagem('Tempo esgotado. Não consegui confirmar sua presença.'); this.parar(); return; }
      if (this.detector!.atualizar({ ear: ear(marcos), giro: g })) { this.estado.set('voltar'); this.frontais = 0; this.setMensagem('Ótimo! Agora olhe de frente para a câmera'); }
      return;
    }

    if (est === 'voltar') {
      this.frontais = Math.abs(g) < FRONTAL ? this.frontais + 1 : 0;
      if (this.frontais >= 3) { this.estado.set('capturando'); this.setMensagem('Capturando…'); }
      return;
    }

    if (est === 'capturando') {
      if (Math.abs(g) > FRONTAL * 1.4) { this.setMensagem('Olhe de frente para a câmera'); return; }
      if (performance.now() - this.ultimaAmostra < 500) return;
      const luz = dicaDeLuz(this.luzDoRosto(v, det.detection.box));
      if (luz) { this.setMensagem(luz); return; }
      // Resolução maior que a da detecção contínua: o descritor sai mais preciso.
      const completo = await this.api!.detectSingleFace(v, new this.api!.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.6 })).withFaceLandmarks(true).withFaceDescriptor();
      if (!completo) return;
      this.ultimaAmostra = performance.now();
      this.amostras.push(Array.from(completo.descriptor));
      this.pingTick.update((n) => n + 1);
      const total = this.modo() === 'cadastrar' ? 5 : 3; // no login, 3 quadros: o servidor aprova pela maioria
      this.progresso.set(this.amostras.length / total);
      if (this.amostras.length >= total) {
        this.estado.set('enviando'); this.setMensagem('Verificando…');
        this.ativo = false;
        this.stream?.getTracks().forEach((t) => t.stop());
        this.capturado.emit({ descritores: this.amostras, desafio: this.desafio!.token });
      }
    }
  }
}
