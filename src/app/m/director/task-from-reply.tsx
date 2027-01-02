"use client";

import { useState } from "react";
import { ArrowRight, CalendarClock, ListPlus, UserRoundCheck } from "lucide-react";
import { addDays, dayKey } from "../dates";
import type { Turn } from "@/lib/director/types";
import { type Ready, Modal, projectName } from "./panels";

type Props = {
  h: Pick<Ready, "change" | "view" | "busy">;
  turn: Turn;
  close: () => void;
};

// Pick text, never execute a command taken from an answer, quote or document.
export function TaskFromReply({h, turn, close}: Props) {
  const v = h.view;
  const lines = turn.answer.split(/\n+/).map(s => s.trim().replace(/^(?:[-*•]|\d+[.)])\s+/u,""))
    .filter(s => s.length > 2);
  const [title, setTitle] = useState(lines.length === 1 && lines[0].length <= 300 ? lines[0] : "");
  const [assignee, setAssignee] = useState(v.me);
  const [due, setDue] = useState("");
  const [time, setTime] = useState("");
  const [failed, setFailed] = useState(false);
  const today = dayKey(new Date());
  const assigned = assignee !== v.me;
  return <Modal title="Задача из ответа" close={close}>
    <form className="dc-form" onSubmit={async e => {
      e.preventDefault();
      if (h.busy || !title.trim() || title.length > 300) return;
      setFailed(false);
      const saved = await h.change({op:"taskDraft", id:turn.id, title:title.trim(), assignee, date:due, time});
      if (saved) close();
      else setFailed(true);
    }}>
      <div className="dc-source"><ListPlus aria-hidden/>{projectName(v,v.projectId)}</div>
      {(lines.length > 1 || turn.answer.length > 300) &&
        <label>Выбрать фрагмент
          <select value="" onChange={event => {
            if (event.target.value) setTitle(lines[Number(event.target.value)]);
          }}>
            <option value="">Выберите строку из ответа</option>
            {lines.map((s, i) => <option key={i} value={i}>{s.slice(0,125)}{s.length > 125 ? "…" : ""}</option>)}
          </select>
        </label>}
      <label>Что сделать
        <textarea required rows={3} placeholder="Сформулируйте действие и результат" value={title}
          onChange={event=>setTitle(event.target.value)} />
        {title.length > 300 && <small role="alert">Сократите текст до 300 знаков. Сейчас {title.length}.</small>}
      </label>
      <label>Исполнитель
        <select value={assignee} onChange={event=>setAssignee(event.target.value)}>
          <option value={v.me}>Я</option>
          {v.people.filter(p=>p.id!==v.me).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="dc-deadline">
        <label>Срок<input type="date" value={due} required={assigned || !!time} onChange={e=>setDue(e.target.value)}/></label>
        <label>Время, МСК<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
      </div>
      <div className="dc-when">
        <CalendarClock aria-hidden />
        {[today,addDays(today,1)].map((d,i)=><button type="button" key={d} aria-pressed={due===d} onClick={()=>setDue(d)}>
          {i ? "Завтра" : "Сегодня"}
        </button>)}
      </div>
      <p className="dc-direction"><UserRoundCheck aria-hidden/>{assigned ?
        "После подтверждения сотрудник увидит задачу в CRM, вы — в разделе «Я поручил»." :
        "После подтверждения задача появится в разделе «Мои»."}</p>
      {failed && <p role="alert">Черновик не подтверждён сервером. Закройте окно и проверьте сообщение в чате.</p>}
      <button className="dh-primary" disabled={h.busy || !title.trim() || title.length>300}>
        Подготовить черновик <ArrowRight aria-hidden/>
      </button>
    </form>
  </Modal>;
}
