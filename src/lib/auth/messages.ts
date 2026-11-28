type AuthError = { code?: string; message?: string; status?: number };

export function loginErrorMessage(error: AuthError): string {
  if (error.status === 429) return "Слишком много попыток. Подождите минуту и попробуйте снова.";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_EMAIL":
    case "INVALID_PASSWORD":
      return "Неверный email или пароль.";
    case "BANNED_USER":
      return "Учётная запись отключена. Обратитесь к администратору.";
    default:
      return error.message && /[а-яё]/i.test(error.message) ? error.message : "Не удалось войти. Попробуйте ещё раз.";
  }
}
