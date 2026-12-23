import {
  CORNER_NAMES, CORNER_STICKERS, EDGE_NAMES, EDGE_STICKERS, parity, readCorners, readEdges, type Placed,
} from './cubies'
import { FACES, centerIndex, faceOfIndex, type Face } from './geometry'
import { UNKNOWN } from './state'

export type ProblemKind =
  | 'incompleto' | 'centros' | 'contagem' | 'peca-impossivel' | 'peca-repetida'
  | 'canto-torcido' | 'meio-invertido' | 'pecas-trocadas'

export interface Problem {
  readonly kind: ProblemKind
  readonly message: string
  /** Adesivos a destacar na tela. */
  readonly stickers: readonly number[]
}

export type Suggestion =
  /** Faces lidas giradas; `fixed` é o estado com elas desviradas. */
  | { readonly kind: 'face-girada'; readonly message: string; readonly faces: readonly Face[]; readonly fixed: string }
  /** Adesivos cuja troca de cor torna o cubo possível. */
  | { readonly kind: 'conferir-adesivos'; readonly message: string; readonly stickers: readonly number[] }
  | { readonly kind: 'reescanear'; readonly message: string; readonly faces: readonly Face[] }
  | { readonly kind: 'desmontado'; readonly message: string }

export type Validation =
  | { readonly valid: true }
  | { readonly valid: false; readonly problems: readonly Problem[]; readonly suggestions: readonly Suggestion[] }

export type ColorNames = Record<Face, string>
export const DEFAULT_COLOR_NAMES: ColorNames = {
  U: 'branco', R: 'vermelho', F: 'verde', D: 'amarelo', L: 'laranja', B: 'azul',
}
export const FACE_NAMES: Record<Face, string> = {
  U: 'de cima', R: 'da direita', F: 'da frente', D: 'de baixo', L: 'da esquerda', B: 'de trás',
}

const joinWords = (words: readonly string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`

/** Ex.: "face de cima", "faces de cima e da direita". */
const nameFaces = (faces: readonly Face[]) =>
  `${faces.length === 1 ? 'face' : 'faces'} ${joinWords(faces.map((f) => FACE_NAMES[f]))}`

const faceList = (stickers: readonly number[]) => [...new Set(stickers.map(faceOfIndex))]
const positionName = (stickers: readonly number[]) =>
  `entre as faces ${joinWords(faceList(stickers).map((f) => FACE_NAMES[f]))}`

function isPermutation(placed: readonly Placed[]) {
  return placed.every((p) => p.piece >= 0) && new Set(placed.map((p) => p.piece)).size === placed.length
}

function invariants(corners: readonly Placed[], edges: readonly Placed[]) {
  const sum = (list: readonly Placed[]) => list.reduce((s, p) => s + p.orientation, 0)
  return {
    twist: sum(corners) % 3,
    flip: sum(edges) % 2,
    oddParity: parity(corners.map((p) => p.piece)) !== parity(edges.map((p) => p.piece)),
  }
}

/** Resposta rápida, sem explicações. Exige os centros na ordem padrão (ver `normalize`). */
export function isPossible(state: string): boolean {
  if (state.length !== 54 || FACES.some((f) => state[centerIndex(f)] !== f)) return false
  const corners = readCorners(state)
  const edges = readEdges(state)
  if (!isPermutation(corners) || !isPermutation(edges)) return false
  const { twist, flip, oddParity } = invariants(corners, edges)
  return twist === 0 && flip === 0 && !oddParity
}

/** Gira só os adesivos de uma face, como se ela tivesse sido fotografada virada. */
export function rotateFaceStickers(state: string, face: Face, quarterTurns: number): string {
  const start = FACES.indexOf(face) * 9
  const out = [...state]
  for (let n = 0; n < quarterTurns; n++) {
    const before = [...out]
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) out[start + r * 3 + c] = before[start + (2 - c) * 3 + r]!
  }
  return out.join('')
}

function withStickers(state: string, changes: readonly (readonly [number, string])[]) {
  const out = [...state]
  for (const [i, color] of changes) out[i] = color
  return out.join('')
}

/** Estados possíveis obtidos desvirando exatamente `count` faces. */
function findRotatedFaces(state: string, count: 1 | 2) {
  const turned = (s: string, face: Face) => [1, 2, 3].map((n) => rotateFaceStickers(s, face, n))
  const found = new Map<string, Face[]>()
  FACES.forEach((a, i) => {
    for (const s of turned(state, a)) {
      if (count === 1) {
        if (isPossible(s)) found.set(s, [a])
        continue
      }
      for (const b of FACES.slice(i + 1)) for (const t of turned(s, b)) if (isPossible(t)) found.set(t, [a, b])
    }
  })
  return found
}

function suggestRotation(state: string, count: 1 | 2): Suggestion | null {
  const found = [...findRotatedFaces(state, count)]
  if (found.length !== 1) return null
  const [fixed, faces] = found[0]!
  const names = joinWords(faces.map((f) => FACE_NAMES[f]))
  const message = count === 1
    ? `A face ${names} parece ter sido escaneada girada. Escaneie de novo essa face, conferindo qual cor fica para cima.`
    : `As faces ${names} parecem ter sido escaneadas giradas. Escaneie de novo essas faces, conferindo qual cor fica para cima.`
  return { kind: 'face-girada', message, faces, fixed }
}

/** Conjuntos de adesivos em que um único engano de leitura explica o problema. */
function findMisreads(state: string, counts: Record<Face, number>): number[][] {
  const indices = [...state].map((_, i) => i).filter((i) => i % 9 !== 4)
  const excess = FACES.filter((f) => counts[f] > 9)
  const missing = FACES.filter((f) => counts[f] < 9)
  if (excess.length === 0) {
    const swaps: number[][] = []
    for (const i of indices)
      for (const j of indices) {
        if (j <= i || state[i] === state[j]) continue
        if (isPossible(withStickers(state, [[i, state[j]!], [j, state[i]!]]))) swaps.push([i, j])
      }
    return swaps
  }
  if (excess.length === 1 && missing.length === 1 && counts[excess[0]!] === 10)
    return indices
      .filter((i) => state[i] === excess[0] && isPossible(withStickers(state, [[i, missing[0]!]])))
      .map((i) => [i])
  return []
}

/** Duas peças repetidas por uma troca de cor geram até 4 explicações; acima disso a dica não ajuda. */
const MAX_CANDIDATES = 4

function suggest(state: string, counts: Record<Face, number>, problems: readonly Problem[]): Suggestion[] {
  // Da explicação mais provável para a menos provável.
  const balanced = FACES.every((f) => counts[f] === 9)
  const oneFace = balanced && suggestRotation(state, 1)
  if (oneFace) return [oneFace]
  const misreads = findMisreads(state, counts)
  if (misreads.length > 0 && misreads.length <= MAX_CANDIDATES) {
    const stickers = [...new Set(misreads.flat())]
    return [{
      kind: 'conferir-adesivos',
      message: `Provavelmente alguma cor foi lida errada. Confira os adesivos destacados (${nameFaces(faceList(stickers))}).`,
      stickers,
    }]
  }
  const twoFaces = balanced && suggestRotation(state, 2)
  if (twoFaces) return [twoFaces]
  const onlyAssembly = problems.every((p) =>
    p.kind === 'canto-torcido' || p.kind === 'meio-invertido' || p.kind === 'pecas-trocadas')
  if (onlyAssembly)
    return [
      { kind: 'reescanear', message: 'Compare o cubo da tela com o seu. Se algum adesivo estiver diferente, corrija-o ou escaneie de novo a face.', faces: [] },
      { kind: 'desmontado', message: 'Se tudo estiver igual, o cubo foi remontado errado ou teve uma peça torcida. Nenhuma sequência de giros resolve isso: é preciso desmontar e encaixar a peça corretamente.' },
    ]
  const faces = faceList(problems.flatMap((p) => p.stickers))
  return [{
    kind: 'reescanear',
    message: faces.length > 0 && faces.length < 6
      ? `Confira ou escaneie de novo: ${nameFaces(faces)}.`
      : 'Há vários adesivos em conflito. É mais rápido escanear o cubo todo de novo, com luz mais uniforme.',
    faces: faces.length > 0 ? faces : FACES,
  }]
}

function pieceProblems(
  label: 'canto' | 'meio', placed: readonly Placed[], slots: readonly (readonly number[])[],
  names: readonly string[], state: string, colors: ColorNames,
): Problem[] {
  const problems: Problem[] = []
  const colorList = (letters: string) => joinWords([...letters].map((c) => colors[c as Face]))
  placed.forEach(({ piece }, slot) => {
    if (piece >= 0) return
    const stickers = slots[slot]!
    const read = stickers.map((i) => state[i]!).join('')
    problems.push({
      kind: 'peca-impossivel',
      message: `O ${label} ${positionName(stickers)} foi lido como ${colorList(read)}. Não existe uma peça assim no cubo.`,
      stickers,
    })
  })
  names.forEach((name, piece) => {
    const where = placed.flatMap((p, slot) => (p.piece === piece ? [slots[slot]!] : []))
    if (where.length < 2) return
    problems.push({
      kind: 'peca-repetida',
      message: `O ${label} ${colorList(name)} aparece ${where.length} vezes, mas só existe um no cubo.`,
      stickers: where.flat(),
    })
  })
  return problems
}

/**
 * Verifica se o cubo pode ser resolvido por giros. Espera os centros na ordem
 * padrão (ver `normalize`); `colors` só afeta os textos.
 */
export function validate(state: string, colors: ColorNames = DEFAULT_COLOR_NAMES): Validation {
  if (state.length !== 54) throw new Error(`O estado precisa ter 54 adesivos, mas tem ${state.length}.`)
  const stray = [...state].find((c) => c !== UNKNOWN && !(FACES as readonly string[]).includes(c))
  if (stray) throw new Error(`Cor desconhecida no estado: "${stray}".`)

  const unread = [...state].flatMap((c, i) => (c === UNKNOWN ? [i] : []))
  if (unread.length > 0) {
    const faces = faceList(unread)
    return {
      valid: false,
      problems: [{
        kind: 'incompleto',
        message: unread.length === 1 ? 'Falta ler 1 adesivo.' : `Faltam ler ${unread.length} adesivos.`,
        stickers: unread,
      }],
      suggestions: [{ kind: 'reescanear', message: `Escaneie: ${nameFaces(faces)}.`, faces }],
    }
  }

  const wrongCenters = FACES.filter((f) => state[centerIndex(f)] !== f)
  if (wrongCenters.length > 0)
    return {
      valid: false,
      problems: [{
        kind: 'centros',
        message: 'As cores dos centros não combinam com as faces. Cada centro precisa ter uma cor diferente.',
        stickers: wrongCenters.map(centerIndex),
      }],
      suggestions: [{ kind: 'reescanear', message: `Escaneie de novo: ${nameFaces(wrongCenters)}.`, faces: wrongCenters }],
    }

  if (isPossible(state)) return { valid: true }

  const counts = Object.fromEntries(FACES.map((f) => [f, [...state].filter((c) => c === f).length])) as Record<Face, number>
  const problems: Problem[] = []
  const unbalanced = FACES.filter((f) => counts[f] !== 9)
  if (unbalanced.length > 0)
    problems.push({
      kind: 'contagem',
      message: `Cada cor precisa aparecer 9 vezes, mas foram lidos ${joinWords(unbalanced.map((f) => `${counts[f]} de ${colors[f]}`))}.`,
      stickers: [],
    })

  const corners = readCorners(state)
  const edges = readEdges(state)
  problems.push(
    ...pieceProblems('canto', corners, CORNER_STICKERS, CORNER_NAMES, state, colors),
    ...pieceProblems('meio', edges, EDGE_STICKERS, EDGE_NAMES, state, colors),
  )

  // Orientação e paridade só fazem sentido quando todas as 20 peças existem.
  if (problems.length === 0) {
    const { twist, flip, oddParity } = invariants(corners, edges)
    if (twist !== 0)
      problems.push({ kind: 'canto-torcido', message: 'Há um canto torcido no lugar: as peças existem, mas a orientação dos cantos é impossível.', stickers: [] })
    if (flip !== 0)
      problems.push({ kind: 'meio-invertido', message: 'Há um meio invertido: as peças existem, mas uma delas está virada ao contrário.', stickers: [] })
    if (oddParity)
      problems.push({ kind: 'pecas-trocadas', message: 'Há duas peças trocadas de lugar entre si, o que não acontece só girando o cubo.', stickers: [] })
  }
  return { valid: false, problems, suggestions: suggest(state, counts, problems) }
}
