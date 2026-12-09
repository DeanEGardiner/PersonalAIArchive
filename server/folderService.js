const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { v4: uuidv4 } = require('uuid');
const execFileAsync = promisify(execFile);
const { PDFParse } = require('pdf-parse');
const mammoth = require('mammoth');
const XLSX = require('xlsx');
const JSZip = require('jszip');
const { db } = require('./db');
const config = require('./config');
const providerRouter = require('./providers');

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB cap per file
const MAX_EXTRACTED_CHARS = 200000;
const MAX_QUERY_CONTEXT_CHARS = 24000;

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl',
  '.yaml', '.yml', '.xml', '.html', '.htm', '.log', '.ini', '.conf',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.sh', '.sql', '.css', '.rtf'
]);

const RICH_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.xlsx', '.xls', '.pptx', '.epub']);
const GOOGLE_SHORTCUT_EXTENSIONS = new Set(['.gdoc', '.gsheet', '.gslides', '.gdraw', '.gform']);
const IGNORED_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', '__pycache__', '.Trash']);

class FolderService {
  detectSourceType(rootPath) {
    const normalized = String(rootPath || '').toLowerCase();
    if (normalized.includes('googledrive') || normalized.includes('google drive')) return 'google_drive';
    if (normalized.includes('onedrive')) return 'onedrive';
    if (normalized.startsWith('/volumes/')) return 'external';
    return 'local';
  }

  computeChecksum(text) {
    return crypto.createHash('sha256').update(text || '', 'utf8').digest('hex');
  }

  isSupportedExtension(ext) {
    return TEXT_EXTENSIONS.has(ext) || RICH_EXTENSIONS.has(ext);
  }

  validateLocalProvider(provider) {
    if (!config.isLocalProvider(provider)) {
      throw new Error('Folders mode only supports local AI providers (Ollama or LM Studio) for drive privacy.');
    }
    return provider;
  }

  listFolders() {
    return db.prepare(`
      SELECT * FROM indexed_folders
      ORDER BY updated_at DESC, name ASC
    `).all();
  }

  getFolder(folderId) {
    return db.prepare('SELECT * FROM indexed_folders WHERE id = ?').get(folderId) || null;
  }

  listFiles(folderId, { search = '' } = {}) {
    const clean = (search || '').trim();
    if (!clean) {
      return db.prepare(`
        SELECT id, folder_id, rel_path, file_name, ext, size_bytes, mtime_ms, char_count,
               summary_md, summary_provider, summary_model, summary_updated_at, status, error_msg, updated_at
        FROM folder_files
        WHERE folder_id = ?
        ORDER BY rel_path ASC
      `).all(folderId);
    }

    const like = `%${clean}%`;
    return db.prepare(`
      SELECT id, folder_id, rel_path, file_name, ext, size_bytes, mtime_ms, char_count,
             summary_md, summary_provider, summary_model, summary_updated_at, status, error_msg, updated_at
      FROM folder_files
      WHERE folder_id = ? AND (file_name LIKE ? OR rel_path LIKE ? OR extracted_text LIKE ?)
      ORDER BY rel_path ASC
    `).all(folderId, like, like, like);
  }

  getFile(fileId) {
    return db.prepare('SELECT * FROM folder_files WHERE id = ?').get(fileId) || null;
  }

  searchFolderContent(folderId, query, limit = 50) {
    const clean = (query || '').trim();
    if (!clean) return [];

    // Try FTS5 first for ranked snippets
    const terms = clean
      .replace(/["'*()]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 1);

    if (terms.length > 0) {
      const ftsExpr = terms.map((w) => `"${w}"*`).join(' AND ');
      try {
        const rows = db.prepare(`
          SELECT f.id, f.folder_id, f.rel_path, f.file_name, f.ext, f.size_bytes, f.char_count,
                 snippet(folder_files_fts, 4, '<mark>', '</mark>', '...', 28) AS snippet,
                 bm25(folder_files_fts) AS rank
          FROM folder_files_fts
          JOIN folder_files f ON f.id = folder_files_fts.file_id
          WHERE folder_files_fts.folder_id = ? AND folder_files_fts MATCH ?
          ORDER BY rank ASC
          LIMIT ?
        `).all(folderId, ftsExpr, limit);
        if (rows.length > 0) return rows;
      } catch (_) {}
    }

    // Fallback to case-insensitive LIKE across path, filename, and extracted text
    const like = `%${clean}%`;
    const rows = db.prepare(`
      SELECT id, folder_id, rel_path, file_name, ext, size_bytes, char_count, extracted_text
      FROM folder_files
      WHERE folder_id = ? AND (file_name LIKE ? OR rel_path LIKE ? OR extracted_text LIKE ?)
      ORDER BY rel_path ASC
      LIMIT ?
    `).all(folderId, like, like, like, limit);

    const lowerClean = clean.toLowerCase();
    return rows.map((r) => {
      const text = r.extracted_text || '';
      const idx = text.toLowerCase().indexOf(lowerClean);
      let snippet = '';
      if (idx >= 0) {
        const start = Math.max(0, idx - 80);
        const end = Math.min(text.length, idx + clean.length + 120);
        snippet = `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`;
      } else {
        snippet = text.slice(0, 180) + (text.length > 180 ? '...' : '');
      }
      return {
        id: r.id,
        folder_id: r.folder_id,
        rel_path: r.rel_path,
        file_name: r.file_name,
        ext: r.ext,
        size_bytes: r.size_bytes,
        char_count: r.char_count,
        snippet
      };
    });
  }

  listQueries(folderId, limit = 50) {
    return db.prepare(`
      SELECT * FROM folder_queries
      WHERE folder_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(folderId, limit).map((q) => {
      let citations = [];
      if (q.citations_json) {
        try { citations = JSON.parse(q.citations_json); } catch (_) {}
      }
      return { ...q, citations };
    });
  }

  async addFolder(rawPath, customName = null) {
    if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new Error('Folder path is required');
    }
    const resolvedPath = path.resolve(rawPath.trim());
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Folder does not exist: ${resolvedPath}`);
    }
    const stat = fs.statSync(resolvedPath);
    if (!stat.isDirectory()) {
      throw new Error(`Path is not a directory: ${resolvedPath}`);
    }

    const existing = db.prepare('SELECT * FROM indexed_folders WHERE root_path = ?').get(resolvedPath);
    if (existing) {
      await this.indexFolder(existing.id);
      return this.getFolder(existing.id);
    }

    const id = uuidv4();
    const name = (customName && customName.trim()) || path.basename(resolvedPath) || resolvedPath;
    const sourceType = this.detectSourceType(resolvedPath);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO indexed_folders (id, name, root_path, source_type, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, name, resolvedPath, sourceType, now, now);

    await this.indexFolder(id);
    return this.getFolder(id);
  }

  removeFolder(folderId) {
    const folder = this.getFolder(folderId);
    if (!folder) throw new Error('Folder not found');
    db.transaction(() => {
      db.prepare('DELETE FROM folder_files_fts WHERE folder_id = ?').run(folderId);
      db.prepare('DELETE FROM indexed_folders WHERE id = ?').run(folderId);
    })();
    return { success: true, id: folderId };
  }

  /**
   * Read-only recursive walk of a folder. Never writes or modifies anything on disk.
   */
  walkDirectory(rootDir, currentDir = rootDir, results = []) {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (err) {
      console.warn(`[FolderService] Cannot read directory ${currentDir}: ${err.message}`);
      return results;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        this.walkDirectory(rootDir, path.join(currentDir, entry.name), results);
      } else if (entry.isFile()) {
        const fullPath = path.join(currentDir, entry.name);
        const relPath = path.relative(rootDir, fullPath);
        results.push({ fullPath, relPath, fileName: entry.name });
      }
    }
    return results;
  }

  async extractText(fullPath, ext) {
    if (TEXT_EXTENSIONS.has(ext)) {
      return fs.readFileSync(fullPath, 'utf8');
    }

    if (ext === '.doc') {
      const { stdout } = await execFileAsync('/usr/bin/textutil', ['-convert', 'txt', '-stdout', fullPath], {
        maxBuffer: 25 * 1024 * 1024
      });
      return stdout || '';
    }

    const buf = fs.readFileSync(fullPath);
    if (ext === '.pdf') {
      const parser = new PDFParse({ data: buf });
      try {
        const parsed = await parser.getText();
        return parsed?.text || '';
      } finally {
        await parser.destroy().catch(() => {});
      }
    }

    if (ext === '.docx') {
      const res = await mammoth.extractRawText({ buffer: buf });
      return res?.value || '';
    }

    if (ext === '.xlsx' || ext === '.xls') {
      const wb = XLSX.read(buf, { type: 'buffer' });
      const parts = [];
      for (const sheetName of wb.SheetNames || []) {
        const sheet = wb.Sheets[sheetName];
        if (!sheet) continue;
        const csv = XLSX.utils.sheet_to_csv(sheet);
        if (csv && csv.trim()) {
          parts.push(`## Sheet: ${sheetName}\n${csv.trim()}`);
        }
      }
      return parts.join('\n\n');
    }

    if (ext === '.pptx') {
      const zip = await JSZip.loadAsync(buf);
      const slideNames = Object.keys(zip.files)
        .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
        .sort((a, b) => {
          const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
          const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
          return numA - numB;
        });

      const slidesText = [];
      for (let i = 0; i < slideNames.length; i++) {
        const xml = await zip.files[slideNames[i]].async('string');
        const matches = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)];
        const text = matches
          .map((m) => m[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'"))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text) {
          slidesText.push(`## Slide ${i + 1}\n${text}`);
        }
      }
      return slidesText.join('\n\n');
    }

    if (ext === '.epub') {
      return this.extractEpubText(buf);
    }

    return '';
  }

  decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }

  htmlToPlainText(html) {
    return this.decodeHtmlEntities(
      String(html || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<(br|hr)\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
    )
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  async extractEpubText(buf) {
    const zip = await JSZip.loadAsync(buf);
    let orderedPaths = [];

    // 1. Follow META-INF/container.xml -> .opf spine order when available
    try {
      const containerFile = zip.file('META-INF/container.xml');
      if (containerFile) {
        const containerXml = await containerFile.async('string');
        const opfPathMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
        const opfPath = opfPathMatch?.[1];
        if (opfPath && zip.file(opfPath)) {
          const opfXml = await zip.file(opfPath).async('string');
          const opfDir = path.posix.dirname(opfPath);

          const manifestById = new Map();
          for (const itemMatch of opfXml.matchAll(/<item\b([^>]+)>/gi)) {
            const attrs = itemMatch[1];
            const id = attrs.match(/\bid=["']([^"']+)["']/i)?.[1];
            const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
            const mediaType = attrs.match(/\bmedia-type=["']([^"']+)["']/i)?.[1] || '';
            if (id && href && (/xhtml|html/i.test(mediaType) || /\.(xhtml|html|htm)$/i.test(href))) {
              const cleanHref = decodeURIComponent(href.split('#')[0]);
              const resolved = opfDir && opfDir !== '.' ? path.posix.join(opfDir, cleanHref) : cleanHref;
              manifestById.set(id, resolved);
            }
          }

          for (const refMatch of opfXml.matchAll(/<itemref\b([^>]+)>/gi)) {
            const idref = refMatch[1].match(/\bidref=["']([^"']+)["']/i)?.[1];
            const target = idref ? manifestById.get(idref) : null;
            if (target && zip.file(target)) {
              orderedPaths.push(target);
            }
          }
        }
      }
    } catch (_) {}

    // 2. Fallback: all HTML/XHTML files in archive sorted by path
    if (orderedPaths.length === 0) {
      orderedPaths = Object.keys(zip.files)
        .filter((name) => !zip.files[name].dir && /\.(xhtml|html|htm)$/i.test(name) && !/^__MACOSX/i.test(name))
        .sort();
    }

    const sections = [];
    for (const filePath of orderedPaths) {
      const html = await zip.files[filePath].async('string');
      const text = this.htmlToPlainText(html);
      if (text) {
        sections.push(text);
      }
    }
    return sections.join('\n\n');
  }

  async indexFolder(folderId) {
    const folder = this.getFolder(folderId);
    if (!folder) throw new Error('Folder not found');
    if (!fs.existsSync(folder.root_path)) {
      throw new Error(`Folder path is no longer accessible: ${folder.root_path}`);
    }

    const diskFiles = this.walkDirectory(folder.root_path);
    const existingRows = db.prepare('SELECT id, rel_path, size_bytes, mtime_ms, status FROM folder_files WHERE folder_id = ?').all(folderId);
    const existingByRel = new Map(existingRows.map((r) => [r.rel_path, r]));
    const seenRelPaths = new Set();

    let indexedCount = 0;
    let skippedCount = 0;
    let parsedCount = 0;
    const now = new Date().toISOString();

    for (const item of diskFiles) {
      seenRelPaths.add(item.relPath);
      const ext = path.extname(item.fileName).toLowerCase();

      let stat;
      try {
        stat = fs.statSync(item.fullPath);
      } catch (err) {
        skippedCount++;
        continue;
      }

      const sizeBytes = stat.size || 0;
      const mtimeMs = Math.floor(stat.mtimeMs || 0);
      const prev = existingByRel.get(item.relPath);

      // Unchanged file: keep cached extraction & summary
      if (prev && prev.size_bytes === sizeBytes && prev.mtime_ms === mtimeMs && prev.status === 'indexed') {
        indexedCount++;
        continue;
      }

      let status = 'indexed';
      let errorMsg = null;
      let extractedText = '';

      if (GOOGLE_SHORTCUT_EXTENSIONS.has(ext)) {
        status = 'skipped';
        errorMsg = 'Google Drive web shortcut (export as .docx/.pdf/.xlsx to read locally)';
      } else if (!this.isSupportedExtension(ext)) {
        status = 'skipped';
        errorMsg = `Unsupported file type (${ext || 'no extension'})`;
      } else if (sizeBytes > MAX_FILE_BYTES) {
        status = 'skipped';
        errorMsg = `File exceeds ${(MAX_FILE_BYTES / (1024 * 1024)).toFixed(0)} MB limit`;
      } else {
        try {
          const rawText = await this.extractText(item.fullPath, ext);
          extractedText = (rawText || '').slice(0, MAX_EXTRACTED_CHARS);
          if (!extractedText.trim() && sizeBytes === 0) {
            status = 'skipped';
            errorMsg = 'Empty or cloud-only placeholder file';
          } else {
            parsedCount++;
          }
        } catch (err) {
          status = 'error';
          errorMsg = err.message || 'Failed to parse file';
        }
      }

      if (status === 'indexed') indexedCount++;
      else skippedCount++;

      const fileId = prev ? prev.id : uuidv4();
      const checksum = this.computeChecksum(extractedText);

      db.transaction(() => {
        if (prev) {
          db.prepare(`
            UPDATE folder_files
            SET file_name = ?, ext = ?, size_bytes = ?, mtime_ms = ?, checksum = ?,
                extracted_text = ?, char_count = ?, status = ?, error_msg = ?, updated_at = ?
            WHERE id = ?
          `).run(item.fileName, ext, sizeBytes, mtimeMs, checksum, extractedText, extractedText.length, status, errorMsg, now, fileId);
        } else {
          db.prepare(`
            INSERT INTO folder_files (id, folder_id, rel_path, file_name, ext, size_bytes, mtime_ms, checksum, extracted_text, char_count, status, error_msg, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(fileId, folderId, item.relPath, item.fileName, ext, sizeBytes, mtimeMs, checksum, extractedText, extractedText.length, status, errorMsg, now);
        }

        db.prepare('DELETE FROM folder_files_fts WHERE file_id = ?').run(fileId);
        if (status === 'indexed' && extractedText.trim()) {
          db.prepare(`
            INSERT INTO folder_files_fts (file_id, folder_id, file_name, rel_path, extracted_text)
            VALUES (?, ?, ?, ?, ?)
          `).run(fileId, folderId, item.fileName, item.relPath, extractedText);
        }
      })();
    }

    // Remove deleted files from DB and FTS
    for (const prev of existingRows) {
      if (!seenRelPaths.has(prev.rel_path)) {
        db.transaction(() => {
          db.prepare('DELETE FROM folder_files_fts WHERE file_id = ?').run(prev.id);
          db.prepare('DELETE FROM folder_files WHERE id = ?').run(prev.id);
        })();
      }
    }

    db.prepare(`
      UPDATE indexed_folders
      SET file_count = ?, skipped_count = ?, last_indexed_at = ?, updated_at = ?
      WHERE id = ?
    `).run(indexedCount, skippedCount, now, now, folderId);

    return {
      folder: this.getFolder(folderId),
      indexedCount,
      skippedCount,
      parsedCount
    };
  }

  async runLocalInference({ provider, systemPrompt, userPrompt }) {
    const validProvider = this.validateLocalProvider(provider);
    let targetModel = await providerRouter.getLoadedModel(validProvider);
    if (!targetModel) {
      targetModel = config.resolveModel(validProvider);
    }

    let actualModel = targetModel;
    const messages = [{ role: 'user', content: userPrompt }];
    const startMs = Date.now();
    let answer = '';

    if (validProvider === 'ollama') {
      answer = await providerRouter.streamOllama({
        model: targetModel,
        messages,
        systemPrompt,
        onChunk: () => {},
        onModelDetected: (m) => { if (m) actualModel = m; }
      });
    } else {
      answer = await providerRouter.streamLMStudio({
        model: targetModel,
        messages,
        systemPrompt,
        onChunk: () => {},
        onModelDetected: (m) => { if (m) actualModel = m; }
      });
    }

    return {
      text: answer || '',
      provider: validProvider,
      model: actualModel,
      latencyMs: Date.now() - startMs
    };
  }

  async summarizeFile(fileId, { provider = 'ollama' } = {}) {
    const file = this.getFile(fileId);
    if (!file) throw new Error('File not found');
    if (file.status !== 'indexed' || !file.extracted_text?.trim()) {
      throw new Error(file.error_msg || 'No readable text extracted from this file.');
    }

    const excerpt = file.extracted_text.slice(0, 18000);
    const systemPrompt = 'You are a precise local document analyst. Summarize the provided document clearly in Markdown with key takeaways, important facts/numbers, and action items if applicable. Only use information present in the document.';
    const userPrompt = `File: ${file.rel_path}\n\nDocument Content:\n"""\n${excerpt}\n"""`;

    const result = await this.runLocalInference({ provider, systemPrompt, userPrompt });
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE folder_files
      SET summary_md = ?, summary_provider = ?, summary_model = ?, summary_updated_at = ?
      WHERE id = ?
    `).run(result.text, result.provider, result.model, now, fileId);

    return {
      file: this.getFile(fileId),
      latencyMs: result.latencyMs
    };
  }

  buildFtsQuery(question) {
    const words = String(question || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    if (words.length === 0) return '';
    return [...new Set(words)].slice(0, 12).map((w) => `"${w}"`).join(' OR ');
  }

  async queryFolder(folderId, { question, scopeRelPath = null, provider = 'ollama' } = {}) {
    const folder = this.getFolder(folderId);
    if (!folder) throw new Error('Folder not found');
    const cleanQuestion = (question || '').trim();
    if (!cleanQuestion) throw new Error('Question cannot be empty');

    let matchedFiles = [];
    const ftsQuery = this.buildFtsQuery(cleanQuestion);

    if (ftsQuery) {
      try {
        const rows = db.prepare(`
          SELECT f.id, f.rel_path, f.file_name, f.ext, f.extracted_text, bm25(folder_files_fts) AS rank
          FROM folder_files_fts
          JOIN folder_files f ON f.id = folder_files_fts.file_id
          WHERE folder_files_fts.folder_id = ? AND folder_files_fts MATCH ?
          ORDER BY rank ASC
          LIMIT 12
        `).all(folderId, ftsQuery);
        matchedFiles = scopeRelPath
          ? rows.filter((r) => r.rel_path === scopeRelPath || r.rel_path.startsWith(`${scopeRelPath}/`))
          : rows;
      } catch (_) {}
    }

    // Fallback to general folder files if FTS returned nothing (e.g. broad overview questions)
    if (matchedFiles.length === 0) {
      const allIndexed = db.prepare(`
        SELECT id, rel_path, file_name, ext, extracted_text
        FROM folder_files
        WHERE folder_id = ? AND status = 'indexed' AND char_count > 0
        ORDER BY updated_at DESC, rel_path ASC
        LIMIT 12
      `).all(folderId);
      matchedFiles = scopeRelPath
        ? allIndexed.filter((r) => r.rel_path === scopeRelPath || r.rel_path.startsWith(`${scopeRelPath}/`))
        : allIndexed;
    }

    if (matchedFiles.length === 0) {
      throw new Error('No readable files matched in this folder/scope. Try re-indexing the folder first.');
    }

    let totalChars = 0;
    const perFileLimit = Math.max(1500, Math.floor(MAX_QUERY_CONTEXT_CHARS / Math.min(matchedFiles.length, 8)));
    const citations = [];
    const contextBlocks = [];

    for (const f of matchedFiles.slice(0, 8)) {
      if (totalChars >= MAX_QUERY_CONTEXT_CHARS) break;
      const snippet = (f.extracted_text || '').slice(0, perFileLimit);
      if (!snippet.trim()) continue;
      contextBlocks.push(`### File: ${f.rel_path}\n${snippet}`);
      totalChars += snippet.length;
      citations.push({ id: f.id, rel_path: f.rel_path, file_name: f.file_name });
    }

    const systemPrompt = 'You are a private local folder research assistant. Answer the user query using ONLY the provided file excerpts from their local folder. Cite specific filenames (e.g., `filename.pdf`) when referencing facts. If the answer is not in the provided files, state that clearly.';
    const userPrompt = `Folder: ${folder.name} (${folder.root_path})\n${scopeRelPath ? `Scope: ${scopeRelPath}\n` : ''}\nUser Question: ${cleanQuestion}\n\nRelevant File Excerpts:\n${contextBlocks.join('\n\n---\n\n')}`;

    const result = await this.runLocalInference({ provider, systemPrompt, userPrompt });
    const queryId = uuidv4();
    const now = new Date().toISOString();
    const citationsJson = JSON.stringify(citations);

    db.prepare(`
      INSERT INTO folder_queries (id, folder_id, scope_rel_path, question, answer_md, citations_json, provider, model, latency_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(queryId, folderId, scopeRelPath || null, cleanQuestion, result.text, citationsJson, result.provider, result.model, result.latencyMs, now);

    return {
      id: queryId,
      folder_id: folderId,
      scope_rel_path: scopeRelPath || null,
      question: cleanQuestion,
      answer_md: result.text,
      citations,
      provider: result.provider,
      model: result.model,
      latency_ms: result.latencyMs,
      created_at: now
    };
  }
}

module.exports = new FolderService();
