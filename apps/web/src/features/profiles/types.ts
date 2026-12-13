import type {
  ApplicationResponseDto,
  CandidateWorkDto,
  OutputResponseDto,
  ProfileAffiliationResponseDto,
  ProfileInterestResponseDto,
  ProfileResponseDto,
  ProfileResponseDtoAvailabilityStatus,
  ResearchGroupResponseDto,
  UpdateProfileDto,
} from '@/lib/api/models';

export type ProfileTab =
  | 'overview'
  | 'outputs'
  | 'records'
  | 'groups'
  | 'projects'
  | 'interests'
  | 'following'
  | 'applications'
  | 'openalex';

export type PublicProfileTab =
  'overview' | 'outputs' | 'records' | 'groups' | 'projects' | 'interests';

export type {
  ApplicationResponseDto,
  CandidateWorkDto,
  OutputResponseDto,
  ProfileAffiliationResponseDto,
  ProfileInterestResponseDto,
  ProfileResponseDto,
  ProfileResponseDtoAvailabilityStatus,
  ResearchGroupResponseDto,
  UpdateProfileDto,
};
