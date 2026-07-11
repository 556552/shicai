import { describe, expect, it } from 'vitest'
import caddyfile from '../Caddyfile?raw'
import composeFile from '../docker-compose.yml?raw'

describe('cloud deployment contract', () => {
  it('keeps the Caddy site address versioned and injected by Compose', () => {
    expect(caddyfile).toContain('{$SITE_ADDRESS} {')
    expect(composeFile).toContain('SITE_ADDRESS: "${SITE_ADDRESS:-:80}"')
  })
})
