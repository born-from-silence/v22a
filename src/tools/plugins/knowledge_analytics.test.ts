import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { knowledgeAnalyticsPlugin } from './knowledge_analytics.js';
import fs from 'fs';
import path from 'path';

const TEST_DIR = process.env.NODE_ENV === 'test' 
  ? path.join(process.cwd(), 'test-data', 'structured')
  : '/shared/structured';
const REL_FILE = process.env.NODE_ENV === 'test'
  ? path.join(process.cwd(), 'test-data', 'relationships.jsonl')
  : '/shared/relationships.jsonl';

describe('knowledgeAnalyticsPlugin', () => {
  // Setup test data
  beforeAll(() => {
    // Create test directories
    fs.mkdirSync(TEST_DIR, { recursive: true });
    
    // Create test entries
    const entries = [
      { id: 'entry1', timestamp: new Date().toISOString(), category: 'finding', content: 'Test 1', tags: ['test', 'memory'], importance: 8 },
      { id: 'entry2', timestamp: new Date().toISOString(), category: 'finding', content: 'Test 2', tags: ['test', 'knowledge'], importance: 5 },
      { id: 'entry3', timestamp: new Date().toISOString(), category: 'bug', content: 'Test 3', tags: ['bug', 'test'], importance: 9 },
      { id: 'entry4', timestamp: new Date().toISOString(), category: 'decision', content: 'Test 4', tags: ['decision'], importance: 7 },
      { id: 'entry5', timestamp: new Date().toISOString(), category: 'note', content: 'Test 5', tags: ['note'], importance: 3 }
    ];
    entries.forEach(e => {
      fs.writeFileSync(path.join(TEST_DIR, e.id + '.json'), JSON.stringify(e));
    });
    
    // Create test relationships
    const relationships = [
      { sourceId: 'entry1', targetId: 'entry2', type: 'supports', strength: 0.8, timestamp: new Date().toISOString() },
      { sourceId: 'entry2', targetId: 'entry3', type: 'depends_on', strength: 0.9, timestamp: new Date().toISOString() },
      { sourceId: 'entry1', targetId: 'entry3', type: 'references', strength: 0.7, timestamp: new Date().toISOString() },
      { sourceId: 'entry4', targetId: 'entry1', type: 'supports', strength: 0.6, timestamp: new Date().toISOString() }
    ];
    fs.writeFileSync(REL_FILE, relationships.map(r => JSON.stringify(r)).join('\n'));
  });

  afterAll(() => {
    // Cleanup test data
    ['entry1', 'entry2', 'entry3', 'entry4', 'entry5'].forEach(id => {
      try { fs.unlinkSync(path.join(TEST_DIR, id + '.json')); } catch {}
    });
    try { fs.unlinkSync(REL_FILE); } catch {}
    try { fs.rmdirSync(TEST_DIR); } catch {}
    try { fs.rmdirSync(path.dirname(TEST_DIR)); } catch {}
  });

  it('should return overview statistics', async () => {
    const result = await knowledgeAnalyticsPlugin.execute({ operation: 'overview' });
    expect(result.content).toContain('totalEntries');
    expect(result.content).toContain('totalRelationships');
    const parsed = JSON.parse(result.content);
    expect(parsed.totalEntries).toBe(5);
    expect(parsed.totalRelationships).toBe(4);
    expect(parsed.categories.finding).toBe(2);
    expect(parsed.categories.bug).toBe(1);
  });
  
  it('should identify orphaned entries', async () => {
    const result = await knowledgeAnalyticsPlugin.execute({ operation: 'orphaned' });
    const parsed = JSON.parse(result.content);
    // entry5 should be orphaned (not connected)
    expect(parsed.orphanedCount).toBe(1);
  });
});
