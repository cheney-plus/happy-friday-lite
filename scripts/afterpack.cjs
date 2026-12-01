// electron-builder afterPack hook: prune files that don't belong to the
// target platform/arch from the packaged output.
//
// Pruned:
//   1. Foreign-platform native bindings that npm installed as
//      optionalDependencies for the BUILD machine but never used at runtime
//      on the target (e.g. @zvec/bindings-darwin-arm64 inside a Linux build,
//      ~41-94MB of dead weight; same for @img/sharp-* and @img/libvips-*).
//   2. LICENSES.chromium.html (~19MB, Electron ships it at the app root).
//
// Only touches plain directories (asar:false layout). If asar is re-enabled,
// the asar-contained parts must be handled differently.
const fs = require("node:fs");
const path = require("node:path");
const { restoreSharpNative, verifySharpNative } = require("./sharp-native.cjs");
const {
  restoreTargetRuntimePackages,
  verifyTargetRuntimePackages,
} = require("./native-runtime.cjs");

// electron-builder <25 exports numeric Arch enum, >=25 may use strings.
function archName(arch) {
  if (typeof arch === "string") return arch;
  const names = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64", 4: "universal" };
  return names[arch] || String(arch);
}

// Package name parts -> [platform, arch] they are built for.
// Matches @zvec/bindings-darwin-arm64, @img/sharp-linux-x64, @img/libvips-linux-arm64, etc.
const PLATFORMS = ["darwin", "linux", "win32", "android", "freebsd"];
const ARCHES = ["x64", "arm64", "ia32", "armv7l", "armv6", "universal"];

function parsePlatformArch(name) {
  let rest = name;
  for (const p of PLATFORMS) {
    if (rest.includes(p)) {
      for (const a of ARCHES) {
        if (rest.includes(a)) return { platform: p, arch: a };
      }
      return null;
    }
  }
  return null;
}

function isForeign(name, targetPlatform, targetArch) {
  // AppImage targets glibc. `linuxmusl-arm64` contains the substrings
  // `linux` and `arm64`, but it is ABI-incompatible with linux-arm64.
  if (targetPlatform === "linux" && name.includes("linuxmusl")) return true;
  const parsed = parsePlatformArch(name);
  if (!parsed) return false;
  // Match exact platform+arch, treating "universal" as matching any arch.
  if (parsed.platform !== targetPlatform) return true;
  if (parsed.arch === targetArch || parsed.arch === "universal" || targetArch === "universal") return false;
  return true;
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function pruneNodeModules(nmDir, targetPlatform, targetArch, stats) {
  if (!fs.existsSync(nmDir)) return;

  // Prune foreign platform prebuilds shipped INSIDE packages
  // (e.g. packages that bundle prebuilds/{win32,darwin,linux}-*),
  // plus *.pdb debug symbols which are never needed at runtime.
  function prunePrebuilds(packageDir, relName) {
    const prebuildsDir = path.join(packageDir, "prebuilds");
    if (!fs.existsSync(prebuildsDir)) return;
    for (const entry of fs.readdirSync(prebuildsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith(".pdb")) {
        rmrf(path.join(prebuildsDir, entry.name));
        stats.push(`${relName}/prebuilds/${entry.name}`);
        continue;
      }
      if (!entry.isDirectory()) continue;
      if (isForeign(entry.name, targetPlatform, targetArch)) {
        rmrf(path.join(prebuildsDir, entry.name));
        stats.push(`${relName}/prebuilds/${entry.name}`);
      } else {
        // Remove .pdb files inside platform dirs too
        const platDir = path.join(prebuildsDir, entry.name);
        for (const f of fs.readdirSync(platDir, { withFileTypes: true })) {
          if (f.isFile() && f.name.toLowerCase().endsWith(".pdb")) {
            rmrf(path.join(platDir, f.name));
            stats.push(`${relName}/prebuilds/${entry.name}/${f.name}`);
          }
        }
      }
    }

  }

  for (const entry of fs.readdirSync(nmDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("@")) {
      const scopeDir = path.join(nmDir, entry.name);
      for (const sub of fs.readdirSync(scopeDir, { withFileTypes: true })) {
        if (!sub.isDirectory()) continue;
        const rel = `${entry.name}/${sub.name}`;
        if (isForeign(rel, targetPlatform, targetArch)) {
          rmrf(path.join(scopeDir, sub.name));
          stats.push(rel);
        } else {
          const packageDir = path.join(scopeDir, sub.name);
          prunePrebuilds(packageDir, rel);
          pruneNodeModules(path.join(packageDir, "node_modules"), targetPlatform, targetArch, stats);
        }
      }
    } else {
      if (isForeign(entry.name, targetPlatform, targetArch)) {
        rmrf(path.join(nmDir, entry.name));
        stats.push(entry.name);
      } else {
        const packageDir = path.join(nmDir, entry.name);
        prunePrebuilds(packageDir, entry.name);
        pruneNodeModules(path.join(packageDir, "node_modules"), targetPlatform, targetArch, stats);
      }
    }
  }
}

exports.default = async function afterPack(context) {
  const platform = context.electronPlatformName; // darwin | linux | win32
  const arch = archName(context.arch);

  // mac: target dir is "<appOutDir>/<productName>.app/Contents/Resources";
  // linux/win: "<appOutDir>/resources"
  const appBundleDir =
    platform === "darwin"
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
      : context.appOutDir;
  const resourcesDir =
    platform === "darwin"
      ? path.join(appBundleDir, "Contents", "Resources")
      : path.join(appBundleDir, "resources");

  // scripts/afterpack.cjs -> project root; projectDir from context is not
  // reliably exposed on the platform packager in all electron-builder versions
  const srcNm = path.join(__dirname, "..", "node_modules");

  const stats = [];
  const packagedNodeModules = path.join(resourcesDir, "app", "node_modules");

  // 1. Foreign native bindings (works for asar:false "app" dir and for
  //    app.asar.unpacked native modules)
  for (const nmDir of [
    packagedNodeModules,
    path.join(resourcesDir, "app.asar.unpacked", "node_modules"),
  ]) {
    pruneNodeModules(nmDir, platform, arch, stats);
  }

  // electron-builder's dependency collector can omit Sharp's platform
  // packages because they are transitive optional dependencies. Copy the
  // exact target runtime after collection and verify the actual ELF
  // architecture before any installer is produced.
  restoreSharpNative(srcNm, packagedNodeModules, platform, arch, stats);
  verifySharpNative(packagedNodeModules, platform, arch);

  // Restore every other platform package used by a runtime loader (Zvec
  // bindings plus the Sharp WASM fallback).
  restoreTargetRuntimePackages(srcNm, packagedNodeModules, platform, arch, stats);
  verifyTargetRuntimePackages(packagedNodeModules, platform, arch);

  // 2. Chromium license file at app root (linux/win) — mac keeps it inside
  //    the framework, which we do not touch.
  const licenses = path.join(appBundleDir, "LICENSES.chromium.html");
  if (fs.existsSync(licenses)) {
    rmrf(licenses);
    stats.push("LICENSES.chromium.html");
  }

  if (stats.length) {
    console.log(`[afterpack] processed for ${platform}-${arch}:`);
    for (const s of stats) console.log(`  - ${s}`);
  } else {
    console.log(`[afterpack] nothing to prune/restore for ${platform}-${arch}`);
  }
};

// Test hook (not used by electron-builder).
exports._pruneNodeModules = pruneNodeModules;
exports._restoreTargetRuntimePackages = restoreTargetRuntimePackages;
