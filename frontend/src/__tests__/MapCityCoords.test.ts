/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CITY_COORDS } from '@/components/map/cityCoords';

describe('map city coordinates', () => {
  it('covers every canonical city in the converter taxonomy', () => {
    const cities = Object.keys(JSON.parse(readFileSync(resolve(process.cwd(), '../backend/src/jobs/cityRegistry.json'), 'utf8')));
    expect(cities.length).toBeGreaterThan(50);
    const missing = cities.filter(c => !(c in CITY_COORDS));
    expect(missing).toEqual([]);
  });
});
