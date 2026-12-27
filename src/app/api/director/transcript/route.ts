import { apiUser } from "@/server/api-auth";
import { enabled } from "@/server/director/access";
import { transcribeMeeting } from "@/server/director/transcript";

export const runtime = "nodejs";
const deny = (error:string,status:number) => Response.json({error},{status,headers:{"cache-control":"private, no-store"}});

export async function POST(req: Request) {
  if(!enabled())return deny("Недоступно в этом кабинете.",404);
  const origin=new URL(process.env.APP_URL || req.url);
  const site=req.headers.get("sec-fetch-site");
  if(req.headers.get("origin")!==origin.origin || (site && site!=="same-origin"))return deny("Откройте запись в кабинете.",403);
  const me=await apiUser(req);
  if(!me || me.role!=="admin")return deny("Войдите как руководитель.",403);
  return transcribeMeeting(req);
}
