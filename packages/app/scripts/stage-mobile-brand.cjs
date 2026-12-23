// Build-only resource conversion. Keep the approved artwork outside source control.
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
const root = path.resolve(__dirname, "..");
const dir = path.join(root, "assets/agent-os");
const [icon, light, dark] = process.argv.slice(2);
async function stage() {
  if (!icon || !light || !dark)
    throw new Error("Expected launcher PNG, standard and white wordmarks");
  const meta = await sharp(icon).metadata();
  if (meta.width !== 1024 || meta.height !== 1024 || meta.format !== "png")
    throw new Error("Expected a square 1024px launcher PNG");
  await fs.mkdir(dir, { recursive: true });
  await sharp(icon).removeAlpha().png().toFile(path.join(dir, "icon.png"));
  // Themed launchers and notification icons read alpha only, not RGB.
  const mask = await sharp(icon).removeAlpha().greyscale().negate().raw().toBuffer();
  await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#ffffff" } })
    .joinChannel(mask, { raw: { width: 1024, height: 1024, channels: 1 } })
    .png()
    .toFile(path.join(dir, "mask.png"));
  for (const [name, file] of [
    ["light", light],
    ["dark", dark],
  ]) {
    await sharp(file)
      .resize({ width: 768, withoutEnlargement: true })
      .png()
      .toFile(path.join(dir, name + ".png"));
  }
  await fs.mkdir(path.join(root, "src/brand"), { recursive: true });
  await fs.writeFile(
    path.join(root, "src/brand/art.native.ts"),
    `export const artwork = {
    icon: require("../../assets/agent-os/icon.png"),
    light: require("../../assets/agent-os/light.png"),
    dark: require("../../assets/agent-os/dark.png"),
  };
`,
  );
}
stage().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
