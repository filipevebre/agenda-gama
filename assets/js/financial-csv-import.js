(function () {
  const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

  function parseDelimited(text, delimiter) {
    const source = String(text || "").replace(/^\uFEFF/, "");
    const rows = []; let row = []; let cell = ""; let quoted = false;
    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];
      if (quoted) {
        if (char === '"' && source[index + 1] === '"') { cell += '"'; index += 1; }
        else if (char === '"') quoted = false;
        else cell += char;
      } else if (char === '"' && cell.length === 0) quoted = true;
      else if (char === '"') cell += char;
      else if (char === delimiter) { row.push(cell); cell = ""; }
      else if (char === "\n" || char === "\r") {
        if (char === "\r" && source[index + 1] === "\n") index += 1;
        row.push(cell); cell = "";
        if (row.some((value) => String(value).trim() !== "")) rows.push(row);
        row = [];
      } else cell += char;
    }
    row.push(cell);
    if (row.some((value) => String(value).trim() !== "")) rows.push(row);
    if (quoted) throw new Error("O CSV tem aspas sem fechamento. Confira o arquivo exportado.");
    return rows;
  }

  function detectDelimiter(text) {
    const candidates = [";", ",", "\t", "|"];
    return candidates.map((delimiter) => {
      const counts = parseDelimited(text, delimiter).slice(0, 8).map((row) => row.length);
      const average = counts.reduce((sum, value) => sum + value, 0) / Math.max(1, counts.length);
      const consistency = counts.length ? Math.max(...counts) - Math.min(...counts) : 0;
      return { delimiter, score: average - consistency * 0.25 };
    }).sort((a, b) => b.score - a.score)[0].delimiter;
  }

  function parseDate(value, format) {
    const text = String(value || "").trim();
    let parts;
    if (format === "ymd") {
      parts = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
      if (!parts) return null;
      return checkedDate(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    }
    parts = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (!parts) return null;
    return checkedDate(Number(parts[3]), Number(parts[2]), Number(parts[1]));
  }

  function checkedDate(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function parseAmount(value, decimalFormat) {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return null;
      return { cents: Math.round(Math.abs(value) * 100), negative: value < 0 };
    }
    let text = String(value ?? "").trim().replace(/[\s\u00a0]/g, "").replace(/R\$/gi, "");
    if (!text) return null;
    const negativeByParentheses = /^\(.*\)$/.test(text);
    text = text.replace(/[()]/g, "");
    if (decimalFormat === "comma") text = text.replace(/\./g, "").replace(",", ".");
    else text = text.replace(/,/g, "");
    if (!/^[+-]?\d+(\.\d{1,})?$/.test(text)) return null;
    const amount = Number(text);
    if (!Number.isFinite(amount)) return null;
    const cents = Math.round(Math.abs(amount) * 100);
    return { cents, negative: amount < 0 || negativeByParentheses };
  }

  function parseRowsWithTemplate(rows, config) {
    const offset = Math.max(0, Number(config.headerRowIndex ?? (config.hasHeader ? 0 : -1)) + 1);
    const dataRows = rows.slice(offset);
    const out = []; const skipped = [];
    const duplicateCounts = new Map();
    dataRows.forEach((row, index) => {
      const at = (name) => Number.isInteger(Number(config[name])) ? row[Number(config[name])] ?? "" : "";
      if (row.every((value) => !String(value).trim())) return;
      const date = parseDate(at("dateColumn"), config.dateFormat);
      const description = String(at("descriptionColumn")).replace(/\s+/g, " ").trim().slice(0, 300);
      let direction; let amount;
      if (config.amountMode === "split") {
        const debit = parseAmount(at("debitColumn"), config.decimalFormat);
        const credit = parseAmount(at("creditColumn"), config.decimalFormat);
        if ((debit?.cents || 0) > 0 && (credit?.cents || 0) > 0) { skipped.push({ row: index + offset + 1, reason: "A linha contém débito e crédito simultaneamente." }); return; }
        if ((debit?.cents || 0) > 0) { direction = "expense"; amount = debit; }
        else if ((credit?.cents || 0) > 0) { direction = "income"; amount = credit; }
      } else {
        amount = parseAmount(at("amountColumn"), config.decimalFormat);
        if (amount?.cents > 0) {
          if (config.amountMode === "direction") {
            const rawDirection = normalize(at("directionColumn"));
            const creditValue = normalize(config.creditValue || "C");
            const debitValue = normalize(config.debitValue || "D");
            if (rawDirection === creditValue) direction = "income";
            else if (rawDirection === debitValue) direction = "expense";
          } else direction = amount.negative ? "expense" : "income";
        }
      }
      if (!date || !description || !amount?.cents || !direction) {
        skipped.push({ row: index + offset + 1, reason: !direction && amount?.cents ? "Não foi possível identificar crédito ou débito." : "Data, descrição ou valor não reconhecido." });
        return;
      }
      const reference = config.referenceColumn === "" || config.referenceColumn == null ? "" : String(at("referenceColumn")).trim();
      const base = [date, direction, amount.cents, normalize(description), reference].join("|");
      const duplicateIndex = (duplicateCounts.get(base) || 0) + 1;
      duplicateCounts.set(base, duplicateIndex);
      out.push({ sourceRow: index + offset + 1, date, description, direction, amountCents: amount.cents,
        category: direction === "income" ? "bank_income" : (config.defaultExpenseCategory || "other"), reference, duplicateIndex });
    });
    return { transactions: out, skipped, rowsRead: dataRows.length };
  }

  function parseWithTemplate(text, config) {
    return parseRowsWithTemplate(parseDelimited(text, config.delimiter), config);
  }

  function xmlText(value) {
    return String(value || "").replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
      if (entity[0] === "#") return String.fromCodePoint(entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
      return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[entity.toLowerCase()] || match;
    });
  }

  function columnIndex(reference) {
    const letters = String(reference || "").match(/^[A-Z]+/i)?.[0]?.toUpperCase() || "A";
    return [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  }

  async function parseXlsx(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder();
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Não foi possível abrir este Excel. Tente salvar novamente como .xlsx.");
    const entries = new Map();
    const entryCount = view.getUint16(eocd + 10, true);
    let cursor = view.getUint32(eocd + 16, true);
    for (let i = 0; i < entryCount; i += 1) {
      if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("Arquivo Excel inválido ou incompleto.");
      const method = view.getUint16(cursor + 10, true);
      const compressedSize = view.getUint32(cursor + 20, true);
      const nameLength = view.getUint16(cursor + 28, true);
      const extraLength = view.getUint16(cursor + 30, true);
      const commentLength = view.getUint16(cursor + 32, true);
      const localOffset = view.getUint32(cursor + 42, true);
      const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
      entries.set(name, { method, compressedSize, localOffset });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    async function readEntry(name) {
      const item = entries.get(name);
      if (!item) return "";
      const local = item.localOffset;
      const nameLength = view.getUint16(local + 26, true);
      const extraLength = view.getUint16(local + 28, true);
      const start = local + 30 + nameLength + extraLength;
      const packed = bytes.subarray(start, start + item.compressedSize);
      if (item.method === 0) return decoder.decode(packed);
      if (item.method !== 8 || typeof DecompressionStream === "undefined") throw new Error("Este Excel usa uma compactação não compatível com o navegador.");
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return decoder.decode(await new Response(stream).arrayBuffer());
    }
    const sharedXml = await readEntry("xl/sharedStrings.xml");
    const shared = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(([, item]) => [...item.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(([, text]) => xmlText(text)).join(""));
    const sheet = await readEntry("xl/worksheets/sheet1.xml");
    if (!sheet) throw new Error("Não encontrei uma aba legível neste Excel.");
    const rows = [];
    for (const [, rowNumberText, cellsXml] of sheet.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const rowNumber = Number(rowNumberText);
      const row = [];
      for (const cellMatch of cellsXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cellMatch[1]; const body = cellMatch[2] || "";
        const ref = attrs.match(/\br="([^"]+)"/)?.[1];
        const index = columnIndex(ref);
        const type = attrs.match(/\bt="([^"]+)"/)?.[1] || "";
        const raw = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? "";
        let value = type === "s" ? (shared[Number(raw)] ?? "") : type === "inlineStr" ? [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(([, text]) => xmlText(text)).join("") : xmlText(raw);
        if (!type && raw !== "" && Number.isFinite(Number(raw))) value = Number(raw);
        row[index] = value;
      }
      rows[rowNumber - 1] = row;
    }
    return rows.map((row) => row || []);
  }

  async function parseFileWithTemplate(file, config) {
    if (/\.xlsx$/i.test(file.name || "")) return parseRowsWithTemplate(await parseXlsx(await file.arrayBuffer()), config);
    return parseWithTemplate(await file.text(), config);
  }

  async function sha256(value) {
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value instanceof Uint8Array ? value : new Uint8Array(value);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  window.AgendaGamaFinancialCsv = { parseDelimited, detectDelimiter, parseDate, parseAmount, parseRowsWithTemplate, parseWithTemplate, parseXlsx, parseFileWithTemplate, sha256 };
})();
