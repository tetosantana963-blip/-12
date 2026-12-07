import type { AcademicSource, QualitativeSourceClassification } from '../types/academic';

interface QualitativePatternRule {
  tagArabic: string;
  regex: RegExp;
}

const QUALITATIVE_PATTERN_RULES: QualitativePatternRule[] = [
  {
    tagArabic: 'دراسة نوعية / كيفية',
    regex: /\bqualitative\b|نوعي(?:ة)?|كيفي(?:ة)?|البحث النوعي|الدراسات النوعية|المنهج الكيفي/i,
  },
  {
    tagArabic: 'النظرية المجذرة',
    regex: /grounded theory|النظرية المجذرة|النظرية المتجذرة|توليد النظرية/i,
  },
  {
    tagArabic: 'المنهج الفينومينولوجي',
    regex: /phenomenolog(?:y|ical)|الظاهراتي(?:ة)?|الفينومينولوج/i,
  },
  {
    tagArabic: 'دراسة حالة معمقة',
    regex: /case study|case studies|دراسة حالة|دراسات الحالة|دراسة معمقة/i,
  },
  {
    tagArabic: 'التحليل الموضوعي والمضمون',
    regex: /thematic analysis|content analysis|discourse analysis|التحليل الموضوعي|تحليل المضمون|تحليل المحتوى|تحليل الخطاب/i,
  },
  {
    tagArabic: 'المقابلات والمجموعات البؤرية',
    regex: /semi-structured interview|in-depth interview|focus group|ethnograph|narrative inquiry|مقابلات معمقة|مقابلة شبه مقننة|مجموعات بؤرية|إثنوغراف|الإثنوغرافيا|الملاحظة بالمشاركة|السردية/i,
  },
  {
    tagArabic: 'منهج تفسيري / استكشافي',
    regex: /interpretative|hermeneutic|exploratory study|تفسيري(?:ة)?|تأويلي(?:ة)?|دراسة استكشافية|مراجعة نوعية/i,
  },
];

export function classifyQualitativeSource(source: AcademicSource): QualitativeSourceClassification {
  const haystack = [
    source.title || '',
    source.analyticalSummary || '',
    source.extractedExcerpt || '',
    source.publisherOrJournal || '',
    ...(source.keyQuotes || []).flatMap((q) => [q.quote || '', q.contextNote || '']),
  ].join(' \n ');

  const matchedTags: string[] = [];
  for (const rule of QUALITATIVE_PATTERN_RULES) {
    if (rule.regex.test(haystack)) {
      matchedTags.push(rule.tagArabic);
    }
  }

  if (matchedTags.length >= 2) {
    return {
      isQualitativeLikely: true,
      methodologyTag: matchedTags[0],
      confidence: 'high',
      matchedSignals: matchedTags,
    };
  }

  if (matchedTags.length === 1) {
    return {
      isQualitativeLikely: true,
      methodologyTag: matchedTags[0],
      confidence: 'medium',
      matchedSignals: matchedTags,
    };
  }

  return {
    isQualitativeLikely: false,
    methodologyTag: 'مرجع نظري / تحليلي عام',
    confidence: 'general',
    matchedSignals: [],
  };
}

export function extractOpeningSentenceFromText(content: string): string {
  const cleaned = (content || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('##'));

  if (cleaned.length === 0) return '';
  const firstParagraph = cleaned[0];
  const sentenceMatch = firstParagraph.match(/^.+?[.!؟](?:\s|$)/);
  if (sentenceMatch && sentenceMatch[0].trim().length >= 20) {
    return sentenceMatch[0].trim();
  }
  return firstParagraph.slice(0, 240);
}

export function applyOpeningSentenceToPageContent(
  existingContent: string,
  newSentenceText: string,
  mode: 'prepend' | 'replace_opening' | 'append'
): string {
  const trimmedNew = newSentenceText.trim();
  if (!trimmedNew) return existingContent;

  const trimmedExisting = (existingContent || '').trim();
  if (!trimmedExisting) {
    return trimmedNew;
  }

  if (mode === 'append') {
    return `${trimmedExisting}\n\n${trimmedNew}`;
  }

  if (mode === 'replace_opening') {
    const lines = trimmedExisting.split('\n');
    const firstContentIdx = lines.findIndex(
      (line) => line.trim().length > 0 && !line.trim().startsWith('##')
    );
    if (firstContentIdx === -1) {
      return `${trimmedExisting}\n\n${trimmedNew}`;
    }

    const targetPara = lines[firstContentIdx].trim();
    const sentenceEndMatch = targetPara.match(/^.+?[.!؟](?:\s+|$)/);
    let updatedFirstPara = trimmedNew;
    if (sentenceEndMatch && sentenceEndMatch[0].length < targetPara.length) {
      const remainder = targetPara.slice(sentenceEndMatch[0].length).trim();
      updatedFirstPara = remainder ? `${trimmedNew} ${remainder}` : trimmedNew;
    }
    const nextLines = [...lines];
    nextLines[firstContentIdx] = updatedFirstPara;
    return nextLines.join('\n');
  }

  // Default: 'prepend' cleanly after any leading "## Section" heading
  const lines = trimmedExisting.split('\n');
  const firstNonHeadingIdx = lines.findIndex(
    (line) => line.trim().length > 0 && !line.trim().startsWith('##')
  );
  if (firstNonHeadingIdx > 0) {
    const before = lines.slice(0, firstNonHeadingIdx).join('\n').trimEnd();
    const after = lines.slice(firstNonHeadingIdx).join('\n').trimStart();
    return `${before}\n\n${trimmedNew}\n\n${after}`;
  }

  return `${trimmedNew}\n\n${trimmedExisting}`;
}
