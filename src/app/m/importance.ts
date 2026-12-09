/** The leader's simple gradation of tasks, on top of task.priority. */
export const IMPORTANCE = [["high", "Важно"], ["normal", "Обычно"], ["low", "Потом"]] as const;
export type Importance = (typeof IMPORTANCE)[number][0];
export const importanceRank = (p: string) => (p === "high" ? 0 : p === "normal" ? 1 : 2);
