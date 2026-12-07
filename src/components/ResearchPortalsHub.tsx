import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Building2,
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  Landmark,
  Library,
  Scale,
  Search,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  GLOBAL_ACADEMIC_STANDARDS,
  RESEARCH_PORTALS,
  type ResearchPortal,
} from '../data/researchPortals';
import { toArabicIndic } from '../lib/citations';

interface ResearchPortalsHubProps {
  onSendUrlToAnalyzer: (url: string) => void;
  onSearchInPortal: (portalId: string, query: string) => void;
}

const CATEGORY_TABS: Array<{ id: 'all' | ResearchPortal['category']; label: string }> = [
  { id: 'all', label: `جميع الجهات والقواعد (${toArabicIndic(RESEARCH_PORTALS.length)})` },
  { id: 'databases', label: 'قواعد البيانات المحكّمة' },
  { id: 'strategic', label: 'مراكز الفكر والدراسات الاستراتيجية والأممية' },
  { id: 'universities', label: 'الجامعات العالمية والعربية' },
  { id: 'libraries', label: 'المكتبات والفهارس الوطنية' },
  { id: 'heritage', label: 'المكتبات التراثية والمخطوطات' },
  { id: 'discovery', label: 'خرائط الاقتباس والاستكشاف' },
  { id: 'integrity', label: 'النزاهة وإدارة المراجع' },
];

function getCategoryMeta(category: ResearchPortal['category']): {
  label: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (category) {
    case 'databases':
      return { label: 'قاعدة بيانات محكّمة', Icon: Database };
    case 'strategic':
      return { label: 'مركز دراسات استراتيجية / أممي', Icon: ShieldAlert };
    case 'universities':
      return { label: 'مستودع جامعة معترف بها', Icon: Building2 };
    case 'libraries':
      return { label: 'مكتبة / فهرس وطني', Icon: Library };
    case 'heritage':
      return { label: 'مكتبة تراثية ومخطوطات', Icon: ScrollText };
    case 'discovery':
      return { label: 'استكشاف وخرائط استشهاد', Icon: BookOpen };
    case 'integrity':
      return { label: 'النزاهة وتوثيق المراجع', Icon: ShieldCheck };
  }
}

export const ResearchPortalsHub: React.FC<ResearchPortalsHubProps> = ({
  onSendUrlToAnalyzer,
  onSearchInPortal,
}) => {
  const [bridgeQuery, setBridgeQuery] = useState('');
  const [portalFilterText, setPortalFilterText] = useState('');
  const [category, setCategory] = useState<'all' | ResearchPortal['category']>('all');
  const [customUrl, setCustomUrl] = useState('');
  const [showStandardsGuide, setShowStandardsGuide] = useState(true);

  const filtered = useMemo(() => {
    const q = portalFilterText.trim().toLowerCase();
    return RESEARCH_PORTALS.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.arabicLabel.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.regionOrScope.toLowerCase().includes(q) ||
        p.recognizedStandards.toLowerCase().includes(q)
      );
    });
  }, [category, portalFilterText]);

  const counts = useMemo(
    () => ({
      databases: RESEARCH_PORTALS.filter((p) => p.category === 'databases').length,
      strategic: RESEARCH_PORTALS.filter((p) => p.category === 'strategic').length,
      universities: RESEARCH_PORTALS.filter((p) => p.category === 'universities').length,
      libraries: RESEARCH_PORTALS.filter((p) => p.category === 'libraries').length,
      heritage: RESEARCH_PORTALS.filter((p) => p.category === 'heritage').length,
    }),
    []
  );

  const buildHref = (portal: ResearchPortal) => {
    if (bridgeQuery.trim() && portal.searchUrlTemplate) {
      return portal.searchUrlTemplate.replace('{query}', encodeURIComponent(bridgeQuery.trim()));
    }
    return portal.url;
  };

  return (
    <div dir="rtl" className="max-w-[1440px] mx-auto px-6 py-8 space-y-6">
      {/* Header Banner */}
      <div className="border-b border-stone-200 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2 max-w-3xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3A8A]">
            <Landmark className="w-4 h-4 shrink-0" />
            <span>الربط الفيدرالي المعتمد مع القواعد العلمية والجامعات والمكتبات التراثية ومراكز الفكر</span>
          </div>
          <h1 className="font-academic text-3xl font-bold text-[#1C1917]">
            بوابة المحركات والجامعات والمكتبات العالمية والتراثية والاستراتيجية
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            منظومة ربط موحّدة بالمنصات البحثية المحكّمة، مراكز الدراسات الاستراتيجية ومكافحة الإرهاب وهيئات الأمم
            المتحدة، مستودعات الجامعات العالمية والعربية، الفهارس الوطنية، والمكتبات التراثية المحقّقة وفق القواعد
            الأكاديمية الدولية.
          </p>
        </div>

        <div className="w-full lg:w-[440px] space-y-2">
          <label htmlFor="bridge-query" className="block text-xs font-semibold text-stone-700">
            استعلام بحثي موحد (يُمرَّر مباشرة إلى القواعد والجامعات والمكتبات ومراكز الفكر)
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              id="bridge-query"
              type="text"
              value={bridgeQuery}
              onChange={(e) => setBridgeQuery(e.target.value)}
              placeholder="مثال: مكافحة التطرف الرقمي، أو Counter-Terrorism Policy Analysis"
              className="w-full pr-9 pl-3 py-2.5 text-sm bg-white border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>
        </div>
      </div>

      {/* 5-Column Registry Coverage Strip */}
      <div className="bg-white border border-stone-200 rounded-md grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-stone-200">
        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500">قواعد البيانات والدوريات</div>
          <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums font-serif">
            {toArabicIndic(counts.databases)}
          </div>
          <p className="text-[11px] text-stone-500">EKB · PubMed · IEEE · ScienceDirect</p>
        </div>
        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500">مراكز الفكر والاستراتيجية والأمم المتحدة</div>
          <div className="text-2xl font-bold text-[#1E3A8A] tabular-nums font-serif">
            {toArabicIndic(counts.strategic)}
          </div>
          <p className="text-[11px] text-stone-500">ECSS · CSIS · Chatham House · UN CTED · اعتدال</p>
        </div>
        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500">الجامعات ومستودعات الأطروحات</div>
          <div className="text-2xl font-bold text-[#1C1917] tabular-nums font-serif">
            {toArabicIndic(counts.universities)}
          </div>
          <p className="text-[11px] text-stone-500">هارفارد · أكسفورد · كامبريدج · القاهرة · الأزهر</p>
        </div>
        <div className="p-4 space-y-1">
          <div className="text-xs text-stone-500">المكتبات الوطنية والفهارس</div>
          <div className="text-2xl font-bold text-[#14532D] tabular-nums font-serif">
            {toArabicIndic(counts.libraries)}
          </div>
          <p className="text-[11px] text-stone-500">WorldCat · الكونغرس · الإسكندرية · المنظومة</p>
        </div>
        <div className="p-4 space-y-1 col-span-2 lg:col-span-1">
          <div className="text-xs text-stone-500">المكتبات التراثية والمخطوطات</div>
          <div className="text-2xl font-bold text-[#78350F] tabular-nums font-serif">
            {toArabicIndic(counts.heritage)}
          </div>
          <p className="text-[11px] text-stone-500">الشاملة · تراث · الدرر السنية · الوقفية · ألكسو</p>
        </div>
      </div>

      {/* Global Academic Writing & Citation Standards Charter */}
      <div className="bg-white border border-stone-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 bg-[#FBF9F5] border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1C1917]">
            <Scale className="w-4 h-4 text-[#1E3A8A]" />
            <span>ميثاق القواعد الأكاديمية والعلمية العالمية المعتمدة في البحث والتأليف</span>
          </div>
          <button
            type="button"
            onClick={() => setShowStandardsGuide((v) => !v)}
            className="text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showStandardsGuide ? 'طيّ الضوابط' : 'عرض الضوابط كاملة'}
          </button>
        </div>
        {showStandardsGuide && (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
            {GLOBAL_ACADEMIC_STANDARDS.map((std) => (
              <div
                key={std.id}
                className="p-4 bg-[#FBF9F5] border border-stone-200 rounded-md space-y-2.5"
              >
                <h2 className="text-xs font-bold text-[#1E3A8A] leading-snug">{std.title}</h2>
                <p className="text-xs text-stone-700 leading-relaxed">{std.rule}</p>
                <ul className="space-y-1 text-[11px] text-stone-600 pt-1 border-t border-stone-200">
                  {std.requiredElements.map((el) => (
                    <li key={el} className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] shrink-0 mt-0.5" />
                      <span>{el}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Direct URL Ingestion Bar */}
      <div className="bg-white border border-stone-200 rounded-md p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-stone-800 shrink-0">
          <Globe className="w-4 h-4 text-[#1E3A8A]" />
          <span>تحليل واستخلاص رابط دراسة أو كتاب أو تقرير استراتيجي مباشر:</span>
        </div>
        <input
          type="url"
          dir="ltr"
          value={customUrl}
          onChange={(e) => setCustomUrl(e.target.value)}
          placeholder="https://doi.org/... أو رابط من EKB / ECSS / CSIS / Chatham House / PubMed / arXiv"
          className="flex-1 px-3 py-2 text-sm bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
        />
        <button
          type="button"
          onClick={() => {
            if (customUrl.trim()) onSendUrlToAnalyzer(customUrl.trim());
          }}
          disabled={!customUrl.trim()}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          استخلاص وتحليل المرجع
        </button>
      </div>

      {/* Category Filter + Instant Registry Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-[#EBE6DF]/60 p-1 rounded-md">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === tab.id
                  ? 'bg-white text-[#1E3A8A] shadow-xs font-semibold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={portalFilterText}
          onChange={(e) => setPortalFilterText(e.target.value)}
          placeholder="تصفية بالاسم أو المعيار (مثال: APA، استراتيجي، مكافحة الإرهاب، EKB)..."
          className="w-full lg:w-72 px-3 py-2 text-xs bg-white border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
        />
      </div>

      {/* Portals Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((portal) => {
          const href = buildHref(portal);
          const hasQueryBridge = Boolean(bridgeQuery.trim() && portal.searchUrlTemplate);
          const meta = getCategoryMeta(portal.category);
          const CatIcon = meta.Icon;
          const isAuthorizedExport = portal.accessType === 'authorized_export' || portal.supportsBibtexRis;

          return (
            <div
              key={portal.id}
              className="bg-white border border-stone-200 rounded-md p-5 flex flex-col justify-between gap-4 hover:border-stone-300 transition-colors"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A]">
                    <CatIcon className="w-3.5 h-3.5" />
                    <span>{meta.label}</span>
                  </span>
                  <span className="truncate">{portal.regionOrScope}</span>
                </div>

                <div className="space-y-0.5">
                  <h2 className="text-base font-bold text-[#1C1917]">{portal.arabicLabel}</h2>
                  <div className="text-xs font-mono-code text-stone-500 truncate">{portal.name}</div>
                </div>

                <p className="text-xs text-stone-600 leading-relaxed">{portal.description}</p>

                <div className="p-2.5 bg-[#FBF9F5] border border-stone-200 rounded text-[11px] space-y-1">
                  <div className="font-semibold text-[#78350F]">
                    المعيار المعتمد: {portal.recognizedStandards}
                  </div>
                  <div className="text-stone-600 leading-relaxed">{portal.citationRuleNote}</div>
                  {isAuthorizedExport && (
                    <div className="pt-1 border-t border-stone-200 text-[#14532D] font-semibold">
                      وصول مؤسسي مباشر · دعم استيراد ملفات BibTeX / RIS إلى مكتبة المشروع
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSearchInPortal(portal.id, bridgeQuery.trim())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>استجلاب وإدراج مرجع</span>
                </button>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] border border-[#1E3A8A]/30 rounded hover:bg-[#1E3A8A]/5 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>
                    {hasQueryBridge || portal.accessType === 'authorized_export'
                      ? 'بحث في الموقع الرسمي'
                      : 'فتح البوابة'}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
