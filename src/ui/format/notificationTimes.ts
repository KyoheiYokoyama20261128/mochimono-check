/** 「準備がまだ」の時刻の選択肢（6:00〜23:30 の30分刻み。design.md 5.17） */
export const NOT_READY_TIME_OPTIONS: readonly string[] = Array.from({ length: 36 }, (_, i) => {
  const minutes = 6 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 === 0 ? '00' : '30'}`;
});
