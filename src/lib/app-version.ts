/**
 * Версия программы. Источник — package.json: Vite встраивает её при сборке
 * (vite.config.ts → define), Android берёт тот же номер в build.gradle.
 */
declare const __APP_VERSION__: string;
declare const __APP_BUILD__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
export const APP_BUILD: string = typeof __APP_BUILD__ === "string" ? __APP_BUILD__ : "";

/** «Версия 7.0.0» или «Версия 7.0.0 · сборка 2026-11-09 · abc1234». */
export function versionLabel(withBuild = false): string {
  return `Версия ${APP_VERSION}${withBuild && APP_BUILD ? ` · сборка ${APP_BUILD}` : ""}`;
}
