/** Shared strong-password policy for signup, setup/reset and password changes. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MIN_LENGTH_MESSAGE = `Password must be at least ${PASSWORD_MIN_LENGTH} characters and include uppercase, lowercase, a number, and a symbol`;
export function isStrongPassword(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH
    && /[a-z]/.test(password)
    && /[A-Z]/.test(password)
    && /\d/.test(password)
    && /[^A-Za-z0-9]/.test(password);
}
