# ADR-006 — Weighted clothing meshes for starter presenters

Approved scope, 2027-01-01. Applies to both starter presenter skins at 2.0.0.

The existing FK evaluator supports direct frame access, hand switches, dialogue
and the twelve motion presets. Reauthoring clips on a continuously ticking
armature would also require reproducing pose blending during out-of-order
chunk rendering. A procedural grid alone offers no independent bone weights.

Retain FK for timing and world transforms. Build a local DragonBones armature
per cached texture strip with a base and weighted helper bones. Use the verified
atlas rectangle as the texture region. Set every helper offset from the sampled
pose, advance by zero seconds with no shared ticker, and copy the displacement
before processing another limb. Keep procedural folds and the mesh fallback.
This leaves IK and standalone DragonBones project import outside this change.

Both loopback servers resolve the pinned runtime's ESM dependencies from disk
at startup. Serve only resolved modules behind the existing token check.
Recheck the module format and preview integration on dependency upgrades.
BR-M4-001 separates cached frames by runtime and binding revision.
