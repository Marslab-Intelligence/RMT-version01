import { jsPDF } from 'jspdf';

const money = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const visibleText = value => String(value ?? '').replaceAll('₹', 'INR ').replaceAll('’', "'").replaceAll('“', '"').replaceAll('”', '"').replace(/[–—]/g, '-');

export function exportRemiPdf(source) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setProperties({ title: source.title, creator: 'Remi' });
  const margin = 16;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - margin * 2;
  const bottom = pageHeight - 19;
  const purple = '#4d1f53';
  const ink = '#23192d';
  let y = margin;

  function write(value, x, top, size, { bold = false, color = ink } = {}) {
    const text = visibleText(value);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
    if (/[^\x00-\x7f]/.test(text) && typeof document !== 'undefined') {
      // The built-in PDF font cannot represent every name in a renewal report.
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const font = `${bold ? 'bold' : 'normal'} ${size * 3}px sans-serif`;
      ctx.font = font;
      canvas.width = Math.ceil(ctx.measureText(text).width) + 4;
      canvas.height = size * 4;
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, 0, size * 3);
      const scale = 25.4 / (72 * 3);
      doc.addImage(canvas, 'PNG', x, top - size * 25.4 / 72, canvas.width * scale, canvas.height * scale);
    } else {
      doc.text(text, x, top);
    }
  }

  function wrap(text, maxWidth, size) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    return doc.splitTextToSize(visibleText(text), maxWidth);
  }

  function newPage() {
    doc.addPage();
    y = margin;
    write(source.title, margin, y, 11, { bold: true, color: purple });
    y += 9;
  }

  function reserve(height) {
    if (y + height > bottom) newPage();
  }

  write('REMI REPORT', margin, y, 10, { bold: true, color: purple });
  y += 13;
  wrap(source.title, width, 23).forEach(line => {
    write(line, margin, y, 23, { bold: true });
    y += 10;
  });
  if (source.stamp) {
    write(source.stamp, margin, y, 10);
    y += 9;
  }

  for (const { name, columns, rows } of source.tables) {
    reserve(25);
    write(name, margin, y, 13, { bold: true, color: purple });
    y += 5;
    const weights = columns.length === 3 ? [2, 1, 1] : columns.map(() => 1);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const widths = weights.map(weight => width * weight / totalWeight);
    const wrapRow = row => row.map((value, i) => wrap(value, Math.max(6, widths[i] - 6), 9));
    const headers = wrapRow(columns);
    const lineHeight = 4.5;

    function drawRows(cells, firstLine, lines, fill, header = false) {
      const rowHeight = lines * lineHeight + 4;
      doc.setFillColor(fill);
      doc.rect(margin, y, width, rowHeight, 'F');
      let x = margin;
      cells.forEach((cellLines, i) => {
        cellLines.slice(firstLine, firstLine + lines).forEach((line, j) => {
          write(line, x + 3, y + 5 + j * lineHeight, 9, { bold: header, color: header ? '#ffffff' : ink });
        });
        x += widths[i];
      });
      y += rowHeight;
    }

    const headerLines = Math.min(5, Math.max(1, ...headers.map(lines => lines.length)));
    const drawHeader = () => drawRows(headers, 0, headerLines, purple, true);
    reserve(headerLines * lineHeight + 10);
    drawHeader();

    rows.forEach((row, i) => {
      const cells = wrapRow(row.map(value => typeof value === 'number' ? money.format(value) : value));
      const lineCount = Math.max(1, ...cells.map(lines => lines.length));
      const fill = i % 2 ? '#f7f2f7' : '#ffffff';
      for (let first = 0; first < lineCount;) {
        if (y + 4 + lineHeight > bottom || (first === 0 && lineCount <= 8 && y + 4 + lineCount * lineHeight > bottom)) {
          newPage();
          drawHeader();
        }
        const lines = Math.min(lineCount - first, Math.floor((bottom - y - 4) / lineHeight));
        drawRows(cells, first, lines, fill);
        first += lines;
      }
    });
    y += 10;
  }

  const entries = source.chart?.entries;
  if (entries?.every(entry => entry.value >= 0) && entries.some(entry => entry.value > 0)) {
    reserve(47);
    write(source.chart.title, margin, y, 13, { bold: true, color: purple });
    y += 9;
    const maximum = Math.max(...entries.map(entry => entry.value));
    const currency = source.chart.currency ? `${source.chart.currency} ` : '';
    for (const { label, value } of entries) {
      const labelLines = wrap(label, 70, 9);
      const height = Math.max(12, labelLines.length * 4.5 + 4);
      reserve(height);
      labelLines.forEach((line, index) => write(line, margin, y + 3 + index * 4.5, 9));
      doc.setFillColor('#eee5ef');
      doc.roundedRect(margin + 76, y - 1, 105, 6, 1, 1, 'F');
      if (value > 0) {
        doc.setFillColor(purple);
        doc.rect(margin + 76, y - 1, 105 * value / maximum, 6, 'F');
      }
      write(`${currency}${money.format(value)}`, margin + 187, y + 3, 9);
      y += height;
    }
    y += 6;
  }

  if (source.notes.length) {
    reserve(17);
    write(source.tables.length ? 'Notes' : 'Response', margin, y, 13, { bold: true, color: purple });
    y += 7;
    for (const note of source.notes) {
      for (const line of wrap(note, width, 10)) {
        reserve(6);
        write(line, margin, y, 10);
        y += 5;
      }
      y += 1;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    write(`Remi  |  Page ${page} of ${pages}`, margin, pageHeight - 9, 8);
  }
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-'
      || !new TextDecoder().decode(bytes.subarray(-32)).includes('%%EOF')) {
    throw new Error('PDF verification failed.');
  }
  return bytes;
}
