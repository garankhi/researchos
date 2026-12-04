import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { AcademicDegreeEnum } from './dto/academic-degree.enum.js';
import { AcademicRankEnum } from './dto/academic-rank.enum.js';
import { AvailabilityStatusEnum } from './dto/availability-status.enum.js';
import type { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import type { ProfileInterestResponseDto } from './dto/profile-interest-response.dto.js';
import type { ProfileMajorResponseDto } from './dto/profile-major-response.dto.js';
import type { ProfilePreviewResponseDto } from './dto/profile-preview-response.dto.js';
import type { ProfileResponseDto } from './dto/profile-response.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import { avatarUrlFor } from './avatar-url.js';
import { mapCitationMetrics } from './profile-citation-metrics.js';

/**
 * The account row, with its optional profile and its majors attached.
 *
 * The account is the primary row: every account has one. The profile row
 * is optional — `users.researcher_profiles` is a one-to-one relation that
 * may be absent — so it is joined in rather than assumed.
 *
 * The majors are joined in for the same reason: the profile response
 * carries them, so the read that produces it needs them.
 */
/**
 * The join row of a researcher's majors, with the subfield it points at.
 */
type MajorWithSubfield = Prisma.researcher_profile_majorsGetPayload<{
  include: { research_subfields: { include: { research_fields: true } } };
}>;

/**
 * The relations a profile read needs.
 *
 * The majors are read with the subfield and its field in one pass, so a
 * screen can render "Artificial Intelligence — Computer Science" without
 * a second request.
 */
const PROFILE_INCLUDE = {
  researcher_profiles: true,
  researcher_profile_majors: {
    include: {
      research_subfields: { include: { research_fields: true } },
    },
  },
} satisfies Prisma.usersInclude;

type UserWithProfile = Prisma.usersGetPayload<{
  include: typeof PROFILE_INCLUDE;
}>;

/**
 * Service managing researcher profiles.
 *
 * Enforces state-derived visibility: confirmed profiles are public to the
 * university community, while unconfirmed profiles return 403 to non-owners.
 */
@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Retrieves the caller's own researcher profile.
   *
   * The account alone is enough to answer this. A user without a
   * `researcher_profiles` row still has a name, an email and a department,
   * so the profile is returned with the profile-only fields left empty
   * rather than refusing the request.
   */
  async findMyProfile(userId: string): Promise<ProfileResponseDto> {
    const user = await this.prisma.users.findUnique({
      where: { id: userId },
      include: PROFILE_INCLUDE,
    });

    if (!user) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.profileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    return this.mapToResponse(user);
  }

  /**
   * Retrieves a target user's researcher profile.
   *
   * Non-owners receive 403 if the profile is unconfirmed.
   */
  async findProfileById(
    targetUserId: string,
    callerId: string,
  ): Promise<ProfileResponseDto> {
    const user = await this.prisma.users.findUnique({
      where: { id: targetUserId },
      include: PROFILE_INCLUDE,
    });

    if (!user) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.profileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    /*
     * Unconfirmed profiles are visible to the owner only; non-owners are
     * refused with 403 rather than a 404 that would hide the denial.
     *
     * A user without a profile row has not been confirmed either, so the
     * same rule applies to them.
     */
    this.assertProfileReadable(
      targetUserId,
      callerId,
      user.researcher_profiles,
    );

    return this.mapToResponse(user);
  }

  /**
   * Retrieves the quick information a hover card shows about a researcher.
   *
   * Visibility mirrors the profile read exactly: a confirmed profile is
   * readable by any authenticated user, an unconfirmed one only by its
   * owner. The rule lives in `assertProfileReadable` so the profile read
   * and this read can never drift apart.
   */
  async findPreviewById(
    targetUserId: string,
    callerId: string,
  ): Promise<ProfilePreviewResponseDto> {
    const user = await this.prisma.users.findUnique({
      where: { id: targetUserId },
      include: PROFILE_INCLUDE,
    });

    if (!user) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.profileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    this.assertProfileReadable(
      targetUserId,
      callerId,
      user.researcher_profiles,
    );

    const profile = user.researcher_profiles;

    return {
      fullName: user.full_name,
      departmentUnit: user.department_unit,
      academicRank: user.academic_rank as AcademicRankEnum,
      academicDegree: user.academic_degree as AcademicDegreeEnum,
      bio: profile?.bio ?? null,
      avatarUrl: avatarUrlFor(targetUserId, profile?.avatar_storage_key),
    };
  }

  /**
   * Lists a researcher's interests with the taxonomy path of each topic.
   *
   * Visibility mirrors the profile itself: a confirmed profile is readable
   * by any authenticated user, an unconfirmed one only by its owner. The
   * rule lives in `assertProfileReadable` so the profile read and this
   * read can never drift apart.
   */
  async findInterestsByUserId(
    targetUserId: string,
    callerId: string,
  ): Promise<ProfileInterestResponseDto[]> {
    const user = await this.prisma.users.findUnique({
      where: { id: targetUserId },
      include: PROFILE_INCLUDE,
    });

    if (!user) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.profileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    this.assertProfileReadable(
      targetUserId,
      callerId,
      user.researcher_profiles,
    );

    const rows = await this.prisma.research_interests.findMany({
      where: { user_id: targetUserId },
      include: {
        research_topics: {
          include: {
            research_subfields: { include: { research_fields: true } },
          },
        },
      },
      orderBy: [{ declared_at: 'desc' }, { id: 'asc' }],
    });

    return rows.map((row) => {
      const topic = row.research_topics;
      const subfield = topic.research_subfields;
      const field = subfield.research_fields;

      return {
        id: row.id,
        userId: row.user_id,
        topicId: row.topic_id,
        status: row.status,
        sourceType: row.source_type,
        provenanceTag: row.provenance_tag,
        evidenceNote: row.evidence_note,
        declaredAt: row.declared_at.toISOString(),
        reviewedAt: row.reviewed_at?.toISOString() ?? null,
        topicPath: {
          topic: { id: topic.id, name: topic.name },
          subfield: { id: subfield.id, name: subfield.name },
          field: { id: field.id, name: field.name },
        },
      };
    });
  }

  /**
   * Whether the caller may read this researcher's profile.
   *
   * A confirmed profile is readable by any authenticated user; an
   * unconfirmed one only by its owner. A non-owner is refused with 403
   * rather than a 404 that would hide the denial.
   *
   * A missing profile row counts as unconfirmed: the account exists, but
   * nobody has confirmed the researcher behind it yet.
   */
  private assertProfileReadable(
    targetUserId: string,
    callerId: string,
    profile: { profile_confirmed_at: Date | null } | null,
  ): void {
    // A missing profile row counts as unconfirmed: the account exists, but
    // nobody has confirmed the researcher behind it yet.
    const confirmed = profile !== null && profile.profile_confirmed_at !== null;

    if (targetUserId !== callerId && !confirmed) {
      throw new CodedHttpException(
        domainErrorCodes.profiles.profileAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Updates editable attributes of the caller's own profile.
   *
   * The payload spans two tables: the profile fields live on
   * `researcher_profiles`, the account fields on `users`. Both writes go
   * through one transaction, so a caller never ends up with a renamed
   * account and an unchanged profile — or the other way round.
   */
  async updateMyProfile(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<ProfileResponseDto> {
    const account = this.accountData(dto);

    /*
     * The profile row is optional, so it is created on the first write.
     * A caller who has never had a profile row still has to be able to
     * fill one in — refusing the update would leave the profile page
     * permanently read-only for anyone the seed did not provision.
     */
    const profileData = this.profileData(dto);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (Object.keys(account).length > 0) {
        await tx.users.update({
          where: { id: userId },
          data: account,
        });
      }

      if (Object.keys(profileData).length > 0) {
        await tx.researcher_profiles.upsert({
          where: { user_id: userId },
          create: {
            user_id: userId,
            ...profileData,
          },
          update: profileData,
        });
      }

      if (dto.majorIds !== undefined) {
        await this.replaceMajors(tx, userId, dto.majorIds);
      }

      return tx.users.findUniqueOrThrow({
        where: { id: userId },
        include: PROFILE_INCLUDE,
      });
    });

    return this.mapToResponse(updated);
  }

  /**
   * Finishes the onboarding of the caller.
   *
   * The onboarding has one mandatory step — the research interests — and
   * three optional ones. This method is the last action of the flow: it
   * writes whatever profile information the researcher filled in (Step 3)
   * and marks the account as onboarded, which is what lets the gate
   * stop routing them back here.
   *
   * ## Why the interest is checked here
   *
   * The interest is the one mandatory step, so the rule belongs to the
   * server rather than to the screen: a caller who has no ACTIVE
   * interest cannot complete the onboarding, whatever the client says.
   * The check is a read inside the same transaction that writes the
   * profile, so an interest deleted between the check and the write
   * cannot slip through.
   *
   * ## Why the ORCID is accepted here
   *
   * `updateMyProfile` refuses the ORCID on purpose — it drives the
   * OpenAlex ORCID path. The onboarding is the one moment where the
   * ORCID is a *first* claim, typed by the researcher themselves, and
   * the OpenAlex pull resolves it scoped to FPT University. See
   * `CompleteOnboardingDto` for the full reasoning.
   */
  async completeOnboarding(
    userId: string,
    dto: CompleteOnboardingDto,
  ): Promise<ProfileResponseDto> {
    const account = this.accountData(dto);
    const profile = this.profileData(dto);

    if (dto.orcidId !== undefined && dto.orcidId !== null) {
      profile.orcid_id = dto.orcidId;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      /*
       * The mandatory step. An account with no ACTIVE interest has not
       * finished the onboarding, so the completion is refused with a
       * code the client resolves into a message.
       */
      const interests = await tx.research_interests.count({
        where: { user_id: userId, status: 'ACTIVE' },
      });

      if (interests === 0) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.onboardingRequiresInterest,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (Object.keys(account).length > 0) {
        await tx.users.update({
          where: { id: userId },
          data: account,
        });
      }

      try {
        await tx.researcher_profiles.upsert({
          where: { user_id: userId },
          create: {
            user_id: userId,
            ...profile,
            onboarding_completed_at: new Date(),
          },
          update: {
            ...profile,
            onboarding_completed_at: new Date(),
          },
        });
      } catch (error) {
        /*
         * The ORCID is unique across the profiles. A researcher who
         * claims one that another researcher already holds is refused
         * with a code rather than a raw constraint violation — the
         * claim is wrong, and the researcher has to pick another ORCID
         * or leave it empty.
         */
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new CodedHttpException(
            domainErrorCodes.profiles.orcidAlreadyClaimed,
            HttpStatus.CONFLICT,
          );
        }
        throw error;
      }

      if (dto.majorIds !== undefined) {
        await this.replaceMajors(tx, userId, dto.majorIds);
      }

      return tx.users.findUniqueOrThrow({
        where: { id: userId },
        include: PROFILE_INCLUDE,
      });
    });

    return this.mapToResponse(updated);
  }

  /**
   * The account columns the caller asked to change.
   *
   * These live on `users`, not on `researcher_profiles`, so they are a
   * separate update rather than part of the profile record. An empty
   * object means the payload carried no account field, and the caller
   * skips the `users` write entirely.
   */
  private accountData(
    dto: UpdateProfileDto | CompleteOnboardingDto,
  ): Prisma.usersUpdateInput {
    const data: Prisma.usersUpdateInput = {};
    if (dto.fullName !== undefined) {
      data.full_name = dto.fullName;
    }
    if (dto.departmentUnit !== undefined) {
      data.department_unit = dto.departmentUnit;
    }
    if (dto.academicRank !== undefined) {
      data.academic_rank = dto.academicRank;
    }
    if (dto.academicDegree !== undefined) {
      data.academic_degree = dto.academicDegree;
    }
    return data;
  }

  /**
   * Replaces the researcher's majors with the set the caller asked for.
   *
   * The set is replaced rather than merged: the caller sends the full
   * list, so a major the researcher removed disappears. A merge would
   * make it impossible to remove one, which is the whole point of a
   * multi-select.
   *
   * The subfields are checked before anything is written. A major that
   * points at a subfield that does not exist would fail the foreign
   * key, and the raw constraint violation is not something a client
   * can act on — so the ids are verified here and the request is
   * refused with a code.
   *
   * The check runs inside the transaction that writes, so a subfield
   * retired between the check and the write cannot slip through.
   */
  private async replaceMajors(
    tx: Prisma.TransactionClient,
    userId: string,
    majorIds: string[],
  ): Promise<void> {
    /*
     * The ids are deduplicated before the lookup: the same subfield sent
     * twice is one major, and the pair is the primary key.
     */
    const uniqueIds = [...new Set(majorIds)];

    if (uniqueIds.length > 0) {
      const found = await tx.research_subfields.count({
        where: { id: { in: uniqueIds } },
      });

      if (found !== uniqueIds.length) {
        throw new CodedHttpException(
          domainErrorCodes.profiles.majorNotFound,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    await tx.researcher_profile_majors.deleteMany({
      where: { user_id: userId },
    });

    if (uniqueIds.length > 0) {
      await tx.researcher_profile_majors.createMany({
        data: uniqueIds.map((subfield_id) => ({
          user_id: userId,
          subfield_id,
        })),
      });
    }
  }

  /**
   * The profile columns the caller asked to change.
   *
   * These live on `researcher_profiles`. An empty object means the
   * payload carried no profile field, and the caller skips the profile
   * write entirely.
   *
   * The shape is plain rather than a Prisma input type, because the same
   * values are used for the `create` and the `update` of the upsert, and
   * the two Prisma input types do not overlap.
   */
  private profileData(dto: UpdateProfileDto | CompleteOnboardingDto): {
    bio?: string | null;
    availability_status?: AvailabilityStatusEnum;
    google_scholar_url?: string | null;
    scopus_author_id?: string | null;
    orcid_id?: string | null;
  } {
    const data: {
      bio?: string | null;
      availability_status?: AvailabilityStatusEnum;
      google_scholar_url?: string | null;
      scopus_author_id?: string | null;
      orcid_id?: string | null;
    } = {};
    if (dto.bio !== undefined) {
      data.bio = dto.bio?.trim() || null;
    }
    if (dto.availabilityStatus !== undefined) {
      data.availability_status = dto.availabilityStatus;
    }
    if (dto.googleScholarUrl !== undefined) {
      data.google_scholar_url = dto.googleScholarUrl?.trim() || null;
    }
    if (dto.scopusAuthorId !== undefined) {
      data.scopus_author_id = dto.scopusAuthorId?.trim() || null;
    }
    return data;
  }

  /**
   * Merges the account and the profile into one response.
   *
   * The account fields are always present. The profile fields are only
   * there when the researcher has a profile row — an account without one
   * reports the profile-only fields as empty rather than being refused.
   */
  private mapToResponse(user: UserWithProfile): ProfileResponseDto {
    const profile = user.researcher_profiles;

    return {
      userId: user.id,
      fullName: user.full_name,
      email: user.email,
      departmentUnit: user.department_unit,
      academicRank: user.academic_rank as AcademicRankEnum,
      academicDegree: user.academic_degree as AcademicDegreeEnum,
      majors: this.mapMajors(user.researcher_profile_majors),
      userType: user.user_type,
      bio: profile?.bio ?? null,
      availabilityStatus: (profile?.availability_status ??
        AvailabilityStatusEnum.NOT_AVAILABLE) as AvailabilityStatusEnum,
      orcidId: profile?.orcid_id ?? null,
      googleScholarUrl: profile?.google_scholar_url ?? null,
      scopusAuthorId: profile?.scopus_author_id ?? null,
      avatarUrl: avatarUrlFor(user.id, profile?.avatar_storage_key),
      profileConfirmedAt: profile?.profile_confirmed_at?.toISOString() ?? null,
      papersReviewedAt: profile?.papers_reviewed_at?.toISOString() ?? null,
      onboardingCompletedAt:
        profile?.onboarding_completed_at?.toISOString() ?? null,
      citationMetrics: mapCitationMetrics(profile),
    };
  }

  /**
   * Maps the join rows into the majors the response carries.
   *
   * The subfield and its field are read in the same pass, so a screen
   * can render "Artificial Intelligence — Computer Science" without a
   * second request.
   */
  private mapMajors(
    rows: MajorWithSubfield[] | undefined,
  ): ProfileMajorResponseDto[] {
    return (rows ?? []).map((row) => {
      const subfield = row.research_subfields;
      const field = subfield.research_fields;

      return {
        id: subfield.id,
        name: subfield.name,
        nameVi: subfield.name_vi ?? null,
        fieldId: field.id,
        fieldName: field.name,
        fieldNameVi: field.name_vi ?? null,
      };
    });
  }
}
