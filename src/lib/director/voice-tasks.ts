import type { Card } from "./types";

export const taskLead = "Поставь мне задачу ";

// Only supply the personal-task prefix for a bare dictation. An explicit
// recipient, a question or a correction must reach the parser unchanged.
export function taskDictation(text: string) {
  const phrase = text.trim();
  if (!phrase || /[?«»"\n;]/.test(phrase) ||
      /^(?:рюрик|поставь|поручи|создай|добавь|запиши|запомни|назначь|напомни|задач[ауи]|делегируй|давай|пусть|мне|надо|нужно|по проекту|для|срок|исполнитель|пункт|не|если|просто|отмена|отмени|когда|кому|что|как|почему)(?:[\s:,.!–—-]|$)/iu.test(phrase) ||
      /(?:^|\s)(?:поручи|назначь|делегируй|пусть|подтверждаю|сказал[аи]?|попросил[аи]?|попроси|попросить|надо|нужно|необходимо|должен|должна)(?:[\s,]|$)/iu.test(phrase)) return phrase;
  return taskLead + phrase;
}

// Confirmation in a conversation is scoped to what the user has just heard.
// The general review panel may also contain ready items from earlier sessions.
export function discussedTasks(before: Card[], after: Card[]) {
  const previous = new Map(before.map(i => [i.id, i]));
  const changed = after.filter(i => {
    const old = previous.get(i.id);
    return !old || i.assignee !== old.assignee || i.date !== old.date || i.time !== old.time ||
      i.projectId !== old.projectId || i.title !== old.title || i.kind !== old.kind || i.personal !== old.personal;
  });
  // The spoken summary introduces just one item. A mixed or batch draft
  // must be approved from the review panel, even after «подтверждаю всё».
  if (changed.length !== 1 || changed.some(i => i.missing.length || i.similar || ["replace","forget","work"].includes(i.kind))) return [];
  return changed;
}

export function confirmableSpeech(discussed: Card[], visible: Card[], selected: string[]) {
  if (discussed.length !== 1) return [];
  const ids = discussed.map(i => i.id);
  if (!discussed.every(d => selected.includes(d.id) && visible.some(i =>
    i.id === d.id && !i.missing.length && !i.similar && i.title === d.title && i.kind === d.kind &&
    i.projectId === d.projectId && i.assignee === d.assignee && i.personal === d.personal &&
    i.date === d.date && i.time === d.time))) return [];
  return ids;
}
