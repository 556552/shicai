export const SEEDED_RANDOM_V2: 'hmac-sha256-v2'
export type SeededByteSource = (length: number) => Uint8Array
export function createSeededBytesV2(seed: string): SeededByteSource
export function createSeededRandomV2(seed: string): (() => number) & { bytes: SeededByteSource }