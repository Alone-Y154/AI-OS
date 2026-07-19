import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distroRoot = join(repositoryRoot, "distro");
const failures = [];

function fail(message) {
  failures.push(message);
}

function repositoryPath(path) {
  return join(repositoryRoot, ...path.split("/"));
}

function requireFile(path) {
  const fullPath = repositoryPath(path);
  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    fail(`missing ${path}`);
    return "";
  }
  return readFileSync(fullPath, "utf8");
}

function requireText(path, pattern, message) {
  const contents = requireFile(path);
  if (contents && !pattern.test(contents)) fail(message);
}

function walkFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

const requiredFiles = [
  "apps/desktop/src-tauri/Cargo.lock",
  "apps/desktop/src-tauri/Cargo.toml",
  "apps/desktop/src-tauri/tauri.conf.json",
  "packages/ipcd/Cargo.lock",
  "packages/ipcd/Cargo.toml",
  "distro/build-inputs.lock",
  "distro/mkosi.conf",
  "distro/mkosi.version",
  "distro/mkosi.postinst.chroot",
  "distro/mkosi.repart/00-esp.conf",
  "distro/mkosi.repart/10-root.conf",
  "distro/scripts/build-image.sh",
  "distro/scripts/stage-phase1.sh",
  "distro/vm/launch.sh",
  "distro/vm/Start-AetherOS.ps1",
  "distro/mkosi.extra/usr/share/wayland-sessions/aetheros.desktop",
  "distro/mkosi.extra/usr/lib/systemd/system/aetherd.service",
  "distro/mkosi.extra/usr/lib/systemd/system/aether-ipcd.service",
  "distro/mkosi.extra/usr/lib/systemd/system/aetheros-alpha.target",
  "distro/mkosi.extra/usr/lib/systemd/user/aether-hub.service",
  "distro/README.md",
  "distro/PHASE1-RELEASE-NOTES.md",
  "docs/phase-1-scope.md",
];
requiredFiles.forEach(requireFile);

const buildInputs = requireFile("distro/build-inputs.lock");
const inputLines = buildInputs
  .split(/\r?\n/u)
  .filter((line) => line && !line.startsWith("#"));
for (const line of inputLines) {
  if (!/^[A-Z][A-Z0-9_]*=[A-Za-z0-9._-]+$/u.test(line)) {
    fail(`unsafe build-input line: ${line}`);
  }
}

requireText(
  "distro/mkosi.conf",
  /^Release=trixie$/mu,
  "Debian release is not pinned to trixie",
);
requireText(
  "distro/mkosi.conf",
  /^Snapshot=20260701T000000Z$/mu,
  "Debian snapshot is not pinned",
);
requireText(
  "distro/build-inputs.lock",
  /^RUST_VERSION=1\.85\.0$/mu,
  "Rust toolchain is not pinned",
);
requireText(
  "distro/build-inputs.lock",
  /^MKOSI_COMMIT=84af20892b61c8e177e391f997ded8b4cb5514f2$/mu,
  "mkosi v26 source commit is not pinned",
);
requireText(
  "distro/mkosi.conf",
  /^Format=disk$/mu,
  "mkosi output is not a GPT disk image",
);
requireText(
  "distro/mkosi.conf",
  /^Bootable=yes$/mu,
  "mkosi image is not configured as bootable",
);
requireText(
  "distro/mkosi.repart/00-esp.conf",
  /^Type=esp$/mu,
  "UEFI system partition is absent",
);
requireText(
  "distro/mkosi.repart/00-esp.conf",
  /^CopyFiles=\/boot:\/$/mu,
  "ESP does not copy bootloader content from /boot",
);
requireText(
  "distro/mkosi.repart/00-esp.conf",
  /^CopyFiles=\/efi:\/$/mu,
  "ESP does not copy bootloader content from /efi",
);
requireText(
  "distro/mkosi.repart/10-root.conf",
  /^SizeMinBytes=23G$/mu,
  "writable root capacity is not pinned",
);
requireText(
  "distro/mkosi.extra/etc/gdm3/daemon.conf",
  /^DefaultSession=aetheros\.desktop$/mu,
  "AetherOS is not the default GDM session",
);
requireText(
  "distro/mkosi.extra/usr/local/libexec/aetheros-session",
  /exec \/usr\/bin\/gnome-session --session=gnome/u,
  "AetherOS session does not retain the standard GNOME session",
);
requireText(
  "distro/mkosi.extra/usr/lib/systemd/system/aetherd.service",
  /^User=aetherd$/mu,
  "aetherd does not use its locked service identity",
);
requireText(
  "distro/mkosi.extra/usr/lib/systemd/system/aetherd.service",
  /--socket-mode 0660/u,
  "the private aetherd socket is not group-restricted",
);
requireText(
  "distro/mkosi.extra/usr/lib/systemd/system/aether-ipcd.service",
  /^User=aether-ipcd$/mu,
  "aether-ipcd does not use its locked service identity",
);
requireText(
  "distro/mkosi.extra/usr/lib/systemd/system/aether-ipcd.service",
  /--socket-mode 0666/u,
  "the explicitly public Phase 1 socket mode is absent",
);
requireText(
  "distro/mkosi.postinst.chroot",
  /AETHER_AUTHORITY=none/u,
  "the installed OS is not labelled non-authoritative",
);
requireText(
  "distro/mkosi.extra/usr/lib/systemd/system/aetherd.service",
  /^RuntimeDirectoryPreserve=yes$/mu,
  "aetherd restart would unlink the still-running public IPC socket",
);
requireText(
  "distro/vm/Start-AetherOS.ps1",
  /if \(-not \(Test-Path -LiteralPath \$firmwareVars -PathType Leaf\)\)/u,
  "the Windows launcher does not recover a missing OVMF variables file",
);
requireText(
  "apps/desktop/src-tauri/src/bridge.rs",
  /SOCK_SEQPACKET/u,
  "the packaged Hub is not using the Phase 1 seqpacket bridge",
);
requireText(
  "apps/kernel-api/src/ipc/alpha-dispatcher.ts",
  /effects: "disabled"/u,
  "the alpha dispatcher does not force disabled effects",
);
requireText(
  "apps/kernel-api/src/ipc/alpha-dispatcher.ts",
  /externalSideEffectPerformed: false/u,
  "simulated approvals do not explicitly deny an external side effect",
);

const forbiddenDeliveryPattern =
  /hostfwd=|AETHER_HOST=0\.0\.0\.0|chromium\s+--kiosk|cloud-localds/iu;
const deliveryRoots = [
  join(distroRoot, "mkosi.extra"),
  join(distroRoot, "scripts"),
  join(distroRoot, "vm"),
  join(distroRoot, "mkosi.conf"),
];
for (const root of deliveryRoots) {
  const files = statSync(root).isDirectory() ? walkFiles(root) : [root];
  for (const file of files) {
    const path = relative(repositoryRoot, file).replaceAll("\\", "/");
    if (path.endsWith("README.md") || path.endsWith("check-phase1.sh"))
      continue;
    if (forbiddenDeliveryPattern.test(readFileSync(file, "utf8"))) {
      fail(
        `obsolete browser/cloud-image/host-forwarding configuration in ${path}`,
      );
    }
  }
}

for (const file of walkFiles(join(distroRoot, "mkosi.extra"))) {
  const contents = readFileSync(file, "utf8");
  if (/RootPassword=|PasswordAuthentication=yes|NOPASSWD/iu.test(contents)) {
    fail(
      `default credential or passwordless administrative path in ${relative(repositoryRoot, file)}`,
    );
  }
}

if (process.platform !== "win32") {
  const shellScripts = [
    ...walkFiles(join(distroRoot, "scripts")),
    ...walkFiles(join(distroRoot, "vm")),
  ].filter((path) => path.endsWith(".sh"));
  const syntax = spawnSync("bash", ["-n", ...shellScripts], {
    cwd: repositoryRoot,
    encoding: "utf8",
  });
  if (syntax.status !== 0) {
    fail(
      `shell syntax check failed: ${(syntax.stderr || syntax.stdout).trim()}`,
    );
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  console.error(`${failures.length} Phase 1 static validation failure(s).`);
  process.exitCode = 1;
} else {
  console.log(
    `Phase 1 static validation passed (${requiredFiles.length} required release inputs).`,
  );
}
