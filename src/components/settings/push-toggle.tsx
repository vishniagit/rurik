"use client";

import { useEffect, useState, useTransition } from "react";
import { BellRing, BellOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { pushPublicKey, removePushSubscription, savePushSubscription } from "@/server/push/actions";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function PushToggle() {
  const [state, setState] = useState<"unsupported" | "insecure" | "off" | "on" | "denied" | "loading">("loading");
  const [, start] = useTransition();
  useEffect(() => {
    (async () => {
      if (!window.isSecureContext) return setState("insecure");
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      setState((await reg?.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, []);
  const enable = () => start(async () => {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return setState("denied");
    const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
    await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(await pushPublicKey()) });
    const r = await savePushSubscription(JSON.parse(JSON.stringify(sub)));
    if (r.ok) { setState("on"); toast.success(r.message ?? ""); } else toast.error(r.error);
  });
  const disable = () => start(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
    setState("off");
  });
  if (state === "loading") return null;
  if (state === "insecure") return <p className="text-sm text-muted-foreground">Push-уведомления работают только по HTTPS-адресу — настройте домен в «Ключи и домен». А пока уведомления приходят в Telegram.</p>;
  if (state === "unsupported") return <p className="text-sm text-muted-foreground">Этот браузер не поддерживает push. На iPhone установите Рюрик на экран «Домой» (Поделиться → На экран «Домой»).</p>;
  if (state === "denied") return <p className="text-sm text-muted-foreground">Уведомления запрещены в настройках браузера для этого сайта.</p>;
  return state === "on"
    ? <Button variant="outline" onClick={disable}><BellOff />Выключить на этом устройстве</Button>
    : <Button onClick={enable}><BellRing />Включить на этом устройстве</Button>;
}
