/** JSON-LD for a public post (#1803): Article always, FAQPage when the body has a Q&A section. Pure: no framework imports. */
type Node = { type?: string; text?: string; content?: Node[]; attrs?: Record<string, unknown>; marks?: { type: string }[] };
export type FaqItem = { question: string; answer: string };

// Heading words that open a Q&A section, one or more per public language (PUBLIC_LOCALES)
const FAQ_HEADING = /\bfaq\b|câu hỏi thường gặp|frequently asked|preguntas frecuentes|häufige fragen|questions fréquentes|foire aux questions|perguntas frequentes|pertanyaan umum|pertanyaan yang sering|часто задаваемые|частые вопросы|よくある質問|자주 묻는|常见问题|常見問題|คำถามที่พบบ่อย/i;

const textOf = (node: Node): string => (node.type === 'text' ? node.text ?? '' : (node.content ?? []).map(textOf).join(''));
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const headingLevel = (n: Node) => Number(n.attrs?.level) || 2;
const isQuestion = (s: string) => /[?？]$/.test(s);

/** The leading bold run of a paragraph, when the paragraph opens with one. */
function boldLead(p: Node): { lead: string; rest: string } | null {
  const kids = p.content ?? [];
  let lead = '';
  let i = 0;
  while (i < kids.length && kids[i].type === 'text' && kids[i].marks?.some((m) => m.type === 'bold')) lead += kids[i++].text ?? '';
  if (!lead) return null;
  return { lead: clean(lead), rest: clean(kids.slice(i).map(textOf).join('')) };
}

export function faqFromContent(content: string): FaqItem[] {
  let doc: Node;
  try { doc = JSON.parse(content); } catch { return []; }
  const blocks = doc.content ?? [];
  const start = blocks.findIndex((b) => b.type === 'heading' && headingLevel(b) === 2 && FAQ_HEADING.test(textOf(b)));
  if (start < 0) return [];
  let end = blocks.length;
  for (let i = start + 1; i < blocks.length; i++) {
    if (blocks[i].type === 'heading' && headingLevel(blocks[i]) <= 2) { end = i; break; }
  }
  const items: FaqItem[] = [];
  let current: { question: string; parts: string[] } | null = null;
  const flush = () => {
    if (current) {
      const answer = clean(current.parts.join(' '));
      if (answer) items.push({ question: current.question, answer });
    }
    current = null;
  };
  for (const block of blocks.slice(start + 1, end)) {
    if (block.type === 'heading') {
      flush();
      const q = clean(textOf(block));
      if (isQuestion(q)) current = { question: q, parts: [] };
    } else if (block.type === 'paragraph') {
      const lead = boldLead(block);
      if (lead && isQuestion(lead.lead)) {
        flush();
        current = { question: lead.lead, parts: lead.rest ? [lead.rest] : [] };
      } else if (current) current.parts.push(clean(textOf(block)));
    } else if (current) current.parts.push(clean(textOf(block)));
  }
  flush();
  return items;
}

export type PostForSchema = {
  title: string; excerpt?: string | null; featuredImage?: string | null; content: string;
  locale: string; publishedAt?: string | Date | null; createdAt?: string | Date | null; updatedAt?: string | Date | null;
};

const iso = (d: string | Date | null | undefined) => (d ? new Date(d).toISOString() : undefined);

export function postJsonLd(post: PostForSchema, url: string, origin: string): Record<string, unknown>[] {
  const org = { '@type': 'Organization', name: 'AnyRent', url: origin };
  const published = iso(post.publishedAt ?? post.createdAt);
  const article: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    ...(post.excerpt ? { description: post.excerpt } : {}),
    ...(post.featuredImage ? { image: [post.featuredImage] } : {}),
    inLanguage: post.locale,
    ...(published ? { datePublished: published } : {}),
    dateModified: iso(post.updatedAt) ?? published,
    author: org,
    publisher: org,
    mainEntityOfPage: url,
  };
  const out: Record<string, unknown>[] = [article];
  const faq = faqFromContent(post.content);
  if (faq.length > 0) {
    out.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      inLanguage: post.locale,
      mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
    });
  }
  return out;
}

/** Safe to put inside a <script> tag: no `</script>` can end it early. */
export const jsonLdString = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
