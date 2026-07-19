#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
distro_dir="$(cd -- "$script_dir/.." && pwd)"
repo_root="$(cd -- "$distro_dir/.." && pwd)"
stage_dir="$distro_dir/.stage"
stage_root="$stage_dir/root"
cache_dir="$distro_dir/.cache"

# shellcheck source=../build-inputs.lock
source "$distro_dir/build-inputs.lock"

node_version="$NODE_VERSION"
node_archive="node-v${node_version}-linux-x64.tar.xz"
node_url="https://nodejs.org/download/release/v${node_version}/${node_archive}"
node_sha256="$NODE_LINUX_X64_SHA256"

build_artifacts=yes
update_locks=no
while (($#)); do
  case "$1" in
    --no-build) build_artifacts=no ;;
    --update-locks) update_locks=yes ;;
    -h | --help)
      cat <<'EOF'
Usage: stage-phase1.sh [--no-build] [--update-locks]

Build and stage the Phase 1 Linux binaries and pinned Node runtime.
--no-build validates and stages existing release binaries.
--update-locks is a maintainer-only operation that generates missing Rust locks;
review and commit both Cargo.lock files before producing a release image.
EOF
      exit 0
      ;;
    *)
      printf 'Unknown staging option: %s\n' "$1" >&2
      exit 2
      ;;
  esac
  shift
done

if [[ "$(uname -s)" != "Linux" || "$(uname -m)" != "x86_64" ]]; then
  printf 'Phase 1 release artifacts must be staged on x86-64 Linux.\n' >&2
  exit 1
fi

required=(cargo curl file find git grep install node npm rustc sha256sum sort tar xz)
for command_name in "${required[@]}"; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    printf 'Missing artifact-staging command: %s\n' "$command_name" >&2
    exit 1
  fi
done

desktop_manifest="$repo_root/apps/desktop/src-tauri/Cargo.toml"
desktop_lock="$repo_root/apps/desktop/src-tauri/Cargo.lock"
ipcd_manifest="$repo_root/packages/ipcd/Cargo.toml"
ipcd_lock="$repo_root/packages/ipcd/Cargo.lock"

for manifest_path in "$desktop_manifest" "$ipcd_manifest"; do
  if [[ ! -f "$manifest_path" ]]; then
    printf 'Required Rust manifest is missing: %s\n' "$manifest_path" >&2
    exit 1
  fi
done

if [[ "$update_locks" == yes ]]; then
  cargo generate-lockfile --manifest-path "$desktop_manifest"
  cargo generate-lockfile --manifest-path "$ipcd_manifest"
  printf 'Rust locks were generated. Review and commit them, then rerun without --update-locks.\n' >&2
  exit 3
fi

for lock_path in "$desktop_lock" "$ipcd_lock"; do
  if [[ ! -f "$lock_path" ]]; then
    printf 'Required reproducibility lock is missing: %s\n' "$lock_path" >&2
    printf 'A maintainer must run this script once with --update-locks, review the diff, and commit the lock.\n' >&2
    exit 1
  fi
done

rust_version="$(rustc --version | awk '{print $2}')"
if [[ "$rust_version" != "$RUST_VERSION" ]]; then
  printf 'Rust %s is required for staging (found %s).\n' "$RUST_VERSION" "$rust_version" >&2
  exit 1
fi

if [[ "$build_artifacts" == yes ]]; then
  (
    cd -- "$repo_root"
    npm ci
    npm run build -w @aether-os/contracts
    npm run build -w @aether/kernel-api
    npm run build -w @aether/desktop
    npm run tauri:build -w @aether/desktop -- -- --locked
    cargo build --locked --release --manifest-path "$ipcd_manifest"
  )
fi

hub_binary="$repo_root/apps/desktop/src-tauri/target/release/aether-hub"
ipcd_binary="$repo_root/packages/ipcd/target/release/aether-ipcd"
kernel_dist="$repo_root/apps/kernel-api/dist"
contracts_dist="$repo_root/packages/contracts/dist"

for binary_path in "$hub_binary" "$ipcd_binary"; do
  if [[ ! -f "$binary_path" || ! -x "$binary_path" ]]; then
    printf 'Required release binary is missing or not executable: %s\n' "$binary_path" >&2
    printf 'Run without --no-build on the Debian image-builder host.\n' >&2
    exit 1
  fi
  if ! file -Lb "$binary_path" | grep -Eq 'ELF 64-bit.*x86-64'; then
    printf 'Release artifact is not an x86-64 Linux ELF binary: %s (%s)\n' \
      "$binary_path" "$(file -Lb "$binary_path")" >&2
    exit 1
  fi
done

for required_path in \
  "$kernel_dist/alpha-ipc-main.js" \
  "$contracts_dist/index.js" \
  "$repo_root/package-lock.json"; do
  if [[ ! -f "$required_path" ]]; then
    printf 'Required built runtime file is missing: %s\n' "$required_path" >&2
    exit 1
  fi
done

mkdir -p -- "$stage_dir" "$cache_dir"
case "$stage_root" in
  "$distro_dir/.stage/root") ;;
  *)
    printf 'Refusing to replace unexpected staging path: %s\n' "$stage_root" >&2
    exit 1
    ;;
esac
rm -rf -- "$stage_root"
mkdir -p -- \
  "$stage_root/opt/aetheros/bin" \
  "$stage_root/opt/aetheros/lib/aetherd/apps/kernel-api" \
  "$stage_root/opt/aetheros/lib/aetherd/apps/desktop" \
  "$stage_root/opt/aetheros/lib/aetherd/packages/contracts" \
  "$stage_root/opt/aetheros/runtime/node" \
  "$stage_root/usr/share/doc/aetheros-alpha"

install -m 0755 "$hub_binary" "$stage_root/opt/aetheros/bin/aether-hub"
install -m 0755 "$ipcd_binary" "$stage_root/opt/aetheros/bin/aether-ipcd"

runtime_root="$stage_root/opt/aetheros/lib/aetherd"
install -m 0644 "$repo_root/package.json" "$runtime_root/package.json"
install -m 0644 "$repo_root/package-lock.json" "$runtime_root/package-lock.json"
install -m 0644 "$repo_root/apps/kernel-api/package.json" "$runtime_root/apps/kernel-api/package.json"
install -m 0644 "$repo_root/apps/desktop/package.json" "$runtime_root/apps/desktop/package.json"
install -m 0644 "$repo_root/packages/contracts/package.json" "$runtime_root/packages/contracts/package.json"
cp -a -- "$kernel_dist" "$runtime_root/apps/kernel-api/dist"
cp -a -- "$contracts_dist" "$runtime_root/packages/contracts/dist"

node_cache="$cache_dir/$node_archive"
if [[ ! -f "$node_cache" ]]; then
  printf 'Downloading pinned Node.js %s runtime...\n' "$node_version"
  curl --fail --location --output "$node_cache.part" "$node_url"
  mv -- "$node_cache.part" "$node_cache"
fi
printf '%s  %s\n' "$node_sha256" "$node_cache" | sha256sum --check --strict -
tar -xJf "$node_cache" -C "$stage_root/opt/aetheros/runtime/node" --strip-components=1

staged_node="$stage_root/opt/aetheros/runtime/node/bin/node"
staged_npm_cli="$stage_root/opt/aetheros/runtime/node/lib/node_modules/npm/bin/npm-cli.js"
if [[ "$($staged_node --version)" != "v${node_version}" ]]; then
  printf 'Staged Node runtime version check failed.\n' >&2
  exit 1
fi

(
  cd -- "$runtime_root"
  "$staged_node" "$staged_npm_cli" ci \
    --omit=dev --ignore-scripts --no-audit --no-fund
)

artifact_manifest="$stage_root/usr/share/doc/aetheros-alpha/ARTIFACTS.sha256"
(
  cd -- "$stage_root"
  find opt/aetheros -type f -print0 \
    | sort -z \
    | while IFS= read -r -d '' artifact; do sha256sum "$artifact"; done
) >"$artifact_manifest"

cat >"$stage_root/usr/share/doc/aetheros-alpha/BUILD-INPUTS.txt" <<EOF
phase=1
authority=none
debian_release=${DEBIAN_RELEASE}
debian_snapshot=${DEBIAN_SNAPSHOT}
node_version=${node_version}
node_sha256=${node_sha256}
rust_version=${RUST_VERSION}
rust_locks=required
mkosi_commit=${MKOSI_COMMIT}
qemu_machine=${QEMU_MACHINE}
git_commit=$(git -C "$repo_root" rev-parse --verify HEAD 2>/dev/null || printf 'uncommitted-source-tree')
EOF

printf 'Staged Phase 1 artifacts under %s\n' "$stage_root"
