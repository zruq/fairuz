import { Trans } from '@lingui/react/macro';
import { type Artifact } from '@fairuz/contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useArtifactDetailData, useArtifactsData } from '../state/use-workbench-data.ts';
import { ArtifactMenu } from './artifacts/artifact-menu.tsx';
import { AssessmentView } from './artifacts/assessment-view.tsx';
import { MistakeView } from './artifacts/mistake/mistake-view.tsx';
import { useCopyToNote } from './notes/use-copy-to-note.ts';
import { Button } from './ui/button.tsx';
import { useTabActions } from '../state/use-workbench-tabs.ts';
import { Opening } from './ui/opening.tsx';

/** One saved-work tab: the quiz or mistake `artifactId` names. */
export function ArtifactStage({
  artifactId,
  onClose,
}: {
  artifactId: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { keep } = useTabActions();

  const { artifacts, isReady: artifactsReady } = useArtifactsData(projectId);
  const { artifact: detailArtifact, query: detailQuery } = useArtifactDetailData(artifactId);

  const copy = useCopyToNote(projectId);

  const activeArtifact: Artifact | null =
    detailArtifact ?? artifacts.find((a) => a.id === artifactId) ?? null;

  function handleJumpToPage(pageNum: number, resourceId?: string) {
    void navigate({
      to: '/',
      search: (prev) => ({
        ...prev,
        resourceId: resourceId ?? prev.resourceId,
        page: pageNum,
      }),
    });
  }

  if (!projectId) return null;

  if (!activeArtifact) {
    const gone =
      detailQuery.isError || (artifactsReady && detailQuery.isFetched && !detailQuery.isFetching);
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-stone-600">
          {gone ? <Trans>This saved item was deleted.</Trans> : <Opening />}
        </p>
        {gone ? (
          <Button variant="secondary" onClick={onClose}>
            <Trans>Close tab</Trans>
          </Button>
        ) : null}
      </div>
    );
  }

  if (activeArtifact.primitive === 'mistake') {
    return (
      <MistakeView
        key={activeArtifact.id}
        artifact={activeArtifact}
        payload={activeArtifact.payload}
        onKeep={() => keep(`artifact:${activeArtifact.id}`)}
        onCopyToNote={(markdown) => copy.toNote(activeArtifact.title, markdown)}
      />
    );
  }

  const menu = <ArtifactMenu artifact={activeArtifact} />;

  return (
    <div data-words="" className="item-stage flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="item-page">
        {activeArtifact.primitive === 'assessment' ? (
          <AssessmentView
            key={activeArtifact.id}
            projectId={projectId}
            artifactId={activeArtifact.id}
            title={activeArtifact.title}
            skillId={activeArtifact.skillId}
            payload={activeArtifact.payload}
            menu={menu}
            onJumpToPage={handleJumpToPage}
          />
        ) : null}
      </div>
    </div>
  );
}
