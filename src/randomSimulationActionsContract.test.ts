import { describe, expect, it } from 'vitest'
import generationControllerSource from './modules/useAppGenerationDomainController.ts?raw'
import simulationSource from './modules/useRandomSimulation.ts?raw'

describe('random simulation actions contract', () => {
  it('keeps simulation and statistics actions outside the application shell', () => {
    expect(generationControllerSource).toContain('useRandomSimulation({')
    expect(generationControllerSource).not.toContain('async function runRandomSimulation')
    expect(generationControllerSource).not.toContain('function requestClearRandomStats')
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
