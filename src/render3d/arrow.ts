import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Vector3 } from 'three'
import { MOVE_GEOMETRY, type Move } from '../cube/moves'
import { turnAngle } from './model'

/*
 * A seta é uma fita curva da largura da camada, por fora do cubo. Ela fica no
 * lado voltado para quem olha: com raio 2,3, algum ponto da fita sempre passa
 * de 1,5 (a superfície), então o cubo nunca a esconde na visão padrão, nem nos
 * giros da esquerda, de baixo e de trás.
 */
const INNER = 2.22
const OUTER = 2.3
const HALF_WIDTH = 0.19
const HEAD_HALF_WIDTH = 0.42
const HEAD_ANGLE = 0.36
const SEGMENTS = 40

/** Base (u, v) do plano do giro, em que um ângulo positivo leva u até v. */
const PLANE = [
  { u: new Vector3(0, 1, 0), v: new Vector3(0, 0, 1), w: new Vector3(1, 0, 0) },
  { u: new Vector3(0, 0, 1), v: new Vector3(1, 0, 0), w: new Vector3(0, 1, 0) },
  { u: new Vector3(1, 0, 0), v: new Vector3(0, 1, 0), w: new Vector3(0, 0, 1) },
] as const

export interface ArrowPath {
  readonly start: Vector3
  readonly end: Vector3
}

function path(move: Move, left = false) {
  const { axis } = MOVE_GEOMETRY[move.base]
  const direction = Math.sign(turnAngle(move))
  const half = move.turns === 2 ? 1.15 : 0.76
  // No giro de 180°, recua o arco para a ponta não acabar de perfil, atrás do cubo.
  const shift = move.turns === 2 ? 0.25 : 0
  const { u, v, w } = PLANE[axis]
  // Olhando pela esquerda, o meio do arco vem para o canto da esquerda.
  const middle = !left || axis === 0 ? Math.PI / 4 : axis === 1 ? -Math.PI / 4 : (3 * Math.PI) / 4
  const from = middle - direction * (half + shift)
  const length = half * 2
  return {
    length,
    at: (t: number, radius: number, layer: number) => {
      const angle = from + direction * length * t
      return u.clone().multiplyScalar(Math.cos(angle) * radius)
        .addScaledVector(v, Math.sin(angle) * radius)
        .addScaledVector(w, layer)
    },
  }
}

/** Início e ponta da seta, sem a componente do eixo. Usado para testar o sentido. */
export function arrowPath(move: Move): ArrowPath {
  const { at } = path(move)
  return { start: at(0, 1, 0), end: at(1, 1, 0) }
}

interface Size { readonly inner: number; readonly outer: number; readonly grow: number }
const BODY: Size = { inner: INNER, outer: OUTER, grow: 0 }
/** Contorno preto por baixo da seta, para ela se destacar de um adesivo branco. */
const OUTLINE: Size = { inner: INNER - 0.03, outer: INNER - 0.01, grow: 0.055 }

function ribbon(move: Move, left: boolean, layer: number, { inner, outer, grow }: Size): BufferGeometry {
  const { at, length } = path(move, left)
  const headStart = 1 - HEAD_ANGLE / length
  const sections: [t: number, half: number][] = []
  for (let i = 0; i <= SEGMENTS; i++) sections.push([(i / SEGMENTS) * headStart, HALF_WIDTH + grow])
  for (let i = 0; i <= 10; i++) sections.push([headStart + (i / 10) * (1 - headStart), HEAD_HALF_WIDTH * (1 - i / 10) + grow])

  const vertices: number[] = []
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => {
    for (const p of [a, b, c, a, c, d]) vertices.push(p.x, p.y, p.z)
  }
  const corners = ([t, half]: [number, number]) => [
    at(t, outer, layer - half), at(t, outer, layer + half), at(t, inner, layer + half), at(t, inner, layer - half),
  ] as const
  sections.slice(1).forEach((section, i) => {
    const p = corners(sections[i]!)
    const q = corners(section)
    for (let k = 0; k < 4; k++) quad(p[k]!, p[(k + 1) % 4]!, q[(k + 1) % 4]!, q[k]!)
  })
  const tail = corners(sections[0]!)
  quad(...tail)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  return geometry
}

export class TurnArrow {
  readonly root = new Group()
  private readonly material = new MeshLambertMaterial({ color: '#c4c4c4', side: DoubleSide })
  private readonly outline = new MeshBasicMaterial({ color: '#000000', side: DoubleSide })

  /** `left`: o cubo está sendo visto pela esquerda. */
  show(move: Move | null, left = false) {
    for (const child of [...this.root.children] as Mesh[]) {
      child.geometry.dispose()
      this.root.remove(child)
    }
    if (!move) return
    for (const layer of MOVE_GEOMETRY[move.base].layers) {
      this.root.add(new Mesh(ribbon(move, left, layer, BODY), this.material))
      this.root.add(new Mesh(ribbon(move, left, layer, OUTLINE), this.outline))
    }
  }
}
