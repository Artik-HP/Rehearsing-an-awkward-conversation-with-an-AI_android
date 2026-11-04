import type { ScenarioV3 } from "../../../shared/scenario-v3";
import { partnerCancelledWeekend } from "./partner-cancelled-weekend";

/**
 * Сценарии в формате ScenarioV3. Пишутся вручную небольшими партиями
 * с содержательной проверкой; валидатор — tests/unit/scenario-v3.test.ts.
 */
export const v3Library: ScenarioV3[] = [partnerCancelledWeekend];
