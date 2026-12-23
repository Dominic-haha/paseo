import { Platform } from "react-native";
import { useViewportSnapshot } from "@/shell-layout/viewport-context";

// A landscape keyboard used 301 of 480 dp in device tests, covering the
// input below the header. Leave short windows to the system editor.
const MIN_INLINE_HEIGHT = 600;
export function useInlineKeyboardProps() {
  const { height } = useViewportSnapshot();
  return Platform.OS === "android"
    ? { disableFullscreenUI: height >= MIN_INLINE_HEIGHT }
    : undefined;
}
