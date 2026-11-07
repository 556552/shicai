export type ClipboardCollectorDevice = { id: string; label: string; platform: string; agentVersion: string; status: 'active' | 'revoked'; lastSeenAt: string }
export type ClipboardCollectorPairing = { pairing: { id: string; expiresAt: string; scope: string }; pairingCode: string }

export type ClipboardHelperRelease = {
  protocolVersion: 1
  version: string
  fileName: string
  byteLength: number
  sha256: string
  serverURL: string
  minimumMacOS: string
  architectures: ('arm64' | 'x86_64')[]
  distribution: 'notarized' | 'development'
}
export type ClipboardHelperReleaseStatus = { available: boolean; release?: ClipboardHelperRelease; reason?: string }