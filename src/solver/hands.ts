import { CORNER_STICKERS, EDGE_STICKERS } from '../cube/cubies'
import { centerIndex, faceOfIndex, type Face } from '../cube/geometry'
import { applyMove, applyMoves, movesCenters, parseMoves, type MoveBase, type Turns } from '../cube/moves'
import { DEFAULT_COLOR_NAMES } from '../cube/validate'
import type { GuidedMove, Lesson } from '../guide/lesson'

/*
 * O que os métodos para pessoas têm em comum. O amarelo fica em cima e o branco
 * embaixo, então basta virar o cubo para os lados. As letras do estado são
 * cores: 'U' é branco e 'D' é amarelo, onde quer que estejam.
 */
export const WHITE = 'U'
export const YELLOW = 'D'
/** Faces laterais, na ordem em que passam pela frente com o giro y. */
export const SIDES = ['F', 'R', 'B', 'L'] as const
export const side = (i: number) => SIDES[((i % 4) + 4) % 4]!

/** Adesivos de uma peça, na ordem das faces pedidas. */
export function pieceAt(faces: readonly Face[]): number[] {
  const all: readonly (readonly number[])[] = faces.length === 2 ? EDGE_STICKERS : CORNER_STICKERS
  const piece = all.find((stickers) => faces.every((f) => stickers.some((i) => faceOfIndex(i) === f)))!
  return faces.map((f) => piece.find((i) => faceOfIndex(i) === f)!)
}
export const TOP_EDGES = SIDES.map((s) => pieceAt(['U', s]))
export const TOP_CORNERS = SIDES.map((s, i) => pieceAt(['U', s, side(i + 1)]))
export const BOTTOM_CORNERS = SIDES.map((s, i) => pieceAt(['D', s, side(i + 1)]))
export const BOTTOM_EDGES = SIDES.map((s) => pieceAt(['D', s]))
export const MIDDLE_EDGES = SIDES.map((s, i) => pieceAt([s, side(i + 1)]))

/** O cubo com o amarelo em cima, e os giros feitos até aqui. */
export class Hands {
  readonly turns: GuidedMove[] = []

  constructor(public state: string) {
    for (const way of ['', 'x', 'x2', "x'", 'z', "z'"]) {
      const held = applyMoves(state, parseMoves(way))
      if (held[centerIndex('U')] === YELLOW) { this.state = held; return }
    }
  }

  center(face: Face) {
    return this.state[centerIndex(face)] as Face
  }
  /** Cores de uma peça. */
  colors(stickers: readonly number[]) {
    return stickers.map((i) => this.state[i] as Face)
  }
  /** A peça combina com os centros de todas as faces em que está. */
  fits(stickers: readonly number[]) {
    return stickers.every((i) => this.state[i] === this.center(faceOfIndex(i)))
  }

  /** Vira o cubo até a face lateral `i` ficar na frente. A virada em si é planejada depois. */
  face(i: number) {
    const turns = ((i % 4) + 4) % 4
    if (turns > 0) this.state = applyMove(this.state, { base: 'y', turns: turns as Turns })
  }

  turn(base: Face, turns: number, lesson: Lesson, extra: Partial<GuidedMove> = {}) {
    const amount = ((turns % 4) + 4) % 4
    if (amount === 0) return
    const move = { base: this.center(base) as MoveBase, turns: amount as Turns }
    this.turns.push({ ...move, lesson, grip: { up: YELLOW }, ...extra })
    this.state = applyMove(this.state, { base, turns: amount as Turns })
  }
  /** Prepara a camada de cima já na posição da fórmula, e faz a fórmula. */
  formula(text: string, lesson: Lesson, setup = 0) {
    this.turn('U', setup, lesson, { grip: { up: YELLOW, front: this.center('F') } })
    // Presa do começo ao fim: a fórmula sai sempre como está escrita, sem viradas a mais no meio.
    for (const [at, move] of parseMoves(text).entries()) {
      const extra = { formula: true, written: { formula: text, at }, grip: { up: this.center('U'), front: this.center('F') } }
      if (!movesCenters(move)) { this.turn(move.base as Face, move.turns, lesson, extra); continue }
      this.turns.push({ ...move, lesson, ...extra })
      this.state = applyMove(this.state, move)
    }
  }

  copy() {
    const copy = new Hands(this.state)
    copy.turns.push(...this.turns)
    return copy
  }
  /** Fica como uma cópia que foi mais longe. */
  become(other: Hands) {
    this.state = other.state
    if (other !== this) this.turns.splice(0, this.turns.length, ...other.turns)
  }
}

export const name = (...colors: Face[]) => {
  const names = colors.map((c) => DEFAULT_COLOR_NAMES[c])
  return names.length < 2 ? names[0]! : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

/** Repete `step` até ele dizer que acabou. O limite só existe para um erro nosso não travar a página. */
export function repeat(step: () => boolean) {
  for (let i = 0; i < 24; i++) if (!step()) return
  throw new Error('O método não avançou.')
}

/** Girar a mesma face duas vezes seguidas, no fim de uma lição e no começo da outra, parece um erro. */
const SEAM = 4
export const effort = ({ turns }: Hands) => turns.length + SEAM * turns.filter((m, i) => m.base === turns[i - 1]?.base).length

/** Faz cada opção numa cópia e fica com a mais simples. */
export function shortest(hands: Hands, options: readonly ((copy: Hands) => void)[], cost: (hands: Hands) => number = effort) {
  const results = options.map((option) => {
    const copy = hands.copy()
    option(copy)
    return copy
  })
  hands.become(results.reduce((a, b) => (cost(b) < cost(a) ? b : a)))
}

/**
 * Junta giros seguidos da mesma face, na emenda entre duas lições. As fórmulas
 * ficam sempre inteiras, mesmo quando o começo de uma desfaz o fim da outra:
 * encurtadas, ninguém as reconheceria.
 */
export function merge(turns: readonly GuidedMove[]): GuidedMove[] {
  const out: GuidedMove[] = []
  for (const move of turns) {
    const last = out.at(-1)
    if (last?.base !== move.base || last.formula || move.formula) { out.push(move); continue }
    out.pop()
    const sum = (last.turns + move.turns) % 4
    if (sum > 0) out.push({ ...move, turns: sum as Turns })
  }
  return out
}
