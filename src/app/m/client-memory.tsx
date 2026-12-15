"use client";
import { useState } from "react";
import { BookOpen, CirclePlus, Pin, Search } from "lucide-react";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";

type Entry = {
  id: string;
  text: string;
  author: string;
  at: string;
  pinned: boolean;
  source: "telegram" | "app" | "email" | "ai";
};
const origin = { telegram: "Telegram", app: "Рюрик", email: "Почта", ai: "ИИ" };
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");

export function ClientMemory({ clientId, entries }: { clientId: string; entries: Entry[] }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(5);
  const rows = entries.filter((n) =>
    norm(n.author + " " + n.text + " " + origin[n.source]).includes(norm(query.trim())),
  );
  return (
    <section className="dm-group" aria-label="Заметки" id="memory">
      <div className="dm-group-head">
        <h2 className="dm-group-label">Память клиента · {entries.length}</h2>
      </div>
      <div className="dm-memory-actions">
        <Link href={`/m/clients/${clientId}?add=note`} className="dm-button" data-primary>
          <BookOpen />
          Запомнить
        </Link>
        <Link href={`/m/clients/${clientId}?add=task`} className="dm-button">
          <CirclePlus />
          Задача
        </Link>
      </div>
      <div className="dm-memory-list">
        {!!entries.length && (
          <label className="dm-lookup">
            <Search size={16} />
            <input
              aria-label="Поиск по памяти"
              type="search"
              placeholder="Поиск по записям и авторам"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(5);
              }}
            />
          </label>
        )}
        {!rows.length && (
          <p className="dm-sub" style={{ margin: 0 }}>
            {entries.length
              ? "Совпадений нет"
              : "Сохраните условия, предпочтения или итоги разговора. Записи доступны тем, кто видит карточку."}
          </p>
        )}
        {rows.slice(0, limit).map((n) => (
          <article key={n.id} className="dm-memory-entry">
            <p>{n.text}</p>
            <small>
              {n.pinned && <Pin aria-label="Закреплено" size={14} />}
              {n.author} · {origin[n.source]} · {formatDateTime(n.at)}
            </small>
          </article>
        ))}
        {rows.length > limit && (
          <button className="dm-button" onClick={() => setLimit(limit + 10)}>
            Ещё записи · {rows.length - limit}
          </button>
        )}
      </div>
    </section>
  );
}
