import type { Move, MoveBase } from '../cube/moves'

/** O que gira e para onde vai no sentido horário e no anti-horário, do ponto de vista de quem segura. */
const TEXT: Record<MoveBase, { what: string; clockwise: string; counter: string }> = {
  R: { what: 'Gire a face direita', clockwise: 'para cima', counter: 'para baixo' },
  L: { what: 'Gire a face esquerda', clockwise: 'para baixo', counter: 'para cima' },
  U: { what: 'Gire a face de cima', clockwise: 'para a esquerda', counter: 'para a direita' },
  D: { what: 'Gire a face de baixo', clockwise: 'para a direita', counter: 'para a esquerda' },
  F: { what: 'Gire a face da frente', clockwise: 'com o topo indo para a direita', counter: 'com o topo indo para a esquerda' },
  B: { what: 'Gire a face de trás', clockwise: 'com o topo indo para a esquerda', counter: 'com o topo indo para a direita' },
  Rw: { what: 'Gire juntas a face direita e a camada do meio', clockwise: 'para cima', counter: 'para baixo' },
  Fw: { what: 'Gire juntas a face da frente e a camada atrás dela', clockwise: 'com o topo indo para a direita', counter: 'com o topo indo para a esquerda' },
  M: { what: 'Gire só a camada do meio, entre a esquerda e a direita,', clockwise: 'para baixo', counter: 'para cima' },
  S: { what: 'Gire só a camada do meio, entre a frente e a de trás,', clockwise: 'com o topo indo para a direita', counter: 'com o topo indo para a esquerda' },
  x: { what: 'Vire o cubo inteiro', clockwise: 'para cima', counter: 'para baixo' },
  y: { what: 'Vire o cubo inteiro', clockwise: 'para a esquerda', counter: 'para a direita' },
  z: { what: 'Vire o cubo inteiro', clockwise: 'com o topo indo para a direita', counter: 'com o topo indo para a esquerda' },
}

/**
 * Virada do cubo pelo resultado, para quem o mostra a uma câmera: "direita" é
 * ambíguo, porque o lado voltado para a pessoa e o lado que ela mostra vão para
 * sentidos opostos.
 */
export function describeRotation({ base, turns }: Move, cameraFacesUser: boolean): string {
  if (turns === 2) return 'É meia-volta: vire sempre para o mesmo lado, passando por outra face no caminho.'
  if (base === 'z') return `O topo vai para a ${turns === 1 ? 'direita' : 'esquerda'}.`
  const ways = base === 'y' ? ['a esquerda', 'a direita'] : ['cima', 'baixo']
  const [near, far] = turns === 1 ? ways : [...ways].reverse()
  return cameraFacesUser ? `No vídeo, a face que você vê vai para ${far}.` : `A face que a câmera vê vai para ${near}.`
}

/** Ex.: "Gire a face direita para cima, 90°". */
export function describeMove({ base, turns }: Move): string {
  const { what, clockwise, counter } = TEXT[base]
  if (turns === 2) {
    const direction = base === 'x' ? ', de cabeça para baixo' : base === 'y' ? ', trocando frente e trás' : ''
    return `${what} meia-volta${direction}, 180°`
  }
  return `${what} ${turns === 1 ? clockwise : counter}, 90°`
}
