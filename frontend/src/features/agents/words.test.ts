import { describe, expect, it } from 'vitest';
import type { AgentWord } from '../../api/types';
import { authorsText, subjectsOf, wordsByOffer, wordsOnApplication } from './words';

const word = (change: Partial<AgentWord>): AgentWord => ({
  id: 'mot',
  agent_id: 'claude',
  agent_name: 'Claude',
  text: 'Le salaire est écrit.',
  created_at: '2026-12-30T06:02:00Z',
  seen_at: null,
  offer_id: null,
  application_id: null,
  job_title: 'Développeuse backend',
  company: 'Acme',
  ...change,
});

describe('words left by agents', () => {
  const both = [
    word({ id: '1', application_id: 'c1' }),
    word({ id: '2', offer_id: 'o1', agent_id: 'chatgpt', agent_name: 'ChatGPT' }),
    word({ id: '3', offer_id: 'o1' }),
  ];

  it('gathers what several agents say about the same offer', () => {
    expect(
      subjectsOf(both).map(({ id, isOffer, words }) => [id, isOffer, words.map((w) => w.id)]),
    ).toEqual([
      ['c1', false, ['1']],
      ['o1', true, ['2', '3']],
    ]);
    expect([...wordsByOffer(both).keys()]).toEqual(['o1']);
  });

  it('names each agent once', () => {
    expect(authorsText(both)).toBe('Claude et ChatGPT');
    expect(authorsText([both[0]!, both[2]!])).toBe('Claude');
  });

  it('drops what is too old to help on an application', () => {
    const now = Date.parse('2027-01-15T00:00:00Z');
    const old = word({ id: '4', application_id: 'c1', created_at: '2026-12-01T00:00:00Z' });
    expect(wordsOnApplication([...both, old], 'c1', now)).toEqual([both[0]]);
    expect(wordsOnApplication(both, 'c2', now)).toEqual([]);
  });
});
