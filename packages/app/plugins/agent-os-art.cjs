const fs = require("node:fs");
const path = require("node:path");
const icon = "./assets/agent-os/icon.png";
const mask = "./assets/agent-os/mask.png";
function hasArtwork(variant) {
  return (
    variant.packageId === "com.moodytiger.agentos.preview" &&
    fs.existsSync(path.resolve(__dirname, "..", icon))
  );
}
function adaptiveIcon(variant) {
  if (hasArtwork(variant))
    return { backgroundColor: "#ffffff", foregroundImage: icon, monochromeImage: mask };
  return {
    backgroundColor: "#000000",
    foregroundImage: "./assets/images/android-icon-foreground.png",
    monochromeImage: "./assets/images/android-icon-monochrome.png",
  };
}
function splash(variant) {
  if (hasArtwork(variant))
    return {
      image: icon,
      imageWidth: 176,
      resizeMode: "contain",
      backgroundColor: "#ffffff",
      dark: { image: icon, backgroundColor: "#ffffff" },
    };
  return {
    image: "./assets/images/splash-icon.png",
    imageWidth: 200,
    resizeMode: "contain",
    backgroundColor: "#ffffff",
    dark: { backgroundColor: "#000000" },
  };
}
module.exports = { hasArtwork, adaptiveIcon, splash, icon, mask };
