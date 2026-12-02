import crypto from 'node:crypto';
import { extractText } from 'unpdf';

export interface ParsedSection {
  id: string;
  section_ref: string;
  heading: string;
  content: string;
  line_start: number;
  line_end: number;
  order_index: number;
}

export interface DetectedChange {
  change_type: 'added' | 'modified' | 'deleted';
  section_ref: string;
  old_text: string;
  new_text: string;
  semantic_summary: string;
  confidence: number;
}

export async function extractDocumentText(buffer: Buffer, mimeType: string, filename: string): Promise<{
  text: string;
  parserVersion: string;
  notes: string;
}> {
  const lower = filename.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) {
    try {
      const uint8 = new Uint8Array(buffer);
      const result = await extractText(uint8, { mergePages: false });
      const pages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];
      const formatted = pages
        .map((pageText, idx) => `[Page ${idx + 1}]\n${pageText.trim()}`)
        .join('\n\n');
      return {
        text: formatted.trim(),
        parserVersion: 'unpdf-1.0',
        notes: `Extracted ${pages.length} page(s) from PDF`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF parse error';
      throw new Error(`Failed to extract text from PDF: ${msg}`);
    }
  }

  const text = buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
  return {
    text,
    parserVersion: 'utf8-text-1.0',
    notes: `Normalized ${text.split('\n').length} line(s) from text source`,
  };
}

const SECTION_HEADING_RE = /^(Article\s+\d+(?:\.\d+)?|Section\s+\d+(?:\.\d+)*|Clause\s+\d+(?:\.\d+)*|§\s*\d+(?:\.\d+)*|\d+\.\d+(?:\.\d+)?)\s*[:\-—.]?\s*(.*)$/i;

export function parseRegulatorySections(rawText: string): ParsedSection[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const sections: ParsedSection[] = [];

  let currentRef = 'Preamble';
  let currentHeading = 'Document Header & Scope';
  let currentLines: string[] = [];
  let startLine = 1;
  let orderIndex = 0;

  const flush = (endLine: number) => {
    const content = currentLines.join('\n').trim();
    if (content.length > 0) {
      sections.push({
        id: crypto.randomUUID(),
        section_ref: currentRef,
        heading: currentHeading || currentRef,
        content,
        line_start: startLine,
        line_end: endLine,
        order_index: orderIndex++,
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const match = line.match(SECTION_HEADING_RE);
    if (match) {
      flush(i);
      currentRef = match[1].trim();
      currentHeading = (match[2] || match[1]).trim();
      currentLines = [line];
      startLine = i + 1;
    } else {
      currentLines.push(lines[i]);
    }
  }
  flush(lines.length);

  if (sections.length === 0 && rawText.trim().length > 0) {
    sections.push({
      id: crypto.randomUUID(),
      section_ref: 'Section 1',
      heading: 'Full Regulatory Text',
      content: rawText.trim(),
      line_start: 1,
      line_end: lines.length,
      order_index: 0,
    });
  }

  return sections;
}

export interface LineDiffEntry {
  type: 'equal' | 'added' | 'removed';
  line: string;
  priorLineNumber: number | null;
  newLineNumber: number | null;
}

export function computeLineDiff(priorText: string, newText: string): LineDiffEntry[] {
  const a = priorText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');
  const m = a.length;
  const n = b.length;

  // LCS matrix for accurate line-level diffs
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i].trim() === b[j].trim()) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const diff: LineDiffEntry[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i].trim() === b[j].trim()) {
      diff.push({ type: 'equal', line: b[j], priorLineNumber: i + 1, newLineNumber: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'removed', line: a[i], priorLineNumber: i + 1, newLineNumber: null });
      i++;
    } else {
      diff.push({ type: 'added', line: b[j], priorLineNumber: null, newLineNumber: j + 1 });
      j++;
    }
  }
  while (i < m) {
    diff.push({ type: 'removed', line: a[i], priorLineNumber: i + 1, newLineNumber: null });
    i++;
  }
  while (j < n) {
    diff.push({ type: 'added', line: b[j], priorLineNumber: null, newLineNumber: j + 1 });
    j++;
  }

  return diff;
}

function summarizeDelta(changeType: 'added' | 'modified' | 'deleted', sectionRef: string, oldText: string, newText: string): string {
  const keywords = ['shall', 'must', 'within', 'notify', 'encrypt', 'audit', 'report', '24 hours', '72 hours', 'board', 'penalties'];
  const combined = `${oldText} ${newText}`.toLowerCase();
  const matched = keywords.filter((k) => combined.includes(k));
  const cue = matched.length > 0 ? ` (${matched.slice(0, 3).join(', ')})` : '';

  if (changeType === 'added') {
    return `New requirement introduced in ${sectionRef}${cue}.`;
  }
  if (changeType === 'deleted') {
    return `Provision removed from ${sectionRef}${cue}.`;
  }
  return `Substantive revision detected in ${sectionRef}${cue}.`;
}

export function compareRegulatoryVersions(priorText: string, newText: string): DetectedChange[] {
  const priorSections = parseRegulatorySections(priorText);
  const newSections = parseRegulatorySections(newText);

  const priorMap = new Map<string, ParsedSection>();
  for (const s of priorSections) priorMap.set(s.section_ref.toLowerCase(), s);

  const newMap = new Map<string, ParsedSection>();
  for (const s of newSections) newMap.set(s.section_ref.toLowerCase(), s);

  const changes: DetectedChange[] = [];

  for (const newSec of newSections) {
    const key = newSec.section_ref.toLowerCase();
    const priorSec = priorMap.get(key);
    if (!priorSec) {
      changes.push({
        change_type: 'added',
        section_ref: newSec.section_ref,
        old_text: '',
        new_text: newSec.content,
        semantic_summary: summarizeDelta('added', newSec.section_ref, '', newSec.content),
        confidence: 0.96,
      });
    } else if (priorSec.content.trim() !== newSec.content.trim()) {
      changes.push({
        change_type: 'modified',
        section_ref: newSec.section_ref,
        old_text: priorSec.content,
        new_text: newSec.content,
        semantic_summary: summarizeDelta('modified', newSec.section_ref, priorSec.content, newSec.content),
        confidence: 0.92,
      });
    }
  }

  for (const priorSec of priorSections) {
    const key = priorSec.section_ref.toLowerCase();
    if (!newMap.has(key)) {
      changes.push({
        change_type: 'deleted',
        section_ref: priorSec.section_ref,
        old_text: priorSec.content,
        new_text: '',
        semantic_summary: summarizeDelta('deleted', priorSec.section_ref, priorSec.content, ''),
        confidence: 0.95,
      });
    }
  }

  return changes;
}
