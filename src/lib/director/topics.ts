import { z } from "zod";

export const sections = {
  all: "Все разделы",
  transcript: "Расшифровки",
  message: "Беседы",
  material: "Материалы",
  memory: "Память",
  task: "Задачи",
  project: "Проекты",
} as const;
export type Section = keyof typeof sections;
export type TopicHit = {
  kind: Exclude<Section, "all">;
  id: string;
  projectId: string | null;
  title: string;
  excerpt: string;
  line?: number;
  version?: number;
};
export const topicQuery = z.strictObject({
  op: z.literal("topics"),
  query: z.string().trim().min(2).max(100),
  section: z.enum(["all","transcript","message","material","memory","task","project"]),
  projectId: z.uuid().nullable().optional(),
  offset: z.number().int().min(0).max(50000).default(0),
});
export type TopicQuery = z.infer<typeof topicQuery>;
export type SearchResult = { hits: TopicHit[]; total: number };

const normalize = (s:string) => s.toLowerCase().replace(/ё/g,"е");
const tags = /(?:^|[\s,])#([\p{L}\p{N}][\p{L}\p{N}_-]{0,49})(?![\p{L}\p{N}_-])/gu;
export const validTag=(tag:string)=>/^#[\p{L}\p{N}][\p{L}\p{N}_-]{0,49}$/u.test(tag) && tag.length<=100;
function tagPosition(text:string,word:string){
  for(const m of text.matchAll(tags)){
    if("#"+m[1]===word)return m.index+m[0].indexOf("#");
  }
  return -1;
}
export function hashtags(s:string) {
  return [...new Set(Array.from(s.matchAll(tags),m=>"#"+normalize(m[1])).filter(validTag))];
}

// Match each significant word, in any order. A #tag is always matched in full.
export function topicMatcher(query:string){
  const all=normalize(query).match(/#[\p{L}\p{N}_-]+|[\p{L}\p{N}]+/gu)??[];
  const words=all.filter(w=>!/^(в|на|для|и|по|о|об|из|с|от|к|за)$/.test(w));
  const terms=[...new Set(words.length?words:all)].map(w=>
    /^[а-я]{6,}$/.test(w) ? w.replace(/(?:иями|ами|ями|ого|ему|ому|ыми|им|ый|ой|ая|ия|ий|ие|ые|ом|ов|ам|ах|ы|а|у|е|и|я|ю)$/,"") : w);
  return (title:string,body:string) => {
    if (!terms.length) return null;
    const label=normalize(title), text=normalize(body);
    let at=-1;
    for(const word of terms){
      const tag=word.startsWith("#");
      const i=tag ? tagPosition(text,word) : text.indexOf(word);
      if (i<0 && (tag ? tagPosition(label,word)<0 : !label.includes(word)))return null;
      if (i>=0 && (at<0||i<at))at=i;
    }
    const start=Math.max(0,at-52);
    const line=at<0?undefined:body.slice(0,at).split(/\n|\f/).length;
    const excerpt=(start?"…":"")+body.slice(start,start+164).replace(/\s+/g," ").trim()+(start+164<body.length?"…":"");
    return {excerpt,line};
  };
}
