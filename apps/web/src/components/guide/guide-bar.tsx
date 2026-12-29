import { useLingui } from '@lingui/react/macro';
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { FairuzMark } from '../brand/fairuz-mark.tsx';
import { StepDots } from './step-parts.tsx';
import './step-parts.css';
import { Button } from '../ui/button.tsx';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  CloseIcon,
  SignpostIcon,
} from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';

export interface GuideStep {
  key: string;
  label: ReactNode;
  /** What it opens. */
  about: ReactNode;
  /** What it is done in said so. */
  isDone?: boolean;
}

/** What the learner is at with the tutor, wherever that stands. */
export interface GuideProps {
  label: string;
  /** Another one for each text, which comes in anew. */
  textKey: string;
  /** What to do now. */
  children: ReactNode;
  /** Listed when there are several and they are at one of them. */
  steps: readonly GuideStep[];
  at: number;
  allLabel: string;
  /** Where they are, for who cannot see the dots. */
  placeLabel: string;
  onGoTo: (step: number) => void;
  busy?: boolean;
  actions: ReactNode;
}

/** The bar comes for who chose it in the menu on the shelf, which is gone then with its button. */
let isAwaited = false;

/**
 * A chapter can have forty parts, so the menu opens at the one they are at. It knows how high it can be
 * once it stands in its place, and by keyboard it has gone to its first row by then.
 */
function beginHere(step: HTMLElement | null) {
  if (!step) return;
  window.setTimeout(() => {
    const list = step.closest('.step-list');
    if (!list) return;
    const { top, height } = step.getBoundingClientRect();
    list.scrollTop += top - list.getBoundingClientRect().top - (list.clientHeight - height) / 2;
    const isByKeyboard = document.activeElement?.matches('.step-list [role="menuitem"]');
    if (isByKeyboard)
      step.closest<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, 50);
}

/** Where they are, and behind it all steps to go to. */
export function StepsMenu({
  steps,
  at,
  allLabel,
  placeLabel,
  onGoTo,
  busy,
  shelf,
  toBar,
  className,
  children,
}: Pick<GuideProps, 'steps' | 'at' | 'allLabel' | 'placeLabel' | 'onGoTo' | 'busy'> & {
  /** What it stands on, instead of hanging from its button. */
  shelf?: RefObject<HTMLElement | null>;
  /** After the steps: brings the bar back above the page. */
  toBar?: string | null;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const show = useLayoutPreferences((s) => s.setPlanGuide);
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (shelf || !isAwaited) return;
    isAwaited = false;
    button.current?.focus();
  }, [shelf]);
  return (
    <MenuRoot>
      <MenuTrigger
        ref={button}
        aria-label={placeLabel}
        // With little room only a number is there.
        title={shelf ? placeLabel : allLabel}
        render={
          <Button
            variant="ghost"
            more={<ChevronDownIcon size={10} className={shelf ? 'rotate-180' : ''} />}
            className={className}
          />
        }
      >
        {children}
      </MenuTrigger>
      <MenuPopup
        side={shelf ? 'top' : 'bottom'}
        align={shelf ? 'start' : 'end'}
        anchor={shelf}
        className={`step-list ${shelf ? 'is-on-shelf' : ''}`}
      >
        {steps.map((step, i) => (
          <MenuItem
            key={step.key}
            aria-current={i === at ? 'step' : undefined}
            disabled={busy}
            onClick={() => onGoTo(i)}
          >
            <span ref={i === at ? beginHere : undefined} className="step-list-place">
              {step.isDone ? (
                <CheckIcon
                  size={12}
                  role="img"
                  aria-label={t({ message: 'Done', context: 'step' })}
                />
              ) : (
                i + 1
              )}
            </span>
            <span className="min-w-0 flex-1">
              {step.label}
              {step.about}
            </span>
          </MenuItem>
        ))}
        {toBar ? (
          <>
            <MenuSeparator />
            <MenuItem
              onClick={() => {
                isAwaited = true;
                // Not for one that comes by itself later.
                window.setTimeout(() => (isAwaited = false), 1000);
                show(true);
              }}
            >
              <span className="step-list-place">
                <SignpostIcon size={16} />
              </span>
              {toBar}
            </MenuItem>
          </>
        ) : null}
      </MenuPopup>
    </MenuRoot>
  );
}

/**
 * Above the page while something is worked on with the tutor: the tutor, what to do now, and the way
 * on. The same for an item of a study plan and for something read together.
 */
export function GuideBar({
  label,
  isWorking,
  textKey,
  children,
  steps,
  at,
  allLabel,
  placeLabel,
  onGoTo,
  busy = false,
  actions,
  closeLabel,
  onClose,
}: GuideProps & {
  isWorking: boolean;
  closeLabel: string;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const several = steps.length > 1;
  return (
    <section
      aria-label={label}
      // In a narrow pane the buttons go below what to do.
      className="relative z-40 flex min-h-12 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-stone-200 bg-white py-1.5 ps-3 pe-2"
    >
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-2.5">
        <FairuzMark size={22} working={isWorking} className="block shrink-0 text-stone-800" />
        <div
          role="status"
          className="min-w-0 flex-1 text-sm font-medium text-pretty text-stone-950"
        >
          <div key={textKey} className="work-in">
            {children}
          </div>
        </div>
      </div>
      <div className="ms-auto flex flex-wrap items-center justify-end gap-x-1 gap-y-1">
        {several ? (
          <StepsMenu
            steps={steps}
            at={at}
            allLabel={allLabel}
            placeLabel={placeLabel}
            onGoTo={onGoTo}
            busy={busy}
          >
            <StepDots count={steps.length} at={at} />
          </StepsMenu>
        ) : null}
        {several && at > 0 ? (
          <Button
            variant="ghost"
            icon={<ChevronLeftIcon size={13} className="rtl:rotate-180" />}
            aria-label={t({ message: 'Back', comment: 'To the step before' })}
            title={t({ message: 'Back', comment: 'To the step before' })}
            disabled={busy}
            onClick={() => onGoTo(at - 1)}
          />
        ) : null}
        {actions}
        <Button
          variant="ghost"
          icon={<CloseIcon size={12} />}
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
        />
      </div>
    </section>
  );
}
