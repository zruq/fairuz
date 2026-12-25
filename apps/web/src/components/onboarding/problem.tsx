import { useNewProject } from '../../state/new-project.ts';
import { LeftOutLines } from '../add-files/left-out.tsx';

/** Which files were left out and why, or why the project could not be made. */
export function Problem() {
  const problem = useNewProject((s) => s.problem);
  return (
    // Always there: a screen reader only announces what changes inside it.
    <div
      role="alert"
      className="onboarding-problem max-w-md space-y-1 text-sm text-pretty text-red-700"
    >
      {problem ? <LeftOutLines {...problem} /> : null}
      {problem?.notMade ? <p>{problem.notMade}</p> : null}
    </div>
  );
}
