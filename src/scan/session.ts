import { FACES, faceOfIndex, type Face } from '../cube/geometry'
import type { Move } from '../cube/moves'
import { UNKNOWN } from '../cube/state'
import { DEFAULT_COLOR_NAMES } from '../cube/validate'
import { byFace, calibrate, classify, guess, hueDistance, isAmbiguous, isWarm, nameColors, toneDistance, TYPICAL, type ByFace, type Classification } from '../vision/classify'
import { median, type Lab } from '../vision/color'
import type { Sample } from '../vision/sample'
import {
  SEEN_CELLS, assemble, frontOf, holdingFor, rotateHolding, rotationTo, seenByUser, type Holding, type Layout, type Turn,
} from './orientation'

/** Centros mais distantes que isto têm cores diferentes. */
const OTHER_CENTER = 25
/** Mesmo centro, entre vermelho e laranja, quando o resto da face não decide. */
const SAME_WARM = 11
/** O mesmo, só pelo tom: num celular, vermelho e laranja ficam a 11 graus um do outro. */
const SAME_TONE = 7
/** Adesivos que podem destoar numa releitura, por um dedo ou reflexo. */
const TOLERATED = 2
/** Peso de um adesivo que destoa, comparado à diferença de tom dos centros. */
const MISMATCH_COST = 8

const TURNED = [0, 1, 2, 3].map((turn) => SEEN_CELLS.U[turn as Turn]!)
const centerOf = (samples: readonly Sample[]) => samples[4]!.lab

/** Grupo de cor que não muda com a exposição: vermelho e laranja contam como um só. */
const group = ({ lab }: Sample) => (isWarm(lab) ? 'quente' : guess(lab, TYPICAL))

/** Quantos adesivos destoam entre duas leituras, no giro em que elas mais combinam. */
function mismatches(a: readonly Sample[], b: readonly Sample[]): number {
  const [from, to] = [a.map(group), b.map(group)]
  return Math.min(...TURNED.map((cells) => cells.filter((cell, i) => from[cell] !== to[i]).length))
}

/**
 * Duas leituras da mesma face de centro quente. O desenho sozinho não basta: num
 * cubo pouco embaralhado, a vermelha e a laranja podem ter desenhos iguais.
 */
const sameWarmFace = (a: readonly Sample[], b: readonly Sample[]) =>
  hueDistance(centerOf(a), centerOf(b)) < SAME_WARM && toneDistance(centerOf(a), centerOf(b)) < SAME_TONE && mismatches(a, b) <= TOLERATED

/** Luminosidade dos adesivos frios: muda com a exposição, e não com a troca de vermelho por laranja. */
function coldLight(samples: readonly Sample[]): number {
  const cold = samples.filter((s) => !isWarm(s.lab)).map((s) => s.lab[0] + 16)
  return cold.length > 0 ? median(cold) : 0
}

/** Leituras seguidas com o mesmo desenho: a mesma face, com a câmera ainda acertando a exposição. */
function settling(before: readonly Sample[], now: readonly Sample[]): boolean {
  if (mismatches(before, now) > 1 || hueDistance(centerOf(before), centerOf(now)) >= OTHER_CENTER) return false
  const colors = new Set(now.map(group)).size
  return colors >= 4 || (colors === 3 && coldLight(before) > coldLight(now) * 1.06)
}

/** Uma face como apareceu para a câmera. */
interface View {
  samples: readonly Sample[]
  /** Giro suposto, pela virada mais simples desde a face anterior. */
  turn: Turn
}

export interface Observation {
  readonly face: Face
  readonly isNew: boolean
  /** Como o cubo estava antes e a virada que trouxe esta face, para animar o modelo. */
  readonly before: Holding | null
  readonly rotation: Move | null
}

interface Resolved extends Layout {
  readonly possible: boolean
  readonly options: readonly Layout[]
  readonly classification: Classification
}

/** Pedido para mostrar uma face numa posição exata, que desfaz uma ambiguidade. */
export interface Question {
  readonly face: Face
  readonly up: Face
}

const facePart = (state: string, face: Face) => state.slice(FACES.indexOf(face) * 9, FACES.indexOf(face) * 9 + 9)

/**
 * Tudo o que já foi lido do cubo. As faces chegam em qualquer ordem e com
 * qualquer giro: o centro diz qual face é, e o encaixe das peças diz como ela
 * estava girada.
 */
export class ScanSession {
  private readonly views: View[] = []
  /** Correções manuais, pela posição na imagem: `face * 9 + célula`. */
  private readonly corrections = new Map<number, Face>()
  /** Faces mostradas na posição pedida: o giro delas é conhecido. */
  private readonly pinned = new Set<Face>()
  private question: Question | null = null
  /** Outra face apareceu desde a pergunta, então a próxima leitura já é a resposta. */
  private armed = false
  private last: View | null = null
  private holding: Holding = holdingFor('F', 0)
  private cached: Resolved | null = null

  /** Letra de cada face lida, na ordem das leituras. */
  private get names(): Face[] {
    return nameColors(this.views.map((v) => v.samples[4]!.lab), this.estimate())
  }
  private get byName(): Partial<ByFace<View>> {
    const { names } = this
    return Object.fromEntries(this.views.map((view, i) => [names[i], view]))
  }

  get count() {
    return this.views.length
  }
  get complete() {
    return this.views.length === 6
  }
  /** Uma face de centro quente foi lida, mas ainda não dá para saber se ela é a vermelha ou a laranja. */
  get warmUndecided() {
    const warm = this.warmViews
    return warm.length === 1 && isAmbiguous(centerOf(warm[0]!.samples), this.estimate())
  }
  get missing(): Face[] {
    const { names } = this
    return FACES.filter((f) => !names.includes(f))
  }

  observe(samples: readonly Sample[]): Observation {
    const known = this.recognize(samples, centerOf(samples))
    const isNew = known === null
    const view: View = known ?? { samples, turn: 0 }
    if (isNew) this.add(view)
    // A leitura anterior era desta mesma face, ainda clara demais: não vale mais.
    const { last } = this
    if (last && last !== view && this.views.includes(last) && isWarm(centerOf(samples)) && settling(last.samples, samples))
      this.remove(last)
    view.samples = samples
    this.cached = null

    const face = this.names[this.views.indexOf(view)]!
    for (let cell = 0; cell < 9; cell++) this.corrections.delete(FACES.indexOf(face) * 9 + cell)
    this.pinned.delete(face)
    const answers = this.question?.face === face && this.armed
    if (answers) this.pinned.add(face)
    this.armed = this.question !== null && !answers
    // Só com as duas cores à vista se sabe qual centro é vermelho e qual é laranja: a face anterior pode ter mudado de nome.
    const previous = this.last && this.names[this.views.indexOf(this.last)]
    if (previous && previous !== frontOf(this.holding).face) this.holding = holdingFor(previous, this.last!.turn)
    const before = this.last ? this.holding : null
    const rotation = before && rotationTo(before, face)
    this.holding = !before || answers ? holdingFor(face, 0) : rotation ? rotateHolding(before, rotation) : before
    view.turn = frontOf(this.holding).turn
    this.last = view
    this.ask(face)
    return { face, isNew, before, rotation }
  }

  private get warmViews() {
    return this.views.filter((v) => isWarm(centerOf(v.samples)))
  }

  /** Guarda uma face nova. O cubo tem seis, e só duas de centro quente: além disso, há uma repetida. */
  private add(view: View) {
    this.views.push(view)
    const warm = this.warmViews
    const crowded = warm.length > 2 ? warm : this.views.length > 6 ? this.views : []
    const pairs = crowded.flatMap((older, i) => crowded.slice(i + 1).map((newer) => ({
      older,
      cost: MISMATCH_COST * mismatches(older.samples, newer.samples) + hueDistance(centerOf(older.samples), centerOf(newer.samples)),
    })))
    if (pairs.length > 0) this.remove(pairs.reduce((a, b) => (b.cost < a.cost ? b : a)).older)
  }

  private remove(view: View) {
    this.views.splice(this.views.indexOf(view), 1)
    // Correções e perguntas usam o nome das faces, que pode mudar.
    this.corrections.clear()
    this.pinned.clear()
    this.question = null
    this.cached = null
  }

  /**
   * Qual face já lida é esta, ou nulo se for nova. O centro basta, menos entre
   * vermelho e laranja: um vermelho claro demais, enquanto a câmera acerta a
   * exposição, fica igual ao laranja. Aí quem decide são os outros adesivos.
   */
  private recognize(samples: readonly Sample[], center: Lab): View | null {
    const warm = isWarm(center)
    const ranked = this.views
      .filter((view) => isWarm(centerOf(view.samples)) === warm)
      .map((view) => ({
        view,
        different: warm ? mismatches(view.samples, samples) : 0,
        distance: (warm ? toneDistance : hueDistance)(center, centerOf(view.samples)),
      }))
      .sort((a, b) => a.different - b.different || a.distance - b.distance)
    const nearest = ranked[0]
    if (!nearest) return this.possible ? this.nearestCenter(center) : null
    if (this.possible) return nearest.view
    if (!warm) return nearest.distance < OTHER_CENTER ? nearest.view : null
    return ranked.find(({ view }) =>
      sameWarmFace(view.samples, samples) || (view === this.last && settling(view.samples, samples)))?.view ?? null
  }
  private nearestCenter(center: Lab): View {
    const distance = (v: View) => hueDistance(center, centerOf(v.samples))
    return this.views.reduce((a, b) => (distance(b) < distance(a) ? b : a))
  }

  private get resolved(): Resolved | null {
    if (!this.complete) return null
    if (this.cached) return this.cached
    const views = this.byName as ByFace<View>
    const classification = classify(FACES.flatMap((f) => views[f].samples.map((s) => s.lab)))
    const letter = (i: number) => this.corrections.get(i) ?? classification.state[i]!
    const assembly = assemble(
      byFace((f) => Array.from({ length: 9 }, (_, cell) => letter(FACES.indexOf(f) * 9 + cell))),
      byFace((f) => views[f].turn),
    )
    // Uma face fixada foi lida na posição padrão: só servem os cubos em que ela é igual à foto.
    const agrees = ({ state }: Layout) => [...this.pinned].every((f) =>
      [...facePart(state, f)].every((color, cell) => color === letter(FACES.indexOf(f) * 9 + cell)))
    const matching = assembly.layouts.filter(agrees)
    const options = matching.length > 0 ? matching : assembly.layouts
    return (this.cached = { ...options[0]!, possible: assembly.possible, options, classification })
  }

  /** Escolhe a face que melhor separa os cubos ainda possíveis. */
  private ask(current: Face) {
    const options = this.resolved?.options ?? []
    if (options.length < 2) {
      this.question = null
      return
    }
    const variety = (f: Face) => new Set(options.map((o) => facePart(o.state, f))).size
    // Prefere uma face que não está à vista: mostrá-la exige uma ação deliberada.
    const score = (f: Face) => variety(f) + (f === current ? -0.5 : 0)
    const face = FACES.reduce((best, f) => (score(f) > score(best) ? f : best))
    if (this.question?.face === face) return
    this.question = { face, up: faceOfIndex(holdingFor(face, 0)[4]!) }
    this.armed = face !== current
  }
  /** O que ainda precisa ser mostrado para haver um só cubo possível. */
  get pending(): Question | null {
    return this.question
  }

  /** As seis faces foram lidas e formam um cubo de verdade. */
  get possible() {
    return this.resolved?.possible ?? false
  }
  /** Leitura completa, coerente e sem dúvida sobre a posição das faces. */
  get finished() {
    return this.possible && this.question === null
  }

  private turnOf(face: Face, view: View): Turn {
    return this.resolved?.turns[face] ?? view.turn
  }

  /** Estado na ordem padrão, com '?' onde falta ler. */
  get state(): string {
    if (this.resolved) return this.resolved.state
    const out: string[] = Array(54).fill(UNKNOWN)
    const palette = this.paletteFor([])
    for (const [face, view] of Object.entries(this.byName) as [Face, View][])
      SEEN_CELLS[face][view.turn]!.forEach((sticker, cell) => {
        out[sticker] = cell === 4 ? face : guess(view.samples[cell]!.lab, palette)
      })
    return out.join('')
  }

  /**
   * Cor esperada de cada face, contando também os adesivos à vista agora. Branco,
   * verde, amarelo e azul vêm do centro lido; vermelho e laranja, de todos os
   * adesivos, porque um centro lido errado trocaria as duas cores.
   */
  paletteFor(visible: readonly Sample[]): ByFace<Lab> {
    const read = (Object.entries(this.byName) as [Face, View][]).filter(([f]) => f !== 'R' && f !== 'L')
    return { ...this.estimate(visible), ...Object.fromEntries(read.map(([f, v]) => [f, centerOf(v.samples)])) }
  }
  private estimate(visible: readonly Sample[] = []): ByFace<Lab> {
    return calibrate([...this.views.flatMap((v) => v.samples), ...visible].map((s) => s.lab))
  }

  get colorNames() {
    return DEFAULT_COLOR_NAMES
  }

  /** Posição na imagem correspondente a um adesivo da ordem padrão. */
  private seenIndex(sticker: number): number | null {
    const face = faceOfIndex(sticker)
    const view = this.byName[face]
    return view ? FACES.indexOf(face) * 9 + SEEN_CELLS[face][this.turnOf(face, view)]!.indexOf(sticker) : null
  }
  sampleAt(sticker: number): Sample | null {
    const seen = this.seenIndex(sticker)
    return seen === null ? null : this.byName[faceOfIndex(sticker)]!.samples[seen % 9]!
  }
  confidenceAt(sticker: number): number | null {
    return this.resolved?.classification.confidence[this.seenIndex(sticker)!] ?? null
  }
  /** Cor de referência de cada adesivo, para reconhecer o cubo depois do escaneamento. */
  get references(): ByFace<Lab> | null {
    return this.resolved?.classification.references ?? null
  }
  get light() {
    return this.resolved?.classification.light ?? null
  }

  correct(sticker: number, color: Face) {
    if (sticker % 9 === 4) throw new Error('Os centros são a referência das cores e não podem ser corrigidos.')
    const seen = this.seenIndex(sticker)
    if (seen === null) return
    this.corrections.set(seen, color)
    this.cached = null
  }
  isCorrected(sticker: number) {
    const seen = this.seenIndex(sticker)
    return seen !== null && this.corrections.has(seen)
  }

  /** Como o cubo está diante da câmera: a última face vista, com o giro já resolvido. */
  get cameraHolding(): Holding {
    if (!this.last || !this.resolved) return this.holding
    const face = this.names[this.views.indexOf(this.last)]!
    return holdingFor(face, this.turnOf(face, this.last))
  }
  userHolding(cameraFacesUser: boolean): Holding {
    return seenByUser(this.cameraHolding, cameraFacesUser)
  }
}
