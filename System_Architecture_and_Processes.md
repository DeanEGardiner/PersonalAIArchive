# Personal AI Archive - Architecture & System Specifications

This document outlines the complete system architecture, component breakdown, key technical processes, data design, and operational specifications for the **Personal AI Archive** application.

---

## 1. System Outline & Component Hierarchy

The application is structured into four primary layers designed for high modularity, offline-first reliability, strict privacy isolation, and multi-provider AI communication.

```
Personal AI Archive
├── 1. Presentation Layer (Frontend UI - React 19 + Vite 8 @ Port 5173)
│   ├── Chat Workspace (ChatView.jsx)
│   │   ├── Multi-Mode Triple Action Composer (Standard Post, Archive AI Analysis, Google Search AI)
│   │   ├── Real-time SSE Token Streaming with live optimistic message updates
│   │   ├── Instant Stop Generation button with server-side AbortController signal
│   │   ├── Multimodal Attachment Bar (Image preview, upload, drag-and-drop for Gemini, LM Studio & Ollama)
│   │   └── Dynamic Source Cards & Citations (Domain badges, external link cards)
│   ├── Document Writer (DocumentWriterView.jsx)
│   │   ├── TipTap 3 WYSIWYG Markdown Editor & Raw Markdown Toggle
│   │   ├── Folder Organization & Sorting (document_folders, drag-and-drop assignment)
│   │   ├── Document Tags Bar (tags_json chips, comma/Enter entry, autocomplete, Obsidian YAML sync)
│   │   ├── AI Writing Assistant (Edit, Refine, Review, Update via streaming SSE)
│   │   ├── Version History & Diff Viewer (document_versions snapshots & restore)
│   │   ├── Find/Replace Bar, Spellcheck & .docx Export
│   │   └── Opt-in Two-Way Obsidian Sync toggle per document
│   ├── Obsidian Notes Explorer (ObsidianNotesView.jsx)
│   │   ├── Live Vault Sync Status indicator & manual "Sync Vault Now" trigger
│   │   ├── Debounced Full-Text Search across imported vault notes (obsidian_notes_fts)
│   │   ├── Full-Width Tags Bar (edits YAML frontmatter on disk, DB & linked Writer docs)
│   │   ├── Note Inspector (Metadata, path, timestamps, Find in Note)
│   │   └── Context Actions (Open in Writer, Insert into Chat)
│   ├── Knowledge Mind Map (MindMapView.jsx)
│   │   ├── Interactive Force-Directed Graph (Global, Tag-Centered, and Query-Centered modes)
│   │   ├── Unified Nodes (Obsidian Notes, Writer Documents incl. unsynced, #Tags, [[Wikilinks]], AI Conversations, Digests)
│   │   └── Direct Navigation (Open in Vault Reader, Open in Document Writer, Open in Chat, Ask AI)
│   ├── Local Folders Explorer (FoldersView.jsx)
│   │   ├── Local Directory Indexing (indexed_folders, folder_files, folder_files_fts)
│   │   ├── File Search & Content Preview
│   │   └── Ask Folder AI Q&A (folder_queries) & Send to Writer
│   ├── Email Archive & AI Analyst (EmailView.jsx)
│   │   ├── IMAP Mailbox Sync (email_accounts, email_messages, email_messages_fts, email_embeddings)
│   │   ├── Full-Text Search, Attachment Download, & Hover-Delete on Synced Messages
│   │   ├── AI Email Summarization & Send to Writer
│   │   └── Ask Email Hybrid FTS5 + Vector Embedding Q&A (email_queries)
│   ├── Archive Explorer (ArchiveView.jsx)
│   │   ├── Chronological conversation timeline with provider/model filtering
│   │   ├── Full-Text Search across historical turns (messages_fts)
│   │   └── Message inspector & conversation deletion
│   ├── Intelligence Dashboard (SummaryView.jsx)
│   │   ├── Topic categorization cards & recommendation badges
│   │   ├── Global Executive Archive Digest viewer
│   │   └── Summarization Trigger (Incremental vs. Full Re-run with private AI enforcement)
│   ├── Settings & Portability Modals (SettingsModal.jsx, RestoreModal.jsx)
│   │   ├── Gemini API Key (masked as ••••<last4>), Ollama (:11434) & LM Studio (:1234/v1) Base URLs
│   │   ├── Embedding Provider configuration (default: LM Studio)
│   │   ├── Obsidian Vault path configuration with debounced validation
│   │   ├── IMAP Email Account management
│   │   ├── Privacy Enforcement Toggle ("Use only private AI for summarization")
│   │   └── One-click Obsidian Vault (.zip) export & JSON database backup/restore
│   └── Interactive Hyperlink Summarizer (FormattedText.jsx)
│       └── Hover pop-up tooltip: "Please provide an AI summary of this page"
│
├── 2. Core Service Layer (Application Engine - Node.js Express @ Port 3002)
│   ├── Security & Host Binding (index.js)
│   │   ├── Strict localhost isolation (bound exclusively to 127.0.0.1)
│   │   ├── Origin-restricted CORS middleware (localhost / 127.0.0.1 origins only)
│   │   └── API Key Masking Engine (GET /api/settings masks secrets; POST ignores masked values)
│   ├── Central Configuration Module (config.js)
│   │   ├── Unified model defaults, fallback lists, and provider URL normalization
│   │   └── Conversation history turn/char budget management (12 turns / 4,000 chars)
│   ├── Model Provider Router (providers.js)
│   │   ├── Unified streaming interface (streamChat, analyzeArchiveKnowledge, googleSearchAI, summarizeURL)
│   │   ├── Multimodal image encoding (fileToBase64 / fileToGenerativePart) for Gemini, LM Studio & Ollama
│   │   ├── Live System Date & Time Anchor injection into model system prompts
│   │   ├── Provider Health Probing with 10-minute memory cache for Gemini model list
│   │   ├── Robust chunk-buffered line parsing for Ollama NDJSON streams
│   │   └── LM Studio json_schema constraint support with automatic retry fallback
│   ├── Hybrid Search & Vector Embeddings (hybridSearch.js, embeddingService.js)
│   │   ├── Combines SQLite FTS5 lexical matching with cosine-similarity vector embeddings
│   │   └── Indexes messages, summaries, Obsidian notes/chunks, digests, and emails
│   ├── Two-Way Obsidian Vault Sync Engine (obsidianSync.js)
│   │   ├── Vault partition isolation: imports notes outside "AI Archive/"; exports to "AI Archive/"
│   │   ├── Incremental change detection via filesystem mtime and SHA-256 checksums
│   │   ├── Two-way sync for Writer documents (incl. YAML tags: frontmatter) & live updateNoteTags
│   │   └── Transactional database upsert with automatic FTS5 trigger synchronization
│   ├── Document Writer & Export Services (documentService.js, docxExporter.js)
│   │   ├── Document CRUD, folder organization, version snapshots, and tag normalization/frontmatter sync
│   │   └── Native .docx document export
│   ├── Knowledge Graph Engine (mindmapService.js)
│   │   └── Builds Global, Tag-Centered, and Query-Centered graphs across Notes, Writer Docs, Tags & Chats
│   ├── Local Folder & Email Services (folderService.js, emailService.js)
│   │   ├── Recursive local folder indexing, FTS5 search, and folder Q&A
│   │   └── IMAP sync, attachment text extraction, hybrid-search Ask Email, and soft-delete
│   └── Summarization & Topic Extraction Pipeline (summarizer.js)
│       ├── Strict private AI enforcement (rejects cloud routing when enabled)
│       ├── Deduplication engine: upserts active summaries and soft-deletes superseded records
│       └── Dual persistence: writes both SQLite rows and Markdown notes on disk
│
├── 3. Data & Storage Layer (Local Persistence & Security - db.js)
│   ├── SQLite Embedded Database (data/archive.db via better-sqlite3 with WAL mode)
│   ├── Versioned Migration Engine (PRAGMA user_version = 17)
│   ├── Performance B-Tree Indexes across conversations, messages, attachments, documents & emails
│   ├── FTS5 Virtual Tables (messages_fts, obsidian_notes_fts, folder_files_fts, email_messages_fts)
│   ├── Vector Embedding Tables (message, summary, obsidian_note, obsidian_chunk, digest, email)
│   ├── Local Summaries Vault (data/summaries/*.md), Media Store (data/media/), Email Attachments (data/email_attachments/)
│   └── Portable Backup Handler (Streaming dynamic Obsidian Vault .zip via archiver & JSON export/restore)
│
└── 4. AI Provider Integration Layer (Adapters)
    ├── Google Gemini Adapter (@google/genai SDK, gemini-3.8-flash, live web search grounding)
    ├── Ollama Adapter (Local offline REST API on default port 11434 with multimodal images & format: 'json')
    └── LM Studio Adapter (Local OpenAI-compatible API on default port 1234/v1 with image_url vision & json_schema)
```

---

## 2. Storage, Synchronization & Data Schema Design

### Storage Architecture: SQLite with FTS5, Vector Embeddings & Local Blob Stores
- **Single Source of Truth**: All structured data resides in a local `archive.db` using `better-sqlite3` with Write-Ahead Logging (`WAL`) enabled for fast concurrent reads and atomic writes.
- **Versioned Migrations**: Managed via `PRAGMA user_version` (currently at version **17**). Schema enhancements, indexes, embedding tables, and virtual tables run incrementally on startup.
- **Full-Text Search (FTS5)**:
  - `messages_fts` and `obsidian_notes_fts` use external-content indexing with SQLite `AFTER INSERT`, `AFTER DELETE`, and `AFTER UPDATE` triggers.
  - `folder_files_fts` indexes local folder files (`folder_files`).
  - `email_messages_fts` indexes synced email subjects, senders, recipients, bodies, and extracted attachment text.
- **Vector Embeddings**: Stored as local embedding blobs/records in `message_embeddings`, `summary_embeddings`, `obsidian_note_embeddings`, `obsidian_chunk_embeddings`, `digest_embeddings`, and `email_embeddings` for hybrid lexical + semantic retrieval.
- **Local Blob Stores**:
  - `data/media/`: Uploaded chat image attachments served by Express at `/media/`.
  - `data/email_attachments/`: Extracted email attachments served via `/api/email/attachments/:msgId/:fileName`.
  - `data/summaries/`: Local Markdown copies of generated executive and topic digests.

### Two-Way Obsidian Vault Synchronization Architecture

The application synchronizes bi-directionally with a local Obsidian Vault while preserving strict boundary safety:

```
Obsidian Vault Root (<VaultPath>/)
├── Notes/               ──┐
├── Projects/              │  IMPORT DIRECTION (Vault -> DB)
├── Daily/                 │  - Scans markdown files OUTSIDE "AI Archive/"
└── Any_Other_Folder/    ──┘  - Skips unchanged files via mtime & SHA-256 checks
                              - Upserts into obsidian_notes & obsidian_notes_fts
                              - Extracts YAML frontmatter & inline #tags
├── AI Archive/          ──┐
│   ├── Conversations/     │  EXPORT DIRECTION (DB -> Vault)
│   ├── Summaries/         │  - Writes timestamped markdown exports with YAML frontmatter
│   └── Documents/       ──┘  - Syncs opted-in Writer documents (export_to_obsidian = 1) with YAML tags:
                              - Ignored by the import scanner to prevent feedback loops
```

1. **Vault Partitioning & Boundary Isolation**:
   - Folders ignored during import: `AI Archive/`, `.obsidian`, `.trash`, `.git`, `attachments`, `node_modules`.
   - The export process writes **exclusively** to `<Vault>/AI Archive/`. User notes in other folders are only updated when the user explicitly edits tags via the Obsidian Notes tags bar (`PATCH /api/obsidian/notes/:id/tags`).
2. **Incremental High-Speed Sync**:
   - Compares disk file `mtime` with `mtime_ms` stored in SQLite. If unchanged, file reads and hashing are skipped.
   - If `mtime` changed, computes the SHA-256 hash. If content matches, only the timestamp is updated.
   - All DB operations execute within an atomic `db.transaction`.

---

### Data Schema Design

```mermaid
erDiagram
    CONVERSATIONS ||--o{ MESSAGES : contains
    MESSAGES ||--o{ ATTACHMENTS : attaches
    CATEGORIES ||--o{ ARCHIVE_SUMMARIES : summarizes
    OBSIDIAN_NOTES ||--o{ OBSIDIAN_CHUNKS : chunks_into
    DOCUMENT_FOLDERS ||--o{ DOCUMENTS : organizes
    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : snapshots
    INDEXED_FOLDERS ||--o{ FOLDER_FILES : indexes
    INDEXED_FOLDERS ||--o{ FOLDER_QUERIES : logs
    EMAIL_ACCOUNTS ||--o{ EMAIL_MESSAGES : syncs

    CONVERSATIONS {
        string id PK
        string title
        timestamp created_at
        timestamp updated_at
        boolean is_deleted
        string default_provider
        string default_model
        boolean export_to_obsidian
    }

    MESSAGES {
        string id PK
        string conversation_id FK
        string role
        string post_type
        text content
        string status
        timestamp timestamp
        boolean is_deleted
        string provider
        string model
        text metadata_json
    }

    ATTACHMENTS {
        string id PK
        string message_id FK
        string file_name
        string file_path
        string mime_type
        integer file_size
    }

    DOCUMENTS {
        string id PK
        string title
        text content_md
        string folder_id FK
        text tags_json
        boolean export_to_obsidian
        string obsidian_rel_path
        string obsidian_checksum
        string current_version_id
        integer word_count
        timestamp updated_at
        boolean is_deleted
    }

    DOCUMENT_FOLDERS {
        string id PK
        string name
        timestamp created_at
        timestamp updated_at
    }

    DOCUMENT_VERSIONS {
        string id PK
        string document_id FK
        integer version_number
        string label
        text content_md
        string author_type
        timestamp created_at
    }

    OBSIDIAN_NOTES {
        string id PK
        string file_name
        string rel_path
        string title
        text content
        string checksum
        integer mtime_ms
        timestamp updated_at
    }

    EMAIL_ACCOUNTS {
        string id PK
        string email
        string imap_host
        integer imap_port
        string status
        timestamp last_sync_at
    }

    EMAIL_MESSAGES {
        string id PK
        string account_id FK
        string mailbox
        string subject
        string from_addr
        string to_addr
        string date_iso
        text body_text
        text attachments_json
        text attachment_text
        text summary_md
        boolean is_deleted
    }

    INDEXED_FOLDERS {
        string id PK
        string folder_path
        string name
        integer file_count
        timestamp last_indexed_at
    }

    FOLDER_FILES {
        string id PK
        string folder_id FK
        string rel_path
        string file_name
        text content_text
        integer mtime_ms
    }

    SETTINGS {
        string key PK
        text value
        timestamp updated_at
    }
```

---

## 3. Key Processes & Execution Flows

### Process 1: Unified Multi-Mode Posting & Multimodal SSE Streaming

The unified posting flow merges standard messages, archive knowledge synthesis, and live web search into a single streaming endpoint (`/api/conversations/:id/posts?stream=true`).

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as ChatView / Composer
    participant API as client/src/api.js (streamPost)
    participant Server as Express Backend (:3002)
    participant Provider as Model Provider Router
    participant DB as SQLite (archive.db)

    User->>UI: Types inquiry, attaches image, selects Mode (Standard / AI Analysis / Google Search)
    UI->>API: streamPost(convId, { content, mode, provider, model, attachment })
    API->>Server: POST /api/conversations/:id/posts?stream=true
    Server->>DB: Persist User Message & Attachment (timestamp = now)
    Server-->>API: SSE event: init { userMessage, conversationId }
    UI->>UI: Render user bubble optimistically

    alt Mode == "standard"
        Server-->>API: SSE event: done { userMessage, aiResponse: null }
        API-->>UI: Complete turn
    else Mode == "ai_analysis"
        Server->>DB: Query 12 multi-turn history messages with timestamps
        Server->>DB: Hybrid Search (FTS5 + Vector Embeddings) across archive & Obsidian notes
        Server->>Provider: analyzeArchiveKnowledge({ userPost, archiveContext, conversationHistory, images, ... })
        Note over Provider: Encodes images as inlineData (Gemini), image_url base64 (LM Studio), or images[] (Ollama)
        loop Token Streaming
            Provider-->>Server: chunk (token delta)
            Server-->>API: SSE event: chunk { text: delta }
            API-->>UI: Append to streamingText (live render)
        end
        Server->>DB: Persist Assistant Message (status="completed", timestamp = now)
        Server-->>API: SSE event: done { aiResponse, status: "completed" }
    else Mode == "google_search"
        Server->>Provider: googleSearchAI({ query, model, images, ... })
        loop Grounded Token Streaming
            Provider-->>Server: chunk (text + grounding metadata)
            Server-->>API: SSE event: chunk { text: delta }
            API-->>UI: Append to streamingText
        end
        Server->>DB: Persist Assistant Message with Citation Cards
        Server-->>API: SSE event: done { aiResponse, status: "completed" }
    end

    opt User clicks "Stop"
        User->>UI: Click Stop Generation
        UI->>API: abortController.abort()
        API->>Server: Terminate HTTP connection
        Server->>Provider: AbortSignal triggered
        Server->>DB: Persist partial output (status="interrupted")
        Server-->>API: SSE event: done { status: "interrupted" }
    end
```

#### Real-Time Temporal Anchoring
To prevent hallucinated or stale dates in local offline models (e.g., LM Studio templates with hardcoded dates), the server injects explicit temporal context:
1. **System Prompt**: `CURRENT SYSTEM DATE & TIME: ${nowIso} (${nowDateStr}, ${nowTimeStr})`
2. **Current Post Header**: `CURRENT USER POST [${nowIso}]:\n"""\n${userPost}\n"""`
3. **Multi-Turn History**: Each turn includes its timestamp: `${role} [${timestamp}]: ${content}`
4. **Retrieved Notes**: Notes include their modification time: `[Obsidian Note: "${title}"] (${rel_path}) [Updated: ${noteTime}]`

---

### Process 2: Two-Way Obsidian Vault Synchronization Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Auto-Sync
    participant UI as ObsidianNotesView / SettingsModal
    participant Server as Express /api/obsidian/sync
    participant Engine as obsidianSync.js
    participant Vault as Local Obsidian Vault (<VaultPath>)
    participant DB as SQLite & FTS5

    User->>UI: Click "Sync Vault Now" (or trigger background sync)
    UI->>Server: POST /api/obsidian/sync
    Server->>Engine: sync(vaultPath)

    rect rgb(20, 25, 45)
    Note over Engine,Vault: Step 1: Import Vault Notes (Vault -> DB)
    Engine->>Vault: Walk directory tree (ignoring "AI Archive/", ".obsidian", etc.)
    loop For each .md file
        Engine->>Engine: Compare disk mtime with DB mtime_ms
        alt mtime unchanged
            Engine->>Engine: Skip file read & SHA-256 calculation
        else mtime changed
            Engine->>Vault: Read file & calculate SHA-256 hash
            alt Hash matches
                Engine->>DB: Update mtime_ms only
            else Content changed / New file
                Engine->>DB: Upsert into obsidian_notes (within db.transaction)
                DB->>DB: Triggers obsidian_fts_au / ai update obsidian_notes_fts
            end
        end
    end
    Engine->>DB: Delete obsidian_notes rows no longer found on disk
    end

    rect rgb(35, 20, 45)
    Note over Engine,Vault: Step 2: Export Conversations, Summaries & Writer Docs (DB -> Vault)
    Engine->>DB: Query active conversations & messages
    Engine->>Vault: Write <Vault>/AI Archive/Conversations/YYYY-MM-DD_Title_id.md
    Engine->>DB: Query active archive summaries & categories
    Engine->>Vault: Write <Vault>/AI Archive/Summaries/Category_Name.md & Global_Archive_Digest.md
    Engine->>DB: Query opted-in Writer documents (export_to_obsidian = 1)
    Engine->>Vault: Sync <Vault>/AI Archive/Documents/*.md with YAML tags: frontmatter
    end

    Engine->>DB: Update 'obsidian_last_sync' setting
    Engine-->>Server: Return { success: true, totalVaultNotes, importedCount, updatedCount, deletedCount, exportedCount, durationMs }
    Server-->>UI: Render updated note badges & toast confirmation
```

---

### Process 3: AI Summarization, Categorization & Deduplication Pipeline

```mermaid
flowchart TD
    Start([User triggers 'Generate AI Digest']) --> CheckPrivacy{Settings: 'Use Only Private AI' enabled?}
    CheckPrivacy -->|Yes| EnforceLocal[Restrict provider to local: Ollama or LM Studio]
    CheckPrivacy -->|No| AllowAll[Allow configured provider: Gemini, Ollama, LM Studio]

    EnforceLocal --> SelectMode{Mode: Incremental vs Full Re-run}
    AllowAll --> SelectMode

    SelectMode -->|Incremental| GetCoverage[Fetch coverage_end of latest active summary]
    GetCoverage --> FetchNew[Query messages WHERE timestamp > coverage_end]
    SelectMode -->|Full Re-run| FetchAll[Query all messages in archive]

    FetchNew --> BuildArchiveText[Build compact timestamped log representation]
    FetchAll --> BuildArchiveText

    BuildArchiveText --> ProviderDispatch{Provider}
    ProviderDispatch -->|Ollama| OllamaFormat[Set format: 'json']
    ProviderDispatch -->|LM Studio| LMStudioFormat["Set response_format: { type: 'json_schema', ... }"]
    ProviderDispatch -->|Gemini| GeminiFormat[Set responseMimeType: 'application/json']

    OllamaFormat --> ExecuteAI[Execute Model Inference & Stream Tokens]
    LMStudioFormat --> ExecuteAI
    GeminiFormat --> ExecuteAI

    ExecuteAI --> CleanJSON[Strip reasoning/think tags & extract outer JSON object]
    CleanJSON --> ParseJSON[Parse JSON: global_summary & categories list]

    ParseJSON --> Deduplicate[Deduplication: Soft-delete older summaries: is_deleted = 1]
    Deduplicate --> SaveDB[(Insert new archive_summaries rows into SQLite)]
    SaveDB --> WriteDisk[(Write Markdown digest files to data/summaries/*.md)]
    WriteDisk --> Complete([Digest generation complete - Dashboard updated])
```

#### Privacy & Resilience Highlights
1. **Privacy Mode Enforcement**: If `only_private_ai_summarization` is true, attempts to route to Gemini throw a hard error.
2. **Deduplication**: Superseded summaries are soft-deleted (`is_deleted = 1`), preventing infinite row growth while preserving audit history.
3. **LM Studio Schema Handling**: Uses `json_schema` constraint compliant with LM Studio v0.3+, with automatic retry fallback if a model does not support grammar enforcement.
4. **Reasoning Extraction**: Cleanly strips internal `<think>...</think>` tags emitted by models like Qwen or DeepSeek-R1.

---

### Process 4: Document Tags, Obsidian Notes & Knowledge Mind Map Integration

1. **Unified Tag Storage & Hydration**:
   - Writer documents persist tags in `documents.tags_json`, while Obsidian notes store tags in YAML frontmatter (`tags:`) and inline `#tags`.
   - `documentService.hydrateDocumentTags` backfills `tags` from Markdown frontmatter/`#tags` for legacy or imported documents, while `obsidianSync.attachNoteTags` attaches extracted tags to every note returned by `searchNotes` and `getNoteById`.
2. **Live Tag Editing**:
   - Editing tags in **Document Writer** updates `documents.tags_json` via `PATCH /api/documents/:id` and writes YAML `tags:` frontmatter on Obsidian export.
   - Editing tags in **Obsidian Notes** (`PATCH /api/obsidian/notes/:id/tags`) updates the `.md` file on disk (removing empty `tags:` frontmatter when cleared), updates `obsidian_notes`, and syncs `tags_json` on any linked Writer document.
3. **Mind Map Indexing (Sync-Optional)**:
   - `mindmapService.js` merges `obsidian_notes` and non-deleted `documents` (deduplicating synced files by `obsidian_rel_path`), so unsynced Writer documents and their tags appear in the Global, Tag-Centered, and Query-Centered force graphs.

---

### Process 5: Hybrid Search & Ask Email / Archive Q&A

1. **Dual Retrieval (`hybridSearch.js` & `emailService.js`)**:
   - Queries are evaluated against both **SQLite FTS5** lexical indexes and **cosine similarity** over locally generated vector embeddings (`embeddingService.js`, defaulting to LM Studio embeddings).
   - Results are fused and ranked before assembling bounded context for the active AI provider.
2. **Email Sync & Soft-Delete**:
   - `emailService.js` syncs IMAP mailboxes, extracts text from common attachments into `attachment_text`, indexes `email_messages_fts` and `email_embeddings`, and supports soft-deleting synced messages without affecting the remote mail server.

---

### Process 6: Interactive Hyperlink Hover Summarization

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Bubble as Message Bubble / FormattedText
    participant Tooltip as Pop-up Card
    participant UI as ChatView
    participant Server as Express Backend (:3002)

    User->>Bubble: Hovers cursor over external link (e.g. https://example.com/article)
    Bubble->>Tooltip: Render pop-up: "Please provide an AI summary of this page"
    User->>Tooltip: Clicks summary button
    Tooltip->>UI: Submit automated prompt: "Please provide an AI summary of this page: https://example.com/article"
    UI->>Server: POST /api/conversations/:id/posts?stream=true
    Server->>Server: Fetch URL content & strip HTML to Markdown
    Server->>Server: Route to provider with summarization prompt
    Server-->>UI: Real-time token streaming of webpage analysis
    UI-->>User: Render completed analysis bubble with citation link
```

---

### Process 7: JSON Archive Backup & Cross-Instance Restoration

The system provides zero-vendor-lockin data portability through comprehensive JSON export and two-way restoration, allowing complete historical archives to be seamlessly backed up or migrated to new or different instances.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Client UI (ArchiveView / SettingsModal)
    participant Modal as RestoreModal
    participant Server as Express Backend (:3002)
    participant DB as SQLite (archive.db)
    participant FTS as messages_fts (FTS5)

    Note over User,DB: Export Flow (Instance A)
    User->>UI: Clicks "JSON Backup"
    UI->>Server: GET /api/export/json
    Server->>DB: Query non-deleted conversations, messages, categories, summaries, attachments
    Server-->>User: Streams "personal_ai_archive_backup.json"

    Note over User,DB: Restore Flow (Instance B or Fresh Installation)
    User->>UI: Clicks "Restore Backup"
    UI->>Modal: Opens RestoreModal dialog
    User->>Modal: Selects/drops backup.json file
    Modal->>Server: POST /api/restore/preview (FormData)
    Server-->>Modal: Returns metadata, counts (conversations, messages, etc.), and sample titles
    Modal-->>User: Displays verified backup card & strategy options ("Merge" vs "Replace")
    User->>Modal: Chooses strategy & clicks "Restore Archive"
    Modal->>Server: POST /api/restore/json (FormData: file + mode)
    
    rect rgb(30, 41, 59)
        Note over Server,FTS: Atomic SQLite Transaction
        Server->>DB: BEGIN TRANSACTION
        alt Mode == 'replace'
            Server->>DB: Wipe existing messages, conversations, summaries, categories
        end
        Server->>DB: Upsert categories (with name conflict resolution)
        Server->>DB: Upsert conversations (retaining model/provider config)
        Server->>DB: Upsert messages (creating parent placeholders if needed)
        Server->>DB: Upsert attachments & summaries
        Server->>FTS: INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')
        Server->>DB: COMMIT TRANSACTION
    end

    Server-->>Modal: Returns success response { success: true, mode, counts }
    Modal-->>UI: Dispatches onRestored callback
    UI->>Server: Refreshes conversations, summaries, categories, and FTS timeline
    UI-->>User: Displays success notification & opens restored threads
```

#### Restoration Strategy Specifications:
1. **Merge Mode (`mode: 'merge'`) (Default)**:
   - Safely merges incoming backup conversations, messages, topics, and summaries into the target database.
   - Primary key conflicts are upserted with updated contents without deleting or altering existing conversations unique to the current instance.
2. **Replace Mode (`mode: 'replace'`)**:
   - Cleanses existing conversation threads, messages, attachments, and summaries, creating an exact replica of the source instance backup.
   - Preserves local application configuration (API credentials, local Ollama/LM Studio endpoints, and Obsidian vault paths) in the `settings` table.
3. **Foreign Key Self-Healing**:
   - If an imported message references a conversation ID not present in the backup array, a placeholder conversation row is automatically provisioned to maintain strict relational constraints (`PRAGMA foreign_keys = ON`).
4. **Instant FTS5 Search Synchronization**:
   - Executes `INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')` within the post-restore cycle, ensuring all imported content is immediately searchable across sub-millisecond full-text queries.

---

## 4. Current Implementation Status & Operational Runbook

### Active Port Architecture & Host Isolation
- **Backend API Server**: `http://127.0.0.1:3002`
  - Explicitly bound to `127.0.0.1` (localhost only).
  - CORS whitelist restricted to local browser clients (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:3002`, `http://127.0.0.1:3002`).
- **Frontend Client (Vite Dev)**: `http://localhost:5173`
  - Proxies `/api`, `/summaries-files`, and `/media` to `http://127.0.0.1:3002`.
- **Local AI Endpoints**:
  - Ollama: `http://localhost:11434`
  - LM Studio: `http://localhost:1234/v1`

---

### Codebase Directory Structure

```
/Users/deangardiner/PersonalAIArchive
├── server/
│   ├── config.js            # Central configuration, model defaults, settings masking & limits
│   ├── db.js                # Versioned SQLite migrations (PRAGMA user_version = 17), indexes, FTS5
│   ├── documentService.js   # Document Writer CRUD, folders, versions, tags & YAML frontmatter
│   ├── docxExporter.js      # Native .docx export for Document Writer documents
│   ├── emailService.js      # IMAP email sync, FTS5/vector search, Ask Email Q&A & soft-delete
│   ├── embeddingService.js  # Local/cloud vector embedding generation & cosine similarity
│   ├── folderService.js     # Local directory indexing, FTS5 search & folder Q&A
│   ├── hybridSearch.js      # Combined FTS5 + vector embedding retrieval
│   ├── index.js             # Express app, 127.0.0.1 binding, restricted CORS, SSE & REST APIs
│   ├── mindmapService.js    # Force-graph builder across Obsidian notes, Writer docs, tags & chats
│   ├── obsidianSync.js      # Two-way Obsidian Vault sync engine, tag sync, mtime & SHA-256 caching
│   ├── providers.js         # Multi-model provider router (Gemini, Ollama, LM Studio) + vision support
│   └── summarizer.js        # Background topic categorization, digest generator & deduplication
│
├── client/
│   ├── src/
│   │   ├── api.js           # Unified client API wrapper & SSE stream reader (streamPost)
│   │   ├── App.jsx          # Root application state, view routing, active conversation management
│   │   ├── index.css        # Custom design tokens, dark mode, animations, writer/tag/source styles
│   │   ├── main.jsx         # React 19 entry point
│   │   └── components/
│   │       ├── ArchiveView.jsx        # Chronological conversation timeline & FTS search explorer
│   │       ├── ChatView.jsx           # Triple-action composer, streaming bubbles, media upload
│   │       ├── DocumentWriterView.jsx # TipTap 3 editor, folders, tags, AI assistant, versions & DOCX
│   │       ├── EmailView.jsx          # Synced IMAP inbox, search, attachments, Ask Email & summarize
│   │       ├── FoldersView.jsx        # Local folder indexer, file inspector & Ask Folder Q&A
│   │       ├── FormattedText.jsx      # Markdown renderer with hyperlink hover summarization pop-ups
│   │       ├── MindMapView.jsx        # Interactive force-directed knowledge graph & node inspector
│   │       ├── ObsidianNotesView.jsx  # Vault explorer, full-width tags bar, sync status & note inspector
│   │       ├── RestoreModal.jsx       # Backup preview & merge/replace restoration modal
│   │       ├── SettingsModal.jsx      # Provider keys, URLs, embeddings, vault path & email accounts
│   │       ├── Sidebar.jsx            # Primary navigation & conversation thread list
│   │       └── SummaryView.jsx        # Global Executive Digest, category cards & digest trigger
│   ├── dist/                # Production build bundle served statically by Express in production
│   └── vite.config.js       # Dev server proxy configuration (/api, /summaries-files, /media)
│
├── electron/
│   ├── main.js              # Electron main process (lifecycle, window management, embedded Express)
│   └── preload.js           # Context bridge exposing desktop platform metadata
│
├── build/
│   ├── icon.png             # 1024x1024 application icon asset
│   └── icon.icns            # Multi-resolution native Apple icon format for dock & finder
│
├── dist-electron/           # Standalone desktop packaging output (DMG, ZIP and .app bundles)
│
└── data/
    ├── archive.db           # SQLite database file (WAL mode, 17 versioned migrations)
    ├── summaries/           # Local copy of generated Markdown digests (Global_Archive_Digest.md, etc.)
    ├── media/               # Uploaded image attachments repository
    └── email_attachments/   # Extracted email attachment repository
```

---

### Operational Commands

```bash
# Start Backend API Server (Port 3002)
npm run server

# Start Frontend Dev Server (Port 5173 with Vite HMR)
npm run client

# Build Frontend for Production (Output to client/dist)
npm run build:client

# Run Standalone Desktop App in Local Electron Shell
npm run electron

# Package Native macOS Apple Silicon DMG & ZIP (Outputs to dist-electron/)
npm run pack:mac

# Package Native macOS Intel DMG (Outputs to dist-electron/)
npm run pack:mac:intel

# Rebuild Native C++ Node Addons (better-sqlite3) for Electron
npm run rebuild:native

# Lint Client Code
npm --prefix client run lint
```

---

### Verified Implementation Checklist

- [x] **Standalone macOS Desktop Application**: Native Apple Silicon (`arm64`) and Intel (`x64`) `.dmg` installers and `.app` bundles via Electron & electron-builder with embedded Express server and rebuilt `better-sqlite3` native binaries.
- [x] **Zero-Terminal Installation**: Standard drag-to-Applications installer with automated routing to `~/Library/Application Support/Personal AI Archive/data/`.
- [x] **Unified Multi-Mode Posting & Multimodal Vision**: Single composer supporting Standard Posts, Archive AI Analysis, and Google Search AI with live token streaming and image attachment support across Gemini, LM Studio (`image_url`), and Ollama (`images`).
- [x] **Document Writer, Folders, Versions & Tags**: TipTap 3 Markdown/WYSIWYG editor with folder organization, version snapshots/diffs, AI editing assistant, `.docx` export, and document tags synced with Obsidian YAML frontmatter and Mind Map.
- [x] **Two-Way Obsidian Vault Sync**: Incremental sync with `mtime` and SHA-256 caching, FTS5 search (`obsidian_notes_fts`), and editable full-width tags bar writing directly to vault Markdown files.
- [x] **Interactive Knowledge Mind Map**: Force-directed graph linking Obsidian notes, Writer documents (including unsynced documents), `#tags`, `[[wikilinks]]`, conversations, and digests.
- [x] **Local Folders & IMAP Email Archive**: Local directory indexing (`folder_files_fts`), IMAP email sync (`email_messages_fts`, `email_embeddings`), hover-delete, attachment extraction, and hybrid-search Q&A.
- [x] **Hybrid FTS5 + Vector Search**: Combined lexical and cosine-similarity embedding retrieval for Archive AI Analysis and Ask Email.
- [x] **Multi-Provider AI Routing**: Google Gemini, Ollama, and LM Studio with active health probing and 10-minute model list caching.
- [x] **Security Hardening**: Express bound to `127.0.0.1`, restricted CORS origins, and masked API keys (`••••<last4>`) in settings responses.
- [x] **Database Optimization**: Versioned migrations (`PRAGMA user_version = 17`), B-Tree indexes, FTS5 virtual tables, and automatic synchronization triggers.
- [x] **Data Portability**: Dynamic streaming Obsidian Vault (`.zip`) download, complete JSON database backup, and cross-instance restoration modal with safe merge or clean replace strategies.
