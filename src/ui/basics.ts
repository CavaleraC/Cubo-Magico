import { parseMoves } from '../cube/moves'
import { describeMove } from '../guide/describe'
import { element } from './dom'

/** Cada tipo de peça, com as casas de uma face em que ele aparece. */
const PIECES: readonly (readonly [name: string, text: string, cells: readonly number[]])[] = [
  ['Centro', 'Tem uma cor e nunca muda de lugar. Ele diz a cor da face.', [4]],
  ['Meio', 'Tem duas cores e fica entre duas quinas. São 12.', [1, 3, 5, 7]],
  ['Quina', 'Tem três cores e fica na ponta do cubo. São 8.', [0, 2, 6, 8]],
]
/** Exemplos na ordem em que aparecem para quem começa. */
const LETTERS = ['R', "R'", 'R2', 'L', 'U', 'D', 'F', 'B', 'y', 'x']

let filled = false
function fill() {
  filled = true
  element('basics-pieces').append(...PIECES.map(([name, text, cells]) => {
    const item = document.createElement('li')
    const face = document.createElement('span')
    face.className = 'mini-face'
    face.setAttribute('aria-hidden', 'true')
    for (let i = 0; i < 9; i++) {
      const cell = document.createElement('i')
      cell.toggleAttribute('data-on', cells.includes(i))
      face.append(cell)
    }
    const words = document.createElement('p')
    const strong = document.createElement('strong')
    strong.textContent = name
    words.append(strong, ` ${text}`)
    item.append(face, words)
    return item
  }))
  element('basics-letters').append(...LETTERS.map((letter) => {
    const row = document.createElement('div')
    const [term, value] = [document.createElement('dt'), document.createElement('dd')]
    term.textContent = letter
    value.textContent = describeMove(parseMoves(letter)[0]!)
    row.append(term, value)
    return row
  }))
}

/** Explica os nomes das peças e a notação dos giros. */
export function showBasics() {
  if (!filled) fill()
  const dialog = element<HTMLDialogElement>('basics')
  // Um toque fora do conteúdo também fecha.
  dialog.onclick = (event) => { if (event.target === dialog) dialog.close() }
  dialog.showModal()
}
