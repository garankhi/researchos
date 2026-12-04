import type {
  MeDto,
  MeDtoAcademicDegree,
  MeDtoAcademicRank,
  MeDtoRolesItem,
  MeDtoUserType,
} from '@/lib/api/models';

/**
 * Domain types for the identity feature.
 *
 * These are the shapes the UI actually consumes. They are derived from the
 * generated API models but kept separate, so a backend field rename surfaces
 * here first instead of silently changing every component.
 */

/**
 * The signed-in account.
 *
 * The roles are the **live** roles the backend read for this request — not
 * a snapshot of what the session was created with — so a revoked grant
 * takes effect on the next call.
 *
 * The two enum-shaped fields keep the **generated** unions rather than
 * widening them to `string`. `MeDtoUserType` and `MeDtoRolesItem` are
 * literal unions Orval derives from the OpenAPI enum, so the domain type
 * can reuse them directly: a `userType` of `'PRINCIPAL'` is a type error
 * here, exactly as it is in the generated model. Widening them to `string`
 * would throw that away and make every `switch` on a role fall through to
 * a `default` branch that hides the mistake.
 */
export interface CurrentUser {
  /** The account's id. */
  id: string;
  /** The account's email address, normalized by the backend. */
  email: string;
  /** The account's display name. */
  fullName: string;
  /** The kind of account — `FACULTY`, `STUDENT` or `STAFF`. */
  userType: MeDtoUserType;
  /** The department or unit the account belongs to. */
  departmentUnit: string;
  /** The academic rank — `NONE`, `ASSOC_PROF` or `PROF`. */
  academicRank: MeDtoAcademicRank;
  /** The academic degree — `NONE`, `BACHELOR`, `MASTER`, `PHD` or `DSC`. */
  academicDegree: MeDtoAcademicDegree;
  /** The roles the account currently holds. */
  roles: MeDtoRolesItem[];
  /**
   * The path of the account's avatar image, served by the API.
   *
   * `null` when the researcher has no avatar. The path is resolved
   * against the API origin by the client — it is never a storage key.
   */
  avatarUrl: string | null;
  /** Whether the account finished the onboarding. */
  onboardingCompleted: boolean;
  /** Whether the account confirmed its profile. */
  profileConfirmed: boolean;
  /**
   * Whether the account must change its password before it can use the rest
   * of the API.
   */
  mustChangePassword: boolean;
}

/**
 * Maps the generated DTO onto the domain type.
 *
 * The mapping is explicit rather than a spread, so a field added to the
 * DTO has to be considered here instead of silently flowing through.
 */
export function toCurrentUser(dto: MeDto): CurrentUser {
  return {
    id: dto.id,
    email: dto.email,
    fullName: dto.fullName,
    userType: dto.userType,
    departmentUnit: dto.departmentUnit,
    academicRank: dto.academicRank,
    academicDegree: dto.academicDegree,
    roles: [...dto.roles],
    avatarUrl: dto.avatarUrl ?? null,
    onboardingCompleted: dto.onboardingCompleted,
    profileConfirmed: dto.profileConfirmed,
    mustChangePassword: dto.mustChangePassword,
  };
}

/**
 * The credentials a local login sends.
 *
 * The email is normalized by the backend, so the case and the surrounding
 * spaces do not matter to the caller.
 */
export interface LoginCredentials {
  email: string;
  password: string;
}
