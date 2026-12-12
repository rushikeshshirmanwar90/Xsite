import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/**
 * How much of a Modal bottom sheet the keyboard covers, measured against the
 * sheet's own window (pass onRootLayout to the Modal's root view). Add it as
 * bottom padding so inputs and the main button stay above the keyboard.
 */
export const useKeyboardOverlap = (visible: boolean) => {
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null)
  const [windowHeight, setWindowHeight] = useState(0)

  useEffect(() => {
    if (!visible) return
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setKeyboardTop(e.endCoordinates.screenY)
    )
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardTop(null))
    return () => {
      show.remove()
      hide.remove()
      setKeyboardTop(null)
    }
  }, [visible])

  // If the window already shrank for the keyboard (Android resize), the overlap is 0
  const overlap = keyboardTop === null || windowHeight === 0 ? 0 : Math.max(0, windowHeight - keyboardTop)
  return { overlap, onRootLayout: (h: number) => setWindowHeight(h) }
}
