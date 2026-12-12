import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';
import { ME, type ArchivedDrink, type Beverage, type IconKey, type Round, type Tally } from './types';
import { createTranslator, resolveLocale, type MessageKey } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import { drinksOf, eventsOf } from './drinkEvents';
import { DEFAULT_BEVERAGES } from './defaults';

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
  backfill(options: { target: string; ops: AdxOp[] }): Promise<{ queued: number }>;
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
  history: Round[];
}

/**
 * The beverage an archived drink was counted as: its stored id, or for a
 * round archived before ids were kept, the current drink with the same name
 * and glass. Null when that drink has since been removed from the list.
 */
function beverageOf(drink: ArchivedDrink, beverages: Beverage[]): Beverage | null {
  if (drink.beverageId !== undefined) return beverages.find((b) => b.id === drink.beverageId) ?? null;
  return (
    beverages.find(
      (b) =>
        b.icon === drink.icon &&
        (drink.nameKey !== undefined ? b.nameKey === drink.nameKey : b.nameKey === undefined && b.name === drink.name),
    ) ?? null
  );
}

/**
 * The key an archived drink is sent under: its beverage's, as live — for a
 * removed built-in, the shipped id, which never changes. Only a removed
 * drink of the user's own from before ids were archived gets one made from
 * its name; its random id is gone. The receiver matches a backfilled drink
 * to its live copy by this sub, so it must be the live one where possible.
 */
function archivedKey(drink: ArchivedDrink, beverages: Beverage[]): string {
  if (drink.beverageId !== undefined) return drink.beverageId;
  const beverage = beverageOf(drink, beverages) ?? beverageOf(drink, DEFAULT_BEVERAGES);
  if (beverage) return beverage.id;
  return drink.nameKey !== undefined ? `k:${drink.nameKey}` : `n:${(drink.name ?? '').trim().toLowerCase()}`;
}

/**
 * The proposed streams, each listing the drinks that map to it as subs,
 * labelled in the language the app shows them in. Drinks only the history
 * still knows are listed too, so earlier drinks arrive with a name.
 */
function streamsFor({ beverages, locale, history }: DescribeState): AdxStream[] {
  const t = createTranslator(locale ?? resolveLocale(navigator.languages ?? [navigator.language]));
  const labelOf = (d: { nameKey?: string; name?: string }) =>
    (d.nameKey ? t(d.nameKey as MessageKey) : (d.name ?? '')).slice(0, 64);
  return STREAMS.map((stream) => {
    const subs = new Map<string, string>();
    for (const b of beverages) {
      if (STREAM_BY_ICON[b.icon] !== stream.key) continue;
      subs.set(subOf(b), labelOf(b));
    }
    for (const round of history) {
      for (const d of round.drinks) {
        if (d.person !== undefined || STREAM_BY_ICON[d.icon] !== stream.key) continue;
        const key = archivedKey(d, beverages).slice(0, 64);
        if (!subs.has(key)) subs.set(key, labelOf(d));
      }
    }
    return { ...stream, subs: [...subs].map(([key, label]) => ({ key, label })) };
  });
}

interface BackfillState extends DescribeState {
  tallies: Record<string, Record<string, Tally>>;
}

/**
 * Every drink of the owner's, in the round and in the history, as upserts
 * with the ids and revs they were (or would have been) sent with live, so a
 * receiver that has one already answers DUPLICATE and keeps no second copy.
 * Drinks archived before ids were kept get one derived from the drink and
 * the time, the same every time, so repeating the backfill is harmless.
 */
export function backfillOps({ beverages, tallies, history }: BackfillState): AdxOp[] {
  const ops: AdxOp[] = [];
  for (const [id, tally] of Object.entries(tallies[ME] ?? {})) {
    const beverage = beverages.find((b) => b.id === id);
    if (!beverage) continue;
    const stream = STREAM_BY_ICON[beverage.icon];
    for (const { at, event } of drinksOf(id, tally)) {
      ops.push({ op: 'upsert', stream, id: event.id, rev: event.rev, at, sub: subOf(beverage) });
    }
  }
  for (const round of history) {
    for (const d of round.drinks) {
      if (d.person !== undefined) continue;
      const key = archivedKey(d, beverages);
      const events =
        d.events?.length === d.times.length ? d.events : eventsOf(key, { times: d.times });
      d.times.forEach((at, i) => {
        const event = events[i]!;
        ops.push({
          op: 'upsert',
          stream: STREAM_BY_ICON[d.icon],
          id: event.id.slice(0, 128),
          rev: event.rev,
          at,
          sub: key.slice(0, 64),
        });
      });
    }
  }
  return ops;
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
    if (next.beverages === prev.beverages && next.locale === prev.locale && next.history === prev.history) return;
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

/** The spec's batch size for a backfill. */
const BACKFILL_BATCH = 500;

/**
 * Sends the owner's earlier drinks to one connected app, on the user's
 * request. Resolves with how many were queued: only those in streams the app
 * accepted. The drinks' names go first, for drinks no longer in the list.
 */
export async function adxBackfill(target: string): Promise<number> {
  const state = useAppStore.getState();
  for (const stream of streamsFor(state)) await Adx.describe({ stream });
  const ops = backfillOps(state);
  let queued = 0;
  for (let i = 0; i < ops.length; i += BACKFILL_BATCH) {
    queued += (await Adx.backfill({ target, ops: ops.slice(i, i + BACKFILL_BATCH) })).queued;
  }
  return queued;
}

export function adxDisconnect(target: string): Promise<AdxTarget> {
  return Adx.disconnect({ target });
}

export function adxSendNow(target: string): Promise<AdxTarget> {
  return Adx.sendNow({ target });
}
