/** 明日のアドバイスの設定値（design-advice.md 2.3） */

/** 天気を取る地点（調布市・市役所付近。小数2桁に丸めて送る） */
export const ADVICE_LOCATION = { latitude: 35.65, longitude: 139.54 } as const;

/** 天気の取得先のタイムゾーン */
export const WEATHER_TIMEZONE = 'Asia/Tokyo';
/** WEATHER_TIMEZONE の UTC からのずれ（分。日本は夏時間が無いので固定）。日の入りの計算に使う */
export const WEATHER_UTC_OFFSET_MINUTES = 540;

/** 登園の時間帯（時。開始以上・終了未満） */
export const MORNING_HOURS = { from: 7, to: 9 } as const;
/** お迎えの時間帯 */
export const EVENING_HOURS = { from: 16, to: 18 } as const;

/** この時刻（時）より前は今日、以降は明日のアドバイス（Q-A7） */
export const ADVICE_SWITCH_HOUR = 12;

/** 作り直しの上限（リスト・対象日ごと。Q-A16） */
export const ADVICE_REGENERATION_LIMIT = 3;

/** AI のアドバイスを待つ時間（秒）。過ぎたらルール（天気と件数）のアドバイスに切り替える（design-advice.md 1.3） */
export const ADVICE_AI_TIMEOUT_SECONDS = 25;

/** AI のアドバイスにふだんかかる時間（秒）。作成中の進み具合の目安にだけ使う（5.2） */
export const ADVICE_AI_TYPICAL_SECONDS = 8;

/** 「この先1週間の情報」の日数（対象日の次の日から。Q-A41） */
export const UPCOMING_INFO_DAYS = 7;

/** アドバイスの保持日数 */
export const ADVICE_RETENTION_DAYS = 14;
