import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const SHARED_DIRS = ["icons", "popup", "scripts", "styles"];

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

function buildTarget(targetName, manifestFile) {
  const outDir = path.join(DIST, targetName);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  for (const dir of SHARED_DIRS) {
    copyDir(path.join(ROOT, dir), path.join(outDir, dir));
  }

  fs.copyFileSync(path.join(ROOT, manifestFile), path.join(outDir, "manifest.json"));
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

buildTarget("chrome", "manifest.json");
buildTarget("firefox", "manifest.firefox.json");
