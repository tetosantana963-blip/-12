import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpLeft,
  BookOpen,
  BookPlus,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileDown,
  Layers,
  Link2,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  Chapter,
  FootnoteItem,
  GeneratedOpeningSentenceLink,
  ManuscriptPage,
  QualitativeConceptLinkResult,
  QualitativeLinkingIntent,
} from '../types/academic';
import {
  canCiteSourceOnPage,
  formatFootnoteCitation,
  getCitationStyleShortLabel,
  getSourcePageLocations,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
} from '../lib/citations';
import {
  applyOpeningSentenceToPageContent,
  classifyQualitativeSource,
  extractOpeningSentenceFromText,
} from '../lib/qualitativeStudies';
import { fetchApiJson } from '../lib/apiClient';
import { createOrSavePage } from '../lib/firestoreService';

interface QualitativeConceptLinkerViewProps {
  uid: string;
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  activePage: ManuscriptPage | null;
  displayPageNumById: Map<string, number>;
  onSelectPage: (pageId: string) => void;
  onJumpToEditorPage: (chapterId: string, pageId: string) => void;
  onGoToSources: () => void;
  onGoToSearch: () => void;
}

const INTENT_OPTIONS: Array<{
  id: QualitativeLinkingIntent;
  label: string;
  description: string;
}> = [
  {
    id: 'chapter_opening',
    label: 'افتتاحية فصل / مبحث',
    description: 'تأسيس استهلال بحثي رصين ينطلق من مفاهيم الدراسات النوعية.',
  },
  {
    id: 'thematic_bridge',
    label: 'ربط موضوعي بالمتن',
    description: 'جسر انتقالي يصل بين الجملة الافتتاحية الحالية ومحاور الدراسات.',
  },
  {
    id: 'comparative_synthesis',
    label: 'تركيب مقارن',
    description: 'إبراز التقارب والتباين التفسيري بين نتائج الدراسات النوعية.',
  },
  {
    id: 'gap_framing',
    label: 'تأطير الفجوة البحثية',
    description: 'صياغة افتتاحية تكشف المساحة غير المدروسة انطلاقاً من الأدبيات.',
  },
];

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const QualitativeConceptLinkerView: React.FC<QualitativeConceptLinkerViewProps> = ({
  uid,
  project,
  chapters,
  pages,
  sources,
  activePage,
  displayPageNumById,
  onSelectPage,
  onJumpToEditorPage,
  onGoToSources,
  onGoToSearch,
}) => {
  const orderedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters]
  );

  const [sourceFilterMode, setSourceFilterMode] = useState<'qualitative_first' | 'all_sources'>('qualitative_first');
  const [sourceQuery, setSourceQuery] = useState('');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [targetChapterId, setTargetChapterId] = useState<string>(
    activePage?.chapterId || orderedChapters[0]?.id || ''
  );
  const [targetPageId, setTargetPageId] = useState<string>(activePage?.id || '');
  const [linkingIntent, setLinkingIntent] = useState<QualitativeLinkingIntent>('chapter_opening');
  const [focusConceptKeyword, setFocusConceptKeyword] = useState('');
  const [attachFootnotesOnInsert, setAttachFootnotesOnInsert] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<QualitativeConceptLinkResult | null>(null);

  const [editedSentences, setEditedSentences] = useState<Record<string, string>>({});
  const [applyingSentenceKey, setApplyingSentenceKey] = useState<string | null>(null);
  const [appliedSentenceIds, setAppliedSentenceIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sync default chapter & page selection if chapters/pages load asynchronously
  useEffect(() => {
    if (!targetChapterId && orderedChapters[0]?.id) {
      setTargetChapterId(activePage?.chapterId || orderedChapters[0].id);
    }
  }, [targetChapterId, orderedChapters, activePage?.chapterId]);

  const chapterPages = useMemo(() => {
    if (!targetChapterId) return pages;
    return pages.filter((p) => p.chapterId === targetChapterId);
  }, [pages, targetChapterId]);

  useEffect(() => {
    if (targetPageId && chapterPages.some((p) => p.id === targetPageId)) return;
    if (activePage && chapterPages.some((p) => p.id === activePage.id)) {
      setTargetPageId(activePage.id);
    } else {
      setTargetPageId(chapterPages[0]?.id || '');
    }
  }, [chapterPages, targetPageId, activePage]);

  const classifiedSources = useMemo(() => {
    return sources.map((src) => ({
      source: src,
      classification: classifyQualitativeSource(src),
    }));
  }, [sources]);

  const qualitativeSourcesCount = useMemo(
    () => classifiedSources.filter((item) => item.classification.isQualitativeLikely).length,
    [classifiedSources]
  );

  // Initialize selected sources smartly on mount/change
  useEffect(() => {
    if (sources.length === 0) {
      setSelectedSourceIds([]);
      return;
    }
    setSelectedSourceIds((prev) => {
      const validPrev = prev.filter((id) => sources.some((s) => s.id === id));
      if (validPrev.length > 0) return validPrev;
      const qualIds = classifiedSources
        .filter((item) => item.classification.isQualitativeLikely)
        .slice(0, 6)
        .map((item) => item.source.id);
      if (qualIds.length > 0) return qualIds;
      return sources.slice(0, 5).map((s) => s.id);
    });
  }, [sources, classifiedSources]);

  const sourcePageLocations = useMemo(
    () => getSourcePageLocations(pages, sources),
    [pages, sources]
  );

  const visibleSources = useMemo(() => {
    const q = sourceQuery.trim().toLowerCase();
    return classifiedSources.filter(({ source, classification }) => {
      if (
        sourceFilterMode === 'qualitative_first' &&
        qualitativeSourcesCount > 0 &&
        !classification.isQualitativeLikely
      ) {
        return false;
      }
      if (!q) return true;
      return (
        source.title.toLowerCase().includes(q) ||
        source.authors.toLowerCase().includes(q) ||
        (source.analyticalSummary || '').toLowerCase().includes(q) ||
        classification.methodologyTag.toLowerCase().includes(q)
      );
    });
  }, [classifiedSources, sourceFilterMode, qualitativeSourcesCount, sourceQuery]);

  const targetChapter = useMemo(
    () => orderedChapters.find((c) => c.id === targetChapterId) || null,
    [orderedChapters, targetChapterId]
  );

  const targetPage = useMemo(
    () => pages.find((p) => p.id === targetPageId) || null,
    [pages, targetPageId]
  );

  const targetPageDisplayNum = targetPage
    ? displayPageNumById.get(targetPage.id) ?? targetPage.pageNumber
    : null;

  const currentOpeningExcerpt = useMemo(
    () => (targetPage ? extractOpeningSentenceFromText(targetPage.content) : ''),
    [targetPage]
  );

  const sourceById = useMemo(
    () => new Map(sources.map((s) => [s.id, s])),
    [sources]
  );

  const handleToggleSource = (sourceId: string) => {
    setSelectedSourceIds((prev) => {
      if (prev.includes(sourceId)) return prev.filter((id) => id !== sourceId);
      if (prev.length >= 12) return prev;
      return [...prev, sourceId];
    });
  };

  const handleSelectQualitativeOnly = () => {
    const qualIds = classifiedSources
      .filter((c) => c.classification.isQualitativeLikely)
      .slice(0, 12)
      .map((c) => c.source.id);
    setSelectedSourceIds(qualIds.length > 0 ? qualIds : sources.slice(0, 12).map((s) => s.id));
  };

  const handleRunSynthesis = async () => {
    if (selectedSourceIds.length === 0) {
      setError('يرجى تحديد دراسة واحدة على الأقل من قائمة المصادر الجانبية.');
      return;
    }

    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const selectedPayload = classifiedSources
        .filter((item) => selectedSourceIds.includes(item.source.id))
        .slice(0, 12)
        .map(({ source, classification }) => ({
          id: source.id,
          title: source.title,
          authors: source.authors,
          year: source.year || '',
          publisherOrJournal: source.publisherOrJournal || '',
          methodologyTag: classification.methodologyTag,
          analyticalSummary: source.analyticalSummary || '',
          extractedExcerpt: source.extractedExcerpt || '',
          keyQuotes: (source.keyQuotes || []).slice(0, 4),
        }));

      const targetScopeLabel = targetPage
        ? `${targetChapter?.title || 'فصل'} — ص ${toArabicIndic(targetPageDisplayNum || targetPage.pageNumber)} (${targetPage.sectionTitle || 'متن'})`
        : targetChapter
          ? `${targetChapter.title} (صفحة افتتاحية جديدة)`
          : 'المخطوط الحالي';

      const data = await fetchApiJson<QualitativeConceptLinkResult>(
        '/api/manuscript/qualitative-concept-link',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            documentType: project.documentType,
            citationStyle: project.citationStyle,
            linkingIntent,
            targetScopeLabel,
            targetChapterTitle: targetChapter?.title || '',
            targetChapterObjective: targetChapter?.objective || '',
            currentOpeningExcerpt,
            focusConceptKeyword: focusConceptKeyword.trim(),
            sources: selectedPayload,
          }),
        }
      );

      setResult(data);
      const initialEdits: Record<string, string> = {};
      for (const item of data.openingSentences || []) {
        initialEdits[item.id] = item.openingSentence;
      }
      setEditedSentences(initialEdits);
      setAppliedSentenceIds({});
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر استخلاص المفاهيم وربط الجمل الافتتاحية في الوقت الحالي.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopySentence = async (id: string) => {
    const text = editedSentences[id] || '';
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 2200);
    } catch {
      setError('تعذر النسخ التلقائي إلى الحافظة؛ يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleApplyOpeningToManuscript = async (
    item: GeneratedOpeningSentenceLink,
    insertMode: 'prepend' | 'replace_opening' | 'append'
  ) => {
    const sentenceText = (editedSentences[item.id] ?? item.openingSentence).trim();
    if (!sentenceText) return;

    const effectiveChapterId = targetChapterId || orderedChapters[0]?.id;
    if (!effectiveChapterId) {
      setError('لا يوجد فصل محدد في المخطوط. أنشئ فصلاً أولاً لإدراج الجملة الافتتاحية.');
      return;
    }

    setApplyingSentenceKey(`${item.id}:${insertMode}`);
    setError(null);
    setNotice(null);

    try {
      const existingFootnotes: FootnoteItem[] = targetPage ? [...(targetPage.footnotes || [])] : [];
      const newFootnotesToAppend: FootnoteItem[] = [];
      const attachedMarkers: string[] = [];
      const skippedReasons: string[] = [];

      if (attachFootnotesOnInsert) {
        for (const sid of item.linkedSourceIds) {
          const src = sourceById.get(sid);
          if (!src) continue;
          const totalAfter = existingFootnotes.length + newFootnotesToAppend.length;
          if (totalAfter >= MAX_REFERENCES_PER_PAGE) {
            skippedReasons.push(`تجاوز حد الصفحة (${toArabicIndic(MAX_REFERENCES_PER_PAGE)} مراجع) لمرجع «${src.title}»`);
            continue;
          }

          if (targetPage) {
            const guard = canCiteSourceOnPage(sid, targetPage.id, pages, sources);
            if (!guard.allowed) {
              skippedReasons.push(guard.reason || `المرجع «${src.title}» مستخدم مسبقاً`);
              continue;
            }
          } else {
            const existingLocs = sourcePageLocations.get(sid) || [];
            if (existingLocs.length > 0) {
              skippedReasons.push(
                `المرجع «${src.title}» مستشهد به في ص ${existingLocs.map((l) => toArabicIndic(l.pageNumber)).join('، ')}`
              );
              continue;
            }
          }

          const nextNumber = totalAfter + 1;
          const marker = `(${toArabicIndic(nextNumber)})`;
          attachedMarkers.push(marker);
          newFootnotesToAppend.push({
            marker,
            text: formatFootnoteCitation(src, project.citationStyle),
            sourceId: src.id,
            sourceTitle: src.title,
            doiOrUrl: src.doiOrUrl || '',
            pageRef: '',
          });
        }
      }

      const decoratedSentence =
        attachedMarkers.length > 0
          ? `${sentenceText.replace(/[.]+$/, '')} ${attachedMarkers.join(' ')}.`
          : sentenceText;

      const updatedFootnotes = [...existingFootnotes, ...newFootnotesToAppend];

      if (targetPage) {
        const nextContent = applyOpeningSentenceToPageContent(
          targetPage.content || '',
          decoratedSentence,
          insertMode
        );
        await createOrSavePage(uid, project.id, {
          id: targetPage.id,
          chapterId: targetPage.chapterId,
          pageNumber: targetPage.pageNumber,
          sectionTitle: targetPage.sectionTitle,
          content: nextContent,
          footnotes: updatedFootnotes,
          humanityScore: targetPage.humanityScore,
          linguisticScore: targetPage.linguisticScore,
          citationAuditStatus: targetPage.citationAuditStatus || 'pending',
        });
        onSelectPage(targetPage.id);
      } else {
        const nextPageNumber =
          pages.reduce((max, p) => Math.max(max, p.pageNumber), 0) + 1;
        const createdId = await createOrSavePage(uid, project.id, {
          chapterId: effectiveChapterId,
          pageNumber: nextPageNumber,
          sectionTitle: targetChapter?.title
            ? `استهلال: ${targetChapter.title}`
            : 'الجملة الافتتاحية والربط المفاهيمي',
          content: decoratedSentence,
          footnotes: updatedFootnotes,
          humanityScore: 95,
          citationAuditStatus: 'pending',
        });
        onSelectPage(createdId);
      }

      setAppliedSentenceIds((prev) => ({ ...prev, [item.id]: true }));

      const citationNote =
        newFootnotesToAppend.length > 0
          ? ` مع إدراج ${toArabicIndic(newFootnotesToAppend.length)} حاشية موثقة وفق نظام ${getCitationStyleShortLabel(project.citationStyle)}.`
          : '';
      const skipNote =
        skippedReasons.length > 0
          ? ` (ملاحظة توثيق: ${skippedReasons[0]} — أُدرج الربط المفاهيمي دون تكرار الحاشية).`
          : '';

      setNotice(
        `تم تطبيق الجملة الافتتاحية المربوطة بالدراسات النوعية في ${
          targetPage
            ? `الصفحة ص ${toArabicIndic(targetPageDisplayNum || targetPage.pageNumber)}`
            : 'صفحة افتتاحية جديدة'
        }${citationNote}${skipNote}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر حفظ الجملة الافتتاحية في المخطوط.'
      );
    } finally {
      setApplyingSentenceKey(null);
    }
  };

  const handleExportSynthesisDoc = () => {
    if (!result) return;
    const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>مصفوفة المفاهيم والجمل الافتتاحية - ${escapeHtml(project.title)}</title>
<style>
  body { font-family: 'Amiri', 'Traditional Arabic', Georgia, serif; line-height: 1.85; color: #1C1917; max-width: 900px; margin: 36px auto; padding: 0 24px; }
  h1, h2, h3 { color: #1E3A8A; }
  .box { border: 1px solid #D6D3D1; padding: 14px 18px; margin-bottom: 16px; background: #FBF9F5; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #D6D3D1; padding: 9px 11px; text-align: right; vertical-align: top; }
  th { background: #F3EFE8; }
</style>
</head>
<body>
  <h1>خريطة المفاهيم والجمل الافتتاحية المرتبطة بالدراسات النوعية</h1>
  <div class="box">
    <p><strong>المشروع:</strong> ${escapeHtml(project.title)} — ${escapeHtml(project.field)}</p>
    <p><strong>الملف المنهجي للدراسات:</strong> ${escapeHtml(result.detectedMethodologyProfile)}</p>
    <p><strong>التركيب المفاهيمي العام:</strong> ${escapeHtml(result.synthesisOverview)}</p>
  </div>

  <h2>أولاً: شبكة المفاهيم المستخلصة من الدراسات النوعية</h2>
  <table>
    <thead>
      <tr>
        <th>المفهوم المحوري</th>
        <th>التعريف الإجرائي</th>
        <th>العلاقة المنهجية</th>
        <th>الشواهد من قائمة المصادر</th>
      </tr>
    </thead>
    <tbody>
      ${result.concepts
        .map(
          (c) => `
      <tr>
        <td><strong>${escapeHtml(c.conceptArabic)}</strong>${c.conceptEnglish ? `<br/><small>${escapeHtml(c.conceptEnglish)}</small>` : ''}</td>
        <td>${escapeHtml(c.theoreticalDefinition)}</td>
        <td>${escapeHtml(c.relationLabel)}</td>
        <td>${c.evidenceBySource
          .map(
            (ev) =>
              `<p style="margin:0 0 6px 0;"><strong>${escapeHtml(ev.authors)}${ev.year ? ` (${escapeHtml(ev.year)})` : ''}:</strong> ${escapeHtml(ev.evidenceNote)}</p>`
          )
          .join('')}</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>ثانياً: الجمل الافتتاحية المنسوجة للربط بالمخطوط</h2>
  ${result.openingSentences
    .map((o, idx) => {
      const text = editedSentences[o.id] ?? o.openingSentence;
      const linkedTitles = o.linkedSourceIds
        .map((sid) => sourceById.get(sid)?.title)
        .filter(Boolean)
        .join(' ؛ ');
      return `
      <div class="box">
        <h3>${toArabicIndic(idx + 1)}. ${escapeHtml(o.patternLabel)}</h3>
        <p style="font-size: 14pt;">${escapeHtml(text)}</p>
        <p><small><strong>المفاهيم المربوطة:</strong> ${o.linkedConcepts.map(escapeHtml).join(' · ')}</small></p>
        <p><small><strong>الدراسات المستند إليها:</strong> ${escapeHtml(linkedTitles)}</small></p>
        <p><small><strong>المسوغ البنائي:</strong> ${escapeHtml(o.pedagogicalRationale)}</small></p>
      </div>`;
    })
    .join('')}
</body>
</html>`;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qualitative_concepts_openings_${project.id}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice('تم تنزيل خريطة المفاهيم والجمل الافتتاحية (.doc) بنجاح.');
  };

  return (
    <div className="space-y-6">
      {/* Header & Target Controls */}
      <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#1E3A8A]">
              <Link2 className="w-5 h-5" />
              <span className="text-xs font-bold">
                أداة التركيب النوعي وصياغة الاستهلالات البحثية
              </span>
            </div>
            <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
              ربط الجمل الافتتاحية والمفاهيم بالدراسات النوعية في قائمة المصادر
            </h2>
            <p className="text-sm text-stone-600 max-w-3xl leading-relaxed">
              تستخلص هذه الأداة المفاهيم المحورية والعلاقات التفسيرية من الدراسات النوعية المتاحة في خزانة مصادرك، وتنسج جملاً افتتاحية أكاديمية متماسكة قابلة للإدراج المباشر في مستهل الفصول والصفحات مع ضبط الحواشي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {result && (
              <button
                type="button"
                onClick={handleExportSynthesisDoc}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#78350F] bg-[#FBF9F5] border border-[#78350F]/40 rounded-md hover:bg-[#78350F]/10 transition-colors cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>تصدير المصفوفة (.doc)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRunSynthesis()}
              disabled={loading || selectedSourceIds.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1E3A8A] text-white text-xs font-bold rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ استخلاص المفاهيم وصياغة الافتتاحيات...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {result ? 'تحديث الربط المفاهيمي والجمل' : 'تحليل الدراسات النوعية وصياغة الافتتاحيات'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Target Manuscript Location + Linking Intent */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-1.5">
            <label className="block text-xs font-bold text-stone-700">
              الفصل المستهدف في المخطوط:
            </label>
            <select
              value={targetChapterId}
              onChange={(e) => setTargetChapterId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            >
              {orderedChapters.length === 0 ? (
                <option value="">لا توجد فصول مخططة بعد</option>
              ) : (
                orderedChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {toArabicIndic(ch.orderIndex)}. {ch.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="lg:col-span-4 space-y-1.5">
            <label className="block text-xs font-bold text-stone-700">
              الصفحة المستهدفة للإدراج:
            </label>
            <select
              value={targetPageId}
              onChange={(e) => setTargetPageId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            >
              <option value="">إنشاء صفحة افتتاحية جديدة في هذا الفصل</option>
              {chapterPages.map((pg) => {
                const num = displayPageNumById.get(pg.id) ?? pg.pageNumber;
                return (
                  <option key={pg.id} value={pg.id}>
                    ص {toArabicIndic(num)} — {pg.sectionTitle || 'متن البحث'} ({toArabicIndic(pg.footnotes?.length || 0)}/{toArabicIndic(MAX_REFERENCES_PER_PAGE)} حواشٍ)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="lg:col-span-4 space-y-1.5">
            <label className="block text-xs font-bold text-stone-700">
              محور مفاهيمي أو كلمة مفتاحية للتركيز (اختياري):
            </label>
            <input
              type="text"
              value={focusConceptKeyword}
              onChange={(e) => setFocusConceptKeyword(e.target.value)}
              placeholder="مثال: الهوية البحثية، التمكين، التجربة المعيشة..."
              className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>
        </div>

        {/* Intent Segmented Options */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-stone-700">نمط الصياغة الافتتاحية المطلوب:</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {INTENT_OPTIONS.map((opt) => {
              const active = linkingIntent === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLinkingIntent(opt.id)}
                  className={`text-right p-3 rounded-md border transition-colors cursor-pointer space-y-1 ${
                    active
                      ? 'bg-[#1E3A8A]/[0.05] border-[#1E3A8A] text-[#1C1917]'
                      : 'bg-[#FBF9F5] border-stone-200 text-stone-700 hover:border-stone-300'
                  }`}
                >
                  <div className="text-xs font-bold text-[#1C1917]">{opt.label}</div>
                  <p className="text-[11px] text-stone-600 leading-relaxed">{opt.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {currentOpeningExcerpt && (
          <div className="p-3.5 rounded border border-stone-200 bg-[#FBF9F5] space-y-1">
            <div className="text-[11px] font-bold text-stone-600">
              الجملة الافتتاحية الحالية في الصفحة ص {toArabicIndic(targetPageDisplayNum || 1)}:
            </div>
            <p className="font-academic text-sm text-[#1C1917] leading-relaxed">
              «{currentOpeningExcerpt}»
            </p>
          </div>
        )}
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-md flex items-center gap-2.5 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Split Workbench: Left (RTL right) Sources Selector + Right (RTL left) Synthesis & Opening Sentences */}
      {sources.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-4">
          <h3 className="font-academic text-xl font-bold text-[#1C1917]">
            قائمة المصادر الحالية فارغة
          </h3>
          <p className="text-sm text-stone-600 max-w-xl mx-auto leading-relaxed">
            تعتمد هذه الأداة على الدراسات النوعية المحفوظة في قائمة مصادر المشروع. أضف مراجعك عبر البحث الأكاديمي أو برفع ملفات الدراسات ثم عد للربط المفاهيمي.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToSearch}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#1E3A8A] text-white text-xs font-bold rounded-md hover:bg-[#172554] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>البحث عن دراسات نوعية</span>
            </button>
            <button
              type="button"
              onClick={onGoToSources}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#FBF9F5] border border-stone-300 text-stone-800 text-xs font-semibold rounded-md hover:bg-stone-100 transition-colors cursor-pointer"
            >
              <BookPlus className="w-3.5 h-3.5" />
              <span>فتح قائمة المصادر</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Column 1 (4 cols): Qualitative Studies Selector from SourceLibrary */}
          <aside className="lg:col-span-4 bg-white border border-stone-200 rounded-md p-4 space-y-4">
            <div className="space-y-2 border-b border-stone-200 pb-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1C1917]">
                  الدراسات المتاحة في قائمة المصادر
                </h3>
                <span className="text-xs font-bold text-[#1E3A8A] tabular-nums">
                  {toArabicIndic(selectedSourceIds.length)} / {toArabicIndic(sources.length)} محددة
                </span>
              </div>
              <p className="text-[11px] text-stone-600 leading-relaxed">
                رُصدت <strong className="tabular-nums">{toArabicIndic(qualitativeSourcesCount)}</strong> دراسة ذات مؤشرات منهجية نوعية من أصل <strong className="tabular-nums">{toArabicIndic(sources.length)}</strong> مصدر بالمشروع.
              </p>

              {/* Mode switcher: Qualitative detected vs All sources */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EBE6DF]/70 rounded">
                <button
                  type="button"
                  onClick={() => setSourceFilterMode('qualitative_first')}
                  className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    sourceFilterMode === 'qualitative_first'
                      ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  الدراسات النوعية ({toArabicIndic(qualitativeSourcesCount)})
                </button>
                <button
                  type="button"
                  onClick={() => setSourceFilterMode('all_sources')}
                  className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    sourceFilterMode === 'all_sources'
                      ? 'bg-white text-[#1E3A8A] font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  كافة المصادر ({toArabicIndic(sources.length)})
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute right-2.5 top-2.5" />
                  <input
                    type="text"
                    value={sourceQuery}
                    onChange={(e) => setSourceQuery(e.target.value)}
                    placeholder="تصفية بالعنوان أو المفهوم أو المؤلف..."
                    className="w-full pr-8 pl-2.5 py-1.5 text-xs bg-[#FBF9F5] border border-stone-200 rounded focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSelectQualitativeOnly}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-[#1E3A8A] bg-[#FBF9F5] border border-stone-200 rounded hover:border-[#1E3A8A]/40 cursor-pointer shrink-0"
                >
                  تحديد النوعية
                </button>
              </div>
            </div>

            <div className="space-y-2.5 max-h-[620px] overflow-y-auto pl-1">
              {visibleSources.length === 0 ? (
                <div className="p-5 text-center text-xs text-stone-500 bg-[#FBF9F5] border border-stone-200 rounded space-y-2">
                  <p>لا توجد دراسات نوعية مرصودة بوضوح في العناوين؛ يمكنك عرض كافة المصادر لاختيار الدراسات المراد ربطها.</p>
                  <button
                    type="button"
                    onClick={() => setSourceFilterMode('all_sources')}
                    className="text-[#1E3A8A] font-bold underline cursor-pointer"
                  >
                    عرض كافة المصادر ({toArabicIndic(sources.length)})
                  </button>
                </div>
              ) : (
                visibleSources.map(({ source, classification }) => {
                  const isChecked = selectedSourceIds.includes(source.id);
                  const usedLocs = sourcePageLocations.get(source.id) || [];
                  const citedElsewhere = usedLocs.length > 0;
                  return (
                    <label
                      key={source.id}
                      className={`block p-3 rounded border transition-colors cursor-pointer space-y-1.5 ${
                        isChecked
                          ? 'bg-[#1E3A8A]/[0.04] border-[#1E3A8A]'
                          : 'bg-[#FBF9F5] border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleSource(source.id)}
                          className="mt-1 accent-[#1E3A8A]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-xs font-bold text-[#1C1917] leading-snug">
                            {source.title}
                          </div>
                          <div className="text-[11px] text-stone-600">
                            {source.authors}
                            {source.year ? ` · ${source.year}` : ''}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px]">
                            <span className="font-semibold text-[#1E3A8A]">
                              {classification.methodologyTag}
                            </span>
                            <span aria-hidden="true" className="text-stone-300">
                              ·
                            </span>
                            <span className="text-stone-500 tabular-nums">
                              {toArabicIndic(source.keyQuotes?.length || 0)} اقتباسات
                            </span>
                            <span aria-hidden="true" className="text-stone-300">
                              ·
                            </span>
                            <span className={citedElsewhere ? 'text-[#78350F]' : 'text-emerald-800'}>
                              {citedElsewhere
                                ? `موثق في ص ${usedLocs.map((l) => toArabicIndic(l.pageNumber)).join('، ')}`
                                : 'متاح للتوثيق بالحاشية'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </aside>

          {/* Column 2 (8 cols): Concepts Matrix & Curated Opening Sentences */}
          <div className="lg:col-span-8 space-y-6">
            {!result && !loading && (
              <div className="bg-white border border-stone-200 rounded-md p-10 text-center space-y-4">
                <div className="w-12 h-12 mx-auto rounded-md bg-[#FBF9F5] border border-stone-200 flex items-center justify-center text-[#1E3A8A]">
                  <Layers className="w-6 h-6" />
                </div>
                <h3 className="font-academic text-xl font-bold text-[#1C1917]">
                  اختر الدراسات النوعية من القائمة ثم ابدأ الربط المفاهيمي
                </h3>
                <p className="text-sm text-stone-600 max-w-xl mx-auto leading-relaxed">
                  سيتم تحليل الملخصات التحليلية والاقتباسات الحقيقية للمصادر المحددة ({toArabicIndic(selectedSourceIds.length)} مصادر) لاستخراج خريطة المفاهيم المشتركة وصياغة ٤ بدائل رصينة للجملة الافتتاحية.
                </p>
              </div>
            )}

            {loading && (
              <div className="bg-white border border-stone-200 rounded-md p-12 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-[#1E3A8A] mx-auto" />
                <div className="font-academic text-lg font-bold text-[#1C1917]">
                  جارٍ بناء شبكة المفاهيم ونسج الجمل الافتتاحية من الدراسات النوعية...
                </div>
                <p className="text-xs text-stone-600">
                  تتم مطابقة المفاهيم الإجرائية، وتحديد نقاط التقارب والتباين، وربط كل جملة افتتاحية بمصادرها الفعلية.
                </p>
              </div>
            )}

            {result && !loading && (
              <div className="space-y-6">
                {/* Synthesis Overview Strip */}
                <div className="bg-white border border-stone-200 rounded-md p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2.5">
                    <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                      التركيب المفاهيمي والمنهجي للدراسات المحددة
                    </h3>
                    <span className="text-xs font-semibold text-[#78350F]">
                      {result.detectedMethodologyProfile}
                    </span>
                  </div>
                  <p className="font-academic text-base text-[#1C1917] leading-relaxed">
                    {result.synthesisOverview}
                  </p>
                </div>

                {/* 1. Extracted Qualitative Concepts Matrix */}
                <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3">
                    <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                      شبكة المفاهيم المستخلصة ({toArabicIndic(result.concepts.length)})
                    </h3>
                    <span className="text-xs text-stone-500">
                      مرتبطة بالشواهد والمؤلفين من قائمة المصادر
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    {result.concepts.map((concept) => {
                      const relStyle =
                        concept.relationType === 'convergence'
                          ? 'text-emerald-800 border-emerald-200 bg-emerald-50/60'
                          : concept.relationType === 'divergence'
                            ? 'text-[#78350F] border-amber-200 bg-amber-50/60'
                            : 'text-[#1E3A8A] border-[#1E3A8A]/25 bg-[#1E3A8A]/[0.04]';
                      return (
                        <div
                          key={concept.id}
                          className="p-4 rounded border border-stone-200 bg-[#FBF9F5] space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="font-academic text-base font-bold text-[#1C1917]">
                                {concept.conceptArabic}
                              </span>
                              {concept.conceptEnglish && (
                                <span className="text-xs font-mono text-stone-500">
                                  ({concept.conceptEnglish})
                                </span>
                              )}
                            </div>
                            <span className={`px-2 py-0.5 text-[11px] font-bold border rounded ${relStyle}`}>
                              {concept.relationLabel}
                            </span>
                          </div>

                          <p className="text-xs text-stone-700 leading-relaxed">
                            {concept.theoreticalDefinition}
                          </p>

                          {concept.evidenceBySource.length > 0 && (
                            <div className="pt-2 border-t border-stone-200/80 space-y-1.5">
                              <div className="text-[11px] font-bold text-stone-600">
                                الشواهد المرجعية في قائمة المصادر:
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {concept.evidenceBySource.map((ev, eIdx) => (
                                  <div
                                    key={`${ev.sourceId}-${eIdx}`}
                                    className="p-2.5 rounded bg-white border border-stone-200 text-[11px] space-y-1"
                                  >
                                    <div className="font-bold text-[#1E3A8A]">
                                      {ev.authors} {ev.year ? `(${ev.year})` : ''} — {ev.sourceTitle}
                                    </div>
                                    <p className="text-stone-700 leading-relaxed">
                                      {ev.evidenceNote}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Opening Sentences Composer & Direct Manuscript Insertion */}
                <div className="bg-white border border-stone-200 rounded-md p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-3">
                    <div>
                      <h3 className="font-academic text-lg font-bold text-[#1C1917]">
                        الجمل الافتتاحية المنسوجة للربط المباشر ({toArabicIndic(result.openingSentences.length)})
                      </h3>
                      <p className="text-xs text-stone-500 mt-0.5">
                        يمكنك تحرير الصياغة أو إدراجها مباشرة في الصفحة المستهدفة مع مراعاة حد ٣ مراجع/صفحة دون تكرار.
                      </p>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={attachFootnotesOnInsert}
                        onChange={(e) => setAttachFootnotesOnInsert(e.target.checked)}
                        className="accent-[#1E3A8A]"
                      />
                      <span>إرفاق الحواشي للمصادر المتاحة تلقائياً</span>
                    </label>
                  </div>

                  <div className="space-y-4">
                    {result.openingSentences.map((item, idx) => {
                      const currentDraft = editedSentences[item.id] ?? item.openingSentence;
                      const isApplied = Boolean(appliedSentenceIds[item.id]);
                      const linkedSources = item.linkedSourceIds
                        .map((sid) => sourceById.get(sid))
                        .filter(Boolean) as AcademicSource[];

                      return (
                        <div
                          key={item.id}
                          className="p-4 rounded-md border border-stone-200 bg-[#FBF9F5] space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-[#1E3A8A] tabular-nums">
                                {toArabicIndic(idx + 1)}. {item.patternLabel}
                              </span>
                              <span aria-hidden="true" className="text-stone-300">
                                ·
                              </span>
                              <span className="text-stone-600">
                                المفاهيم: {item.linkedConcepts.join('، ')}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleCopySentence(item.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-stone-700 bg-white border border-stone-300 rounded hover:bg-stone-100 transition-colors cursor-pointer"
                            >
                              {copiedId === item.id ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                  <span>تم النسخ</span>
                                </>
                              ) : (
                                <>
                                  <ClipboardCopy className="w-3 h-3" />
                                  <span>نسخ الجملة</span>
                                </>
                              )}
                            </button>
                          </div>

                          <textarea
                            rows={3}
                            value={currentDraft}
                            onChange={(e) =>
                              setEditedSentences((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="w-full font-academic text-base text-[#1C1917] bg-white border border-stone-200 rounded p-3 leading-relaxed focus:outline-none focus:border-[#1E3A8A]"
                          />

                          <p className="text-[11px] text-stone-600 leading-relaxed">
                            <strong className="text-[#78350F]">المسوّغ المنهجي: </strong>
                            {item.pedagogicalRationale}
                          </p>

                          {/* Linked Sources Citation Guard Preview */}
                          {linkedSources.length > 0 && (
                            <div className="text-[11px] text-stone-700 bg-white border border-stone-200 rounded p-2.5 space-y-1">
                              <div className="font-bold text-stone-600">
                                المصادر المربوطة في هذه الجملة:
                              </div>
                              {linkedSources.map((src) => {
                                const usedLocs = sourcePageLocations.get(src.id) || [];
                                const canCite =
                                  usedLocs.length === 0 &&
                                  (!targetPage || (targetPage.footnotes?.length || 0) < MAX_REFERENCES_PER_PAGE);
                                return (
                                  <div
                                    key={src.id}
                                    className="flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <span className="truncate">
                                      • {src.authors} — {src.title}
                                    </span>
                                    <span className={canCite ? 'text-emerald-800 font-semibold' : 'text-[#78350F]'}>
                                      {usedLocs.length > 0
                                        ? `موثق في ص ${usedLocs.map((l) => toArabicIndic(l.pageNumber)).join('، ')}`
                                        : targetPage && (targetPage.footnotes?.length || 0) >= MAX_REFERENCES_PER_PAGE
                                          ? 'الصفحة مكتملة الحواشي (٣/٣)'
                                          : 'جاهز لإرفاق الحاشية'}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Action Buttons */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleApplyOpeningToManuscript(item, 'prepend')}
                                disabled={applyingSentenceKey !== null}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-45"
                              >
                                {applyingSentenceKey === `${item.id}:prepend` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {targetPage
                                    ? `إدراج كافتتاحية في ص ${toArabicIndic(targetPageDisplayNum || targetPage.pageNumber)}`
                                    : 'إنشاء صفحة افتتاحية جديدة في الفصل'}
                                </span>
                              </button>

                              {targetPage && currentOpeningExcerpt && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleApplyOpeningToManuscript(item, 'replace_opening')
                                  }
                                  disabled={applyingSentenceKey !== null}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#78350F] bg-white border border-[#78350F]/40 rounded hover:bg-[#78350F]/10 transition-colors cursor-pointer disabled:opacity-45"
                                >
                                  <span>استبدال الجملة الافتتاحية الحالية</span>
                                </button>
                              )}

                              {targetPage && (
                                <button
                                  type="button"
                                  onClick={() => void handleApplyOpeningToManuscript(item, 'append')}
                                  disabled={applyingSentenceKey !== null}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded hover:bg-stone-100 transition-colors cursor-pointer disabled:opacity-45"
                                >
                                  <span>إدراج كفقرة ربط تالية</span>
                                </button>
                              )}
                            </div>

                            {isApplied && targetPage && (
                              <button
                                type="button"
                                onClick={() =>
                                  onJumpToEditorPage(targetPage.chapterId, targetPage.id)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>عرض في محرر المخطوط</span>
                                <ArrowUpLeft className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
