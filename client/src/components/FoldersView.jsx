import React, { useState, useEffect, useCallback } from 'react';
import {
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Trash2,
  Search,
  FileText,
  Sparkles,
  Send,
  ShieldCheck,
  Clock,
  Timer,
  Cpu,
  HardDrive,
  Cloud,
  AlertCircle,
  FileEdit
} from 'lucide-react';
import { api } from '../api';
import FormattedText from './FormattedText';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatLatency(ms) {
  if (typeof ms !== 'number' || ms < 0) return null;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function SourceBadge({ sourceType }) {
  if (sourceType === 'google_drive') {
    return (
      <span className="folder-source-badge cloud" title="Google Drive (Local Sync)">
        <Cloud size={10} />
        <span>Google Drive</span>
      </span>
    );
  }
  if (sourceType === 'onedrive') {
    return (
      <span className="folder-source-badge cloud" title="OneDrive (Local Sync)">
        <Cloud size={10} />
        <span>OneDrive</span>
      </span>
    );
  }
  if (sourceType === 'external') {
    return (
      <span className="folder-source-badge" title="External Volume">
        <HardDrive size={10} />
        <span>External</span>
      </span>
    );
  }
  return (
    <span className="folder-source-badge" title="Local Drive">
      <HardDrive size={10} />
      <span>Local</span>
    </span>
  );
}

export default function FoldersView({ onSendToWriter, providerHealth }) {
  const [folders, setFolders] = useState([]);
  const [activeFolderId, setActiveFolderId] = useState(null);
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [queries, setQueries] = useState([]);
  const [fileSearch, setFileSearch] = useState('');
  const [activeTab, setActiveTab] = useState('query'); // 'query' | 'reader'

  const [localProvider, setLocalProvider] = useState(() => {
    try {
      const saved = localStorage.getItem('folders_local_provider');
      if (saved === 'ollama' || saved === 'lmstudio') return saved;
    } catch (_) {}
    if (providerHealth?.lmstudio?.available && !providerHealth?.ollama?.available) return 'lmstudio';
    return 'ollama';
  });

  const handleLocalProviderChange = (nextProvider) => {
    setLocalProvider(nextProvider);
    try {
      localStorage.setItem('folders_local_provider', nextProvider);
    } catch (_) {}
  };

  const [showPathInput, setShowPathInput] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [isAddingFolder, setIsAddingFolder] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isQuerying, setIsQuerying] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [scopeToSelectedFile, setScopeToSelectedFile] = useState(false);
  const [opStartTime, setOpStartTime] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [readerFindQuery, setReaderFindQuery] = useState('');

  useEffect(() => {
    if (!opStartTime) {
      setElapsedMs(0);
      return;
    }
    setElapsedMs(Date.now() - opStartTime);
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - opStartTime);
    }, 100);
    return () => clearInterval(interval);
  }, [opStartTime]);

  const loadFolders = useCallback(async (selectId = null) => {
    try {
      const list = await api.getFolders();
      setFolders(list);
      if (selectId) {
        setActiveFolderId(selectId);
      } else if (list.length > 0 && !list.some((f) => f.id === activeFolderId)) {
        setActiveFolderId(list[0].id);
      } else if (list.length === 0) {
        setActiveFolderId(null);
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
  }, [activeFolderId]);

  useEffect(() => {
    loadFolders();
  }, []);

  const loadFolderDetails = useCallback(async (folderId, searchStr = '') => {
    if (!folderId) {
      setFiles([]);
      setQueries([]);
      setSelectedFile(null);
      return;
    }
    try {
      const [fileList, queryList] = await Promise.all([
        api.getFolderFiles(folderId, searchStr),
        api.getFolderQueries(folderId)
      ]);
      setFiles(fileList);
      setQueries(queryList);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }, []);

  useEffect(() => {
    loadFolderDetails(activeFolderId, fileSearch);
  }, [activeFolderId, fileSearch, loadFolderDetails]);

  const activeFolder = folders.find((f) => f.id === activeFolderId) || null;

  const handlePickAndAddFolder = async () => {
    setErrorMsg(null);
    if (window.electronAPI?.selectFolder) {
      const picked = await window.electronAPI.selectFolder();
      if (!picked) return;
      setIsAddingFolder(true);
      try {
        const added = await api.addFolder({ rootPath: picked });
        await loadFolders(added.id);
        await loadFolderDetails(added.id, '');
        setSelectedFile(null);
      } catch (err) {
        setErrorMsg(err.message);
      } finally {
        setIsAddingFolder(false);
      }
    } else {
      setShowPathInput((v) => !v);
    }
  };

  const handleAddManualPath = async (e) => {
    e.preventDefault();
    const clean = manualPath.trim();
    if (!clean) return;
    setErrorMsg(null);
    setIsAddingFolder(true);
    try {
      const added = await api.addFolder({ rootPath: clean });
      setManualPath('');
      setShowPathInput(false);
      await loadFolders(added.id);
      await loadFolderDetails(added.id, '');
      setSelectedFile(null);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsAddingFolder(false);
    }
  };

  const handleRefreshFolder = async (folderId) => {
    if (!folderId) return;
    setErrorMsg(null);
    setIsRefreshing(true);
    try {
      await api.refreshFolder(folderId);
      await loadFolders(folderId);
      await loadFolderDetails(folderId, fileSearch);
      if (selectedFile) {
        const refreshedFile = await api.getFolderFile(selectedFile.id).catch(() => null);
        if (refreshedFile) setSelectedFile(refreshedFile);
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleRemoveFolder = async (folderId, e) => {
    e.stopPropagation();
    setErrorMsg(null);
    try {
      await api.removeFolder(folderId);
      if (selectedFile?.folder_id === folderId) setSelectedFile(null);
      await loadFolders();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleSelectFile = async (fileRow) => {
    setErrorMsg(null);
    try {
      const full = await api.getFolderFile(fileRow.id);
      setSelectedFile(full);
      setActiveTab('reader');
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleSummarizeFile = async () => {
    if (!selectedFile) return;
    setErrorMsg(null);
    setIsSummarizing(true);
    setOpStartTime(Date.now());
    try {
      const res = await api.summarizeFolderFile(selectedFile.id, { provider: localProvider });
      setSelectedFile(res.file);
      setFiles((prev) => prev.map((f) => (f.id === res.file.id ? { ...f, ...res.file } : f)));
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsSummarizing(false);
      setOpStartTime(null);
    }
  };

  const handleRunQuery = async (e) => {
    e.preventDefault();
    if (!activeFolder || !queryText.trim()) return;
    setErrorMsg(null);
    setIsQuerying(true);
    setOpStartTime(Date.now());
    try {
      const scopeRelPath = scopeToSelectedFile && selectedFile ? selectedFile.rel_path : null;
      const result = await api.queryFolder(activeFolder.id, {
        question: queryText.trim(),
        scopeRelPath,
        provider: localProvider
      });
      setQueries((prev) => [result, ...prev]);
      setQueryText('');
      setActiveTab('query');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsQuerying(false);
      setOpStartTime(null);
    }
  };

  const handleCitationClick = async (citation) => {
    if (!citation?.id) return;
    try {
      const full = await api.getFolderFile(citation.id);
      setSelectedFile(full);
      setActiveTab('reader');
    } catch (_) {}
  };

  const handleRunSearch = async (e) => {
    e.preventDefault();
    if (!activeFolder || !searchQuery.trim()) return;
    setErrorMsg(null);
    setIsSearching(true);
    try {
      const results = await api.searchFolder(activeFolder.id, searchQuery.trim());
      setSearchResults(results || []);
      setHasSearched(true);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsSearching(false);
    }
  };

  const handleOpenSearchResult = async (result) => {
    if (!result?.id) return;
    try {
      const full = await api.getFolderFile(result.id);
      setSelectedFile(full);
      setReaderFindQuery(searchQuery.trim());
      setActiveTab('reader');
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const renderHighlightedSnippet = (snippet) => {
    if (!snippet) return null;
    const parts = String(snippet).split(/(<mark>[\s\S]*?<\/mark>)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('<mark>') && part.endsWith('</mark>')) {
        return <mark key={idx} className="folder-search-mark">{part.slice(6, -7)}</mark>;
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const renderHighlightedText = (text, query) => {
    const clean = (query || '').trim();
    if (!text || !clean) return text;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = String(text).split(regex);
    return parts.map((part, idx) =>
      idx % 2 === 1
        ? <mark key={idx} className="folder-search-mark">{part}</mark>
        : <React.Fragment key={idx}>{part}</React.Fragment>
    );
  };

  return (
    <div className="folders-view">
      {/* Left Sidebar: Indexed Folders & File Browser */}
      <aside className="folders-rail">
        <div className="folders-rail-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '14px' }}>
            <FolderOpen size={16} />
            <span>Drive Folders</span>
          </div>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              type="button"
              className="writer-action-btn primary"
              onClick={handlePickAndAddFolder}
              disabled={isAddingFolder}
              title="Add Local, Google Drive, or OneDrive folder (Read-Only)"
              style={{ padding: '5px 9px', fontSize: '12px' }}
            >
              <FolderPlus size={14} />
              <span>{isAddingFolder ? 'Indexing...' : 'Add Folder'}</span>
            </button>
            {window.electronAPI?.selectFolder && (
              <button
                type="button"
                className="writer-action-btn"
                onClick={() => setShowPathInput((v) => !v)}
                title="Enter folder path manually"
                style={{ padding: '5px 7px', fontSize: '12px' }}
              >
                Path
              </button>
            )}
          </div>
        </div>

        {showPathInput && (
          <form onSubmit={handleAddManualPath} className="folders-path-form">
            <input
              type="text"
              placeholder="/Users/.../GoogleDrive/... or /Volumes/..."
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
            />
            <button type="submit" disabled={isAddingFolder || !manualPath.trim()}>
              Add
            </button>
          </form>
        )}

        <div className="folders-list">
          {folders.length === 0 ? (
            <div className="folders-empty-hint">
              Add a local folder or a synced Google Drive / OneDrive folder to index and query it privately with local AI.
            </div>
          ) : (
            folders.map((folder) => (
              <div
                key={folder.id}
                className={`folder-item ${activeFolderId === folder.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveFolderId(folder.id);
                  setSelectedFile(null);
                  setScopeToSelectedFile(false);
                  setSearchResults([]);
                  setHasSearched(false);
                  setReaderFindQuery('');
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="folder-item-name" title={folder.root_path}>
                    {folder.name}
                  </div>
                  <div className="folder-item-meta">
                    <SourceBadge sourceType={folder.source_type} />
                    <span>{folder.file_count || 0} files</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-delete-conv"
                  title="Remove folder from index (does not delete files on disk)"
                  onClick={(e) => handleRemoveFolder(folder.id, e)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>

        {activeFolder && (
          <div className="folders-files-section">
            <div className="folders-files-search">
              <Search size={13} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder="Filter or search files..."
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
              />
            </div>

            <div className="folders-files-list">
              {files.length === 0 ? (
                <div className="folders-empty-hint">No matching files found.</div>
              ) : (
                files.map((f) => (
                  <div
                    key={f.id}
                    className={`folder-file-item ${selectedFile?.id === f.id ? 'active' : ''} ${f.status !== 'indexed' ? 'muted' : ''}`}
                    onClick={() => handleSelectFile(f)}
                    title={f.error_msg || f.rel_path}
                  >
                    <FileText size={13} style={{ flexShrink: 0, opacity: f.status === 'indexed' ? 0.9 : 0.4 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="folder-file-name">{f.rel_path}</div>
                      <div className="folder-file-meta">
                        <span>{formatBytes(f.size_bytes)}</span>
                        {f.status !== 'indexed' && <span className="folder-file-skip">({f.status})</span>}
                        {f.summary_md && <span className="obsidian-dot obsidian-dot-green" title="Cached summary available" />}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </aside>

      {/* Main Workspace */}
      <main className="folders-main">
        <header className="folders-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeFolder ? activeFolder.name : 'Folders — Private Local Drive AI'}
            </h2>
            <span className="folder-readonly-pill" title="Folders are strictly read-only. Nothing is ever written back to your drive.">
              <ShieldCheck size={12} />
              <span>Read-Only</span>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <select
              className="model-select"
              value={localProvider}
              onChange={(e) => handleLocalProviderChange(e.target.value)}
              title="Local AI Engine (automatically uses the currently loaded model)"
            >
              <option value="ollama">Ollama (Local)</option>
              <option value="lmstudio">LM Studio (Local)</option>
            </select>

            {activeFolder && (
              <button
                type="button"
                className="writer-action-btn"
                onClick={() => handleRefreshFolder(activeFolder.id)}
                disabled={isRefreshing}
                title="Re-scan folder for new or updated files (read-only)"
              >
                <RefreshCw size={14} className={isRefreshing ? 'spin' : ''} />
                <span>{isRefreshing ? 'Indexing...' : 'Re-index'}</span>
              </button>
            )}
          </div>
        </header>

        {errorMsg && (
          <div className="folders-error-banner">
            <AlertCircle size={14} />
            <span>{errorMsg}</span>
          </div>
        )}

        {!activeFolder ? (
          <div className="folders-welcome">
            <FolderOpen size={40} style={{ opacity: 0.4, marginBottom: '12px' }} />
            <h3>Query Local, Google Drive &amp; OneDrive Folders Privately</h3>
            <p>
              Select any folder on your Mac, external drive, Google Drive, or OneDrive.
              Files are indexed locally in read-only mode (PDF, Word, Excel, PowerPoint, EPUB, Markdown, and text)
              and queried exclusively using your local Ollama or LM Studio model.
            </p>
            <button type="button" className="writer-action-btn primary" onClick={handlePickAndAddFolder}>
              <FolderPlus size={15} />
              <span>Add Drive Folder</span>
            </button>
          </div>
        ) : (
          <>
            <div className="folders-tabs">
              <button
                type="button"
                className={`folders-tab ${activeTab === 'query' ? 'active' : ''}`}
                onClick={() => setActiveTab('query')}
              >
                <Sparkles size={14} />
                <span>Ask Folder ({queries.length})</span>
              </button>
              <button
                type="button"
                className={`folders-tab ${activeTab === 'search' ? 'active' : ''}`}
                onClick={() => setActiveTab('search')}
              >
                <Search size={14} />
                <span>Search{hasSearched ? ` (${searchResults.length})` : ''}</span>
              </button>
              <button
                type="button"
                className={`folders-tab ${activeTab === 'reader' ? 'active' : ''}`}
                onClick={() => setActiveTab('reader')}
              >
                <FileText size={14} />
                <span>{selectedFile ? `Reader: ${selectedFile.file_name}` : 'File Reader & Summary'}</span>
              </button>
            </div>

            {activeTab === 'search' ? (
              <div className="folders-query-pane">
                <form onSubmit={handleRunSearch} className="folders-query-form">
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="folders-query-input"
                      placeholder="Search across all document contents and filenames..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      disabled={isSearching}
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="writer-action-btn primary"
                      disabled={isSearching || !searchQuery.trim()}
                    >
                      <Search size={14} />
                      <span>{isSearching ? 'Searching...' : 'Search'}</span>
                    </button>
                  </div>
                </form>

                <div className="folders-query-history">
                  {!hasSearched ? (
                    <div className="folders-empty-hint" style={{ padding: '24px' }}>
                      Enter keywords or phrases to search across all indexed PDFs, Word docs, spreadsheets, presentations, EPUBs, and notes in this folder.
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="folders-empty-hint" style={{ padding: '24px' }}>
                      No matches found for &ldquo;{searchQuery}&rdquo;.
                    </div>
                  ) : (
                    searchResults.map((res) => (
                      <div
                        key={res.id}
                        className="folder-search-result-card"
                        onClick={() => handleOpenSearchResult(res)}
                      >
                        <div className="folder-search-result-header">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                            <FileText size={14} />
                            <span>{res.rel_path}</span>
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {res.ext || 'file'} • {formatBytes(res.size_bytes)}
                          </span>
                        </div>
                        {res.snippet && (
                          <div className="folder-search-snippet">
                            {renderHighlightedSnippet(res.snippet)}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : activeTab === 'query' ? (
              <div className="folders-query-pane">
                <form onSubmit={handleRunQuery} className="folders-query-form">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
                    <span>
                      Querying: <strong>{scopeToSelectedFile && selectedFile ? selectedFile.rel_path : activeFolder.root_path}</strong>
                    </span>
                    {selectedFile && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={scopeToSelectedFile}
                          onChange={(e) => setScopeToSelectedFile(e.target.checked)}
                        />
                        <span>Scope to selected file only</span>
                      </label>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="folders-query-input"
                      placeholder="Ask a question across the documents in this folder..."
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      disabled={isQuerying}
                    />
                    <button
                      type="submit"
                      className="writer-action-btn primary"
                      disabled={isQuerying || !queryText.trim()}
                    >
                      <Send size={14} />
                      <span>{isQuerying ? 'Thinking...' : 'Ask Local AI'}</span>
                    </button>
                  </div>
                  {isQuerying && opStartTime && (
                    <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                      <span>Running local AI query across folder index...</span>
                      <span className="message-latency-badge live">
                        <Timer size={11} />
                        <span>{formatLatency(elapsedMs)}</span>
                      </span>
                    </div>
                  )}
                </form>

                <div className="folders-query-history">
                  {queries.length === 0 ? (
                    <div className="folders-empty-hint" style={{ padding: '24px' }}>
                      No queries yet for this folder. Ask a question above to search and synthesize across your documents.
                    </div>
                  ) : (
                    queries.map((q) => (
                      <div key={q.id} className="folder-query-card">
                        <div className="folder-query-question">{q.question}</div>
                        <div className="folder-query-meta">
                          <span className="badge-provider">
                            <Cpu size={10} style={{ marginRight: '3px' }} />
                            {q.provider === 'lmstudio' ? 'LM Studio' : 'Ollama'}
                          </span>
                          <span className="badge-model">{q.model}</span>
                          {q.scope_rel_path && (
                            <span className="folder-source-badge">Scope: {q.scope_rel_path}</span>
                          )}
                          {typeof q.latency_ms === 'number' && (
                            <span className="message-latency-badge">
                              <Timer size={10} />
                              <span>{formatLatency(q.latency_ms)}</span>
                            </span>
                          )}
                          <span className="message-time">
                            <Clock size={10} style={{ marginRight: '2px' }} />
                            {new Date(q.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                          {onSendToWriter && (
                            <button
                              type="button"
                              className="btn-send-to-writer"
                              onClick={() => onSendToWriter({
                                title: q.question.slice(0, 80),
                                contentMd: `# ${q.question}\n\n${q.answer_md}`,
                                mode: 'new'
                              })}
                            >
                              <FileEdit size={11} />
                              <span>Send to Writer</span>
                            </button>
                          )}
                        </div>
                        <div className="folder-query-answer">
                          <FormattedText text={q.answer_md} />
                        </div>
                        {q.citations?.length > 0 && (
                          <div className="folder-citations">
                            <span>Sources:</span>
                            {q.citations.map((c) => (
                              <button
                                key={c.id || c.rel_path}
                                type="button"
                                className="folder-citation-chip"
                                onClick={() => handleCitationClick(c)}
                              >
                                {c.rel_path}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="folders-reader-pane">
                {!selectedFile ? (
                  <div className="folders-empty-hint" style={{ padding: '32px' }}>
                    Select a file from the left panel to read its extracted text or generate a local AI summary.
                  </div>
                ) : (
                  <>
                    <div className="folder-reader-toolbar">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '14px' }}>{selectedFile.rel_path}</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          {selectedFile.ext || 'file'} • {formatBytes(selectedFile.size_bytes)} • {selectedFile.char_count || 0} chars
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {isSummarizing && opStartTime && (
                          <span className="message-latency-badge live">
                            <Timer size={11} />
                            <span>{formatLatency(elapsedMs)}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          className="writer-action-btn primary"
                          onClick={handleSummarizeFile}
                          disabled={isSummarizing || selectedFile.status !== 'indexed'}
                        >
                          <Sparkles size={14} />
                          <span>{isSummarizing ? 'Summarizing...' : selectedFile.summary_md ? 'Re-summarize' : 'Summarize File'}</span>
                        </button>
                        {onSendToWriter && (selectedFile.summary_md || selectedFile.extracted_text) && (
                          <button
                            type="button"
                            className="writer-action-btn"
                            onClick={() => onSendToWriter({
                              title: selectedFile.file_name || 'Folder Document',
                              contentMd: selectedFile.summary_md || selectedFile.extracted_text || '',
                              mode: 'new'
                            })}
                          >
                            <FileEdit size={14} />
                            <span>Send to Writer</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {selectedFile.error_msg && (
                      <div className="folders-error-banner" style={{ margin: '0 0 12px 0' }}>
                        <AlertCircle size={14} />
                        <span>{selectedFile.error_msg}</span>
                      </div>
                    )}

                    {selectedFile.summary_md && (
                      <div className="folder-summary-card">
                        <div className="folder-query-meta" style={{ marginBottom: '8px' }}>
                          <span className="badge-provider">
                            <Sparkles size={10} style={{ marginRight: '3px' }} />
                            SUMMARY ({selectedFile.summary_provider === 'lmstudio' ? 'LM Studio' : 'Ollama'})
                          </span>
                          {selectedFile.summary_model && (
                            <span className="badge-model">{selectedFile.summary_model}</span>
                          )}
                        </div>
                        <FormattedText text={selectedFile.summary_md} />
                      </div>
                    )}

                    <div className="folder-extracted-content">
                      <div className="folder-reader-find-row">
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                          Extracted Document Content (Read-Only)
                        </span>
                        <div className="folder-reader-find">
                          <Search size={12} style={{ color: 'var(--text-muted)' }} />
                          <input
                            type="text"
                            placeholder="Find in document..."
                            value={readerFindQuery}
                            onChange={(e) => setReaderFindQuery(e.target.value)}
                          />
                        </div>
                      </div>
                      <pre className="folder-extracted-pre">
                        {selectedFile.extracted_text
                          ? renderHighlightedText(selectedFile.extracted_text, readerFindQuery)
                          : '(No text content available)'}
                      </pre>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
