import { expect, it } from 'vitest'
import { friendlyLabels } from '../src/camera/camera'

it('traduz os nomes técnicos das câmeras', () => {
  expect(friendlyLabels(['camera2 1, facing front', 'camera2 0, facing back', 'camera2 2, facing back']))
    .toEqual(['Da frente', 'Traseira 1', 'Traseira 2'])
  expect(friendlyLabels(['Câmera Frontal', 'Câmera Traseira'])).toEqual(['Da frente', 'Traseira'])
  expect(friendlyLabels(['HD Webcam C920', ''])).toEqual(['HD Webcam C920', 'Câmera 2'])
})
