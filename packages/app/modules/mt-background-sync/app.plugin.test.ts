import { expect, it } from "vitest";

const { addMessagingService } = require("./app.plugin");

it("registers one private cross-device messaging service and preserves other services", () => {
  const existing = { $: { "android:name": "existing" } };
  const manifest = {
    application: [{ service: [existing] }],
    "uses-permission": [{ $: { "android:name": "android.permission.FOREGROUND_SERVICE" } }],
  };
  addMessagingService(manifest);
  addMessagingService(manifest);
  expect(manifest.application[0].service).toEqual([
    existing,
    {
      $: {
        "android:name": "com.moodytiger.sync.MessageSyncService",
        "android:foregroundServiceType": "remoteMessaging",
        "android:exported": "false",
        "android:stopWithTask": "true",
      },
    },
  ]);
  expect(manifest["uses-permission"].map((p) => p.$["android:name"])).toEqual([
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
  ]);
});
