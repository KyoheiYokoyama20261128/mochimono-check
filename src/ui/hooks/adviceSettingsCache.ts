import type { AdviceSettings } from '../../domain/advice/AdviceSettings';

/** アドバイスの設定を読むもの（`AdviceSettingsService`） */
export interface AdviceSettingsSource {
  load(): Promise<AdviceSettings>;
}

/**
 * 最後に読めたアドバイスの設定（設定を読むものごと。世帯が変わればサービスも作り直されるので混ざらない）。
 * チェック画面を開いた直後から前の値を使い、「アドバイス」ボタンが遅れて出て「準備OK」の位置がずれないようにする
 * （共有モードは開くたびに通信で読むため。design-advice.md 5.2）
 */
const lastLoaded = new WeakMap<AdviceSettingsSource, AdviceSettings>();
/** 読み始めた回数。古い読み込みがあとから届いても、新しい値を上書きしない */
const started = new WeakMap<AdviceSettingsSource, number>();

/** 最後に読めた設定。まだ一度も読めていなければ null */
export function peekAdviceSettings(source: AdviceSettingsSource): AdviceSettings | null {
  return lastLoaded.get(source) ?? null;
}

/** 設定を読み、最後に読めた設定として覚える（いちばん新しく読み始めたものだけ） */
export async function loadAdviceSettings(source: AdviceSettingsSource): Promise<AdviceSettings> {
  const generation = (started.get(source) ?? 0) + 1;
  started.set(source, generation);
  const settings = await source.load();
  if (started.get(source) === generation) lastLoaded.set(source, settings);
  return settings;
}
