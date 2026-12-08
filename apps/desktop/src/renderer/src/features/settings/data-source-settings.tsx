import { Alert, AlertDescription, AlertTitle } from '@product-scout/ui/components/alert';
import { Button } from '@product-scout/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@product-scout/ui/components/card';
import { Input } from '@product-scout/ui/components/input';
import { Label } from '@product-scout/ui/components/label';
import type { DataSource, DataSourceUpsert, JsonObject } from '@product-scout/contracts';
import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { useT } from '../../i18n';
import { isIpcClientError } from '../../lib/ipc';

/** Source types understood by the connector SDK. */
const SOURCE_TYPES = ['marketplace', 'trend', 'sourcing', 'consumer_research'] as const;

const KNOWN_SOURCE_TYPES = new Set<string>(SOURCE_TYPES);

const selectClassName =
  'h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

/** Compact, untranslated JSON preview of a source's config payload. */
export function summarizeConfig(config: JsonObject): string {
  return JSON.stringify(config);
}

function describeError(error: unknown, fallback: string): string {
  if (isIpcClientError(error)) {
    return error.message === '' ? error.code : error.message;
  }
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return fallback;
}

export interface DataSourceFormProps {
  /** Existing source when editing; omit to create a new one. */
  source?: DataSource;
  /** True while the parent persists the saved source. */
  submitting?: boolean;
  onSave: (input: DataSourceUpsert) => Promise<void>;
  onCancel?: () => void;
}

/**
 * Create/edit form for a data source. The config payload is edited as raw JSON
 * text so arbitrary connector keys survive the round trip unchanged.
 */
export function DataSourceForm({
  source,
  submitting = false,
  onSave,
  onCancel,
}: DataSourceFormProps) {
  const t = useT();
  const [name, setName] = useState(source?.name ?? '');
  const [sourceType, setSourceType] = useState(source?.sourceType ?? 'marketplace');
  const [enabled, setEnabled] = useState(source?.enabled ?? true);
  const [configText, setConfigText] = useState(
    source === undefined ? '' : JSON.stringify(source.config, null, 2),
  );
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(undefined);

    const trimmedName = name.trim();
    const trimmedType = sourceType.trim();

    if (trimmedName === '') {
      setFormError(t('settings.dataSources.form.nameRequired'));
      return;
    }
    if (trimmedType === '') {
      setFormError(t('settings.dataSources.form.sourceTypeRequired'));
      return;
    }

    let config: JsonObject = {};
    const trimmedConfig = configText.trim();
    if (trimmedConfig !== '') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmedConfig);
      } catch {
        setFormError(t('settings.dataSources.form.configInvalid'));
        return;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        setFormError(t('settings.dataSources.form.configMustBeObject'));
        return;
      }
      config = parsed as JsonObject;
    }

    const input: DataSourceUpsert = {
      ...(source === undefined ? {} : { id: source.id }),
      name: trimmedName,
      sourceType: trimmedType,
      enabled,
      config,
    };

    try {
      await onSave(input);
    } catch (error) {
      setFormError(describeError(error, t('settings.dataSources.form.saveFailed')));
    }
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          {source === undefined
            ? t('settings.dataSources.form.createTitle')
            : t('settings.dataSources.form.editTitle', { name: source.name })}
        </CardTitle>
        <CardDescription>
          {source === undefined
            ? t('settings.dataSources.form.createDescription')
            : t('settings.dataSources.form.editDescription')}
        </CardDescription>
      </CardHeader>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="data-source-name">{t('settings.dataSources.form.name')}</Label>
              <Input
                id="data-source-name"
                value={name}
                placeholder={t('settings.dataSources.form.namePlaceholder')}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setName(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="data-source-source-type">
                {t('settings.dataSources.form.sourceType')}
              </Label>
              <select
                id="data-source-source-type"
                value={sourceType}
                className={`${selectClassName} font-mono`}
                onChange={(event) => setSourceType(event.target.value)}
              >
                {SOURCE_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {t(`settings.dataSources.sourceType.${value}`)}
                  </option>
                ))}
                {sourceType.trim() !== '' && !KNOWN_SOURCE_TYPES.has(sourceType.trim()) ? (
                  <option value={sourceType}>{sourceType}</option>
                ) : null}
              </select>
            </div>
          </div>

          <label
            className="flex items-center gap-2 text-sm font-medium"
            htmlFor="data-source-enabled"
          >
            <input
              id="data-source-enabled"
              type="checkbox"
              checked={enabled}
              className="size-4 rounded border-input accent-primary"
              onChange={(event) => setEnabled(event.target.checked)}
            />
            {t('settings.dataSources.form.enabled')}
          </label>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="data-source-config">{t('settings.dataSources.form.config')}</Label>
            <textarea
              id="data-source-config"
              value={configText}
              placeholder={t('settings.dataSources.form.configPlaceholder')}
              spellCheck={false}
              rows={6}
              className="w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              onChange={(event) => setConfigText(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t('settings.dataSources.form.configHint')}
            </p>
          </div>

          {formError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>{t('settings.dataSources.form.errorTitle')}</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="mt-4 justify-end gap-2">
          {onCancel === undefined ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onCancel}
            >
              {t('settings.dataSources.form.cancel')}
            </Button>
          )}
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting
              ? t('settings.dataSources.form.saving')
              : t('settings.dataSources.form.save')}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
