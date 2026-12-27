import { AdviceService } from './application/advice/AdviceService';
import { AdviceSettingsService } from './application/advice/AdviceSettingsService';
import type { AdviceSettingsRepository } from './application/advice/AdviceSettingsRepository';
import { FallbackAdvisor } from './application/advice/FallbackAdvisor';
import type { HolidayCalendar } from './application/advice/HolidayCalendar';
import type { WeatherGateway } from './application/advice/WeatherGateway';
import type { CurrentMemberProvider } from './application/CurrentMemberProvider';
import { InfoImportService, type InfoImportServiceDeps } from './application/info/InfoImportService';
import { InfoLibraryService } from './application/info/InfoLibraryService';
import { ItemSuggestionService, type ItemSuggestionGateway } from './application/info/ItemSuggestionService';
import { LibraryAdviceInfoQuery } from './application/info/LibraryAdviceInfoQuery';
import type { SerialExecutor } from './application/SerialExecutor';
import {
  ADVICE_LOCATION,
  ADVICE_REGENERATION_LIMIT,
  ADVICE_SWITCH_HOUR,
  EVENING_HOURS,
  MORNING_HOURS,
  UPCOMING_INFO_DAYS,
  WEATHER_TIMEZONE,
  WEATHER_UTC_OFFSET_MINUTES,
} from './config/adviceDefaults';
import { ADVICE_TEMPLATE } from './config/adviceTemplate';
import type { AdviceRepository } from './domain/advice/AdviceRepository';
import { AdviceTemplate } from './domain/advice/AdviceTemplate';
import { RuleBasedAdvisor } from './domain/advice/RuleBasedAdvisor';
import type { WeatherAdvisor } from './domain/advice/WeatherAdvisor';
import type { InfoRepository } from './domain/info/InfoRepository';
import type { Clock } from './domain/shared/Clock';
import type { IdGenerator } from './domain/shared/IdGenerator';
import { HolidaysJpCalendar } from './infrastructure/holidays/HolidaysJpCalendar';
import { CanvasImagePreparer } from './infrastructure/image/CanvasImagePreparer';
import { PdfJsReader } from './infrastructure/pdf/PdfJsReader';
import { GeminiAdvisor } from './infrastructure/relay/GeminiAdvisor';
import { GeminiEntryExtractionGateway } from './infrastructure/relay/GeminiEntryExtractionGateway';
import { GeminiItemSuggestionGateway } from './infrastructure/relay/GeminiItemSuggestionGateway';
import { RelayClient } from './infrastructure/relay/RelayClient';
import { CachingWeatherGateway } from './infrastructure/weather/CachingWeatherGateway';
import { OpenMeteoWeatherGateway } from './infrastructure/weather/OpenMeteoWeatherGateway';

/** 明日のアドバイスまわりのサービス（design-advice.md 1.5） */
export interface AdviceServices {
  advice: AdviceService;
  settings: AdviceSettingsService;
  /** 登録情報の管理画面（S8・S10）用 */
  library: InfoLibraryService;
  /** 登録情報の登録（S9） */
  importer: InfoImportService;
  /** 「持ち物に追加」の候補（design-advice.md Q-A43）。中継サーバーが無ければ available が false */
  itemSuggestions: ItemSuggestionService;
  /** 中継サーバーがある（資料の読み取りと AI のアドバイスが使える） */
  relayAvailable: boolean;
}

export interface AdviceServicesDeps {
  repository: AdviceRepository;
  settingsRepository: AdviceSettingsRepository;
  /** 設定の変更を1つずつ実行する。BackupService と共有する（design.md 5.21） */
  settingsSerial?: SerialExecutor;
  infoRepository: InfoRepository;
  clock: Clock;
  ids: IdGenerator;
  member: CurrentMemberProvider;
  /** 既定は Open-Meteo（テストでは偽物を渡す） */
  weather?: WeatherGateway;
  /** 祝日の一覧（Q-A44）。既定は holidays-jp（端末の localStorage にキャッシュ）。null なら祝日は計算だけで判定する */
  holidays?: HolidayCalendar | null;
  /** 中継サーバー（AI のアドバイスと資料の読み取り）。省略時は VITE_ADVICE_RELAY_URL から作る。無ければ null */
  relay?: AdviceRelay | null;
}

/** 中継サーバーを使う部品 */
export interface AdviceRelay {
  advisor: WeatherAdvisor;
  reading: NonNullable<InfoImportServiceDeps['reading']>;
  /** 持ち物の候補（Q-A43） */
  items: ItemSuggestionGateway;
}

/** 中継サーバーの URL として使えるか（https、開発時の localhost だけ http も可） */
export function isRelayUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}

/** VITE_ADVICE_RELAY_URL から中継サーバーの部品を作る。未設定・不正なら null（ルールのアドバイスと手入力だけ） */
export function relayFromUrl(url: string | undefined): AdviceRelay | null {
  const trimmed = url?.trim() ?? '';
  if (trimmed === '') return null;
  if (!isRelayUrl(trimmed)) {
    console.warn('[mochimono-check] VITE_ADVICE_RELAY_URL が正しくないため、中継サーバーを使いません');
    return null;
  }
  const client = new RelayClient({ baseUrl: trimmed });
  return {
    advisor: new GeminiAdvisor(client),
    reading: {
      extraction: new GeminiEntryExtractionGateway(client),
      pdf: new PdfJsReader(`${import.meta.env.BASE_URL}pdfjs/`),
      images: new CanvasImagePreparer(),
    },
    items: new GeminiItemSuggestionGateway(client),
  };
}

/** window.localStorage。使えない環境（テスト・アクセスが拒否された）では null */
function holidayCacheStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** テンプレートは設定ファイルから作る（ドメインは config を読まない） */
export const ADVICE_TEMPLATE_INSTANCE = AdviceTemplate.of(ADVICE_TEMPLATE);

/** ローカルモード・共有モード共通の組み立て。リポジトリの選び方だけが違う */
export function createAdviceServices(deps: AdviceServicesDeps): AdviceServices {
  const weather =
    deps.weather ??
    // 取れた予報はしばらく覚えておく（チェック画面の先読み・複数のリストで使い回す。design-advice.md 3.5）
    new CachingWeatherGateway(
      new OpenMeteoWeatherGateway({
        clock: deps.clock,
        timezone: WEATHER_TIMEZONE,
        utcOffsetMinutes: WEATHER_UTC_OFFSET_MINUTES,
        morning: MORNING_HOURS,
        evening: EVENING_HOURS,
      }),
      { clock: deps.clock },
    );
  const holidays =
    deps.holidays === undefined ? new HolidaysJpCalendar({ clock: deps.clock, storage: holidayCacheStorage() }) : deps.holidays;
  const relay = deps.relay === undefined ? relayFromUrl(import.meta.env.VITE_ADVICE_RELAY_URL) : deps.relay;
  const primary = relay?.advisor ?? null;
  const settings = new AdviceSettingsService(deps.settingsRepository, deps.clock, deps.member, deps.settingsSerial);
  return {
    advice: new AdviceService({
      repository: deps.repository,
      settings: deps.settingsRepository,
      info: new LibraryAdviceInfoQuery(deps.infoRepository),
      weather,
      advisor: new FallbackAdvisor(primary, new RuleBasedAdvisor()),
      template: ADVICE_TEMPLATE_INSTANCE,
      clock: deps.clock,
      location: ADVICE_LOCATION,
      switchHour: ADVICE_SWITCH_HOUR,
      regenerationLimit: ADVICE_REGENERATION_LIMIT,
      upcomingDays: UPCOMING_INFO_DAYS,
      holidays: holidays ?? undefined,
    }),
    settings,
    library: new InfoLibraryService(deps.infoRepository, settings),
    importer: new InfoImportService({
      repository: deps.infoRepository,
      clock: deps.clock,
      ids: deps.ids,
      member: deps.member,
      reading: relay?.reading ?? null,
    }),
    itemSuggestions: new ItemSuggestionService(relay?.items ?? null),
    relayAvailable: primary !== null,
  };
}
