#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
distro_dir="$(cd -- "$script_dir/.." && pwd)"
# shellcheck source=../build-inputs.lock
source "$distro_dir/build-inputs.lock"

if [[ "$(uname -s)" != "Linux" ]]; then
  printf 'AetherOS images must be built on Linux. Use Debian 13, a Debian 13 build VM, or WSL2 with systemd enabled.\n' >&2
  exit 1
fi

case "$(uname -m)" in
  x86_64 | amd64) ;;
  *)
    printf 'Phase 1 builds only the x86-64 image (found host architecture %s).\n' "$(uname -m)" >&2
    exit 1
    ;;
esac

required_commands=(
  awk bash cargo curl file find git grep head install mkosi node npm pkg-config
  qemu-img rustc sed sha256sum sort tar xz
)
missing=()
for command_name in "${required_commands[@]}"; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    missing+=("$command_name")
  fi
done

if ((${#missing[@]})); then
  printf 'Missing Phase 1 image-build commands: %s\n' "${missing[*]}" >&2
  cat >&2 <<'EOF'
On Debian 13 install the distribution tools and Tauri build prerequisites:

  sudo apt install build-essential ca-certificates cargo curl debian-archive-keyring \
    debootstrap dosfstools e2fsprogs file libayatana-appindicator3-dev \
    libgtk-3-dev librsvg2-dev libssl-dev libwebkit2gtk-4.1-dev mtools ovmf patchelf pkg-config \
    pipx qemu-system-x86 qemu-utils rustc systemd-boot-efi systemd-ukify

Install the pinned image builder if the distribution package is not mkosi 26.x:

  pipx install 'git+https://github.com/systemd/mkosi.git@84af20892b61c8e177e391f997ded8b4cb5514f2'
EOF
  exit 1
fi

mkosi_version="$(mkosi --version 2>&1 | sed -nE 's/.*mkosi[[:space:]]+([0-9]+)(\.[0-9]+)?.*/\1/p' | head -n 1)"
if [[ "$mkosi_version" != "$MKOSI_MAJOR" ]]; then
  printf 'mkosi %s.x is required for the locked Phase 1 build (found: %s).\n' \
    "$MKOSI_MAJOR" "$(mkosi --version 2>&1 | head -n 1)" >&2
  printf "Install the reviewed build with: pipx install 'git+https://github.com/systemd/mkosi.git@%s'\n" \
    "$MKOSI_COMMIT" >&2
  exit 1
fi

node_version="$(node -p 'process.versions.node')"
node_major="${node_version%%.*}"
node_minor_patch="${node_version#*.}"
node_minor="${node_minor_patch%%.*}"
if ((node_major < 22 || (node_major == 22 && node_minor < 12))); then
  printf 'Node 22.12 or newer is required to build artifacts (found %s).\n' "$node_version" >&2
  exit 1
fi

required_pkg_config=(webkit2gtk-4.1 gtk+-3.0)
missing_pkg_config=()
for module_name in "${required_pkg_config[@]}"; do
  if ! pkg-config --exists "$module_name"; then
    missing_pkg_config+=("$module_name")
  fi
done
if ((${#missing_pkg_config[@]})); then
  printf 'Missing Tauri development modules: %s\n' "${missing_pkg_config[*]}" >&2
  printf 'On Debian 13: sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev\n' >&2
  exit 1
fi

rust_version="$(rustc --version | awk '{print $2}')"
if [[ "$rust_version" != "$RUST_VERSION" ]]; then
  printf 'Rust %s is required by the reviewed Phase 1 toolchain (found %s).\n' \
    "$RUST_VERSION" "$rust_version" >&2
  printf 'Install/select it with rustup, then repeat the dependency check.\n' >&2
  exit 1
fi

printf 'Phase 1 image-build dependencies are available (mkosi %s, Node %s, Rust %s).\n' \
  "$MKOSI_MAJOR" "$node_version" "$rust_version"
