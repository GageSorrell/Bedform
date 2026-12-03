"use client";

/**
 * The image acknowledgement dialog and the End session confirmation. Both are native modal dialogs,
 * so focus stays inside them and the rest of the page is inert while they are open.
 */

import { Button } from "@bedform/ui/button";
import { Container } from "@bedform/ui/container";
import { Modal } from "@bedform/ui/modal";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ImageAcknowledgement } from "../content-policy/PolicyCopy";
import { PixelCross } from "../PixelCross";

function DialogHeader({ titleId, children }: { readonly titleId: string; readonly children: ReactNode }) {
  return (
    <header className="ore-modal-header">
      <span aria-hidden="true" />
      <h2 className="ore-modal-title" id={titleId}>{children}</h2>
      <button
        type="button"
        className="ore-modal-header-button phone-dialog-close"
        aria-label="Close"
        data-modal-close="close"
      >
        <PixelCross />
      </button>
    </header>
  );
}

const AcceptValue = "accept" as const;

/**
 * The per-load image acknowledgement, rendered verbatim from the owner-approved copy. Accept is the
 * only way to proceed. Close, Escape, a backdrop tap, or back navigation rejects it. The session's
 * `pagehide` handler handles leaving the page. Nothing about the acknowledgement is persisted.
 */
export function AcknowledgementDialog({ onAccept, onReject }: {
  readonly onAccept: () => void;
  readonly onReject: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const settled = useRef<boolean>(false);
  const titleId: string = useId();
  const descriptionId: string = useId();

  useEffect(() => {
    const element: HTMLDialogElement | null = dialog.current;
    if (element === null) {
      return;
    }

    if (!element.open) {
      element.showModal();
    }

    // A history entry for the dialog, so the back gesture rejects it instead of leaving the page.
    window.history.pushState({ bedformAcknowledgement: true }, "");
    const back = (): void => {
      if (!settled.current) {
        settled.current = true;
        onReject();
      }
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [ onReject ]);

  const closed = (): void => {
    if (settled.current) {
      return;
    }

    settled.current = true;
    if (dialog.current?.returnValue === AcceptValue) {
      // Drop the dialog's history entry; the popstate listener ignores it because `settled` is set.
      window.history.back();
      onAccept();
    } else {
      onReject();
    }
  };

  return (
    <Modal
      ref={dialog}
      className="phone-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={closed}
    >
      <form className="ore-modal-content" method="dialog">
        <DialogHeader titleId={titleId}>{ImageAcknowledgement.title}</DialogHeader>
        <Container className="phone-dialog-body ore-scrollbar" variant="dark">
          <div id={descriptionId}>
            <p>{ImageAcknowledgement.intro}</p>
            <ul className="phone-dialog-list">
              {ImageAcknowledgement.responsibilities.map((Item) => <li key={Item}>{Item}</li>)}
            </ul>
            <p className="phone-dialog-confirmation">
              {ImageAcknowledgement.confirmation.map((Segment) => Segment.href === undefined
                ? <span key={Segment.text}>{Segment.text}</span>
                : (
                  <a key={Segment.text} href={Segment.href} target="_blank" rel="noopener noreferrer">
                    {Segment.text}
                  </a>
                ))}
            </p>
          </div>
        </Container>
        <Container className="phone-dialog-actions" variant="light">
          <Button type="submit" value={AcceptValue} color="primary" className="phone-touch">
            {ImageAcknowledgement.accept}
          </Button>
        </Container>
      </form>
    </Modal>
  );
}

const ConfirmEnd = "end" as const;

/** The End session button and its confirmation. Confirming ends the session; cancelling changes nothing. */
export function EndSessionControl({ onConfirm, ending }: {
  readonly onConfirm: () => void;
  readonly ending: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ open, setOpen ] = useState<boolean>(false);
  const titleId: string = useId();
  const descriptionId: string = useId();

  return (
    <>
      <Button
        type="button"
        color="destructive"
        className="phone-touch phone-end-button"
        aria-haspopup="dialog"
        loading={ending}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        End session
      </Button>
      <Modal
        ref={dialog}
        className="phone-dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={() => {
          setOpen(false);
          if (dialog.current?.returnValue === ConfirmEnd) {
            onConfirm();
          }

          if (dialog.current !== null) {
            dialog.current.returnValue = "";
          }
        }}
      >
        {open ? (
          <form className="ore-modal-content" method="dialog">
            <DialogHeader titleId={titleId}>End this session?</DialogHeader>
            <Container className="phone-dialog-body" variant="dark">
              <p id={descriptionId} style={ { userSelect: "none" } }>
                This phone will stop sending input to Minecraft. To use it again, you will need a new code.
              </p>
            </Container>
            <Container className="phone-dialog-actions" variant="light">
              <Button type="submit" value="cancel" color="secondary" className="phone-touch" autoFocus>
                Keep session
              </Button>
              <Button type="submit" value={ConfirmEnd} color="destructive" className="phone-touch">
                End session
              </Button>
            </Container>
          </form>
        ) : null}
      </Modal>
    </>
  );
}
