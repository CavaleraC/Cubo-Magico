export const element = <T extends HTMLElement = HTMLElement>(id: string) => {
  const found = document.getElementById(id)
  if (!found) throw new Error(`Falta o elemento #${id}`)
  return found as T
}

/** Só escreve quando muda, para leitores de tela não repetirem o mesmo aviso. */
export function setText(target: HTMLElement, text: string) {
  if (target.textContent !== text) target.textContent = text
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export const joinWords = (words: readonly string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`

/** Estado da câmera: acertou, está procurando ou precisa de ajuda. */
export type Tone = 'ok' | 'busy' | 'alert'

export function setSignal(box: HTMLElement, status: HTMLElement, [text, tone]: readonly [string, Tone]) {
  // Leitores de tela só anunciam o que muda algo para a pessoa, e não a espera.
  const live = tone === 'busy' ? 'off' : 'polite'
  if (status.getAttribute('aria-live') !== live) status.setAttribute('aria-live', live)
  setText(status, text)
  box.hidden = text === ''
  if (box.dataset.tone !== tone) box.dataset.tone = tone
}

/** Alcance máximo do esmaecido, em px. */
const FADE = 40

/**
 * Esmaece as pontas de uma lista que rola, só do lado em que há itens escondidos.
 * Medido aqui, e não com animação por rolagem do CSS: no Chrome ela fica presa no
 * fim quando a lista deixa de rolar, e esmaeceria itens visíveis.
 */
export function hintOverflow(scroller: HTMLElement): () => void {
  const update = () => {
    const before = Math.max(0, scroller.scrollLeft)
    const after = Math.max(0, scroller.scrollWidth - scroller.clientWidth - before)
    scroller.style.setProperty('--fade-start', `${Math.min(FADE, before)}px`)
    scroller.style.setProperty('--fade-end', `${Math.min(FADE, after)}px`)
  }
  scroller.addEventListener('scroll', update, { passive: true })
  addEventListener('resize', update)
  return update
}
