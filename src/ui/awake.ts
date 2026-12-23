let wanted = false
let lock: WakeLockSentinel | null = null

async function acquire() {
  if (!wanted || lock || document.visibilityState !== 'visible') return
  try {
    const next = await navigator.wakeLock?.request('screen')
    if (!next) return
    // A tela pode ter mudado enquanto o navegador respondia.
    if (!wanted || lock) return void next.release()
    lock = next
    next.addEventListener('release', () => { if (lock === next) lock = null })
  } catch {
    // Sem suporte ou com pouca bateria: a tela apaga no tempo normal.
  }
}

/** Impede a tela do celular de apagar enquanto a pessoa está com as mãos no cubo. */
export function keepAwake(on: boolean) {
  wanted = on
  if (on) void acquire()
  else {
    void lock?.release()
    lock = null
  }
}

// O sistema solta a trava quando a página sai da frente.
document.addEventListener('visibilitychange', () => void acquire())
