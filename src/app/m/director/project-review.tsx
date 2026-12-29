"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Eye, Folder, LogOut, RefreshCw, Search } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { labels, materialKinds } from "@/lib/director/types";
import type { ReviewData } from "@/lib/director/review";
import { dayTitle, hm } from "../dates";
import "./project-review.css";

const sections = ["Память", "Материалы", "Задачи"];
const empty = ["Подтверждённых записей пока нет.", "Материалов пока нет.", "Задач пока нет."];
const kinds: Record<string, string> = { ...labels, file: "Файл", bookmark: "Ссылка", document: "Документ", text: "Текст" };
const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Moscow" });

async function fetchProjects(signal: AbortSignal, preview: boolean): Promise<ReviewData> {
  const response = await fetch("/api/director?review=" + (preview ? "preview" : "projects"), {
    cache: "no-store", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw new Error([401, 403].includes(response.status) ? "denied" : "unavailable");
  return response.json();
}

function Contents({ project, section, setSection }: {
  project: ReviewData["projects"][number];
  section: number;
  setSection: (section: number) => void;
}) {
  const memory = project.records.filter(r => !materialKinds.includes(r.kind));
  const materials = project.records.filter(r => materialKinds.includes(r.kind));
  const counts = [memory.length, materials.length, project.tasks.length];
  return (
    <section className="dr-details dm-card" aria-labelledby="dr-title">
      <header>
        {project.archived && <p>В архиве</p>}
        <h2 id="dr-title">{project.name}</h2>
        {project.goal && <p>{project.goal}</p>}
      </header>
      <nav aria-label="Разделы проекта">
        {sections.map((name, i) => (
          <button key={name} aria-pressed={section === i} onClick={() => setSection(i)}>
            {name}<span aria-hidden>{counts[i]}</span>
          </button>
        ))}
      </nav>
      {!counts[section] && <p className="dr-empty">{empty[section]}</p>}
      {section === 2 ? project.tasks.map(t => (
        <article key={t.id}>
          <p>
            {t.status === "review" ? "На проверке" : t.status === "done" ? "Завершена" : "В работе"}
            {t.date && " · " + dayTitle(t.date, { day: "numeric", month: "short", year: "numeric" })}
            {t.time && " " + t.time}
          </p>
          <h3>{t.title}</h3>
        </article>
      )) : (section === 0 ? memory : materials).map(r => (
        <article key={r.id}>
          <p>
            {r.file ? "Файл" : kinds[r.kind] ?? "Запись"} · <time dateTime={r.createdAt}>{date.format(new Date(r.createdAt))}</time>
            {r.folder && " · " + r.folder}
          </p>
          <h3>{r.title}</h3>
          {r.body && r.body.trim() !== r.title.trim() && <div>{r.body}</div>}
        </article>
      ))}
    </section>
  );
}

export function ProjectReview({ onBack }: { onBack?: () => void }) {
  const preview = !!onBack;
  const Container = preview ? "section" : "main";
  const [data, setData] = useState<ReviewData>();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [section, setSection] = useState(0);
  const [updated, setUpdated] = useState("");
  const [busy, setBusy] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    void fetchProjects(controller.signal, preview).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      setError("");
      setUpdated(hm(new Date()));
    }).catch((e: unknown) => {
      if (controller.signal.aborted) return;
      setData(undefined);
      setUpdated("");
      setError(e instanceof Error && e.message === "denied"
        ? "Доступ к проектам закрыт." : "Не удалось загрузить проекты. Нажмите «Обновить».");
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
  }, [preview]);

  const refresh = useCallback(() => {
    setBusy(true);
    setError("");
    load();
  }, [load]);

  useEffect(() => {
    // Drop the previous view before returning from a background tab or the back-forward cache.
    const clear = () => {
      request.current?.abort();
      setData(undefined);
      setUpdated("");
    };
    const onVisibility = () => { if (document.hidden) clear(); else refresh(); };
    const onShow = (event: PageTransitionEvent) => { if (event.persisted && !document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", onShow);
    load();
    return () => {
      request.current?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", onShow);
    };
  }, [load, refresh]);

  async function signOut() {
    setLeaving(true);
    request.current?.abort();
    setData(undefined);
    setUpdated("");
    setBusy(false);
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error();
      window.location.replace("/login");
    } catch {
      setLeaving(false);
      setError("Не удалось выйти. Попробуйте ещё раз.");
    }
  }

  const projects = data?.projects.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const current = projects.find(p => p.id === selected) ?? projects.find(p => !p.archived) ?? projects[0];
  return (
    <Container id={preview ? undefined : "main"} className="dr-review">
      <header className="dr-header">
        <div>
          <h1 className="dm-title">{data ? "Кабинет · " + data.ownerName : "Проекты"}</h1>
          <p><Eye aria-hidden />{preview && "Предпросмотр · "}<span>Только чтение</span>{data && " · " + data.viewerName}</p>
        </div>
        <div className="dr-actions">
          <button onClick={refresh} disabled={busy || leaving}><RefreshCw aria-hidden data-busy={busy}/>Обновить</button>
          {onBack ? <button onClick={onBack}>Закрыть просмотр</button> :
            <button onClick={signOut} disabled={leaving}><LogOut aria-hidden />Выйти</button>}
        </div>
      </header>
      <p className="dr-status" role="status">
        {leaving ? "Выход…" : busy ? "Загружаю проекты…" : updated && "Обновлено в " + updated + " мск"}
      </p>
      {error && <p className="dm-card dr-empty" role="alert">{error}</p>}
      {data && (
        <div className="dr-columns" aria-busy={busy}>
          <aside className="dr-list dm-card" aria-label="Проекты">
            <label>
              <Search aria-hidden />
              <input type="search" aria-label="Поиск проектов" placeholder="Поиск проектов" value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <div>
              {projects.map(p => (
                <button key={p.id} aria-pressed={p.id === current?.id} onClick={() => setSelected(p.id)}>
                  {p.archived ? <Archive aria-hidden/> : <Folder aria-hidden/>}{p.name}
                </button>
              ))}
            </div>
          </aside>
          {current ? <Contents project={current} section={section} setSection={setSection} /> : (
            <p className="dm-card dr-empty" role="status">{data.projects.length ? "Проектов с таким названием нет." : "У владельца пока нет проектов."}</p>
          )}
        </div>
      )}
    </Container>
  );
}
