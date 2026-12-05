import Link from "next/link";
import { Fragment } from "react";

/** Minimal, safe markdown for assistant answers: paragraphs, «- » lists, **bold**, links only to Рюрик sections. No HTML. */
function inline(text: string, keyBase: string) {
  const parts: React.ReactNode[] = [];
  const re = /\[([^\]]+)\]\((\/(?:dashboard|clients|consultations|deals|billing|documents|mail|tasks|calendar|inbox|assistant|knowledge|chats|reports|settings)(?:[/?][^)\s"\\]*)?)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<Link key={`${keyBase}-${i++}`} href={m[2]} className="font-medium text-primary underline-offset-2 hover:underline">{m[1]}</Link>);
    else parts.push(<strong key={`${keyBase}-${i++}`}>{m[3]}</strong>);
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="grid gap-2 text-sm leading-relaxed">
      {blocks.map((b, bi) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-•*]|\d+[.)])\s+/.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]);
          const items = lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-•*]|\d+[.)])\s+/, ""), `${bi}-${li}`)}</li>);
          return ordered ? <ol key={bi} className="ml-5 list-decimal space-y-0.5">{items}</ol> : <ul key={bi} className="ml-5 list-disc space-y-0.5">{items}</ul>;
        }
        return <p key={bi}>{lines.map((l, li) => <Fragment key={li}>{li ? <br /> : null}{inline(l.replace(/^#+\s*/, ""), `${bi}-${li}`)}</Fragment>)}</p>;
      })}
    </div>
  );
}
