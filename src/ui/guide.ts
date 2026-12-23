import type { Face } from '../cube/geometry'
import { FACE_TURNS, ROTATIONS, applyMove, formatMove, type Move, type Turns } from '../cube/moves'
import { isSolved } from '../cube/state'
import type { ColorNames } from '../cube/validate'
import { describeMove, describeRotation } from '../guide/describe'
import { STAGES, type GuidedMove } from '../guide/lesson'
import { centersAt, isRotation, physicalTurns, progressAt } from '../guide/plan'
import { STICKER_COLORS } from '../render3d/model'
import { LiveReader } from '../scan/reader'
import { applyVerdict, cameraCenter, plan } from '../track/follow'
import { Tracker, faceToShow, type Situation, type Verdict } from '../track/tracker'
import type { ByFace } from '../vision/classify'
import type { Lab } from '../vision/color'
import { rectify } from '../vision/detect'
import { SteadyFinder } from '../vision/steady'
import { readFace, type Pixels } from '../vision/sample'
import type { App } from './app'
import { capitalize, element, hintOverflow, setSignal, setText, type Tone } from './dom'
import type { FrameClient, Viewfinder } from './viewfinder'

/** Sem ver o cubo por este tempo, o aviso vira uma dica. */
const HINT_AFTER = 8000
/** Avisos de acerto e de correção ficam na tela por este tempo. */
const NOTE_FOR = 2500
const MISTAKE_NOTE_FOR = 9000

export class GuideScreen implements FrameClient {
  private failure = ''
  private request = 0
  private names: ColorNames | null = null
  private references: ByFace<Lab> | null = null
  /** Existe enquanto a câmera confere os giros. */
  private tracker: Tracker | null = null
  private readonly reader = new LiveReader()
  private readonly finder = new SteadyFinder()
  private seenAt = 0
  private since = 0
  private verdict: Verdict = { kind: 'same' }
  private note = { text: '', until: 0, wrong: false }
  private readonly instruction = element('instruction')
  private readonly count = element('count')
  private readonly hold = element('hold')
  private readonly lesson = element('lesson')
  private readonly lessonText = element('lesson-text')
  private readonly stageName = element('stage-name')
  private readonly progress = element('progress')
  private readonly grip = element('grip')
  private readonly gripLabel = element('grip-label')
  private readonly gripColors = element('grip-colors')
  private readonly sequence = element('sequence')
  private readonly ribbonLabel = element('ribbon-label')
  private readonly signal = element('signal')
  private readonly ribbon = element('ribbon')
  private readonly hintRibbon = hintOverflow(this.ribbon)
  private readonly previous = element<HTMLButtonElement>('previous')
  private readonly replay = element<HTMLButtonElement>('replay')
  private readonly next = element<HTMLButtonElement>('next')
  private readonly status = element('track-status')
  private readonly track = element<HTMLInputElement>('track')

  constructor(private readonly app: App, private readonly viewfinder: Viewfinder) {
    const { player } = app
    this.next.addEventListener('click', () => this.step('next'))
    this.previous.addEventListener('click', () => this.step('previous'))
    this.track.addEventListener('change', () => {
      if (this.track.checked) this.startTracking()
      else { this.stopTracking(); this.replan() }
    })
    this.replay.addEventListener('click', () => player.replay())
    document.addEventListener('keydown', (event) => this.onKey(event))
    for (const turns of [1, 3, 2] satisfies Turns[])
      for (const base of [...FACE_TURNS, ...ROTATIONS]) {
        const move = { base, turns }
        const button = document.createElement('button')
        button.textContent = formatMove(move)
        button.setAttribute('aria-label', describeMove(move))
        button.addEventListener('click', () => {
          player.turn(move)
          void this.solve()
        })
        element('turns').append(button)
      }
  }

  /** Setas do teclado, para avançar sem procurar o mouse com o cubo na mão. */
  private onKey(event: KeyboardEvent) {
    const { app } = this
    if (app.screen !== 'guide' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.target instanceof HTMLElement && event.target.closest('input, select')) return
    const action = {
      ArrowRight: () => this.step('next'), ArrowLeft: () => this.step('previous'), ArrowDown: () => app.player.replay(),
    }[event.key]
    if (!action) return
    event.preventDefault()
    // Segurar a tecla não deve pular vários movimentos.
    if (!event.repeat) action()
  }

  /** Avanço manual: sempre vale, mesmo que a câmera ainda não tenha visto o giro. */
  private step(direction: 'next' | 'previous') {
    this.tracker?.manual(this.app.player.state)
    this.note.until = 0
    this.app.player[direction]()
  }

  /**
   * Guia a solução do estado dado, já na posição em que o cubo está sendo
   * segurado. Sem `references` não há cubo real para a câmera conferir.
   */
  open(state: string, names: ColorNames, references: ByFace<Lab> | null) {
    this.names = names
    this.references = references
    this.note.until = 0
    element('simulation').hidden = references !== null
    element('track-choice').hidden = references === null
    this.app.show('guide')
    this.app.player.load(state)
    if (references && this.track.checked) this.startTracking()
    void this.solve()
  }

  /** Recalcula, com o outro método, a partir de como o cubo está agora. */
  changeMethod() {
    this.note.until = 0
    this.app.player.setSteps([])
    void this.solve()
  }

  /** Solta a câmera sem desligá-la, para a próxima tela poder continuar com ela. */
  close() {
    this.request++
    this.tracker = null
    delete document.body.dataset.tracking
    if (this.viewfinder.client === this) this.viewfinder.client = null
  }

  private startTracking() {
    this.tracker = new Tracker(this.references!)
    this.reader.reset()
    this.finder.reset()
    this.seenAt = 0
    this.verdict = { kind: 'same' }
    document.body.dataset.tracking = ''
    this.viewfinder.client = this
    if (this.viewfinder.camera.active) this.changed()
    else void this.viewfinder.start()
  }

  private stopTracking() {
    this.close()
    this.viewfinder.stop()
    this.renderStatus()
  }

  /** A câmera ligou, caiu ou mudou de lado: os passos dependem do que ela enxerga. */
  changed() {
    this.since = performance.now()
    this.reader.reset()
    this.finder.reset()
    if (this.viewfinder.camera.active) this.replan()
    this.render()
  }

  private get situation(): Situation {
    const { state, steps, index } = this.app.player
    return { state, steps: steps.slice(index), cameraFacesUser: this.app.cameraFacesUser }
  }

  /** De que lado a câmera confere os giros, ou nulo sem câmera. */
  private get watching() {
    return this.tracker && this.viewfinder.camera.active ? this.app.cameraFacesUser : null
  }

  /** A pessoa se guia pelo vídeo, que mostra o lado do cubo oposto ao dela. */
  get mirrored() {
    return this.app.screen === 'guide' && this.watching === true
  }

  /** Reescreve os passos que faltam, sem mexer nos que já foram feitos. */
  private replan() {
    const { player } = this.app
    const { state, steps } = this.situation
    if (steps.length > 0) player.follow([], plan(state, physicalTurns(state, steps), this.watching))
  }

  frame(pixels: Pixels, now: number) {
    const { viewfinder, tracker } = this
    const started = performance.now()
    const { detection, outline } = this.finder.update(pixels, now)
    const reading = detection && readFace(rectify(pixels, detection.lattice))
    viewfinder.live = { reading, detection, milliseconds: performance.now() - started }
    viewfinder.draw(pixels, outline, reading?.samples ?? [], (tracker?.references ?? this.references)!)
    const { current } = this.app.player
    if (outline && current && isRotation(current))
      viewfinder.drawRotation(current, outline, this.app.cameraFacesUser)
    if (detection) this.seenAt = now
    const samples = this.reader.update(reading, now)
    if (samples && tracker && this.app.player.current) {
      const { situation } = this
      this.verdict = tracker.observe(samples, situation, now)
      if (this.verdict.kind === 'follow') this.follow(this.verdict, situation, now)
    }
    this.renderStatus()
  }

  private follow(verdict: Extract<Verdict, { kind: 'follow' }>, { state, steps, cameraFacesUser }: Situation, now: number) {
    const wrong = verdict.mistake ? verdict.turns[0]! : null
    const text = wrong ? this.mistakeText(wrong, physicalTurns(state, steps)[0]!) : verdict.turns.length > 0 ? 'Giro conferido.' : ''
    // Um acerto logo depois não apaga a explicação de um erro.
    if (text && (wrong || now > this.note.until)) this.note = { text, wrong: wrong !== null, until: now + (wrong ? MISTAKE_NOTE_FOR : NOTE_FOR) }
    this.since = now
    this.verdict = { kind: 'same' }
    applyVerdict(this.app.player, verdict, cameraFacesUser)
  }

  private mistakeText(made: Move, asked: Move) {
    const face = (move: Move) => `de centro ${this.names![move.base as keyof ColorNames]}`
    const what = made.base !== asked.base ? `Girou a face ${face(made)}, e não a ${face(asked)}.`
      : asked.turns === 2 ? 'O giro parou na metade.'
        : made.turns === 2 ? 'O giro passou do ponto: foi meia-volta.'
          : 'O giro foi para o lado contrário.'
    return `${what} Já ajustei os próximos passos.`
  }

  private renderStatus() {
    setSignal(this.signal, this.status, this.signalNow(performance.now()))
  }

  private signalNow(now: number): [string, Tone] {
    const { tracker, viewfinder, names } = this
    if (!tracker || !names) return ['', 'busy']
    if (!viewfinder.camera.active)
      return viewfinder.failure ? [`${viewfinder.failure} Você pode avançar pelos botões.`, 'alert'] : ['Ligando a câmera…', 'busy']
    const { current } = this.app.player
    if (!current) return ['', 'busy']
    const face = faceToShow(this.situation)
    // Um acerto não esconde o aviso de que o próximo giro é invisível; um erro, sim.
    if (now < this.note.until && (this.note.wrong || !face)) return [this.note.text, this.note.wrong ? 'alert' : 'ok']
    const { verdict } = this
    if (verdict.kind === 'ask') return [`Para tirar uma dúvida, mostre o centro ${names[verdict.face]} para a câmera.`, 'alert']
    if (verdict.kind === 'lost') return ['Não reconheci esse cubo. Mostre outra face com calma. Se continuar assim, escaneie de novo.', 'alert']
    if (verdict.kind === 'behind') return ['A câmera ainda vê o cubo como estava antes. Faça o movimento no cubo ou use os botões.', 'alert']
    if (now - Math.max(this.seenAt, this.since) > HINT_AFTER)
      return ['Não estou vendo o cubo. Mostre uma face de frente para a câmera, sem cobrir com os dedos.', 'alert']
    // Não é preciso parar: o giro seguinte mostra que os dois foram feitos.
    const { steps, index } = this.app.player
    const next = steps[index + 1]
    if (face && next && !isRotation(next)) {
      const text = describeMove(next)
      return [`A câmera não vê este giro. Faça-o e emende o próximo${next.formula ? `, ${formatMove(next)}` : ''}: ${text[0]!.toLowerCase()}${text.slice(1)}.`, 'alert']
    }
    if (face) return [`Faça o giro primeiro: daqui a câmera não o vê. Depois dele, mostre o centro ${names[face]} ou toque em Avançar.`, 'alert']
    return [isRotation(current) ? 'Siga a seta no vídeo. Avanço sozinho quando você virar.' : 'Gire e segure parado um instante, sem cobrir a face virada para a câmera.', 'busy']
  }

  private async solve() {
    const id = ++this.request
    this.failure = ''
    try {
      const moves = await this.app.solver.solve(this.app.player.state, this.app.method)
      if (id === this.request && this.app.screen === 'guide') {
        const { player } = this.app
        player.setSteps(plan(player.state, moves, this.watching))
      }
    } catch (error) {
      if (id !== this.request) return
      this.failure = error instanceof Error ? error.message : String(error)
      this.render()
    }
  }

  /** Mostra com adesivos coloridos o que fica de frente, em cima e o que gira. */
  private renderGrip(state: string, move: Move | null) {
    const { names } = this
    this.grip.hidden = !names || !move
    if (!names || !move) return ''
    const { front, up, turning } = centersAt(state, move)
    const watching = this.watching
    const rows: [string, Face][] = turning ? [['Gira', turning], ['De frente', front], ['Em cima', up]]
      : watching === null ? [['De frente', front], ['Em cima', up]]
        : [['Para a câmera', cameraCenter(applyMove(state, move), watching)], ['Em cima', up]]
    setText(this.gripLabel, turning ? 'Como segurar, pela cor do centro' : 'Vire até o cubo ficar assim, pela cor do centro')
    const key = rows.flat().join()
    if (this.gripColors.dataset.key !== key) {
      this.gripColors.dataset.key = key
      this.gripColors.replaceChildren(...rows.map(([label, face]) => {
        const row = document.createElement('div')
        const [term, value] = [document.createElement('dt'), document.createElement('dd')]
        row.style.setProperty('--sticker', STICKER_COLORS[face]!)
        term.textContent = label
        value.textContent = capitalize(names[face])
        row.append(term, value)
        return row
      }))
    }
    return !turning && watching !== null ? `Vire o cubo inteiro, sem girar nenhuma camada. ${describeRotation(move, watching)}` : ''
  }

  /** Uma parte da barra para cada etapa; no método rápido, uma só. */
  private renderProgress(steps: readonly GuidedMove[], index: number) {
    const stage = (steps[index] ?? steps.at(-1))?.lesson?.stage
    const parts = stage === undefined ? 1 : STAGES.length
    while (this.progress.childElementCount < parts) this.progress.append(document.createElement('i'))
    while (this.progress.childElementCount > parts) this.progress.lastElementChild!.remove()
    ;[...this.progress.children].forEach((part, i) => {
      const own = steps.map((step, at) => ({ step, at })).filter(({ step }) => stage === undefined || step.lesson?.stage === i)
      const done = own.filter(({ at }) => at < index).length
      const fill = stage !== undefined && i !== stage ? (i < stage ? 1 : 0) : own.length ? done / own.length : 0
      ;(part as HTMLElement).style.setProperty('--fill', String(fill))
    })
  }

  private title(state: string, move: Move) {
    if (!isRotation(move) || this.watching === null || !this.names) return describeMove(move)
    return `Mostre o centro ${this.names[cameraCenter(applyMove(state, move), this.watching)]} para a câmera`
  }

  render() {
    this.renderStatus()
    const { steps, index, current, state } = this.app.player
    const done = !current && isSolved(state)
    const { turn, total } = progressAt(steps, index)
    setText(this.instruction, this.failure || (current ? this.title(state, current) : done ? (total ? 'Cubo resolvido' : 'O cubo já está resolvido') : 'Calculando a solução'))
    const lesson = current?.lesson
    document.body.toggleAttribute('data-lesson', lesson !== undefined)
    this.lesson.hidden = !lesson
    setText(this.lessonText, lesson?.text ?? '')
    setText(this.stageName, lesson ? `Etapa ${lesson.stage + 1} de ${STAGES.length}: ${STAGES[lesson.stage]}` : current ? 'Solução' : '')
    setText(this.count, current ? `${isRotation(current) ? 'Antes do movimento' : 'Movimento'} ${turn} de ${total}` : done && total ? `${total} movimentos` : '')
    this.renderProgress(steps, index)
    const tip = this.renderGrip(state, current ?? null)
    setText(this.hold, current ? tip
      : done && total && this.references ? 'Se o seu cubo não ficou assim, algum movimento saiu diferente. Escaneie de novo para continuar de onde ele está.' : '')
    this.hold.hidden = this.hold.textContent === ''
    this.sequence.hidden = !current
    setText(this.ribbonLabel, current?.formula ? 'Fórmula' : lesson ? 'Giros desta parte' : 'Todos os giros')
    this.previous.disabled = index === 0
    this.replay.disabled = !current
    this.next.disabled = !current

    // Por camadas são mais de cem giros: mostra só os da lição atual.
    let first = 0
    let last = steps.length
    const group = (current ?? steps.at(-1))?.lesson
    if (group) {
      for (first = index; steps[first - 1]?.lesson === group;) first--
      for (last = index; steps[last]?.lesson === group;) last++
    }
    const shown = steps.slice(first, last)
    // Os passos que faltam podem mudar no meio do caminho.
    if (shown.length !== this.ribbon.childElementCount || shown.some((move, i) => this.ribbon.children[i]!.textContent !== formatMove(move)))
      this.ribbon.replaceChildren(...shown.map((move) => {
        const item = document.createElement('li')
        item.textContent = formatMove(move)
        return item
      }))
    ;[...this.ribbon.children].forEach((item, i) => {
      item.classList.toggle('rotation', isRotation(shown[i]!))
      item.classList.toggle('formula', shown[i]!.formula === true)
      item.classList.toggle('done', first + i < index)
      if (first + i === index) item.setAttribute('aria-current', 'step')
      else item.removeAttribute('aria-current')
    })
    const currentItem = this.ribbon.children[index - first] as HTMLElement | undefined
    if (currentItem) this.ribbon.scrollTo({ left: currentItem.offsetLeft - this.ribbon.offsetLeft - (this.ribbon.clientWidth - currentItem.offsetWidth) / 2 })
    this.hintRibbon()
  }
}
