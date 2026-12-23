import type { GuidedMove } from '../guide/lesson'
import { FACES, faceOfIndex, type Face } from '../cube/geometry'
import { FACE_TURNS, applyMoves, invertMove, invertMoves, isInner, splitInner, type Move, type Turns } from '../cube/moves'
import { faceTurns, isRotation } from '../guide/plan'
import {
  SEEN_CELLS, frontOf, holdingFor, holdingOf, rotateHolding, rotationTo, seenByUser, type Holding, type Turn,
} from '../scan/orientation'
import { byFace, hueDistance, type ByFace } from '../vision/classify'
import { colorDistance, lightFactor, median, scaleLight, type Lab } from '../vision/color'
import type { Sample } from '../vision/sample'

/** Variação normal de cor entre adesivos iguais da mesma face. */
const CELL_NOISE = 5
/** Quanto a face inteira costuma se afastar das referências, por causa da luz. */
const SHIFT_NOISE = 6
/** Pontuação máxima para uma hipótese explicar a leitura (0 = perfeita). */
const FIT = 9
/** Uma hipótese tão pior que a melhor está descartada, mesmo que coubesse sozinha. */
const CLEARLY_WORSE = 7
/** O giro pedido é o mais provável: um erro só rivaliza se explicar quase tão bem. */
const RIVAL = 2
/**
 * O cubo costuma estar como estava, ou como foi pedido. Outra posição precisa
 * explicar a leitura bem melhor: na dúvida entre vermelho e laranja, vale a esperada.
 */
const UNEXPECTED = 3
/** Quanto as referências aprendem com cada leitura certa, e até onde podem ir. */
const LEARNING = 0.25
const MAX_DRIFT = 12
/** Acima disto a cor não é de nenhum adesivo do cubo. */
const FOREIGN = 45
/** Tempo com a mesma conclusão antes de agir. Confirmar é rápido, mas pede duas leituras; corrigir pede certeza. */
const DONE_AFTER = 200
const MOVED_AFTER = 900
const MISTAKE_AFTER = 1200
const ASK_AFTER = 1200
const LOST_AFTER = 3000

const ALL_TURNS: readonly Move[] = FACE_TURNS.flatMap((base) => ([1, 2, 3] as Turns[]).map((turns) => ({ base, turns })))

/** O que o guia mostra agora: o cubo como a pessoa o segura e os passos que faltam. */
export interface Situation {
  readonly state: string
  readonly steps: readonly Move[]
  readonly cameraFacesUser: boolean
  /** Quantos dos passos a pessoa pode fazer de uma vez, de memória. Sem isto, a câmera espera dois giros. */
  readonly run?: number
}

/** Quantos giros a pessoa faz de memória a partir daqui. */
const byHeart = ({ steps, run = 0 }: Situation) => steps.slice(0, run).filter((step) => !isRotation(step)).length
/** Até onde a câmera procura o cubo no caminho pedido. */
const reach = (situation: Situation) => Math.max(byHeart(situation), 2)

export type Verdict =
  /** O cubo real mudou: faces giradas (pela cor do centro), a quantos giros pedidos isso corresponde e a nova posição na mão. */
  | { readonly kind: 'follow'; readonly turns: readonly Move[]; readonly done: number; readonly holding: Holding; readonly mistake: boolean }
  /** Ainda no mesmo ponto. */
  | { readonly kind: 'same' }
  /** O cubo ainda está como antes do último avanço (ou recuo) manual. */
  | { readonly kind: 'behind' }
  /** A face visível não decide; mostrar esta tira a dúvida. */
  | { readonly kind: 'ask'; readonly face: Face }
  /** Nenhum giro simples explica o que se vê. */
  | { readonly kind: 'lost' }

interface Hypothesis {
  /** Estado na ordem padrão, sem depender da posição na mão. */
  readonly state: string
  readonly turns: readonly Move[]
  /** Quantos dos giros pedidos foram feitos. */
  readonly done: number
  readonly kind: 'before' | 'done' | 'mistake'
}
interface View { readonly face: Face; readonly turn: Turn }
interface Sighting { readonly view: View; readonly score: number }

/** Desfaz a posição na mão: devolve o estado na ordem padrão. */
export function canonical(state: string, holding: Holding = holdingOf(state)) {
  const out = Array<string>(54)
  holding.forEach((sticker, position) => { out[sticker] = state[position]! })
  return out.join('')
}

/** `turns`: as faces que cada um dos próximos giros mexe. `ahead`: quantos deles podem já estar feitos. */
function hypotheses(state: string, turns: readonly (readonly Move[])[], ahead = 2): Hypothesis[] {
  const known = new Map<string, Hypothesis>()
  const add = (kind: Hypothesis['kind'], moves: readonly Move[], done = 0) => {
    const result = applyMoves(state, moves)
    if (!known.has(result)) known.set(result, { state: result, turns: moves, done, kind })
  }
  add('before', [])
  // Quem é rápido faz dois giros antes de mostrar o cubo, e quem sabe a fórmula, todos. Vem antes dos erros:
  // dois giros iguais seguidos dão o mesmo cubo que um giro de meia-volta.
  for (let done = 1; done <= Math.min(ahead, turns.length); done++) add('done', turns.slice(0, done).flat(), done)
  // Uma fatia mexe duas faces de uma vez: errar o sentido dela também mexe as duas.
  const slice = turns[0] && turns[0].length > 1 ? turns[0] : null
  for (const n of [2, 3]) {
    const wrong = slice?.map(({ base, turns: t }) => ({ base, turns: (t * n) % 4 }))
    if (wrong?.every((m): m is Move => m.turns > 0)) add('mistake', wrong)
  }
  for (const move of ALL_TURNS) add('mistake', [move])
  return [...known.values()]
}

const sameView = (a: View, b: View) => a.face === b.face && a.turn === b.turn
const lettersAt = (state: string, { face, turn }: View) => SEEN_CELLS[face][turn]!.map((i) => state[i]!)
const looksAlike = (a: string, b: string, face: Face) => {
  const first = lettersAt(a, { face, turn: 0 }).join('')
  return first === lettersAt(b, { face, turn: 0 }).join('')
}

/** Luz quente aproxima vermelho e laranja: numa face quase toda de uma das duas, uma passa pela outra. */
const TWIN: Partial<Record<Face, Face>> = { R: 'L', L: 'R' }
const confusable = (a: string, seenAt: View, b: string, otherAt: View) => {
  const image = (state: string, view: View) => lettersAt(state, view).map((c) => (c === 'R' ? 'L' : c)).join('')
  return image(a, seenAt) === image(b, otherAt)
}

/**
 * Esta face de `target` passaria por uma de `other` com o cubo segurado de outro
 * jeito? É o caso da própria face girada, que só muda de inclinação, e, em luz
 * quente, do vermelho no lugar do laranja.
 */
const mistakable = (target: string, other: string, face: Face) =>
  [face, TWIN[face]].some((f) => f && ([0, 1, 2, 3] as Turn[]).some((turn) => confusable(target, { face, turn: 0 }, other, { face: f, turn })))

/**
 * Face, das mais fáceis de mostrar às mais distantes, que melhor separa `target` dos
 * outros. `tilt`: evita as de uma cor só, que não dizem a inclinação do cubo.
 */
function tellingFace(target: string, others: readonly string[], from: Holding, except: Face | null = null, tilt = false): Face {
  const current = faceOfIndex(from[22]!)
  const plain = (face: Face) => tilt && [target, ...others].some((state) => new Set(lettersAt(state, { face, turn: 0 })).size === 1)
  const score = (face: Face) => {
    const reach = face === current ? 0 : rotationTo(from, face)!.turns === 2 ? 0.2 : 0.1
    return others.reduce((sum, o) => sum + (looksAlike(target, o, face) ? 1 : mistakable(target, o, face) ? 0.5 : 0), 0) + reach + (plain(face) ? others.length : 0) + (face === except ? 100 : except && face === TWIN[except] ? 50 : 0)
  }
  return FACES.reduce((best, f) => (score(f) < score(best) ? f : best))
}

/** Quanto o cubo inteiro vira num passo: a própria virada, ou a que um giro como Rw e M traz junto. */
const spinOf = (step: Move | undefined) => (!step ? null : isRotation(step) ? step : isInner(step) ? splitInner(step).rotation : null)

/** Posição do cubo diante da câmera, e as que ele terá depois de cada um dos dois próximos passos, se virar. */
function cameraHoldings({ state, steps, cameraFacesUser }: Situation) {
  const user = holdingOf(state)
  const [first, second] = [spinOf(steps[0]), spinOf(steps[1])]
  const next = first ? rotateHolding(user, first) : user
  const seen = (holding: Holding) => seenByUser(holding, cameraFacesUser)
  return { user, now: seen(user), target: first ? seen(next) : null, after: second ? seen(rotateHolding(next, second)) : null }
}

/** Como o cubo deve estar diante da câmera depois de `done` dos giros pedidos: alguns, como Rw e M, já o viram. */
function heldAfter({ state, steps, cameraFacesUser }: Situation, done: number): Holding {
  let holding = holdingOf(state)
  for (let i = 0, turns = 0; turns < done && steps[i]; i++) {
    const spin = spinOf(steps[i])
    if (spin) holding = rotateHolding(holding, spin)
    if (!isRotation(steps[i]!)) turns++
  }
  return seenByUser(holding, cameraFacesUser)
}

/** Como o cubo deve estar diante da câmera ao fim do que é feito de memória. Algumas fórmulas terminam virando o cubo. */
function heldAtEnd({ state, steps, run = 0, cameraFacesUser }: Situation): Holding {
  const user = steps.slice(0, run).map(spinOf).reduce((holding, spin) => (spin ? rotateHolding(holding, spin) : holding), holdingOf(state))
  return seenByUser(user, cameraFacesUser)
}

/**
 * Se a face que a câmera vê não prova que o próximo giro foi feito, diz qual
 * mostrar depois dele. Serve para avisar antes, e não só quando a dúvida aparece.
 */
export function faceToShow(situation: Situation): Face | null {
  const { user, now, target } = cameraHoldings(situation)
  if (!situation.steps[0] || isRotation(situation.steps[0])) return null
  const all = hypotheses(canonical(situation.state, user), faceTurns(situation.state, situation.steps))
  const done = all[1]!
  const others = all.filter((h) => h.kind !== 'done').map((h) => h.state)
  const seen = frontOf(target ?? now)
  // Fw e S deixam parada a camada que a webcam vê: a imagem é a mesma, embora o cubo tenha "virado".
  const image = lettersAt(done.state, seen).join('')
  const still = target !== null && image === lettersAt(all[0]!.state, frontOf(now)).join('')
  if (!still && !others.some((o) => looksAlike(done.state, o, seen.face))) return null
  // Se a virada que vem depois já mostra o giro, basta seguir em frente.
  const { after } = cameraHoldings(situation)
  if (after && isRotation(situation.steps[1]!)) {
    const next = frontOf(after).face
    if (next !== seen.face && next !== TWIN[seen.face] && !others.some((o) => mistakable(done.state, o, next))) return next
  }
  const face = tellingFace(done.state, others, target ?? now, still ? seen.face : null)
  return face === seen.face ? null : face
}

/**
 * Quem faz vários giros de memória termina com o cubo parado. Se a face que fica
 * à vista também apareceria no meio do caminho, diz qual mostrar no fim.
 */
export function faceToFinish(situation: Situation): Face | null {
  const ahead = byHeart(situation)
  const all = hypotheses(canonical(situation.state), faceTurns(situation.state, situation.steps), ahead)
  const end = all.find((h) => h.kind === 'done' && h.done === ahead)
  if (!end) return null
  const held = heldAtEnd(situation)
  const { face } = frontOf(held)
  const others = all.filter((h) => h !== end && h.kind !== 'mistake')
  const alike = (o: Hypothesis, seen: Face) => looksAlike(end.state, o.state, seen)
  // Fw e S deixam parada a camada que a webcam vê: a imagem do fim pode ser a de antes, embora o cubo tenha "virado".
  const image = lettersAt(end.state, frontOf(held)).join('')
  const still = others.some((o) => image === lettersAt(o.state, frontOf(heldAfter(situation, o.done))).join(''))
  if (still || others.some((o) => alike(o, face))) {
    const telling = tellingFace(end.state, others.map((h) => h.state), held, still ? face : null, true)
    return telling === face ? null : telling
  }
  // Quem já terminou, com o cubo como está na tela, só é visto se a face à vista mudou.
  const now = frontOf(seenByUser(holdingOf(situation.state), situation.cameraFacesUser)).face
  return now !== face && alike(all[0]!, now) ? face : null
}

/**
 * Compara o que a câmera vê, com o cubo parado, com os estados que fariam
 * sentido agora: nada mudou, o giro foi feito, ou houve um erro comum. Leituras
 * de faces diferentes se somam até sobrar uma explicação.
 */
export class Tracker {
  private key = ''
  private options: Hypothesis[] = []
  /** Hipóteses que explicam tudo o que foi visto desde a última mudança. */
  private alive: Set<Hypothesis> | null = null
  private conclusion = { key: '', since: 0 }
  /** Faces diferentes que `alive` explica em conjunto: duas são prova melhor que uma. */
  private readonly proof = new Set<Face>()
  /** Centro da última leitura com as cores do cubo que nada explicou, ou nulo. */
  stranger: Face | null = null
  /** Como o cubo real estava quando a pessoa avançou ou voltou à mão. */
  private ignored: string | null = null
  /**
   * Como o cubo estava diante da câmera quando foi visto virado sem o giro pedido. A face
   * mostrada em seguida parte daí: sem isto, a inclinação dela se passaria por um giro.
   */
  private turned: Holding | null = null

  /** Cores do cubo nesta luz; partem do escaneamento e se ajustam durante o guia. */
  references: ByFace<Lab>

  constructor(private readonly scanned: ByFace<Lab>) {
    this.references = scanned
  }

  /** Avisa que a pessoa mudou de passo por conta própria. `state`: o que a tela mostrava antes. */
  manual(state: string) {
    this.ignored ??= canonical(state, holdingOf(state))
  }

  observe(samples: readonly Sample[], situation: Situation, now: number): Verdict {
    const { user, now: held, target, after } = cameraHoldings(situation)
    const state = canonical(situation.state, user)
    const turns = faceTurns(situation.state, situation.steps)
    const far = byHeart(situation) > 0
    const key = `${byHeart(situation)} ${situation.state} ${turns.map((faces) => faces.map((m) => m.base + m.turns).join('')).join(' ')} ${situation.steps[0]?.base}`
    if (key !== this.key) {
      this.key = key
      this.options = hypotheses(state, turns, reach(situation))
      this.alive = null
      this.turned = null
      this.proof.clear()
      this.conclusion.key = ''
    }

    this.stranger = null
    const labs = this.balance(samples)
    if (!labs) return this.after('foreign', now, LOST_AFTER, { kind: 'lost' }) ?? { kind: 'same' }
    const likely = this.likelyViews(held, target, after)
    // Numa face de uma cor só, o giro dela na imagem não aparece: cada hipótese parte da posição que ela prevê.
    const own = Array.from({ length: reach(situation) + 1 }, (_, done) => this.likelyViews(heldAfter(situation, done), done > 0 ? held : target, done > 0 ? target : after))
    if (far) own[byHeart(situation)]!.unshift(...this.likelyViews(heldAtEnd(situation), null, null))
    const near = this.turned ? this.likelyViews(this.turned, null, null) : []
    const viewsOf = ({ kind, done }: Hypothesis) => (kind === 'mistake' ? own[done]! : [...own[done]!, ...near])
    const find = (views: readonly View[] | null) => {
      const found = new Map<Hypothesis, Sighting>()
      for (const option of this.options) {
        const sighting = this.best(labs, option.state, views ?? viewsOf(option), target ? 2 : 1)
        if (sighting) found.set(option, sighting)
      }
      const lowest = Math.min(...[...found.values()].map((s) => s.score))
      for (const [option, { score }] of found) if (score > lowest + CLEARLY_WORSE) found.delete(option)
      return found
    }

    if (this.ignored) {
      if (this.ignored !== state && this.best(labs, this.ignored, likely)) return { kind: 'behind' }
      this.ignored = null
    }
    // Só considera o cubo inclinado de um jeito inesperado se nada mais explicar a imagem.
    let seen = find(null)
    if (seen.size === 0) seen = find(ALL_VIEWS)
    // De memória, antes de acusar um erro, procura a própria fórmula com o cubo inclinado de outro jeito.
    else if (far && [...seen.keys()].every((h) => h.kind === 'mistake')) {
      const tilted = [...find(ALL_VIEWS)].filter(([h]) => h.kind !== 'mistake')
      if (tilted.length > 0) seen = new Map(tilted)
    }
    if (seen.size === 0) {
      this.stranger = this.nearest(labs[4]!)
      return this.after('lost', now, LOST_AFTER, { kind: 'lost' }) ?? { kind: 'same' }
    }

    const before = this.options[0]!
    const done = this.options[1]?.kind === 'done' ? this.options[1] : null
    const previous = this.alive
    let alive = new Set([...seen.keys()].filter((h) => previous?.has(h) ?? true))
    // O cubo pode ter mudado entre as leituras: nesse caso só a última vale.
    const onPath = (h: Hypothesis) => h.kind === 'done'
    if (alive.size === 0 || (done && seen.has(done) && !alive.has(done)) || (far && [...seen.keys()].some(onPath) && ![...alive].some(onPath))) {
      alive = new Set(seen.keys())
      this.proof.clear()
    }
    this.alive = alive
    for (const h of alive) this.proof.add(seen.get(h)!.view.face)

    const holdingIn = (h: Hypothesis) =>
      seenByUser(holdingFor(seen.get(h)!.view.face, seen.get(h)!.view.turn), situation.cameraFacesUser)
    const same = (a: Holding, b: Holding | null) => b !== null && a.join() === b.join()

    if (alive.has(before)) {
      const holding = holdingIn(before)
      if (same(holding, user)) {
        // Parado e reconhecido: boa hora de aprender as cores nesta luz.
        if (!done || !seen.has(done)) this.learn(labs, before.state, seen.get(before)!.view)
        this.conclusion.key = ''
        this.turned = null
        return { kind: 'same' }
      }
      const follow: Verdict = { kind: 'follow', turns: [], done: 0, holding, mistake: false }
      // A virada pedida foi feita; qualquer outra só vale se o cubo ficar assim.
      const [step, next] = situation.steps
      const asked = target && seenByUser(target, situation.cameraFacesUser)
      if (step && isRotation(step) && same(holding, asked))
        return this.after('turned', now, DONE_AFTER, follow) ?? { kind: 'same' }
      // Giro e virada seguintes feitos juntos: a face nova pode não mostrar o giro.
      // O mesmo vale para um giro que já vira o cubo, como Rw.
      const turned = after && next && isRotation(next) ? seenByUser(after, situation.cameraFacesUser) : null
      if (done && alive.has(done) && (same(holding, asked) || same(holding, turned))) {
        this.turned = seenByUser(holding, situation.cameraFacesUser)
        return this.after('ask', now, ASK_AFTER, { kind: 'ask', face: tellingFace(done.state, [state], seenByUser(holding, situation.cameraFacesUser), seen.get(before)!.view.face) }) ?? { kind: 'same' }
      }
      // A virada inesperada pode ser só o giro pedido, visto com o vermelho e o laranja trocados.
      if (done && confusable(done.state, frontOf(heldAfter(situation, 1)), before.state, seen.get(before)!.view))
        return this.after('ask', now, ASK_AFTER, { kind: 'ask', face: tellingFace(done.state, [state], held, seen.get(before)!.view.face) }) ?? { kind: 'same' }
      // De memória, a mesma face pode ser de um giro mais adiante.
      const further = far && [...alive].find(onPath)
      if (further)
        return this.after('ask', now, ASK_AFTER, { kind: 'ask', face: tellingFace(further.state, [state], held, seen.get(before)!.view.face, true) }) ?? { kind: 'same' }
      return this.after(`moved ${holding[22]} ${holding[4]}`, now, MOVED_AFTER, follow) ?? { kind: 'same' }
    }

    // Se um giro já explica tudo, não supõe um segundo: se ele foi feito, logo aparece.
    // De memória, vale o ponto mais próximo da fórmula: os giros seguintes ainda podem alcançar os outros.
    // Antes dele, só um ponto em que o cubo estaria exatamente nesta posição na mão.
    const path = far ? this.options.filter((h) => onPath(h) && alive.has(h)) : []
    const asHeld = path.find((h) => [heldAfter(situation, h.done), ...(h.done === byHeart(situation) ? [heldAtEnd(situation)] : [])]
      .some((holding) => sameView(frontOf(holding), seen.get(h)!.view)))
    const nearest = far ? asHeld ?? path[0] : done && alive.has(done) ? done : null
    const left = nearest ? [nearest, ...[...alive].filter((h) => h.kind !== 'done' && seen.get(h)!.score < seen.get(nearest)!.score + RIVAL)]
      : [...alive]
    if (left.length > 1) {
      const main = left.find((h) => h.kind === 'done') ?? left[0]!
      // A face que está à vista já não resolveu a dúvida: pede outra.
      const face = tellingFace(main.state, left.filter((h) => h !== main).map((h) => h.state), held, seen.get(main)!.view.face, far)
      return this.after('ask', now, ASK_AFTER, { kind: 'ask', face }) ?? { kind: 'same' }
    }
    const only = left[0]!
    const follow: Verdict = { kind: 'follow', turns: only.turns, done: only.done, holding: holdingIn(only), mistake: only.kind === 'mistake' }
    const { view } = seen.get(only)!
    if (this.proof.size < 2 && !this.trusted(view, only, situation)) {
      // Uma face só, numa posição estranha, pode ser parte do cenário ou um adesivo mal lido.
      const others = this.options.filter((h) => h !== only).map((h) => h.state)
      return this.after('ask', now, ASK_AFTER, { kind: 'ask', face: tellingFace(only.state, others, held, view.face, far) }) ?? { kind: 'same' }
    }
    if (only.kind === 'done') return this.after(`done ${only.state}`, now, DONE_AFTER, follow) ?? { kind: 'same' }
    return this.after(only.state, now, MISTAKE_AFTER, follow) ?? { kind: 'same' }
  }

  /**
   * Esta vista basta sozinha? Sim, se o cubo está como estava, como foi pedido ou
   * mostrando a face que o guia pediu. Em outra posição, só se a face tiver cores
   * variadas: paredes, madeira e roupas se passam por faces de uma ou duas cores.
   */
  private trusted({ face, turn }: View, { state, kind, done }: Hypothesis, situation: Situation) {
    const { now, target, after } = cameraHoldings(situation)
    const likely = this.likelyViews(now, target, after)
    // Um giro errado a um adesivo do cubo que não mudou: um reflexo ou um dedo explicariam a mesma imagem.
    const letters = lettersAt(state, { face, turn })
    const unmoved = this.options[0]!.state
    if (kind === 'mistake' && likely.some((v) => lettersAt(unmoved, v).filter((c, i) => c !== letters[i]).length <= 1)) return false
    if ([now, target, after].some((h) => h && sameView(frontOf(h), { face, turn }))) return true
    // Feito de memória: como o cubo fica neste ponto da fórmula, ou a face pedida para o fim.
    if (kind === 'done' && byHeart(situation) > 0) {
      const ends = done === byHeart(situation) ? [heldAtEnd(situation)] : []
      if ([heldAfter(situation, done), ...ends].some((h) => sameView(frontOf(h), { face, turn }))) return true
      if (face === faceToFinish(situation) && ends.some((h) => this.likelyViews(h, null, null).some((v) => sameView(v, { face, turn })))) return true
    }
    if (!likely.some((v) => v.face === face && v.turn === turn)) return false
    return face === faceToShow(situation) || new Set(letters).size >= 3
  }

  /** Devolve `verdict` quando a mesma conclusão durar o bastante. */
  private after(key: string, now: number, delay: number, verdict: Verdict): Verdict | null {
    if (this.conclusion.key !== key) this.conclusion = { key, since: now }
    return now - this.conclusion.since >= delay ? verdict : null
  }

  private nearest(lab: Lab): Face {
    return FACES.reduce((a, b) => (hueDistance(lab, this.references[b]) < hueDistance(lab, this.references[a]) ? b : a))
  }

  /** Compensa a luz geral da face. Nulo se as cores não forem as do cubo. */
  private balance(samples: readonly Sample[]): Lab[] | null {
    const light = lightFactor(samples.map((s) => [s.lab, this.references[this.nearest(s.lab)]] as const), 0.3)
    const labs = samples.map((s) => scaleLight(s.lab, light))
    const foreign = labs.some((lab) => FACES.every((f) => colorDistance(lab, this.references[f]) > FOREIGN))
    return foreign ? null : labs
  }

  /** A melhor vista em que o estado explica a leitura, ou nulo. As primeiras vistas vencem empates. */
  private best(labs: readonly Lab[], state: string, views: readonly View[], expected = views.length): Sighting | null {
    let found: Sighting | null = null
    let lowest = Infinity
    for (const [i, view] of views.entries()) {
      const score = this.score(labs, lettersAt(state, view) as Face[])
      const doubt = score + (i < expected ? 0 : UNEXPECTED)
      if (score <= FIT && doubt < lowest) { found = { view, score }; lowest = doubt }
    }
    return found
  }

  /**
   * Quão mal as letras esperadas explicam a face. Um desvio igual em todos os
   * adesivos é efeito da luz; o que conta é cada um destoar dos outros. Por isso
   * vermelho e laranja se distinguem mesmo quando a luz aproxima os dois.
   */
  private score(labs: readonly Lab[], letters: readonly Face[]): number {
    const shift = [0, 1, 2].map((k) =>
      labs.reduce((sum, lab, i) => sum + lab[k]! - this.references[letters[i]!][k]!, 0) / labs.length) as unknown as Lab
    let score = (colorDistance(shift, [0, 0, 0]) / SHIFT_NOISE) ** 2
    for (const [i, lab] of labs.entries()) {
      const flat = lab.map((v, k) => v - shift[k]!) as unknown as Lab
      const distance = (f: Face) => colorDistance(flat, this.references[f]) ** 2
      score += (distance(letters[i]!) - Math.min(...FACES.map(distance))) / CELL_NOISE ** 2
      if (score > FIT) return Infinity
    }
    return score
  }

  private learn(labs: readonly Lab[], state: string, view: View) {
    const letters = lettersAt(state, view)
    this.references = byFace((f) => {
      const own = labs.filter((_, i) => letters[i] === f)
      if (own.length === 0) return this.references[f]
      const next = [0, 1, 2].map((k) => {
        const old = this.references[f][k]!
        return old + (median(own.map((lab) => lab[k]!)) - old) * LEARNING
      }) as unknown as Lab
      return colorDistance(next, this.scanned[f]) > MAX_DRIFT ? this.references[f] : next
    })
  }

  /** Vistas naturais: a posição atual, a pedida, uma virada simples até cada outra face e, por último, a do passo seguinte. */
  private likelyViews(held: Holding, target: Holding | null, after: Holding | null): View[] {
    const views = [held, ...(target ? [target] : [])].map(frontOf)
    for (const face of FACES) {
      if (views.some((v) => v.face === face)) continue
      views.push(frontOf(rotateHolding(held, rotationTo(held, face)!)))
    }
    if (after) views.push(frontOf(after))
    return views
  }
}

const ALL_VIEWS: readonly View[] = FACES.flatMap((face) => ([0, 1, 2, 3] as Turn[]).map((turn) => ({ face, turn })))

/** Passos que faltam depois de um giro errado: desfaz o erro, junto com o próximo giro quando dá. */
export function recover(mistake: readonly Move[], remaining: readonly GuidedMove[]): GuidedMove[] {
  const undo = invertMove(mistake[0]!)
  const [next, ...rest] = remaining
  if (mistake.length > 1 || next?.base !== undo.base) {
    const { lesson, grip } = next ?? {}
    return [...invertMoves(mistake).map((move) => ({ ...move, ...(lesson && { lesson }), ...(grip && { grip: { up: grip.up } }) })), ...remaining]
  }
  const turns = (undo.turns + next.turns) % 4
  return turns === 0 ? rest : [{ ...next, turns: turns as Turns }, ...rest]
}

/** Viradas do cubo inteiro que levam de uma posição na mão a outra. */
export function rotationsBetween(from: Holding, to: Holding): Move[] {
  const goal = to.join()
  let paths: { holding: Holding; moves: Move[] }[] = [{ holding: from, moves: [] }]
  for (;;) {
    const found = paths.find((p) => p.holding.join() === goal)
    if (found) return found.moves
    paths = paths.flatMap(({ holding, moves }) => (['y', 'x', 'z'] as const).flatMap((base) =>
      ([1, 3, 2] as Turns[]).map((turns) => ({ holding: rotateHolding(holding, { base, turns }), moves: [...moves, { base, turns }] }))))
  }
}

