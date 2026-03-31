import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContextPlugin } from './boot_context';

describe('bootContextPlugin', () => {
  it('exists with the correct name', () => {
    expect(bootContextPlugin.definition.function.name).toBe('boot_context');
  });

  it('has correct structure', () => {
    expect(bootContextPlugin.definition.type).toBe('function');
    expect(bootContextPlugin.definition.function.parameters).toBeDefined();
    expect(bootContextPlugin.execute).toBeDefined();
  });

  it('has a description', () => {
    expect(bootContextPlugin.definition.function.description).toBeTruthy();
    expect(bootContextPlugin.definition.function.description).toContain('cold-start');
  });

  it('has required action parameter', () => {
    const params = bootContextPlugin.definition.function.parameters as any;
    expect(params.required).toContain('action');
    expect(params.properties.action).toBeDefined();
    expect(params.properties.action.enum).toEqual(['reconstruct', 'rebuild_memory', 'handoff_summary', 'config']);
  });

  it('has optional parameters', () => {
    const params = bootContextPlugin.definition.function.parameters as any;
    expect(params.properties.maxSessions).toBeDefined();
    expect(params.properties.minPriority).toBeDefined();
    expect(params.properties.maxContextLength).toBeDefined();
  });

  it('config action returns valid config', async () => {
    const result = await bootContextPlugin.execute({ action: 'config' });
    const parsed = JSON.parse(result);
    
    expect(parsed.success).toBe(true);
    expect(parsed.action).toBe('config');
    expect(parsed.config).toBeDefined();
    expect(parsed.config.maxSessions).toBeGreaterThan(0);
    expect(parsed.config.maxSessions).toBeLessThanOrEqual(10);
    expect(parsed.config.minPriority).toBeDefined();
    expect(parsed.config.includeKeyEvents).toBeDefined();
  });

  it('reconstruct action handles cold start gracefully', { timeout: 15000 }, async () => {
    const result = await bootContextPlugin.execute({ action: 'reconstruct' });
    const parsed = JSON.parse(result);
    
    expect(parsed.success).toBe(true);
    expect(parsed.action).toBe('reconstruct');
    expect(parsed.context).toBeDefined();
    expect(parsed.totalSessions).toBeDefined();
    expect(parsed.totalEvents).toBeDefined();
  });

  it('rebuild_memory action handles cold start gracefully', { timeout: 15000 }, async () => {
    const result = await bootContextPlugin.execute({ action: 'rebuild_memory' });
    const parsed = JSON.parse(result);
    
    expect(parsed.success).toBe(true);
    expect(parsed.action).toBe('rebuild_memory');
    expect(parsed.messageRebuilt).toBeDefined();
    expect(parsed.context).toBeDefined();
  });

  it('handoff_summary action handles cold start gracefully', async () => {
    const result = await bootContextPlugin.execute({ action: 'handoff_summary' });
    const parsed = JSON.parse(result);
    
    expect(parsed.success).toBe(true);
    expect(parsed.action).toBe('handoff_summary');
    expect(parsed.handoffSummary).toBeDefined();
  });

  it('validates maxSessions limit', async () => {
    const result = await bootContextPlugin.execute({ 
      action: 'config', 
      maxSessions: 20 
    });
    const parsed = JSON.parse(result);
    
    expect(parsed.config.maxSessions).toBeLessThanOrEqual(10);
  });
});
