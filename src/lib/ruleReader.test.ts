import { describe, expect, it } from 'vitest';
import { makeItem } from '../test/factories';
import { readRules, unreadRules, type RuleDay } from './ruleReader';

const winter: RuleDay = { band: 'cold', date: '2026-12-28', plan: 'casual', rainy: true };
const summer: RuleDay = { band: 'hot', date: '2026-07-10', plan: 'work', rainy: false };
const shorts = makeItem({ name: 'Cargo Shorts', category: 'bottoms', subcategory: 'Shorts', colors: ['Olive'] });
const jeans = makeItem({ name: 'AE Baggy Jean', category: 'bottoms', subcategory: 'Jeans', colors: ['Black'] });
const cap = makeItem({ name: "Yankees '47 Clean Up", category: 'accessories', subcategory: 'Hat', colors: ['Black'] });
const redTee = makeItem({ name: 'Crew Neck T-Shirt', colors: ['Red'] });
const tank = makeItem({ name: 'Ribbed Tank Top', subcategory: 'Tank Top', colors: ['White'] });
const all = [shorts, jeans, cap, redTee, tank];
const banned = (rule: string, day = winter) => all.filter(readRules(rule, day).bans);

describe('readRules', () => {
  it.each([
    ['No shorts in winter', winter, [shorts]],
    ['No shorts in winter', summer, []],
    ['no hats', winter, [cap]],
    ['Never wear red', winter, [redTee]],
    ["don't wear black jeans", winter, [jeans]],
    ['no shorts or tanks when it rains', winter, [shorts, tank]],
    ['no jeans for work', winter, []],
    ['no jeans for work', summer, [jeans]],
    ['no heels', winter, []],
  ])('%s', (rule, day, out) => {
    expect(banned(rule, day)).toEqual(out);
    expect(unreadRules(rule)).toEqual([]);
  });

  it('keeps two kinds of piece apart, or puts them together', () => {
    const rules = readRules('no tanks with shorts\nfitted tops with baggy pants', winter);
    expect(rules.breaks([tank, shorts])).toBe(true);
    expect(rules.breaks([redTee, shorts])).toBe(false);
    expect(rules.bonus([tank, jeans])).toBeGreaterThan(0);
    expect(rules.bonus([redTee, jeans])).toBe(0);
  });

  it.each(['always wear a hat', 'I always wear a hat', 'a hat with every outfit', 'Always wear a cap on weekends', 'hat every day'])('reads "%s" as a must', (rule) => {
    expect(unreadRules(rule)).toEqual([]);
    const { needs, bans } = readRules(rule, { ...winter, plan: 'weekend' });
    expect(all.filter((i) => needs.length === 1 && needs[0](i))).toEqual([cap]);
    expect(all.some(bans)).toBe(false);
  });

  it('says which lines it cannot follow, and bans nothing for them', () => {
    expect(unreadRules('Look like a cool aunt\nno hats')).toEqual(['Look like a cool aunt']);
    expect(banned('nothing too corporate')).toEqual([]);
  });
});
