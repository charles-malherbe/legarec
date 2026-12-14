import { Component, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { PageErreur, referenceErreur, type ErrorPortal } from './PageErreur';

interface LimiteProps {
  children: ReactNode;
  /** A new page: what failed on the former one is forgotten. */
  resetKey: string;
  fallback: (retry: () => void, error: unknown) => ReactNode;
}
interface LimiteState {
  failed: boolean;
  error: unknown;
  key: string;
}

/**
 * React catches what a screen throws while it is drawn only in a class: a screen that fails shows the page of the
 * incident instead of a blank page. Nothing leaves the browser: React writes the error in the console, as before.
 */
export class Limite extends Component<LimiteProps, LimiteState> {
  override state: LimiteState = { failed: false, error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<LimiteState> {
    return { failed: true, error };
  }

  static getDerivedStateFromProps(props: LimiteProps, state: LimiteState): Partial<LimiteState> | null {
    return props.resetKey === state.key ? null : { failed: false, error: null, key: props.resetKey };
  }

  /** « Réessayer »: the screen is drawn again; if it fails again, the page of the incident comes back. */
  retry = () => this.setState({ failed: false, error: null });

  override render() {
    return this.state.failed ? this.props.fallback(this.retry, this.state.error) : this.props.children;
  }
}

/**
 * Around the routes of each portal (14/12/2026): a screen that fails shows the page « Un incident technique est en
 * cours » (« Un problème est survenu » for the debtors) with « Réessayer » and « Recharger la page », never a blank page.
 * Neither the error nor its stack is shown; only the reference given by the API, when the failure came from it.
 */
export function LimiteErreurs({ portal, children }: { portal: ErrorPortal; children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <Limite resetKey={pathname} fallback={(retry, error) => <PageErreur portal={portal} kind="error" reference={referenceErreur(error)} onRetry={retry} />}>
      {children}
    </Limite>
  );
}
