import type { Item } from 'fairuz';
import { createContext, useContext } from 'react';
import type { Now } from './days';
import type { PlanAtWork, PlanEdit, PlanItemAtWork, PlanView } from './plan';

/** The plan on screen, and what its rows can do. */
export interface PlanContextValue {
  item: Item;
  plan: PlanAtWork;
  view: PlanView<PlanItemAtWork>;
  now: Now;
  /** The part shown as a card: the one picked, else the one to go on with. */
  openId: string | null;
  /** Where the learner clicked to open it. The card comes there and takes the focus. */
  pickedAt: number | null;
  /** How wide the sheets of the card are; 0 where there is no room for them. */
  sheetWidth: number;
  pick: (part: Pick<PlanItemAtWork, 'id'>, at: number) => void;
  edit: (edit: PlanEdit) => void;
  /** The same, for who has to know when it is saved, or that it is not. */
  save: (edit: PlanEdit) => Promise<void>;
  /** Uses a day again that was kept free, in every project. */
  studyOn: (day: string) => void;
}

export const PlanContext = createContext<PlanContextValue | null>(null);

export function usePlan(): PlanContextValue {
  const value = useContext(PlanContext);
  if (!value) throw new Error('usePlan needs a PlanContext');
  return value;
}
