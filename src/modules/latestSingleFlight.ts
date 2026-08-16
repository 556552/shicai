export type LatestSingleFlightTask<T> = (signal: AbortSignal) => Promise<T>

/** 合并并发读取，并阻止已取消批次的迟到响应覆盖新状态。 */
export function createLatestSingleFlight<T>() {
  let generation = 0
  let active: {
    controller: AbortController
    generation: number
    promise: Promise<boolean>
  } | null = null

  const cancel = () => {
    generation += 1
    active?.controller.abort()
    active = null
  }

  const run = (task: LatestSingleFlightTask<T>, apply: (value: T) => void) => {
    if (active) return active.promise

    const controller = new AbortController()
    const requestGeneration = ++generation
    const flight = {
      controller,
      generation: requestGeneration,
      promise: Promise.resolve(false),
    }
    flight.promise = Promise.resolve()
      .then(() => task(controller.signal))
      .then((value) => {
        if (controller.signal.aborted || requestGeneration !== generation) return false
        apply(value)
        return true
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || requestGeneration !== generation) return false
        throw error
      })
      .finally(() => {
        if (active === flight) active = null
      })
    active = flight
    return flight.promise
  }

  return { cancel, run }
}
