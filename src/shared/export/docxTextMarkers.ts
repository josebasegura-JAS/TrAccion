// Preserve original XML entities and untouched runs; replacements are plain text.
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function replacementXml(value: string): string {
  return value.split(/\r\n|\r|\n/).map(escapeXml).join('</w:t><w:br/><w:t xml:space="preserve">');
}
interface TextNode {
  start: number;
  end: number;
  raw: string;
  plain: string;
  offsets: number[];
  edits: Array<{ start: number; end: number; value: string }>;
}

function decode(raw: string): { plain: string; offsets: number[] } {
  let plain = '';
  const offsets = [0];
  const tokens = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);|[\s\S]/g;
  for (const match of raw.matchAll(tokens)) {
    const token = match[0];
    let value = token;
    if (token.startsWith('&') && token.endsWith(';')) {
      const key = token.slice(1, -1);
      if (key.startsWith('#')) {
        const point = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
        if (point >= 0 && point <= 0x10ffff) value = String.fromCodePoint(point);
      } else value = entities[key] ?? token;
    }
    plain += value;
    for (let i = 0; i < value.length; i++) offsets.push(i === value.length - 1 ? match.index! + token.length : match.index!);
  }
  return { plain, offsets };
}

function replaceParagraph(xml: string, replacements: ReadonlyMap<string, string>, found: Set<string>): string {
  const nodes: TextNode[] = [];
  for (const match of xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)) {
    const start = match.index! + match[0].indexOf('>') + 1;
    nodes.push({ start, end: start + match[1].length, raw: match[1], ...decode(match[1]), edits: [] });
  }
  const positions: Array<{ node: number; offset: number }> = [];
  const fullText = nodes.map((node, index) => {
    for (let offset = 0; offset < node.plain.length; offset++) positions.push({ node: index, offset });
    return node.plain;
  }).join('');
  const occurrences: Array<{ marker: string; value: string; start: number; end: number }> = [];
  for (const [marker, value] of replacements) {
    if (!marker) continue;
    for (let start = fullText.indexOf(marker); start >= 0; start = fullText.indexOf(marker, start + marker.length)) {
      occurrences.push({ marker, value, start, end: start + marker.length });
    }
  }
  occurrences.sort((a, b) => a.start - b.start || b.marker.length - a.marker.length);
  let occupiedUntil = 0;
  for (const occurrence of occurrences) {
    if (occurrence.start < occupiedUntil) continue;
    occupiedUntil = occurrence.end;
    const first = positions[occurrence.start];
    const last = positions[occurrence.end - 1];
    found.add(occurrence.marker);
    for (let index = first.node; index <= last.node; index++) {
      const node = nodes[index];
      node.edits.push({
        start: index === first.node ? node.offsets[first.offset] : 0,
        end: index === last.node ? node.offsets[last.offset + 1] : node.raw.length,
        value: index === first.node ? replacementXml(occurrence.value) : '',
      });
    }
  }
  let result = xml;
  for (const node of nodes.reverse()) {
    if (!node.edits.length) continue;
    let raw = node.raw;
    for (const edit of node.edits.reverse()) raw = raw.slice(0, edit.start) + edit.value + raw.slice(edit.end);
    result = result.slice(0, node.start) + raw + result.slice(node.end);
  }
  return result;
}

export function replaceDocxTextMarkers(xml: string, replacements: ReadonlyMap<string, string>, found: Set<string>): string {
  // Word may split a marker across runs, but never join separate paragraphs.
  return xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, paragraph => replaceParagraph(paragraph, replacements, found));
}
