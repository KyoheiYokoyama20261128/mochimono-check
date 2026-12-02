import { AdviceService } from './application/advice/AdviceService';
import { NO_ADVICE_INFO, type AdviceInfoQuery } from './application/advice/AdviceInfoQuery';
import { AdviceSettingsService } from './application/advice/AdviceSettingsService';
import type { AdviceSettingsRepository } from './application/advice/AdviceSettingsRepository';
import { FallbackAdvisor } from './application/advice/FallbackAdvisor';
import type { WeatherGateway } from './application/advice/WeatherGateway';
import type { CurrentMemberProvider } from './application/CurrentMemberProvider';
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
import type { Clock } from './domain/shared/Clock';
import { OpenMeteoWeatherGateway } from './infrastructure/weather/OpenMeteoWeatherGateway';

/** 明日のアドバイスまわりのサービス（design-advice.md 1.5） */
export interface AdviceServices {
  advice: AdviceService;
  settings: AdviceSettingsService;
  /** 中継サーバーがある（資料の読み取りと AI のアドバイスが使える） */
  relayAvailable: boolean;
}

export interface AdviceServicesDeps {
  repository: AdviceRepository;
  settingsRepository: AdviceSettingsRepository;
  clock: Clock;
  member: CurrentMemberProvider;
  /** 既定は Open-Meteo（テストでは偽物を渡す） */
  weather?: WeatherGateway;
  /** 登録情報（未実装のうちは情報なし） */
  info?: AdviceInfoQuery;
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
      info: deps.info ?? NO_ADVICE_INFO,
      weather,
      advisor: new FallbackAdvisor(primary, new RuleBasedAdvisor()),
      template: ADVICE_TEMPLATE_INSTANCE,
      clock: deps.clock,
      location: ADVICE_LOCATION,
      switchHour: ADVICE_SWITCH_HOUR,
      regenerationLimit: ADVICE_REGENERATION_LIMIT,
    }),
    settings: new AdviceSettingsService(deps.settingsRepository, deps.clock, deps.member),
    relayAvailable: primary !== null,
  };
}
