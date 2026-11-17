import { boundaries } from "./boundaries";
import { boundariesV8 } from "./boundaries-v8";
import { business } from "./business";
import { businessV8 } from "./business-v8";
import { everyday } from "./everyday";
import { family } from "./family";
import { familyV8 } from "./family-v8";
import { friends } from "./friends";
import { friendsV8 } from "./friends-v8";
import { financeV8 } from "./finance-v8";
import { medical } from "./medical";
import { medicalV8 } from "./medical-v8";
import { parenting } from "./parenting";
import { romance } from "./romance";
import { study } from "./study";
import { work } from "./work";
import { workV8 } from "./work-v8";

export const allSeeds = [
  ...romance,
  ...boundaries,
  ...medical,
  ...work,
  ...family,
  ...business,
  ...everyday,
  ...friends,
  ...study,
  ...parenting,
  ...boundariesV8,
  ...medicalV8,
  ...workV8,
  ...familyV8,
  ...businessV8,
  ...friendsV8,
  ...financeV8,
];
