import type { DayStat, LiveState, RingHeartbeat } from '../../types';
import { unpackMinutes } from './availability';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const status = (value: unknown) => value === 0 || value === 1 || value === 2 || value === 4;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function parseLiveState(json: string): LiveState {
  const state: unknown = JSON.parse(json);
  if (!object(state)) throw new Error('invalid live state object');
  for (const entry of Object.values(state)) {
    if (!object(entry) || !status(entry.st) || !finite(entry.ts) || entry.ts < 0) throw new Error('invalid live state entry');
    if (entry.recent_checks !== undefined && (!Array.isArray(entry.recent_checks) || entry.recent_checks.some(time => !finite(time) || time < 0))) throw new Error('invalid live state checks');
    if (entry.recent_observation !== undefined && !validHeartbeat(entry.recent_observation)) throw new Error('invalid live state observation');
    if (entry.availability !== undefined) {
      const availability = entry.availability;
      if (!object(availability) || !Number.isInteger(availability.endMinute) || !finite(availability.endMinute) || typeof availability.minutes !== 'string') throw new Error('invalid live state availability');
      unpackMinutes(availability.minutes);
      if (availability.daily !== null && (!Array.isArray(availability.daily) || availability.daily.length !== 4 ||
          typeof availability.daily[0] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(availability.daily[0]) ||
          !availability.daily.slice(1).every(value => finite(value) && value >= 0) ||
          (availability.daily[2] as number) + (availability.daily[3] as number) > (availability.daily[1] as number))) {
        throw new Error('invalid live state daily availability');
      }
    }
  }
  return state as LiveState;
}

function validHeartbeat(value: unknown): value is Record<string, unknown> {
  return object(value) && finite(value.t) && value.t >= 0 && status(value.up) &&
    (value.ms === null || finite(value.ms) && value.ms >= 0);
}

function parseStoredArray<T>(json: string, valid: (entry: Record<string, unknown>) => boolean): T[] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value) || value.some(entry => !object(entry) || !valid(entry))) throw new Error('invalid stored history array');
  return value as T[];
}

export const parseDayStats = (json: string): DayStat[] => parseStoredArray(json, entry =>
  typeof entry.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.d) &&
  [entry.t, entry.u, entry.w].every(value => finite(value) && value >= 0) &&
  (entry.u as number) + (entry.w as number) <= (entry.t as number) &&
  (entry.avg === null || finite(entry.avg) && entry.avg >= 0));

export const parseHeartbeatRing = (json: string): RingHeartbeat[] => parseStoredArray(json, entry =>
  validHeartbeat(entry));
