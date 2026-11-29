'use client';

import { Badge } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  groupMembersControllerAdd,
  groupMembersControllerRemove,
  groupMembersControllerRestore,
  groupMembersControllerUpdate,
} from '@/lib/api';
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
  leadId,
  active,
  canManage,
  query,
  archive,
}: {
  groupId: string;
  leadId: string;
  active: boolean;
  canManage: boolean;
  query: Parameters<typeof HubList<Member>>[0]['query'];
  archive?: HubArchive<Member>;
}) {
  const t = useTranslations('groups');
  const roles = (['MEMBER', 'GROUP_LEADER'] as const).map((value) => ({
    value,
    label: t(`roles.${value}`),
  }));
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
                label: t('userId'),
                type: 'uuid',
                required: true,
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
        {(members) =>
          members.map((member, index) => (
            <GroupMemberRow
              key={member.userId}
              member={member}
              isLast={index === members.length - 1}
            >
              <GroupMemberCard member={member} canManage={canManage}>
                <Badge alignSelf="start" variant="subtle" colorPalette="gray">
                  {t(`roles.${member.role}`)}
                </Badge>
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
                      disabled={active && member.userId === leadId}
                      action={() =>
                        groupMembersControllerRemove(groupId, member.userId)
                      }
                    />
                  </HubMenu>
                ) : null}
              </GroupMemberCard>
            </GroupMemberRow>
          ))
        }
      </HubList>
    </HubSection>
  );
}
