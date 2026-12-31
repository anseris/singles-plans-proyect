export function passwordChecks(password: string, confirmPassword: string) {
  const length = Array.from(password).length;
  return [
    { label: 'De 8 a 72 caracteres', met: length >= 8 && length <= 72 },
    { label: 'Una mayúscula', met: /\p{Lu}/u.test(password) },
    { label: 'Un número', met: /[0-9]/.test(password) },
    { label: 'Las contraseñas coinciden', met: !!password && password === confirmPassword },
  ];
}
