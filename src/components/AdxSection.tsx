import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n';
import {
  adxBackfill,
  adxConnect,
  adxDisconnect,
  adxReceivers,
  adxSendNow,
  adxTargets,
  KNOWN_RECEIVERS,
  storeLink,
  type AdxReceiver,
  type AdxTarget,
} from '../lib/adx';
import { isNativeApp } from '../lib/platform';
import './AdxSection.scss';

/** One app the drinks can go to: installed, known from an earlier connect, or both. */
interface Row {
  packageName: string;
  label: string;
  receiver: AdxReceiver | null;
  target: AdxTarget | null;
}

function rowsOf(receivers: AdxReceiver[], targets: AdxTarget[]): Row[] {
  const rows = new Map<string, Row>();
  for (const r of receivers) {
    rows.set(r.packageName, { packageName: r.packageName, label: r.label, receiver: r, target: null });
  }
  for (const t of targets) {
    const row = rows.get(t.packageName);
    if (row) row.target = t;
    // A target that is neither installed nor waiting for anything is history.
    else if (t.state !== 'DISCONNECTED' && t.state !== 'REVOKED') {
      rows.set(t.packageName, {
        packageName: t.packageName,
        label: t.label ?? t.packageName,
        receiver: null,
        target: t,
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** States in which ops are kept for the app, so switching it off means something. */
const LINKED = new Set(['CONNECTED', 'NEEDS_RECONNECT', 'WAITING_FOR_APPROVAL', 'UNSUPPORTED_VERSION', 'NOT_INSTALLED']);

/** Paused states the user can resolve elsewhere and then retry from here. */
const RETRYABLE = new Set(['WAITING_FOR_APPROVAL', 'UNSUPPORTED_VERSION', 'NOT_INSTALLED']);

function statusOf(row: Row): MessageKey | null {
  const state = row.target?.state ?? 'DISCONNECTED';
  if (state === 'DISCONNECTED' && row.receiver && !row.receiver.supported) return 'adx.unsupported';
  switch (state) {
    case 'CONNECTED':
      return row.target?.acceptedStreams.length ? 'adx.connected' : 'adx.declined';
    case 'NEEDS_RECONNECT':
      return 'adx.reconnect';
    case 'WAITING_FOR_APPROVAL':
      return 'adx.waiting';
    case 'UNSUPPORTED_VERSION':
      return 'adx.unsupported';
    case 'NOT_INSTALLED':
      return 'adx.notInstalled';
    case 'REVOKED':
      return 'adx.revoked';
    default:
      return null;
  }
}

/**
 * Settings section, app only: connect another app on the phone that logs the
 * owner's drinks. Off until the user connects one here and approves it there.
 */
export function AdxSection() {
  return isNativeApp() ? <AdxList /> : null;
}

function AdxList() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** How many earlier drinks were queued for which app, after a backfill. */
  const [backfilled, setBackfilled] = useState<{ packageName: string; count: number } | null>(null);
  const [suggested, setSuggested] = useState<typeof KNOWN_RECEIVERS>([]);

  const refresh = () =>
    Promise.all([adxReceivers(), adxTargets()]).then(([receivers, targets]) => {
      setRows(rowsOf(receivers, targets));
      setSuggested(
        KNOWN_RECEIVERS.filter(
          (known) =>
            !receivers.some(
              (r) => r.packageName === known.packageName || r.packageName === `${known.packageName}.debug`,
            ),
        ),
      );
    });

  useEffect(() => {
    refresh().catch(() => setRows([]));
  }, []);

  const run = (packageName: string, action: (target: string) => Promise<unknown>) => {
    setBusy(packageName);
    setFailed(false);
    setBackfilled(null);
    action(packageName)
      .catch(() => setFailed(true))
      .then(refresh)
      .catch(() => setFailed(true))
      .finally(() => setBusy(null));
  };

  return (
    <div className="field">
      <span className="field__label">{t('adx.title')}</span>
      <span className="field__hint">{t('adx.hint')}</span>
      {rows !== null && rows.length === 0 && suggested.length === 0 && (
        <span className="field__hint">{t('adx.none')}</span>
      )}
      {rows?.map((row) => {
        const state = row.target?.state ?? 'DISCONNECTED';
        const linked = LINKED.has(state);
        const status = statusOf(row);
        const canConnect = row.receiver?.supported === true;
        return (
          <div key={row.packageName} className="adx-app">
            <div className="adx-app__text">
              <span className="adx-app__name">{row.label}</span>
              {status && (
                <span className="field__hint" role="status">
                  {t(status, { app: row.label })}
                </span>
              )}
              {backfilled?.packageName === row.packageName && (
                <span className="field__hint" role="status">
                  {backfilled.count > 0
                    ? t('adx.backfilled', { count: backfilled.count })
                    : t('adx.backfillNone')}
                </span>
              )}
            </div>
            <div className="adx-app__actions">
              {/* Earlier drinks, only on request (ADX's backfill rule). */}
              {(state === 'CONNECTED' || state === 'NEEDS_RECONNECT') &&
                row.target?.acceptedStreams.length !== 0 && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={busy !== null}
                    onClick={() =>
                      run(row.packageName, (target) =>
                        adxBackfill(target).then((count) => setBackfilled({ packageName: target, count })),
                      )
                    }
                  >
                    {t('adx.backfill')}
                  </button>
                )}
              {RETRYABLE.has(state) && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy !== null}
                  onClick={() => run(row.packageName, adxSendNow)}
                >
                  {t('adx.retry')}
                </button>
              )}
              {canConnect && (!linked || state === 'NEEDS_RECONNECT') && (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy !== null}
                  onClick={() => run(row.packageName, adxConnect)}
                >
                  {t('adx.connect')}
                </button>
              )}
              {linked && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy !== null}
                  onClick={() => run(row.packageName, adxDisconnect)}
                >
                  {t('adx.disconnect')}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {/* Not installed yet: the store opens in its own app (Capacitor hands
          any foreign URL to Android), so this needs no network here. */}
      {suggested.map((known) => (
        <div key={known.packageName} className="adx-app">
          <div className="adx-app__text">
            <span className="adx-app__name">{known.label}</span>
            <span className="field__hint">{t(known.descriptionKey)}</span>
          </div>
          <div className="adx-app__actions">
            <a className="btn btn--ghost adx-app__link" href={storeLink(known.packageName)}>
              {t('adx.install')}
            </a>
          </div>
        </div>
      ))}
      {failed && (
        <span className="field__hint" role="status">
          {t('adx.failed')}
        </span>
      )}
    </div>
  );
}
