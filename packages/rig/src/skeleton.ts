export interface BoneDefinition {
  readonly id: string;
  readonly parent: string | null;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
}

export interface SlotDefinition {
  readonly id: string;
  readonly bone: string;
  readonly z: number;
  readonly attachment: string;
}

export interface SkeletonDefinition {
  readonly id: string;
  readonly version: string;
  readonly designHeight: number;
  readonly bones: readonly BoneDefinition[];
  readonly slots: readonly SlotDefinition[];
}

export interface SkinAttachment {
  readonly sprite: string;
  readonly width: number;
  readonly height: number;
  readonly pivotX: number; // normalized [0, 1]
  readonly pivotY: number; // normalized [0, 1]
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly rotation?: number;
}

export interface SkinDefinition {
  readonly id: string;
  readonly skeleton: string; // exact `id@version`
  readonly attachments: Readonly<Record<string, SkinAttachment>>;
}

export class RigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RigValidationError';
  }
}

export function skeletonRef(skeleton: Pick<SkeletonDefinition, 'id' | 'version'>): string {
  return `${skeleton.id}@${skeleton.version}`;
}

export function assertRigCompatible(skeleton: SkeletonDefinition, skin: SkinDefinition): void {
  const expected = skeletonRef(skeleton);
  if (skin.skeleton !== expected) {
    throw new RigValidationError(
      `Skin "${skin.id}" targets skeleton "${skin.skeleton}", incompatible with "${expected}".`,
    );
  }
}

/**
 * Validates skeleton invariants per BR-M2-001 and returns bones in topological parent-first order.
 */
export function validateAndSortSkeleton(skeleton: SkeletonDefinition): readonly BoneDefinition[] {
  if (!skeleton.id || !skeleton.version) {
    throw new RigValidationError('Skeleton requires non-empty id and version.');
  }
  if (!Number.isFinite(skeleton.designHeight) || skeleton.designHeight <= 0) {
    throw new RigValidationError(`Invalid designHeight: ${skeleton.designHeight}`);
  }
  if (skeleton.bones.length === 0) {
    throw new RigValidationError('Skeleton must define at least one bone.');
  }

  const byId = new Map<string, BoneDefinition>();
  let rootCount = 0;

  for (const bone of skeleton.bones) {
    if (byId.has(bone.id)) {
      throw new RigValidationError(`Duplicate bone id "${bone.id}".`);
    }
    if (
      !Number.isFinite(bone.x) ||
      !Number.isFinite(bone.y) ||
      !Number.isFinite(bone.rotation) ||
      (bone.scaleX !== undefined && (!Number.isFinite(bone.scaleX) || bone.scaleX <= 0)) ||
      (bone.scaleY !== undefined && (!Number.isFinite(bone.scaleY) || bone.scaleY <= 0))
    ) {
      throw new RigValidationError(`Bone "${bone.id}" has invalid or negative transform.`);
    }
    if (bone.parent === null) {
      rootCount += 1;
    }
    byId.set(bone.id, bone);
  }

  if (rootCount !== 1) {
    throw new RigValidationError(`Skeleton must have exactly one root bone, found ${rootCount}.`);
  }

  for (const bone of skeleton.bones) {
    if (bone.parent !== null && !byId.has(bone.parent)) {
      throw new RigValidationError(
        `Bone "${bone.id}" references missing parent "${bone.parent}".`,
      );
    }
  }

  // Topological sort with cycle detection (DFS 3-color).
  const state = new Map<string, 0 | 1 | 2>();
  const ordered: BoneDefinition[] = [];

  const visit = (bone: BoneDefinition): void => {
    const s = state.get(bone.id) ?? 0;
    if (s === 2) return;
    if (s === 1) {
      throw new RigValidationError(`Cycle detected in bone hierarchy at "${bone.id}".`);
    }
    state.set(bone.id, 1);
    if (bone.parent !== null) {
      const parent = byId.get(bone.parent);
      if (parent !== undefined) {
        visit(parent);
      }
    }
    state.set(bone.id, 2);
    ordered.push(bone);
  };

  for (const bone of skeleton.bones) {
    visit(bone);
  }

  const slotIds = new Set<string>();
  for (const slot of skeleton.slots) {
    if (slotIds.has(slot.id)) {
      throw new RigValidationError(`Duplicate slot id "${slot.id}".`);
    }
    if (!byId.has(slot.bone)) {
      throw new RigValidationError(`Slot "${slot.id}" references missing bone "${slot.bone}".`);
    }
    if (!Number.isFinite(slot.z)) {
      throw new RigValidationError(`Slot "${slot.id}" has non-finite z order.`);
    }
    slotIds.add(slot.id);
  }

  return ordered;
}

export function sortSlotsByDrawOrder(slots: readonly SlotDefinition[]): readonly SlotDefinition[] {
  return [...slots].sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
}

/**
 * Default starter humanoid cutout skeleton (starter.humanoid@1.0.0) per docs/ANIMATION.md §2.
 * Origin (0, 0) at ground contact between feet; designHeight 900 px.
 */
export const STARTER_HUMANOID_SKELETON: SkeletonDefinition = {
  id: 'starter.humanoid',
  version: '1.0.0',
  designHeight: 900,
  bones: [
    { id: 'root', parent: null, x: 0, y: 0, rotation: 0 },
    { id: 'pelvis', parent: 'root', x: 0, y: -330, rotation: 0 },
    { id: 'torso', parent: 'pelvis', x: 0, y: -20, rotation: 0 },
    { id: 'neck', parent: 'torso', x: 0, y: -260, rotation: 0 },
    { id: 'head', parent: 'neck', x: 0, y: -36, rotation: 0 },
    { id: 'arm-l', parent: 'torso', x: -102, y: -222, rotation: 0 },
    { id: 'forearm-l', parent: 'arm-l', x: 0, y: 120, rotation: 0 },
    { id: 'hand-l', parent: 'forearm-l', x: 0, y: 112, rotation: 0 },
    { id: 'arm-r', parent: 'torso', x: 102, y: -222, rotation: 0 },
    { id: 'forearm-r', parent: 'arm-r', x: 0, y: 120, rotation: 0 },
    { id: 'hand-r', parent: 'forearm-r', x: 0, y: 112, rotation: 0 },
    { id: 'thigh-l', parent: 'pelvis', x: -50, y: 12, rotation: 0 },
    { id: 'shin-l', parent: 'thigh-l', x: 0, y: 148, rotation: 0 },
    { id: 'foot-l', parent: 'shin-l', x: 0, y: 146, rotation: 0 },
    { id: 'thigh-r', parent: 'pelvis', x: 50, y: 12, rotation: 0 },
    { id: 'shin-r', parent: 'thigh-r', x: 0, y: 148, rotation: 0 },
    { id: 'foot-r', parent: 'shin-r', x: 0, y: 146, rotation: 0 },
  ],
  slots: [
    { id: 'arm-l-upper', bone: 'arm-l', z: 5, attachment: 'arm-upper' },
    { id: 'arm-l-lower', bone: 'forearm-l', z: 6, attachment: 'arm-lower' },
    { id: 'hand-l', bone: 'hand-l', z: 7, attachment: 'hand' },
    { id: 'thigh-l', bone: 'thigh-l', z: 10, attachment: 'thigh' },
    { id: 'shin-l', bone: 'shin-l', z: 11, attachment: 'shin' },
    { id: 'foot-l', bone: 'foot-l', z: 12, attachment: 'foot' },
    { id: 'thigh-r', bone: 'thigh-r', z: 14, attachment: 'thigh' },
    { id: 'shin-r', bone: 'shin-r', z: 15, attachment: 'shin' },
    { id: 'foot-r', bone: 'foot-r', z: 16, attachment: 'foot' },
    { id: 'body', bone: 'torso', z: 20, attachment: 'body' },
    { id: 'neck', bone: 'neck', z: 24, attachment: 'neck' },
    { id: 'head-base', bone: 'head', z: 30, attachment: 'head-base' },
    { id: 'eyes', bone: 'head', z: 32, attachment: 'eyes-open' },
    { id: 'brows', bone: 'head', z: 34, attachment: 'brows-neutral' },
    { id: 'mouth', bone: 'head', z: 36, attachment: 'mouth-rest' },
    { id: 'arm-r-upper', bone: 'arm-r', z: 40, attachment: 'arm-upper' },
    { id: 'arm-r-lower', bone: 'forearm-r', z: 41, attachment: 'arm-lower' },
    { id: 'hand-r', bone: 'hand-r', z: 42, attachment: 'hand' },
  ],
};
