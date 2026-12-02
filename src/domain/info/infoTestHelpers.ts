// テスト用の材料づくり（*.test.ts からだけ使う）
import type { MemberId } from '../household/Member';
import { LocalDate } from '../shared/LocalDate';
import type { InfoEntryFields } from './InfoEntry';
import type { InfoSourceFields } from './InfoSource';
import { InfoSourceEntry, type InfoEntryInput } from './InfoSourceEntry';
import { YearMonth, YearMonthRange } from './YearMonth';

export const T0 = new Date('2026-11-30T03:00:00Z');
export const DEC = YearMonthRange.month(YearMonth.of(2026, 12));
export const FY2026 = YearMonthRange.fiscalYear(2026);

export const d = (text: string) => LocalDate.parse(text);

export function fields(overrides: Partial<InfoEntryFields> = {}): InfoEntryFields {
  return { date: null, month: null, heading: '', targets: [], content: '内容', ...overrides };
}

let seq = 0;
export function input(overrides: Partial<InfoEntryInput> = {}): InfoEntryInput {
  seq += 1;
  return { id: `e-${seq}`, ...fields(), ...overrides };
}

export function sourceFields(overrides: Partial<InfoSourceFields> = {}): InfoSourceFields {
  return { title: '12月の園だより', method: 'manual', fileName: null, period: DEC, ...overrides };
}

export function sourceEntry(
  id: string,
  entries: Partial<InfoEntryInput>[],
  opts: { fields?: Partial<InfoSourceFields>; actor?: MemberId | null; now?: Date } = {},
): InfoSourceEntry {
  return InfoSourceEntry.create(
    id,
    sourceFields(opts.fields),
    entries.map((e) => input(e)),
    opts.actor ?? null,
    opts.now ?? T0,
  );
}
