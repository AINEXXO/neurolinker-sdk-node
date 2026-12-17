export { NeuroLinker } from "./client.js";
export { NeuroLinkerAPIError, NeuroLinkerConfigError } from "./errors.js";

// Extraction
export {
  ContentType,
  SummaryType,
  extractDocumentIds,
  extractMarkdownDocumentIds,
  extractRequestUid,
  extractStatus,
  type EnrichmentMode,
  type DocumentUpload,
  type MarkdownFieldExtractionArgs,
  type TableRereadMode,
} from "./extraction/index.js";

// Chunking
export {
  ByTitleConfig,
  ChunkingConfig,
  DEFAULT_CHUNK_SIZE,
  FixedSizeConfig,
  MAX_CHUNK_SIZE,
  MIN_CHUNK_SIZE,
  MarkdownHeaderConfig,
  RecursiveConfig,
  SentenceConfig,
  TIKTOKEN_ENCODINGS,
  TokenizerConfig,
  type ByTitleConfigInput,
  type ChunkingConfigInput,
  type ChunkingMethod,
  type FixedSizeConfigInput,
  type MarkdownHeaderConfigInput,
  type RecursiveConfigInput,
  type SentenceConfigInput,
  type TokenizerConfigInput,
} from "./chunking/index.js";

// Embedding
export {
  Content,
  EMBEDDING_INPUTS,
  EmbeddingContentType,
  EmbeddingVector,
  type ContentInput,
  type EmbeddingInput,
  type EmbeddingVectorInput,
} from "./embedding/index.js";

// Vector store
export {
  CollectionSchema,
  Distance,
  DType,
  FieldDef,
  FieldMapping,
  ScalarDType,
  VectorDBConfig,
  VectorDBProvider,
  type CollectionSchemaInput,
  type FieldDefInput,
  type FieldMappingInput,
  type VectorDBConfigInput,
} from "./vectorStore/index.js";

// Management
export { MAX_BUCKET_NAME_LENGTH, type BucketSource } from "./management/index.js";

// Evaluation
export { type Dataset, type TrackScope } from "./evaluation/index.js";

// Evaluation tracking — process-level instrumentation (call once at startup)
export {
  instrument,
  type InstrumentOptions,
  type TracerProviderHandle,
} from "./evaluation/tracking/instrument.js";
export { recordQuery, QueryRecorder } from "./evaluation/tracking/manual.js";
