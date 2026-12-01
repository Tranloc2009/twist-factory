// Đọc ZIP tối thiểu bằng Node thuần (không thêm dependency): chỉ hỗ trợ
// entry Stored (0) và Deflate (8). Không giải nén file thực thi, không theo
// symlink, không tin kích thước trong header cục bộ mà đối chiếu với
// Central Directory — đủ cho gói sản xuất và DOCX, không phải trình
// giải nén đa năng.
import {inflateRawSync} from 'node:zlib';

export interface ZipEntry {
  name: string;
  method: number;
  size: number;
  compressedSize: number;
  data: Buffer;
  isDirectory: boolean;
  isSymlink: boolean;
}

export const MAX_ZIP_ENTRIES = 200;
export const MAX_ZIP_ENTRY_BYTES = 8 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 32 * 1024 * 1024;

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

function findEocd(buf: Buffer): number {
  // EOCD nằm trong 64KB cuối file (+22 byte tối thiểu).
  const start = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= start; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  throw Error('Không tìm thấy cuối file ZIP (EOCD). File có thể không phải ZIP hoặc đã hỏng.');
}

/** Đọc các entry trong ZIP. Chưa kiểm tra an toàn đường dẫn — dùng `validateZipEntries` sau bước này. */
export function readZipEntries(buf: Buffer): ZipEntry[] {
  if (buf.length < 22) throw Error('File ZIP quá nhỏ hoặc không phải ZIP.');
  const eocd = findEocd(buf);
  const total = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (total > MAX_ZIP_ENTRIES) throw Error(`ZIP có ${total} tệp, vượt giới hạn ${MAX_ZIP_ENTRIES} tệp.`);
  if (cdOffset + 46 > buf.length) throw Error('Bảng Central Directory của ZIP nằm ngoài file.');
  const entries: ZipEntry[] = [];
  let offset = cdOffset;
  let totalBytes = 0;
  for (let i = 0; i < total; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== CENTRAL_SIG) {
      throw Error('Central Directory của ZIP bị hỏng ở entry ' + (i + 1) + '.');
    }
    const flags = buf.readUInt16LE(offset + 8);
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const size = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const externalAttrs = buf.readUInt32LE(offset + 38);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    offset += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x1) throw Error(`Entry "${name}" bị mã hoá bằng mật khẩu — Studio không mở ZIP có mật khẩu.`);
    if (flags & 0x8) throw Error(`Entry "${name}" dùng data descriptor — hãy nén lại bằng Windows Explorer hoặc 7-Zip.`);
    if (method !== 0 && method !== 8) throw Error(`Entry "${name}" dùng kiểu nén không hỗ trợ (method ${method}). Chỉ hỗ trợ Stored và Deflate.`);
    if (size > MAX_ZIP_ENTRY_BYTES) throw Error(`Entry "${name}" lớn hơn ${MAX_ZIP_ENTRY_BYTES / 1048576} MB — vượt giới hạn một tệp trong ZIP.`);
    totalBytes += size;
    if (totalBytes > MAX_ZIP_TOTAL_BYTES) throw Error('Tổng dung lượng giải nén của ZIP vượt 32 MB.');
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      throw Error(`Không tìm thấy header cục bộ của entry "${name}".`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compressedSize > buf.length) throw Error(`Dữ liệu của entry "${name}" vượt khỏi file ZIP.`);
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;
    try {
      data = method === 0 ? Buffer.from(raw) : inflateRawSync(raw);
    } catch {
      throw Error(`Không giải nén được entry "${name}" — dữ liệu nén có thể đã hỏng.`);
    }
    if (data.length !== size) throw Error(`Kích thước giải nén của "${name}" không khớp Central Directory.`);
    // Unix symlink: bit file-type 0120000 trong external attrs (byte cao).
    const unixMode = (externalAttrs >>> 16) & 0xffff;
    const isSymlink = (unixMode & 0o170000) === 0o120000;
    entries.push({name, method, size, compressedSize, data, isDirectory: name.endsWith('/'), isSymlink});
  }
  return entries;
}

export interface ZipCheck {
  entries: ZipEntry[];
  warnings: {code: string; message: string; suggestion?: string}[];
}

/** Kiểm tra an toàn gói ZIP: chặn zip-slip, symlink, file thực thi/script, file quá lớn. */
export function validateZipEntries(entries: ZipEntry[]): ZipCheck {
  const warnings: ZipCheck['warnings'] = [];
  const safe: ZipEntry[] = [];
  const blockedExt = ['.exe', '.bat', '.cmd', '.sh', '.ps1', '.js', '.mjs', '.py', '.vbs', '.msi', '.dll', '.com', '.scr', '.jar', '.app'];
  for (const entry of entries) {
    const name = entry.name;
    if (entry.isDirectory) continue;
    const normalized = name.replace(/\\/g, '/');
    if (
      normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized) ||
      normalized.split('/').includes('..') || normalized.includes('\0')
    ) {
      throw Error(`ZIP chứa đường dẫn không an toàn: "${name}". Studio chặn path traversal (zip-slip).`);
    }
    if (entry.isSymlink) {
      throw Error(`ZIP chứa symlink: "${name}". Studio không theo liên kết tượng trưng.`);
    }
    const lower = normalized.toLowerCase();
    if (blockedExt.some(ext => lower.endsWith(ext))) {
      throw Error(`ZIP chứa file thực thi/script: "${name}". Studio không nhận file thực thi trong gói sản xuất.`);
    }
    if (lower.endsWith('.svg')) {
      // SVG trong gói chỉ được ghi nhận, không chèn thẳng vào render (Phase C mới xử lý ảnh).
      warnings.push({code: 'svg-can-kim-tra', message: `File SVG "${name}" chỉ được ghi nhận vào manifest — Studio chưa chèn SVG từ gói ZIP vào cảnh (để Phase C).`, suggestion: 'Dùng PNG/JPG cho ảnh nền trong gói, hoặc chờ Phase C.'});
    }
    safe.push(entry);
  }
  if (!safe.length) throw Error('ZIP không có tệp nào dùng được (sau khi bỏ thư mục rỗng).');
  return {entries: safe, warnings};
}

/** Đọc ZIP + kiểm tra an toàn trong một bước. */
export function readProductionZip(buf: Buffer): ZipCheck {
  return validateZipEntries(readZipEntries(buf));
}
