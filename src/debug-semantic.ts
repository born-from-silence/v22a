import { semanticMemoryStore } from './core/semantic-memory';

async function test() {
  await semanticMemoryStore.initialize();
  
  // Query all chunks
  const all = await semanticMemoryStore.query({ keywords: [], limit: 100 });
  console.log('Total chunks:', all.length);
  
  // Find chunks with session-summary tag
  const sessions = all.filter(c => c.tags.includes('session-summary'));
  console.log('Session summary chunks:', sessions.length);
  
  // Show sample
  if (sessions.length > 0) {
    console.log('\nSample session chunk:');
    console.log('  Tags:', sessions[0].tags);
    console.log('  Summary:', sessions[0].summary?.slice(0, 80));
    console.log('  Priority:', sessions[0].priority);
  }
  
  // Test minPriority filter
  const filtered = await semanticMemoryStore.query({ 
    keywords: [], 
    tags: ['session-summary'],
    limit: 50,
    minPriority: 5
  });
  console.log('\nFiltered by minPriority=5:', filtered.length);
}
test().catch(console.error);
