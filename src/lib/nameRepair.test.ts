import { beforeEach, describe, expect, it } from 'vitest';
import type { WardrobeItem } from '../types';
import { cleanStoredNames } from './nameRepair';

const item = (id: string, name: string) => ({ id, name, updatedAt: '2026-12-19' }) as WardrobeItem;

describe('cleanStoredNames', () => {
  beforeEach(() => localStorage.clear());

  it('cleans notices out of saved names once', async () => {
    const saved: WardrobeItem[] = [];
    const items = [item('a', 'This product is discontinued. AIRism Cotton Oversized T-Shirt | Half-Sleeve'), item('b', 'Cargo Pants')];
    expect(await cleanStoredNames(items, async (i) => void saved.push(i))).toBe(1);
    expect(saved[0].name).toBe('AIRism Cotton Oversized T-Shirt | Half-Sleeve');
    expect(await cleanStoredNames(items, async (i) => void saved.push(i))).toBe(0);
  });
});
