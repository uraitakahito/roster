/** 読むだけの命令の結果: 読めた（値）・読めない（訳）。 */
export type Read<T> = { kind: 'ok', value: T } | { kind: 'unreadable', why: string };

/** container・volume・名を読んだ結果: 在った（値）・無い・読めない（訳）。 */
export type Probe<T> = Read<T> | { kind: 'missing' };
