import { HttpStatus, Injectable } from '@nestjs/common';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';

interface ShopifyTokenCache {
  accessToken: string;
  expiresAtMs: number;
}

const ELIGIBLE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
]);

@Injectable()
export class ShopifyFilesStorageProvider {
  private tokenCache: ShopifyTokenCache | null = null;

  private async getAccessToken(): Promise<string> {
    const env = getEnv();
    if (!env.SHOPIFY_STORE_DOMAIN || !env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET) {
      throw new DomainException(
        {
          code: 'SHOPIFY_NOT_CONFIGURED',
          message: 'Shopify store domain and client credentials are not configured.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    if (this.tokenCache && this.tokenCache.expiresAtMs - Date.now() > 60_000) {
      return this.tokenCache.accessToken;
    }

    const resp = await fetch(`https://${env.SHOPIFY_STORE_DOMAIN}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.SHOPIFY_CLIENT_ID,
        client_secret: env.SHOPIFY_CLIENT_SECRET,
        grant_type: 'client_credentials',
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!resp.ok) {
      throw new DomainException(
        {
          code: 'SHOPIFY_AUTH_FAILED',
          message: `Shopify client credentials auth failed (HTTP ${resp.status}).`,
          retryable: resp.status >= 500,
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const data = (await resp.json()) as { access_token: string; expires_in?: number };
    const ttlMs = (data.expires_in ?? 86400) * 1000;
    this.tokenCache = {
      accessToken: data.access_token,
      expiresAtMs: Date.now() + ttlMs,
    };
    return data.access_token;
  }

  private async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const env = getEnv();
    const token = await this.getAccessToken();
    const resp = await fetch(
      `https://${env.SHOPIFY_STORE_DOMAIN}/admin/api/${env.SHOPIFY_API_VERSION}/graphql.json`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': token,
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!resp.ok) {
      throw new DomainException(
        {
          code: 'SHOPIFY_GRAPHQL_ERROR',
          message: `Shopify GraphQL request failed (HTTP ${resp.status}).`,
          retryable: resp.status >= 500 || resp.status === 429,
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const json = (await resp.json()) as { data?: T; errors?: Array<{ message: string }> };
    if (json.errors?.length) {
      throw new DomainException(
        {
          code: 'SHOPIFY_GRAPHQL_ERRORS',
          message: json.errors.map((e) => e.message).join('; '),
          retryable: false,
        },
        HttpStatus.BAD_GATEWAY
      );
    }
    return json.data as T;
  }

  async uploadEligibleFile(params: {
    localAbsolutePath: string;
    filename: string;
    mimeType: string;
    altText?: string;
    isPublicEligible: boolean;
  }): Promise<{ shopifyFileId: string; publicUrl: string; sha256: string; fileSizeBytes: number }> {
    if (!params.isPublicEligible) {
      throw new DomainException(
        {
          code: 'SHOPIFY_ELIGIBILITY_DENIED',
          message: 'Private scripts and unpublished confidential assets cannot be uploaded to Shopify Files.',
          retryable: false,
        },
        HttpStatus.FORBIDDEN
      );
    }

    if (!ELIGIBLE_MIME_TYPES.has(params.mimeType)) {
      throw new DomainException(
        {
          code: 'SHOPIFY_UNSUPPORTED_MIME',
          message: `MIME type ${params.mimeType} is not eligible for Shopify Files upload.`,
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const buffer = await fs.readFile(params.localAbsolutePath);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const resource = params.mimeType.startsWith('video/') ? 'VIDEO' : 'IMAGE';

    // 1. stagedUploadsCreate
    const stagedData = await this.graphql<{
      stagedUploadsCreate: {
        stagedTargets: Array<{
          url: string;
          resourceUrl: string;
          parameters: Array<{ name: string; value: string }>;
        }>;
        userErrors: Array<{ field: string[]; message: string }>;
      };
    }>(
      `mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets { url resourceUrl parameters { name value } }
          userErrors { field message }
        }
      }`,
      {
        input: [
          {
            filename: params.filename,
            mimeType: params.mimeType,
            httpMethod: 'POST',
            resource,
            fileSize: String(buffer.length),
          },
        ],
      }
    );

    const target = stagedData.stagedUploadsCreate.stagedTargets[0];
    if (!target) {
      throw new DomainException(
        {
          code: 'SHOPIFY_STAGED_UPLOAD_FAILED',
          message:
            stagedData.stagedUploadsCreate.userErrors.map((e) => e.message).join('; ') ||
            'No staged target returned.',
          retryable: true,
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    // 2. Upload bytes to staged target
    const form = new FormData();
    for (const p of target.parameters) {
      form.append(p.name, p.value);
    }
    form.append('file', new Blob([buffer], { type: params.mimeType }), params.filename);

    const uploadResp = await fetch(target.url, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!uploadResp.ok) {
      throw new DomainException(
        {
          code: 'SHOPIFY_BINARY_UPLOAD_FAILED',
          message: `Staged binary upload failed (HTTP ${uploadResp.status}).`,
          retryable: true,
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    // 3. fileCreate
    const createData = await this.graphql<{
      fileCreate: {
        files: Array<{ id: string; fileStatus: string }>;
        userErrors: Array<{ field: string[]; message: string }>;
      };
    }>(
      `mutation fileCreate($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files { id fileStatus }
          userErrors { field message }
        }
      }`,
      {
        files: [
          {
            alt: params.altText ?? params.filename,
            contentType: resource,
            originalSource: target.resourceUrl,
          },
        ],
      }
    );

    const createdFile = createData.fileCreate.files[0];
    if (!createdFile) {
      throw new DomainException(
        {
          code: 'SHOPIFY_FILE_CREATE_FAILED',
          message:
            createData.fileCreate.userErrors.map((e) => e.message).join('; ') ||
            'Shopify fileCreate returned no file.',
          retryable: true,
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    // 4. Poll until READY or FAILED
    for (let i = 0; i < 15; i++) {
      const nodeData = await this.graphql<{
        node: {
          id: string;
          fileStatus: string;
          image?: { url: string };
          sources?: Array<{ url: string }>;
        } | null;
      }>(
        `query getFileStatus($id: ID!) {
          node(id: $id) {
            id
            ... on MediaImage { fileStatus image { url } }
            ... on Video { fileStatus sources { url } }
          }
        }`,
        { id: createdFile.id }
      );

      const status = nodeData.node?.fileStatus;
      if (status === 'READY') {
        const publicUrl =
          nodeData.node?.image?.url || nodeData.node?.sources?.[0]?.url || target.resourceUrl;
        return {
          shopifyFileId: createdFile.id,
          publicUrl,
          sha256,
          fileSizeBytes: buffer.length,
        };
      }
      if (status === 'FAILED') {
        throw new DomainException(
          {
            code: 'SHOPIFY_FILE_PROCESSING_FAILED',
            message: 'Shopify reported file processing FAILED.',
            retryable: false,
          },
          HttpStatus.BAD_GATEWAY
        );
      }
      await new Promise((r) => setTimeout(r, 1500));
    }

    throw new DomainException(
      {
        code: 'SHOPIFY_FILE_TIMEOUT',
        message: 'Timed out waiting for Shopify file to become READY.',
        retryable: true,
      },
      HttpStatus.GATEWAY_TIMEOUT
    );
  }
}
