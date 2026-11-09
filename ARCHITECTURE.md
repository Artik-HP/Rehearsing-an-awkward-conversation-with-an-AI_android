# Архитектура · 7.0.0

Дополнение 7.0: долгий контекст и память — `shared/long-memory.ts`, `shared/conversation-memory.ts`, журнал событий `shared/event-log.ts`, метрика речи `shared/speech-variety.ts` ([LONG_CONTEXT_ENGINE.md](LONG_CONTEXT_ENGINE.md), [MEMORY_ARCHITECTURE.md](MEMORY_ARCHITECTURE.md)). Версия программы — `src/lib/app-version.ts` (встраивается Vite из `package.json`; Android читает тот же файл в `android/app/build.gradle`). Новых хранилищ IndexedDB и миграций нет.

Дополнение alpha.2: QuickPreparation + domain/preparation.ts собирают локальный план и создают персональную репетицию без автоматической записи. PerspectiveView выводит отдельный ответ perspective из общего шлюза; shared/perspective-evidence.ts сверяет точную цитату с ролью говорящего. ReviewReflection хранит раздельные черновики комментариев по выводам и сохраняет их в существующий store notes лишь по действию пользователя. Новых хранилищ и миграций нет. Категория «Финансы и долги» добавлена в конец массива категорий; библиотека содержит 201 встроенный сценарий / 19 V3.

Развивается существующая React/TypeScript/Capacitor архитектура; данные и ID прежних сценариев сохранены. Веб-версия использует Node API, Android работает самостоятельно с нативным HTTPS и Keystore. Автономный путь не зависит от OpenRouter.

| Компонент | Владеющий код | Состояние |
|---|---|---|
| Scenario Engine | shared/graph.ts, src/domain/engine.ts | 182 старых сценария; полноценная ScenarioV3 ещё впереди |
| Dialogue Engine | src/domain/engine.ts, components/Rehearsal.tsx | Графовые ходы, свободный текст, ветки, облачный диалог |
| Character Engine | shared/character-engine.ts, simulation.ts | 25 профилей; новый расширяемый контракт |
| Emotional State | shared/emotional-engine.ts | 9 вычисляемых величин из базового состояния и длины беседы |
| Context Memory | shared/conversation-memory.ts, MemorySettings.tsx | Снимки веток, редактирование, opt-in память сценария |
| AI Orchestrator | shared/gateway.ts, request-gate.ts, ai-schemas.ts | Модульные промпты, схемы, расходы, таймауты, лимиты |
| Voice Engine | src/lib/speech.ts, AudioPanel, RehearsalNativePlugin.java | Локальный голос и запись; полная ручная проверка STT ещё нужна |
| Communication Coach | domain/analysis.ts, evaluation-evidence.ts | Локальный разбор, ИИ-тренер/оценщик, проверка цитат |
| Scenario Generator | pages/Builder.tsx, shared/graph.ts | Генерация семени и безопасное построение графа |
| Difficulty | shared/difficulty-controller.ts | Семь режимов и ограниченная локальная адаптация |
| Progress | pages/Progress.tsx, lib/storage.ts | История, сравнение, план по навыку |
| Privacy | preferences.ts, storage.ts, conversation-safety.ts | Согласия, приватный режим, управление памятью; отдельный facade ещё не выделен |

Границы и миграция: IndexedDB v3 добавляет только scenarioMemory; существующие пять хранилищ не переписываются. Поля trainingMode и memorySnapshot необязательны для прежних попыток. Старые пять значений Difficulty остаются внутренним совместимым контрактом, семь пользовательских режимов задают профиль поверх него.

Сеть: UI → ai.send → общий gateway → нативный HTTPS либо Node API → OpenRouter. На Android native-fetch.ts связывает AbortSignal с requestId/cancelRequest; нативное соединение освобождается при отмене и уничтожении плагина. Ключ не проходит через JS. На веб-сервере отключение HTTP-клиента отменяет внешний запрос.

Ветвление восстанавливает снимок памяти и количество поворотов из сохранённой части беседы. Отменённая ветка хранится для сравнения и учитывается при определении чувствительного содержимого попытки. Полное сравнение десяти альтернатив и генерация десяти независимых исходов пока не реализованы.

UI репетиции пока остаётся большим stateful-компонентом. Связность уменьшена отдельными чистыми контрактами, но полное преобразование в независимые контроллеры и lazy loading ещё не закончено. Основной JS около 1,16 МБ, около 308 КБ gzip; предупреждение размера сборки не скрыто.

Отдельные документы модулей и точные ограничения — README.md, TEST_REPORT.md и NEXT_STEPS.md.
