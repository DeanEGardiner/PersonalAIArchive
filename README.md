# Personal AI Archive

> **A digital second brain and research companion for storing, classifying, and searching all your private and public AI interactions.**

Personal AI Archive is a secure, local-first desktop and web application providing complete data ownership for your AI chats, documents, notes, local folders, and synced emails. It connects with Google Gemini and 100% offline local models (Ollama, LM Studio), indexing everything into a local SQLite database with FTS5 full-text search and vector embeddings.

---

## ✨ Key Features

- **Multi-Provider AI Gateway & Multimodal Vision**: Switch between Google Gemini and offline local models (Ollama `:11434`, LM Studio `:1234/v1`) with live health indicators and image attachment support across Gemini, LM Studio, and Ollama.
- **Document Writer**: TipTap 3 WYSIWYG & raw Markdown editor featuring folder organization and sorting, document tags with autocomplete, AI writing assistant (Edit, Refine, Review, Update), version history & diffing, spellcheck, `.docx` export, and opt-in two-way Obsidian sync.
- **Two-Way Obsidian Vault Sync & Tags Bar**: Incremental `mtime` + SHA-256 vault sync with FTS5 search (`obsidian_notes_fts`), editable full-width tags bar writing YAML `tags:` frontmatter directly to `.md` files, and one-click **Open in Writer** / **Insert into Chat**.
- **Interactive Knowledge Mind Map**: Force-directed graph linking Obsidian notes, Writer documents (including unsynced documents), `#tags`, `[[wikilinks]]`, conversations, and digests.
- **Local Folders & IMAP Email Archive**:
  - **Local Folders**: Index local directories (`folder_files_fts`), preview files, and run AI Q&A over folder contents.
  - **Email Archive**: Read-only IMAP mailbox sync (`email_messages_fts` + vector embeddings), attachment extraction, hover-delete on synced copies, AI summarization, and **Ask Email** hybrid search Q&A.
- **Hybrid FTS5 + Vector Search**: Combines SQLite FTS5 lexical matching with cosine-similarity vector embeddings for accurate local retrieval across conversations, notes, and emails.
- **Google Search AI Grounding & Hyperlink Hover Summarizer**: Execute real-time grounded web queries with citations, or hover over any link in chat to scrape and summarize the page.
- **Automated Intelligence Digest**: Incremental or full-archive topic categorization and executive digests with optional **Private AI Only** enforcement.
- **Data Portability & Native macOS App**: One-click Obsidian Vault (`.zip`) export, JSON database backup/restore (Merge or Replace), and standalone Apple Silicon / Intel macOS `.dmg` packaging via Electron.

---

## 📸 Interface Preview

### Unified Chat Workspace
![Unified Chat Workspace](docs_screenshots/01_chat_workspace.png)

### Document Writer (Folders, Tags & AI Assistant)
![Document Writer](docs_screenshots/02_document_writer.png)

### Obsidian Notes Explorer & Tags Bar
![Obsidian Notes Explorer](docs_screenshots/03_obsidian_notes_explorer.png)

### Knowledge Mind Map
![Knowledge Mind Map](docs_screenshots/04_knowledge_mind_map.png)

### Local Folders Explorer
![Local Folders Explorer](docs_screenshots/05_local_folders.png)

### Email Archive & Ask Email AI
![Email Archive](docs_screenshots/06_email_archive.png)

### Archive Explorer & Full-Text Search
![Archive Explorer](docs_screenshots/07_archive_explorer.png)

### Intelligence Dashboard & Topic Categorization
![Intelligence Dashboard](docs_screenshots/08_intelligence_digest.png)

### Settings & Provider Endpoints
![Settings Modal](docs_screenshots/09_settings_modal.png)

---

## 🚀 Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+)
- (Optional) [Ollama](https://ollama.com/) or [LM Studio](https://lmstudio.ai/) for offline local AI models.

### Installation
```bash
git clone https://github.com/DeanEGardiner/PersonalAIArchive.git
cd PersonalAIArchive
npm install
npm --prefix client install
```

### Configuration
Copy `.env.example` to `.env` (optional):
```bash
cp .env.example .env
```
*Note: API keys can also be configured securely inside the application UI under Settings and stored in your local SQLite database.*

### Running Locally
```bash
# Terminal 1: Start Backend API (runs on http://localhost:3002)
npm run server

# Terminal 2: Start Frontend Dev Server (runs on http://localhost:5173)
npm run client

# Or launch the Electron desktop app / package macOS DMG
npm run electron
npm run pack:mac
```

Navigate to [http://localhost:5173](http://localhost:5173) in your browser.

---

## 🏛️ System Architecture

Refer to [`System_Architecture_and_Processes.md`](System_Architecture_and_Processes.md) for complete technical specifications, data schemas, sequence diagrams, and process workflows.

---

## 📄 License
[PolyForm Noncommercial License 1.0.0](LICENSE) — free to use, modify, and share for personal, educational, and non-commercial purposes; commercial distribution or sales are not permitted without a separate commercial license.
