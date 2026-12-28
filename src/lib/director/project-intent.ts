import { projectInput, readable, type Project } from "./types";

function nameKey(name: string) {
  return name.normalize("NFC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("ru-RU");
}

/** Match actual names only. Shared and archived projects must not hide an active owned one. */
export function projectForName(projects: Project[], name: string, me: string): Project | undefined {
  const key = nameKey(name);
  if (!key) return;
  let shared: Project | undefined;
  let archived: Project | undefined;
  for (const project of projects) {
    if (!readable(project, me) || nameKey(project.name) !== key) continue;
    if (project.archived) archived ??= project;
    else if (project.createdBy === me) return project;
    else shared ??= project;
  }
  return shared ?? archived;
}

const create = /^(?:создай(?:те)?|создать|заведи(?:те)?|добавь(?:те)?)(?:,? пожалуйста,?)?(?: мне)?(?: и (?:назови(?:те)?|назвать))? (?:новый )?проект/iu;
const naming = /^(?:и )?(?:пока )?(?:(?:назов[её]м|назови(?:те)?|назвать)(?: его)?|(?:под |с )названием|название)(?=$|[ :«"„“'—–-])/iu;
const quotes = new Map([["«", "»"], ["„", "“"], ["“", "”"], ['"', '"'], ["'", "'"]]);
const otherObject = /^(?:договора|письма|решения|приказа|ответа|документа|для|по|на|с|под)(?: |$)/iu;
const extraInstruction = /(?:^| )(?:не|нет|или|и|а|но|если|потом|затем|как|ли|чтобы|поручи|создай|поставь|добавь|назначь|напомни|отмени|удали|отправь|назови|задач[ауи]|поручение)(?: |$)/iu;

/** null leaves ordinary chat alone. An empty name asks the user to supply a valid one. */
export function projectIntent(text: string): { name: string } | null {
  const command = text.trim()
    .replace(/[^\S\r\n]+/gu, " ")
    .replace(/^рюрик[ ,:!]+/iu, "")
    .replace(/^пожалуйста[ ,]+/iu, "")
    .replace(/[.!]{1,3}$/u, "")
    .replace(/,? пожалуйста$/iu, "");
  const direct = create.exec(command);
  const prefix = direct ?? /^новый проект/iu.exec(command);
  if (!prefix || /[?;\r\n]/u.test(command)) return null;

  const rest = command.slice(prefix[0].length);
  if (rest && !/^[ ,.:«"„“'—–-]/u.test(rest)) return null;
  let name = rest.replace(/^[ ,.:—–-]+/u, "");
  const clause = naming.exec(name);
  // A mention of a new project is not a request unless the speaker explicitly names it.
  if (!direct && !clause) return null;
  if (!clause && /^[ ,]*\./u.test(rest)) return null;
  if (clause) name = name.slice(clause[0].length).replace(/^[ ,:—–-]+/u, "");

  const endQuote = quotes.get(name[0]);
  if (endQuote) {
    if (name.length < 2 || !name.endsWith(endQuote)) return null;
    name = name.slice(1, -1).trim();
    if (/[«»„“”"]/.test(name) || name.includes(endQuote)) return null;
  } else {
    // Keep compound instructions, document drafts and negations out of automatic creation.
    if (/[«»„“”",:!]|\. /u.test(name) || otherObject.test(name) || extraInstruction.test(name)) return null;
  }
  if (!/[\p{L}\p{N}]/u.test(name)) return { name: "" };
  const first = name.split(" ", 1)[0];
  if (first === first.toLowerCase()) name = name.charAt(0).toUpperCase() + name.slice(1);
  const parsed = projectInput.shape.name.safeParse(name);
  return { name: parsed.success ? parsed.data : "" };
}
