import { boundaries } from "./boundaries";
import { business } from "./business";
import { everyday } from "./everyday";
import { family } from "./family";
import { friends } from "./friends";
import { medical } from "./medical";
import { parenting } from "./parenting";
import { romance } from "./romance";
import { study } from "./study";
import { work } from "./work";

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
];
