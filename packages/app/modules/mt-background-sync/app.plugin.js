const { withAndroidManifest } = require("expo/config-plugins");

function addMessagingService(manifest) {
  const permissions = (manifest["uses-permission"] ??= []);
  for (const name of [
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
  ]) {
    if (!permissions.some((entry) => entry.$["android:name"] === name)) {
      permissions.push({ $: { "android:name": name } });
    }
  }
  const services = (manifest.application[0].service ??= []);
  const name = "com.moodytiger.sync.MessageSyncService";
  if (!services.some((entry) => entry.$["android:name"] === name)) {
    services.push({
      $: {
        "android:name": name,
        "android:foregroundServiceType": "remoteMessaging",
        "android:exported": "false",
        "android:stopWithTask": "true",
      },
    });
  }
}
module.exports = (config) =>
  withAndroidManifest(config, (mod) => {
    addMessagingService(mod.modResults.manifest);
    return mod;
  });
module.exports.addMessagingService = addMessagingService;
