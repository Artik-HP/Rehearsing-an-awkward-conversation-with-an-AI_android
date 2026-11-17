import type { ScenarioV3 } from "../../../shared/scenario-v3";
import { partnerCancelledWeekend } from "./partner-cancelled-weekend";
import { finBankRestructuring } from "./fin-bank-restructuring";
import { finCollectorCall } from "./fin-collector-call";
import { finFriendOwes } from "./fin-friend-owes";
import { finSiblingLoan } from "./fin-sibling-loan";
import { financeNextFour } from "./fin-next-four";
import { partnerBatch2 } from "./partner-batch2";
import { datingIntimacyBatch1 } from "./dating-intimacy-batch1";
import { datingV8 } from "./dating-v8";
import { jobNoDiploma } from "./job-no-diploma";
import { partnerBigPurchase } from "./partner-big-purchase";
import { partnerChores } from "./partner-chores";
import { partnerForgotBirthday } from "./partner-forgot-birthday";
import { partnerJobOtherCity } from "./partner-job-other-city";
import { partnerMeetParents } from "./partner-meet-parents";
import { partnerNotReadyMoveIn } from "./partner-not-ready-move-in";
import { partnerPhoneDinner } from "./partner-phone-dinner";
import { partnerPublicJokes } from "./partner-public-jokes";
import { partnerPuppy } from "./partner-puppy";
import { partnerSuggestSpecialist } from "./partner-suggest-specialist";

/**
 * Сценарии в формате ScenarioV3. Пишутся вручную небольшими партиями
 * с содержательной проверкой; проверка — npx tsx scripts/v3-check.ts
 * и tests/unit/scenario-v3.test.ts. Эталон идёт первым.
 */
export const v3Library: ScenarioV3[] = [
  partnerCancelledWeekend,
  finBankRestructuring,
  finCollectorCall,
  finFriendOwes,
  finSiblingLoan,
  ...financeNextFour,
  partnerBigPurchase,
  partnerChores,
  partnerForgotBirthday,
  partnerJobOtherCity,
  partnerMeetParents,
  partnerNotReadyMoveIn,
  partnerPhoneDinner,
  partnerPublicJokes,
  partnerPuppy,
  partnerSuggestSpecialist,
  ...partnerBatch2,
  ...datingIntimacyBatch1,
  jobNoDiploma,
  ...datingV8,
];
