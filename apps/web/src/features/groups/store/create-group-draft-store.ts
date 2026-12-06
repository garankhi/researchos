'use client';

import { create } from 'zustand';

/**
 * The group creation draft.
 *
 * ## What a draft is
 *
 * The group creation flow has three steps, and the creator answers
 * questions in all of them before there is a group worth storing.
 * Writing each answer as it is given would mean the platform holds a
 * half-made group: a name with no direction, a direction with no
 * roster.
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
 * The steps of the group creation flow, in order.
 *
 * Only the first one is mandatory: the group itself has to exist, but a
 * group with no direction and no roster is still a group.
 */
export type CreateGroupStep = 'info' | 'directions' | 'members';

/** The steps of the group creation flow, in order. */
export const CREATE_GROUP_STEPS: CreateGroupStep[] = [
  'info',
  'directions',
  'members',
];

/**
 * The steps the creator may skip.
 *
 * The information step is not in the list — it is the mandatory one.
 */
export const OPTIONAL_CREATE_GROUP_STEPS: CreateGroupStep[] = [
  'directions',
  'members',
];

/**
 * The group's own information.
 *
 * The shape matches the create-group payload, so the values travel from
 * the form to the draft and on to the create call unchanged.
 */
export interface CreateGroupInfoValues {
  /** The short code identifying the group. */
  code: string;
  /** The group's display name. */
  name: string;
  /** The group's research scope, when the creator wrote one. */
  description: string;
}

/**
 * One research direction the creator published.
 *
 * A direction points at one taxonomy topic, so it carries the topic id
 * and the topic's name — the id is what the create call needs, and the
 * name is what the creator reads.
 */
export interface CreateGroupDirectionDraft {
  /** The direction's title. */
  title: string;
  /** The direction's details, when the creator wrote any. */
  description: string;
  /** The taxonomy topic the direction points at, if any. */
  topicId: string | null;
  /** The name of the picked topic. */
  topicName: string;
}

/**
 * One member the creator added.
 *
 * The membership carries the role the creator chose, so the roster the
 * creator sees on the last step is the roster the group ends up with.
 */
export interface CreateGroupMemberDraft {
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
  /** The role the researcher takes in the group. */
  role: 'MEMBER' | 'GROUP_LEADER';
}

/**
 * The state of the draft.
 */
export interface CreateGroupDraftState {
  /**
   * The group's information.
   *
   * It is `null` until the creator fills the form in, so a draft that
   * has nothing in it is honestly empty.
   */
  info: CreateGroupInfoValues | null;
  /** The research directions the creator published. */
  directions: CreateGroupDirectionDraft[];
  /** The members the creator added. */
  members: CreateGroupMemberDraft[];
  /** The step the creator was on. */
  step: CreateGroupStep;
}

/**
 * The actions the draft offers.
 */
export interface CreateGroupDraftActions {
  /** Records the group's information. */
  setInfo: (values: CreateGroupInfoValues) => void;
  /** Adds a research direction. */
  addDirection: (direction: CreateGroupDirectionDraft) => void;
  /** Removes a research direction. */
  removeDirection: (index: number) => void;
  /** Adds a member. */
  addMember: (member: CreateGroupMemberDraft) => void;
  /** Removes a member. */
  removeMember: (index: number) => void;
  /** Moves to a step. */
  setStep: (step: CreateGroupStep) => void;
  /** Empties the draft, once the group has been created. */
  reset: () => void;
}

const emptyDraft: CreateGroupDraftState = {
  info: null,
  directions: [],
  members: [],
  step: 'info',
};

/**
 * The group creation draft store.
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
 */
export function createCreateGroupDraftStore(userId: string | undefined) {
  // The instance is the namespace; the id only says which researcher
  // this one belongs to. Referenced so the parameter is not reported as
  // unused.
  void userId;

  return create<CreateGroupDraftState & CreateGroupDraftActions>()((set) => ({
    ...emptyDraft,

    setInfo: (values) => set({ info: values }),

    addDirection: (direction) =>
      set((state) => ({ directions: [...state.directions, direction] })),

    removeDirection: (index) =>
      set((state) => ({
        directions: state.directions.filter((_, i) => i !== index),
      })),

    addMember: (member) =>
      set((state) => ({ members: [...state.members, member] })),

    removeMember: (index) =>
      set((state) => ({
        members: state.members.filter((_, i) => i !== index),
      })),

    setStep: (step) => set({ step }),

    reset: () => set({ ...emptyDraft }),
  }));
}

/** The type of a draft store. */
export type CreateGroupDraftStore = ReturnType<
  typeof createCreateGroupDraftStore
>;
