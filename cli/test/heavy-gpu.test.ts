import { describe, expect, test } from 'vitest';
import { gpuOf } from '../src/heavy-gpu.ts';

describe('GPU の使用率の読み（local-91 の B-2）', () => {
  test('ioreg の "Device Utilization %" を読み、いくつもあれば大きい方。無ければ undefined', () => {
    expect(gpuOf('| "PerformanceStatistics" = {"In use system memory"=1,"Device Utilization %"=42,"Renderer Utilization %"=40}')).toBe(42);
    expect(gpuOf('"Device Utilization %"=3\n"Device Utilization %"=17')).toBe(17);
    expect(gpuOf('nothing here')).toBeUndefined();
  });
});
