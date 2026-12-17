# neurolinker-sdk

NeuroLinker is a document intelligence service by Ainexxo S.R.L. that automates the full ingestion pipeline for RAG applications — from PDF extraction to vector-store loading. This SDK is the official Node.js / TypeScript client for the NeuroLinker API: it provides an async client for the complete pipeline (extraction full and field-based, bucket management, chunking, embedding, and vector-store loading), plus RAG evaluation with Ragas metrics (one-shot batch and continuous tracking).

## Table of contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Pipeline overview](#pipeline-overview)
- [Client](#client)
- [Extraction](#extraction)
- [Management](#management)
- [Chunking](#chunking)
- [Embedding](#embedding)
- [Vector Store](#vector-store)
- [Evaluation](#evaluation)
- [End-to-end pipeline](#end-to-end-pipeline)
- [Error handling](#error-handling)
- [Support](#support)
- [License](#license)

## Installation

```bash
npm install neurolinker-sdk
```

Requires Node.js 18+.

## Quick start

Get your API key at https://neurolinker.ainexxo.com — login → API KEY section.

```bash
export NEUROLINKER_API_KEY="your_token"
```

Or store it in a `.env` file at the project root — load it once at startup and `NeuroLinker.fromEnv()` picks it up automatically:

```ts
import "dotenv/config"; // reads .env into process.env
```

**Async (ESM)**

```ts
import { NeuroLinker, extractRequestUid, extractDocumentIds } from "neurolinker-sdk";
import "dotenv/config";

async function main() {
  const client = NeuroLinker.fromEnv();

  // Submit a PDF for extraction
  const response = await client.extraction.extract({ urls: ["https://example.com/your-doc.pdf"] });
  const requestUid = extractRequestUid(response);

  // Wait for completion (the SDK polls until the job reaches a terminal state)
  const status = await client.extraction.waitForRequest(requestUid);
  const docIds = extractDocumentIds(status);

  // Fetch the extracted content
  const docs = await client.extraction.documents.json(docIds);
  console.log(docs);
}

main();
```

The same flow works in CommonJS — replace `import` with `require("neurolinker-sdk")`.

## Pipeline overview

The ingestion modules are designed to compose end-to-end. A typical RAG ingestion run goes through them in order:

```
   PDF (URL or upload)
        │
        ▼
  ┌──────────────┐
  │  extraction  │   text, structured layout, sections, summaries
  └──────────────┘
        │
        ▼
  ┌──────────────┐
  │  management  │   create a bucket and attach the extracted documents
  └──────────────┘
        │
        ▼
  ┌──────────────┐
  │   chunking   │   split documents into retrieval-sized chunks
  └──────────────┘
        │
        ▼
  ┌──────────────┐
  │  embedding   │   compute dense / sparse vectors for each chunk
  └──────────────┘
        │
        ▼
  ┌──────────────┐
  │ vectorStore  │   upsert into your vector database collection
  └──────────────┘
```

Two concepts to keep in mind:

- A **bucket** is the persistent container that holds extracted documents for the downstream pipeline. Chunking, embedding and vector-store jobs all read from a `bucket_uid`, never directly from extraction request UIDs. Create one with `management.buckets.create`, then attach extraction outputs with `management.buckets.addSources`.
- Each module is **independent** — you don't have to run the full pipeline.

## Client

### Constructors

- `new NeuroLinker({ token, baseUrl?, timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Async client. `token` is required; `baseUrl` defaults to `https://neurolinker.api.ainexxo.com`. Default values: `timeoutS=600`, `pollIntervalS=2`, `pollMaxIntervalS=10`.

- `NeuroLinker.fromEnv({ timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Loads `NEUROLINKER_API_KEY` from the environment. If present, `NEUROLINKER_BASE_URL`, `NEUROLINKER_E2E_TIMEOUT_S`, `NEUROLINKER_E2E_POLL_INTERVAL_S`, and `NEUROLINKER_E2E_POLL_MAX_INTERVAL_S` are also read; explicit overrides passed to `fromEnv(...)` win over env vars.

The SDK is async-only — every method returns a `Promise`.

### Modules

The SDK groups the API into six modules reachable as attributes on the client:

| Module | Purpose |
|---|---|
| `extraction` | PDF extraction — full and field-based |
| `management` | Bucket CRUD and saved third-party keys |
| `chunking` | Chunking jobs |
| `embedding` | Embedding jobs |
| `vectorStore` | Vector-store collections and load jobs |
| `evaluation` | RAG evaluation — one-shot batch (`.oneshot`) + continuous tracking (`.tracking`) |

## Extraction

PDF processing — full extraction or schema-based field extraction. The two pipelines are independent: pick one per document depending on what you want as output.

| Method | When to use it | Output |
|---|---|---|
| `extraction.extract(...)` | You want the full document content for downstream pipelines (RAG, search, chunking) | Markdown, structured JSON, per-page images, page/section summaries |
| `extraction.extractFields(...)` | You only need a structured payload that conforms to a JSON Schema you supply (invoices, forms, contracts) | A JSON object matching your schema, retrievable via `documents.fields(...)` |
| `extraction.extractFieldsFromMarkdown(...)` | You already ran full extraction and want scalar fields from a document's markdown (no re-upload) | A JSON object matching your schema per document, retrievable via `documents.scalars(...)` |

Both reserve credits at submit time on a per-page basis (see the platform documentation for pricing).

- `client.extraction.extract({ documents?, urls?, alias?, description?, enrichmentMode?, tableReread?, tableRereadMode? })`
Submit a full-extraction job. Provide **either** `documents: [{ filename: "file.pdf", content: <Buffer> }]` (local PDF) **or** `urls: ["https://..."]` (PDF URLs). The two are mutually exclusive - exactly one is required. Optional `enrichmentMode` is `"base"`, the default and only mode: one model call per content type per page writes a description of each picture and table. Optional `tableReread` (server default `true`) re-reads every page that has a table or a chart with a large vision model and keeps its reading of those tables and chart data: more accurate, slower (one extra model call per such page) and more costly. `false` keeps the layout model's reading. Optional `tableRereadMode` refines `tableReread` (exported type `TableRereadMode`):
  - `"off"` - no re-read; the layout model's reading is kept.
  - `"standard"` - every page with a table or a chart is re-read by a large vision model (what `tableReread: true` runs).
  - `"max"` - every page with a table is re-read whole by a stronger vision model, with the standard model covering what it leaves unread or taking over if it fails; pages with charts only get the standard re-read. Best for dense or complex tables (many rows, merged or nested headers). Slower than standard, and may be billed differently from standard.

  Omit `tableRereadMode` to let `tableReread` decide (`"standard"` when true, `"off"` when false). `tableReread: false` combined with a mode other than `"off"` is rejected before the request is sent.

- `client.extraction.extractFields({ jsonSchema, documents?, urls?, alias?, description? })`
Submit a field-extraction job. `jsonSchema` is required and must follow JSON Schema Draft 7 (supported subset). Provide **either** `documents: [{ filename: "file.pdf", content: <Buffer> }]` (local PDFs) **or** `urls: ["https://..."]` (PDF URLs). Same XOR rule as `extract`. Example:

```ts
await client.extraction.extractFields({
  jsonSchema: {
    type: "object",
    properties: {
      invoice_number: { type: "string" },
      issue_date: { type: "string", description: "ISO date (YYYY-MM-DD)" },
      total_amount: { type: "number" },
      line_items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            description: { type: "string" },
            quantity: { type: "integer" },
            unit_price: { type: "number" },
          },
        },
      },
    },
    required: ["invoice_number", "total_amount"],
  },
  urls: ["https://example.com/invoice.pdf"],
});
```

After completion, retrieve the extracted fields via `client.extraction.documents.fields(documentIds)`.

- `client.extraction.extractFieldsFromMarkdown({ jsonSchema, documentIds | bucketUid, alias?, description? })`
Extract scalar fields from the markdown of **already full-extracted** documents - no re-upload. Name the documents with exactly one of `documentIds` (the `document_uid` values of completed full-extraction documents) or `bucketUid` (every document the bucket points at: the listed `docUids` of each source, or every full-extraction document of a source added without them); `jsonSchema` follows the same supported subset as `extractFields`; its top-level field names may not start with `item_`, `chunk_` or `meta_` (each field becomes the record key `meta_<name>` at vector load, next to the `item_*` and `chunk_*` keys). The response carries a `document_map` mapping each source `document_uid` to a new one - poll the batch with `waitForRequest(requestUid)` and retrieve the values via `documents.scalars(newIds)`. Use `extractMarkdownDocumentIds(submitResponse)` to pull the new ids. Example:

```ts
await client.extraction.extractFieldsFromMarkdown({
  jsonSchema: {
    type: "object",
    properties: { invoice_number: { type: "string" }, total_amount: { type: "number" } },
    required: ["invoice_number"],
  },
  documentIds: ["<completed-full-extraction-document_uid>"],
  // or, instead of documentIds: bucketUid: "<bucket_uid>",
});
```

Documents that cannot be used (invalid id, not found, not a full extraction, not completed, not yours) are listed, each with a `reason`, in the response's `skipped` and the rest proceed; if none is usable the call fails with a `400` whose detail carries `{ message, skipped }`.

- `client.extraction.generateSchema({ description })`
Generate a JSON Schema from a natural-language description — the returned schema is ready to be passed to `extractFields`. Example: `{ description: "Extract invoice number, issue date, and total amount from an invoice" }`.

- `client.extraction.listTasks()`
List the processing tasks available in the system.

- `client.extraction.status.request(requestId)`
Check the status of an extraction request by request UID.

- `client.extraction.status.document(documentId)`
Check the status of a single document by document UID.

- `client.extraction.waitForRequest(requestUid, { timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Polling helper that waits for a terminal overall status, handling transient `404` during early processing. Terminal statuses: `completed` (every document completed), `failed` (every document failed) and `partial` (some completed, some failed); the request is `processing` until then. `partial` is not a success: check `status` and each `documents[].status` on the result. Per-call overrides for timeout / poll cadence.

- `client.extraction.documents.markdown(documentIds, { contentTypes? })`
Retrieve markdown payloads for the given document IDs. `contentTypes` accepts `ContentType` enum values or strings.

- `client.extraction.documents.json(documentIds, { contentTypes? })`
Retrieve structured JSON payloads, with optional content-type filtering.

- `client.extraction.documents.images(documentIds)`
Retrieve extracted image metadata (signed URLs).

- `client.extraction.documents.pageSummaries(documentIds)`
Retrieve per-page summaries.

- `client.extraction.documents.sectionSummaries(documentIds)`
Retrieve summaries grouped by detected sections.

- `client.extraction.documents.documentSummary(documentIds, { summaryType: "page" | "section" })`
Retrieve a single consolidated summary. `summaryType` is required.

- `client.extraction.documents.fields(documentIds)`
Retrieve the structured fields payload for documents processed via `extractFields`. Returns an error entry for documents processed via full extraction.

- `client.extraction.documents.scalars(documentIds)`
Retrieve the scalar fields payload for documents processed via `extractFieldsFromMarkdown`. Pass the new `document_uid` values from the submit response's `document_map`.

- `client.extraction.makeZip({ jobUid, documentUid?, localImages?, contentTypes? })`
Request a ZIP archive for a completed extraction job (entire job or a single document). With `localImages: true`, JSON/Markdown references are rewritten to local relative image paths. `contentTypes` (e.g. `["text"]`) filters JSON/Markdown content included in the ZIP.

### Filtering content

Some retrieval methods accept an optional filter to keep only specific kinds of content or summary granularity. Two enums are exported from the top-level package and can be passed as values or as plain strings.

- `ContentType` — used by `documents.markdown`, `documents.json`, and `makeZip` to filter which content kinds are returned:
  - `TEXT` — paragraphs and prose
  - `FORMULA` — math formulas
  - `TABLES` — extracted tables
  - `IMAGES` — extracted figures

  Omit `contentTypes` (default `undefined`) to get the full document with every content type. Pass a list (e.g. `contentTypes: [ContentType.TEXT]`) to keep only the kinds you need — useful for trimming payloads in RAG pipelines.

- `SummaryType` — used by `documents.documentSummary` to select granularity: `PAGE` for per-page summaries, `SECTION` for per-section summaries.

## Management

CRUD for **buckets**, the persistent containers that hold extracted documents for chunking, embedding, and vector-store jobs, plus the saved third-party keys. Those modules always read from a `bucket_uid`, never from raw extraction request UIDs - create a bucket once, attach extraction outputs to it with `buckets.addSources`, and reuse it across runs.

- `client.management.buckets.create({ name: "my-bucket" })`
Create a new bucket. The name must be 1-200 characters, not blank, without control characters.

- `client.management.buckets.rename(bucketUid, { name: "new-name" })`
Rename a bucket (same name rules). Returns `{ bucket_uid, name }`.

- `client.management.buckets.list()`
List all buckets owned by the API key.

- `client.management.buckets.get(bucketUid)`
Retrieve a single bucket.

- `client.management.buckets.delete(bucketUid)`
Delete a bucket.

- `client.management.buckets.addSources(bucketUid, { sources: [{ requestUid: "...", docUids: [...] }, ...] })`
Attach extraction request UIDs (and optionally specific document UIDs) to a bucket. After this call the bucket is a valid input for chunking / embedding / vector-store jobs. `requestUid` and `docUids` must be UUIDs. Sources of the same `requestUid` are merged into one. Returns `void`.

- `client.management.buckets.removeDocument(bucketUid, { requestUid, docUid })`
Unlink one document from a bucket; the extraction itself is kept. A source left with no document is dropped, and removing a document the bucket does not hold changes nothing. Returns `void`. If the document's source was added without `docUids` and its extraction has not registered every document yet, the call fails with `NeuroLinkerAPIError` status `409`: retry once the extraction has finished.

- `client.management.externalKeys.list()`
List the third-party keys NeuroLinker saved for you when you passed them on a job (vector DB keys, embedding provider keys): `{ keys: [{ name, kind, service, vector_field, created_at, updated_at }] }`, where `kind` is `"vector_db"` or `"embedding"`. Key values are never returned.

- `client.management.externalKeys.delete(name)`
Delete a saved key (and every version of it) by its `name` from `list()`. Idempotent: deleting a key that is already gone also succeeds. A run still waiting to use the key fails with a message that it was deleted.

## Chunking

Chunking jobs over a bucket.

- `client.chunking.jobs.create({ bucketUid, chunking })`
Submit a chunking job. Pass a config for one of the five methods (`recursive`, `fixed_size`, `sentence`, `markdown_header`, `by_title`), described below. The config is validated before the request is sent; an invalid one throws `NeuroLinkerConfigError`.

- `client.chunking.jobs.get(bucketUid, jobUid)`
Retrieve the current state of a chunking job. `failed_files` lists the markdown files that could not be read or split (`file_name`, `source_path`, `error`): on `completed` the other files were chunked; on `failed` every file is listed there or `error` explains why. A bucket without markdown, or where every file fails, ends `failed`.

- `client.chunking.jobs.wait(bucketUid, jobUid, { timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Poll until the job is `completed` or `failed`, with the same overrides as `waitForRequest`.

- `client.chunking.analyze(bucketUid)`
Run statistical analysis on a bucket **after a chunking job has completed** - returns chunk-size distribution and a base64-encoded plot built from the existing output. Useful for inspecting the result of a chunking pass and deciding whether to re-run with adjusted parameters.

- `client.chunking.results(bucketUid)`
Fetch the chunking output files for a bucket. Returns a `Record<string, Buffer>`. File content transits directly between the client and storage, not through the API server.

### Choosing a chunking strategy

Five strategies are available. Pick based on your documents and queries:

| `method` (schema) | Best for | What it does | Method options |
|---|---|---|---|
| `recursive` (`RecursiveConfig`) | Most documents. **General-purpose default.** | Splits on the largest natural boundary that fits (paragraph, line, sentence, word) and packs the pieces up to `chunkSize` tokens, with `chunkOverlap` tokens repeated between chunks | `chunkSize`, `chunkOverlap` |
| `fixed_size` (`FixedSizeConfig`) | Uniform chunk sizes, benchmarking, unstructured text | Windows of exactly `chunkSize` tokens with `chunkOverlap` tokens of overlap, cut anywhere in the text | `chunkSize`, `chunkOverlap` |
| `sentence` (`SentenceConfig`) | Prose, Q&A, legal and narrative text where a cut sentence loses meaning | Packs whole sentences up to `chunkSize` tokens, with whole-sentence overlap | `chunkSize`, `chunkOverlap` |
| `markdown_header` (`MarkdownHeaderConfig`) | FAQ-style or hierarchical knowledge bases where chunks should map 1:1 to headings | One chunk per section at `headingLevel`; deeper sections stay with their parent, oversized sections are split to fit `chunkSize` | `headingLevel`, `chunkSize` |
| `by_title` (`ByTitleConfig`) | Well-structured documents (manuals, reports, papers) | A new chunk at every heading; short sections are combined while the chunk is below `minChunkSize` and the result fits `chunkSize` | `chunkSize`, `minChunkSize` |

In every strategy figures and tables are kept whole (a figure or table larger than `chunkSize` becomes its own chunk).

Every method also takes `tokenizer`, `parseFigures`, `parseTables`, `parseHeaders`, `parseFooters` and `metadataRequestUid`. An option that does not belong to the chosen method is rejected.

Example configurations (plain objects work too; the schemas give the same validation up front):

```ts
import {
  ByTitleConfig,
  FixedSizeConfig,
  MarkdownHeaderConfig,
  RecursiveConfig,
  SentenceConfig,
} from "neurolinker-sdk";

// (1) General-purpose default.
RecursiveConfig.parse({
  method: "recursive",
  chunkSize: 512,                                       // tokens
  chunkOverlap: 64,
  tokenizer: { provider: "huggingface", name: "BAAI/bge-m3" },
  parseFigures: true,
  parseTables: true,
  parseHeaders: true,
  parseFooters: false,
});

// (2) Exact token windows, measured with the OpenAI tokenizer.
FixedSizeConfig.parse({
  method: "fixed_size",
  chunkSize: 400,
  chunkOverlap: 40,
  tokenizer: { provider: "tiktoken", name: "cl100k_base" },
});

// (3) Whole sentences only.
SentenceConfig.parse({ method: "sentence", chunkSize: 384, chunkOverlap: 48 });

// (4) One chunk per "##" section.
MarkdownHeaderConfig.parse({ method: "markdown_header", headingLevel: 2, chunkSize: 1024 });

// (5) A chunk per section, combining sections shorter than 128 tokens.
ByTitleConfig.parse({ method: "by_title", chunkSize: 1024, minChunkSize: 128 });
```

Defaults when an option is omitted (applied by the server): `chunkSize` 512, `chunkOverlap` 64, `minChunkSize` 128, `headingLevel` 2, `parseFigures` / `parseTables` / `parseHeaders` true, `parseFooters` false. With a custom `chunkSize`, an omitted `chunkOverlap` defaults to `chunkSize / 8` and an omitted `minChunkSize` to `chunkSize / 4` (rounded down, capped at the defaults above). `chunkSize` is an integer from 16 to 8192; `chunkOverlap` and `minChunkSize` must be >= 0 and below the chunk size (the given `chunkSize`, or 512 when omitted); `headingLevel` is 1 to 6 (1 = `#`).

`tokenizer` measures `chunkSize` and overlap; match it to the embedding model you will use. `provider: "huggingface"` (the default provider) takes a Hugging Face Hub repository id (`org/model`); `provider: "tiktoken"` takes an OpenAI encoding, `cl100k_base` (`text-embedding-3-*`, `text-embedding-ada-002`) or `o200k_base`. Without `tokenizer` the server uses huggingface `BAAI/bge-m3`, the tokenizer of `ainexxo-bge-m3`. A Hugging Face repository that is missing, private or gated is rejected when the job is submitted.

`metadataRequestUid` names a markdown field extraction run on the bucket (see `extractFieldsFromMarkdown`). Each chunk gets its document's fields as `metadata`, and the vector load gives them to every record as `meta_<field>`. To load other metadata, chunk again with another run, then embed and load.

> Breaking change in 0.3.0: the old methods `section_greedy`, `md_header_level` and `block_window` and their options (`modelName`, `tMin`, `tMax`, `chunkAtLevel`, `overlapBlocks`, `overlapMode`) are removed; the API no longer accepts them. `SectionGreedyConfig`, `MdHeaderLevelConfig` and `BlockWindowConfig` are replaced by the five schemas above.

## Embedding

Embedding jobs over a chunked bucket. Before configuring a job there are two quick choices to make: **which vector type(s)** to compute, and **which item fields** to feed in.

### Choosing dense vs sparse (vs both)

| Vector type | When to use | Notes |
|---|---|---|
| **Dense** | Semantic similarity — "find chunks that mean roughly the same thing". Default choice for general-purpose RAG retrieval. | Supported by all internal and external models. |
| **Sparse** | Lexical / keyword matching — "find chunks that mention this exact term or phrase". Useful for technical jargon, entity names, code identifiers. | Only some internal models support sparse output; external providers typically offer dense only. |
| **Both (hybrid)** | Best of both worlds. Configure dense **and** sparse on the same item type; combine the scores at query time on your vector DB. | Recommended when retrieval recall matters and you can afford the extra storage. |

The available internal models and the vector types each one supports are listed by `client.embedding.listModels()` — call it at runtime to pick a compatible model. For external providers, refer to the provider's own documentation.

### Item types and inputs

Chunking cuts each document into chunks, and each chunk into **embedding items**, the pieces that get embedded:

| `contentType` | What it is |
|---|---|
| `text` | The chunk's prose, one per chunk |
| `table` | A table of the document |
| `chart` | A picture whose data was read as a table |
| `image` | Any other picture |

`inputs` lists the item fields joined (one per line) into the text a vector is computed from. Every item type accepts the same three, and nothing else (any other input is rejected at submit time with the allowed list):

| Input | What it gives |
|---|---|
| `content` | The item's content. Text: the prose, then one `[Table: ...]` / `[Chart: ...]` / `[Image: ...]` line per other item of its chunk, so their descriptions are searchable through the text vector. Table and chart: the rows (`Columns: a \| b`, then one line per row). Image: the text read in the picture, empty when none. |
| `description` | The item's description from extraction (tables, charts, images; a text item has none) |
| `header_path` | The headings above the chunk, joined with ` > `; always placed first |

An item whose inputs are all empty gets no vector (for example an image with no description and no text in it). A sensible default: `content` and `header_path` for text, `description`, `content` and `header_path` for tables, charts and images.

### Methods

- `client.embedding.jobs.create({ bucketUid, embeddings })`
Submit an embedding job. Pass a flat list of `Content` blocks describing which item type to embed (`text` / `table` / `chart` / `image`), which item fields to use as input, and which dense / sparse vectors to compute.

- `client.embedding.jobs.get(bucketUid, jobUid)`
Retrieve the current state of an embedding job.

- `client.embedding.jobs.wait(bucketUid, jobUid, { timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Poll until terminal status.

- `client.embedding.listModels()`
List the embedding models available on the backend.

- `client.embedding.results(bucketUid)`
Fetch the embedding output files for a bucket. Same shape as `chunking.results`.

The primary Node SDK API is a flat list of `Content` entries. Each `Content` block declares a `contentType`, the `inputs` to concatenate, and one or more `EmbeddingVector`s to compute with that same input set. If you need different inputs for the same item type, create multiple `Content` entries with the same `contentType`.

```ts
import { Content, EmbeddingVector } from "neurolinker-sdk";

const textDense = EmbeddingVector.parse({
  vectorType: "dense",
  fieldName: "text_dense",
  modelName: "ainexxo-bge-m3",
});

const textSparse = EmbeddingVector.parse({
  vectorType: "sparse",
  fieldName: "text_sparse",
  modelName: "ainexxo-splade",
});

const imageDense = EmbeddingVector.parse({
  vectorType: "dense",
  fieldName: "image_dense",
  modelName: "jina_ai/jina-embeddings-v4",
  apiKey: "jina_api_key",
});

const embeddings = [
  Content.parse({
    contentType: "text",
    inputs: ["content", "header_path"],
    vectors: [textDense, textSparse],
  }),
  Content.parse({
    contentType: "image",
    inputs: ["description", "content", "header_path"],
    vectors: [imageDense],
  }),
  Content.parse({
    contentType: "chart",
    inputs: ["description", "content", "header_path"],
    vectors: [
      EmbeddingVector.parse({
        vectorType: "dense",
        fieldName: "chart_dense",
        modelName: "ainexxo-bge-m3",
      }),
    ],
  }),
  Content.parse({
    contentType: "table",
    inputs: ["description", "content", "header_path"],
    vectors: [
      EmbeddingVector.parse({
        vectorType: "dense",
        fieldName: "table_dense",
        modelName: "text-embedding-3-small",
        apiKey: "sk_openai_api_key",
      }),
    ],
  }),
];

await client.embedding.jobs.create({
  bucketUid: "your_bucket_uid",
  embeddings,
});
```

Conventions worth knowing:
- `fieldName` cannot start with `item_`, `chunk_` or `meta_` - those prefixes are reserved for the record's own fields and document metadata - cannot be a chunk field name (`id`, `content`, `header_path`, `file_name`, `pages`, `document_id`, `token_count`, `chunk_index`), and must be unique across the whole request. The name you pick is what you reference later as `source` in a `FieldMapping` when loading into a vector store, so keep it stable across runs of the same project.
- `Content.inputs` needs at least one field; `Content.vectors` is the inner list of vectors to compute for that content block.
- `batchSize` (optional, positive integer) sets how many inputs go in one call to the embedding provider; the server default is 96, which fits the per-request limit of most providers.
- Any other key on an `EmbeddingVector` is passed unchanged to the provider as a model parameter, for example `dimensions: 512` for `text-embedding-3-*` or `input_type: "document"` for Voyage. Write these keys as the provider names them (usually snake_case); the typed options above must use their camelCase names.
- Internal Ainexxo models use `modelName: "ainexxo-..."` and omit `apiKey`.
- External LiteLLM models use the LiteLLM `modelName` as-is and carry their own `apiKey` directly on each `EmbeddingVector`. See the [LiteLLM supported embedding models](https://docs.litellm.ai/docs/embedding/supported_embedding) for valid model names.

## Vector Store

Bring your own cluster — the SDK upserts your embeddings into a collection on the vector database you specify in `VectorDBConfig`.

**Currently supported vector databases:**

- Milvus / Zilliz
- Qdrant
- Pinecone

Supply the URI of your cluster and its connection token as `apiKey` on `VectorDBConfig`. The provider is detected from the URI's domain; set `provider` (`"milvus"`, `"pinecone"` or `"qdrant"`) when the domain does not tell. `namespace` is the Milvus database or the Pinecone namespace; Qdrant requires it empty. The same `VectorDBConfig` is used by both `collections.create(...)` and `jobs.create(...)`.

- `client.vectorStore.collections.create({ collection, vectorDbConfig, database? })`
Create a vector-store collection. Idempotent - returns `already_existed=true` if it already exists. `collection` accepts a `CollectionSchema` (or plain object). `vectorDbConfig` is a `VectorDBConfig` (or plain object) selecting the backend and its connection details. `database` is the older name of `vectorDbConfig.namespace`; give at most one of them (two different values are rejected).

- `client.vectorStore.jobs.create({ bucketUid, collectionName, fieldMappings, vectorDbConfig, database? })`
Submit a vector-load job - reads the chunks and embeddings of `bucketUid` and writes one record per embedded item into `collectionName`. `fieldMappings` describes how record keys map to collection fields. `database` follows the same rule as above.

- `client.vectorStore.jobs.get(bucketUid, jobUid)`
Retrieve the current state of a vector-load job.

- `client.vectorStore.jobs.wait(bucketUid, jobUid, { timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Poll until terminal status.

Loading embeddings into a vector database needs three pieces: a `CollectionSchema` (the target collection's structure, made of `FieldDef` columns), a `VectorDBConfig` (cluster connection details), and a list of `FieldMapping`s (how to populate the collection columns from the embedded records).

The `source` of a `FieldMapping` is a key of the record. Each record is one **embedding item** (see [Item types and inputs](#item-types-and-inputs)) together with its **chunk**: match against the item's vector, and give the LLM the chunk's `chunk_content`. For example, a chunk with a table and a chart gives three records (text, table, chart), and all three carry the same `chunk_content`.

| Namespace | What it holds | Keys |
|---|---|---|
| `item_*` | The embedded item | `item_id`, `item_type` (`text` / `table` / `chart` / `image`), `item_description` (table, chart, image), `item_url` (chart, image: the picture file) |
| `chunk_*` | Its chunk, the same on every item of the chunk | `chunk_id`, `chunk_document_id`, `chunk_file_name`, `chunk_index`, `chunk_token_count`, `chunk_header_path`, `chunk_pages`, `chunk_content` |
| `meta_*` | The chunk's document metadata, from the markdown field extraction run named by the chunking `metadataRequestUid`; absent without one | `meta_issue_date`, `meta_total_amount` |
| `<fieldName>` | The dense or sparse vector itself | `text_dense`, `text_sparse` (the name you picked in `EmbeddingVector`) |

| Key | Description |
|---|---|
| `item_id` | Id of the item, unique in the bucket; a good primary key |
| `item_type` | Which part of the chunk matched: `text`, `table`, `chart` or `image` |
| `item_description` | Description of the table, chart or picture |
| `item_url` | Link to the picture file of a chart or image |
| `chunk_id` | Id of the chunk |
| `chunk_document_id` | The document, as in the extraction results (`document_uid`) |
| `chunk_file_name` | Document display name (no extension) |
| `chunk_index` | Position of the chunk in its document, from 0 |
| `chunk_token_count` | Size of the chunk in tokens |
| `chunk_header_path` | Headings above the chunk: `A > B` in a `text` field, the list of titles in an `array` field, the `[{level, title}]` list in a `json` field |
| `chunk_pages` | Pages the chunk comes from |
| `chunk_content` | The whole chunk as an LLM reads it: headings, prose, and each table, chart or picture with its description, in document order. Map it for answering |

A key the item does not have (`item_url` on a table) is written empty. A vector of another item type (a table vector on a text record) gets an empty placeholder, because strict schemas need every vector field. The item's own content is not a record key (it is already in `chunk_content`): `item_content` and `item_token_count` are rejected, map `chunk_content` and `chunk_token_count` instead.

`source` also takes the same keys as dotted paths: `embedding_items.id`, `embedding_items.type`, `embedding_items.vectors.<fieldName>`, `metadata.<field>`, and the bare chunk keys (`content`, `header_path`, `file_name`, `pages`, ...).

```ts
import {
  CollectionSchema,
  FieldDef,
  FieldMapping,
  VectorDBConfig,
} from "neurolinker-sdk";

// A collection's schema — abstract dtypes, the provider translates them.
const collection = CollectionSchema.parse({
  name: "my_collection",
  description: "Documents indexed by SDK",
  fields: [
    FieldDef.parse({ name: "chunk_id", dtype: "text", isPrimary: true }),
    FieldDef.parse({ name: "content", dtype: "text" }),
    FieldDef.parse({ name: "text_dense", dtype: "dense_vector", dim: 1024, distance: "cosine" }),
  ],
});

// Map each collection field to a source from one of the namespaces above.
const fieldMappings = [
  FieldMapping.parse({ name: "chunk_id", source: "item_id" }),
  FieldMapping.parse({ name: "content", source: "chunk_content" }),
  FieldMapping.parse({ name: "text_dense", source: "text_dense" }), // matches fieldName above
];

// Vector-DB connection — supply your cluster URI and its connection token.
const vdb = VectorDBConfig.parse({
  uri: "https://your-cluster-uri",
  apiKey: "<your-vector-db-token>",
});

await client.vectorStore.collections.create({ collection, vectorDbConfig: vdb });
const loadJob = await client.vectorStore.jobs.create({
  bucketUid: "<your-bucket-uid>",
  collectionName: "my_collection",
  fieldMappings,
  vectorDbConfig: vdb,
});
await client.vectorStore.jobs.wait("<your-bucket-uid>", loadJob.job_uid as string);
```

Supported `dtype` values: `text`, `int`, `float`, `bool`, `date` (ISO `YYYY-MM-DD`), `array` (list of text), `number_array` (list of numbers), `json`, `dense_vector` (requires `dim`), `sparse_vector`. Supported `distance` for `dense_vector`: `cosine` (default), `dot`, `euclidean`. Do not set `distance` on scalar or `sparse_vector` fields. A collection can have at most one field with `isPrimary=true`.

`nullable: true` (default `false`) lets records leave a scalar field empty, for example a document metadata value the document does not contain. Only non-primary scalar fields can be nullable. Milvus enforces it; schemaless providers ignore it.

A `FieldMapping` can carry an optional `dtype`. A scalar one (`text`, `int`, `float`, `bool`, `date`, `array`, `number_array`, `json`) turns on value conversion: the load converts each value to it the same way for every provider (dates to `YYYY-MM-DD`, arrays to a list of text, ...); a value that cannot be converted is stored as an empty field, so pair it with a `nullable` collection field. Example: `FieldMapping.parse({ name: "issue_date", source: "meta_issue_date", dtype: "date" })`. Vector fields may carry `dense_vector` or `sparse_vector`.

Provider-specific settings live in two places:

- **`FieldDef.options`** — per-field knobs (e.g. Milvus `max_length`).
- **`CollectionSchema.options`** — collection-wide knobs (e.g. Pinecone serverless `cloud` / `region`).

The common schema contract (`name`, `dtype`, `dim`, `distance`, `isPrimary`) is portable across providers — reach for `options` only when targeting a specific provider's capability. Unknown keys are rejected.

**Field options** (`FieldDef.options`):

| Provider | Applies to | Supported keys | Notes |
|---|---|---|---|
| Milvus / Zilliz | all fields | `description` | Adds a description to the field. |
| Milvus / Zilliz | `text` fields | `max_length`, `enable_analyzer`, `enable_match` | Maximum text length, analyzer, and exact-match indexing. |
| Milvus / Zilliz | primary key field | `auto_id` | Auto-generate the primary key value. Defaults to `false`. |

Pinecone and Qdrant do not currently take field options.

**Collection options** (`CollectionSchema.options`):

| Provider | Supported keys | Notes |
|---|---|---|
| Pinecone | `cloud`, `region` | Serverless index placement. Defaults to `aws` / `us-east-1`. |

Milvus / Zilliz and Qdrant do not currently take collection options.

Example — Pinecone serverless index in `eu-central-1`:

```ts
const collection = CollectionSchema.parse({
  name: "neurolinker-docs",
  options: { cloud: "aws", region: "eu-central-1" },
  fields: [
    FieldDef.parse({ name: "chunk_id",   dtype: "text", isPrimary: true }),
    FieldDef.parse({ name: "text_dense", dtype: "dense_vector", dim: 1024 }),
  ],
});
```

## Evaluation

Evaluate your RAG with [Ragas](https://docs.ragas.io) metrics, in two complementary modes:

- **One-shot** (`client.evaluation.oneshot`) — score a batch dataset of pre-computed RAG outputs.
- **Tracking** (`client.evaluation.tracking` + `instrument`) — attach to a live RAG and score every query automatically, continuously.

### One-shot

Upload a JSONL dataset of pre-computed RAG outputs; the service scores every row and returns the per-row scores plus an aggregated summary. Black-box: the dataset is the only input — not coupled to buckets or the rest of the pipeline.

The dataset is JSONL (one JSON object per line) with the Ragas-canonical columns. `user_input` and `response` are required; `retrieved_contexts` (`string[]`) and `reference` (`string`) are optional — including them unlocks more metrics (faithfulness, the context metrics, answer/factual correctness, ...).

- `client.evaluation.oneshot.jobs.create({ dataset: { filename, content } })`
Upload the JSONL dataset and enqueue the evaluation in one request. The dataset is passed in memory as `{ filename, content: Buffer }`; the filename must end with `.jsonl`. Returns the body carrying `eval_uid` + `status`.

- `client.evaluation.oneshot.jobs.get(evalUid)`
Retrieve the current state of an evaluation (`pending` → `processing` → `completed` / `failed`); on completion it also carries `metrics_computed` / `metrics_skipped`.

- `client.evaluation.oneshot.jobs.wait(evalUid, { timeoutS?, pollIntervalS?, pollMaxIntervalS? })`
Poll until terminal status (`completed` / `failed`).

- `client.evaluation.oneshot.results(evalUid)`
Fetch the result of a completed evaluation. Returns the parsed `result.json` — `{ eval_uid, rows, summary }`: per-row metric scores plus an aggregated summary (mean / percentiles / count per metric). Throws if the result isn't available yet — call `jobs.wait` first.

Example:

```ts
import { NeuroLinker } from "neurolinker-sdk";
import "dotenv/config";

async function main() {
  const rows = [
    {
      user_input: "What is the capital of France?",
      response: "The capital of France is Paris.",
      retrieved_contexts: ["Paris is the capital and largest city of France."],
      reference: "Paris is the capital of France.",
    },
  ];
  const dataset = {
    filename: "data.jsonl",
    content: Buffer.from(rows.map((r) => JSON.stringify(r)).join("\n"), "utf-8"),
  };

  const client = NeuroLinker.fromEnv();
  const job = await client.evaluation.oneshot.jobs.create({ dataset });
  const evalUid = job.eval_uid as string;
  await client.evaluation.oneshot.jobs.wait(evalUid);
  const result = await client.evaluation.oneshot.results(evalUid);
  console.log(result.summary);
}

main();
```

### Tracking (continuous)

Observe a RAG **in production**: attach the tracer once, and every query is traced to NeuroLinker, scored with Ragas, and surfaced in the dashboard. Same metrics as one-shot (the reference-free ones), computed continuously per query.

**1. Create a track (once).** The `track_uid` ties every traced query to this app — store it.

```ts
const track = await client.evaluation.tracking.tracks.create({ name: "prod-rag" });
console.log(track.track_uid);
```

**2. Instrument your app.** Tracking uses OpenTelemetry. Install the tracking peer deps + your framework's OpenInference instrumentor, then call `instrument()` at startup. Node has no entry-point auto-discovery, so you pass the instrumentation instances explicitly:

```bash
npm install @opentelemetry/api @opentelemetry/sdk-trace-node @opentelemetry/exporter-trace-otlp-proto @arizeai/openinference-semantic-conventions @opentelemetry/instrumentation
npm install @arizeai/openinference-instrumentation-langchain @langchain/core   # swap for -openai, -llama-index, ...
```

```ts
import { instrument } from "neurolinker-sdk";
import { LangChainInstrumentation } from "@arizeai/openinference-instrumentation-langchain";
import * as CallbackManagerModule from "@langchain/core/callbacks/manager";

const lc = new LangChainInstrumentation();
await instrument("<track_uid>", { instrumentations: [lc] }); // apiKey/baseUrl from env
lc.manuallyInstrument(CallbackManagerModule); // LangChain: patch its callbacks module
```

Your framework's calls are now traced **automatically**. Notes:

- Register instrumentations **before** importing the framework you're tracing (OpenTelemetry patches modules at import time).
- If your app already runs OpenTelemetry, on Node NeuroLinker cannot attach to its provider automatically — add a `BatchSpanProcessor` with the NeuroLinker OTLP exporter to your own provider, or call `instrument()` first. It warns rather than dropping spans silently.
- A short-lived script should call `await provider.forceFlush()` (on the returned provider) before exiting, so the last spans are sent.

**Custom RAG with no framework instrumentor.** Set `manual: true` and wrap each query, handing over the pieces explicitly:

```ts
import { instrument, recordQuery } from "neurolinker-sdk";

await instrument("<track_uid>", { manual: true }); // manual:true silences the "no instrumentations" notice

await recordQuery({ userInput: question }, async (q) => {
  const docs = await myRetriever(question);
  q.setContexts(docs.map((d) => d.text)); // unlocks the context metrics
  const resp = await myLlm(question, docs); // your own LLM call
  q.setResponse(resp.text);
  q.setLlm({
    // optional — values come from the LLM response
    model: resp.model,
    inputTokens: resp.usage.inputTokens,
    outputTokens: resp.usage.outputTokens,
  });
});
```

**Read the dashboard.**

- `client.evaluation.tracking.tracks.create({ name, scope? })` / `.list()`
Create (name 1-200 characters) and list tracks. `scope` is what the track scores: `"queries_and_retrievals"` (default: every query and the searches inside it) or `"retrievals_only"` (only the searches, for systems whose root span is not a question and answer, such as an automation agent).

- `client.evaluation.tracking.tracks.update(trackUid, { active?, scope? })` / `.setActive(trackUid, { active })` / `.setScope(trackUid, { scope })`
Change a track in one call (`update` needs at least one field). A disabled track stops accepting traces; its history stays readable. A new scope applies to traces evaluated from then on.

- `client.evaluation.tracking.queries(trackUid, { limit })`
The per-query rows a track has accumulated (input/output, metrics, latency), most recent first.

- `client.evaluation.tracking.query(trackUid, traceId)`
Drill-down for one query - adds the retrieved contexts, model and token counts.

- `client.evaluation.tracking.retrievals(trackUid, { limit })`
The per-search rows a track has accumulated (search type, query, document counts, ranking, metrics, latency), most recent first. `limit` is 1-500 (default 100), as for `queries`.

- `client.evaluation.tracking.retrieval(trackUid, spanId)`
Drill-down for one search - adds its judged `documents` (`position`, `id`, `score`, `content`, `relevance`).

```ts
const res = await client.evaluation.tracking.queries(trackUid);
for (const row of res.queries as Array<Record<string, unknown>>) {
  console.log(row.user_input, row.metrics);
}
```

## End-to-end pipeline

The ingestion modules compose end to end — the client manually sequences each step; there is no automatic orchestrator. (Evaluation sits outside this chain: batch scoring via `oneshot`, plus continuous tracking of a live RAG.)

```ts
import {
  NeuroLinker,
  extractRequestUid,
  extractDocumentIds,
  RecursiveConfig,
  Content,
  EmbeddingVector,
  CollectionSchema,
  FieldDef,
  FieldMapping,
  VectorDBConfig,
} from "neurolinker-sdk";

const client = NeuroLinker.fromEnv();

// 1. Extract a PDF
const submit = await client.extraction.extract({
  urls: ["https://arxiv.org/pdf/2301.07041"],
});
const requestUid = extractRequestUid(submit);
const status = await client.extraction.waitForRequest(requestUid);
const docUids = extractDocumentIds(status);

// 2. Create a bucket and attach the extracted documents
const bucketUid = (await client.management.buckets.create({ name: "my-bucket" })).bucket_uid as string;
await client.management.buckets.addSources(bucketUid, {
  sources: [{ requestUid, docUids }],
});

// 3. Chunk
const chunkJob = await client.chunking.jobs.create({
  bucketUid,
  chunking: RecursiveConfig.parse({ method: "recursive", chunkSize: 512, chunkOverlap: 64 }),
});
await client.chunking.jobs.wait(bucketUid, chunkJob.job_uid as string);

// 4. Embed with an internal model (no key required)
const models = await client.embedding.listModels();
const model = (models.models as Array<Record<string, unknown>>).find(
  (m) => (m.vector_types as string[] | undefined)?.includes("dense"),
)!;
const embedJob = await client.embedding.jobs.create({
  bucketUid,
  embeddings: [
    Content.parse({
      contentType: "text",
      inputs: ["content"],
      vectors: [
        EmbeddingVector.parse({
          vectorType: "dense",
          fieldName: "text_dense",
          modelName: model.name as string,
        }),
      ],
    }),
  ],
});
await client.embedding.jobs.wait(bucketUid, embedJob.job_uid as string);

// 5. Create a collection and load the embeddings
const vdb = VectorDBConfig.parse({
  uri: "https://your-cluster-uri",
  apiKey: "<your-vector-db-token>",
});
await client.vectorStore.collections.create({
  collection: CollectionSchema.parse({
    name: "my_collection",
    fields: [
      FieldDef.parse({ name: "chunk_id", dtype: "text", isPrimary: true }),
      FieldDef.parse({ name: "content", dtype: "text" }),
      FieldDef.parse({ name: "text_dense", dtype: "dense_vector", dim: 1024 }),
    ],
  }),
  vectorDbConfig: vdb,
});
const loadJob = await client.vectorStore.jobs.create({
  bucketUid,
  collectionName: "my_collection",
  fieldMappings: [
    FieldMapping.parse({ name: "chunk_id", source: "item_id" }),
    FieldMapping.parse({ name: "content", source: "chunk_content" }),
    FieldMapping.parse({ name: "text_dense", source: "text_dense" }),
  ],
  vectorDbConfig: vdb,
});
await client.vectorStore.jobs.wait(bucketUid, loadJob.job_uid as string);
```

## Error handling

The SDK throws two error types, both importable from `neurolinker-sdk`:

- **`NeuroLinkerAPIError`** — non-2xx response from the API. Carries `statusCode`, `method`, `url`, `responseText`, `responseJson`.
- **`NeuroLinkerConfigError`** — client-side validation failure (missing config, invalid argument, schema validation).

## Support

- **Platform documentation** (pricing, quotas, account management): https://neurolinker.ainexxo.com/docs/
- **API key & dashboard**: https://neurolinker.ainexxo.com (login → API KEY section)
- **Bug reports & feature requests**: open an issue on the SDK repository.

## License

Released under the MIT License — see the [`LICENSE`](./LICENSE) file at the project root.
