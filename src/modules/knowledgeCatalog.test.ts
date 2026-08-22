import { describe, expect, it } from 'vitest'
import {
  KNOWLEDGE_REFERENCE_BY_ID,
  KNOWLEDGE_TOPICS,
  KNOWLEDGE_TOPIC_BY_ID,
  KNOWLEDGE_TRACKS,
  searchKnowledgeTopics,
} from './knowledgeCatalog'

describe('AI knowledge catalog', () => {
  it('ships a complete, unique and reference-safe built-in knowledge pack', () => {
    expect(KNOWLEDGE_TRACKS).toHaveLength(34)
    expect(KNOWLEDGE_TOPICS).toHaveLength(170)
    expect(new Set(KNOWLEDGE_TOPICS.map((topic) => topic.id)).size).toBe(KNOWLEDGE_TOPICS.length)
    for (const track of KNOWLEDGE_TRACKS) expect(track.topicIds).toHaveLength(5)
    for (const topic of KNOWLEDGE_TOPICS) {
      expect(topic.concepts).toHaveLength(3)
      expect(topic.summary.length).toBeGreaterThan(20)
      expect(topic.practice.length).toBeGreaterThan(15)
      expect(topic.pitfall.length).toBeGreaterThan(15)
      for (const prerequisite of topic.prerequisites) expect(KNOWLEDGE_TOPIC_BY_ID.has(prerequisite)).toBe(true)
      for (const reference of topic.referenceIds) expect(KNOWLEDGE_REFERENCE_BY_ID.has(reference)).toBe(true)
    }
  })

  it('finds bilingual concepts across titles, aliases and topic content', () => {
    expect(searchKnowledgeTopics('RAG').some((topic) => topic.id === 'rag-architecture')).toBe(true)
    expect(searchKnowledgeTopics('function calling').some((topic) => topic.id === 'tool-contract')).toBe(true)
    expect(searchKnowledgeTopics('注意力').some((topic) => topic.id === 'attention')).toBe(true)
    expect(searchKnowledgeTopics('prompt injection').some((topic) => topic.id === 'prompt-injection')).toBe(true)
    expect(searchKnowledgeTopics('MCP').some((topic) => topic.id === 'mcp-protocol')).toBe(true)
    expect(searchKnowledgeTopics('programmatic tool calling').some((topic) => topic.id === 'programmatic-tool-orchestration')).toBe(true)
    expect(searchKnowledgeTopics('端侧').some((topic) => topic.id === 'small-on-device-models')).toBe(true)
    expect(searchKnowledgeTopics('skill').some((topic) => topic.id === 'skill-anatomy')).toBe(true)
    expect(searchKnowledgeTopics('harness').some((topic) => topic.id === 'harness-anatomy')).toBe(true)
    expect(searchKnowledgeTopics('HyDE').some((topic) => topic.id === 'query-understanding-hyde')).toBe(true)
    expect(searchKnowledgeTopics('KV Cache').some((topic) => topic.id === 'kv-cache-attention-efficiency')).toBe(true)
    expect(searchKnowledgeTopics('function calling').some((topic) => topic.id === 'tool-streaming-strict')).toBe(true)
  })
})
