// Which of the three answers is on screen — the best plan, the fixed step lists, or every situation —
// remembered between visits and shared by both gear tabs. The three weigh the same (the maintainer's call,
// 2026-12-23), so a player who reads step lists finds them open next time; a newcomer starts on the plan.
import { useSyncExternalStore } from 'react';
import { PREFS_PREFIX } from './currencyPrefs';

export type AnswerView = 'plan' | 'lists' | 'situations';
const VIEWS: readonly string[] = ['plan', 'lists', 'situations'];
export const ANSWER_VIEW_KEY = `${PREFS_PREFIX}answer-view.v1`;

function read(): AnswerView {
  try {
    const raw = localStorage.getItem(ANSWER_VIEW_KEY);
    return raw !== null && VIEWS.includes(raw) ? raw as AnswerView : 'plan';
  } catch {
    return 'plan'; // storage blocked: the choice lasts as long as the page
  }
}

let current = read();
const listeners = new Set<() => void>();
const get = (): AnswerView => current;

export function setAnswerView(next: AnswerView): void {
  current = next;
  try {
    localStorage.setItem(ANSWER_VIEW_KEY, next);
  } catch {
    // Storage full or blocked. The choice still applies for this session.
  }
  for (const l of listeners) l();
}

/** The view last picked, re-rendering when any card changes it. */
export function useAnswerView(): AnswerView {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, get, get);
}
