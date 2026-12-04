export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MIN_LENGTH_MESSAGE = `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;

export function isPasswordStrong(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH
    && /[a-z]/.test(password)
    && /[A-Z]/.test(password)
    && /[^A-Za-z]/.test(password);
}

export const PASSWORD_STRENGTH_MESSAGE =
  'Password must contain at least 8 characters, an uppercase letter, a lowercase letter, and a number or symbol';
