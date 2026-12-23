/** "+7 wheat": a goods marker's text, whole units with the cargo named (goods are never fractions). */
export function goodsText(positive: boolean, amount: number, name: string): string {
  return `${positive ? '+' : '-'}${Math.max(1, Math.round(amount))} ${name}`;
}
