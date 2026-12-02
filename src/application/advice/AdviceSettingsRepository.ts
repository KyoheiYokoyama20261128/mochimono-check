import type { AdviceSettings } from '../../domain/advice/AdviceSettings';

/** アドバイスの設定の保存先（ローカル: 端末ごと、共有: 世帯で1つ。design-advice.md 2.3・2.6） */
export interface AdviceSettingsRepository {
  /** 保存されていなければ AdviceSettings.defaults() */
  load(): Promise<AdviceSettings>;
  /** 丸ごと保存（後勝ち） */
  save(settings: AdviceSettings): Promise<void>;
  /** 変更の通知。戻り値で解除 */
  subscribe(listener: () => void): () => void;
}
