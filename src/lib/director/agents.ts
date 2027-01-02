export const AGENT_MODES = ["assistant", "coordinator", "planner", "analyst", "editor"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

/** Suggested questions are editable. Role instructions live only on the server. */
export const AGENTS = {
  assistant: {
    label: "Рюрик",
    description: "Вопросы, поручения и записи",
    prompt: "Что у меня сегодня?",
  },
  coordinator: {
    label: "Координатор",
    description: "Уточняет исполнителя и срок, готовит поручение для CRM",
    prompt: "Что у меня на контроле?",
  },
  planner: {
    label: "Планировщик",
    description: "Порядок действий и приоритеты",
    prompt: "Составь план по открытым задачам проекта и выдели первый шаг",
  },
  analyst: {
    label: "Аналитик",
    description: "Факты, риски и выводы",
    prompt: "Проанализируй риски проекта и предложи, что проверить в первую очередь",
  },
  editor: {
    label: "Редактор",
    description: "Письма, резюме и правка текста",
    prompt: "Подготовь короткое письмо по итогам проекта",
  },
} as const satisfies Record<AgentMode, { label: string; description: string; prompt: string }>;

/** A pasted brief can contain imperative sentences. Keep the whole brief together. */
export function specialistRequest(text: string, agent: AgentMode) {
  if (agent === "assistant" || agent === "coordinator") return false;
  if (agent === "editor") {
    // Text for editing need not start with a known verb. Only a standalone,
    // explicit command may pass through to the action parser in this mode.
    const line = text.trim();
    if (/[\r\n;]|[.!?]\s|,\s*(?:а\s+)?(?:поставь|поручи|пусть|затем|ещ[её])\s/iu.test(line)) return true;
    return !/^(?:поручи|назначь|делегируй|напомни|(?:поставь|создай|добавь|запланируй) (?:мне|задачу|задачи)|з?апиши|запомни|зафиксируй|сохрани (?:ответ|результат|сравнение|запись)|забудь запись|исправь (?:запись|пункт)|перенеси пункт|мои (?:задачи|поручения)|просроченные задачи|задачи (?:на|по|без|у))(?=[\s:,.!?—]|$)/iu.test(line);
  }
  return /^(?:пожалуйста[, ]+)?(?:предложи|спланируй|расставь|разбей|распиши|разложи|продумай|составь|подготовь|напиши|оцени|объясни|проанализируй|разбери|выдели|обобщи|перепиши|перефразируй|отредактируй|сократи|улучши|сформулируй|исправь (?:текст|письмо|ошибки)|проверь (?:текст|письмо|грамматику|орфографию))(?=[\s:,.!?—]|$)/iu.test(text.trim());
}
