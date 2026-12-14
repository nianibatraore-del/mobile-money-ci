#!/usr/bin/env bash
# Construit la version web de l'app. Utilisé par Render (site statique), qui n'a pas Flutter installé.
# API_URL : adresse publique de l'API (variable d'environnement du site sur Render).
set -euo pipefail
cd "$(dirname "$0")/.."
FLUTTER_VERSION="${FLUTTER_VERSION:-3.50.3}"
if ! command -v flutter >/dev/null 2>&1; then
  mkdir -p "$HOME/flutter-sdk"
  if [ ! -x "$HOME/flutter-sdk/flutter/bin/flutter" ]; then
    curl -sSL "https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz" \
      | tar -xJ -C "$HOME/flutter-sdk"
  fi
  export PATH="$HOME/flutter-sdk/flutter/bin:$PATH"
fi
flutter config --no-analytics >/dev/null
flutter pub get
flutter build web --release --dart-define=API_URL="${API_URL:?API_URL manquante}"
