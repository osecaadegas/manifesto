/**
 * Evidence uploader.
 *
 * Supports typed evidence, file upload with a client-computed SHA-256, and
 * camera capture on mobile (the same path a React Native app will use).
 * A new version never overwrites the original.
 */
import { useRef, useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera, Paperclip, Plus } from 'lucide-react';
import { EVIDENCE_KINDS, type EvidenceKind } from '@manifesto/types';
import { toAppError, validateEvidenceFile } from '@manifesto/domain';
import { Button, Field, Input, Select, Textarea, useToast } from '@manifesto/ui';
import { useI18n, type TranslationKey } from '../i18n';
import { evidence as evidenceService } from '../services';

export function EvidenceUploader({
  taskId,
  onUploaded,
}: {
  taskId: string;
  onUploaded: () => void;
}): ReactNode {
  const { t } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<EvidenceKind>('photo');
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const mutation = useMutation({
    mutationFn: () =>
      evidenceService.add(taskId, {
        kind,
        label: label.trim() || t(`evidence.${kind}` as TranslationKey),
        contentText: text.trim() || null,
        file,
        capturedAt: file ? new Date().toISOString() : null,
      }),
    onSuccess: () => {
      toast.success(t('evidence.add'));
      setOpen(false);
      setLabel('');
      setText('');
      setFile(null);
      onUploaded();
    },
    onError: (error) => toast.error(t('common.error'), toAppError(error).userMessage),
  });

  const pickFile = (selected: File | null): void => {
    if (!selected) return;
    const check = validateEvidenceFile(selected);
    if (!check.ok) {
      toast.error(t('common.error'), check.error);
      return;
    }
    setFile(selected);
    if (!label) setLabel(selected.name);
  };

  const needsFile = ['photo', 'video', 'document', 'before_after'].includes(kind);
  const needsText = ['text', 'comment', 'link'].includes(kind);
  const canSubmit = needsFile ? file !== null : needsText ? text.trim().length > 0 : true;

  if (!open) {
    return (
      <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
        {t('evidence.add')}
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      <Field label={t('evidence.kind')} htmlFor="evidence-kind">
        <Select id="evidence-kind" value={kind} onChange={(event) => setKind(event.target.value as EvidenceKind)}>
          {EVIDENCE_KINDS.map((option) => (
            <option key={option} value={option}>
              {t(`evidence.${option}` as TranslationKey)}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('evidence.label')} htmlFor="evidence-label">
        <Input id="evidence-label" value={label} onChange={(event) => setLabel(event.target.value)} />
      </Field>

      {needsText && (
        <Field label={t('evidence.text')} htmlFor="evidence-text" required>
          <Textarea id="evidence-text" value={text} onChange={(event) => setText(event.target.value)} rows={3} />
        </Field>
      )}

      {needsFile && (
        <Field label={t('evidence.file')} htmlFor="evidence-file" required hint="Máximo 50 MB.">
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              id="evidence-file"
              type="file"
              className="sr-only"
              onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
            />
            {/* `capture` opens the camera directly on mobile. */}
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<Paperclip className="size-4" />}
              onClick={() => fileInput.current?.click()}
            >
              {t('evidence.file')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<Camera className="size-4" />}
              onClick={() => cameraInput.current?.click()}
              className="sm:hidden"
            >
              {t('evidence.photo')}
            </Button>
            {file && <span className="self-center text-xs text-muted">{file.name}</span>}
          </div>
        </Field>
      )}

      <div className="flex gap-2">
        <Button
          variant="primary"
          size="sm"
          isLoading={mutation.isPending}
          disabled={!canSubmit}
          onClick={() => mutation.mutate()}
        >
          {t('common.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={mutation.isPending}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
