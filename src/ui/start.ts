import { element, setText } from './dom'

/**
 * Pergunta como resolver antes de começar. Nada vem marcado: o guia só abre
 * depois que a pessoa escolhe. As opções são as mesmas dos Ajustes.
 */
export function askHow(onStart: () => void, onCancel: () => void = () => undefined) {
  const dialog = element<HTMLDialogElement>('start')
  const help = element('start-help')
  const go = element<HTMLButtonElement>('start-go')
  const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')]
  const chosen = (attribute: string) => radios.find((radio) => radio.checked && radio.hasAttribute(attribute))?.value
  const update = () => {
    const method = chosen('data-method')
    // O caminho do computador não tem fórmulas para praticar.
    const teaches = method !== undefined && method !== 'curto'
    if (help.hidden && teaches) {
      help.hidden = false
      help.scrollIntoView({ block: 'nearest' })
    } else help.hidden = !teaches
    const missing = !method ? 'Escolha o método' : teaches && !chosen('data-help') ? 'Escolha a ajuda' : ''
    go.disabled = missing !== ''
    setText(go, missing || 'Começar')
  }
  for (const radio of radios) radio.checked = false
  dialog.onchange = update
  dialog.onclick = (event) => { if (event.target === dialog) dialog.close() }
  element('start-close').onclick = () => dialog.close()
  dialog.onclose = () => (dialog.returnValue ? onStart() : onCancel())
  dialog.returnValue = ''
  update()
  dialog.showModal()
  dialog.scrollTop = 0
}
