/** Whisper's usual inventions on silence or noise: bracketed sounds and video-subtitle boilerplate. */
const NOISE = /\[[^\]]*\]|\([^)]*\)|продолжение следует\.*|спасибо за просмотр\.?/gi;
/** «Субтитры сделал …», «Редактор субтитров А.Семкин Корректор …» — a credit line, always to the end. */
const CREDITS = /(?:редактор\s+)?субтитр.*$/i;

export const cleanHeard = (s: string) => s.replace(/\s+/g, " ").replace(CREDITS, " ").replace(NOISE, " ").replace(/\s+/g, " ").trim();
