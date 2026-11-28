// Shared regex sources (client + server safe).
export const DOMAIN_RE_SOURCE = "^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$";
export const TELEGRAM_TOKEN_RE_SOURCE = "^\\d{5,}:[A-Za-z0-9_-]{30,}$";
