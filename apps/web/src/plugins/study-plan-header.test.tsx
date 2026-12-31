// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act, createRef, type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import {
  type Plan,
  planAtWork,
  type PlanEdit,
  PlanSchema,
  viewPlan,
} from '../../../../plugins/study-plan/plan.ts';
import { PlanContext, type PlanContextValue } from '../../../../plugins/study-plan/plan-context.ts';
import { GoToDay } from '../../../../plugins/study-plan/plan-header.tsx';
import { ExamDialog, StudyTimeDialog } from '../../../../plugins/study-plan/plan-settings.tsx';
import { i18n } from '../i18n/i18n.ts';
import './api/fairuz.ts';

/** The head of the page of a study plan: its time, its exam, and the month the page is at. */

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // The day that is `today`: a calendar without a day in it opens at the month of now.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 6, 9) });
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const today = '2027-01-06';
const PLAN = PlanSchema.parse({ minutes: 60, weekdays: [0, 5], items: [] });

const inPlan = (
  children: ReactNode,
  {
    plan = PLAN,
    save = async () => {},
    today: day = today,
  }: { plan?: Plan; save?: PlanContextValue['save']; today?: string } = {},
) => (
  <StrictMode>
    <I18nProvider i18n={i18n}>
      <PlanContext
        value={{
          item: { id: 'pi_1', kind: 'plan', projectId: 'p' } as PlanContextValue['item'],
          plan: planAtWork(plan),
          view: viewPlan(planAtWork(plan), { today: day, freeDays: [] }),
          now: { today: day, freeDays: [] },
          openId: null,
          pickedAt: null,
          sheetWidth: 0,
          pick: () => {},
          edit: () => {},
          studyOn: () => {},
          save,
        }}
      >
        {children}
      </PlanContext>
    </I18nProvider>
  </StrictMode>
);

/** A dialog of the ⋯ menu. The server answers each edit when it is told to. */
async function dialog(Dialog: typeof StudyTimeDialog, plan: Plan = PLAN) {
  const answers: Array<(isSaved: boolean) => void> = [];
  const save = vi.fn<(edit: PlanEdit) => Promise<void>>(
    () =>
      new Promise((resolve, reject) =>
        answers.push((isSaved) => (isSaved ? resolve() : reject(new Error('No.')))),
      ),
  );
  const onClose = vi.fn<() => void>();
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  close = () => act(() => root.unmount());
  const show = (now: Plan, day = today) =>
    act(async () =>
      root.render(inPlan(<Dialog onClose={onClose} />, { plan: now, save, today: day })),
    );
  await show(plan);
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('button, [role=button]')].find(
      (b) => (b.ariaLabel ?? b.textContent) === name || b.textContent === name,
    )!;
  return {
    onClose,
    /** The plan is changed by somebody else. */
    show,
    isOn: (name: string) => button(name).ariaPressed === 'true',
    isOff: (name: string) => button(name).hasAttribute('disabled'),
    /** With the knob of the scale, by the name of the stop. */
    setTime: async (name: string) => {
      const knob = document.querySelector<HTMLInputElement>('input[type=range]')!;
      const key = (code: string) =>
        act(async () => {
          knob.focus();
          knob.dispatchEvent(new KeyboardEvent('keydown', { key: code, bubbles: true }));
        });
      await key('Home');
      for (let i = 0; i < 30 && knob.ariaValueText !== name; i++) await key('ArrowRight');
      expect(knob.ariaValueText).toBe(name);
    },
    knob: () => document.querySelector<HTMLInputElement>('input[type=range]')!,
    press: async (...names: string[]) => {
      for (const name of names) await act(async () => button(name).click());
    },
    isReady: () => !button('Update plan').hasAttribute('disabled'),
    sent: () => save.mock.calls.map(([edit]) => edit),
    answer: (isSaved: boolean) => act(async () => answers.shift()!(isSaved)),
    text: () => document.querySelector('[role=dialog]')!.textContent,
  };
}

it('changes the time and the days in one go, and only with the button that says so', async () => {
  const t = await dialog(StudyTimeDialog);
  expect(t.isReady()).toBe(false);
  await t.press('Monday', 'Wednesday', 'Sunday', 'Friday');
  await t.setTime('30 min');
  expect(t.isReady()).toBe(true);
  expect(t.sent()).toEqual([]);
  await t.press('Update plan');
  expect(t.sent()).toEqual([{ kind: 'settings', minutes: 30, weekdays: [1, 3] }]);
  expect(t.onClose).not.toHaveBeenCalled();
  await t.answer(true);
  expect(t.onClose).toHaveBeenCalledOnce();
});

it('has nothing to change when it is as it was, and changes nothing with Cancel', async () => {
  const t = await dialog(StudyTimeDialog);
  await t.press('Sunday', 'Sunday');
  await t.setTime('45 min');
  await t.setTime('1 hr');
  expect(t.isReady()).toBe(false);
  await t.setTime('45 min');
  await t.press('Cancel');
  expect(t.onClose).toHaveBeenCalledOnce();
  expect(t.sent()).toEqual([]);
});

it('stays open with what was chosen when it could not be saved', async () => {
  const t = await dialog(StudyTimeDialog);
  await t.setTime('30 min');
  await t.press('Update plan');
  await t.answer(false);
  expect(t.onClose).not.toHaveBeenCalled();
  expect(t.text()).toContain('Couldn’t save that.');
  await t.press('Update plan');
  expect(t.sent()).toHaveLength(2);
  expect(t.sent()[1]).toEqual(t.sent()[0]);
});

it('lets a time of the tutor’s own be chosen back', async () => {
  const t = await dialog(StudyTimeDialog, { ...PLAN, minutes: 50 });
  await t.setTime('45 min');
  expect(t.isReady()).toBe(true);
  await t.setTime('50 min');
  expect(t.isReady()).toBe(false);
});

it('has room for as much time as a plan can have', async () => {
  const t = await dialog(StudyTimeDialog);
  await t.setTime('10 hr');
  expect(t.text()).toContain('20 hr a week');
  await t.press('Update plan');
  expect(t.sent()).toEqual([{ kind: 'settings', minutes: 600 }]);
});

it('leaves alone what the tutor changes meanwhile', async () => {
  const time = await dialog(StudyTimeDialog);
  await time.press('Monday');
  await time.show({ ...PLAN, minutes: 90 });
  await time.press('Update plan');
  expect(time.sent()).toEqual([{ kind: 'settings', weekdays: [0, 5, 1] }]);
  close();
  const exam = await dialog(ExamDialog);
  await exam.show({ ...PLAN, exam: '2027-01-20' });
  expect(exam.isOn('No exam')).toBe(false);
  expect(exam.isReady()).toBe(false);
});

it('takes no other choice while it saves', async () => {
  const t = await dialog(StudyTimeDialog);
  await t.setTime('30 min');
  await t.press('Update plan');
  expect(t.knob().disabled).toBe(true);
  expect(t.isOff('Monday')).toBe(true);
  await t.press('Update plan');
  expect(t.sent()).toHaveLength(1);
  await t.answer(false);
  expect(t.knob().disabled).toBe(false);
  close();
  const exam = await dialog(ExamDialog, { ...PLAN, exam: '2027-01-20' });
  await exam.press('21', 'Update plan', '22');
  expect(exam.isOff('No exam')).toBe(true);
  await exam.answer(false);
  await exam.press('Update plan');
  expect(exam.sent()[1]).toEqual({ kind: 'settings', exam: '2027-01-21' });
});

it('does not set an exam on a day that has come since it was picked', async () => {
  const t = await dialog(ExamDialog);
  await t.press('7');
  expect(t.isReady()).toBe(true);
  await t.show(PLAN, '2027-01-07');
  expect(t.isReady()).toBe(false);
  await t.press('8', 'Update plan');
  expect(t.sent()).toEqual([{ kind: 'settings', exam: '2027-01-08' }]);
});

it('says what a change does, with an exam and without one', async () => {
  const exam = '2027-01-20';
  const time = await dialog(StudyTimeDialog);
  expect(time.text()).toContain('What is left to do gets new days.');
  close();
  const before = await dialog(StudyTimeDialog, { ...PLAN, exam });
  expect(before.text()).toContain('as far as it fits before the exam.');
  close();
  const date = await dialog(ExamDialog, { ...PLAN, exam });
  expect(date.text()).toContain('as far as it fits before the exam.');
  await date.press('No exam');
  expect(date.text()).toContain('What is left to do gets new days.');
});

it('says what comes of a choice before it is made', async () => {
  const item = (id: string, minutes: number, date: string) => ({
    id,
    title: `Read ${id}`,
    kind: 'read',
    minutes,
    date,
  });
  // Fridays and Sundays from Wednesday, January 6, on.
  const items = [item('a', 45, '2027-01-08'), item('b', 45, '2027-01-10')];
  const plan = PlanSchema.parse({ ...PLAN, exam: '2027-01-20', items });
  const time = await dialog(StudyTimeDialog, plan);
  expect(time.text()).toContain('1 hr, Sun and Fri2 hr a week');
  expect(time.text()).toContain('Everything fits on 2 days. The last one is Sunday, January 10.');
  await time.setTime('2 hr');
  expect(time.text()).toContain('Everything fits on 1 day.');
  expect(time.text()).not.toContain('Some days take longer');
  // A part that is longer than their time has a day of its own all the same.
  await time.setTime('15 min');
  expect(time.text()).toContain('Some days take longer: up to 45 min.');
  expect(time.sent()).toEqual([]);
  close();
  const exam = await dialog(ExamDialog, plan);
  expect(exam.text()).toContain('Wednesday, January 20in 14 days');
  await exam.press('9');
  expect(exam.text()).toContain('Does not fit before the exam: ');
  expect(exam.text()).toContain('Read b');
  expect(exam.sent()).toEqual([]);
});

it('sets an exam, and takes it away, with the button', async () => {
  const added = await dialog(ExamDialog);
  expect(added.text()).not.toContain('No exam');
  await added.press('20');
  expect(added.sent()).toEqual([]);
  await added.press('Update plan');
  expect(added.sent()).toEqual([{ kind: 'settings', exam: '2027-01-20' }]);
  close();
  const gone = await dialog(ExamDialog, { ...PLAN, exam: '2027-01-20' });
  expect(gone.isReady()).toBe(false);
  await gone.press('No exam', 'Update plan');
  expect(gone.sent()).toEqual([{ kind: 'settings', exam: null }]);
});

/** The page of a plan, with a row for each day, 100 px apart. The tools end at 0. */
async function goToDay(...all: string[]) {
  let change = () => {};
  const plan = createRef<HTMLDivElement>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      look: () => void;
      constructor(look: () => void) {
        this.look = look;
      }
      observe(of: Element) {
        if (of === plan.current) change = this.look;
      }
      unobserve() {}
      disconnect() {}
    },
  );
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  let scrolled = 0;
  let given = new Set(all);
  /** `rows` alone: earlier days are folded, and the plan is the same. */
  const show = (days: string[] | null, rows = days ?? all) => {
    if (days) given = new Set(days);
    return act(async () =>
      root.render(
        inPlan(
          <div data-tab="" style={{ overflowY: 'auto' }}>
            <GoToDay
              plan={plan}
              days={given}
              onGo={(day) => host.querySelector<HTMLElement>(`[data-day="${day}"]`)}
            />
            <div ref={plan}>
              {rows.map((day, i) => (
                <section
                  key={day}
                  data-day={day}
                  tabIndex={-1}
                  ref={(row) => {
                    if (!row) return;
                    row.getBoundingClientRect = () => new DOMRect(0, i * 100 - scrolled, 700, 100);
                  }}
                >
                  <button type="button">Start</button>
                </section>
              ))}
            </div>
          </div>,
        ),
      ),
    );
  };
  await show(all);
  const stage = () => host.querySelector('[data-tab]')!;
  const press = (name: string) =>
    act(async () =>
      [...document.querySelectorAll<HTMLElement>('button, [role=button]')]
        .find((b) => (b.textContent || b.ariaLabel) === name && !b.hasAttribute('data-beside'))!
        .click(),
    );
  return {
    show,
    /** The other months of the plan are there too, unseen, for its width. */
    says: () => host.querySelector('button span > span:not([data-off])')!.textContent,
    press,
    open: () => act(async () => host.querySelector('button')!.click()),
    scroll: (to: number) =>
      act(async () => {
        scrolled = to;
        stage().dispatchEvent(new Event('scroll'));
      }),
    wheel: () => act(async () => void stage().dispatchEvent(new Event('wheel'))),
    change: () => act(async () => change()),
  };
}

it('says which month the page is at', async () => {
  const t = await goToDay(today, '2027-01-08', '2027-02-05', '2027-03-05');
  expect(t.says()).toBe('January 2027');
  await t.scroll(200);
  expect(t.says()).toBe('February 2027');
  await t.scroll(100);
  expect(t.says()).toBe('January 2027');
});

it('says where they went, also where the page cannot scroll that far, until they scroll', async () => {
  const t = await goToDay(today, '2027-01-08', '2027-01-29');
  await t.open();
  await t.press('29');
  await t.show([today, '2027-01-08', '2027-01-29', '2027-02-05']);
  await t.open();
  await t.press('Next month');
  await t.press('5');
  await t.scroll(50);
  expect(t.says()).toBe('February 2027');
  expect(document.activeElement).toHaveProperty('dataset.day', '2027-02-05');
  await t.wheel();
  await t.scroll(40);
  expect(t.says()).toBe('January 2027');
});

it('does not name a month that a change took out of the plan', async () => {
  const t = await goToDay(today, '2027-02-05');
  await t.open();
  await t.press('Next month');
  await t.press('5');
  expect(t.says()).toBe('February 2027');
  await t.show([today, '2027-01-08']);
  await t.change();
  expect(t.says()).toBe('January 2027');
});

it('is quiet when the size of the page changes while it closes', async () => {
  const t = await goToDay(today, '2027-02-05');
  close();
  close = () => {};
  await expect(t.change()).resolves.not.toThrow();
});

it('does not name a month whose days are folded away again', async () => {
  const all = ['2026-12-30', today, '2027-01-08'];
  const t = await goToDay(...all);
  await t.scroll(200);
  await t.open();
  await t.press('Previous month');
  await t.press('30');
  expect(t.says()).toBe('December 2026');
  await t.show(null, [today, '2027-01-08']);
  await t.change();
  expect(t.says()).toBe('January 2027');
});
