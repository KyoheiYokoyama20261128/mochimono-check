/**
 * 子どもモードで持ち物をタップしたときに読み上げる文（design.md 5.14）。
 * 数量が2以上なら「きがえ、3つ」（10以上は「12こ」。「つ」で数えるのは9まで）
 */
export function kidsSpeechText(name: string, quantity: number): string {
  if (quantity < 2) return name;
  return `${name}、${quantity}${quantity < 10 ? 'つ' : 'こ'}`;
}
