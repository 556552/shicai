export type RandomByteSource = (size: number) => Uint8Array

export interface ExactWeightedPool {
  total(): bigint
  remove(position: number): void
  pick(nextBytes: RandomByteSource): number
}

export function createExactWeightedPool(weights: readonly number[]): ExactWeightedPool
export function randomBigIntBelow(limit: bigint, nextBytes: RandomByteSource): bigint