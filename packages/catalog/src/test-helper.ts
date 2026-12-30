import { parseAssetRef } from './manifest.js';

export function parseAndValidateRef(ref: string): boolean {
  return parseAssetRef(ref) !== null;
}
