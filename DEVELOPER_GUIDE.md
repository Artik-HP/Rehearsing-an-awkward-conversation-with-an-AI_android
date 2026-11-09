# Руководство разработчика

## Стек

React 19 + TypeScript (strict) + Vite, Capacitor 8 (Android WebView), Node/Express API для веб-режима, zod v4 для схем, IndexedDB (idb), Vitest, Playwright (+axe).

## Команды

- `npm run check` — типы, unit/integration-тесты, сборка.
- `npm run test:e2e` — браузерные тесты (desktop и мобильная раскладка).
- `npm run android:build` — debug APK в `artifacts/android/`.
- `npx tsx scripts/v3-check.ts` — проверка сценариев V3 (структура, эвристики, межсценарные повторы).
- `npx tsx scripts/v3-quality.ts` — карточка качества `SCENARIO_QUALITY.md`.
- `npx tsx scripts/ai-benchmark.ts` — эталонные диалоги на живой модели (платно, ключ из `.env`).
- `ANDROID_SERIAL=<serial> bash scripts/device-install.sh` — установка на телефон со сверкой данных. Никогда не используйте `pm clear` и `device-smoke.mjs` на пользовательском устройстве.

## Где что лежит

- `shared/` — чистые модули без React: типы и схемы, граф сценариев, симуляция состояния, долгая память, зеркало, обмен ролями, несколько участников, шлюз ИИ.
- `src/data/v3/` — авторские сценарии ScenarioV3. Новый сценарий: файл + регистрация в `index.ts` + `v3-check`.
- `src/domain/` — движок, режимы, рекомендации, анализ.
- `src/components/Rehearsal.tsx` — экран репетиции (крупный; выделение DialogueController — в ROADMAP).
- `src/lib/` — хранилище, настройки, черновик, диагностика, тарифы, нативный мост.

## Правила

Не менять порядок `categories` и `personaIds` — только добавлять в конец (на индексы ссылаются иконки и сохранённые попытки). Новые поля настроек и сообщений — только необязательные. Тексты пользователя не попадают в диагностику и логи.
