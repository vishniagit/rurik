import Link from "next/link";
import { ChevronRight } from "lucide-react";

/** Leader app kit («Спокойные карточки»): plain server-rendered pieces; interactive ones live in client files. */

export function Screen({ eyebrow, title, sub, top, children }: { eyebrow?: string; title: string; sub?: string; top?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="dm-screen" id="main">
      <header className="dm-screen-header">
        {top ? <div className="dm-top">{top}</div> : null}
        {eyebrow ? <p className="dm-eyebrow">{eyebrow}</p> : null}
        <h1 className="dm-title">{title}</h1>
        {sub ? <p className="dm-sub">{sub}</p> : null}
      </header>
      {children}
    </main>
  );
}

export function Group({ label, count, action, children }: { label: string; count?: number; action?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section className="dm-group" aria-label={label}>
      <div className="dm-group-head">
        <h2 className="dm-group-label">{label}{count !== undefined && <> <span className="dm-count">{count}</span></>}</h2>
        {action ? <Link href={action.href}>{action.label}<ChevronRight aria-hidden size={15} /></Link> : null}
      </div>
      {children}
    </section>
  );
}

export function Card({ children, pad, tone }: { children: React.ReactNode; pad?: boolean; tone?: "accent" }) {
  return <div className="dm-card" data-pad={pad ? "" : undefined} data-tone={tone}>{children}</div>;
}

export function Rows({ children, inset }: { children: React.ReactNode; inset?: boolean }) {
  return <ul className="dm-rows" data-inset={inset ? "" : undefined}>{children}</ul>;
}

export type Tone = "accent" | "danger" | "warning" | "success";

/** One row: leading tile, title, subtitle, a short fact at the end; with `href` the whole row opens it. */
export function Row({ title, sub, meta, metaTone, lead, leadTone, href, chevron, wrap, testId }: {
  title: React.ReactNode; sub?: React.ReactNode; meta?: React.ReactNode; metaTone?: "danger" | "accent";
  lead?: React.ReactNode; leadTone?: Tone; href?: string; chevron?: boolean; wrap?: boolean; testId?: string;
}) {
  return (
    <li className="dm-row" data-wrap={wrap ? "" : undefined} data-testid={testId}>
      {lead !== undefined ? <span className="dm-row-lead" data-tone={leadTone} aria-hidden>{lead}</span> : null}
      <span className="dm-row-text">
        {href ? <Link href={href} className="dm-row-hit dm-row-title">{title}</Link> : <span className="dm-row-title">{title}</span>}
        {sub ? <span className="dm-row-sub">{sub}</span> : null}
      </span>
      {meta ? <span className="dm-row-meta" data-tone={metaTone}>{meta}</span> : null}
      {chevron && href ? <ChevronRight className="dm-row-chevron size-5" aria-hidden /> : null}
    </li>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="dm-empty">{children}</p>;
}

/** Initials for a leading tile. */
export function initials(name: string) {
  const parts = name.replace(/[«»"']/g, "").replace(/^(ООО|ИП|АО|ПАО|ЗАО)\s+/i, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "·";
}
