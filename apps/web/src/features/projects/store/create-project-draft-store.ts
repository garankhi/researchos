'use client';

import { create } from 'zustand';
import type { ProjectMemberRole } from '../types';

/**
 * The project creation draft.
 *
 * ## What a draft is
 *
 * The project creation flow has two steps, and the creator answers
 * questions in both of them before there is a project worth storing.
 * Writing each answer as it is given would mean the platform holds a
 * half-made project: a title with no roster, a roster with no
 * membership.
 *
 * So the wizard keeps everything on the client until the creator
 * presses **Create**. This store is that draft.
 *
 * ## Why a store rather than component state
 *
 * The steps are separate components, and the creator may jump between
 * them — the step buttons stay visible on purpose. A local `useState`
 * in the flow would have to be threaded through every step as props.
 * The store is the single place the draft lives.
 *
 * ## Why it is not persisted
 *
 * The draft lives in memory only, so it is gone on a reload and gone
 * when the tab is closed. That is deliberate: a half-finished draft in
 * `localStorage` is a stale record of a creator who may never come
 * back, and the server has no idea it exists.
 *
 * The consequence is that leaving the page costs the creator their
 * answers — so the flow warns them before they go.
 */

/**
 * The steps of the project creation flow, in order.
 *
 * Only the first one is mandatory: a project has to exist, but a
 * project with no roster is still a project.
 */
export type CreateProjectStep = 'info' | 'members';

/** The steps of the project creation flow, in order. */
export const CREATE_PROJECT_STEPS: CreateProjectStep[] = ['info', 'members'];

/**
 * The project's own information.
 *
 * The shape mirrors the create-project payload, so the values travel
 * from the form to the draft and on to the create call unchanged.
 *
 * The kind of project is carried as a plain string, because the form
 * holds a plain string: the cast to the API's union happens once, at
 * the create call, where the creator's choice is known to be good.
 */
export interface CreateProjectInfoValues {
  /** The project's display title. */
  title: string;
  /** The short code identifying the project. */
  code: string;
  /** The kind of project. */
  projectType: string;
  /** The group the project belongs to. Empty for a standalone project. */
  groupId: string;
  /** The research direction the project follows. Empty when none. */
  directionId: string;
  /** Where the money comes from, when the creator wrote it. */
  fundingSource: string;
  /** What the project is about, when the creator wrote it. */
  description: string;
  /** The budget, as the creator typed it. */
  budgetAmount: string;
  /** The first day of the project. */
  startDate: string;
  /** The last day of the project. */
  endDate: string;
}

/**
 * One member the creator added.
 *
 * The membership carries the role the creator chose, so the roster the
 * creator sees on the last step is the roster the project ends up with.
 *
 * The authority is not part of the draft: the creator becomes the
 * project's lead by creating it, so every added member is an ordinary
 * member.
 */
export interface CreateProjectMemberDraft {
  /** The id of the researcher to add. */
  userId: string;
  /**
   * The name of the researcher.
   *
   * The roster the creator reads is written in names, not in ids, so the
   * name the picker showed travels with the id. It is empty for a member
   * whose name the creator never picked.
   */
  fullName?: string;
  /** The role the researcher takes in the project. */
  role: ProjectMemberRole;
}

/**
 * The state of the draft.
 */
export interface CreateProjectDraftState {
  /**
   * The project's information.
   *
   * It is `null` until the creator fills the form in, so a draft that
   * has nothing in it is honestly empty.
   */
  info: CreateProjectInfoValues | null;
  /** The members the creator added. */
  members: CreateProjectMemberDraft[];
  /** The step the creator was on. */
  step: CreateProjectStep;
}
/**
 * The actions the draft offers.
 */
export interface CreateProjectDraftActions {
  /** Records the project's information. */
  setInfo: (values: CreateProjectInfoValues) => void;
  /** Adds a member. */
  addMember: (member: CreateProjectMemberDraft) => void;
  /** Removes a member. */
  removeMember: (index: number) => void;
  /** Moves to a step. */
  setStep: (step: CreateProjectStep) => void;
  /** Empties the draft, once the project has been created. */
  reset: () => void;
}

const emptyDraft: CreateProjectDraftState = {
  info: null,
  members: [],
  step: 'info',
};

/**
 * The information a draft starts with when a group is already chosen.
 *
 * The creator may arrive at the creation screen from a group, and then
 * the group is settled before the first keystroke — so the draft
 * records it, and the form opens with the group already selected.
 *
 * Everything else is empty. The title and the kind are still the
 * creator's to choose, so the draft does not pretend to be filled in.
 */
function seededDraft(groupId: string): CreateProjectDraftState {
  return {
    ...emptyDraft,
    info: {
      title: '',
      code: '',
      projectType: '',
      groupId,
      directionId: '',
      fundingSource: '',
      description: '',
      budgetAmount: '',
      startDate: '',
      endDate: '',
    },
  };
}

/**
 * The project creation draft store.
 *
 * The store is created per researcher rather than as a module-level
 * singleton, so two accounts in the same browser never share a draft:
 * one creator's answers cannot surface in another creator's flow.
 *
 * The draft lives in memory only. It is not persisted, so a reload
 * empties it — which is why the flow guards the page while there is
 * something to lose.
 *
 * @param userId The researcher the draft belongs to. The instance is
 * the namespace, so the id is not read here; it stays in the signature
 * because the call site creates the store per researcher.
 * @param groupId The group the project belongs to, when the creator
 * came from a group. The group is settled before the creator types
 * anything, so the draft starts with it chosen.
 */
export function createCreateProjectDraftStore(
  userId: string | undefined,
  groupId?: string,
) {
  // The instance is the namespace; the id only says which researcher
  // this one belongs to. Referenced so the parameter is not reported as
  // unused.
  void userId;

  return create<CreateProjectDraftState & CreateProjectDraftActions>()(
    (set) => ({
      ...(groupId ? seededDraft(groupId) : emptyDraft),

      setInfo: (values) => set({ info: values }),

      addMember: (member) =>
        set((state) => ({ members: [...state.members, member] })),

      removeMember: (index) =>
        set((state) => ({
          members: state.members.filter((_, i) => i !== index),
        })),

      setStep: (step) => set({ step }),

      reset: () => set({ ...emptyDraft }),
    }),
  );
}

/** The type of a draft store. */
export type CreateProjectDraftStore = ReturnType<
  typeof createCreateProjectDraftStore
>;
