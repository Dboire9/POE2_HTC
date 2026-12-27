// How often the player wants to finish (the share picked under the average cost), and what they typed that they
// have. Shared by both gear tabs. The share is remembered between visits; the money is not: it is
// a question about today's stash, and yesterday's answer would read as today's.
import { useSyncExternalStore } from 'react';
import { PREFS_PREFIX } from './currencyPrefs';

export type FinishShare = '50' | '80' | '90';
export const FINISH_SHARES: readonly FinishShare[] = ['50', '80', '90'];
export const FINISH_SHARE_KEY = `${PREFS_PREFIX}finish-share.v1`;

/** The money box as typed. `over` is the Budget it was typed over: a Budget changed since then wins. */
export interface Purse {
  readonly text: string;
  readonly unit: string;
  readonly over: number | undefined;
}
interface Risk { readonly share: FinishShare; readonly purse: Purse | undefined }

function read(): FinishShare {
  try {
    const raw = localStorage.getItem(FINISH_SHARE_KEY);
    return FINISH_SHARES.find((s) => s === raw) ?? '80';
  } catch {
    return '80'; // storage blocked: the choice lasts as long as the page
  }
}

let current: Risk = { share: read(), purse: undefined };
const listeners = new Set<() => void>();
const get = (): Risk => current;
const change = (next: Risk): void => {
  current = next;
  for (const l of listeners) l();
};

export function setFinishShare(share: FinishShare): void {
  try {
    localStorage.setItem(FINISH_SHARE_KEY, share);
  } catch {
    // Storage full or blocked. The choice still applies for this session.
  }
  change({ ...current, share });
}

export const setPurse = (purse: Purse | undefined): void => change({ ...current, purse });

export const useRisk = (): Risk =>
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, get, get);
