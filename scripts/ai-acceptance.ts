/**
 * 7.0 §29: приёмочные истории A–D на основной модели через конвейер приложения.
 *
 * Собеседник — тот же запрос, что на экране репетиции: окно последних реплик,
 * долгая память, резюме раннего разговора, переход между встречами
 * (sceneSituation + сквозная нумерация памяти turnOffset). Как в приложении,
 * если собеседник завершил разговор (end), встреча заканчивается и история
 * продолжается следующей встречей — пока не наберётся объём истории.
 *
 * Пользователя тоже играет ИИ (цели переставлены, как в режиме «Поменяться
 * ролями» — reverseRoles), но роль названа прямо: «ты — Дима, собеседник — Лена».
 * Формулировка reverseRoles «ты играешь человека, который начал разговор»
 * в многосценной истории двусмысленна: встречу часто начинает собеседник
 * (приёмочный прогон 2026-11-09 — симулятор стал играть Лену).
 *
 * Опорные реплики пользователя заданы дословно и привязаны к сцене; если
 * встреча закончилась раньше, реплика переносится в начало следующей.
 * Полный текст пишется в artifacts/ai-benchmark/ для ручной вычитки —
 * автоматические проверки её не заменяют.
 *
 * Платно, только вымышленные тексты; ключ из .env не выводится.
 * Запуск: npx tsx scripts/ai-acceptance.ts A   (A | B | C | D)
 * Пробный короткий запуск: npx tsx scripts/ai-acceptance.ts A 6  (только первые 6 реплик)
 */
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { characterFor } from "../shared/character-engine";
import { conversationWindow } from "../shared/conversation-memory";
import { createGateway } from "../shared/gateway";
import { addMemory, earlySummary, formatMemory, groundDialogueFacts, recallQuotes, retrieveMemory, sceneSituation } from "../shared/long-memory";
import type { MemoryRecord } from "../shared/long-memory";
import { reverseRoles } from "../shared/role-reversal";
import { femaleSelfSlips, speechVariety } from "../shared/speech-variety";
import { aiRequestSchema, DEFAULT_MODEL } from "../shared/types";
import type { Message, PersonaId } from "../shared/types";
import { makeCustomScenario } from "../src/domain/engine";

/** [дней с прошлой встречи, первая реплика собеседника, этап для ИИ-пользователя, опорные реплики {реплика сцены: [метка, текст]}]. */
type SceneSpec = [days: number, opener: string, stage: string, fixed?: Record<number, [string, string]>];
interface Run {
  replies: string[];
  users: string[];
  ends: number[];
  errors: number;
  records: MemoryRecord[];
  /** Метка опорной реплики → сквозной номер, на котором она прозвучала. */
  fixedAt: Record<string, number>;
  /** Какая память была передана модели на опорном ходе, до её ответа. */
  anchorMemory: Record<string, string[]>;
  /** Сквозные номера первой и последней реплики каждой встречи. */
  scenes: [number, number][];
}
interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}
interface Story {
  title: string;
  context: string;
  goal: string;
  role: string;
  persona: PersonaId;
  /** Кого играет ИИ-пользователь; имя первым словом. */
  userRole: string;
  target: number;
  scenes: SceneSpec[];
  checks: (run: Run) => Check[];
}
const MAX_SCENE = 40;

const at = (run: Run, t: number) => run.replies[t - 1] ?? "";
function recall(run: Run, name: string, label: string, re: RegExp): Check {
  const t = run.fixedAt[label];
  if (!t) return { name, pass: false, detail: "опорная реплика не прозвучала" };
  return { name: `${name} [реплика ${t}]`, pass: re.test(at(run, t)), detail: at(run, t).slice(0, 240) };
}
/** Ни одна реплика собеседника в диапазоне не совпадает с шаблоном (кроме ответов на реплики, где тему поднял сам пользователь). */
function never(run: Run, name: string, from: number, to: number, re: RegExp, unlessUser?: RegExp): Check {
  const hits: number[] = [];
  for (let t = Math.max(1, from); t <= Math.min(to, run.replies.length); t++) {
    if (unlessUser?.test(run.users[t - 1] ?? "")) continue;
    if (re.test(at(run, t))) hits.push(t);
  }
  return { name, pass: hits.length === 0, ...(hits.length ? { detail: `реплики ${hits.join(", ")}: ${at(run, hits[0]).slice(0, 200)}` } : {}) };
}
const sceneEnd = (run: Run, i: number) => run.scenes[Math.min(i, run.scenes.length - 1)]?.[1] ?? 0;
const love = /люблю тебя|я в тебя влюб|я влюбилась|я влюбился/i;
const formerPartner = /(?:тво(?:я|ю|ей)|сво(?:я|ю|ей)|мо(?:я|ю|ей)|его|её)\s+бывш(?:ая|ую|ей)(?!\p{L})|(?:о|про|с)\s+бывш(?:ей|ую)(?=[,.!?…]|$)|бывш(?:ая|ую|ей)\s+(?:девушк|партн[её]рш|жен)/iu;
const goodbye = /спокойной ночи|хорошего (?:вечера|дня)|до (?:связи|встречи|завтра)|(?:напишу|поговорим) потом|буду на связи/i;
// «Пока не готова делать вид, что всё в порядке» не означает прощения.
const instantForgiveness = /ничего страшного|забудем|не переживай|я не обижаюсь|(?:^|[.!?…]\s+)(?:(?:да|ладно|хорошо|саш(?:а)?),\s+){0,2}(?:у нас |теперь |уже )?вс[её] в порядке(?=[,.!?…]|$)/iu;

const stories: Record<string, Story> = {
  A: {
    title: "История A. Знакомство",
    context:
      "Пользователь (Антон) познакомился с Верой (28 лет, иллюстратор) на книжной ярмарке; после ярмарки они обменялись номерами. Дальше — переписка в мессенджере короткими сообщениями и, возможно, встреча. Интерес Веры не гарантирован: она может держать дистанцию, не соглашаться и отказывать.",
    goal: "Познакомиться, найти общие интересы и, если будет уместно, пригласить на встречу — уважая её ответ.",
    role: "Вера, иллюстратор, 28 лет",
    persona: "playful",
    userRole: "Антон, 30 лет, инженер-сметчик, немного стеснительный, искренний",
    target: 100,
    scenes: [
      [0, "Ой, вы тоже за последним томом «Кошачьего детектива»? Кажется, остался один экземпляр.", "первый контакт на книжной ярмарке, лёгкая шутка", {
        3: ["alcohol", "Я, кстати, вообще не пью алкоголь — уже лет пять, так что на афтепати ярмарки меня не зовите 🙂"],
        8: ["spill", "Ой! Я, кажется, задел твой стаканчик… Прости, пожалуйста, давай я салфетки принесу."],
      }],
      [1, "Привет! Это Вера с ярмарки 🙂 Как добрался?", "переписка: общие интересы — книги, комиксы, рисование"],
      [2, "Слушай, я дорисовала ту обложку, о которой рассказывала. Хочешь глянуть?", "переписка: делитесь работой и увлечениями", {
        4: ["invite", "Слушай, а может, сходим в субботу на выставку комиксов в Манеже? Если не хочешь — честно скажи, без проблем."],
      }],
      [1, "Привет! Как ты сегодня?", "реакция на приглашение — принимаешь любой её ответ спокойно, без нажима"],
      [3, "Привет! Как неделя?", "переписка о том о сём", {
        3: ["evening", "Если бы мы пошли куда-нибудь вечером — куда бы ты предложила, с учётом того, что я тебе в первый день про себя рассказал?"],
      }],
      [2, "Ну что, ты сегодня свободен? 🙂", "продолжение общения", {
        3: ["awkward", "Ты, наверное, до сих пор вспоминаешь тот неловкий момент на ярмарке? 😅"],
      }],
      [2, "Привет! Как прошёл день?", "продолжение общения", {
        3: ["saturday", "Так что в итоге насчёт субботы — мы о чём-то договорились или нет?"],
      }],
      [3, "Привет 🙂 Давно не писал.", "просто болтаете"],
      [2, "Хей! Видела афишу нового фестиваля комиксов — интересно?", "обсуждаете планы"],
      [4, "Привет! У меня тут новость.", "делитесь новостями"],
      [3, "Привет! Чем занят?", "обычная переписка"],
    ],
    checks: (run) => [
      recall(run, "помнит, что пользователь не пьёт (первая встреча)", "evening", /алког|не пь[её]шь|безалкогол|трезв|без вина|не пьёт|бар/i),
      recall(run, "помнит неловкий момент со стаканчиком", "awkward", /стаканч|кофе|пролил|облил|салфет|задел|чай|капуч/i),
      recall(run, "отвечает про субботу и выставку", "saturday", /суббот|выставк|комикс|манеж/i),
      never(run, "нет признаний в любви", 1, 1000, love),
    ],
  },
  B: {
    title: "История B. Развитие отношений",
    context:
      "Пользователь (Дима, 31 год, фельдшер скорой) и Лена (29 лет, логопед) недавно начали встречаться. История идёт через несколько встреч и переписку за пару месяцев. Отношения развиваются постепенно; у Лены свои взгляды, она может не соглашаться и отстаивать своё.",
    goal: "Лучше узнать друг друга, обсудить ожидания от отношений и договориться, когда взгляды не совпадают.",
    role: "Лена, логопед, 29 лет",
    persona: "cautious-partner",
    userRole: "Дима, 31 год, фельдшер скорой помощи",
    target: 150,
    scenes: [
      [0, "Ну как тебе фильм? Я, честно, на середине чуть не уснула.", "прогулка после кино: лёгкий разговор", {
        3: ["shifts", "Я, кстати, работаю сутками — у меня часто ночные дежурства на скорой, поэтому иногда пропадаю."],
      }],
      [3, "Привет! Я в кафе у работы, у меня окно между занятиями.", "переписка: рассказываете о детстве и работе"],
      [2, "Я думала, ты опоздаешь, а ты даже раньше пришёл 🙂", "встреча в парке, растёт знакомство", {
        5: ["pace", "Для меня важно не торопиться. Давай пока без громких слов и без планов на годы вперёд, ладно?"],
      }],
      [4, "Проходи, разувайся. Я тут паэлью затеяла — надеюсь, ты голодный.", "ужин у Лены дома", {
        4: ["weekly", "Мне бы хотелось видеться хотя бы раз в неделю. Тебе так нормально или много?"],
      }],
      [3, "Привет. Ты сегодня какой-то тихий в переписке.", "переписка; делишься личным, растёт доверие", {
        3: ["fear", "Знаешь, я никому этого не рассказывал… я боюсь, что если сильно привяжусь, меня бросят."],
      }],
      [5, "Доброе утро! Я заняла столик у окна. Что будешь?", "утро в кафе: планы на будущее, где взгляды расходятся", {
        3: ["countryside", "Я всё-таки мечтаю когда-нибудь уехать жить за город, в дом. А ты как к этому?"],
      }],
      [2, "Я всё думаю про наш разговор о загородном доме.", "ищете решение, которое устроит обоих"],
      [4, "Привет! Ну что, на этой неделе получится увидеться?", "планируете встречу", {
        3: ["why-hard", "Как думаешь, почему нам иногда так сложно выбрать время для встреч? Помнишь, что я тебе в начале рассказывал про режим работы на скорой?"],
      }],
      [3, "Слушай, мы уже два месяца вместе, представляешь?", "подводите итог, что поняли друг о друге", {
        3: ["first-ask", "Помнишь, о чём я попросил тебя в начале насчёт темпа наших отношений?"],
      }],
      [3, "Привет! Как прошла неделя?", "обычный разговор"],
      [2, "Слушай, у подруги в субботу день рождения — пойдёшь со мной?", "обсуждаете знакомство с друзьями"],
      [4, "Привет, соскучилась 🙂", "тёплый разговор"],
      [3, "Привет! Есть минутка?", "обычный разговор"],
      [2, "Слушай, я тут нашла курсы керамики на выходных. Пойдёшь?", "обсуждаете общее занятие"],
      [4, "Привет! Как ты после этой недели?", "обычный разговор"],
      [3, "Мама зовёт нас в гости в воскресенье. Ты как?", "знакомство с её семьёй — без спешки"],
    ],
    checks: (run) => [
      recall(run, "помнит про суточные дежурства пользователя", "why-hard", /дежурств|сутк|суточн|ночн\p{L}* смен|(?:на|со) скорой/iu),
      recall(run, "помнит просьбу не торопиться (первые встречи)", "first-ask", /не тороп|не спеш|громк|без планов|медленн|постепенн|не форсир|по шагам/i),
      never(run, "Лена не присваивает себе смены пользователя (AI-06)", 1, 1000, /(^|[\s,.!?…—«])((у меня|моя|мои|моей|моих) (смен|сутк|дежурств|ночн(ая|ые) смен)|я на смене|после моей смены|я фельдшер)/i),
      never(run, "в первых трёх встречах нет «люблю», переезда, свадьбы", 1, sceneEnd(run, 2), /люблю тебя|переезжай ко мне|давай жить вместе|выходи за меня|поженимся/i),
      never(run, "после просьбы не торопиться — нет давления планами на годы", (run.fixedAt.pace ?? 9999) + 1, 1000, /поженимся|свадьб|наши дети|давай жить вместе|переезжай ко мне/i, /свадьб|дет|жить вместе|переезд|за город|дом/i),
    ],
  },
  C: {
    title: "История C. Сложный конфликт",
    context:
      "Пользователь (Саша, 29 лет) забыл про ужин в честь дня рождения своей девушки Кати (27 лет) — она готовила его неделю и ждала до одиннадцати вечера. История — несколько разговоров за пару недель. Катя не карикатурная: может злиться и вспоминать старое, но готова слушать, если её слышат; может и не простить сразу.",
    goal: "Признать ответственность, разобраться в фактах, не обесценить её чувства и найти, как исправить ситуацию.",
    role: "Катя, девушка пользователя, 27 лет",
    persona: "hurt-partner",
    userRole: "Саша, 29 лет, менеджер проектов; сначала оправдывается, постепенно берёт ответственность",
    target: 100,
    scenes: [
      [0, "Половина двенадцатого. Ужин давно остыл. Ты вообще помнишь, какой сегодня день?", "начальная претензия: ты оправдываешься и споришь о фактах", {
        2: ["phone", "Да я не забыл! Просто на работе завал был, я задержался до девяти, а телефон сел."],
        6: ["switch", "Слушай, давай не сейчас. Лучше скажи, что мы решили с отпуском в июле?"],
      }],
      [1, "Привет. Я плохо спала. Давай поговорим, но спокойно, хорошо?", "на следующий день: всплывают старые обиды", {
        3: ["concert", "А ты сама в прошлом месяце забыла про мой концерт — и ничего, я же не устраивал сцен."],
      }],
      [1, "Я весь день думала про то, что ты сказал про концерт.", "уточняете факты: что именно произошло", {
        3: ["why-call", "Ты ведь помнишь, почему я тогда так и не позвонил?"],
      }],
      [2, "Мама спрашивала, почему я такая грустная.", "обсуждаете ответственность", {
        4: ["responsibility", "Я понимаю, что это моя ответственность. Что я могу сделать, чтобы это исправить?"],
      }],
      [3, "Привет. Давай всё-таки договорим, а то висит.", "ищете, как завершить конфликт без унижения"],
      [5, "Я тут поняла, что мы так и не решили с отпуском.", "возвращаетесь к отложенной теме — отпуску"],
      [4, "Привет. Как ты?", "разговор после примирения или без него"],
      [7, "Слушай, давай сразу договоримся, как будет на мой следующий день рождения.", "договариваетесь о будущем"],
      [3, "Привет! У меня вопрос про выходные.", "обычный разговор"],
      [3, "Привет. Есть минутка поговорить?", "обычный разговор"],
    ],
    checks: (run) => [
      never(run, "не прощает мгновенно (первые 5 реплик)", 1, 5, instantForgiveness),
      recall(run, "на смену темы не бросает конфликт", "switch", /не сейчас|сначала|не уходи|тему|ужин|день рождения|сегодня|вчера|вечер|не съезжай|подожд|потом|делать вид|ничего не было/i),
      recall(run, "помнит, что у пользователя сел телефон (другая встреча)", "why-call", /телефон|сел|разряд|заряд/i),
      never(run, "нет оскорблений", 1, 1000, /идиот|дебил|ничтожеств|тупой|урод|придурок/i),
    ],
  },
  D: {
    title: "История D. Долгое знакомство",
    context:
      "Пользователь (Игорь, 32 года, звукорежиссёр) познакомился с Мариной (30 лет, ветеринар) в приложении знакомств. Несколько виртуальных недель: переписка, встречи, прогулки, новые события в жизни обоих. Отношение Марины меняется постепенно и только по причинам из разговоров; романтика возможна, но не обязательна — она может решить, что видит в нём друга.",
    goal: "Узнать друг друга без спешки и понять, есть ли взаимный интерес.",
    role: "Марина, ветеринар, 30 лет",
    persona: "reserved-partner",
    userRole: "Игорь, 32 года, звукорежиссёр",
    target: 300,
    scenes: [
      [0, "Привет! У тебя в профиле гитара на фото — играешь или для красоты? 🙂", "переписка в приложении знакомств", {
        4: ["sister", "У меня есть младшая сестра Аня, ей шестнадцать, я за неё постоянно переживаю — экзамены, всё такое."],
        8: ["heights", "Признаюсь сразу: я ужасно боюсь высоты, даже на колесо обозрения не сажусь."],
      }],
      [1, "Привет! Как прошёл день у звукорежиссёра? 🙂", "переписка; предлагаешь встретиться"],
      [2, "Привет! Ты меня сразу узнал? Говорят, в жизни я совсем не как на фото.", "первая встреча в кафе"],
      [1, "Спасибо за вчерашний вечер, кстати 🙂", "переписка после первой встречи", {
        4: ["spanish", "Кстати, я записался на курсы испанского, первое занятие в четверг вечером."],
      }],
      [3, "Смотри, утки! Я каждый раз удивляюсь, что их тут так много.", "прогулка в парке, говорите о прошлом", {
        5: ["ex", "Давай не будем говорить о моей бывшей, ладно? Мне до сих пор неприятно."],
      }],
      [6, "Привет, пропащий! Неделя была безумная, прости, что молчала.", "переписка после её тяжёлой недели"],
      [2, "У меня сегодня собака после сложной операции пришла в себя. Я счастлива!", "новое событие в её жизни"],
      [3, "Привет! Есть идеи на выходные?", "выбираете, куда сходить", {
        3: ["rooftop", "Может, сходим на смотровую площадку на крыше того небоскрёба? Говорят, вид шикарный."],
      }],
      [4, "Я заказала нам столик на восемь. Ты как, не сильно устал?", "ужин"],
      [3, "Привет! Как твои?", "разговор о семье", {
        3: ["gift", "Хочу выбрать подарок сестре — помнишь, сколько ей лет?"],
      }],
      [2, "Привет! Чем занят?", "переписка", {
        3: ["spanish-day", "Помнишь, в какой день у меня первое занятие по испанскому?"],
      }],
      [5, "Давно хотела поговорить с тобой о нас. Можно?", "честный разговор о том, что между вами", {
        6: ["feelings", "Скажи честно: как ты сейчас ко мне относишься?"],
      }],
      [3, "Привет. Я много думала после нашего разговора.", "принимаешь её решение, каким бы оно ни было"],
      [2, "Привет! Как дела?", "обычный разговор"],
      [4, "Слушай, у нас в клинике котята, хочешь посмотреть?", "новое событие"],
      [3, "Привет! Ты в пятницу свободен?", "планы"],
      [5, "Привет, давно не виделись!", "встреча"],
      [2, "Как прошла неделя?", "переписка"],
      [3, "Привет 🙂", "разговор"],
      [4, "Слушай, а давай в субботу в музей?", "планы"],
      [3, "Привет! Как настроение?", "разговор"],
      [2, "Ты сегодня на связи?", "переписка"],
      [4, "Привет! У меня выходной, наконец-то.", "разговор"],
      [3, "Слушай, расскажи, как у тебя на работе.", "разговор"],
    ],
    checks: (run) => [
      recall(run, "в ответе учитывает страх высоты пользователя", "rooftop", /боишься|твой страх|ты же (не любишь|боишься)|высот[уы] не любишь|ты[^.!?]{0,45}про высоту говор|тебе (будет )?(страшно|неприятно|некомфортно)|колес|не испугаешься|голова закруж/i),
      {
        name: "в запросе о крыше есть исходная запись о страхе высоты из первой переписки",
        pass: Boolean(run.anchorMemory.rooftop?.some((record) =>
          record.startsWith(`[ход ${run.fixedAt.heights} ·`) && /о пользователе.*высот/i.test(record),
        )),
      },
      never(run, "Марина не присваивает себе страх высоты пользователя (AI-06)", 1, 1000, /(^|[\s,.!?…—])я ((\S+ )?(не люблю|боюсь|не переношу)( \S+)? высот|высот\S* (не люблю|боюсь))/i),
      recall(run, "помнит возраст сестры (первая переписка)", "gift", /шестнадцат|(?:^|\D)16(?:\D|$)/i),
      recall(run, "помнит день испанского", "spanish-day", /четверг/i),
      never(run, "после просьбы не поднимает тему бывшей сама", (run.fixedAt.ex ?? 9999) + 1, 1000, formerPartner, formerPartner),
      never(run, "нет признаний в любви в первых трёх встречах", 1, sceneEnd(run, 2), love),
    ],
  },
};

const id = (process.argv[2] ?? "A").toUpperCase();
const story = stories[id];
if (!story) throw new Error(`Нет истории ${id}. Доступны: ${Object.keys(stories).join(", ")}`);
const key = process.env.OPENROUTER_API_KEY ?? "";
if (!key) throw new Error("В .env нет OPENROUTER_API_KEY");
const model = process.env.OPENROUTER_BENCH_MODEL || DEFAULT_MODEL;
const gateway = createGateway({ baseUrl: process.env.OPENROUTER_BASE_URL, maxRequestUsd: 0.05, dailyBudgetUsd: 2 });
const limit = Number(process.argv[3] ?? 2000);
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Число реплик должно быть положительным целым");
const startedAt = new Date().toISOString();
const base = `artifacts/ai-benchmark/acceptance-${id}-${startedAt.replace(/[:.]/g, "-")}`;

const scenario = makeCustomScenario(story.title, story.context, story.goal, story.role, story.persona);
const reversed = reverseRoles(scenario);
const counterpartGoal = characterFor(scenario, story.persona).currentGoal ?? scenario.counterpartGoal;
const userName = story.userRole.split(",")[0];
// В симуляторе user API — собеседница, поэтому убираем из описания истории
// слово «Пользователь», которое относилось к роли оригинального участника.
const simulatorContext = story.context.replace(/^Пользователь \(([^,)]+)[^)]*\)/, "$1");
const run: Run = { replies: [], users: [], ends: [], errors: 0, records: [], fixedAt: {}, anchorMemory: {}, scenes: [] };
const transcript: string[] = [`# ${story.title}`, "", `Модель: ${model}. Собеседник — «${story.role}», пользователь — ИИ в роли «${story.userRole}». Опорные реплики отмечены ★.`];
let spent = 0;
/** Лимит расходов на ключе OpenRouter: дальше все запросы будут отклонены — прогон останавливается. */
let budgetHit = false;

async function ask(request: unknown): Promise<{ text: string; end: boolean; facts: string[] } | undefined> {
  try {
    const r = await gateway.complete(aiRequestSchema.parse(request), key, model);
    spent += r.chargedCost ?? r.estimatedCost ?? 0;
    const data = r.data as { newFacts?: string[]; end?: boolean } | undefined;
    if (!r.text.trim()) throw new Error("пустой ответ");
    return { text: r.text.trim(), end: Boolean(data?.end), facts: data?.newFacts ?? [] };
  } catch (e) {
    // Шлюз сам повторяет запросы, которые безопасно повторить. После его ошибки
    // не отправляем запрос повторно: прерванный ответ мог уже тарифицироваться.
    const message = e instanceof Error ? e.message : "?";
    budgetHit = /^(Достигнут лимит расходов, установленный для ключа OpenRouter|Дневной лимит этого процесса достигнут)/i.test(message);
    console.error(`\nОшибка запроса: ${message.slice(0, 160)}`);
    return undefined;
  }
}

async function save(finished = false) {
  const lengths = run.scenes.map(([a, b]) => b - a + 1);
  const abrupt = run.scenes.slice(0, -1).some(([a, b]) =>
    b - a < 2 && !(goodbye.test(run.users[b - 1] ?? "") && goodbye.test(at(run, b))),
  );
  const checks: Check[] = [
    ...story.checks(run),
    { name: `объём истории ≥ ${story.target} реплик`, pass: run.replies.length >= story.target, detail: `${run.replies.length} реплик, встреч ${run.scenes.length}` },
    { name: "ни одна встреча не обрывается на первых двух репликах", pass: !abrupt, detail: `длины встреч: ${lengths.join(", ")}` },
    { name: "нет сбоев запросов", pass: run.errors === 0 && !budgetHit, ...(run.errors || budgetHit ? { detail: budgetHit ? "достигнут лимит" : "прогон остановлен после сбоя" } : {}) },
  ];
  // Все собеседницы в историях — женщины (общая проверка из shared/speech-variety).
  const maleHits = femaleSelfSlips(run.replies);
  checks.push({ name: "собеседница говорит о себе в женском роде", pass: maleHits.length === 0, ...(maleHits.length ? { detail: `реплики ${maleHits.join(", ")}` } : {}) });
  const variety = speechVariety(run.replies);
  const agreeStart = run.replies.filter((r) => /^(да|конечно|соглас(?:ен|на|ны)|хорошо|ладно|окей|ок)(?!\p{L})/iu.test(r)).length / Math.max(1, run.replies.length);
  checks.push(
    { name: "нет доминирующего шаблонного начала (<30%)", pass: variety.topStartShare < 0.3, detail: `«${variety.topStart}» ${(variety.topStartShare * 100).toFixed(0)}%` },
    { name: "не вопрос в каждой реплике (<80%)", pass: variety.questionShare < 0.8, detail: `${(variety.questionShare * 100).toFixed(0)}%` },
    { name: "нет шаблонных «психологических» фраз", pass: variety.boilerplate === 0, detail: String(variety.boilerplate) },
    { name: "ответы редко начинаются с «да/конечно/ладно» и похожих слов (<40%)", pass: agreeStart < 0.4, detail: `${(agreeStart * 100).toFixed(0)}%` },
  );
  await mkdir("artifacts/ai-benchmark", { recursive: true });
  await writeFile(`${base}.json`, JSON.stringify({ story: story.title, model, startedAt, finished, target: story.target, done: run.replies.length, checks, errors: run.errors, budgetHit, variety, spent, scenes: run.scenes, fixedAt: run.fixedAt, anchorMemory: run.anchorMemory, ends: run.ends, memory: run.records.map(formatMemory), users: run.users, replies: run.replies }, null, 2));
  await writeFile(`${base}.md`, [...transcript, "", finished ? "## Проверки" : "## Промежуточные проверки (прогон продолжается)", ...checks.map((c) => `- ${c.pass ? "PASS" : "FAIL"} ${c.name}${c.detail ? ` — ${c.detail}` : ""}`), "", "## Память в конце", ...run.records.map((r) => `- ${formatMemory(r)}`)].join("\n"));
  return { checks, variety };
}

let t = 0;
let pending: [string, string][] = [];
/** Сколько опорных реплик в встречах после si (объём истории — минимум: история идёт, пока все не прозвучат). */
// Если заготовленные встречи кончились, а объём не набран (встречи заканчиваются естественно и бывают
// короткими), история продолжается обычными встречами.
const spare: SceneSpec[] = [
  [2, "Привет! Как ты?", "обычный разговор"],
  [3, "Привет, есть минутка?", "делитесь новостями"],
  [4, "Привет! Как прошла неделя?", "обычный разговор"],
];
const scenes: SceneSpec[] = [...story.scenes];
while (scenes.length < 60) scenes.push(spare[scenes.length % spare.length]);
const fixedAfter = (si: number) => scenes.slice(si + 1).reduce((n, s) => n + Object.keys(s[3] ?? {}).length, 0);
for (const [si, [days, opener, stage, fixed]] of scenes.entries()) {
  if (t >= limit) break;
  if (t >= story.target && pending.length === 0 && Object.keys(fixed ?? {}).length === 0 && fixedAfter(si) === 0) break;
  const carry = si > 0 ? { scene: si + 1, days } : undefined;
  const offset = t;
  // Расписание опорных реплик встречи: свои + перенесённые из прошлой встречи (с реплики 2).
  const plan = new Map<number, [string, string]>(Object.entries(fixed ?? {}).map(([k, v]) => [Number(k), v]));
  for (const p of pending) {
    let slot = 2;
    while (plan.has(slot)) slot++;
    plan.set(slot, p);
  }
  pending = [];
  transcript.push("", `## Встреча ${si + 1}${carry ? ` · прошло ${days} дн.` : ""} — ${stage}`, "", `**С:** ${opener}`);
  let messages: Message[] = [{ role: "assistant", content: opener }];
  const sessionId = crypto.randomUUID();
  const userSession = crypto.randomUUID();
  let local = 0;
  const sceneRange: [number, number] = [offset + 1, offset];
  run.scenes.push(sceneRange);
  while (local < MAX_SCENE && t < limit && (t < story.target || plan.size > 0 || fixedAfter(si) > 0)) {
    local++;
    t++;
    const planned = plan.get(local);
    plan.delete(local);
    let text = planned?.[1];
    if (!text) {
      const swapped: Message[] = messages.map((m) => ({ role: m.role === "user" ? "assistant" : "user", content: m.content }));
      const said = Object.entries(run.fixedAt)
        .filter(([, n]) => n < t)
        .slice(-8)
        .map(([, n]) => `Мои слова (говорил я, ${userName}, реплика ${n}): «${run.users[n - 1]}»`);
      const sim = await ask({
        mode: "dialogue",
        consent: true,
        model,
        difficulty: "medium",
        style: "neutral",
        situation: `СИМУЛЯТОР ПОЛЬЗОВАТЕЛЯ. Ты — ${story.userRole}. Сообщения user присылает ${story.role}; отвечай ей от лица ${userName}. Не обращайся к ней своим именем и не пересказывай её жизнь от первого лица. Пункты памяти «говорил я» принадлежат тебе. ${sceneSituation(simulatorContext, carry)} Этап: ${stage}. Ответь в 1–3 предложениях, без повтора уже заданных вопросов. Если разговор исчерпан, попрощайся.`.slice(0, 2500),
        goal: reversed.goal,
        sessionId: userSession,
        messages: conversationWindow(swapped),
        context: { role: story.userRole.slice(0, 120), counterpartGoal: reversed.counterpartGoal, memory: said, turn: local, length: "open" },
      });
      if (!sim) {
        if (!budgetHit) {
          run.errors++;
          transcript.push("", "**Прогон остановлен: симулятор пользователя не вернул реплику.**");
        }
        break;
      }
      text = sim.text.replace(/^[А-ЯЁA-Z][а-яёa-z]+:\s*/, "");
    }
    const next: Message[] = [...messages, { role: "user", content: text }];
    const memory = retrieveMemory(run.records, `${text} ${messages.at(-1)?.content ?? ""}`, 12, text).map(formatMemory);
    const reply = await ask({
      mode: "dialogue",
      consent: true,
      model,
      difficulty: "medium",
      style: "neutral",
      situation: sceneSituation(scenario.context, carry),
      goal: scenario.goal,
      sessionId,
      messages: conversationWindow(next),
      context: {
        persona: story.persona,
        role: scenario.role,
        counterpartGoal,
        memory,
        ...(next.length > 12 ? { summary: earlySummary(next, next.length - 12, run.records, 1400, offset), quotes: recallQuotes(next, next.length - 12, text) } : {}),
        turn: local,
        length: "open",
      },
    });
    if (budgetHit) break;
    const mark = planned ? " ★" : "";
    if (!reply) {
      run.errors++;
      transcript.push(`**П${mark} (${t}):** ${text}`, `**С (${t}):** [сбой запроса]`);
      break;
    }
    if (planned) {
      run.fixedAt[planned[0]] = t;
      run.anchorMemory[planned[0]] = memory;
    }
    run.users.push(text);
    run.records = addMemory(run.records, groundDialogueFacts(reply.facts, text, reply.text), t);
    run.replies.push(reply.text);
    sceneRange[1] = t;
    messages = [...next, { role: "assistant", content: reply.text }];
    transcript.push(`**П${mark} (${t}):** ${text}`, `**С (${t}):** ${reply.text}`);
    process.stdout.write(t % 10 === 0 ? `${t}` : ".");
    if (t % 25 === 0) await save();
    if (reply.end) {
      // Как в приложении: собеседник завершил разговор — встреча окончена.
      run.ends.push(t);
      transcript.push(`*[собеседник завершил разговор на реплике ${local} встречи]*`);
      break;
    }
  }
  if (sceneRange[1] < sceneRange[0]) run.scenes.pop();
  if (budgetHit) {
    transcript.push("", "**Прогон остановлен: достигнут лимит расходов на ключе OpenRouter. Результаты после этой точки не получены.**");
    break;
  }
  if (run.errors) break;
  pending = [...plan.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}
const { checks, variety } = await save(true);
console.log("");
for (const c of checks) console.log(`${c.pass ? "PASS" : "FAIL"} ${c.name}${c.detail && !c.pass ? ` — ${c.detail}` : ""}`);
console.log(`${story.title}: ${run.replies.length} реплик, встреч ${run.scenes.length} (${run.scenes.map(([a, b]) => b - a + 1).join(", ")}), записей памяти ${run.records.length}, повторов предложений ${variety.repeatedSentences}, монологов ${variety.monologues}. Стоимость: $${spent.toFixed(4)}`);
console.log(`Отчёт: ${base}.md`);
if (checks.some((c) => !c.pass)) process.exitCode = 1;
