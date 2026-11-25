import type { DrinkEvent, Tally } from './types';

/**
 * Lasting ids for counted drinks, as ADX wants them: generated once, stored
 * with the drink and never reused, so a receiver can tell a moved drink from
 * a new one. A change to a drink raises its rev.
 *
 * Drinks counted before ids were stored keep the id that was derived for them
 * then, `<drink>@<ms>` (with `.n` for a second drink at the same millisecond),
 * at rev 1: that is what receivers already hold, so nothing is sent twice.
 */
export function eventsOf(beverageId: string, tally: Tally): DrinkEvent[] {
  if (tally.events?.length === tally.times.length) return tally.events;
  const seen = new Map<number, number>();
  return tally.times.map((at) => {
    const n = seen.get(at) ?? 0;
    seen.set(at, n + 1);
    return { id: n === 0 ? `${beverageId}@${at}` : `${beverageId}@${at}.${n}`, rev: 1 };
  });
}

export function newEvent(): DrinkEvent {
  return { id: crypto.randomUUID(), rev: 1 };
}

/** A tally from drinks in any order, sorted oldest first with their ids. */
export function sortedTally(drinks: { at: number; event: DrinkEvent }[]): Tally {
  const sorted = [...drinks].sort((a, b) => a.at - b.at);
  return { times: sorted.map((d) => d.at), events: sorted.map((d) => d.event) };
}

/** The tally's drinks paired with their ids. */
export function drinksOf(beverageId: string, tally: Tally): { at: number; event: DrinkEvent }[] {
  const events = eventsOf(beverageId, tally);
  return tally.times.map((at, i) => ({ at, event: events[i]! }));
}
