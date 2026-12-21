#!/usr/bin/env node
/**
 * 统一升级 nexfab CRM 版本号（同步本地 VERSION、三个 package.json 与 frontend/public/product-config.json）
 * 用法：node scripts/bump-version.mjs 5.3.1-nf.2
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const nextVersion = (process.argv[2] || "").trim().replace(/^v/i, "");

if (!nextVersion || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
  console.error("请传入合法版本号，例如：node scripts/bump-version.mjs 5.3.1-nf.2");
  process.exit(1);
}

writeFileSync(resolve(root, "VERSION"), `${nextVersion}\n`, "utf8");

for (const rel of ["package.json", "backend/package.json", "frontend/package.json"]) {
  const file = resolve(root, rel);
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  pkg.version = nextVersion;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
}

const configPath = resolve(root, "frontend/public/product-config.json");
const cfg = JSON.parse(readFileSync(configPath, "utf8"));
cfg.productName = "nexfab CRM";
cfg.version = nextVersion;
cfg.updatedAt = new Date().toISOString().slice(0, 10);
writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");

console.log(`已将本地全栈版本号统一更新为：v${nextVersion}`);
console.log(`建议提交命令：git commit -am "release(v${nextVersion}): ..." && git tag -a v${nextVersion} -m "nexfab CRM v${nextVersion}" && git push origin master --tags`);
