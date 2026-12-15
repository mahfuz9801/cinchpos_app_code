import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "..");
const projectRoot = path.resolve(frontendDir, "..");
const backendDir = path.resolve(projectRoot, "backend");
const distDir = path.join(frontendDir, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(frontendDir, "package.json"), "utf8"));
const version = pkg.version || "1.0.18";

console.log(`Building CinchPOS Delta Update Package v${version}...`);

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

const tmpDir = path.join(distDir, ".delta-tmp");
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(path.join(tmpDir, "backend"), { recursive: true });

// 1. Pack fresh app.asar
const asarSourceDir = path.join(distDir, ".asar-src");
fs.rmSync(asarSourceDir, { recursive: true, force: true });
fs.mkdirSync(asarSourceDir, { recursive: true });

fs.cpSync(path.join(frontendDir, "out"), path.join(asarSourceDir, "out"), { recursive: true });
fs.cpSync(path.join(frontendDir, "electron"), path.join(asarSourceDir, "electron"), { recursive: true });
fs.cpSync(path.join(frontendDir, "build"), path.join(asarSourceDir, "build"), { recursive: true });
fs.copyFileSync(path.join(frontendDir, "package.json"), path.join(asarSourceDir, "package.json"));

const asarPath = path.join(tmpDir, "app.asar");
execSync(`npx asar pack "${asarSourceDir}" "${asarPath}"`, { stdio: "inherit" });
fs.rmSync(asarSourceDir, { recursive: true, force: true });

// 2. Copy backend app.py
fs.copyFileSync(path.join(backendDir, "app.py"), path.join(tmpDir, "backend", "app.py"));

// 3. Zip into delta package
const deltaZipName = `CinchPOS-delta-${version}.zip`;
const deltaZipPath = path.join(distDir, deltaZipName);
if (fs.existsSync(deltaZipPath)) {
  fs.unlinkSync(deltaZipPath);
}

execSync(`cd "${tmpDir}" && zip -r -9 "${deltaZipPath}" app.asar backend/app.py`, { stdio: "inherit" });
fs.rmSync(tmpDir, { recursive: true, force: true });

const stat = fs.statSync(deltaZipPath);
const fileBuffer = fs.readFileSync(deltaZipPath);
const sha512 = crypto.createHash("sha512").update(fileBuffer).digest("base64");
const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);

console.log("\n=================================================");
console.log(`✅ Delta Package Built Successfully!`);
console.log(`📦 File: ${deltaZipName}`);
console.log(`📏 Size: ${sizeMb} MB (${stat.size} bytes)`);
console.log(`🔒 SHA512: ${sha512}`);
console.log("=================================================\n");
console.log("Add this snippet to release.json under 'delta':");
console.log(JSON.stringify({
  delta: {
    fileName: deltaZipName,
    url: `https://firebasestorage.googleapis.com/v0/b/cinchpos-web.firebasestorage.app/o/downloads%2F${encodeURIComponent(deltaZipName)}?alt=media`,
    size: stat.size,
    sha512: sha512,
    type: "asar-delta"
  }
}, null, 2));
