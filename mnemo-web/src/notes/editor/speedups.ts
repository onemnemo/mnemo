import { installDecorationLookup } from './view/decoration-lookup';
import { installFragmentIndex } from './view/fragment-index';
import { installDecorationBuild } from './view/decoration-build';

// Imported by the schema module so every editor and test gets the same ProseMirror behaviour.
// The patches reach into ProseMirror internals, so prosemirror-model and prosemirror-view are pinned. A version bump
// must rerun the equivalence tests next to each patch and the local fuzz (editor-fuzz.local.test.ts), which CI skips.
installFragmentIndex();
installDecorationLookup();
installDecorationBuild();
