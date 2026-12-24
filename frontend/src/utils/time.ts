/** Обёртка над Date.now(), чтобы не вызывать нечистую функцию прямо в теле React-компонента. */
export function nowMs(): number {
  return Date.now();
}
