/** Curva cubic-bezier do CSS, para usar os mesmos valores no 3D e na interface. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let low = 0
    let high = 1
    for (let i = 0; i < 20; i++) {
      const middle = (low + high) / 2
      if (at(x1, x2, middle) < x) low = middle
      else high = middle
    }
    return at(y1, y2, (low + high) / 2)
  }
}

export const easeOut = cubicBezier(0.23, 1, 0.32, 1)
export const easeInOut = cubicBezier(0.77, 0, 0.175, 1)
