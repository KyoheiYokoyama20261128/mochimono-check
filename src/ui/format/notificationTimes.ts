import type { Weekday } from '../../domain/checklist/validation';
import type { NotifyBreak } from '../../domain/notification/NotificationSettings';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { shortDateText } from './infoFormat';
import { weekdayRunsText } from './weekdays';

/** 「準備がまだ」の時刻の選択肢（6:00〜23:30 の30分刻み。design.md 5.17） */
export const NOT_READY_TIME_OPTIONS: readonly string[] = Array.from({ length: 36 }, (_, i) => {
  const minutes = 6 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 === 0 ? '00' : '30'}`;
});

/** お休みの期間「7/21(水)〜8/31(火)」（1日だけなら「7/21(水)」。design.md 5.17・Q34）。年は、今年でない・始まりと違う年のときだけ */
export function breakText(b: NotifyBreak, today: LocalDate): string {
  const text = (d: LocalDate, year: number) => (d.year === year ? shortDateText(d) : `${d.year}年${shortDateText(d)}`);
  const from = text(b.from, today.year);
  return b.from.equals(b.to) ? from : `${from}〜${text(b.to, b.from.year)}`;
}

/** 通知する日の下に出す説明の1行（warning は目立たせる行） */
export interface NotifyDaysHintLine {
  text: string;
  warning: boolean;
}

export interface NotifyDaysHintInput {
  /** 「準備がまだ」の種類がオンか */
  notReady: boolean;
  /** 「準備がまだ」の時刻（"20:30"） */
  time: string;
  /** 届く曜日（NotificationSettings.arrivalWeekdays） */
  arrival: readonly Weekday[];
  /** 持って行く日の前の日に届くか（NotificationSettings.arrivesDayBefore） */
  dayBefore: boolean;
  /** 持って行く日の曜日をどれか選んでいるか */
  hasWeekdays: boolean;
  /** 土・日のどちらかを選んでいるか */
  hasWeekend: boolean;
  /** ［祝日］がオンか */
  holidays: boolean;
  /** そのリストが「土日祝日はお休みの日とみなす」か */
  weekendIsDayOff: boolean;
}

/**
 * 通知する日の下の説明（design.md 5.17・Q30）。ボタンの曜日を届く日と読み違えないよう、選んだ日と時刻から計算した
 * 通知が届く日を出す。表示の文を組み立てるだけ（届く曜日の計算はドメインの arrivalWeekdays）
 */
export function notifyDaysHint(input: NotifyDaysHintInput): NotifyDaysHintLine[] {
  if (!input.hasWeekdays && !input.holidays) {
    return [{ text: 'どの日も選んでいないので、このリストの「準備がまだ」は届きません。', warning: true }];
  }
  if (!input.notReady) return [{ text: '「準備がまだ」の通知はオフです（下の「通知の種類」で切り替えます）。', warning: false }];
  const lines: NotifyDaysHintLine[] = [];
  const of = input.dayBefore ? '次の日の分' : 'その日の分';
  if (input.hasWeekdays) {
    lines.push({ text: `通知が届くのは ${weekdayRunsText(input.arrival)} の ${input.time} です（${of}）。`, warning: false });
  }
  if (input.holidays) {
    lines.push({ text: input.dayBefore ? '祝日の分は、祝日の前の日に届きます。' : '祝日の分は、祝日の当日に届きます。', warning: false });
  }
  lines.push({ text: '祝日は、曜日にかかわらず［祝日］で決まります。', warning: false });
  if (input.weekendIsDayOff && (input.hasWeekend || input.holidays)) {
    lines.push({
      text: 'このリストは「土日祝日はお休みの日とみなす」がオンなので、土日・祝日の分は、その日の情報か今回だけの持ち物があるときだけ届きます。',
      warning: false,
    });
  }
  return lines;
}
