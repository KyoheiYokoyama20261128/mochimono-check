import { useId, useState } from 'react';
import type { SoundServices } from '../../composition';
import { Link, useNavigate } from 'react-router';
import type { BackupSummary } from '../../application/backup/BackupContents';
import type { AdviceSettingsService } from '../../application/advice/AdviceSettingsService';
import { BIRTHDAYS_MAX, type Birthday } from '../../domain/advice/birthdays';
import { BirthdaySheet } from '../components/BirthdaySheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader } from '../components/PageHeader';
import { restoreConfirmMessage } from '../format/backupFormat';
import { errorMessage } from '../format/errorMessage';
import { FORWARD, type NavState } from '../navigation';
import { ChevronRightIcon } from '../components/icons';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useServices } from '../ServiceContext';
import { AccountSection, HouseholdSection, LocalUploadSection } from './SharedSettingsSections';

type Notice = { kind: 'ok' | 'error'; text: string } | null;

/** S5 アプリ設定（バックアップの書き出し・復元。共有モードでは世帯・共有に移す・アカウントも） */
export function AppSettingsPage() {
  const { backupService, backupFiles, shared, sound, parade, sky, advice } = useServices();
  const adviceSettings = useAdviceSettings();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ name: string; text: string; summary: BackupSummary } | null>(null);

  const exportBackup = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const { fileName, json } = await backupService.exportAll();
      const result = await backupFiles.save(fileName, json);
      if (result === 'shared') setNotice({ kind: 'ok', text: `「${fileName}」を書き出しました` });
      if (result === 'downloaded') setNotice({ kind: 'ok', text: `「${fileName}」をダウンロードしました` });
    } catch (e) {
      setNotice({ kind: 'error', text: errorMessage(e) });
    }
    setBusy(false);
  };

  const pickBackup = () => {
    setNotice(null);
    // ファイル選択はクリック処理の中で同期的に開く
    backupFiles.pick().then(
      (file) => {
        if (file === null) return;
        // 読めないファイルは、確認ダイアログを出さずに知らせる（5.21）
        try {
          setPending({ ...file, summary: backupService.inspect(file.text) });
        } catch (e) {
          setNotice({ kind: 'error', text: errorMessage(e) });
        }
      },
      () => setNotice({ kind: 'error', text: 'ファイルを読み込めませんでした' }),
    );
  };

  const restore = async () => {
    if (pending === null) return;
    const restored = await backupService.importReplacingAll(pending.text);
    setPending(null);
    // 復元後は一覧へ（4.2）。何を復元したかは一覧画面で知らせる
    void navigate('/', { replace: true, state: { restored } satisfies NavState });
  };

  return (
    <div className="page">
      <PageHeader title="アプリの設定" back={{ parent: '/', label: '一覧' }} />
      <main className="page__content">
        {notice && (
          <p className={notice.kind === 'ok' ? 'notice' : 'form-error form-error--block'} role={notice.kind === 'ok' ? 'status' : 'alert'}>
            {notice.text}
          </p>
        )}

        {shared && <HouseholdSection shared={shared} />}
        {shared && <LocalUploadSection shared={shared} />}

        <section className="card" aria-labelledby="advice-title">
          <h2 id="advice-title" className="card__title">
            明日のアドバイス
          </h2>
          <p className="card__text">準備OKになったときに、天気と登録した情報から明日（12時前は今日）のアドバイスを出します。</p>
          <Link to="/settings/advice" state={FORWARD} className="link-row">
            <span>アドバイスの設定</span>
            <ChevronRightIcon />
          </Link>
          <Link to="/info" state={FORWARD} className="link-row">
            <span>登録情報（おたより・献立表など）</span>
            <ChevronRightIcon />
          </Link>
        </section>

        <section className="card" aria-labelledby="push-title">
          <h2 id="push-title" className="card__title">
            通知
          </h2>
          <p className="card__text">
            {shared
              ? '準備がまだのとき・今回だけの持ち物がある日・相手が準備OKにしたときに、iPhone に通知を送ります。'
              : '通知は、夫婦で共有するモードで使えます。'}
          </p>
          <Link to="/settings/notifications" state={FORWARD} className="link-row">
            <span>通知の設定</span>
            <ChevronRightIcon />
          </Link>
        </section>

        <SoundSection sound={sound} />

        <MotionSection
          id="parade-title"
          title="電車パレード"
          showLabel="準備OKのときに電車パレードを表示する"
          moveLabel="視差効果を減らす設定でも電車を走らせる"
          description="iPhone の「視差効果を減らす」がオンでも、このアプリの電車だけは走らせます。表示しない設定でも、お誕生日とスタンプが10こたまった日は「おめでとう」の旗を引いて走ります。"
          shown={adviceSettings?.showParade ?? null}
          onShow={(on) => advice.settings.update({ showParade: on })}
          moving={() => parade.alwaysRun()}
          onMove={(on) => parade.setAlwaysRun(on)}
          shared={Boolean(shared)}
        />

        <MotionSection
          id="sky-title"
          title="空模様"
          showLabel="アドバイスの上に空模様を表示する"
          moveLabel="視差効果を減らす設定でも空を動かす"
          description="天気予報に合わせた空と、風の強さ（吹き流し・雲の速さ）を動く絵で表示します。"
          shown={adviceSettings?.showSky ?? null}
          onShow={(on) => advice.settings.update({ showSky: on })}
          moving={() => sky.alwaysMove()}
          onMove={(on) => sky.setAlwaysMove(on)}
          shared={Boolean(shared)}
        />

        <KidsModeSection
          enabled={adviceSettings?.kidsMode ?? null}
          onChange={(on) => advice.settings.update({ kidsMode: on })}
          shared={Boolean(shared)}
        />

        <BirthdaySection birthdays={adviceSettings?.birthdays ?? null} settings={advice.settings} shared={Boolean(shared)} />

        <section className="card" aria-labelledby="export-title">
          <h2 id="export-title" className="card__title">
            バックアップを書き出す
          </h2>
          <p className="card__text">
            リスト・登録した資料・設定・スタンプを1つのファイルに保存します。iPhone では共有メニューから「“ファイル”に保存」を選べます。
          </p>
          <p className="card__text">おたよりなどの内容も入るので、ファイルを送る相手に気をつけてください。</p>
          <button type="button" className="button button--primary" onClick={() => void exportBackup()} disabled={busy}>
            書き出す
          </button>
        </section>

        <section className="card" aria-labelledby="import-title">
          <h2 id="import-title" className="card__title">
            バックアップから復元する
          </h2>
          <p className="card__text">
            {shared
              ? '書き出したファイルを選ぶと、世帯のリスト・登録した資料・設定をすべて置き換えます。スタンプは消えません。'
              : '書き出したファイルを選ぶと、今のリスト・登録した資料・設定をすべて置き換えます。スタンプは消えません。'}
          </p>
          <button type="button" className="button button--secondary" onClick={pickBackup} disabled={busy}>
            ファイルを選んで復元
          </button>
        </section>

        <section className="card" aria-labelledby="about-title">
          <h2 id="about-title" className="card__title">
            データの保存について
          </h2>
          {shared ? (
            <p className="card__text">リストは世帯のメンバーと共有され、インターネット上（Supabase）に保存されます。</p>
          ) : (
            <p className="card__text">
              データはこの端末のブラウザの中だけに保存されます。iPhone では、ホーム画面に追加したアプリと Safari
              とでデータが別々です。引っ越しや機種変更のときは、バックアップを書き出して読み込んでください。
            </p>
          )}
        </section>

        {shared && <AccountSection shared={shared} />}
      </main>

      <ConfirmDialog
        open={pending !== null}
        title="バックアップから復元しますか？"
        message={pending === null ? undefined : restoreConfirmMessage(pending.name, pending.summary, Boolean(shared))}
        confirmLabel="復元する"
        danger
        onConfirm={restore}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

/**
 * 「電車パレード」「空模様」の節（design-advice.md 5.3・5.3a）。
 * - 表示するか: アドバイスの設定（AdviceSettings.showParade / showSky）。共有モードでは世帯で共通（Q-A37）
 * - 視差効果を減らす設定でも動かすか: 端末ごと（Q-A30・Q-A32）。表示しないときは操作できない（値は残す）
 */
function MotionSection({
  id,
  title,
  showLabel,
  moveLabel,
  description,
  shown,
  onShow,
  moving,
  onMove,
  shared,
}: {
  id: string;
  title: string;
  showLabel: string;
  moveLabel: string;
  description: string;
  /** 設定を読み込む前は null */
  shown: boolean | null;
  onShow: (on: boolean) => Promise<unknown>;
  moving: () => boolean;
  onMove: (on: boolean) => void;
  shared: boolean;
}) {
  // 保存が終わるまでは押した値を見せる（保存後は設定の通知で shown が変わる）
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [move, setMove] = useState(moving);
  const showId = useId();
  const moveId = useId();
  const visible = pending ?? shown;

  const changeShow = (next: boolean) => {
    setError(null);
    setPending(next);
    onShow(next)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setPending(null));
  };
  const changeMove = (next: boolean) => {
    onMove(next);
    setMove(next);
  };

  return (
    <section className="card" aria-labelledby={id}>
      <h2 id={id} className="card__title">
        {title}
      </h2>
      {error && (
        <p className="form-error form-error--block" role="alert">
          {error}
        </p>
      )}
      <label className="switch-row" htmlFor={showId}>
        <span className="switch-row__label">{showLabel}</span>
        <input
          id={showId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={visible ?? true}
          disabled={visible === null}
          onChange={(e) => changeShow(e.currentTarget.checked)}
        />
      </label>
      <label className="switch-row" htmlFor={moveId}>
        <span className="switch-row__label">{moveLabel}</span>
        <input
          id={moveId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={move}
          disabled={visible !== true}
          onChange={(e) => changeMove(e.currentTarget.checked)}
        />
      </label>
      <p className="card__text">
        {description}
        {shared ? '表示するかどうかは世帯のメンバーと共通、視差効果の設定はこの端末だけです。' : 'どちらもこの端末だけの設定です。'}
      </p>
    </section>
  );
}

/**
 * 「子どもモード」（design.md 5.14・Q25）。使うかどうかは世帯で共有（AdviceSettings.kidsMode）。
 * 入るのはチェック画面の［子どもモード］を押したその端末だけ
 */
function KidsModeSection({
  enabled,
  onChange,
  shared,
}: {
  /** 設定を読み込む前は null */
  enabled: boolean | null;
  onChange: (on: boolean) => Promise<unknown>;
  shared: boolean;
}) {
  // 保存が終わるまでは押した値を見せる（保存後は設定の通知で enabled が変わる）
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const value = pending ?? enabled;

  const change = (next: boolean) => {
    setError(null);
    setPending(next);
    onChange(next)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setPending(null));
  };

  return (
    <section className="card" aria-labelledby="kids-title">
      <h2 id="kids-title" className="card__title">
        子どもモード
      </h2>
      {error && (
        <p className="form-error form-error--block" role="alert">
          {error}
        </p>
      )}
      <label className="switch-row" htmlFor={inputId}>
        <span className="switch-row__label">子どもモードを使う</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={value ?? false}
          disabled={value === null}
          onChange={(e) => change(e.currentTarget.checked)}
        />
      </label>
      <p className="card__text">
        チェック画面の下に［子ども］ボタンが出ます。押すと、その端末だけ大きな表示になります。
        右上の［おとな］を2秒長押しすると戻ります。
        {shared && '使うかどうかは世帯のメンバーと共通です。'}
      </p>
    </section>
  );
}

/**
 * 「お誕生日」（design-advice.md 5.3b・Q-A46）。対象日が誕生日のとき、準備OKのシートでお祝いする。
 * 共有モードでは世帯で共通。消すときは確認する
 */
function BirthdaySection({
  birthdays,
  settings,
  shared,
}: {
  /** 設定を読み込む前は null */
  birthdays: readonly Birthday[] | null;
  settings: AdviceSettingsService;
  shared: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Birthday | null>(null);
  const full = birthdays !== null && birthdays.length >= BIRTHDAYS_MAX;

  return (
    <section className="card" aria-labelledby="birthday-title">
      <h2 id="birthday-title" className="card__title">
        お誕生日
      </h2>
      <p className="card__text">
        チェックする日がお誕生日のとき、準備OKのシートでお祝いします（電車が「おめでとう」の旗を引いて走ります）。
        {shared && '世帯のメンバーと共通です。'}
      </p>
      {birthdays !== null && birthdays.length > 0 && (
        <ul className="member-list" aria-label="登録したお誕生日">
          {birthdays.map((b, i) => (
            <li key={`${i}-${b.name}-${b.month}-${b.day}`} className="member-list__item">
              <span className="member-list__name">{b.name}</span>
              <span className="birthday-row__date">
                {b.month}月{b.day}日
              </span>
              <button
                type="button"
                className="button button--danger-outline member-list__remove"
                aria-label={`${b.name}（${b.month}月${b.day}日）を削除`}
                onClick={() => setRemoving(b)}
              >
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="card__text">{BIRTHDAYS_MAX}人まで登録できます。</p>
      ) : (
        <button type="button" className="button button--secondary" onClick={() => setAdding(true)} disabled={birthdays === null}>
          お誕生日を登録
        </button>
      )}

      <BirthdaySheet
        open={adding}
        onClose={() => setAdding(false)}
        onSubmit={async (b) => {
          await settings.addBirthday(b);
          setAdding(false);
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title="お誕生日を削除しますか？"
        message={removing === null ? undefined : `${removing.name}（${removing.month}月${removing.day}日）を削除します。`}
        confirmLabel="削除する"
        danger
        onConfirm={async () => {
          if (removing === null) return;
          await settings.removeBirthday(removing);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}

/** 「効果音」: チェックしたときに音を鳴らすかの切り替え（端末ごと・既定 ON。design.md 4.6） */
function SoundSection({ sound }: { sound: SoundServices }) {
  const [enabled, setEnabled] = useState(() => sound.preference.isEnabled());
  const inputId = useId();

  const change = (next: boolean) => {
    sound.preference.setEnabled(next);
    setEnabled(next);
  };

  return (
    <section className="card" aria-labelledby="sound-title">
      <h2 id="sound-title" className="card__title">
        効果音
      </h2>
      <label className="switch-row" htmlFor={inputId}>
        <span className="switch-row__label">チェックしたときに音を鳴らす</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={enabled}
          onChange={(e) => change(e.currentTarget.checked)}
        />
      </label>
      <p className="card__text">iPhone のマナーモード（消音）中は鳴りません。</p>
    </section>
  );
}
