import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export { inspectWebp, removeWebpMetadata, type WebpContent } from './webp.js';

export interface UploadRequest {
  key: string;
  contentType: string;
  sizeBytes: number;
  /** Hex SHA-256 of the entire object, as stored by ResearchOS. */
  sha256: string;
}

export interface PresignedUpload {
  url: string;
  /** Send these exact headers with the PUT request. */
  headers: Record<string, string>;
}

export interface ObjectMetadata {
  sizeBytes: number;
  contentType?: string;
  /** Full-object hex SHA-256, when available from the provider. */
  sha256?: string;
}

export interface StorageAdapter {
  createUploadUrl(request: UploadRequest): Promise<PresignedUpload>;
  /** Deleting a missing object succeeds. */
  deleteObject(key: string, signal?: AbortSignal): Promise<void>;
  headObject(key: string, signal?: AbortSignal): Promise<ObjectMetadata | null>;
  /** The caller owns the stream and compares its digest with application metadata. */
  getObject(key: string, signal?: AbortSignal): Promise<Readable>;
  putObject(
    key: string,
    body: Uint8Array,
    contentType: string,
    options?: { overwrite?: boolean },
  ): Promise<ObjectMetadata>;
}

export class StorageObjectNotFoundError extends Error {
  constructor(cause: unknown) {
    super('The storage object was not found', { cause });
    this.name = 'StorageObjectNotFoundError';
  }
}

const uploadUrlTtlSeconds = 300;
const checksumHeader = 'x-amz-checksum-sha256';

export function createS3Storage(
  env: NodeJS.ProcessEnv = process.env,
): S3Storage {
  const bucket = env.S3_BUCKET?.trim();
  const region = env.S3_REGION?.trim();
  if (!bucket || !region) {
    throw new Error('S3_BUCKET and S3_REGION are required');
  }

  const endpoint = env.S3_ENDPOINT?.trim() || undefined;
  if (endpoint) {
    const url = URL.parse(endpoint);
    if (
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        'S3_ENDPOINT must be an HTTP(S) URL without credentials, query or fragment',
      );
    }
  }

  const accessKeyId = env.S3_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY;
  if (
    (endpoint || accessKeyId || secretAccessKey) &&
    (!accessKeyId || !secretAccessKey)
  ) {
    throw new Error(
      'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together for custom S3 configuration',
    );
  }

  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle: Boolean(endpoint),
    credentials:
      accessKeyId && secretAccessKey
        ? { accessKeyId, secretAccessKey }
        : undefined,
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });

  // The API can reach S3 on an internal address (a Docker service name, for
  // example) while the browser needs a public one. Presigned URLs are signed
  // for the endpoint the client will actually call, so a second client is
  // created when S3_PUBLIC_ENDPOINT differs from S3_ENDPOINT.
  const publicEndpoint = env.S3_PUBLIC_ENDPOINT?.trim() || undefined;
  let presignClient = client;
  if (publicEndpoint && publicEndpoint !== endpoint) {
    const url = URL.parse(publicEndpoint);
    if (
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        'S3_PUBLIC_ENDPOINT must be an HTTP(S) URL without credentials, query or fragment',
      );
    }
    presignClient = new S3Client({
      region,
      endpoint: publicEndpoint,
      forcePathStyle: true,
      credentials:
        accessKeyId && secretAccessKey
          ? { accessKeyId, secretAccessKey }
          : undefined,
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  }
  return new S3Storage(client, bucket, presignClient);
}

class S3Storage implements StorageAdapter {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    /** Used only to sign URLs that a browser or other client will call. */
    private readonly presignClient: S3Client = client,
  ) {}

  createDownloadUrl(key: string, fileName: string): Promise<string> {
    return getSignedUrl(
      this.presignClient,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${fileName}"`,
      }),
      { expiresIn: 900 },
    );
  }

  async createUploadUrl({
    key,
    contentType,
    sizeBytes,
    sha256,
  }: UploadRequest): Promise<PresignedUpload> {
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
      throw new Error('Upload size must be a positive integer');
    }
    if (!/^[a-f\d]{64}$/i.test(sha256)) {
      throw new Error('Upload SHA-256 must be a 64-character hex digest');
    }
    const checksum = Buffer.from(sha256, 'hex').toString('base64');
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentLength: sizeBytes,
      ContentType: contentType,
      ChecksumSHA256: checksum,
      IfNoneMatch: '*',
    });

    const url = await getSignedUrl(this.presignClient, command, {
      expiresIn: uploadUrlTtlSeconds,
      signableHeaders: new Set(['content-length', 'content-type', 'if-none-match']),
      unhoistableHeaders: new Set([checksumHeader]),
    });

    return {
      url,
      // Browsers set the signed Content-Length from the File or Blob body.
      headers: {
        'content-type': contentType,
        'if-none-match': '*',
        [checksumHeader]: checksum,
      },
    };
  }

  async deleteObject(key: string, signal?: AbortSignal): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: signal },
      );
    } catch (error) {
      if (!isObjectNotFound(error)) throw error;
    }
  }

  async headObject(key: string, signal?: AbortSignal): Promise<ObjectMetadata | null> {
    let result;
    try {
      result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ChecksumMode: 'ENABLED',
        }),
        { abortSignal: signal },
      );
    } catch (error) {
      if (isObjectNotFound(error)) {
        return null;
      }
      throw error;
    }
    if (result.ContentLength === undefined) {
      throw new Error('S3 did not return the object size');
    }

    // A multipart composite checksum is not the hash of the complete file.
    const checksum =
      result.ChecksumType !== 'COMPOSITE' && result.ChecksumSHA256
        ? Buffer.from(result.ChecksumSHA256, 'base64')
        : undefined;
    return {
      sizeBytes: result.ContentLength,
      contentType: result.ContentType,
      sha256: checksum?.length === 32 ? checksum.toString('hex') : undefined,
    };
  }

  async getObject(key: string, signal?: AbortSignal): Promise<Readable> {
    try {
      const { Body } = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ChecksumMode: 'ENABLED',
        }),
        { abortSignal: signal },
      );
      if (!(Body instanceof Readable)) {
        throw new Error('S3 did not return a readable object body');
      }
      return Body;
    } catch (error) {
      if (isObjectNotFound(error)) {
        throw new StorageObjectNotFoundError(error);
      }
      throw error;
    }
  }

  async putObject(
    key: string,
    body: Uint8Array,
    contentType: string,
    { overwrite = false } = {},
  ): Promise<ObjectMetadata> {
    const checksum = createHash('sha256').update(body).digest();
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ChecksumSHA256: checksum.toString('base64'),
        IfNoneMatch: overwrite ? undefined : '*',
      }),
    );
    return {
      sizeBytes: body.byteLength,
      contentType,
      sha256: checksum.toString('hex'),
    };
  }
}

function isObjectNotFound(error: unknown): boolean {
  return error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404;
}
