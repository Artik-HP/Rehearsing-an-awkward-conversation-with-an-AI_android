# Сборка и установка на Android

1. `npm ci`
2. `npm run android:build` — собирает веб-часть, синхронизирует Capacitor и выпускает debug APK в `artifacts/android/rehearsal-<версия>-debug.apk` с SHA-256.
3. Подключите телефон с включённой отладкой по USB и проверьте: `./.tools/android-sdk/platform-tools/adb.exe devices`.
4. Установка поверх с сохранением данных: `ANDROID_SERIAL=<serial> bash scripts/device-install.sh` — снимок хешей до, `adb install -r`, снимок после и сверка.

Debug APK не является релизной сборкой. Release-подпись выполняет владелец своим ключом; ключ в репозиторий не добавляется.
