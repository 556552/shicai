export type FrontendBuildIdentity = {
  schemaVersion: number
  buildId: string
  revision: string
  sourceFingerprint: string | null
  builtAt: string
}

export function createFrontendBuildIdentity(
  projectRoot: string,
  env?: Record<string, string | undefined>,
): Promise<FrontendBuildIdentity>
