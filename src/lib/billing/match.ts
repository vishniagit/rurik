/**
 * Which open invoice a bank payment pays. Only an unambiguous answer links it; otherwise the payment waits for a
 * person in «Оплаты» (a wrong link marks the wrong invoice paid and sends overdue reminders for the right one).
 */
export type OpenInvoice = { id: string; number: string; date: string; clientId: string; total: string; paid: string; status: string };

const remaining = (o: OpenInvoice) => Number(o.total) - Number(o.paid);
const sameSum = (o: OpenInvoice, amount: number) => Math.abs(remaining(o) - amount) < 0.01;

/** Of several candidates: the only one; else the only one that is not a draft; else none. */
function single(list: OpenInvoice[]) {
  if (list.length === 1) return list[0];
  const sent = list.filter((o) => o.status !== "draft");
  return sent.length === 1 ? sent[0] : null;
}

export function pickInvoice(open: OpenInvoice[], p: { numbers: string[]; amount: number; date: string; payerKnown: boolean }) {
  // An invoice issued after the payment cannot be what it pays.
  const before = open.filter((o) => o.date <= p.date);
  const numbered = before.filter((o) => p.numbers.includes(o.number.toUpperCase()));
  if (!p.payerKnown) {
    // Unknown payer: number AND remaining sum must both match.
    return single(numbered.filter((o) => sameSum(o, p.amount)));
  }
  if (numbered.length) {
    // The same number can repeat across years: the sum decides, else nothing.
    if (numbered.length === 1) return numbered[0];
    return single(numbered.filter((o) => sameSum(o, p.amount)));
  }
  return single(before.filter((o) => sameSum(o, p.amount)));
}
