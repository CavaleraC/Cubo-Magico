export interface CameraOption {
  readonly id: string
  readonly label: string
}

const MESSAGES: Record<string, string> = {
  NotAllowedError: 'O navegador bloqueou a câmera. Libere o acesso no ícone ao lado do endereço e tente de novo.',
  NotFoundError: 'Nenhuma câmera foi encontrada. Conecte uma e tente de novo.',
  NotReadableError: 'A câmera está em uso por outro programa. Feche-o e tente de novo.',
  OverconstrainedError: 'Essa câmera não está mais disponível. Escolha outra.',
}

const FRONT = /front|user|frontal|selfie|anterior/i
const BACK = /back|rear|environment|traseira|posterior/i

/** Celulares dão nomes técnicos, como "camera2 1, facing front". */
export function friendlyLabels(labels: readonly string[]): string[] {
  const side = labels.map((l) => (BACK.test(l) ? 'Traseira' : FRONT.test(l) ? 'Da frente' : ''))
  return labels.map((label, i) => {
    if (!side[i]) return label || `Câmera ${i + 1}`
    const twins = side.flatMap((s, k) => (s === side[i] ? [k] : []))
    return twins.length > 1 ? `${side[i]} ${twins.indexOf(i) + 1}` : side[i]!
  })
}

export type Side = 'user' | 'environment'

/** O outro lado do celular, ou nulo quando a câmera não diz onde fica, como as webcams. */
export function oppositeSide(facingMode: string | undefined, label: string): Side | null {
  const back = facingMode ? facingMode === 'environment' : BACK.test(label)
  const front = facingMode ? facingMode === 'user' : FRONT.test(label)
  return back ? 'user' : front ? 'environment' : null
}

/** Vídeo da câmera. As imagens ficam na memória da página: nada é gravado nem enviado. */
export class Camera {
  private stream: MediaStream | null = null
  private request = 0
  private readonly canvas = document.createElement('canvas')
  private readonly context = this.canvas.getContext('2d', { willReadFrequently: true })!

  constructor(private readonly video: HTMLVideoElement, private readonly onLost: () => void) {}

  get active() {
    return this.stream !== null
  }
  get deviceId() {
    return this.stream?.getVideoTracks()[0]?.getSettings().deviceId ?? ''
  }

  /**
   * A câmera está de frente para a pessoa? Webcams não informam, e quase sempre
   * estão; só a traseira do celular se declara 'environment'.
   */
  get facesUser() {
    const track = this.stream?.getVideoTracks()[0]
    const mode = track?.getSettings().facingMode
    if (mode) return mode !== 'environment'
    return !BACK.test(track?.label ?? '')
  }

  get oppositeSide() {
    const track = this.stream?.getVideoTracks()[0]
    return track ? oppositeSide(track.getSettings().facingMode, track.label) : null
  }

  /** Liga uma câmera específica ou, sem ela, a do lado pedido. */
  async start(deviceId?: string, side: Side = 'user') {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error('Este endereço não permite usar a câmera. Abra o site por HTTPS ou por localhost.')
    const request = ++this.request
    this.release()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: side } }),
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      throw new Error(MESSAGES[name] ?? 'Não foi possível ligar a câmera. Tente de novo ou escolha outra.')
    }
    // Outro pedido, ou `stop`, aconteceu enquanto a permissão era respondida.
    if (request !== this.request) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.stream = stream
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (this.stream !== stream) return
      this.stop()
      this.onLost()
    })
    this.video.srcObject = stream
    await this.video.play().catch(() => undefined)
  }

  /** Ao voltar de outro aplicativo, o iPhone deixa o vídeo pausado. */
  resume() {
    if (this.stream && this.video.paused) void this.video.play().catch(() => undefined)
  }

  stop() {
    this.request++
    this.release()
  }

  private release() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.video.srcObject = null
  }

  /** Só traz nomes depois que a permissão foi dada. */
  async list(): Promise<CameraOption[]> {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
    const labels = friendlyLabels(devices.map((d) => d.label))
    return devices.map((d, i) => ({ id: d.deviceId, label: labels[i]! }))
  }

  /**
   * Quadro atual inteiro, reduzido para `short` pixels na menor dimensão. Vem
   * direto da câmera: o espelhamento é só CSS e não chega aqui.
   */
  grab(short = 360): ImageData | null {
    const { videoWidth, videoHeight } = this.video
    if (!this.stream || videoWidth === 0 || this.video.readyState < 2) return null
    const scale = Math.min(1, short / Math.min(videoWidth, videoHeight))
    const width = Math.round(videoWidth * scale)
    const height = Math.round(videoHeight * scale)
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    this.context.drawImage(this.video, 0, 0, width, height)
    return this.context.getImageData(0, 0, width, height)
  }
}
