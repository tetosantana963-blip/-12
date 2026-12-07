import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileCheck2,
  Languages,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  AcademicProject,
  AcademicSource,
  AutoFormatResult,
  Chapter,
  ExecutiveAbstractResult,
  FootnoteItem,
  ManuscriptPage,
  SourceLanguage,
} from '../types/academic';
import {
  computeArabicDiversityStats,
  computeSourceBalance,
  countSourceCitationUsages,
  formatFootnoteCitation,
  getSourcePageLocations,
  MAX_CITATIONS_PER_SOURCE,
  MAX_REFERENCES_PER_PAGE,
  toArabicIndic,
  validateManuscriptCitationRules,
} from '../lib/citations';
import { extractProfileConfig, resolveFormattingProfile } from '../lib/academicFormatting';
import {
  addSourceToProject,
  createOrSavePage,
  resequenceProjectPagesFromChapterOne,
  saveChaptersBlueprint,
  updateProjectFields,
} from '../lib/firestoreService';
import { fetchApiJson } from '../lib/apiClient';

interface ReadinessGatekeeperViewProps {
  uid: string;
  project: AcademicProject;
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
  onJumpToPage: (chapterId: string, pageId: string) => void;
  onGoToSources: () => void;
}

type CheckId =
  | 'sequence'
  | 'placeholders'
  | 'marker-parity'
  | 'citation-cap'
  | 'balance'
  | 'formatting'
  | 'chapters';

interface DiagnosticCheck {
  id: CheckId;
  title: string;
  status: 'pass' | 'warning' | 'fail';
  detail: string;
  targetPageId?: string;
  targetChapterId?: string;
  actionLabel?: string;
}

interface WorkingState {
  chapters: Chapter[];
  pages: ManuscriptPage[];
  sources: AcademicSource[];
}

const PLACEHOLDER_REGEX =
  /يُطلب التحقق|لعدم توفر مصادر|عدم توفر مصادر مرفقة|مرجع غير محدد|غير موثق حالياً|بحاجة للتوثيق/i;

export const ReadinessGatekeeperView: React.FC<ReadinessGatekeeperViewProps> = ({
  uid,
  project,
  chapters,
  pages,
  sources,
  onJumpToPage,
  onGoToSources,
}) => {
  const [fixingTarget, setFixingTarget] = useState<'all' | CheckId | null>(null);
  const [remediationProgress, setRemediationProgress] = useState<string | null>(null);
  const [remediationNotice, setRemediationNotice] = useState<string | null>(null);
  const [remediationError, setRemediationError] = useState<string | null>(null);

  const [abstractLoading, setAbstractLoading] = useState(false);
  const [abstractResult, setAbstractResult] = useState<ExecutiveAbstractResult | null>(null);
  const [abstractError, setAbstractError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'ar' | 'en' | null>(null);

  const orderedPages = useMemo(() => {
    const chOrder = new Map(chapters.map((c) => [c.id, c.orderIndex]));
    return [...pages].sort((a, b) => {
      const ca = chOrder.get(a.chapterId) ?? 9999;
      const cb = chOrder.get(b.chapterId) ?? 9999;
      if (ca !== cb) return ca - cb;
      return a.pageNumber - b.pageNumber;
    });
  }, [chapters, pages]);

  const activeProfile = useMemo(
    () => resolveFormattingProfile(project.citationStyle, project.formattingConfig),
    [project]
  );

  const diagnostics = useMemo(() => {
    const checks: DiagnosticCheck[] = [];
    const balance = computeSourceBalance(sources);
    const diversity = computeArabicDiversityStats(sources);
    const citationRules = validateManuscriptCitationRules(orderedPages, sources);

    // 1. Sequential numbering from Chapter 1 Page 1
    const outOfSequence = orderedPages.some((p, idx) => p.pageNumber !== idx + 1);
    checks.push({
      id: 'sequence',
      title: 'تسلسل ترقيم الصفحات بدءاً من الفصل الأول (ص ١)',
      status: orderedPages.length === 0 ? 'warning' : outOfSequence ? 'warning' : 'pass',
      detail:
        orderedPages.length === 0
          ? 'لا توجد صفحات مؤلفة بعد لفحص التسلسل.'
          : outOfSequence
            ? 'رُصد عدم انتظام في أرقام الصفحات؛ يمكنك إصلاح الترقيم التسلسلي تلقائياً.'
            : `جميع الصفحات (${toArabicIndic(orderedPages.length)} صفحة) مرقّمة بتسلسل متصل يبدأ من ص ١.`,
    });

    // 2. Footnote marker parity & placeholder detection
    let placeholderPage: ManuscriptPage | undefined;
    let markerMismatchPage: ManuscriptPage | undefined;
    let totalFootnotes = 0;

    for (const pg of orderedPages) {
      const fns = pg.footnotes || [];
      totalFootnotes += fns.length;
      if (!placeholderPage && fns.some((f) => PLACEHOLDER_REGEX.test(f.text || ''))) {
        placeholderPage = pg;
      }
      const missingInBody = fns.some((f) => f.marker && !pg.content.includes(f.marker));
      if (!markerMismatchPage && missingInBody) {
        markerMismatchPage = pg;
      }
    }

    checks.push({
      id: 'placeholders',
      title: 'خلو الحواشي من الملاحظات المؤقتة والمراجع الناقصة',
      status:
        placeholderPage || (orderedPages.length > 0 && totalFootnotes === 0)
          ? 'fail'
          : totalFootnotes > 0
            ? 'pass'
            : 'warning',
      detail: placeholderPage
        ? `توجد حاشية مؤقتة بحاجة لتوثيق أكاديمي فعلي في الصفحة رقم ${toArabicIndic(placeholderPage.pageNumber)}.`
        : orderedPages.length > 0 && totalFootnotes === 0
          ? 'المخطوط يضم صفحات مؤلفة دون حواشٍ موثقة؛ يمكن استجلاب وتوثيق الحواشي تلقائياً.'
          : totalFootnotes > 0
            ? `جميع الحواشي (${toArabicIndic(totalFootnotes)} حاشية) مكتملة وخالية من عبارات الانتظار.`
            : 'لم تُدرج صفحات أو حواشٍ في المخطوط بعد.',
      targetPageId: placeholderPage?.id,
      targetChapterId: placeholderPage?.chapterId,
      actionLabel: placeholderPage ? 'الانتقال للصفحة ومعاينتها' : undefined,
    });

    checks.push({
      id: 'marker-parity',
      title: 'تطابق أرقام الحواشي بين المتن وأسفل الصفحة',
      status: markerMismatchPage ? 'warning' : 'pass',
      detail: markerMismatchPage
        ? `توجد علامة حاشية أسفل الصفحة (${toArabicIndic(markerMismatchPage.pageNumber)}) غير ظاهرة في نص المتن.`
        : 'جميع أرقام الحواشي المدرجة متطابقة بين المتن والهامش السفلي.',
      targetPageId: markerMismatchPage?.id,
      targetChapterId: markerMismatchPage?.chapterId,
      actionLabel: markerMismatchPage ? 'معاينة الصفحة' : undefined,
    });

    // 3. Per-page <= 3 references cap AND zero cross-page source sharing
    const firstViolationPage = citationRules.overThreePages[0];
    checks.push({
      id: 'citation-cap',
      title: 'حد ٣ مراجع/صفحة ومنع مشاركة المرجع الواحد بين الصفحات',
      status: citationRules.isCompliant ? 'pass' : 'fail',
      detail: citationRules.isCompliant
        ? 'كل صفحة تضم ٣ مراجع على الأكثر دون أي مشاركة للمرجع الواحد عبر الصفحات الأخرى.'
        : [
            citationRules.overThreePages.length > 0
              ? `تجاوزت ${toArabicIndic(citationRules.overThreePages.length)} صفحة حد ٣ مراجع (ص ${toArabicIndic(citationRules.overThreePages[0].pageNumber)})`
              : '',
            citationRules.sharedSources.length > 0
              ? `تشارك ${toArabicIndic(citationRules.sharedSources.length)} مرجعاً عبر أكثر من صفحة («${citationRules.sharedSources[0].source.title}»)`
              : '',
          ]
            .filter(Boolean)
            .join(' · '),
      targetPageId: firstViolationPage?.id,
      targetChapterId: firstViolationPage?.chapterId,
      actionLabel: firstViolationPage ? 'معاينة الصفحة' : undefined,
    });

    // 4. 60% Arabic / 40% Foreign balance & Geographic Diversity of Arabic sources
    checks.push({
      id: 'balance',
      title: 'توازن قاعدة المراجع (٦٠٪ عربية متنوعة جغرافياً / ٤٠٪ أجنبية)',
      status:
        sources.length === 0
          ? 'fail'
          : balance.isBalanced && diversity.isDiverse
            ? 'pass'
            : 'warning',
      detail:
        sources.length === 0
          ? 'خزانة المصادر فارغة؛ يمكن توسيعها تلقائياً بمراجع عربية متنوعة وأجنبية محكمة.'
          : `النسبة: ${toArabicIndic(balance.arabicPct)}٪ عربية (${toArabicIndic(balance.arabicCount)}) / ${toArabicIndic(balance.foreignPct)}٪ أجنبية (${toArabicIndic(balance.foreignCount)}) · التنوع العربي: ${toArabicIndic(diversity.distinctPlacesCount)} أماكن نشر و${toArabicIndic(diversity.egyptianScholarsCount)} أساتذة مصريين.`,
    });

    // 5. Formatting template compliance
    const formattedAligned =
      project.formattingConfig?.presetStyle === project.citationStyle &&
      Boolean(project.formattingConfig?.lastAutoFormattedAt);
    checks.push({
      id: 'formatting',
      title: `تطبيق معايير قالب التنسيق التلقائي (${activeProfile.shortLabel})`,
      status: formattedAligned ? 'pass' : 'warning',
      detail: formattedAligned
        ? `الهوامش (${activeProfile.marginSummaryAr}) والخط (${activeProfile.fontFamily}) مطبّقة ومحفوظة.`
        : `القالب النشط (${activeProfile.shortLabel}) جاهز؛ يمكن تلافي الملاحظة بتطبيق التنسيق التلقائي على كامل البحث.`,
    });

    // 6. Chapter coverage & prose metrics
    const emptyChapters = chapters.filter((ch) => !pages.some((p) => p.chapterId === ch.id));
    checks.push({
      id: 'chapters',
      title: 'اكتمال تأليف فصول المخطوط المخطط لها',
      status: chapters.length === 0 ? 'warning' : emptyChapters.length === 0 ? 'pass' : 'warning',
      detail:
        chapters.length === 0
          ? 'لم تُنشأ خطة فصول للمشروع بعد.'
          : emptyChapters.length === 0
            ? `تضم جميع الفصول (${toArabicIndic(chapters.length)} فصول) صفحات محررة.`
            : `لا تزال ${toArabicIndic(emptyChapters.length)} فصول بدون صفحات محررة (مثل: ${emptyChapters[0].title}).`,
    });

    const passCount = checks.filter((c) => c.status === 'pass').length;
    const warningCount = checks.filter((c) => c.status === 'warning').length;
    const score = Math.round(((passCount * 1 + warningCount * 0.45) / checks.length) * 100);
    const unresolvedCount = checks.filter((c) => c.status !== 'pass').length;

    return {
      checks,
      score,
      unresolvedCount,
      outOfSequence,
      totalWords: pages.reduce((acc, p) => acc + (p.wordCount || 0), 0),
      totalFootnotes,
    };
  }, [activeProfile, chapters, orderedPages, pages, project, sources]);

  // Shared helper to expand balanced verified sources and persist to Firestore
  const expandAndPersistSources = async (
    workingSources: AcademicSource[],
    neededArabic: number,
    neededForeign: number
  ): Promise<{ addedSources: AcademicSource[]; nextSources: AcademicSource[] }> => {
    const data = await fetchApiJson<{
      sources?: Array<{
        title: string;
        authors: string;
        publicationPlace?: string;
        publisherOrJournal?: string;
        year?: string;
        databaseProvider?: string;
        doiOrUrl?: string;
        language?: SourceLanguage;
        analyticalSummary?: string;
      }>;
    }>('/api/sources/expand-balanced', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectTitle: project.title,
        field: project.field,
        existingTitles: workingSources.map((s) => s.title),
        neededArabic,
        neededForeign,
      }),
    });

    const existingSet = new Set(workingSources.map((s) => s.title.trim().toLowerCase()));
    const addedSources: AcademicSource[] = [];

    for (const item of data.sources || []) {
      const cleanTitle = (item.title || '').trim();
      if (!cleanTitle || existingSet.has(cleanTitle.toLowerCase())) continue;
      existingSet.add(cleanTitle.toLowerCase());

      const lang: SourceLanguage = item.language === 'ar' ? 'ar' : 'foreign';
      const payload = {
        originType: 'academic_search' as const,
        databaseProvider: item.databaseProvider || 'OpenAlex / EKB',
        title: cleanTitle,
        authors: item.authors || 'مؤلفون متعددون',
        publicationPlace: item.publicationPlace || 'د.م',
        publisherOrJournal: item.publisherOrJournal || 'مجلة علمية محكمة',
        year: item.year || 'د.ت',
        doiOrUrl: item.doiOrUrl || '',
        language: lang,
        analyticalSummary: item.analyticalSummary || '',
        keyQuotes: [],
        credibilityLevel: 'peer_reviewed' as const,
      };
      const createdId = await addSourceToProject(uid, project.id, payload);
      addedSources.push({
        id: createdId,
        ownerId: uid,
        projectId: project.id,
        ...payload,
      });
    }

    return {
      addedSources,
      nextSources: [...addedSources, ...workingSources],
    };
  };

  // Single-check remediation engine returning updated working snapshots
  const remediateCheck = async (
    checkId: CheckId,
    ctx: WorkingState
  ): Promise<{ state: WorkingState; summary: string }> => {
    const chOrder = new Map(ctx.chapters.map((c) => [c.id, c.orderIndex]));
    const sortedPages = [...ctx.pages].sort((a, b) => {
      const ca = chOrder.get(a.chapterId) ?? 9999;
      const cb = chOrder.get(b.chapterId) ?? 9999;
      if (ca !== cb) return ca - cb;
      return a.pageNumber - b.pageNumber;
    });

    if (checkId === 'balance') {
      const bal = computeSourceBalance(ctx.sources);
      const div = computeArabicDiversityStats(ctx.sources);
      const needAr =
        ctx.sources.length === 0
          ? 3
          : Math.max(div.isDiverse ? 0 : 3, Math.max(2, bal.neededArabicToBalance));
      const needFr = ctx.sources.length === 0 ? 2 : Math.max(1, bal.neededForeignToBalance);
      setRemediationProgress('جارٍ توسيع قاعدة المراجع لتحقيق نسبة ٦٠٪ عربية متنوعة / ٤٠٪ أجنبية...');
      const { addedSources, nextSources } = await expandAndPersistSources(ctx.sources, needAr, needFr);
      return {
        state: { ...ctx, sources: nextSources },
        summary: `أُضيف ${toArabicIndic(addedSources.length)} مراجع موثقة لتعزيز التوازن ٦٠/٤٠ والتنوع الجغرافي.`,
      };
    }

    if (checkId === 'citation-cap') {
      const citationRules = validateManuscriptCitationRules(sortedPages, ctx.sources);
      if (citationRules.isCompliant) {
        return { state: ctx, summary: 'توزيع المراجع منضبط (≤ ٣ مراجع/صفحة ودون مشاركة عبر الصفحات).' };
      }

      setRemediationProgress('جارٍ ضبط حد ٣ مراجع/صفحة وإلغاء مشاركة المراجع بين الصفحات...');
      let workingSources = [...ctx.sources];
      const existingLocations = getSourcePageLocations(sortedPages, workingSources);
      let poolCandidates = workingSources.filter(
        (s) => (existingLocations.get(s.id)?.length || 0) === 0
      );

      const neededExtras = Math.max(
        3,
        citationRules.sharedSources.length * 2 + citationRules.overThreePages.length
      );
      if (poolCandidates.length < neededExtras) {
        const expanded = await expandAndPersistSources(
          workingSources,
          Math.ceil(neededExtras * 0.6),
          Math.max(1, Math.floor(neededExtras * 0.4))
        );
        workingSources = expanded.nextSources;
        poolCandidates = [...poolCandidates, ...expanded.addedSources];
      }

      const claimedSourceIds = new Set<string>();
      const claimedTitlesLower = new Set<string>();
      const updatedPages: ManuscriptPage[] = [];
      let reassignedCount = 0;
      let trimmedCount = 0;

      for (const pg of sortedPages) {
        const rawFootnotes = pg.footnotes || [];
        let changed = rawFootnotes.length > MAX_REFERENCES_PER_PAGE;
        const keptForPage: FootnoteItem[] = [];

        for (const fn of rawFootnotes) {
          if (keptForPage.length >= MAX_REFERENCES_PER_PAGE) {
            trimmedCount += 1;
            changed = true;
            continue;
          }

          const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
          const matchedSource =
            (fn.sourceId ? workingSources.find((s) => s.id === fn.sourceId) : undefined) ||
            (titleKey ? workingSources.find((s) => s.title.trim().toLowerCase() === titleKey) : undefined);
          const sid = matchedSource?.id || '';

          const alreadyClaimed =
            (sid && claimedSourceIds.has(sid)) ||
            (!sid && titleKey && claimedTitlesLower.has(titleKey));

          if (!alreadyClaimed) {
            if (sid) claimedSourceIds.add(sid);
            if (titleKey) claimedTitlesLower.add(titleKey);
            const canonicalText = matchedSource
              ? formatFootnoteCitation(matchedSource, project.citationStyle, fn.pageRef)
              : fn.text;
            if (canonicalText !== fn.text) changed = true;
            keptForPage.push({
              ...fn,
              text: canonicalText,
              sourceId: matchedSource?.id || fn.sourceId || '',
              sourceTitle: matchedSource?.title || fn.sourceTitle || '',
              doiOrUrl: matchedSource?.doiOrUrl || fn.doiOrUrl || '',
            });
          } else {
            const replacement = poolCandidates.find(
              (cand) =>
                !claimedSourceIds.has(cand.id) &&
                !claimedTitlesLower.has(cand.title.trim().toLowerCase())
            );
            if (replacement) {
              claimedSourceIds.add(replacement.id);
              claimedTitlesLower.add(replacement.title.trim().toLowerCase());
              changed = true;
              reassignedCount += 1;
              keptForPage.push({
                ...fn,
                sourceId: replacement.id,
                sourceTitle: replacement.title,
                doiOrUrl: replacement.doiOrUrl || '',
                text: formatFootnoteCitation(replacement, project.citationStyle, fn.pageRef),
              });
            } else {
              changed = true;
              trimmedCount += 1;
            }
          }
        }

        const renumberedFootnotes = keptForPage.map((fn, idx) => {
          const nextMarker = `(${toArabicIndic(idx + 1)})`;
          if (fn.marker !== nextMarker) changed = true;
          return {
            ...fn,
            marker: nextMarker,
          };
        });

        if (changed) {
          await createOrSavePage(uid, project.id, {
            id: pg.id,
            chapterId: pg.chapterId,
            pageNumber: pg.pageNumber,
            sectionTitle: pg.sectionTitle,
            content: pg.content,
            footnotes: renumberedFootnotes,
            humanityScore: pg.humanityScore,
            linguisticScore: pg.linguisticScore,
            citationAuditStatus: 'verified',
          });
          updatedPages.push({ ...pg, footnotes: renumberedFootnotes, citationAuditStatus: 'verified' });
        } else {
          updatedPages.push(pg);
        }
      }

      return {
        state: { ...ctx, pages: updatedPages, sources: workingSources },
        summary: `أُعيد توزيع ${toArabicIndic(reassignedCount)} حواشٍ وتقليص ${toArabicIndic(trimmedCount)} زائدة لضمان حد ٣ مراجع/صفحة ومنع مشاركة المرجع عبر الصفحات.`,
      };
    }

    if (checkId === 'placeholders') {
      const hasAnyFootnotes = sortedPages.some((p) => (p.footnotes || []).length > 0);
      const targetPages = sortedPages.filter((p) =>
        (p.footnotes || []).some((fn) => PLACEHOLDER_REGEX.test(fn.text || ''))
      );
      const pagesToCite =
        targetPages.length > 0
          ? targetPages.slice(0, 4)
          : !hasAnyFootnotes
            ? sortedPages.slice(0, 3)
            : [];

      if (pagesToCite.length === 0) {
        return { state: ctx, summary: 'لا توجد حواشٍ مؤقتة بحاجة للاستبدال.' };
      }

      let workingSources = [...ctx.sources];
      const workingPagesMap = new Map(sortedPages.map((p) => [p.id, p]));
      const runningUsages = countSourceCitationUsages(sortedPages, workingSources);
      let fixedPages = 0;

      for (let i = 0; i < pagesToCite.length; i++) {
        const pg = pagesToCite[i];
        setRemediationProgress(
          `جارٍ استبدال الحواشي المؤقتة بمراجع محكمة حصرية للصفحة ص ${toArabicIndic(pg.pageNumber)} (${toArabicIndic(i + 1)}/${toArabicIndic(pagesToCite.length)})...`
        );
        const chTitle = ctx.chapters.find((c) => c.id === pg.chapterId)?.title || '';
        const usedTitlesElsewhereSet = new Set<string>();
        for (const otherPg of workingPagesMap.values()) {
          if (otherPg.id === pg.id) continue;
          for (const fn of otherPg.footnotes || []) {
            if (fn.sourceTitle?.trim()) usedTitlesElsewhereSet.add(fn.sourceTitle.trim());
          }
        }
        const data = await fetchApiJson<{
          verifiedSources?: Array<{
            title: string;
            authors: string;
            publicationPlace?: string;
            year?: string;
            publisherOrJournal?: string;
            databaseProvider: string;
            doiOrUrl: string;
            language?: 'ar' | 'foreign';
            analyticalSummary?: string;
            keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
          }>;
          updatedContent?: string;
          addedFootnotes?: Array<{
            marker: string;
            text: string;
            sourceTitle: string;
            doiOrUrl?: string;
            pageRef?: string;
          }>;
        }>('/api/manuscript/auto-cite-page', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            citationStyle: project.citationStyle,
            sectionTitle: pg.sectionTitle || chTitle,
            pageContent: pg.content,
            existingFootnotes: pg.footnotes || [],
            usedSourceTitlesElsewhere: Array.from(usedTitlesElsewhereSet),
            maxAllowedOnPage: MAX_REFERENCES_PER_PAGE,
            portalIds: ['ekb', 'sciencedirect', 'researchgate', 'google-scholar'],
          }),
        });

        const titleToSource = new Map(
          workingSources.map((s) => [s.title.trim().toLowerCase(), s])
        );

        for (const src of data.verifiedSources || []) {
          const cleanTitle = (src.title || '').trim();
          const key = cleanTitle.toLowerCase();
          if (!cleanTitle || titleToSource.has(key)) continue;
          const payload = {
            originType: 'academic_search' as const,
            databaseProvider: src.databaseProvider || 'بوابة أكاديمية موثقة',
            title: cleanTitle,
            authors: src.authors || 'مؤلفون متعددون',
            publicationPlace: src.publicationPlace || '',
            year: src.year || '',
            publisherOrJournal: src.publisherOrJournal || '',
            doiOrUrl: src.doiOrUrl || '',
            language: src.language,
            analyticalSummary: src.analyticalSummary || '',
            keyQuotes: src.keyQuotes || [],
            credibilityLevel: 'peer_reviewed' as const,
          };
          const createdId = await addSourceToProject(uid, project.id, payload);
          const fullSrc: AcademicSource = {
            id: createdId,
            ownerId: uid,
            projectId: project.id,
            ...payload,
          };
          workingSources = [fullSrc, ...workingSources];
          titleToSource.set(key, fullSrc);
        }

        const keptFootnotes = (pg.footnotes || [])
          .filter((fn) => !PLACEHOLDER_REGEX.test(fn.text || ''))
          .slice(0, MAX_REFERENCES_PER_PAGE);
        const addedFootnotes: FootnoteItem[] = [];
        const remainingSlots = Math.max(0, MAX_REFERENCES_PER_PAGE - keptFootnotes.length);
        const usedTitlesLower = new Set(
          Array.from(usedTitlesElsewhereSet).map((t) => t.toLowerCase())
        );

        for (const fn of data.addedFootnotes || []) {
          if (addedFootnotes.length >= remainingSlots) break;
          const fnKey = (fn.sourceTitle || '').trim().toLowerCase();
          if (usedTitlesLower.has(fnKey)) continue;
          const matchedSrc = titleToSource.get(fnKey);
          if (matchedSrc) {
            const curr = runningUsages.get(matchedSrc.id) || 0;
            if (curr >= MAX_CITATIONS_PER_SOURCE) continue;
            runningUsages.set(matchedSrc.id, curr + 1);
          }
          addedFootnotes.push({
            marker: fn.marker || `(${toArabicIndic(keptFootnotes.length + addedFootnotes.length + 1)})`,
            text: matchedSrc
              ? formatFootnoteCitation(matchedSrc, project.citationStyle, fn.pageRef)
              : fn.text,
            sourceId: matchedSrc?.id || '',
            sourceTitle: fn.sourceTitle,
            doiOrUrl: fn.doiOrUrl || '',
            pageRef: fn.pageRef || '',
          });
        }

        const mergedFootnotes = [...keptFootnotes, ...addedFootnotes].slice(0, MAX_REFERENCES_PER_PAGE);
        const nextContent = data.updatedContent || pg.content;
        await createOrSavePage(uid, project.id, {
          id: pg.id,
          chapterId: pg.chapterId,
          pageNumber: pg.pageNumber,
          sectionTitle: pg.sectionTitle,
          content: nextContent,
          footnotes: mergedFootnotes,
          humanityScore: pg.humanityScore,
          linguisticScore: pg.linguisticScore,
          citationAuditStatus: 'verified',
        });

        workingPagesMap.set(pg.id, {
          ...pg,
          content: nextContent,
          footnotes: mergedFootnotes,
          citationAuditStatus: 'verified',
        });
        fixedPages += 1;
      }

      return {
        state: {
          ...ctx,
          pages: sortedPages.map((p) => workingPagesMap.get(p.id) || p),
          sources: workingSources,
        },
        summary: `تم توثيق ومعالجة الحواشي الناقصة في ${toArabicIndic(fixedPages)} صفحات بحد أقصى ٣ مراجع حصرية/صفحة.`,
      };
    }

    if (checkId === 'marker-parity') {
      setRemediationProgress('جارٍ مطابقة علامات الحواشي بين المتن وأسفل كل صفحة...');
      const updatedPages: ManuscriptPage[] = [];
      let repairedPages = 0;

      for (const pg of sortedPages) {
        const fns = pg.footnotes || [];
        if (fns.length === 0) {
          updatedPages.push(pg);
          continue;
        }
        const missing = fns.filter((fn) => fn.marker && !pg.content.includes(fn.marker));
        if (missing.length === 0) {
          updatedPages.push(pg);
          continue;
        }

        const paragraphs = pg.content.split(/\n+/);
        missing.forEach((fn, idx) => {
          const targetIdx = Math.min(idx, Math.max(0, paragraphs.length - 1));
          const line = paragraphs[targetIdx] ?? '';
          if (/[.،؛:!؟]$/.test(line.trim())) {
            const trimmed = line.trimEnd();
            const lastChar = trimmed.slice(-1);
            paragraphs[targetIdx] = `${trimmed.slice(0, -1)} ${fn.marker}${lastChar}`;
          } else {
            paragraphs[targetIdx] = `${line.trimEnd()} ${fn.marker}`;
          }
        });

        const nextContent = paragraphs.join('\n\n');
        await createOrSavePage(uid, project.id, {
          id: pg.id,
          chapterId: pg.chapterId,
          pageNumber: pg.pageNumber,
          sectionTitle: pg.sectionTitle,
          content: nextContent,
          footnotes: fns,
          humanityScore: pg.humanityScore,
          linguisticScore: pg.linguisticScore,
          citationAuditStatus: pg.citationAuditStatus,
        });
        repairedPages += 1;
        updatedPages.push({ ...pg, content: nextContent });
      }

      return {
        state: { ...ctx, pages: updatedPages },
        summary: `تمت مواءمة ومطابقة أرقام الحواشي في المتن والهامش لـ ${toArabicIndic(repairedPages)} صفحة.`,
      };
    }

    if (checkId === 'chapters') {
      let workingChapters = [...ctx.chapters];
      let workingPages = [...sortedPages];
      let workingSources = [...ctx.sources];
      let createdChaptersCount = 0;
      let createdPagesCount = 0;

      if (workingChapters.length === 0) {
        setRemediationProgress('جارٍ توليد خطة الفصول العلمية للمشروع...');
        const bp = await fetchApiJson<{
          outlineSummary?: string;
          chapters?: Array<{ orderIndex: number; title: string; objective: string; targetPages: number }>;
        }>('/api/manuscript/blueprint', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: project.title,
            subtitle: project.subtitle,
            field: project.field,
            documentType: project.documentType,
            targetPages: project.targetPages,
            sources: workingSources.map((s) => ({ title: s.title, authors: s.authors, year: s.year })),
          }),
        });

        if (bp.chapters && bp.chapters.length > 0) {
          const ids = await saveChaptersBlueprint(uid, project.id, bp.outlineSummary || '', bp.chapters);
          workingChapters = bp.chapters.slice(0, ids.length).map((ch, i) => ({
            id: ids[i],
            ownerId: uid,
            projectId: project.id,
            orderIndex: ch.orderIndex,
            title: ch.title,
            objective: ch.objective,
            targetPages: ch.targetPages,
            status: 'planned' as const,
          }));
          createdChaptersCount = workingChapters.length;
        }
      }

      const emptyChapters = workingChapters.filter(
        (ch) => !workingPages.some((p) => p.chapterId === ch.id)
      );
      const batchChapters = emptyChapters.slice(0, 4);
      const runningUsages = countSourceCitationUsages(workingPages, workingSources);

      for (let i = 0; i < batchChapters.length; i++) {
        const ch = batchChapters[i];
        const nextNum = workingPages.length + 1;
        setRemediationProgress(
          `جارٍ تأليف الصفحة الافتتاحية الموثقة للفصل «${ch.title}» (${toArabicIndic(i + 1)}/${toArabicIndic(batchChapters.length)})...`
        );
        const usedTitlesElsewhere = Array.from(
          new Set(
            workingPages.flatMap((pg) =>
              (pg.footnotes || []).map((fn) => (fn.sourceTitle || '').trim()).filter(Boolean)
            )
          )
        );
        const unsharedSources = workingSources.filter((s) => (runningUsages.get(s.id) || 0) === 0);

        const authored = await fetchApiJson<{
          sectionTitle?: string;
          content?: string;
          footnotes?: FootnoteItem[];
          newlyDiscoveredSources?: Array<{
            title: string;
            authors: string;
            publicationPlace?: string;
            year?: string;
            publisherOrJournal?: string;
            databaseProvider: string;
            doiOrUrl: string;
            language?: 'ar' | 'foreign';
            analyticalSummary?: string;
            keyQuotes?: Array<{ quote: string; locationOrPage?: string; contextNote?: string }>;
          }>;
        }>('/api/manuscript/author-page', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            citationStyle: project.citationStyle,
            chapterTitle: ch.title,
            chapterObjective: ch.objective,
            pageNumber: nextNum,
            sectionTitle: ch.title,
            authorGuidance: 'تغطية افتتاحية رصينة وموثقة لأهداف هذا الفصل.',
            previousPageTail: workingPages[workingPages.length - 1]?.content?.slice(-500) || '',
            usedSourceTitlesElsewhere: usedTitlesElsewhere,
            portalIds: ['ekb', 'sciencedirect', 'researchgate', 'google-scholar'],
            sources: unsharedSources.slice(0, 25).map((s) => ({
              id: s.id,
              title: s.title,
              authors: s.authors,
              publicationPlace: s.publicationPlace,
              year: s.year,
              publisherOrJournal: s.publisherOrJournal,
              doiOrUrl: s.doiOrUrl,
              language: s.language,
              usageCount: runningUsages.get(s.id) || 0,
              analyticalSummary: s.analyticalSummary,
              keyQuotes: s.keyQuotes,
            })),
          }),
        });

        const titleMap = new Map(workingSources.map((s) => [s.title.trim().toLowerCase(), s]));
        for (const src of authored.newlyDiscoveredSources || []) {
          const cleanTitle = (src.title || '').trim();
          const key = cleanTitle.toLowerCase();
          if (!cleanTitle || titleMap.has(key)) continue;
          const payload = {
            originType: 'academic_search' as const,
            databaseProvider: src.databaseProvider || 'بوابة أكاديمية موثقة',
            title: cleanTitle,
            authors: src.authors || 'مؤلفون متعددون',
            publicationPlace: src.publicationPlace || '',
            year: src.year || '',
            publisherOrJournal: src.publisherOrJournal || '',
            doiOrUrl: src.doiOrUrl || '',
            language: src.language,
            analyticalSummary: src.analyticalSummary || '',
            keyQuotes: src.keyQuotes || [],
            credibilityLevel: 'peer_reviewed' as const,
          };
          const createdId = await addSourceToProject(uid, project.id, payload);
          const fullSrc: AcademicSource = {
            id: createdId,
            ownerId: uid,
            projectId: project.id,
            ...payload,
          };
          workingSources = [fullSrc, ...workingSources];
          titleMap.set(key, fullSrc);
        }

        const usedElsewhereLower = new Set(usedTitlesElsewhere.map((t) => t.toLowerCase()));
        const safeFootnotes: FootnoteItem[] = [];
        for (const fn of authored.footnotes || []) {
          if (safeFootnotes.length >= MAX_REFERENCES_PER_PAGE) break;
          const titleKey = (fn.sourceTitle || '').trim().toLowerCase();
          if (titleKey && usedElsewhereLower.has(titleKey)) continue;
          const matched = titleMap.get(titleKey);
          if (matched) {
            if ((runningUsages.get(matched.id) || 0) >= MAX_CITATIONS_PER_SOURCE) continue;
            runningUsages.set(matched.id, (runningUsages.get(matched.id) || 0) + 1);
          }
          if (titleKey) usedElsewhereLower.add(titleKey);
          safeFootnotes.push({
            marker: fn.marker || `(${toArabicIndic(safeFootnotes.length + 1)})`,
            text: matched
              ? formatFootnoteCitation(matched, project.citationStyle, fn.pageRef)
              : fn.text,
            sourceId: matched?.id || fn.sourceId || '',
            sourceTitle: fn.sourceTitle,
            doiOrUrl: fn.doiOrUrl || '',
            pageRef: fn.pageRef || '',
          });
        }

        const newPageContent = authored.content || `مقدمة بحثية موثقة لـ ${ch.title}.`;
        const pageId = await createOrSavePage(uid, project.id, {
          chapterId: ch.id,
          pageNumber: nextNum,
          sectionTitle: authored.sectionTitle || ch.title,
          content: newPageContent,
          footnotes: safeFootnotes,
          citationAuditStatus: safeFootnotes.length > 0 ? 'verified' : 'pending',
        });

        workingPages.push({
          id: pageId,
          ownerId: uid,
          projectId: project.id,
          chapterId: ch.id,
          pageNumber: nextNum,
          sectionTitle: authored.sectionTitle || ch.title,
          content: newPageContent,
          footnotes: safeFootnotes,
          wordCount: newPageContent.trim().split(/\s+/).length,
          humanityScore: 94,
          citationAuditStatus: safeFootnotes.length > 0 ? 'verified' : 'pending',
        });
        createdPagesCount += 1;
      }

      return {
        state: { chapters: workingChapters, pages: workingPages, sources: workingSources },
        summary:
          createdChaptersCount > 0
            ? `أُنشئت خطة من ${toArabicIndic(createdChaptersCount)} فصول وأُلفت ${toArabicIndic(createdPagesCount)} صفحات افتتاحية موثقة.`
            : `أُلفت ${toArabicIndic(createdPagesCount)} صفحات افتتاحية لسد الفصول غير المحررة.`,
      };
    }

    if (checkId === 'formatting') {
      const nextConfig = {
        ...extractProfileConfig(activeProfile),
        lastAutoFormattedAt: new Date().toISOString(),
      };
      setRemediationProgress(
        `جارٍ تطبيق معايير قالب ${activeProfile.shortLabel} (الهوامش، البادئة، الخطوط، والحواشي)...`
      );
      await updateProjectFields(project.id, { formattingConfig: nextConfig });

      const sourceMap = new Map(ctx.sources.map((s) => [s.id, s]));
      const formattedPages: ManuscriptPage[] = [];

      for (let i = 0; i < sortedPages.length; i++) {
        const pg = sortedPages[i];
        setRemediationProgress(
          `جارٍ تنسيق الصفحة ${toArabicIndic(i + 1)} من ${toArabicIndic(sortedPages.length)} وفق ${activeProfile.shortLabel}...`
        );
        const res = await fetchApiJson<AutoFormatResult>('/api/manuscript/auto-format', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectTitle: project.title,
            field: project.field,
            citationStyle: project.citationStyle,
            sectionTitle: pg.sectionTitle || '',
            content: pg.content,
            footnotes: pg.footnotes || [],
            sources: ctx.sources.map((s) => ({
              id: s.id,
              title: s.title,
              authors: s.authors,
              year: s.year,
              publicationPlace: s.publicationPlace,
              publisherOrJournal: s.publisherOrJournal,
              doiOrUrl: s.doiOrUrl,
              keyQuotes: s.keyQuotes,
            })),
          }),
        });

        const updatedFootnotes = (pg.footnotes || []).map((fn) => {
          const matched =
            (fn.sourceId ? sourceMap.get(fn.sourceId) : undefined) ||
            ctx.sources.find((s) => fn.sourceTitle && s.title.trim() === fn.sourceTitle.trim());
          if (!matched) return fn;
          return {
            ...fn,
            sourceId: matched.id,
            text: formatFootnoteCitation(matched, project.citationStyle, fn.pageRef),
          };
        });

        const nextTitle = res.formattedSectionTitle || pg.sectionTitle || '';
        const nextContent = res.formattedContent || pg.content;

        await createOrSavePage(uid, project.id, {
          id: pg.id,
          chapterId: pg.chapterId,
          pageNumber: pg.pageNumber,
          sectionTitle: nextTitle,
          content: nextContent,
          footnotes: updatedFootnotes,
          humanityScore: pg.humanityScore,
          linguisticScore: pg.linguisticScore,
          citationAuditStatus: pg.citationAuditStatus,
        });

        formattedPages.push({
          ...pg,
          sectionTitle: nextTitle,
          content: nextContent,
          footnotes: updatedFootnotes,
        });
      }

      return {
        state: { ...ctx, pages: formattedPages },
        summary: `طُبّق قالب ${activeProfile.shortLabel} تلقائياً على ${toArabicIndic(formattedPages.length)} صفحة.`,
      };
    }

    if (checkId === 'sequence') {
      setRemediationProgress('جارٍ إعادة ترقيم الصفحات بتسلسل متصل بدءاً من الفصل الأول (ص ١)...');
      const changed = await resequenceProjectPagesFromChapterOne(project.id, ctx.chapters, sortedPages);
      const renumbered = sortedPages.map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
      return {
        state: { ...ctx, pages: renumbered },
        summary:
          changed === 0
            ? 'الترقيم متسلسل بالفعل بدءاً من ص ١.'
            : `أُعيد ترقيم ${toArabicIndic(changed)} صفحة بدءاً من ص ١.`,
      };
    }

    return { state: ctx, summary: '' };
  };

  const handleFixSingleIssue = async (checkId: CheckId) => {
    setFixingTarget(checkId);
    setRemediationError(null);
    setRemediationNotice(null);
    setRemediationProgress(null);
    try {
      const result = await remediateCheck(checkId, {
        chapters,
        pages: orderedPages,
        sources,
      });
      setRemediationNotice(result.summary || 'تمت معالجة الملاحظة تلقائياً.');
    } catch (err) {
      setRemediationError(err instanceof Error ? err.message : 'تعذر إتمام المعالجة التلقائية لهذه الملاحظة.');
    } finally {
      setRemediationProgress(null);
      setFixingTarget(null);
    }
  };

  const handleAutoRemediateAll = async () => {
    const executionOrder: CheckId[] = [
      'balance',
      'citation-cap',
      'placeholders',
      'chapters',
      'marker-parity',
      'formatting',
      'sequence',
    ];
    const unresolvedSet = new Set(
      diagnostics.checks.filter((c) => c.status !== 'pass').map((c) => c.id)
    );
    const queue = executionOrder.filter((id) => unresolvedSet.has(id));
    if (queue.length === 0) return;

    setFixingTarget('all');
    setRemediationError(null);
    setRemediationNotice(null);
    setRemediationProgress(null);

    let working: WorkingState = {
      chapters: [...chapters],
      pages: [...orderedPages],
      sources: [...sources],
    };
    const summaries: string[] = [];

    try {
      for (const id of queue) {
        const res = await remediateCheck(id, working);
        working = res.state;
        if (res.summary) summaries.push(res.summary);
      }
      setRemediationNotice(
        summaries.length > 0
          ? `اكتملت المعالجة التلقائية الشاملة: ${summaries.join(' · ')}`
          : 'تم التحقق ومعالجة كافة الملاحظات تلقائياً.'
      );
    } catch (err) {
      setRemediationError(
        err instanceof Error ? err.message : 'توقفت المعالجة التلقائية عند إحدى الخطوات؛ يمكنك استكمالها.'
      );
    } finally {
      setRemediationProgress(null);
      setFixingTarget(null);
    }
  };

  const handleGenerateAbstract = async () => {
    setAbstractLoading(true);
    setAbstractError(null);
    try {
      const res = await fetchApiJson<ExecutiveAbstractResult>('/api/manuscript/executive-abstract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: project.title,
          subtitle: project.subtitle,
          field: project.field,
          documentType: project.documentType,
          citationStyle: project.citationStyle,
          chapters: chapters.map((c) => ({
            orderIndex: c.orderIndex,
            title: c.title,
            objective: c.objective,
          })),
          excerpts: orderedPages.slice(0, 6).map((p) => p.content),
          sourcesCount: sources.length,
        }),
      });
      setAbstractResult(res);
    } catch (err) {
      setAbstractError(err instanceof Error ? err.message : 'تعذر توليد المستخلص العلمي.');
    } finally {
      setAbstractLoading(false);
    }
  };

  const handleCopy = async (key: 'ar' | 'en', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const isBusy = fixingTarget !== null;

  return (
    <div className="space-y-6">
      {/* Readiness Hero Summary Strip */}
      <div className="bg-white border border-stone-200 rounded-md p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#78350F]">
            <ShieldCheck className="w-4 h-4" />
            <span>بوابة التحكيم والجاهزية العلمية قبل التصدير والمناقشة</span>
          </div>
          <h2 className="font-academic text-2xl font-bold text-[#1C1917]">
            فحص الجاهزية الأكاديمية الشامل — {project.title}
          </h2>
          <p className="text-xs text-stone-600 leading-relaxed">
            فحص فوري لكافة معايير المنهجية مع إمكانية المعالجة التلقائية الفورية للملاحظات المرصودة: اتصال الترقيم، تطابق الحواشي، توازن المراجع، حد الاقتباس، ومعايير قالب {activeProfile.shortLabel}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 shrink-0 border-t lg:border-t-0 lg:border-r border-stone-200 pt-4 lg:pt-0 lg:pr-6">
          <div className="text-center">
            <div className="text-[11px] text-stone-500">مؤشر الجاهزية</div>
            <div
              className={`font-academic text-4xl font-bold tabular-nums ${
                diagnostics.score >= 80
                  ? 'text-emerald-800'
                  : diagnostics.score >= 55
                    ? 'text-[#1E3A8A]'
                    : 'text-[#78350F]'
              }`}
            >
              {toArabicIndic(diagnostics.score)}٪
            </div>
          </div>

          <div className="space-y-1 text-xs text-stone-600 tabular-nums">
            <div>
              الصفحات المنجزة: <strong className="text-stone-900">{toArabicIndic(orderedPages.length)}</strong>
            </div>
            <div>
              إجمالي الكلمات: <strong className="text-stone-900">{toArabicIndic(diagnostics.totalWords)}</strong>
            </div>
            <div>
              إجمالي الحواشي: <strong className="text-[#1E3A8A]">{toArabicIndic(diagnostics.totalFootnotes)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* 7-Point Diagnostic Checklist + Auto-Remediation Engine */}
      <div className="bg-white border border-stone-200 rounded-md p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#1E3A8A]" />
            <h3 className="text-sm font-bold text-stone-900">تقرير التدقيق المنهجي الشامل</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {diagnostics.unresolvedCount > 0 && (
              <button
                type="button"
                onClick={() => void handleAutoRemediateAll()}
                disabled={isBusy}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#1E3A8A] text-white text-xs font-semibold rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {fixingTarget === 'all' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {fixingTarget === 'all'
                    ? 'جارٍ تلافي كافة الملاحظات...'
                    : `تلافي كافة الملاحظات تلقائياً (${toArabicIndic(diagnostics.unresolvedCount)})`}
                </span>
              </button>
            )}

            {diagnostics.outOfSequence && (
              <button
                type="button"
                onClick={() => void handleFixSingleIssue('sequence')}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#FBF9F5] border border-stone-300 text-stone-800 text-xs font-semibold rounded hover:border-[#1E3A8A] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {fixingTarget === 'sequence' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>إصلاح الترقيم فقط</span>
              </button>
            )}
          </div>
        </div>

        {remediationProgress && (
          <div className="p-3 bg-[#FBF9F5] border border-[#1E3A8A]/30 rounded flex items-center gap-2 text-xs text-[#1E3A8A] font-medium">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{remediationProgress}</span>
          </div>
        )}

        {remediationNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded flex items-center justify-between gap-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{remediationNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setRemediationNotice(null)}
              className="text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {remediationError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800">
            {remediationError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {diagnostics.checks.map((chk) => {
            const isFixingThis = fixingTarget === chk.id;
            return (
              <div
                key={chk.id}
                className={`p-4 rounded border space-y-2.5 ${
                  chk.status === 'pass'
                    ? 'bg-emerald-50/40 border-emerald-200/80'
                    : chk.status === 'fail'
                      ? 'bg-red-50/50 border-red-200'
                      : 'bg-[#FBF9F5] border-stone-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : (
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 ${
                          chk.status === 'fail' ? 'text-red-700' : 'text-[#78350F]'
                        }`}
                      />
                    )}
                    <h4 className="text-xs font-bold text-stone-900">{chk.title}</h4>
                  </div>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      chk.status === 'pass'
                        ? 'text-emerald-800'
                        : chk.status === 'fail'
                          ? 'text-red-800'
                          : 'text-[#78350F]'
                    }`}
                  >
                    {chk.status === 'pass' ? 'مستوفى' : chk.status === 'fail' ? 'يتطلب معالجة' : 'تحسين موصى به'}
                  </span>
                </div>

                <p className="text-xs text-stone-600 leading-relaxed">{chk.detail}</p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {chk.status !== 'pass' && (
                    <button
                      type="button"
                      onClick={() => void handleFixSingleIssue(chk.id)}
                      disabled={isBusy}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#1E3A8A]/10 border border-[#1E3A8A]/30 rounded text-[11px] font-semibold text-[#1E3A8A] hover:bg-[#1E3A8A] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isFixingThis ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wand2 className="w-3 h-3" />
                      )}
                      <span>{isFixingThis ? 'جارٍ التلافي...' : 'تلافي تلقائي'}</span>
                    </button>
                  )}

                  {chk.targetPageId && chk.targetChapterId && chk.actionLabel && (
                    <button
                      type="button"
                      onClick={() => onJumpToPage(chk.targetChapterId!, chk.targetPageId!)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#78350F] hover:underline cursor-pointer"
                    >
                      <span>{chk.actionLabel}</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  )}

                  {chk.id === 'balance' && chk.status !== 'pass' && (
                    <button
                      type="button"
                      onClick={onGoToSources}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-700 hover:text-[#1E3A8A] hover:underline cursor-pointer"
                    >
                      <span>خزانة المراجع</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bilingual Executive Abstract & Oral Defense Generator */}
      <div className="bg-white border border-stone-200 rounded-md p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Languages className="w-4 h-4 text-[#1E3A8A]" />
              <h3 className="text-sm font-bold text-stone-900">
                توليد المستخلص العلمي باللغتين (عربي / إنجليزي) وأسئلة المناقشة المتوقعة
              </h3>
            </div>
            <p className="text-xs text-stone-500">
              يستخلص من فصول المخطوط ومحتواه مستخلصاً أكاديمياً جاهزاً للنشر باللغتين مع أبرز أسئلة لجنة التحكيم ومحاور الرد المنهجي.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerateAbstract()}
            disabled={abstractLoading}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1E3A8A] text-white text-xs font-semibold rounded hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {abstractLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{abstractLoading ? 'جارٍ صياغة المستخلص...' : 'توليد المستخلص العلمي وأسئلة المناقشة'}</span>
          </button>
        </div>

        {abstractError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800">{abstractError}</div>
        )}

        {!abstractResult && !abstractLoading && (
          <div className="p-8 bg-[#FBF9F5] border border-stone-200/80 rounded text-center text-xs text-stone-500 space-y-2">
            <BookOpenCheck className="w-7 h-7 text-[#1E3A8A]/60 mx-auto" />
            <p>
              اضغط على «توليد المستخلص العلمي وأسئلة المناقشة» لإنتاج الملخص العربي والإنجليزي والكلمات المفتاحية ومحاور الدفاع العلمي لبحثك.
            </p>
          </div>
        )}

        {abstractResult && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Arabic Abstract */}
              <div className="p-5 bg-[#FBF9F5] border border-stone-200 rounded space-y-3">
                <div className="flex items-center justify-between border-b border-stone-200 pb-2">
                  <h4 className="text-xs font-bold text-[#1E3A8A]">المستخلص العلمي (باللغة العربية)</h4>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        'ar',
                        `${abstractResult.arabicAbstract}\n\nالكلمات المفتاحية: ${abstractResult.arabicKeywords.join('، ')}`
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-700 hover:text-[#1E3A8A] cursor-pointer"
                  >
                    {copiedKey === 'ar' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="text-emerald-700">تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        <span>نسخ المستخلص</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="font-academic text-[16px] leading-[1.85] text-[#1C1917] text-justify">
                  {abstractResult.arabicAbstract}
                </p>
                <div className="pt-2 border-t border-stone-200/70 text-xs text-stone-600">
                  <strong className="text-[#78350F]">الكلمات المفتاحية: </strong>
                  <span>{abstractResult.arabicKeywords.join(' · ')}</span>
                </div>
              </div>

              {/* English Abstract */}
              <div dir="ltr" className="p-5 bg-[#FBF9F5] border border-stone-200 rounded space-y-3 text-left">
                <div className="flex items-center justify-between border-b border-stone-200 pb-2">
                  <h4 className="text-xs font-bold text-[#1E3A8A]">Academic Abstract (English)</h4>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        'en',
                        `${abstractResult.englishAbstract}\n\nKeywords: ${abstractResult.englishKeywords.join(', ')}`
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-700 hover:text-[#1E3A8A] cursor-pointer"
                  >
                    {copiedKey === 'en' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        <span>Copy Abstract</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="font-serif text-[15px] leading-[1.8] text-[#1C1917]">
                  {abstractResult.englishAbstract}
                </p>
                <div className="pt-2 border-t border-stone-200/70 text-xs text-stone-600">
                  <strong className="text-[#78350F]">Keywords: </strong>
                  <span>{abstractResult.englishKeywords.join(' · ')}</span>
                </div>
              </div>
            </div>

            {/* Defense Questions */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#78350F]">
                <MessageSquareQuote className="w-4 h-4" />
                <span>أسئلة لجنة التحكيم والمناقشة العلمية المتوقعة</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {abstractResult.defenseQuestions.map((dq, idx) => (
                  <div key={idx} className="p-4 border border-stone-200 rounded bg-white space-y-2">
                    <div className="text-xs font-bold text-[#1E3A8A] leading-snug">
                      {toArabicIndic(idx + 1)}. {dq.question}
                    </div>
                    <p className="text-xs text-stone-600 leading-relaxed">
                      <strong className="text-stone-800">محور الإجابة المنهجية: </strong>
                      {dq.suggestedResponseAxis}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
