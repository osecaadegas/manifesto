/**
 * Component tests for the guarantees the interface itself must uphold:
 * explainability, accessibility, and never letting a user record a decision
 * that the database would (rightly) refuse.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Badge, Button, ConfirmDialog, ExplanationPanel, Modal, ProgressBar } from '@manifesto/ui';
import { I18nProvider } from '../i18n';
import { TierBadge } from './TierBadge';
import { ConfidenceBadge } from './ConfidenceBadge';
import { ConfidenceBreakdownPanel } from './ConfidenceBreakdownPanel';

const wrap = (ui: ReactNode): ReactNode => <I18nProvider defaultLocale="pt">{ui}</I18nProvider>;

describe('explanation panel', () => {
  it('shows the arithmetic behind a score, not just the result', () => {
    render(
      <ExplanationPanel
        title="Índice de Fiabilidade"
        formula="índice = soma(fator × peso)"
        total={0.82}
        totalLabel="Índice"
        rows={[
          { factor: 'quality', label: 'Qualidade', value: 0.9, weight: 0.3, contribution: 0.27 },
          { factor: 'punctuality', label: 'Pontualidade', value: 0.8, weight: 0.15, contribution: 0.12 },
        ]}
        notConsidered={['Idade, género ou nacionalidade']}
        footnote="Não é um juízo definitivo."
      />,
    );

    expect(screen.getByText('índice = soma(fator × peso)')).toBeInTheDocument();
    // Each factor shows value × weight = contribution.
    expect(screen.getByText(/0\.90 × 30% =/)).toBeInTheDocument();
    expect(screen.getByText('0.270')).toBeInTheDocument();
    expect(screen.getByText('0.820')).toBeInTheDocument();
    // Excluded factors are stated explicitly.
    expect(screen.getByText(/Idade, género ou nacionalidade/)).toBeInTheDocument();
    expect(screen.getByText('Não é um juízo definitivo.')).toBeInTheDocument();
  });
});

describe('confidence badge', () => {
  it('never presents confidence as certainty', () => {
    render(wrap(<ConfidenceBadge level="verified" withDisclaimer />));
    expect(screen.getByText('Verificada')).toBeInTheDocument();
    expect(screen.getByText(/não é uma certeza absoluta/i)).toBeInTheDocument();
  });

  it('labels insufficient evidence plainly', () => {
    render(wrap(<ConfidenceBadge level="insufficient_evidence" />));
    expect(screen.getByText('Evidência insuficiente')).toBeInTheDocument();
  });
});

describe('confidence breakdown', () => {
  it('explains which factors produced the level, and flags conflicts', () => {
    render(
      wrap(
        <ConfidenceBreakdownPanel
          level="low_confidence"
          breakdown={{
            independent_sources: 1,
            distinct_sources: 2,
            completeness: 0.5,
            provided_evidence_kinds: 1,
            required_evidence_count: 2,
            freshness: 1,
            authenticity: 0.5,
            conflicts: 2,
          }}
        />,
      ),
    );

    expect(screen.getByText(/1 independente\(s\) de 2 fonte\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(/1 de 2 tipo\(s\) exigido\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(/Conflitos detetados: 2/)).toBeInTheDocument();
  });
});

describe('tier badge', () => {
  it('carries the tier meaning in its accessible name', () => {
    render(wrap(<TierBadge tier="F" sublevel="F-" />));
    // Tier F must never read as a bare letter: it is a recovery protocol.
    expect(screen.getByText(/Realocação ou Recuperação/)).toBeInTheDocument();
  });

  it('renders the sublevel', () => {
    render(wrap(<TierBadge tier="B" sublevel="B++" showName />));
    expect(screen.getByText('B++')).toBeInTheDocument();
    expect(screen.getByText('Profissionais de Alta Cadência')).toBeInTheDocument();
  });
});

describe('accessibility of primitives', () => {
  it('progress bar exposes its value to assistive technology', () => {
    render(<ProgressBar value={72} label="Carga de trabalho" />);
    const bar = screen.getByRole('progressbar', { name: 'Carga de trabalho' });
    expect(bar).toHaveAttribute('aria-valuenow', '72');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
  });

  it('button reports its busy state and cannot be double-submitted', async () => {
    const onClick = vi.fn();
    render(
      <Button isLoading onClick={onClick}>
        Guardar
      </Button>,
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    await userEvent.click(button).catch(() => undefined);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('badge renders its tone without relying on colour alone', () => {
    render(<Badge tone="danger">Rejeitada</Badge>);
    expect(screen.getByText('Rejeitada')).toBeInTheDocument();
  });
});

describe('modal', () => {
  it('is a labelled dialog and closes with Escape', async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Rever submissão" description="Tarefa X">
        <p>conteúdo</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('Rever submissão')).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('does not close on Escape when the flow is not dismissible', async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Confirmação obrigatória" dismissible={false}>
        <p>conteúdo</p>
      </Modal>,
    );
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('traps focus inside the dialog', async () => {
    render(
      <Modal open onClose={vi.fn()} title="Foco" footer={<Button>Confirmar</Button>}>
        <input aria-label="campo" />
      </Modal>,
    );

    // Focus starts inside the dialog.
    const dialog = screen.getByRole('dialog');
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe('destructive confirmation', () => {
  it('requires an explicit confirmation before proceeding', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onConfirm}
        title="Eliminar rascunho"
        message="Esta ação não pode ser anulada."
        isDestructive
      />,
    );

    expect(screen.getByText('Esta ação não pode ser anulada.')).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
