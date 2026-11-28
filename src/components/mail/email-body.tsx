"use client";

import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Renders untrusted email HTML in a sandboxed iframe: no scripts (sandbox without allow-scripts + CSP),
 * remote images blocked unless allowed, links open in a new tab. allow-same-origin is only used to size the frame.
 */
export function EmailBody({ html, text, allowRemote }: { html: string | null; text: string | null; allowRemote: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [remote, setRemote] = useState(allowRemote);
  const [height, setHeight] = useState(120);
  const hasRemote = !!html && /<img[^>]+src=["']?https?:/i.test(html);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const fit = () => {
      const doc = frame.contentDocument;
      if (doc?.body) setHeight(Math.min(Math.max(doc.documentElement.scrollHeight, 60), 20000));
    };
    frame.addEventListener("load", fit);
    const t = setInterval(fit, 700);
    setTimeout(() => clearInterval(t), 5000);
    return () => { frame.removeEventListener("load", fit); clearInterval(t); };
  }, [html, remote]);

  if (!html) return <div className="text-sm whitespace-pre-wrap break-words">{text || "(пустое письмо)"}</div>;
  const csp = `default-src 'none'; img-src data: ${remote ? "https: http:" : ""}; style-src 'unsafe-inline'; font-src data:; media-src 'none'; frame-src 'none'`;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">
<style>${remote ? "" : 'img[src^="http"]{display:none!important}'}html{margin:0;padding:0}body{margin:0;padding:12px 14px;background:#fff;color:#1f2330;font:14px/1.5 -apple-system,"Segoe UI",Arial,sans-serif;word-break:break-word;overflow-x:auto}
img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 .6em;padding-left:.8em;border-left:3px solid #d7dbe6;color:#5b6070}</style></head><body>${html}</body></html>`;
  return (
    <div className="grid gap-2">
      {hasRemote && !remote ? (
        <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
          <ImageOff className="size-3.5" />Картинки из интернета скрыты
          <Button variant="link" size="xs" className="h-auto p-0" onClick={() => setRemote(true)}>Показать</Button>
        </div>
      ) : null}
      <iframe
        ref={ref}
        title="Текст письма"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={doc}
        style={{ height }}
        className="w-full rounded-lg border bg-white"
      />
    </div>
  );
}
