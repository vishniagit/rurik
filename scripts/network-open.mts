// Emergency: let everyone open the site again (when «Сеть и доступ» locked the admins out).
import { setSetting } from "@/lib/settings/store";

await setSetting("network", { mode: "any" }, {}, null);
console.log("Доступ открыт: правило применится через несколько секунд.");
process.exit(0);
