import type { Face, Vec3 } from '../cube/geometry'
import { FACE_TURNS, ROTATIONS, applyMove, applyMoves, formatMove, invertMove, type Move, type Turns } from '../cube/moves'
import { isSolved } from '../cube/state'
import type { ColorNames } from '../cube/validate'
import { describeMove, describeRotation } from '../guide/describe'
import { RIGHT_VIEW, describePlace, markedStickers, slotStickers, viewFor } from '../guide/focus'
import { STAGES, type GuidedMove, type Lesson } from '../guide/lesson'
import { PracticeLog, hiddenRun, isHidden, lessonRun, type Outcome } from '../guide/practice'
import { centersAt, faceTurns, isRotation, physicalTurns, progressAt } from '../guide/plan'
import { STICKER_COLORS } from '../render3d/model'
import { LiveReader } from '../scan/reader'
import { viewState } from '../scan/orientation'
import type { ScanSession } from '../scan/session'
import { applyVerdict, cameraCenter, plan } from '../track/follow'
import { Reread } from '../track/reread'
import { Tracker, canonical, faceToFinish, faceToShow, type Situation, type Verdict } from '../track/tracker'
import { isSkin, type ByFace } from '../vision/classify'
import type { Lab } from '../vision/color'
import { rectify } from '../vision/detect'
import { SteadyFinder } from '../vision/steady'
import { readFace, type Pixels, type Sample } from '../vision/sample'
import type { App } from './app'
import { capitalize, element, hintOverflow, joinWords, setSignal, setText, type Tone } from './dom'
import type { FrameClient, Viewfinder } from './viewfinder'

/** Sem ver o cubo por este tempo, o aviso vira uma dica. */
const HINT_AFTER = 8000
/** Avisos de acerto e de correção ficam na tela por este tempo. */
const NOTE_FOR = 2500
const MISTAKE_NOTE_FOR = 9000
/** Com a câmera, as mãos estão ocupadas: o guia segue sozinho depois deste tempo para achar a peça. */
const FIND_FOR = 6000
/** A abertura de uma etapa tem mais para ler. */
const OPENING_FOR = 9000

type Phase = 'find' | 'place' | 'formula'
const PHASES: readonly (readonly [Phase, string])[] = [['find', 'Encontre'], ['place', 'Posicione'], ['formula', 'Faça a fórmula']]

export class GuideScreen implements FrameClient {
  private failure = ''
  private request = 0
  private names: ColorNames | null = null
  private references: ByFace<Lab> | null = null
  /** Existe enquanto a câmera confere os giros. */
  private tracker: Tracker | null = null
  private readonly reader = new LiveReader()
  private readonly finder = new SteadyFinder()
  private readonly reread = new Reread()
  /** Onde o guia estava antes de começar a reler o cubo. */
  private resume: { state: string; steps: readonly GuidedMove[] } | null = null
  /** A pessoa está procurando a peça da lição; o primeiro giro ainda não é mostrado. */
  finding = false
  /** A abertura da etapa está na tela. Depois dela vem a busca. */
  private opening = false
  /** Quando a busca começou, para seguir sozinho. Nulo se foi a pessoa quem pediu para rever. */
  private findingSince: number | null = null
  private shownLesson: Lesson | undefined
  /** Última etapa vista: a abertura seguinte começa por dizer que ela acabou. */
  private shownStage: number | null = null
  /** Como cada fórmula saiu, para o resumo do fim. */
  private log = new PracticeLog()
  /** O giro que a pessoa pediu para ver: vale até ele ser feito. */
  private hinted: { lesson: Lesson; left: number } | null = null
  /** De memória, a lição de que a pessoa pediu a explicação. */
  private told: Lesson | null = null
  /** O último avanço por "Já fiz". */
  private jump: { from: number; to: number } | null = null
  /** Lições em que uma fórmula saiu errada: o resto delas é mostrado. */
  private readonly corrected = new Set<Lesson>()
  /** Por onde o cubo passaria se a fórmula perdida de vista estivesse certa. */
  private missed: { lesson: Lesson; path: string[] } | null = null
  /** O que está destacado no modelo, para só mexer nele quando muda. */
  private focus = ''
  private seenAt = 0
  private since = 0
  private verdict: Verdict = { kind: 'same' }
  private note = { text: '', until: 0, wrong: false }
  private readonly instruction = element('instruction')
  private readonly count = element('count')
  private readonly hold = element('hold')
  private readonly lesson = element('lesson')
  private readonly lessonText = element('lesson-text')
  private readonly lessonGoal = element('lesson-goal')
  private readonly phases = element('phases')
  private readonly why = element<HTMLDetailsElement>('why')
  private readonly whyText = element('why-text')
  private readonly basics = element('open-basics')
  private readonly helps = element('helps')
  private readonly summary = element('summary')
  private readonly stageName = element('stage-name')
  private readonly progress = element('progress')
  private readonly grip = element('grip')
  private readonly gripLabel = element('grip-label')
  private readonly gripColors = element('grip-colors')
  private readonly sequence = element('sequence')
  private readonly ribbonLabel = element('ribbon-label')
  private readonly written = element('written')
  private readonly signal = element('signal')
  private readonly ribbon = element('ribbon')
  private readonly hintRibbon = hintOverflow(this.ribbon)
  private readonly previous = element<HTMLButtonElement>('previous')
  private readonly replay = element<HTMLButtonElement>('replay')
  private readonly next = element<HTMLButtonElement>('next')
  private readonly replayText = element('replay-text')
  private readonly nextText = element('next-text')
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
    this.replay.addEventListener('click', () => this.again())
    for (const [phase, label] of PHASES) {
      const item = document.createElement('li')
      item.dataset.phase = phase
      if (phase === 'find') {
        const button = document.createElement('button')
        button.textContent = label
        button.addEventListener('click', () => this.search(null))
        item.append(button)
      } else item.textContent = label
      this.phases.append(item)
    }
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
      ArrowRight: () => this.step('next'), ArrowLeft: () => this.step('previous'), ArrowDown: () => this.again(),
    }[event.key]
    if (!action) return
    event.preventDefault()
    // Segurar a tecla não deve pular vários movimentos.
    if (!event.repeat) action()
  }

  /** Avanço manual: sempre vale, mesmo que a câmera ainda não tenha visto o giro. */
  private step(direction: 'next' | 'previous') {
    if (direction === 'next' && this.waiting) { this.found(); return }
    if (direction === 'next' && this.hidden) { this.madeAlone(); return }
    this.finding = this.opening = false
    // Ao voltar, a pessoa já conhece a lição.
    const { steps, index } = this.app.player
    if (direction === 'previous') this.shownLesson = steps[index - 1]?.lesson ?? this.shownLesson
    this.tracker?.manual(this.app.player.state)
    this.note.until = 0
    const { jump } = this
    this.jump = null
    // Um "Já fiz" por engano volta inteiro, para a fórmula continuar escondida.
    if (direction === 'previous' && jump?.to === index) for (let i = jump.from; i < jump.to; i++) this.app.player.previous()
    else this.app.player[direction]()
  }

  private again() {
    if (this.hidden) { this.hint(); return }
    while (this.waiting) this.found()
    if (!this.hidden) this.app.player.replay()
  }

  /** A pessoa diz que fez a parte escondida: a tela a alcança de uma vez. */
  private madeAlone() {
    const { player } = this.app
    const steps = player.steps.slice(player.index)
    const run = hiddenRun(steps, this.app.help)
    this.tracker?.manual(player.state)
    this.note.until = 0
    this.jump = { from: player.index, to: player.index + run }
    player.follow(steps.slice(0, run), steps.slice(run))
  }

  /** Uma ajuda por vez: de memória, primeiro a explicação; depois, só o próximo giro. */
  private hint() {
    const lesson = this.app.player.current!.lesson!
    this.log.mark(lesson, 'dica')
    if (this.app.help === 'memoria' && this.told !== lesson) this.told = lesson
    else this.hinted = { lesson, left: this.turnsLeft }
    this.render()
    this.app.player.present()
  }

  /** Quantos giros faltam na lição: diz se a dica ainda é a deste giro, mesmo que o cubo vire. */
  private get turnsLeft() {
    const { steps, index, current } = this.app.player
    return steps.slice(index).filter((step) => step.lesson === current?.lesson && !isRotation(step)).length
  }

  /** O próximo giro fica por conta da pessoa: a tela não o mostra. */
  private get hidden() {
    const { current } = this.app.player
    const lesson = current?.lesson
    if (!lesson || this.waiting || this.reread.session || this.corrected.has(lesson) || !isHidden(current, this.app.help)) return false
    return this.hinted?.lesson !== lesson || this.hinted.left !== this.turnsLeft
  }

  /** Sem seta nem demonstração. */
  get quiet() {
    return this.waiting || this.hidden
  }

  /** De memória, as lições com fórmula não têm busca nem momentos: achar a peça faz parte. */
  private byHeart(lesson: Lesson | undefined) {
    return this.app.help === 'memoria' && lesson?.visual?.formula !== undefined && !this.corrected.has(lesson)
  }

  /** Muda quanto o guia mostra, sem sair do ponto em que ele está. */
  changeHelp() {
    this.hinted = null
    this.told = null
    // Só no modo guiado o cubo vira no meio das fórmulas.
    this.replan()
    if (this.byHeart(this.app.player.current?.lesson)) this.finding = false
    // Quem mexe na escolha ainda está lendo a abertura.
    this.findingSince = performance.now()
    this.render()
    this.app.player.present()
  }

  /** Mostra a peça da lição, por onde ela estiver, e espera a pessoa achá-la. */
  private search(since: number | null) {
    this.finding = true
    this.opening = false
    this.findingSince = since
    this.app.player.present()
    this.render()
  }

  /** Passa da abertura para a busca, e da busca para o primeiro giro. */
  private found() {
    if (this.opening) {
      this.opening = false
      this.shownStage = this.shownLesson!.stage
      this.findingSince = performance.now()
    } else this.finding = false
    this.render()
    this.app.player.present()
  }

  /** A pessoa abriu uma explicação: o guia espera por ela. */
  private get reading() {
    return this.why.open || document.querySelector('dialog[open]') !== null
  }

  /** O primeiro giro da lição ainda não é mostrado. */
  get waiting() {
    return this.opening || this.finding
  }

  /** Uma lição que começa agora abre pela busca; a primeira de uma etapa, pela abertura da etapa. */
  private meetLesson() {
    const { steps, index, current } = this.app.player
    const lesson = current?.lesson
    if (lesson === this.shownLesson) return
    // Quem já girou, ou pulou, também passou pela abertura anterior.
    if (this.shownLesson) this.shownStage = this.shownLesson.stage
    if (this.shownLesson && steps[index - 1]?.lesson === this.shownLesson) this.log.finish(this.shownLesson)
    this.shownLesson = lesson
    if (lesson) this.log.meet(lesson, steps, this.stages[lesson.stage]!.name)
    const starts = lesson !== undefined && steps[index - 1]?.lesson !== lesson
    this.finding = starts && lesson.visual !== undefined && !this.byHeart(lesson)
    this.opening = starts && steps[index - 1]?.lesson?.stage !== lesson.stage && this.shownStage !== lesson.stage
    this.findingSince = performance.now()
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
    this.shownStage = null
    this.log = new PracticeLog()
    this.missed = this.jump = null
    this.app.show('guide')
    this.app.player.load(state)
    if (references && this.track.checked) this.startTracking()
    void this.solve()
  }

  /** Recalcula, com o outro método, a partir de como o cubo está agora. */
  changeMethod() {
    // Sem a lição, a abertura dela não pode continuar na tela.
    this.finding = this.opening = false
    this.shownLesson = undefined
    this.shownStage = null
    this.note.until = 0
    this.app.player.setSteps([])
    void this.solve()
  }

  /** Solta a câmera sem desligá-la, para a próxima tela poder continuar com ela. */
  close() {
    this.request++
    this.tracker = null
    this.finding = this.opening = false
    this.shownLesson = undefined
    this.reread.stop()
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
    // Sem a câmera não há como terminar a releitura: volta para onde estava.
    const resume = this.reread.session && this.resume
    this.close()
    if (resume) {
      this.app.player.load(resume.state)
      this.app.player.setSteps(resume.steps)
    }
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
    const left = steps.slice(index)
    const corrected = left[0]?.lesson && this.corrected.has(left[0].lesson)
    return { state, steps: left, cameraFacesUser: this.app.cameraFacesUser, run: corrected ? 0 : lessonRun(left, this.app.help) }
  }

  /** De que lado a câmera confere os giros, ou nulo sem câmera. */
  private get watching() {
    return this.tracker && this.viewfinder.camera.active ? this.app.cameraFacesUser : null
  }

  /** A pessoa se guia pelo vídeo, que mostra o lado do cubo oposto ao dela. */
  get mirrored() {
    return this.app.screen === 'guide' && this.watching === true
  }

  /** Quem decora a fórmula a faz inteira; quem segue giro a giro ganha mais se a câmera vir todos. */
  private get turning() {
    return this.app.help === 'guiado'
  }

  /** Reescreve os passos que faltam, sem mexer nos que já foram feitos. */
  private replan() {
    const { player } = this.app
    const { state, steps } = this.situation
    if (steps.length > 0) player.follow([], plan(state, physicalTurns(state, steps), this.watching, this.turning))
  }

  frame(pixels: Pixels, now: number) {
    const { viewfinder, tracker } = this
    const started = performance.now()
    const { detection, outline } = this.finder.update(pixels, now)
    const reading = detection && readFace(rectify(pixels, detection.lattice))
    viewfinder.live = { reading, detection, milliseconds: performance.now() - started }
    viewfinder.draw(pixels, outline, reading?.samples ?? [], (tracker?.references ?? this.references)!)
    const { current } = this.app.player
    if (this.waiting && this.findingSince !== null && !this.reading && now - this.findingSince > (this.opening ? OPENING_FOR : FIND_FOR)) this.found()
    if (outline && current && isRotation(current) && !this.quiet)
      viewfinder.drawRotation(current, outline, this.app.cameraFacesUser)
    if (detection) this.seenAt = now
    const samples = this.reader.update(reading, now)
    if (samples && this.reread.session) this.readAgain(this.reread.session, samples, now)
    else if (samples && tracker && this.app.player.current) {
      const { situation } = this
      this.verdict = tracker.observe(samples, situation, now)
      const lost = this.reread.notice(this.verdict, tracker.stranger, samples)
      if (this.verdict.kind === 'follow') this.follow(this.verdict, situation, now)
      if (lost) {
        this.request++
        const lesson = this.app.player.current.lesson
        if (lesson && situation.run)
          this.missed = { lesson, path: Array.from({ length: situation.run + 1 }, (_, n) => canonical(applyMoves(situation.state, situation.steps.slice(0, n)))) }
        this.resume = { state: situation.state, steps: this.app.player.steps.slice(this.app.player.index) }
        this.showReread(this.reread.session!)
      }
    }
    this.renderStatus()
  }

  /** O modelo mostra as faces conforme são lidas, do jeito que a pessoa segura o cubo. */
  private showReread(session: ScanSession) {
    this.app.player.load(viewState(session.state, session.userHolding(this.app.cameraFacesUser)))
  }

  /** Mais uma face relida. Com o cubo completo, refaz a solução a partir dele. */
  private readAgain(session: ScanSession, samples: readonly Sample[], now: number) {
    if (isSkin(samples[4]!.lab)) return
    session.observe(samples)
    if (session.finished) {
      this.reread.stop()
      this.references = session.references!
      this.tracker = new Tracker(this.references)
      this.verdict = { kind: 'same' }
      this.since = now
      this.note = { text: 'Cubo relido. Refiz os passos a partir de como ele está.', wrong: false, until: now + MISTAKE_NOTE_FOR }
      this.showReread(session)
      this.judge()
      void this.solve()
    } else this.showReread(session)
  }

  /** O cubo relido mostra se a fórmula saiu errada ou se só a câmera a perdeu de vista. */
  private judge() {
    if (!this.missed) return
    const { lesson, path } = this.missed
    this.missed = null
    const at = path.indexOf(canonical(this.app.player.state))
    if (at < 0) {
      this.log.mark(lesson, 'erro')
      this.note.text = 'A fórmula saiu diferente. Refiz os passos a partir de como o cubo está.'
    }
    else if (at === path.length - 1) this.log.finish(lesson)
  }

  private rereadTexts(session: ScanSession): [string, string] {
    const names = session.colorNames
    const { missing, pending } = session
    if (missing.length > 0)
      return ['Mostre as faces do cubo, sem girar nada', `O cubo não está como na tela, então vou relê-lo e refazer os passos. ${missing.length === 1 ? 'Falta só o centro' : 'Faltam os centros'} ${joinWords(missing.map((f) => names[f]))}.`]
    if (session.possible && pending)
      return [`Mostre o centro ${names[pending.face]} com o ${names[pending.up]} em cima`, 'O cubo cabe em mais de uma posição. Isso tira a dúvida.']
    return ['Mostre as faces de novo, sem girar nada', 'Alguma cor foi lida errada e as peças não se encaixam. Cada face é corrigida assim que aparece.']
  }

  private follow(verdict: Extract<Verdict, { kind: 'follow' }>, { state, steps, cameraFacesUser }: Situation, now: number) {
    const wrong = verdict.mistake ? verdict.turns[0]! : null
    const { current } = this.app.player
    // Ao preparar o cubo de memória há mais de um caminho; dentro da fórmula, um giro trocado é erro.
    const finding = wrong && this.hidden && !current!.formula
    if (wrong && current?.lesson && current.formula) {
      this.log.mark(current.lesson, 'erro')
      this.corrected.add(current.lesson)
    }
    const text = finding ? 'Esse giro não estava no caminho, mas dá para seguir daqui.' : wrong ? this.mistakeText(verdict.turns, faceTurns(state, steps)[0]!) : verdict.turns.length > 0 ? 'Giro conferido.' : ''
    // Um acerto logo depois não apaga a explicação de um erro.
    if (text && (wrong || now > this.note.until)) this.note = { text, wrong: wrong !== null, until: now + (wrong ? MISTAKE_NOTE_FOR : NOTE_FOR) }
    this.since = now
    this.verdict = { kind: 'same' }
    // Quem já girou não está mais procurando.
    if (verdict.turns.length > 0) this.finding = this.opening = false
    applyVerdict(this.app.player, verdict, cameraFacesUser, this.turning)
  }

  private mistakeText([made, ...others]: readonly Move[], [asked, ...more]: readonly Move[]) {
    const face = (move: Move) => `de centro ${this.names![move.base as keyof ColorNames]}`
    const what = !made || !asked || others.length + more.length > 0 ? 'O giro saiu diferente do pedido.'
      : made.base !== asked.base ? `Girou a face ${face(made)}, e não a ${face(asked)}.`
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
    if (this.reread.session) return [this.rereadTexts(this.reread.session)[1], 'alert']
    const { current } = this.app.player
    if (!current) return ['', 'busy']
    if (this.waiting && !(now < this.note.until && this.note.wrong))
      return [this.opening ? 'Leia com calma. Sigo sozinho daqui a pouco, ou avance pelo botão.' : this.findingSince === null ? 'Quando encontrar, avance pelo botão.' : isHidden(current, this.app.help) ? 'Procure no seu cubo. Depois, a fórmula é com você.' : 'Procure no seu cubo. Já mostro o próximo giro.', 'busy']
    const { hidden } = this
    const face = hidden ? null : faceToShow(this.situation)
    // Um acerto não esconde o aviso de que o próximo giro é invisível; um erro, sim.
    if (now < this.note.until && (this.note.wrong || (!face && !hidden))) return [this.note.text, this.note.wrong ? 'alert' : 'ok']
    const { verdict } = this
    if (verdict.kind === 'ask') return [`Para tirar uma dúvida, mostre o centro ${names[verdict.face]} para a câmera.`, 'alert']
    if (verdict.kind === 'lost') return ['Não reconheci esta face. Mostre outra: se ela também não bater, eu releio o cubo.', 'alert']
    if (verdict.kind === 'behind') return ['A câmera ainda vê o cubo como estava antes. Faça o movimento no cubo ou use os botões.', 'alert']
    if (now - Math.max(this.seenAt, this.since) > HINT_AFTER)
      return ['Não estou vendo o cubo. Mostre uma face de frente para a câmera, sem cobrir com os dedos.', 'alert']
    if (hidden) {
      const end = faceToFinish(this.situation)
      return [`Faça no seu ritmo. Ao terminar, ${end ? `mostre o centro ${names[end]}` : 'segure parado um instante'}.`, 'busy']
    }
    // Não é preciso parar: o giro seguinte mostra que os dois foram feitos.
    const { steps, index } = this.app.player
    const next = steps[index + 1]
    if (face && next && !isRotation(next)) {
      const text = describeMove(next)
      return [`A câmera não vê este giro. Faça-o e emende o próximo${next.formula ? `, ${formatMove(next)}` : ''}: ${text[0]!.toLowerCase()}${text.slice(1)}.`, 'alert']
    }
    if (face && next && this.watching !== null && face === cameraCenter(applyMoves(this.situation.state, steps.slice(index, index + 2)), this.watching))
      return [`A câmera não vê este giro. Faça-o e já vire o cubo: mostre o centro ${names[face]}.`, 'alert']
    if (face) return [`Faça o giro primeiro: daqui a câmera não o vê. Depois dele, mostre o centro ${names[face]} ou avance pelo botão.`, 'alert']
    return [isRotation(current) ? 'Siga a seta no vídeo. Avanço sozinho quando você virar.' : 'Gire e segure parado um instante, sem cobrir a face virada para a câmera.', 'busy']
  }

  private async solve() {
    if (this.reread.session) return
    const id = ++this.request
    this.failure = ''
    try {
      const moves = await this.app.solver.solve(this.app.player.state, this.app.method)
      if (id === this.request && this.app.screen === 'guide') {
        const { player } = this.app
        player.setSteps(plan(player.state, moves, this.watching, this.turning))
      }
    } catch (error) {
      if (id !== this.request) return
      this.failure = error instanceof Error ? error.message : String(error)
      this.render()
    }
  }

  /** Mostra com adesivos coloridos o que fica de frente, em cima e o que gira. */
  private renderGrip(state: string, next: GuidedMove | null) {
    const { names } = this
    // Quem está procurando segura o cubo como ele está agora.
    const still = this.finding || this.hidden
    const move = next && still ? { base: 'U', turns: 1 } as const : next
    this.grip.hidden = !names || !move || this.opening || (this.hidden && this.app.help === 'memoria')
    if (!names || !move) return ''
    const { front, up, turning } = centersAt(state, move)
    const watching = this.watching
    const rotation = isRotation(move) && !still
    // Giros como Rw e M não são de uma face só: o texto do giro já diz quais camadas mexer.
    const rows: [string, Face][] = still ? [['De frente', front], ['Em cima', up]] : turning ? [['Gira', turning], ['De frente', front], ['Em cima', up]]
      : !rotation || watching === null ? [['De frente', front], ['Em cima', up]]
        : [['Para a câmera', cameraCenter(applyMove(state, move), watching)], ['Em cima', up]]
    setText(this.gripLabel, this.finding ? 'Procure com o cubo assim, pela cor do centro' : this.hidden ? 'Comece com o cubo assim, pela cor do centro' : !rotation ? 'Como segurar, pela cor do centro' : 'Vire até o cubo ficar assim, pela cor do centro')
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
    return rotation && watching !== null ? `${next?.aside ? 'Vire o cubo inteiro, para a câmera ver o próximo giro.' : 'Vire o cubo inteiro, sem girar nenhuma camada.'} ${describeRotation(move, watching)}` : ''
  }

  private get stages() {
    return STAGES[this.app.method]
  }

  /** Uma parte da barra para cada etapa; no método rápido, uma só. */
  private renderProgress(steps: readonly GuidedMove[], index: number) {
    const stage = (steps[index] ?? steps.at(-1))?.lesson?.stage
    const parts = stage === undefined ? 1 : this.stages.length
    while (this.progress.childElementCount < parts) this.progress.append(document.createElement('i'))
    while (this.progress.childElementCount > parts) this.progress.lastElementChild!.remove()
    ;[...this.progress.children].forEach((part, i) => {
      const own = steps.map((step, at) => ({ step, at })).filter(({ step }) => stage === undefined || step.lesson?.stage === i)
      const done = own.filter(({ at }) => at < index).length
      const fill = stage !== undefined && i !== stage ? (i < stage ? 1 : 0) : own.length ? done / own.length : 0
      ;(part as HTMLElement).style.setProperty('--fill', String(fill))
    })
  }

  /** Escreve a lição e o momento em que ela está. */
  private renderLesson(state: string, current: GuidedMove | null) {
    const lesson = current?.lesson
    const visual = lesson?.visual
    this.lessonText.hidden = false
    document.body.toggleAttribute('data-lesson', lesson !== undefined)
    this.lesson.hidden = !lesson
    this.phases.hidden = !visual || this.opening || this.byHeart(lesson)
    this.helps.hidden = !this.opening
    const stage = lesson && this.stages[lesson.stage]
    this.why.hidden = !stage
    this.basics.hidden = !this.opening || this.shownStage !== null
    if (stage) setText(this.whyText, stage.why)
    // Cada lição começa com a explicação fechada, para a tela não crescer sem a pessoa pedir.
    if (lesson !== this.explained) { this.explained = lesson; this.why.open = false }
    if (stage && this.opening) {
      const last = this.stages[this.shownStage ?? -1]
      this.lessonGoal.classList.add('goal')
      setText(this.lessonGoal, last && this.shownStage! < lesson.stage ? last.done : 'Objetivo')
      setText(this.lessonText, stage.goal)
      return
    }
    this.lessonGoal.classList.toggle('goal', visual !== undefined)
    setText(this.lessonGoal, visual?.goal ?? 'O que fazer')
    if (!visual) { setText(this.lessonText, lesson?.text ?? ''); return }
    const phase: Phase = this.finding ? 'find' : current!.formula || current!.aside ? 'formula' : 'place'
    const order = PHASES.findIndex(([name]) => name === phase)
    ;([...this.phases.children] as HTMLElement[]).forEach((item, i) => {
      item.hidden = item.dataset.phase === 'formula' && !visual.formula
      item.classList.toggle('done', i < order)
      if (i === order) item.setAttribute('aria-current', 'step')
      else item.removeAttribute('aria-current')
    })
    const places = visual.marks.map(({ piece }) => describePlace(state, piece))
    const seen = visual.seen ?? (places.length === 1 ? `Está ${places[0]}.`
      : visual.marks.map(({ piece }, i) => `${piece.length === 3 ? 'A quina' : 'O meio'} está ${places[i]}.`).join(' '))
    const behind = phase === 'find' && viewFor(markedStickers(state, visual.marks), true)[2] < 0
    if (this.hidden && this.byHeart(lesson)) {
      setText(this.lessonText, this.told === lesson ? `${seen} ${visual.place}` : 'Posicione o cubo e faça a fórmula. Se travar, peça uma dica.')
      return
    }
    setText(this.lessonText, phase === 'find' ? `${seen}${behind ? ' Na tela, o cubo aparece visto por trás.' : ''}` : phase === 'place' ? visual.place : visual.formula!)
    // Na virada do meio da fórmula, o que importa já está dito em como virar.
    this.lessonText.hidden = phase === 'formula' && current!.aside === true
  }

  /** Com o cubo virado no meio da fórmula, as letras mudam: mostra também as do tutorial, com o giro atual em destaque. */
  private renderWritten(rest: readonly GuidedMove[], shown: readonly GuidedMove[]) {
    const current = rest[0]
    const next = current?.formula || current?.aside ? rest.find((step) => step.written) : undefined
    const letters = next?.written!.formula.split(' ') ?? []
    const changed = shown.some((step) => step.aside || (step.written && formatMove(step) !== letters[step.written.at]))
    this.written.hidden = !next || next.lesson !== current!.lesson || !changed
    if (this.written.hidden) return
    const { formula, at } = next!.written!
    const key = `${formula} ${at}`
    if (this.written.dataset.key === key) return
    this.written.dataset.key = key
    this.written.replaceChildren('No tutorial: ', ...letters.flatMap((letter, i) => {
      const item = document.createElement(i === at ? 'strong' : 'span')
      item.textContent = letter
      return [item, ' ']
    }))
  }

  /** Destaca no modelo o que a lição pede para olhar e escolhe por que lado mostrá-lo. */
  private renderFocus(state: string, steps: readonly GuidedMove[], lesson: Lesson | undefined) {
    const { app, finding } = this
    // De memória, nada é destacado até a pessoa pedir.
    const visual = this.hidden && this.byHeart(lesson) && this.told !== lesson ? undefined : lesson?.visual
    const stage = this.opening ? this.stages[this.shownLesson!.stage]! : null
    const slots = finding ? [] : visual?.slots ?? []
    const key = stage ? stage.name : visual ? JSON.stringify([visual.marks, slots]) : ''
    if (key !== this.focus) {
      this.focus = key
      app.model.setFocus(stage?.marks ?? visual?.marks ?? null, slots)
    }
    if (!visual || stage) app.look(RIGHT_VIEW)
    else if (finding) app.look(viewFor(markedStickers(state, visual.marks), true))
    else {
      // A mesma visão do começo ao fim: a que mostra melhor a peça na hora da fórmula, ou em todos os giros.
      const lesson = this.shownLesson
      if (this.viewed.lesson !== lesson) {
        const own = steps.filter((step) => step.lesson === lesson)
        const first = steps.indexOf(own[0]!)
        const formula = own.findIndex((step) => step.formula)
        const from = applyMoves(this.stateAt(first), own.slice(0, Math.max(formula, 0)))
        const states = formula >= 0 ? [from] : own.map((_, i) => applyMoves(from, own.slice(0, i + 1)))
        this.viewed = { lesson, view: viewFor(states.flatMap((s) => [...markedStickers(s, visual.marks), ...(visual.slots ?? []).flatMap((slot) => slotStickers(s, slot))])) }
      }
      app.look(this.viewed.view)
    }
  }
  private viewed: { lesson: Lesson | undefined; view: Vec3 } = { lesson: undefined, view: RIGHT_VIEW }

  /** O cubo como estava, ou estará, antes do passo de número `at`. */
  private stateAt(at: number) {
    const { state, steps, index } = this.app.player
    return at >= index ? applyMoves(state, steps.slice(index, at)) : applyMoves(state, steps.slice(at, index).reverse().map(invertMove))
  }

  private explained: Lesson | undefined

  /** No fim, separa as fórmulas que ainda pedem treino das que já saem sozinhas. */
  private renderSummary(done: boolean) {
    const all = done ? this.log.summary() : []
    this.summary.hidden = all.length === 0
    const groups: [string, readonly Outcome[]][] = [['Vale treinar', ['erro', 'dica']], ['Sem pedir ajuda', ['sozinho']], ['Fórmulas que você usou', ['guiado']]]
    this.summary.replaceChildren(...groups.flatMap(([title, outcomes]) => {
      const own = all.filter(({ outcome }) => outcomes.includes(outcome))
      if (own.length === 0) return []
      const heading = document.createElement('h2')
      heading.className = 'label'
      heading.textContent = title
      const list = document.createElement('ul')
      list.append(...own.map(({ formula, stage, times, alone, outcome }) => {
        const item = document.createElement('li')
        const [letters, detail] = [document.createElement('strong'), document.createElement('span')]
        letters.textContent = formula
        detail.textContent = `${capitalize(stage)}${times > 1 ? `, ${times} vezes` : ''}${times > 1 && alone > 0 && outcome !== 'sozinho' ? `, ${alone} sem ajuda` : ''}`
        item.append(letters, detail)
        return item
      }))
      return [heading, list]
    }))
  }

  private title(state: string, move: Move) {
    if (!isRotation(move) || this.watching === null || !this.names) return describeMove(move)
    return `Mostre o centro ${this.names[cameraCenter(applyMove(state, move), this.watching)]} para a câmera`
  }

  render() {
    this.meetLesson()
    const { steps, index, current, state } = this.app.player
    const { hidden } = this
    if (current?.formula && current.lesson && !this.quiet) this.log.mark(current.lesson, this.app.help === 'guiado' ? 'guiado' : 'dica')
    this.renderStatus()
    const { session } = this.reread
    const done = !current && !session && isSolved(state)
    const { turn, total } = progressAt(steps, index)
    setText(this.instruction, session ? this.rereadTexts(session)[0] : this.failure || (current ? this.opening ? capitalize(this.stages[current.lesson!.stage]!.name) : this.finding ? current.lesson!.visual!.find : hidden ? current.formula ? 'Faça a fórmula de memória' : 'Faça esta parte de memória' : this.title(state, current) : done ? (total ? 'Cubo resolvido' : 'O cubo já está resolvido') : 'Calculando a solução'))
    const lesson = current?.lesson
    this.renderLesson(state, current)
    this.renderFocus(state, steps, lesson)
    setText(this.stageName, lesson ? `Etapa ${lesson.stage + 1} de ${this.stages.length}${this.opening ? '' : `: ${this.stages[lesson.stage]!.name}`}` : current ? 'Solução' : '')
    setText(this.count, session ? `${session.count} de 6 faces lidas` : current ? `Giro ${turn} de ${total}` : done && total ? `${total} movimentos` : '')
    this.renderProgress(steps, index)
    const tip = this.renderGrip(state, current ?? null)
    const learned = done && total && steps.at(-1)?.lesson ? `Você chegou ao fim do método ${this.app.method === 'cfop' ? 'CFOP' : 'de camadas'}. ${this.app.help === 'guiado' ? 'Na próxima, tente com dicas: a fórmula fica com você.' : ''} ` : ''
    setText(this.hold, this.opening ? '' : current ? tip
      : learned + (done && total && this.references ? 'Se o seu cubo não ficou assim, algum movimento saiu diferente. Escaneie de novo para continuar de onde ele está.' : ''))
    this.hold.hidden = this.hold.textContent === ''
    this.renderSummary(done)
    this.sequence.hidden = !current || this.opening
    setText(this.ribbonLabel, current?.formula || current?.aside ? 'Fórmula' : lesson ? 'Giros desta parte' : 'Todos os giros')
    this.previous.disabled = index === 0
    this.replay.disabled = !current
    setText(this.replayText, hidden ? 'Ver dica' : 'Repetir')
    setText(this.nextText, this.waiting ? 'Continuar' : hidden ? 'Já fiz' : 'Avançar')
    // No celular só o símbolo aparece: ele muda junto com o que o botão faz.
    this.replay.toggleAttribute('data-alone', hidden)
    this.next.toggleAttribute('data-alone', hidden && !this.waiting)
    this.next.disabled = !current

    // Com lições, são dezenas de giros: mostra só os da lição atual.
    let first = 0
    let last = steps.length
    const group = (current ?? steps.at(-1))?.lesson
    if (group) {
      for (first = index; steps[first - 1]?.lesson === group;) first--
      for (last = index; steps[last]?.lesson === group;) last++
    }
    const shown = steps.slice(first, last)
    this.renderWritten(steps.slice(index), shown)
    // Os giros que a pessoa faz sozinha só aparecem depois de feitos.
    const secret = (i: number) => first + i >= index && isHidden(shown[i]!, this.app.help) && !this.corrected.has(shown[i]!.lesson!) && !(first + i === index && !this.quiet)
    const label = (i: number) => (secret(i) ? '?' : formatMove(shown[i]!))
    // Os passos que faltam podem mudar no meio do caminho.
    if (shown.length !== this.ribbon.childElementCount || shown.some((_, i) => this.ribbon.children[i]!.textContent !== label(i)))
      this.ribbon.replaceChildren(...shown.map((_, i) => {
        const item = document.createElement('li')
        item.textContent = label(i)
        if (secret(i)) item.setAttribute('aria-label', 'giro escondido')
        return item
      }))
    ;[...this.ribbon.children].forEach((item, i) => {
      item.classList.toggle('rotation', !secret(i) && isRotation(shown[i]!))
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
