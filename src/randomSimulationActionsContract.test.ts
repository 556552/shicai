import { describe, expect, it } from 'vitest'
import appSource from './App.tsx?raw'
import simulationSource from './modules/useRandomSimulation.ts?raw'

describe('random simulation actions contract', () => {
  it('keeps simulation and statistics actions outside the application shell', () => {
    expect(appSource).toContain('useRandomSimulation({')
    expect(appSource).not.toContain('async function runRandomSimulation')
    expect(appSource).not.toContain('function requestClearRandomStats')
  })

  it('keeps simulations bounded and yields between batches', () => {
    const boundIndex = simulationSource.indexOf('Math.min(requestedIterations, RANDOM_SIMULATION_MAX_ITERATIONS)')
    const loopIndex = simulationSource.indexOf('for (let index = 0; index < effectiveIterations; index += 1)')
    const yieldIndex = simulationSource.indexOf('await yieldToMainThread()', loopIndex)

    expect(boundIndex).toBeGreaterThan(-1)
    expect(loopIndex).toBeGreaterThan(boundIndex)
    expect(yieldIndex).toBeGreaterThan(loopIndex)
  })

  it('keeps destructive statistics clearing behind confirmation', () => {
    const confirmIndex = simulationSource.indexOf('void requestConfirm({')
    const clearIndex = simulationSource.indexOf('await backend.clearRandomStats(', confirmIndex)
    expect(confirmIndex).toBeGreaterThan(-1)
    expect(clearIndex).toBeGreaterThan(confirmIndex)
  })
})
