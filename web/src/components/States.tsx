import { PrimaryCta, SectionCard } from '@elastio/pursuit-ui';
import type { ReactNode } from 'react';

export function Loading({ label }: { label: string }): ReactNode {
  return (
    <SectionCard as="h2" aria-label={label}>
      <p role="status" className="muted">
        {label}
      </p>
    </SectionCard>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }): ReactNode {
  return (
    <SectionCard as="h2" tone="danger" title="Could not load this page">
      <p role="alert">{message}</p>
      <PrimaryCta size="sm" onClick={onRetry}>
        Try again
      </PrimaryCta>
    </SectionCard>
  );
}

export function EmptyState({ title, body, action, onAction }: { title: string; body: string; action: string; onAction: () => void }): ReactNode {
  return (
    <SectionCard as="h2" title={title}>
      <p className="muted">{body}</p>
      <PrimaryCta size="sm" onClick={onAction}>
        {action}
      </PrimaryCta>
    </SectionCard>
  );
}
