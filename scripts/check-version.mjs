// Verifies package.json, web/js/version.js, index.html asset queries and every internal
// ES-module import query carry the same ?v=<version> cache-buster.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8").replace(/^\uFEFF/, ""));
const version = String(pkg.version || "");
const errors = [];
if (!/^\d+\.\d+\.\d+$/.test(version)) errors.push(`package.json version is not semver: ${version}`);

const versionJs = fs.readFileSync(path.join(root, "web/js/version.js"), "utf8");
const vMatch = /APP_VERSION\s*=\s*"([^"]+)"/.exec(versionJs);
if (!vMatch) errors.push("web/js/version.js missing APP_VERSION");
else if (vMatch[1] !== version) errors.push(`version.js APP_VERSION=${vMatch[1]} != package.json ${version}`);

const index = fs.readFileSync(path.join(root, "web/index.html"), "utf8");
for (const [label, pattern] of [
  ["css/style.css", /href="css\/style\.css\?v=([^"]+)"/],
  ["js/main.js", /src="js\/main\.js\?v=([^"]+)"/],
]) {
  const m = pattern.exec(index);
  if (!m) errors.push(`index.html missing versioned ${label}?v=...`);
  else if (m[1] !== version) errors.push(`index.html ${label}?v=${m[1]} != ${version}`);
}
const installLink = /<a[^>]*id="install-app"[^>]*href="([^"]+)"/.exec(index);
if (!installLink) errors.push("index.html missing #install-app download link");
else if (!installLink[1].includes(`BattleCity-v${version}.apk`)) {
  errors.push(`index.html #install-app link ${installLink[1]} does not point at BattleCity-v${version}.apk`);
}

const dir = path.join(root, "web/js");
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort()) {
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  const imports = /from\s+["'](\.\/[^"']+\.js)(?:\?v=([^"']+))?["']/g;
  let m;
  while ((m = imports.exec(text))) {
    if (!m[2]) errors.push(`web/js/${file}: import ${m[1]} has no ?v=${version}`);
    else if (m[2] !== version) errors.push(`web/js/${file}: import ${m[1]}?v=${m[2]} != ${version}`);
  }
}

if (errors.length) {
  for (const e of errors) console.error("FAIL " + e);
  process.exit(1);
}
console.log(`version checks passed v${version}`);
