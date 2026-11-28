import type { RequestableFileDto } from '@/lib/api/models';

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
