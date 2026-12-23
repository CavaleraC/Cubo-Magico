import { Camera, type Side } from '../camera/camera'
import type { Move } from '../cube/moves'
import { STICKER_COLORS } from '../render3d/model'
import { guess, type ByFace } from '../vision/classify'
import type { Lab } from '../vision/color'
import { latticePoint, type Detection, type Lattice } from '../vision/detect'
import type { FaceReading, Pixels, Sample } from '../vision/sample'
import type { App } from './app'
import { element, setText } from './dom'

/** Intervalo desejado entre leituras, em ms. */
const FRAME_INTERVAL = 60

/** Quem está usando a câmera: o escaneamento ou o guia. */
export interface FrameClient {
  frame(pixels: Pixels, now: number): void
  /** A câmera ligou, desligou ou mudou de lado. */
  changed(): void
}

/** Vídeo com o contorno do cubo. Um só, partilhado pelas telas. */
export class Viewfinder {
  readonly camera: Camera
  client: FrameClient | null = null
  /** Última leitura ao vivo, para o modo de depuração. */
  live: { reading: FaceReading | null; detection: Detection | null; milliseconds: number } | null = null

  /** Última mensagem de erro ao ligar, ou vazio. */
  failure = ''
  private timer = 0
  /** Cores do último quadro lido, para as bolinhas não piscarem junto com uma falha curta. */
  private painted: readonly Sample[] = []
  private device = ''
  private cameras: readonly string[] = []
  private readonly pane = element('camera')
  private readonly video = element<HTMLVideoElement>('video')
  private readonly overlay = element<HTMLCanvasElement>('overlay')
  private readonly off = element('camera-off')
  private readonly offMessage = element('camera-message')
  private readonly startButton = element<HTMLButtonElement>('camera-start')
  private readonly select = element<HTMLSelectElement>('camera-select')
  private readonly flipButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-flip]')]
  private readonly facing = element<HTMLInputElement>('camera-facing')

  constructor(private readonly app: App) {
    this.camera = new Camera(this.video, () => this.stop('A câmera foi desconectada.'))
    this.startButton.addEventListener('click', () => void this.start())
    this.select.addEventListener('change', () => void this.start(this.select.value))
    for (const button of this.flipButtons) button.addEventListener('click', () => void this.flip())
    this.facing.addEventListener('change', () => { this.setFacing(this.facing.checked); this.client?.changed() })
    navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (this.camera.active) void this.listCameras() })
    document.addEventListener('visibilitychange', () => { 
      if (document.hidden) return
      this.camera.resume()
      this.loop()
    })
    this.showOff('')
  }

  /** Liga a câmera, por padrão a mesma da última vez. */
  async start(deviceId = this.device, side?: Side) {
    this.setBusy(true)
    this.failure = ''
    setText(this.offMessage, 'Ligando a câmera…')
    // Trocar de câmera pode trocar de lado; religar a mesma mantém a escolha da pessoa.
    const sameDevice = deviceId !== '' && deviceId === this.device
    try {
      await this.camera.start(deviceId || undefined, side)
      if (!this.camera.active) return
      this.device = this.camera.deviceId
      this.setFacing(sameDevice ? this.facing.checked : this.camera.facesUser)
      this.off.hidden = true
      this.pane.dataset.active = ''
      this.client?.changed()
      this.loop()
      await this.listCameras()
    } catch (error) {
      this.stop(error instanceof Error ? error.message : String(error))
    } finally {
      this.setBusy(false)
    }
  }

  /** Passa para a câmera do outro lado do celular ou, entre webcams, para a próxima da lista. */
  private async flip() {
    // Se a troca anterior falhou, o botão religa a câmera que funcionava.
    if (!this.camera.active) return this.start()
    const from = this.device
    const side = this.camera.oppositeSide
    if (side) await this.start('', side)
    // Sem outro lado, o navegador devolve a mesma câmera.
    if (this.failure || (side && this.device !== from)) return
    const next = this.cameras[(this.cameras.indexOf(from) + 1) % this.cameras.length]
    if (next && next !== from) await this.start(next)
  }

  private setBusy(busy: boolean) {
    for (const button of [this.startButton, ...this.flipButtons]) button.disabled = busy
  }

  stop(message = '') {
    this.camera.stop()
    this.live = null
    this.failure = message
    this.showOff(message)
    this.client?.changed()
  }

  private showOff(message: string) {
    clearTimeout(this.timer)
    this.off.hidden = false
    delete this.pane.dataset.active
    setText(this.offMessage, message || 'As imagens são lidas aqui mesmo, no seu aparelho. Nada é gravado nem enviado.')
  }

  private async listCameras() {
    const cameras = await this.camera.list()
    this.select.replaceChildren(...cameras.map(({ id, label }) => new Option(label, id, false, id === this.camera.deviceId)))
    this.cameras = cameras.map(({ id }) => id)
    element('camera-choice').hidden = cameras.length < 2
    for (const button of this.flipButtons) button.hidden = cameras.length < 2
  }

  /** De frente para a pessoa, o vídeo funciona como um espelho. */
  private setFacing(facesUser: boolean) {
    this.facing.checked = facesUser
    this.app.cameraFacesUser = facesUser
    this.pane.classList.toggle('mirrored', facesUser)
  }

  private readonly loop = () => {
    clearTimeout(this.timer)
    // Com a aba escondida ninguém vê o resultado: volta a ler quando ela reaparecer.
    if (!this.camera.active || document.hidden) return
    const started = performance.now()
    const pixels = this.camera.grab()
    if (pixels) this.client?.frame(pixels, started)
    if (!this.camera.active) return
    // Num celular lento, deixa ao menos metade do tempo livre para a animação e os toques.
    const elapsed = performance.now() - started
    this.timer = window.setTimeout(this.loop, Math.max(FRAME_INTERVAL - elapsed, elapsed, 10))
  }

  /**
   * Seta sobre o cubo no vídeo, no sentido em que a face visível deve ir. `move`
   * é do ponto de vista da pessoa; a câmera de frente vê o eixo x ao contrário.
   */
  drawRotation({ base, turns }: Move, { center, right, down }: Lattice, cameraFacesUser: boolean) {
    if (base === 'z') return
    const context = this.overlay.getContext('2d')!
    const forward = base === 'x' && cameraFacesUser ? turns === 3 : turns !== 3
    const [along, across] = base === 'y' ? [right, down] : [down, right]
    const sign = forward ? -1 : 1
    const point = (a: number, b: number) =>
      [center.x + along.x * a * sign + across.x * b, center.y + along.y * a * sign + across.y * b] as const
    context.beginPath()
    for (const [a, b] of [[-1.6, -0.3], [1.1, -0.3], [1.1, -0.85], [2.5, 0], [1.1, 0.85], [1.1, 0.3], [-1.6, 0.3]] as const)
      context.lineTo(...point(a, b))
    context.closePath()
    context.lineJoin = 'round'
    context.lineWidth = 6
    context.strokeStyle = '#000'
    context.stroke()
    context.fillStyle = '#e0e0e0'
    context.fill()
  }

  /** Contorna o cubo no vídeo e pinta em cada peça a cor reconhecida. */
  draw({ width, height }: Pixels, lattice: Lattice | null, samples: readonly Sample[], known: ByFace<Lab>) {
    const { overlay } = this
    // Resolução dobrada, para o traço ficar nítido.
    if (overlay.width !== width * 2 || overlay.height !== height * 2) {
      overlay.width = width * 2
      overlay.height = height * 2
      this.pane.style.setProperty('--aspect', String(width / height))
      document.body.style.setProperty('--video-aspect', String(width / height))
      this.pane.toggleAttribute('data-upright', height > width)
    }
    const context = overlay.getContext('2d')!
    context.setTransform(2, 0, 0, 2, 0, 0)
    context.clearRect(0, 0, width, height)
    if (samples.length > 0 || !lattice) this.painted = samples
    if (!lattice) return
    const line = (points: readonly (readonly [number, number])[]) => {
      context.beginPath()
      points.forEach(([c, r], i) => {
        const p = latticePoint(lattice, c, r)
        if (i === 0) context.moveTo(p.x, p.y)
        else context.lineTo(p.x, p.y)
      })
    }
    line([[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]])
    context.closePath()
    context.lineJoin = 'round'
    context.lineWidth = 5
    context.strokeStyle = '#000'
    context.stroke()
    context.lineWidth = 2
    context.strokeStyle = '#e0e0e0'
    context.stroke()
    const radius = Math.max(2.5, Math.hypot(lattice.right.x, lattice.right.y) * 0.17)
    this.painted.forEach((sample, i) => {
      const p = latticePoint(lattice, (i % 3) - 1, Math.floor(i / 3) - 1)
      context.beginPath()
      context.arc(p.x, p.y, radius, 0, Math.PI * 2)
      context.fillStyle = STICKER_COLORS[guess(sample.lab, known)]!
      context.fill()
      context.lineWidth = 1.5
      context.strokeStyle = '#000'
      context.stroke()
    })
  }
}
