import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';
import { ME, type Beverage, type IconKey, type Tally } from './types';
import { createTranslator, resolveLocale, type MessageKey } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import { drinksOf } from './drinkEvents';

/**
 * Sends the owner's drinks to other apps on the phone over ADX (App Data
 * Exchange, the sibling `android-apx` library): a diary or a food tracker
 * can log them without the user typing anything twice.
 *
 * Push only, and only the phone owner's drinks — never a guest's. A drink
 * is one event with the id stored with it (`src/lib/drinkEvents.ts`).
 * Counting it sends an upsert, moving it on the bar an upsert of the same id
 * at the next rev, undoing it a delete at the next rev. A reset archives
 * the round and removing a drink from the list drops its counts; neither
 * sends anything, because the drinks were drunk.
 *
 * The native side keeps a persistent outbox per receiver, so ops handed over
 * here survive the app being closed before they are delivered.
 */

export interface AdxTarget {
  packageName: string;
  label: string | null;
  state: string;
  acceptedStreams: string[];
  pausedStreams: string[];
  queued: number;
}

export interface AdxReceiver {
  packageName: string;
  label: string;
  /** False when the receiver speaks no format version this app knows. */
  supported: boolean;
}

/** A drink as the receiver shows it: a stable key and its current name. */
interface AdxSub {
  key: string;
  label: string;
}

interface AdxStream {
  key: string;
  name: string;
  subs?: AdxSub[];
  attrs?: string[];
}

export type AdxOp =
  | {
      op: 'upsert';
      stream: string;
      id: string;
      rev: number;
      at: number;
      sub?: string;
      attrs?: Record<string, number>;
    }
  | { op: 'delete'; stream: string; id: string; rev: number };

interface AdxPlugin {
  receivers(): Promise<{ receivers: AdxReceiver[] }>;
  targets(): Promise<{ targets: AdxTarget[] }>;
  connect(options: { target: string; appLabel: string; streams: AdxStream[] }): Promise<AdxTarget>;
  enqueue(options: { ops: AdxOp[] }): Promise<{ queued: number }>;
  describe(options: { stream: AdxStream }): Promise<{ queued: number }>;
  disconnect(options: { target: string }): Promise<AdxTarget>;
  sendNow(options: { target: string }): Promise<AdxTarget>;
}

const Adx = registerPlugin<AdxPlugin>('Adx');

/**
 * Apps known to take drinks, suggested with a store link while none of them
 * is installed. Its debug twin (`<package>.debug`) counts as installed.
 */
export const KNOWN_RECEIVERS: { packageName: string; label: string; descriptionKey: MessageKey }[] = [
  { packageName: 'de.steppicrew.kladde', label: 'Kladde', descriptionKey: 'adx.kladde' },
];

export function storeLink(packageName: string): string {
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(packageName)}`;
}

/**
 * Stream per icon. No volume or strength: the app does not ask for them, and
 * a typical glass sent as a fact would be logged as one. An absent attr tells
 * the receiver "unknown", so it can ask the user instead.
 */
const STREAM_BY_ICON: Record<IconKey, string> = {
  'beer-large': 'drinks.beer',
  'beer-small': 'drinks.beer',
  'wheat-beer': 'drinks.beer',
  wine: 'drinks.wine',
  schnapps: 'drinks.schnapps',
  cocktail: 'drinks.cocktail',
  coffee: 'drinks.coffee',
  water: 'drinks.water',
};

const VOLUME_ML = 'intake.volume_ml';
const ABV_PCT = 'intake.abv_pct';
const CAFFEINE_MG = 'intake.caffeine_mg';

/**
 * The attrs a stream's entries may carry, not values: the receiver asks the
 * user for exactly these when it labels a drink.
 */
const STREAMS: AdxStream[] = [
  { key: 'drinks.beer', name: 'Beer', attrs: [VOLUME_ML, ABV_PCT] },
  { key: 'drinks.wine', name: 'Wine', attrs: [VOLUME_ML, ABV_PCT] },
  { key: 'drinks.schnapps', name: 'Schnapps', attrs: [VOLUME_ML, ABV_PCT] },
  { key: 'drinks.cocktail', name: 'Cocktail', attrs: [VOLUME_ML, ABV_PCT] },
  { key: 'drinks.coffee', name: 'Coffee', attrs: [VOLUME_ML, CAFFEINE_MG] },
  { key: 'drinks.water', name: 'Water', attrs: [VOLUME_ML] },
];

/**
 * The drink's stable key as a `sub`: its id, which neither a language switch
 * nor a rename changes, so one drink never splits into two in the receiver.
 * The name it shows goes in the sub's label.
 */
function subOf(beverage: Beverage): string {
  return beverage.id.slice(0, 64);
}

interface DrinkState {
  beverages: Beverage[];
  tallies: Record<string, Record<string, Tally>>;
  sessionStartedAt: number;
}

/** What changed in the owner's drinks between two states, as ADX ops. */
export function diffOps(prev: DrinkState, next: DrinkState): AdxOp[] {
  const ops: AdxOp[] = [];
  const reset = prev.sessionStartedAt !== next.sessionStartedAt;
  const before = prev.tallies[ME] ?? {};
  const after = next.tallies[ME] ?? {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const was = before[id];
    const is = after[id];
    if (was === is) continue;
    const old = new Map(was ? drinksOf(id, was).map((d) => [d.event.id, d]) : []);
    const now = is ? drinksOf(id, is) : [];

    const beverage = next.beverages.find((b) => b.id === id);
    if (beverage) {
      const stream = STREAM_BY_ICON[beverage.icon];
      const sub = subOf(beverage);
      for (const { at, event } of now) {
        if (old.get(event.id)?.event.rev !== event.rev) {
          ops.push({ op: 'upsert', stream, id: event.id, rev: event.rev, at, sub });
        }
      }
    }
    // Housekeeping sends nothing: a reset archives the round, and removing a
    // drink from the list drops its counts here, but the drinks happened.
    if (reset || !beverage) continue;
    const gone = prev.beverages.find((b) => b.id === id);
    if (!gone) continue;
    const kept = new Set(now.map((d) => d.event.id));
    for (const { event } of old.values()) {
      if (!kept.has(event.id)) {
        ops.push({ op: 'delete', stream: STREAM_BY_ICON[gone.icon], id: event.id, rev: event.rev + 1 });
      }
    }
  }
  return ops;
}

interface DescribeState {
  beverages: Beverage[];
  locale: string | null;
}

/**
 * The proposed streams, each listing the drinks that map to it as subs,
 * labelled in the language the app shows them in.
 */
function streamsFor({ beverages, locale }: DescribeState): AdxStream[] {
  const t = createTranslator(locale ?? resolveLocale(navigator.languages ?? [navigator.language]));
  return STREAMS.map((stream) => {
    const subs = new Map<string, string>();
    for (const b of beverages) {
      if (STREAM_BY_ICON[b.icon] !== stream.key) continue;
      const label = b.nameKey ? t(b.nameKey as MessageKey) : (b.name ?? '');
      subs.set(subOf(b), label.slice(0, 64));
    }
    return { ...stream, subs: [...subs].map(([key, label]) => ({ key, label })) };
  });
}

/**
 * A new drink, a rename, a new icon or another language changes only the
 * subs: those streams are described again and the last approval stays valid.
 * The receiver asks the user about a sub it has not seen yet on its own.
 */
function describeChanged(prev: DescribeState, next: DescribeState): void {
  const before = streamsFor(prev);
  for (const stream of streamsFor(next)) {
    const was = before.find((s) => s.key === stream.key);
    if (JSON.stringify(was?.subs) === JSON.stringify(stream.subs)) continue;
    Adx.describe({ stream }).catch((e: unknown) => console.warn('ADX describe failed', e));
  }
}

/** Follows the store and hands every change of the owner's drinks to the outbox. */
export function startAdx(): void {
  if (!isNativeApp()) return;
  useAppStore.subscribe((next, prev) => {
    const ops = diffOps(prev, next);
    if (ops.length > 0) {
      Adx.enqueue({ ops }).catch((e: unknown) => console.warn('ADX enqueue failed', e));
    }
    if (next.beverages === prev.beverages && next.locale === prev.locale) return;
    describeChanged(prev, next);
  });
}

export function adxReceivers(): Promise<AdxReceiver[]> {
  return Adx.receivers().then((r) => r.receivers);
}

export function adxTargets(): Promise<AdxTarget[]> {
  return Adx.targets().then((r) => r.targets);
}

/** Opens the receiver's approval screen; resolves with its answer. */
export function adxConnect(target: string): Promise<AdxTarget> {
  const streams = streamsFor(useAppStore.getState());
  return Adx.connect({ target, appLabel: "Steppi's Beer Counter", streams });
}

export function adxDisconnect(target: string): Promise<AdxTarget> {
  return Adx.disconnect({ target });
}

export function adxSendNow(target: string): Promise<AdxTarget> {
  return Adx.sendNow({ target });
}
