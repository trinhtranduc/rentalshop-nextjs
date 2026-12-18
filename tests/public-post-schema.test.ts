/** #1803 JSON-LD of a public post: Article always, FAQPage only from a real Q&A section. */
import { faqFromContent, postJsonLd, jsonLdString } from '../apps/client/lib/public-content/post-schema';

const t = (text: string, bold = false) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
const p = (...c: any[]) => ({ type: 'paragraph', content: c });
const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const doc = (...blocks: any[]) => JSON.stringify({ type: 'doc', content: blocks });

describe('faqFromContent', () => {
  it('reads bold-lead questions under a FAQ heading, in Spanish', () => {
    const faq = faqFromContent(doc(
      h(2, 'Intro'), p(t('¿Qué es AnyRent? No es una pregunta frecuente.')),
      h(2, 'Preguntas frecuentes sobre AnyRent'),
      p(t('¿Qué softwares de gestión existen?', true), t(' Cuatro tipos.')),
      p(t('Solo el específico controla fechas.')),
      p(t('¿Hay plan gratuito?', true), t(' Prueba de 14 días.')),
      h(2, 'Empieza hoy'), p(t('¿Listo?', true), t(' no cuenta')),
    ));
    expect(faq).toEqual([
      { question: '¿Qué softwares de gestión existen?', answer: 'Cuatro tipos. Solo el específico controla fechas.' },
      { question: '¿Hay plan gratuito?', answer: 'Prueba de 14 días.' },
    ]);
  });

  it('reads H3 questions with the paragraphs below as the answer, in German and Vietnamese', () => {
    expect(faqFromContent(doc(h(2, 'Häufige Fragen zu AnyRent'), h(3, 'Gibt es AnyRent kostenlos?'), p(t('14 Tage testen.')), p(t('Danach kostenpflichtig.'))))).toEqual([
      { question: 'Gibt es AnyRent kostenlos?', answer: '14 Tage testen. Danach kostenpflichtig.' },
    ]);
    expect(faqFromContent(doc(h(2, '4. Những câu hỏi thường gặp về phần mềm'), h(3, 'Phần mềm là gì?'), p(t('Là công cụ.'))))).toHaveLength(1);
  });

  it('gives nothing without a FAQ heading, without questions, or for a question with no answer', () => {
    expect(faqFromContent(doc(h(2, 'Intro'), p(t('¿Qué?', true), t(' respuesta'))))).toEqual([]);
    expect(faqFromContent(doc(h(2, 'FAQ'), p(t('Solo texto.'))))).toEqual([]);
    expect(faqFromContent(doc(h(2, 'FAQ'), h(3, 'Sin respuesta?')))).toEqual([]);
    expect(faqFromContent('not json')).toEqual([]);
  });
});

describe('postJsonLd', () => {
  const post = { title: 'Título', excerpt: 'Resumen', featuredImage: 'https://x/y.jpg', content: doc(h(2, 'FAQ'), h(3, '¿Sí?'), p(t('Sí.'))), locale: 'es', publishedAt: '2026-10-05T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };

  it('always has an Article, and a FAQPage when there are questions', () => {
    const [article, faq] = postJsonLd(post, 'https://anyrent.shop/es/post/a', 'https://anyrent.shop') as any[];
    expect(article).toMatchObject({ '@type': 'Article', headline: 'Título', inLanguage: 'es', datePublished: '2026-10-05T00:00:00.000Z', dateModified: '2026-12-01T00:00:00.000Z', mainEntityOfPage: 'https://anyrent.shop/es/post/a', author: { name: 'AnyRent' } });
    expect(faq).toMatchObject({ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: '¿Sí?', acceptedAnswer: { text: 'Sí.' } }] });
  });

  it('has only the Article when the body has no Q&A, and omits missing fields', () => {
    const out = postJsonLd({ title: 'T', content: doc(p(t('x'))), locale: 'vi', createdAt: '2026-01-01T00:00:00.000Z' }, 'u', 'o') as any[];
    expect(out).toHaveLength(1);
    expect(out[0].image).toBeUndefined();
    expect(out[0].description).toBeUndefined();
    expect(out[0].datePublished).toBe('2026-01-01T00:00:00.000Z');
  });

  it('cannot close the script tag', () => {
    expect(jsonLdString({ a: '</script><script>alert(1)</script>' })).not.toContain('<');
  });
});
