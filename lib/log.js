// Simple rotating diagnostics log (userData/ai-suhbat.log). Never throws.
const fs = require('fs');
const path = require('path');

let file = null;
let bytes = 0;            // tracked, so the size check is not a syscall per line
const MAX_BYTES = 2 * 1024 * 1024;

function init(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'ai-suhbat.log');
    try { bytes = fs.statSync(file).size; } catch (_) { bytes = 0; }
  } catch (_) { file = null; }
}

function rotateIfNeeded(adding) {
  // Every write used to statSync the file first. Keeping the running size turns two
  // blocking syscalls per log line into one.
  if (bytes + adding <= MAX_BYTES) return;
  try { fs.renameSync(file, file + '.old'); bytes = 0; } catch (_) {}
}

function write(level, source, msg) {
  if (!file) return;
  try {
    const line = `${new Date().toISOString()} [${level}] [${source}] ${String(msg).replace(/\s+/g, ' ').slice(0, 2000)}\n`;
    rotateIfNeeded(Buffer.byteLength(line));
    fs.appendFileSync(file, line, 'utf8');
    bytes += Buffer.byteLength(line);
  } catch (_) {}
}

const log = {
  init,
  path: () => file,
  info: (source, msg) => write('info', source, msg),
  warn: (source, msg) => write('warn', source, msg),
  error: (source, msg) => write('error', source, msg),
  tail: (lines = 200) => {
    // Reading the whole 2 MB file to show the last 200 lines froze the diagnostics panel.
    // Read the tail of the file instead, and drop the first (probably partial) line.
    try {
      const size = fs.statSync(file).size;
      const want = Math.min(size, 192 * 1024);
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(want);
      try { fs.readSync(fd, buf, 0, want, size - want); } finally { fs.closeSync(fd); }
      let arr = buf.toString('utf8').split('\n');
      if (want < size && arr.length > 1) arr.shift();
      return arr.filter(Boolean).slice(-lines).join('\n');
    } catch (_) { return ''; }
  },
};

module.exports = log;
