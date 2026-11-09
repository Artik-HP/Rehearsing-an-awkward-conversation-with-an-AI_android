import { useState } from "react";

/** 5.1 §12: обучение при первом запуске — не больше пяти экранов. */
const steps = [
  { title: "Что умеет приложение", text: "Репетировать трудные разговоры с виртуальным собеседником: знакомство, отказ, ссору, разговор с врачом или начальником. Собеседник может согласиться, сомневаться или отказать." },
  { title: "Готовые сценарии", text: "Откройте «Сценарии», выберите ситуацию и нажмите на карточку. Готовые сценарии работают без интернета." },
  { title: "Свой разговор", text: "На главном экране нажмите «Создать свой разговор», опишите ситуацию своими словами и начните — за минуту." },
  { title: "Голос и облачный ИИ", text: "Записи голоса остаются на телефоне. Живой ИИ-собеседник получает только текст и только после вашего согласия." },
  { title: "Где найти справку", text: "Значок ⓘ рядом с настройкой объясняет её. Полное руководство — в разделе «Справка». Обучение можно пройти снова из настроек." },
];
export const ONBOARDING_KEY = "rehearsal-onboarded";
export function shouldShowOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) !== "1";
  } catch {
    return false;
  }
}
export function Onboarding({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const done = () => {
    try {
      localStorage.setItem(ONBOARDING_KEY, "1");
    } catch {
      /* ignore */
    }
    onClose();
  };
  const step = steps[i];
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <small>
          Шаг {i + 1} из {steps.length}
        </small>
        <h2 id="onboarding-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="row-actions">
          {i > 0 && (
            <button className="button subtle" onClick={() => setI(i - 1)}>
              Назад
            </button>
          )}
          {i < steps.length - 1 ? (
            <>
              <button className="button subtle" onClick={done}>
                Пропустить
              </button>
              <button className="button primary" onClick={() => setI(i + 1)}>
                Далее
              </button>
            </>
          ) : (
            <button className="button primary" onClick={done}>
              Начать
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
