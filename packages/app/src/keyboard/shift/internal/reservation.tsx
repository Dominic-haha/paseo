import { useContext, useMemo, type ReactNode } from "react";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import {
  KeyboardShiftContext,
  KeyboardTargetShiftContext,
  KeyboardTranslationContext,
  useKeyboardShift,
} from "./context";
import { resolveKeyboardLift } from "./policy";

/**
 * The space the keyboard covers, as a block sized by the keyboard's start and end events
 * (`layoutShift`), never per frame. It ends a stationary frame whose footer rides a
 * `KeyboardTranslateView`, so the frame's content shrinks above the keyboard (the fullscreen
 * composer).
 */
export function KeyboardReservation() {
  const { layoutShift } = useKeyboardShift();
  const reservation = useAnimatedStyle(() => ({ height: layoutShift.value }));
  return <Animated.View style={reservation} />;
}

/**
 * The far end of an inverted list inside a `KeyboardTranslateView`, sized every frame to the
 * view's lift: the part of the list the lift pushes past the top of a clipping frame. With it, the
 * list's far-end rows scroll into view while the keyboard is up.
 *
 * An inverted list's offset counts from its near end, so growing this block moves no row. As it
 * shrinks with the keyboard, the scroll view clamps its offset in the same layout pass, so the
 * far-end rows hold at the top edge in the frame the lift changes. Correcting the offset with a
 * scroll command instead lands a frame after the lift on Android, and the rows dip.
 */
export function KeyboardLiftReservation() {
  const { shift } = useKeyboardShift();
  const { translation } = useContext(KeyboardTranslationContext);
  const reservation = useAnimatedStyle(() => ({
    height: resolveKeyboardLift({ shift: shift.value, ...translation }),
  }));
  return <Animated.View style={reservation} />;
}

// A grid reserves the keyboard once. Individual docks can sit halfway up the screen,
// so applying the window lift (and remembering that height) in each dock hides its editor.
export function KeyboardReservedContent({ children }: { children: ReactNode }) {
  const { bottomInset, isMoving } = useKeyboardShift();
  const zero = useSharedValue(0);
  const stationary = useMemo(
    () => ({ shift: zero, layoutShift: zero, isMoving, bottomInset }),
    [zero, bottomInset, isMoving],
  );
  return (
    <>
      <KeyboardShiftContext.Provider value={stationary}>
        <KeyboardTargetShiftContext.Provider value={0}>
          {children}
        </KeyboardTargetShiftContext.Provider>
      </KeyboardShiftContext.Provider>
      <KeyboardReservation />
    </>
  );
}
