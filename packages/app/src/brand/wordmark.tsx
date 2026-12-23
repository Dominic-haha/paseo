import { Image } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { artwork } from "./art";
import { isAgentOS } from "./mobile";

export function Wordmark({ height = 18 }: { height?: number }) {
  if (!artwork || !isAgentOS) return null;
  return (
    <>
      <Image
        source={artwork.light}
        resizeMode="contain"
        accessibilityLabel="moodytiger"
        style={[styles.light, styles.size(height)]}
      />
      <Image
        source={artwork.dark}
        resizeMode="contain"
        accessibilityLabel="moodytiger"
        style={[styles.dark, styles.size(height)]}
      />
    </>
  );
}
const styles = StyleSheet.create((theme) => ({
  light: { display: theme.colorScheme === "light" ? "flex" : "none" },
  dark: { display: theme.colorScheme === "dark" ? "flex" : "none" },
  size: (height: number) => ({ width: height * 5.71, height, flexShrink: 1 }),
}));
