import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  GraduationCap,
  Landmark,
  Layers,
  Scale,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  CitationStyle,
} from '../types/academic';
import {
  detectSourceLanguage,
  formatFootnoteCitation,
  formatSourceCitation,
  getCitationStyleLabel,
  getCitationStyleShortLabel,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
} from '../lib/citations';

type GuideStyleId = 'apa7' | 'mla' | 'chicago';
type ReferenceTypeId =
  | 'book'
  | 'journal'
  | 'thesis'
  | 'chapter'
  | 'translated'
  | 'electronic'
  | 'official';

interface EgyptianAlignmentRule {
  pillar: string;
  internationalRule: string;
  egyptianAdaptation: string;
}

interface ReferencePracticalExample {
  formulaSteps: string[];
  arabicInTextOrFootnote: string;
  arabicBibliography: string;
  foreignInTextOrFootnote: string;
  foreignBibliography: string;
  egyptianNote: string;
}

interface StyleGuideSpec {
  id: GuideStyleId;
  shortTitle: string;
  fullTitle: string;
  adoptedColleges: string;
  coreMechanism: string;
  alignmentRules: EgyptianAlignmentRule[];
  examples: Record<ReferenceTypeId, ReferencePracticalExample>;
}

const REFERENCE_TYPES: Array<{ id: ReferenceTypeId; label: string; subtitle: string }> = [
  { id: 'book', label: 'كتاب علمي', subtitle: 'مؤلف واحد أو أكثر' },
  { id: 'journal', label: 'دورية علمية محكمة', subtitle: 'مجلات مصرية ودولية / EKB' },
  { id: 'thesis', label: 'رسالة ماجستير أو دكتوراه', subtitle: 'أطروحات غير منشورة' },
  { id: 'chapter', label: 'فصل في كتاب / مؤتمر', subtitle: 'أعمال محررة ومؤتمرات' },
  { id: 'translated', label: 'كتاب أو مرجع مترجم', subtitle: 'ترجمة عربية لمصدر أجنبي' },
  { id: 'electronic', label: 'مصدر إلكتروني / EKB', subtitle: 'بنك المعرفة المصري والمنصات' },
  { id: 'official', label: 'وثيقة أو تشريع رسمي', subtitle: 'قوانين وتقارير هيئات' },
];

const GUIDE_DATA: Record<GuideStyleId, StyleGuideSpec> = {
  apa7: {
    id: 'apa7',
    shortTitle: 'APA 7',
    fullTitle: 'نظام جمعية علم النفس الأمريكية — الإصدار السابع (APA 7th)',
    adoptedColleges:
      'معتمد في كليات التربية، علم النفس، الخدمة الاجتماعية، التجارة، الإعلام، والدراسات التربوية بالجامعات المصرية.',
    coreMechanism:
      'يعتمد على ثنائية (لقب المؤلف، السنة) داخل المتن مع قائمة مراجع موحدة ومفصلة في نهاية الرسالة أو البحث.',
    alignmentRules: [
      {
        pillar: 'فصل القوائم والترتيب الهجائي',
        internationalRule: 'قائمة مراجع واحدة مرتبة أبجدياً.',
        egyptianAdaptation:
          'تُلزم لوائح الدراسات العليا المصرية بفصل «أولاً: المراجع العربية» ثم «ثانياً: المراجع الأجنبية»، مع تجريد «الـ» التعريف عند الفرز الهجائي.',
      },
      {
        pillar: 'اسم المؤلف العربي واللقب',
        internationalRule: 'Last Name, F. M. (اختصار الأسماء الأولى بالأحرف).',
        egyptianAdaptation:
          'في المراجع العربية يُكتب اللقب متبوعاً بالاسم الأول كاملاً دون اختصار حرفي منعاً للالتباس: (عبد الرحمن، أحمد؛ بدلاً من: عبد الرحمن، أ.).',
      },
      {
        pillar: 'مكان النشر ودور النشر المصرية',
        internationalRule: 'يسقط APA 7 اسم مدينة النشر ويكتفي بالناشر.',
        egyptianAdaptation:
          'في كتب التراث والمطبوعات المصرية التأسيسية تُجيز معظم الكليات إثبات المدينة اختيارياً (القاهرة: دار الفكر العربي) أو الاكتفاء بدار النشر حسب دليل الكلية.',
      },
      {
        pillar: 'الحاشية والحد الأقصى للصفحة',
        internationalRule: 'إحالات ضمنية داخل المتن (Author, Year, p. X).',
        egyptianAdaptation:
          'يحافظ الاستوديو على الحاشية السفلية المرقمة أسفل الصفحة بحد أقصى ٣ مراجع/صفحة دون تكرار المرجع مع صياغة عناصر APA 7 كاملة وبأرقام عربية موحدة.',
      },
    ],
    examples: {
      book: {
        formulaSteps: ['لقب المؤلف، الاسم الأول', '(سنة النشر)', 'عنوان الكتاب', 'دار النشر'],
        arabicInTextOrFootnote: '(شحاتة، ٢٠٢٢، ص ٤٨)',
        arabicBibliography:
          'شحاتة، حسن (٢٠٢٢). مناهج البحث التربوي وتصميم الأدوات العلمية في الجامعات المصرية. دار الفكر العربي.',
        foreignInTextOrFootnote: '(Creswell & Creswell, 2023, p. 114)',
        foreignBibliography:
          'Creswell, J. W., & Creswell, J. D. (2023). Research design: Qualitative, quantitative, and mixed methods approaches (6th ed.). SAGE Publications.',
        egyptianNote:
          'يُجرد اسم المؤلف من الألقاب مثل (أ.د.)، وتُجمع أسماء المؤلفين المتعددين العربية بحرف العطف أو الفاصلة المنقوطة وفق لائحة الكلية.',
      },
      journal: {
        formulaSteps: [
          'لقب الباحث، الاسم',
          '(السنة)',
          'عنوان البحث',
          'اسم المجلة، المجلد(العدد)، الصفحات',
          'DOI / EKB',
        ],
        arabicInTextOrFootnote: '(عبد المنعم، ٢٠٢٣، ص ١١٢)',
        arabicBibliography:
          'عبد المنعم، سهام (٢٠٢٣). كفايات التحول الرقمي لدى أعضاء هيئة التدريس بالجامعات المصرية. المجلة التربوية، جامعة سوهاج، ١٠٨(٢)، ٩٥-١٣٤. https://doi.org/10.21608/edusohag.2023.184210',
        foreignInTextOrFootnote: '(Al-Mansoor & Hassan, 2022, p. 412)',
        foreignBibliography:
          'Al-Mansoor, K., & Hassan, R. (2022). AI-assisted curriculum mapping in higher education. Journal of Educational Computing Research, 60(4), 401-428. https://doi.org/10.1177/073563312210891',
        egyptianNote:
          'إثبات رابط DOI الرسمي لمجلات بنك المعرفة المصري (10.21608/...) يُغني عن كتابة تاريخ التصفح ويُعلي درجة التحكيم.',
      },
      thesis: {
        formulaSteps: [
          'لقب الباحث، الاسم',
          '(السنة)',
          'عنوان الرسالة',
          '[رسالة ماجستير / دكتوراه غير منشورة]',
          'الكلية والجامعة',
        ],
        arabicInTextOrFootnote: '(السباعي، ٢٠٢١، ص ٧٦)',
        arabicBibliography:
          'السباعي، محمود محمد (٢٠٢١). أثر تطبيقات الذكاء الاصطناعي التوليدي في جودة البحث العلمي لدى طلاب الدراسات العليا [رسالة دكتوراه غير منشورة]. كلية الدراسات العليا للتربية، جامعة القاهرة.',
        foreignInTextOrFootnote: '(El-Sayed, 2021, p. 88)',
        foreignBibliography:
          'El-Sayed, N. A. (2021). Adaptive governance frameworks in public universities [Unpublished doctoral dissertation]. Faculty of Economics and Political Science, Cairo University.',
        egyptianNote:
          'تشترط لجان الترقيات المصرية ذكر اسم الكلية واسم الجامعة كاملة بعد وسم نوع الرسالة بين قوسين معقوفين.',
      },
      chapter: {
        formulaSteps: [
          'مؤلف الفصل',
          '(السنة)',
          'عنوان الفصل',
          'في اسم المحرر (محرر)، عنوان الكتاب (ص ص)',
          'الناشر',
        ],
        arabicInTextOrFootnote: '(بدوي، ٢٠٢٢، ص ٢٠٤)',
        arabicBibliography:
          'بدوي، طارق (٢٠٢٢). حوكمة التعليم العالي في ضوء رؤية مصر ٢٠٣٠. في سعاد جاد (محرر)، قضايا معاصرة في الإدارة الجامعية (ص ص ١٨٥-٢٢٠). دار النهضة المصرية.',
        foreignInTextOrFootnote: '(Zimmerman, 2020, p. 52)',
        foreignBibliography:
          'Zimmerman, B. J. (2020). Self-regulated learning phases. In P. A. Alexander (Ed.), Handbook of educational psychology (pp. 45-68). Routledge.',
        egyptianNote:
          'تُوضع كلمة «في» قبل اسم المحرر، ويُشار لصفحات الفصل بـ (ص ص) في المراجع العربية وبـ (pp.) في المراجع الأجنبية.',
      },
      translated: {
        formulaSteps: [
          'لقب المؤلف الأصلي، الاسم',
          '(سنة الترجمة)',
          'العنوان المترجم (ترجمة: اسم المترجم)',
          'جهة الترجمة المصرية/العربية',
          '(العمل الأصلي نُشر عام ...)',
        ],
        arabicInTextOrFootnote: '(ديوي، ٢٠٢١، ص ٩٣)',
        arabicBibliography:
          'ديوي، جون (٢٠٢١). الخبرة والتربية (ترجمة: محمد لبيب النجيحي). المركز القومي للترجمة. (العمل الأصلي نُشر عام ١٩٣٨).',
        foreignInTextOrFootnote: '(Vygotsky, 1978, p. 86)',
        foreignBibliography:
          'Vygotsky, L. S. (1978). Mind in society (M. Cole, Trans.). Harvard University Press. (Original work published 1930).',
        egyptianNote:
          'يُثبت اسم المؤلف الأصلي في الترتيب الهجائي (وليس المترجم) مع إضافة بيان سنة النشر الأصلية في نهاية القيد.',
      },
      electronic: {
        formulaSteps: [
          'الجهة أو المؤلف',
          '(تاريخ النشر الدقيق أو السنة)',
          'عنوان الوثيقة أو التقرير الرقمي',
          'اسم المنصة / بنك المعرفة المصري',
          'الرابط المباشر',
        ],
        arabicInTextOrFootnote: '(المجلس الأعلى للجامعات، ٢٠٢٤)',
        arabicBibliography:
          'المجلس الأعلى للجامعات (٢٠٢٤). الدليل الاسترشادي لدمج تقنيات الذكاء الاصطناعي في التعليم العالي المصري. بوابة المجلس الأعلى للجامعات وبنك المعرفة المصري. https://scu.eg/guidelines-ai-2024',
        foreignInTextOrFootnote: '(UNESCO, 2023, p. 19)',
        foreignBibliography:
          'UNESCO. (2023). Guidance for generative AI in education and research. United Nations Educational, Scientific and Cultural Organization. https://unesdoc.unesco.org/ark:/48223/pf0000386693',
        egyptianNote:
          'يُتجنب كتابة «تم الاسترجاع بتاريخ...» إلا في الصفحات الإحصائية المتغيرة دورياً، ويكتفى بالرابط المباشر الدائم.',
      },
      official: {
        formulaSteps: [
          'الجهة التشريعية أو الحكومية',
          '(السنة)',
          'مسمى القانون / اللائحة ورقمها',
          'الجريدة الرسمية أو جهة الإصدار',
        ],
        arabicInTextOrFootnote: '(قانون تنظيم الجامعات رقم ٤٩، ١٩٧٢، م ١٢)',
        arabicBibliography:
          'مجلس الشعب المصري (١٩٧٢). قانون رقم ٤٩ لسنة ١٩٧٢ بشأن تنظيم الجامعات المصرية وتعديلاته. الوقائع المصرية / الجريدة الرسمية، العدد ١٥٢.',
        foreignInTextOrFootnote: '(Egyptian Constitution, 2014, art. 21)',
        foreignBibliography:
          'Arab Republic of Egypt. (2014). Constitution of the Arab Republic of Egypt (amended 2019), Article 21. Official Gazette.',
        egyptianNote:
          'تُوثق التشريعات المصرية باسم القانون ورقمه وسنته ورقم العدد في الجريدة الرسمية أو الوقائع المصرية بدقة.',
      },
    },
  },
  mla: {
    id: 'mla',
    shortTitle: 'MLA 9',
    fullTitle: 'نظام جمعية اللغات الحديثة — الإصدار التاسع (MLA 9th)',
    adoptedColleges:
      'معتمد في كليات الآداب، الألسن، اللغات والترجمة، الدراسات الأدبية، النقد البلاغي، والدراسات المقارنة بالجامعات المصرية.',
    coreMechanism:
      'يركز على اسم المؤلف وعنوان العمل ورقم الصفحة مباشرة دون إدراج سنة النشر داخل الإحالة المتنية، مع بنية «الحاويات» في القائمة النهائية.',
    alignmentRules: [
      {
        pillar: 'غياب السنة من الإحالة المتنية',
        internationalRule: '(Author Page) مثل (Said 45).',
        egyptianAdaptation:
          'تلتزم كليات الآداب والألسن المصرية بوضع (اللقب الصفحة) في المتن أو توثيق الحاشية المرقمة عند تعدد أعمال المؤلف، دون حشر فاصلة قبل رقم الصفحة في الصيغة الإنجليزية.',
      },
      {
        pillar: 'عنوان المقال مقابل عنوان الكتاب',
        internationalRule: 'علامات تنصيص للمقالات، ومائل للكتب والدوريات.',
        egyptianAdaptation:
          'في المراجع العربية تُستخدم الأقواس المزدوجة العربية «عنوان البحث» بدلاً من علامات التنصيص الأجنبية، مع إبراز عنوان الكتاب أو الدورية بالخط الأسود العريض أو المائل.',
      },
      {
        pillar: 'فصل المصادر التراثية واللغوية',
        internationalRule: 'قائمة Works Cited واحدة.',
        egyptianAdaptation:
          'تُقسم في الرسائل المصرية إلى: المصادر الأولية (التراثية/النصوص الأدبية)، ثم المراجع العربية الحديثة، ثم المراجع الأجنبية.',
      },
      {
        pillar: 'تاريخ الوصول للمصادر الشبكية',
        internationalRule: 'Accessed 14 May 2024 للمواقع غير المؤرخة.',
        egyptianAdaptation:
          'يُثبت «تاريخ الزيارة: ١٤ مايو ٢٠٢٤» في المقالات الثقافية والمواقع المتغيرة فقط، ويُسقط في الدوريات ذات المعرف الرقمي DOI.',
      },
    ],
    examples: {
      book: {
        formulaSteps: ['لقب المؤلف، الاسم', '«أو عنوان الكتاب»', 'دار النشر', 'السنة'],
        arabicInTextOrFootnote: '(عصفور ١٣٢)',
        arabicBibliography: 'عصفور، جابر. زمن الرواية. الهيئة المصرية العامة للكتاب، ١٩٩٩.',
        foreignInTextOrFootnote: '(Said 74)',
        foreignBibliography: 'Said, Edward W. Orientalism. Vintage Books, 1979.',
        egyptianNote:
          'في MLA 9 يُسقط مكان النشر (المدينة) في الكتب المنشورة بعد عام ١٩٠٠ ويكتفى باسم دار النشر المصرية أو العربية.',
      },
      journal: {
        formulaSteps: [
          'لقب الباحث، الاسم',
          '«عنوان البحث»',
          'اسم الدورية، مج، ع، السنة، الصفحات',
          'DOI',
        ],
        arabicInTextOrFootnote: '(الروبي ٢١٨)',
        arabicBibliography:
          'الروبي، ألفت كمال. «شعرية السرد في الرواية المصرية المعاصرة». فصول: مجلة النقد الأدبي، مج ٣١، ع ٢، ٢٠٢٢، ص ٢١٠-٢٣٩.',
        foreignInTextOrFootnote: '(Hutcheon 118)',
        foreignBibliography:
          'Hutcheon, Linda. "Historiographic Metafiction and Parody." Comparative Literature Studies, vol. 26, no. 1, 1989, pp. 112-129.',
        egyptianNote:
          'في الدوريات العربية تُكتب الاختصارات «مج» للمجلد و«ع» للعدد و«ص» للصفحات التزاماً بتعريب حقول MLA 9.',
      },
      thesis: {
        formulaSteps: ['الباحث', '«عنوان الرسالة»', 'السنة', 'الجامعة', 'نوع الرسالة'],
        arabicInTextOrFootnote: '(ناصف ٤٥)',
        arabicBibliography:
          'ناصف، هبة الله. «البنية الحجاجية في الخطاب النقدي المصري الحديث». ٢٠٢١. جامعة عين شمس، رسالة دكتوراه.',
        foreignInTextOrFootnote: '(Gad 59)',
        foreignBibliography:
          'Gad, Mariam. "Postcolonial Translation Strategies in Egyptian Fiction." 2022. Cairo University, PhD dissertation.',
        egyptianNote:
          'تُوضع سنة إجازة الرسالة في جامعة القاهرة أو عين شمس مباشرة قبل اسم الجامعة، ويتلوها التوصيف (رسالة ماجستير / دكتوراه).',
      },
      chapter: {
        formulaSteps: [
          'مؤلف الفصل',
          '«عنوان الفصل»',
          'عنوان الكتاب، تحرير اسم المحرر',
          'الناشر، السنة، الصفحات',
        ],
        arabicInTextOrFootnote: '(مكي ٨٩)',
        arabicBibliography:
          'مكي، الطاهر أحمد. «الأدب المقارن ومسارات التجديد». دراسات في النقد المقارن، تحرير صلاح فضل، دار المعارف، ٢٠١٨، ص ٧٥-١٠٢.',
        foreignInTextOrFootnote: '(Spivak 271)',
        foreignBibliography:
          'Spivak, Gayatri Chakravorty. "Can the Subaltern Speak?" Marxism and the Interpretation of Culture, edited by Cary Nelson, University of Illinois Press, 1988, pp. 271-313.',
        egyptianNote:
          'يُعوض عن edited by بكلمة «تحرير:» في التوثيق العربي وفق توصيات أقسام اللغة العربية والأدب المقارن.',
      },
      translated: {
        formulaSteps: [
          'المؤلف الأصلي',
          'عنوان الكتاب المترجم',
          'ترجمة: اسم المترجم',
          'دار النشر، السنة',
        ],
        arabicInTextOrFootnote: '(باختين ١٠٤)',
        arabicBibliography:
          'باختين، ميخائيل. شعرية دوستويفسكي. ترجمة: جميل نصيف التكريتي، الهيئة العامة لقصور الثقافة، ٢٠١٦.',
        foreignInTextOrFootnote: '(Todorov 42)',
        foreignBibliography:
          'Todorov, Tzvetan. The Poetics of Prose. Translated by Richard Howard, Cornell University Press, 1977.',
        egyptianNote:
          'إذا كان البحث يدرس «أسلوب الترجمة نفسه» فيجوز تصدير اسم المترجم في القائمة وفق قواعد MLA 9.',
      },
      electronic: {
        formulaSteps: ['المؤلف/الجهة', '«العنوان»', 'اسم الموقع/البنك', 'السنة', 'الرابط'],
        arabicInTextOrFootnote: '(المركز القومي للترجمة)',
        arabicBibliography:
          'المركز القومي للترجمة. «دليل سلاسل الترجمة الفكرية والأدبية». بوابة وزارة الثقافة المصرية وبنك المعرفة، ٢٠٢٣، ekb.eg/ar/cultural-hub.',
        foreignInTextOrFootnote: '(British Library)',
        foreignBibliography:
          'British Library. "Digital Archive of Arabic Manuscripts." British Library Digital Collections, 2023, bl.uk/collections/arabic.',
        egyptianNote:
          'في MLA 9 يُحذف البروتوكول https:// أحياناً في النسخ الأجنبية، لكن اللجان المصرية تقبل إبقاء الرابط الكامل لسهولة التحقق.',
      },
      official: {
        formulaSteps: ['الهيئة المصدرة', 'عنوان الوثيقة الرسمية', 'رقم الإصدار، السنة'],
        arabicInTextOrFootnote: '(الهيئة المصرية العامة للكتاب ١٢)',
        arabicBibliography:
          'وزارة الثقافة المصرية، المجلس الأعلى للثقافة. لائحة منح التفرغ الأدبي والبحثي. المطبعة الأميرية، ٢٠٢١.',
        foreignInTextOrFootnote: '(UNESCO 14)',
        foreignBibliography:
          'UNESCO. Recommendation on the Ethics of Artificial Intelligence. UNESCO Publishing, 2022.',
        egyptianNote:
          'إذا كان الاسم الشخصي للمعد غير مذكور يُبدأ باسم الوزارة متبوعاً بالهيئة التابعة لتسهيل الترتيب الهجائي.',
      },
    },
  },
  chicago: {
    id: 'chicago',
    shortTitle: 'Chicago',
    fullTitle: 'نظام شيكاغو (الحواشي السفلية وقائمة المراجع — Notes & Bibliography)',
    adoptedColleges:
      'الأوسع اعتماداً في كليات التاريخ، الفلسفة، دار العلوم، الحقوق، الآثار، والعلوم الإسلامية والعربية بالجامعات المصرية.',
    coreMechanism:
      'يفصل بين صيغة «الحاشية السفلية» أسفل الصفحة (الاسم الأول فاللقب، الفواصل، والصفحة الدقيقة) وصيغة «قائمة المراجع» في الختام (اللقب، الاسم الأول، النقاط، ومدى الصفحات).',
    alignmentRules: [
      {
        pillar: 'التفرقة البنيوية بين الحاشية والقائمة',
        internationalRule: 'Footnote: First Last, Title (Place: Pub, Year), p. Bib: Last, First. Title.',
        egyptianAdaptation:
          'تتطابق تماماً مع تقاليد الرسائل المصرية الكلاسيكية؛ حيث ترد الحاشية السفلية بالاسم المعتاد (أحمد أمين، ضحى الإسلام...) بينما تُعكس في قائمة المراجع (أمين، أحمد).',
      },
      {
        pillar: 'إلزامية مكان النشر: دار النشر',
        internationalRule: '(Cairo: Dar El-Shorouk, 2020)',
        egyptianAdaptation:
          'شرط جوهري في كليات التاريخ والآثار والحقوق المصرية إثبات المدينة (القاهرة: دار الشروق، ٢٠٢٠) أو (د.م: د.ن، د.ت) إذا فُقدت بيانات المخطوط.',
      },
      {
        pillar: 'بديل «المرجع نفسه» مع منع التكرار',
        internationalRule: 'يستخدم Ibid. في المتتالي.',
        egyptianAdaptation:
          'يُعوض في الكتابة المصرية بـ«المرجع السابق» أو «المرجع نفسه»، وفي استوديو مشكاة تلتزم كل صفحة باستقلالية مراجعها الحصرية (≤ ٣ مراجع دون مشاركة).',
      },
      {
        pillar: 'توثيق المصادر التراثية والأرشيفية',
        internationalRule: 'صيغ مخصصة للمخطوطات والوثائق الأرشيفية.',
        egyptianAdaptation:
          'يدعم شيكاغو توثيق دور المحفوظات المصرية (دار الوثائق القومية بالقلعة، رقم المحفظة، رقم الوثيقة) بدقة متناهية في الحواشي.',
      },
    ],
    examples: {
      book: {
        formulaSteps: [
          'الحاشية: الاسم الكامل، العنوان (المدينة: الناشر، السنة)، ص',
          'القائمة: اللقب، الاسم. العنوان. المدينة: الناشر، السنة.',
        ],
        arabicInTextOrFootnote: 'حسين فوزي النجار، التخطيط القومي في مصر المعاصرة (القاهرة: دار المعارف، ٢٠١٩)، ص ٦٤.',
        arabicBibliography: 'النجار، حسين فوزي. التخطيط القومي في مصر المعاصرة. القاهرة: دار المعارف، ٢٠١٩.',
        foreignInTextOrFootnote: 'Afaf Lutfi al-Sayyid-Marsot, A History of Egypt (Cambridge: Cambridge University Press, 2007), 92.',
        foreignBibliography: 'al-Sayyid-Marsot, Afaf Lutfi. A History of Egypt: From the Arab Conquest to the Present. Cambridge: Cambridge University Press, 2007.',
        egyptianNote:
          'لاحظ علامة الفاصلة في الحاشية والنقطة في قائمة المراجع، وإثبات القوسين حول بيانات النشر في الحاشية السفلية فقط.',
      },
      journal: {
        formulaSteps: [
          'الاسم الكامل، «عنوان البحث»، اسم المجلة المجلد، العدد (السنة): الصفحة.',
        ],
        arabicInTextOrFootnote:
          'رؤوف عباس حامد، «التحولات الاجتماعية في الريف المصري»، المجلة التاريخية المصرية ٤٨، ع ٢ (٢٠٢١): ١١٥.',
        arabicBibliography:
          'حامد، رؤوف عباس. «التحولات الاجتماعية في الريف المصري». المجلة التاريخية المصرية ٤٨، ع ٢ (٢٠٢١): ١٠٢-١٤٨.',
        foreignInTextOrFootnote:
          'Khaled Fahmy, "The Police and the People in Nineteenth-Century Egypt," Die Welt des Islams 39, no. 3 (1999): 348.',
        foreignBibliography:
          'Fahmy, Khaled. "The Police and the People in Nineteenth-Century Egypt." Die Welt des Islams 39, no. 3 (1999): 340-377.',
        egyptianNote:
          'تُوضع علامة النقطتين الرأسيتين (:) مباشرة بعد قوس السنة لتسبق رقم الصفحة المستشهد بها في الحاشية، أو نطاق الصفحات في القائمة.',
      },
      thesis: {
        formulaSteps: [
          'الباحث، «عنوان الرسالة» (نوع الرسالة، الكلية، الجامعة، السنة)، ص.',
        ],
        arabicInTextOrFootnote:
          'عماد الدين هلال، «تطور النظام الإداري في مصر في النصف الأول من القرن التاسع عشر» (أطروحة دكتوراه، كلية الآداب، جامعة القاهرة، ٢٠١٥)، ص ١٤٢.',
        arabicBibliography:
          'هلال، عماد الدين. «تطور النظام الإداري في مصر في النصف الأول من القرن التاسع عشر». أطروحة دكتوراه، كلية الآداب، جامعة القاهرة، ٢٠١٥.',
        foreignInTextOrFootnote:
          'Noha M. Rady, "Urban Preservation Policies in Historic Cairo" (PhD diss., Ain Shams University, 2020), 108.',
        foreignBibliography:
          'Rady, Noha M. "Urban Preservation Policies in Historic Cairo." PhD diss., Ain Shams University, 2020.',
        egyptianNote:
          'يُوضع عنوان الرسالة غير المنشورة بين علامتي اقتباس «...» وفق نظام شيكاغو السابع عشر والثامن عشر المعتمد بالجامعات المصرية.',
      },
      chapter: {
        formulaSteps: [
          'مؤلف الفصل، «عنوان الفصل»، في عنوان الكتاب، تحرير المحرر (المدينة: الناشر، السنة)، ص.',
        ],
        arabicInTextOrFootnote:
          'قاسم عبده قاسم، «قراءة في المصادر المملوكية»، في دراسات في تاريخ مصر الوسيط، تحرير علي السيد علي (القاهرة: عين للدراسات، ٢٠١٧)، ص ٣٣.',
        arabicBibliography:
          'قاسم، قاسم عبده. «قراءة في المصادر المملوكية». في دراسات في تاريخ مصر الوسيط، تحرير علي السيد علي، ٢١-٥٤. القاهرة: عين للدراسات، ٢٠١٧.',
        foreignInTextOrFootnote:
          'Nelly Hanna, "Literacy Among Artisans in Ottoman Cairo," in The Ottoman World, ed. Christine Woodhead (London: Routledge, 2012), 215.',
        foreignBibliography:
          'Hanna, Nelly. "Literacy Among Artisans in Ottoman Cairo." In The Ottoman World, edited by Christine Woodhead, 210-226. London: Routledge, 2012.',
        egyptianNote:
          'في قائمة المراجع يسبق مدى الصفحات (٢١-٥٤) بيانات المدينة والناشر في شيكاغو، بينما يأتي رقم الصفحة المستشهد بها في نهاية الحاشية.',
      },
      translated: {
        formulaSteps: [
          'المؤلف الأصلي، العنوان، ترجمة المترجم (المدينة: الناشر، السنة)، ص.',
        ],
        arabicInTextOrFootnote:
          'أندريه ريمون، القاهرة: تاريخ حاضرة، ترجمة لطيف فرج (القاهرة: الهيئة المصرية العامة للكتاب، ٢٠١٠)، ص ١٧٧.',
        arabicBibliography:
          'ريمون، أندريه. القاهرة: تاريخ حاضرة. ترجمة لطيف فرج. القاهرة: الهيئة المصرية العامة للكتاب، ٢٠١٠.',
        foreignInTextOrFootnote:
          'Al-Jabarti, Abd al-Rahman, History of Egypt, trans. Thomas Philipp (Stuttgart: Franz Steiner Verlag, 1994), 64.',
        foreignBibliography:
          'Al-Jabarti, Abd al-Rahman. History of Egypt. Translated by Thomas Philipp. Stuttgart: Franz Steiner Verlag, 1994.',
        egyptianNote:
          'تُلزم أقسام التاريخ والفلسفة بكتابة «ترجمة» ثم الاسم كاملاً، وإضافة «تحقيق» للمخطوطات العربية المحققة بالطريقة ذاتها.',
      },
      electronic: {
        formulaSteps: [
          'المؤلف/الهيئة، «العنوان»، المنصة، التاريخ، الرابط.',
        ],
        arabicInTextOrFootnote:
          'بنك المعرفة المصري، «أرشيف الدوريات التاريخية والقانونية المصرية»، منصة EKB، تاريخ الوصول ١٢ مارس ٢٠٢٤، https://www.ekb.eg.',
        arabicBibliography:
          'بنك المعرفة المصري. «أرشيف الدوريات التاريخية والقانونية المصرية». منصة EKB. تاريخ الوصول ١٢ مارس ٢٠٢٤. https://www.ekb.eg.',
        foreignInTextOrFootnote:
          'Library of Alexandria, "Digital Memory of Modern Egypt," Bibliotheca Alexandrina, accessed March 12, 2024, https://modernegypt.bibalex.org.',
        foreignBibliography:
          'Library of Alexandria. "Digital Memory of Modern Egypt." Bibliotheca Alexandrina. Accessed March 12, 2024. https://modernegypt.bibalex.org.',
        egyptianNote:
          'عند التوثيق من بوابة الذاكرة الرقمية بمكتبة الإسكندرية أو أرشيف EKB يُذكر تاريخ الوصول بدقة عند غياب رقم DOI.',
      },
      official: {
        formulaSteps: [
          'الجهة/الأرشيف، عنوان الوثيقة أو المرسوم، رقم المحفظة/الجريدة، التاريخ.',
        ],
        arabicInTextOrFootnote:
          'دار الوثائق القومية المصرية، محفظة ديوان الخديوي، وثيقة رقم ٤٧، بتاريخ ١٨ جمادى الآخرة ١٢٨١هـ / ١٨٦٤م.',
        arabicBibliography:
          'دار الوثائق القومية المصرية (القاهرة). سجلات ديوان الخديوي ومعية سنية، محفظة رقم ٤٧، وثيقة ١٢٨١هـ / ١٨٦٤م.',
        foreignInTextOrFootnote:
          'Egyptian Ministry of Higher Education, Ministerial Decree No. 1420 on Graduate Bylaws, Official Gazette, Issue 89, 2022.',
        foreignBibliography:
          'Egyptian Ministry of Higher Education. Ministerial Decree No. 1420 on Graduate Bylaws. Cairo: Official Gazette, 2022.',
        egyptianNote:
          'الأفضل في الدراسات التاريخية والقانونية ذكر التاريخين الهجري والميلادي في الوثائق المحفوظة بدار الوثائق القومية المصرية.',
      },
    },
  },
};

interface EgyptianCitationGuideProps {
  project: AcademicProject;
  sources: AcademicSource[];
  onUpdateCitationStyle?: (style: CitationStyle) => void;
  updatingStyle?: boolean;
}

export const EgyptianCitationGuide: React.FC<EgyptianCitationGuideProps> = ({
  project,
  sources,
  onUpdateCitationStyle,
  updatingStyle = false,
}) => {
  const initialStyle: GuideStyleId =
    project.citationStyle === 'apa7' ||
    project.citationStyle === 'mla' ||
    project.citationStyle === 'chicago'
      ? project.citationStyle
      : 'apa7';

  const [selectedStyle, setSelectedStyle] = useState<GuideStyleId>(initialStyle);
  const [selectedRefType, setSelectedRefType] = useState<ReferenceTypeId>('book');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const spec = GUIDE_DATA[selectedStyle];
  const example = spec.examples[selectedRefType];
  const isProjectAlignedWithSelection = project.citationStyle === selectedStyle;

  const sampleProjectSources = useMemo(() => {
    const arabicSample = sources.find((s) => detectSourceLanguage(s) === 'ar');
    const foreignSample = sources.find((s) => detectSourceLanguage(s) === 'foreign');
    const picks: AcademicSource[] = [];
    if (arabicSample) picks.push(arabicSample);
    if (foreignSample) picks.push(foreignSample);
    for (const src of sources) {
      if (picks.length >= 3) break;
      if (!picks.some((p) => p.id === src.id)) picks.push(src);
    }
    return picks;
  }, [sources]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // Clipboard blocked in restricted iframe fallback ignored cleanly
    }
  };

  return (
    <section
      id="egyptian-citation-guide"
      className="bg-white border border-stone-200 rounded-md overflow-hidden"
    >
      {/* Top Title & Project Sync Strip */}
      <div className="px-6 py-5 bg-[#FBF9F5] border-b border-stone-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#78350F] font-semibold">
            <GraduationCap className="w-4 h-4 shrink-0" />
            <span>دليل توثيق المراجع التفاعلي</span>
            <span aria-hidden="true" className="text-stone-400">
              ·
            </span>
            <span className="text-stone-600 font-normal">
              المطابقة القياسية مع ضوابط الجامعات المصرية ولجان الترقيات العلمية
            </span>
          </div>
          <h2 className="font-academic text-xl font-bold text-[#1C1917]">
            مواءمة أنظمة التوثيق (APA 7 · MLA 9 · Chicago) مع معايير الجامعات المصرية
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-stone-600 bg-white border border-stone-200 rounded px-3 py-2">
            <span>النظام الفعلي للمخطوط: </span>
            <strong className="text-[#1E3A8A]">
              {getCitationStyleShortLabel(project.citationStyle)}
            </strong>
          </div>

          {onUpdateCitationStyle && !isProjectAlignedWithSelection && (
            <button
              type="button"
              disabled={updatingStyle}
              onClick={() => onUpdateCitationStyle(selectedStyle)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {updatingStyle
                  ? 'جارٍ تحديث المخطوط...'
                  : `تطبيق ${spec.shortTitle} على هذا المخطوط`}
              </span>
            </button>
          )}

          {isProjectAlignedWithSelection && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 px-3 py-2 bg-emerald-50/60 border border-emerald-200 rounded">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>مُطبّق حالياً على المخطوط</span>
            </div>
          )}
        </div>
      </div>

      <div className="p-6 space-y-7">
        {/* Step 1: Select Standard (APA / MLA / Chicago) */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[#1C1917] flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#1E3A8A]" />
              <span>١. اختر نظام التوثيق المراد مطابقته</span>
            </h3>

            <div className="inline-flex items-center gap-1 p-1 bg-[#EBE6DF]/70 rounded-md w-fit">
              {(['apa7', 'mla', 'chicago'] as GuideStyleId[]).map((id) => {
                const item = GUIDE_DATA[id];
                const isActive = selectedStyle === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedStyle(id)}
                    className={`px-4 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white text-[#1E3A8A] shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {item.shortTitle}
                    {project.citationStyle === id ? ' (الحالي)' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-1.5 text-xs">
            <div className="font-bold text-[#1E3A8A]">{spec.fullTitle}</div>
            <p className="text-stone-700 leading-relaxed">{spec.adoptedColleges}</p>
            <p className="text-stone-500 leading-relaxed">{spec.coreMechanism}</p>
          </div>
        </div>

        {/* Step 2: Egyptian Universities Alignment Matrix */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[#1C1917] flex items-center gap-2">
            <Landmark className="w-4 h-4 text-[#78350F]" />
            <span>
              ٢. ضوابط مطابقة نظام {spec.shortTitle} مع لوائح الدراسات العليا بالجامعات المصرية
            </span>
          </h3>

          <div className="overflow-x-auto border border-stone-200 rounded-md">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-[#FBF9F5] border-b border-stone-200 text-stone-700 font-bold">
                  <th className="py-3 px-4 w-48">معيار الضبط الأكاديمي</th>
                  <th className="py-3 px-4 w-64">القاعدة الدولية القياسية</th>
                  <th className="py-3 px-4">المطابقة المعتمدة في الجامعات المصرية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {spec.alignmentRules.map((rule) => (
                  <tr key={rule.pillar} className="align-top hover:bg-[#FBF9F5]/60">
                    <td className="py-3 px-4 font-bold text-[#1C1917]">{rule.pillar}</td>
                    <td className="py-3 px-4 text-stone-600 leading-relaxed">
                      {rule.internationalRule}
                    </td>
                    <td className="py-3 px-4 text-stone-800 leading-relaxed">
                      {rule.egyptianAdaptation}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Step 3: Practical Examples by Reference Type */}
        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#1C1917] flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-[#1E3A8A]" />
              <span>٣. الأمثلة العملية حسب نوع المرجع (عربي + أجنبي)</span>
            </h3>

            {/* Interactive Reference Type Selector */}
            <div className="flex flex-wrap gap-1.5">
              {REFERENCE_TYPES.map((rt) => {
                const active = selectedRefType === rt.id;
                return (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setSelectedRefType(rt.id)}
                    className={`px-3 py-2 text-right rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                        : 'bg-[#FBF9F5] text-stone-700 border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="text-xs font-bold whitespace-nowrap">{rt.label}</div>
                    <div
                      className={`text-[11px] whitespace-nowrap ${
                        active ? 'text-blue-100' : 'text-stone-500'
                      }`}
                    >
                      {rt.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Formula Sequence Bar */}
          <div className="p-3.5 bg-[#FBF9F5] border border-stone-200 rounded-md flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-[#78350F]">ترتيب العناصر القياسي:</span>
            {example.formulaSteps.map((step, idx) => (
              <React.Fragment key={step}>
                {idx > 0 && (
                  <span aria-hidden="true" className="text-stone-400">
                    ←
                  </span>
                )}
                <span className="font-medium text-[#1C1917]">{step}</span>
              </React.Fragment>
            ))}
          </div>

          {/* Arabic & Foreign Side-by-Side Practical Examples */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Arabic Practical Example */}
            <div className="border border-stone-200 rounded-md p-4 bg-white flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-stone-100 pb-2 text-xs">
                  <span className="font-bold text-[#1E3A8A]">
                    أولاً: التطبيق على المرجع العربي
                  </span>
                  <span className="text-stone-500">قائمة المراجع العربية</span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span>
                      {selectedStyle === 'chicago'
                        ? 'في الحاشية السفلية (أسفل الصفحة):'
                        : 'الإحالة في المتن أو الحاشية:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('ar_in', example.arabicInTextOrFootnote)}
                      className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      {copiedKey === 'ar_in' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="p-2.5 bg-[#FBF9F5] border border-stone-200 rounded text-xs font-academic text-[#1C1917] leading-relaxed">
                    {example.arabicInTextOrFootnote}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span>في قائمة المصادر والمراجع النهائية:</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('ar_bib', example.arabicBibliography)}
                      className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      {copiedKey === 'ar_bib' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="p-3 bg-[#FBF9F5] border border-stone-200 rounded text-xs font-academic text-[#1C1917] leading-relaxed">
                    {example.arabicBibliography}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-stone-100 text-[11px] text-stone-600 leading-relaxed">
                <strong className="text-[#78350F]">ملاحظة اللجان المصرية: </strong>
                {example.egyptianNote}
              </div>
            </div>

            {/* Foreign Practical Example */}
            <div className="border border-stone-200 rounded-md p-4 bg-white flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-stone-100 pb-2 text-xs">
                  <span className="font-bold text-[#78350F]">
                    ثانياً: التطبيق على المرجع الأجنبي
                  </span>
                  <span className="text-stone-500">القسم الثاني من المراجع</span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span>
                      {selectedStyle === 'chicago'
                        ? 'في الحاشية السفلية (Footnote):'
                        : 'الإحالة في المتن (In-Text):'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('en_in', example.foreignInTextOrFootnote)}
                      className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      {copiedKey === 'en_in' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div
                    dir="ltr"
                    className="p-2.5 bg-[#FBF9F5] border border-stone-200 rounded text-xs text-stone-900 leading-relaxed text-left"
                  >
                    {example.foreignInTextOrFootnote}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span>في قائمة المراجع الأجنبية (Bibliography):</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('en_bib', example.foreignBibliography)}
                      className="inline-flex items-center gap-1 text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      {copiedKey === 'en_bib' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div
                    dir="ltr"
                    className="p-3 bg-[#FBF9F5] border border-stone-200 rounded text-xs text-stone-900 leading-relaxed text-left"
                  >
                    {example.foreignBibliography}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-stone-100 text-[11px] text-stone-600 leading-relaxed">
                <strong className="text-[#1E3A8A]">ضابط التنسيق في التصدير: </strong>
                تُدرج كافة المراجع الأجنبية منفصلةً تحت عنوان «ثانياً: المصادر والمراجع الأجنبية» عند تصدير المخطوط بصيغة Word أو PDF.
              </div>
            </div>
          </div>
        </div>

        {/* Step 4: Live Preview on Project's Own Sources */}
        <div className="pt-4 border-t border-stone-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#1C1917] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#1E3A8A]" />
              <span>
                ٤. معاينة حية على مراجع مشروعك بنظام {spec.shortTitle}
              </span>
            </h3>
            <span className="text-[11px] text-stone-500 tabular-nums">
              حد الصفحة: ≤ {toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع حصرية · القالب الحالي:{' '}
              {getCitationStyleLabel(project.citationStyle)}
            </span>
          </div>

          {sampleProjectSources.length === 0 ? (
            <div className="p-4 bg-[#FBF9F5] border border-stone-200 rounded-md text-xs text-stone-600 flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-stone-400 shrink-0" />
              <span>
                لم تُضف مصادر إلى خزانة المشروع بعد. فور إضافة مراجع من محرك البحث أو مكتبة Zotero ستظهر صياغتها الحية هنا تلقائياً وفق نظام {spec.shortTitle}.
              </span>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 border border-stone-200 rounded-md">
              {sampleProjectSources.map((src, idx) => {
                const footnoteLine = formatFootnoteCitation(src, selectedStyle, '٢٥');
                const bibLine = formatSourceCitation(src, selectedStyle);
                const langLabel =
                  detectSourceLanguage(src) === 'ar' ? 'مرجع عربي' : 'مرجع أجنبي';

                return (
                  <div key={src.id} className="p-3.5 space-y-1.5 text-xs bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
                      <span className="font-semibold text-[#1E3A8A]">
                        {toArabicIndic(idx + 1)}. {src.title}
                      </span>
                      <span>
                        {langLabel} · {src.databaseProvider || 'مصدر أكاديمي'}
                      </span>
                    </div>
                    <div className="text-stone-700 leading-relaxed">
                      <span className="font-semibold text-stone-500 ml-1">الحاشية:</span>
                      <span className="font-academic">{footnoteLine}</span>
                    </div>
                    <div className="text-stone-800 leading-relaxed">
                      <span className="font-semibold text-stone-500 ml-1">القائمة:</span>
                      <span className="font-academic">{bibLine}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
