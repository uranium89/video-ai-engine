import { Ajv2020 } from 'ajv/dist/2020.js';

export type AssetKind =
  | 'background'
  | 'character'
  | 'prop'
  | 'effect'
  | 'motion'
  | 'font'
  | 'template'
  | 'audio';

export interface AssetBounds {
  readonly width: number;
  readonly height: number;
}

export interface AssetAnchor {
  readonly x: number;
  readonly y: number;
}

export interface PackAssetRecord {
  readonly id: string;
  readonly version: string;
  readonly kind: AssetKind;
  readonly tags: readonly string[];
  readonly styleFamily: string;
  readonly source: readonly string[];
  readonly thumbnail?: string;
  readonly skeleton?: string;
  readonly rightsId: string;
  readonly bounds?: AssetBounds;
  readonly anchor?: AssetAnchor;
}

export interface PackRightsRecord {
  readonly id: string;
  readonly origin: 'original' | 'third-party';
  readonly creator: string;
  readonly license: string;
  readonly proof: string;
  readonly commercialVideo: boolean;
  readonly redistributeSource: boolean;
  readonly redistributeRuntime: boolean;
  readonly attribution: string;
}

export interface PackDependency {
  readonly id: string;
  readonly version: string;
}

export interface PackManifest {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly version: string;
  readonly dependencies: readonly PackDependency[];
  readonly assets: readonly PackAssetRecord[];
  readonly rights: readonly PackRightsRecord[];
}

export interface DistAssetFile {
  readonly path: string; // relative to pack root, e.g. dist/assets/<sha256>.png
  readonly sha256: string;
  readonly bytes: number;
}

export interface DistCatalogManifest {
  readonly schemaVersion: 1;
  readonly packId: string;
  readonly packVersion: string;
  readonly files: Readonly<Record<string, DistAssetFile>>; // keyed by asset ref `id@version`
}

export interface ParsedAssetRef {
  readonly id: string;
  readonly version: string;
  readonly ref: string;
}

const EXACT_REF_RE = /^([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+)@([0-9]+\.[0-9]+\.[0-9]+)$/;
const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;

export function parseAssetRef(ref: string): ParsedAssetRef | null {
  const m = EXACT_REF_RE.exec(ref);
  if (!m || m[1] === undefined || m[2] === undefined) return null;
  return { id: m[1], version: m[2], ref };
}

export function isExactSemver(version: string): boolean {
  return SEMVER_RE.test(version);
}

const packManifestSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'version', 'dependencies', 'assets', 'rights'],
  properties: {
    schemaVersion: { const: 1 },
    id: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,63}$' },
    version: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$' },
    dependencies: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'version'],
        properties: {
          id: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,63}$' },
          version: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$' },
        },
      },
    },
    assets: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'version', 'kind', 'tags', 'styleFamily', 'source', 'rightsId'],
        properties: {
          id: { type: 'string', pattern: '^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$' },
          version: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$' },
          kind: {
            enum: ['background', 'character', 'prop', 'effect', 'motion', 'font', 'template', 'audio'],
          },
          tags: { type: 'array', items: { type: 'string', minLength: 1 } },
          styleFamily: { type: 'string', minLength: 1 },
          source: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
          thumbnail: { type: 'string', minLength: 1 },
          skeleton: {
            type: 'string',
            pattern: '^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+@[0-9]+\\.[0-9]+\\.[0-9]+$',
          },
          rightsId: { type: 'string', minLength: 1 },
          bounds: {
            type: 'object',
            additionalProperties: false,
            required: ['width', 'height'],
            properties: {
              width: { type: 'integer', minimum: 1, maximum: 4096 },
              height: { type: 'integer', minimum: 1, maximum: 4096 },
            },
          },
          anchor: {
            type: 'object',
            additionalProperties: false,
            required: ['x', 'y'],
            properties: {
              x: { type: 'number', minimum: 0, maximum: 1 },
              y: { type: 'number', minimum: 0, maximum: 1 },
            },
          },
        },
      },
    },
    rights: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'origin',
          'creator',
          'license',
          'proof',
          'commercialVideo',
          'redistributeSource',
          'redistributeRuntime',
          'attribution',
        ],
        properties: {
          id: { type: 'string', minLength: 1 },
          origin: { enum: ['original', 'third-party'] },
          creator: { type: 'string', minLength: 1 },
          license: { type: 'string', minLength: 1 },
          proof: { type: 'string', minLength: 1 },
          commercialVideo: { type: 'boolean' },
          redistributeSource: { type: 'boolean' },
          redistributeRuntime: { type: 'boolean' },
          attribution: { type: 'string' },
        },
      },
    },
  },
} as const;

const distCatalogSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'packId', 'packVersion', 'files'],
  properties: {
    schemaVersion: { const: 1 },
    packId: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,63}$' },
    packVersion: { type: 'string', pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$' },
    files: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'sha256', 'bytes'],
        properties: {
          path: { type: 'string', minLength: 1 },
          sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          bytes: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
} as const;

const ajv = new Ajv2020({ strict: true, allErrors: true, coerceTypes: false, useDefaults: false });
export const validatePackManifest = ajv.compile<PackManifest>(packManifestSchema);
export const validateDistCatalog = ajv.compile<DistCatalogManifest>(distCatalogSchema);
