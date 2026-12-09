const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { db, DATA_DIR, EMAIL_ATTACHMENTS_DIR } = require('./db');
const folderService = require('./folderService');
const embeddingService = require('./embeddingService');
const hybridSearch = require('./hybridSearch');

const MAX_BODY_CHARS = 150000;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const MAX_QUERY_CONTEXT_CHARS = 24000;
const SYNC_BATCH_SIZE = 100;

class EmailService {
  getFallbackKey() {
    const seed = `${os.hostname()}|${os.userInfo().username}|${DATA_DIR}|personalaiarchive-email`;
    return crypto.createHash('sha256').update(seed).digest();
  }

  encryptSecret(plainText) {
    if (!plainText) return '';
    try {
      const electron = require('electron');
      if (electron?.safeStorage?.isEncryptionAvailable?.()) {
        return `safe:${electron.safeStorage.encryptString(plainText).toString('base64')}`;
      }
    } catch (_) {}

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.getFallbackKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `aes:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decryptSecret(stored) {
    if (!stored) return '';
    if (stored.startsWith('safe:')) {
      try {
        const electron = require('electron');
        const buf = Buffer.from(stored.slice(5), 'base64');
        return electron.safeStorage.decryptString(buf);
      } catch (err) {
        throw new Error(`Unable to decrypt keychain credential: ${err.message}`);
      }
    }
    if (stored.startsWith('aes:')) {
      const parts = stored.slice(4).split(':');
      if (parts.length !== 3) throw new Error('Invalid encrypted credential format');
      const iv = Buffer.from(parts[0], 'base64');
      const tag = Buffer.from(parts[1], 'base64');
      const data = Buffer.from(parts[2], 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.getFallbackKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    }
    return stored;
  }

  sanitizeAccountRow(row) {
    if (!row) return null;
    const { password_enc, ...safe } = row;
    return {
      ...safe,
      use_tls: Boolean(safe.use_tls),
      hasPassword: Boolean(password_enc)
    };
  }

  listAccounts() {
    return db.prepare(`
      SELECT * FROM email_accounts
      ORDER BY created_at ASC, name ASC
    `).all().map((r) => this.sanitizeAccountRow(r));
  }

  getAccount(accountId) {
    const row = db.prepare('SELECT * FROM email_accounts WHERE id = ?').get(accountId);
    return this.sanitizeAccountRow(row);
  }

  getAccountWithSecret(accountId) {
    const row = db.prepare('SELECT * FROM email_accounts WHERE id = ?').get(accountId);
    if (!row) return null;
    return {
      ...row,
      password: this.decryptSecret(row.password_enc)
    };
  }

  normalizePassword(providerType, password) {
    const raw = String(password || '');
    return providerType === 'gmail' ? raw.replace(/\s+/g, '') : raw.trim();
  }

  formatImapError(err, providerType) {
    const detail = err?.responseText || err?.response || err?.message || 'IMAP connection failed';
    if (/AUTHENTICATIONFAILED|Invalid credentials/i.test(detail)) {
      if (providerType === 'gmail') {
        return 'Gmail rejected the credentials. Use a 16-character Google App Password (2-Step Verification required) and ensure IMAP is enabled in Gmail Settings.';
      }
      return `Authentication failed: ${detail}`;
    }
    return detail;
  }

  addAccount({
    name,
    providerType = 'roundcube',
    email,
    imapHost,
    imapPort = 993,
    useTls = true,
    password,
    syncDays = 90,
    mailboxScope = 'INBOX'
  } = {}) {
    const cleanEmail = (email || '').trim();
    if (!cleanEmail) throw new Error('Email address is required');
    if (!password || !String(password).trim()) throw new Error('Password or App Password is required');

    const resolvedType = providerType === 'gmail' ? 'gmail' : 'roundcube';
    const resolvedHost = resolvedType === 'gmail'
      ? 'imap.gmail.com'
      : (imapHost || '').trim();
    if (!resolvedHost) throw new Error('IMAP host is required for Roundcube / IMAP accounts');

    const id = uuidv4();
    const cleanName = (name && name.trim()) || (resolvedType === 'gmail' ? `Gmail (${cleanEmail})` : `Webmail (${cleanEmail})`);
    const portNum = parseInt(imapPort, 10) || 993;
    const tlsFlag = useTls ? 1 : 0;
    const daysNum = syncDays === 0 || syncDays === '0' ? 0 : (parseInt(syncDays, 10) || 90);
    const scope = ['INBOX', 'INBOX_SENT', 'ALL'].includes(mailboxScope) ? mailboxScope : 'INBOX';
    const passwordEnc = this.encryptSecret(this.normalizePassword(resolvedType, password));
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO email_accounts (
        id, name, provider_type, email, imap_host, imap_port, use_tls,
        password_enc, sync_days, mailbox_scope, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, cleanName, resolvedType, cleanEmail, resolvedHost, portNum, tlsFlag, passwordEnc, daysNum, scope, now, now);

    return this.getAccount(id);
  }

  updateAccount(accountId, {
    name,
    providerType,
    email,
    imapHost,
    imapPort,
    useTls,
    password,
    syncDays,
    mailboxScope
  } = {}) {
    const existing = db.prepare('SELECT * FROM email_accounts WHERE id = ?').get(accountId);
    if (!existing) throw new Error('Email account not found');

    const nextType = providerType !== undefined ? (providerType === 'gmail' ? 'gmail' : 'roundcube') : existing.provider_type;
    const nextEmail = email !== undefined ? (email || '').trim() : existing.email;
    const nextHost = nextType === 'gmail'
      ? 'imap.gmail.com'
      : (imapHost !== undefined ? (imapHost || '').trim() : existing.imap_host);
    const nextPort = imapPort !== undefined ? (parseInt(imapPort, 10) || 993) : existing.imap_port;
    const nextTls = useTls !== undefined ? (useTls ? 1 : 0) : existing.use_tls;
    const nextDays = syncDays !== undefined
      ? (syncDays === 0 || syncDays === '0' ? 0 : (parseInt(syncDays, 10) || 90))
      : existing.sync_days;
    const nextScope = mailboxScope !== undefined && ['INBOX', 'INBOX_SENT', 'ALL'].includes(mailboxScope)
      ? mailboxScope
      : existing.mailbox_scope;
    const nextName = name !== undefined ? ((name || '').trim() || existing.name) : existing.name;
    const nextPassEnc = password && String(password).trim()
      ? this.encryptSecret(this.normalizePassword(nextType, password))
      : existing.password_enc;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE email_accounts
      SET name = ?, provider_type = ?, email = ?, imap_host = ?, imap_port = ?, use_tls = ?,
          password_enc = ?, sync_days = ?, mailbox_scope = ?, updated_at = ?
      WHERE id = ?
    `).run(nextName, nextType, nextEmail, nextHost, nextPort, nextTls, nextPassEnc, nextDays, nextScope, now, accountId);

    return this.getAccount(accountId);
  }

  removeAccount(accountId) {
    const existing = this.getAccount(accountId);
    if (!existing) throw new Error('Email account not found');
    db.transaction(() => {
      db.prepare('DELETE FROM email_messages_fts WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM email_accounts WHERE id = ?').run(accountId);
    })();
    const accAttDir = path.join(EMAIL_ATTACHMENTS_DIR, accountId);
    if (fs.existsSync(accAttDir)) {
      fs.rmSync(accAttDir, { recursive: true, force: true });
    }
    return { success: true, id: accountId };
  }

  createImapClient({ email, imapHost, imapPort = 993, useTls = true, password }) {
    return new ImapFlow({
      host: imapHost,
      port: Number(imapPort) || 993,
      secure: Boolean(useTls),
      auth: {
        user: email,
        pass: password
      },
      logger: false,
      connectionTimeout: 15000,
      greetingTimeout: 15000
    });
  }

  async testConnection({ accountId, providerType = 'roundcube', email, imapHost, imapPort = 993, useTls = true, password } = {}) {
    let creds;
    let effectiveType = providerType;
    if (accountId && (!password || !String(password).trim())) {
      const acc = this.getAccountWithSecret(accountId);
      if (!acc) throw new Error('Email account not found');
      effectiveType = acc.provider_type;
      creds = {
        email: email || acc.email,
        imapHost: effectiveType === 'gmail' ? 'imap.gmail.com' : (imapHost || acc.imap_host),
        imapPort: imapPort || acc.imap_port,
        useTls: useTls !== undefined ? useTls : Boolean(acc.use_tls),
        password: this.normalizePassword(effectiveType, acc.password)
      };
    } else {
      const resolvedHost = providerType === 'gmail' ? 'imap.gmail.com' : (imapHost || '').trim();
      if (!email || !resolvedHost || !password) {
        throw new Error('Email, IMAP host, and password are required to test connection');
      }
      creds = {
        email: email.trim(),
        imapHost: resolvedHost,
        imapPort,
        useTls,
        password: this.normalizePassword(providerType, password)
      };
    }

    const client = this.createImapClient(creds);
    try {
      await client.connect();
      const boxes = await client.list();
      return {
        ok: true,
        mailboxes: boxes.map((b) => ({ path: b.path, name: b.name, specialUse: b.specialUse || null }))
      };
    } catch (err) {
      throw new Error(this.formatImapError(err, effectiveType));
    } finally {
      await client.logout().catch(() => {});
    }
  }

  resolveTargetMailboxes(allBoxes, mailboxScope) {
    const selectable = (allBoxes || []).filter((b) => !(b.flags && b.flags.has('\\Noselect')));
    const inbox = selectable.find((b) => b.path.toUpperCase() === 'INBOX' || b.specialUse === '\\Inbox');

    if (mailboxScope === 'INBOX') {
      return inbox ? [inbox.path] : ['INBOX'];
    }

    if (mailboxScope === 'INBOX_SENT') {
      const sent = selectable.find((b) => b.specialUse === '\\Sent' || /^sent$/i.test(b.name) || /sent/i.test(b.path));
      const paths = [inbox ? inbox.path : 'INBOX'];
      if (sent && !paths.includes(sent.path)) paths.push(sent.path);
      return paths;
    }

    // 'ALL': exclude Trash, Junk/Spam, Drafts
    const excludedSpecial = new Set(['\\Trash', '\\Junk', '\\Drafts']);
    const filtered = selectable
      .filter((b) => !excludedSpecial.has(b.specialUse) && !/^(trash|junk|spam|deleted|drafts)$/i.test(b.name))
      .map((b) => b.path);
    return filtered.length > 0 ? filtered : ['INBOX'];
  }

  htmlToReadableText(html) {
    if (!html) return '';
    const withMdLinks = String(html).replace(
      /<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, href, inner) => {
        const label = folderService.htmlToPlainText(inner).replace(/\s+/g, ' ').trim();
        if (!label || label === href) return href;
        return `[${label}](${href})`;
      }
    );
    return folderService.htmlToPlainText(withMdLinks);
  }

  sanitizeFileName(name) {
    const base = path.basename(String(name || 'attachment')).replace(/[/\\?%*:|"<>]/g, '_').trim();
    return base || 'attachment';
  }

  async syncAccount(accountId, { syncDays, mailboxScope, onProgress, abortSignal } = {}) {
    const acc = this.getAccountWithSecret(accountId);
    if (!acc) throw new Error('Email account not found');

    const effectiveDays = syncDays !== undefined
      ? (syncDays === 0 || syncDays === '0' ? 0 : (parseInt(syncDays, 10) || 90))
      : (acc.sync_days ?? 90);
    const effectiveScope = mailboxScope && ['INBOX', 'INBOX_SENT', 'ALL'].includes(mailboxScope)
      ? mailboxScope
      : (acc.mailbox_scope || 'INBOX');

    // Persist updated scope preferences if changed
    if (effectiveDays !== acc.sync_days || effectiveScope !== acc.mailbox_scope) {
      db.prepare('UPDATE email_accounts SET sync_days = ?, mailbox_scope = ?, updated_at = ? WHERE id = ?')
        .run(effectiveDays, effectiveScope, new Date().toISOString(), accountId);
    }

    const client = this.createImapClient({
      email: acc.email,
      imapHost: acc.imap_host,
      imapPort: acc.imap_port,
      useTls: Boolean(acc.use_tls),
      password: this.normalizePassword(acc.provider_type, acc.password)
    });

    let fetchedCount = 0;
    let attachmentsSaved = 0;
    let aborted = false;

    try {
      await client.connect();
      const allBoxes = await client.list();
      const targetMailboxes = this.resolveTargetMailboxes(allBoxes, effectiveScope);
      const sinceDate = effectiveDays > 0
        ? new Date(Date.now() - effectiveDays * 24 * 60 * 60 * 1000)
        : null;

      for (let mbIdx = 0; mbIdx < targetMailboxes.length; mbIdx++) {
        if (abortSignal?.aborted) {
          aborted = true;
          break;
        }
        const mbPath = targetMailboxes[mbIdx];
        let lock;
        try {
          lock = await client.getMailboxLock(mbPath, { readOnly: true });
          const searchCriteria = sinceDate ? { since: sinceDate } : { all: true };
          const allUids = await client.search(searchCriteria, { uid: true });
          if (!allUids || allUids.length === 0) continue;

          const existingRows = db.prepare('SELECT uid FROM email_messages WHERE account_id = ? AND mailbox = ?').all(accountId, mbPath);
          const existingUidSet = new Set(existingRows.map((r) => r.uid));

          // Process newest unsynced emails first in resumable batches of SYNC_BATCH_SIZE
          const newUids = allUids
            .filter((uid) => !existingUidSet.has(uid))
            .reverse();

          if (newUids.length === 0) continue;

          onProgress?.({
            phase: 'mailbox_start',
            mailbox: mbPath,
            mailboxIndex: mbIdx + 1,
            totalMailboxes: targetMailboxes.length,
            processedInMailbox: 0,
            totalInMailbox: newUids.length,
            fetchedCount,
            attachmentsSaved
          });

          let processedInMailbox = 0;
          for (let offset = 0; offset < newUids.length; offset += SYNC_BATCH_SIZE) {
            if (abortSignal?.aborted) {
              aborted = true;
              break;
            }
            const batchUids = newUids.slice(offset, offset + SYNC_BATCH_SIZE);

            for await (const msg of client.fetch(batchUids, { uid: true, source: true }, { uid: true })) {
              if (abortSignal?.aborted) {
                aborted = true;
                break;
              }
              try {
                const parsed = await simpleParser(msg.source);
                const msgId = uuidv4();
                const subject = (parsed.subject || '(No Subject)').trim();
                const fromAddr = parsed.from?.text || '';
                const toAddr = parsed.to?.text || '';
                const dateIso = parsed.date ? new Date(parsed.date).toISOString() : new Date().toISOString();

                let bodyText = (parsed.text || '').trim();
                if (!bodyText && parsed.html) {
                  bodyText = this.htmlToReadableText(parsed.html);
                }
                bodyText = bodyText.slice(0, MAX_BODY_CHARS);

                const attachmentsMeta = [];
                const attachmentTextParts = [];

                if (Array.isArray(parsed.attachments) && parsed.attachments.length > 0) {
                  const msgAttDir = path.join(EMAIL_ATTACHMENTS_DIR, accountId, msgId);
                  for (const att of parsed.attachments) {
                    if (!att || !att.content) continue;
                    const safeName = this.sanitizeFileName(att.filename || `attachment-${attachmentsMeta.length + 1}`);
                    const sizeBytes = att.size || att.content.length || 0;
                    if (sizeBytes > MAX_ATTACHMENT_BYTES) {
                      attachmentsMeta.push({
                        fileName: safeName,
                        contentType: att.contentType || 'application/octet-stream',
                        sizeBytes,
                        downloaded: false,
                        reason: 'Exceeds 25 MB limit'
                      });
                      continue;
                    }

                    fs.mkdirSync(msgAttDir, { recursive: true });
                    const destPath = path.join(msgAttDir, safeName);
                    fs.writeFileSync(destPath, att.content);
                    attachmentsSaved++;

                    const ext = path.extname(safeName).toLowerCase();
                    let extracted = '';
                    if (folderService.isSupportedExtension(ext)) {
                      try {
                        extracted = await folderService.extractText(destPath, ext);
                        if (extracted && extracted.trim()) {
                          attachmentTextParts.push(`[Attachment: ${safeName}]\n${extracted.trim().slice(0, 50000)}`);
                        }
                      } catch (_) {}
                    }

                    attachmentsMeta.push({
                      fileName: safeName,
                      contentType: att.contentType || 'application/octet-stream',
                      sizeBytes,
                      downloaded: true,
                      hasExtractedText: Boolean(extracted && extracted.trim())
                    });
                  }
                }

                const attachmentText = attachmentTextParts.join('\n\n').slice(0, MAX_BODY_CHARS);
                const attachmentsJson = JSON.stringify(attachmentsMeta);
                const now = new Date().toISOString();

                db.transaction(() => {
                  db.prepare(`
                    INSERT OR IGNORE INTO email_messages (
                      id, account_id, mailbox, uid, message_id, subject, from_addr, to_addr,
                      date_iso, body_text, attachments_json, attachment_text, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  `).run(
                    msgId, accountId, mbPath, msg.uid, parsed.messageId || null,
                    subject, fromAddr, toAddr, dateIso, bodyText, attachmentsJson, attachmentText, now
                  );

                  db.prepare(`
                    INSERT INTO email_messages_fts (msg_id, account_id, subject, from_addr, to_addr, body_text, attachment_text)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                  `).run(msgId, accountId, subject, fromAddr, toAddr, bodyText, attachmentText);
                })();

                const embedInput = `${subject}\nFrom: ${fromAddr}\n${bodyText.slice(0, 2500)}${attachmentText ? `\n${attachmentText.slice(0, 1000)}` : ''}`;
                embeddingService.queueEmailMessage(msgId, accountId, embedInput);

                fetchedCount++;
                processedInMailbox++;
                if (fetchedCount % 10 === 0 || processedInMailbox === newUids.length) {
                  onProgress?.({
                    phase: 'fetching',
                    mailbox: mbPath,
                    mailboxIndex: mbIdx + 1,
                    totalMailboxes: targetMailboxes.length,
                    processedInMailbox,
                    totalInMailbox: newUids.length,
                    fetchedCount,
                    attachmentsSaved
                  });
                }
              } catch (parseErr) {
                processedInMailbox++;
                console.warn(`[EmailService] Failed parsing UID ${msg.uid} in ${mbPath}:`, parseErr.message);
              }
            }

            // Update account count after each batch so progress persists even if stopped
            const runningCount = db.prepare('SELECT COUNT(*) AS cnt FROM email_messages WHERE account_id = ? AND is_deleted = 0').get(accountId)?.cnt || 0;
            db.prepare('UPDATE email_accounts SET message_count = ?, last_synced_at = ?, updated_at = ? WHERE id = ?')
              .run(runningCount, new Date().toISOString(), new Date().toISOString(), accountId);
          }
        } catch (mbErr) {
          console.warn(`[EmailService] Error syncing mailbox ${mbPath}:`, mbErr.message);
        } finally {
          if (lock) lock.release();
        }
      }
    } catch (err) {
      throw new Error(this.formatImapError(err, acc.provider_type));
    } finally {
      await client.logout().catch(() => {});
    }

    const totalCount = db.prepare('SELECT COUNT(*) AS cnt FROM email_messages WHERE account_id = ? AND is_deleted = 0').get(accountId)?.cnt || 0;
    const now = new Date().toISOString();
    db.prepare('UPDATE email_accounts SET message_count = ?, last_synced_at = ?, updated_at = ? WHERE id = ?')
      .run(totalCount, now, now, accountId);

    return {
      account: this.getAccount(accountId),
      fetchedCount,
      attachmentsSaved,
      totalCount,
      aborted
    };
  }

  listMailboxes(accountId) {
    return db.prepare(`
      SELECT mailbox, COUNT(*) AS count
      FROM email_messages
      WHERE account_id = ? AND is_deleted = 0
      GROUP BY mailbox
      ORDER BY mailbox ASC
    `).all(accountId);
  }

  listMessages(accountId, { mailbox = '', search = '', limit = 200 } = {}) {
    const cleanSearch = (search || '').trim();
    const cleanMailbox = (mailbox || '').trim();

    let sql = `
      SELECT id, account_id, mailbox, uid, subject, from_addr, to_addr, date_iso,
             attachments_json, summary_md, summary_provider, summary_model, summary_updated_at
      FROM email_messages
      WHERE account_id = ? AND is_deleted = 0
    `;
    const params = [accountId];

    if (cleanMailbox) {
      sql += ' AND mailbox = ?';
      params.push(cleanMailbox);
    }

    if (cleanSearch) {
      const like = `%${cleanSearch}%`;
      sql += ' AND (subject LIKE ? OR from_addr LIKE ? OR body_text LIKE ? OR attachment_text LIKE ?)';
      params.push(like, like, like, like);
    }

    sql += ' ORDER BY date_iso DESC LIMIT ?';
    params.push(limit);

    return db.prepare(sql).all(...params).map((r) => ({
      ...r,
      attachments: this.parseAttachmentsJson(r.attachments_json)
    }));
  }

  parseAttachmentsJson(jsonStr) {
    if (!jsonStr) return [];
    try {
      const parsed = JSON.parse(jsonStr);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  getMessage(msgId) {
    const row = db.prepare('SELECT * FROM email_messages WHERE id = ? AND is_deleted = 0').get(msgId);
    if (!row) return null;
    return {
      ...row,
      attachments: this.parseAttachmentsJson(row.attachments_json)
    };
  }

  deleteMessage(msgId) {
    const existing = db.prepare('SELECT id, account_id FROM email_messages WHERE id = ? AND is_deleted = 0').get(msgId);
    if (!existing) throw new Error('Email message not found');

    db.transaction(() => {
      db.prepare(`
        UPDATE email_messages
        SET is_deleted = 1, body_text = '', attachment_text = '', attachments_json = '[]', summary_md = NULL
        WHERE id = ?
      `).run(msgId);
      db.prepare('DELETE FROM email_messages_fts WHERE msg_id = ?').run(msgId);
      db.prepare('DELETE FROM email_embeddings WHERE msg_id = ?').run(msgId);
    })();

    const msgAttDir = path.join(EMAIL_ATTACHMENTS_DIR, existing.account_id, existing.id);
    if (fs.existsSync(msgAttDir)) {
      fs.rmSync(msgAttDir, { recursive: true, force: true });
    }

    const totalCount = db.prepare('SELECT COUNT(*) AS cnt FROM email_messages WHERE account_id = ? AND is_deleted = 0').get(existing.account_id)?.cnt || 0;
    db.prepare('UPDATE email_accounts SET message_count = ?, updated_at = ? WHERE id = ?')
      .run(totalCount, new Date().toISOString(), existing.account_id);

    return { success: true, id: msgId, accountId: existing.account_id, totalCount };
  }

  getAttachmentFilePath(msgId, fileName) {
    const msg = db.prepare('SELECT id, account_id FROM email_messages WHERE id = ?').get(msgId);
    if (!msg) throw new Error('Email message not found');
    const safeName = this.sanitizeFileName(fileName);
    const rootDir = path.resolve(EMAIL_ATTACHMENTS_DIR);
    const fullPath = path.resolve(path.join(EMAIL_ATTACHMENTS_DIR, msg.account_id, msg.id, safeName));
    if (!fullPath.startsWith(rootDir + path.sep)) {
      throw new Error('Invalid attachment path');
    }
    if (!fs.existsSync(fullPath)) {
      throw new Error('Attachment file not found on disk');
    }
    return { fullPath, fileName: safeName };
  }

  searchMessages(accountId, query, limit = 50) {
    const clean = (query || '').trim();
    if (!clean) return [];

    const terms = clean
      .replace(/["'*()]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 1);

    if (terms.length > 0) {
      const ftsExpr = terms.map((w) => `"${w}"*`).join(' AND ');
      try {
        const rows = db.prepare(`
          SELECT m.id, m.account_id, m.mailbox, m.subject, m.from_addr, m.to_addr, m.date_iso, m.attachments_json,
                 snippet(email_messages_fts, 5, '<mark>', '</mark>', '...', 28) AS snippet,
                 bm25(email_messages_fts) AS rank
          FROM email_messages_fts
          JOIN email_messages m ON m.id = email_messages_fts.msg_id
          WHERE email_messages_fts.account_id = ? AND email_messages_fts MATCH ? AND m.is_deleted = 0
          ORDER BY rank ASC
          LIMIT ?
        `).all(accountId, ftsExpr, limit);
        if (rows.length > 0) {
          return rows.map((r) => ({ ...r, attachments: this.parseAttachmentsJson(r.attachments_json) }));
        }
      } catch (_) {}
    }

    const like = `%${clean}%`;
    const rows = db.prepare(`
      SELECT id, account_id, mailbox, subject, from_addr, to_addr, date_iso, attachments_json, body_text, attachment_text
      FROM email_messages
      WHERE account_id = ? AND is_deleted = 0 AND (subject LIKE ? OR from_addr LIKE ? OR body_text LIKE ? OR attachment_text LIKE ?)
      ORDER BY date_iso DESC
      LIMIT ?
    `).all(accountId, like, like, like, like, limit);

    const lowerClean = clean.toLowerCase();
    return rows.map((r) => {
      const combined = `${r.body_text || ''}\n${r.attachment_text || ''}`;
      const idx = combined.toLowerCase().indexOf(lowerClean);
      let snippet = '';
      if (idx >= 0) {
        const start = Math.max(0, idx - 80);
        const end = Math.min(combined.length, idx + clean.length + 120);
        snippet = `${start > 0 ? '...' : ''}${combined.slice(start, end)}${end < combined.length ? '...' : ''}`;
      } else {
        snippet = combined.slice(0, 180) + (combined.length > 180 ? '...' : '');
      }
      return {
        id: r.id,
        account_id: r.account_id,
        mailbox: r.mailbox,
        subject: r.subject,
        from_addr: r.from_addr,
        to_addr: r.to_addr,
        date_iso: r.date_iso,
        attachments: this.parseAttachmentsJson(r.attachments_json),
        snippet
      };
    });
  }

  listQueries(accountId, limit = 50) {
    return db.prepare(`
      SELECT * FROM email_queries
      WHERE account_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(accountId, limit).map((q) => {
      let citations = [];
      if (q.citations_json) {
        try { citations = JSON.parse(q.citations_json); } catch (_) {}
      }
      return { ...q, citations };
    });
  }

  async summarizeMessage(msgId, { provider = 'ollama' } = {}) {
    const msg = this.getMessage(msgId);
    if (!msg) throw new Error('Email message not found');

    const fullContent = [
      `Subject: ${msg.subject}`,
      `From: ${msg.from_addr}`,
      `To: ${msg.to_addr}`,
      `Date: ${msg.date_iso}`,
      '',
      msg.body_text || '',
      msg.attachment_text ? `\nAttachments Text:\n${msg.attachment_text}` : ''
    ].join('\n').slice(0, 18000);

    const systemPrompt = 'You are a private local email analyst. Summarize the provided email (and any extracted attachments) clearly in Markdown with key points, decisions, and action items. Only use facts present in the email.';
    const result = await folderService.runLocalInference({
      provider,
      systemPrompt,
      userPrompt: `Email Content:\n"""\n${fullContent}\n"""`
    });

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE email_messages
      SET summary_md = ?, summary_provider = ?, summary_model = ?, summary_updated_at = ?
      WHERE id = ?
    `).run(result.text, result.provider, result.model, now, msgId);

    return {
      message: this.getMessage(msgId),
      latencyMs: result.latencyMs
    };
  }

  getEmbeddingStats(accountId) {
    const totalMessages = db.prepare('SELECT COUNT(*) AS cnt FROM email_messages WHERE account_id = ? AND is_deleted = 0').get(accountId)?.cnt || 0;
    const embeddedMessages = db.prepare(`
      SELECT COUNT(*) AS cnt
      FROM email_embeddings e
      JOIN email_messages m ON m.id = e.msg_id
      WHERE e.account_id = ? AND m.is_deleted = 0
    `).get(accountId)?.cnt || 0;
    return { totalMessages, embeddedMessages };
  }

  async backfillAccountEmbeddings(accountId, { onProgress, abortSignal } = {}) {
    const { enabled, model } = embeddingService.getEmbeddingConfig();
    if (!enabled) {
      throw new Error('Local vector embeddings are disabled in Settings.');
    }
    const missing = db.prepare(`
      SELECT m.id, m.subject, m.from_addr, m.body_text, m.attachment_text
      FROM email_messages m
      LEFT JOIN email_embeddings e ON e.msg_id = m.id
      WHERE m.account_id = ? AND m.is_deleted = 0 AND e.msg_id IS NULL
      ORDER BY m.date_iso DESC
    `).all(accountId);

    let embeddedCount = 0;
    for (let i = 0; i < missing.length; i++) {
      if (abortSignal?.aborted) break;
      const m = missing[i];
      const text = `${m.subject || ''}\nFrom: ${m.from_addr || ''}\n${(m.body_text || '').slice(0, 2500)}${m.attachment_text ? `\n${m.attachment_text.slice(0, 1000)}` : ''}`;
      try {
        const vec = await embeddingService.getVector(text);
        if (vec) {
          const buffer = embeddingService.float32ToBuffer(vec);
          db.prepare(`
            INSERT INTO email_embeddings (msg_id, account_id, embedding, model)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(msg_id) DO UPDATE SET embedding = excluded.embedding, model = excluded.model
          `).run(m.id, accountId, buffer, model);
          embeddedCount++;
        }
      } catch (_) {}
      if ((i + 1) % 10 === 0 || i + 1 === missing.length) {
        onProgress?.({ processed: i + 1, total: missing.length, embeddedCount });
      }
    }
    return { processed: missing.length, embeddedCount, ...this.getEmbeddingStats(accountId) };
  }

  async hybridSearchMessages(accountId, query, { mailbox = null, limit = 30 } = {}) {
    const clean = (query || '').trim();
    if (!clean) return [];

    const keywords = clean
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    // 1. FTS5 keyword search
    const ftsHits = [];
    const ftsQuery = folderService.buildFtsQuery(clean);
    if (ftsQuery) {
      try {
        const rows = db.prepare(`
          SELECT m.*, bm25(email_messages_fts) AS fts_rank
          FROM email_messages_fts
          JOIN email_messages m ON m.id = email_messages_fts.msg_id
          WHERE email_messages_fts.account_id = ? AND email_messages_fts MATCH ? AND m.is_deleted = 0
          ORDER BY fts_rank ASC
          LIMIT 50
        `).all(accountId, ftsQuery);
        for (const r of rows) {
          if (!mailbox || r.mailbox === mailbox) ftsHits.push(r);
        }
      } catch (_) {}
    }

    // 2. Vector cosine similarity search across binary Float32Array BLOBs
    const vectorHits = [];
    try {
      const queryVec = await embeddingService.getVector(clean);
      if (queryVec) {
        const stored = db.prepare(`
          SELECT e.msg_id, e.embedding, m.*
          FROM email_embeddings e
          JOIN email_messages m ON m.id = e.msg_id
          WHERE e.account_id = ? AND m.is_deleted = 0
        `).all(accountId);

        const scored = [];
        for (const row of stored) {
          if (mailbox && row.mailbox !== mailbox) continue;
          const vec = embeddingService.bufferToFloat32(row.embedding);
          if (!vec) continue;
          const sim = embeddingService.cosineSimilarity(queryVec, vec);
          if (sim > 0.20) {
            scored.push({ ...row, similarity: sim });
          }
        }
        scored.sort((a, b) => b.similarity - a.similarity);
        vectorHits.push(...scored.slice(0, 50));
      }
    } catch (_) {}

    // 3. Reciprocal Rank Fusion (RRF, k = 60)
    const k = 60;
    const scoreMap = new Map();
    const itemMap = new Map();

    ftsHits.forEach((item, idx) => {
      const id = item.id || item.msg_id;
      itemMap.set(id, item);
      scoreMap.set(id, (scoreMap.get(id) || 0) + 1 / (k + idx + 1));
    });
    vectorHits.forEach((item, idx) => {
      const id = item.id || item.msg_id;
      if (!itemMap.has(id)) itemMap.set(id, item);
      scoreMap.set(id, (scoreMap.get(id) || 0) + 1 / (k + idx + 1));
    });

    const fused = Array.from(scoreMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([id, rrfScore]) => {
        const item = itemMap.get(id);
        const combinedText = `${item.body_text || ''}${item.attachment_text ? `\n[Attachments]\n${item.attachment_text}` : ''}`;
        const centeredSnippet = hybridSearch.extractCenteredSnippet(combinedText, keywords, 750);
        return { ...item, rrfScore, centeredSnippet };
      });

    return fused;
  }

  async queryAccount(accountId, { question, mailbox = null, scopeMsgId = null, provider = 'ollama', deepScan = false } = {}) {
    const account = this.getAccount(accountId);
    if (!account) throw new Error('Email account not found');
    const cleanQuestion = (question || '').trim();
    if (!cleanQuestion) throw new Error('Question cannot be empty');

    let matched = [];
    if (scopeMsgId) {
      const single = this.getMessage(scopeMsgId);
      if (single && single.account_id === accountId) {
        const combinedText = `${single.body_text || ''}${single.attachment_text ? `\n[Attachments]\n${single.attachment_text}` : ''}`;
        matched = [{ ...single, centeredSnippet: combinedText.slice(0, 12000) }];
      }
    } else {
      matched = await this.hybridSearchMessages(accountId, cleanQuestion, {
        mailbox,
        limit: deepScan ? 75 : 30
      });

      if (matched.length === 0) {
        let sql = 'SELECT * FROM email_messages WHERE account_id = ? AND is_deleted = 0';
        const params = [accountId];
        if (mailbox) {
          sql += ' AND mailbox = ?';
          params.push(mailbox);
        }
        sql += ' ORDER BY date_iso DESC LIMIT 20';
        matched = db.prepare(sql).all(...params).map((m) => ({
          ...m,
          centeredSnippet: `${m.body_text || ''}${m.attachment_text ? `\n[Attachments]\n${m.attachment_text}` : ''}`.slice(0, 800)
        }));
      }
    }

    if (matched.length === 0) {
      throw new Error('No synced emails found in this account/scope. Try syncing first.');
    }

    const citations = matched.slice(0, 20).map((m) => ({
      id: m.id,
      subject: m.subject,
      from_addr: m.from_addr,
      date_iso: m.date_iso
    }));

    let result;
    const systemPrompt = 'You are a private local email research assistant. Answer the user query using ONLY the provided email excerpts and attachment contents. Cite email subjects/senders/dates when referencing facts. If the answer is not in the provided emails, state that clearly.';

    if (deepScan && matched.length > 18 && !scopeMsgId) {
      // Map-reduce batches of 15 emails for exhaustive aggregation queries
      const batchSize = 15;
      const partials = [];
      let totalLatency = 0;
      let lastProvider = provider;
      let lastModel = '';

      for (let i = 0; i < matched.length; i += batchSize) {
        const slice = matched.slice(i, i + batchSize);
        const blocks = slice.map((m) =>
          `### Email: "${m.subject}" | From: ${m.from_addr} | Date: ${m.date_iso} | Mailbox: ${m.mailbox}\n${(m.centeredSnippet || m.body_text || '').slice(0, 900)}`
        );
        const batchRes = await folderService.runLocalInference({
          provider,
          systemPrompt: 'Extract every email in this batch that helps answer the user question. List exact subjects, senders, dates, and key facts/amounts concisely. If none match, reply "NONE".',
          userPrompt: `Question: ${cleanQuestion}\n\nEmails:\n${blocks.join('\n\n---\n\n')}`
        });
        totalLatency += batchRes.latencyMs || 0;
        lastProvider = batchRes.provider;
        lastModel = batchRes.model;
        if (batchRes.text && batchRes.text.trim().toUpperCase() !== 'NONE') {
          partials.push(batchRes.text.trim());
        }
      }

      if (partials.length === 0) {
        result = {
          text: 'No matching facts were found across the scanned emails.',
          provider: lastProvider,
          model: lastModel,
          latencyMs: totalLatency
        };
      } else {
        const synthRes = await folderService.runLocalInference({
          provider,
          systemPrompt,
          userPrompt: `Combine and deduplicate these extracted findings into a clear, well-structured Markdown answer for: "${cleanQuestion}"\n\nFindings:\n${partials.join('\n\n---\n\n')}`
        });
        result = {
          text: synthRes.text,
          provider: synthRes.provider,
          model: synthRes.model,
          latencyMs: totalLatency + (synthRes.latencyMs || 0)
        };
      }
    } else {
      let totalChars = 0;
      const contextBlocks = [];
      for (const m of matched) {
        if (totalChars >= MAX_QUERY_CONTEXT_CHARS) break;
        const snippet = (m.centeredSnippet || m.body_text || '').slice(0, scopeMsgId ? 12000 : 800);
        if (!snippet.trim()) continue;
        contextBlocks.push(
          `### Email: "${m.subject}" | From: ${m.from_addr} | Date: ${m.date_iso} | Mailbox: ${m.mailbox}\n${snippet}`
        );
        totalChars += snippet.length;
      }

      const userPrompt = `Email Account: ${account.name} (${account.email})\n${mailbox ? `Mailbox: ${mailbox}\n` : ''}\nUser Question: ${cleanQuestion}\n\nRelevant Emails:\n${contextBlocks.join('\n\n---\n\n')}`;
      result = await folderService.runLocalInference({ provider, systemPrompt, userPrompt });
    }

    const queryId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO email_queries (id, account_id, mailbox, scope_msg_id, question, answer_md, citations_json, provider, model, latency_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(queryId, accountId, mailbox || null, scopeMsgId || null, cleanQuestion, result.text, JSON.stringify(citations), result.provider, result.model, result.latencyMs, now);

    return {
      id: queryId,
      account_id: accountId,
      mailbox: mailbox || null,
      scope_msg_id: scopeMsgId || null,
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

module.exports = new EmailService();
