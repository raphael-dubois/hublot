import { describe, expect, it } from 'vitest';
import type { Agent } from '../../api/types';
import { addToClaudeUrl, isConnected, isOnline, museMessage } from './connections';

const SERVER = 'https://hublot.example.com/mcp';

const agent = (fields: Partial<Agent>): Agent => ({
  id: 'a',
  name: 'Claude',
  host: 'claude.ai',
  can_write: false,
  can_read_profile: false,
  can_propose_searches: false,
  created_at: '2026-12-30T10:00:00Z',
  revoked_at: null,
  visits: [],
  words: 0,
  ...fields,
});

describe('quick connections', () => {
  it("opens Claude's own dialog, already filled in", () => {
    expect(addToClaudeUrl(SERVER)).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Hublot&connectorUrl=https%3A%2F%2Fhublot.example.com%2Fmcp',
    );
  });

  it('gives Muse the address, never a key', () => {
    expect(museMessage(SERVER)).toContain(`${SERVER} `);
    expect(museMessage(SERVER)).not.toContain('hublot_');
  });

  it.each([
    [SERVER, true],
    ['https://192.0.2.10/mcp', true],
    ['http://hublot.example.com/mcp', false],
    ['http://localhost:5173/mcp', false],
    ['https://localhost/mcp', false],
    ['https://127.0.0.1/mcp', false],
    ['https://10.0.0.4/mcp', false],
    ['https://172.20.0.4/mcp', false],
    ['https://192.168.1.12/mcp', false],
    ['https://[::1]/mcp', false],
    ['https://nas.local/mcp', false],
    ['https://nas/mcp', false],
  ])('knows whether an agent can reach %s from the Internet', (url, online) => {
    expect(isOnline(url)).toBe(online);
  });

  it('recognises an agent by its site, not by the name it gives', () => {
    expect(isConnected([agent({})], 'claude')).toBe(true);
    expect(isConnected([agent({ name: 'Tri du soir' })], 'claude')).toBe(true);
    expect(isConnected([agent({ host: 'claude.example.com' })], 'claude')).toBe(false);
    expect(isConnected([agent({ host: 'chatgpt.com' })], 'chatgpt')).toBe(true);
    expect(isConnected([agent({ revoked_at: '2026-12-30T11:00:00Z' })], 'claude')).toBe(false);
    expect(isConnected([agent({ name: 'Muse', host: null })], 'muse')).toBe(true);
    expect(isConnected([agent({ name: 'Muse' })], 'muse')).toBe(false);
  });
});
