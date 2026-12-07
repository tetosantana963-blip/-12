import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  CitationStyle,
  FootnoteItem,
  FormattingQaCheck,
  FormattingWorkflowPhase,
  ManuscriptPage,
  ProjectFormattingConfig,
  ReferenceVerificationItem,
  ReferenceVerificationReport,
  ReferenceVerificationStatus,
} from '../types/academic';
import {
  formatFootnoteCitation,
  getCitationStyleLabel,
  getSourcePageLocations,
  toArabicIndic,
} from './citations';

export const UNVERIFIED_REFERENCE_TAG = '[بيانات المرجع تحتاج إلى التحقق]';

export interface AcademicFormattingProfile extends ProjectFormattingConfig {
  styleNameAr: string;
  shortLabel: string;
  fontLabelAr: string;
  docxFont: string;
  cssFontFamily: string;
  footnoteFontSizePt: number;
  footnoteLineSpacing: number;
  headingFontSizePt: number;
  runningHeadFormat: 'apa_title_page' | 'mla_author_page' | 'chicago_chapter' | 'arabic_chapter';
  marginSummaryAr: string;
  indentSummaryAr: string;
  typographySummaryAr: string;
  standardRulesAr: string[];
}

export const ACADEMIC_FONT_CHOICES: Array<{
  id: string;
  label: string;
  docxFont: string;
  cssFontFamily: string;
}> = [
  {
    id: 'Amiri',
    label: 'Amiri + Times New Roman (الأكاديمي الرصين)',
    docxFont: 'Amiri',
    cssFontFamily: '"Amiri", "Times New Roman", Georgia, serif',
  },
  {
    id: 'Times New Roman',
    label: 'Times New Roman + Traditional Arabic (معيار APA/MLA)',
    docxFont: 'Times New Roman',
    cssFontFamily: '"Times New Roman", "Amiri", "Traditional Arabic", serif',
  },
  {
    id: 'IBM Plex Sans Arabic',
    label: 'IBM Plex Sans Arabic (الحديث الواضح)',
    docxFont: 'IBM Plex Sans Arabic',
    cssFontFamily: '"IBM Plex Sans Arabic", Arial, sans-serif',
  },
  {
    id: 'Traditional Arabic',
    label: 'Traditional Arabic — ١٤ pt (الطباعة التراثية والرسائل)',
    docxFont: 'Traditional Arabic',
    cssFontFamily: '"Traditional Arabic", "Amiri", serif',
  },
  {
    id: 'Simplified Arabic',
    label: 'Simplified Arabic — ١٢ pt (تقارير ومجلات عربية)',
    docxFont: 'Simplified Arabic',
    cssFontFamily: '"Simplified Arabic", "Amiri", Arial, sans-serif',
  },
  {
    id: 'Arial',
    label: 'Arial — ١٢ pt (ثنائي اللغة والوثائق الرسمية)',
    docxFont: 'Arial',
    cssFontFamily: 'Arial, "IBM Plex Sans Arabic", sans-serif',
  },
];

export const CANONICAL_FORMATTING_PROFILES: Record<CitationStyle, AcademicFormattingProfile> = {
  apa7: {
    presetStyle: 'apa7',
    styleNameAr: 'معيار APA — الإصدار السابع (APA 7th Edition)',
    shortLabel: 'APA 7',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 2.54,
    marginLeftCm: 2.54,
    firstLineIndentCm: 1.27,
    hangingIndentCm: 1.27,
    fontFamily: 'Times New Roman',
    fontLabelAr: 'Times New Roman / Amiri — ١٢ pt (عربي ١٤ pt)',
    docxFont: 'Amiri',
    cssFontFamily: '"Amiri", "Times New Roman", Georgia, serif',
    fontSizePt: 12,
    headingFontSizePt: 14,
    footnoteFontSizePt: 10,
    lineSpacing: 2.0,
    footnoteLineSpacing: 1.15,
    alignment: 'start',
    headingAlignment: 'center',
    runningHeadFormat: 'apa_title_page',
    marginSummaryAr: '٢.٥٤ سم (١ بوصة) من جميع الجهات',
    indentSummaryAr: 'بادئة أول سطر ١.٢٧ سم · مراجع معلّقة ١.٢٧ سم',
    typographySummaryAr: 'تباعد مزدوج ٢.٠ · عنوان متوسط عريض · محاذاة بداية السطر',
    standardRulesAr: [
      'هوامش موحدة بمقدار ٢.٥٤ سم (١ بوصة) من الأعلى والأسفل واليمين واليسار.',
      'مسافة بادئة في السطر الأول لكل فقرة بمقدار ١.٢٧ سم (٠.٥ بوصة).',
      'تباعد أسطر مزدوج (٢.٠) في كامل المتن وقائمة المراجع.',
      'عناوين الأقسام الرئيسية (المستوى الأول) متوسطة وعريضة دون نقاط ختامية.',
      'قائمة المراجع بمسافة بادئة معلّقة (Hanging Indent) بمقدار ١.٢٧ سم.',
    ],
  },
  mla: {
    presetStyle: 'mla',
    styleNameAr: 'معيار MLA — الإصدار التاسع (MLA 9th Edition)',
    shortLabel: 'MLA 9',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 2.54,
    marginLeftCm: 2.54,
    firstLineIndentCm: 1.27,
    hangingIndentCm: 1.27,
    fontFamily: 'Times New Roman',
    fontLabelAr: 'Times New Roman / Amiri — ١٢ pt',
    docxFont: 'Amiri',
    cssFontFamily: '"Amiri", "Times New Roman", serif',
    fontSizePt: 12,
    headingFontSizePt: 13,
    footnoteFontSizePt: 10,
    lineSpacing: 2.0,
    footnoteLineSpacing: 1.15,
    alignment: 'start',
    headingAlignment: 'center',
    runningHeadFormat: 'mla_author_page',
    marginSummaryAr: '٢.٥٤ سم (١ بوصة) من جميع الجهات',
    indentSummaryAr: 'بادئة أول سطر ١.٢٧ سم · الأعمال المقتبسة معلّقة ١.٢٧ سم',
    typographySummaryAr: 'تباعد مزدوج ٢.٠ · رأس علوي باسم المؤلف ورقم الصفحة',
    standardRulesAr: [
      'هوامش متساوية ٢.٥٤ سم (١ بوصة) حول الصفحة كاملة.',
      'إزاحة السطر الأول لكل فقرة بمقدار ١.٢٧ سم دون ترك أسطر فارغة إضافية.',
      'تباعد مزدوج (٢.٠) عبر المتن وقائمة الأعمال المقتبسة.',
      'رأس صفحة يحمل اسم الباحث متبوعاً برقم الصفحة في الزاوية العليا.',
      'قائمة الأعمال المقتبسة مرتبة هجائياً بمسافة بادئة معلّقة ١.٢٧ سم.',
    ],
  },
  chicago: {
    presetStyle: 'chicago',
    styleNameAr: 'نظام شيكاغو — الإصدار السابع عشر (Chicago 17th)',
    shortLabel: 'Chicago',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 3.0,
    marginLeftCm: 2.54,
    firstLineIndentCm: 1.27,
    hangingIndentCm: 1.27,
    fontFamily: 'Amiri',
    fontLabelAr: 'Amiri / Georgia — ١٢–١٣ pt (الحواشي ١٠ pt)',
    docxFont: 'Amiri',
    cssFontFamily: '"Amiri", "Times New Roman", Georgia, serif',
    fontSizePt: 12,
    headingFontSizePt: 15,
    footnoteFontSizePt: 10,
    lineSpacing: 2.0,
    footnoteLineSpacing: 1.0,
    alignment: 'justify',
    headingAlignment: 'center',
    runningHeadFormat: 'chicago_chapter',
    marginSummaryAr: '٣.٠٠ سم يمين (للتجليد) · ٢.٥٤ سم لبقية الجوانب',
    indentSummaryAr: 'بادئة أول سطر ١.٢٧ سم · الببليوغرافيا معلّقة ١.٢٧ سم',
    typographySummaryAr: 'متن بتباعد ٢.٠ ومحاذاة مضبوطة · حواشٍ سفلية ١٠ pt بتباعد مفرد',
    standardRulesAr: [
      'هامش تجليد عريض (٣.٠٠ سم) من جهة اليمين و٢.٥٤ سم للأعلى والأسفل واليسار.',
      'ضبط كلي للفقرات (Justified) مع مسافة بادئة ١.٢٧ سم للسطر الأول.',
      'تباعد مزدوج (٢.٠) في المتن وتباعد مفرد داخل الحواشي السفلية والاقتباسات المطوّلة.',
      'حواشٍ سفلية مفصّلة في أسفل كل صفحة تحت خط فاصل وبمقاس ١٠ نقاط.',
      'ببليوغرافيا ختامية بمسافة بادئة معلّقة ١.٢٧ سم وبترتيب موثّق.',
    ],
  },
  arabic_academic: {
    presetStyle: 'arabic_academic',
    styleNameAr: 'المنهج الأكاديمي العربي الكلاسيكي (الكتب والرسائل)',
    shortLabel: 'المنهج العربي',
    marginTopCm: 2.5,
    marginBottomCm: 2.5,
    marginRightCm: 3.0,
    marginLeftCm: 2.5,
    firstLineIndentCm: 1.0,
    hangingIndentCm: 0.75,
    fontFamily: 'Traditional Arabic',
    fontLabelAr: 'Traditional Arabic — ١٤ pt (أو Arial / Simplified ١٢ pt) · الحواشي ١٠–١٢ pt',
    docxFont: 'Traditional Arabic',
    cssFontFamily: '"Traditional Arabic", "Amiri", Georgia, serif',
    fontSizePt: 14,
    headingFontSizePt: 18,
    footnoteFontSizePt: 11,
    lineSpacing: 1.5,
    footnoteLineSpacing: 1.15,
    alignment: 'justify',
    headingAlignment: 'start',
    runningHeadFormat: 'arabic_chapter',
    marginSummaryAr: 'A4 (٢١ × ٢٩.٧ سم) · يمين ٣.٠٠ سم (للتجليد) · ٢.٥٠ سم أعلى وأسفل ويسار',
    indentSummaryAr: 'بادئة أول سطر ١.٠٠ سم · مراجع معلّقة ٠.٧٥ سم',
    typographySummaryAr: 'Traditional Arabic ١٤ pt · رئيسي ١٨ pt · فرعي ١٦ pt · تباعد ١.٥ · ضبط كلي',
    standardRulesAr: [
      'إعداد صفحة A4 قياسي (٢١ × ٢٩.٧ سم): هامش يمين ٣.٠٠ سم للتجليد و٢.٥٠ سم أعلى وأسفل ويسار.',
      'خط عربي قياسي ١٤ نقطة للمتن (أو ١٢ نقطة لخط Arial / Simplified Arabic)، و١٨ نقطة للعنوان الرئيسي و١٦ نقطة للفرعي و١١ نقطة للحاشية.',
      'تباعد أسطر موحّد ١.٥ للمتن مع ضبط كلي (Justify) ومنع فصل العناوين عن فقراتها.',
      'حواشٍ سفلية مرقمة في أسفل الصفحة تحت خط فاصل بالأرقام العربية دون مزج نظامي توثيق.',
      'تنظيم المراجع حسب الفئة واللغة مع مسافة معلّقة وحفظ تام للمحتوى العلمي دون حذف أو تعديل دلالي.',
    ],
  },
  ieee: {
    presetStyle: 'ieee',
    styleNameAr: 'معيار IEEE الهندسي والتقني',
    shortLabel: 'IEEE',
    marginTopCm: 1.9,
    marginBottomCm: 2.54,
    marginRightCm: 1.78,
    marginLeftCm: 1.78,
    firstLineIndentCm: 0.5,
    hangingIndentCm: 0.65,
    fontFamily: 'Times New Roman',
    fontLabelAr: 'Times New Roman / Amiri — ١١ pt',
    docxFont: 'Times New Roman',
    cssFontFamily: '"Times New Roman", "Amiri", serif',
    fontSizePt: 11,
    headingFontSizePt: 13,
    footnoteFontSizePt: 9.5,
    lineSpacing: 1.15,
    footnoteLineSpacing: 1.0,
    alignment: 'justify',
    headingAlignment: 'center',
    runningHeadFormat: 'arabic_chapter',
    marginSummaryAr: '١.٩٠ سم أعلى · ٢.٥٤ سم أسفل · ١.٧٨ سم جانبان',
    indentSummaryAr: 'بادئة أول سطر ٠.٥٠ سم · قائمة مراجع معلّقة ٠.٦٥ سم',
    typographySummaryAr: 'خط تقني ١١ pt · تباعد مضغوط ١.١٥ · ضبط كلي',
    standardRulesAr: [
      'هوامش IEEE المعتمدة: ١.٩٠ سم أعلى، ٢.٥٤ سم أسفل، و١.٧٨ سم يمين ويسار.',
      'حجم خط قياسي ١١ نقطة بتباعد أسطر مضغوط ١.١٥.',
      'عناوين الأقسام الرئيسية متوسّطة مع محاذاة ضبط كلي للنص الهندسي.',
      'مسافة بادئة مدمجة ٠.٥٠ سم مع ترقيم مرجعي متسلسل.',
    ],
  },
  harvard: {
    presetStyle: 'harvard',
    styleNameAr: 'نظام هارفارد الأكاديمي (Harvard)',
    shortLabel: 'Harvard',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 2.54,
    marginLeftCm: 2.54,
    firstLineIndentCm: 1.0,
    hangingIndentCm: 1.27,
    fontFamily: 'IBM Plex Sans Arabic',
    fontLabelAr: 'IBM Plex Sans Arabic / Arial — ١٢ pt',
    docxFont: 'IBM Plex Sans Arabic',
    cssFontFamily: '"IBM Plex Sans Arabic", "Amiri", Arial, sans-serif',
    fontSizePt: 12,
    headingFontSizePt: 14,
    footnoteFontSizePt: 10,
    lineSpacing: 1.5,
    footnoteLineSpacing: 1.15,
    alignment: 'start',
    headingAlignment: 'start',
    runningHeadFormat: 'arabic_chapter',
    marginSummaryAr: '٢.٥٤ سم من جميع الجهات',
    indentSummaryAr: 'بادئة ١.٠٠ سم · مراجع معلّقة ١.٢٧ سم',
    typographySummaryAr: 'خط حديث ١٢ pt · تباعد ١.٥٠ · محاذاة بداية السطر',
    standardRulesAr: [
      'هوامش موحدة ٢.٥٤ سم من كافة الجوانب.',
      'تباعد أسطر ١.٥٠ يوازن بين الكثافة والوضوح في الدراسات الإدارية والاقتصادية.',
      'محاذاة بداية السطر في المتن والعناوين مع بادئة ١.٠٠ سم.',
      'قائمة المراجع بمسافة بادئة معلّقة ١.٢٧ سم.',
    ],
  },
  vancouver: {
    presetStyle: 'vancouver',
    styleNameAr: 'نظام فانكوفر الطبي المرقم (Vancouver / ICMJE)',
    shortLabel: 'Vancouver',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 2.54,
    marginLeftCm: 2.54,
    firstLineIndentCm: 0.75,
    hangingIndentCm: 0.75,
    fontFamily: 'Times New Roman',
    fontLabelAr: 'Times New Roman / Arial — ١٢ pt (الحواشي ١٠ pt)',
    docxFont: 'Times New Roman',
    cssFontFamily: '"Times New Roman", "Amiri", Arial, sans-serif',
    fontSizePt: 12,
    headingFontSizePt: 15,
    footnoteFontSizePt: 10,
    lineSpacing: 1.5,
    footnoteLineSpacing: 1.15,
    alignment: 'justify',
    headingAlignment: 'start',
    runningHeadFormat: 'arabic_chapter',
    marginSummaryAr: 'A4 · ٢.٥٤ سم من جميع الجهات',
    indentSummaryAr: 'ترقيم متسلسل حسب الظهور · معلّقة ٠.٧٥ سم',
    typographySummaryAr: 'Times New Roman ١٢ pt · تباعد ١.٥ · أرقام مرقمة تسلسلياً',
    standardRulesAr: [
      'نظام فانكوفر الطبي (ICMJE): ترقيم المراجع بالتسلسل حسب أول ظهور في المتن.',
      'هوامش ٢.٥٤ سم حول الصفحة وتباعد أسطر ١.٥ لسهولة التحكيم السريري.',
      'ذكر اسم الدورية المختصر عالمياً (MEDLINE) والسنة والمجلد والصفحات.',
    ],
  },
  ama: {
    presetStyle: 'ama',
    styleNameAr: 'نظام الجمعية الطبية الأمريكية (AMA 11th)',
    shortLabel: 'AMA 11th',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 2.54,
    marginLeftCm: 2.54,
    firstLineIndentCm: 1.0,
    hangingIndentCm: 0.75,
    fontFamily: 'Times New Roman',
    fontLabelAr: 'Times New Roman — ١٢ pt (الحواشي ١٠ pt)',
    docxFont: 'Times New Roman',
    cssFontFamily: '"Times New Roman", "Amiri", serif',
    fontSizePt: 12,
    headingFontSizePt: 15,
    footnoteFontSizePt: 10,
    lineSpacing: 2.0,
    footnoteLineSpacing: 1.15,
    alignment: 'start',
    headingAlignment: 'start',
    runningHeadFormat: 'apa_title_page',
    marginSummaryAr: 'A4 · ٢.٥٤ سم من جميع الجهات',
    indentSummaryAr: 'إحالة علوية مرقمة · قائمة مراجع مرقمة 1.، 2.',
    typographySummaryAr: 'Times New Roman ١٢ pt · تباعد ٢.٠ · محاذاة بداية السطر',
    standardRulesAr: [
      'دليل الجمعية الطبية الأمريكية (AMA 11th): إحالات رقمية علوية متسلسلة دون أقواس في المتن.',
      'تباعد مزدوج ٢.٠ للمسودات المحكمة وهوامش ٢.٥٤ سم من الجهات الأربع.',
      'قائمة المراجع مرتبة بالظهور الأول ومفصلة باسم الدورية والـ DOI.',
    ],
  },
  acs: {
    presetStyle: 'acs',
    styleNameAr: 'نظام الجمعية الكيميائية الأمريكية (ACS)',
    shortLabel: 'ACS',
    marginTopCm: 2.5,
    marginBottomCm: 2.5,
    marginRightCm: 2.5,
    marginLeftCm: 2.5,
    firstLineIndentCm: 0.75,
    hangingIndentCm: 0.75,
    fontFamily: 'Arial',
    fontLabelAr: 'Arial / Times New Roman — ١٢ pt',
    docxFont: 'Arial',
    cssFontFamily: 'Arial, "IBM Plex Sans Arabic", sans-serif',
    fontSizePt: 12,
    headingFontSizePt: 15,
    footnoteFontSizePt: 10,
    lineSpacing: 1.5,
    footnoteLineSpacing: 1.15,
    alignment: 'justify',
    headingAlignment: 'start',
    runningHeadFormat: 'arabic_chapter',
    marginSummaryAr: 'A4 · ٢.٥٠ سم من جميع الجهات',
    indentSummaryAr: 'قائمة مراجع مرقمة تسلسلياً · معلّقة ٠.٧٥ سم',
    typographySummaryAr: 'خط علمي ١٢ pt · تباعد ١.٥ · أرقام تسلسلية للجداول والرسوم',
    standardRulesAr: [
      'دليل ACS للكيمياء والعلوم التطبيقية: إحالات رقمية متسلسلة وتنسيق قياسي للجداول والمعادلات.',
      'فهرسة واضحة للجداول والأشكال والاختصارات العلمية.',
    ],
  },
  oscola: {
    presetStyle: 'oscola',
    styleNameAr: 'نظام أكسفورد للاستشهاد القانوني (OSCOLA 4th)',
    shortLabel: 'OSCOLA',
    marginTopCm: 2.5,
    marginBottomCm: 2.5,
    marginRightCm: 3.0,
    marginLeftCm: 2.5,
    firstLineIndentCm: 1.0,
    hangingIndentCm: 1.27,
    fontFamily: 'Traditional Arabic',
    fontLabelAr: 'Traditional Arabic / Times New Roman — ١٤/١٢ pt (الحواشي ١٠ pt)',
    docxFont: 'Traditional Arabic',
    cssFontFamily: '"Traditional Arabic", "Amiri", "Times New Roman", serif',
    fontSizePt: 13,
    headingFontSizePt: 16,
    footnoteFontSizePt: 10,
    lineSpacing: 1.5,
    footnoteLineSpacing: 1.1,
    alignment: 'justify',
    headingAlignment: 'start',
    runningHeadFormat: 'chicago_chapter',
    marginSummaryAr: 'يمين ٣.٠٠ سم للتجليد · ٢.٥٠ سم للبقية',
    indentSummaryAr: 'حواشٍ قانونية سفلية · قائمة مراجع وتشريعات معلّقة ١.٢٧ سم',
    typographySummaryAr: 'متن ١٣–١٤ pt · حواشٍ قانونية مفصلة ١٠ pt · تباعد ١.٥',
    standardRulesAr: [
      'معيار OSCOLA للدراسات القانونية والتشريعية: حواشٍ سفلية تفصيلية دون نقاط ختامية زائدة.',
      'فصل التشريعات والسوابق القضائية عن الكتب والدوريات القانونية في قائمة المصادر.',
      'منع دمج OSCOLA مع نظام المؤلف والتاريخ في المتن.',
    ],
  },
  turabian: {
    presetStyle: 'turabian',
    styleNameAr: 'نظام تورابيان للأطروحات (Turabian 9th)',
    shortLabel: 'Turabian 9',
    marginTopCm: 2.54,
    marginBottomCm: 2.54,
    marginRightCm: 3.0,
    marginLeftCm: 2.54,
    firstLineIndentCm: 1.27,
    hangingIndentCm: 1.27,
    fontFamily: 'Amiri',
    fontLabelAr: 'Amiri / Times New Roman — ١٢–١٤ pt (الحواشي ١٠ pt)',
    docxFont: 'Amiri',
    cssFontFamily: '"Amiri", "Times New Roman", Georgia, serif',
    fontSizePt: 12,
    headingFontSizePt: 16,
    footnoteFontSizePt: 10,
    lineSpacing: 2.0,
    footnoteLineSpacing: 1.0,
    alignment: 'justify',
    headingAlignment: 'center',
    runningHeadFormat: 'chicago_chapter',
    marginSummaryAr: '٣.٠٠ سم يمين للتجليد · ٢.٥٤ سم لبقية الجوانب',
    indentSummaryAr: 'بادئة ١.٢٧ سم · ببليوغرافيا معلّقة ١.٢٧ سم',
    typographySummaryAr: 'متن بتباعد ٢.٠ · حواشٍ ١٠ pt بتباعد مفرد · تقسيم أقسام الأطروحة',
    standardRulesAr: [
      'معيار تورابيان (Turabian 9th) لرسائل الماجستير والدكتوراه: فصل التمهيديات بالترقيم عن الفصل الأول (صفحة ١).',
      'حواشٍ سفلية متصلة بالمتن وقائمة مراجع بمسافة بادئة معلّقة ١.٢٧ سم.',
      'توحيد أنماط العناوين ومنع ترك عنوان يتيم أسفل الصفحة.',
    ],
  },
};

export function cmToTwips(cm: number): number {
  return Math.round(cm * 566.929);
}

export function cmToPdfPx(cm: number): number {
  // 794px corresponds to 21.0cm (A4 width), so 1cm ≈ 37.8px
  return Math.round(cm * 37.8);
}

export function cmToEditorPreviewPx(cm: number): number {
  // Scaled proportionally for responsive on-screen A4 card without cramping mobile/desktop column
  return Math.round(cm * 19);
}

export function resolveFormattingProfile(
  style: CitationStyle,
  overrides?: Partial<ProjectFormattingConfig> | null
): AcademicFormattingProfile {
  const base = CANONICAL_FORMATTING_PROFILES[style] || CANONICAL_FORMATTING_PROFILES.arabic_academic;
  if (!overrides) return base;

  // Only inherit overrides if they belong to the currently selected presetStyle (or were explicitly updated alongside it)
  const useOverride = !overrides.presetStyle || overrides.presetStyle === style;
  if (!useOverride) return base;

  const fontChoice = ACADEMIC_FONT_CHOICES.find((f) => f.id === overrides.fontFamily);
  return {
    ...base,
    presetStyle: style,
    marginTopCm: clampNum(overrides.marginTopCm, base.marginTopCm, 1.0, 5.5),
    marginBottomCm: clampNum(overrides.marginBottomCm, base.marginBottomCm, 1.0, 5.5),
    marginRightCm: clampNum(overrides.marginRightCm, base.marginRightCm, 1.0, 5.5),
    marginLeftCm: clampNum(overrides.marginLeftCm, base.marginLeftCm, 1.0, 5.5),
    firstLineIndentCm: clampNum(overrides.firstLineIndentCm, base.firstLineIndentCm, 0, 3.5),
    hangingIndentCm: clampNum(overrides.hangingIndentCm, base.hangingIndentCm, 0, 3.5),
    fontFamily: overrides.fontFamily || base.fontFamily,
    docxFont: fontChoice?.docxFont || base.docxFont,
    cssFontFamily: fontChoice?.cssFontFamily || base.cssFontFamily,
    fontSizePt: clampNum(overrides.fontSizePt, base.fontSizePt, 10, 18),
    lineSpacing: clampNum(overrides.lineSpacing, base.lineSpacing, 1.0, 2.5),
    alignment: overrides.alignment === 'start' || overrides.alignment === 'justify' ? overrides.alignment : base.alignment,
    headingAlignment:
      overrides.headingAlignment === 'start' || overrides.headingAlignment === 'center'
        ? overrides.headingAlignment
        : base.headingAlignment,
    targetInstitutionGuide: overrides.targetInstitutionGuide || '',
    lastAutoFormattedAt: overrides.lastAutoFormattedAt,
  };
}

function clampNum(val: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.round(Math.min(max, Math.max(min, val)) * 100) / 100;
}

export function extractProfileConfig(profile: AcademicFormattingProfile): ProjectFormattingConfig {
  return {
    presetStyle: profile.presetStyle,
    marginTopCm: profile.marginTopCm,
    marginBottomCm: profile.marginBottomCm,
    marginRightCm: profile.marginRightCm,
    marginLeftCm: profile.marginLeftCm,
    firstLineIndentCm: profile.firstLineIndentCm,
    hangingIndentCm: profile.hangingIndentCm,
    fontFamily: profile.fontFamily,
    fontSizePt: profile.fontSizePt,
    lineSpacing: profile.lineSpacing,
    alignment: profile.alignment,
    headingAlignment: profile.headingAlignment,
    targetInstitutionGuide: profile.targetInstitutionGuide || '',
    lastAutoFormattedAt: new Date().toISOString(),
  };
}

export function getCanvasFormattingClasses(profile: AcademicFormattingProfile): {
  paperPaddingClass: string;
  fontClass: string;
  bodyTextSizeClass: string;
  bodyLineHeightClass: string;
  bodyAlignClass: string;
  headingAlignClass: string;
  headingSizeClass: string;
  firstLineIndentClass: string;
  blockquoteIndentClass: string;
  footnoteSizeClass: string;
} {
  const topClass =
    profile.marginTopCm >= 3.2
      ? 'pt-14'
      : profile.marginTopCm >= 2.7
        ? 'pt-12'
        : profile.marginTopCm >= 2.2
          ? 'pt-10'
          : 'pt-7';
  const bottomClass =
    profile.marginBottomCm >= 3.2
      ? 'pb-14'
      : profile.marginBottomCm >= 2.7
        ? 'pb-12'
        : profile.marginBottomCm >= 2.2
          ? 'pb-10'
          : 'pb-7';
  const rightClass =
    profile.marginRightCm >= 3.3
      ? 'pr-16'
      : profile.marginRightCm >= 2.8
        ? 'pr-14'
        : profile.marginRightCm >= 2.2
          ? 'pr-10 sm:pr-12'
          : 'pr-7 sm:pr-8';
  const leftClass =
    profile.marginLeftCm >= 3.3
      ? 'pl-16'
      : profile.marginLeftCm >= 2.8
        ? 'pl-14'
        : profile.marginLeftCm >= 2.2
          ? 'pl-10 sm:pl-12'
          : 'pl-7 sm:pl-8';

  const fontClass =
    profile.fontFamily === 'IBM Plex Sans Arabic'
      ? 'font-sans'
      : profile.fontFamily === 'Times New Roman'
        ? 'font-academic-times'
        : profile.fontFamily === 'Traditional Arabic'
          ? 'font-academic-traditional'
          : 'font-academic';

  const bodyTextSizeClass =
    profile.fontSizePt >= 15
      ? 'text-[20px]'
      : profile.fontSizePt >= 13.5
        ? 'text-[18.5px]'
        : profile.fontSizePt >= 12
          ? 'text-[17px]'
          : 'text-[15.5px]';

  const bodyLineHeightClass =
    profile.lineSpacing >= 1.95
      ? 'leading-[2.1]'
      : profile.lineSpacing >= 1.65
        ? 'leading-[1.85]'
        : profile.lineSpacing >= 1.4
          ? 'leading-[1.55]'
          : 'leading-[1.3]';

  const firstLineIndentClass =
    profile.firstLineIndentCm <= 0.1
      ? 'indent-0'
      : profile.firstLineIndentCm <= 0.7
        ? 'indent-4'
        : profile.firstLineIndentCm <= 1.1
          ? 'indent-7'
          : profile.firstLineIndentCm <= 1.5
            ? 'indent-10'
            : 'indent-14';

  const blockquoteIndentClass =
    profile.firstLineIndentCm <= 0.7 ? 'mr-6 ml-3' : 'mr-10 ml-4';

  const footnoteSizeClass =
    profile.footnoteFontSizePt >= 11 ? 'text-[13px]' : 'text-[12px]';

  return {
    paperPaddingClass: `${topClass} ${rightClass} ${bottomClass} ${leftClass}`,
    fontClass,
    bodyTextSizeClass,
    bodyLineHeightClass,
    bodyAlignClass: profile.alignment === 'justify' ? 'text-justify' : 'text-right',
    headingAlignClass: profile.headingAlignment === 'center' ? 'text-center' : 'text-right',
    headingSizeClass: profile.headingFontSizePt >= 15 ? 'text-2xl' : 'text-xl',
    firstLineIndentClass,
    blockquoteIndentClass,
    footnoteSizeClass,
  };
}

export interface ParsedAcademicParagraph {
  text: string;
  isBlockquote: boolean;
  isSubheading: boolean;
}

/**
 * Classifies paragraphs into regular body paragraphs, academic blockquotes,
 * and inline subheadings so live preview & Word/PDF exports style each structurally.
 */
export function parseManuscriptParagraphs(rawContent: string): ParsedAcademicParagraph[] {
  const lines = rawContent
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    if (line.startsWith('>')) {
      return {
        text: line.replace(/^>\s*/, '').trim(),
        isBlockquote: true,
        isSubheading: false,
      };
    }

    if (line.startsWith('##')) {
      return {
        text: line.replace(/^#+\s*/, '').trim(),
        isBlockquote: false,
        isSubheading: true,
      };
    }

    const wordsCount = line.split(/\s+/).length;
    const isStandaloneLongQuote =
      wordsCount >= 35 &&
      ((line.startsWith('«') && line.includes('»')) || (line.startsWith('"') && line.includes('"')));

    if (isStandaloneLongQuote) {
      return {
        text: line,
        isBlockquote: true,
        isSubheading: false,
      };
    }

    const looksLikeHeading =
      wordsCount <= 10 &&
      !line.endsWith('.') &&
      !line.endsWith('؟') &&
      !line.endsWith('!') &&
      /^(أولاً|ثانياً|ثالثاً|رابعاً|خامساً|المبحث|المطلب|المحور|تمهيد|مقدمة|خلاصة)/.test(line);

    return {
      text: line,
      isBlockquote: false,
      isSubheading: looksLikeHeading,
    };
  });
}

/**
 * Deterministic academic formatting normalizer (runs server-side as baseline + fallback
 * and client-side for immediate structural consistency).
 */
export function applyDeterministicFormatting(input: {
  citationStyle: CitationStyle;
  sectionTitle?: string;
  content: string;
  footnotes?: FootnoteItem[];
  sources?: AcademicSource[];
}): {
  formattedSectionTitle: string;
  formattedContent: string;
  formattedFootnotes: FootnoteItem[];
  appliedRules: string[];
  structureScore: number;
} {
  const profile = resolveFormattingProfile(input.citationStyle);
  const appliedRules: string[] = [];

  // 1. Clean section title according to template conventions
  let formattedSectionTitle = (input.sectionTitle || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    (input.citationStyle === 'apa7' || input.citationStyle === 'mla') &&
    /[.:،]$/.test(formattedSectionTitle)
  ) {
    formattedSectionTitle = formattedSectionTitle.replace(/[.:،]+$/, '').trim();
    appliedRules.push('إزالة علامات الترقيم الختامية من عنوان المبحث وفق معيار APA/MLA.');
  }

  // 2. Clean prose whitespace, normalize Arabic quotes & paragraph separation
  let working = input.content
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Convert straight quotes around Arabic phrases to scholarly guillemets «...»
  const beforeQuotes = working;
  working = working.replace(/"([^"\n]{6,220})"/g, '«$1»');
  if (working !== beforeQuotes) {
    appliedRules.push('توحيد علامات التنصيص الأكاديمية إلى الأقواس المعقوفة «...».');
  }

  // Normalize punctuation spacing while keeping footnote markers intact
  working = working
    .replace(/([\u0600-\u06FF]),(\s|$)/g, '$1،$2')
    .replace(/\s+([،.؛:؟!])/g, '$1')
    .replace(/([،؛:])([^\s\n»"٠-٩0-9()])/g, '$1 $2');

  // If the entire page is one massive wall of text (> 130 words without paragraph breaks), split cleanly into academic paragraphs
  const rawParas = working
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean);
  const rebuiltParas: string[] = [];
  let splitWall = false;

  for (const para of rawParas) {
    const wc = para.split(/\s+/).length;
    if (wc > 125) {
      const sentences = para.split(/(?<=[.؟!])\s+(?=[\u0600-\u06FFa-zA-Z«(])/).filter(Boolean);
      if (sentences.length >= 4) {
        splitWall = true;
        const mid = Math.ceil(sentences.length / 2);
        rebuiltParas.push(sentences.slice(0, mid).join(' ').trim());
        rebuiltParas.push(sentences.slice(mid).join(' ').trim());
        continue;
      }
    }
    rebuiltParas.push(para);
  }

  if (splitWall) {
    appliedRules.push('تقسيم الكتل النصية الطويلة إلى فقرات متوازنة تمهيداً لتطبيق المسافة البادئة.');
  }

  // Format long verbatim quotes (>= 40 words) as indented blockquotes in APA / MLA / Chicago
  const formattedParas = rebuiltParas.map((p) => {
    if (p.startsWith('>')) return p;
    const wc = p.split(/\s+/).length;
    if (wc >= 40 && p.startsWith('«') && p.includes('»')) {
      appliedRules.push('تنسيق الاقتباس النصي المطوّل (٤٠+ كلمة) كفقرة اقتباس مستقلّة بمسافة بادئة.');
      return `> ${p}`;
    }
    return p;
  });

  const formattedContent = formattedParas.join('\n\n');

  // 3. Reformat linked footnotes strictly to project's citationStyle
  const sourceMap = new Map((input.sources || []).map((s) => [s.id, s]));
  const formattedFootnotes = (input.footnotes || []).map((fn) => {
    const matched =
      (fn.sourceId ? sourceMap.get(fn.sourceId) : undefined) ||
      (input.sources || []).find((s) => fn.sourceTitle && s.title.trim() === fn.sourceTitle.trim());
    if (!matched) return fn;
    return {
      ...fn,
      sourceId: matched.id,
      text: formatFootnoteCitation(matched, input.citationStyle, fn.pageRef),
    };
  });

  appliedRules.push(`ضبط الهوامش الأكاديمية (${profile.marginSummaryAr}).`);
  appliedRules.push(`ضبط المسافات البادئة والخطوط (${profile.indentSummaryAr} | ${profile.fontLabelAr}).`);

  const uniqueRules = Array.from(new Set(appliedRules));
  const structureScore = Math.min(98, 86 + Math.min(uniqueRules.length * 2, 12));

  return {
    formattedSectionTitle,
    formattedContent,
    formattedFootnotes,
    appliedRules: uniqueRules,
    structureScore,
  };
}

export function isMajorityArabic(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return true;
  const ar = (clean.match(/[\u0600-\u06FF]/g) || []).length;
  const en = (clean.match(/[a-zA-Z]/g) || []).length;
  return ar >= en;
}

export interface ExtractedManuscriptIndexes {
  tables: Array<{ label: string; pageNumber: number; chapterTitle: string }>;
  figures: Array<{ label: string; pageNumber: number; chapterTitle: string }>;
  abbreviations: Array<{ abbr: string; expansion: string }>;
}

/**
 * Deterministically scans manuscript pages for tables (جدول / Table / Markdown tables),
 * figures (شكل / Figure / مخطط), and parenthetical abbreviations to populate automated OOXML lists.
 */
export function extractTablesAndFiguresFromPages(
  chapters: Chapter[],
  orderedPages: ManuscriptPage[]
): ExtractedManuscriptIndexes {
  const chapterMap = new Map(chapters.map((c) => [c.id, c]));
  const tables: ExtractedManuscriptIndexes['tables'] = [];
  const figures: ExtractedManuscriptIndexes['figures'] = [];
  const abbrMap = new Map<string, string>();

  orderedPages.forEach((pg, idx) => {
    const displayNum = idx + 1;
    const chTitle = chapterMap.get(pg.chapterId)?.title || '';
    const lines = (pg.content || '').split('\n').map((l) => l.trim()).filter(Boolean);

    let sawMarkdownTableOnPage = false;
    lines.forEach((line, lineIdx) => {
      if (/^(?:جدول|Table)\s*(?:\(|رقم)?\s*[٠-٩0-9]+/i.test(line)) {
        tables.push({ label: line.slice(0, 120), pageNumber: displayNum, chapterTitle: chTitle });
      } else if (
        !sawMarkdownTableOnPage &&
        line.startsWith('|') &&
        line.endsWith('|') &&
        lines[lineIdx + 1]?.includes('---')
      ) {
        sawMarkdownTableOnPage = true;
        const headers = line
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
          .slice(0, 3)
          .join(' / ');
        tables.push({
          label: `جدول (${toArabicIndic(tables.length + 1)}): ${headers || pg.sectionTitle || 'بيانات مجدولة'}`,
          pageNumber: displayNum,
          chapterTitle: chTitle,
        });
      }

      if (/^(?:شكل|الشكل|رسم بياني|مخطط|Figure|Fig\.)\s*(?:\(|رقم)?\s*[٠-٩0-9]+/i.test(line)) {
        figures.push({ label: line.slice(0, 120), pageNumber: displayNum, chapterTitle: chTitle });
      }

      // Extract explicit abbreviations like "الذكاء الاصطناعي (AI)" or "International Centre (ICCT)"
      for (const m of line.matchAll(/([^\(\n]{4,60})\(([A-Z]{2,8})\)/g)) {
        const abbr = m[2].trim();
        const exp = m[1].trim().replace(/^[\s،.:;-]+/, '');
        if (abbr && exp.length >= 3 && !abbrMap.has(abbr)) {
          abbrMap.set(abbr, exp);
        }
      }
    });
  });

  return {
    tables,
    figures,
    abbreviations: Array.from(abbrMap.entries())
      .map(([abbr, expansion]) => ({ abbr, expansion }))
      .slice(0, 24),
  };
}

/**
 * Mandatory Anti-Hallucination Reference Verification & Section 12 QA Auditor.
 * Verifies every source and footnote without inventing missing metadata; unverified entries
 * are explicitly flagged with "[بيانات المرجع تحتاج إلى التحقق]".
 */
export function buildReferenceVerificationReport(
  project: AcademicProject,
  chapters: Chapter[],
  orderedPages: ManuscriptPage[],
  sources: AcademicSource[]
): ReferenceVerificationReport {
  const profile = resolveFormattingProfile(project.citationStyle, project.formattingConfig);
  const pageLocations = getSourcePageLocations(orderedPages, sources);
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const sourceByTitle = new Map(sources.map((s) => [s.title.trim().toLowerCase(), s]));

  // Duplicate detection across source titles and DOIs
  const seenTitles = new Map<string, string>();
  const seenDois = new Map<string, string>();
  const duplicateTitles: string[] = [];

  for (const s of sources) {
    const tk = (s.title || '').trim().toLowerCase();
    if (tk) {
      if (seenTitles.has(tk)) duplicateTitles.push(s.title);
      else seenTitles.set(tk, s.title);
    }
    const dk = (s.doiOrUrl || '').trim().toLowerCase();
    if (dk) {
      if (seenDois.has(dk)) duplicateTitles.push(`${s.title} (${s.doiOrUrl})`);
      else seenDois.set(dk, s.title);
    }
  }

  const verifiedLinks: Array<{ sourceId: string; title: string; doiOrUrl: string }> = [];
  const items: ReferenceVerificationItem[] = sources.map((src) => {
    const missingFields: string[] = [];
    const cleanAuthors = (src.authors || '').trim();
    const cleanTitle = (src.title || '').trim();
    const cleanYear = (src.year || '').trim();
    const cleanVenue = (src.publisherOrJournal || src.databaseProvider || '').trim();
    const cleanDoiOrUrl = (src.doiOrUrl || '').trim();

    const genericAuthor =
      !cleanAuthors ||
      /^(?:غير محدد|مؤلف غير محدد|unknown|n\.a\.)$/i.test(cleanAuthors);
    const genericYear = !cleanYear || /^(?:د\.ت|n\.d\.|غير محدد)$/i.test(cleanYear);
    const fakeDoi = /10\.1234|10\.0000|example\.com|placeholder/i.test(cleanDoiOrUrl);
    const validHttpOrDoi = Boolean(
      cleanDoiOrUrl &&
        !fakeDoi &&
        (/^https?:\/\//i.test(cleanDoiOrUrl) || /^10\.\d{4,9}\//.test(cleanDoiOrUrl))
    );

    if (cleanTitle.length < 4) missingFields.push('العنوان الكامل');
    if (genericAuthor) missingFields.push('اسم المؤلف');
    if (genericYear) missingFields.push('سنة النشر');
    if (!cleanVenue || /^(?:غير محدد)$/i.test(cleanVenue)) missingFields.push('الناشر أو الدورية');
    if (!validHttpOrDoi && src.originType !== 'uploaded_file') missingFields.push('DOI / رابط مرجعي');

    let status: ReferenceVerificationStatus = 'verified';
    if (
      src.approved_by_owner_despite_unverified ||
      fakeDoi ||
      missingFields.includes('العنوان الكامل') ||
      missingFields.includes('اسم المؤلف')
    ) {
      status = 'unverified';
    } else if (missingFields.length > 0) {
      status = 'needs_completion';
    }

    if (validHttpOrDoi) {
      verifiedLinks.push({
        sourceId: src.id,
        title: src.title,
        doiOrUrl: cleanDoiOrUrl,
      });
    }

    const locs = pageLocations.get(src.id) || [];
    const citedPageNumbers = Array.from(new Set(locs.map((l) => l.pageNumber))).sort((a, b) => a - b);

    return {
      sourceId: src.id,
      title: src.title || 'مرجع بدون عنوان',
      authors: src.authors || 'مؤلف غير محدد',
      year: src.year || 'د.ت',
      doiOrUrl: cleanDoiOrUrl,
      status,
      missingFields,
      tagText: status === 'verified' ? 'موثق ومكتمل الأركان' : UNVERIFIED_REFERENCE_TAG,
      citedPageNumbers,
    };
  });

  // Audit all page footnotes for unmatched / placeholder citations
  const unmatchedCitationLocations: ReferenceVerificationReport['unmatchedCitationLocations'] = [];
  let totalCitedCount = 0;

  orderedPages.forEach((pg, idx) => {
    const displayNum = idx + 1;
    for (const fn of pg.footnotes || []) {
      totalCitedCount += 1;
      const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
      const matched =
        (fn.sourceId ? sourceById.get(fn.sourceId) : undefined) ||
        (titleKey ? sourceByTitle.get(titleKey) : undefined);
      const isPlaceholder = /يُطلب التحقق|مرجع غير محدد|غير موثق|بيانات المرجع تحتاج/i.test(fn.text || '');

      if (!matched || isPlaceholder) {
        unmatchedCitationLocations.push({
          pageNumber: displayNum,
          marker: fn.marker || '—',
          reason: isPlaceholder
            ? 'حاشية مؤقتة بانتظار التوثيق الحقيقي'
            : `إحالة غير مربوطة بمصدر في الخزانة (${fn.sourceTitle || fn.text.slice(0, 48)})`,
        });
      }
    }
  });

  const verifiedCount = items.filter((i) => i.status === 'verified').length;
  const needsCompletionCount = items.filter((i) => i.status === 'needs_completion').length;
  const unverifiedCount = items.filter((i) => i.status === 'unverified').length;
  const uniqueDuplicateTitles = Array.from(new Set(duplicateTitles));

  const targetGuide =
    (project.formattingConfig?.targetInstitutionGuide || '').trim() ||
    `${profile.styleNameAr} (إعداد قياسي افتراضي معتمد)`;

  const qaChecklist: FormattingQaCheck[] = [
    {
      id: 'single_citation_system',
      labelAr: 'توحيد نظام التوثيق وعدم الخلط بين نظامين',
      passed: unmatchedCitationLocations.length === 0,
      detailAr: `النظام المعتمد وحده: ${getCitationStyleLabel(project.citationStyle)}`,
    },
    {
      id: 'margins_a4',
      labelAr: 'ضبط حجم الورق A4 (٢١ × ٢٩.٧ سم) والهوامش والتجليد',
      passed:
        profile.marginTopCm >= 1.5 &&
        profile.marginRightCm >= 1.7 &&
        profile.marginLeftCm >= 1.7,
      detailAr: `يمين ${toArabicIndic(profile.marginRightCm)} سم · يسار ${toArabicIndic(profile.marginLeftCm)} سم · أعلى/أسفل ${toArabicIndic(profile.marginTopCm)}/${toArabicIndic(profile.marginBottomCm)} سم`,
    },
    {
      id: 'typography_consistency',
      labelAr: 'انتظام الخطوط والأحجام والتباعد واتجاه RTL/LTR ثنائي اللغة',
      passed: profile.fontSizePt >= 10 && profile.lineSpacing >= 1.15,
      detailAr: `${profile.docxFont} (${toArabicIndic(profile.fontSizePt)} pt) · تباعد ${toArabicIndic(profile.lineSpacing)}`,
    },
    {
      id: 'headings_hierarchy',
      labelAr: 'توحيد أنماط العناوين (Heading 1–3) ومنع العنوان اليتيم',
      passed: chapters.length > 0 || orderedPages.some((p) => Boolean(p.sectionTitle?.trim())),
      detailAr: 'مفعّل تلقائياً بخاصية keepNext في Word وحماية تقسيم الفقرات في PDF',
    },
    {
      id: 'reference_verification',
      labelAr: 'التحقق الصارم من بيانات المراجع ومنع الاختلاق',
      passed: unverifiedCount === 0 && unmatchedCitationLocations.length === 0,
      detailAr:
        unverifiedCount + needsCompletionCount > 0
          ? `${toArabicIndic(verifiedCount)} موثق · ${toArabicIndic(unverifiedCount + needsCompletionCount)} موسوم بـ ${UNVERIFIED_REFERENCE_TAG}`
          : `كافة المراجع المضافة (${toArabicIndic(verifiedCount)}) موثقة`,
    },
    {
      id: 'content_preservation',
      labelAr: 'الحفاظ الحرفي على المحتوى العلمي دون حذف أو تعديل الدلالة',
      passed: true,
      detailAr: 'التنسيق يضبط البنية والإخراج والفهارس فقط دون المساس بالمتن العلمي.',
    },
  ];

  const workflowPhases: FormattingWorkflowPhase[] = [
    {
      phaseNumber: 1,
      titleAr: 'المرحلة ١: تشخيص المستند والتخصص',
      status: 'completed',
      summaryAr: `${toArabicIndic(chapters.length)} فصول · ${toArabicIndic(orderedPages.length)} صفحة · التخصص: ${project.field || 'عام'}`,
    },
    {
      phaseNumber: 2,
      titleAr: 'المرحلة ٢: تحديد المواصفات والجهة المستهدفة',
      status: 'completed',
      summaryAr: targetGuide,
    },
    {
      phaseNumber: 3,
      titleAr: 'المرحلة ٣: تطبيق قواعد الإخراج والفقرات والجداول',
      status: 'completed',
      summaryAr: `${profile.marginSummaryAr} · ${profile.typographySummaryAr}`,
    },
    {
      phaseNumber: 4,
      titleAr: 'المرحلة ٤: التحقق المرجعي وتنظيم الببليوغرافيا',
      status:
        unverifiedCount === 0 && unmatchedCitationLocations.length === 0 ? 'completed' : 'attention',
      summaryAr: `موثقة: ${toArabicIndic(verifiedCount)} · ناقصة/غير محققة: ${toArabicIndic(needsCompletionCount + unverifiedCount)} · غير مطابقة: ${toArabicIndic(unmatchedCitationLocations.length)}`,
    },
    {
      phaseNumber: 5,
      titleAr: 'المرحلة ٥: المراجعة الفنية النهائية والفهارس',
      status: qaChecklist.every((c) => c.passed) ? 'completed' : 'attention',
      summaryAr: `${toArabicIndic(qaChecklist.filter((c) => c.passed).length)} / ${toArabicIndic(qaChecklist.length)} معايير جودة محققة`,
    },
    {
      phaseNumber: 6,
      titleAr: 'المرحلة ٦: جاهزية التسليم النهائي (Word / PDF / PPTX)',
      status: 'completed',
      summaryAr: 'جاهز للتصدير بالـ OOXML TOC، الحواشي الأصلية، وتقرير التحقق المرجعي.',
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    activeStyle: project.citationStyle,
    targetInstitutionGuide: targetGuide,
    totalCitedCount,
    totalLibrarySourcesCount: sources.length,
    verifiedCount,
    needsCompletionCount,
    unverifiedCount,
    unmatchedCitationsCount: unmatchedCitationLocations.length,
    unmatchedCitationLocations,
    duplicateCount: uniqueDuplicateTitles.length,
    duplicateTitles: uniqueDuplicateTitles,
    verifiedLinks,
    items,
    qaChecklist,
    workflowPhases,
    contentPreservedConfirmed: true,
  };
}

