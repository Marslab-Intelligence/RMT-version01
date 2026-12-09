const cells = (line) => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));

export function readMarkdownTable(lines, start) {
  if (!lines[start]?.includes('|') || !lines[start + 1]?.includes('|')) return null;
  const columns = cells(lines[start]);
  const separator = cells(lines[start + 1]);
  if (columns.length < 2 || separator.length !== columns.length || !separator.every(cell => /^:?-{3,}:?$/.test(cell))) {
    return null;
  }
  const rows = [];
  let end = start + 1;
  while (lines[end + 1]?.includes('|')) {
    const row = cells(lines[end + 1]);
    if (row.length !== columns.length) break;
    rows.push(row);
    end += 1;
  }
  return { columns, rows, end };
}
