/**
 * Lecture du flux de réponse de Hublot : découpage des événements SSE et
 * envoi d'une question au backend simulé.
 */
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { server } from '../mocks/node';
import { loginAsDemo } from '../test/utils';
import { parseSseChunk, sendAssistantMessage } from './assistant';
import { api, ApiError } from './client';
import type { AssistantConversationDetail } from './types';

describe('parseSseChunk', () => {
  it('reads named events and keeps the unfinished end for later', () => {
    const { events, rest } = parseSseChunk(
      'event: delta\ndata: {"text":"Bon"}\n\n: keep-alive\n\nevent: delta\ndata: {"te',
    );
    expect(events).toEqual([{ event: 'delta', data: '{"text":"Bon"}' }]);
    expect(rest).toBe('event: delta\ndata: {"te');
  });

  it('accepts CRLF line ends and joins data lines', () => {
    const { events } = parseSseChunk('event: done\r\ndata: a\r\ndata: b\r\n\r\n');
    expect(events).toEqual([{ event: 'done', data: 'a\nb' }]);
  });

  it('names an event without a name "message"', () => {
    expect(parseSseChunk('data:x\n\n').events).toEqual([{ event: 'message', data: 'x' }]);
  });
});

describe('sendAssistantMessage', () => {
  beforeEach(async () => {
    await loginAsDemo();
  });

  it('streams the answer piece by piece and keeps both messages on the account', async () => {
    const pieces: string[] = [];
    let conversationId = '';
    const answer = await sendAssistantMessage(
      { text: 'Par quoi commencer ?', page: { kind: 'dashboard' } },
      {
        onStart: (conversation, message) => {
          conversationId = conversation.id;
          expect(conversation.title).toBe('Par quoi commencer ?');
          expect(message.role).toBe('user');
        },
        onDelta: (text) => pieces.push(text),
      },
    );

    expect(pieces.length).toBeGreaterThan(5);
    expect(pieces.join('')).toBe(answer.content);
    expect(answer.content).toMatch(/^Bonjour Alex\. Commencez par les relances dues/);

    const saved = await api.get<AssistantConversationDetail>(
      `/assistant/conversations/${conversationId}`,
    );
    expect(saved.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('turns an error event into an ApiError', async () => {
    server.use(
      http.post(
        '/api/assistant/messages',
        () =>
          new HttpResponse(
            'event: start\ndata: {"conversation":{"id":"c","title":"t","created_at":"","updated_at":""},"message":{}}\n\n' +
              'event: error\ndata: {"error":{"code":"AI_PROVIDER_ERROR","message":"Gemini ne répond pas."}}\n\n',
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    const failure = sendAssistantMessage({ text: 'Bonjour', page: { kind: 'other' } });
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({
      code: 'AI_PROVIDER_ERROR',
      message: 'Gemini ne répond pas.',
    });
  });

  it('reports a stream that ends without an answer', async () => {
    server.use(
      http.post(
        '/api/assistant/messages',
        () =>
          new HttpResponse('event: delta\ndata: {"text":"Bon"}\n\n', {
            headers: { 'Content-Type': 'text/event-stream' },
          }),
      ),
    );
    await expect(
      sendAssistantMessage({ text: 'Bonjour', page: { kind: 'other' } }),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });

  it('keeps the usual JSON error before the stream starts', async () => {
    await expect(
      sendAssistantMessage({ text: '   ', page: { kind: 'other' } }),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });
});
