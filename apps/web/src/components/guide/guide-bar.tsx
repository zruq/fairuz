import { useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { FairuzMark } from '../brand/fairuz-mark.tsx';
import { StepDots } from './step-parts.tsx';
import './step-parts.css';
import { Button } from '../ui/button.tsx';
import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, CloseIcon } from '../ui/icons.tsx';

export interface GuideStep {
  key: string;
  label: ReactNode;
  /** What it opens. */
  about: ReactNode;
  /** What it is done in said so. */
  isDone?: boolean;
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
}: {
  label: string;
  isWorking: boolean;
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
  closeLabel: string;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        setOpen(false);
        opener.current?.focus();
      } else if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close);
    };
  }, [isOpen]);
  const several = steps.length > 1;
  const goTo = (index: number) => {
    setOpen(false);
    onGoTo(index);
  };

  return (
    <section
      ref={box}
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
          <Button
            variant="ghost"
            ref={opener}
            aria-expanded={isOpen}
            aria-label={placeLabel}
            title={allLabel}
            more={<ChevronDownIcon size={10} className={isOpen ? 'rotate-180' : ''} />}
            onClick={() => setOpen(!isOpen)}
          >
            <StepDots count={steps.length} at={at} />
          </Button>
        ) : null}
        {several && at > 0 ? (
          <Button
            variant="ghost"
            icon={<ChevronLeftIcon size={13} className="rtl:rotate-180" />}
            aria-label={t({ message: 'Back', comment: 'To the step before' })}
            title={t({ message: 'Back', comment: 'To the step before' })}
            disabled={busy}
            onClick={() => goTo(at - 1)}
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
      {isOpen && several ? (
        <ol className="work-in absolute end-2 top-full mt-1 max-h-[60vh] w-96 max-w-[calc(100%-1rem)] fairuz-sheet overflow-y-auto p-1">
          {steps.map((step, i) => (
            <li key={step.key}>
              <button
                type="button"
                aria-current={i === at ? 'step' : undefined}
                disabled={busy}
                onClick={() => goTo(i)}
                className="fairuz-row items-baseline gap-2.5"
              >
                <span className="min-w-2.5 shrink-0 text-stone-500 tabular-nums">
                  {step.isDone ? (
                    <CheckIcon
                      size={10}
                      role="img"
                      aria-label={t({ message: 'Done', context: 'step' })}
                    />
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">{step.label}</span>
                {step.about}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
