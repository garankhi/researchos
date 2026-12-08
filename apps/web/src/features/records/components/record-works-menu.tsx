'use client';

import { useState } from 'react';
import { Button, Flex, Menu, Portal } from '@chakra-ui/react';
import { FilePlus2, Link2, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { ON_PLATFORM_OUTPUT_TYPES } from '@/utils/on-platform-output-type';
import {
  OUTPUT_TYPE_PARAM,
  RECORD_SOURCE_PARAM,
} from '@/utils/work-route-params';
import { useCurrentUser } from '@/features/identity';
import { RecordLinkWorkDialog } from './record-link-work-dialog';

/**
 * The "Add" control of the works section.
 *
 * A record becomes public when a work reports it, so the owner of a
 * record needs two ways to get there: link a work that already exists,
 * or start a new one. They live in one menu because they are the same
 * decision — "which work reports this record?" — asked at two moments.
 *
 * The five kinds of work are a group in the menu rather than a nested
 * one: the menu component has no submenu, and a group keeps the two
 * actions together instead of pushing them apart.
 */
export function RecordWorksMenu({ recordId }: { recordId: string }) {
  const t = useTranslations('records.detail');
  const tTypes = useTranslations('outputs.types');
  const router = useRouter();
  const user = useCurrentUser();

  const [linkOpen, setLinkOpen] = useState(false);

  // Only a researcher may link a work to a record.
  const isResearcher = Boolean(user?.roles.includes('RESEARCHER'));

  if (!isResearcher) return null;

  function createWork(kind: string) {
    router.push(
      `/outputs/new/article?${OUTPUT_TYPE_PARAM}=${kind}&${RECORD_SOURCE_PARAM}=${recordId}`,
    );
  }

  return (
    <>
      <Menu.Root positioning={{ placement: 'bottom-end' }}>
        <Menu.Trigger asChild>
          <Button type="button" size="sm" variant="outline" gap="1.5">
            <Plus aria-hidden />
            {t('addWork')}
          </Button>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content boxShadow="overlayPanel">
              <Menu.Item
                value="link-existing"
                layerStyle="interactiveRow"
                onSelect={() => setLinkOpen(true)}
              >
                <Link2 />
                {t('linkWorkAction')}
              </Menu.Item>

              <Menu.Separator />

              <Menu.ItemGroup>
                <Menu.ItemGroupLabel>
                  <Flex gap="2" align="center">
                    <FilePlus2 />
                    {t('createWorkAction')}
                  </Flex>
                </Menu.ItemGroupLabel>
                {ON_PLATFORM_OUTPUT_TYPES.map((kind) => (
                  <Menu.Item
                    key={kind}
                    value={`create-${kind}`}
                    layerStyle="interactiveRow"
                    onSelect={() => createWork(kind)}
                  >
                    {tTypes(kind)}
                  </Menu.Item>
                ))}
              </Menu.ItemGroup>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>

      <RecordLinkWorkDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        recordId={recordId}
      />
    </>
  );
}
