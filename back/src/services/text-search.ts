export function normalizeText(value: string | undefined | null): string {
  return (value ?? '')
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function tokenizeQuery(value: string | undefined | null): string[] {
  return normalizeText(value).split(/\s+/).filter(Boolean);
}

export function matchesAllTokens(haystack: string, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const normalized = normalizeText(haystack);
  return tokens.every((token) => normalized.includes(token));
}
