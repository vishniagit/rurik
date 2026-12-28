import { readFileSync } from "node:fs";
import { join } from "node:path";
import { directorOnly, crmOnly, portalPath, isWorkspace } from "../../lib/portal.mjs";

const taskMethods = new Set(["saveTask","toggleTask","setTaskMeta","editTaskBasics","moveTaskTo","deleteTask","acknowledgeTask","acceptTaskWork","finishTaskWithResult","returnTaskWork","nudgeTask"]);
export function createPortalGate(distDir) {
  if (!directorOnly() && !crmOnly()) return () => true;
  const actions = new Set();
  if (directorOnly()) {
    const {node} = JSON.parse(readFileSync(join(distDir, "server/server-reference-manifest.json"), "utf8"));
    for (const [id, info] of Object.entries(node)) {
      if (taskMethods.has(info.exportedName) && /(?:^|[/\\])server[/\\]crm-actions\.ts$/.test(info.filename || "")) actions.add(id);
    }
    if (actions.size !== taskMethods.size) throw new Error("Список действий задач не совпадает со сборкой. Соберите через Webpack.");
  }
  return (req,res) => {
    const path=(req.url || "").split("?")[0];
    const end=(status,extra={})=>{res.writeHead(status,{"cache-control":"private, no-store",...extra});res.end();return false};
    if (crmOnly() && isWorkspace(path) && req.method==="GET" && process.env.RURIK_DIRECTOR_URL) {
      const url = new URL(path==="/m/tasks"?"/m/tasks":"/m",process.env.RURIK_DIRECTOR_URL);
      return end(307,{location:url.href});
    }
    // Phones that installed the cabinet while it served the CRM manifest still open /dashboard.
    if (directorOnly() && path==="/dashboard" && ["GET","HEAD"].includes(req.method)) return end(307,{location:"/m"});
    if (!portalPath(path)) return end(404);
    if (!directorOnly()) return true;
    if(path==="/")return end(307,{location:"/m"});
    // The login page links the CRM manifest, whose start page does not exist here: install the cabinet instead.
    if(path==="/manifest.webmanifest" || path==="/leader.webmanifest") req.url="/director.webmanifest";
    if(!["GET","HEAD","POST"].includes(req.method))return end(405);
    // Never let an app-wide Server Action, including multipart form actions, reach this process.
    if(req.method==="POST"){
      if(req.headers.origin!==new URL(process.env.APP_URL).origin) return end(403);
      if(!path.startsWith("/api/") && (!isWorkspace(path) || !actions.has(req.headers["next-action"])))return end(403);
    }
    if (path.startsWith("/api/") && req.headers["next-action"]) return end(403);
    return true;
  };
}
