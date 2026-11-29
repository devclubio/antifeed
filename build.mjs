import fs from "node:fs";
import path from "node:path";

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
  console.log(`Built ${targetName} -> ${outDir}`);
}

buildTarget("chrome", "manifest.json");
buildTarget("firefox", "manifest.firefox.json");
