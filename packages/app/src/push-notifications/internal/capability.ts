export function resolveSupportsPushNotifications(
  platformOs: string,
  isFdroid: boolean,
  iosPersonalTeam = false,
): boolean {
  if (platformOs === "ios" && iosPersonalTeam) return false;
  return (platformOs === "ios" || platformOs === "android") && !isFdroid;
}
