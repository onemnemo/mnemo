import { installDecorationLookup } from './view/decoration-lookup';
import { installFragmentIndex } from './view/fragment-index';
import { installDecorationBuild } from './view/decoration-build';

// Imported by the schema module so every editor and test gets the same ProseMirror behaviour. The patches use
// ProseMirror internals and prosemirror-model and prosemirror-view are pinned for that reason. After a version
// bump run the equivalence tests next to each patch. Also run editor-fuzz.local.test.ts because CI skips it.
installFragmentIndex();
installDecorationLookup();
installDecorationBuild();
