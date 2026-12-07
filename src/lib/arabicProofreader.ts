import type { LinguisticCorrectionItem, LinguisticCorrectionResult } from '../types/academic';

interface OrthoRule {
  pattern: RegExp;
  replacement: string;
  category: LinguisticCorrectionItem['category'];
  explanation: string;
}

const ARABIC_ORTHO_RULES: OrthoRule[] = [
  {
    pattern: /(^|\s)الى(?=\s|[،.؛:؟!]|$)/g,
    replacement: '$1إلى',
    category: 'إملاء',
    explanation: 'حرف الجر (إلى) تُكتب همزته همزة قطع مكسورة تحت الألف.',
  },
  {
    pattern: /(^|\s)او(?=\s|[،.؛:؟!]|$)/g,
    replacement: '$1أو',
    category: 'إملاء',
    explanation: 'حرف العطف (أو) تُكتب همزته همزة قطع مفتوحة فوق الألف.',
  },
  {
    pattern: /(^|\s)حتي(?=\s|[،.؛:؟!]|$)/g,
    replacement: '$1حتى',
    category: 'إملاء',
    explanation: 'تُكتب (حتى) بالألف المقصورة لا بالياء المنقوطة.',
  },
  {
    pattern: /(^|\s)لدي(?=\s|[،.؛:؟!]|$)/g,
    replacement: '$1لدى',
    category: 'إملاء',
    explanation: 'الظرف (لدى) يُكتب بالألف المقصورة بدون نقطتين.',
  },
  {
    pattern: /(^|\s)علي(?=\s+(?:ال|هذا|هذه|ذلك|تلك|أن|ما|سبيل|الرغم|المستوى|نحو|أساس|ضوء))/g,
    replacement: '$1على',
    category: 'إملاء',
    explanation: 'حرف الجر (على) يُرسم بالألف المقصورة غير المنقوطة.',
  },
  {
    pattern: /\bاكاديمي(ة|ون|ين)?\b/g,
    replacement: 'أكاديمي$1',
    category: 'إملاء',
    explanation: 'لفظ (أكاديمي) يبدأ بهمزة قطع مفتوحة.',
  },
  {
    pattern: /\bانشاء(ات)?\b/g,
    replacement: 'إنشاء$1',
    category: 'إملاء',
    explanation: 'المصدر الرباعي (إنشاء) يبدأ بهمزة قطع مكسورة.',
  },
  {
    pattern: /\bانتاج(ية)?\b/g,
    replacement: 'إنتاج$1',
    category: 'إملاء',
    explanation: 'المصدر الرباعي (إنتاج) يبدأ بهمزة قطع مكسورة.',
  },
  {
    pattern: /\bاحصاء(ات|ي|ية)?\b/g,
    replacement: 'إحصاء$1',
    category: 'إملاء',
    explanation: 'المصدر الرباعي (إحصاء) يبدأ بهمزة قطع مكسورة.',
  },
  {
    pattern: /\bادار(ة|ي|ية)\b/g,
    replacement: 'إدار$1',
    category: 'إملاء',
    explanation: 'لفظ (إدارة) يبدأ بهمزة قطع مكسورة.',
  },
  {
    pattern: /\bإستراتيجي(ة|ات)?\b/g,
    replacement: 'استراتيجي$1',
    category: 'إملاء',
    explanation: 'أول الألف في (استراتيجية) همزة وصل غير مهموزة وفق قواعد الإملاء العربي.',
  },
  {
    pattern: /\bإستخدام\b/g,
    replacement: 'استخدام',
    category: 'إملاء',
    explanation: 'مصدر الفعل السداسي (استخدام) همزته همزة وصل لا قطع.',
  },
  {
    pattern: /\bإعتماد\b/g,
    replacement: 'اعتماد',
    category: 'إملاء',
    explanation: 'مصدر الفعل الخماسي (اعتماد) همزته همزة وصل لا قطع.',
  },
  {
    pattern: /\bإختيار\b/g,
    replacement: 'اختيار',
    category: 'إملاء',
    explanation: 'مصدر الفعل الخماسي (اختيار) همزته همزة وصل لا قطع.',
  },
  {
    pattern: /\bشئ\b/g,
    replacement: 'شيء',
    category: 'إملاء',
    explanation: 'تُكتب الهمزة المتطرفة في (شيء) على السطر بعد الياء الساكنة.',
  },
  {
    pattern: /\bمسؤلي(ة|ات)\b/g,
    replacement: 'مسؤولي$1',
    category: 'إملاء',
    explanation: 'الصواب في رسم الكلمة (مسؤولية) بواوين.',
  },
  {
    pattern: /\b(الدراس|الجامع|المعرف|المراجع|النتيج|البيئ|الطريق|العلمي|الاكاديمي|الأكاديمي|النظري|المنهجي|البحثي|الدولي|العربي|الأجنبي)ه(?=\s|[،.؛:؟!]|$)/g,
    replacement: '$1ة',
    category: 'إملاء',
    explanation: 'ضبط التاء المربوطة (ة) في الأسماء المؤنثة بدلاً من الهاء المهملة (ه).',
  },
];

/**
 * Deterministic Arabic orthographic & punctuation proofreader preserving footnote markers.
 */
export function proofreadArabicLocally(rawText: string): LinguisticCorrectionResult {
  let working = rawText;
  const corrections: LinguisticCorrectionItem[] = [];

  for (const rule of ARABIC_ORTHO_RULES) {
    const matches = working.match(rule.pattern);
    if (matches && matches.length > 0) {
      const sampleBefore = matches[0].trim();
      const updated = working.replace(rule.pattern, rule.replacement);
      if (updated !== working) {
        const sampleAfter = sampleBefore.replace(rule.pattern, rule.replacement).trim();
        corrections.push({
          original: sampleBefore,
          corrected: sampleAfter,
          category: rule.category,
          explanation: rule.explanation,
        });
        working = updated;
      }
    }
  }

  // Punctuation & spacing normalization in Arabic prose
  const beforePunct = working;
  working = working
    .replace(/([\u0600-\u06FF]),(\s|$)/g, '$1،$2')
    .replace(/([\u0600-\u06FF]);(\s|$)/g, '$1؛$2')
    .replace(/\s+([،.؛:؟!])/g, '$1')
    .replace(/([،؛:])([^\s\n»"٠-٩0-9()])/g, '$1 $2')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  if (working !== beforePunct) {
    corrections.push({
      original: 'تنسيق الفواصل والمسافات',
      corrected: 'فواصل عربية منضبطة (، ؛ .)',
      category: 'ترقيم',
      explanation: 'توحيد الفواصل العربية القياسية وإزالة الفراغات الزائدة قبل علامات الترقيم.',
    });
  }

  const penalty = Math.min(corrections.length * 4, 32);
  const score = Math.max(66, 98 - penalty);

  return {
    score,
    summary:
      corrections.length === 0
        ? 'النص سليم إملائياً ومنضبط الترقيم وفق قواعد اللغة العربية الفصحى.'
        : `تم رصد ومعالجة ${corrections.length} مواضع إملائية وترقيمية وفق قواعد اللغة العربية الرصينة.`,
    correctedContent: working,
    corrections,
    usedLocalFallback: true,
  };
}
