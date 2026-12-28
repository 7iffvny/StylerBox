// Her own rules for the stylist, in her words ("no shorts in winter"), and what she took off
// "Your Style So Far" (see styleEdits.ts). One small record, so it lives in localStorage next to trips, goes into backups and syncs like any other record.
import { emitDataChange } from './dataEvents';

const RULES_KEY = 'stylerbox_style_rules_v1';
export const MAX_RULES = 600;

export interface StyleRules {
  id: 'rules';
  text: string;
  /** Entries she removed from her style card, as styleEdits.ts names them. */
  removed?: string[];
  /** ISO date: sync keeps the newest when two devices changed them. */
  updatedAt: string;
}

function isStyleRules(value: unknown): value is StyleRules {
  const r = value as StyleRules | undefined;
  return r?.id === 'rules' && typeof r.text === 'string';
}

/** What sync and backups carry: one record, or none before she has written any. */
export function loadRuleRecords(): StyleRules[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RULES_KEY) || 'null');
    return isStyleRules(parsed) ? [parsed] : [];
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();

/** Runs when the record changes, including when sync pulls it down. */
export function onStyleRulesChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function changed(): void {
  emitDataChange();
  for (const fn of listeners) fn();
}

export function loadStyleRules(): string {
  return loadRuleRecords()[0]?.text ?? '';
}

export function putRuleRecord(record: unknown): void {
  if (!isStyleRules(record)) return;
  localStorage.setItem(RULES_KEY, JSON.stringify({ ...record, text: record.text.slice(0, MAX_RULES) }));
  changed();
}

export function saveStyleRules(text: string): void {
  putRuleRecord({ ...loadRuleRecords()[0], id: 'rules', text: text.trim(), updatedAt: new Date().toISOString() });
}

/** What she removed from her style card, as one string so React can tell when it changed. */
export function removedStyleSnapshot(): string {
  const removed: unknown = loadRuleRecords()[0]?.removed;
  return JSON.stringify(Array.isArray(removed) ? removed.filter((k) => typeof k === 'string') : []);
}

export function saveRemovedStyle(removed: string[]): void {
  putRuleRecord({ id: 'rules', text: loadStyleRules(), removed: [...new Set(removed)], updatedAt: new Date().toISOString() });
}

export function removeStyleRules(): void {
  localStorage.removeItem(RULES_KEY);
  changed();
}
