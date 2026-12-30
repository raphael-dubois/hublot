/**
 * Le mouvement de Hublot : orbe de la conversation, mots qui arrivent avec
 * une petite aube au bout, accueil animé une fois par ouverture,
 * signal « réponse prête » sur l'orbe repliée.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { AssistantMessage } from '../../api/types';
import { AnswerText } from './AnswerText';
import { AssistantView } from './AssistantView';
import { LiveMark } from './LiveMark';
import { launcherLabel } from './motionOptions';
import type { AssistantChat, ChatPhase } from './useAssistantChat';
import type { AssistantMode } from './useAssistantDock';

function message(role: AssistantMessage['role'], content: string): AssistantMessage {
  return { id: content, conversation_id: 'c', role, content, page: null, created_at: '' };
}

function chatIn(phase: ChatPhase, messages: AssistantMessage[] = []): AssistantChat {
  const orbState = phase;
  return {
    conversationId: messages.length ? 'c' : null,
    conversation: null,
    loading: false,
    messages,
    pending: null,
    phase,
    busy: phase === 'thinking' || phase === 'speaking',
    error: null,
    orbState,
    getLevel: () => 0,
    send: vi.fn(() => Promise.resolve()),
    retry: vi.fn(),
    dismissError: vi.fn(),
    open: vi.fn(),
  };
}

function Harness({ initial, phase }: { initial: AssistantMode; phase: ChatPhase }) {
  const [mode, setMode] = useState<AssistantMode>(initial);
  return (
    <MemoryRouter>
      <AssistantView
        mode={mode}
        compact={false}
        chat={chatIn(
          phase,
          phase === 'done' ? [message('user', 'Q'), message('assistant', 'R')] : [],
        )}
        page={{ ref: { kind: 'dashboard' }, label: "Aujourd'hui" }}
        needsKey={false}
        firstName="Alex"
        renderHistory={() => null}
        onOpen={() => setMode(initial === 'docked' ? 'docked' : 'floating')}
        onClose={() => setMode('launcher')}
        titleId="t"
      />
    </MemoryRouter>
  );
}

describe('the motion of Hublot', () => {
  it('names the folded orb after what Hublot is doing', () => {
    expect(launcherLabel(false, false)).toBe("Ouvrir Hublot AI, l'assistant");
    expect(launcherLabel(true, false)).toBe('Ouvrir Hublot AI, qui répond');
    expect(launcherLabel(false, true)).toBe('Ouvrir Hublot AI, sa réponse est prête');
  });

  it('signals an answer that arrived while the window was closed, until it opens', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness initial="launcher" phase="thinking" />);
    expect(
      screen.getByRole('button', { name: 'Ouvrir Hublot AI, qui répond' }),
    ).toBeInTheDocument();
    rerender(<Harness initial="launcher" phase="done" />);
    const orb = screen.getByRole('button', { name: 'Ouvrir Hublot AI, sa réponse est prête' });
    expect(orb).toHaveAttribute('data-ready', 'light');

    await user.click(orb);
    await user.click(screen.getByRole('button', { name: 'Fermer Hublot AI' }));
    expect(screen.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" })).toHaveFocus();
  });

  it('animates the welcome once the person opens Hublot, not on page load', async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness initial="docked" phase="idle" />);
    expect(container.querySelector('[data-welcome]')).not.toHaveAttribute('data-animate');

    await user.click(screen.getByRole('button', { name: 'Replier Hublot AI' }));
    await user.click(screen.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }));
    expect(container.querySelector('[data-welcome]')).toHaveAttribute('data-animate');
    expect(screen.getByRole('textbox', { name: 'Écrire à Hublot AI' })).toHaveFocus();
  });

  it('thinks out loud next to the conversation orb', () => {
    const { rerender, container } = render(<LiveMark state="thinking" />);
    expect(screen.getByText('Hublot AI réfléchit…')).toBeInTheDocument();
    rerender(<LiveMark state="thinking" label="pill" />);
    expect(screen.getByText('Hublot AI réfléchit')).toBeInTheDocument();
    rerender(<LiveMark state="thinking" label="writing" />);
    expect(container.querySelector('svg[data-glyph="writing"]')).not.toBeNull();
    rerender(<LiveMark state="done" />);
    expect(screen.queryByText(/Hublot AI réfléchit/)).toBeNull();
  });

  it('writes the answer word by word with a small dawn at its end, then settles', () => {
    const { container, rerender } = render(
      <AnswerText text={'Relancez - vite.\n\n- Atelier Nord'} streaming />,
    );
    expect(container.querySelectorAll('span[class*="word"]').length).toBeGreaterThan(2);
    expect(container.querySelector('li svg[data-state="speaking"]')).not.toBeNull();
    rerender(<AnswerText text={'Relancez - vite.\n\n- Atelier Nord'} />);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelectorAll('span[class*="word"]')).toHaveLength(0);
  });
});
