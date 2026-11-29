export { buildBlockRegistry, defineBlockModule } from './build';
export type {
  BlockRegistry,
  BuildOptions,
  CommandEntry,
  HeightEstimator,
  InputTriggerEntry,
  InvariantEntry,
  RealizedViewFactory,
  SlashEntry,
} from './build';

export { RegistryValidationError, validateRegistry } from './validate';
export type { RegistryInput, RegistryIssue, ValidateOptions } from './validate';

export { commonBlockAttrs, commonBlockAttrNames } from './types';
export type {
  AiSegment,
  AiSegmentKind,
  AnyBlockModule,
  AnyMarkModule,
  BlockModule,
  BlockProjection,
  BlockSchema,
  BlockShellHost,
  CommandContribution,
  Dispatch,
  EditorServices,
  EstimateContext,
  InlineModule,
  InputTriggerContribution,
  InvariantContext,
  InvariantContribution,
  MarkModule,
  MdContext,
  MdToken,
  RealizedBlockView,
  RealizedBlockViewArgs,
  RealizedBlockViewFactory,
  SerializeContext,
  SlashContribution,
  SlashGroup,
} from './types';
