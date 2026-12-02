import { AdviceService } from './application/advice/AdviceService';
import { AdviceSettingsService } from './application/advice/AdviceSettingsService';
import type { AdviceSettingsRepository } from './application/advice/AdviceSettingsRepository';
import { FallbackAdvisor } from './application/advice/FallbackAdvisor';
import type { WeatherGateway } from './application/advice/WeatherGateway';
import type { CurrentMemberProvider } from './application/CurrentMemberProvider';
import { InfoImportService } from './application/info/InfoImportService';
import { InfoLibraryService } from './application/info/InfoLibraryService';
import { LibraryAdviceInfoQuery } from './application/info/LibraryAdviceInfoQuery';
import {
  ADVICE_LOCATION,
  ADVICE_REGENERATION_LIMIT,
  ADVICE_SWITCH_HOUR,
  EVENING_HOURS,
  MORNING_HOURS,
  WEATHER_TIMEZONE,
} from './config/adviceDefaults';
import { ADVICE_TEMPLATE } from './config/adviceTemplate';
import type { AdviceRepository } from './domain/advice/AdviceRepository';
import { AdviceTemplate } from './domain/advice/AdviceTemplate';
import { RuleBasedAdvisor } from './domain/advice/RuleBasedAdvisor';
import type { WeatherAdvisor } from './domain/advice/WeatherAdvisor';
import type { InfoRepository } from './domain/info/InfoRepository';
import type { Clock } from './domain/shared/Clock';
import type { IdGenerator } from './domain/shared/IdGenerator';
import { OpenMeteoWeatherGateway } from './infrastructure/weather/OpenMeteoWeatherGateway';

/** 明日のアドバイスまわりのサービス（design-advice.md 1.5） */
export interface AdviceServices {
  advice: AdviceService;
  settings: AdviceSettingsService;
  /** 登録情報の管理画面（S8・S10）用 */
  library: InfoLibraryService;
  /** 登録情報の登録（S9） */
  importer: InfoImportService;
  /** 中継サーバーがある（資料の読み取りと AI のアドバイスが使える） */
  relayAvailable: boolean;
}

export interface AdviceServicesDeps {
  repository: AdviceRepository;
  settingsRepository: AdviceSettingsRepository;
  infoRepository: InfoRepository;
  clock: Clock;
  ids: IdGenerator;
  member: CurrentMemberProvider;
  /** 既定は Open-Meteo（テストでは偽物を渡す） */
  weather?: WeatherGateway;
  /** AI のアドバイス（中継サーバーの無いビルドでは null） */
  primaryAdvisor?: WeatherAdvisor | null;
}

/** テンプレートは設定ファイルから作る（ドメインは config を読まない） */
export const ADVICE_TEMPLATE_INSTANCE = AdviceTemplate.of(ADVICE_TEMPLATE);

/** ローカルモード・共有モード共通の組み立て。リポジトリの選び方だけが違う */
export function createAdviceServices(deps: AdviceServicesDeps): AdviceServices {
  const weather =
    deps.weather ??
    new OpenMeteoWeatherGateway({ clock: deps.clock, timezone: WEATHER_TIMEZONE, morning: MORNING_HOURS, evening: EVENING_HOURS });
  const primary = deps.primaryAdvisor ?? null;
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
    }),
    settings: new AdviceSettingsService(deps.settingsRepository, deps.clock, deps.member),
    library: new InfoLibraryService(deps.infoRepository),
    importer: new InfoImportService({ repository: deps.infoRepository, clock: deps.clock, ids: deps.ids, member: deps.member }),
    relayAvailable: primary !== null,
  };
}
