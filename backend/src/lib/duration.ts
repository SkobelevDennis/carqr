/**
 * Парсинг длительности вида «7d», «12h», «30m», «60s» в секунды.
 * Используется для JWT_EXPIRES_IN.
 */
const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
};

export function parseDurationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) {
    throw new Error(`Некорректная длительность: "${value}" (ожидается, например, 7d или 12h)`);
  }

  const amount = Number(match[1]);
  const unit = match[2] ?? '';
  const unitSeconds = UNIT_SECONDS[unit];
  if (!Number.isSafeInteger(amount) || amount <= 0 || unitSeconds === undefined) {
    throw new Error(`Некорректная длительность: "${value}" (ожидается положительное число)`);
  }

  return amount * unitSeconds;
}
