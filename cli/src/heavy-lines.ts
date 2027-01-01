// resource-scheduler の判じる操作に添える、線の値の組（AI-130 の段 9b）。
// 正は roster の定数。サービスは受けた組を覚え、覚えた組と違う組を添えた呼びを 409（LinesMismatch）で断る。
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { HAND_LIMIT, LIGHT_LOAD, LIGHT_MAX, LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, LOAD_LIMIT, MAX_AHEAD_HOURS, MAX_MINUTES, MAX_RUNS, PAIR_RUN_MINUTES, PER30_MINUTES, RUNNING_MAX_MINUTES, SHORT_COUNT, SHORT_LOAD, SHORT_SECONDS, SHORT_WINDOW_MINUTES } from './heavy.ts';
import { BLENDER_RUN_SECONDS } from './heavy-blender.ts';

/** 今の定数から、線の値の組を作る。 */
export const schedulerLines = (): ResourceScheduler.Lines => ({
  maxMinutes: MAX_MINUTES,
  maxAheadHours: MAX_AHEAD_HOURS,
  loadLimit: LOAD_LIMIT,
  shortSeconds: SHORT_SECONDS,
  shortWindowMinutes: SHORT_WINDOW_MINUTES,
  shortCount: SHORT_COUNT,
  shortLoad: SHORT_LOAD,
  handLimit: HAND_LIMIT,
  runningMaxMinutes: RUNNING_MAX_MINUTES,
  lightMax: LIGHT_MAX,
  lightLoad: LIGHT_LOAD,
  lightStopLoad: LIGHT_STOP_LOAD,
  lightRunSeconds: LIGHT_RUN_SECONDS,
  maxRuns: MAX_RUNS,
  per30Minutes: PER30_MINUTES,
  blenderRunSeconds: BLENDER_RUN_SECONDS,
  pairRunMinutes: PAIR_RUN_MINUTES,
});
