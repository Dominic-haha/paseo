import { useCompactTimeAgo } from "@/hooks/use-time-ago";
import { useTranslation } from "react-i18next";

export function useActivityTime(date: Date) {
  const { t } = useTranslation();
  const label = useCompactTimeAgo(date);
  if (label === "now") return t("devices.time.justNow");
  const match = /^(\d+)([mhd])$/.exec(label);
  if (!match) return label;
  const count = Number(match[1]);
  if (match[2] === "m") return t("devices.time.minutesAgo", { count });
  if (match[2] === "h") return t("devices.time.hoursAgo", { count });
  return t("devices.time.daysAgo", { count });
}
