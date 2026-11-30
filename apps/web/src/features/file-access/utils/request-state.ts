import type { RequestableFile } from '../types';

export type RequestState = 'none' | 'pending' | 'declined' | 'revoked';

/**
 * What the reader's last request means for a file they still cannot
 * download.
 *
 * The API lists a file here only while the caller has no access to it, so
 * an `APPROVED` request on a listed file means the access was taken back.
 * A withdrawn or cancelled request leaves nothing for the reader to know.
 */
export function requestState({ myRequest }: RequestableFile): RequestState {
  switch (myRequest?.status) {
    case 'PENDING':
      return 'pending';
    case 'DECLINED':
      return 'declined';
    case 'APPROVED':
      return 'revoked';
    default:
      return 'none';
  }
}

/** A pending request is already with the owner, so it is not sent again. */
export function canRequest(file: RequestableFile): boolean {
  return requestState(file) !== 'pending';
}
