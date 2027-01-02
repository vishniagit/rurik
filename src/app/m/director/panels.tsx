"use client";
import { operationId } from "@/lib/director/id";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  AudioLines,
  Search,
  MicOff,
  Square,
  CircleHelp,
  ArrowLeft,
  CornerUpLeft,
  FileText,
  FolderOpen,
  Layers3,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  Mic,
  Paperclip,
  Pencil,
  Plus,
  Split,
  Trash2,
  X,
} from "lucide-react";
import {
  type Card,
  type View,
  type Entry,
  type Project,
  type Command,
  type WorkTask,
  labels,
  shortDate,
  writable,
  materialKinds,
} from "@/lib/director/types";
import { type Controller, endpoint } from "./use-chat";
import "./review.css";
export type Ready = Controller & { view: View };
export const projectName = (v: View, id: string | null) => v.projects.find((p) => p.id === id)?.name || "Общие";
export const taskLink = (v: View, t: WorkTask) =>
  "/m/tasks?seg=" +
  (t.personal ? "personal" : t.assignee === v.me ? "mine" : t.reviewer === v.me ? "delegated" : "team") +
  "#task-" +
  t.id;
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog className="dh-popup" ref={ref} aria-label={title} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Закрыть" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
const str = (data: FormData, key: string) => String(data.get(key) || "").trim();
export function ProjectForm({ h, p, close, initialName }: { h: Ready; p?: Project; close: () => void; initialName?: string }) {
  const v = h.view;
  return (
    <Modal title={p ? "Настройки проекта" : "Новый проект"} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          const members = Object.fromEntries(
            v.people.filter((a) => d.get("member-" + a.id)).map((a) => [a.id, d.get("member-" + a.id)]),
          ) as Project["members"];
          if (p && !confirm("Сохранить изменения проекта и прав участников?")) return;
          if (
            await h.change({
              op: "project",
              value: {
                id: p?.id,
                name: str(d, "name"),
                goal: str(d, "goal"),
                aliases: str(d, "aliases")
                  .split(",")
                  .map((a) => a.trim())
                  .filter(Boolean),
                clientId: str(d, "client") || null,
                dealId: str(d, "deal") || null,
                archived: d.has("archived"),
                members,
              },
            })
          )
            close();
        }}
      >
        <label>
          Название
            <input name="name" maxLength={100} defaultValue={p?.name ?? initialName} required placeholder="Например, Новый склад" />
        </label>
        <label>
          Цель
          <textarea name="goal" maxLength={1000} defaultValue={p?.goal} />
        </label>
        <label>
          Другие названия через запятую
          <input name="aliases" defaultValue={p?.aliases.join(", ")} />
        </label>
        {!v.tasksOnly && <><label>
          Клиент
          <select name="client" defaultValue={p?.clientId || ""}>
            <option value="">Без клиента</option>
            {v.clients.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Сделка
          <select name="deal" defaultValue={p?.dealId || ""}>
            <option value="">Без сделки</option>
            {v.deals.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        </>}
        <details>
          <summary>Участники и права</summary>
          <p>
            Беседы остаются личными. Материалы и память доступны участникам кабинета руководителя. Исполнителю можно
            поручить задачу без доступа к проекту.
          </p>
          {v.people
            .filter((a) => a.leader && a.id !== v.me)
            .map((a) => (
              <label key={a.id}>
                {a.name}
                <select name={"member-" + a.id} defaultValue={p?.members[a.id] || ""}>
                  <option value="">Нет доступа</option>
                  <option value="read">Чтение</option>
                  <option value="edit">Редактирование</option>
                </select>
              </label>
            ))}
        </details>
        {p && (
          <label>
            <input type="checkbox" name="archived" defaultChecked={p.archived} /> Архивировать проект
          </label>
        )}
        <button className="dh-primary" disabled={h.busy}>
          {h.pending === "project" ? "Сохраняю проект…" : p ? "Сохранить изменения" : "Создать проект"}
        </button>
        {h.error && <p role="alert">{h.error}</p>}
      </form>
    </Modal>
  );
}
export function Editor({ i, h, close }: { i: Card; h: Ready; close: () => void }) {
  const v = h.view,
    [split, setSplit] = useState(false),
    [title, setTitle] = useState(i.title),
    [kind, setKind] = useState(i.kind);
  const wording = useRef<HTMLTextAreaElement>(null);
  const needsProject = i.missing.includes("Проект") || i.missing.includes("Нет права записи");
  return (
    <Modal title={"Пункт № " + i.n} close={close}>
      <blockquote>{i.quote}</blockquote>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget),
            project = str(d, "project");
          const cm: Command = split
            ? {
                op: "split",
                id: i.id,
                parts: str(d, "parts")
                  .split("\n")
                  .map((x) => x.trim())
                  .filter(Boolean),
              }
            : {
                op: "edit",
                id: i.id,
                patch: {
                  title: str(d, "title"),
                  kind: kind as "task",
                  personal: project === "private",
                  projectId: project === "private" || project === "general" ? null : project || null,
                  assignee: str(d, "assignee") || null,
                  date: str(d, "date"),
                  time: str(d, "time"),
                },
              };
          if (await h.change(cm)) close();
        }}
      >
        {split ? (
          <label>
            Каждая новая задача с новой строки
            <textarea required name="parts" defaultValue={i.title} rows={6} />
          </label>
        ) : (
          <>
            <label>
              Что сохранить
              <select value={kind} onChange={(e) => setKind(e.target.value as Card["kind"])}>
                {Object.entries(labels)
                  .slice(0, 8)
                  .map(([k, l]) => (
                    <option value={k} key={k}>
                      {l}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Формулировка
              <textarea rows={3} name="title" ref={wording} required value={title} onChange={e => setTitle(e.target.value)} />
            </label>
            {i.quote.trim() && title !== i.quote && (
              <button type="button" className="dh-restore-wording" disabled={h.busy}
                onClick={() => {
                  setTitle(i.quote);
                  wording.current?.focus();
                }}>
                <CornerUpLeft aria-hidden />
                Вернуть исходный текст
              </button>
            )}
            <label>
              Куда
              <select name="project" required={needsProject} defaultValue={needsProject ? "" : i.personal ? "private" : i.projectId || "general"}>
                {needsProject && <option value="" disabled>Выберите, куда сохранить</option>}
                <option value="general">Оставить в общих</option>
                <option value="private">В личное</option>
                {v.projects
                  .filter((p) => writable(p, v.me))
                  .map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            {kind === "task" && (
              <>
                <label>
                  Исполнитель
                  <select name="assignee" required defaultValue={i.assignee || ""}>
                    <option value="">Выберите исполнителя</option>
                    {v.people.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.id === v.me ? "Мне" : a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="dh-pair">
                  <label>
                    Срок
                    <input type="date" name="date" defaultValue={i.date} />
                  </label>
                  <label>
                    Время, МСК
                    <input type="time" name="time" defaultValue={i.time} />
                  </label>
                </div>
              </>
            )}
          </>
        )}
        <button className="dh-primary" disabled={h.busy}>
          {h.busy ? "Сохраняю…" : "Сохранить черновик"}
        </button>
        {["task", "idea", "note"].includes(i.kind) && (
          <button type="button" onClick={() => setSplit(!split)}>
            <Split /> {split ? "К пункту" : "Разделить на задачи"}
          </button>
        )}
        {h.error && <p role="alert">{h.error}</p>}
      </form>
    </Modal>
  );
}
export function Review({ h, preview, compact = false }: { h: Ready; preview: Card[]; compact?: boolean }) {
  const v = h.view,
    [edit, setEdit] = useState<string>(),
    [expanded, setExpanded] = useState(false);
  const current = v.items.find((i) => i.id === edit),
    delegated = v.items.filter((i) => h.selected.includes(i.id) && i.kind === "task" && i.assignee !== v.me);
  const groups = ["Задачи", "Решения и факты", "Идеи", "Нужно уточнить"];
  const all = [...v.items, ...preview];
  const available=v.items.filter(i=>!i.missing.length);
  const foldLabel = !v.items.length ? "Предпросмотр · отправьте текст"
    : !available.length ? "Уточнить · " + v.items.length
    : "Проверить и сохранить · " + v.items.length;
  const recipients = [...new Set(delegated.map((i)=>v.people.find(p=>p.id===i.assignee)?.name).filter(Boolean))];
  const [approving,setApproving]=useState(false);
  const open=expanded && all.length>0;
  const confirmSelection=async()=>{
    if(approving||h.busy||!h.selected.length)return;
    setApproving(true);
    try{
      const updated=await h.change({op:"confirm",ids:h.selected});
      if(updated&&!updated.items.length)setExpanded(false);
    }finally{setApproving(false)}
  };
  if(!all.length)return null;
  return (
    <aside className="dh-review" aria-label="Разбор мыслей" data-open={open} onKeyDown={e=>{if(e.key==="Escape"&&!edit)setExpanded(false)}}>
      <button className="dh-fold" aria-expanded={open} onClick={() => setExpanded(!expanded)}>
        {open ? <ArrowLeft/> : <Layers3 />}
        <span>{open ? "Вернуться в чат" : foldLabel}</span>
        {open ? <small>{v.items.length ? `Выбрано ${h.selected.length} из ${v.items.length}` : "Предпросмотр"}</small> : <ChevronDown />}
      </button>
      <div className="dh-review-body">
        <header>
          <h2>Разбор мыслей <span className="dh-num">{all.length}</span></h2>
          {available.length>1&&<button className="dh-select" onClick={()=>h.choose(h.selected.length===available.length?[]:available.map(i=>i.id))}>{h.selected.length===available.length?"Снять выбор":"Выбрать все"}</button>}
        </header>
        <div className="dh-list">
            {groups.map((label, k) => {
              const group = all.filter(
                (i) => (i.missing.length ? 3 : i.kind === "task" ? 0 : ["idea", "note"].includes(i.kind) ? 2 : 1) === k,
              );
              return group.length ? (
                <section key={label}>
                  <h3>
                    {label} · {group.length}
                  </h3>
                  {group.map((i) => {
                    const live = i.source === "preview",
                      checked = h.selected.includes(i.id);
                    const Icon = i.kind === "task" ? ListChecks : i.kind === "idea" ? Lightbulb : FileText;
                    const person = v.people.find((a) => a.id === i.assignee)?.name;
                    return (
                      <article className="dh-item" key={i.id} data-kind={i.kind} data-checked={checked} data-pending={live}>
                        <header>
                          <span className="dh-kind">
                            <Icon />
                            {i.n} · {i.kind==="decision"||i.kind==="idea"?labels[i.kind]+" · ":""}{i.personal ? "Личное" : projectName(v, i.projectId)}
                          </span>
                          {live ? (
                            <small>Предпросмотр</small>
                          ) : (
                            <input
                              type="checkbox"
                              aria-label={"Выбрать пункт " + i.n}
                              disabled={!!i.missing.length}
                              checked={checked}
                              onChange={() =>
                                h.choose(checked ? h.selected.filter((x) => x !== i.id) : [...h.selected, i.id])
                              }
                            />
                          )}
                        </header>
                        <strong>{i.title}</strong>
                        {i.kind!=="decision" && i.kind!=="idea" && <p>
                          {i.kind === "task" ? (
                            <>
                              {i.assignee === v.me ? "Мне" : person || "Кому поручить?"} · {shortDate(i.date)}{" "}
                              {i.time || (i.date ? "· без времени" : "")}
                            </>
                          ) : (
                            labels[i.kind]
                          )}
                        </p>}
                        {i.missing.length===0 && i.choice==="update" && <small>Изменит существующую задачу</small>}
                        {i.missing.length > 0 && <p className="dh-warn">{i.missing.join(" · ")}</p>}
                        {!live && (
                          <div className="dh-actions">
                            <details>
                              <summary aria-label={"Источник пункта "+i.n} title="Почему этот проект"><CircleHelp />Источник</summary>
                              <small>{i.reason}</small><blockquote>{i.quote}</blockquote>
                            </details>
                            {i.similar && (
                              <>
                                <p>{v.tasks.find((t) => t.id === i.similar)?.title}</p>
                                {(["update", "new"] as const).map((choice) => (
                                  <button
                                    key={choice}
                                    aria-pressed={i.choice === choice}
                                    onClick={() => h.change({ op: "edit", id: i.id, patch: { choice } })}
                                  >
                                    {choice === "new" ? "Создать отдельную" : "Обновить существующую"}
                                  </button>
                                ))}
                              </>
                            )}
                            {i.kind === "idea" && (
                              <button onClick={() => h.change({ op: "edit", id: i.id, patch: { kind: "task" } })}>
                                Сделать задачей
                              </button>
                            )}
                            {!["replace", "forget", "work"].includes(i.kind) && (
                              <button onClick={() => setEdit(i.id)} className={i.missing.length ? "dh-clarify" : undefined}>
                                <Pencil />
                                {i.missing.length ? "Уточнить" : "Править"}
                              </button>
                            )}
                            <button
                              aria-label={"Убрать пункт " + i.n}
                              onClick={() => h.change({ op: "dismiss", ids: [i.id] })}
                            >
                              <X />
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              ) : null;
            })}
          </div>
        <footer>
          {delegated.length > 0 && (
            <p>
              {recipients.length===1?"Поручение получит ":"Поручения получат "}<b>{recipients.join(", ")}</b>.
            </p>
          )}
          {v.items.some((i) => h.selected.includes(i.id) && i.kind === "forget") && (
            <p className="dh-warn">Подтверждение удалит выбранную запись памяти.</p>
          )}
          {h.selected.length > 1 &&
            v.items
              .filter((i) => h.selected.includes(i.id))
              .every(
                (i) =>
                  ["task", "idea", "note"].includes(i.kind) &&
                  i.projectId === v.items.find((a) => h.selected.includes(a.id))?.projectId,
              ) && <button onClick={() => h.change({ op: "merge", ids: h.selected })}>Объединить выбранные</button>}
          {v.items.length > 0 && !h.selected.length && (
            <p>{available.length ? "Отметьте пункты для сохранения."
              : "Сначала уточните данные в карточке."}</p>
          )}
          {!!v.items.length && (
            <button
              className="dh-primary"
              disabled={!h.selected.length || h.busy || approving}
              onClick={confirmSelection}
            >
              {approving ? <><LoaderCircle aria-hidden className="dh-spin" />Сохраняю…</>
                : <><Check />Подтвердить · {h.selected.length}</>}
            </button>
          )}
          {preview.length > 0 && (
            <div className="dh-review-preview">
              <small>Для сохранения отправьте текст и проверьте разбор.</small>
              {!compact && (
                <button type="button" disabled={h.busy || !h.text.trim()} onClick={() => {
                  setExpanded(false);
                  void h.submit();
                }}>
                  Отправить на разбор
                </button>
              )}
            </div>
          )}
        </footer>
      </div>
      {current && <Editor h={h} i={current} close={() => setEdit(undefined)} />}
    </aside>
  );
}
export function MaterialForm({ h, close }: { h: Ready; close: () => void }) {
  const [type, setType] = useState("file"),
    [saving, setSaving] = useState(false);
  return (
    <Modal title="Добавить материал" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget),
            folder = str(d, "folder");
          setSaving(true);
          try {
            if (type === "file") {
              const file = d.get("file") as File;
              if (
                !confirm(
                  "Добавить «" +
                    file.name +
                    "» в «" +
                    projectName(h.view, h.view.projectId) +
                    "»? Файл с таким именем в папке станет предыдущей версией.",
                )
              )
                return;
              const query = new URLSearchParams({
                chat: h.view.chatId,
                name: file.name,
                folder,
                id: operationId(),
              });
              const res = await fetch(endpoint + "?" + query, {
                method: "POST",
                headers: { "Content-Type": "application/octet-stream" },
                body: file,
              });
              if (!res.ok) throw new Error((await res.json()).error);
              await h.change({ op: "open", chatId: h.view.chatId });
              close();
            } else {
              const document = str(d, "crm") || undefined;
              if (document && !confirm("Показать документ участникам проекта с правами руководителя?")) return;
              if (
                await h.change({
                  op: "material",
                  folder,
                  document,
                  title: str(d, "title") || "Документ",
                  body: str(d, "body"),
                  link: str(d, "link") || undefined,
                })
              )
                close();
            }
          } catch (e) {
            h.setError((e as Error).message);
          } finally {
            setSaving(false);
          }
        }}
      >
        <label>
          Источник
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="file">Файл</option>
            {!h.view.tasksOnly && <option value="crm">Документ CRM</option>}
            <option value="note">Заметка</option>
            <option value="link">Закладка</option>
          </select>
        </label>
        {type === "file" ? (
          <label>
            PDF, DOCX, XLSX или TXT
            <input name="file" type="file" accept=".pdf,.docx,.xlsx,.txt" required />
          </label>
        ) : type === "crm" ? (
          <label>
            Документ
            <select name="crm" required>
              <option value="">Выберите документ</option>
              {h.view.docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              Название
              <input required name="title" />
            </label>
            {type === "note" ? (
              <label>
                Текст
                <textarea name="body" rows={6} required />
              </label>
            ) : (
              <label>
                Ссылка
                <input type="url" required name="link" />
              </label>
            )}
          </>
        )}
        <label>
          Папка
          <input name="folder" placeholder="Без папки" list="folders" />
        </label>
        <datalist id="folders">
          {Array.from(new Set(h.view.records.map((r) => r.folder))).map((f) => (
            <option value={f} key={f} />
          ))}
        </datalist>
        <button className="dh-primary" disabled={saving || h.busy}>
          <Paperclip />
          {saving ? (type === "file" ? "Загружаю файл…" : "Сохраняю…") : "Добавить"}
        </button>
        {h.error && <p role="alert">{h.error}</p>}
      </form>
    </Modal>
  );
}
export const isMaterial = (m: Entry) => materialKinds.includes(m.kind);
export function SourceBox({ entry, line, close }: { entry: Entry; line?: number; close: () => void }) {
  const [full, setFull] = useState("Загружаю…");
  useEffect(() => {
    let mounted = true;
    fetch(endpoint + "?text=1&id=" + entry.id, { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (mounted)
          setFull(data.version === entry.version ? data.body || entry.title : "Источник изменился или недоступен.");
      })
      .catch(() => setFull("Нет связи."));
    return () => {
      mounted = false;
    };
  }, [entry]);
  useEffect(() => {
    if (line) document.getElementById("dh-match")?.scrollIntoView({ block: "center" });
  }, [full, line]);
  return (
    <Modal title={entry.title} close={close}>
      <p>Версия {entry.version}</p>
      <div className="dh-source">
        {full.split(/\n|\f/).map((s, k) =>
          k === Number(line) - 1 ? (
            <mark key={k} id="dh-match">
              {s}
              {"\n"}
            </mark>
          ) : (
            s + "\n"
          ),
        )}
      </div>
      {entry.file && <a href={endpoint + "?id=" + entry.id}>Скачать файл</a>}
      {entry.documentId && (
        <a href={"/api/documents/" + entry.documentId + "/file?v=" + entry.version}>Скачать версию CRM</a>
      )}
      {entry.link && (
        <a href={entry.link} rel="noreferrer" target="_blank">
          Перейти по закладке
        </a>
      )}
    </Modal>
  );
}
export function LibraryPane({
  h,
  materials,
  transcribe,
  topics,
  add,
  show,
  back,
}: {
  h: Ready;
  materials: boolean;
  transcribe: () => void;
  topics: () => void;
  add: () => void;
  show: (entry: Entry) => void;
  back: () => void;
}) {
  const v = h.view,
    [q, setQ] = useState(""),
    [history, setHistory] = useState(false);
  const [extra, setExtra] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!materials || q.trim().length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void fetch(endpoint + "?find=" + encodeURIComponent(q.trim().slice(0, 120)) + "&chat=" + v.chatId, {
        signal: abort.signal,
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((data) => {
          if (data.matches) setExtra(data.matches);
        })
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [materials, q, v.chatId]);
  const entries = v.records.filter(
    (r) =>
      r.projectId === v.projectId &&
      isMaterial(r) === materials &&
      (history || r.status !== "replaced") &&
      (r.title + " " + r.folder + " " + r.body + " " + (extra[r.id] || "")).toLowerCase().includes(q.toLowerCase()),
  );
  const status: Record<string, string> = {
    pending: "Извлекаю текст",
    failed: "Ошибка извлечения",
    none: "Нет текста. Для скана требуется OCR",
    large: "Больше 1 млн символов",
    replaced: "Заменено",
    confirmed: "Подтверждено",
  };
  return (
    <section className="dh-pane">
      <header>
        <h2>{materials ? "Материалы" : "Память"}</h2>
        {materials ? (
          <button onClick={add}>
            <Plus />
            Добавить
          </button>
        ) : (
          <button onClick={back}>
            <CornerUpLeft />В чат
          </button>
        )}
      </header>
      {materials && <div className="dh-material-actions">
        <button className="dh-record-meeting" onClick={transcribe}><AudioLines/>Расшифровать встречу</button>
        <button onClick={topics}><Search/>Поиск по темам</button>
      </div>}
      <input
        type="search"
        aria-label="Поиск по записям"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Название, папка или фрагмент"
      />
      <label>
        <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> История изменений
      </label>
      {!entries.length && (
        <p>
          {q
            ? "Не нашёл совпадений."
            : materials
              ? "Добавьте смету, заметку или файл проекта."
              : "Здесь появятся подтверждённые решения, факты, идеи и открытые вопросы."}
        </p>
      )}
      {Array.from(new Set(entries.map((r) => r.folder)))
        .sort()
        .map((folder) => (
          <section key={folder}>
            {materials && (
              <h3>
                <FolderOpen />
                {folder || "Без папки"}
              </h3>
            )}
            {entries
              .filter((r) => r.folder === folder)
              .map((r) => {
                const t = v.tasks.find((t) => t.id === r.taskId);
                return (
                  <article key={r.id} id={"record-" + r.id}>
                    <small>
                      {new Date(r.createdAt).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" })} ·{" "}
                      {v.people.find((a) => a.id === r.createdBy)?.name} ·{" "}
                      {materials ? "v" + r.version : labels[r.kind as Card["kind"]]} ·{" "}
                      {r.link ? "Закладка, текст не загружен" : status[r.status]}
                    </small>
                    <h3>{r.title}</h3>
                    {r.body && (
                      <p>
                        {(q
                          ? extra[r.id] ||
                            r.body.split("\n").find((l) => l.toLowerCase().includes(q.toLowerCase())) ||
                            r.body
                          : r.body
                        ).slice(0, 220)}
                      </p>
                    )}
                    {r.previous && <p>Есть предыдущая версия. Включите историю для сверки.</p>}
                    <div className="dh-actions">
                      <button onClick={() => show(r)}>
                        <FileText />
                        Открыть
                      </button>
                      {r.sourceId && !materials && <a href={"/m?source=" + r.sourceId}>Реплика</a>}
                      {t && <a href={taskLink(v, t)}>{t.title}</a>}
                      {materials && r.status === "confirmed" && !r.link && (
                        <button
                          onClick={() => {
                            h.attach(r.id);
                            back();
                          }}
                        >
                          Обсудить
                        </button>
                      )}
                      {r.file && r.status !== "replaced" && (
                        <button onClick={() => h.change({ op: "extract", id: r.id })}>Извлечь снова</button>
                      )}
                      {!materials && r.status === "confirmed" && (
                        <button
                          onClick={() => {
                            const title = prompt("Новая формулировка", r.title);
                            if (title && title !== r.title) void h.change({ op: "memory", id: r.id, title });
                          }}
                        >
                          <Pencil />
                          Исправить
                        </button>
                      )}
                      {r.status !== "replaced" && (
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                materials
                                  ? "Убрать материал из проекта?"
                                  : "Забыть запись? Она исчезнет из памяти и сводок.",
                              )
                            )
                              void h.change({ op: materials ? "remove" : "memory", id: r.id });
                          }}
                        >
                          <Trash2 />
                          {materials ? "Убрать" : "Забыть"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
          </section>
        ))}
    </section>
  );
}
function composerHint(h: Ready) {
  switch (h.agent) {
    case "coordinator": return "Поручи Ивану проверить смету завтра в 15:00";
    case "planner": return "Какую цель разложить на шаги?";
    case "analyst": return "Что проверить или сравнить в проекте?";
    case "editor": return "Вставьте текст и опишите правки…";
  }
  if (h.talk && !h.doc && !h.view.items.length) return "Скажите «Нужно проверить смету»";
  return h.canListen ? "Напишите или скажите, что нужно сделать" : "Напишите задачу, идею или вопрос…";
}

export function Composer({
  h,
  add,
  compact = false,
  settings,
  navigate,
}: {
  h: Ready;
  add?: () => void;
  compact?: boolean;
  settings?: () => void;
  navigate?: (url: string) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const showStop = h.canStop || h.stopping;
  const dictating = !h.talk && h.phase !== "off";
  const dictationLabel = h.finishingDictation ? "Остановить распознавание" : dictating ? "Завершить диктовку" : "Диктовка";
  const talkHint = h.agent === "assistant"
    ? "Речь отправляется сразу. Рюрик уточнит исполнителя и срок, а затем попросит подтвердить поручение."
    : "Речь отправляется сразу. Для правок выберите диктовку.";
  const pressed = useRef({ stop: false, lastTouch: -Infinity, doubleTap: false });
  useEffect(() => {
    if (h.stopped && !compact && !document.querySelector("dialog[open]"))
      input.current?.focus({ preventScroll: true });
  }, [h.stopped, compact]);
  return (
    <div className="dh-composer">
      {h.recoverable && !h.busy && (
        <button type="button" className="dh-recover" title="Добавить остановленный запрос к черновику"
          onClick={() => {
            h.recoverRequest();
            input.current?.focus({ preventScroll: true });
          }}>
          <CornerUpLeft aria-hidden />
          Вернуть запрос
        </button>
      )}
      {h.doc && (
        <button onClick={() => h.attach()}>
          <Paperclip />
          {h.view.records.find((r) => r.id === h.doc)?.title}
          <X />
        </button>
      )}
      <textarea
        ref={input}
        id="director-input"
        rows={2}
        placeholder={composerHint(h)}
        aria-label="Напишите или скажите, что нужно сделать"
        value={h.text}
        readOnly={h.pending === "new" || h.pending === "open" || h.pending === "project" || h.pending === "clear"}
        onChange={(e) => h.write(e.target.value)}
        onKeyDown={(e) => {
          if (!compact && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!h.busy && !e.repeat) void h.submit();
          }
        }}
      />
      <div className="dh-tools">
        {add && (
          <button aria-label="Вложения" title="Вложения" onClick={add}>
            <Paperclip />
          </button>
        )}
        {h.canListen || h.phase !== "off" ? <>
          {!h.talk && <button title={dictationLabel} aria-label={dictationLabel} aria-pressed={dictating} onClick={()=>h.toggle(false)}>
            {dictating ? <><Square/>{h.finishingDictation ? "Стоп" : "Готово"}</> : <><Mic/>{!compact && <span className="dh-mic-label">Диктовка</span>}</>}
          </button>}
          {!compact&&(h.talk||h.phase==="off")&&<button className="dh-talk" aria-label={h.talk?"Завершить разговор":"Начать разговор"} title={h.talk?"Завершить разговор":talkHint} aria-pressed={h.talk} onClick={()=>h.toggle(true)}>
            <AudioLines/>{h.talk?"Завершить":"Разговор"}
          </button>}
        </>:settings&&<button className="dh-muted-mic" onClick={settings} title="Настройки распознавания"><MicOff/>Настроить диктовку</button>}
        <span role="status" className="dh-capture-state" data-active={h.phase!=="off"}>
          {h.status || (!h.busy && !h.error && (h.savingDraft ? "Сохраняю черновик…" :
            h.text && h.text === h.view.input ? "Черновик сохранён" : ""))}
        </span>
        {h.phase === "speaking" && <button onClick={h.stopSound}>Перебить</button>}
        {compact ? (
          <button
            className="dh-primary"
            disabled={h.busy || dictating}
            onClick={async () => {
              if (h.text !== h.view.input && !(await h.change({ op: "draft", text: h.text }))) return;
              h.stop();
              navigate?.("/m?chat=" + h.view.chatId);
            }}
          >
            К разбору
          </button>
        ) : (
          <button
            type="button"
            className="dh-primary dh-send-control"
            data-stop={showStop || undefined}
            aria-label={showStop ? "Остановить запрос" : "Отправить"}
            title={showStop ? "Остановить запрос" : "Отправить"}
            disabled={showStop ? h.stopping || !h.canStop : !h.text.trim() || h.busy || dictating}
            onPointerDown={(e) => {
              const touch = e.pointerType === "touch";
              pressed.current = {
                stop: showStop,
                doubleTap: touch && e.timeStamp - pressed.current.lastTouch < 220,
                lastTouch: touch ? e.timeStamp : -Infinity,
              };
            }}
            onKeyDown={(e) => {
              if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
            }}
            onClick={(e) => {
              // Never interpret the second click of a double send as Stop, or vice versa.
              // Keyboard and assistive activation have detail 0 and need no pointer gesture.
              if (e.detail > 1 || (e.detail && (pressed.current.doubleTap || pressed.current.stop !== showStop))) return;
              if (showStop) h.stopRequest();
              else void h.submit();
            }}
          >
            {showStop ? <Square aria-hidden fill="currentColor" /> : <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 20V4m-7 7 7-7 7 7" />
            </svg>}
          </button>
        )}
      </div>
    </div>
  );
}
