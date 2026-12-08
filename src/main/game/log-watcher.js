'use strict';

/**
 * Incremental Client.txt watcher.
 *
 * fs.watch is unreliable on Windows across file deletion/replacement, so the
 * watcher also polls the file size. Two things must never corrupt state:
 *   - truncation (size < offset): re-read from 0 and emit "reset";
 *   - a partial trailing line: held in `remainder` until the newline arrives.
 */

const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const PRIME_BYTES = 256 * 1024;

class ClientLogWatcher extends EventEmitter {
  constructor({ pollMs = 2000, primeBytes = PRIME_BYTES } = {}) {
    super();
    this.pollMs = pollMs;
    this.primeBytes = primeBytes;
    this.filePath = null;
    this.offset = null;
    this.remainder = '';
    this.watching = false;
    this.error = null;
    this.timer = null;
    this.dirWatcher = null;
    this.fileWatcher = null;
    this.debounce = null;
    this.busy = false;
    this.size = 0;
  }

  #statusKey() {
    return `${this.watching}|${this.error || ''}|${this.filePath || ''}`;
  }

  #emitStatus() {
    const key = this.#statusKey();
    if (key === this.lastStatusKey) return;
    this.lastStatusKey = key;
    this.emit('status', this.status());
  }

  status() {
    return {
      watching: this.watching,
      path: this.filePath,
      size: this.size,
      error: this.error
    };
  }

  start(filePath) {
    this.stop();
    this.filePath = filePath || null;
    this.offset = null;
    this.remainder = '';
    this.error = null;
    this.watching = false;
    this.lastStatusKey = null;

    if (!filePath) {
      this.#emitStatus();
      return;
    }

    this.#watchPath();
    this.timer = setInterval(() => {
      void this.#tick();
    }, this.pollMs);
    this.timer.unref?.();
    void this.#tick(true);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    if (this.fileWatcher) this.fileWatcher.close();
    if (this.dirWatcher) this.dirWatcher.close();
    this.timer = null;
    this.debounce = null;
    this.fileWatcher = null;
    this.dirWatcher = null;
    this.watching = false;
  }

  #watchPath() {
    if (!this.filePath) return;
    try {
      this.fileWatcher = fs.watch(this.filePath, () => this.#schedule());
      this.fileWatcher.on('error', () => this.#schedule());
    } catch {
      /* polling covers it */
    }
    try {
      this.dirWatcher = fs.watch(path.dirname(this.filePath), (_event, name) => {
        if (name && path.basename(this.filePath) === name) this.#schedule();
      });
    } catch {
      /* polling covers it */
    }
  }

  #schedule() {
    if (this.debounce) return;
    this.debounce = setTimeout(() => {
      this.debounce = null;
      void this.#tick();
    }, 120);
  }

  #read(start, length) {
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(this.filePath, 'r');
    try {
      fs.readSync(fd, buffer, 0, length, start);
    } finally {
      fs.closeSync(fd);
    }
    return buffer.toString('utf8');
  }

  #emitLines(text) {
    const combined = this.remainder + text;
    const parts = combined.split(/\r?\n/);
    this.remainder = parts.pop() || '';
    for (const line of parts) {
      if (line.trim()) this.emit('line', line);
    }
  }

  async #tick(prime = false) {
    if (this.busy || !this.filePath) return;
    this.busy = true;
    try {
      let stat;
      try {
        stat = fs.statSync(this.filePath);
      } catch (error) {
        this.watching = false;
        this.error = error.code === 'ENOENT' ? 'missing' : error.code === 'EACCES' ? 'denied' : 'unreadable';
        this.offset = null;
        this.#emitStatus();
        return;
      }

      this.size = stat.size;
      if (!stat.isFile()) {
        this.error = 'not-a-file';
        this.watching = false;
        this.#emitStatus();
        return;
      }

      this.error = null;

      if (this.offset === null) {
        const start = Math.max(0, stat.size - this.primeBytes);
        let text = this.#read(start, stat.size - start);
        if (start > 0) text = text.slice(text.indexOf('\n') + 1);
        const lines = text.split(/\r?\n/).filter((line) => line.trim());
        this.remainder = '';
        this.offset = stat.size;
        this.watching = true;
        this.#emitStatus();
        this.emit('prime', lines);
        if (prime) return;
        return;
      }

      if (stat.size < this.offset) {
        // The player cleared or replaced the log. Progress is stored separately, so
        // re-read from the start and let the tracker advance on whatever remains.
        this.offset = 0;
        this.remainder = '';
        this.emit('reset', { reason: 'truncated' });
      }

      if (stat.size > this.offset) {
        const text = this.#read(this.offset, stat.size - this.offset);
        this.offset = stat.size;
        this.#emitLines(text);
      }

      this.watching = true;
      this.#emitStatus();
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { ClientLogWatcher };
