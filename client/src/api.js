// API helper service for Personal AI Archive backend

async function request(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    let errMessage = res.statusText;
    try {
      const errJson = await res.json();
      if (errJson && errJson.error) errMessage = errJson.error;
    } catch (_) {
      try {
        const text = await res.text();
        if (text) errMessage = text;
      } catch (_) {}
    }
    throw new Error(errMessage || `Request failed with status ${res.status}`);
  }
  return res.json();
}

export const api = {
  // Provider health & available models
  getHealth() {
    return request('/api/health');
  },

  // Settings
  getSettings() {
    return request('/api/settings');
  },

  updateSettings(settings) {
    return request('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
  },

  // Conversations
  getConversations() {
    return request('/api/conversations');
  },

  getConversation(id) {
    return request(`/api/conversations/${id}`);
  },

  createConversation({ title, provider, model }) {
    return request('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, provider, model })
    });
  },

  updateConversation(id, { title, provider, model, export_to_obsidian }) {
    return request(`/api/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, provider, model, export_to_obsidian })
    });
  },

  deleteConversation(id) {
    return request(`/api/conversations/${id}`, {
      method: 'DELETE'
    });
  },

  deleteMessage(conversationId, messageId) {
    return request(`/api/conversations/${conversationId}/messages/${messageId}`, {
      method: 'DELETE'
    });
  },

  // Unified Post Submission with SSE Streaming (Merging Strategy)
  async streamPost({
    conversationId,
    content,
    mode = 'standard',
    attachment,
    provider,
    model,
    onInit,
    onChunk,
    onError,
    onDone,
    abortSignal
  }) {
    const targetUrl = conversationId
      ? `/api/conversations/${conversationId}/posts?stream=true`
      : '/api/posts?stream=true';

    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream'
      },
      body: JSON.stringify({
        conversationId,
        content,
        mode,
        attachment,
        provider,
        model
      }),
      signal: abortSignal
    });

    if (!response.ok) {
      let errText = response.statusText;
      try {
        const errJson = await response.json();
        if (errJson?.error) errText = errJson.error;
      } catch (_) {
        try { errText = await response.text(); } catch (_) {}
      }
      throw new Error(`Post error: ${errText || response.statusText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep partial line for next iteration

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6).trim();
          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.type === 'init') {
              onInit?.(parsed);
            } else if (parsed.type === 'chunk') {
              onChunk?.(parsed.text);
            } else if (parsed.type === 'error') {
              onError?.(parsed.error);
            } else if (parsed.type === 'done') {
              onDone?.(parsed);
            }
          } catch (e) {
            console.error('SSE parse error:', e, dataStr);
          }
        }
      }
    }
  },

  // Non-streaming post fallback
  createPost({ conversationId, content, mode = 'standard', attachment, provider, model }) {
    const targetUrl = conversationId ? `/api/conversations/${conversationId}/posts` : '/api/posts';
    return request(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId, content, mode, attachment, provider, model })
    });
  },

  // Direct message insertion into a conversation
  addMessage({ conversationId, role = 'assistant', content, provider, model }) {
    return request(`/api/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, content, provider, model })
    });
  },

  // Summarize a specific URL with AI
  summarizeURL({ url, model }) {
    return request('/api/summarize-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, model })
    });
  },

  // Archive & Search
  searchArchive(query) {
    return request(`/api/archive/search?q=${encodeURIComponent(query)}`);
  },

  getTimeline(limit = 100) {
    return request(`/api/archive/timeline?limit=${limit}`);
  },

  // Visualization / Mind Map
  getMindMap(query = '', maxNodes = 45) {
    const qStr = query ? `?q=${encodeURIComponent(query)}&maxNodes=${maxNodes}` : `?maxNodes=${maxNodes}`;
    return request(`/api/visualize/mindmap${qStr}`);
  },

  // Summaries & Search Digests
  getDigests(corpus = 'all') {
    const qs = corpus && corpus !== 'all' ? `?corpus=${encodeURIComponent(corpus)}` : '';
    return request(`/api/digests${qs}`);
  },

  getDigestsPreview(mode = 'incremental') {
    return request(`/api/digests/preview?mode=${encodeURIComponent(mode)}`);
  },

  generateDigests({ corpus = 'all', mode = 'incremental', overrideProvider, overrideModel, apiKey } = {}) {
    return request('/api/digests/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ corpus, mode, overrideProvider, overrideModel, apiKey })
    });
  },

  getSummaries(corpus = 'all') {
    const qs = corpus && corpus !== 'all' ? `?corpus=${encodeURIComponent(corpus)}` : '';
    return request(`/api/summaries${qs}`);
  },

  getGlobalSummary() {
    return request('/api/summaries/global');
  },

  getCategories() {
    return request('/api/categories');
  },

  generateSummaries({ corpus = 'all', mode = 'incremental', overrideProvider, overrideModel, apiKey } = {}) {
    return request('/api/summaries/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ corpus, mode, overrideProvider, overrideModel, apiKey })
    });
  },

  // Image Upload helper
  uploadImage(formData) {
    return request('/api/upload', {
      method: 'POST',
      body: formData
    });
  },

  // Obsidian Vault Integration
  getObsidianStatus() {
    return request('/api/obsidian/status');
  },

  updateObsidianVaultPath(vaultPath) {
    return request('/api/obsidian/vault-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vaultPath })
    });
  },

  syncObsidian(vaultPath) {
    return request('/api/obsidian/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vaultPath })
    });
  },

  getObsidianNotes(query = '', limit = 100) {
    return request(`/api/obsidian/notes?q=${encodeURIComponent(query)}&limit=${limit}`);
  },

  getObsidianNoteById(id) {
    return request(`/api/obsidian/notes/${id}`);
  },

  updateObsidianNoteTags(id, tags) {
    return request(`/api/obsidian/notes/${encodeURIComponent(id)}/tags`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags })
    });
  },

  // Database Backup & Restore
  previewBackup(formDataOrData) {
    if (formDataOrData instanceof FormData) {
      return request('/api/restore/preview', {
        method: 'POST',
        body: formDataOrData
      });
    }
    return request('/api/restore/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formDataOrData)
    });
  },

  restoreBackup(formDataOrData) {
    if (formDataOrData instanceof FormData) {
      return request('/api/restore/json', {
        method: 'POST',
        body: formDataOrData
      });
    }
    return request('/api/restore/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formDataOrData)
    });
  },

  // Local Hybrid Search & Embeddings
  getEmbeddingStatus() {
    return request('/api/embeddings/status');
  },

  triggerEmbeddingBackfill(batchSize = 100) {
    return request('/api/embeddings/backfill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchSize })
    });
  },

  // Document Writer
  getDocuments() {
    return request('/api/documents');
  },

  createDocument({ title, contentMd, obsidianRelPath, tags = [], createInitialVersion = true } = {}) {
    return request('/api/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, contentMd, obsidianRelPath, tags, createInitialVersion })
    });
  },

  getDocumentTags() {
    return request('/api/documents/tags');
  },

  getDocumentFolders() {
    return request('/api/document-folders');
  },

  createDocumentFolder(name) {
    return request('/api/document-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
  },

  renameDocumentFolder(id, name) {
    return request(`/api/document-folders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
  },

  deleteDocumentFolder(id) {
    return request(`/api/document-folders/${id}`, {
      method: 'DELETE'
    });
  },

  getDocument(id) {
    return request(`/api/documents/${id}`);
  },

  updateDocument(id, { title, contentMd, aiHighlightsJson, obsidianRelPath, exportToObsidian, folderId, tags, syncToObsidian = false }) {
    return request(`/api/documents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, contentMd, aiHighlightsJson, obsidianRelPath, exportToObsidian, folderId, tags, syncToObsidian })
    });
  },

  deleteDocument(id) {
    return request(`/api/documents/${id}`, {
      method: 'DELETE'
    });
  },

  syncDocumentObsidian(id) {
    return request(`/api/documents/${id}/sync-obsidian`, {
      method: 'POST'
    });
  },

  getDocumentVersions(id) {
    return request(`/api/documents/${id}/versions`);
  },

  getDocumentVersion(id, versionId) {
    return request(`/api/documents/${id}/versions/${versionId}`);
  },

  saveDocumentVersion(id, { label, authorType = 'user', provider = null, model = null, promptUsed = null } = {}) {
    return request(`/api/documents/${id}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, authorType, provider, model, promptUsed })
    });
  },

  restoreDocumentVersion(id, versionId) {
    return request(`/api/documents/${id}/versions/${versionId}/restore`, {
      method: 'POST'
    });
  },

  deleteDocumentVersion(id, versionId) {
    return request(`/api/documents/${id}/versions/${versionId}`, {
      method: 'DELETE'
    });
  },

  getDocumentDocxUrl(id) {
    return `/api/documents/${id}/export/docx`;
  },

  getDocumentVersionDocxUrl(id, versionId) {
    return `/api/documents/${id}/versions/${versionId}/export/docx`;
  },

  async streamDocumentAI({
    documentId,
    action = 'edit',
    instruction = '',
    provider,
    model,
    fullDocumentMd,
    selectedTextMd = '',
    autoSnapshot = true,
    onInit,
    onChunk,
    onError,
    onDone,
    abortSignal
  }) {
    const response = await fetch(`/api/documents/${documentId}/ai?stream=true`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream'
      },
      body: JSON.stringify({
        action,
        instruction,
        provider,
        model,
        fullDocumentMd,
        selectedTextMd,
        autoSnapshot
      }),
      signal: abortSignal
    });

    if (!response.ok) {
      let errText = response.statusText;
      try {
        const errJson = await response.json();
        if (errJson?.error) errText = errJson.error;
      } catch (_) {
        try { errText = await response.text(); } catch (_) {}
      }
      throw new Error(`Document AI error: ${errText || response.statusText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6).trim();
          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.type === 'init') {
              onInit?.(parsed);
            } else if (parsed.type === 'chunk') {
              onChunk?.(parsed.text);
            } else if (parsed.type === 'error') {
              onError?.(parsed.error);
            } else if (parsed.type === 'done') {
              onDone?.(parsed);
            }
          } catch (e) {
            console.error('Document AI SSE parse error:', e, dataStr);
          }
        }
      }
    }
  },

  // Folders Mode Endpoints
  getFolders() {
    return request('/api/folders');
  },

  addFolder({ rootPath, name }) {
    return request('/api/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rootPath, name })
    });
  },

  removeFolder(folderId) {
    return request(`/api/folders/${folderId}`, { method: 'DELETE' });
  },

  refreshFolder(folderId) {
    return request(`/api/folders/${folderId}/refresh`, { method: 'POST' });
  },

  getFolderFiles(folderId, q = '') {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request(`/api/folders/${folderId}/files${qs}`);
  },

  searchFolder(folderId, q) {
    return request(`/api/folders/${folderId}/search?q=${encodeURIComponent(q || '')}`);
  },

  getFolderFile(fileId) {
    return request(`/api/folders/files/${fileId}`);
  },

  summarizeFolderFile(fileId, { provider = 'ollama' } = {}) {
    return request(`/api/folders/files/${fileId}/summarize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider })
    });
  },

  getFolderQueries(folderId) {
    return request(`/api/folders/${folderId}/queries`);
  },

  queryFolder(folderId, { question, scopeRelPath = null, provider = 'ollama' }) {
    return request(`/api/folders/${folderId}/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, scopeRelPath, provider })
    });
  },

  // Email Mode Endpoints
  getEmailAccounts() {
    return request('/api/email/accounts');
  },

  addEmailAccount(payload) {
    return request('/api/email/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  },

  updateEmailAccount(id, payload) {
    return request(`/api/email/accounts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  },

  removeEmailAccount(id) {
    return request(`/api/email/accounts/${id}`, { method: 'DELETE' });
  },

  testEmailConnection(payload) {
    return request('/api/email/accounts/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  },

  syncEmailAccount(id, { syncDays, mailboxScope } = {}) {
    return request(`/api/email/accounts/${id}/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncDays, mailboxScope })
    });
  },

  async syncEmailAccountStream(id, { syncDays, mailboxScope, abortSignal, onProgress, onDone, onError } = {}) {
    const response = await fetch(`/api/email/accounts/${id}/sync-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncDays, mailboxScope }),
      signal: abortSignal
    });
    if (!response.ok) throw new Error(`Sync error: ${response.statusText}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const dataStr = line.slice(6).trim();
        if (!dataStr) continue;
        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.type === 'progress') onProgress?.(parsed);
          else if (parsed.type === 'done') onDone?.(parsed);
          else if (parsed.type === 'error') onError?.(parsed.error);
        } catch (_) {}
      }
    }
  },

  getEmailEmbeddingStats(accountId) {
    return request(`/api/email/accounts/${accountId}/embeddings`);
  },

  async backfillEmailEmbeddings(accountId, { abortSignal, onProgress, onDone, onError } = {}) {
    const response = await fetch(`/api/email/accounts/${accountId}/embeddings/backfill`, {
      method: 'POST',
      signal: abortSignal
    });
    if (!response.ok) throw new Error(`Embedding backfill error: ${response.statusText}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const dataStr = line.slice(6).trim();
        if (!dataStr) continue;
        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.type === 'progress') onProgress?.(parsed);
          else if (parsed.type === 'done') onDone?.(parsed);
          else if (parsed.type === 'error') onError?.(parsed.error);
        } catch (_) {}
      }
    }
  },

  getEmailMailboxes(accountId) {
    return request(`/api/email/accounts/${accountId}/mailboxes`);
  },

  getEmailMessages(accountId, { mailbox = '', q = '' } = {}) {
    const params = new URLSearchParams();
    if (mailbox) params.set('mailbox', mailbox);
    if (q) params.set('q', q);
    const qs = params.toString();
    return request(`/api/email/accounts/${accountId}/messages${qs ? `?${qs}` : ''}`);
  },

  searchEmailAccount(accountId, q) {
    return request(`/api/email/accounts/${accountId}/search?q=${encodeURIComponent(q || '')}`);
  },

  getEmailMessage(msgId) {
    return request(`/api/email/messages/${msgId}`);
  },

  deleteEmailMessage(msgId) {
    return request(`/api/email/messages/${msgId}`, { method: 'DELETE' });
  },

  summarizeEmailMessage(msgId, { provider = 'ollama' } = {}) {
    return request(`/api/email/messages/${msgId}/summarize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider })
    });
  },

  getEmailQueries(accountId) {
    return request(`/api/email/accounts/${accountId}/queries`);
  },

  queryEmailAccount(accountId, { question, mailbox = null, scopeMsgId = null, provider = 'ollama', deepScan = false }) {
    return request(`/api/email/accounts/${accountId}/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, mailbox, scopeMsgId, provider, deepScan })
    });
  },

  getEmailAttachmentUrl(msgId, fileName) {
    return `/api/email/attachments/${encodeURIComponent(msgId)}/${encodeURIComponent(fileName)}`;
  }
};
