import React, { useState } from 'react';
import { Code2, Play, Copy, Check, History, AlertCircle } from 'lucide-react';
import type { CodeDiagnostic } from '../types/academic';
import { saveCodeDiagnostic } from '../lib/firestoreService';
import { fetchApiJson } from '../lib/apiClient';

interface CodeLabProps {
  uid: string;
  history: CodeDiagnostic[];
}

const LANGUAGES = [
  'Python',
  'R',
  'MATLAB',
  'C++',
  'TypeScript / JavaScript',
  'SQL',
  'LaTeX',
  'Julia',
];

const SAMPLE_SNIPPET = `import numpy as np
import pandas as pd

def compute_normalized_variance(values):
    df = pd.DataFrame({'x': values})
    mean = df['x'].mean()
    # Bug: division by zero when single value and incorrect ddof
    var = sum((x - mean)**2 for x in values) / (len(values) - 1)
    return np.sqrt(var) / mean

print(compute_normalized_variance([10]))`;

export const CodeLab: React.FC<CodeLabProps> = ({ uid, history }) => {
  const [language, setLanguage] = useState('Python');
  const [code, setCode] = useState(SAMPLE_SNIPPET);
  const [contextNote, setContextNote] = useState('');
  const [fixedCode, setFixedCode] = useState('');
  const [diagnosisArabic, setDiagnosisArabic] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleDiagnose = async () => {
    if (!code.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApiJson<{ diagnosisArabic?: string; fixedCode?: string }>(
        '/api/code/diagnose',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language, code, contextNote }),
        }
      );
      const nextFixed = data.fixedCode || '';
      const nextDiag = data.diagnosisArabic || '';
      setFixedCode(nextFixed);
      setDiagnosisArabic(nextDiag);

      await saveCodeDiagnostic(uid, {
        language,
        originalCode: code,
        fixedCode: nextFixed,
        diagnosisArabic: nextDiag,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع أثناء فحص الكود.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyFixed = async () => {
    if (!fixedCode) return;
    await navigator.clipboard.writeText(fixedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-8 space-y-8">
      <div className="border-b border-stone-200 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-academic text-3xl font-bold text-[#1C1917]">
            مختبر تشخيص وإصلاح الأكواد العلمية ولغات البرمجة
          </h1>
          <p className="text-sm text-stone-600">
            أداة فحص عميقة لمعالجة أخطاء لغات البرمجة البحثية (Python, R, MATLAB, C++, SQL, LaTeX) واكتشاف العلل المنطقية والعددية وتوليد الشيفرة المصححة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            aria-label="لغة البرمجة"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleDiagnose}
            disabled={loading || !code.trim()}
            className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            <span>{loading ? 'جارٍ التحليل العميق...' : 'فحص وإصلاح الكود'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Right Code Comparison */}
        <div className="lg:col-span-9 space-y-6">
          <div className="bg-white border border-stone-200 rounded-md p-4 space-y-3">
            <label htmlFor="code-context" className="block text-xs font-medium text-stone-600">
              سياق الدالة أو المعادلة العلمية (اختياري)
            </label>
            <input
              id="code-context"
              type="text"
              value={contextNote}
              onChange={(e) => setContextNote(e.target.value)}
              placeholder="مثال: حساب معامل التباين المعياري في تجربة إحصائية، أو تجميع مصفوفة في MATLAB"
              className="w-full px-3 py-2 text-sm bg-[#FBF9F5] border border-stone-300 rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-md overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-700 flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-stone-500" />
                  الشيفرة الأصلية ({language})
                </span>
                <button
                  type="button"
                  onClick={() => setCode('')}
                  className="text-xs text-stone-500 hover:text-stone-800 cursor-pointer"
                >
                  مسح
                </button>
              </div>
              <textarea
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                rows={16}
                spellCheck={false}
                className="w-full p-4 text-xs font-mono-code bg-white text-stone-900 focus:outline-none resize-y leading-relaxed"
                placeholder="Paste your code here..."
              />
            </div>

            <div className="bg-white border border-stone-200 rounded-md overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1E3A8A]">الشيفرة المصححة والمحسّنة</span>
                <button
                  type="button"
                  onClick={handleCopyFixed}
                  disabled={!fixedCode}
                  className="inline-flex items-center gap-1 text-xs text-stone-600 hover:text-[#1E3A8A] disabled:opacity-40 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'تم النسخ' : 'نسخ الكود'}</span>
                </button>
              </div>
              <pre
                dir="ltr"
                className="w-full p-4 text-xs font-mono-code bg-[#FBF9F5] text-stone-900 overflow-auto min-h-[340px] max-h-[460px] leading-relaxed whitespace-pre-wrap"
              >
                {fixedCode || 'ستظهر الشيفرة المصححة هنا فور انتهاء الفحص...'}
              </pre>
            </div>
          </div>

          {diagnosisArabic && (
            <div className="bg-white border border-stone-200 rounded-md p-6 space-y-3">
              <h2 className="text-base font-bold text-[#1C1917]">التشخيص العلمي وتقرير التصحيح</h2>
              <div className="text-sm text-stone-700 leading-relaxed whitespace-pre-line">{diagnosisArabic}</div>
            </div>
          )}
        </div>

        {/* Saved Diagnostics History */}
        <aside className="lg:col-span-3 bg-white border border-stone-200 rounded-md p-4 space-y-4">
          <div className="flex items-center gap-2 border-b border-stone-100 pb-3">
            <History className="w-4 h-4 text-[#1E3A8A]" />
            <h2 className="text-sm font-bold text-stone-900">سجل الفحوصات المحفوظة</h2>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-stone-500 leading-relaxed">
              لم تحفظ أي جلسة فحص بعد. عند تشغيل التحليل يتم توثيق الشيفرة وتقرير الإصلاح تلقائياً هنا.
            </p>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setLanguage(item.language);
                    setCode(item.originalCode);
                    setFixedCode(item.fixedCode || '');
                    setDiagnosisArabic(item.diagnosisArabic || '');
                  }}
                  className="w-full text-right p-3 rounded border border-stone-200 hover:border-[#1E3A8A]/40 hover:bg-[#FBF9F5] transition-colors cursor-pointer space-y-1"
                >
                  <div className="text-xs font-semibold text-[#1E3A8A]">{item.language}</div>
                  <div dir="ltr" className="text-[11px] font-mono-code text-stone-600 truncate">
                    {item.originalCode.split('\n')[0]}
                  </div>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
