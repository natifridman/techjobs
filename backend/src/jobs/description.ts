import { defaultTreeAdapter, html, parseFragment, type DefaultTreeAdapterTypes } from 'parse5';
import type { Job } from './domain';

const MAX_DESCRIPTION_BYTES = 64 * 1024;
// Each feed refresh creates new job objects, so old entries expire with their snapshot.
const descriptions = new WeakMap<Job, string | null>();
const HTML_MARKUP = /<[!?]|<\/[a-z][a-z\d:-]*\s*>|<[a-z][a-z\d:-]*\s*\/>|<([a-z][a-z\d:-]*)(?=[\s/>])/gi;
const HIDDEN_TAGS = new Set(['script', 'style', 'template', 'noscript', 'title', 'iframe', 'svg']);
const PARAGRAPH_TAGS = new Set([
  'article', 'aside', 'blockquote', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'ol', 'p',
  'pre', 'section', 'table', 'ul',
]);

function hasHtmlMarkup(source: string): boolean {
  for (const match of source.matchAll(HTML_MARKUP)) {
    const [, tag] = match;
    if (!tag) return true;
    if (html.getTagID(tag.toLowerCase()) === html.TAG_ID.UNKNOWN) continue;
    // A one-letter tag inside a word can be a type parameter or a comparison.
    if (tag.length === 1 && /[\p{L}\p{N}_]/u.test(source[match.index - 1] ?? '')) continue;
    return true;
  }
  return false;
}

function readableText(value: string): string | null {
  const description = value
    // Entities can introduce these characters after the feed has been validated.
    .replace(/[\p{Bidi_Control}\u200B\uFEFF]/gu, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return /[^\s\p{Cc}\p{Cf}]/u.test(description) ? description : null;
}

export function normalizeJobDescription(source: string | null): string | null {
  if (!source || source.length > MAX_DESCRIPTION_BYTES || Buffer.byteLength(source, 'utf8') > MAX_DESCRIPTION_BYTES) {
    return null;
  }

  const isHtml = source.includes('<') && hasHtmlMarkup(source);
  if (!isHtml && !source.includes('&')) return readableText(source);

  // Escape literal angle brackets when parsing plain text to decode entities.
  const { childNodes } = parseFragment(isHtml ? source : source.replaceAll('<', '&lt;'));
  const remaining: Array<DefaultTreeAdapterTypes.ChildNode | string> = [...childNodes].reverse();
  const parts: string[] = [];

  // Use a stack to handle deeply nested feed HTML without overflowing the call stack.
  for (let node = remaining.pop(); node !== undefined; node = remaining.pop()) {
    if (typeof node === 'string') {
      parts.push(node);
    } else if (defaultTreeAdapter.isTextNode(node)) {
      parts.push(isHtml ? node.value.replace(/\s+/g, ' ') : node.value);
    } else if (defaultTreeAdapter.isElementNode(node)) {
      const { tagName, attrs, childNodes } = node;
      if (HIDDEN_TAGS.has(tagName) || attrs.some(({ name }) => name === 'hidden')) continue;
      if (tagName === 'br') {
        parts.push('\n');
        continue;
      }
      if (PARAGRAPH_TAGS.has(tagName)) {
        parts.push('\n\n');
        remaining.push('\n\n');
      } else if (tagName === 'li' || tagName === 'tr') {
        parts.push('\n');
      } else if (tagName === 'td' || tagName === 'th') {
        parts.push(' ');
      }
      for (let i = childNodes.length - 1; i >= 0; i--) remaining.push(childNodes[i]);
    }
  }

  return readableText(parts.join(''));
}

export function getJobDescription(job: Job): string | null {
  const cached = descriptions.get(job);
  if (cached !== undefined) return cached;

  const description = normalizeJobDescription(job.description);
  descriptions.set(job, description);
  return description;
}
