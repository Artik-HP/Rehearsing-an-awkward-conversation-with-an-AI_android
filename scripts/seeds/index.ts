import { boundaries } from "./boundaries";
import { business } from "./business";
import { everyday } from "./everyday";
import { family } from "./family";
import { medical } from "./medical";
import { romance } from "./romance";
import { work } from "./work";

export const allSeeds = [
  ...romance,
  ...boundaries,
  ...medical,
  ...work,
  ...family,
  ...business,
  ...everyday,
];
