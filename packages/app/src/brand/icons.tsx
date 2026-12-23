import { memo } from "react";
import Svg, { Path } from "react-native-svg";
import { withUnistyles } from "react-native-unistyles";
import { foregroundIconColorMapping } from "@/components/ui/icon-color";
const paths = {
  add: "M5 12h14M12 5v14",
  back: "M14 5l-7 7 7 7",
  check: "M4 3.5h16v13H10l-5 4v-4H4zM8 10l3 3 5-6",
  close: "M6 6l12 12M6 18L18 6",
  find: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M16 16l5 5",
  focus: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
  hand: "M14 4H4a1 1 0 0 0-1 1v10h3v4l4-4h2M12 10h9l-4-4M21 10l-4 4",
  list: "M3 5h18v14H3z M9 5v14 M5.5 9h1 M5.5 12h1",
  send: "M12 20V4m-7 7 7-7 7 7",
  split: "M3 4.5h7v15H3zM14 4.5h7v15h-7z",
  switch: "M3 8h17l-4-4M21 16H4l4 4",
  sync: "M4 11a8 8 0 0 1 14-4l2 2V4M20 9h-5M20 13a8 8 0 0 1-14 4l-2-2v5M4 15h5",
  talk: "M3 4h18v13H10l-5 4v-4H3zM7 9h10M7 12h6",
};
export type SymbolName = keyof typeof paths;
function SymbolPath({
  name,
  size = 21,
  color,
}: {
  name: SymbolName;
  size?: number;
  color?: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={paths[name]} />
    </Svg>
  );
}
export const TintedIcon = withUnistyles(SymbolPath);
export const MobileIcon = withUnistyles(SymbolPath, foregroundIconColorMapping);
function buttonIcon(name: SymbolName) {
  return memo(function MobileAction({ size, color }: { size: number; color: string }) {
    return <SymbolPath size={size} color={color} name={name} />;
  });
}
export const SplitIcon = buttonIcon("split");
export const ExpandIcon = buttonIcon("focus");
export const CloseIcon = buttonIcon("close");
export const HistoryIcon = buttonIcon("hand");
export const NewIcon = buttonIcon("add");
export const SyncIcon = buttonIcon("sync");
