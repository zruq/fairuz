import { Trans, useLingui } from '@lingui/react/macro';
import { Button } from '../ui/button.tsx';
import { DrawingBackIcon, PenIcon } from '../ui/icons.tsx';
import { Message } from '../ui/message.tsx';
import { ToolButton } from '../pdf/reader-toolbar.tsx';

/**
 * A chapter that was drawn in keeps its lines, and so gets no wider than the window. Said
 * when the learner asks for larger text and nothing happens, with what they can do.
 */
export function LargerWithoutDrawings({
  onRead,
  onDismiss,
}: {
  onRead: () => void;
  onDismiss: () => void;
}) {
  return (
    <div role="status" className="fairuz-message-place absolute bottom-4 z-30">
      <Message
        sign={<PenIcon size={16} />}
        action={
          <Button onClick={onRead}>
            <Trans comment="Button: puts the drawings of this chapter aside, so that its text can get larger">
              Read it larger without the drawings
            </Trans>
          </Button>
        }
        onDismiss={onDismiss}
      >
        <Trans comment="Shown when somebody asks for larger text in a chapter that they drew in, where it already fills the window">
          You drew in this text, so it can’t get larger here.
        </Trans>
      </Message>
    </div>
  );
}

/** In the toolbar for as long as drawings are put aside in what can be seen. */
export function DrawingsAside({ onShow }: { onShow: () => void }) {
  const { t } = useLingui();
  const show = t({
    message: 'Show the drawings',
    comment:
      'In the menu with the font and spacing of an e-book, and a button: shows the drawings of this chapter again',
  });
  return (
    <>
      <p className="hidden min-w-0 items-center gap-1 whitespace-nowrap text-stone-500 @[15rem]:flex">
        <span className="ms-1 truncate">
          <Trans comment="In the toolbar of the reader: the drawings in this chapter are not shown for now">
            Drawings put aside
          </Trans>
        </span>
        <Button variant="ghost" onClick={onShow}>
          <Trans comment="Button: shows the drawings that were put aside">Show them</Trans>
        </Button>
      </p>
      <ToolButton aria-label={show} title={show} onClick={onShow} className="@[15rem]:hidden">
        <DrawingBackIcon size={16} />
      </ToolButton>
    </>
  );
}
