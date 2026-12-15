/** What a spoken phrase asks for. These rules work without Claude; with a key, Claude interprets freer speech. */
export type VoiceIntent = "task" | "consultation" | "consultation_done" | "note" | "client" | "today" | "week" | "debts" | "chats" | "ask" | "unknown";
export type VoiceParse = { intent: VoiceIntent; rest: string; durationMin: number | null };

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

const WORD_NUMBERS: Record<string, number> = { один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6 };

/** «на час», «полчаса», «полтора часа», «два часа», «90 минут», «на 1 час 30 минут». */
export function parseDuration(text: string): { minutes: number | null; rest: string } {
  const t = ` ${text} `;
  const patterns: [RegExp, (m: RegExpExecArray) => number][] = [
    [/(?<![а-яё])(?:на |длилась |продолжительностью )?(\d+) ?(?:часа|часов|час|ч)(?![а-яё]) (\d+) ?(?:минуты|минут|минуту|мин)(?![а-яё])/i, (m) => Number(m[1]) * 60 + Number(m[2])],
    [/(?<![а-яё])(?:на |длилась |продолжительностью )?(?:полтора часа|полторы? часа)(?![а-яё])/i, () => 90],
    [/(?<![а-яё])(?:на |длилась |продолжительностью )?пол ?часа(?![а-яё])/i, () => 30],
    [/(?<![а-яё])(?:на |длилась |продолжительностью )?(\d+) ?(?:минуты|минут|минуту|мин)(?![а-яё])/i, (m) => Number(m[1])],
    [/(?<![а-яё])(?:на|длилась|продолжительностью) (\d+(?:[.,]5)?) ?(?:часа|часов|час|ч)(?![а-яё])/i, (m) => Number(m[1].replace(",", ".")) * 60],
    [/(?<![а-яё])(?:на |длилась |продолжительностью )?(один|одну|два|две|три|четыре|пять|шесть) час(?:а|ов)?(?![а-яё])/i, (m) => WORD_NUMBERS[m[1].toLowerCase()] * 60],
    [/(?<![а-яё])(?:на|длилась) час(?![а-яё])/i, () => 60],
  ];
  for (const [re, f] of patterns) {
    const m = re.exec(t);
    if (m) {
      const minutes = f(m);
      if (minutes >= 5 && minutes <= 24 * 60) return { minutes, rest: (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim() };
    }
  }
  return { minutes: null, rest: text.trim() };
}

const START: [VoiceIntent, RegExp][] = [
  ["consultation_done", /^(?:я )?(?:провел[аи]?|прошла|состоялась|закончил[аи]?) (?:консультаци\S*|встреч\S*)|^итоги? (?:консультаци\S*|встречи)/],
  ["consultation", /^(?:запиши|записать|назначь|назначить|поставь|запланируй|добавь) (?:на )?(?:консультаци\S*|встреч\S*)|^(?:консультаци\S*|встреча) /],
  ["note", /^(?:запомни|сохрани в память|запиши в память)(?=[\s:,]|$)|^(?:добавь |запиши |сделай )?заметк\S*/],
  ["task", /^(?:поставь|поставить|создай|добавь|запиши)(?: мне)? (?:новую )?задач\S*|^(?:новая )?задача|^напомни(?: мне)?|^(?:мне )?(?:нужно|надо) /],
  ["ask", /^(?:спроси|спросить|вопрос|подскажи|скажи)(?![а-я])/],
];

const LEAD_IN = "(?:что|какие|покажи(?: мне)?)(?: у (?:меня|нас))?(?: запланировано| есть)?(?: (?:дела|задачи|встречи|консультации|план))?";
const QUESTIONS: [VoiceIntent, RegExp][] = [
  ["week", new RegExp(`^(?:${LEAD_IN} |(?:мой )?план |дела )на (?:эту |этой )?недел[юе]$`)],
  ["today", new RegExp(`^(?:${LEAD_IN}(?: на)? |(?:мой )?план на |(?:мои )?дела на |задачи на )сегодня$`)],
  ["debts", /^(?:кто (?:нам |мне )?(?:должен|не оплатил)(?: денег)?|(?:покажи )?(?:долги|должники|должников|задолженност[ьи])(?: клиентов)?)$/],
  ["chats", /^(?:(?:покажи )?(?:чаты|(?:новые )?сообщения (?:от )?клиентов)|кто (?:мне |нам )?написал)$/],
];

export function parseVoice(input: string): VoiceParse {
  const clean = input.replace(/[«»"]/g, "").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  const t = norm(clean).replace(/^(?:рюрик|бот|слушай)[,!]? /, "");
  const skipped = norm(clean).length - t.length;
  const body = clean.slice(skipped);
  const done = (intent: VoiceIntent, rest: string) => {
    const d = intent === "consultation" || intent === "consultation_done" ? parseDuration(rest) : { minutes: null, rest };
    return { intent, rest: d.rest.replace(/^[\s,:—-]+/, "").replace(/[\s,]+$/, ""), durationMin: d.minutes };
  };
  for (const [intent, re] of START) {
    const m = re.exec(t);
    if (m) return done(intent, body.slice(m[0].length));
  }
  // Questions about the day and the business. Only a whole short phrase counts: a story that merely
  // mentions «должен» or «сегодня» must go to «Входящие», not be answered and lost.
  const q = t.replace(/[?!.,]+/g, "").trim();
  for (const [intent, re] of QUESTIONS) if (re.test(q)) return done(intent, "");
  const card = /^(?:покажи|открой|найди)(?: мне)?(?: карточку| клиента| информацию (?:по|о|об)| данные (?:по|о))(?: клиента)? |^(?:что (?:у нас )?(?:по|с)|информация (?:по|о|об)|карточка(?: клиента)?) /.exec(t);
  if (card && t.slice(card[0].length).split(" ").length <= 4) return done("client", body.slice(card[0].length));
  return { intent: "unknown", rest: body, durationMin: null };
}
