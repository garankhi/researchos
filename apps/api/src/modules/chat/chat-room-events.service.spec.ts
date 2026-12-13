import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import type { ChatGateway } from './chat.gateway.js';
import { ChatRoomEventsService } from './chat-room-events.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CONV_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeHarness() {
  const gateway = {
    joinUserToConversation: vi.fn().mockResolvedValue(undefined),
    removeUserFromConversation: vi.fn().mockResolvedValue(undefined),
  };
  const service = new ChatRoomEventsService(
    gateway as unknown as ChatGateway,
  );
  return { service, gateway };
}

describe('ChatRoomEventsService', () => {
  it('joins the member to the conversation room on add', () => {
    const { service, gateway } = makeHarness();

    service.announceMemberAdded(USER_ID, CONV_ID);

    expect(gateway.joinUserToConversation).toHaveBeenCalledWith(
      USER_ID,
      CONV_ID,
    );
    expect(gateway.removeUserFromConversation).not.toHaveBeenCalled();
  });

  it('removes the member from the conversation room on removal', () => {
    const { service, gateway } = makeHarness();

    service.announceMemberRemoved(USER_ID, CONV_ID);

    expect(gateway.removeUserFromConversation).toHaveBeenCalledWith(
      USER_ID,
      CONV_ID,
    );
    expect(gateway.joinUserToConversation).not.toHaveBeenCalled();
  });

  it('swallows a gateway failure so the committed write still succeeds', async () => {
    const { service, gateway } = makeHarness();
    gateway.joinUserToConversation.mockRejectedValue(new Error('socket down'));

    // The announcement is fire-and-forget: it must neither throw nor
    // leave an unhandled rejection behind.
    expect(() => service.announceMemberAdded(USER_ID, CONV_ID)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();

    expect(gateway.joinUserToConversation).toHaveBeenCalledTimes(1);
  });
});
