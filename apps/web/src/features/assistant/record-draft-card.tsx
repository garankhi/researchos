'use client';

import { Badge, Box, Button, Flex, Link, Stack, Text } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FilePlus2, Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import {
  FormSubmitButton,
  FormTextarea,
  FormTextField,
} from '@/components/ui/form';
import { recordDetailsSchema, toRecordPayload } from '@/features/records';
import LocalLink from '@/components/ui/link';
import { useSession } from '@/features/identity';
import { useRecordsControllerCreate } from '@/lib/api';
import type {
  AssistantRecordDraftDto,
  CreateRecordDto,
} from '@/lib/api/models';

// Reported results always need the researcher's own check before saving.
const unverified: ReadonlySet<string> = new Set([
  'claim',
  'evidence',
  'finding',
]);

const questionLines = (value: string) =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const draftSchema = recordDetailsSchema
  .pick({
    title: true,
    problemStatement: true,
    claim: true,
    methodology: true,
    evidence: true,
    finding: true,
  })
  .extend({
    // A single textarea represents the whole array. Keep item errors on that field.
    researchQuestions: z.string().superRefine((value, ctx) => {
      const result = recordDetailsSchema.shape.researchQuestions.safeParse(
        questionLines(value),
      );
      if (!result.success)
        ctx.addIssue({
          code: 'custom',
          message: result.error.issues[0].message,
        });
    }),
  });
type DraftFields = z.infer<typeof draftSchema>;

function toFields(draft: AssistantRecordDraftDto): DraftFields {
  return {
    title: draft.title,
    problemStatement: draft.problemStatement ?? '',
    researchQuestions: (draft.researchQuestions ?? []).join('\n'),
    claim: draft.claim ?? '',
    methodology: draft.methodology ?? '',
    evidence: draft.evidence ?? '',
    finding: draft.finding ?? '',
  };
}

export function RecordDraftCard({
  draft,
  canCreate,
  suspended = false,
  onCreate,
}: {
  draft: AssistantRecordDraftDto;
  canCreate?: boolean;
  suspended?: boolean;
  onCreate?: (dto: CreateRecordDto) => Promise<{ id: string }>;
}) {
  const t = useTranslations('assistant.recordDraft');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const createMutation = useRecordsControllerCreate();
  const allowed = canCreate ?? Boolean(user?.roles?.includes('RESEARCHER'));

  const form = useForm<DraftFields>({
    resolver: zodResolver(draftSchema),
    mode: 'onChange',
    defaultValues: toFields(draft),
  });
  const fields = useWatch({
    control: form.control,
    defaultValue: toFields(draft),
  });
  const { isSubmitting: saving, isValid } = form.formState;
  const [editing, setEditing] = useState(false);
  const submitted = useRef(false);
  const [error, setError] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  // Keep in-memory edits and an in-flight save while access is being rechecked.
  if (suspended) return null;

  const areas = [
    'problemStatement',
    'researchQuestions',
    'claim',
    'methodology',
    'evidence',
    'finding',
  ] as const;
  const previewRows = areas
    .map((name) => ({
      label: t(name),
      unverified: unverified.has(name),
      value:
        name === 'researchQuestions'
          ? questionLines(fields[name] ?? '').join(' · ')
          : fields[name]?.trim(),
    }))
    .filter((row) => row.value);

  const createRecord = async (values: DraftFields) => {
    if (!allowed || submitted.current || createdId) return;
    submitted.current = true;
    setError(false);
    try {
      const payload = toRecordPayload({
        ...values,
        researchQuestions: questionLines(values.researchQuestions),
        evidenceOfAiUse: true,
        aiTaskDescription: t('disclosureTask'),
        aiContributionSummary: t('disclosureContribution'),
        humanDecisionPoints: t('disclosureHuman'),
      });
      const created = onCreate
        ? await onCreate(payload)
        : await createMutation.mutateAsync({ data: payload });
      if (!onCreate) {
        void queryClient.invalidateQueries({ queryKey: ['/records'] });
      }
      setCreatedId(created.id);
      setEditing(false);
    } catch {
      submitted.current = false;
      setError(true);
    }
  };

  return (
    <Box
      as="section"
      aria-label={t('heading')}
      borderWidth="1px"
      borderColor="border.subtle"
      bg="bg.subtle"
      p="4"
      minW="0"
    >
      <Stack gap="3" minW="0">
        <Flex align="center" justify="space-between" gap="2" wrap="wrap">
          <Flex align="center" gap="2" minW="0">
            <Box color="blue.fg" display="flex" flexShrink="0">
              <FilePlus2 size={16} aria-hidden />
            </Box>
            <Text fontWeight="semibold" fontSize="sm">
              {t('heading')}
            </Text>
            <Badge size="xs" colorPalette="gray">
              {t('statusDraft')}
            </Badge>
          </Flex>
          {allowed && !createdId && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              color="fg.muted"
              _hover={{ color: 'fg' }}
              disabled={saving || (editing && !isValid)}
              onClick={() => setEditing((current) => !current)}
            >
              <Pencil size={13} aria-hidden />
              {t(editing ? 'preview' : 'edit')}
            </Button>
          )}
        </Flex>

        {!createdId && (
          <Text fontSize="sm" color="fg.muted">
            {t('intro')}
          </Text>
        )}
        {!createdId && !!draft.omitted?.length && (
          <Text role="status" fontSize="sm" color="orange.fg">
            {t('omitted', {
              fields: draft.omitted.map((name) => t(name)).join(', '),
            })}
          </Text>
        )}
        {!createdId && !!draft.shortened?.length && (
          <Text role="status" fontSize="sm" color="orange.fg">
            {t('shortened', {
              fields: draft.shortened.map((name) => t(name)).join(', '),
            })}
          </Text>
        )}

        {editing && allowed ? (
          <Stack gap="3" layerStyle="formFields">
            <FormTextField
              control={form.control}
              name="title"
              label={t('title')}
              required
              size="sm"
              variant="subtle"
              readOnly={saving}
            />
            {areas.map((name) => (
              <FormTextarea
                key={name}
                control={form.control}
                name={name}
                label={
                  unverified.has(name)
                    ? t('unverifiedField', { field: t(name) })
                    : t(
                        name === 'researchQuestions'
                          ? 'researchQuestionsHint'
                          : name,
                      )
                }
                size="sm"
                variant="subtle"
                rows={2}
                readOnly={saving}
              />
            ))}
          </Stack>
        ) : (
          <Stack gap="2" minW="0">
            <Text fontWeight="semibold" fontSize="sm" overflowWrap="anywhere">
              {fields.title}
            </Text>
            {previewRows.map((row) => (
              <Stack key={row.label} gap="0.5" minW="0">
                <Flex align="center" gap="2" wrap="wrap">
                  <Text fontSize="xs" color="fg.muted" fontWeight="medium">
                    {row.label}
                  </Text>
                  {row.unverified && (
                    <Badge size="xs" colorPalette="orange">
                      {t('unverified')}
                    </Badge>
                  )}
                </Flex>
                <Text fontSize="sm" overflowWrap="anywhere">
                  {row.value}
                </Text>
              </Stack>
            ))}
          </Stack>
        )}

        {!createdId && (
          <Text fontSize="xs" color="fg.muted">
            {t('aiNotice')}
          </Text>
        )}

        {error && (
          <Text role="alert" fontSize="xs" color="fg.error">
            {t('createError')}
          </Text>
        )}

        {createdId ? (
          <Flex align="center" gap="2" wrap="wrap" role="status">
            <Box color="teal.fg" display="flex" flexShrink="0">
              <CheckCircle2 size={15} aria-hidden />
            </Box>
            <Text fontSize="sm" color="teal.fg" fontWeight="medium">
              {t('created')}
            </Text>
            <Link asChild color="blue.fg" fontSize="sm" fontWeight="medium">
              <LocalLink href={`/records/${createdId}`} prefetch={false}>
                {t('openRecord')}
              </LocalLink>
            </Link>
          </Flex>
        ) : allowed ? (
          <form
            onSubmit={(event) => void form.handleSubmit(createRecord)(event)}
            noValidate
          >
            <FormSubmitButton
              size="sm"
              colorPalette="blue"
              disabled={!isValid || saving}
              mutation={{ isPending: saving }}
              label={t('createButton')}
            />
          </form>
        ) : (
          <Text fontSize="xs" color="fg.muted" role="status">
            {t('noPermission')}
          </Text>
        )}
      </Stack>
    </Box>
  );
}
