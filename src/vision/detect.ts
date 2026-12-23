import { familyMap, NONE, PALE, weigh, WHITE, type Evidence } from './evidence'
import type { Pixels } from './sample'

export interface Point { readonly x: number; readonly y: number }

/** Uma face 3x3 na imagem: o centro e os passos de uma coluna e de uma linha. */
export interface Lattice {
  readonly center: Point
  readonly right: Point
  readonly down: Point
}

export interface Detection {
  readonly lattice: Lattice
  /** Quantas das 9 peças têm cor de adesivo. */
  readonly found: number
  /** A imagem basta para dizer que é um cubo, mesmo sem saber que ele estava ali. */
  readonly sure: boolean
}

/** Mancha de cor uniforme, com tamanho equivalente ao de um quadrado. */
interface Blob { readonly x: number; readonly y: number; readonly size: number }

/**
 * Bordas fracas separam peças da mesma cor, em cubos sem moldura preta; bordas
 * fortes ignoram ruído e sombras. Juntar os três níveis cobre os dois casos.
 */
const EDGE_LEVELS = [8, 15, 28] as const
const MIN_CELL = 6
/** Casas sob reflexo que uma face pode ter. */
const MAX_GLARED = 4
/** Variação de tom, em graus, que o ruído da câmera explica. Cada grau além dela exige divisões mais nítidas. */
const NOISE_DRIFT = 2
const SEAMS_PER_DRIFT = 0.15
/** Quantas grades passam para o ajuste fino. */
const FINALISTS = 6
/** Quanto vale, na escolha entre duas grades, a face estar perto da câmera. */
const NEAR = 0.5
const MAX_TILT = Math.tan((32 * Math.PI) / 180)

function edgeMap({ data, width, height }: Pixels): Uint8Array {
  const edges = new Uint8Array(width * height).fill(255)
  const row = width * 4
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4
      let strongest = 0
      for (let k = 0; k < 3; k++) {
        const h = Math.abs(data[i + 4 + k]! - data[i - 4 + k]!)
        const v = Math.abs(data[i + row + k]! - data[i - row + k]!)
        if (h > strongest) strongest = h
        if (v > strongest) strongest = v
      }
      edges[y * width + x] = strongest
    }
  return edges
}

/** Regiões lisas com forma compacta, em qualquer rotação. */
function findBlobs(edges: Uint8Array, width: number, height: number, level: number, maxSize = height / 2.4): Blob[] {
  const seen = new Uint8Array(edges.length)
  const stack = new Int32Array(edges.length)
  const blobs: Blob[] = []
  for (let start = 0; start < edges.length; start++) {
    if (seen[start] || edges[start]! >= level) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    let n = 0
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0
    while (top > 0) {
      const p = stack[--top]!
      const x = p % width
      const y = (p - x) / width
      n++
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y
      // O contorno da imagem vale 255, então os vizinhos nunca saem dela.
      for (const q of [p - 1, p + 1, p - width, p + width])
        if (!seen[q] && edges[q]! < level) { seen[q] = 1; stack[top++] = q }
    }
    const size = Math.sqrt(n)
    if (size < MIN_CELL * 0.6 || size > maxSize) continue
    const x = sx / n
    const y = sy / n
    const a = sxx / n - x * x
    const b = syy / n - y * y
    const c = sxy / n - x * y
    const spread = Math.hypot((a - b) / 2, c)
    const major = (a + b) / 2 + spread
    const minor = (a + b) / 2 - spread
    // Um quadrado cheio tem variância lado²/12 nos dois eixos.
    if (minor <= 0 || major / minor > 2.1 || n / (12 * Math.sqrt(major * minor)) < 0.8) continue
    blobs.push({ x, y, size })
  }
  return blobs
}

const at = ({ center, right, down }: Lattice, column: number, row: number): Point => ({
  x: center.x + column * right.x + row * down.x,
  y: center.y + column * right.y + row * down.y,
})
export { at as latticePoint }

const pitchOf = ({ right, down }: Lattice) => Math.sqrt(Math.abs(right.x * down.y - right.y * down.x))

/** A mancha tem o tamanho de uma peça? As bordas consomem alguns pixels em volta. */
const fits = (size: number, pitch: number) => size > pitch * 0.5 - 2 && size < pitch * 1.03

interface Match { readonly cells: Map<number, Blob>; readonly error: number }

/** Associa manchas às nove casas; cada casa fica com a mais próxima do seu centro. */
function match(lattice: Lattice, blobs: readonly Blob[]): Match {
  const { center, right, down } = lattice
  const determinant = right.x * down.y - right.y * down.x
  const pitch = pitchOf(lattice)
  const cells = new Map<number, Blob>()
  const errors = new Map<number, number>()
  for (const blob of blobs) {
    const dx = blob.x - center.x
    const dy = blob.y - center.y
    if (Math.abs(dx) + Math.abs(dy) > pitch * 4 || !fits(blob.size, pitch)) continue
    const column = (dx * down.y - dy * down.x) / determinant
    const row = (dy * right.x - dx * right.y) / determinant
    const c = Math.round(column)
    const r = Math.round(row)
    if (Math.abs(c) > 1 || Math.abs(r) > 1) continue
    const error = Math.hypot(column - c, row - r)
    const key = (r + 1) * 3 + c + 1
    if (error > 0.24 || error >= (errors.get(key) ?? Infinity)) continue
    errors.set(key, error)
    cells.set(key, blob)
  }
  return { cells, error: [...errors.values()].reduce((s, e) => s + e, 0) }
}

/** Ajusta a grade às manchas por mínimos quadrados, com inclinação livre. */
function refine(lattice: Lattice, cells: ReadonlyMap<number, Blob>): Lattice {
  // Resolve posição = centro + coluna·right + linha·down para x e y.
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const bx = [0, 0, 0]
  const by = [0, 0, 0]
  for (const [key, blob] of cells) {
    const v = [1, (key % 3) - 1, Math.floor(key / 3) - 1]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i]![j]! += v[i]! * v[j]!
      bx[i]! += v[i]! * blob.x
      by[i]! += v[i]! * blob.y
    }
  }
  const det = (a: number[][]) =>
    a[0]![0]! * (a[1]![1]! * a[2]![2]! - a[1]![2]! * a[2]![1]!) -
    a[0]![1]! * (a[1]![0]! * a[2]![2]! - a[1]![2]! * a[2]![0]!) +
    a[0]![2]! * (a[1]![0]! * a[2]![1]! - a[1]![1]! * a[2]![0]!)
  const d = det(m)
  if (Math.abs(d) < 1) return lattice
  const solve = (b: number[]) => [0, 1, 2].map((k) => det(m.map((r, i) => r.map((v, j) => (j === k ? b[i]! : v)))) / d)
  const [x, y] = [solve(bx), solve(by)]
  return { center: { x: x[0]!, y: y[0]! }, right: { x: x[1]!, y: y[1]! }, down: { x: x[2]!, y: y[2]! } }
}

/** A grade continua parecendo a face de um cubo, e não um paralelogramo qualquer? */
function plausible({ right, down }: Lattice): boolean {
  const a = Math.hypot(right.x, right.y)
  const b = Math.hypot(down.x, down.y)
  const cosine = Math.abs(right.x * down.x + right.y * down.y) / (a * b)
  return Math.min(a, b) >= MIN_CELL && Math.max(a, b) / Math.min(a, b) < 1.4 && cosine < 0.3
}

/** Grades sugeridas por pares de quadrados do mesmo tamanho. */
function fromPairs(pixels: Pixels, consider: (lattice: Lattice) => void) {
  const { width, height } = pixels
  const edges = edgeMap(pixels)
  const blobs = EDGE_LEVELS.flatMap((level) => findBlobs(edges, width, height, level))
  const tried = new Set<string>()
  const best: { lattice: Lattice; match: Match }[] = []
  for (let i = 0; i < blobs.length; i++)
    for (let j = 0; j < blobs.length; j++) {
      const a = blobs[i]!
      const b = blobs[j]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      // Só pares da esquerda para a direita: a outra ordem daria a mesma grade.
      if (dx <= 0 || Math.abs(dy) > dx * MAX_TILT) continue
      const distance = Math.hypot(dx, dy)
      if (Math.max(a.size, b.size) > Math.min(a.size, b.size) * 1.5) continue
      for (const steps of [1, 2]) {
        const pitch = distance / steps
        if (pitch < MIN_CELL || !fits(a.size, pitch) || !fits(b.size, pitch)) continue
        const right = { x: dx / steps, y: dy / steps }
        const down = { x: -right.y, y: right.x }
        for (let row = -1; row <= 1; row++)
          for (let column = -1; column <= 1; column++) {
            const center = { x: a.x - column * right.x - row * down.x, y: a.y - column * right.y - row * down.y }
            const step = pitch / 4
            const key = [center.x / step, center.y / step, right.x / 2, right.y / 2].map(Math.round).join()
            if (tried.has(key)) continue
            tried.add(key)
            const lattice = { center, right, down }
            const found = match(lattice, blobs)
            if (found.cells.size >= 4) best.push({ lattice, match: found })
          }
      }
    }
  best.sort((p, q) => q.match.cells.size - p.match.cells.size || p.match.error - q.match.error)
  for (const { lattice, match: found } of best.slice(0, 40)) {
    consider(lattice)
    const refined = refine(lattice, found.cells)
    if (plausible(refined)) consider(refined)
  }
}

/**
 * Grades sugeridas por manchas de cor. Peças vizinhas da mesma cor podem se
 * fundir numa mancha só; o tamanho dela ainda é um número inteiro de casas.
 */
function fromPatches(families: Uint8Array, width: number, height: number, consider: (lattice: Lattice) => void) {
  const seen = new Uint8Array(families.length)
  const stack = new Int32Array(families.length)
  const low = new Int32Array(height)
  const high = new Int32Array(height)
  for (let start = 0; start < families.length; start++) {
    const family = families[start]!
    if (seen[start] || family === NONE || family === WHITE || family === PALE) continue
    low.fill(width)
    high.fill(-1)
    let top = 0
    let n = 0
    stack[top++] = start
    seen[start] = 1
    while (top > 0) {
      const p = stack[--top]!
      const x = p % width
      const y = (p - x) / width
      n++
      if (x < low[y]!) low[y] = x
      if (x > high[y]!) high[y] = x
      const visit = (q: number) => { if (!seen[q] && families[q] === family) { seen[q] = 1; stack[top++] = q } }
      if (x > 0) visit(p - 1)
      if (x < width - 1) visit(p + 1)
      if (y > 0) visit(p - width)
      if (y < height - 1) visit(p + width)
    }
    if (n < MIN_CELL * MIN_CELL) continue

    // O menor retângulo que contém a mancha dá a inclinação dela.
    let box: { area: number; cos: number; sin: number; u0: number; u1: number; v0: number; v1: number } | null = null
    for (let degrees = -32; degrees <= 32; degrees += 4) {
      const cos = Math.cos((degrees * Math.PI) / 180)
      const sin = Math.sin((degrees * Math.PI) / 180)
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
      for (let y = 0; y < height; y++) {
        if (high[y]! < 0) continue
        for (const x of [low[y]!, high[y]!]) {
          const u = x * cos + y * sin
          const v = y * cos - x * sin
          if (u < u0) u0 = u
          if (u > u1) u1 = u
          if (v < v0) v0 = v
          if (v > v1) v1 = v
        }
      }
      const area = (u1 - u0 + 1) * (v1 - v0 + 1)
      if (!box || area < box.area * 0.98) box = { area, cos, sin, u0, u1, v0, v1 }
    }
    const { cos, sin, u0, u1, v0, v1 } = box!
    const w = u1 - u0 + 1
    const h = v1 - v0 + 1
    for (let columns = 1; columns <= 3; columns++)
      for (let rows = 1; rows <= 3; rows++) {
        const a = w / columns
        const b = h / rows
        if (Math.min(a, b) < MIN_CELL || Math.max(a, b) > Math.min(a, b) * 1.3 || Math.max(a, b) > height / 2.6) continue
        const pitch = (a + b) / 2
        for (let c = 0; c + columns <= 3; c++)
          for (let r = 0; r + rows <= 3; r++) {
            const u = (u0 + u1) / 2 + (1.5 - c - columns / 2) * pitch
            const v = (v0 + v1) / 2 + (1.5 - r - rows / 2) * pitch
            consider({
              center: { x: u * cos - v * sin, y: u * sin + v * cos },
              right: { x: pitch * cos, y: pitch * sin }, down: { x: -pitch * sin, y: pitch * cos },
            })
          }
      }
  }
}

const inside = (lattice: Lattice, width: number, height: number) =>
  ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).every(([c, r]) => {
    const p = at(lattice, c, r)
    return p.x >= 0 && p.y >= 0 && p.x < width && p.y < height
  })

/** Desloca, gira e estica a grade aos poucos, enquanto a imagem a confirmar melhor. */
function settle(lattice: Lattice, evidence: Evidence, measure: (lattice: Lattice) => Evidence) {
  for (const size of [0.1, 0.05, 0.025]) {
    for (let round = 0; round < 4; round++) {
      const step = size * pitchOf(lattice)
      const before = evidence.total
      for (const part of ['center', 'right', 'down'] as const)
        for (const axis of ['x', 'y'] as const)
          for (const sign of [1, -1]) {
            const next = { ...lattice, [part]: { ...lattice[part], [axis]: lattice[part][axis] + sign * step } }
            if (!plausible(next)) continue
            const found = measure(next)
            if (found.total > evidence.total) { lattice = next; evidence = found }
          }
      if (evidence.total <= before) break
    }
  }
  return { lattice, evidence }
}

/** A grade é a continuação da anterior: mesmo lugar e tamanho parecido? */
export function continues(lattice: Lattice, last: Lattice, reach = 1.5) {
  const scale = pitchOf(lattice) / pitchOf(last)
  return scale > 0.7 && scale < 1.4 && Math.hypot(lattice.center.x - last.center.x, lattice.center.y - last.center.y) < pitchOf(last) * reach
}

/** A imagem confirma um cubo nesta grade? Onde ele já estava, basta um pouco menos. */
function convincing({ cells, glared, drift, outline, weakest, seams, families }: Evidence, known: boolean) {
  // Meia face sobre o fundo claro parece um reflexo. Com uma cor só, nada mais desfaz a confusão.
  if (glared > (families > 1 ? MAX_GLARED : 1)) return false
  // Uma roupa colorida também tem manchas de cor de adesivo, mas elas mudam aos poucos, sem divisões.
  if (seams < (drift - NOISE_DRIFT) * SEAMS_PER_DRIFT) return false
  if (known) return cells >= 7 && outline > 0.5 && weakest > 0.2 && (families > 1 ? seams > 0.25 : outline > 0.65)
  return cells >= 8 && outline > 0.6 && weakest > 0.3 && seams > (families > 1 ? 0.35 : 0.5)
}

/**
 * Procura uma face do cubo em qualquer lugar da imagem. Quadrados e manchas de
 * cor sugerem grades; vence a que a imagem melhor confirma, casa por casa.
 * `last` é onde o cubo estava há pouco. Com `wide`, procura na imagem toda mesmo
 * que haja um cubo ali: pode ser um objeto parecido, e o cubo de verdade estar em outro lugar.
 */
export function detectFace(pixels: Pixels, last: Lattice | null = null, wide = false): Detection | null {
  const { width, height } = pixels
  const families = familyMap(pixels)
  const measure = (lattice: Lattice) => weigh(pixels, families, lattice)
  // Acompanhar o cubo já encontrado é bem mais barato do que procurar de novo.
  if (last && !wide && inside(last, width, height)) {
    const { lattice, evidence } = settle(last, measure(last), measure)
    if (convincing(evidence, false) && inside(lattice, width, height)) return { lattice, found: evidence.cells, sure: true }
  }
  const candidates: { lattice: Lattice; evidence: Evidence }[] = []
  const consider = (lattice: Lattice) => {
    if (!inside(lattice, width, height)) return
    const evidence = measure(lattice)
    if (evidence.cells >= 5) candidates.push({ lattice, evidence })
  }
  if (last) consider(last)
  fromPatches(families, width, height, consider)
  fromPairs(pixels, consider)

  // Finalistas diferentes entre si: variações da mesma grade levam ao mesmo ajuste.
  candidates.sort((p, q) => q.evidence.total - p.evidence.total)
  const finalists: typeof candidates = []
  for (const candidate of candidates) {
    if (finalists.length === FINALISTS) break
    if (!finalists.some((f) => continues(candidate.lattice, f.lattice, 0.3))) finalists.push(candidate)
  }
  let best: { lattice: Lattice; evidence: Evidence; score: number } | null = null
  for (const finalist of finalists) {
    const { lattice, evidence } = settle(finalist.lattice, finalist.evidence, measure)
    const known = last !== null && continues(lattice, last, 3)
    // O cubo na mão ocupa mais espaço na imagem do que objetos do fundo.
    const score = evidence.total + (known ? 0.15 : 0) + NEAR * Math.min(1, pitchOf(lattice) / (height * 0.1))
    if ((!best || score > best.score) && inside(lattice, width, height) && convincing(evidence, known)) best = { lattice, evidence, score }
  }
  return best && { lattice: best.lattice, found: best.evidence.cells, sure: convincing(best.evidence, false) }
}

/** Recorta a face, desfazendo posição, tamanho e inclinação. */
export function rectify({ data, width, height }: Pixels, lattice: Lattice, size = 96): Pixels {
  const out = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p = at(lattice, ((x + 0.5) / size) * 3 - 1.5, ((y + 0.5) / size) * 3 - 1.5)
      const px = Math.min(width - 1, Math.max(0, Math.round(p.x)))
      const py = Math.min(height - 1, Math.max(0, Math.round(p.y)))
      const from = (py * width + px) * 4
      out.set(data.subarray(from, from + 4), (y * size + x) * 4)
    }
  return { data: out, width: size, height: size }
}
