export function getPasswordCharCount(password: string): number {
  return Array.from(password).length;
}

export function isValidSixCharPassword(password: string): boolean {
  return Array.from(password).length === 6;
}
