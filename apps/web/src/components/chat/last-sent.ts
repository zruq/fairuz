import { create } from 'zustand';

interface Sent {
  /** Of the exchange it begins. The page is there for its reply. */
  id: string;
  /** The page still has to go there, once. */
  goes: boolean;
}

/** What was sent last in this window, by chat. */
export const useLastSent = create<Record<string, Sent>>()(() => ({}));
