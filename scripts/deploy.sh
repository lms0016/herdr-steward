#!/usr/bin/env bash
# macOS Herdr deploy script
# Deploys the custom mods and layouts in this repo.
#
# Only files under mods/ and layouts/ in this repo are written. Shipped mods,
# settings.json and keys.json belong to the app and to the person, and are left alone.
# The Herdr Admin launcher is Windows-only: it exists to run elevated.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

info()    { printf '\033[0;34m[INFO]\033[0m %s\n' "$1"; }
success() { printf '\033[0;32m[OK]\033[0m %s\n' "$1"; }
warning() { printf '\033[1;33m[WARN]\033[0m %s\n' "$1"; }

# ============================================================================
# Configuration
# ============================================================================
SOURCE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# Herdr itself reads HERDR_APP_HOME, so this follows the same override.
APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
BACKUP_DIR="$HOME/.herdr-steward-backup"

# ============================================================================
# Functions
# ============================================================================

is_herdr_installed() {
    [ -d "$HOME/Applications/Herdr.app" ] || [ -d "/Applications/Herdr.app" ]
}

# Copies one file, keeping a timestamped backup when it would overwrite different content.
copy_with_backup() {
    local relative="$1"
    local source="$SOURCE_DIR/$relative"
    local target="$APP_HOME/$relative"

    if [ -e "$target" ]; then
        cmp -s "$source" "$target" && return 0
        local backup="$BACKUP_DIR/$relative.$(date +%Y%m%d-%H%M%S)"
        mkdir -p "$(dirname "$backup")"
        cp "$target" "$backup"
        info "Backed up: $backup"
    fi

    mkdir -p "$(dirname "$target")"
    cp "$source" "$target"
    success "Installed: $target"
}

# ============================================================================
# Main
# ============================================================================

if ! is_herdr_installed; then
    warning "Herdr app is not installed, skipping"
    exit 0
fi

info "Deploying mods and layouts to $APP_HOME..."

# The repo may hold no mods or no layouts yet; git does not keep empty folders.
roots=()
for folder in mods layouts; do
    if [ -d "$SOURCE_DIR/$folder" ]; then roots+=("$SOURCE_DIR/$folder"); fi
done

if [ ${#roots[@]} -gt 0 ]; then
    # Process substitution rather than a pipe, so `set -e` still stops on a failed copy.
    while IFS= read -r -d '' file; do
        copy_with_backup "${file#"$SOURCE_DIR"/}"
    done < <(find "${roots[@]}" -type f -print0)
fi

success "Herdr mods and layouts are up to date"
