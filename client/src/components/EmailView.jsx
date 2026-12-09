import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Mail,
  RefreshCw,
  Square,
  Search,
  Sparkles,
  Send,
  ShieldCheck,
  Clock,
  Timer,
  Cpu,
  Paperclip,
  AlertCircle,
  FileEdit,
  Settings,
  Download,
  Trash2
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

export default function EmailView({ onSendToWriter, providerHealth, onOpenSettings, refreshKey = 0 }) {
  const [accounts, setAccounts] = useState([]);
  const [activeAccountId, setActiveAccountId] = useState(null);
  const [mailboxes, setMailboxes] = useState([]);
  const [selectedMailbox, setSelectedMailbox] = useState('');
  const [messages, setMessages] = useState([]);
  const [selectedMsg, setSelectedMsg] = useState(null);
  const [queries, setQueries] = useState([]);
  const [msgFilter, setMsgFilter] = useState('');
  const [activeTab, setActiveTab] = useState('query'); // 'query' | 'search' | 'reader'

  const [localProvider, setLocalProvider] = useState(() => {
    try {
      const saved = localStorage.getItem('email_local_provider');
      if (saved === 'ollama' || saved === 'lmstudio') return saved;
    } catch (_) {}
    if (providerHealth?.lmstudio?.available && !providerHealth?.ollama?.available) return 'lmstudio';
    return 'ollama';
  });

  const handleLocalProviderChange = (nextProvider) => {
    setLocalProvider(nextProvider);
    try {
      localStorage.setItem('email_local_provider', nextProvider);
    } catch (_) {}
  };

  const [syncDays, setSyncDays] = useState('90');
  const [mailboxScope, setMailboxScope] = useState('INBOX');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const syncAbortRef = useRef(null);

  const [embedStats, setEmbedStats] = useState({ totalMessages: 0, embeddedMessages: 0 });
  const [isEmbedding, setIsEmbedding] = useState(false);
  const [embedProgress, setEmbedProgress] = useState(null);
  const embedAbortRef = useRef(null);

  const [isQuerying, setIsQuerying] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [scopeToSelectedMsg, setScopeToSelectedMsg] = useState(false);
  const [deepScan, setDeepScan] = useState(false);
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

  const loadAccounts = useCallback(async (selectId = null) => {
    try {
      const list = await api.getEmailAccounts();
      setAccounts(list || []);
      if (selectId) {
        setActiveAccountId(selectId);
      } else if (list?.length > 0 && !list.some((a) => a.id === activeAccountId)) {
        setActiveAccountId(list[0].id);
      } else if (!list || list.length === 0) {
        setActiveAccountId(null);
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
  }, [activeAccountId]);

  useEffect(() => {
    loadAccounts();
  }, [refreshKey]);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || null;

  useEffect(() => {
    if (activeAccount) {
      setSyncDays(String(activeAccount.sync_days ?? 90));
      setMailboxScope(activeAccount.mailbox_scope || 'INBOX');
    }
  }, [activeAccount?.id]);

  const loadAccountData = useCallback(async (accountId, mailbox = '', q = '') => {
    if (!accountId) {
      setMailboxes([]);
      setMessages([]);
      setQueries([]);
      setSelectedMsg(null);
      return;
    }
    try {
      const [mbs, msgs, qs, emb] = await Promise.all([
        api.getEmailMailboxes(accountId),
        api.getEmailMessages(accountId, { mailbox, q }),
        api.getEmailQueries(accountId),
        api.getEmailEmbeddingStats(accountId).catch(() => ({ totalMessages: 0, embeddedMessages: 0 }))
      ]);
      setMailboxes(mbs || []);
      setMessages(msgs || []);
      setQueries(qs || []);
      if (emb) setEmbedStats(emb);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }, []);

  useEffect(() => {
    loadAccountData(activeAccountId, selectedMailbox, msgFilter);
  }, [activeAccountId, selectedMailbox, msgFilter, loadAccountData]);

  const handleSyncAccount = async () => {
    if (!activeAccount || isSyncing) return;
    setErrorMsg(null);
    setIsSyncing(true);
    setSyncProgress({ phase: 'connecting', fetchedCount: 0 });
    const abortController = new AbortController();
    syncAbortRef.current = abortController;

    try {
      await api.syncEmailAccountStream(activeAccount.id, {
        syncDays: parseInt(syncDays, 10),
        mailboxScope,
        abortSignal: abortController.signal,
        onProgress: (p) => setSyncProgress(p),
        onError: (msg) => setErrorMsg(msg),
        onDone: async () => {
          await loadAccounts(activeAccount.id);
          await loadAccountData(activeAccount.id, selectedMailbox, msgFilter);
        }
      });
    } catch (err) {
      if (err.name !== 'AbortError') {
        setErrorMsg(err.message);
      } else {
        await loadAccounts(activeAccount.id);
        await loadAccountData(activeAccount.id, selectedMailbox, msgFilter);
      }
    } finally {
      syncAbortRef.current = null;
      setIsSyncing(false);
      setSyncProgress(null);
    }
  };

  const handleStopSync = () => {
    if (syncAbortRef.current) {
      syncAbortRef.current.abort();
    }
  };

  const handleBackfillEmbeddings = async () => {
    if (!activeAccount || isEmbedding) return;
    setErrorMsg(null);
    setIsEmbedding(true);
    setEmbedProgress({ processed: 0, total: Math.max(0, (embedStats.totalMessages || 0) - (embedStats.embeddedMessages || 0)) });
    const abortController = new AbortController();
    embedAbortRef.current = abortController;
    try {
      await api.backfillEmailEmbeddings(activeAccount.id, {
        abortSignal: abortController.signal,
        onProgress: (p) => setEmbedProgress(p),
        onError: (msg) => setErrorMsg(msg),
        onDone: (d) => {
          setEmbedStats({
            totalMessages: d.totalMessages ?? embedStats.totalMessages,
            embeddedMessages: d.embeddedMessages ?? embedStats.embeddedMessages
          });
        }
      });
    } catch (err) {
      if (err.name !== 'AbortError') {
        setErrorMsg(err.message);
      }
    } finally {
      embedAbortRef.current = null;
      setIsEmbedding(false);
      setEmbedProgress(null);
      api.getEmailEmbeddingStats(activeAccount.id).then(setEmbedStats).catch(() => {});
    }
  };

  const handleStopEmbeddings = () => {
    if (embedAbortRef.current) {
      embedAbortRef.current.abort();
    }
  };

  const handleSelectMessage = async (msgRow) => {
    setErrorMsg(null);
    try {
      const full = await api.getEmailMessage(msgRow.id);
      setSelectedMsg(full);
      setActiveTab('reader');
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleDeleteMessage = async (msgId, e) => {
    if (e) e.stopPropagation();
    if (!msgId) return;
    setErrorMsg(null);
    try {
      const res = await api.deleteEmailMessage(msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      setSearchResults((prev) => prev.filter((r) => r.id !== msgId));
      if (selectedMsg?.id === msgId) {
        setSelectedMsg(null);
        setScopeToSelectedMsg(false);
      }
      if (activeAccountId) {
        setAccounts((prev) =>
          prev.map((a) => (a.id === activeAccountId ? { ...a, message_count: res.totalCount ?? Math.max(0, (a.message_count || 1) - 1) } : a))
        );
        api.getEmailEmbeddingStats(activeAccountId).then(setEmbedStats).catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleSummarizeMessage = async () => {
    if (!selectedMsg) return;
    setErrorMsg(null);
    setIsSummarizing(true);
    setOpStartTime(Date.now());
    try {
      const res = await api.summarizeEmailMessage(selectedMsg.id, { provider: localProvider });
      setSelectedMsg(res.message);
      setMessages((prev) => prev.map((m) => (m.id === res.message.id ? { ...m, ...res.message } : m)));
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsSummarizing(false);
      setOpStartTime(null);
    }
  };

  const handleRunQuery = async (e) => {
    e.preventDefault();
    if (!activeAccount || !queryText.trim()) return;
    setErrorMsg(null);
    setIsQuerying(true);
    setOpStartTime(Date.now());
    try {
      const res = await api.queryEmailAccount(activeAccount.id, {
        question: queryText.trim(),
        mailbox: selectedMailbox || null,
        scopeMsgId: scopeToSelectedMsg && selectedMsg ? selectedMsg.id : null,
        provider: localProvider,
        deepScan
      });
      setQueries((prev) => [res, ...prev]);
      setQueryText('');
      setActiveTab('query');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsQuerying(false);
      setOpStartTime(null);
    }
  };

  const handleRunSearch = async (e) => {
    e.preventDefault();
    if (!activeAccount || !searchQuery.trim()) return;
    setErrorMsg(null);
    setIsSearching(true);
    try {
      const results = await api.searchEmailAccount(activeAccount.id, searchQuery.trim());
      setSearchResults(results || []);
      setHasSearched(true);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsSearching(false);
    }
  };

  const handleOpenSearchResult = async (res) => {
    if (!res?.id) return;
    try {
      const full = await api.getEmailMessage(res.id);
      setSelectedMsg(full);
      setReaderFindQuery(searchQuery.trim());
      setActiveTab('reader');
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleCitationClick = async (citation) => {
    if (!citation?.id) return;
    try {
      const full = await api.getEmailMessage(citation.id);
      setSelectedMsg(full);
      setActiveTab('reader');
    } catch (_) {}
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

  const shortenUrlLabel = (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.replace(/^www\./, '');
      const cleanPath = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
      const combined = `${host}${cleanPath}`;
      if (combined.length <= 42 && !parsed.search) return combined;
      if (combined.length <= 42) return `${combined}…`;
      return `${combined.slice(0, 40)}…`;
    } catch (_) {
      return rawUrl.length > 44 ? `${rawUrl.slice(0, 42)}…` : rawUrl;
    }
  };

  const renderEmailContent = (text, query) => {
    if (!text) return '(Empty email body)';
    // Match [label](https://...), <https://...>, or bare https://...
    const tokenRegex = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|<https?:\/\/[^>\s]+>|https?:\/\/[^\s<>"')\]]+)/g;
    const nodes = [];
    let lastIdx = 0;
    let match;
    let keyIdx = 0;

    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        nodes.push(
          <React.Fragment key={`t-${keyIdx++}`}>
            {renderHighlightedText(text.slice(lastIdx, match.index), query)}
          </React.Fragment>
        );
      }

      const token = match[0];
      if (token.startsWith('[')) {
        const mdMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (mdMatch) {
          const [, label, url] = mdMatch;
          nodes.push(
            <a
              key={`a-${keyIdx++}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="email-inline-link"
              title={url}
            >
              {renderHighlightedText(label, query)}
            </a>
          );
        }
      } else {
        const url = token.startsWith('<') && token.endsWith('>') ? token.slice(1, -1) : token;
        nodes.push(
          <a
            key={`a-${keyIdx++}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="email-inline-link"
            title={url}
          >
            {renderHighlightedText(shortenUrlLabel(url), query)}
          </a>
        );
      }

      lastIdx = match.index + token.length;
    }

    if (lastIdx < text.length) {
      nodes.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {renderHighlightedText(text.slice(lastIdx), query)}
        </React.Fragment>
      );
    }

    return nodes;
  };

  return (
    <div className="folders-view">
      {/* Left Rail: Connected Accounts & Messages */}
      <aside className="folders-rail">
        <div className="folders-rail-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '14px' }}>
            <Mail size={16} />
            <span>Email Accounts</span>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              className="writer-action-btn"
              onClick={onOpenSettings}
              title="Configure Gmail / Roundcube IMAP accounts in Settings"
              style={{ padding: '5px 8px', fontSize: '12px' }}
            >
              <Settings size={13} />
              <span>Accounts</span>
            </button>
          )}
        </div>

        <div className="folders-list">
          {accounts.length === 0 ? (
            <div className="folders-empty-hint">
              No email accounts configured yet. Add your Gmail (App Password) or Roundcube IMAP account in Settings.
            </div>
          ) : (
            accounts.map((acc) => (
              <div
                key={acc.id}
                className={`folder-item ${activeAccountId === acc.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveAccountId(acc.id);
                  setSelectedMailbox('');
                  setSelectedMsg(null);
                  setScopeToSelectedMsg(false);
                  setSearchResults([]);
                  setHasSearched(false);
                  setReaderFindQuery('');
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="folder-item-name" title={acc.email}>
                    {acc.name}
                  </div>
                  <div className="folder-item-meta">
                    <span className={`folder-source-badge ${acc.provider_type === 'gmail' ? 'cloud' : ''}`}>
                      {acc.provider_type === 'gmail' ? 'Gmail' : 'Roundcube'}
                    </span>
                    <span>{acc.message_count || 0} msgs</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {activeAccount && (
          <div className="folders-files-section">
            {mailboxes.length > 0 && (
              <div style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>
                <select
                  className="model-select"
                  value={selectedMailbox}
                  onChange={(e) => setSelectedMailbox(e.target.value)}
                  style={{ width: '100%' }}
                >
                  <option value="">All Synced Mailboxes</option>
                  {mailboxes.map((mb) => (
                    <option key={mb.mailbox} value={mb.mailbox}>
                      {mb.mailbox} ({mb.count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="folders-files-search">
              <Search size={13} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder="Filter messages..."
                value={msgFilter}
                onChange={(e) => setMsgFilter(e.target.value)}
              />
            </div>

            <div className="folders-files-list">
              {messages.length === 0 ? (
                <div className="folders-empty-hint">
                  No synced emails yet. Click Sync Mail in the top bar.
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`folder-file-item ${selectedMsg?.id === m.id ? 'active' : ''}`}
                    onClick={() => handleSelectMessage(m)}
                  >
                    <Mail size={13} style={{ flexShrink: 0, marginTop: '2px', opacity: 0.8 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="folder-file-name" style={{ fontWeight: 500 }}>{m.subject}</div>
                      <div className="folder-file-meta">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '150px' }}>
                          {m.from_addr}
                        </span>
                        <span>•</span>
                        <span>{m.date_iso ? new Date(m.date_iso).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''}</span>
                        {m.attachments?.length > 0 && <Paperclip size={10} />}
                        {m.summary_md && <span className="obsidian-dot obsidian-dot-green" title="Cached summary available" />}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="conv-delete-btn"
                      onClick={(e) => handleDeleteMessage(m.id, e)}
                      title="Delete email from local synced copy (does not affect mail server)"
                    >
                      <Trash2 size={14} />
                    </button>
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
              {activeAccount ? activeAccount.name : 'Email — Private Local Mail AI'}
            </h2>
            <span className="folder-readonly-pill" title="IMAP is opened strictly read-only. Never marks read, deletes, or sends mail.">
              <ShieldCheck size={12} />
              <span>Read-Only</span>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {activeAccount && (
              <>
                <select
                  className="model-select"
                  value={syncDays}
                  onChange={(e) => setSyncDays(e.target.value)}
                  title="Select sync time window"
                >
                  <option value="30">Last 30d</option>
                  <option value="90">Last 90d</option>
                  <option value="365">Last 1y</option>
                  <option value="0">All Mail</option>
                </select>
                <select
                  className="model-select"
                  value={mailboxScope}
                  onChange={(e) => setMailboxScope(e.target.value)}
                  title="Select mailboxes to sync"
                >
                  <option value="INBOX">Inbox</option>
                  <option value="INBOX_SENT">Inbox + Sent</option>
                  <option value="ALL">All Folders</option>
                </select>
                {isSyncing ? (
                  <button
                    type="button"
                    className="writer-action-btn"
                    onClick={handleStopSync}
                    title="Stop sync (already downloaded emails are saved; click Sync Mail later to resume)"
                    style={{ borderColor: 'rgba(239, 68, 68, 0.45)', color: '#fca5a5' }}
                  >
                    <Square size={12} />
                    <span>Stop Sync</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="writer-action-btn"
                    onClick={handleSyncAccount}
                    title="Sync emails & attachments locally (strictly read-only)"
                  >
                    <RefreshCw size={14} />
                    <span>Sync Mail</span>
                  </button>
                )}
                {isEmbedding ? (
                  <button
                    type="button"
                    className="writer-action-btn"
                    onClick={handleStopEmbeddings}
                    style={{ borderColor: 'rgba(239, 68, 68, 0.45)', color: '#fca5a5' }}
                  >
                    <Square size={12} />
                    <span>Stop Embed</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="writer-action-btn"
                    onClick={handleBackfillEmbeddings}
                    disabled={embedStats.embeddedMessages >= embedStats.totalMessages}
                    title={`Vector embeddings for Hybrid Search (${embedStats.embeddedMessages}/${embedStats.totalMessages} indexed)`}
                  >
                    <Sparkles size={13} />
                    <span>Vectors ({embedStats.embeddedMessages}/{embedStats.totalMessages})</span>
                  </button>
                )}
              </>
            )}

            <select
              className="model-select"
              value={localProvider}
              onChange={(e) => handleLocalProviderChange(e.target.value)}
              title="Local AI Engine (automatically uses the currently loaded model)"
            >
              <option value="ollama">Ollama (Local)</option>
              <option value="lmstudio">LM Studio (Local)</option>
            </select>
          </div>
        </header>

        {(isSyncing || isEmbedding) && (
          <div className="folders-error-banner" style={{ background: 'rgba(99, 102, 241, 0.12)', borderColor: 'rgba(99, 102, 241, 0.35)', color: '#c7d2fe' }}>
            <RefreshCw size={14} className="spin" />
            <span>
              {isSyncing && syncProgress
                ? (syncProgress.mailbox
                    ? `Syncing ${syncProgress.mailbox} (${syncProgress.mailboxIndex || 1}/${syncProgress.totalMailboxes || 1}): ${syncProgress.processedInMailbox || 0} / ${syncProgress.totalInMailbox || '?'} • ${syncProgress.fetchedCount || 0} saved, ${syncProgress.attachmentsSaved || 0} attachments`
                    : 'Connecting to IMAP server (read-only)...')
                : isEmbedding && embedProgress
                ? `Generating vector embeddings: ${embedProgress.processed || 0} / ${embedProgress.total || '?'} (${embedProgress.embeddedCount || 0} indexed)`
                : 'Processing...'}
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="folders-error-banner">
            <AlertCircle size={14} />
            <span>{errorMsg}</span>
          </div>
        )}

        {!activeAccount ? (
          <div className="folders-welcome">
            <Mail size={40} style={{ opacity: 0.4, marginBottom: '12px' }} />
            <h3>Connect Gmail or Roundcube Webmail Privately</h3>
            <p>
              Add your Gmail (via Google App Password) or Roundcube IMAP account in Settings.
              Emails and attachments are synced locally in strictly read-only mode and queried exclusively with your local Ollama or LM Studio model.
            </p>
            {onOpenSettings && (
              <button type="button" className="writer-action-btn primary" onClick={onOpenSettings}>
                <Settings size={15} />
                <span>Configure Email Accounts</span>
              </button>
            )}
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
                <span>Ask Email ({queries.length})</span>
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
                <Mail size={14} />
                <span>{selectedMsg ? `Reader: ${selectedMsg.subject.slice(0, 32)}` : 'Email Reader & Summary'}</span>
              </button>
            </div>

            {activeTab === 'search' ? (
              <div className="folders-query-pane">
                <form onSubmit={handleRunSearch} className="folders-query-form">
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="folders-query-input"
                      placeholder="Search email subjects, senders, bodies, and downloaded attachments..."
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
                      Enter keywords to search across all synced emails and extracted attachments.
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
                          <span style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                            {res.subject}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {res.mailbox} • {res.date_iso ? new Date(res.date_iso).toLocaleDateString() : ''}
                          </span>
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                          From: {res.from_addr}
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
                      Querying: <strong>{scopeToSelectedMsg && selectedMsg ? selectedMsg.subject : (selectedMailbox || activeAccount.email)}</strong>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      {!scopeToSelectedMsg && (
                        <label
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
                          title="Scan up to 75 matched emails in batches for exhaustive lists (slower)"
                        >
                          <input
                            type="checkbox"
                            checked={deepScan}
                            onChange={(e) => setDeepScan(e.target.checked)}
                          />
                          <span>Deep Scan (up to 75 emails)</span>
                        </label>
                      )}
                      {selectedMsg && (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={scopeToSelectedMsg}
                            onChange={(e) => setScopeToSelectedMsg(e.target.checked)}
                          />
                          <span>Scope to selected email only</span>
                        </label>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="folders-query-input"
                      placeholder="Ask a question across your synced emails and attachments..."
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
                      <span>Running local AI query across email index...</span>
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
                      No queries yet for this account. Ask a question above to search and summarize your emails.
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
                                key={c.id}
                                type="button"
                                className="folder-citation-chip"
                                onClick={() => handleCitationClick(c)}
                              >
                                {c.subject}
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
                {!selectedMsg ? (
                  <div className="folders-empty-hint" style={{ padding: '32px' }}>
                    Select an email from the left panel to read its contents, view attachments, or generate a local AI summary.
                  </div>
                ) : (
                  <>
                    <div className="folder-reader-toolbar">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '14px' }}>{selectedMsg.subject}</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          From: {selectedMsg.from_addr} • {selectedMsg.date_iso ? new Date(selectedMsg.date_iso).toLocaleString() : ''}
                        </div>
                        {selectedMsg.to_addr && (
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            To: {selectedMsg.to_addr} ({selectedMsg.mailbox})
                          </div>
                        )}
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
                          onClick={handleSummarizeMessage}
                          disabled={isSummarizing}
                        >
                          <Sparkles size={14} />
                          <span>{isSummarizing ? 'Summarizing...' : selectedMsg.summary_md ? 'Re-summarize' : 'Summarize Email'}</span>
                        </button>
                        {onSendToWriter && (
                          <button
                            type="button"
                            className="writer-action-btn"
                            onClick={() => onSendToWriter({
                              title: selectedMsg.subject || 'Email',
                              contentMd: selectedMsg.summary_md || `# ${selectedMsg.subject}\n\nFrom: ${selectedMsg.from_addr}\nDate: ${selectedMsg.date_iso}\n\n${selectedMsg.body_text}`,
                              mode: 'new'
                            })}
                          >
                            <FileEdit size={14} />
                            <span>Send to Writer</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="writer-action-btn"
                          onClick={(e) => handleDeleteMessage(selectedMsg.id, e)}
                          title="Delete email from local synced copy (does not affect mail server)"
                          style={{ color: '#fca5a5' }}
                        >
                          <Trash2 size={14} />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>

                    {selectedMsg.attachments?.length > 0 && (
                      <div className="folder-citations" style={{ marginBottom: '12px', marginTop: 0, borderTop: 'none', paddingTop: 0 }}>
                        <span><Paperclip size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />Attachments:</span>
                        {selectedMsg.attachments.map((att, idx) => (
                          att.downloaded ? (
                            <a
                              key={idx}
                              href={api.getEmailAttachmentUrl(selectedMsg.id, att.fileName)}
                              className="folder-citation-chip"
                              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              download={att.fileName}
                            >
                              <Download size={10} />
                              <span>{att.fileName} ({formatBytes(att.sizeBytes)})</span>
                            </a>
                          ) : (
                            <span key={idx} className="folder-source-badge">
                              {att.fileName} ({att.reason || 'skipped'})
                            </span>
                          )
                        ))}
                      </div>
                    )}

                    {selectedMsg.summary_md && (
                      <div className="folder-summary-card">
                        <div className="folder-query-meta" style={{ marginBottom: '8px' }}>
                          <span className="badge-provider">
                            <Sparkles size={10} style={{ marginRight: '3px' }} />
                            SUMMARY ({selectedMsg.summary_provider === 'lmstudio' ? 'LM Studio' : 'Ollama'})
                          </span>
                          {selectedMsg.summary_model && (
                            <span className="badge-model">{selectedMsg.summary_model}</span>
                          )}
                        </div>
                        <FormattedText text={selectedMsg.summary_md} />
                      </div>
                    )}

                    <div className="folder-extracted-content">
                      <div className="folder-reader-find-row">
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                          Email Content (Read-Only)
                        </span>
                        <div className="folder-reader-find">
                          <Search size={12} style={{ color: 'var(--text-muted)' }} />
                          <input
                            type="text"
                            placeholder="Find in email..."
                            value={readerFindQuery}
                            onChange={(e) => setReaderFindQuery(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="folder-extracted-pre email-reader-body">
                        {renderEmailContent(
                          `${selectedMsg.body_text || ''}${selectedMsg.attachment_text ? `\n\n--- Extracted Attachments ---\n\n${selectedMsg.attachment_text}` : ''}`,
                          readerFindQuery
                        )}
                      </div>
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
