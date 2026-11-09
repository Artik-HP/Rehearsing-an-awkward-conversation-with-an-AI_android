#!/usr/bin/env bash
# Установка новой сборки на телефон владельца без потери данных:
# снимок (только чтение) → сборка → adb install -r → снимок после и сверка SHA-256.
# Никогда не очищает данные приложения. Использование: ANDROID_SERIAL=<serial> bash scripts/device-install.sh
set -euo pipefail
: "${ANDROID_SERIAL:?Нужен ANDROID_SERIAL}"
ADB=./.tools/android-sdk/platform-tools/adb.exe
"$ADB" -s "$ANDROID_SERIAL" get-state >/dev/null
snap() { for i in 1 2 3 4; do out=$(node scripts/device-v3-snapshot.mjs "$1" 2>/dev/null | tail -1) && echo "$out" | grep -q label && { echo "$out"; return 0; }; sleep 3; done; echo "снимок $1 не получен" >&2; return 1; }
snap before
npm run android:build 2>&1 | grep -E "BUILD|SHA256"
VERSION=$(node -p "require('./package.json').version")
"$ADB" -s "$ANDROID_SERIAL" install -r "artifacts/android/rehearsal-$VERSION-debug.apk" | tail -1
sleep 4
AFTER=$(snap after)
echo "$AFTER"
echo "$AFTER" | grep -q '"preserved":true' && echo "$AFTER" | grep -q '"settingsPreserved":true' || { echo "ВНИМАНИЕ: данные или настройки не совпали" >&2; exit 2; }
