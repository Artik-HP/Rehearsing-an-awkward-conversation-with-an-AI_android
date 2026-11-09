import type { PerspectiveOutput } from "../../shared/ai-schemas";
export function PerspectiveView({ data }: { data: PerspectiveOutput }) {
  return (
    <section className="perspective-view report">
      <h3>Взгляд со стороны собеседника</h3>
      <p>{data.summary}</p>
      <p className="micro-copy">
        Это возможные объяснения поведения виртуальной роли. Их нужно проверять
        вопросами, а не считать знанием мыслей реального человека.
      </p>
      {data.hypotheses.map((item, index) => (
        <article className="perspective-hypothesis" key={index}>
          <h4>Гипотеза {index + 1}</h4>
          <p>{item.interpretation}</p>
          <blockquote>
            <q>{item.quote}</q>
            <small>
              {item.speaker === "user"
                ? "Ваша реплика"
                : "Реплика виртуального собеседника"}
            </small>
          </blockquote>
          <strong>Как уточнить</strong>
          <p>{item.question}</p>
        </article>
      ))}
      {!data.hypotheses.length && (
        <p>
          Подтверждённых цитат недостаточно. Попробуйте после более
          содержательного разговора.
        </p>
      )}
      <p className="micro-copy">{data.limits}</p>
    </section>
  );
}
