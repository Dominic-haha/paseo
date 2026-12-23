import Constants from "expo-constants";

/** F-Droid build without proprietary camera or notification dependencies. */
export const isFdroidBuild = Constants.expoConfig?.extra?.fdroidBuild === true;

/** Locally signed iPhone preview without an APNs entitlement. */
export const isIosPersonalTeam = Constants.expoConfig?.extra?.iosPersonalTeam === true;

/** Production-like Android build with local profiling enabled. */
export const isProfileBuild = Constants.expoConfig?.extra?.profileBuild === true;
