import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocalAutomationPanel } from './localAutomationPanel'
import { createLocalAutomationPlanDraft } from './localAutomationTypes'

describe('local automation panel', () => {
  it('keeps Apple Music work in an approval-first preview flow', () => {
    const markup = renderToStaticMarkup(
      <LocalAutomationPanel
        busy={false}
        devices={[{
          id: 'device:macbook',
          label: 'MacBook Pro',
          platform: 'macos',
          status: 'active',
          capabilities: ['apple_music_catalog', 'apple_music_playlist'],
          lastSeenAt: '2026-08-18T12:00:00.000Z',
          pairedAt: '2026-08-18T11:50:00.000Z',
          agentVersion: 'connector/1.0',
          revokedAt: null,
        }]}
        draft={{
          ...createLocalAutomationPlanDraft(1, 'device:macbook'),
          songText: 'Daft Punk - Get Lucky',
        }}
        plans={[{
          id: 7,
          recipeId: 1,
          deviceId: 'device:macbook',
          recipe: {
            id: 1,
            name: 'Apple Music 播放列表',
            recipeType: 'apple_music_playlist',
            definition: {
              matchStrategy: 'best_match',
              maxTracks: 100,
              storefront: '',
              targetMode: 'managed_playlist',
              playlistMode: 'create_or_update',
              startPlayback: false,
            },
          },
          status: 'draft',
          statusMessage: '',
          createdAt: '2026-08-18T12:00:00.000Z',
          dryRun: true,
          input: {
            tracks: [{ artist: 'Daft Punk', title: 'Get Lucky' }],
            target: {
              targetMode: 'managed_playlist',
              playlistName: '',
            },
          },
          previewSummary: {
            total: 1,
            resolved: 0,
            unresolved: 1,
            ambiguous: 0,
          },
          preview: [{
            sourceIndex: 0,
            artist: 'Daft Punk',
            title: 'Get Lucky',
            album: '',
            isrc: '',
            catalogId: 'catalog:1',
            status: 'unresolved',
            candidates: [],
            manualReviewConfirmed: false,
            message: '等待本机 Music 资料库确认',
          }],
          action: 'apple_music.playlist.upsert_tracks',
          actionPayload: {},
          expiresAt: '2026-08-19T12:00:00.000Z',
          createdBy: '测试用户',
          approvedBy: '',
          approvedAt: null,
          cancelledAt: null,
          updatedAt: '2026-08-18T12:00:00.000Z',
        }]}
        recipes={[{
          id: 1,
          name: 'Apple Music 队列',
          recipeType: 'apple_music_playlist',
          definition: {
            matchStrategy: 'best_match',
            maxTracks: 100,
            storefront: '',
            targetMode: 'managed_playlist',
            playlistMode: 'create_or_update',
            startPlayback: false,
          },
          enabled: true,
          revision: 1,
          createdAt: '2026-08-18T11:00:00.000Z',
          updatedAt: '2026-08-18T11:00:00.000Z',
        }]}
        runs={[]}
        statusOk
        onApprovePlan={vi.fn()}
        onCancelRun={vi.fn()}
        onCopyText={vi.fn()}
        onCreatePairing={vi.fn()}
        onCreatePlan={vi.fn()}
        onCreateRecipe={vi.fn()}
        onDeleteRecipe={vi.fn()}
        onDraftChange={vi.fn()}
        onRefresh={vi.fn()}
        onRevokeDevice={vi.fn()}
        onUpdateRecipe={vi.fn()}
      />,
    )

    expect(markup).toContain('脚本中心')
    expect(markup).toContain('生成待批准计划')
    expect(markup).toContain('批准执行')
    expect(markup).toContain('蓍蔡受管播放列表')
    expect(markup).toContain('等待本机 Music 资料库确认')
    expect(markup).toContain('Daft Punk')
  })
})
