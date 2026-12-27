import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SharedServices } from '../../composition';
import type { PushDeviceStatus, VapidKeyPair } from '../../application/push/PushService';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import type { Checklist } from '../../domain/checklist/Checklist';
import type { Weekday } from '../../domain/checklist/validation';
import type { NotificationChanges, NotificationSettings, NotifyBreak, NotifyDays } from '../../domain/notification/NotificationSettings';
import { LocalDate } from '../../domain/shared/LocalDate';
import { NotifyBreaksField } from '../components/NotifyBreaksField';
import { PageHeader } from '../components/PageHeader';
import { errorMessage } from '../format/errorMessage';
import { ADVICE_SWITCH_HOUR } from '../../config/adviceDefaults';
import { NOT_READY_TIME_OPTIONS, notifyDaysHint } from '../format/notificationTimes';
import { WEEKDAY_CHOICES } from '../format/weekdays';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklists } from '../hooks/useChecklists';
import { useNow } from '../hooks/useNow';
import { useServices } from '../ServiceContext';

interface PendingNotification {
  value: NotificationSettings;
  /** 保存できたときに画面が持っていた設定。これから変わったら、新しい設定を見せる */
  savedOver?: AdviceSettings | null;
}

/** 通知の設定（design.md 5.17）。何を通知するかは世帯で共通、受け取るかは端末ごと */
export function NotificationSettingsPage() {
  const { advice, shared } = useServices();
  const settings = useAdviceSettings();
  const lists = useChecklists();
  const today = LocalDate.fromDate(useNow());
  const [error, setError] = useState<string | null>(null);
  // 押した値を見せる。保存できたら、設定の通知で settings が変わるまで保存した値を見せ続ける
  // （保存の完了から通知までの間に前の値へ戻すと、オンにしたリストの設定が一瞬消えて、開いたシートも閉じる）
  const [pending, setPending] = useState<PendingNotification | null>(null);
  const saving = useRef(0);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const superseded = pending !== null && pending.savedOver !== undefined && pending.savedOver !== settings;
  const notification = (superseded ? null : pending?.value) ?? settings?.notification ?? null;

  const run = (next: NotificationSettings, change: () => Promise<AdviceSettings>) => {
    setError(null);
    setPending({ value: next });
    saving.current += 1;
    change()
      .then(
        (saved): PendingNotification => ({ value: saved.notification, savedOver: settingsRef.current }),
        (e: unknown) => {
          setError(errorMessage(e));
          return null;
        },
      )
      .then((result) => {
        saving.current -= 1;
        if (saving.current === 0) setPending(result);
      });
  };

  return (
    <div className="page">
      <PageHeader title="通知の設定" back={{ parent: '/settings', label: '設定' }} />
      <main className="page__content">
        {shared === undefined ? (
          <section className="card" aria-labelledby="push-local-title">
            <h2 id="push-local-title" className="card__title">
              通知
            </h2>
            <p className="card__text">
              通知は、夫婦で共有するモードで使えます（送るのは共有のサーバーです）。このアプリは端末の中だけで使うモードで動いています。
            </p>
          </section>
        ) : (
          <>
            {error && (
              <p className="form-error form-error--block" role="alert">
                {error}
              </p>
            )}
            <DeviceSection shared={shared} hasLists={notification?.hasLists ?? false} />
            {notification === null || lists.status !== 'ready' ? (
              <div className="page" aria-busy="true" />
            ) : (
              <>
                <p className="card__text">ここから下の設定は世帯のメンバーと共通です。</p>
                <ListsSection
                  notification={notification}
                  lists={lists.data}
                  weekendIsDayOff={(listId) => settings?.treatsWeekendAsDayOff(listId) ?? true}
                  onToggle={(listId, on) => run(notification.withList(listId, on), () => advice.settings.setNotificationList(listId, on))}
                  onDaysChange={(listId, days) =>
                    run(notification.withDays(listId, days), () => advice.settings.setNotificationDays(listId, days))
                  }
                  today={today}
                  onBreakAdd={(listId, added) => advice.settings.addNotificationBreak(listId, added)}
                  onBreakRemove={(listId, removed) => advice.settings.removeNotificationBreak(listId, removed)}
                />
                <KindsSection
                  notification={notification}
                  onChange={(changes) => run(notification.with(changes), () => advice.settings.updateNotification(changes))}
                />
                <DayOffSection />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

type DeviceState = { status: 'loading' } | { status: 'loaded'; device: PushDeviceStatus };

/** 「この端末」: 受け取るかのスイッチと、試しに送る */
function DeviceSection({ shared, hasLists }: { shared: SharedServices; hasLists: boolean }) {
  const { push } = shared;
  const inputId = useId();
  const [state, setState] = useState<DeviceState>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const reload = useCallback(async () => {
    setState({ status: 'loaded', device: await push.status() });
  }, [push]);

  useEffect(() => {
    let alive = true;
    push.status().then(
      (device) => {
        if (alive) setState({ status: 'loaded', device });
      },
      () => {
        if (alive) setState({ status: 'loaded', device: { kind: 'unreachable' } });
      },
    );
    return () => {
      alive = false;
    };
  }, [push]);

  const toggle = (on: boolean) => {
    setBusy(true);
    setNotice(null);
    // 許可を求めるのはタップの中（iPhone はタップの中でないと聞かない）
    const change = on ? push.enable() : push.disable().then(() => 'disabled' as const);
    change
      .then((result) => {
        if (result === 'denied') setNotice({ kind: 'error', text: '通知が許可されませんでした。' });
        return reload();
      })
      .catch((e: unknown) => setNotice({ kind: 'error', text: errorMessage(e) }))
      .finally(() => setBusy(false));
  };

  const sendTest = () => {
    setBusy(true);
    setNotice(null);
    push
      .sendTest()
      .then((sent) =>
        setNotice(
          sent > 0
            ? { kind: 'ok', text: '試しの通知を送りました。届かないときは、iPhone の通知の設定を確かめてください。' }
            : { kind: 'error', text: 'この端末の受け取りの記録が見つかりませんでした。受け取るをオフにしてから、もう一度オンにしてください。' },
        ),
      )
      .catch((e: unknown) => setNotice({ kind: 'error', text: errorMessage(e) }))
      .finally(() => setBusy(false));
  };

  const device = state.status === 'loaded' ? state.device : null;
  return (
    <section className="card" aria-labelledby="push-device-title" aria-busy={state.status === 'loading'}>
      <h2 id="push-device-title" className="card__title">
        この端末
      </h2>
      {device === null && <p className="card__text">確かめています…</p>}
      {device !== null && device.kind !== 'ready' && <p className="card__text">{unavailableText(device.kind)}</p>}
      {device?.kind === 'notConfigured' && push.canGenerateKeys && <KeyGenerator shared={shared} />}
      {device?.kind === 'ready' && (
        <>
          <label className="switch-row" htmlFor={inputId}>
            <span className="switch-row__label">この端末で受け取る</span>
            <input
              id={inputId}
              type="checkbox"
              role="switch"
              className="switch"
              checked={device.subscribed}
              disabled={busy || (device.permission === 'denied' && !device.subscribed)}
              onChange={(e) => toggle(e.currentTarget.checked)}
            />
          </label>
          {device.permission === 'denied' ? (
            <p className="card__text">通知が許可されていません。iPhone の「設定」→「通知」→「持ち物」で許可してください。</p>
          ) : (
            <p className="card__text">夫婦それぞれの端末でオンにします。オフにすると、この端末には届かなくなります。</p>
          )}
          {device.subscribed && !hasLists && <p className="card__text">下の「通知するリスト」でリストを選ぶと届きます。</p>}
          {device.subscribed && (
            <button type="button" className="button button--secondary" disabled={busy} onClick={sendTest}>
              この端末に試しに送る
            </button>
          )}
        </>
      )}
      {notice && (
        <p className={notice.kind === 'ok' ? 'notice' : 'form-error form-error--block'} role={notice.kind === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}
    </section>
  );
}

function unavailableText(kind: Exclude<PushDeviceStatus['kind'], 'ready'>): string {
  switch (kind) {
    case 'needsHomeScreen':
      return 'iPhone では、ホーム画面に追加したアプリで通知を受け取れます（iOS 16.4 以降）。Safari の共有ボタンから「ホーム画面に追加」して、そちらから開いてください。';
    case 'unsupported':
      return 'このブラウザは通知に対応していません。';
    case 'noRelay':
      return 'このアプリには、通知を送るサーバー（中継サーバー）が設定されていません。';
    case 'notConfigured':
      return '通知の準備ができていません（中継サーバーに通知の鍵が登録されていません。手順は docs/push-setup.md）。';
    case 'unreachable':
      return '通知を送るサーバーにつながりません。通信できるところで、この画面を開き直してください。';
  }
}

/** 設定する人向け: 中継サーバーに登録する鍵を、この端末の中で作る（どこにも送らない） */
function KeyGenerator({ shared }: { shared: SharedServices }) {
  const [pair, setPair] = useState<VapidKeyPair | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const make = () => {
    setNotice(null);
    shared.push.generateKeys().then(setPair, (e: unknown) => setNotice(errorMessage(e)));
  };
  const copy = () => {
    if (pair === null) return;
    shared.share.copy(pair.privateJwk).then(
      () => setNotice('コピーしました。中継サーバーのシークレット VAPID_PRIVATE_KEY に貼り付けてください。'),
      () => setNotice('コピーできませんでした。値を長押しして選んでください。'),
    );
  };
  return (
    <details className="push-keys">
      <summary>設定する人向け: 通知の鍵を作る</summary>
      <p className="card__text">
        中継サーバー（Cloudflare）のシークレット <code>VAPID_PRIVATE_KEY</code> に登録する値を、この端末の中で作ります。作った値はどこにも送りません。人に見せないでください。
      </p>
      {pair === null ? (
        <button type="button" className="button button--secondary" onClick={make}>
          通知の鍵を作る
        </button>
      ) : (
        <>
          <p className="push-keys__value" aria-label="VAPID_PRIVATE_KEY の値">
            {pair.privateJwk}
          </p>
          <button type="button" className="button button--secondary" onClick={copy}>
            コピー
          </button>
        </>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
    </details>
  );
}

/** 通知するリスト（世帯で共通。既定はオフ） */
function ListsSection({
  notification,
  lists,
  weekendIsDayOff,
  onToggle,
  onDaysChange,
  today,
  onBreakAdd,
  onBreakRemove,
}: {
  notification: NotificationSettings;
  lists: readonly Checklist[];
  /** そのリストが「土日祝日はお休みの日とみなす」か（アドバイスの設定） */
  weekendIsDayOff: (listId: string) => boolean;
  onToggle: (listId: string, on: boolean) => void;
  onDaysChange: (listId: string, days: NotifyDays) => void;
  today: LocalDate;
  onBreakAdd: (listId: string, added: NotifyBreak) => Promise<unknown>;
  onBreakRemove: (listId: string, removed: NotifyBreak) => Promise<unknown>;
}) {
  return (
    <section className="card" aria-labelledby="push-lists-title">
      <h2 id="push-lists-title" className="card__title">
        通知するリスト
      </h2>
      <p className="card__text">オンにしたリストだけを通知します。新しいリストはオフです。オンにしたリストは、「準備がまだ」で知らせる日（持って行く日）と、夏休みなどのお休みの期間も選べます。</p>
      {lists.length === 0 && <p className="card__text">リストがまだありません。</p>}
      {lists.map((l) => (
        <div key={l.id} className="notify-list">
          <label className="switch-row">
            <span className="switch-row__label">{l.name}</span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={notification.notifies(l.id)}
              onChange={(e) => onToggle(l.id, e.currentTarget.checked)}
            />
          </label>
          {notification.notifies(l.id) && (
            <>
              <NotifyDaysPicker
                listId={l.id}
                listName={l.name}
                notification={notification}
                weekendIsDayOff={weekendIsDayOff(l.id)}
                onChange={(days) => onDaysChange(l.id, days)}
              />
              <NotifyBreaksField
                listName={l.name}
                breaks={notification.breaksFor(l.id)}
                today={today}
                onAdd={(added) => onBreakAdd(l.id, added)}
                onRemove={(removed) => onBreakRemove(l.id, removed)}
              />
            </>
          )}
        </div>
      ))}
    </section>
  );
}

/**
 * 「準備がまだ」で知らせる日（design.md 5.17・Q29）。持って行く日（準備する日）の曜日（月曜始まり。持ち物の曜日と同じ見た目）と［祝日］。
 * 祝日は曜日にかかわらず［祝日］で決まる。ボタンの曜日を届く日と読み違えないよう、下に通知が届く日を出す（Q30）
 */
function NotifyDaysPicker({
  listId,
  listName,
  notification,
  weekendIsDayOff,
  onChange,
}: {
  listId: string;
  listName: string;
  notification: NotificationSettings;
  weekendIsDayOff: boolean;
  onChange: (days: NotifyDays) => void;
}) {
  const hintId = useId();
  const days = notification.daysFor(listId);
  const toggleWeekday = (w: Weekday) =>
    onChange({ weekdays: days.weekdays.includes(w) ? days.weekdays.filter((d) => d !== w) : [...days.weekdays, w], holidays: days.holidays });
  const hint = notifyDaysHint({
    notReady: notification.notReady,
    time: notification.notReadyAt,
    arrival: notification.arrivalWeekdays(listId, ADVICE_SWITCH_HOUR),
    dayBefore: notification.arrivesDayBefore(ADVICE_SWITCH_HOUR),
    hasWeekdays: days.weekdays.length > 0,
    hasWeekend: days.weekdays.includes(0) || days.weekdays.includes(6),
    holidays: days.holidays,
    weekendIsDayOff,
  });
  return (
    <div className="notify-days" role="group" aria-label={`「${listName}」の「準備がまだ」で知らせる日`} aria-describedby={hintId}>
      <p className="notify-days__title" aria-hidden="true">
        「準備がまだ」で知らせる日（持って行く日）
      </p>
      <div className="weekday-picker">
        {WEEKDAY_CHOICES.map((choice) => (
          <button
            key={choice.value}
            type="button"
            className="weekday-picker__day"
            aria-pressed={days.weekdays.includes(choice.value)}
            aria-label={`${choice.label}曜日`}
            onClick={() => toggleWeekday(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="weekday-picker__day notify-days__holiday"
        aria-pressed={days.holidays}
        onClick={() => onChange({ weekdays: days.weekdays, holidays: !days.holidays })}
      >
        祝日
      </button>
      <div id={hintId} className="notify-days__hint" aria-live="polite">
        {hint.map((line) => (
          <p key={line.text} className={`field__hint${line.warning ? ' field__hint--error' : ''}`}>
            {line.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** 通知の種類と「準備がまだ」の時刻（世帯で共通） */
function KindsSection({
  notification: n,
  onChange,
}: {
  notification: NotificationSettings;
  onChange: (changes: NotificationChanges) => void;
}) {
  const notReadyId = useId();
  const timeId = useId();
  const upcomingId = useId();
  const partnerId = useId();
  return (
    <section className="card" aria-labelledby="push-kinds-title">
      <h2 id="push-kinds-title" className="card__title">
        通知の種類
      </h2>
      <label className="switch-row" htmlFor={notReadyId}>
        <span className="switch-row__label">準備がまだ</span>
        <input
          id={notReadyId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={n.notReady}
          onChange={(e) => onChange({ notReady: e.currentTarget.checked })}
        />
      </label>
      <p className="card__text">決めた時刻に、準備OKになっていないリストと、まだの持ち物を知らせます。</p>
      <div className="field">
        <label htmlFor={timeId} className="field__label">
          知らせる時刻
        </label>
        <select
          id={timeId}
          className="field__input"
          value={n.notReadyAt}
          disabled={!n.notReady}
          onChange={(e) => onChange({ notReadyAt: e.currentTarget.value })}
        >
          {NOT_READY_TIME_OPTIONS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
      <label className="switch-row" htmlFor={upcomingId}>
        <span className="switch-row__label">今回だけの持ち物の予告</span>
        <input
          id={upcomingId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={n.upcoming}
          onChange={(e) => onChange({ upcoming: e.currentTarget.checked })}
        />
      </label>
      <p className="card__text">今回だけの持ち物がある日の前の日の12時（チェック画面に出はじめる時刻）に知らせます。</p>
      <label className="switch-row" htmlFor={partnerId}>
        <span className="switch-row__label">相手が準備OKにした</span>
        <input
          id={partnerId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={n.partnerReady}
          onChange={(e) => onChange({ partnerReady: e.currentTarget.checked })}
        />
      </label>
      <p className="card__text">世帯のほかのメンバーが準備OKにしたときに知らせます（同じリスト・同じ日は1回だけ）。</p>
    </section>
  );
}

function DayOffSection() {
  return (
    <section className="card" aria-labelledby="push-dayoff-title">
      <h2 id="push-dayoff-title" className="card__title">
        お休みの日
      </h2>
      <p className="card__text">
        「準備がまだ」は、準備する日（夜の通知なら次の日）がお休みの日（アドバイスの設定の「土日祝日はお休みの日とみなす」がオンのリストで、土日・祝日・年末年始でその日の情報が無い日）なら送りません。金曜の夜は届かず、日曜の夜に月曜の分が届きます。その日に今回だけの持ち物があれば送ります。
      </p>
      <p className="card__text">
        週明けの月曜に持って行くリストは、知らせる日で「月」を選びます（日曜の夜に届きます）。土日に持って行くリストは、土・日を選び、アドバイスの設定の「土日祝日はお休みの日とみなす」をオフにします。
      </p>
      <p className="card__text">今回だけの持ち物の予告と、相手が準備OKにした通知は、お休みの日でも、知らせる日に選んでいない日でも送ります。</p>
    </section>
  );
}
