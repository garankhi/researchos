import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { ChatAttachmentSweeper } from './chat-attachment-sweeper.service.js';
import { ChatAttachmentsController } from './chat-attachments.controller.js';
import { ChatAttachmentsService } from './chat-attachments.service.js';
import { ChatController } from './chat.controller.js';
import { ChatGateway } from './chat.gateway.js';
import { ChatProvisioningService } from './chat-provisioning.service.js';
import { ChatRoomEventsService } from './chat-room-events.service.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [IdentityModule, StorageModule],
  controllers: [ChatController, ChatAttachmentsController],
  providers: [
    ChatService,
    ChatProvisioningService,
    ChatRoomEventsService,
    ChatAttachmentsService,
    ChatAttachmentSweeper,
    ChatGateway,
  ],
  // ChatRoomEventsService is exported so a group or project write can
  // announce the membership change on the chat socket after it commits.
  exports: [ChatService, ChatProvisioningService, ChatRoomEventsService],
})
export class ChatModule {}
