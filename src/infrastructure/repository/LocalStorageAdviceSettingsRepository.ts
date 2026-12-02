import type { AdviceSettingsRepository } from '../../application/advice/AdviceSettingsRepository';
import { NewerDataVersionError } from '../../domain/checklist/ChecklistRepository';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { AdviceMapper } from '../serialization/advice/AdviceMapper';
import { LocalStorageKeyStore } from './LocalStorageKeyStore';
import type { StorageEventSource, StorageLike } from './LocalStorageChecklistRepository';

export const ADVICE_SETTINGS_STORAGE_KEY = 'mochimono-check:advice-settings:v1';

/** ローカルモードのアドバイスの設定（端末ごと。design-advice.md 2.3）。壊れていれば既定の設定として扱う */
export class LocalStorageAdviceSettingsRepository implements AdviceSettingsRepository {
  private readonly store: LocalStorageKeyStore;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(storage: StorageLike, options: { eventSource?: StorageEventSource; logger?: Pick<Console, 'warn'> } = {}) {
    this.logger = options.logger ?? console;
    this.store = new LocalStorageKeyStore(storage, ADVICE_SETTINGS_STORAGE_KEY, options.eventSource);
  }

  async load(): Promise<AdviceSettings> {
    try {
      return this.store.read((raw) => AdviceMapper.settingsFromRoot(raw)) ?? AdviceSettings.defaults();
    } catch (e) {
      if (e instanceof NewerDataVersionError) throw e;
      this.logger.warn('[mochimono-check] アドバイスの設定が読めないため、既定の設定を使います', e);
      return AdviceSettings.defaults();
    }
  }

  async save(settings: AdviceSettings): Promise<void> {
    // 新しい形式の設定を上書きしない
    await this.load();
    this.store.write(AdviceMapper.settingsToDto(settings));
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }
}
