import { HttpStatus, Injectable } from '@nestjs/common';
import { MAX_CHAT_CONVERSATION_TITLE_LENGTH } from '@researchos/chat';
import {
  ChatConversationType,
  ChatParticipantRole,
  Prisma,
} from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';

/**
 * The container a conversation is provisioned for.
 *
 * A group and a project both own exactly one GROUP conversation, kept in
 * `chat_conversations.group_id` or `chat_conversations.project_id`. The two
 * scopes behave the same way, so every method takes the scope and reads the
 * matching column through `scopeColumn`.
 */
export type ChatScope = 'GROUP' | 'PROJECT';

export interface EnsureScopeConversationInput {
  scope: ChatScope;
  scopeId: string;
  title: string;
  /** Participants that become OWNERs. The first one is the room's creator. */
  ownerIds: string[];
  /** Participants that become MEMBERs. An id already in ownerIds is skipped. */
  memberIds: string[];
}

/**
 * Provisions and maintains the conversation of a research group or project.
 *
 * Every method runs inside the caller's transaction: the room is changed in
 * the same transaction as the membership change that caused it, so a group
 * membership and the matching chat participant commit together or not at
 * all. That is why the methods take a `Prisma.TransactionClient` instead of
 * opening their own transaction.
 */
@Injectable()
export class ChatProvisioningService {
  /**
   * Finds the scope's conversation, creating it (with its participants) when
   * it does not exist yet.
   *
   * Idempotent: the room is found by its scope column, and the participants
   * are inserted with `skipDuplicates`, so running it twice changes nothing.
   *
   * The creator is the first owner. If the input carries no owner at all the
   * room would have no owner to create it, so that is refused; a scope with
   * no members is simply a room with no participants.
   */
  async ensureScopeConversation(
    tx: Prisma.TransactionClient,
    input: EnsureScopeConversationInput,
  ): Promise<string> {
    const { scope, scopeId } = input;
    const ownerIds = [...new Set(input.ownerIds)];
    const memberIds = input.memberIds.filter((id) => !ownerIds.includes(id));

    if (ownerIds.length === 0) {
      // created_by is NOT NULL and the room would be left without an OWNER,
      // which removeParticipant and setRole could never repair.
      throw new CodedHttpException(
        domainErrorCodes.chat.ownerRequired,
        HttpStatus.BAD_REQUEST,
      );
    }

    const existingId = await this.conversationIdFor(tx, scope, scopeId);
    if (existingId) {
      return existingId;
    }

    // The create is guarded by the partial unique indexes as well: a room
    // provisioned concurrently by another transaction makes this insert
    // fail with a P2002, and the caller's transaction retries or rolls back
    // rather than creating a second room.

    const created = await tx.chat_conversations.create({
      data: {
        type: ChatConversationType.GROUP,
        title: truncateTitle(input.title),
        created_by: ownerIds[0]!,
        ...scopeColumns(scope, scopeId),
        chat_conversation_participants: {
          create: [
            ...ownerIds.map((userId) => ({
              user_id: userId,
              role: ChatParticipantRole.OWNER,
            })),
            ...memberIds.map((userId) => ({
              user_id: userId,
              role: ChatParticipantRole.MEMBER,
            })),
          ],
        },
      },
      select: { id: true },
    });

    return created.id;
  }

  /** Inserts a MEMBER participant, doing nothing when it already exists. */
  async addParticipant(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
    userId: string,
  ): Promise<void> {
    const conversationId = await this.requireConversationId(
      tx,
      scope,
      scopeId,
    );

    await tx.chat_conversation_participants.createMany({
      data: [
        {
          conversation_id: conversationId,
          user_id: userId,
          role: ChatParticipantRole.MEMBER,
        },
      ],
      skipDuplicates: true,
    });
  }

  /**
   * Deletes a participant, but never the last OWNER.
   *
   * A room without an owner could not be managed any more (nobody could add,
   * remove or rename), so the removal of its last owner is refused with the
   * same code the HTTP side uses for that case.
   */
  async removeParticipant(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
    userId: string,
  ): Promise<void> {
    const conversation = await this.requireConversation(tx, scope, scopeId);

    const target = await tx.chat_conversation_participants.findUnique({
      where: {
        conversation_id_user_id: {
          conversation_id: conversation.id,
          user_id: userId,
        },
      },
      select: { role: true },
    });
    if (!target) {
      return;
    }

    if (target.role === ChatParticipantRole.OWNER) {
      const ownerCount = await tx.chat_conversation_participants.count({
        where: {
          conversation_id: conversation.id,
          role: ChatParticipantRole.OWNER,
        },
      });
      if (ownerCount <= 1) {
        throw new CodedHttpException(
          domainErrorCodes.chat.cannotRemoveLastOwner,
          HttpStatus.CONFLICT,
        );
      }
    }

    await tx.chat_conversation_participants.delete({
      where: {
        conversation_id_user_id: {
          conversation_id: conversation.id,
          user_id: userId,
        },
      },
    });
    await this.touch(tx, conversation.id);
  }

  /**
   * Promotes or demotes a participant.
   *
   * Demoting the last OWNER is refused for the same reason removing it would
   * be: the room would be left without an owner. Promoting creates the
   * participant when it is not there yet, because a leader who was not a
   * participant should end up as one.
   */
  async setRole(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
    userId: string,
    role: 'OWNER' | 'MEMBER',
  ): Promise<void> {
    const conversation = await this.requireConversation(tx, scope, scopeId);
    const nextRole =
      role === 'OWNER'
        ? ChatParticipantRole.OWNER
        : ChatParticipantRole.MEMBER;

    const target = await tx.chat_conversation_participants.findUnique({
      where: {
        conversation_id_user_id: {
          conversation_id: conversation.id,
          user_id: userId,
        },
      },
      select: { role: true },
    });

    if (!target) {
      await tx.chat_conversation_participants.create({
        data: {
          conversation_id: conversation.id,
          user_id: userId,
          role: nextRole,
        },
      });
      await this.touch(tx, conversation.id);
      return;
    }

    if (
      target.role === ChatParticipantRole.OWNER &&
      nextRole === ChatParticipantRole.MEMBER
    ) {
      const ownerCount = await tx.chat_conversation_participants.count({
        where: {
          conversation_id: conversation.id,
          role: ChatParticipantRole.OWNER,
        },
      });
      if (ownerCount <= 1) {
        throw new CodedHttpException(
          domainErrorCodes.chat.cannotRemoveLastOwner,
          HttpStatus.CONFLICT,
        );
      }
    }

    if (target.role !== nextRole) {
      await tx.chat_conversation_participants.update({
        where: {
          conversation_id_user_id: {
            conversation_id: conversation.id,
            user_id: userId,
          },
        },
        data: { role: nextRole },
      });
      await this.touch(tx, conversation.id);
    }
  }

  /**
   * Archives the scope's conversation.
   *
   * Archiving is a soft delete: the room and its messages stay, the room
   * leaves the active lists, and no new message may be sent. Doing nothing
   * when the scope has no room keeps it safe to call from a delete path that
   * never provisioned one.
   */
  async archiveScopeConversation(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
  ): Promise<void> {
    const conversationId = await this.conversationIdFor(tx, scope, scopeId);
    if (!conversationId) {
      return;
    }

    const now = new Date();
    await tx.chat_conversations.update({
      where: { id: conversationId },
      data: { archived_at: now, updated_at: now },
    });
  }

  /** The scope's conversation id, or null when the scope has no room yet. */
  async conversationIdFor(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
  ): Promise<string | null> {
    const conversation = await tx.chat_conversations.findFirst({
      where: scopeColumns(scope, scopeId),
      select: { id: true },
    });

    return conversation?.id ?? null;
  }

  private async requireConversation(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
  ): Promise<{ id: string; archived_at: Date | null }> {
    const conversation = await tx.chat_conversations.findFirst({
      where: scopeColumns(scope, scopeId),
      select: { id: true, archived_at: true },
    });
    if (!conversation) {
      throw new CodedHttpException(
        domainErrorCodes.chat.conversationNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    return conversation;
  }

  private async requireConversationId(
    tx: Prisma.TransactionClient,
    scope: ChatScope,
    scopeId: string,
  ): Promise<string> {
    const conversation = await this.requireConversation(tx, scope, scopeId);

    return conversation.id;
  }

  /**
   * Bumps `updated_at` so the conversation list re-sorts after a membership
   * change, the same way ChatService does after a participant change.
   */
  private async touch(
    tx: Prisma.TransactionClient,
    conversationId: string,
  ): Promise<void> {
    await tx.chat_conversations.update({
      where: { id: conversationId },
      data: { updated_at: new Date() },
    });
  }
}

/**
 * The scope column of a conversation, as a Prisma filter.
 *
 * Only one of the two columns is ever set, which the database enforces with
 * a check constraint, so the filter names exactly one.
 */
function scopeColumns(
  scope: ChatScope,
  scopeId: string,
): { group_id: string } | { project_id: string } {
  return scope === 'GROUP' ? { group_id: scopeId } : { project_id: scopeId };
}

/**
 * Cuts a title to the column's length. The column is varchar(120), so a long
 * group name or project title would otherwise make the insert fail.
 */
function truncateTitle(title: string): string {
  return title.slice(0, MAX_CHAT_CONVERSATION_TITLE_LENGTH);
}
