import React, { useState, useEffect, useRef } from 'react';
import { X, Key, Server, Check, FolderSync, Database, Download, Upload, Cpu, Sparkles, Mail, Trash2 } from 'lucide-react';
import { api } from '../api';
import RestoreModal from './RestoreModal';

export default function SettingsModal({ isOpen, onClose, onSaved, onRestoreComplete, onEmailAccountsChanged }) {
  const [geminiKey, setGeminiKey] = useState('');
  const [googleSearchModel, setGoogleSearchModel] = useState('gemini-3.8-flash');
  const [geminiModels, setGeminiModels] = useState([
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
    'gemini-2.5-pro'
  ]);
  const [ollamaUrl, setOllamaUrl] = useState('http://localhost:11434');
  const [lmStudioUrl, setLmStudioUrl] = useState('http://localhost:1234/v1');
  const [obsidianVaultPath, setObsidianVaultPath] = useState('/Users/deangardiner/Documents/DeanGVault');
  const [obsidianStatus, setObsidianStatus] = useState(null);
  const [embeddingStatus, setEmbeddingStatus] = useState(null);
  const [isIndexing, setIsIndexing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isRestoreOpen, setIsRestoreOpen] = useState(false);

  // Email Accounts (Read-Only IMAP: Gmail / Roundcube)
  const [emailAccounts, setEmailAccounts] = useState([]);
  const [emailType, setEmailType] = useState('gmail');
  const [emailName, setEmailName] = useState('');
  const [emailAddr, setEmailAddr] = useState('');
  const [emailHost, setEmailHost] = useState('imap.gmail.com');
  const [emailPort, setEmailPort] = useState('993');
  const [emailUseTls, setEmailUseTls] = useState(true);
  const [emailPassword, setEmailPassword] = useState('');
  const [emailSyncDays, setEmailSyncDays] = useState('90');
  const [emailMailboxScope, setEmailMailboxScope] = useState('INBOX');
  const [emailStatusMsg, setEmailStatusMsg] = useState(null);
  const [isTestingEmail, setIsTestingEmail] = useState(false);
  const [isSavingEmail, setIsSavingEmail] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadSettings();
    }
  }, [isOpen]);

  const loadSettings = async () => {
    try {
      const [s, health] = await Promise.all([
        api.getSettings(),
        api.getHealth().catch(() => null)
      ]);
      if (s.gemini_api_key) setGeminiKey(s.gemini_api_key);
      if (s.google_search_model) setGoogleSearchModel(s.google_search_model);
      if (health?.gemini?.models?.length > 0) {
        setGeminiModels(health.gemini.models);
      }
      if (s.ollama_base_url) setOllamaUrl(s.ollama_base_url);
      if (s.lmstudio_base_url) setLmStudioUrl(s.lmstudio_base_url);
      if (s.obsidian_vault_path) setObsidianVaultPath(s.obsidian_vault_path);

      const obsStatus = await api.getObsidianStatus().catch(() => null);
      if (obsStatus) {
        setObsidianStatus(obsStatus);
        if (obsStatus.vaultPath) setObsidianVaultPath(obsStatus.vaultPath);
      }

      const embStatus = await api.getEmbeddingStatus().catch(() => null);
      if (embStatus) {
        setEmbeddingStatus(embStatus);
      }

      const accounts = await api.getEmailAccounts().catch(() => []);
      setEmailAccounts(accounts || []);
    } catch (e) {
      console.error('Failed to load settings:', e);
    }
  };

  const checkVaultTimerRef = useRef(null);

  const handleEmailTypeChange = (nextType) => {
    setEmailType(nextType);
    setEmailStatusMsg(null);
    if (nextType === 'gmail') {
      setEmailHost('imap.gmail.com');
      setEmailPort('993');
      setEmailUseTls(true);
    } else if (emailHost === 'imap.gmail.com') {
      setEmailHost('');
    }
  };

  const handleTestEmailConnection = async () => {
    setEmailStatusMsg(null);
    setIsTestingEmail(true);
    try {
      const res = await api.testEmailConnection({
        providerType: emailType,
        email: emailAddr,
        imapHost: emailHost,
        imapPort: parseInt(emailPort, 10) || 993,
        useTls: emailUseTls,
        password: emailPassword
      });
      setEmailStatusMsg({ type: 'success', text: `Connected! Found ${res.mailboxes?.length || 0} mailboxes.` });
    } catch (err) {
      setEmailStatusMsg({ type: 'error', text: err.message });
    } finally {
      setIsTestingEmail(false);
    }
  };

  const handleAddEmailAccount = async () => {
    setEmailStatusMsg(null);
    setIsSavingEmail(true);
    try {
      await api.addEmailAccount({
        name: emailName,
        providerType: emailType,
        email: emailAddr,
        imapHost: emailHost,
        imapPort: parseInt(emailPort, 10) || 993,
        useTls: emailUseTls,
        password: emailPassword,
        syncDays: parseInt(emailSyncDays, 10),
        mailboxScope: emailMailboxScope
      });
      const updated = await api.getEmailAccounts();
      setEmailAccounts(updated || []);
      onEmailAccountsChanged?.();
      setEmailName('');
      setEmailAddr('');
      setEmailPassword('');
      setEmailStatusMsg({ type: 'success', text: 'Email account added.' });
    } catch (err) {
      setEmailStatusMsg({ type: 'error', text: err.message });
    } finally {
      setIsSavingEmail(false);
    }
  };

  const handleRemoveEmailAccount = async (id) => {
    try {
      await api.removeEmailAccount(id);
      setEmailAccounts((prev) => prev.filter((a) => a.id !== id));
      onEmailAccountsChanged?.();
    } catch (err) {
      setEmailStatusMsg({ type: 'error', text: err.message });
    }
  };

  const triggerVaultCheck = (val) => {
    if (checkVaultTimerRef.current) clearTimeout(checkVaultTimerRef.current);
    checkVaultTimerRef.current = setTimeout(async () => {
      try {
        const updated = await api.updateObsidianVaultPath(val);
        setObsidianStatus(updated);
      } catch (_) {}
    }, 600);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payload = {
        ollama_base_url: ollamaUrl,
        lmstudio_base_url: lmStudioUrl,
        google_search_model: googleSearchModel
      };
      if (geminiKey && !geminiKey.startsWith('••••')) {
        payload.gemini_api_key = geminiKey;
      }
      await api.updateSettings(payload);
      await api.updateObsidianVaultPath(obsidianVaultPath);
      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        onSaved?.();
        onClose();
      }, 700);
    } catch (err) {
      alert('Failed to save settings: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleBackfillEmbeddings = async () => {
    setIsIndexing(true);
    try {
      const res = await api.triggerEmbeddingBackfill();
      if (res?.status) setEmbeddingStatus(res.status);
    } catch (err) {
      alert('Failed to trigger embedding indexing: ' + err.message);
    } finally {
      setIsIndexing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card settings-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontSize: '16px', fontWeight: 600, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Key size={18} color="var(--accent-primary)" />
            Settings & Provider Endpoints
          </h3>
          <button 
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body settings-modal-body">
          <div className="settings-landscape-grid">
            {/* Left Column: AI Providers & Models */}
            <div className="settings-column">
              <div className="form-group">
                <label className="form-label">Google Gemini API Key</label>
                <input 
                  type="password"
                  className="form-input"
                  placeholder="AIzaSy..."
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Saved securely in local SQLite database. Falls back to GEMINI_API_KEY in .env.
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">Default Gemini Model for Google Search</label>
                <select
                  className="form-input"
                  value={googleSearchModel}
                  onChange={(e) => setGoogleSearchModel(e.target.value)}
                >
                  {(!geminiModels.includes(googleSearchModel) && googleSearchModel
                    ? [googleSearchModel, ...geminiModels]
                    : geminiModels
                  ).map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Used for Google Search when the active conversation is using a local AI provider (Ollama / LM Studio).
                </span>
              </div>

              <div className="settings-two-up">
                <div className="form-group">
                  <label className="form-label">Ollama Local Endpoint</label>
                  <input 
                    type="text"
                    className="form-input"
                    placeholder="http://localhost:11434"
                    value={ollamaUrl}
                    onChange={(e) => setOllamaUrl(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">LM Studio Local Endpoint</label>
                  <input 
                    type="text"
                    className="form-input"
                    placeholder="http://localhost:1234"
                    value={lmStudioUrl}
                    onChange={(e) => setLmStudioUrl(e.target.value)}
                  />
                </div>
              </div>

              {/* Email Accounts (Read-Only IMAP: Gmail & Roundcube) */}
              <div className="form-group" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '14px', marginTop: '6px' }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Mail size={15} color="var(--accent-primary)" />
                  <span>Email Accounts (Read-Only IMAP)</span>
                </label>

                {emailAccounts.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                    {emailAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 10px',
                          borderRadius: '8px',
                          background: 'rgba(255, 255, 255, 0.04)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: '12px'
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            {acc.name} <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({acc.provider_type === 'gmail' ? 'Gmail' : 'Roundcube/IMAP'})</span>
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {acc.email} • {acc.mailbox_scope} • {acc.sync_days === 0 ? 'All time' : `${acc.sync_days}d`} • {acc.message_count || 0} synced
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn-delete-conv"
                          onClick={() => handleRemoveEmailAccount(acc.id)}
                          title="Remove email account & local cache"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="settings-two-up" style={{ marginBottom: '6px' }}>
                  <select
                    className="form-input"
                    value={emailType}
                    onChange={(e) => handleEmailTypeChange(e.target.value)}
                  >
                    <option value="gmail">Gmail (App Password)</option>
                    <option value="roundcube">Roundcube / Webmail IMAP</option>
                  </select>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Account Label (optional)"
                    value={emailName}
                    onChange={(e) => setEmailName(e.target.value)}
                  />
                </div>

                <div className="settings-two-up" style={{ marginBottom: '6px' }}>
                  <input
                    type="email"
                    className="form-input"
                    placeholder="Email address"
                    value={emailAddr}
                    onChange={(e) => setEmailAddr(e.target.value)}
                  />
                  <input
                    type="password"
                    className="form-input"
                    placeholder={emailType === 'gmail' ? 'Google App Password' : 'IMAP Password'}
                    value={emailPassword}
                    onChange={(e) => setEmailPassword(e.target.value)}
                  />
                </div>

                {emailType === 'roundcube' && (
                  <div className="settings-two-up" style={{ marginBottom: '6px' }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="IMAP Host (e.g. mail.yourdomain.com)"
                      value={emailHost}
                      onChange={(e) => setEmailHost(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="number"
                        className="form-input"
                        placeholder="993"
                        value={emailPort}
                        onChange={(e) => setEmailPort(e.target.value)}
                        style={{ width: '80px' }}
                      />
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={emailUseTls}
                          onChange={(e) => setEmailUseTls(e.target.checked)}
                        />
                        <span>SSL/TLS</span>
                      </label>
                    </div>
                  </div>
                )}

                <div className="settings-two-up" style={{ marginBottom: '8px' }}>
                  <select
                    className="form-input"
                    value={emailSyncDays}
                    onChange={(e) => setEmailSyncDays(e.target.value)}
                    title="Default sync time window"
                  >
                    <option value="30">Sync Last 30 Days</option>
                    <option value="90">Sync Last 90 Days</option>
                    <option value="365">Sync Last 1 Year</option>
                    <option value="0">Sync All Mail</option>
                  </select>
                  <select
                    className="form-input"
                    value={emailMailboxScope}
                    onChange={(e) => setEmailMailboxScope(e.target.value)}
                    title="Default mailboxes to sync"
                  >
                    <option value="INBOX">Inbox Only</option>
                    <option value="INBOX_SENT">Inbox + Sent</option>
                    <option value="ALL">All Folders</option>
                  </select>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleTestEmailConnection}
                    disabled={isTestingEmail || !emailAddr || !emailPassword}
                    style={{ fontSize: '12px', padding: '6px 10px' }}
                  >
                    {isTestingEmail ? 'Testing...' : 'Test Connection'}
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleAddEmailAccount}
                    disabled={isSavingEmail || !emailAddr || !emailPassword}
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                  >
                    {isSavingEmail ? 'Adding...' : 'Add Email Account'}
                  </button>
                </div>

                {emailStatusMsg && (
                  <div style={{ marginTop: '6px', fontSize: '11.5px', color: emailStatusMsg.type === 'error' ? 'var(--error)' : 'var(--success)' }}>
                    {emailStatusMsg.text}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Obsidian Vault, Embeddings & Backups */}
            <div className="settings-column">
              <div className="form-group">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <FolderSync size={15} color="var(--accent-primary)" />
                    <span>Obsidian Vault Root Directory</span>
                  </label>
                  {obsidianStatus && (
                    <span style={{ 
                      fontSize: '11px', 
                      padding: '2px 8px', 
                      borderRadius: '12px',
                      fontWeight: 500,
                      background: obsidianStatus.isValid ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                      color: obsidianStatus.isValid ? 'var(--success)' : 'var(--error)',
                      border: `1px solid ${obsidianStatus.isValid ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`
                    }}>
                      {obsidianStatus.isValid ? `✓ Vault Valid (${obsidianStatus.diskNoteCount} notes)` : '⚠️ Path Not Found'}
                    </span>
                  )}
                </div>
                <input 
                  type="text"
                  className="form-input"
                  placeholder="/Users/deangardiner/Documents/DeanGVault"
                  value={obsidianVaultPath}
                  onChange={(e) => {
                    setObsidianVaultPath(e.target.value);
                    triggerVaultCheck(e.target.value);
                  }}
                  onBlur={() => triggerVaultCheck(obsidianVaultPath)}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Absolute path to your local Obsidian vault. Sync will create an <code>AI Archive</code> folder inside this vault.
                </span>
              </div>

              {/* Local Hybrid Search & Vector Embeddings */}
              <div className="form-group" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '14px' }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Cpu size={15} color="var(--accent-primary)" />
                    <span>Local Hybrid Search &amp; Vector Embeddings</span>
                  </div>
                  {embeddingStatus && (
                    <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '4px', background: 'var(--bg-card)', color: 'var(--accent-primary)', border: '1px solid var(--border-subtle)' }}>
                      {embeddingStatus.config?.model}
                    </span>
                  )}
                </label>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '6px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    <div>Indexed Messages: <strong>{embeddingStatus?.embeddedMessages ?? 0} / {embeddingStatus?.totalMessages ?? 0}</strong></div>
                    <div>Indexed Digests: <strong>{embeddingStatus?.embeddedSummaries ?? 0} / {embeddingStatus?.totalSummaries ?? 0}</strong></div>
                    <div>Indexed Obsidian Notes: <strong>{embeddingStatus?.embeddedObsidianNotes ?? 0} / {embeddingStatus?.totalObsidianNotes ?? 0}</strong></div>
                  </div>
                  <button
                    type="button"
                    onClick={handleBackfillEmbeddings}
                    disabled={isIndexing}
                    className="btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', padding: '7px 12px', cursor: 'pointer' }}
                    title="Generate vector embeddings for all past conversations and summaries using your local model"
                  >
                    <Sparkles size={13} color="var(--accent-primary)" />
                    <span>{isIndexing ? 'Indexing...' : 'Index Archive Embeddings'}</span>
                  </button>
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Enables dense semantic search + FTS5 keyword matching via Reciprocal Rank Fusion (RRF). 100% private and local.
                </span>
              </div>

              {/* Data Portability & Backup */}
              <div className="form-group" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '14px' }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Database size={15} color="var(--accent-primary)" />
                  <span>Database Backup &amp; Data Portability</span>
                </label>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
                  <a
                    href="/api/export/json"
                    download
                    className="btn-secondary"
                    style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', padding: '7px 12px' }}
                    title="Download full JSON snapshot of conversations, messages, and topics"
                  >
                    <Download size={13} />
                    <span>Download JSON Backup</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setIsRestoreOpen(true)}
                    className="btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', padding: '7px 12px', cursor: 'pointer' }}
                    title="Restore a JSON backup into this instance"
                  >
                    <Upload size={13} />
                    <span>Restore JSON Backup</span>
                  </button>
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Export or restore entire conversational history across instances with full SQLite FTS5 re-indexing.
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button 
            className="btn-primary" 
            onClick={handleSave}
            disabled={isSaving}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            {savedSuccess ? (
              <>
                <Check size={14} />
                <span>Saved!</span>
              </>
            ) : (
              <span>Save Changes</span>
            )}
          </button>
        </div>
      </div>

      {/* Restore JSON Backup Modal */}
      <RestoreModal
        isOpen={isRestoreOpen}
        onClose={() => setIsRestoreOpen(false)}
        onRestored={async (res) => {
          await onRestoreComplete?.(res);
          onSaved?.();
        }}
      />
    </div>
  );
}
