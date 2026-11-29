import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const SHARED_DIRS = ["icons", "popup", "scripts", "styles"];

const CHROME_INSTALL_TEXT = `=====================================================
 AntiFeed — Chrome / Brave / Edge Installation Guide
=====================================================

1. Unzip this downloaded archive into a permanent folder 
   on your computer (e.g. Documents/AntiFeed or Desktop/AntiFeed).
   * Note: Do NOT delete this folder after installing!

2. Open your browser and navigate to the Extensions page:
   - Google Chrome: chrome://extensions
   - Brave:         brave://extensions
   - Microsoft Edge: edge://extensions
   - Opera:         opera://extensions

3. In the top-right corner, turn ON "Developer mode".

4. Click the "Load unpacked" button in the top-left corner.

5. Select this unzipped folder (the folder containing "manifest.json").

6. Done! Click the Extensions icon (puzzle piece) in your browser
   toolbar and pin AntiFeed for instant access.
`;

const FIREFOX_INSTALL_TEXT = `=====================================================
 AntiFeed — Firefox Installation Guide
=====================================================

1. Unzip this downloaded archive into a folder on your computer.

2. Open Firefox and navigate to:
   about:debugging#/runtime/this-firefox

3. Click the "Load Temporary Add-on..." button.

4. Select the "manifest.json" file inside this unzipped folder.

5. Done! AntiFeed is now running in your Firefox browser.
`;

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function buildTarget(targetName, manifestFile, installGuide) {
  const outDir = path.join(DIST, targetName);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  for (const dir of SHARED_DIRS) {
    copyDir(path.join(ROOT, dir), path.join(outDir, dir));
  }

  fs.copyFileSync(path.join(ROOT, manifestFile), path.join(outDir, "manifest.json"));
  fs.writeFileSync(path.join(outDir, "INSTALL.txt"), installGuide, "utf-8");
  console.log(`✓ Built ${targetName} folder -> ${outDir}`);

  // Generate release ZIP package
  const zipPath = path.join(DIST, `antifeed-${targetName}.zip`);
  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }
  try {
    if (process.platform === "win32") {
      execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${outDir}\\*' -DestinationPath '${zipPath}' -Force"`);
    } else {
      execSync(`cd "${outDir}" && zip -qr "${zipPath}" .`);
    }
    console.log(`✓ Packaged release archive -> ${zipPath}`);
  } catch (err) {
    console.warn(`Could not create zip for ${targetName}:`, err.message);
  }
}

buildTarget("chrome", "manifest.json", CHROME_INSTALL_TEXT);
buildTarget("firefox", "manifest.firefox.json", FIREFOX_INSTALL_TEXT);
