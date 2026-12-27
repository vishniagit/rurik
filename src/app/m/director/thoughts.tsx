"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Lightbulb, ChevronDown } from "lucide-react";
import { counts, parse } from "@/lib/director/plan";
import { useChat } from "./use-chat";
import { Composer } from "./panels";
import "./director.css";
export function Thoughts() {
  const [expanded, setExpanded] = useState(false);
  const h = useChat(true);
  const router = useRouter();
  const info = h.view ? counts(parse(h.text, h.view, h.view.items, h.view.counter, "preview", new Date()).items) : "";
  return (
    <section className="dh dh-thoughts">
      <button
        aria-expanded={expanded}
        onClick={() => {
          h.stop();
          setExpanded(!expanded);
        }}
      >
        <Lightbulb />
        Накидать мысли
        <ChevronDown />
      </button>
      {h.error && <p role="alert">{h.error}</p>}
      {expanded && info && <p role="status">Разбор мыслей · {info}</p>}
      {expanded && h.view && <Composer h={{ ...h, view: h.view }} compact navigate={(url) => router.push(url)} />}
    </section>
  );
}
