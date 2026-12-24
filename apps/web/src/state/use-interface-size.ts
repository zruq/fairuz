import type { InterfaceSize } from '@fairuz/contracts';
import { useEffect, useState } from 'react';

/** How large everything in the window is. The shell keeps it, and its keys change it as well. */
export function useInterfaceSize() {
  const shell = window.fairuz?.interfaceSize;
  const [size, setSize] = useState<InterfaceSize | null>(null);
  useEffect(() => {
    if (!shell) return;
    const stop = shell.onChange(setSize);
    void shell.get().then(setSize);
    return stop;
  }, [shell]);
  return { size, choose: (next: InterfaceSize) => void shell?.set(next) };
}
