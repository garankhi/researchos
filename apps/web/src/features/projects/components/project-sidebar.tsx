'use client';

import {
  Badge,
  Box,
  Flex,
  Heading,
  Icon,
  SimpleGrid,
  Stack,
  Text,
} from '@chakra-ui/react';
import { CalendarDays, Coins, Layers, UserCog } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EntityLink } from '@/features/discovery';
import type { Project, ProjectMember, ProjectMilestone } from '../types';

/**
 * The project's right column.
 *
 * Mirrors the group's sidebar: a stats card on top, then the record's
 * own facts — the kind of project, where the money comes from, when it
 * runs and who leads it.
 */
export function ProjectSidebar({
  project,
  members,
  milestones,
  outputCount,
  archived,
}: {
  project: Project;
  members: ProjectMember[];
  milestones: ProjectMilestone[];
  outputCount: number;
  archived: boolean;
}) {
  const t = useTranslations('projects');
  /*
   * Leadership lives in the membership table, so a project may have more
   * than one leader. The card lists every one of them.
   */
  const leads = members.filter(
    (member) => member.membershipRole === 'PROJECT_LEADER',
  );
  const lead = leads[0];

  return (
    <Stack as="aside" gap="4" minW="0">
      {/* 1. The project's stats */}
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <Heading as="h2" size="sm" fontWeight="bold" mb="4">
          {t('statsTitle')}
        </Heading>

        <SimpleGrid columns={3} gap="0" borderTopWidth="1px" pt="3.5">
          <Box pr="3" borderRightWidth="1px">
            <Text fontSize="xl" fontWeight="bold" lineHeight="1.1">
              {milestones.length}
            </Text>
            <Text textStyle="xs" color="fg.muted" mt="1">
              {t('statsMilestones')}
            </Text>
          </Box>

          <Box px="3" borderRightWidth="1px">
            <Text fontSize="xl" fontWeight="bold" lineHeight="1.1">
              {members.length}
            </Text>
            <Text textStyle="xs" color="fg.muted" mt="1">
              {t('statsMembers')}
            </Text>
          </Box>

          <Box pl="3">
            <Text fontSize="xl" fontWeight="bold" lineHeight="1.1">
              {outputCount}
            </Text>
            <Text textStyle="xs" color="fg.muted" mt="1">
              {t('statsOutputs')}
            </Text>
          </Box>
        </SimpleGrid>

        {archived ? (
          <Text textStyle="xs" color="fg.muted" mt="3.5">
            {t('archivedNotice')}
          </Text>
        ) : null}
      </Box>

      {/* 2. The project's details */}
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <Heading as="h2" size="sm" fontWeight="bold" mb="3.5">
          {t('details')}
        </Heading>

        <Stack gap="3">
          <DetailRow
            icon={Layers}
            label={t('projectType')}
            value={t(`types.${project.projectType}`)}
          />
          <DetailRow
            icon={Coins}
            label={t('fundingSource')}
            value={project.fundingSource || t('notSet')}
          />
          <DetailRow
            icon={CalendarDays}
            label={t('dates')}
            value={t('dateRange', {
              start: project.startDate ?? t('noDate'),
              end: project.endDate ?? t('noDate'),
            })}
          />
          <DetailRow
            icon={UserCog}
            label={t('lead')}
            value={
              leads.length > 0
                ? leads.map((member) => member.fullName).join(', ')
                : t('notSet')
            }
          />
          {project.budgetAmount !== null ? (
            <DetailRow
              icon={Coins}
              label={t('budget')}
              value={String(project.budgetAmount)}
            />
          ) : null}
        </Stack>
      </Box>

      {/* 3. The leads, with a link to their profiles */}
      {lead ? (
        <Box bg="bg.panel" boxShadow="xs" p="5">
          <Heading as="h2" size="sm" fontWeight="bold" mb="3.5">
            {t('leadTitle')}
          </Heading>

          {leads.length === 1 ? (
            <Flex align="center" gap="3" minW="0">
              <Flex
                boxSize="9"
                bg="bg.muted"
                align="center"
                justify="center"
                flexShrink={0}
              >
                <Icon as={UserCog} boxSize="4" color="fg.muted" aria-hidden />
              </Flex>
              <Box minW="0" flex="1">
                <EntityLink
                  entityType="RESEARCHER"
                  entityId={lead.userId}
                  href={`/profile/${lead.userId}`}
                >
                  {lead.fullName}
                </EntityLink>
                <Text textStyle="xs" color="fg.muted" truncate>
                  {lead.email}
                </Text>
              </Box>
              <Badge variant="subtle" colorPalette="blue" flexShrink={0}>
                {t('leadBadge')}
              </Badge>
            </Flex>
          ) : (
            /*
             * A project may have more than one leader, so the card
             * becomes a list of them. The markup is the same as the
             * single-lead card, stacked.
             */
            <Stack gap="3">
              {leads.map((member) => (
                <Flex key={member.userId} align="center" gap="3" minW="0">
                  <Flex
                    boxSize="9"
                    bg="bg.muted"
                    align="center"
                    justify="center"
                    flexShrink={0}
                  >
                    <Icon
                      as={UserCog}
                      boxSize="4"
                      color="fg.muted"
                      aria-hidden
                    />
                  </Flex>
                  <Box minW="0" flex="1">
                    <EntityLink
                      entityType="RESEARCHER"
                      entityId={member.userId}
                      href={`/profile/${member.userId}`}
                    >
                      {member.fullName}
                    </EntityLink>
                    <Text textStyle="xs" color="fg.muted" truncate>
                      {member.email}
                    </Text>
                  </Box>
                  <Badge variant="subtle" colorPalette="blue" flexShrink={0}>
                    {t('leadBadge')}
                  </Badge>
                </Flex>
              ))}
            </Stack>
          )}
        </Box>
      ) : null}
    </Stack>
  );
}

/** One fact of the project, with its label and its value. */
function DetailRow({
  icon,
  label,
  value,
}: {
  icon: typeof Layers;
  label: string;
  value: string;
}) {
  return (
    <Flex align="flex-start" gap="2" minW="0">
      <Icon
        as={icon}
        boxSize="4"
        color="fg.muted"
        mt="0.5"
        flexShrink={0}
        aria-hidden
      />
      <Box minW="0">
        <Text textStyle="xs" color="fg.muted">
          {label}
        </Text>
        <Text textStyle="sm" fontWeight="medium" overflowWrap="anywhere">
          {value}
        </Text>
      </Box>
    </Flex>
  );
}
