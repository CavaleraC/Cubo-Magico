import { FACES, type Face } from '../cube/geometry'
import { validate } from '../cube/validate'
import { STICKER_COLORS } from '../render3d/model'
import { viewState, type Holding } from '../scan/orientation'
import { LiveReader } from '../scan/reader'
import { rectify, type Lattice } from '../vision/detect'
import { SteadyFinder } from '../vision/steady'
import { readFace, type Pixels, type Sample } from '../vision/sample'
import { isSkin } from '../vision/classify'
import type { App } from './app'
import { capitalize, element, joinWords, setSignal, setText, type Tone } from './dom'
import type { FrameClient, Viewfinder } from './viewfinder'

/** Sem achar o cubo por este tempo, o aviso vira uma dica. */
const HINT_AFTER = 6000
/** Lado da grade fixa em relação à menor dimensão da imagem. */
const FIXED_GRID = 0.62

export class ScanScreen implements FrameClient {
  private readonly reader = new LiveReader()
  private readonly finder = new SteadyFinder()
  private lastFound = 0
  private lastRead: { face: Face; at: number } | null = null
  /** Reescaneando uma face: só termina depois que ela for relida. */
  private awaited: Face | null = null
  private pixels: Pixels | null = null

  private readonly instruction = element('scan-instruction')
  private readonly detail = element('scan-detail')
  private readonly count = element('scan-count')
  private readonly status = element('scan-status')
  private readonly signal = element('scan-signal')
  private readonly faces = element('scan-faces')
  private readonly captureButton = element<HTMLButtonElement>('scan-capture')
  private readonly reviewButton = element<HTMLButtonElement>('scan-review')
  private readonly fixed = element<HTMLInputElement>('scan-fixed')

  constructor(private readonly app: App, private readonly viewfinder: Viewfinder, private readonly onComplete: () => void, onRestart: () => void) {
    for (const face of FACES) {
      const item = document.createElement('li')
      item.style.setProperty('--sticker', STICKER_COLORS[face]!)
      item.dataset.face = face
      this.faces.append(item)
    }
    this.captureButton.addEventListener('click', () => this.captureNow())
    this.reviewButton.addEventListener('click', () => this.finish())
    element('scan-restart').addEventListener('click', onRestart)
    this.fixed.addEventListener('change', () => { this.reader.reset(); this.render() })
  }

  /** Abre a leitura e continua de onde parou. Com `face`, espera que ela seja relida. */
  open(face: Face | null = null) {
    this.awaited = face
    this.lastRead = null
    this.reader.reset()
    this.finder.reset()
    this.lastFound = performance.now()
    this.viewfinder.client = this
    this.app.show('scan')
    this.showCube(this.app.session.cameraHolding)
    this.changed()
    if (face) void this.viewfinder.start()
  }

  /** O cubo 3D espelha junto com o vídeo, para os dois virarem para o mesmo lado. */
  changed() {
    this.app.setMirrored(this.app.cameraFacesUser)
    // Outra câmera vê o cubo em outro lugar da imagem e com outras cores.
    this.reader.reset()
    this.finder.reset()
    if (this.viewfinder.camera.active) this.lastFound = performance.now()
    else setSignal(this.signal, this.status, ['', 'busy'])
    this.render()
  }

  close() {
    this.viewfinder.client = null
    this.viewfinder.stop()
    this.app.setMirrored(false)
  }

  private showCube(holding: Holding) {
    this.app.player.load(viewState(this.app.session.state, holding))
  }

  frame(pixels: Pixels, now: number) {
    const { viewfinder } = this
    const { session } = this.app
    this.pixels = pixels

    if (this.fixed.checked) {
      const lattice = fixedLattice(pixels)
      const reading = readFace(rectify(pixels, lattice))
      viewfinder.live = { reading, detection: null, milliseconds: performance.now() - now }
      viewfinder.draw(pixels, lattice, reading.samples, session.paletteFor(reading.samples))
      setSignal(this.signal, this.status, ['Encaixe a face na grade e toque em Capturar.', 'busy'])
      return
    }

    const { detection, outline } = this.finder.update(pixels, now)
    const reading = detection && readFace(rectify(pixels, detection.lattice))
    viewfinder.live = { reading, detection, milliseconds: performance.now() - now }
    viewfinder.draw(pixels, outline, reading?.samples ?? [], session.paletteFor(reading?.samples ?? []))
    if (detection) this.lastFound = now
    const covered = reading !== null && isSkin(reading.samples[4]!.lab)
    const samples = this.reader.update(covered ? null : reading, now)
    if (samples) this.accept(samples, now)
    if (this.app.screen === 'scan') this.showStatus(outline !== null, covered, now)
  }

  private accept(samples: readonly Sample[], now: number) {
    const { session, player } = this.app
    const { face, before, rotation } = session.observe(samples)
    this.lastRead = { face, at: now }
    if (this.awaited === face) this.awaited = null
    if (session.finished && !this.awaited) return this.finish()

    // O modelo acompanha a mão: vira para a face que acabou de aparecer.
    if (before && rotation) {
      this.showCube(before)
      player.turn(rotation)
    } else if (!player.repaint(viewState(session.state, session.cameraHolding))) return
    this.render()
  }

  private captureNow() {
    if (!this.pixels) return
    this.accept(readFace(rectify(this.pixels, fixedLattice(this.pixels))).samples, performance.now())
  }

  private finish() {
    this.close()
    this.onComplete()
  }

  private showStatus(found: boolean, covered: boolean, now: number) {
    const names = this.app.session.colorNames
    const recent = this.lastRead && now - this.lastRead.at < 1200 ? this.lastRead.face : null
    const undecided = (recent === 'R' || recent === 'L') && this.app.session.warmUndecided
    const signal: [string, Tone] = undecided ? ['Face lida. Se o centro é vermelho ou laranja, as próximas dizem.', 'ok']
      : recent ? [`Face de centro ${names[recent]} lida.`, 'ok']
      : covered ? ['Tire o dedo do centro da face.', 'alert']
        : found ? ['Cubo encontrado, lendo.', 'ok']
          : now - this.lastFound > HINT_AFTER
            ? ['Ainda não achei o cubo. Deixe a face de frente, mais reta, e tire os dedos de cima dos adesivos.', 'alert']
            : ['Procurando o cubo.', 'busy']
    setSignal(this.signal, this.status, signal)
  }

  private render() {
    const { session } = this.app
    const names = session.colorNames
    const { missing, pending, count } = session
    const [title, detail] = this.texts()
    setText(this.instruction, title)
    setText(this.detail, detail)
    setText(this.count, `${count} de 6 faces lidas`)
    for (const item of this.faces.children as HTMLCollectionOf<HTMLElement>) {
      const face = item.dataset.face as Face
      const read = !missing.includes(face)
      const undecided = session.warmUndecided && (face === 'R' || face === 'L')
      item.classList.toggle('read', read && !undecided)
      item.classList.toggle('undecided', undecided)
      item.setAttribute('aria-label', `${capitalize(names[face])}: ${undecided ? 'em dúvida' : read ? 'lida' : 'falta ler'}`)
    }
    this.captureButton.hidden = !this.fixed.checked
    this.captureButton.disabled = !this.viewfinder.camera.active
    this.reviewButton.hidden = !session.complete
    this.reviewButton.classList.toggle('primary', pending === null)
  }

  private texts(): [string, string] {
    const { session } = this.app
    const names = session.colorNames
    const { missing, pending } = session
    if (this.awaited) return [`Mostre a face de centro ${names[this.awaited]}`, 'Ela será lida de novo e substituirá a leitura anterior.']
    if (session.count === 0)
      return ['Mostre o cubo para a câmera', 'Comece por qualquer face. Segure pelas bordas, sem cobrir os adesivos.']
    if (!session.complete) {
      const warm = session.warmUndecided
      const left = joinWords([...missing.filter((f) => !warm || (f !== 'R' && f !== 'L')).map((f) => names[f]), ...(warm ? [`${names.R} ou ${names.L}`] : [])])
      return ['Vire e mostre outra face', missing.length === 1 ? `Falta só a de centro ${left}.` : `Faltam as de centro ${left}, em qualquer ordem.`]
    }
    if (session.possible && pending)
      return [`Mostre o centro ${names[pending.face]} com o ${names[pending.up]} em cima`, 'Seu cubo está pouco embaralhado e cabe em mais de uma posição. Isso tira a dúvida.']
    return ['Mostre as faces de novo', this.conflict()]
  }

  /** Aponta as faces suspeitas quando as seis leituras não formam um cubo. */
  private conflict() {
    const { session } = this.app
    const result = validate(session.state, session.colorNames)
    if (result.valid) return ''
    const faces = new Set(result.suggestions.flatMap((s) =>
      s.kind === 'conferir-adesivos' ? s.stickers.map((i) => FACES[Math.floor(i / 9)]!) : 'faces' in s ? s.faces : []))
    const where = faces.size > 0 && faces.size < 5 ? ` Comece pelas de centro ${joinWords([...faces].map((f) => session.colorNames[f]))}.` : ''
    return `Alguma cor foi lida errada e as peças não se encaixam.${where} Cada face é corrigida assim que aparece.`
  }

}

function fixedLattice({ width, height }: Pixels): Lattice {
  const cell = (Math.min(width, height) * FIXED_GRID) / 3
  return { center: { x: width / 2, y: height / 2 }, right: { x: cell, y: 0 }, down: { x: 0, y: cell } }
}

