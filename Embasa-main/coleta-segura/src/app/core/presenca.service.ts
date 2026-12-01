import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type * as FaceApi from '@vladmandic/face-api';
import { firstValueFrom } from 'rxjs';
import { dicaDeLuz, ear, giro, giroBase, luminosidade, olhandoParaTela } from './face-math';

export type EstadoPresenca =
  | 'iniciando' | 'verificando' | 'verificado' | 'varios-rostos' | 'rosto-ausente'
  | 'rosto-diferente' | 'camera-negada' | 'sem-conexao' | 'pausado';
export type MotivoBloqueio = '' | 'diferente' | 'sem-verificacao';

interface Deteccao {
  detection: { box: { x: number; y: number; width: number; height: number } };
  landmarks: { positions: { x: number; y: number }[] };
  descriptor?: Float32Array;
}
interface RespostaPresenca { ok: boolean; estado: string; bloquear: boolean }

// Ajustes da verificação contínua (o limiar de identidade fica no servidor: FACE_LIMIAR_CONTINUA).
const TICK_MS = 120; // detecção local (presença, olhar, piscar): o mais constante que o aparelho aguenta
const OLHAR_QUADROS = 2; // quadros seguidos fora da tela para considerar que parou de olhar (≈ 0,3 s)
const CALIBRA_QUADROS = 10; // quadros iniciais para descobrir o giro "normal" da pessoa (câmera fora do eixo)
const CHECK_MS = 4000; // identidade: envia o rosto ao servidor a cada tanto
const AUSENTE_AVISA_MS = 2000;
const AUSENTE_REPORTA_MS = 15000; // sem rosto por tanto tempo => servidor registra a ausência
const SEM_VERIFICAR_BLOQUEIA_MS = 120000; // sem NENHUMA verificação aprovada (ausente, câmera tapada, escuro...) => bloqueia
const SEM_PISCAR_MS = 45000; // só aviso
const SEGMENTO_S = 30; // a gravação é cortada em arquivos independentes deste tamanho
const FILA_MAX = 5; // trechos guardados na memória se o envio falhar (rede ruim)

/**
 * Verificação facial contínua + gravação, durante a sessão. Reconhecimento no navegador (face-api); a decisão de
 * "é a pessoa certa" é do servidor (/api/face/presenca), que compara com a biometria cadastrada e audita as mudanças.
 */
@Injectable({ providedIn: 'root' })
export class PresencaService {
  private readonly http = inject(HttpClient);

  readonly estado = signal<EstadoPresenca>('iniciando');
  readonly bloqueado = signal(false);
  readonly motivoBloqueio = signal<MotivoBloqueio>('');
  readonly gravando = signal(false);
  readonly stream = signal<MediaStream | null>(null);
  readonly precisaPiscar = signal(false);
  readonly dicaLuz = signal<string | null>(null);
  /** false assim que a pessoa para de olhar para a tela (rosto sumiu ou cabeça virada): a tela fica branca com a logo. */
  readonly olhando = signal(true);
  /** true enquanto outra tela usa a câmera de propósito (ex.: o gestor cadastrando o rosto de outra pessoa): pausa a verificação. */
  readonly camExterna = signal(false);

  private api?: typeof FaceApi;
  private video: HTMLVideoElement | null = null;
  private media: MediaStream | null = null;
  private ativo = false;
  private geracao = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private timerSegmento: ReturnType<typeof setTimeout> | undefined;
  private rec: MediaRecorder | null = null;
  private ultimoCheck = 0;
  private ultimoOk = 0;
  private ultimoRelatorio = 0;
  private ultimoPiscar = 0;
  private ausenteDesde: number | null = null;
  private enviando = false;
  private offline = false;
  private foraSeguidos = 0;
  private amostrasBase: number[] = [];
  private base = 0;
  private gravacaoRecusada = false;
  private fila: Blob[] = [];
  private subindo = false;

  /** Liga a câmera e começa a verificar e gravar. Seguro de chamar várias vezes. */
  async iniciar(): Promise<void> {
    if (this.ativo) return;
    const g = ++this.geracao;
    this.estado.set('iniciando');
    try {
      this.api ??= await this.carregarApi();
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 24 } },
        audio: false,
      });
      const v = document.createElement('video'); // vídeo interno só para a detecção; a tela espelha o mesmo stream
      v.muted = true;
      v.playsInline = true;
      v.srcObject = s;
      try {
        await v.play();
        if (v.readyState < 2) await new Promise<void>((ok) => v.addEventListener('loadeddata', () => ok(), { once: true }));
      } catch (e) { s.getTracks().forEach((t) => t.stop()); throw e; }
      if (g !== this.geracao) { s.getTracks().forEach((t) => t.stop()); return; } // pausou/parou enquanto abria
      this.media = s;
      this.video = v;
      this.stream.set(s);
      s.getVideoTracks()[0]?.addEventListener('ended', () => { if (g === this.geracao) this.aoPerderCamera(); });
    } catch {
      if (g === this.geracao) { this.estado.set('camera-negada'); void this.enviar({ estado: 'camera-negada' }); }
      return;
    }
    this.ativo = true;
    const agora = Date.now();
    this.ultimoCheck = 0; this.ultimoOk = agora; this.ultimoPiscar = agora; this.ausenteDesde = null; this.offline = false;
    this.foraSeguidos = 0; this.amostrasBase = []; this.base = 0; this.olhando.set(true);
    this.estado.set('verificando');
    void this.tick(g);
    this.iniciarGravacao(g);
  }

  /** Libera a câmera por um tempo (ex.: leitura de QR Code usa a câmera). */
  pausar(): void {
    const estava = this.ativo;
    this.liberar();
    this.bloqueado.set(false);
    this.estado.set('pausado');
    if (estava) void this.enviar({ estado: 'pausado' });
  }

  /** Encerra tudo (saiu da conta ou a sessão não tem rosto verificado). */
  parar(): void {
    this.liberar();
    this.bloqueado.set(false);
    this.motivoBloqueio.set('');
    this.estado.set('iniciando');
  }

  private async carregarApi(): Promise<typeof FaceApi> {
    const api = await import('@vladmandic/face-api');
    const tf = api.tf as unknown as { setBackend(n: string): Promise<boolean>; ready(): Promise<void> };
    try { if (!(await tf.setBackend('webgl'))) throw new Error('sem webgl'); } catch { await tf.setBackend('cpu'); }
    await tf.ready();
    const n = api.nets;
    if (!n.tinyFaceDetector.isLoaded) await n.tinyFaceDetector.loadFromUri('/models');
    if (!n.faceLandmark68TinyNet.isLoaded) await n.faceLandmark68TinyNet.loadFromUri('/models');
    if (!n.faceRecognitionNet.isLoaded) await n.faceRecognitionNet.loadFromUri('/models');
    return api;
  }

  private aoPerderCamera(): void {
    this.liberar();
    this.estado.set('camera-negada');
    void this.enviar({ estado: 'camera-negada' });
  }

  private liberar(): void {
    this.geracao++; // invalida laços e callbacks em andamento
    this.ativo = false;
    clearTimeout(this.timer);
    clearTimeout(this.timerSegmento);
    const r = this.rec;
    this.rec = null;
    if (r && r.state !== 'inactive') r.stop(); // fecha o trecho em andamento (e envia) antes de soltar a câmera
    this.gravando.set(false);
    this.media?.getTracks().forEach((t) => t.stop());
    this.media = null;
    this.video = null;
    this.stream.set(null);
    this.precisaPiscar.set(false);
    this.dicaLuz.set(null);
    this.olhando.set(true);
  }

  // ---- verificação -------------------------------------------------------------------------------------------

  private async tick(g: number): Promise<void> {
    const api = this.api;
    const v = this.video;
    if (g !== this.geracao || !api || !v) return;
    try {
      const agora = Date.now();
      const checar = agora - this.ultimoCheck >= CHECK_MS;
      const opcoes = new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
      const base = api.detectAllFaces(v, opcoes).withFaceLandmarks(true);
      const rostos = (checar ? await base.withFaceDescriptors() : await base) as unknown as Deteccao[];
      if (g === this.geracao) this.processar(rostos, checar, agora, v);
    } catch { /* quadro perdido; tenta no próximo ciclo */ }
    finally { if (g === this.geracao) this.timer = setTimeout(() => void this.tick(g), TICK_MS); }
  }

  private processar(rostos: Deteccao[], checar: boolean, agora: number, v: HTMLVideoElement): void {
    // Nenhuma verificação aprovada há muito tempo (rosto ausente, câmera tapada, escuro, outra pessoa...).
    if (!this.offline && agora - this.ultimoOk > SEM_VERIFICAR_BLOQUEIA_MS) this.bloquear('sem-verificacao');

    const grandes = rostos.filter((r) => r.detection.box.width >= (v.videoWidth || 640) * 0.12);
    if (grandes.length === 0) {
      this.marcarOlhar(false);
      this.ausenteDesde ??= agora;
      const t = agora - this.ausenteDesde;
      if (t >= AUSENTE_AVISA_MS) this.definir('rosto-ausente');
      if (t >= AUSENTE_REPORTA_MS && agora - this.ultimoRelatorio >= AUSENTE_REPORTA_MS) void this.enviar({ estado: 'ausente' });
      return;
    }
    if (this.ausenteDesde !== null) { this.ausenteDesde = null; this.ultimoCheck = 0; } // voltou: confere já
    if (this.estado() === 'rosto-ausente') this.definir('verificando');

    // Piscar: aviso (não bloqueia) se um rosto "parado" não pisca — pode ser foto ou vídeo na frente da câmera.
    const principal = grandes.reduce((a, b) => (b.detection.box.width > a.detection.box.width ? b : a));
    // Olhando para a tela? (giro lateral da cabeça em relação ao normal da pessoa, calibrado nos primeiros quadros)
    const g = giro(principal.landmarks.positions);
    if (this.amostrasBase.length < CALIBRA_QUADROS) {
      this.amostrasBase.push(g);
      if (this.amostrasBase.length === CALIBRA_QUADROS) this.base = giroBase(this.amostrasBase);
      this.marcarOlhar(true);
    } else {
      this.marcarOlhar(olhandoParaTela(g, this.base, this.olhando()));
    }

    if (ear(principal.landmarks.positions) < 0.2) this.ultimoPiscar = agora;
    this.precisaPiscar.set(agora - this.ultimoPiscar > SEM_PISCAR_MS);

    if (!checar) return;
    this.ultimoCheck = agora;
    const luz = dicaDeLuz(this.luzDoRosto(v, principal.detection.box));
    this.dicaLuz.set(luz);
    if (luz) return; // com luz ruim o descritor engana: não conta nem a favor nem contra
    const descritores = grandes.filter((r) => r.descriptor).slice(0, 5).map((r) => Array.from(r.descriptor as Float32Array));
    if (descritores.length) void this.enviar({ descritores, rostos: grandes.length });
  }

  private async enviar(corpo: { descritores?: number[][]; rostos?: number; estado?: string }): Promise<void> {
    if (this.enviando) return;
    this.enviando = true;
    this.ultimoRelatorio = Date.now();
    const g = this.geracao;
    try {
      const r = await firstValueFrom(this.http.post<RespostaPresenca>('/api/face/presenca', corpo));
      this.offline = false;
      if (corpo.estado || g !== this.geracao) return; // relatórios de ausência/pausa não mudam a tela
      if (r.ok) {
        this.ultimoOk = Date.now();
        this.definir(r.estado === 'varios-rostos' ? 'varios-rostos' : 'verificado');
        this.bloqueado.set(false);
        this.motivoBloqueio.set('');
      } else {
        this.definir('rosto-diferente');
        if (r.bloquear) this.bloquear('diferente');
      }
    } catch (e) {
      if (!(e instanceof HttpErrorResponse)) return;
      if (e.status === 0) { this.offline = true; if (this.ativo) this.definir('sem-conexao'); } // offline: não bloqueia o trabalho de campo
      else if (e.status === 409) this.parar(); // sem biometria cadastrada: nada a verificar
    } finally {
      this.enviando = false;
    }
  }

  private marcarOlhar(ok: boolean): void {
    if (ok) {
      this.foraSeguidos = 0;
      if (!this.olhando()) this.olhando.set(true);
    } else if (++this.foraSeguidos >= OLHAR_QUADROS && this.olhando()) {
      this.olhando.set(false);
    }
  }

  private definir(novo: EstadoPresenca): void {
    if (this.estado() !== novo) this.estado.set(novo);
  }

  private bloquear(motivo: Exclude<MotivoBloqueio, ''>): void {
    this.motivoBloqueio.set(motivo);
    this.bloqueado.set(true);
  }

  private luzDoRosto(v: HTMLVideoElement, caixa: { x: number; y: number; width: number; height: number }): number {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) return 128;
    x.drawImage(v, caixa.x, caixa.y, caixa.width, caixa.height, 0, 0, 32, 32);
    return luminosidade(x.getImageData(0, 0, 32, 32).data);
  }

  // ---- gravação ----------------------------------------------------------------------------------------------

  private iniciarGravacao(g: number): void {
    if (typeof MediaRecorder === 'undefined') return;
    const tipo = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    const novo = (): void => {
      const s = this.media;
      if (g !== this.geracao || !s || this.gravacaoRecusada) return;
      const partes: Blob[] = [];
      const opcoes: MediaRecorderOptions = { videoBitsPerSecond: 150_000 };
      if (tipo) opcoes.mimeType = tipo;
      const rec = new MediaRecorder(s, opcoes);
      rec.ondataavailable = (e) => { if (e.data.size > 0) partes.push(e.data); };
      rec.onstop = () => {
        if (partes.length > 0) this.enfileirar(new Blob(partes, { type: rec.mimeType || tipo }));
        novo();
      };
      rec.start();
      this.rec = rec;
      this.gravando.set(true);
      this.timerSegmento = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, SEGMENTO_S * 1000);
    };
    novo();
  }

  private enfileirar(b: Blob): void {
    this.fila.push(b);
    if (this.fila.length > FILA_MAX) this.fila.shift();
    void this.esvaziar();
  }

  private async esvaziar(): Promise<void> {
    if (this.subindo) return;
    this.subindo = true;
    try {
      while (this.fila.length > 0) {
        const b = this.fila[0];
        try {
          await firstValueFrom(this.http.post('/api/face/gravacao', b, { headers: { 'Content-Type': b.type || 'video/webm' } }));
          this.fila.shift();
        } catch (e) {
          const status = e instanceof HttpErrorResponse ? e.status : 0;
          if (status === 403) { this.gravacaoRecusada = true; this.fila = []; this.gravando.set(false); } // servidor com gravação desligada
          else if (status >= 400 && status < 500 && status !== 408 && status !== 429) this.fila.shift(); // trecho rejeitado: descarta
          break; // rede/servidor com problema: tenta de novo no próximo trecho
        }
      }
    } finally {
      this.subindo = false;
    }
  }
}
