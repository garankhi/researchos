'use client';

import { Button, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { useMutation } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import {
  FormSelect,
  FormSubmitButton,
  FormTextarea,
  FormTextField,
} from '@/components/ui/form';
import {
  researchWorkspaceControllerAddNote,
  researchWorkspaceControllerEditNote,
  researchWorkspaceControllerRemoveNote,
} from '@/lib/api';
import type {
  ResearchNoteDto,
  ResearchPaperDto,
  ResearchWorkspaceDto,
} from '@/lib/api/models';
import { PdfPage } from './assistant-pdf';
import { WorkspaceDialog } from './workspace-library';

function NoteEditor({
  workspace,
  note,
  close,
  refresh,
}: {
  workspace: ResearchWorkspaceDto;
  note?: ResearchNoteDto;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const t = useTranslations('assistant.workspace');
  const form = useForm({
    defaultValues: {
      text: note?.text ?? '',
      outputId: '',
      page: '',
    },
  });
  const [outputId, text] = useWatch({
    control: form.control,
    name: ['outputId', 'text'],
  });
  const available = workspace.papers.filter((paper) => !paper.unavailable);
  const selected = available.find((paper) => paper.id === outputId);
  const save = useMutation({
    mutationFn: ({ text, page }: { text: string; page?: number }) =>
      note
        ? researchWorkspaceControllerEditNote(workspace.id, note.id, { text })
        : researchWorkspaceControllerAddNote(workspace.id, {
            text,
            ...(selected && { outputId: selected.id }),
            ...(page && { page }),
          }),
    onSuccess: async () => {
      await refresh();
      close();
    },
  });
  return (
    <WorkspaceDialog
      busy={save.isPending}
      onClose={close}
      title={t(note ? 'editNote' : 'addNote')}
    >
      <form
        onSubmit={form.handleSubmit(({ text, page }) =>
          save.mutate({
            text: text.trim(),
            page: selected?.pdfAvailable && page ? Number(page) : undefined,
          }),
        )}
      >
        <Stack gap="4" layerStyle="formFields">
          {!note && (
            <>
              <FormSelect
                label={t('attach')}
                control={form.control}
                name="outputId"
                disabled={save.isPending}
              >
                <option value="">{t('noPaper')}</option>
                {available.map((paper) => (
                  <option key={paper.id} value={paper.id}>
                    {paper.title}
                  </option>
                ))}
              </FormSelect>
              {selected?.pdfAvailable && (
                <FormTextField
                  label={t('page')}
                  variant="subtle"
                  type="number"
                  min="1"
                  step="1"
                  name="page"
                  control={form.control}
                  disabled={save.isPending}
                />
              )}
            </>
          )}
          <FormTextarea
            label={t('text')}
            helperText={t('privateNote')}
            variant="subtle"
            required
            rows={5}
            maxLength={4000}
            control={form.control}
            name="text"
            disabled={save.isPending}
          />
          {save.isError && (
            <Text role="alert" color="fg.error">
              {t('noteFailed')}
            </Text>
          )}
          <FormSubmitButton
            mutation={save}
            alignSelf="start"
            disabled={!text.trim() || (!!outputId && !selected)}
            colorPalette="blue"
            label={t('saveNote')}
          />
        </Stack>
      </form>
    </WorkspaceDialog>
  );
}

function NoteSource({
  paper,
  page,
}: {
  paper: ResearchPaperDto;
  page?: number;
}) {
  const t = useTranslations('assistant.pdf');
  return (
    <Stack gap="1" fontSize="sm" color="fg.muted">
      <Text>{paper.title}</Text>
      {page && paper.fileId ? (
        <PdfPage
          source={{
            id: paper.id,
            title: paper.title,
            fileId: paper.fileId,
            kind: 'OUTPUT',
            page,
            excerpt: '',
          }}
        />
      ) : page ? (
        <Text>{t('page', { page })}</Text>
      ) : null}
    </Stack>
  );
}

export function WorkspaceNotes({
  workspace,
  refresh,
}: {
  workspace: ResearchWorkspaceDto;
  refresh: () => Promise<void>;
}) {
  const t = useTranslations('assistant.workspace');
  // Resolve the edited note against the latest authorized list, even while its dialog is open.
  const [editor, setEditor] = useState<{ noteId?: string }>();
  const editing = workspace.notes.find(
    (note) => note.id === editor?.noteId && !note.unavailable,
  );
  const [deleting, setDeleting] = useState<string>();
  const remove = useMutation({
    mutationFn: (noteId: string) =>
      researchWorkspaceControllerRemoveNote(workspace.id, noteId),
    onSuccess: async () => {
      await refresh();
      setDeleting(undefined);
    },
  });
  return (
    <Stack gap="4">
      <Flex gap="3" justify="space-between" wrap="wrap" align="center">
        <Heading size="md">{t('notes')}</Heading>
        <Button size="sm" onClick={() => setEditor({})} colorPalette="blue">
          <Plus />
          {t('addNote')}
        </Button>
      </Flex>
      {editor && (!editor.noteId || editing) && (
        <NoteEditor
          workspace={workspace}
          refresh={refresh}
          note={editing}
          close={() => setEditor(undefined)}
        />
      )}
      {!workspace.notes.length && (
        <Text color="fg.muted">{t('emptyNotes')}</Text>
      )}
      {workspace.notes.map((note) => {
        const paper = workspace.papers.find((p) => p.id === note.outputId);
        const hidden =
          note.unavailable ||
          (!!note.outputId && (!paper || paper.unavailable));
        return (
          <Stack as="article" key={note.id} borderTopWidth="1px" pt="4" gap="3">
            {hidden ? (
              <Text color="fg.muted">{t('unavailable')}</Text>
            ) : (
              <>
                <Text whiteSpace="pre-wrap">{note.text}</Text>
                {paper && <NoteSource paper={paper} page={note.page} />}
              </>
            )}
            <Flex gap="2" wrap="wrap">
              {!hidden && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setEditor({ noteId: note.id })}
                >
                  {t('editNote')}
                </Button>
              )}
              <Button
                size="xs"
                colorPalette="red"
                variant="ghost"
                onClick={() => {
                  remove.reset();
                  setDeleting(note.id);
                }}
              >
                {t('deleteNote')}
              </Button>
            </Flex>
          </Stack>
        );
      })}
      {deleting && (
        <WorkspaceDialog
          title={t('deleteNote')}
          onClose={() => setDeleting(undefined)}
          busy={remove.isPending}
        >
          <Stack align="start" gap="4">
            <Text>{t('confirmNote')}</Text>
            {remove.isError && (
              <Text color="fg.error" role="alert">
                {t('failure')}
              </Text>
            )}
            <Button
              colorPalette="red"
              loading={remove.isPending}
              onClick={() => remove.mutate(deleting)}
            >
              {t('deleteNote')}
            </Button>
          </Stack>
        </WorkspaceDialog>
      )}
    </Stack>
  );
}
