import { useEffect, useRef, useState } from 'react';

import { ConfirmSheet } from '@/components/ui/confirm-sheet';

export interface ConfirmRequest {
  title: string;
  body: string;
  /** The word on the confirming answer. "Delete" unless it says otherwise. */
  confirmLabel?: string;
}

type Shown = ConfirmRequest & { onConfirm: () => void };

let show: ((request: Shown) => void) | null = null;

/**
 * Asks before something is deleted or removed. `onConfirm` runs only if the person agrees.
 * The question is drawn by `ConfirmHost`, mounted once in the root layout, so any screen can ask without carrying its own.
 */
export function askConfirm(request: ConfirmRequest, onConfirm: () => void) {
  show?.({ ...request, onConfirm });
}

export function ConfirmHost() {
  const [request, setRequest] = useState<Shown | null>(null);
  const [visible, setVisible] = useState(false);
  // Answering twice (a double tap while the box fades out) must not run the action twice.
  const answered = useRef(true);

  useEffect(() => {
    show = (next) => {
      answered.current = false;
      setRequest(next);
      setVisible(true);
    };
    return () => {
      show = null;
    };
  }, []);

  if (!request) return null;

  return (
    <ConfirmSheet
      visible={visible}
      title={request.title}
      body={request.body}
      confirmLabel={request.confirmLabel ?? 'Delete'}
      onCancel={() => {
        answered.current = true;
        setVisible(false);
      }}
      onConfirm={() => {
        if (answered.current) return;
        answered.current = true;
        setVisible(false);
        request.onConfirm();
      }}
    />
  );
}
