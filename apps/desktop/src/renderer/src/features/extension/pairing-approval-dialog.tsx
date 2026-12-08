import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@product-intelligence/ui/components/dialog';
import { Button } from '@product-intelligence/ui/components/button';
import type { IpcEventPayload } from '@product-intelligence/contracts';
import { useEffect, useState } from 'react';

type PairingRequest = IpcEventPayload<'extension.pairingRequest'>;

export function PairingApprovalDialog() {
  const [request, setRequest] = useState<PairingRequest | undefined>();
  const [pending, setPending] = useState(false);

  useEffect(
    () =>
      window.productIntelligence.on('extension.pairingRequest', (next) => {
        setRequest(next);
      }),
    [],
  );

  const respond = async (approve: boolean): Promise<void> => {
    if (request === undefined) {
      return;
    }
    setPending(true);
    try {
      await window.productIntelligence.invoke('extension.respondPairing', {
        requestId: request.requestId,
        approve,
      });
      setRequest(undefined);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={request !== undefined} onOpenChange={() => undefined}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Allow browser extension?</DialogTitle>
          <DialogDescription>
            A browser extension wants to exchange product data with this app. Approve only if you
            loaded the Product Intelligence extension.
          </DialogDescription>
        </DialogHeader>
        {request === undefined ? null : (
          <div className="space-y-2 text-sm">
            <p>
              Extension ID:{' '}
              <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs">
                {request.extensionId}
              </code>
            </p>
            <p className="text-muted-foreground">Version {request.extensionVersion}</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => void respond(false)}>
            Deny
          </Button>
          <Button disabled={pending} onClick={() => void respond(true)}>
            Allow
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
