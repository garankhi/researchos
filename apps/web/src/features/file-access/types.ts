import type {
  FileAccessRequestResponseDto,
  FileAccessRequestsControllerListBox,
  RequestableFileDto,
} from '@/lib/api/models';

export type FileRequest = FileAccessRequestResponseDto;
export type RequestsTab = FileAccessRequestsControllerListBox;
export type RequestActionKind = 'approve' | 'decline' | 'revoke' | 'withdraw';

export interface RequestAction {
  kind: RequestActionKind;
  targetId: string;
  request: FileRequest;
}

/** The caller's latest access request for a file. */
export interface MyFileAccessRequest {
  id: string;
  status: string;
}

/** A Private file the caller cannot download yet and may ask for. */
export interface RequestableFile {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  myRequest: MyFileAccessRequest | null;
}

export function mapRequestableFile(dto: RequestableFileDto): RequestableFile {
  return {
    id: dto.id,
    fileName: dto.fileName,
    mimeType: dto.mimeType,
    sizeBytes: dto.sizeBytes,
    myRequest: dto.myRequest
      ? { id: dto.myRequest.id, status: dto.myRequest.status }
      : null,
  };
}
