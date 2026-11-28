import { File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Presentation } from "lucide-react";
import { cn } from "@/lib/utils";

export function docIcon(mime: string, title = "") {
  if (mime === "application/pdf") return { Icon: FileText, tone: "text-[oklch(0.6_0.19_25)]", label: "PDF" };
  if (mime.startsWith("image/")) return { Icon: FileImage, tone: "text-[oklch(0.6_0.14_200)]", label: "Изображение" };
  if (mime.startsWith("audio/")) return { Icon: FileAudio, tone: "text-[oklch(0.6_0.17_300)]", label: "Аудио" };
  if (mime.startsWith("video/")) return { Icon: FileVideo, tone: "text-[oklch(0.6_0.17_300)]", label: "Видео" };
  if (/sheet|excel|\.xlsx?$|csv/i.test(mime + title)) return { Icon: FileSpreadsheet, tone: "text-[oklch(0.55_0.14_155)]", label: "Таблица" };
  if (/presentation|powerpoint/i.test(mime)) return { Icon: Presentation, tone: "text-[oklch(0.65_0.16_55)]", label: "Презентация" };
  if (/word|opendocument\.text|rtf|text\//i.test(mime)) return { Icon: FileText, tone: "text-[oklch(0.55_0.15_250)]", label: "Документ" };
  if (/zip|rar|7z/.test(mime)) return { Icon: FileArchive, tone: "text-muted-foreground", label: "Архив" };
  return { Icon: File, tone: "text-muted-foreground", label: "Файл" };
}

export function DocThumb({ id, mime, title, hasThumb, className }: { id: string; mime: string; title: string; hasThumb: boolean | number; className?: string }) {
  const { Icon, tone } = docIcon(mime, title);
  return (
    <div className={cn("flex items-center justify-center overflow-hidden bg-muted/50", className)}>
      {hasThumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/documents/${id}/thumb`} alt="" loading="lazy" className="size-full object-cover object-top" />
      ) : (
        <Icon className={cn("size-10", tone)} strokeWidth={1.5} />
      )}
    </div>
  );
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} КБ`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace(".", ",")} МБ`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace(".", ",")} ГБ`;
}
