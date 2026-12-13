import { Injectable, Logger } from '@nestjs/common';
import { ChatGateway } from './chat.gateway.js';

/**
 * Side effects on the chat socket after a membership change has committed.
 *
 * The group and project services change membership inside a database
 * transaction, and a socket event must never be emitted from inside one:
 * a rolled-back transaction would already have told the clients, and a
 * slow emit would hold the transaction open. So the services call this
 * service *after* `$transaction` resolves, and it is the only place that
 * knows how a membership change maps onto the chat gateway.
 *
 * Announcements are fire-and-forget: a socket failure must not fail the
 * HTTP request whose database work has already committed.
 */
@Injectable()
export class ChatRoomEventsService {
  private readonly logger = new Logger(ChatRoomEventsService.name);

  constructor(private readonly chatGateway: ChatGateway) {}

  /** A person joined the group or project: their sockets join the room. */
  announceMemberAdded(userId: string, conversationId: string): void {
    void this.chatGateway
      .joinUserToConversation(userId, conversationId)
      .catch((error: unknown) => this.logFailure('add', error));
  }

  /** A person left: their sockets leave the room. */
  announceMemberRemoved(userId: string, conversationId: string): void {
    void this.chatGateway
      .removeUserFromConversation(userId, conversationId)
      .catch((error: unknown) => this.logFailure('remove', error));
  }

  private logFailure(action: 'add' | 'remove', error: unknown): void {
    // A membership change that committed is not undone by a socket
    // failure, so the error is logged rather than rethrown.
    this.logger.warn(
      `Could not announce chat member ${action}: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    );
  }
}
