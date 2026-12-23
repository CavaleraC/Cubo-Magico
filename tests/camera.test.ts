import { expect, it } from 'vitest'
import { friendlyLabels, oppositeSide } from '../src/camera/camera'

it('traduz os nomes técnicos das câmeras', () => {
  expect(friendlyLabels(['camera2 1, facing front', 'camera2 0, facing back', 'camera2 2, facing back']))
    .toEqual(['Da frente', 'Traseira 1', 'Traseira 2'])
  expect(friendlyLabels(['Câmera Frontal', 'Câmera Traseira'])).toEqual(['Da frente', 'Traseira'])
  expect(friendlyLabels(['HD Webcam C920', ''])).toEqual(['HD Webcam C920', 'Câmera 2'])
})

it('sabe qual é o outro lado do celular', () => {
  expect(oppositeSide('user', '')).toBe('environment')
  expect(oppositeSide('environment', '')).toBe('user')
  expect(oppositeSide(undefined, 'camera2 0, facing back')).toBe('user')
  expect(oppositeSide(undefined, 'Câmera Frontal')).toBe('environment')
  expect(oppositeSide(undefined, 'HD Webcam C920')).toBeNull()
})
