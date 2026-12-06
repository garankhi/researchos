'use client';

import { Badge } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { domainErrorCodes } from '@researchos/error-codes';
import {
  groupMembersControllerAdd,
  groupMembersControllerRemove,
  groupMembersControllerRestore,
  groupMembersControllerUpdate,
} from '@/lib/api';
import { apiErrorCode, apiStatusCode } from '@/lib/api-error';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { resolveErrorCode } from '@/utils/error-messages';
import type { Member } from '../types';
import type { HubArchive } from '../hooks/use-group-hub';
import {
  HubAction,
  HubEditor,
  HubList,
  HubMenu,
  HubSection,
} from './hub-controls';
import { GroupMemberCard, GroupMemberRow } from './group-member-card';

export function GroupMembers({
  groupId,
  active,
  canManage,
  query,
  archive,
}: {
  groupId: string;
  active: boolean;
  canManage: boolean;
  query: Parameters<typeof HubList<Member>>[0]['query'];
  archive?: HubArchive<Member>;
}) {
  const t = useTranslations('groups');
  const errors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const roles = (['MEMBER', 'GROUP_LEADER'] as const).map((value) => ({
    value,
    label: t(`roles.${value}`),
  }));

  /*
   * The backend refuses to remove the last leader of an active group with
   * `group_lead_removal_denied` (HTTP 403). The refusal is a message the
   * reader has to see, so it goes to the snackbar as well as to the
   * dialog they just confirmed.
   */
  const reportLeadRemovalDenied = (failure: unknown) => {
    const code = apiErrorCode(failure);

    if (
      apiStatusCode(failure) !== 403 ||
      code !== domainErrorCodes.groups.leadRemovalDenied
    ) {
      return;
    }

    showSnackbar({
      severity: 'error',
      message: resolveErrorCode(errors, code, errors('unknown'), 'domain'),
    });
  };

  return (
    <HubSection
      title={t('members')}
      archive={archive}
      action={
        canManage && !archive?.showing ? (
          <HubEditor
            groupId={groupId}
            label={t('addMember')}
            title={t('addMember')}
            fields={[
              {
                name: 'userId',
                label: t('researcher'),
                type: 'people',
                required: true,
                people: {
                  source: 'container',
                  container: 'group',
                  containerId: groupId,
                  placeholder: t('searchResearcher'),
                  searchFailedLabel: t('researcherSearchFailed'),
                  noResultsLabel: t('noResearcherFound'),
                  loadingLabel: t('searchingResearchers'),
                  searchHintLabel: t('researcherSearchHint'),
                },
              },
              {
                name: 'role',
                label: t('role'),
                initial: 'MEMBER',
                options: roles,
              },
            ]}
            submit={(values) =>
              groupMembersControllerAdd(groupId, {
                userId: values.userId,
                role: values.role as Member['role'],
              })
            }
          />
        ) : null
      }
    >
      <HubList
        query={archive?.showing ? archive.query : query}
        archived={archive?.showing}
      >
        {(members) => {
          /*
           * The people who lead the group. Leadership is a membership
           * role, so the roster counts the leader rows it has in hand.
           * The last leader of an active group cannot be removed, so the
           * roster knows who may still be touched.
           */
          const leaderCount = members.filter(
            (member) => member.role === 'GROUP_LEADER',
          ).length;

          return members.map((member, index) => (
            <GroupMemberRow
              key={member.userId}
              member={member}
              isLast={index === members.length - 1}
            >
              <GroupMemberCard member={member} canManage={canManage}>
                {member.role === 'GROUP_LEADER' ? (
                  <Badge alignSelf="start" variant="subtle" colorPalette="blue">
                    {t('leaderBadge')}
                  </Badge>
                ) : (
                  <Badge alignSelf="start" variant="subtle" colorPalette="gray">
                    {t(`roles.${member.role}`)}
                  </Badge>
                )}
                {archive?.showing && canManage ? (
                  <HubMenu positioned>
                    <HubAction
                      groupId={groupId}
                      label={t('restoreMember')}
                      confirm
                      confirmationMessage={t('restoreMemberNotice')}
                      action={() =>
                        groupMembersControllerRestore(groupId, member.userId)
                      }
                    />
                  </HubMenu>
                ) : canManage ? (
                  <HubMenu positioned>
                    <HubEditor
                      groupId={groupId}
                      label={t('changeRole')}
                      title={t('changeRole')}
                      fields={[
                        {
                          name: 'role',
                          label: t('role'),
                          initial: member.role,
                          options: roles,
                        },
                      ]}
                      submit={(values) =>
                        groupMembersControllerUpdate(groupId, member.userId, {
                          role: values.role as Member['role'],
                        })
                      }
                    />
                    <HubAction
                      groupId={groupId}
                      label={t('removeMember')}
                      confirm
                      danger
                      /*
                       * The last leader of an active group may not be
                       * removed. With several leaders, one of them can
                       * still be archived.
                       */
                      disabled={
                        active &&
                        member.role === 'GROUP_LEADER' &&
                        leaderCount <= 1
                      }
                      action={() =>
                        groupMembersControllerRemove(
                          groupId,
                          member.userId,
                        ).catch((failure: unknown) => {
                          /*
                           * The last leader of an active group cannot be
                           * removed. The refusal is a message the reader has
                           * to see, so it goes to the snackbar as well as to
                           * the dialog they just confirmed.
                           */
                          reportLeadRemovalDenied(failure);
                        })
                      }
                    />
                  </HubMenu>
                ) : null}
              </GroupMemberCard>
            </GroupMemberRow>
          ));
        }}
      </HubList>
    </HubSection>
  );
}
