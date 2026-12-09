import { Button } from '@product-scout/ui/components/button';
import { Textarea } from '@product-scout/ui/components/textarea';
import { useState } from 'react';

import { useT } from '../../i18n/hooks';
import type { AgentToolPart } from './transcript-items';
import type { ToolApprovalHandler } from './tool-approval';

/**
 * Inline approval for one tool call. It renders below the tool's trace line,
 * outside the collapsible detail, so a collapsed group can never hide a
 * decision the agent is waiting on.
 */
export function ApprovalCard({
  part,
  onApprovalResponse,
}: {
  part: AgentToolPart;
  onApprovalResponse: ToolApprovalHandler;
}) {
  const t = useT();
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  const [responding, setResponding] = useState(false);

  if (part.state === 'approval-requested') {
    const respond = (approved: boolean): void => {
      if (responding) return;
      setResponding(true);
      const trimmed = reason.trim();
      void Promise.resolve()
        .then(() =>
          onApprovalResponse({
            id: part.approval.id,
            approved,
            ...(trimmed === '' ? {} : { reason: trimmed }),
          }),
        )
        .catch(() => {
          // The chat reports failures through its own error state; the buttons
          // must recover so the user can retry.
        })
        .finally(() => {
          setResponding(false);
        });
    };

    return (
      <div
        role="group"
        aria-label={t('agent.tool.approval.title')}
        className="mt-1 flex flex-col gap-2 rounded-md border border-border bg-muted/40 px-3 py-2"
      >
        <div>
          <p className="font-medium text-foreground">{t('agent.tool.approval.title')}</p>
          <p className="text-xs text-muted-foreground">{t('agent.tool.approval.description')}</p>
          {part.approval.requestReason === undefined ? null : (
            <p className="mt-1 text-xs text-muted-foreground">{part.approval.requestReason}</p>
          )}
        </div>

        {denying ? (
          <div className="flex flex-col gap-2">
            <Textarea
              aria-label={t('agent.tool.approval.reasonLabel')}
              placeholder={t('agent.tool.approval.reasonPlaceholder')}
              value={reason}
              disabled={responding}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={responding}
                onClick={() => respond(false)}
              >
                {t('agent.tool.approval.confirmDeny')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={responding}
                onClick={() => {
                  setDenying(false);
                }}
              >
                {t('agent.tool.approval.cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={responding} onClick={() => respond(true)}>
              {t('agent.tool.approve')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={responding}
              onClick={() => {
                setDenying(true);
              }}
            >
              {t('agent.tool.deny')}
            </Button>
            {responding ? (
              <span role="status" className="text-xs text-muted-foreground">
                {t('agent.tool.waiting')}
              </span>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  if (part.state === 'approval-responded' || part.state === 'output-denied') {
    const approved = part.state === 'approval-responded' && part.approval.approved;
    return (
      <p role="status" className="mt-1 text-xs text-muted-foreground">
        {approved ? t('agent.tool.approval.granted') : t('agent.tool.approval.denied')}
      </p>
    );
  }

  if (part.state === 'output-available' && part.approval !== undefined) {
    return (
      <p role="status" className="mt-1 text-xs text-muted-foreground">
        {part.approval.isAutomatic === true
          ? t('agent.tool.approval.auto')
          : t('agent.tool.approval.granted')}
      </p>
    );
  }

  return null;
}
