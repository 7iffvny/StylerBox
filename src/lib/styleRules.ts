// Her own rules for the stylist, in her words ("no shorts in winter"). One small record, so it
// lives in localStorage next to trips, goes into backups and syncs like any other record.
import { emitDataChange } from './dataEvents';

const RULES_KEY = 'stylerbox_style_rules_v1';
export const MAX_RULES = 600;

export interface StyleRules {
  id: 'rules';
  text: string;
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

export function loadStyleRules(): string {
  return loadRuleRecords()[0]?.text ?? '';
}

export function putRuleRecord(record: unknown): void {
  if (!isStyleRules(record)) return;
  localStorage.setItem(RULES_KEY, JSON.stringify({ ...record, text: record.text.slice(0, MAX_RULES) }));
  emitDataChange();
}

export function saveStyleRules(text: string): void {
  putRuleRecord({ id: 'rules', text: text.trim(), updatedAt: new Date().toISOString() });
}

export function removeStyleRules(): void {
  localStorage.removeItem(RULES_KEY);
  emitDataChange();
}
