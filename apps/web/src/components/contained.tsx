import { Component, type ErrorInfo, type ReactNode } from 'react';
import { writeDown } from '../plugins/added/errors.ts';

/**
 * What throws in here is replaced, and everything around it goes on. React logs the error. It
 * starts again when `resetKey` changes, or with the function that `instead` gets.
 */
export class Contained extends Component<
  {
    instead: (startAgain: () => void) => ReactNode;
    onError?: () => void;
    /** Before anything in here is taken off the screen, which can say something on its way. */
    onFailing?: () => void;
    resetKey?: unknown;
    /** Whose it is, when that is one plugin. */
    pluginId?: string;
    children: ReactNode;
  },
  { hasFailed: boolean; resetKey: unknown }
> {
  override state = { hasFailed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  static getDerivedStateFromProps(
    { resetKey }: { resetKey?: unknown },
    state: { resetKey: unknown },
  ) {
    return resetKey === state.resetKey ? null : { hasFailed: false, resetKey };
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo) {
    writeDown(error, { pluginId: this.props.pluginId, componentStack });
    this.props.onError?.();
  }

  private readonly startAgain = () => this.setState({ hasFailed: false });

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    this.props.onFailing?.();
    return this.props.instead(this.startAgain);
  }
}

/** Enough for a few parts that throw as they go. What throws whenever it starts will not stop. */
const RESTARTS = 3;

/**
 * For around places that a plugin's part can leave. What it throws while it goes, such as from the
 * end of an effect, is not for its own `Contained`: that goes with it. So what is around it starts
 * again without it. After a few times this gives up, and what is around it gets the error. It counts
 * from the start again when `resetKey` changes: then there is something else in it.
 */
export class StartsAgain extends Component<
  { resetKey: unknown; children: ReactNode },
  { caught: { error: unknown } | null; restarts: number; resetKey: unknown }
> {
  override state = {
    caught: null as { error: unknown } | null,
    restarts: 0,
    resetKey: this.props.resetKey,
  };

  static getDerivedStateFromError(error: unknown) {
    return { caught: { error } };
  }

  static getDerivedStateFromProps(
    { resetKey }: { resetKey: unknown },
    state: { resetKey: unknown },
  ) {
    return resetKey === state.resetKey ? null : { caught: null, restarts: 0, resetKey };
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo) {
    writeDown(error, { componentStack });
    this.setState(({ restarts }) => ({ caught: null, restarts: restarts + 1 }));
  }

  override render() {
    const { caught, restarts } = this.state;
    if (caught && restarts >= RESTARTS) throw caught.error;
    return caught ? null : this.props.children;
  }
}
