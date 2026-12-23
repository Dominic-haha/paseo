import { router } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { MobileIcon } from "@/brand/icons";
import { ink } from "@/brand/mobile";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useViewportSnapshot } from "@/shell-layout/viewport-context";

interface Props {
  pending: boolean;
  count: number;
  onSelect: (pending: boolean) => void;
  closeSidebar: () => void;
}

export function AgentBar({ pending, count, onSelect, closeSidebar }: Props) {
  const { t } = useTranslation();
  const { safeArea } = useViewportSnapshot();
  const chats = useCallback(() => onSelect(false), [onSelect]);
  const requests = useCallback(() => onSelect(true), [onSelect]);
  const split = useCallback(() => {
    Keyboard.dismiss();
    closeSidebar();
    router.navigate("/control-center");
  }, [closeSidebar]);
  return (
    <View style={styles.bar(safeArea.bottom, safeArea.left, safeArea.right)}>
      <PressHighlight
        accessibilityRole="tab"
        aria-selected={!pending}
        testID="mobile-chats"
        onPress={chats}
        style={styles.action}
        highlightStyle={styles.highlight}
      >
        <MobileIcon name="talk" />
        <Text style={[styles.label, !pending && styles.current]} numberOfLines={1}>
          {t("controlCenter.chats")}
        </Text>
        {!pending ? <View style={styles.line} /> : null}
      </PressHighlight>
      <PressHighlight
        accessibilityRole="tab"
        aria-selected={pending}
        testID="mobile-pending"
        onPress={requests}
        style={styles.action}
        highlightStyle={styles.highlight}
      >
        <MobileIcon name="check" />
        <Text style={[styles.label, pending && styles.current]} numberOfLines={1}>
          {t("controlCenter.pending")}
        </Text>
        {count > 0 ? <Text style={styles.badge}>{count > 99 ? "99+" : count}</Text> : null}
        {pending ? <View style={styles.line} /> : null}
      </PressHighlight>
      <PressHighlight
        accessibilityRole="button"
        testID="sidebar-mobile-control-center"
        onPress={split}
        style={styles.action}
        highlightStyle={styles.highlight}
      >
        <MobileIcon name="split" />
        <Text style={styles.label} numberOfLines={1}>
          {t("controlCenter.split")}
        </Text>
      </PressHighlight>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  bar: (bottom: number, left: number, right: number) => ({
    paddingBottom: bottom,
    paddingStart: left,
    paddingEnd: right,
    borderTopWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
    flexDirection: "row",
  }),
  action: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    gap: theme.spacing[1],
    alignItems: "center",
    justifyContent: "center",
    minHeight: 56,
    paddingHorizontal: theme.spacing[1],
  },
  label: { flexShrink: 1, fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  current: { color: theme.colors.foreground, fontWeight: theme.fontWeight.semibold },
  badge: {
    backgroundColor: ink.tangerine,
    color: ink.midnight,
    paddingHorizontal: 5,
    borderRadius: 10,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.sm,
  },
  line: { position: "absolute", top: 0, width: 24, height: 2, backgroundColor: ink.tangerine },
  highlight: { backgroundColor: theme.colors.surfaceSelected },
}));
